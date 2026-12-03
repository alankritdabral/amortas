/** No "use client" here, deliberately: both the browser Pixel bootstrap
 * (components/analytics/TrackingLoader.tsx, lib/meta/client.ts) and the
 * server-side Conversions API call (lib/meta/capi.ts) need this same literal,
 * so neither can drift to a different Pixel ID. */
export const META_PIXEL_ID = "1194449116344351";
