import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { loadLandingConfig } from "@/lib/landingConfig";
import { buildRouteMetadata } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

/* /how-it-works: the whole product in one page, written so a person (or an answer engine) can say exactly
   what ApplyAlter does, what it costs and what it never does. Prices and the run hour come from the admin. */

const TITLE = "How ApplyAlter works: from fresh jobs to interview calls";
const DESCRIPTION =
  "How ApplyAlter finds fresh jobs in India that fit your resume, scores them, tailors your resume honestly, fills forms and reminds you to follow up. You submit.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/how-it-works", { title: TITLE, description: DESCRIPTION });
}

function clock(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`;
}

export default async function HowItWorksPage() {
  const { billing, runHour } = await loadLandingConfig();
  const r = billing.rates;
  const perApp = (r.score ?? 1) + (r.resume ?? 3) + (r.cover_letter ?? 2) + (r.email ?? 1);
  const freeApps = Math.max(1, Math.floor(billing.signup_coins / Math.max(1, perApp)));
  const sparks = (n: number) => `${n} spark${n === 1 ? "" : "s"}`;

  const steps: { title: string; body: string; detail: string[]; link?: { href: string; label: string } }[] = [
    {
      title: "Tell it what you want",
      body: "Upload your resume (PDF or text) or build one in the free resume builder. Add the roles, cities and experience level you are looking for.",
      detail: [
        "Your resume stays the single source of truth: everything later is built from it.",
        "You can search for India-wide, city-specific or remote roles.",
      ],
      link: { href: "/resume-builder", label: "Free resume builder" },
    },
    {
      title: `Every morning at ${clock(runHour)}, it reads the job market`,
      body: "ApplyAlter collects fresh posts from job boards, Google Jobs and company career pages, then removes duplicates, closed posts and likely scams.",
      detail: [
        "You get a short list of jobs that fit your skills, city and experience, newest first.",
        "Searching for jobs never costs sparks.",
      ],
      link: { href: "/jobs-in", label: "See jobs by city and role" },
    },
    {
      title: "It scores a job against your resume",
      body: "Pick a job and get a match score with the skills you have, the skills you are missing, and warnings for fake or ghost jobs.",
      detail: [
        `A match score costs ${sparks(r.score ?? 1)}.`,
        "Low score? Skip it, or fix the gap before you apply.",
      ],
      link: { href: "/ai-resume-job-matching", label: "How job matching works" },
    },
    {
      title: "It tailors your resume, without making things up",
      body: "Your summary, skills and bullet points are reordered and reworded around the job description, using only facts already in your resume.",
      detail: [
        "Skills the job asks for that you don't have are listed separately, never silently added.",
        `A tailored resume costs ${sparks(r.resume ?? 3)}, a cover letter ${sparks(r.cover_letter ?? 2)}. You edit every line and download a PDF.`,
      ],
      link: { href: "/ai-resume-tailoring", label: "How resume tailoring works" },
    },
    {
      title: "The Chrome extension fills the form. You press Submit.",
      body: "On LinkedIn, Indeed, Workday, Greenhouse and company career pages a box on the page fills the application form from your profile and attaches the right resume. On Naukri it helps you put that resume on your Naukri profile.",
      detail: [
        "Filling forms from your profile is free; AI-written answers to open questions cost sparks.",
        "ApplyAlter never submits an application or sends a message for you.",
      ],
      link: { href: "/chrome-extension", label: "About the Chrome extension" },
    },
    {
      title: "It finds who to talk to, and reminds you to follow up",
      body: "See the recruiter, hiring manager or alumni at the company, with a short email or LinkedIn note drafted for you. Every application goes into a tracker.",
      detail: [
        "No reply in a week? A follow-up is drafted and the tracker reminds you.",
        "The tracker and follow-up reminders are free.",
      ],
      link: { href: "/recruiter-outreach", label: "How recruiter outreach works" },
    },
  ];

  const never = [
    "Apply to jobs or send messages on your behalf. You review and submit everything.",
    "Invent experience, degrees, numbers or skills in your resume.",
    "Guess recruiter email addresses and present them as real.",
    "Charge a subscription. You buy a spark pack once when you need it; nothing renews.",
  ];

  const faqs = [
    {
      q: "What is ApplyAlter?",
      a: `${SITE.name} is an AI-powered job assistant for India. Every morning it finds fresh jobs that fit your resume, scores each one against your skills, tailors your resume using only what is true, fills application forms through a Chrome extension and reminds you to follow up. You submit every application yourself.`,
    },
    {
      q: "Is ApplyAlter free?",
      a: `Signing up is free and every new account gets ${billing.signup_coins} sparks, enough for about ${freeApps} full applications. Daily job matches, the tracker, follow-up reminders, form filling from your profile and the free resume checkers never cost sparks. After that you can buy a spark pack with UPI, card or netbanking.`,
    },
    {
      q: "Does ApplyAlter apply to jobs automatically?",
      a: "No. It prepares each application (match score, tailored resume, filled form, recruiter note) and you check and press Submit. Sending fewer, better applications is the point.",
    },
    {
      q: "Which job sites does it work with?",
      a: "Daily matches come from job boards, Google Jobs and company career pages. The Chrome extension works on job posts on LinkedIn, Naukri, Indeed, Workday, Greenhouse and many company career pages.",
    },
    {
      q: "Will the tailored resume add skills I don't have?",
      a: "No. Tailoring only reorders and rewords what is already in your resume. Skills the job asks for that you don't have are shown to you as gaps.",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "How it works", path: "/how-it-works" }]} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: TITLE,
          description: DESCRIPTION,
          url: `${SITE_URL}/how-it-works`,
          about: { "@id": `${SITE_URL}/#org` },
        }}
      />
      <PublicHeader />
      <main id="main-content" className="flex-1">
        <section className="mx-auto max-w-3xl px-5 pt-12 pb-10 sm:pt-16">
          <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">How it works</p>
          <h1 className="mt-3 text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            From fresh jobs to interview calls, without spraying applications
          </h1>
          {/* The one-paragraph answer: what it is, for whom, and what the user still does. */}
          <p className="mt-5 text-lg leading-relaxed text-muted">
            {SITE.name} is an AI-powered job assistant for India. Every morning it finds fresh jobs that fit your resume,
            scores each one against your skills, tailors your resume using only what is true, fills application forms
            through a Chrome extension and reminds you to follow up. You check and submit every application yourself.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/signup" className={buttonClass("primary", "lg")}>
              Start free <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link href="/ats-resume-checker" className={buttonClass("secondary", "lg")}>
              Check my resume, free
            </Link>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-5 pb-12" aria-labelledby="steps">
          <h2 id="steps" className="sr-only">
            The six steps
          </h2>
          <ol className="space-y-5">
            {steps.map((s, i) => (
              <li key={s.title} className="rounded-[16px] border border-border bg-surface p-6">
                <p className="text-sm font-semibold text-muted tabular-nums">Step {i + 1}</p>
                <h3 className="mt-1 text-xl font-bold tracking-tight">{s.title}</h3>
                <p className="mt-2 leading-relaxed">{s.body}</p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
                  {s.detail.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
                {s.link && (
                  <Link href={s.link.href} className="mt-3 inline-block text-sm font-semibold underline underline-offset-2">
                    {s.link.label} →
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto max-w-3xl px-5 pb-12">
          <h2 className="text-2xl font-bold tracking-tight">What ApplyAlter never does</h2>
          <ul className="mt-4 space-y-2">
            {never.map((n) => (
              <li key={n} className="flex gap-2 leading-relaxed">
                <span aria-hidden className="font-bold text-danger">
                  ✕
                </span>
                <span>{n}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mx-auto max-w-3xl px-5 pb-12">
          <h2 className="text-2xl font-bold tracking-tight">What is free and what costs sparks</h2>
          <div className="mt-4 overflow-x-auto rounded-[16px] border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2/60">
                <tr>
                  <th scope="col" className="p-3 font-semibold">
                    Free, always
                  </th>
                  <th scope="col" className="p-3 font-semibold">
                    Uses sparks
                  </th>
                </tr>
              </thead>
              <tbody className="align-top">
                <tr className="border-t border-border">
                  <td className="p-3">
                    Daily job matches · application tracker · follow-up reminders · form filling from your profile · ATS,
                    keyword, profile and fake job checkers
                  </td>
                  <td className="p-3">
                    Match score ({sparks(r.score ?? 1)}) · tailored resume ({sparks(r.resume ?? 3)}) · cover letter (
                    {sparks(r.cover_letter ?? 2)}) · recruiter email ({sparks(r.email ?? 1)}) · recruiter search (
                    {sparks(r.people ?? 3)})
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-muted">
            New accounts get {billing.signup_coins} sparks, about {freeApps} full applications.{" "}
            <Link href="/pricing" className="font-semibold underline underline-offset-2">
              See pricing
            </Link>
            .
          </p>
        </section>

        <section className="mx-auto max-w-3xl px-5 pb-12">
          <h2 className="text-2xl font-bold tracking-tight">Questions people ask</h2>
          <div className="mt-4 space-y-4">
            {faqs.map((f) => (
              <div key={f.q}>
                <h3 className="font-semibold">{f.q}</h3>
                <p className="mt-1 leading-relaxed text-muted">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-5 pb-16">
          <div className="rounded-[16px] border border-border bg-surface p-6 text-center">
            <h2 className="text-xl font-bold">Not getting interview calls?</h2>
            <p className="mt-2 text-muted">Find out which of the common reasons applies to you, and how to fix it.</p>
            <Link href="/why-no-interview-calls" className={buttonClass("secondary", "md", "mt-4")}>
              Why you’re not getting calls →
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
