import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { JsonLd } from "@/components/JsonLd";
import { LandingWalkthrough } from "@/components/LandingWalkthrough";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { loadLandingConfig, type ApiPricing } from "@/lib/landingConfig";
import { sparks } from "@/lib/sparks";
import {
  buildRouteMetadata,
  buildSoftwareApplicationJsonLd,
  fetchPublicBootstrap,
  fetchPublicTestimonials,
} from "@/lib/seo";
import { CHROME_STORE_URL } from "@/lib/site";

/* Public home page for logged-out visitors: the Chrome extension first, the web app alongside it. */

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/", {
    title: "Get shortlisted, not just applied: AI job search for India",
    description:
      "A Chrome side panel that scores each job, tailors your resume from your own facts and fills the form for you to check. Plus fresh, scam-checked job matches every morning. Start free.",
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
function buildFaq(b: ApiPricing): Faq[] {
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
      a: `Yes, to start. Daily job matches, the tracker, follow-up reminders, form filling in the Chrome extension and the free checkers cost nothing. Writing and scoring work (match scores, tailored resumes, cover letters, recruiter search) uses Sparks. New accounts get ${sparks(b.signup_coins)}${daily ? `, and you can collect ${sparks(daily)} more every weekday` : ""}.${cheapest ? ` After that, packs start at ₹${cheapest.price_inr.toLocaleString("en-IN")}, paid once. Nothing renews.` : ""}`,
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
      a: "Yes. With the Chrome extension, open any job on LinkedIn or Naukri and the side panel reads it from your own tab. On the web, LinkedIn jobs also reach your morning shortlist through Google Jobs, and you can paste any job link. ApplyAlter never asks for your Naukri or LinkedIn password.",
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

/** Why applications get no reply, each with the free check that shows it. The page's answer to the question
    people actually search for. */
const NO_CALL_REASONS: { t: string; b: string; href: string; cta: string }[] = [
  {
    t: "Your resume misses the job’s words",
    b: "Recruiters and ATS filters look for the skills named in the job post. If they aren’t in your resume, it gets skipped.",
    href: "/resume-keyword-checker",
    cta: "Resume keyword checker, free",
  },
  {
    t: "Software can’t read your resume",
    b: "Tables, two columns, missing sections and no numbers make an ATS read your resume badly or not at all.",
    href: "/ats-resume-checker",
    cta: "ATS resume checker, free",
  },
  {
    t: "The job was fake, old or already filled",
    b: "Fee-charging “offers” and posts open for months rarely lead to a call. Fresh posts get read first.",
    href: "/fake-job-checker",
    cta: "Fake job checker, free",
  },
];

const FREE_TOOLS: { href: string; label: string }[] = [
  { href: "/ats-resume-checker", label: "ATS checker" },
  { href: "/resume-keyword-checker", label: "Keyword checker" },
  { href: "/linkedin-profile-checker", label: "Profile checker" },
  { href: "/fake-job-checker", label: "Fake job checker" },
  { href: "/resume-score", label: "Resume score" },
];

/** Everything else ApplyAlter does, one link each, so the home page stays short. */
const MORE_LINKS = (interviewPrep: boolean): { href: string; label: string }[] => [
  { href: "/fake-job-checker", label: "Fake job checks" },
  { href: "/job-application-tracker", label: "Application tracker" },
  { href: "/profile-optimizer", label: "Naukri & LinkedIn profile fixes" },
  { href: "/recruiter-outreach", label: "Recruiter outreach" },
  { href: "/features", label: interviewPrep ? "Interview prep" : "Interview prep (soon)" },
  { href: "/features", label: "All features" },
];

export default async function WelcomePage() {
  const [{ billing, interviewPrepEnabled, runHour }, boot, reviews] = await Promise.all([
    loadLandingConfig(),
    fetchPublicBootstrap(),
    fetchPublicTestimonials(),
  ]);
  const homeSchema =
    boot?.pages.find((p) => p.slug === "/")?.structured_data ||
    buildSoftwareApplicationJsonLd({ baseUrl: boot?.global.resolved_base_url });

  const r = billing.rates;
  const perApp = Math.max(1, (r.score ?? 1) + (r.resume ?? 3) + (r.cover_letter ?? 2) + (r.email ?? 1));
  const faq = buildFaq(billing);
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
      cta: "Choose",
      primary: false,
    })),
  ];

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[var(--background)] text-[var(--foreground)]">
      <JsonLd data={homeSchema} />
      <PublicHeader active="home" />

      <main id="main-content" className="flex-1">
        {/* 04 · Hero */}
        <section className="relative isolate mx-auto max-w-[1240px] px-5 pt-10 sm:px-8 sm:pt-[56px]">
          {/* Faint grid behind the hero, full page width, fading out at the edges */}
          <div
            aria-hidden="true"
            className="hero-grid pointer-events-none absolute top-0 -bottom-24 left-1/2 -z-10 w-screen -translate-x-1/2"
          />
          <p className="anim-enter mb-4 text-[16px] font-semibold text-[var(--accent)] sm:mb-5 sm:text-[19px]">
            For job seekers in India · Chrome extension and web app
          </p>
          <h1 className="anim-enter text-[clamp(38px,11.2vw,56px)] leading-[1.04] [word-spacing:0.04em] font-bold tracking-[-0.045em] sm:text-[clamp(48px,7.4vw,104px)] sm:leading-[1.02]">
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
            {/* read as "Don't get applied, get shortlisted" by search engines and screen readers */}
            <span className="sr-only">, </span>
            <br />
            get{"\u00A0"}
            <span className="relative inline-block">
              shortlisted.
              <svg
                viewBox="0 0 40 30"
                aria-hidden="true"
                className="anim-caret-pop pointer-events-none absolute -bottom-[0.28em] -left-[0.33em] h-[0.32em] w-[0.42em]"
              >
                <path
                  d="M4 26 L20 6 L36 26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </h1>

          <div className="anim-enter anim-enter-delay-1 mt-9 flex flex-col items-start gap-7 sm:mt-11">
            <p className="max-w-[660px] text-[17px] leading-[1.6] text-pretty text-body sm:text-[19px] sm:leading-[1.55]">
              In Chrome, ApplyAlter scores the job you’re looking at, rewrites your resume for it using only your own
              facts, and fills the form for you to check. On the web, a shortlist of fresh, scam-checked jobs is ready
              every morning at {clock(runHour)}.
            </p>
            <div className="grid w-full gap-3 sm:flex sm:w-auto sm:flex-wrap">
              <a
                href={CHROME_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--green)] px-6 py-[15px] text-[16px] font-semibold text-white transition hover:bg-[var(--green-hover)] sm:text-[17px]"
              >
                Add to Chrome, it’s free
              </a>
              <Link
                href="/signup"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--surface)] px-6 py-[15px] text-[16px] font-semibold text-[var(--deep)] shadow-[inset_0_0_0_1.5px_var(--deep)] transition hover:bg-[var(--mint)] dark:text-[var(--foreground)] dark:shadow-[inset_0_0_0_1.5px_var(--border-strong)] sm:text-[17px]"
              >
                Start on the web →
              </Link>
              <a
                href="#walkthrough"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] px-3 py-[15px] text-[15px] font-semibold text-[var(--foreground)] underline underline-offset-4 sm:text-[16px]"
              >
                See the demo ↓
              </a>
            </div>
          </div>
          <nav
            aria-label="Free job search tools"
            className="anim-enter anim-enter-delay-1 mt-6 flex flex-wrap items-center gap-2 text-[14px] text-[var(--muted)]"
          >
            <span className="mr-1 w-full sm:w-auto">Free on web, no card:</span>
            {FREE_TOOLS.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[13.5px] font-semibold text-[var(--foreground)] transition hover:border-[var(--border-strong)]"
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </section>

        {/* Hero proof: an edited resume and this morning's shortlist */}
        <section
          aria-label="Example resume edit and morning shortlist"
          className="mx-auto mt-12 grid max-w-[1240px] grid-cols-1 items-stretch gap-6 px-5 pb-16 sm:mt-[56px] sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
        >
          {/* Left: Edited resume + margin notes */}
          <div className="anim-enter anim-enter-delay-2 card-hover relative grid grid-cols-1 gap-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-[minmax(0,1fr)_190px] sm:p-8 sm:px-9">
            <div>
              <p className="text-[13px] text-[var(--muted)]">Your resume, for Northwind Labs · Senior Frontend</p>
              <p className="mt-[18px] text-[22px] font-bold tracking-[-0.02em]">Asha Rao</p>
              <p className="mt-0.5 text-[14px] text-[var(--muted)]">Frontend engineer · 4 years · Bengaluru</p>

              <p className="mt-[22px] mb-2 text-[13px] font-semibold">Experience</p>
              <p className="aa-strike text-[15px] leading-[1.5]">Worked on checkout page for the website</p>
              <p className="aa-highlight mt-1 inline-block text-[15px] leading-[1.5]">
                Built React + TypeScript checkout used by 40k users a month
              </p>

              <p className="aa-strike mt-3.5 text-[15px] leading-[1.5]">Helped team with performance</p>
              <p className="aa-highlight mt-1 inline-block text-[15px] leading-[1.5]">
                Cut page load from 4.1s to 1.6s with Next.js image and code splitting
              </p>

              <p className="mt-[22px] mb-2 text-[13px] font-semibold">Skills</p>
              <p className="text-[15px] leading-[1.6]">
                React · TypeScript · Next.js · Node.js ·{" "}
                <span className="shadow-[inset_0_-2px_0_var(--foreground)]">GraphQL</span>
              </p>
            </div>

            <div className="hidden flex-col gap-[18px] border-t border-dashed border-[var(--border-strong)] pt-4 font-mono sm:flex text-[12.5px] leading-[1.45] text-body sm:gap-[22px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-[18px]">
              <p className="sm:mt-10">‸ the job asks for React + TS first. Moved up.</p>
              <p>‸ added the number already in your old resume.</p>
              <p>‸ only facts you gave. Nothing invented.</p>
              <p>‸ GraphQL is in the job, not your resume. Worth learning.</p>
            </div>
          </div>

          {/* Right: Dark shortlist card + 3 example rows */}
          <div className="anim-stagger flex flex-col gap-3.5">
            <div className="card-hover relative overflow-hidden rounded-[22px] bg-[var(--deep)] px-5 py-6 text-white sm:px-7 sm:py-[26px]">
              <div className="flex items-start justify-between gap-3 sm:block">
                <p className="text-[13px] text-[var(--on-deep-muted)]">This morning, {clock(runHour)}</p>
                <div
                  aria-hidden="true"
                  className="shrink-0 -rotate-6 rounded-[6px] border-[2.5px] border-white px-2.5 py-1 text-[11px] font-extrabold tracking-[0.08em] sm:absolute sm:top-[22px] sm:right-[22px] sm:-rotate-7 sm:py-[5px] sm:text-[13px]"
                >
                  SHORTLISTED
                </div>
              </div>
              <p className="mt-2.5 text-[24px] leading-[1.12] font-bold tracking-[-0.03em] sm:mt-2 sm:max-w-[78%] sm:text-[30px] sm:leading-[1.1]">
                38 jobs read. 4 worth your time.
              </p>
              <p className="mt-2.5 text-[14px] text-[var(--on-deep-muted)]">9 duplicates and 2 fee-charging scams removed</p>
            </div>

            <div className="card-hover grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 sm:flex sm:gap-[18px] sm:px-[22px] sm:py-[18px]">
              <span className="text-[28px] leading-none font-light tracking-[-0.04em] tabular-nums sm:w-[58px] sm:shrink-0 sm:text-[34px]">
                92
              </span>
              <div className="min-w-0 sm:flex-1">
                <p className="text-[15px] leading-snug font-bold sm:truncate sm:text-[16px]">Senior Frontend Engineer</p>
                <p className="mt-0.5 truncate text-[13.5px] text-[var(--muted)] sm:text-[14px]">Northwind Labs · Bengaluru · 6h ago</p>
              </div>
              <span className="col-start-2 justify-self-start rounded-[8px] bg-[var(--mint)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--foreground)] sm:shrink-0 sm:py-1.5 sm:text-[13px]">
                Resume edited
              </span>
            </div>

            <div className="card-hover grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 sm:flex sm:gap-[18px] sm:px-[22px] sm:py-[18px]">
              <span className="text-[28px] leading-none font-light tracking-[-0.04em] tabular-nums sm:w-[58px] sm:shrink-0 sm:text-[34px]">
                84
              </span>
              <div className="min-w-0 sm:flex-1">
                <p className="text-[15px] leading-snug font-bold sm:truncate sm:text-[16px]">Full Stack Developer</p>
                <p className="mt-0.5 truncate text-[13.5px] text-[var(--muted)] sm:text-[14px]">Kestrel Pay · Pune · 1d ago</p>
              </div>
              <span className="col-start-2 justify-self-start rounded-[8px] px-2.5 py-1 text-[12.5px] font-semibold shadow-[inset_0_0_0_1.5px_var(--foreground)] sm:shrink-0 sm:py-1.5 sm:text-[13px]">
                2 people to ask
              </span>
            </div>

            <div className="hidden grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 text-[var(--struck)] sm:flex sm:gap-[18px] sm:px-[22px] sm:py-[18px]">
              <span className="text-[28px] leading-none font-light tracking-[-0.04em] line-through decoration-[var(--foreground)] sm:w-[58px] sm:shrink-0 sm:text-[34px]">
                —
              </span>
              <div className="min-w-0 sm:flex-1">
                <p className="truncate text-[15px] font-bold line-through decoration-[var(--foreground)] sm:text-[16px]">
                  Data Entry, work from home
                </p>
                <p className="mt-0.5 truncate text-[13.5px] text-[var(--muted)] sm:text-[14px]">
                  Asks ₹2,000 registration fee · removed
                </p>
              </div>
            </div>

            <p className="mt-0.5 text-[13px] text-[var(--muted)]">Example companies, for illustration.</p>
          </div>
        </section>

        {/* 2 · The problem: the question people search for, the top reasons, each with its free check */}
        <section id="no-calls" aria-labelledby="no-calls-title" className="scroll-mt-20 bg-[var(--surface)] px-5 py-16 sm:px-8 sm:py-[88px]">
          <div className="mx-auto max-w-[1240px]">
            <h2
              id="no-calls-title"
              data-reveal=""
              className="max-w-[860px] text-[32px] leading-[1.08] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]"
            >
              Applied everywhere and no calls? It’s usually one of these.
            </h2>
            <div className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-3">
              {NO_CALL_REASONS.map((x, i) => (
                <Link
                  key={x.href}
                  href={x.href}
                  data-reveal=""
                  className="card-hover focus-ring flex flex-col rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6"
                >
                  <span className="text-[13px] font-semibold text-[var(--muted)] tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="mt-2 text-[20px] leading-snug font-bold tracking-[-0.02em]">{x.t}</h3>
                  <p className="mt-2 flex-1 text-[15px] leading-[1.55] text-body">{x.b}</p>
                  <span className="mt-4 text-[14px] font-semibold underline underline-offset-2">{x.cta} →</span>
                </Link>
              ))}
            </div>
            <p data-reveal="" className="mt-8 text-[16px]">
              <Link href="/why-no-interview-calls" className="font-semibold underline underline-offset-2">
                All 8 reasons, and how to fix each →
              </Link>
            </p>
          </div>
        </section>

        {/* Step-by-step demo of the extension and web app */}
        <LandingWalkthrough morningLabel={clock(runHour)} />

        {/* What the extension does and what the web app does, side by side */}
        <section id="extension" aria-labelledby="eco-title" className="scroll-mt-20 bg-[var(--surface)] px-5 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="max-w-[780px]">
              <p className="text-[12.5px] font-bold tracking-[0.14em] text-[var(--accent)] uppercase">
                Two places, one account
              </p>
              <h2
                id="eco-title"
                className="mt-2.5 text-[32px] leading-[1.08] font-bold tracking-[-0.04em] text-balance sm:text-[48px] sm:leading-[1.04]"
              >
                Apply fast in Chrome. Plan your search on the web.
              </h2>
              <p className="mt-3.5 text-[17px] leading-[1.58] text-body">
                Same login, same Sparks, same tracker. Save a job in Chrome and it’s on your web dashboard. Open a job
                from your morning shortlist and the side panel is ready.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
              <div data-reveal="" className="flex flex-col rounded-[22px] bg-[var(--deep)] p-6 text-white sm:p-8">
                <span className="self-start rounded-full bg-indigo-400/20 px-3 py-1 text-[12px] font-bold text-indigo-200">
                  Chrome extension
                </span>
                <h3 className="mt-3 text-[24px] leading-snug font-bold tracking-[-0.02em]">
                  Next to every job you open
                </h3>
                <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed text-[var(--on-deep-faint)]">
                  <li>✓ Reads the job on LinkedIn, Naukri, Indeed and company career pages.</li>
                  <li>✓ Shows your match score and missing skills before you apply.</li>
                  <li>✓ Tailors your resume, lets you edit any line, and gives you the PDF.</li>
                  <li>✓ Fills forms on Greenhouse, Lever, Workday, Easy Apply, Naukri and more. You press Submit.</li>
                  <li>✓ Finds the recruiter and people from your college, with a note ready to copy.</li>
                </ul>
                <div className="mt-6 flex flex-wrap items-center gap-4 pt-2">
                  <a
                    href={CHROME_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-ring inline-flex items-center justify-center rounded-[11px] bg-[var(--green)] px-5 py-3 text-[15px] font-semibold text-white transition hover:bg-[var(--green-hover)]"
                  >
                    Add to Chrome, it’s free
                  </a>
                  <Link href="/chrome-extension" className="focus-ring text-[14.5px] font-semibold text-[var(--on-deep-faint)] underline underline-offset-4">
                    What it can access, and supported sites
                  </Link>
                </div>
              </div>

              <div data-reveal="" className="flex flex-col rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6 sm:p-8">
                <span className="self-start rounded-full bg-[var(--accent-soft)] px-3 py-1 text-[12px] font-bold text-[var(--accent)]">
                  Web app
                </span>
                <h3 className="mt-3 text-[24px] leading-snug font-bold tracking-[-0.02em]">
                  Your whole job search in one place
                </h3>
                <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed text-body">
                  <li>✓ Fresh jobs at {clock(runHour)} every morning, with duplicates, old posts and fee-charging scams removed.</li>
                  <li>✓ A full-screen resume editor that shows every change, with three PDF styles.</li>
                  <li>✓ Cover letters and follow-up reminders{interviewPrepEnabled ? ", plus interview prep" : ""}.</li>
                  <li>✓ A tracker for every application, plus 5 free checkers for your resume, profile and job posts.</li>
                </ul>
                <div className="mt-6 flex flex-wrap items-center gap-4 pt-2">
                  <Link
                    href="/signup"
                    className="focus-ring inline-flex items-center justify-center rounded-[11px] border border-[var(--border-strong)] bg-[var(--surface)] px-5 py-3 text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[var(--surface-2)]"
                  >
                    Start on the web →
                  </Link>
                  <Link href="/features" className="focus-ring text-[14.5px] font-semibold underline underline-offset-4">
                    See all features
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3 · How it works: four steps. Each step is text + one visual, so a screen recording can replace the
            visual later without changing the layout. Details live on /how-it-works and /features. */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-20 px-5 py-16 sm:px-8 sm:py-[88px]">
          <div className="mx-auto max-w-[1240px]">
            <h2
              id="how-title"
              data-reveal=""
              className="max-w-[820px] text-[32px] leading-[1.08] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]"
            >
              How it works, in four steps
            </h2>
            <p data-reveal="" className="mt-4 text-[18px] text-body">
              Set up once, in about two minutes. You stay in charge of every application.
            </p>

            <div id="features" className="mt-10 grid scroll-mt-20 grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Step 1: the morning shortlist */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-2 sm:p-8">
                <div>
                  <p className="text-[13px] font-semibold text-[var(--muted)]">01</p>
                  <h3 className="mt-1 text-[22px] font-bold tracking-[-0.02em]">Every morning, a shortlist</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-body">
                    At {clock(runHour)} it reads job boards, Google Jobs and company career pages, cuts duplicates, scams
                    and closed posts, and ranks the rest against your resume.
                  </p>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--muted)]">Free</p>
                </div>
                <div className="flex flex-col justify-center gap-3 text-[15px]">
                  {[
                    ["52", "jobs read"],
                    ["17", "cut: duplicates, scams, closed"],
                    ["6", "worth your time"],
                  ].map(([n, t], idx) => (
                    <p key={t} className={`flex items-baseline gap-3 ${idx < 2 ? "border-b border-[var(--mint)] pb-3" : ""}`}>
                      <span className="w-10 text-[28px] leading-none font-light tracking-[-0.04em] tabular-nums">{n}</span>
                      <span className={idx === 2 ? "font-semibold" : "text-body"}>{t}</span>
                    </p>
                  ))}
                </div>
              </div>

              {/* Step 2: score */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-2 sm:p-8">
                <div>
                  <p className="text-[13px] font-semibold text-[var(--muted)]">02</p>
                  <h3 className="mt-1 text-[22px] font-bold tracking-[-0.02em]">A match score, with the reasons</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-body">
                    The skills you have, the ones you’re missing, and whether the level fits you. Not just a number.
                  </p>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--muted)]">{sparks(r.score ?? 1)} per job</p>
                </div>
                <div>
                  <p className="text-[52px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[64px]">92</p>
                  <p className="mt-1 mb-3.5 text-[14px] text-[var(--muted)]">Fits your 4 years and the role’s level</p>
                  <div className="flex flex-wrap gap-1.5 text-[13px] font-semibold">
                    {["React", "TypeScript", "Next.js", "Node.js"].map((sk) => (
                      <span key={sk} className="rounded-[6px] bg-[var(--mint)] px-2 py-1 text-[var(--foreground)]">
                        {sk}
                      </span>
                    ))}
                    <span className="rounded-[6px] border-[1.5px] border-dashed border-[var(--foreground)] px-2 py-1">
                      + GraphQL
                    </span>
                  </div>
                </div>
              </div>

              {/* Step 3: tailor */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-2 sm:p-8">
                <div>
                  <p className="text-[13px] font-semibold text-[var(--muted)]">03</p>
                  <h3 className="mt-1 text-[22px] font-bold tracking-[-0.02em]">Your resume, rewritten for the job</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-body">
                    Only from facts already in your resume. Edit any line, download the PDF, and the Chrome extension fills
                    the form for you to check.
                  </p>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--muted)]">{sparks(r.resume ?? 3)} per resume</p>
                </div>
                <div className="text-[14px] leading-[1.5]">
                  <p className="aa-strike">Worked on checkout page</p>
                  <p className="mt-1 rounded-[4px] bg-[var(--mint)] px-2 py-1 font-semibold text-[var(--foreground)]">
                    Built React + TypeScript checkout used by 40k users a month
                  </p>
                  <p className="mt-3 font-mono text-[12.5px] text-body">‸ the number was in your old resume</p>
                </div>
              </div>

              {/* Step 4: reach out and follow up */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] bg-[var(--deep)] p-6 text-white sm:grid-cols-2 sm:p-8">
                <div>
                  <p className="text-[13px] font-semibold text-[var(--on-deep-muted)]">04</p>
                  <h3 className="mt-1 text-[22px] font-bold tracking-[-0.02em]">The right person, then a follow-up</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-[var(--on-deep-muted)]">
                    The recruiter, the likely hiring manager and alumni of your college, with a note ready. A verified email
                    goes from your own Gmail. No reply in a week? A follow-up is drafted.
                  </p>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--on-deep-muted)]">
                    {sparks(r.people ?? 3)} per people search · follow-ups free
                  </p>
                </div>
                <div className="flex flex-col gap-3.5 text-[14px]">
                  <p>
                    <b className="inline-block w-16 font-bold">Day 0</b>
                    <span className="text-[var(--on-deep-muted)] line-through">Applied</span>
                  </p>
                  <p>
                    <b className="inline-block w-16 font-bold">Day 1</b>Note to the recruiter
                  </p>
                  <p>
                    <b className="inline-block w-16 font-bold">Day 7</b>Follow-up drafted
                  </p>
                  <p className="mt-1 inline-block self-start -rotate-6 rounded-[6px] border-2 border-white px-2 py-[3px] text-[12px] font-extrabold tracking-[0.08em]">
                    INTERVIEW
                  </p>
                </div>
              </div>
            </div>

            <nav
              aria-label="More in ApplyAlter"
              data-reveal=""
              className="mt-8 flex flex-wrap items-center gap-2 border-t border-[var(--border-strong)] pt-6 text-[14px]"
            >
              <span className="mr-1 w-full text-[var(--muted)] sm:w-auto">Also included:</span>
              {MORE_LINKS(interviewPrepEnabled).map((l) => (
                <Link
                  key={l.href + l.label}
                  href={l.href}
                  className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[13.5px] font-semibold transition hover:border-[var(--border-strong)]"
                >
                  {l.label}
                </Link>
              ))}
              <Link href="/how-it-works" className="focus-ring mt-2 w-full rounded font-semibold underline underline-offset-4 sm:mt-0 sm:ml-auto sm:w-auto sm:no-underline">
                Step-by-step guide →
              </Link>
            </nav>
          </div>
        </section>

        {/* 06 · Reviews & Pricing */}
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
                One payment by UPI, card or netbanking, nothing renews.
                {daily > 0 && <> Plus {sparks(daily)} free to collect every weekday.</>}
              </p>
            </div>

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
                    {p.coins} sparks · about {p.apps} full applications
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
                      <td className="px-4 py-[22px] text-right tabular-nums">about {p.apps}</td>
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

            <p className="mt-3.5 text-[14px] text-body">
              A full application is {sparks(perApp)}: match score {r.score ?? 1}, tailored resume {r.resume ?? 3}, cover
              letter {r.cover_letter ?? 2}, recruiter email {r.email ?? 1}. Spark packs are one-time payments and are not refundable.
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
                <details key={item.q} name="home-faq" data-reveal="" open={i === 0} className="group">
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
              In Chrome beside every job. Ready tomorrow{"\u00A0"}morning.
            </h2>
            <div className="mt-9 grid gap-3 pb-6 sm:flex sm:flex-wrap sm:items-center">
              <a
                href={CHROME_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--green)] px-6 py-4 text-[16px] font-semibold text-white transition hover:bg-[var(--green-hover)] sm:text-[17px]"
              >
                Add to Chrome, it’s free
              </a>
              <Link
                href="/signup"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] border border-white/25 px-6 py-4 text-[16px] font-semibold text-white transition hover:bg-white/10 sm:text-[17px]"
              >
                Start on the web →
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
