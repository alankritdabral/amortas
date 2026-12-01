import { NextResponse } from "next/server";
import { writeLeadAnalytics } from "@/lib/analytics/leadAnalytics";
import { checkRateLimit } from "@/lib/analytics/rateLimit";
import { sanitizeAttribution } from "@/lib/analytics/sanitizeAttribution";
import { OTP_PROOF_COOKIE, otpProofMatches } from "@/lib/otpProof";
import { saveWebsiteLead } from "@/lib/websiteLeads";
import type { NextRequest } from "next/server";

/**
 * Writes the PII-free lead_analytics copy for the eligibility flow. The
 * eligibility form writes its own (PII-containing) credit_reports document
 * straight from the client via the Firebase client SDK, so — unlike contact
 * and calculator-lead, which already go through a server route — it has no
 * existing server-side step to piggyback this on. Called once, right after
 * OTP verification succeeds (plans/01-…/Phase 5).
 */
export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const allowed = await checkRateLimit(`lead-event:${ip}`, 20, 600);
    if (!allowed) {
      return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 });
    }

    const body = await request.json();
    const { attribution, ga, consent } = body;

    if (!consent?.contact) {
      return NextResponse.json({ error: "Missing required consent." }, { status: 400 });
    }

    // Save the enquiry itself (name + verified mobile) BEFORE any bureau pull, so a bureau
    // outage can never lose it. Needs the OTP proof cookie for that mobile. A failed save is
    // reported (leadSaved: false) but does not block the customer from continuing.
    let leadId: string | null = null;
    const phone = String(body.mobile ?? "").replace(/\D/g, "").slice(-10);
    if (phone && otpProofMatches(request.cookies.get(OTP_PROOF_COOKIE)?.value, phone)) {
      try {
        leadId = await saveWebsiteLead({
          name: String(body.name || "").trim().slice(0, 200) || "Website Customer",
          phone,
          requirement: "Credit profile check",
          source: "Amortas Eligibility (OTP verified)",
          consent: {
            contact: true,
            shareWithLenders: !!consent.shareWithLenders,
            noticeVersion: consent.noticeVersion || null,
            recordedAt: new Date().toISOString(),
          },
          attribution: sanitizeAttribution(attribution),
          extra: { stage: "otp_verified" },
        });
      } catch (e) {
        console.error("[lead-event] lead save failed", e instanceof Error ? e.message : e);
      }
    }

    const leadAnalyticsRef = await writeLeadAnalytics({
      leadSource: "eligibility",
      attribution,
      ga,
      consent: { contact: true, shareWithLenders: !!consent.shareWithLenders, noticeVersion: consent.noticeVersion },
    });

    return NextResponse.json({ success: true, leadAnalyticsRef, leadSaved: !!leadId, leadId });
  } catch (error) {
    console.error("[lead-event] error", error);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
