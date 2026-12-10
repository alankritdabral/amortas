import type { JunkReason } from "@/lib/crifLead";

/**
 * Visitor-facing copy for a lead that did not clear the auto-CRIF gate. Shown on the contact
 * page itself (same URL — never a redirect) alongside a WhatsApp CTA, so the person still has a
 * manual path forward instead of a dead end.
 */
const REASON_TEXT: Record<JunkReason, string> = {
  NO_REPORT: "we couldn't find enough credit history on your mobile number to auto-approve this",
  LOW_SCORE: "your current credit score is below what we need to auto-approve this",
  LOW_OUTSTANDING: "automatic approval needs a minimum existing loan/credit balance, and yours is currently below that",
  HAS_OVERDUE: "there's an overdue amount on one of your existing accounts, which blocks automatic approval",
  LOW_INCOME: "automatic approval needs a minimum monthly income for your employment type, and yours is currently below that",
  NOT_SALARIED: "automatic approval through this form is currently only available for salaried applicants",
  PROVIDER_ERROR: "we couldn't verify your details with the credit bureau",
};

export function junkReasonText(reason: JunkReason): string {
  return REASON_TEXT[reason] ?? "we couldn't auto-approve this";
}

/** Prefilled text for the "Chat on WhatsApp" button, routed via /whatsapp-chat. */
export function junkWhatsAppText(firstName: string, reason: JunkReason): string {
  const name = firstName.trim() || "there";
  return `Hi, I'm ${name}. I tried the automatic apply on the website, but it said ${junkReasonText(reason)}. Can you help me with this manually?`;
}
