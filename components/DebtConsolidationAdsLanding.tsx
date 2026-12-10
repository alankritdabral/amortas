import { ProductHero } from "@/components/ProductHero";
import { PageIntro, PageProof } from "@/components/page-sections/PageSections";

/**
 * Shared body for the debt-consolidation paid-traffic landing pages
 * (/debt-consolidation-google-ads, /debt-consolidation-meta-ads): just the
 * hero (headline + the click-through lead wizard) plus a short trust strip
 * and FAQ — no explainer, calculator or second lead form. One clear path to
 * convert is the point of a paid landing page; the full /debt-consolidation
 * page still carries the long-form content for organic visitors.
 */
export function DebtConsolidationAdsLanding() {
  return (
    <div className="min-h-screen bg-white">
      <ProductHero
        title="Too many EMIs? Let's turn them into one."
        body="Stop juggling due dates and high card interest. See whether combining your loans and cards into one plan could lower what you pay each month."
        cta="Check Eligibility"
        href="/eligibility"
        points={["Free assessment", "One due date, one payment", "Honest answer, even if it isn't worth it"]}
        formVariant="page"
      />
      <PageIntro page="debt-consolidation" />
      <PageProof page="debt-consolidation" />
    </div>
  );
}
