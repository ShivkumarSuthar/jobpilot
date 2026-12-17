import type { Metadata } from "next";
import { ToolArticleView } from "@/components/FreeToolPage";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicScore } from "@/components/PublicScore";
import { SiteFooter } from "@/components/SiteFooter";
import { ToolGuide } from "@/components/ToolGuide";
import { buildRouteMetadata, buildSoftwareApplicationJsonLd } from "@/lib/seo";

/* Claims match backend/agent/market.py `evaluate()`: 5 parts (skills 35, level 25, impact 15, ATS 10, profile 15),
   market = job posts seen in the last 60 days for the role, skills part needs at least 15 posts, level bands
   fresher (<1.5 y) / mid (<5 y) / senior. Keep in step when market.py changes. */

const DESCRIPTION =
  "Free resume score out of 100 based on real job posts in India for your role and experience: skills in demand, level fit, impact and what to fix first. Nothing saved.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-score", {
    title: "Free Resume Score: Rate My Resume Against Real Jobs",
    description: DESCRIPTION,
  });
}

const PARTS = [
  { name: "Skills in demand", pts: 35, detail: "How many of the skills recent posts for your role ask for most are in your resume." },
  { name: "Level fit", pts: 25, detail: "Whether your resume shows what is expected at your level: fresher, mid-level or senior." },
  { name: "Impact", pts: 15, detail: "Whether your points show results with numbers, not just duties." },
  { name: "ATS readability", pts: 10, detail: "Email, phone, standard sections, sensible length and no \"I / my\" in your points." },
  { name: "Profile basics", pts: 15, detail: "A summary, a Projects section, LinkedIn, GitHub or portfolio, and job titles with dates." },
];

export default function ResumeScorePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Free Resume Score", path: "/resume-score" }]} />
      <JsonLd
        data={{
          ...buildSoftwareApplicationJsonLd({
            name: "ApplyAlter Free Resume Score",
            description: DESCRIPTION,
            path: "/resume-score",
            operatingSystem: "Web",
          }),
          "@type": "WebApplication",
          applicationCategory: "BusinessApplication",
          offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
        }}
      />
      <PublicHeader active="score" />
      <main id="main-content" className="flex-1">
        <div className="mx-auto w-full max-w-6xl px-5 pt-10 pb-20">
          <div className="mx-auto max-w-2xl pb-8 text-center">
            <h1 className="text-[26px] leading-[1.12] font-semibold tracking-tight text-balance sm:text-4xl">
              What&apos;s your resume worth in today&apos;s market?
            </h1>
            <p className="mt-3 text-muted">
              A score out of 100 that compares your resume with what recent job posts in India ask of someone with your role
              and experience, and what to fix first. Free, in a few seconds.
            </p>
          </div>
          <PublicScore />
        </div>

        <section className="mx-auto w-full max-w-6xl px-5 pb-16">
          <h2 className="text-2xl font-semibold tracking-tight">What your resume score is made of</h2>
          <dl className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {PARTS.map((p) => (
              <div key={p.name} className="rounded-[22px] border border-border p-5">
                <dt className="flex items-baseline justify-between gap-3 font-semibold">
                  {p.name}
                  <span className="text-sm font-normal text-muted tabular-nums">{p.pts} points</span>
                </dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-muted">{p.detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        <ToolArticleView
          article={{
            selfCheck: {
              title: "10 ways to raise your resume score",
              intro: "Start with the first ones: skills carry the most points.",
              items: [
                "Write the role you want in your summary, in the words job posts use (\"MERN Stack Developer\", not \"Tech enthusiast\").",
                "Add the in-demand skills for your role that you have really used.",
                "Show each core skill in a work or project line, not only in the skills list.",
                "Put your most-asked skills first in the Skills section.",
                "Give at least half your points a result with a number.",
                "Make your experience easy to count: month and year for every role.",
                "Freshers: lead with projects and internships, each with what you built and the result.",
                "Use plain section headings: Summary, Experience, Projects, Skills, Education.",
                "Add your phone (+91), email, city and LinkedIn at the top.",
                "Keep it to one page under five years of experience, two at most after.",
              ],
            },
            sections: [
              {
                title: "Why a market-based resume score?",
                paras: [
                  "Most free resume checkers grade your resume against fixed rules and word lists. That tells you whether your resume is tidy, not whether it fits the jobs you're applying to.",
                  "This score starts from the job market instead. It looks at job posts for your role that ApplyAlter has seen in the last 60 days, counts the skills they ask for most, and checks your resume against them and against the experience level they want. If there are too few recent posts for your role (fewer than 15), it says so instead of guessing.",
                ],
              },
              {
                title: "How the level fit works",
                paras: [
                  "Recruiters expect different proof at different levels. We place you in one of three bands from the years you enter: fresher (under 1.5 years), mid-level (1.5 to 5 years) or senior (5 years and more), and look for the signals that band is judged on.",
                ],
                list: [
                  "Fresher: projects, internships or real-world work, GitHub or portfolio, hackathons or certifications, results in your projects.",
                  "Mid-level: ownership of features, scale (users, data, traffic), performance or cost wins, quality practices, working across teams.",
                  "Senior: leading or mentoring, architecture decisions, scale, business impact, and improving how the team works.",
                ],
              },
              {
                title: "What counts as \"impact\"",
                paras: ["Recruiters trust results they can picture. Rewrite duties as outcomes, using only facts that are true for you."],
                pairs: [
                  { bad: "Responsible for social media", good: "Grew Instagram followers from 2,000 to 15,000 in 8 months" },
                  { bad: "Did data analysis for the team", good: "Built a weekly sales report in SQL and Excel used by 6 regional managers" },
                  { bad: "Part of the development team", good: "Shipped 3 features in React used by 20,000 customers" },
                ],
              },
              {
                title: "How to read your score",
                paras: [
                  "Every lost point comes with a fix: a skill to add if you have it, a signal your level is judged on, a result to give a number, or a missing basic. Start with the skills part, because it carries the most points and it is the part recruiters search for.",
                  "Your score is for one role. If you're open to two roles, for example Data Analyst and Business Analyst, check each: the skills in demand differ.",
                ],
              },
              {
                title: "What this score does not do",
                paras: [
                  "It doesn't promise a call, read your design, or check spelling. Your resume is read, scored and not saved on our servers.",
                ],
              },
            ],
          }}
        />

        <ToolGuide
          stepsTitle="How the free resume score works"
          steps={[
            {
              title: "Tell us your role, experience, and city",
              detail: "Enter the role you want (for example MERN developer), your years of experience, and your city, then upload your resume (PDF, TXT, or MD, up to 5 MB) or paste the text.",
            },
            {
              title: "We compare it with recent job posts",
              detail: "Your resume is checked against what job posts from the last 60 days ask of someone with your role and experience: the skills and keywords recruiters actually list.",
            },
            {
              title: "Get your score and the top fixes",
              detail: "See your score out of 100 right away. Sign up free (or log in) to see where you lose points, the skills in demand for your role and every fix; what you entered is kept in your browser, so the full result shows as soon as you're back.",
            },
          ]}
          howToName="How to check your resume score against real job posts"
          faqs={[
            {
              q: "How is the resume score calculated?",
              a: "From five parts: skills in demand for your role (35 points), level fit for your experience (25), impact shown with numbers (15), ATS readability (10) and profile basics (15). The skills come from job posts for your role seen in the last 60 days.",
            },
            {
              q: "Is the resume score really free?",
              a: "Yes. You see your score without an account. The full breakdown, the in-demand skills and every fix need a free account: no card, no Sparks.",
            },
            {
              q: "Do you save my resume?",
              a: "No. Your resume is read, scored and not saved on our servers. While you sign up, the text you entered stays only in your own browser, so the full score can run when you're back; it's removed once you see it.",
            },
            {
              q: "How is this different from a generic ATS checker?",
              a: "A generic checker scores formatting against fixed rules. This score compares your resume with what real job posts for your role and experience ask for, so the fixes point at skills recruiters are hiring for now.",
            },
            {
              q: "Where do the job posts come from?",
              a: "From the job boards, Google Jobs and company career pages ApplyAlter reads for its daily job search, counted per role. Only posts seen in the last 60 days count.",
            },
            {
              q: "Why does my score change over time?",
              a: "Because the market does. As new posts arrive and older ones drop out of the 60-day window, the skills in demand for your role shift a little. That's the point: the score follows what employers ask for now.",
            },
            {
              q: "Is it useful for freshers?",
              a: "Yes. Freshers (under 1.5 years) are judged on fresher signals such as projects, internships and a portfolio, not on senior ones, and the skills part shows which in-demand skills to show or learn first.",
            },
            {
              q: "What does the level fit check?",
              a: "Signals recruiters expect at your level. Freshers: projects, internships, a GitHub or portfolio link and results in projects. Mid-level: ownership, scale and quality. Senior: leading people, architecture and business impact.",
            },
            {
              q: "Why can't it score my role?",
              a: "If fewer than 15 recent posts match your role, the skills part isn't scored, because a handful of posts would give a misleading answer. Try a broader title, for example \"Data Analyst\" instead of a very specific one.",
            },
            {
              q: "What should I do after I get my score?",
              a: "Fix the top items, then use ApplyAlter to get jobs ranked against your resume every morning and a tailored resume for each role, built only from facts already in your resume.",
            },
          ]}
          relatedLinks={[
            { label: "ATS Resume Checker", href: "/ats-resume-checker", note: "Can ATS software read your resume?" },
            { label: "Resume Keyword Checker", href: "/resume-keyword-checker", note: "Match your resume to one job" },
            { label: "Free ATS Resume Builder", href: "/resume-builder", note: "Three ATS-friendly templates" },
          ]}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
