import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { DebtConsolidationAdsLanding } from "@/components/DebtConsolidationAdsLanding";

// Meta (Facebook/Instagram) Ads landing page for debt consolidation: noindex (it exists only for
// paid traffic — the long-form /debt-consolidation page is the one meant to rank organically, and
// letting both into the index would just be duplicate content).
export const metadata: Metadata = buildMetadata({
  title: "Debt Consolidation Loan in India {year}",
  description:
    "Merge personal loans, card dues and app loans into one lower EMI. Compare debt consolidation options for {year} and a debt-free {nextYear}.",
  path: "/debt-consolidation-meta-ads",
  noindex: true,
});

export default function DebtConsolidationMetaAdsPage() {
  return <DebtConsolidationAdsLanding />;
}
