import {
  AlarmClock,
  Check,
  Chrome,
  FileCheck2,
  FilePenLine,
  LayoutDashboard,
  Mail,
  Puzzle,
  Search,
  ShieldAlert,
  Sparkles,
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { JsonLd } from "@/components/JsonLd";
import { LandingHeroShowcase } from "@/components/LandingHeroShowcase";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CustomAmountStrip, PaymentsClosedNote, STARTING_PRICE_NOTE } from "@/components/PricingExtras";
import { loadLandingConfig, type ApiPricing } from "@/lib/landingConfig";
import { sparks } from "@/lib/sparks";
import {
  buildRouteMetadata,
  buildSoftwareApplicationJsonLd,
  fetchPublicBootstrap,
  fetchPublicTestimonials,
} from "@/lib/seo";
import { CHROME_STORE_URL } from "@/lib/site";

/* Public home page for logged-out visitors: crystal-clear split between Web App and Chrome Extension. */

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/", {
    title: "AI-Powered Job Assistant · Get Shortlisted Faster",
    description:
      "An AI-powered job assistant for India across web and Chrome: daily job matches, honest resume tailoring, 1-click form autofill, and recruiter outreach. Start free.",
  });
}

/** "6:00 AM" style label for an hour in India time. */
function clock(hour: number, minute = 0): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 || 12}:${String(minute).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

type Faq = { q: string; a: ReactNode; /** Plain text for the FAQ structured data, when `a` has links. */ text?: string };

/** Answers to what people actually ask search engines and AI assistants. Prices and Sparks come from the
    live config, so the answers never go stale. */
function buildFaq(b: ApiPricing, billingEnabled: boolean): Faq[] {
  const daily = b.daily_enabled && b.daily_coins > 0 ? b.daily_coins : 0;
  const packs = [...b.packs].sort((x, y) => x.price_inr - y.price_inr);
  const cheapest = packs[0];
  return [
    {
      q: "What is ApplyAlter?",
      a: "ApplyAlter is a job search tool for India, on the web and as a Chrome extension. Every morning it finds fresh jobs that match your resume. Then it helps you apply to the good ones: a resume tailored to each job, the application form filled in for you to check, the recruiter to contact, and a reminder to follow up. It works best for tech and office roles in Indian cities, for freshers and experienced people, and remote roles open to India.",
    },
    {
      q: "Is ApplyAlter free?",
      a: `Yes, to start. Daily job matches, the tracker, follow-up reminders, form filling in the Chrome extension and the free checkers cost nothing. Writing and scoring work (match scores, tailored resumes, cover letters, recruiter search) uses Sparks. New accounts get ${sparks(b.signup_coins)}${daily ? `, and you can collect ${sparks(daily)} more every weekday` : ""}.${cheapest ? (billingEnabled ? ` After that, packs start at ₹${cheapest.price_inr.toLocaleString("en-IN")}, paid once. Nothing renews.` : " Buying more sparks isn't open yet, so for now everything runs on the free sparks.") : ""}`,
    },
    {
      q: "Will it apply to jobs for me?",
      a: "It does everything up to the Submit button. You check the form and press it. Auto-apply bots get accounts flagged, and recruiters can tell.",
    },
    {
      q: "Does the tailored resume make things up?",
      a: "No. It reorders and rewrites only facts from your resume, and you can edit every line before you download the PDF.",
    },
    {
      q: "Does it cover Naukri and LinkedIn?",
      a: "LinkedIn jobs arrive through Google Jobs. For Naukri, open the job and click the extension, or paste the link. ApplyAlter never logs in to your Naukri or LinkedIn account.",
    },
    {
      q: "Who sees my resume?",
      a: (
        <>
          Only you, until you submit an application. Never sold or shared. Delete everything any time. Details in{" "}
          <Link href="/privacy" className="font-semibold text-[var(--foreground)] underline underline-offset-2">
            Privacy
          </Link>
          .
        </>
      ),
      text: "Only you, until you submit an application. Never sold or shared. Delete everything any time.",
    },
  ];
}

const FREE_TOOLS: { href: string; label: string; note: string }[] = [
  { href: "/resume-builder", label: "ATS resume builder", note: "3 clean PDF templates" },
  { href: "/ats-resume-checker", label: "ATS checker", note: "Fix formatting traps" },
  { href: "/resume-keyword-checker", label: "Keyword checker", note: "Spot missing skills" },
  { href: "/resume-score", label: "Resume score", note: "Compare with live JDs" },
  { href: "/fake-job-checker", label: "Fake job checker", note: "Detect fee scams" },
  { href: "/linkedin-profile-checker", label: "Profile checker", note: "Naukri & LinkedIn audit" },
];

type SurfaceFeature = { icon: ReactNode; title: string; detail: string; badge: string };

const APP_FEATURES = (runTime: string, tailorCost: number, peopleCost: number, interviewPrep: boolean): SurfaceFeature[] => [
  {
    icon: <Search className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: `Daily ${runTime} shortlist`,
    detail: "Scans Google Jobs, Greenhouse, Lever, Ashby, Adzuna & career pages; removes duplicates and fee scams.",
    badge: "Free",
  },
  {
    icon: <FilePenLine className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "Honest resume tailor & PDF builder",
    detail: "Finds missing keywords, rewrites bullets only from your facts, and exports 3 ATS-friendly A4 templates.",
    badge: `From ${sparks(tailorCost)}`,
  },
  {
    icon: <UserRound className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "Recruiter, manager & alumni finder",
    detail: "Finds verified recruiter emails (never guessed), writes Gmail outreach & LinkedIn referral notes.",
    badge: `From ${sparks(peopleCost)}`,
  },
  {
    icon: <Sparkles className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "Naukri & LinkedIn profile optimizer",
    detail: "0–100 recruiter-search score with headline, summary & skills rewrites based on real Indian JDs.",
    badge: "Free check",
  },
  {
    icon: <AlarmClock className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: interviewPrep ? "Tracker, follow-ups & interview prep" : "Application tracker & Day-7 follow-ups",
    detail: "Tracks Saved → Applied → Interview and drafts polite follow-up messages when recruiters don’t reply.",
    badge: "Free",
  },
];

const EXTENSION_FEATURES = (tailorCost: number, formCost: number): SurfaceFeature[] => [
  {
    icon: <ShieldAlert className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "Instant skill check on any job page",
    detail: "Open any job on LinkedIn, Naukri, Indeed or a career site to see matching vs missing skills right away.",
    badge: "Free",
  },
  {
    icon: <Check className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "Live match % badges on search results",
    detail: "Shows a match % and Applied badge right on LinkedIn, Naukri & Indeed job lists so you skip weak roles.",
    badge: "Free",
  },
  {
    icon: <FileCheck2 className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "Side-panel fit check, tailor & cover letter",
    detail: "Score your fit, fix missing gaps, and tailor your resume or cover letter without leaving the job tab.",
    badge: `From ${sparks(tailorCost)}`,
  },
  {
    icon: <Puzzle className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "1-click smart form autofill + PDF attach",
    detail: "Fills name, phone, CTC, notice period & links on Workday, Greenhouse, Lever, Ashby & Naukri forms.",
    badge: "Free",
  },
  {
    icon: <Mail className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />,
    title: "AI answers for screening questions",
    detail: "Drafts honest, role-specific answers for open-ended questions; you review everything and click Submit.",
    badge: `${sparks(formCost)} / q`,
  },
];

export default async function WelcomePage() {
  const [{ billing, billingEnabled, custom, interviewPrepEnabled, runHour }, boot, reviews] = await Promise.all([
    loadLandingConfig(),
    fetchPublicBootstrap(),
    fetchPublicTestimonials(),
  ]);
  const homeSchema =
    boot?.pages.find((p) => p.slug === "/")?.structured_data ||
    buildSoftwareApplicationJsonLd({ baseUrl: boot?.global.resolved_base_url });

  const r = billing.rates;
  const perApp = Math.max(1, (r.score ?? 1) + (r.resume ?? 3) + (r.cover_letter ?? 2) + (r.email ?? 1));
  const faq = buildFaq(billing, billingEnabled);
  const daily = billing.daily_enabled && billing.daily_coins > 0 ? billing.daily_coins : 0;

  const packTags: Record<string, string> = {
    c99: "Try it out",
    c199: "A focused job search",
    c499: "Applying every day",
  };

  const pricingRows = [
    {
      name: "Free",
      tag: "Every new account",
      price: "₹0",
      coins: String(billing.signup_coins),
      apps: String(Math.max(1, Math.floor(billing.signup_coins / perApp))),
      cta: "Start free",
      primary: true,
    },
    ...billing.packs.map((p) => ({
      name: p.name,
      tag: packTags[p.code] || "Spark pack",
      price: `₹${p.price_inr.toLocaleString("en-IN")}`,
      coins: p.coins.toLocaleString("en-IN"),
      apps: String(Math.max(1, Math.floor(p.coins / perApp))),
      // Payments off: show the price, but don't offer a purchase checkout would refuse.
      cta: billingEnabled ? "Choose" : "Start free",
      primary: false,
    })),
  ];

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[var(--background)] text-[var(--foreground)]">
      <JsonLd data={homeSchema} />
      <PublicHeader active="home" />

      <main id="main-content" className="flex-1">
        {/* 1 · Option 1 Centered Spotlight Hero + Unified Web App & Chrome Extension Window */}
        <section className="relative isolate mx-auto max-w-[1240px] px-5 pt-9 pb-16 sm:px-8 sm:pt-14 sm:pb-24">
          <div
            aria-hidden="true"
            className="hero-grid pointer-events-none absolute top-0 -bottom-16 left-1/2 -z-10 w-screen -translate-x-1/2"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[220px] left-1/2 -z-10 h-[520px] w-[min(920px,95vw)] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,var(--mint)_0%,transparent_70%)] opacity-60 blur-2xl dark:opacity-20"
          />

          <div className="mx-auto max-w-[780px] text-center">
            <p className="anim-enter inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--mint)]/70 px-3.5 py-1 text-[13px] font-semibold text-[var(--foreground)] dark:bg-[var(--surface)]">
              Web App + Chrome Extension · Built for India
            </p>

            <h1 className="anim-enter mt-5 text-[clamp(38px,9.6vw,54px)] leading-[1.06] font-bold tracking-[-0.04em] sm:text-[clamp(48px,5.6vw,74px)] sm:leading-[1.04]">
              Don’t get{" "}
              <span className="relative inline-block text-[var(--struck)]">
                applied
                <svg
                  viewBox="0 0 300 40"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[46%] -left-[2%] h-[18%] w-[104%]"
                >
                  <path
                    d="M4 26 C 80 14, 190 22, 296 12"
                    pathLength={1}
                    fill="none"
                    stroke="currentColor"
                    className="anim-strike-draw text-[var(--foreground)]"
                    strokeWidth="7"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="sr-only">, </span>
              <br />
              get{"\u00A0"}
              <span className="relative inline-block">
                shortlisted.
                <svg
                  viewBox="0 0 320 28"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-[0.14em] left-0 h-[0.22em] w-full"
                >
                  <path
                    d="M4 18 Q 160 4 316 14"
                    pathLength={1}
                    fill="none"
                    stroke="currentColor"
                    className="anim-strike-draw text-[var(--accent)]"
                    strokeWidth="7"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h1>

            <p className="anim-enter anim-enter-delay-1 mx-auto mt-5 max-w-[600px] text-[16.5px] leading-[1.6] text-pretty text-body sm:text-[18.5px]">
              An <strong>AI-powered job assistant</strong> across web and Chrome: daily job matches in the web app, plus
              fit check, honest resume tailoring &amp; 1-click autofill right inside Chrome.
            </p>

            <div className="anim-enter anim-enter-delay-1 mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                href="/signup"
                className="focus-ring inline-flex min-h-[48px] items-center justify-center rounded-[12px] bg-[var(--green)] px-6 text-[16px] font-semibold text-white shadow-sm transition hover:bg-[var(--green-hover)]"
              >
                Start free · {sparks(billing.signup_coins)}
              </Link>
              <a
                href={CHROME_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 text-[15.5px] font-semibold text-[var(--foreground)] transition hover:border-[var(--border-strong)] hover:bg-[var(--mint)]/45"
              >
                <Chrome className="h-4 w-4" aria-hidden="true" />
                Add to Chrome
              </a>
              <Link
                href="/ats-resume-checker"
                className="focus-ring inline-flex min-h-[44px] items-center justify-center px-2 text-[14.5px] font-semibold text-[var(--foreground)] transition hover:text-[var(--green)]"
              >
                Try free ATS check →
              </Link>
            </div>

            <p className="anim-enter anim-enter-delay-2 mt-4 text-[13px] text-[var(--muted)]">
              Works beside: LinkedIn · Naukri · Indeed · Workday · Greenhouse · Lever
            </p>
          </div>

          <LandingHeroShowcase runClock={clock(runHour)} />
        </section>

        {/* 2 · Clear 2-part breakdown: Web App features vs Chrome Extension features */}
        <section id="features" aria-labelledby="surfaces-title" className="scroll-mt-20 bg-[var(--surface)] px-5 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="max-w-[760px]">
              <p className="text-[13px] font-semibold tracking-[0.04em] text-[var(--accent)] uppercase">
                Two tools, one simple workflow
              </p>
              <h2
                id="surfaces-title"
                className="mt-2 text-[30px] leading-[1.08] font-bold tracking-[-0.04em] text-balance sm:text-[46px] sm:leading-[1.05]"
              >
                Everything in the Web App, plus instant superpowers in Chrome.
              </h2>
              <p className="mt-3 text-[16.5px] leading-[1.6] text-body">
                Use the web app to plan your search and tailor resumes, or keep the Chrome extension open beside any job
                post while you browse. Both stay synced to one account.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Web App Features */}
              <article data-reveal="" className="card-hover flex flex-col rounded-[24px] border border-[var(--line)] bg-[var(--background)] p-6 sm:p-8">
                <header className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mint)] px-3 py-1 text-[12px] font-bold text-[var(--foreground)]">
                      <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                      Web App
                    </span>
                    <h3 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">Plan, tailor &amp; reach recruiters</h3>
                    <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                      Your daily job search workspace at applyalter.in
                    </p>
                  </div>
                </header>

                <ul className="mt-6 flex-1 space-y-4">
                  {APP_FEATURES(clock(runHour), r.resume ?? 3, r.people ?? 3, interviewPrepEnabled).map((f) => (
                    <li key={f.title} className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--surface)]">
                        {f.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-[15.5px] font-bold">{f.title}</h4>
                          <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--muted)] border border-[var(--line)]">
                            {f.badge}
                          </span>
                        </div>
                        <p className="mt-1 text-[14px] leading-[1.5] text-body">{f.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>

                <footer className="mt-6 flex flex-wrap items-center gap-4 border-t border-[var(--line)] pt-5">
                  <Link
                    href="/signup"
                    className="focus-ring inline-flex min-h-[42px] items-center justify-center rounded-[10px] bg-[var(--green)] px-5 text-[14.5px] font-semibold text-white transition hover:bg-[var(--green-hover)]"
                  >
                    Open Web App free
                  </Link>
                  <Link href="/features" className="focus-ring text-[14px] font-semibold underline underline-offset-4">
                    All features →
                  </Link>
                </footer>
              </article>

              {/* Chrome Extension Features */}
              <article data-reveal="" className="card-hover flex flex-col rounded-[24px] border border-[var(--line)] bg-[var(--mint)]/45 p-6 sm:p-8 dark:bg-[var(--surface-2)]">
                <header className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--deep)] px-3 py-1 text-[12px] font-bold text-white">
                      <Chrome className="h-3.5 w-3.5" aria-hidden="true" />
                      Chrome Extension
                    </span>
                    <h3 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">Apply fast right on the job page</h3>
                    <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                      Side panel on LinkedIn, Naukri, Indeed, Workday &amp; ATS forms
                    </p>
                  </div>
                </header>

                <ul className="mt-6 flex-1 space-y-4">
                  {EXTENSION_FEATURES(r.resume ?? 3, r.form_answer ?? 1).map((f) => (
                    <li key={f.title} className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--surface)]">
                        {f.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-[15.5px] font-bold">{f.title}</h4>
                          <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--muted)] border border-[var(--line)]">
                            {f.badge}
                          </span>
                        </div>
                        <p className="mt-1 text-[14px] leading-[1.5] text-body">{f.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>

                <footer className="mt-6 flex flex-wrap items-center gap-4 border-t border-[var(--line)] pt-5">
                  <a
                    href={CHROME_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-ring inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[10px] bg-[var(--deep)] px-5 text-[14.5px] font-semibold text-white transition hover:opacity-90"
                  >
                    Add to Chrome — free
                  </a>
                  <Link href="/chrome-extension" className="focus-ring text-[14px] font-semibold underline underline-offset-4">
                    What it can access →
                  </Link>
                </footer>
              </article>
            </div>

            {/* Free public tools strip */}
            <div data-reveal="" className="mt-8 rounded-[20px] border border-[var(--line)] bg-[var(--background)] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[15px] font-bold">Free tools you can use right now (no login needed)</p>
                <Link href="/why-no-interview-calls" className="text-[13.5px] font-semibold underline underline-offset-4">
                  Why applications get skipped →
                </Link>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
                {FREE_TOOLS.map((t) => (
                  <Link
                    key={t.href}
                    href={t.href}
                    className="focus-ring rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 transition hover:border-[var(--border-strong)]"
                  >
                    <span className="block text-[14px] font-bold">{t.label}</span>
                    <span className="mt-0.5 block text-[12px] text-[var(--muted)]">{t.note}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 3 · How it works: 4 compact steps */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-20 px-5 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-[1240px]">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2
                  id="how-title"
                  data-reveal=""
                  className="max-w-[720px] text-[30px] leading-[1.08] font-bold tracking-[-0.04em] text-balance sm:text-[46px] sm:leading-[1.05]"
                >
                  How it works, in four steps
                </h2>
                <p data-reveal="" className="mt-3 text-[16.5px] text-body">
                  Set up once in two minutes. You stay in control and press Submit yourself.
                </p>
              </div>
              <Link href="/how-it-works" className="focus-ring text-[14.5px] font-semibold underline underline-offset-4">
                Full step-by-step guide →
              </Link>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["01", "Upload your resume", "Set target roles, cities or remote, and let the morning shortlist scan fresh jobs.", "2 min setup"],
                ["02", "Check fit & gaps", "See your 0–100 score, matching skills, and missing keywords before you waste an apply.", `${sparks(r.score ?? 1)} · Free quick-look`],
                ["03", "Tailor honestly", "Rewrite summary & bullets using only your real experience; download clean ATS PDFs.", `From ${sparks(r.resume ?? 3)}`],
                ["04", "Autofill & follow up", "Extension fills the form & attaches your PDF. Find recruiters and send Day-7 follow-ups.", "Autofill free"],
              ].map(([num, title, desc, meta]) => (
                <article
                  key={num}
                  data-reveal=""
                  className="card-hover flex flex-col justify-between rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6"
                >
                  <div>
                    <span className="text-[12.5px] font-bold text-[var(--muted)] tabular-nums">{num}</span>
                    <h3 className="mt-1.5 text-[18px] font-bold tracking-[-0.02em]">{title}</h3>
                    <p className="mt-2 text-[14px] leading-[1.55] text-body">{desc}</p>
                  </div>
                  <p className="mt-4 text-[12.5px] font-semibold text-[var(--green)]">{meta}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 06 · Pricing table */}
        {/* What users say: only real reviews they allowed us to show, approved by an admin, in their own words.
            Hidden until there is one. No star-rating schema: Google ignores a site's reviews of itself. */}
        {reviews.length > 0 && (
          <section id="reviews" aria-labelledby="reviews-title" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pb-20 sm:px-8 sm:pb-24">
            <div data-reveal="" className="border-t border-[var(--border-strong)] pt-16">
              <h2 id="reviews-title" className="text-[32px] leading-[1.05] font-bold tracking-[-0.035em] sm:text-[40px]">
                What job seekers say
              </h2>
              <p className="mt-3 max-w-xl text-[15px] text-[var(--muted)]">
                From people using ApplyAlter, shown with their permission and in their own words.
              </p>
            </div>
            <ul data-reveal="" className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {reviews.map((r, i) => (
                <li key={i} className="flex flex-col rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-6">
                  <p className="text-[15px] font-semibold text-[var(--warning)]" aria-label={`${r.rating} out of 5`}>
                    {"★".repeat(r.rating)}
                    <span className="text-[var(--border-strong)]">{"★".repeat(5 - r.rating)}</span>
                  </p>
                  <blockquote className="mt-3 flex-1 text-[15px] leading-relaxed">“{r.text}”</blockquote>
                  <p className="mt-4 text-sm font-semibold">
                    {r.name}
                    {r.role && <span className="font-normal text-[var(--muted)]"> · {r.role}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="pricing" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="flex flex-wrap items-end justify-between gap-6">
              <h2 className="max-w-[640px] text-[32px] leading-[1.08] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]">
                Pay for the applications you send. Nothing else.
              </h2>
              <p className="max-w-[420px] text-[16px] leading-[1.55] text-body">
                Daily job matches, tracking and follow-up reminders are always free. Writing and scoring work costs Sparks.
                {billingEnabled && " One payment by UPI, card or netbanking, nothing renews."}
                {daily > 0 && <> Plus {sparks(daily)} free to collect every weekday{billing.streak_bonus > 0 && billing.streak_days > 0 && <>, and {sparks(billing.streak_bonus)} extra for {billing.streak_days} weekdays in a row</>}.</>}
              </p>
            </div>

            <PaymentsClosedNote billing={billing} billingEnabled={billingEnabled} className="mt-8" />

            {/* Phones: one card per pack instead of a sideways-scrolling table */}
            <div className="mt-8 space-y-3 sm:hidden">
              {pricingRows.map((p) => (
                <div key={p.name} data-reveal="" className="card-hover rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <b className="text-[18px] font-bold">{p.name}</b>
                      <p className="text-[13.5px] text-[var(--muted)]">{p.tag}</p>
                    </div>
                    <span className="text-[26px] leading-none font-bold tracking-[-0.03em] whitespace-nowrap tabular-nums">{p.price}</span>
                  </div>
                  <p className="mt-2.5 text-[14px] text-body tabular-nums">
                    {p.coins} sparks · up to about {p.apps} full applications
                  </p>
                  <Link
                    href="/signup"
                    className={`focus-ring mt-3.5 flex min-h-[46px] items-center justify-center rounded-[12px] text-[15px] font-semibold transition ${
                      p.primary
                        ? "bg-[var(--green)] text-white hover:bg-[var(--green-hover)]"
                        : "bg-[var(--surface)] text-[var(--foreground)] shadow-[inset_0_0_0_1.5px_var(--foreground)] hover:bg-[var(--mint)]"
                    }`}
                  >
                    {p.cta}
                  </Link>
                </div>
              ))}
            </div>

            <div data-reveal="" className="relative mt-10 hidden overflow-x-auto rounded-[22px] border border-[var(--line)] bg-[var(--surface)] sm:block">
              <table className="w-full min-w-[640px] border-collapse text-[16px]">
                <thead>
                  <tr className="text-left text-[14px] text-[var(--muted)]">
                    <th scope="col" className="px-7 py-5 font-semibold">
                      Pack
                    </th>
                    <th scope="col" className="px-4 py-5 text-right font-semibold">
                      Price
                    </th>
                    <th scope="col" className="px-4 py-5 text-right font-semibold">
                      Sparks
                    </th>
                    <th scope="col" className="px-4 py-5 text-right font-semibold">
                      Full applications
                    </th>
                    <th scope="col" className="px-7 py-5">
                      <span className="visually-hidden">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pricingRows.map((p) => (
                    <tr key={p.name} className="border-t border-[var(--mint)]">
                      <td className="px-7 py-[22px]">
                        <b className="text-[19px] font-bold">{p.name}</b>
                        <br />
                        <span className="text-[14px] text-[var(--muted)]">{p.tag}</span>
                      </td>
                      <td className="px-4 py-[22px] text-right text-[28px] font-bold tracking-[-0.03em] whitespace-nowrap tabular-nums">
                        {p.price}
                      </td>
                      <td className="px-4 py-[22px] text-right tabular-nums">{p.coins}</td>
                      <td className="px-4 py-[22px] text-right tabular-nums">up to {p.apps}</td>
                      <td className="px-7 py-[22px] text-right">
                        <Link
                          href="/signup"
                          className={`focus-ring inline-flex items-center justify-center rounded-[10px] px-4 py-[11px] text-[15px] font-semibold whitespace-nowrap transition ${
                            p.primary
                              ? "bg-[var(--green)] text-white hover:bg-[var(--green-hover)]"
                              : "bg-[var(--surface)] text-[var(--foreground)] shadow-[inset_0_0_0_1.5px_var(--foreground)] hover:bg-[var(--mint)]"
                          }`}
                        >
                          {p.cta}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <CustomAmountStrip custom={custom} billingEnabled={billingEnabled} className="mt-4" />

            <p className="mt-3.5 text-[14px] text-body">
              A full application is {sparks(perApp)}: match score {r.score ?? 1}, tailored resume {r.resume ?? 3}, cover
              letter {r.cover_letter ?? 2}, recruiter email {r.email ?? 1}. {STARTING_PRICE_NOTE} Spark packs are
              one-time payments and are not refundable.
            </p>
          </div>
        </section>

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

        {/* 06 · FAQ */}
        <section id="faq" className="scroll-mt-20 px-5 pb-20 sm:px-8 sm:pb-24">
          <div className="mx-auto flex max-w-[1240px] flex-wrap gap-10 border-t border-[var(--border-strong)] pt-16 lg:gap-14">
            <div data-reveal="" className="min-w-[240px] flex-[1_1_300px]">
              <h2 className="text-[32px] leading-[1.08] font-bold tracking-[-0.035em] sm:text-[40px]">
                Before you sign up
              </h2>
              <p className="mt-3.5 text-[16px] text-body">
                More answers in the{" "}
                <Link href="/how-it-works" className="font-semibold underline underline-offset-4">
                  step-by-step guide
                </Link>
                . Something else?{" "}
                <Link href="/contact" className="font-semibold underline underline-offset-4">
                  Write to us
                </Link>
                .
              </p>
            </div>
            {/* one question per row, answer folded: the page stays short on phones; answers stay in the HTML */}
            <div className="min-w-0 flex-[3_1_600px] divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {faq.map((item, i) => (
                <details key={item.q} data-reveal="" open={i === 0} className="group">
                  <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-4 py-5 [&::-webkit-details-marker]:hidden">
                    <h3 className="text-[17px] font-bold sm:text-[18px]">{item.q}</h3>
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line)] text-[18px] leading-none transition group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="-mt-1 pb-5 pr-10 text-[15px] leading-[1.65] text-body">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 06 · Final CTA + Dark Green Footer */}
        <section className="bg-[var(--deep)] px-5 pt-20 text-white sm:px-8 sm:pt-24">
          <div data-reveal="" className="mx-auto max-w-[1240px]">
            <h2 className="max-w-[980px] text-[clamp(32px,8.6vw,44px)] leading-[1.05] font-bold tracking-[-0.045em] text-balance sm:text-[clamp(44px,6vw,84px)] sm:leading-[1.02]">
              Tomorrow morning, your first{"\u00A0"}shortlist.
            </h2>
            <div className="mt-9 grid gap-3 pb-6 sm:flex sm:flex-wrap sm:items-center">
              <Link
                href="/signup"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--green)] px-6 py-4 text-[16px] font-semibold text-white transition hover:bg-[var(--green-hover)] sm:text-[17px]"
              >
                Upload my resume
              </Link>
              <span className="text-[15px] text-[var(--on-deep-muted)]">Two minutes. No card. Delete your data any time.</span>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter cta={false} />
    </div>
  );
}
