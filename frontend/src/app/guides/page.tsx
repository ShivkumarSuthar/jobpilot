import { ArrowRight, BookOpen, CheckCircle2, FileCheck2, FilePenLine, Mail, PhoneOff, Puzzle, Search, Target, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BlogCard } from "@/components/BlogCard";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { buildRouteMetadata, fetchPublicBlogPage } from "@/lib/seo";

// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/guides", {
    title: "Job Search & ATS Resume Guides for India",
    description:
      "Practical playbooks on ATS resume formatting, job-description matching, tailoring resumes without exaggerating, tracking applications, and reaching recruiters.",
  });
}

const PLAYBOOKS = [
  {
    href: "/why-no-interview-calls",
    icon: <PhoneOff className="h-5 w-5" aria-hidden />,
    title: "Applying but not getting interview calls",
    body: "The 8 common reasons applications get no reply, how to tell which one is yours, and the fix for each.",
  },
  {
    href: "/naukri-auto-apply",
    icon: <Zap className="h-5 w-5" aria-hidden />,
    title: "Naukri auto apply: a safer, faster way",
    body: "What auto apply bots really do on Naukri, what can go wrong, and a 20-minute daily routine that keeps you in control.",
  },
  {
    href: "/linkedin-easy-apply-autofill",
    icon: <Puzzle className="h-5 w-5" aria-hidden />,
    title: "LinkedIn Easy Apply autofill, without a bot",
    body: "What LinkedIn's rules say about automation, and how to fill Easy Apply forms fast while you check each step and submit.",
  },
  {
    href: "/ai-resume-job-matching",
    icon: <Target className="h-5 w-5" aria-hidden />,
    title: "Matching your resume with a job description",
    body: "How to read skill gaps, check experience-level fit, and spot ghost jobs or registration-fee scams before applying.",
  },
  {
    href: "/ai-resume-tailoring",
    icon: <FilePenLine className="h-5 w-5" aria-hidden />,
    title: "Tailoring your resume for every application",
    body: "Reorder summaries, skills, and project bullets around a role's requirements using strictly factual experience.",
  },
  {
    href: "/job-application-tracker",
    icon: <CheckCircle2 className="h-5 w-5" aria-hidden />,
    title: "Tracking applications and following up",
    body: "Organize Saved, Applied, Interview, and Offer stages, follow up once after 7 days, and measure reply rates.",
  },
  {
    href: "/recruiter-outreach",
    icon: <Mail className="h-5 w-5" aria-hidden />,
    title: "Emailing recruiters without guessing addresses",
    body: "Use only verified work emails, keep cold emails to 45-80 words, and follow up in the same thread after 7 days.",
  },
  {
    href: "/profile-optimizer",
    icon: <Search className="h-5 w-5" aria-hidden />,
    title: "Getting found on Naukri and LinkedIn",
    body: "Put your role and core stack first in your headline, list the skills recruiters search, and update your profile every week.",
  },
  {
    href: "/chrome-extension",
    icon: <Puzzle className="h-5 w-5" aria-hidden />,
    title: "Applying faster with the Chrome extension",
    body: "Save jobs on LinkedIn, Naukri, Indeed, Greenhouse, Lever, and Workday and fill forms without auto-submit risk.",
  },
  {
    href: "/resume-builder",
    icon: <BookOpen className="h-5 w-5" aria-hidden />,
    title: "Building an ATS-friendly resume from scratch",
    body: "Single-column A4 templates, clean headings, and scannable bullet points ready to preview free without signing up.",
  },
  {
    href: "/resume-score",
    icon: <FileCheck2 className="h-5 w-5" aria-hidden />,
    title: "Benchmarking your resume against the market",
    body: "Check which skills real job posts ask for in your target role and experience band before you start applying.",
  },
];

export default async function GuidesPage() {
  const blog = await fetchPublicBlogPage({ perPage: 9 });
  const posts = blog?.posts ?? [];

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Guides", path: "/guides" }]} />
      <PublicHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-14 sm:pt-16 sm:pb-20">
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Job search guides</p>
            <h1 className="mt-3 text-[26px] leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
              Practical playbooks for getting shortlisted
            </h1>
            <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
              Step-by-step guides on matching your resume to real job descriptions, tailoring honestly, reaching
              recruiters, and keeping applications organized.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link href="/resume-score" className={buttonClass("primary", "lg")}>
                Check your resume free <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href="/blog" className={buttonClass("secondary", "lg")}>
                All blog articles
              </Link>
            </div>
          </div>

          <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {PLAYBOOKS.map((item) => (
              <Link key={item.href} href={item.href} className="card flex flex-col justify-between p-6 transition hover:border-foreground">
                <div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft">
                    {item.icon}
                  </span>
                  <h2 className="mt-4 text-base font-semibold">{item.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{item.body}</p>
                </div>
                <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold">
                  Open guide <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {posts.length > 0 && (
          <section className="border-t border-border bg-surface">
            <div className="mx-auto max-w-6xl px-5 py-14 sm:py-16">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Articles</p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Latest career &amp; ATS articles</h2>
                </div>
                <Link href="/blog" className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline">
                  See all articles <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </div>
              <div className="mt-8 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
                {posts.map((p) => (
                  <BlogCard key={p.id} post={p} />
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
