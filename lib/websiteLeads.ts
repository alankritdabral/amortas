import { backendRequest } from "./backendApi";

/**
 * Stores one website enquiry in RDS through the backend. Staff see it in the dashboard, grouped
 * with the same customer's other enquiries and credit reports (matched on phone number).
 * Server-side only. Throws when the backend is unconfigured or unreachable.
 */
export async function saveWebsiteLead(lead: {
  name: string;
  phone: string;
  requirement?: string;
  netSalary?: number;
  ongoingEmi?: number;
  city?: string;
  source: string;
  consent?: unknown;
  attribution?: unknown;
  extra?: unknown;
  /** Auto-CRIF lead gating (contact form): the pulled report's score/balances and the verdict. */
  qualification?: "qualified" | "junk";
  qualificationReason?: string;
  cibilScore?: number;
  totalOutstanding?: number;
  overdueAmount?: number;
  bureau?: string;
}): Promise<string> {
  const saved = await backendRequest<{ id: string }>("POST", "", {
    basePath: "/internal/website-leads",
    body: lead,
  });
  return saved.id;
}

/**
 * Whether we already hold any enquiry (lead or credit report) for this phone number. Used before
 * a safety-net save (e.g. the eligibility checker's bureau-outage fallback) so a retry never
 * creates a second row for the same customer.
 */
export async function websiteLeadExists(phone: string): Promise<boolean> {
  const found = await backendRequest<{ customers: unknown[] }>("GET", "", {
    basePath: "/internal/website-leads",
    query: { key: phone },
  });
  return (found.customers?.length ?? 0) > 0;
}
