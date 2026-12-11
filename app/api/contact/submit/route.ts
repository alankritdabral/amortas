import { saveWebsiteLead } from "@/lib/websiteLeads";
import { pullCrifAndQualify, incomeQualifies } from "@/lib/crifLead";
import { junkReasonText, junkWhatsAppText } from "@/lib/junkCopy";
import { getCachedQualification, setCachedQualification, markCachedQualificationCompleted } from "@/lib/leadQualificationCache";
import { NextResponse, after } from "next/server";
import { sanitizeAttribution } from "@/lib/analytics/sanitizeAttribution";
import { writeLeadAnalytics } from "@/lib/analytics/leadAnalytics";
import { sendMetaLead } from "@/lib/meta/capi";

/** Caps the client-submitted session-activity log before it's stored: never trust its size or string lengths. */
function clipSessionActivity(value: unknown): unknown {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const pages = Array.isArray(v.pages) ? v.pages.slice(-40) : [];
  const clicks = Array.isArray(v.clicks) ? v.clicks.slice(-60) : [];
  return {
    entryPath: typeof v.entryPath === "string" ? v.entryPath.slice(0, 200) : undefined,
    referrer: typeof v.referrer === "string" ? v.referrer.slice(0, 200) : undefined,
    pages: pages.map((p: any) => ({
      path: typeof p?.path === "string" ? p.path.slice(0, 200) : "",
      enteredAt: Number(p?.enteredAt) || 0,
      leftAt: Number(p?.leftAt) || 0,
      maxScrollPct: Number(p?.maxScrollPct) || 0,
    })),
    clicks: clicks.map((c: any) => ({
      path: typeof c?.path === "string" ? c.path.slice(0, 200) : "",
      label: typeof c?.label === "string" ? c.label.slice(0, 60) : "",
      at: Number(c?.at) || 0,
    })),
  };
}

/**
 * The contact form's single submit: the quick wizard (employment type, monthly income, what the
 * visitor needs, name, mobile, consent) all answered before this fires. Runs the income gate
 * first (free — no bureau pull below it), then the auto-CRIF gate (score, outstanding, overdue),
 * and saves the result either way: a real, staff-visible lead when qualified, a Junk lead
 * otherwise — shown to the visitor with why, and a WhatsApp fallback. Never a redirect.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      firstName,
      lastName,
      phone,
      employmentType,
      monthlyIncome,
      requirement,
      consent,
      attribution,
      ga,
      city,
      pagePath,
      formLocation,
      attempt,
      meta,
      sessionActivity,
    } = body;
    const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);

    if (
      !firstName ||
      !lastName ||
      !phone ||
      (employmentType !== "SALARIED" && employmentType !== "SELF_EMPLOYED") ||
      monthlyIncome === undefined ||
      monthlyIncome === null ||
      monthlyIncome === "" ||
      !requirement
    ) {
      return NextResponse.json({ error: "Required fields are missing." }, { status: 400 });
    }

    const phoneDigits = String(phone).replace(/[\s-]/g, "").replace(/^(\+91|0)/, "");
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      return NextResponse.json({ error: "Please enter a valid 10-digit Indian mobile number." }, { status: 400 });
    }

    if (!consent?.contact) {
      return NextResponse.json({ error: "Please agree to being contacted about your enquiry." }, { status: 400 });
    }

    const income = Number(monthlyIncome);
    if (isNaN(income) || income <= 0) {
      return NextResponse.json({ error: "Please enter a valid monthly income." }, { status: 400 });
    }

    const first = String(firstName).trim();
    const last = String(lastName).trim();
    const name = `${first} ${last}`.trim();
    const safeAttribution = sanitizeAttribution(attribution);
    const clippedSessionActivity = clipSessionActivity(sessionActivity);
    const extra = {
      employmentType,
      ...(clippedSessionActivity ? { sessionActivity: clippedSessionActivity } : {}),
      pagePath: clip(pagePath, 200),
      formLocation: clip(formLocation, 20),
    };

    const saveQualifiedLead = async (cibilScore: number, totalOutstanding: number, overdueAmount: number) => {
      const leadId = await saveWebsiteLead({
        name,
        phone: phoneDigits,
        requirement: String(requirement).trim().slice(0, 100),
        netSalary: Math.round(income),
        city: clip(city, 80),
        extra,
        consent: {
          contact: true,
          shareWithLenders: !!consent.shareWithLenders,
          noticeVersion: consent.noticeVersion || null,
          recordedAt: new Date().toISOString(),
        },
        attribution: safeAttribution,
        source: "Amortas Contact Form",
        qualification: "qualified",
        cibilScore,
        totalOutstanding,
        overdueAmount,
        bureau: "crif_v1",
      });
      markCachedQualificationCompleted(phoneDigits);

      const leadRef = await writeLeadAnalytics({
        leadSource: "contact",
        attribution: safeAttribution,
        ga,
        consent: { contact: true, shareWithLenders: !!consent.shareWithLenders, noticeVersion: consent.noticeVersion },
      });

      if (meta?.consent === true && typeof meta.eventId === "string" && meta.eventId.length <= 64) {
        const h = request.headers;
        const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || undefined;
        const str = (v: unknown) => (typeof v === "string" && v.length <= 200 ? v : undefined);
        after(() =>
          sendMetaLead({
            eventId: meta.eventId,
            phone: phoneDigits,
            name,
            fbp: str(meta.fbp),
            fbc: str(meta.fbc),
            ip,
            userAgent: h.get("user-agent") || undefined,
            sourceUrl: str(meta.sourceUrl),
          })
        );
      }

      return NextResponse.json({ success: true, leadId, leadRef, qualified: true });
    };

    const junkResponse = (reason: Parameters<typeof junkReasonText>[0]) =>
      NextResponse.json({
        success: true,
        qualified: false,
        reason,
        message: junkReasonText(reason),
        whatsappText: junkWhatsAppText(first, reason),
      });

    if (!incomeQualifies(employmentType, income)) {
      try {
        await saveWebsiteLead({
          name,
          phone: phoneDigits,
          requirement: String(requirement).trim().slice(0, 100),
          netSalary: Math.round(income),
          city: clip(city, 80),
          extra,
          attribution: safeAttribution,
          source: "Amortas Contact Form",
          qualification: "junk",
          qualificationReason: "LOW_INCOME",
        });
      } catch (dbError) {
        console.error("Backend junk-lead save error:", dbError);
      }
      return junkResponse("LOW_INCOME");
    }

    // Automatic apply (the CRIF bureau pull below) is salaried-only: a self-employed applicant
    // is routed straight to Junk for manual review, with no bureau call made (and none billed).
    if (employmentType === "SELF_EMPLOYED") {
      try {
        await saveWebsiteLead({
          name,
          phone: phoneDigits,
          requirement: String(requirement).trim().slice(0, 100),
          netSalary: Math.round(income),
          city: clip(city, 80),
          extra,
          attribution: safeAttribution,
          source: "Amortas Contact Form",
          qualification: "junk",
          qualificationReason: "NOT_SALARIED",
        });
      } catch (dbError) {
        console.error("Backend junk-lead save error:", dbError);
      }
      return junkResponse("NOT_SALARIED");
    }

    // A repeat visit with the same number and employment answer: reuse the last bureau-based
    // verdict instead of billing CRIF again. A changed employment answer always falls through to
    // a fresh pull. The income gate is free, so it is never cached — only an actual bureau call is.
    const cached = getCachedQualification(phoneDigits, employmentType);
    if (cached) {
      if (cached.outcome === "qualified") {
        if (cached.completed) {
          // Already a real lead in the system — show the thank-you screen again, not a duplicate save.
          return NextResponse.json({ success: true, qualified: true, alreadySubmitted: true });
        }
        return saveQualifiedLead(cached.cibilScore!, cached.totalOutstanding!, cached.overdueAmount!);
      }
      if (cached.reason) return junkResponse(cached.reason);
    }

    // Auto-CRIF lead gating: name + mobile only. A provider failure (not a clean "no report")
    // gets one free retry — the client shows a warning and lets the visitor fix a typo or just
    // submit again — before we give up and route the lead to Junk.
    const qualification = await pullCrifAndQualify(first, last, phoneDigits, employmentType);
    const attemptNum = Number(attempt) || 1;

    if (qualification.outcome === "provider_error" && attemptNum < 2) {
      return NextResponse.json(
        {
          success: false,
          retryable: true,
          error: "We couldn't verify those details with the credit bureau. Please check your name and mobile number, then submit again.",
        },
        { status: 422 }
      );
    }

    if (qualification.outcome === "qualified") {
      setCachedQualification(phoneDigits, {
        outcome: "qualified",
        cibilScore: qualification.cibilScore,
        totalOutstanding: qualification.totalOutstanding,
        overdueAmount: qualification.overdueAmount,
        employmentType,
        completed: false,
      });
      return saveQualifiedLead(qualification.cibilScore, qualification.totalOutstanding, qualification.overdueAmount);
    }

    const reason = qualification.outcome === "junk" ? qualification.reason : ("PROVIDER_ERROR" as const);
    const { cibilScore, totalOutstanding, overdueAmount } = qualification.outcome === "junk" ? qualification : ({} as Record<string, never>);

    setCachedQualification(phoneDigits, { outcome: "junk", reason, cibilScore, totalOutstanding, overdueAmount, employmentType, completed: false });

    try {
      await saveWebsiteLead({
        name,
        phone: phoneDigits,
        requirement: String(requirement).trim().slice(0, 100),
        netSalary: Math.round(income),
        city: clip(city, 80),
        extra,
        attribution: safeAttribution,
        source: "Amortas Contact Form",
        qualification: "junk",
        qualificationReason: reason,
        cibilScore,
        totalOutstanding,
        overdueAmount,
        bureau: "crif_v1",
      });
    } catch (dbError) {
      console.error("Backend junk-lead save error:", dbError);
      // The visitor still gets their rejection explanation even if the save failed.
    }

    return junkResponse(reason);
  } catch (error) {
    console.error("Contact submit API error:", error);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
