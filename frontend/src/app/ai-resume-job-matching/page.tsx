import { ShieldAlert, Sparkles, Target } from "lucide-react";
import type { Metadata } from "next";
import { FeatureShowcasePage } from "@/components/FeatureShowcasePage";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/ai-resume-job-matching", {
    title: "AI-Powered Resume & Job Description Matching",
    description:
      "See how well your resume matches each job description: score out of 100, matched skills vs missing keywords, and scam or ghost-job warnings.",
  });
}

export default function AiResumeJobMatchingPage() {
  return (
    <FeatureShowcasePage
      slug="/ai-resume-job-matching"
      breadcrumbLabel="AI-powered resume & job matching"
      eyebrow="AI-powered resume & job matching"
      title="Know why a job fits before you spend time applying"
      lead="ApplyAlter compares your resume with each job description, scores the fit out of 100, lists matched and missing skills, and flags scam, ghost, or closed posts."
      primaryCta={{ label: "Check your resume score free", href: "/resume-score" }}
      secondaryCta={{ label: "Create free account", href: "/signup" }}
      highlights={[
        {
          icon: <Target className="h-5 w-5" aria-hidden />,
          title: "0–100 match score with reasons",
          body: "AI-powered matching compares your experience, role level, and skills against the job description and explains the verdict clearly.",
        },
        {
          icon: <Sparkles className="h-5 w-5" aria-hidden />,
          title: "Matched vs. missing keywords",
          body: "Spot the exact tools, frameworks, or domain terms the job asks for that are missing from your resume.",
        },
        {
          icon: <ShieldAlert className="h-5 w-5" aria-hidden />,
          title: "Scam, ghost & closed flags",
          body: "Automatic trust signals warn about registration-fee scams, WhatsApp-only contacts, stale reposts, and closed links.",
        },
      ]}
      stepsTitle="How job matching works"
      steps={[
        {
          title: "Upload or paste your resume once",
          detail: "ApplyAlter extracts your skills, titles, experience years, and location preferences.",
        },
        {
          title: "Fresh jobs arrive from boards & career sites",
          detail: "Daily search collects openings from Google Jobs, Adzuna, Jooble, Greenhouse, Lever, Ashby, Recruitee, and remote boards—or add any link via the Chrome extension.",
        },
        {
          title: "Run AI-powered match scoring on promising roles",
          detail: "Each scored job shows your fit score, matching skills, missing keywords, and trust signals so you focus on strong fits first.",
        },
      ]}
      exampleTitle="What you see on every scored job"
      exampleSubtitle="Clear signals instead of black-box percentages"
      examplePoints={[
        "Fit verdict (Strong, Good, Weak, or No) with a short plain-English explanation.",
        "Skills you already have vs. keywords worth adding if you have used them.",
        "Role-level & experience alignment check so senior roles don't waste fresher applications.",
        "Trust check: Verified employer signals vs. Caution, Possible ghost job, or Scam risk.",
        "One-click path to tailor your resume or find recruiters for that exact job.",
        "Company career boards preferred over reposts, agency listings marked, and US- or Europe-only remote roles left out.",
      ]}
      faqs={[
        {
          q: "Can I test my resume against the market without signing up?",
          a: "Yes. Visit the free Resume Score page and you'll see your market score and band right away, no account needed. A free account unlocks the full breakdown: matched and missing skills plus the fixes to make.",
        },
        {
          q: "Does ApplyAlter read jobs from LinkedIn and Naukri?",
          a: "LinkedIn listings appear through Google Jobs, and you can save any job directly from LinkedIn, Naukri, Indeed, or a company career page using the Chrome extension or by pasting the link.",
        },
        {
          q: "How many sparks does a job match score cost?",
          a: "Scoring a job costs 1 spark, and failed AI requests refund sparks automatically. Job discovery and skill pre-filtering are free.",
        },
        {
          q: "Does scoring invent skills on my resume?",
          a: "No. Matching only evaluates your existing resume against the job description and highlights real gaps.",
        },
      ]}
      relatedLinks={[
        { label: "Free Resume Score", href: "/resume-score", note: "Benchmark your resume against real jobs" },
        { label: "AI-Powered Resume Tailoring", href: "/ai-resume-tailoring", note: "Rewrite bullets around the job's skills" },
        { label: "Chrome Extension", href: "/chrome-extension", note: "Score jobs directly on LinkedIn & Naukri" },
      ]}
    />
  );
}
