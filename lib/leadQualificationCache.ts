import type { JunkReason } from "@/lib/crifLead";

/**
 * Remembers each phone number's last CRIF-gate outcome for a day, so a visitor who re-opens the
 * form (or just double-submits) doesn't trigger a second billed CRIF pull, and so a qualified
 * visitor who already finished step 2 isn't asked to do it again or saved as a duplicate lead.
 *
 * Best-effort, in-memory, per server instance — same tradeoff the WhatsApp roster cache in
 * app/whatsapp-chat/route.ts makes. A cold start or a different instance just means one more
 * CRIF pull; it never produces a wrong answer, only an occasional avoidable one.
 */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export type CachedQualification = {
  outcome: "qualified" | "junk";
  reason?: JunkReason;
  cibilScore?: number;
  totalOutstanding?: number;
  overdueAmount?: number;
  employmentType: "SALARIED" | "SELF_EMPLOYED";
  /** True once step 2 has actually saved this qualified visitor as a lead. */
  completed: boolean;
  expiresAt: number;
};

const cache = new Map<string, CachedQualification>();

/** Only returned when the cached employment type matches what the visitor just submitted — a
 *  changed answer (e.g. self-employed → salaried) always gets a fresh CRIF-based decision. */
export function getCachedQualification(phone: string, employmentType: "SALARIED" | "SELF_EMPLOYED"): CachedQualification | null {
  const entry = cache.get(phone);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt || entry.employmentType !== employmentType) {
    cache.delete(phone);
    return null;
  }
  return entry;
}

export function setCachedQualification(phone: string, data: Omit<CachedQualification, "expiresAt">): void {
  cache.set(phone, { ...data, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function markCachedQualificationCompleted(phone: string): void {
  const entry = cache.get(phone);
  if (entry) entry.completed = true;
}
