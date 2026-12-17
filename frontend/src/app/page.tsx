import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { JsonLd } from "@/components/JsonLd";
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

/* Public home page: the Chrome extension is the product; the web app is the "more" part. Few words, each one
   true today. The demo is a looping screen recording: put the file in frontend/public and set DEMO_VIDEO. */

/** Screen recording of the extension beside a job post, e.g. "/demo.mp4" (H.264, muted, ~20-40 s loop).
    Empty = a placeholder frame of the same size, so the layout never moves when the video is added. */
const DEMO_VIDEO = "";
/** Optional still shown before the video loads, e.g. "/demo-poster.jpg". */
const DEMO_POSTER = "";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/", {
    title: "ApplyAlter: AI job application Chrome extension for India",
    description:
      "Open any job on LinkedIn, Naukri or a career site. ApplyAlter scores your fit, tailors your resume from your own facts and fills the form. You press Submit. Free to start.",
  });
}

/** "6:00 AM" style label for an hour in India time. */
function clock(hour: number, minute = 0): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 || 12}:${String(minute).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

type Faq = { q: string; a: ReactNode; /** Plain text for the FAQ structured data, when `a` has links. */ text?: string };

/** Short answers to what people ask before installing. Prices come from the live config. */
function buildFaq(b: ApiPricing): Faq[] {
  const daily = b.daily_enabled && b.daily_coins > 0 ? b.daily_coins : 0;
  const cheapest = [...b.packs].sort((x, y) => x.price_inr - y.price_inr)[0];
  return [
    {
      q: "What does the extension do?",
      a: "It opens beside any job post. It shows how well you fit, tailors your resume to that job using only your facts, and fills the application form. You check it and press Submit.",
    },
    {
      q: "Which sites does it work on?",
      a: "LinkedIn, Naukri, Indeed and company career pages, including Greenhouse, Lever and Workday forms. It reads the job from your own tab and never asks for your password.",
    },
    {
      q: "Is it free?",
      a: `Yes, to start. Form filling and the tracker are free. Match scores and tailored resumes use Sparks: new accounts get ${sparks(b.signup_coins)}${daily ? `, plus ${sparks(daily)} every weekday` : ""}.${cheapest ? ` Packs start at ₹${cheapest.price_inr.toLocaleString("en-IN")}, paid once. Nothing renews.` : ""}`,
    },
    {
      q: "Will it apply for me?",
      a: "No. It does everything up to the Submit button. Auto-apply bots get accounts flagged, and recruiters can tell.",
    },
    {
      q: "Does the tailored resume make things up?",
      a: "Never. It only reorders and rewrites what your resume already says. You can edit every line.",
    },
    {
      q: "Who sees my resume?",
      a: (
        <>
          Only you. Never sold or shared. Delete everything any time.{" "}
          <Link href="/privacy" className="font-semibold text-[var(--foreground)] underline underline-offset-2">
            Privacy
          </Link>
        </>
      ),
      text: "Only you. Never sold or shared. Delete everything any time.",
    },
  ];
}

const SITES = ["LinkedIn", "Naukri", "Indeed", "Workday", "Greenhouse", "Lever"];

const FREE_TOOLS: { href: string; label: string }[] = [
  { href: "/ats-resume-checker", label: "ATS checker" },
  { href: "/resume-keyword-checker", label: "Keyword checker" },
  { href: "/resume-score", label: "Resume score" },
  { href: "/linkedin-profile-checker", label: "Profile checker" },
  { href: "/fake-job-checker", label: "Fake job checker" },
];

function ChromeButton({ children = "Add to Chrome — it’s free", className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <a
      href={CHROME_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`focus-ring inline-flex items-center justify-center gap-2.5 rounded-[12px] bg-[var(--green)] px-6 py-[15px] text-[16px] font-semibold text-white transition hover:bg-[var(--green-hover)] sm:text-[17px] ${className}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="9.5" />
        <circle cx="12" cy="12" r="3.6" />
        <path d="M12 8.4h8.6M8.9 13.8 4.6 6.3M15.1 13.8l-4.3 7.6" strokeLinecap="round" />
      </svg>
      {children}
    </a>
  );
}

/** The demo: a browser frame with the screen recording, or a same-size placeholder until it exists. */
function DemoVideo() {
  return (
    <div className="overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.35)]">
      <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3" aria-hidden="true">
        <span className="h-3 w-3 rounded-full bg-[var(--border-strong)]" />
        <span className="h-3 w-3 rounded-full bg-[var(--border-strong)]" />
        <span className="h-3 w-3 rounded-full bg-[var(--border-strong)]" />
        <span className="ml-3 truncate rounded-full bg-[var(--background)] px-3 py-1 text-[12px] text-[var(--muted)]">
          linkedin.com/jobs · ApplyAlter side panel
        </span>
      </div>
      <div className="relative aspect-video w-full bg-[var(--deep)]">
        {DEMO_VIDEO ? (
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
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
            <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/40">
              <svg viewBox="0 0 24 24" className="ml-1 h-7 w-7" fill="currentColor" aria-hidden="true">
                <path d="M7 4.5v15l12-7.5z" />
              </svg>
            </span>
            <p className="text-[14px] text-[var(--on-deep-muted)]">Demo video coming soon</p>
          </div>
        )}
      </div>
    </div>
  );
}

const STEPS: { n: string; t: string; b: string; tag: (r: Record<string, number>) => string }[] = [
  {
    n: "01",
    t: "See your fit",
    b: "Match score, the skills you have and the ones you’re missing. Before you apply.",
    tag: (r) => `${sparks(r.score ?? 1)} per job`,
  },
  {
    n: "02",
    t: "Tailor your resume",
    b: "Rewritten for this job from your own facts. Edit any line, get the PDF.",
    tag: (r) => `${sparks(r.resume ?? 3)} per resume`,
  },
  {
    n: "03",
    t: "Fill the form",
    b: "Name, experience, answers: filled in seconds. You check it and press Submit.",
    tag: () => "Free",
  },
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

  const plans = [
    { name: "Free", price: "₹0", coins: billing.signup_coins, note: "Every new account", primary: true },
    ...[...billing.packs]
      .sort((a, b) => a.price_inr - b.price_inr)
      .map((p) => ({
        name: p.name,
        price: `₹${p.price_inr.toLocaleString("en-IN")}`,
        coins: p.coins,
        note: "Paid once",
        primary: false,
      })),
  ];

  const webFeatures = [
    { t: "Daily jobs", b: `Fresh, scam-checked jobs that fit your resume, ready at ${clock(runHour)}. Remote roles too.` },
    { t: "Resume builder", b: "Full-screen editor with every change shown, and three PDF styles." },
    { t: "Tracker & follow-ups", b: "Every application in one place, with a reminder when it’s time to follow up." },
    {
      t: interviewPrepEnabled ? "Recruiters & interview prep" : "Recruiter outreach",
      b: "The right person to contact, with a note ready to send from your own Gmail.",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[var(--background)] text-[var(--foreground)]">
      <JsonLd data={homeSchema} />
      <PublicHeader active="home" />

      <main id="main-content" className="flex-1">
        {/* Hero: one product, one action */}
        <section className="relative isolate mx-auto max-w-[1240px] px-5 pt-12 text-center sm:px-8 sm:pt-[72px]">
          <div
            aria-hidden="true"
            className="hero-grid pointer-events-none absolute top-0 -bottom-24 left-1/2 -z-10 w-screen -translate-x-1/2"
          />
          <p className="anim-enter inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13.5px] font-semibold text-[var(--accent)]">
            Free Chrome extension for job seekers
          </p>
          <h1 className="anim-enter mx-auto mt-6 max-w-[980px] text-[clamp(40px,11vw,58px)] leading-[1.03] font-bold tracking-[-0.045em] text-balance sm:text-[clamp(56px,7vw,96px)] sm:leading-[1.0]">
            Every job application, done right in&nbsp;seconds.
          </h1>
          <p className="anim-enter anim-enter-delay-1 mx-auto mt-6 max-w-[620px] text-[17px] leading-[1.6] text-pretty text-body sm:text-[20px]">
            Open any job. ApplyAlter scores your fit, tailors your resume and fills the form.{" "}
            <span className="font-semibold text-[var(--foreground)]">You press Submit.</span>
          </p>
          <div className="anim-enter anim-enter-delay-1 mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <ChromeButton className="w-full sm:w-auto" />
            <a
              href="#demo"
              className="focus-ring inline-flex items-center justify-center px-3 py-[15px] text-[16px] font-semibold text-[var(--foreground)] underline underline-offset-4"
            >
              Watch it work ↓
            </a>
          </div>
          <p className="anim-enter anim-enter-delay-2 mt-8 text-[13.5px] text-[var(--muted)]">
            Works on {SITES.join(" · ")} and more
          </p>
        </section>

        {/* Demo: live screen recording */}
        <section id="demo" aria-label="Product demo" className="mx-auto max-w-[1100px] scroll-mt-20 px-5 pt-12 pb-20 sm:px-8 sm:pt-16 sm:pb-28">
          <div className="anim-enter anim-enter-delay-2">
            <DemoVideo />
          </div>
        </section>

        {/* Three things, all inside the extension */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-20 bg-[var(--surface)] px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-[1240px]">
            <h2
              id="how-title"
              data-reveal=""
              className="max-w-[760px] text-[34px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[56px] sm:leading-[1.02]"
            >
              Three steps. One side panel.
            </h2>
            <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
              {STEPS.map((s) => (
                <div key={s.n} data-reveal="" className="card-hover flex flex-col rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-7 sm:p-8">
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
                ["No auto-apply", "You review every form. Your account stays safe."],
                ["Nothing invented", "Only facts from your resume. Every line editable."],
                ["No passwords", "Reads the job from your own tab. Delete data any time."],
              ].map(([t, b]) => (
                <li key={t} className="border-t border-white/20 pt-4">
                  <p className="text-[17px] font-bold">{t}</p>
                  <p className="mt-1.5 text-[14.5px] leading-[1.55] text-[var(--on-deep-muted)]">{b}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* The web app: the "more" part */}
        <section id="web" aria-labelledby="web-title" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-[640px]">
                <p className="text-[12.5px] font-bold tracking-[0.14em] text-[var(--accent)] uppercase">Same account, on the web</p>
                <h2
                  id="web-title"
                  className="mt-3 text-[34px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.02]"
                >
                  Want more? Daily jobs and more on the web.
                </h2>
              </div>
              <Link
                href="/signup"
                className="focus-ring inline-flex items-center justify-center rounded-[12px] px-5 py-3 text-[15px] font-semibold shadow-[inset_0_0_0_1.5px_var(--foreground)] transition hover:bg-[var(--mint)]"
              >
                Open the web app →
              </Link>
            </div>
            <div className="mt-12 grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
              {webFeatures.map((f) => (
                <div key={f.t} data-reveal="" className="border-t border-[var(--border-strong)] pt-5">
                  <h3 className="text-[19px] font-bold tracking-[-0.02em]">{f.t}</h3>
                  <p className="mt-2 text-[15px] leading-[1.55] text-body">{f.b}</p>
                </div>
              ))}
            </div>
            <nav aria-label="Free tools" data-reveal="" className="mt-12 flex flex-wrap items-center gap-2 text-[14px]">
              <span className="mr-1 text-[var(--muted)]">Free tools, no signup:</span>
              {FREE_TOOLS.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[13.5px] font-semibold transition hover:border-[var(--border-strong)]"
                >
                  {t.label}
                </Link>
              ))}
            </nav>
          </div>
        </section>

        {/* Reviews: only real, admin-approved ones; hidden until there is one */}
        {reviews.length > 0 && (
          <section id="reviews" aria-labelledby="reviews-title" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pb-20 sm:px-8 sm:pb-28">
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

        {/* Pricing: compact cards */}
        <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 bg-[var(--surface)] px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-[1240px]">
            <div data-reveal="" className="max-w-[720px]">
              <h2 id="pricing-title" className="text-[34px] leading-[1.06] font-bold tracking-[-0.04em] text-balance sm:text-[52px] sm:leading-[1.02]">
                Free to start. Pay once. Nothing renews.
              </h2>
              <p className="mt-4 text-[16px] leading-[1.55] text-body">
                Form filling, tracking and daily jobs are free. Scores and tailored resumes use Sparks.
                {daily > 0 && <> Plus {sparks(daily)} free every weekday.</>}
              </p>
            </div>
            <div className={`mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 ${plans.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
              {plans.map((p) => (
                <div
                  key={p.name}
                  data-reveal=""
                  className={`flex flex-col rounded-[22px] p-6 ${
                    p.primary ? "bg-[var(--deep)] text-white" : "border border-[var(--line)] bg-[var(--background)]"
                  }`}
                >
                  <p className="text-[15px] font-semibold">{p.name}</p>
                  <p className="mt-3 text-[40px] leading-none font-bold tracking-[-0.04em] tabular-nums">{p.price}</p>
                  <p className={`mt-3 flex-1 text-[14px] tabular-nums ${p.primary ? "text-[var(--on-deep-muted)]" : "text-body"}`}>
                    {p.coins.toLocaleString("en-IN")} Sparks · about {Math.max(1, Math.floor(p.coins / perApp))} applications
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
                      Choose
                    </Link>
                  )}
                </div>
              ))}
            </div>
            <p className="mt-4 text-[13.5px] text-[var(--muted)]">
              A full application is {sparks(perApp)}: score {r.score ?? 1}, resume {r.resume ?? 3}, cover letter {r.cover_letter ?? 2},
              recruiter email {r.email ?? 1}. UPI, card or netbanking. Spark packs are not refundable.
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

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto flex max-w-[1240px] flex-wrap gap-10 lg:gap-14">
            <div data-reveal="" className="min-w-[240px] flex-[1_1_300px]">
              <h2 className="text-[32px] leading-[1.08] font-bold tracking-[-0.035em] sm:text-[40px]">Questions</h2>
              <p className="mt-3.5 text-[16px] text-body">
                More in the{" "}
                <Link href="/how-it-works" className="font-semibold underline underline-offset-4">
                  guide
                </Link>{" "}
                or{" "}
                <Link href="/contact" className="font-semibold underline underline-offset-4">
                  write to us
                </Link>
                .
              </p>
            </div>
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

        {/* Final CTA */}
        <section className="bg-[var(--deep)] px-5 py-24 text-center text-white sm:px-8 sm:py-32">
          <div data-reveal="" className="mx-auto max-w-[900px]">
            <h2 className="text-[clamp(36px,9vw,48px)] leading-[1.04] font-bold tracking-[-0.045em] text-balance sm:text-[clamp(48px,6vw,80px)] sm:leading-[1.0]">
              Don’t get applied. Get shortlisted.
            </h2>
            <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <ChromeButton className="w-full sm:w-auto" />
              <Link
                href="/signup"
                className="focus-ring inline-flex w-full items-center justify-center rounded-[12px] border border-white/25 px-6 py-[15px] text-[16px] font-semibold text-white transition hover:bg-white/10 sm:w-auto sm:text-[17px]"
              >
                Open the web app
              </Link>
            </div>
            <p className="mt-6 text-[14px] text-[var(--on-deep-muted)]">Two minutes to set up. No card.</p>
          </div>
        </section>
      </main>

      <SiteFooter cta={false} />
    </div>
  );
}
