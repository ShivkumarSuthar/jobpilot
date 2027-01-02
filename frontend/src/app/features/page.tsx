import {
  AlarmClock,
  ArrowRight,
  BarChart3,
  Check,
  FileCheck2,
  FilePenLine,
  Mail,
  Puzzle,
  Search,
  ShieldAlert,
  Sparkles,
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { loadLandingConfig } from "@/lib/landingConfig";
import { buildRouteMetadata, buildSoftwareApplicationJsonLd } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/features", {
    title: "Features · AI-Powered Job Assistant, Tailored Resumes & Form Autofill",
    description:
      "Explore every ApplyAlter feature: an AI-powered job assistant for India with daily job matches, honest resume tailoring, verified recruiter emails, profile optimization, and Chrome autofill.",
  });
}

const CORE_FEATURES = [
  {
    icon: <Search className="h-5 w-5" aria-hidden />,
    title: "Daily job shortlist",
    summary: "Wake up to relevant openings without scrolling five portals.",
    points: [
      "Collects listings from Google Jobs, Adzuna, Jooble, Greenhouse, Lever, Ashby, Recruitee, Remotive, RemoteOK, Himalayas, We Work Remotely, and company career sites.",
      "Deduplicates repeat postings and keeps the roles that match your skills, experience and city/remote preferences, newest first. No Sparks needed.",
      "Supports pasting any job URL or forwarding Naukri/LinkedIn/Indeed job alert emails.",
      "Company career boards come first when the same job is posted twice, remote roles open only to the US or Europe are left out, and \"Direct companies only\" hides recruitment-agency reposts.",
    ],
  },
  {
    icon: <Sparkles className="h-5 w-5" aria-hidden />,
    title: "Match score & skill gap check",
    summary: "Know why a job fits—or why it might skip your resume.",
    points: [
      "A 0–100 score for any job you pick, with the skills you have and the ones the job asks for that you're missing. 1 Spark per job.",
      "Flags red flags automatically: registration-fee scams, WhatsApp-only contacts, stale ghost jobs, and closed listings.",
      "For a quick free check, paste a job description into the free resume keyword checker.",
    ],
  },
  {
    icon: <FilePenLine className="h-5 w-5" aria-hidden />,
    title: "Honest tailored resumes & cover letters",
    summary: "Customized around each job description without inventing experience.",
    points: [
      "Reorders and rewrites your bullet points using only facts already present in your resume.",
      "Edit every line before exporting a clean, ATS-friendly A4 PDF.",
      "Includes a free public ATS Resume Builder with 3 recruiter-approved templates and live A4 preview.",
    ],
  },
  {
    icon: <UserRound className="h-5 w-5" aria-hidden />,
    title: "Recruiter, hiring manager & alumni finder",
    summary: "Apply through the door and reach the right person inside.",
    points: [
      "Finds likely recruiters and hiring managers at the company from public search results.",
      "Shows a recruiter's work email only when it is verified as deliverable at that company: never guessed, and sparks are charged only when one is found.",
      "Drafts short recruiter emails you send from your own Gmail, with follow-ups in the same thread, plus LinkedIn notes for alumni and ex-colleagues.",
    ],
  },
  {
    icon: <BarChart3 className="h-5 w-5" aria-hidden />,
    title: "Naukri & LinkedIn profile optimizer",
    summary: "Get found when recruiters search for your role.",
    points: [
      "Free 0-100 recruiter-search score for your own LinkedIn, Naukri, Instahyre, or Foundit profile, compared with live jobs for your role.",
      "Headline, summary, and key skills suggested only from your resume, plus reminders when a profile is due for an update.",
      "Proof posts about real results and an opt-in public talent page with your GitHub repos and a relayed contact form.",
    ],
  },
  {
    icon: <Puzzle className="h-5 w-5" aria-hidden />,
    title: "Chrome extension on the job page",
    summary: "Save jobs and fill multi-step application forms while you browse.",
    points: [
      "Works beside job posts on LinkedIn, Naukri, Indeed, Greenhouse, Lever, Ashby, Workday, and career pages.",
      "Fills empty fields from your Apply profile, attaches your tailored resume and cover letter PDFs, and reuses your saved answers.",
      "Never submits forms, presses Next, or sends messages on your behalf—you review and click Submit.",
    ],
  },
  {
    icon: <AlarmClock className="h-5 w-5" aria-hidden />,
    title: "Application tracker & reply analytics",
    summary: "Stay on top of follow-ups and learn what gets interviews.",
    points: [
      "Tracks Saved, Applied, Interview, Offer, and Rejected stages across web and extension.",
      "Surfaces follow-up reminders when a recruiter hasn't replied, with ready-to-copy message drafts.",
      "Tracks your reply and interview rates by tailoring, applying early, and following up.",
    ],
  },
];

const FREE_TOOLS = [
  {
    href: "/resume-builder",
    icon: <FilePenLine className="h-5 w-5" aria-hidden />,
    title: "Free ATS Resume Builder",
    body: "Build or import a clean ATS-friendly resume with 3 templates and live A4 preview—no login required to start.",
    cta: "Open Resume Builder",
  },
  {
    href: "/resume-score",
    icon: <FileCheck2 className="h-5 w-5" aria-hidden />,
    title: "Free Resume Score",
    body: "Benchmark your resume against real job postings in India for your role and experience level.",
    cta: "Check Resume Score",
  },
];

export default async function FeaturesPage() {
  const { interviewPrepEnabled } = await loadLandingConfig();

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Features", path: "/features" }]} />
      <JsonLd
        data={buildSoftwareApplicationJsonLd({
          path: "/features",
          description:
            "Daily job matches in India, honest resume tailoring, Chrome extension form autofill, recruiter search, and application tracking.",
        })}
      />
      <PublicHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-14 sm:pt-16 sm:pb-20">
          <div className="anim-enter mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Features</p>
            <h1 className="mt-3 text-[24px] leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
              Everything between finding a job and getting the interview call
            </h1>
            <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
              ApplyAlter is an AI-powered job assistant that combines daily job discovery, honest resume tailoring,
              Chrome extension form filling, recruiter outreach, and follow-up tracking—built for job seekers in India.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link href="/signup" className={buttonClass("primary", "lg")}>
                Start free with welcome sparks <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href="/pricing" className={buttonClass("secondary", "lg")}>
                See spark pricing
              </Link>
            </div>
          </div>

          <div className="anim-stagger mt-14 grid gap-6 md:grid-cols-2">
            {CORE_FEATURES.map((feat) => (
              <section key={feat.title} className="card card-hover flex flex-col p-6 sm:p-7">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-accent-soft">
                    {feat.icon}
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold">{feat.title}</h2>
                    <p className="text-xs text-muted">{feat.summary}</p>
                  </div>
                </div>
                <ul className="mt-5 space-y-2.5 border-t border-border pt-5 text-sm leading-relaxed text-muted">
                  {feat.points.map((pt) => (
                    <li key={pt} className="flex gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </section>

        <section className="border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:py-16">
            <div data-reveal="" className="grid gap-6 md:grid-cols-3">
              <div className="rounded-[20px] border border-border bg-background p-6">
                <ShieldAlert className="h-5 w-5" aria-hidden />
                <h2 className="mt-3 text-base font-semibold">Fake &amp; closed job signals</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">
                  Automatic risk flags warn you about fee requests, suspicious links, old reposts, and closed roles, plus
                  community fake-job reports.
                </p>
              </div>
              <div className="rounded-[20px] border border-border bg-background p-6">
                <Mail className="h-5 w-5" aria-hidden />
                <h2 className="mt-3 text-base font-semibold">Job-alert email forwarding</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">
                  Upload or forward Naukri, LinkedIn, or Indeed job alert emails to pull matching openings directly into
                  your shortlist.
                </p>
              </div>
              <div className="rounded-[20px] border border-border bg-background p-6">
                <BarChart3 className="h-5 w-5" aria-hidden />
                <h2 className="mt-3 text-base font-semibold">
                  {interviewPrepEnabled ? "Interview prep & mock interviews" : "Interview prep (coming soon)"}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">
                  {interviewPrepEnabled
                    ? "Role-specific interview prep packs with STAR outlines and interactive mock interviews with feedback."
                    : "Role-specific interview prep packs and mock interviews are currently gated and rolling out soon."}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14 sm:py-16">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Free to try</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Free public resume tools &amp; guides</h2>
          </div>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {FREE_TOOLS.map((tool) => (
              <div key={tool.href} className="card flex flex-col justify-between p-6">
                <div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-accent-soft">
                    {tool.icon}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold">{tool.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{tool.body}</p>
                </div>
                <div className="mt-6">
                  <Link href={tool.href} className={buttonClass("secondary", "md")}>
                    {tool.cta} <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <Link href="/recruiter-outreach" className="card block p-5 transition hover:border-foreground">
              <p className="text-sm font-semibold">Recruiter Outreach</p>
              <p className="mt-1 text-xs text-muted">Verified recruiter emails and same-thread follow-ups.</p>
            </Link>
            <Link href="/profile-optimizer" className="card block p-5 transition hover:border-foreground">
              <p className="text-sm font-semibold">Naukri &amp; LinkedIn Profile Optimizer</p>
              <p className="mt-1 text-xs text-muted">Free profile score, resume-only fixes, talent page.</p>
            </Link>
            <Link href="/ai-resume-job-matching" className="card block p-5 transition hover:border-foreground">
              <p className="text-sm font-semibold">AI-Powered Resume &amp; Job Matching</p>
              <p className="mt-1 text-xs text-muted">0–100 fit score, skill gaps, and scam/ghost-job flags.</p>
            </Link>
            <Link href="/ai-resume-tailoring" className="card block p-5 transition hover:border-foreground">
              <p className="text-sm font-semibold">AI-Powered Resume Tailoring</p>
              <p className="mt-1 text-xs text-muted">Honest role-by-role rewriting and ATS PDF export.</p>
            </Link>
            <Link href="/job-application-tracker" className="card block p-5 transition hover:border-foreground">
              <p className="text-sm font-semibold">Job Application Tracker</p>
              <p className="mt-1 text-xs text-muted">Pipeline stages, follow-up reminders, and reply analytics.</p>
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
