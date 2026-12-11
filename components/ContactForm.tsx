"use client";

import React, { useState, useEffect, useRef, useId } from "react";
import { usePathname } from "next/navigation";
import {
  Loader2,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Lock,
  Check,
  CheckCheck,
  MessageCircle,
  Briefcase,
  Headset,
  User,
  Zap,
  Shield,
  Coins,
  Layers,
  Percent,
  Banknote,
  CreditCard,
  ShieldCheck,
  ArrowUpRight,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { LogoMark } from "@/components/Logo";
import { WhatsAppChatLink } from "@/components/WhatsAppChatLink";
import { NOTICE_VERSION } from "@/lib/consent";
import { track, setJourneyStage } from "@/lib/analytics/track";
import { getAttribution } from "@/lib/analytics/attribution";
import { getSessionActivity } from "@/lib/analytics/sessionActivity";
import { getGaIds } from "@/lib/analytics/ids";
import { GA_ID } from "@/lib/analytics/gaId";
import { setClarityTag } from "@/lib/analytics/clarityTags";
import { metaAllowed, metaBrowserIds, newEventId, trackMeta } from "@/lib/meta/client";
import { QUICK_REQUIREMENTS, requirementForPath, needFromSearch } from "@/lib/helpDefaults";

type Props = {
  /** "home" and "page" are the full-size layouts; "card" is the compact white card used in heroes and mid-page bands. */
  variant?: "home" | "page" | "card";
  /** Where on the page this copy sits, so analytics can tell several forms on one page apart. */
  location?: "hero" | "contact_form";
  /** Preselects "What can we help you with?". Falls back to the page's own default (lib/helpDefaults). */
  defaultRequirement?: string;
  /** City page the visitor is on, sent with the lead. */
  city?: string;
};

type EmploymentType = "" | "SALARIED" | "SELF_EMPLOYED";
type WizardStep = "employment" | "income" | "requirement" | "details";
type Phase = "wizard" | "junk" | "success";

const STEP_ORDER: WizardStep[] = ["employment", "income", "requirement", "details"];
const STEP_LABEL: Record<WizardStep, string> = {
  employment: "Profile",
  income: "Income",
  requirement: "Purpose",
  details: "Submit",
};
const STEP_TITLE: Record<WizardStep, string> = {
  employment: "Tell us about yourself",
  income: "What is your monthly salary?",
  requirement: "How can Amortas help you?",
  details: "Just a few more details",
};
const STEP_SUBTITLE: Record<WizardStep, string> = {
  employment: "So we can show you the right loan options.",
  income: "Enter your in-hand (net) monthly income.",
  requirement: "Choose what you are looking for.",
  details: "So our team can get in touch with the best options.",
};

/** External DSA/partner lenders offered as alternatives on the "not auto-approved" screen, each
 *  link carrying this site's own partner/UTM tags. */
const PARTNER_OPTIONS = [
  {
    name: "Poonawalla Fincorp",
    logo: "/img/partners/poonawalla-fincorp.png",
    logoWidth: 235,
    logoHeight: 57,
    href: "https://instant-pocket-loan.poonawallafincorp.com/?redirectto=primepl&utm_DSA_Code=PDL00610&UTM_Partner_Name=DSA_PORTRO_FINANCIAL_ADVISORS_PVT_LTD&UTM_Partner_AgentCode=arhan.poonawala2@gmail.com&UTM_SM_Name=abdul.roomy@poonawallafincorp.com",
  },
  {
    name: "Unity Bank",
    logo: "/img/partners/unity-bank.png",
    logoWidth: 266,
    logoHeight: 57,
    href: "https://loan.unity.bank.in/LoanPortalPG/?utm_source=Partner&utm_medium=CreditExpert&utm_campaign=CreditExpert",
  },
];

/** Icon + helper copy for each quick-wizard requirement card, keyed by its QUICK_REQUIREMENTS value. */
const REQUIREMENT_META: Record<string, { icon: React.ElementType; blurb: string }> = {
  "Consolidate Multiple Loans": { icon: Layers, blurb: "Merge all your dues into one EMI" },
  "Reduce my EMI": { icon: Percent, blurb: "Lower your monthly payments" },
  "Personal Loan / Flexi-Loan": { icon: Banknote, blurb: "Get a new loan for your needs" },
  "Credit Card / App Loans": { icon: CreditCard, blurb: "Get better terms & lower interest" },
  "Check My Eligibility": { icon: ShieldCheck, blurb: "See if you qualify for a loan with better rates" },
};

/** Bucketed income stops: ₹10k–₹1.5L. ₹45,000 and ₹60,000 are kept as exact stops because they
 *  are the income-gate thresholds for Salaried and Self-Employed (see lib/crifLead.ts). */
const INCOME_STOPS = [10000, 15000, 20000, 25000, 30000, 35000, 40000, 45000, 50000, 55000, 60000, 70000, 80000, 90000, 100000, 125000, 150000];
const DEFAULT_INCOME_INDEX = INCOME_STOPS.indexOf(30000);
const formatIncome = (v: number) => `₹${v.toLocaleString("en-IN")}${v === INCOME_STOPS[INCOME_STOPS.length - 1] ? "+" : ""}`;

export function ContactForm({ variant = "home", location = "contact_form", defaultRequirement, city }: Props) {
  const page = variant === "page";
  const card = variant === "card";
  const uid = useId();
  const ids = {
    fullName: `${uid}-fullName`,
    phone: `${uid}-phone`,
    income: `${uid}-income`,
  };
  const pathname = usePathname();
  const baseRequirement = defaultRequirement ?? requirementForPath(pathname);
  const isQuickOption = (v: string) => QUICK_REQUIREMENTS.some((q) => q.value === v);

  const inputCls = card
    ? "w-full bg-[#FFF9F4] border border-[#EADFD5] focus:border-[#252525] rounded-lg px-3.5 h-11 text-[#252525] text-[15px] outline-none transition-colors placeholder:text-[#626262]/60"
    : page
    ? "w-full bg-[#FFF9F4] border-2 border-transparent focus:border-[#252525] rounded-md px-5 h-12 sm:h-16 text-[#252525] text-base sm:text-lg outline-none transition-colors placeholder:text-[#626262]/60"
    : "w-full bg-slate-50 border border-slate-50 focus:border-slate-200 rounded-xl px-4 py-3 text-[#252525] text-sm focus:ring-4 focus:ring-blue-50 outline-none transition-all placeholder:text-[#626262]/50";
  const labelCls = card ? "text-sm font-semibold text-[#252525]" : page ? "text-base sm:text-lg font-semibold text-[#252525]" : "text-sm font-bold text-[#252525]";
  // One complete class string per state (never two overlapping bg/text utility sets
  // concatenated together) — mixing "bg-[#FFF9F4] text-[#252525] ..." with "bg-[#252525]
  // text-white ..." in the same className let Tailwind's stylesheet order (not the string's
  // own order) decide which bg/text pair actually won, which could render dark-text-on-dark-bg.
  const cardTextSizeCls = page ? "text-lg" : "text-base";
  const cardBtn = (selected: boolean) =>
    `rounded-xl border-2 font-semibold transition-colors focus:outline-none ${cardTextSizeCls} ${
      selected ? "bg-[#252525] text-white border-[#252525]" : "bg-[#FFF9F4] text-[#252525] border-[#EADFD5] hover:border-[#252525] focus:border-[#252525]"
    }`;
  const primaryBtnCls = card
    ? "w-full bg-[#FD6C01] text-[#252525] h-12 rounded-lg font-semibold hover:bg-[#252525] hover:text-white active:scale-[0.99] transition-[background-color,color,transform] flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed text-base"
    : page
    ? "w-full bg-[#FD6C01] text-[#252525] h-12 sm:h-14 rounded-md font-semibold hover:bg-[#252525] active:scale-[0.99] transition-[background-color,transform] flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed text-base"
    : "w-full bg-[#FD6C01] text-[#252525] py-[18px] rounded font-bold shadow-xl shadow-[#FD6C01]/20 hover:shadow-2xl hover:shadow-[#FD6C01]/30 hover:bg-[#FD6C01]/90 hover:-translate-y-0.5 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed disabled:transform-none text-base";

  const needRef = useRef("");

  const initialFormData = () => ({
    employmentType: "" as EmploymentType,
    incomeIndex: DEFAULT_INCOME_INDEX,
    requirement: isQuickOption(baseRequirement) ? baseRequirement : "",
    fullName: "",
    phone: "",
    consentContact: false,
  });

  const [formData, setFormData] = useState(initialFormData);

  // A link such as /personal-loan?need=balance-transfer overrides the page default. Read after
  // mount so the page stays static. Only applied when it resolves to one of the quick-wizard's 5
  // click-card options — a value outside that set has nowhere to go in a click-only form.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const need = needFromSearch(window.location.search);
      if (!need || !isQuickOption(need)) return;
      needRef.current = need;
      setFormData((prev) => (prev.requirement === (isQuickOption(baseRequirement) ? baseRequirement : "") ? { ...prev, requirement: need } : prev));
    });
    return () => cancelAnimationFrame(id);
  }, [baseRequirement]);

  const [step, setStep] = useState<WizardStep>("employment");
  const [phase, setPhase] = useState<Phase>("wizard");
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const hasStartedRef = useRef(false);
  // Bumped to 2 after a CRIF provider failure, so the retry (edited or not) is the last try
  // before the lead is routed to Junk instead of asking the visitor again.
  const [attempt, setAttempt] = useState(1);
  const [junkInfo, setJunkInfo] = useState<{ message: string; whatsappText: string } | null>(null);

  // Cosmetic only (no real route behind this path, no new history entry): lets ad/analytics
  // platforms (remarketing audiences, Google/Meta Ads conversion rules) key off whether a visitor
  // finished the form, just by matching the URL. `pathname` (from next/navigation, unaffected by
  // this) is always the real page to restore to.
  const setVisibleStep = (step: "submitted" | null) => {
    try {
      const url = new URL(window.location.href);
      const base = (pathname || "/").replace(/\/+$/, "");
      url.pathname = step ? `${base}/${step}` : pathname || "/";
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {}
  };

  // Approximates the plan's "50% visible" lead_form_view with a mount-time
  // fire: both pages that render this form put it close to the viewport
  // (the homepage's #lead-form section, or above the fold on /contact), and
  // a full IntersectionObserver per form instance was judged not worth the
  // added complexity for this phase.
  useEffect(() => {
    track({ name: "lead_form_view", params: { form_id: "contact", form_location: location === "contact_form" ? "contact_form" : `contact_form_${location}` } });
  }, [location]);

  const markStarted = () => {
    if (!hasStartedRef.current) {
      hasStartedRef.current = true;
      track({ name: "lead_form_start", params: { form_id: "contact" } });
    }
  };

  const goNext = () => {
    const idx = STEP_ORDER.indexOf(step);
    if (idx < STEP_ORDER.length - 1) setStep(STEP_ORDER[idx + 1]);
  };
  const goBack = () => {
    const idx = STEP_ORDER.indexOf(step);
    if (idx > 0) {
      setStatus("idle");
      setErrorMessage("");
      setStep(STEP_ORDER[idx - 1]);
    }
  };

  const selectEmployment = (value: EmploymentType) => {
    markStarted();
    setFormData((prev) => ({ ...prev, employmentType: value }));
    goNext();
  };

  const selectRequirement = (value: string) => {
    markStarted();
    setFormData((prev) => ({ ...prev, requirement: value }));
    goNext();
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    markStarted();
    const { name, value, type } = e.target;
    if (type === "checkbox") {
      setFormData((prev) => ({ ...prev, [name]: e.target.checked }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  const resetAll = () => {
    setStep("employment");
    setPhase("wizard");
    setStatus("idle");
    setErrorMessage("");
    setJunkInfo(null);
    setAttempt(1);
    setFormData(initialFormData());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    track({ name: "lead_form_submit", params: { form_id: "contact" } });

    const nameParts = formData.fullName.trim().split(/\s+/).filter(Boolean);
    if (nameParts.length === 0 || !formData.phone) {
      setErrorMessage("Please fill all required fields.");
      setStatus("error");
      track({ name: "lead_form_error", params: { form_id: "contact", error_code: "name_missing" } });
      return;
    }

    const phoneDigits = formData.phone.replace(/[\s-]/g, "").replace(/^(\+91|0)/, "");
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      setErrorMessage("Please enter a valid 10-digit Indian mobile number.");
      setStatus("error");
      track({ name: "lead_form_error", params: { form_id: "contact", error_code: "mobile_invalid" } });
      return;
    }

    if (!formData.consentContact) {
      setErrorMessage("Please agree to being contacted about your enquiry.");
      setStatus("error");
      track({ name: "lead_form_error", params: { form_id: "contact", error_code: "consent_missing" } });
      return;
    }

    setStatus("loading");
    setErrorMessage("");

    const firstName = nameParts[0];
    const lastName = nameParts.slice(1).join(" ") || nameParts[0];
    const monthlyIncome = INCOME_STOPS[formData.incomeIndex];

    try {
      const [attribution, ga] = await Promise.all([Promise.resolve(getAttribution()), getGaIds(GA_ID)]);
      const metaConsent = metaAllowed();
      const metaEventId = newEventId();

      const response = await fetch("/api/contact/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName,
          phone: phoneDigits,
          employmentType: formData.employmentType,
          monthlyIncome,
          requirement: formData.requirement,
          city,
          pagePath: pathname,
          formLocation: location,
          attempt,
          consent: {
            contact: formData.consentContact,
            shareWithLenders: false,
            noticeVersion: NOTICE_VERSION,
          },
          attribution,
          sessionActivity: getSessionActivity(),
          ga,
          meta: {
            consent: metaConsent,
            eventId: metaEventId,
            sourceUrl: window.location.href.split("#")[0],
            ...metaBrowserIds(attribution),
          },
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        if (response.status === 422 && result.retryable) {
          setAttempt(2);
          track({ name: "lead_form_error", params: { form_id: "contact", error_code: "bureau_unverified" } });
        }
        throw new Error(result.error || "Failed to submit form.");
      }

      setAttempt(1);
      setStatus("idle");

      if (result.qualified) {
        setPhase("success");
        setVisibleStep("submitted");
        if (!result.alreadySubmitted) {
          // Already a real lead from an earlier visit: no generate_lead/Meta Lead fire —
          // this isn't a new conversion, just the same visitor back.
          track({ name: "generate_lead", params: { lead_source: "contact", currency: "INR" } });
          trackMeta("Lead", {}, metaEventId);
          setJourneyStage("lead");
          if (ga.clientId) setClarityTag("ga_client_id", ga.clientId);
          if (result.leadRef) setClarityTag("lead_ref", result.leadRef);
        }
        const resetNeed = needRef.current || (isQuickOption(baseRequirement) ? baseRequirement : "");
        setFormData({ employmentType: "", incomeIndex: DEFAULT_INCOME_INDEX, requirement: resetNeed, fullName: "", phone: "", consentContact: false });
      } else {
        setJunkInfo({ message: result.message, whatsappText: result.whatsappText });
        setPhase("junk");
        track({ name: "lead_form_error", params: { form_id: "contact", error_code: "not_qualified" } });
      }
    } catch (error: any) {
      console.error("Form submission error:", error);
      setErrorMessage(error.message || "An unexpected error occurred. Please try again.");
      track({ name: "lead_form_error", params: { form_id: "contact", error_code: "server" } });
      setStatus("error");
    }
  };

  const renderRightColumn = () => {
    if (phase === "success") {
      return (
        <div className={page ? "bg-white rounded-lg p-8 sm:p-10 text-center h-full flex flex-col justify-center" : "bg-emerald-50 border border-emerald-200 rounded-[24px] p-8 text-center shadow-sm h-full flex flex-col justify-center"} data-clarity-mask="true">
          <div className="flex justify-center mb-4">
            <CheckCircle2 className="w-12 h-12 text-emerald-500" />
          </div>
          <h3 className="text-2xl font-bold text-emerald-900 mb-2">Successfully Submitted</h3>
          <p className="text-emerald-700 mb-8">
            Thank you for contacting Amortas.
            <br />
            Our team will contact you shortly.
          </p>

          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <WhatsAppChatLink
              data-analytics-location="contact_form_success"
              className="flex-1 px-6 py-3 bg-[#25D366] text-white hover:bg-emerald-600 rounded font-bold transition-all shadow-md shadow-green-600/20 hover:-translate-y-0.5 text-sm sm:text-base flex items-center justify-center gap-2"
            >
              Chat on WhatsApp
            </WhatsAppChatLink>
            <Link
              href="/eligibility"
              data-analytics-cta="contact_form_success_check_eligibility"
              data-analytics-location="contact_form_success"
              className="flex-1 px-6 py-3 bg-[#FD6C01] text-[#252525] hover:bg-[#FD6C01]/90 rounded font-bold transition-all shadow-md shadow-[#FD6C01]/20 hover:-translate-y-0.5 text-sm sm:text-base flex items-center justify-center gap-2"
            >
              Check Eligibility
            </Link>
          </div>

          <button
            onClick={() => {
              resetAll();
              setVisibleStep(null);
            }}
            className="mt-6 text-sm text-emerald-700 hover:text-emerald-900 underline font-medium transition-colors"
          >
            Send another message
          </button>
        </div>
      );
    }

    if (phase === "junk" && junkInfo) {
      return (
        <div className={page ? "bg-white rounded-lg p-8 sm:p-10 text-center h-full flex flex-col justify-center" : "bg-white border border-[#EADFD5] rounded-[24px] p-8 text-center shadow-sm h-full flex flex-col justify-center"} data-clarity-mask="true">
          <div className="flex items-center justify-center gap-2 mb-6">
            <LogoMark className="h-5 w-auto text-[#FD6C01]" />
            <span className="text-lg font-bold text-[#252525]">Amortas</span>
          </div>

          <div className="relative flex justify-center mb-5">
            <div className="w-24 h-24 rounded-full bg-[#FFF3E8] flex items-center justify-center">
              <Headset className="w-10 h-10 text-[#FD6C01]" strokeWidth={1.75} />
            </div>
            <div className="absolute top-0 right-1/2 -mr-14 w-9 h-9 rounded-xl rounded-bl-none bg-[#FFF3E8] border border-[#FD6C01]/20 flex items-center justify-center">
              <MessageCircle className="w-4 h-4 text-[#FD6C01]" />
            </div>
          </div>

          <h3 className="text-2xl font-bold text-[#252525] mb-3">Thanks for getting in touch!</h3>
          <p className="text-[#626262] text-sm mb-7 max-w-sm mx-auto">
            Here are a few ways to move forward right away &mdash; chat with one of our credit experts, or go straight to a partner lender below.
          </p>

          <a
            href={`/whatsapp-chat?text=${encodeURIComponent(junkInfo.whatsappText)}`}
            target="_blank"
            rel="noopener noreferrer"
            data-analytics-location="contact_form_junk"
            className="w-full px-6 py-3.5 bg-[#25D366] text-white hover:bg-emerald-600 rounded-full font-bold transition-all shadow-md shadow-green-600/20 hover:-translate-y-0.5 text-sm sm:text-base flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4" />
            Chat on WhatsApp
          </a>

          <div className="mt-6 pt-6 border-t border-[#EADFD5]">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#9A9A9A] mb-3">Other options available to you</p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              {PARTNER_OPTIONS.map((opt) => (
                <a
                  key={opt.name}
                  href={opt.href}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  data-analytics-location="contact_form_junk_partner"
                  data-analytics-cta={`partner_${opt.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`}
                  className="flex-1 px-4 py-3 bg-[#FFF9F4] border border-[#EADFD5] hover:border-[#FD6C01] hover:bg-[#FFF3E8] rounded-xl transition-colors flex items-center justify-center gap-2"
                >
                  <Image src={opt.logo} alt={opt.name} width={opt.logoWidth} height={opt.logoHeight} className="h-5 sm:h-6 w-auto object-contain" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#FD6C01] shrink-0" />
                </a>
              ))}
            </div>
          </div>

          <button onClick={resetAll} className="mt-5 text-sm text-[#626262] hover:text-[#252525] underline font-medium transition-colors">
            Start over
          </button>
        </div>
      );
    }

    const headerTitle = card ? "Get a free callback" : STEP_TITLE[step];
    const stepIndex = STEP_ORDER.indexOf(step);

    return (
      <div className={card ? "bg-white p-5 sm:p-7 flex flex-col scroll-mt-24 rounded-2xl border border-[#F0E3D8] shadow-[0_28px_60px_-30px_rgba(120,60,20,0.4)]" : page ? "bg-white p-4 sm:p-10 h-full flex flex-col scroll-mt-24 rounded-lg" : "bg-white p-4 sm:p-10 relative z-20 flex flex-col scroll-mt-24 rounded-2xl card-elevated"} id={location === "contact_form" ? "contact-form-card" : undefined}>
        <div className={card ? "mb-4 shrink-0" : "mb-4 sm:mb-6 shrink-0"}>
          <div className="flex items-center justify-between">
            {STEP_ORDER.map((s, i) => (
              <React.Fragment key={s}>
                <div className="flex flex-col items-center gap-1">
                  <div
                    className={`shrink-0 rounded-full flex items-center justify-center font-bold transition-colors w-6 h-6 text-[11px] sm:w-9 sm:h-9 sm:text-sm ${
                      i <= stepIndex ? "bg-[#FD6C01] text-white" : "bg-white border-2 border-[#EADFD5] text-[#9A9A9A]"
                    }`}
                  >
                    {i < stepIndex ? <Check className="w-3 h-3 sm:w-4 sm:h-4" strokeWidth={3} /> : i + 1}
                  </div>
                  <span className={`text-[9px] sm:text-[11px] font-semibold ${i <= stepIndex ? "text-[#FD6C01]" : "text-[#9A9A9A]"}`}>{STEP_LABEL[s]}</span>
                </div>
                {i < STEP_ORDER.length - 1 && <div className={`flex-1 h-0.5 mx-1 sm:mx-1.5 mb-4 sm:mb-5 rounded-full ${i < stepIndex ? "bg-[#FD6C01]" : "bg-[#EADFD5]"}`} />}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className={card ? "mb-4 shrink-0" : "mb-3 sm:mb-6 md:mb-8 shrink-0"}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 sm:gap-3 mb-1 sm:mb-2">
                {stepIndex > 0 && (
                  <button
                    type="button"
                    onClick={goBack}
                    aria-label="Back"
                    className="shrink-0 w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-[#626262] hover:text-[#252525] hover:bg-[#FFF9F4] transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <h2 className={card ? "text-2xl font-bold tracking-[-0.02em] text-[#252525]" : page ? "text-2xl sm:text-[32px] leading-[1.1] font-semibold tracking-[-0.03em] text-[#252525]" : "text-2xl sm:text-[32px] font-bold tracking-[-0.02em] text-[#252525]"}>{headerTitle}</h2>
              </div>
              <p className={card ? "text-[#626262] text-sm mt-1" : page ? "text-[#626262] text-sm sm:text-base mt-1" : "text-[#626262] text-sm -mt-1 sm:mt-0"}>{STEP_SUBTITLE[step]}</p>
            </div>

            {step === "employment" && !card && (
              <div className="relative w-24 h-[72px] shrink-0 hidden sm:block">
                <div className="absolute inset-0 translate-x-3 translate-y-2 rotate-6 rounded-2xl bg-[#FFF3E8] border border-[#F0E3D8]" />
                <div className="absolute inset-0 rounded-2xl bg-white border border-[#F0E3D8] shadow-sm flex items-center gap-2 p-3">
                  <span className="w-7 h-7 rounded-full bg-[#FD6C01]/15 text-[#FD6C01] flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" />
                  </span>
                  <div className="flex flex-col gap-1.5 flex-1">
                    <span className="h-1.5 w-full rounded-full bg-[#EADFD5]" />
                    <span className="h-1.5 w-2/3 rounded-full bg-[#EADFD5]" />
                  </div>
                </div>
                <span className="absolute -bottom-2 -right-2 w-6 h-6 rounded-full bg-[#FD6C01] flex items-center justify-center shadow-sm">
                  <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />
                </span>
              </div>
            )}
          </div>
        </div>

        <div className={`flex flex-col justify-center ${page ? "flex-1" : ""} ${card ? "min-h-[260px] sm:min-h-[300px]" : "min-h-[320px] sm:min-h-[400px]"}`}>
        {status === "error" && (
          <div role="alert" className="mb-4 p-3 sm:p-4 rounded-xl bg-red-50 border border-red-100 flex items-start gap-3 shrink-0">
            <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <p className="text-sm text-red-800 font-medium">{errorMessage}</p>
          </div>
        )}

        {step === "employment" && (
          <div className="flex flex-col flex-1 justify-center">
            <div className={`grid grid-cols-2 ${page ? "gap-2.5 sm:gap-5" : "gap-2 sm:gap-3.5"}`}>
              {(["SALARIED", "SELF_EMPLOYED"] as const).map((opt) => {
                const selected = formData.employmentType === opt;
                const Icon = opt === "SALARIED" ? User : Briefcase;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => selectEmployment(opt)}
                    className={`relative ${page ? "p-3 sm:p-6 gap-1.5 sm:gap-3" : "p-2.5 sm:p-4 gap-1.5 sm:gap-2"} flex flex-col items-center justify-center ${cardBtn(selected)}`}
                  >
                    {selected && (
                      <span className="absolute top-2 right-2 sm:top-2.5 sm:right-2.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-[#FD6C01] flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-white" strokeWidth={3} />
                      </span>
                    )}
                    <span className={`rounded-xl bg-[#FFF3E8] text-[#FD6C01] flex items-center justify-center ${page ? "w-9 h-9 sm:w-12 sm:h-12" : "w-8 h-8 sm:w-10 sm:h-10"}`}>
                      <Icon className={page ? "w-4 h-4 sm:w-6 sm:h-6" : "w-4 h-4 sm:w-5 sm:h-5"} />
                    </span>
                    <span className="flex flex-col items-center text-sm sm:text-base">
                      <span>{opt === "SALARIED" ? "Salaried" : "Self-Employed"}</span>
                      <span className="text-[10px] sm:text-xs font-normal opacity-70">{opt === "SALARIED" ? "(Company Employee)" : "(Business / Professional)"}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 sm:mt-6 grid grid-cols-3 gap-2 text-center">
              {[
                { icon: Zap, label: "Quick & Easy" },
                { icon: Shield, label: "Secure & Private" },
                { icon: Lock, label: "No Obligation" },
              ].map(({ icon: Icon, label }) => (
                <div key={label} className="flex flex-col items-center gap-1 sm:gap-1.5 text-[#626262]">
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5 text-[#FD6C01]" />
                  <span className="text-[10px] sm:text-xs font-medium">{label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {step === "income" && (
          <div className="flex flex-col flex-1 gap-3 sm:gap-5">
            <div className="flex items-center gap-2.5 sm:gap-3 rounded-xl border border-[#EADFD5] bg-[#FFF9F4] p-3 sm:p-4">
              <span className="shrink-0 w-8 h-8 sm:w-10 sm:h-10 rounded-lg bg-[#FFF3E8] text-[#FD6C01] flex items-center justify-center">
                <Coins className="w-4 h-4 sm:w-5 sm:h-5" />
              </span>
              <p className="text-xs sm:text-sm text-[#626262]">This helps us check your eligibility and show the best loan options.</p>
            </div>
            <div className={page ? "rounded-xl border border-[#EADFD5] bg-[#FFF9F4] p-4 sm:p-8" : "rounded-xl border border-[#EADFD5] bg-[#FFF9F4] p-4 sm:p-5"}>
              <p className={`text-center font-bold text-[#252525] ${page ? "text-3xl sm:text-5xl mb-3 sm:mb-6" : "text-2xl sm:text-3xl mb-2 sm:mb-4"}`} data-clarity-mask="true">
                {formatIncome(INCOME_STOPS[formData.incomeIndex])}
              </p>
              <label htmlFor={ids.income} className="sr-only">
                Monthly income
              </label>
              <input
                id={ids.income}
                type="range"
                min={0}
                max={INCOME_STOPS.length - 1}
                step={1}
                value={formData.incomeIndex}
                onChange={(e) => {
                  markStarted();
                  setFormData((prev) => ({ ...prev, incomeIndex: Number(e.target.value) }));
                }}
                className={page ? "w-full h-2 accent-[#FD6C01]" : "w-full accent-[#FD6C01]"}
              />
              <div className={`flex justify-between text-[#626262] mt-2 ${page ? "text-sm" : "text-xs"}`}>
                <span>{formatIncome(INCOME_STOPS[0])}</span>
                <span>{formatIncome(INCOME_STOPS[INCOME_STOPS.length - 1])}</span>
              </div>
            </div>
            <button type="button" onClick={goNext} className={primaryBtnCls}>
              <span>Continue</span>
              <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
            </button>
          </div>
        )}

        {step === "requirement" && (
          <div className="flex flex-col flex-1 justify-center">
            <div className={`grid grid-cols-2 ${page ? "gap-2 sm:gap-4" : "gap-1.5 sm:gap-3"}`}>
              {QUICK_REQUIREMENTS.map((opt, i) => {
                const selected = formData.requirement === opt.value;
                const meta = REQUIREMENT_META[opt.value];
                const Icon = meta?.icon ?? Layers;
                const isLast = i === QUICK_REQUIREMENTS.length - 1;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => selectRequirement(opt.value)}
                    className={`relative flex items-start text-left gap-1.5 sm:gap-3 ${page ? "p-2.5 sm:p-5" : "p-2 sm:p-4"} ${cardBtn(selected)} ${isLast ? "col-span-2" : ""}`}
                  >
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-[#FD6C01] flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-white" strokeWidth={3} />
                      </span>
                    )}
                    <span className={`shrink-0 rounded-xl bg-[#FFF3E8] text-[#FD6C01] flex items-center justify-center ${page ? "w-7 h-7 sm:w-11 sm:h-11" : "w-6 h-6 sm:w-9 sm:h-9"}`}>
                      <Icon className={page ? "w-3.5 h-3.5 sm:w-5 sm:h-5" : "w-3 h-3 sm:w-4 sm:h-4"} />
                    </span>
                    <span className={`flex flex-col text-xs sm:text-base ${selected ? "pr-4" : ""}`}>
                      <span className="leading-snug">{opt.label}</span>
                      {meta && <span className="text-[10px] sm:text-xs font-normal opacity-70 mt-0.5 leading-snug">{meta.blurb}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === "details" && (
          <form onSubmit={handleSubmit} className={card ? "space-y-3.5 flex flex-col flex-1" : "space-y-3 sm:space-y-4 flex flex-col flex-1"}>
            <div className="space-y-1 sm:space-y-1.5">
              <label htmlFor={ids.fullName} className={labelCls}>
                Full Name
              </label>
              <input
                type="text"
                id={ids.fullName}
                name="fullName"
                autoComplete="name"
                value={formData.fullName}
                onChange={handleTextChange}
                placeholder="e.g. Rahul Sharma"
                className={inputCls}
                required
              />
            </div>

            <div className="space-y-1 sm:space-y-1.5">
              <label htmlFor={ids.phone} className={labelCls}>
                Mobile Number
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center gap-1.5 pl-3.5 pr-2.5 text-[#252525] text-[15px] pointer-events-none">
                  <span aria-hidden="true">🇮🇳</span>
                  <span className="font-medium">+91</span>
                  <span className="w-px h-4 bg-[#EADFD5]" />
                </span>
                <input
                  type="tel"
                  id={ids.phone}
                  name="phone"
                  autoComplete="tel-national"
                  inputMode="numeric"
                  maxLength={14}
                  value={formData.phone}
                  onChange={handleTextChange}
                  placeholder="98765 43210"
                  className={`${inputCls} pl-[84px]`}
                  required
                />
              </div>
            </div>

            <div className={card ? "mt-2 shrink-0" : "mt-2 sm:mt-4 pt-2 sm:pt-4 shrink-0"}>
              <label className="flex items-start gap-2 sm:gap-3 py-1 rounded-xl cursor-pointer group mb-3 sm:mb-4">
                <div className="relative flex items-center justify-center mt-0.5">
                  <input
                    type="checkbox"
                    name="consentContact"
                    checked={formData.consentContact}
                    onChange={handleTextChange}
                    className="peer w-[18px] h-[18px] appearance-none border border-slate-200 rounded-[4px] checked:bg-[#252525] checked:border-[#252525] transition-colors cursor-pointer"
                    required
                  />
                  <Check className="absolute w-3 h-3 text-white pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity" strokeWidth={3} />
                </div>
                <span className={card ? "text-xs leading-relaxed text-[#626262] group-hover:text-[#252525] transition-colors" : "text-xs sm:text-sm leading-relaxed text-[#626262] group-hover:text-[#252525] transition-colors"}>
                  I agree that Amortas may contact me by call, SMS, WhatsApp or email about this enquiry. This form does not share your details with lenders. See our{" "}
                  <Link href="/privacy-policy" className="underline">Privacy Policy</Link>.
                </span>
              </label>

              <button type="submit" disabled={status === "loading"} className={primaryBtnCls}>
                {status === "loading" ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <span>Submit Enquiry</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
                  </>
                )}
              </button>

              <div className={card ? "pt-3 flex items-center justify-center gap-1.5 text-[#626262]" : "pt-2.5 sm:pt-4 flex items-start sm:items-center justify-center gap-1.5 text-[#626262]"}>
                <Lock className={page ? "w-4 h-4 shrink-0 text-[#626262]" : "w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0 text-slate-400"} />
                <p className={card ? "text-xs text-[#626262]" : page ? "text-xs sm:text-sm text-[#626262]" : "text-[11px] sm:text-xs text-slate-400"}>Your information is secure and will only be used to contact you.</p>
              </div>
            </div>
          </form>
        )}
        </div>
      </div>
    );
  };

  if (page || card) return <div className={page ? "w-full h-full" : "w-full"}>{renderRightColumn()}</div>;

  return (
    <div className="w-full">
      <div className="grid grid-cols-1 lg:grid-cols-[5fr_6fr] gap-10 lg:gap-16 items-start">
        <div className="order-2 lg:order-1 lg:sticky lg:top-28">
          <h2 className="text-[40px] sm:text-[56px] lg:text-[58px] leading-[1.02] tracking-[-0.04em] font-bold text-[#252525]">
            Rather have someone call you?
          </h2>
          <p className="mt-5 text-lg md:text-xl leading-relaxed text-[#252525] max-w-md">
            Leave your number and tell us what you need help with. A credit expert will ring you
            back and walk through it with you.
          </p>

          <div className="mt-9 max-w-md overflow-hidden rounded-2xl card-elevated bg-[#efeae2]">
            <div className="flex items-center gap-3 bg-[#008069] px-4 py-3 text-white">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white">
                <LogoMark className="h-[16px] w-auto text-[#FD6C01]" />
              </div>
              <div className="leading-tight">
                <p className="text-[15px] font-semibold">Amortas</p>
                <p className="text-xs text-white/80">online</p>
              </div>
            </div>

            <div className="flex flex-col gap-2 px-4 py-5">
              <span className="self-center rounded-md bg-white/80 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-[#54656f] shadow-sm">
                Today
              </span>

              <div className="self-end max-w-[85%] rounded-lg rounded-tr-none bg-[#d9fdd3] px-3 pt-2 pb-1.5 text-[#111b21] shadow-sm">
                <p className="text-[15px] leading-snug">I have a few EMIs. Can I pay less every month?</p>
                <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-[#667781]">
                  10:42
                  <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" strokeWidth={2.5} />
                </p>
              </div>

              <div className="self-start max-w-[85%] rounded-lg rounded-tl-none bg-white px-3 pt-2 pb-1.5 text-[#111b21] shadow-sm">
                <p className="text-[15px] leading-snug">
                  Maybe. Share a few details and we&apos;ll go through them with you. It&apos;s free, and
                  there&apos;s no pressure to go ahead.
                </p>
                <p className="mt-0.5 text-right text-[11px] text-[#667781]">10:43</p>
              </div>
            </div>
          </div>

          <ul className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-base text-[#252525] max-w-md">
            <li>Your data is encrypted.</li>
            <li>Never shared with third parties.</li>
            <li>Verified loan experts.</li>
            <li>Usually a reply within 24 hours.</li>
          </ul>
        </div>

        <div className="order-1 lg:order-2 relative w-full lg:ml-auto max-w-[560px]">
          {renderRightColumn()}
        </div>
      </div>
    </div>
  );
}
