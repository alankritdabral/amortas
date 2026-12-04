import { saveWebsiteLead } from "@/lib/websiteLeads";
import { pullCrifAndQualify } from "@/lib/crifLead";
import { createLeadToken } from "@/lib/leadToken";
import { junkReasonText, junkWhatsAppText } from "@/lib/junkCopy";
import { getCachedQualification, setCachedQualification } from "@/lib/leadQualificationCache";
import { NextResponse } from "next/server";
import { sanitizeAttribution } from "@/lib/analytics/sanitizeAttribution";

// Step 1 of the contact form: name, mobile, employment type. Runs the auto-CRIF gate (score,
// outstanding, overdue, salaried-only) with no PAN/DOB/OTP and no consent checkbox. A qualified
// visitor gets a signed token for step 2 (remaining details); everyone else is saved as a Junk
// lead right here and shown why, with a WhatsApp fallback — the page itself never redirects.
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { firstName, lastName, phone, employmentType, attribution, city, pagePath, formLocation, attempt } = body;
    const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);

    if (!firstName || !lastName || !phone || (employmentType !== "SALARIED" && employmentType !== "SELF_EMPLOYED")) {
      return NextResponse.json({ error: "Required fields are missing." }, { status: 400 });
    }

    const phoneDigits = String(phone).replace(/[\s-]/g, "").replace(/^(\+91|0)/, "");
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      return NextResponse.json({ error: "Please enter a valid 10-digit Indian mobile number." }, { status: 400 });
    }

    const first = String(firstName).trim();
    const last = String(lastName).trim();
    const name = `${first} ${last}`.trim();

    // A repeat visit with the same number and employment answer: reuse the last verdict instead
    // of billing CRIF again. A changed employment answer always falls through to a fresh pull.
    const cached = getCachedQualification(phoneDigits, employmentType);
    if (cached) {
      if (cached.outcome === "qualified") {
        if (cached.completed) {
          // Already a real lead in the system — show the thank-you screen again, not step 2.
          return NextResponse.json({ success: true, qualified: true, alreadySubmitted: true });
        }
        const token = createLeadToken({
          firstName: first,
          lastName: last,
          phone: phoneDigits,
          employmentType,
          bureau: "crif_v1",
          cibilScore: cached.cibilScore!,
          totalOutstanding: cached.totalOutstanding!,
          overdueAmount: cached.overdueAmount!,
        });
        return NextResponse.json({ success: true, qualified: true, token });
      }
      return NextResponse.json({
        success: true,
        qualified: false,
        reason: cached.reason,
        message: cached.reason ? junkReasonText(cached.reason) : undefined,
        whatsappText: junkWhatsAppText(first, cached.reason ?? "PROVIDER_ERROR"),
      });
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

    const qualified = qualification.outcome === "qualified";
    const reason = qualification.outcome === "junk" ? qualification.reason : qualification.outcome === "provider_error" ? "PROVIDER_ERROR" as const : undefined;
    const cibilScore = "cibilScore" in qualification ? qualification.cibilScore : undefined;
    const totalOutstanding = "totalOutstanding" in qualification ? qualification.totalOutstanding : undefined;
    const overdueAmount = "overdueAmount" in qualification ? qualification.overdueAmount : undefined;

    const safeAttribution = sanitizeAttribution(attribution);
    const extra = {
      employmentType,
      pagePath: clip(pagePath, 200),
      formLocation: clip(formLocation, 20),
    };

    if (qualified) {
      setCachedQualification(phoneDigits, { outcome: "qualified", cibilScore, totalOutstanding, overdueAmount, employmentType, completed: false });
      const token = createLeadToken({
        firstName: first,
        lastName: last,
        phone: phoneDigits,
        employmentType,
        bureau: "crif_v1",
        cibilScore: cibilScore!,
        totalOutstanding: totalOutstanding!,
        overdueAmount: overdueAmount!,
      });
      return NextResponse.json({ success: true, qualified: true, token });
    }

    setCachedQualification(phoneDigits, { outcome: "junk", reason, cibilScore, totalOutstanding, overdueAmount, employmentType, completed: false });

    // Not eligible for automatic apply: save the Junk lead now (so staff can still see it), and
    // tell the visitor why, right here, with a WhatsApp fallback — never a redirect.
    try {
      await saveWebsiteLead({
        name,
        phone: phoneDigits,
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

    return NextResponse.json({
      success: true,
      qualified: false,
      reason,
      message: reason ? junkReasonText(reason) : undefined,
      whatsappText: junkWhatsAppText(first, reason ?? "PROVIDER_ERROR"),
    });
  } catch (error) {
    console.error("Contact step1 API error:", error);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
