import { NextRequest, NextResponse } from "next/server";
import { saveWebsiteLead, websiteLeadExists } from "@/lib/websiteLeads";
import { OTP_PROOF_COOKIE, otpProofMatches } from "@/lib/otpProof";
import { sanitizeAttribution } from "@/lib/analytics/sanitizeAttribution";
import { saveAutoGateReport, type JunkReason } from "@/lib/crifLead";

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
 * Saves a non-qualifying EligibilityForm pull as a Junk lead (same bucket the auto-CRIF contact
 * form uses) instead of a full credit-report record — the visitor still sees their report, but
 * nothing is assigned to staff as a normal lead. Only for a visitor who verified the OTP.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, mobile, reason, cibilScore, totalOutstanding, overdueAmount, bureau, raw_api_data, consent, attribution, pagePath, sessionActivity } = body;

    if (!mobile || !reason) {
      return NextResponse.json({ success: false, error: "mobile and reason are required" }, { status: 400 });
    }
    if (!otpProofMatches(req.cookies.get(OTP_PROOF_COOKIE)?.value, mobile)) {
      return NextResponse.json({ success: false, error: "Mobile number is not verified." }, { status: 401 });
    }

    // PROVIDER_ERROR is the bureau-outage safety net (see EligibilityForm) and can fire on a
    // retry — check first so it never creates a second row for the same customer. The ordinary
    // rule-based reasons don't need this: they come from one classification per pull.
    if (reason === "PROVIDER_ERROR" && (await websiteLeadExists(String(mobile)))) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const extra: Record<string, unknown> = {};
    if (typeof pagePath === "string" && pagePath.trim()) extra.pagePath = pagePath.trim().slice(0, 200);
    if (sessionActivity) extra.sessionActivity = clipSessionActivity(sessionActivity);

    const id = await saveWebsiteLead({
      name: String(name || "").trim() || "Website Customer",
      phone: String(mobile),
      source: "Amortas Eligibility Checker",
      qualification: "junk",
      qualificationReason: String(reason) as JunkReason,
      cibilScore: typeof cibilScore === "number" ? cibilScore : undefined,
      totalOutstanding: typeof totalOutstanding === "number" ? totalOutstanding : undefined,
      overdueAmount: typeof overdueAmount === "number" ? overdueAmount : undefined,
      bureau: bureau ? String(bureau) : undefined,
      extra: Object.keys(extra).length ? extra : undefined,
      consent: consent ? { ...consent, recordedAt: new Date().toISOString() } : undefined,
      attribution: sanitizeAttribution(attribution),
    });

    // Save the full report too, while we still have it, so staff can open it from the dashboard
    // even though this pull didn't qualify as a normal lead. Awaited: see saveAutoGateReport.
    if (raw_api_data) {
      await saveAutoGateReport(
        String(name || "").trim() || "Website Customer",
        String(mobile),
        raw_api_data,
        typeof cibilScore === "number" ? cibilScore : 0,
        bureau ? String(bureau) : undefined,
      );
    }

    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error("[credit-report/junk]", err?.message || err);
    return NextResponse.json({ success: false, error: "Could not save." }, { status: 500 });
  }
}
