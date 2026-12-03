import { saveWebsiteLead } from "@/lib/websiteLeads";
import { NextResponse, after } from "next/server";
import { sanitizeAttribution } from "@/lib/analytics/sanitizeAttribution";
import { writeLeadAnalytics } from "@/lib/analytics/leadAnalytics";
import { sendMetaLead } from "@/lib/meta/capi";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { name, phone, requirement, consent, netSalary, ongoingEmi, attribution, ga, city, pagePath, formLocation, loanAmount, employmentType, meta } = body;
    const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);

    if (!name || !phone || !requirement || !netSalary || !ongoingEmi) {
      return NextResponse.json(
        { error: "Required fields are missing." },
        { status: 400 }
      );
    }

    const phoneDigits = String(phone).replace(/[\s-]/g, "").replace(/^(\+91|0)/, "");
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      return NextResponse.json({ error: "Please enter a valid 10-digit Indian mobile number." }, { status: 400 });
    }

    // "Being contacted about this enquiry" consent is mandatory — without it
    // we have no lawful basis to call the person back. Sharing the lead with
    // partner lenders is a separate, optional choice (RBI Digital Lending
    // Directions 2025, para 12(iv): explicit consent per third party).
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

    // Save to the backend (RDS). The staff dashboard reads it from there: admins assign each
    // customer to one employee, and employees only see customers assigned to them. There is no
    // email fallback, so a failed save must fail the request — otherwise the customer would see
    // "success" for a lead nobody can ever see.
    const safeAttribution = sanitizeAttribution(attribution);
    let leadId: string;
    try {
      leadId = await saveWebsiteLead({
        name,
        phone: phoneDigits,
        requirement: String(requirement).trim().slice(0, 100),
        city: clip(city, 80),
        extra: {
          pagePath: clip(pagePath, 200),
          formLocation: clip(formLocation, 20),
          loanAmount: clip(loanAmount, 40),
          employmentType: clip(employmentType, 20),
        },
        netSalary: Math.round(salary),
        ongoingEmi: Math.round(emi),
        consent: {
          contact: true,
          shareWithLenders: !!consent.shareWithLenders,
          noticeVersion: consent.noticeVersion || null,
          recordedAt: new Date().toISOString(),
        },
        attribution: safeAttribution,
        source: "Amortas Contact Form",
      });
    } catch (dbError) {
      console.error("Backend lead save error:", dbError);
      return NextResponse.json(
        { error: "We could not save your request. Please try again." },
        { status: 500 }
      );
    }

    // A PII-free copy, safe to export to BigQuery and join against GA4
    // events on ga_client_id (plans/01-…/Phase 5 and 7).
    const leadRef = await writeLeadAnalytics({
      leadSource: "contact",
      attribution: safeAttribution,
      ga,
      consent: { contact: true, shareWithLenders: !!consent.shareWithLenders, noticeVersion: consent.noticeVersion },
    });

    // Meta Conversions API: only when the visitor accepted ad measurement (client says so), and
    // after the response so it adds no latency. Fire-and-forget; a failure never affects the lead.
    if (meta?.consent === true && typeof meta.eventId === "string" && meta.eventId.length <= 64) {
      const h = request.headers;
      const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || undefined;
      const str = (v: unknown) => (typeof v === "string" && v.length <= 200 ? v : undefined);
      after(() =>
        sendMetaLead({
          eventId: meta.eventId,
          phone: phoneDigits,
          name: String(name),
          fbp: str(meta.fbp),
          fbc: str(meta.fbc),
          ip,
          userAgent: h.get("user-agent") || undefined,
          sourceUrl: str(meta.sourceUrl),
        })
      );
    }

    return NextResponse.json({
      success: true,
      leadId,
      leadRef,
    });
  } catch (error) {
    console.error("Contact API error:", error);
    return NextResponse.json(
      { error: "Something went wrong." },
      { status: 500 }
    );
  }
}
