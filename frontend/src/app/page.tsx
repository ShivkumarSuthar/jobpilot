import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { BlogCard } from "@/components/BlogCard";
import { BrandLogoIcon } from "@/components/BrandMark";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { loadLandingConfig } from "@/lib/landingConfig";
import { sparks } from "@/lib/sparks";
import { buildRouteMetadata, buildSoftwareApplicationJsonLd, fetchPublicBlogPage, fetchPublicBootstrap } from "@/lib/seo";
import { CHROME_STORE_URL } from "@/lib/site";

/* Public home page for logged-out visitors, aligned pixel-for-pixel with ApplyAlter Brand Board
   (04 Landing hero, 05 Why/How/What, 06 Extension/Pricing/FAQ/Footer). */

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/", {
    title: "Get shortlisted, not just applied",
    description:
      "AI job search for India: jobs ranked against your resume every morning, honest tailored resumes, verified recruiter emails and follow-up reminders.",
  });
}

const BEFORE_AFTER: { before: string; after: string }[] = [
  { before: "Scroll five job portals every morning", after: "One shortlist, ranked against your resume" },
  { before: "Same resume sent to every job", after: "A resume rewritten for each job" },
  { before: "Type the same details into every form", after: "Forms filled from your profile. You press Submit." },
  { before: "Apply and hope someone reads it", after: "The recruiter and alumni to message, note ready" },
  { before: "Forget who you applied to last week", after: "A tracker that reminds you to follow up" },
  { before: "Fall for a fee-charging ‘job’", after: "Scams, ghost jobs and closed posts cut" },
];

const MORNING_TIMELINE = [
  {
    time: "7:00 AM",
    title: "It reads the market",
    body: "Job boards, Google Jobs and company career pages. Duplicates, scams and closed posts cut.",
    note: "38 read, 11 cut",
  },
  {
    time: "7:05 AM",
    title: "Your shortlist is ready",
    body: "The jobs that fit your resume, best first, each with the skills you have and the ones you’re missing.",
    note: "4 worth your time",
  },
  {
    time: "9:30 AM",
    title: "You apply to the good ones",
    body: "Resume tailored, form filled by the Chrome extension, recruiter named. You check and press Submit.",
    note: "about 30 minutes, not 3 hours",
  },
  {
    time: "Day 7",
    title: "You follow up",
    body: "No reply in a week? A follow-up is drafted. Your tracker shows what is getting replies.",
    note: "at most twice, then it lets go",
  },
];

const EXTENSION_FIELDS = [
  { label: "Full name", value: "Asha Rao" },
  { label: "Phone", value: "+91 98765 43210" },
  { label: "Notice period", value: "30 days" },
  { label: "Current CTC", value: "₹14,00,000" },
  { label: "Why do you want to join Lumen Health?", value: "I’ve built payment flows for 4 years and…" },
];

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "Is it really free?",
    a: "Matches, the tracker and follow-ups are always free. New accounts get 50 sparks for AI work. After that, one UPI payment for a pack. Nothing renews.",
  },
  {
    q: "Does it cover Naukri and LinkedIn?",
    a: "LinkedIn jobs arrive through Google Jobs. For Naukri, open the job and click the extension, or paste the link.",
  },
  {
    q: "Will it apply for me?",
    a: "It does everything up to the Submit button. You press it. Auto-apply bots get accounts flagged.",
  },
  {
    q: "Does the tailored resume make things up?",
    a: "No. It reorders and rewrites only facts from your resume, and you can edit every line.",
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
  },
  {
    q: "Do you guess recruiter email addresses?",
    a: "No. A recruiter's email is shown only when it is verified at that company, and sparks are charged only when one is found. You send it from your own Gmail.",
  },
  {
    q: "Can it help recruiters find me on Naukri and LinkedIn?",
    a: "Yes. The extension scores your own profile against live jobs for your role and suggests fixes from your resume, free. It never logs in to your account or edits LinkedIn for you.",
  },
  {
    q: "Which jobs is it best for?",
    a: "Tech and office roles in Indian cities, and remote roles.",
  },
];

export default async function WelcomePage() {
  const [{ billing, interviewPrepEnabled }, blog, boot] = await Promise.all([
    loadLandingConfig(),
    fetchPublicBlogPage({ perPage: 3 }),
    fetchPublicBootstrap(),
  ]);
  const latestPosts = blog?.posts ?? [];
  const homeSchema =
    boot?.pages.find((p) => p.slug === "/")?.structured_data ||
    buildSoftwareApplicationJsonLd({ baseUrl: boot?.global.resolved_base_url });

  const r = billing.rates;
  const perApp = Math.max(1, (r.score ?? 1) + (r.resume ?? 3) + (r.cover_letter ?? 2) + (r.email ?? 1));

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
      coins: String(billing.signup_coins ?? 50),
      apps: String(Math.max(1, Math.floor((billing.signup_coins ?? 50) / perApp))),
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

  const smallFeatures = [
    { t: "Fake jobs cut", b: "Fee requests, WhatsApp-only contacts, ghost jobs open for months." },
    { t: "Your own numbers", b: "Reply rate by resume, by how early you applied, by follow-up." },
    { t: "Save from any site", b: "Naukri, LinkedIn or a career page: one click in the extension." },
    {
      t: "Interview prep",
      b: interviewPrepEnabled
        ? "Prep packs and mock interviews tailored to the job."
        : "Prep packs and mock interviews for the job. Coming soon.",
    },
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
          {/* Riso hanko stamp, desktop only */}
          <div
            aria-hidden="true"
            className="riso-collage pointer-events-none absolute top-0 -bottom-24 left-1/2 -z-10 hidden w-screen -translate-x-1/2 lg:block"
          >
            <span className="riso-stamp" style={{ top: "2%", right: "max(2.5%, calc(50% - 600px))" }}>
              採
            </span>
          </div>
          <h1 className="anim-enter text-[clamp(29px,8.2vw,52px)] leading-[1.03] font-bold tracking-[-0.045em] sm:text-[clamp(48px,7.4vw,104px)] sm:leading-[1.02]">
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

          <div className="anim-enter anim-enter-delay-1 mt-9 flex flex-wrap items-end justify-between gap-8 lg:gap-12">
            <p className="max-w-[560px] text-[18px] leading-[1.55] text-pretty text-[var(--foreground)]/80 sm:text-[19px]">
              ApplyAlter reads every fresh job against your resume, rewrites the resume for the ones worth it, fills the
              form for you to check, and names the person who can refer you. Fewer applications. Better ones.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--green)] px-6 py-4 text-[16px] font-semibold text-white transition hover:bg-[var(--gdark)] sm:text-[17px]"
              >
                Edit my first application
              </Link>
              <Link
                href="/resume-score"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--surface)] px-6 py-4 text-[16px] font-semibold text-[var(--deep)] shadow-[inset_0_0_0_1.5px_var(--deep)] transition hover:bg-[var(--mint)] dark:text-[var(--foreground)] dark:shadow-[inset_0_0_0_1.5px_var(--border-strong)] sm:text-[17px]"
              >
                Score my resume, free
              </Link>
            </div>
          </div>
        </section>

        {/* 04 · Hero live editorial proof */}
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

            <div className="flex flex-col gap-[18px] border-t border-dashed border-[var(--border-strong)] pt-4 font-mono text-[12.5px] leading-[1.45] text-[var(--foreground)]/80 sm:gap-[22px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-[18px]">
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
                <p className="text-[13px] text-[var(--on-deep-muted)]">This morning, 7:00 AM</p>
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

            <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 text-[var(--struck)] sm:flex sm:gap-[18px] sm:px-[22px] sm:py-[18px]">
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

        {/* 05 · Why ApplyAlter (Before / After strikes) */}
        <section className="bg-[var(--surface)] px-5 py-16 sm:px-8 sm:py-[88px]">
          <div className="mx-auto grid max-w-[1240px] grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
            <div data-reveal="">
              <h2 className="text-[28px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]">
                A hundred applications get silence. Four good ones get calls.
              </h2>
              <p className="mt-5 max-w-[460px] text-[18px] leading-[1.6] text-pretty text-[var(--foreground)]/80">
                So we edited the job hunt itself. Here is what changes.
              </p>
            </div>
            <div className="flex flex-col">
              {BEFORE_AFTER.map((row) => (
                <div key={row.before} data-reveal="" className="border-b border-[var(--mint)] py-4">
                  <p className="text-[15px] text-[var(--struck)] line-through decoration-[var(--foreground)] decoration-[1.5px]">
                    {row.before}
                  </p>
                  <p className="mt-1 text-[18px] font-semibold tracking-[-0.01em] sm:text-[19px]">
                    <span aria-hidden="true">‸ </span>
                    {row.after}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 05 · One morning with ApplyAlter */}
        <section id="how" className="scroll-mt-20 px-5 py-16 sm:px-8 sm:py-[88px]">
          <div className="mx-auto max-w-[1240px]">
            <h2 data-reveal="" className="max-w-[760px] text-[28px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]">
              One morning with ApplyAlter
            </h2>
            <p data-reveal="" className="mt-4 text-[18px] text-[var(--foreground)]/80">
              Set up once, in about two minutes. Then every day looks like this.
            </p>
            <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
              {MORNING_TIMELINE.map((step) => (
                <div key={step.time} data-reveal="" className="border-t-[2.5px] border-[var(--foreground)] pt-[18px]">
                  <p className="text-[34px] font-bold tracking-[-0.04em] whitespace-nowrap sm:text-[40px]">
                    {step.time}
                  </p>
                  <p className="mt-2.5 text-[19px] font-bold">{step.title}</p>
                  <p className="mt-1.5 text-[15px] leading-[1.55] text-[var(--foreground)]/80">{step.body}</p>
                  <p className="aa-margin-note mt-3.5 text-[12.5px] text-[var(--foreground)]/80">
                    ‸ {step.note}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 05 · What happens to one job you pick */}
        <section id="features" className="scroll-mt-20 px-5 pb-20 sm:px-8 sm:pb-24">
          <div className="mx-auto max-w-[1240px]">
            <h2 data-reveal="" className="max-w-[820px] text-[28px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]">
              What happens to one job you pick
            </h2>

            <div className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Card 1: Score */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-2 sm:p-8">
                <div>
                  <h3 className="text-[22px] font-bold tracking-[-0.02em]">It scores the job against you</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-[var(--foreground)]/80">
                    With the reasons, not just a number. Jobs from the last two days come first.
                  </p>
                </div>
                <div>
                  <p className="text-[52px] leading-none sm:text-[64px] font-light tracking-[-0.04em] tabular-nums">88</p>
                  <p className="mt-1 mb-3.5 text-[14px] text-[var(--muted)]">Fits your 4 years and the role’s level</p>
                  <div className="flex flex-wrap gap-1.5 text-[13px] font-semibold">
                    {["React", "Node.js", "REST APIs", "MongoDB"].map((sk) => (
                      <span key={sk} className="rounded-[6px] bg-[var(--mint)] px-2 py-1 text-[var(--foreground)]">
                        {sk}
                      </span>
                    ))}
                    <span className="rounded-[6px] border-[1.5px] border-dashed border-[var(--foreground)] px-2 py-1">
                      + Docker
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 2: Rewrite */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-2 sm:p-8">
                <div>
                  <h3 className="text-[22px] font-bold tracking-[-0.02em]">It rewrites your resume for it</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-[var(--foreground)]/80">
                    Only from facts already in your resume. You can edit every line, then download the PDF.
                  </p>
                </div>
                <div className="text-[14px] leading-[1.5]">
                  <p className="aa-strike">Worked on checkout page</p>
                  <p className="mt-1 rounded-[4px] bg-[var(--mint)] px-2 py-1 font-semibold text-[var(--foreground)]">
                    Built React + TypeScript checkout used by 40k users a month
                  </p>
                  <p className="mt-3 font-mono text-[12.5px] text-[var(--foreground)]/80">
                    ‸ the number was in your old resume
                  </p>
                </div>
              </div>

              {/* Card 3: Referrals */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-2 sm:p-8">
                <div>
                  <h3 className="text-[22px] font-bold tracking-[-0.02em]">It names who can refer you</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-[var(--foreground)]/80">
                    The recruiter, the likely hiring manager, alumni of your college. A note ready to copy. You send it.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5 text-[14px]">
                  {[
                    { role: "Talent partner", note: "Recruiter at the company" },
                    { role: "Engineering manager", note: "Likely hiring manager" },
                    { role: "Your college alumni", note: "Can refer you" },
                  ].map((person, idx) => (
                    <div
                      key={person.role}
                      className={`flex items-start justify-between gap-2 ${
                        idx < 2 ? "border-b border-[var(--mint)] pb-2.5" : ""
                      }`}
                    >
                      <span>
                        <b className="font-semibold">{person.role}</b>
                        <br />
                        <span className="text-[var(--muted)]">{person.note}</span>
                      </span>
                      <Link href="/signup" className="shrink-0 font-semibold underline underline-offset-2">
                        Copy note
                      </Link>
                    </div>
                  ))}
                </div>
              </div>

              {/* Card 4: Dark card — Follow up */}
              <div data-reveal="" className="card-hover grid grid-cols-1 gap-6 rounded-[22px] bg-[var(--deep)] p-6 text-white sm:grid-cols-2 sm:p-8">
                <div>
                  <h3 className="text-[22px] font-bold tracking-[-0.02em]">It makes sure you follow up</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-[var(--on-deep-muted)]">
                    A week of silence? A follow-up drafted for you. Twice at most, then it lets go.
                  </p>
                </div>
                <div className="flex flex-col gap-3.5 text-[14px]">
                  <p>
                    <b className="inline-block w-16 font-bold">Day 0</b>
                    <span className="text-[var(--on-deep-muted)] line-through">Applied</span>
                  </p>
                  <p>
                    <b className="inline-block w-16 font-bold">Day 7</b>Follow-up drafted
                  </p>
                  <p>
                    <b className="inline-block w-16 font-bold">Day 14</b>
                    <span className="text-[var(--on-deep-muted)]">Last nudge</span>
                  </p>
                  <p className="mt-1 inline-block self-start -rotate-6 rounded-[6px] border-2 border-white px-2 py-[3px] text-[12px] font-extrabold tracking-[0.08em]">
                    INTERVIEW
                  </p>
                </div>
              </div>
            </div>

            {/* 4 small features */}
            <div className="mt-10 grid grid-cols-1 gap-7 border-t border-[var(--border-strong)] pt-7 sm:grid-cols-2 lg:grid-cols-4">
              {smallFeatures.map((s) => (
                <div key={s.t} data-reveal="">
                  <p className="text-[17px] font-bold">
                    <span aria-hidden="true">‸ </span>
                    {s.t}
                  </p>
                  <p className="mt-1.5 text-[15px] leading-[1.55] text-[var(--foreground)]/80">{s.b}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 05 · Reach recruiters, and let them find you */}
        <section id="get-found" className="scroll-mt-20 px-5 pb-20 sm:px-8 sm:pb-24">
          <div className="mx-auto max-w-[1240px]">
            <h2 data-reveal="" className="max-w-[820px] text-[28px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]">
              Reach recruiters. And let them find you.
            </h2>
            <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Link
                href="/recruiter-outreach"
                data-reveal=""
                className="card-hover focus-ring block rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8"
              >
                <h3 className="text-[22px] font-bold tracking-[-0.02em]">Emails that reach a real inbox</h3>
                <p className="mt-2 text-[15px] leading-[1.55] text-[var(--foreground)]/80">
                  The recruiter&apos;s work email, only when it&apos;s verified. A short note from your resume, sent from your
                  Gmail. Follow-ups in the same thread.
                </p>
                <p className="mt-4 text-[14px] font-semibold underline underline-offset-2">Recruiter outreach →</p>
              </Link>
              <Link
                href="/profile-optimizer"
                data-reveal=""
                className="card-hover focus-ring block rounded-[22px] bg-[var(--mint)] p-6 sm:p-8"
              >
                <h3 className="text-[22px] font-bold tracking-[-0.02em]">A profile recruiters can find</h3>
                <p className="mt-2 text-[15px] leading-[1.55] text-[var(--foreground)]/80">
                  A free score for your Naukri or LinkedIn profile against live jobs for your role, fixes from your resume,
                  and a reminder before it goes stale.
                </p>
                <p className="mt-4 text-[14px] font-semibold underline underline-offset-2">Profile optimizer →</p>
              </Link>
            </div>
          </div>
        </section>

        {/* 06 · Chrome Extension (Mint full-bleed) */}
        <section id="extension" className="scroll-mt-20 bg-[var(--mint)] px-5 py-20 sm:px-8 sm:py-24">
          <div className="mx-auto grid max-w-[1240px] grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
            <div data-reveal="">
              <h2 className="text-[28px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]">
                Found a job on Naukri? Edit the application right there.
              </h2>
              <p className="mt-5 text-[17px] leading-[1.6] text-pretty text-[var(--foreground)]/85 sm:text-[18px]">
                Click the ApplyAlter icon on LinkedIn, Naukri, Indeed or any career page. A side panel opens next to the
                job: score it, tailor your resume, fill the form, find the recruiter. It never logs in, submits or
                sends anything for you.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a
                  href={CHROME_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--green)] px-6 py-4 text-[16px] font-semibold text-white transition hover:bg-[var(--gdark)] sm:text-[17px]"
                >
                  Add to Chrome, free
                </a>
                <Link
                  href="/chrome-extension"
                  className="focus-ring inline-flex items-center justify-center rounded-[10px] px-2 py-4 text-[16px] font-semibold underline underline-offset-4"
                >
                  What it can access
                </Link>
              </div>
              <p className="mt-3.5 text-[14px] text-[var(--foreground)]/80">Works on Chrome, Edge and Brave.</p>
            </div>

            <div data-reveal="" className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_230px]">
              <div className="card-hover rounded-[20px] bg-[var(--surface)] p-6">
                <p className="truncate text-[13px] text-[var(--muted)]">lumenhealth.example.com/careers/apply</p>
                <p className="mt-2.5 mb-[18px] text-[18px] font-bold">Backend Engineer, Payments</p>
                {EXTENSION_FIELDS.map((f) => (
                  <div key={f.label} className="mb-3">
                    <p className="mb-1 text-[13px] font-semibold">{f.label}</p>
                    <p className="truncate rounded-[8px] bg-[var(--background)] px-2.5 py-2 text-[14px]">{f.value}</p>
                  </div>
                ))}
                <p className="mt-1.5 truncate rounded-[8px] border-[1.5px] border-dashed border-[var(--border-strong)] px-2.5 py-2 text-[13px]">
                  Asha_Rao_Lumen_Health.pdf attached
                </p>
              </div>

              <div className="rounded-[20px] bg-[var(--deep)] p-5 text-white">
                <div className="flex items-center gap-2">
                  <BrandLogoIcon size={24} variant="dark" />
                  <b className="text-[15px] font-bold tracking-[-0.02em]">applyalter</b>
                </div>
                <p className="mt-4 text-[40px] leading-none font-bold tracking-[-0.04em] tabular-nums">86</p>
                <p className="mt-0.5 text-[13px] text-[var(--on-deep-muted)]">match for this job</p>
                <p className="mt-4 font-mono text-[12px] leading-[1.5] text-[var(--on-deep-faint)]">
                  ‸ 9 details filled
                  <br />
                  ‸ tailored resume attached
                  <br />
                  ‸ 1 answer written, check it
                </p>
                <p className="mt-4 rounded-[10px] bg-[var(--on-deep-chip)] px-2.5 py-2.5 text-center text-[14px] font-bold text-[var(--deep)]">
                  Fill this form
                </p>
                <p className="mt-2.5 text-[12.5px] text-[var(--on-deep-muted)]">You check it and press Submit.</p>
              </div>
              <p className="text-[13px] text-[var(--foreground)]/80 sm:col-span-2">Example company, for illustration.</p>
            </div>
          </div>
        </section>

        {/* 06 · Pricing table */}
        <section id="pricing" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="flex flex-wrap items-end justify-between gap-6">
              <h2 className="max-w-[640px] text-[28px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.04]">
                Pay for the applications you send. Nothing else.
              </h2>
              <p className="max-w-[420px] text-[16px] leading-[1.55] text-[var(--foreground)]/80">
                Searching, tracking and follow-up reminders are always free. AI work costs sparks. One UPI payment,
                nothing renews.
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
                  <p className="mt-2.5 text-[14px] text-[var(--foreground)]/80 tabular-nums">
                    {p.coins} sparks · about {p.apps} full applications
                  </p>
                  <Link
                    href="/signup"
                    className={`focus-ring mt-3.5 flex min-h-[46px] items-center justify-center rounded-[12px] text-[15px] font-semibold transition ${
                      p.primary
                        ? "bg-[var(--green)] text-white hover:bg-[var(--gdark)]"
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
                              ? "bg-[var(--green)] text-white hover:bg-[var(--gdark)]"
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

            <p className="mt-3.5 text-[14px] text-[var(--foreground)]/80">
              A full application is {sparks(perApp)}: match score {r.score ?? 1}, tailored resume {r.resume ?? 3}, cover
              letter {r.cover_letter ?? 2}, recruiter email {r.email ?? 1}. Spark packs are one-time payments and are not refundable.
            </p>
          </div>
        </section>

        {/* Blog: latest 3 articles if published */}
        {latestPosts.length > 0 && (
          <section id="blog" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pb-20 sm:px-8 sm:pb-24">
            <div data-reveal="" className="flex flex-wrap items-end justify-between gap-4 border-t border-[var(--border-strong)] pt-16">
              <h2 className="text-[32px] leading-[1.05] font-bold tracking-[-0.035em] sm:text-[40px]">
                Guides for your job search
              </h2>
              <Link href="/blog" className="focus-ring rounded text-[15px] font-semibold underline underline-offset-4">
                See all articles →
              </Link>
            </div>
            <div data-reveal="" className="mt-10 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
              {latestPosts.map((p) => (
                <BlogCard key={p.id} post={p} />
              ))}
            </div>
          </section>
        )}

        {/* FAQ structured data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: FAQ.filter((f) => typeof f.a === "string").map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: f.a },
              })),
            }).replace(/</g, "\\u003c"),
          }}
        />

        {/* 06 · FAQ */}
        <section id="faq" className="scroll-mt-20 px-5 pb-20 sm:px-8 sm:pb-24">
          <div className="mx-auto flex max-w-[1240px] flex-wrap gap-10 border-t border-[var(--border-strong)] pt-16 lg:gap-14">
            <div data-reveal="" className="min-w-[240px] flex-[1_1_300px]">
              <h2 className="text-[34px] leading-[1.05] font-bold tracking-[-0.035em] sm:text-[40px]">
                Before you sign up
              </h2>
              <p className="mt-3.5 text-[16px] text-[var(--foreground)]/80">
                Something else?{" "}
                <Link href="/contact" className="font-semibold underline underline-offset-4">
                  Write to us
                </Link>
                .
              </p>
            </div>
            <div className="grid min-w-0 flex-[3_1_600px] grid-cols-1 gap-x-10 gap-y-8 sm:grid-cols-2">
              {FAQ.map((item) => (
                <div key={item.q} data-reveal="">
                  <h3 className="text-[18px] font-bold">{item.q}</h3>
                  <p className="mt-2 text-[15px] leading-[1.6] text-[var(--foreground)]/80">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 06 · Final CTA + Dark Green Footer */}
        <section className="bg-[var(--deep)] px-5 pt-20 text-white sm:px-8 sm:pt-24">
          <div data-reveal="" className="mx-auto max-w-[1240px]">
            <h2 className="max-w-[980px] text-[clamp(28px,7.5vw,44px)] leading-[1.05] font-bold tracking-[-0.045em] text-balance sm:text-[clamp(44px,6vw,84px)] sm:leading-[1.02]">
              Tomorrow at 7 AM, your first{"\u00A0"}shortlist.
            </h2>
            <div className="mt-9 flex flex-wrap items-center gap-3 pb-6">
              <Link
                href="/signup"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] bg-[var(--green)] px-6 py-4 text-[16px] font-semibold text-white transition hover:bg-[var(--gdark)] sm:text-[17px]"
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
