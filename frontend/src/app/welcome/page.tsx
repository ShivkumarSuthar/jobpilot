import {
  AlarmClock,
  ArrowRight,
  BarChart3,
  Check,
  FilePenLine,
  Handshake,
  MessagesSquare,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui";

/* Public home page for logged-out visitors. Every claim here must match what the product actually does:
   no promised interview numbers, no "all jobs from everywhere". */

export const metadata: Metadata = {
  title: "JobPilot · Get shortlisted, not just applied",
  description:
    "A job-hunting agent for India: fresh jobs every morning ranked against your resume, a tailored resume for each, the recruiters and alumni to contact, and follow-up reminders.",
  openGraph: {
    title: "JobPilot · Get shortlisted, not just applied",
    description: "Fresh jobs ranked against your resume, tailored resumes, recruiters and referrals to contact, and follow-ups.",
    type: "website",
  },
};

const STEPS = [
  { n: 1, title: "Add your resume", body: "Upload it once and tell JobPilot the roles and cities you want. Two minutes." },
  { n: 2, title: "Get your best matches", body: "Every morning it searches job boards and company career pages, drops scams and duplicates, and ranks what's left against your resume." },
  { n: 3, title: "Apply with a way in", body: "A resume tailored to the job, the recruiters to message, and alumni or ex-colleagues who can refer you." },
  { n: 4, title: "Follow up and improve", body: "Reminders when nobody replies, and your own numbers: which habits actually get you replies." },
];

const FEATURES: { icon: ReactNode; title: string; body: string }[] = [
  { icon: <Search className="h-5 w-5" />, title: "Fresh jobs, daily", body: "Job portals, LinkedIn listings via Google Jobs, and the career pages of companies hiring in India. Jobs posted in the last two days come first." },
  { icon: <Target className="h-5 w-5" />, title: "Match score with reasons", body: "AI reads each job against your resume: a score, the skills you have, and the ones you're missing." },
  { icon: <FilePenLine className="h-5 w-5" />, title: "A resume for each job", body: "Rewritten around the job's skills using only facts from your resume. Edit it and download a PDF." },
  { icon: <Handshake className="h-5 w-5" />, title: "Recruiters and referrals", body: "The recruiters and hiring managers at the company, plus alumni and ex-colleagues, with messages ready to send." },
  { icon: <ShieldAlert className="h-5 w-5" />, title: "Fake jobs flagged", body: "Fee requests, WhatsApp-only contacts, ghost jobs open for months, and jobs that have already closed." },
  { icon: <AlarmClock className="h-5 w-5" />, title: "Follow-ups that happen", body: "A week with no reply? A ready follow-up message, at most twice, then it lets go." },
  { icon: <BarChart3 className="h-5 w-5" />, title: "Know what works", body: "Your reply and interview rate, and how a tailored resume, applying early or following up changes it." },
  { icon: <MessagesSquare className="h-5 w-5" />, title: "Interview prep", body: "Ready prompts for a mock interview on that exact job, in the AI assistant you already use." },
];

const NOT = [
  "Apply on your behalf or send messages for you. Bots get accounts banned and recruiters ignore them.",
  "Log in to LinkedIn or Naukri as you, or scrape them.",
  "Invent skills, numbers or experience in your resume.",
  "Promise a job. It helps you get noticed; the interview is yours.",
];

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "Is it free?",
    a: "Yes, during the beta. AI features have a fair daily limit per person. You can also add your own free Gemini key for more.",
  },
  {
    q: "Does it cover Naukri and LinkedIn?",
    a: "LinkedIn job listings arrive through Google Jobs. Naukri doesn't allow other apps to read its jobs, so for jobs you find there, paste the link or description into JobPilot and get the same score, tailored resume and recruiter search. A job-sites page lists every portal worth checking, with your search pre-filled.",
  },
  {
    q: "Who sees my resume?",
    a: (
      <>
        Only you. It&apos;s sent to the AI provider only to score jobs or write documents for you, and never sold or shared.
        You can download or delete everything any time. Details in the{" "}
        <Link href="/privacy" className="font-medium text-foreground underline">
          Privacy Policy
        </Link>
        .
      </>
    ),
  },
  {
    q: "Which jobs is it best for?",
    a: "Tech and office roles in Indian cities and remote roles, where job boards and career pages carry most openings.",
  },
];

export default function WelcomePage() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link href="/welcome" className="flex items-center gap-2.5">
          <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl text-white">
            <Sparkles className="h-[18px] w-[18px]" />
          </span>
          <span className="text-lg font-semibold">JobPilot</span>
        </Link>
        <nav className="flex items-center gap-2">
          <Link href="/login" className={buttonClass("ghost", "md")}>
            Log in
          </Link>
          <Link href="/signup" className={buttonClass("primary", "md")}>
            Sign up free
          </Link>
        </nav>
      </header>

      <main>
        {/* hero */}
        <section className="mx-auto max-w-4xl px-5 pt-12 pb-16 text-center sm:pt-20">
          <p className="mb-4 inline-block rounded-full border border-border px-3 py-1 text-xs font-medium text-muted">
            Free during beta · Made for job seekers in India
          </p>
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight sm:text-6xl">
            Get shortlisted,
            <br />
            not just applied.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-muted">
            JobPilot finds fresh jobs that fit your resume, tailors your resume to each one, shows you who to contact for a
            referral, and reminds you to follow up. Thirty focused minutes a day instead of hours of scrolling.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/signup" className={buttonClass("primary", "lg")}>
              Start free <ArrowRight className="h-4 w-4" />
            </Link>
            <a href="#how" className={buttonClass("secondary", "lg")}>
              How it works
            </a>
          </div>
        </section>

        {/* free resume score: the hook */}
        <section className="mx-auto max-w-4xl px-5 pb-16">
          <div className="flex flex-col items-center gap-5 rounded-3xl border-2 border-foreground p-6 text-center sm:flex-row sm:p-8 sm:text-left">
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">How does your resume score?</h2>
              <p className="mt-2 text-sm text-muted">
                Compared with what recent jobs ask of someone with your role and years, like a MERN developer with 4
                years. A score out of 100 and exactly what to fix. Free, no account, nothing saved.
              </p>
            </div>
            <Link href="/resume-score" className={buttonClass("primary", "lg")}>
              Check my resume <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        {/* how it works */}
        <section id="how" className="scroll-mt-8 border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">How it works</h2>
            <ol className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s) => (
                <li key={s.n} className="rounded-2xl border border-border p-5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">
                    {s.n}
                  </span>
                  <h3 className="mt-4 font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* features */}
        <section className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">Everything between “found a job” and “got the call”</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="card p-5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft">{f.icon}</span>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* honesty */}
        <section className="border-y border-border bg-surface">
          <div className="mx-auto grid max-w-5xl gap-10 px-5 py-16 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">What JobPilot doesn&apos;t do</h2>
              <p className="mt-3 text-muted">On purpose. These shortcuts hurt your chances more than they help.</p>
            </div>
            <ul className="space-y-3">
              {NOT.map((n) => (
                <li key={n} className="flex gap-3 text-sm leading-relaxed">
                  <X className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* faq */}
        <section className="mx-auto max-w-3xl px-5 py-16">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">Questions</h2>
          <div className="mt-8 divide-y divide-border rounded-2xl border border-border">
            {FAQ.map((f) => (
              <details key={f.q} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.q}
                  <span className="text-muted transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* cta */}
        <section className="mx-auto max-w-4xl px-5 pb-20 text-center">
          <div className="rounded-3xl bg-foreground px-6 py-12 text-background">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Your next job search, organised.</h2>
            <ul className="mx-auto mt-5 flex max-w-xl flex-wrap justify-center gap-x-6 gap-y-2 text-sm opacity-80">
              {["Free during beta", "Two-minute setup", "Delete your data any time"].map((x) => (
                <li key={x} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4" /> {x}
                </li>
              ))}
            </ul>
            <Link
              href="/signup"
              className="mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-background px-6 font-bold text-foreground transition hover:opacity-90"
            >
              Create your free account <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm text-muted">
          <span>© {new Date().getFullYear()} JobPilot</span>
          <nav className="flex flex-wrap gap-4">
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground">
              Terms
            </Link>
            <Link href="/refund-policy" className="hover:text-foreground">
              Refunds
            </Link>
            <Link href="/contact" className="hover:text-foreground">
              Contact
            </Link>
            <Link href="/login" className="hover:text-foreground">
              Log in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
