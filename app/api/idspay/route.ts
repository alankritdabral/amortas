import { NextRequest, NextResponse } from "next/server";

/** Redacts anything that looks like a PAN, a mobile/long number or an email, and caps the length. */
function scrub(value: unknown): string {
  return String(value ?? "")
    .replace(/[A-Z]{5}[0-9]{4}[A-Z]/gi, "[PAN]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[EMAIL]")
    .replace(/\d{6,}/g, "[NUM]")
    .slice(0, 300);
}

/**
 * Sanitized provider diagnostic (shows in Vercel runtime logs): which bureau, HTTP status, the
 * provider's own code/message and the NAMES of fields it complained about. Never the request
 * body, credentials or customer values.
 */
function logProviderFailure(bureau: string, status: number, durationMs: number, data: unknown) {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, any>;
  const errs = d.errors ?? d.error ?? d.data?.errors;
  const fieldNames = errs && typeof errs === "object" ? Object.keys(errs).slice(0, 20) : [];
  console.error(
    "[idspay] provider failure " +
      JSON.stringify({
        bureau,
        http_status: status,
        provider_status_code: d.status_code ?? null,
        provider_message_code: scrub(d.message_code),
        provider_message: scrub(d.message ?? (typeof errs === "string" ? errs : d.details)),
        provider_request_id: scrub(d.request_id ?? d.requestId ?? d.txn_id ?? ""),
        validation_fields: fieldNames,
        top_level_keys: Object.keys(d).slice(0, 20),
        duration_ms: durationMs,
      }),
  );
}

export async function POST(req: NextRequest) {
  try {
    const { bureau, bodyPayload } = await req.json();

    if (!bureau || !bodyPayload) {
      return NextResponse.json(
        { error: "Missing bureau or bodyPayload" },
        { status: 400 }
      );
    }

    const apiId = process.env.IDSPAY_API_ID;
    const apiKey = process.env.IDSPAY_API_KEY;
    const tokenId = process.env.IDSPAY_TOKEN_ID;

    if (!apiId || !apiKey || !tokenId) {
      console.error("[idspay] credentials missing", { apiId: !!apiId, apiKey: !!apiKey, tokenId: !!tokenId });
      return NextResponse.json(
        { error: "IDSPay API credentials are not configured on the server." },
        { status: 500 }
      );
    }

    let endpoint = "";
    const finalPayload = {
      api_id: apiId,
      api_key: apiKey,
      token_id: tokenId,
      ...bodyPayload
    };

    if (bureau.startsWith("v1")) {
      // TransUnion (CIBIL)
      endpoint = "https://javabackend.idspay.in/api/v1/prod/srv5/transunion-Score-Hybrid";
    } else if (bureau.startsWith("crif")) {
      // CRIF
      endpoint = "https://javabackend.idspay.in/api/v1/prod/crif/Credit-ScoreV4";
    } else if (bureau.startsWith("experian")) {
      // Experian
      endpoint = "https://javabackend.idspay.in/api/v1/prod/srv2/credit-report/experian";
    } else {
      return NextResponse.json(
        { error: "Unsupported bureau format." },
        { status: 400 }
      );
    }

    const startedAt = Date.now();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(finalPayload),
    });

    const contentType = res.headers.get("content-type");
    if (contentType && contentType.indexOf("application/json") !== -1) {
      const data = await res.json();
      if (!res.ok || data?.status_code >= 400) logProviderFailure(bureau, res.status, Date.now() - startedAt, data);
      return NextResponse.json(data, { status: res.status });
    } else {
      const text = await res.text();
      logProviderFailure(bureau, res.status, Date.now() - startedAt, { message: "non-JSON response", details: text });
      return NextResponse.json({ error: "Invalid response from IDSPay", details: text }, { status: res.status });
    }

  } catch (error: any) {
    console.error("[idspay] proxy error", error?.name, scrub(error?.message));
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
