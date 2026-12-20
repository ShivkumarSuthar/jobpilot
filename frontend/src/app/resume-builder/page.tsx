import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { ResumeBuilder } from "@/components/ResumeBuilder";
import { SiteFooter } from "@/components/SiteFooter";
import { ToolGuide } from "@/components/ToolGuide";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-builder", {
    title: "Free ATS resume builder",
    description:
      "Build an ATS-friendly resume with 3 recruiter-approved templates and live A4 preview without logging in. Sign up free to download PDFs and unlock AI-powered resume review & market score.",
  });
}

export default function PublicResumeBuilderPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Free ATS Resume Builder", path: "/resume-builder" }]} />
      <PublicHeader active="builder" wide />
      <main className="flex-1">
        <div className="mx-auto w-full max-w-[1440px] px-4 pb-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2 py-4">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.7rem]">Build an ATS-ready resume</h1>
          <p className="text-xs text-muted sm:text-sm">
            Preview all 3 templates free without logging in. Sign up free to download PDF &amp; check Market Score.
          </p>
        </div>
        <ResumeBuilder mode="public" />
        </div>
        <ToolGuide
          stepsTitle="How to build an ATS-friendly resume here"
          steps={[
            {
              title: "Fill in your details section by section",
              detail: "Add your contact details, summary, experience, projects, skills, education, and certifications. The A4 preview updates as you type, with no login needed.",
            },
            {
              title: "Pick one of three templates",
              detail: "Switch between the Classic, Modern, and Compact templates at any time. All three use a simple single-column layout that applicant tracking systems can read.",
            },
            {
              title: "Sign up free to download the PDF",
              detail: "Create a free account to download your resume as a PDF, check its market score against live jobs, and get a tailored version for each job you apply to.",
            },
          ]}
          faqs={[
            {
              q: "Do I need an account to use the resume builder?",
              a: "No. You can write your resume and preview all three templates without logging in. A free account is needed only to download the PDF.",
            },
            {
              q: "What makes a resume ATS-friendly?",
              a: "Plain section headings, a single-column layout, real text instead of images, and the skills the job post asks for written the way recruiters search them. The templates here follow that format.",
            },
            {
              q: "Where is my draft stored before I sign up?",
              a: "In your own browser, so you can come back to it on the same device. When you sign up, your draft moves into your account.",
            },
            {
              q: "Can ApplyAlter tailor this resume for each job?",
              a: "Yes. After you sign up, ApplyAlter can make a tailored version for a job using only facts already in your resume. It never adds skills or results you don't have.",
            },
          ]}
          relatedLinks={[
            { label: "Free Resume Score", href: "/resume-score", note: "Check your resume against live jobs" },
            { label: "AI-Powered Resume Tailoring", href: "/ai-resume-tailoring", note: "An honest tailored resume per job" },
            { label: "Chrome Extension", href: "/chrome-extension", note: "Attach your resume to job forms" },
          ]}
        />
      </main>
      <SiteFooter wide />
    </div>
  );
}
