import { saveWebsiteLead } from "@/lib/websiteLeads";
import { readLeadToken } from "@/lib/leadToken";
import { markCachedQualificationCompleted } from "@/lib/leadQualificationCache";
import { NextResponse, after } from "next/server";
import { sanitizeAttribution } from "@/lib/analytics/sanitizeAttribution";
import { writeLeadAnalytics } from "@/lib/analytics/leadAnalytics";
import { sendMetaLead } from "@/lib/meta/capi";

// Step 2 of the contact form: only reached after step 1's CRIF gate said "qualified". Takes the
// remaining details (requirement, salary, EMI, consent) and the signed token from step 1, and
// does the actual save — trusting the token's score/outstanding/overdue figures instead of
// re-pulling (and re-billing) CRIF.
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { token, requirement, netSalary, ongoingEmi, consent, attribution, ga, city, pagePath, formLocation, meta } = body;
    const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);

    const lead = readLeadToken(token);
    if (!lead) {
      return NextResponse.json(
        { error: "Your session has expired. Please start again from the top of the form.", expired: true },
        { status: 400 }
      );
    }

    // ongoingEmi may legitimately be 0 ("0 if none"), which is falsy — check for absence, not truthiness.
    if (!requirement || netSalary === undefined || netSalary === null || netSalary === "" || ongoingEmi === undefined || ongoingEmi === null || ongoingEmi === "") {
      return NextResponse.json({ error: "Required fields are missing." }, { status: 400 });
    }

    // "Being contacted about this enquiry" consent is mandatory — without it
    // we have no lawful basis to call the person back.
    if (!consent?.contact) {
      return NextResponse.json(
        { error: "Please agree to being contacted about your enquiry." },
        { status: 400 }
      );
    }

    const salary = Number(netSalary);
    if (isNaN(salary) || salary <= 45000) {
      return NextResponse.json({ error: "Net salary must be greater than ₹45,000." }, { status: 400 });
    }

    const emi = Number(ongoingEmi);
    if (isNaN(emi) || emi > salary * 0.8) {
      return NextResponse.json({ error: "Ongoing EMI cannot be greater than 80% of net salary." }, { status: 400 });
    }

    const name = `${lead.firstName} ${lead.lastName}`.trim();
    const safeAttribution = sanitizeAttribution(attribution);

    let leadId: string;
    try {
      leadId = await saveWebsiteLead({
        name,
        phone: lead.phone,
        requirement: String(requirement).trim().slice(0, 100),
        netSalary: Math.round(salary),
        ongoingEmi: Math.round(emi),
        city: clip(city, 80),
        extra: {
          employmentType: lead.employmentType,
          pagePath: clip(pagePath, 200),
          formLocation: clip(formLocation, 20),
        },
        consent: {
          contact: true,
          shareWithLenders: !!consent.shareWithLenders,
          noticeVersion: consent.noticeVersion || null,
          recordedAt: new Date().toISOString(),
        },
        attribution: safeAttribution,
        source: "Amortas Contact Form",
        qualification: "qualified",
        cibilScore: lead.cibilScore,
        totalOutstanding: lead.totalOutstanding,
        overdueAmount: lead.overdueAmount,
        bureau: lead.bureau,
      });
    } catch (dbError) {
      console.error("Backend lead save error:", dbError);
      return NextResponse.json(
        { error: "We could not save your request. Please try again." },
        { status: 500 }
      );
    }

    // So a repeat visit with this number shows the thank-you screen again instead of a second step 2.
    markCachedQualificationCompleted(lead.phone);

    // A PII-free copy, safe to export to BigQuery and join against GA4 events on ga_client_id.
    const leadRef = await writeLeadAnalytics({
      leadSource: "contact",
      attribution: safeAttribution,
      ga,
      consent: { contact: true, shareWithLenders: !!consent.shareWithLenders, noticeVersion: consent.noticeVersion },
    });

    // Meta Conversions API: this is always a qualified lead by the time step 2 saves (step 1
    // already gated it), so send it whenever the visitor accepted ad measurement.
    if (meta?.consent === true && typeof meta.eventId === "string" && meta.eventId.length <= 64) {
      const h = request.headers;
      const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || undefined;
      const str = (v: unknown) => (typeof v === "string" && v.length <= 200 ? v : undefined);
      after(() =>
        sendMetaLead({
          eventId: meta.eventId,
          phone: lead.phone,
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
  } catch (error) {
    console.error("Contact step2 API error:", error);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
