import crypto from "crypto";

/**
 * Carries step 1's verified CRIF result into step 2 of the contact form, so the final save can
 * trust the score/outstanding/overdue figures without the client being able to forge a
 * "qualified" outcome, and without a second (billed) CRIF pull.
 *
 * Token: "<base64url JSON payload>.<expiry ms>.<HMAC-SHA256 of the first two parts>", signed with
 * HMAC_SECRET (same key and pattern as otpProof.ts).
 */
const LEAD_TOKEN_TTL_SECONDS = 30 * 60;

export type LeadTokenPayload = {
  firstName: string;
  lastName: string;
  phone: string;
  employmentType: "SALARIED" | "SELF_EMPLOYED";
  bureau: string;
  cibilScore: number;
  totalOutstanding: number;
  overdueAmount: number;
};

function sign(payload: string): string {
  const secret = process.env.HMAC_SECRET;
  if (!secret) throw new Error("HMAC_SECRET is not configured");
  return crypto.createHmac("sha256", secret).update(`lead-token:${payload}`).digest("hex");
}

export function createLeadToken(data: LeadTokenPayload, now = Date.now()): string {
  const encoded = Buffer.from(JSON.stringify(data)).toString("base64url");
  const payload = `${encoded}.${now + LEAD_TOKEN_TTL_SECONDS * 1000}`;
  return `${payload}.${sign(payload)}`;
}

/** The verified step-1 data, or null when the token is missing, forged, malformed or expired. */
export function readLeadToken(token: string | undefined | null, now = Date.now()): LeadTokenPayload | null {
  if (!token) return null;
  const [encoded, expiry, signature] = token.split(".");
  if (!encoded || !expiry || !signature) return null;

  let expected: string;
  try {
    expected = sign(`${encoded}.${expiry}`);
  } catch {
    return null;
  }
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (!(Number(expiry) > now)) return null;

  try {
    const data = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!data || typeof data !== "object" || typeof data.phone !== "string") return null;
    return data as LeadTokenPayload;
  } catch {
    return null;
  }
}
