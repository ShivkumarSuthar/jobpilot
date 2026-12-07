import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicScore } from "@/components/PublicScore";
import { SiteFooter } from "@/components/SiteFooter";
import { ToolGuide } from "@/components/ToolGuide";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-score", {
    title: "Free resume score",
    description:
      "See how your resume compares with what real job posts ask for your role and experience: a score out of 100, the skills in demand, and what to fix first. Free, nothing saved.",
  });
}

export default function ResumeScorePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Free Resume Score", path: "/resume-score" }]} />
      <PublicHeader active="score" />
      <main className="flex-1">
        <div className="mx-auto w-full max-w-6xl px-5 pt-10 pb-20">
        <div className="mx-auto max-w-2xl pb-8 text-center">
          <h1 className="text-[26px] leading-[1.12] font-semibold tracking-tight text-balance sm:text-4xl">What&apos;s your resume worth in today&apos;s market?</h1>
          <p className="mt-3 text-muted">
            We compare your resume with what recent job posts ask of someone with your role and experience, and tell you
            exactly what to fix. Free, in a few seconds.
          </p>
        </div>
        <PublicScore />
        </div>
        <ToolGuide
          stepsTitle="How the free resume score works"
          steps={[
            {
              title: "Tell us your role, experience, and city",
              detail: "Enter the role you want (for example MERN developer), your years of experience, and your city, then upload your resume (PDF, TXT, or MD, up to 5 MB) or paste the text.",
            },
            {
              title: "We compare it with recent job posts",
              detail: "Your resume is checked against what recent job posts ask of someone with your role and experience: the skills and keywords recruiters actually list.",
            },
            {
              title: "Get your score and the top fixes",
              detail: "See your score out of 100 right away. Sign up free (or log in) to see where you lose points, the skills in demand for your role and every fix; what you entered is kept in your browser, so the full result shows as soon as you're back.",
            },
          ]}
          faqs={[
            {
              q: "Is the resume score really free?",
              a: "Yes. You see your score without an account. The full breakdown, the in-demand skills and every fix need a free account: no card, no sparks.",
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
              q: "What should I do after I get my score?",
              a: "Fix the top items, then use ApplyAlter to get jobs ranked against your resume every morning and a tailored resume for each role, built only from facts already in your resume.",
            },
          ]}
          relatedLinks={[
            { label: "AI Resume Job Matching", href: "/ai-resume-job-matching", note: "Jobs ranked against your resume" },
            { label: "AI Resume Tailoring", href: "/ai-resume-tailoring", note: "An honest tailored resume per job" },
            { label: "Free ATS Resume Builder", href: "/resume-builder", note: "Three ATS-friendly templates" },
          ]}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
