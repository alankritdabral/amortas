import { parseBureauData } from "@/lib/bureauParsers";

/**
 * Lead-qualification thresholds for the auto-CRIF-gated contact form. A submission only becomes
 * a staff-visible lead when the person's CRIF report clears all three; otherwise it is saved as a
 * junk lead (see website-leads service) instead of being assigned to an employee.
 */
export const MIN_CIBIL_SCORE = 670;
export const MIN_TOTAL_OUTSTANDING = 100000;

export type JunkReason = "NO_REPORT" | "LOW_SCORE" | "LOW_OUTSTANDING" | "HAS_OVERDUE" | "NOT_SALARIED" | "PROVIDER_ERROR";

export type RuleBasedQualification =
  | { outcome: "qualified"; cibilScore: number; totalOutstanding: number; overdueAmount: number }
  | { outcome: "junk"; reason: JunkReason; cibilScore?: number; totalOutstanding?: number; overdueAmount?: number };

export type CrifQualification = RuleBasedQualification | { outcome: "provider_error" };

/**
 * The same qualification rules the auto-CRIF contact form uses, as a pure function over an
 * already-parsed report — shared with EligibilityForm, which pulls its own report (any of
 * Experian/CRIF/TransUnion, already normalized by parseBureauData) instead of calling CRIF itself.
 */
export function classifyQualification(opts: {
  hasReport: boolean;
  score: number;
  totalOutstanding: number;
  overdueAmount: number;
  employmentType: "SALARIED" | "SELF_EMPLOYED";
}): RuleBasedQualification {
  const { hasReport, score, totalOutstanding, overdueAmount, employmentType } = opts;
  if (!hasReport) return { outcome: "junk", reason: "NO_REPORT" };
  if (score <= MIN_CIBIL_SCORE) return { outcome: "junk", reason: "LOW_SCORE", cibilScore: score, totalOutstanding, overdueAmount };
  if (totalOutstanding <= MIN_TOTAL_OUTSTANDING) return { outcome: "junk", reason: "LOW_OUTSTANDING", cibilScore: score, totalOutstanding, overdueAmount };
  if (overdueAmount > 0) return { outcome: "junk", reason: "HAS_OVERDUE", cibilScore: score, totalOutstanding, overdueAmount };
  if (employmentType !== "SALARIED") return { outcome: "junk", reason: "NOT_SALARIED", cibilScore: score, totalOutstanding, overdueAmount };
  return { outcome: "qualified", cibilScore: score, totalOutstanding, overdueAmount };
}

/**
 * Pulls a CRIF score report by name + mobile only (no PAN/DOB — same payload shape
 * EligibilityForm already sends for "crif_v1") and classifies the result against the bureau
 * thresholds, then against the stated employment type ("automatic apply" is salaried-only).
 * Never throws: any provider failure (timeout, 5xx, malformed response) comes back as
 * `{ outcome: "provider_error" }` so the caller can decide whether to retry or give up.
 */
export async function pullCrifAndQualify(
  firstName: string,
  lastName: string,
  mobile: string,
  employmentType: "SALARIED" | "SELF_EMPLOYED",
): Promise<CrifQualification> {
  const apiId = process.env.IDSPAY_API_ID;
  const apiKey = process.env.IDSPAY_API_KEY;
  const tokenId = process.env.IDSPAY_TOKEN_ID;
  if (!apiId || !apiKey || !tokenId) {
    console.error("[crifLead] IDSPay credentials are not configured on the server.");
    return { outcome: "provider_error" };
  }

  let data: any;
  try {
    const res = await fetch("https://javabackend.idspay.in/api/v1/prod/crif/Credit-ScoreV4", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_id: apiId,
        api_key: apiKey,
        token_id: tokenId,
        first_name: firstName,
        last_name: lastName,
        mobile_no: mobile,
        name_lookup: 0,
      }),
      signal: AbortSignal.timeout(20000),
    });
    data = await res.json().catch(() => null);
    if (!data) return { outcome: "provider_error" };

    const ok = res.ok && data.status_code !== undefined ? data.status_code < 400 : res.ok;
    const providerSaysOk = data.status?.type === "success" || data.success === true || ok;
    if (!providerSaysOk) return { outcome: "provider_error" };
  } catch (err) {
    console.error("[crifLead] pull failed", (err as Error)?.name, (err as Error)?.message);
    return { outcome: "provider_error" };
  }

  const payload = data.data ?? data;
  let parsed;
  try {
    parsed = parseBureauData("crif_v1", payload);
  } catch (err) {
    console.error("[crifLead] parse failed", (err as Error)?.message);
    return { outcome: "provider_error" };
  }

  const score = Number(payload?.credit_score ?? parsed.personalInfo?.score ?? 0) || 0;
  const hasReport = Boolean(parsed.accountSummary || parsed.personalInfo?.score);
  if (!hasReport) return { outcome: "junk", reason: "NO_REPORT" };

  const totalOutstanding = parsed.accountSummary?.currentBalance ?? 0;
  const overdueAmount = parsed.accountSummary?.overdueBalance ?? 0;

  return classifyQualification({ hasReport, score, totalOutstanding, overdueAmount, employmentType });
}
