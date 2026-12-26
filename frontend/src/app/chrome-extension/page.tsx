import {
  BriefcaseBusiness,
  CalendarClock,
  FileCheck2,
  FilePenLine,
  Mail,
  Radar,
  ScanSearch,
  ShieldAlert,
  Sparkles,
  Tag,
  UserCheck,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { JsonLd } from "@/components/JsonLd";
import { ExtensionPreview, SparksCalculator } from "@/components/LandingShowcase";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CustomAmountStrip, PaymentsClosedNote, STARTING_PRICE_NOTE } from "@/components/PricingExtras";
import { loadLandingConfig, type ApiPricing } from "@/lib/landingConfig";
import {
  buildRouteMetadata,
  buildSoftwareApplicationJsonLd,
  fetchPublicBootstrap,
  fetchPublicTestimonials,
} from "@/lib/seo";
import { CHROME_STORE_URL } from "@/lib/site";
import { SendToComputer } from "@/components/SendToComputer";
import { sparks } from "@/lib/sparks";

/* Chrome extension landing page (also served at extension.applyalter.in by middleware). Few words, honest claims, every number from live billing config.
   If DEMO_VIDEO is set (file in frontend/public/), it renders the video; otherwise it shows the interactive side-panel preview. */

const DEMO_VIDEO = "";
const DEMO_POSTER = "";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/chrome-extension", {
    title: "AI-Powered Resume Tailor & Job Application Autofill Chrome Extension",
    description:
      "Chrome extension for India: check job fit, tailor your resume honestly, write cover letters, find recruiters and autofill job applications on LinkedIn.",
  });
}

/** "6:00 AM" style label for an hour in India time. */
function clock(hour: number, minute = 0): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 || 12}:${String(minute).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

type Faq = { q: string; a: ReactNode; /** Plain text for the FAQ structured data, when `a` has links. */ text?: string };

/** Short answers to what people ask before installing. Prices come from the live config. */
function buildFaq(b: ApiPricing, billingEnabled: boolean): Faq[] {
  const daily = b.daily_enabled && b.daily_coins > 0 ? b.daily_coins : 0;
  const cheapest = [...b.packs].sort((x, y) => x.price_inr - y.price_inr)[0];
  return [
    {
      q: "What does the Chrome extension do?",
      a: "It opens as a side panel beside any job post. With AI help it scores your fit, flags scam or ghost-job signals, tailors your resume from your own facts, writes a cover letter or recruiter email, finds the recruiter and fills the application form with your PDF. You review it and press Submit.",
    },
    {
      q: "Which sites and forms does it work on?",
      a: "LinkedIn (including Easy Apply), Naukri, Indeed, Greenhouse, Lever, Ashby, Recruitee, Workday, SuccessFactors, iCIMS, Taleo and company career pages. It also checks your own LinkedIn, Naukri, Instahyre or Foundit profile.",
    },
    {
      q: "Does it ask for my LinkedIn or Naukri password?",
      a: "Never. The extension reads the job post directly from your open browser tab and never asks for or stores portal passwords.",
    },
    {
      q: "Will it auto-apply for me?",
      a: "No. It fills empty fields and attaches your tailored PDF resume, then stops before Next or Submit. Auto-apply bots get accounts restricted and send unreviewed answers.",
    },
    {
      q: "Does the tailored resume make things up?",
      a: "Never. It only reorders and strengthens facts already in your resume. Every line is editable before you download or attach the PDF.",
    },
    {
      q: "Is it free?",
      a: `Yes, to start. Form filling, saved answers, daily job matches and the tracker are free. AI scores and tailored resumes use Sparks: new accounts get ${sparks(b.signup_coins)}${daily ? `, plus ${sparks(daily)} every weekday` : ""}.${cheapest ? (billingEnabled ? ` Optional packs start at ₹${cheapest.price_inr.toLocaleString("en-IN")}, paid once. Nothing renews.` : " Buying more sparks isn't open yet, so for now everything runs on the free sparks.") : ""}`,
    },
    {
      q: "Who sees my resume?",
      a: (
        <>
          Only you. Never sold or shared. Export or delete everything any time.{" "}
          <Link href="/privacy" className="font-semibold text-[var(--foreground)] underline underline-offset-2">
            Privacy
          </Link>
        </>
      ),
      text: "Only you. Never sold or shared. Export or delete everything any time.",
    },
    {
      q: "What browsers are supported?",
      a: "Google Chrome 120+, Microsoft Edge and Brave on desktop. Once installed, sign in once with Google, LinkedIn, GitHub or email and the side panel stays synced.",
    },
  ];
}

const SITES = ["LinkedIn", "Naukri", "Indeed", "Workday", "Greenhouse", "Lever", "Ashby"];

const FREE_TOOLS: { href: string; label: string }[] = [
  { href: "/ats-resume-checker", label: "ATS checker" },
  { href: "/resume-keyword-checker", label: "Keyword checker" },
  { href: "/resume-score", label: "Resume score" },
  { href: "/linkedin-profile-checker", label: "Profile checker" },
  { href: "/fake-job-checker", label: "Fake job checker" },
];

function ChromeButton({ children = "Add to Chrome — it’s free", className = "" }: { children?: ReactNode; className?: string }) {
  // Extensions don't install on phones: there the main button starts the web app instead.
  const look = "focus-ring items-center justify-center gap-2.5 rounded-[12px] bg-[var(--green)] px-6 py-[15px] text-[16px] font-semibold text-white transition hover:bg-[var(--green-hover)] sm:text-[17px]";
  return (
    <>
    <Link href="/signup" className={`${look} inline-flex lg:hidden ${className}`}>
      Start free on this phone
    </Link>
    <a
      href={CHROME_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`${look} hidden lg:inline-flex ${className}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="9.5" />
        <circle cx="12" cy="12" r="3.6" />
        <path d="M12 8.4h8.6M8.9 13.8 4.6 6.3M15.1 13.8l-4.3 7.6" strokeLinecap="round" />
      </svg>
      {children}
    </a>
    </>
  );
}

const STEPS: { n: string; t: string; b: string; tag: (r: Record<string, number>) => string }[] = [
  {
    n: "01",
    t: "Open any job, check your match",
    b: "Open a job on LinkedIn, Naukri, Indeed or a company career page and click ApplyAlter. Instantly see your match score, missing skills, and fake-job warnings.",
    tag: (r) => `${sparks(r.score ?? 1)} per score · Scam check free`,
  },
  {
    n: "02",
    t: "Update your resume for that role",
    b: "Rewrite your summary and bullet points around what the job asks for, using only your real experience. Edit any line and download a clean ATS PDF.",
    tag: (r) => `${sparks(r.resume ?? 3)} per tailored resume`,
  },
  {
    n: "03",
    t: "Fill the form, review & submit",
    b: "Autofill long application forms, attach your tailored PDF, and reuse saved answers in seconds. Check everything and press Submit yourself.",
    tag: () => "Form fill & tracker free",
  },
];

type FeatureItem = {
  icon: ReactNode;
  badge: string;
  tone: "free" | "paid";
  title: string;
  body: string;
};

function buildFeatures(r: Record<string, number>, runHour: number): FeatureItem[] {
  return [
    {
      icon: <Radar className="h-5 w-5" aria-hidden="true" />,
      badge: `${sparks(r.score ?? 1)}`,
      tone: "paid",
      title: "See if the job fits you",
      body: "Get a clear 0–100 match score plus the skills you already have and the ones you're missing before you spend time applying.",
    },
    {
      icon: <ShieldAlert className="h-5 w-5" aria-hidden="true" />,
      badge: "Free",
      tone: "free",
      title: "Spot fake or closed jobs",
      body: "Warns you about fee-asking scams, WhatsApp-only traps, and old listings that are already closed.",
    },
    {
      icon: <FilePenLine className="h-5 w-5" aria-hidden="true" />,
      badge: `${sparks(r.resume ?? 3)}`,
      tone: "paid",
      title: "Tailor your resume per job",
      body: "Updates your resume wording for each role strictly from your real work — zero fake skills — with line-by-line editing and PDF export.",
    },
    {
      icon: <FileCheck2 className="h-5 w-5" aria-hidden="true" />,
      badge: "Free",
      tone: "free",
      title: "Fill forms & attach PDF fast",
      body: "Fills repetitive fields on LinkedIn Easy Apply, Naukri, Indeed, Workday, Greenhouse & Lever and attaches your resume PDF.",
    },
    {
      icon: <Sparkles className="h-5 w-5" aria-hidden="true" />,
      badge: "Free",
      tone: "free",
      title: "Reuse your previous answers",
      body: "Saves answers you wrote on past applications so you don't type the same details again (never saves passwords or IDs).",
    },
    {
      icon: <BriefcaseBusiness className="h-5 w-5" aria-hidden="true" />,
      badge: `${sparks(r.form_answer ?? 1)} / answer`,
      tone: "paid",
      title: "Help with open questions",
      body: "Writes role-specific drafts for 'Why this company?' questions when you ask, leaving salary, visa and personal fields for you.",
    },
    {
      icon: <Users className="h-5 w-5" aria-hidden="true" />,
      badge: `${sparks(r.people ?? 3)}`,
      tone: "paid",
      title: "Find who is hiring",
      body: "Shows recruiters, hiring managers, and alumni at the company along with verified work emails when available.",
    },
    {
      icon: <Mail className="h-5 w-5" aria-hidden="true" />,
      badge: `${sparks(r.email ?? 1)}`,
      tone: "paid",
      title: "Write cold emails & cover letters",
      body: `Drafts a short recruiter email, LinkedIn invite note or ${sparks(r.cover_letter ?? 2)} cover letter you can send right from Gmail.`,
    },
    {
      icon: <CalendarClock className="h-5 w-5" aria-hidden="true" />,
      badge: "Free",
      tone: "free",
      title: "Fresh jobs picked for you daily",
      body: `Matching India and remote jobs appear in your Daily jobs tab every morning by ${clock(runHour)}, filtered by your skills and city. Pick the hour your list is ready.`,
    },
    {
      icon: <UserCheck className="h-5 w-5" aria-hidden="true" />,
      badge: "Free",
      tone: "free",
      title: "Fix your LinkedIn & Naukri profile",
      body: "Checks your own profile against real job openings and suggests better headlines and keywords from your resume.",
    },
    {
      icon: <Tag className="h-5 w-5" aria-hidden="true" />,
      badge: "Free",
      tone: "free",
      title: "New / Seen badges on job lists",
      body: "Marks jobs on LinkedIn, Naukri and Indeed search pages as New or Seen so you never waste time opening the same post twice.",
    },
    {
      icon: <ScanSearch className="h-5 w-5" aria-hidden="true" />,
      badge: "Free",
      tone: "free",
      title: "Track every application & follow-up",
      body: "Automatically saves where you applied and which resume you sent, and reminds you when it is time to follow up.",
    },
  ];
}

export default async function ChromeExtensionPage() {
  const [{ billing, billingEnabled, custom, runHour }, boot, reviews] = await Promise.all([
    loadLandingConfig(),
    fetchPublicBootstrap(),
    fetchPublicTestimonials(),
  ]);
  const homeSchema =
    boot?.pages.find((p) => p.slug === "/chrome-extension")?.structured_data ||
    buildSoftwareApplicationJsonLd({ baseUrl: boot?.global.resolved_base_url });

  const r = billing.rates;
  const perApp = Math.max(1, (r.score ?? 1) + (r.resume ?? 3) + (r.cover_letter ?? 2) + (r.email ?? 1));
  const faq = buildFaq(billing, billingEnabled);
  const daily = billing.daily_enabled && billing.daily_coins > 0 ? billing.daily_coins : 0;
  const features = buildFeatures(r, runHour);

  const plans = [
    { name: "Free", price: "₹0", coins: billing.signup_coins, note: "Every new account", primary: true, popular: false },
    ...[...billing.packs]
      .sort((a, b) => a.price_inr - b.price_inr)
      .map((p) => ({
        name: p.name,
        price: `₹${p.price_inr.toLocaleString("en-IN")}`,
        coins: p.coins,
        note: "Paid once",
        primary: false,
        popular: p.code === "c199",
      })),
  ];

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[var(--background)] text-[var(--foreground)]">
      <JsonLd data={homeSchema} />
      <PublicHeader active="home" />

      <main id="main-content" className="flex-1">
        {/* Hero: Centered Spotlight for the Chrome Extension */}
        <section className="relative isolate mx-auto max-w-[1240px] px-5 pt-12 text-center sm:px-8 sm:pt-[68px]">
          <div
            aria-hidden="true"
            className="hero-grid pointer-events-none absolute top-0 -bottom-24 left-1/2 -z-10 w-screen -translate-x-1/2"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-1/2 -z-10 h-[360px] w-[min(92vw,760px)] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,var(--mint)_0%,transparent_70%)] opacity-80 blur-2xl"
          />
          <p className="anim-enter inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--green)] shadow-xs sm:text-[13.5px]">
            <span className="h-2 w-2 rounded-full bg-[var(--green)]" aria-hidden="true" />
            Chrome Extension · Free to install
          </p>
          <h1 className="anim-enter mx-auto mt-6 max-w-[920px] text-[clamp(32px,8.5vw,50px)] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[clamp(46px,5.6vw,74px)] sm:leading-[1.03]">
            {/* The search phrase sits inside the H1 (what Google reads as the page's topic); the slogan stays the big line. */}
            <span className="mb-3 block text-[15px] leading-snug font-semibold tracking-normal text-[var(--muted)] sm:text-[17px]">
              AI-powered resume tailor and job application autofill for Chrome
            </span>
            Stop applying blindly. Make yourself shortlist-ready first.
          </h1>
          <p className="anim-enter anim-enter-delay-1 mx-auto mt-5 max-w-[660px] text-[17px] leading-[1.6] text-pretty text-body sm:text-[19.5px]">
            Open any job on LinkedIn, Naukri, Indeed or a company site. ApplyAlter shows how well you fit, warns about fake
            posts, tailors your resume from your real experience, finds who is hiring and fills the form with your PDF.{" "}
            <span className="font-semibold text-[var(--foreground)]">AI helps, you check everything and press Submit.</span>
          </p>
          <div className="anim-enter anim-enter-delay-1 mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <ChromeButton className="w-full sm:w-auto" />
            <SendToComputer className="w-full sm:w-auto" />
            <a
              href="#demo"
              className="focus-ring inline-flex min-h-[52px] items-center justify-center rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-5 py-3 text-[15.5px] font-semibold text-[var(--foreground)] transition hover:border-[var(--border-strong)]"
            >
              See the side panel ↓
            </a>
          </div>
          <div className="anim-enter anim-enter-delay-2 mt-8 flex flex-wrap items-center justify-center gap-2 text-[13px] text-[var(--muted)]">
            <span className="mr-1 font-medium">Works beside:</span>
            {SITES.map((s) => (
              <span
                key={s}
                className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 font-semibold text-[var(--foreground)]"
              >
                {s}
              </span>
            ))}
          </div>
        </section>

        {/* Live Extension Preview (or video when set) */}
        <section
          id="demo"
          aria-label="Extension preview"
          className="mx-auto max-w-[1140px] scroll-mt-20 px-5 pt-12 pb-20 sm:px-8 sm:pt-16 sm:pb-28"
        >
          <div className="anim-enter anim-enter-delay-2">
            {DEMO_VIDEO ? (
              <div className="overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.35)]">
                <div className="relative aspect-video w-full bg-[var(--deep)]">
                  <video
                    className="absolute inset-0 h-full w-full object-cover"
                    src={DEMO_VIDEO}
                    poster={DEMO_POSTER || undefined}
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    aria-label="ApplyAlter extension scoring a job, tailoring a resume and filling the form"
                  />
                </div>
              </div>
            ) : (
              <ExtensionPreview />
            )}
          </div>
        </section>

        {/* 12 Extension Capabilities Grid */}
        <section id="features" aria-labelledby="features-title" className="scroll-mt-20 bg-[var(--surface)] px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="max-w-[740px]">
              <p className="text-[12.5px] font-bold tracking-[0.14em] text-[var(--accent)] uppercase">
                What ApplyAlter does for you
              </p>
              <h2
                id="features-title"
                className="mt-3 text-[34px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.02]"
              >
                Everything you need, beside every job post.
              </h2>
              <p className="mt-4 text-[16px] leading-[1.6] text-body">
                No tab switching and no guesswork: spot real jobs faster, improve your resume honestly for each opening,
                find who is hiring, and fill forms without retyping everything.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f) => (
                <article
                  key={f.title}
                  data-reveal=""
                  className="card-hover flex flex-col rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--surface)] text-[var(--accent)] shadow-[0_0_0_1px_var(--line)]">
                      {f.icon}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                        f.tone === "free"
                          ? "bg-[var(--success-soft)] text-[var(--success)]"
                          : "bg-[var(--accent-soft)] text-[var(--accent)]"
                      }`}
                    >
                      {f.badge}
                    </span>
                  </div>
                  <h3 className="mt-5 text-[18px] font-bold tracking-[-0.02em]">{f.title}</h3>
                  <p className="mt-2 text-[14.5px] leading-[1.6] text-body">{f.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Three steps inside the extension */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="max-w-[760px]">
              <p className="text-[12.5px] font-bold tracking-[0.14em] text-[var(--accent)] uppercase">How it works</p>
              <h2
                id="how-title"
                className="mt-3 text-[34px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.02]"
              >
                Three simple steps from job post to apply.
              </h2>
            </div>
            <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
              {STEPS.map((s) => (
                <div key={s.n} data-reveal="" className="card-hover flex flex-col rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-7 sm:p-8">
                  <span className="text-[44px] leading-none font-light tracking-[-0.04em] text-[var(--accent)] tabular-nums">{s.n}</span>
                  <h3 className="mt-6 text-[22px] font-bold tracking-[-0.02em]">{s.t}</h3>
                  <p className="mt-2 flex-1 text-[15.5px] leading-[1.55] text-body">{s.b}</p>
                  <p className="mt-5 text-[13px] font-semibold text-[var(--muted)]">{s.tag(r)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* What we never do: the honest difference */}
        <section aria-labelledby="promise-title" className="bg-[var(--deep)] px-5 py-20 text-white sm:px-8 sm:py-24">
          <div className="mx-auto grid max-w-[1240px] grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-center">
            <h2
              id="promise-title"
              data-reveal=""
              className="text-[34px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.02]"
            >
              Faster applications. Never fake ones.
            </h2>
            <ul data-reveal="" className="grid grid-cols-1 gap-6 sm:grid-cols-3">
              {[
                ["No auto-apply", "You review every form and press Submit. Your accounts stay safe."],
                ["Nothing invented", "Tailored resumes use only facts from your resume. Every line is editable."],
                ["No passwords", "Reads the job from your own tab. Never asks for LinkedIn or Naukri logins."],
              ].map(([t, b]) => (
                <li key={t} className="border-t border-white/20 pt-4">
                  <p className="text-[17px] font-bold">{t}</p>
                  <p className="mt-1.5 text-[14.5px] leading-[1.55] text-[var(--on-deep-muted)]">{b}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Sparks Calculator + Pricing */}
        <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 bg-[var(--surface)] px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="mb-12">
              <SparksCalculator
                packs={billing.packs}
                signupCoins={billing.signup_coins}
                dailyCoins={daily}
                rates={{
                  score: r.score ?? 1,
                  resume: r.resume ?? 3,
                  cover_letter: r.cover_letter ?? 2,
                  email: r.email ?? 1,
                }}
              />
            </div>

            <div data-reveal="" className="max-w-[720px]">
              <h2 id="pricing-title" className="text-[34px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.02]">
                {billingEnabled ? "Free to start. Pay once. Nothing renews." : "Free to start. Packs coming soon."}
              </h2>
              <p className="mt-4 text-[16px] leading-[1.55] text-body">
                Installing the extension, filling forms, saved answers, daily job matches, and the tracker are free. AI
                actions use Sparks.
                {daily > 0 && <> Plus {sparks(daily)} free to claim every weekday{billing.streak_bonus > 0 && billing.streak_days > 0 && <>, and {sparks(billing.streak_bonus)} extra for {billing.streak_days} weekdays in a row</>}.</>}
              </p>
            </div>
            <PaymentsClosedNote billing={billing} billingEnabled={billingEnabled} className="mt-6 max-w-[720px]" />
            <p className="mt-6 text-[12.5px] font-semibold text-[var(--muted)] sm:hidden">Swipe plans →</p>
            <div className={`mt-2 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 sm:mt-10 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:pb-0 ${plans.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
              {plans.map((p) => (
                <div
                  key={p.name}
                  data-reveal=""
                  className={`relative flex w-[78vw] max-w-[300px] shrink-0 snap-start flex-col rounded-[22px] p-6 sm:w-auto sm:max-w-none ${
                    p.primary
                      ? "bg-[var(--deep)] text-white"
                      : p.popular
                        ? "border-2 border-[var(--green)] bg-[var(--background)]"
                        : "border border-[var(--line)] bg-[var(--background)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[15px] font-semibold">{p.name}</p>
                    {p.popular && (
                      <span className="rounded-full bg-[var(--green)] px-2.5 py-0.5 text-[11px] font-bold text-white">
                        Most popular
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-[40px] leading-none font-bold tracking-[-0.04em] tabular-nums">{p.price}</p>
                  <p className={`mt-3 flex-1 text-[14px] tabular-nums ${p.primary ? "text-[var(--on-deep-muted)]" : "text-body"}`}>
                    {p.coins.toLocaleString("en-IN")} Sparks · up to about {Math.max(1, Math.floor(p.coins / perApp))} applications
                    <br />
                    {p.note}
                  </p>
                  {p.primary ? (
                    <ChromeButton className="mt-6 px-4 py-3 text-[15px] sm:text-[15px]">Add to Chrome</ChromeButton>
                  ) : (
                    <Link
                      href="/signup"
                      className="focus-ring mt-6 inline-flex items-center justify-center rounded-[12px] px-4 py-3 text-[15px] font-semibold shadow-[inset_0_0_0_1.5px_var(--foreground)] transition hover:bg-[var(--mint)]"
                    >
                      {billingEnabled ? "Get started" : "Start free"}
                    </Link>
                  )}
                </div>
              ))}
            </div>
            <CustomAmountStrip custom={custom} billingEnabled={billingEnabled} className="mt-4 bg-[var(--background)]" />
            <p className="mt-4 text-[13.5px] text-[var(--muted)]">
              A full application is {sparks(perApp)}: score {r.score ?? 1}, resume {r.resume ?? 3}, cover letter {r.cover_letter ?? 2},
              recruiter email {r.email ?? 1}. {STARTING_PRICE_NOTE}
              {billingEnabled && " Paid via Razorpay (UPI, card, netbanking)."} Spark packs are not refundable.
            </p>
            <nav aria-label="Free tools" data-reveal="" className="mt-8 flex flex-wrap items-center gap-2 text-[14px]">
              <span className="mr-1 text-[var(--muted)]">Try free checkers before installing:</span>
              {FREE_TOOLS.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  className="focus-ring rounded-full border border-[var(--line)] bg-[var(--background)] px-3 py-1.5 text-[13.5px] font-semibold transition hover:border-[var(--border-strong)]"
                >
                  {t.label}
                </Link>
              ))}
            </nav>
          </div>
        </section>

        {/* Reviews: only real, admin-approved ones; hidden until there is one */}
        {reviews.length > 0 && (
          <section id="reviews" aria-labelledby="reviews-title" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-20 sm:px-8 sm:pt-28">
            <h2 id="reviews-title" data-reveal="" className="text-[32px] leading-[1.05] font-bold tracking-[-0.035em] sm:text-[40px]">
              What job seekers say
            </h2>
            <ul data-reveal="" className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {reviews.map((rv, i) => (
                <li key={i} className="flex flex-col rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-6">
                  <p className="text-[15px] font-semibold text-[var(--warning)]" aria-label={`${rv.rating} out of 5`}>
                    {"★".repeat(rv.rating)}
                    <span className="text-[var(--border-strong)]">{"★".repeat(5 - rv.rating)}</span>
                  </p>
                  <blockquote className="mt-3 flex-1 text-[15px] leading-relaxed">“{rv.text}”</blockquote>
                  <p className="mt-4 text-sm font-semibold">
                    {rv.name}
                    {rv.role && <span className="font-normal text-[var(--muted)]"> · {rv.role}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* FAQ structured data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: faq
                .filter((f) => typeof f.a === "string" || f.text)
                .map((f) => ({
                  "@type": "Question",
                  name: f.q,
                  acceptedAnswer: { "@type": "Answer", text: typeof f.a === "string" ? f.a : f.text },
                })),
            }).replace(/</g, "\\u003c"),
          }}
        />

        {/* FAQ: 2-column grid */}
        <section id="faq" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[12.5px] font-bold tracking-[0.14em] text-[var(--accent)] uppercase">FAQ</p>
                <h2 className="mt-2 text-[32px] leading-[1.08] font-bold tracking-[-0.035em] sm:text-[44px]">
                  Common questions
                </h2>
              </div>
              <p className="text-[15.5px] text-body">
                More in the{" "}
                <Link href="/how-it-works" className="font-semibold underline underline-offset-4">
                  how it works guide
                </Link>{" "}
                or{" "}
                <Link href="/contact" className="font-semibold underline underline-offset-4">
                  write to us
                </Link>
                .
              </p>
            </div>
            <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
              {faq.map((item, i) => (
                <details
                  key={item.q}
                  data-reveal=""
                  open={i < 2}
                  className="group rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-6 py-1"
                >
                  <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-4 py-4 [&::-webkit-details-marker]:hidden">
                    <h3 className="text-[16px] font-bold sm:text-[17px]">{item.q}</h3>
                    <span
                      aria-hidden="true"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--line)] text-[17px] leading-none transition group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="pb-5 pr-6 text-[14.5px] leading-[1.65] text-body">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA: extension-only */}
        <section className="bg-[var(--deep)] px-5 py-24 text-center text-white sm:px-8 sm:py-32">
          <div data-reveal="" className="mx-auto max-w-[900px]">
            <h2 className="text-[clamp(36px,9vw,48px)] leading-[1.04] font-bold tracking-[-0.045em] text-balance sm:text-[clamp(48px,6vw,78px)] sm:leading-[1.0]">
              Apply less. Get noticed more.
            </h2>
            <p className="mx-auto mt-5 max-w-[580px] text-[17px] leading-[1.6] text-[var(--on-deep-muted)]">
              Install the free Chrome extension, sign in once, and let ApplyAlter help you match, tailor, and apply
              with confidence.
            </p>
            <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <ChromeButton className="w-full sm:w-auto" />
              <SendToComputer className="w-full sm:w-auto" />
              <Link
                href="#demo"
                className="focus-ring inline-flex w-full items-center justify-center rounded-[12px] border border-white/25 px-6 py-[15px] text-[16px] font-semibold text-white transition hover:bg-white/10 sm:w-auto sm:text-[17px]"
              >
                How the extension works
              </Link>
            </div>
            <p className="mt-6 text-[14px] text-[var(--on-deep-muted)]">
              Free on Chrome Web Store · Works on Chrome, Edge &amp; Brave · No card needed
            </p>
          </div>
        </section>
      </main>

      <SiteFooter cta={false} />
    </div>
  );
}
