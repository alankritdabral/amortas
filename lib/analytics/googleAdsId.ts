/**
 * Google Ads conversion tracking ID (AW-...), separate from GA4 (lib/analytics/gaId.ts)
 * and GTM (lib/analytics/gtmId.ts). Configured on the same shared gtag.js load in app/layout.tsx.
 */
export const GOOGLE_ADS_ID = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID || "AW-18603780067";
