import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { buildRouteMetadata } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

/* /why-no-interview-calls: the pillar page for the problem most job seekers type into Google and ChatGPT.
   Advice first, product second. No invented statistics: every claim is something a reader can check. */

const PATH = "/why-no-interview-calls";
const TITLE = "Applying but not getting interview calls? 8 reasons and fixes";
const DESCRIPTION =
  "Sent dozens of applications and no interview calls? The 8 most common reasons in India, how to tell which one is yours, and free tools to fix each.";
// Bump when the advice changes: shown on the page and used as dateModified.
const UPDATED = "2026-12-11";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata(PATH, { title: TITLE, description: DESCRIPTION });
}

type Reason = {
  id: string;
  title: string;
  why: string;
  signs: string[];
  fix: string[];
  tool?: { href: string; label: string };
};

const REASONS: Reason[] = [
  {
    id: "keywords",
    title: "Your resume doesn’t use the job’s words",
    why: "Recruiters skim, and applicant tracking systems (ATS) let them search and filter by skill. If the job asks for “React, TypeScript, REST APIs” and your resume says “front-end development”, a keyword search can miss you even if you have the skills.",
    signs: [
      "You send the same resume to every job.",
      "The skills section is a long list, but the job’s top 5 skills aren’t near the top.",
    ],
    fix: [
      "Read the job post and underline the skills it repeats or lists first.",
      "Where you truly have a skill, use the same name the job uses, and show it in a bullet point with what you did.",
      "Never add a skill you don’t have: it surfaces in the first interview question.",
    ],
    tool: { href: "/resume-keyword-checker", label: "Resume keyword checker (free)" },
  },
  {
    id: "ats",
    title: "Software can’t read your resume properly",
    why: "Many companies receive resumes through an ATS that turns the file into text. Tables, text boxes, two-column layouts, icons for contact details and skills drawn as bars or charts can come out scrambled or empty.",
    signs: [
      "Your resume is a designed template with columns, photos or graphics.",
      "Copying the text out of your PDF gives jumbled lines.",
    ],
    fix: [
      "Use one column, standard headings (Summary, Experience, Projects, Education, Skills) and a normal font.",
      "Save as a text-based PDF, not a scanned image.",
      "Put numbers in your bullets: what changed because of your work.",
    ],
    tool: { href: "/ats-resume-checker", label: "ATS resume checker (free)" },
  },
  {
    id: "fit",
    title: "You’re applying to jobs that don’t fit your level",
    why: "A fresher applying for “3–5 years” roles, or someone with 6 years applying for junior roles, is usually filtered out on experience before anyone reads the resume.",
    signs: [
      "Most jobs you applied to ask for more (or much less) experience than you have.",
      "You apply because the company is well known, not because the role matches.",
    ],
    fix: [
      "Apply where you meet most of the must-have requirements and the experience range.",
      "Compare your resume with the job before applying, and skip the poor fits.",
    ],
    tool: { href: "/ai-resume-job-matching", label: "How job matching works" },
  },
  {
    id: "late",
    title: "You apply late, or to old posts",
    why: "Recruiters often start shortlisting from the first applications. A post that has been open for weeks may already have a shortlist, or may be a stale listing that is no longer actively hiring.",
    signs: [
      "You apply in a batch once a week.",
      "Many of the posts you apply to are several weeks old.",
    ],
    fix: [
      "Check for new posts daily and apply to the good fits within a day or two.",
      "Prefer the company’s own careers page when the same job is on several sites.",
    ],
    tool: { href: "/jobs-in", label: "Fresh jobs by city and role" },
  },
  {
    id: "fake",
    title: "The job was fake, or a lead-generation post",
    why: "Some “jobs” exist to collect fees, training payments or personal data. They never lead to a real interview.",
    signs: [
      "You were asked to pay for registration, training, a laptop or a “security deposit”.",
      "The recruiter writes from a free email address and the offer came without an interview.",
    ],
    fix: [
      "Never pay to get a job. Real employers don’t charge candidates.",
      "Check the company’s official website and careers page for the same opening.",
    ],
    tool: { href: "/fake-job-checker", label: "Fake job checker (free)" },
  },
  {
    id: "profile",
    title: "Recruiters can’t find your profile",
    why: "Recruiters also search LinkedIn and Naukri directly, by role title, skills and location. A headline like “Looking for job | Fresher” matches none of those searches.",
    signs: ["Your headline doesn’t name a role.", "Few or no skills are listed, or the profile has no recent update."],
    fix: [
      "Write the role you want and your top skills in the headline, e.g. “Frontend Developer | React, TypeScript”.",
      "Keep the location and the skills section filled in and consistent with your resume.",
    ],
    tool: { href: "/linkedin-profile-checker", label: "LinkedIn & Naukri profile checker (free)" },
  },
  {
    id: "nobody",
    title: "Nobody at the company knows your name",
    why: "When hundreds apply, a referral or a short note to the recruiter is often read before the pile.",
    signs: ["You only ever click “Apply” and wait.", "You haven’t contacted anyone at the companies you applied to."],
    fix: [
      "For the jobs you really want, find the recruiter or an alumnus from your college at the company.",
      "Send a short, specific message: the role, why you fit in one line, and your resume. No long cover story.",
    ],
    tool: { href: "/recruiter-outreach", label: "How recruiter outreach works" },
  },
  {
    id: "followup",
    title: "You never followed up",
    why: "Most applicants don’t follow up. A polite note after about a week puts your name back in front of the recruiter.",
    signs: ["You don’t know which companies you applied to last month.", "You’ve never written a follow-up email."],
    fix: [
      "Keep a simple tracker: company, role, date applied, contact, next step.",
      "Follow up once after about a week, and once more if there is still no reply. Then move on.",
    ],
    tool: { href: "/job-application-tracker", label: "How the tracker reminds you" },
  },
];

const CHECKLIST = [
  "The job’s experience range and must-have skills match mine.",
  "The post is recent, and the company and job look real.",
  "My resume uses the job’s words for skills I actually have.",
  "My resume is one column, text-based, with numbers in the bullets.",
  "My LinkedIn / Naukri headline names the role and my main skills.",
  "I know who to message at the company, and I’ve noted when to follow up.",
];

const FAQS = [
  {
    q: "Why am I not getting interview calls even after applying to many jobs?",
    a: "Usually it is one or more of these: the resume doesn't use the job's words, an ATS can't read the resume layout, the jobs don't match your experience level, you apply late or to old or fake posts, recruiters can't find your profile, nobody at the company knows you, or you never follow up. Check them in that order.",
  },
  {
    q: "How many applications should I send before I get a call?",
    a: "There is no fixed number. If many applications get no reply, sending more of the same rarely helps. Send fewer applications to jobs that fit, tailor the resume for each, and track which ones get replies.",
  },
  {
    q: "Is the ATS rejecting my resume?",
    a: "An ATS mostly stores and searches resumes; recruiters decide. But if the ATS reads your file badly (tables, columns, graphics) or your resume lacks the skills recruiters search for, you may never show up in their search. An ATS resume checker shows how the software reads your file.",
  },
  {
    q: "Do auto-apply tools help get more interview calls?",
    a: "They increase the number of applications, not their quality. Untailored applications to poor-fit jobs rarely get calls, and some employers notice mass applications. Fewer, tailored applications with a follow-up usually work better.",
  },
  {
    q: "Should I add keywords I don't have to pass the ATS?",
    a: "No. Use the job's wording only for skills you really have. Claimed skills come up in interviews and background checks.",
  },
];

export default function WhyNoInterviewCallsPage() {
  const url = `${SITE_URL}${PATH}`;
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Guides", path: "/guides" }, { name: "Why no interview calls", path: PATH }]} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: TITLE,
          description: DESCRIPTION,
          url,
          mainEntityOfPage: url,
          inLanguage: "en-IN",
          datePublished: "2026-12-11",
          dateModified: UPDATED,
          author: { "@id": `${SITE_URL}/#org` },
          publisher: { "@id": `${SITE_URL}/#org` },
          image: `${SITE_URL}/opengraph-image`,
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <PublicHeader />
      <main id="main-content" className="flex-1">
        <article className="mx-auto max-w-3xl px-5 pt-12 pb-16 sm:pt-16">
          <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Job search guide · India</p>
          <h1 className="mt-3 text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            Applying everywhere but not getting interview calls?
          </h1>
          <p className="mt-3 text-sm text-muted">
            By the {SITE.name} team · Updated{" "}
            <time dateTime={UPDATED}>
              {new Date(UPDATED).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
            </time>
          </p>

          {/* The direct answer first: what an answer engine (or a hurried reader) needs. */}
          <div className="mt-6 rounded-[16px] border border-border bg-surface p-5">
            <p className="font-semibold">Short answer</p>
            <p className="mt-2 leading-relaxed">
              When many applications get no reply, the cause is rarely luck. It is usually one of eight things: your
              resume doesn’t use the job’s words, software can’t read it, the jobs don’t fit your level, you apply late,
              the jobs are fake, recruiters can’t find your profile, nobody at the company knows you, or you never follow
              up. Find which ones apply to you and fix those first. Sending more of the same applications won’t help.
            </p>
          </div>

          <nav aria-label="Reasons on this page" className="mt-8">
            <p className="text-sm font-semibold">The 8 reasons</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
              {REASONS.map((x) => (
                <li key={x.id}>
                  <a href={`#${x.id}`} className="underline underline-offset-2">
                    {x.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <h2 className="mt-12 text-2xl font-bold tracking-tight">First, look at your numbers</h2>
          <p className="mt-3 leading-relaxed">
            Before changing anything, write down the last 20–30 jobs you applied to: the role, the experience it asked
            for, how old the post was, and whether anyone replied. Patterns show up quickly. If every application went
            to roles asking for more experience than you have, reason 3 is your problem. If they were all weeks old,
            it’s reason 4. If the jobs fit but nobody replied, start with your resume (reasons 1 and 2).
          </p>

          {REASONS.map((x, i) => (
            <section key={x.id} id={x.id} className="mt-12 scroll-mt-24">
              <h2 className="text-2xl font-bold tracking-tight">
                {i + 1}. {x.title}
              </h2>
              <p className="mt-3 leading-relaxed">{x.why}</p>
              <h3 className="mt-5 font-semibold">Signs this is you</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed">
                {x.signs.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <h3 className="mt-5 font-semibold">How to fix it</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed">
                {x.fix.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              {x.tool && (
                <Link href={x.tool.href} className="mt-4 inline-block font-semibold underline underline-offset-2">
                  {x.tool.label} →
                </Link>
              )}
            </section>
          ))}

          <section className="mt-14">
            <h2 className="text-2xl font-bold tracking-tight">More applications vs better applications</h2>
            <p className="mt-3 leading-relaxed">
              When calls don’t come, the natural reaction is to apply to more jobs, or to use a bot that applies for
              you. That multiplies whatever is wrong: the same unreadable resume, sent to more jobs that don’t fit. A
              smaller number of applications to fresh, well-matched jobs, each with a resume that uses the job’s words
              and a short note to someone at the company, gives each one a real chance. Track replies for two weeks and
              you will see which approach works for you.
            </p>
          </section>

          <section className="mt-12">
            <h2 className="text-2xl font-bold tracking-tight">Checklist before you press Apply</h2>
            <ul className="mt-4 space-y-2">
              {CHECKLIST.map((c) => (
                <li key={c} className="flex gap-2 leading-relaxed">
                  <span aria-hidden>☐</span>
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-12 rounded-[16px] border border-border bg-surface p-6">
            <h2 className="text-xl font-bold tracking-tight">Where {SITE.name} fits</h2>
            <p className="mt-2 leading-relaxed">
              {SITE.name} does this checklist with you. Every morning it finds fresh jobs that fit your resume and
              experience, removes duplicates and likely scams, scores a job against your skills, tailors your resume
              without inventing anything, fills the application form through a Chrome extension, names who to contact
              and reminds you to follow up. You check and submit every application. The resume, keyword, profile and fake
              job checkers above are free and need no account.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/signup" className={buttonClass("primary", "md")}>
                Start free <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href="/how-it-works" className={buttonClass("secondary", "md")}>
                How it works
              </Link>
            </div>
          </section>

          <section className="mt-12">
            <h2 className="text-2xl font-bold tracking-tight">Frequently asked questions</h2>
            <div className="mt-4 space-y-5">
              {FAQS.map((f) => (
                <div key={f.q}>
                  <h3 className="font-semibold">{f.q}</h3>
                  <p className="mt-1 leading-relaxed text-muted">{f.a}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-12 border-t border-border pt-8">
            <h2 className="text-lg font-bold">Related guides</h2>
            <ul className="mt-3 space-y-2">
              {/* Built-in pages only: blog posts can be merged or renamed, these URLs stay. */}
              <li>
                <Link href="/ai-resume-job-matching" className="underline underline-offset-2">
                  Matching your resume with a job description
                </Link>
              </li>
              <li>
                <Link href="/ai-resume-tailoring" className="underline underline-offset-2">
                  Tailoring your resume for every application, honestly
                </Link>
              </li>
              <li>
                <Link href="/job-application-tracker" className="underline underline-offset-2">
                  Tracking applications and following up
                </Link>
              </li>
              <li>
                <Link href="/guides" className="underline underline-offset-2">
                  All job search guides
                </Link>
              </li>
            </ul>
          </section>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
