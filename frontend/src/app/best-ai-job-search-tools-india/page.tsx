import type { Metadata } from "next";
import Link from "next/link";
import { GuideArticle, type GuideFaq, type GuideSection } from "@/components/GuideArticle";
import { buildRouteMetadata } from "@/lib/seo";

/* /best-ai-job-search-tools-india: a fair roundup for "best AI tools for job seekers India". Competitor roundups list
   themselves first; this one says plainly that we make ApplyAlter and gives every tool a "best for". Facts about the
   other tools are only what their own sites said when the matching /compare page was checked (lib/compare.ts,
   15-27 Dec 2026); keep the two in step and re-check before changing a line. No ratings, user counts or prices we
   didn't read on their pages. */

const PATH = "/best-ai-job-search-tools-india";
const TITLE = "Best AI-Powered Job Search Tools for India, Compared";
const DESCRIPTION =
  "A fair look at AI-powered job search tools for India: who applies for you, who works on Naukri and LinkedIn, prices in ₹, and which fits how you job hunt.";
const PUBLISHED = "2026-12-20";
const UPDATED = "2026-12-27";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata(PATH, { title: TITLE, description: DESCRIPTION });
}

type Tool = {
  name: string;
  site: string;
  compare?: string;
  bestFor: string;
  does: string;
  submits: string;
  india: string;
  price: string;
};

const TOOLS: Tool[] = [
  {
    name: "ApplyAlter (ours)",
    site: "/",
    bestFor: "Job seekers in India who want help with every application but press Submit themselves.",
    does: "Fresh matching jobs every morning, fit score beside any job, honest tailored resume and cover letter, form filling, recruiter and alumni search, tracker with follow-ups.",
    submits: "No. It fills the form; you check it and press Submit.",
    india: "Built for India: Naukri, LinkedIn, Indeed and company career sites.",
    price: "Start free with Sparks; pay once per AI-powered action in ₹. Form filling and the tracker are free.",
  },
  {
    name: "myjobb",
    site: "https://myjobb.ai",
    compare: "/compare/myjobb",
    bestFor: "People who want an agent to apply for them on Naukri and similar Indian boards.",
    does: "AI job agent: matched-job feed, tailored resume per application, referral finder and cold email on its top plan.",
    submits: "Yes: it submits to strong matches each morning (its store listing).",
    india: "Built for India: Naukri, Workday, Greenhouse, Ashby, Hirist, Instahyre, IIM Jobs, Foundit. Not LinkedIn.",
    price: "Pro ₹999/month, Max ₹1,999/month (quarterly cheaper); first 10 applications free.",
  },
  {
    name: "JobHunt Assist",
    site: "https://jobhuntassist.in",
    compare: "/compare/jobhuntassist",
    bestFor: "People who want bulk cold HR emails sent through their own email account.",
    does: "Web app: portal scanning, AI resume builder and tailoring, AI cold HR emails over SMTP, salary negotiation and mock interviews on paid plans.",
    submits: "Sends HR emails for you; no Chrome extension listed.",
    india: "Built for India; stores LinkedIn and Naukri logins (its FAQ).",
    price: "Seeker ₹499/month, Pro ₹999/month; small free allowance.",
  },
  {
    name: "Simplify",
    site: "https://simplify.jobs",
    compare: "/compare/simplify",
    bestFor: "People applying to US or global company career sites who want free unlimited autofill.",
    does: "Copilot autofill, job tracker, AI resumes and cover letters, recommended jobs; paid Autopilot.",
    submits: "Copilot: you submit. Autopilot: submits jobs you select, one credit each.",
    india: "Job matches cover India among other countries; career sites and ATS forms like Workday. Naukri not mentioned.",
    price: "Autofill, tracker, matches and resume builder free; Simplify+ and Autopilot credits paid (prices not on its home page).",
  },
  {
    name: "Jobright",
    site: "https://jobright.ai",
    compare: "/compare/jobright",
    bestFor: "Job seekers in the US, including H1B jobs.",
    does: "AI job matches, tailored resume, insider referrals and 1-click autofill.",
    submits: "Autofill (its home page doesn't say it submits for you).",
    india: "US-focused: job search defaults to the United States.",
    price: "Job-seeker prices not stated on its home page.",
  },
  {
    name: "AutoApplyMax",
    site: "https://www.autoapplymax.com",
    compare: "/compare/autoapplymax",
    bestFor: "People who want LinkedIn Easy Apply auto-apply at volume, mostly outside India.",
    does: "Auto-apply on LinkedIn Easy Apply, autofill elsewhere, AI resume rewrite, job picks.",
    submits: "Yes, on LinkedIn Easy Apply.",
    india: "Mainly US, Canada and UK; does not apply on Naukri (its site).",
    price: "Premium ₹299/month or ₹2,999 lifetime; Unlimited ₹999/month or ₹5,999 lifetime.",
  },
];

const SECTIONS: GuideSection[] = [
  {
    id: "how-we-looked",
    title: "How we looked at these tools",
    body: (
      <>
        <p>
          We make ApplyAlter, so we’re not neutral, and we say so. To keep this fair, every fact about another tool
          comes from that tool’s own website or Chrome Web Store listing, read between 15 and 20 December 2026, and each
          has a side-by-side page with the details and the date we checked. If something has changed, tell us and we’ll
          fix it.
        </p>
        <p>We looked at five things that matter most when you job hunt in India:</p>
        <ul>
          <li>
            <strong>Who presses Submit.</strong> Some tools apply for you; others do everything up to the button.
          </li>
          <li>
            <strong>Where it works.</strong> Naukri, LinkedIn, Indian company sites, or mainly US sites.
          </li>
          <li>
            <strong>Resume tailoring.</strong> Whether it rewrites your resume for each job without inventing anything.
          </li>
          <li>
            <strong>Finding people.</strong> Recruiters, referrals or alumni at the company.
          </li>
          <li>
            <strong>Price in ₹.</strong> Monthly plan, pay per use, or free.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "tools",
    title: "The tools, side by side",
    body: (
      <div className="space-y-5">
        {TOOLS.map((t) => (
          <div key={t.name} className="rounded-[16px] border border-border p-5">
            <h3 className="!mt-0 text-lg font-bold">{t.name}</h3>
            <p className="mt-1 text-sm">
              <strong>Best for:</strong> {t.bestFor}
            </p>
            <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[9rem_1fr]">
              <dt className="font-semibold">What it does</dt>
              <dd>{t.does}</dd>
              <dt className="font-semibold">Applies for you?</dt>
              <dd>{t.submits}</dd>
              <dt className="font-semibold">India and sites</dt>
              <dd>{t.india}</dd>
              <dt className="font-semibold">Price</dt>
              <dd>{t.price}</dd>
            </dl>
            <p className="mt-3 text-sm">
              {t.compare ? (
                <>
                  <Link href={t.compare}>Full comparison with ApplyAlter</Link>
                  {" · "}
                  <a href={t.site} target="_blank" rel="noopener noreferrer">
                    Their site
                  </a>
                </>
              ) : (
                <Link href="/how-it-works">How ApplyAlter works</Link>
              )}
            </p>
          </div>
        ))}
      </div>
    ),
  },
  {
    id: "choose",
    title: "Which one should you pick?",
    body: (
      <>
        <ul>
          <li>
            <strong>You want applications sent for you on Naukri:</strong> myjobb. Read your board’s terms first, and
            check what it sent.
          </li>
          <li>
            <strong>You want bulk cold emails to HR:</strong> JobHunt Assist.
          </li>
          <li>
            <strong>You apply mostly to US or global career sites:</strong> Simplify (free autofill) or Jobright (US job
            matches).
          </li>
          <li>
            <strong>You want LinkedIn auto-apply outside India:</strong> AutoApplyMax. LinkedIn’s own rules don’t permit
            bots, so weigh the account risk.
          </li>
          <li>
            <strong>You job hunt in India and want every application tailored and checked by you:</strong> ApplyAlter.
          </li>
        </ul>
        <p>
          Whatever you pick, the basics decide the result more than the tool: apply to jobs that fit your level, while
          they’re fresh, with a resume that uses the job’s words, and follow up.{" "}
          <Link href="/why-no-interview-calls">Here are the 8 common reasons applications get no reply.</Link>
        </p>
      </>
    ),
  },
  {
    id: "free",
    title: "Free tools worth using first",
    body: (
      <>
        <p>Before paying for anything, check your resume and profile with free tools (no account needed):</p>
        <ul>
          <li>
            <Link href="/ats-resume-checker">ATS resume checker</Link>: can hiring software read your resume.
          </li>
          <li>
            <Link href="/resume-keyword-checker">Resume keyword checker</Link>: what a job asks for that your resume
            doesn’t show.
          </li>
          <li>
            <Link href="/naukri-profile-checker">Naukri profile checker</Link> and{" "}
            <Link href="/linkedin-profile-checker">LinkedIn profile checker</Link>: will recruiters find you.
          </li>
          <li>
            <Link href="/fake-job-checker">Fake job checker</Link>: red flags in an offer before you pay or share
            anything.
          </li>
        </ul>
      </>
    ),
  },
];

const FAQS: GuideFaq[] = [
  {
    q: "What is the best AI-powered job search tool in India?",
    a: "It depends on how you job hunt. For an agent that applies for you on Naukri, myjobb. For bulk HR emails, JobHunt Assist. For US or global career sites, Simplify or Jobright. For help with every application in India while you press Submit, ApplyAlter. We make ApplyAlter, so read the side-by-side pages and decide.",
  },
  {
    q: "Are auto-apply tools safe to use?",
    a: "Read the job site's terms first. LinkedIn's User Agreement and its Help page on prohibited software say it doesn't permit bots or software that automate activity on its site, and accounts using them risk restriction. Also check every application a tool sends in your name.",
  },
  {
    q: "Which AI job tools work on Naukri?",
    a: "From their own sites: myjobb applies on Naukri; JobHunt Assist scans job portals and stores your Naukri login (its FAQ); ApplyAlter scores Naukri jobs, tailors your resume and helps put it on your Naukri profile. Simplify and Jobright don't mention Naukri, and AutoApplyMax says it doesn't apply there.",
  },
  {
    q: "Are there free AI job search tools in India?",
    a: "Yes. Simplify's autofill and tracker are free. ApplyAlter's form filling, tracker and resume, keyword, profile and fake job checkers are free, and new accounts get free Sparks for AI-powered actions. Most tools charge for AI resume tailoring and applying for you.",
  },
];

export default function BestAiJobSearchToolsIndiaPage() {
  return (
    <GuideArticle
      path={PATH}
      crumb="Best AI-powered job search tools for India"
      eyebrow="Comparison · India"
      title={TITLE}
      h1="Best AI-powered job search tools for India"
      description={DESCRIPTION}
      published={PUBLISHED}
      updated={UPDATED}
      shortAnswer={
        <>
          <p>
            The right tool depends on one question: do you want a tool to apply for you, or to help you apply? For an
            agent that applies on Naukri, myjobb. For bulk HR emails, JobHunt Assist. For US or global career sites,
            Simplify or Jobright. For help with every application in India (daily matches, tailored resume, form filling,
            recruiters) while you press Submit, ApplyAlter.
          </p>
          <p className="text-sm text-muted">
            We make ApplyAlter. Facts about the other tools come from their own sites (checked 15–27 December 2026).
          </p>
        </>
      }
      sections={SECTIONS}
      fits={
        <>
          <p>ApplyAlter is an AI-powered job assistant for India, on the web and in Chrome:</p>
          <ul>
            <li>Fresh jobs that fit your resume, ready every morning.</li>
            <li>A fit score and an honest tailored resume beside any job on LinkedIn, Naukri or a company site.</li>
            <li>Form filling, recruiters and alumni to contact, and a tracker with follow-ups.</li>
            <li>You decide and press Submit, every time.</li>
          </ul>
        </>
      }
      faqs={FAQS}
      related={[
        { href: "/compare", label: "All comparisons" },
        { href: "/naukri-auto-apply", label: "Naukri auto apply: a safer, faster way" },
        { href: "/linkedin-easy-apply-autofill", label: "LinkedIn Easy Apply autofill, without a bot" },
        { href: "/why-no-interview-calls", label: "Why you're not getting interview calls" },
      ]}
    />
  );
}
