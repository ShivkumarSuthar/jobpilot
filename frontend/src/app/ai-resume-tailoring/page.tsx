import { FileCheck2, FilePenLine, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { FeatureShowcasePage } from "@/components/FeatureShowcasePage";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/ai-resume-tailoring", {
    title: "AI-Powered Resume Tailoring · Honest ATS Resumes Per Job",
    description:
      "Tailor your resume and cover letter to each job description using only facts already in your resume. Edit every line and export an ATS-ready A4 PDF.",
  });
}

export default function AiResumeTailoringPage() {
  return (
    <FeatureShowcasePage
      slug="/ai-resume-tailoring"
      breadcrumbLabel="AI-powered resume tailoring"
      eyebrow="AI-powered resume tailoring"
      title="A tailored resume for every job—without inventing experience"
      lead="ApplyAlter reorders and rewrites your summary and bullet points around each job description using strictly the facts, projects, and roles already on your resume."
      primaryCta={{ label: "Try Free ATS Resume Builder", href: "/resume-builder" }}
      secondaryCta={{ label: "Create free account", href: "/signup" }}
      highlights={[
        {
          icon: <ShieldCheck className="h-5 w-5" aria-hidden />,
          title: "Zero fabricated claims",
          body: "Never invents companies, degrees, metrics, or skills you haven't used. Even lists keywords it intentionally did not claim.",
        },
        {
          icon: <FilePenLine className="h-5 w-5" aria-hidden />,
          title: "Editable line by line",
          body: "Review and edit summary, skills, experience bullets, and projects before exporting or attaching to an application.",
        },
        {
          icon: <FileCheck2 className="h-5 w-5" aria-hidden />,
          title: "Clean ATS-ready PDF export",
          body: "Export crisp A4 PDFs using recruiter-friendly layouts, or attach the tailored PDF directly through the Chrome extension.",
        },
      ]}
      stepsTitle="How resume tailoring works"
      steps={[
        {
          title: "Start from your uploaded resume or Resume Builder",
          detail: "Import your PDF/text resume or build a structured resume in the free ATS Resume Builder.",
        },
        {
          title: "Pick a target job and tailor",
          detail: "ApplyAlter maps the job's required skills to your real background, surfaces relevant bullets first, and strengthens phrasing.",
        },
        {
          title: "Review changes, edit & download PDF",
          detail: "Inspect the exact list of keywords used and keywords not claimed, edit any line, and download your tailored PDF.",
        },
      ]}
      exampleTitle="Included in every tailored kit"
      exampleSubtitle="Built to keep your resume accurate and easy for ATS & recruiters to scan"
      examplePoints={[
        "Summary and skill groups ordered to highlight the stack the job asks for.",
        "Rewritten experience and project bullets grounded strictly in your master resume.",
        "Transparency notes: keywords matched vs. job requirements intentionally left unclaimed.",
        "Optional matching cover letter, recruiter email, and LinkedIn connection note for the same role.",
        "Saved alongside that job in ApplyAlter so you always know which resume version you sent.",
      ]}
      faqs={[
        {
          q: "Will the AI add fake skills just to pass ATS?",
          a: "No. Prompts and review rules prohibit inventing experience or unverified skills. Skills from the job description that are not in your resume are flagged separately instead of being added silently.",
        },
        {
          q: "Can I build an ATS resume before signing up?",
          a: "Yes. The Free ATS Resume Builder on ApplyAlter lets you build and preview 3 recruiter-approved A4 templates without logging in.",
        },
        {
          q: "Can the Chrome extension attach my tailored PDF?",
          a: "Yes. When filling an application form via the Chrome extension side panel, you can choose between your tailored resume PDF for that job and your main resume.",
        },
        {
          q: "How many sparks does tailoring cost?",
          a: "Tailoring a resume costs 3 sparks and generating a cover letter costs 2 sparks. You get free welcome sparks when your email is verified.",
        },
      ]}
      relatedLinks={[
        { label: "Free ATS Resume Builder", href: "/resume-builder", note: "Build and preview 3 templates free" },
        { label: "AI-Powered Resume & Job Matching", href: "/ai-resume-job-matching", note: "Check score & missing skills first" },
        { label: "Pricing & Spark Packs", href: "/pricing", note: "Pay-as-you-use spark rates" },
      ]}
    />
  );
}
