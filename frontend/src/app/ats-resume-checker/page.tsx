import type { Metadata } from "next";
import { AtsChecker } from "@/components/AtsChecker";
import { FreeToolPage } from "@/components/FreeToolPage";
import { buildRouteMetadata } from "@/lib/seo";

const DESCRIPTION =
  "Check if applicant tracking systems (ATS) can read your resume: contact details, standard sections, results with numbers, strong verbs and length. Get a score out of 100 and what to fix. Free.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/ats-resume-checker", {
    title: "Free ATS Resume Checker: score your resume",
    description: DESCRIPTION,
  });
}

export default function AtsResumeCheckerPage() {
  return (
    <FreeToolPage
      path="/ats-resume-checker"
      crumb="ATS Resume Checker"
      title="Will an ATS read your resume?"
      intro="Upload your resume and get an ATS score out of 100: whether software can find your contact details and sections, and whether your points show results. Free, in seconds."
      appName="ApplyAlter ATS Resume Checker"
      appDescription={DESCRIPTION}
      tool={<AtsChecker />}
      checks={{
        title: "What the ATS resume checker looks at",
        items: [
          { name: "Contact details", detail: "Email and phone number (with +91) at the top, where recruiters and ATS software look for them." },
          { name: "Profile links", detail: "LinkedIn, and for tech roles GitHub or a portfolio, so recruiters can check your work." },
          {
            name: "Standard section headings",
            detail: "Plain headings like Experience, Skills, Projects and Education. Creative headings can make ATS software miss whole sections.",
          },
          {
            name: "Results with numbers",
            detail: "At least half of your points should show a result: users, %, time saved, revenue or team size.",
          },
          { name: "Strong first words", detail: "Points that start with Built, Led, Reduced or Shipped, not \"Responsible for\"." },
          {
            name: "Length and voice",
            detail: "About one page (400–700 words) under five years of experience, and no \"I / my / me\" in the points.",
          },
        ],
      }}
      guide={{
        stepsTitle: "How the ATS resume checker works",
        steps: [
          { title: "Upload your resume", detail: "A PDF, TXT or MD file up to 5 MB, or paste the text. Nothing is saved on our servers." },
          { title: "Get your ATS score", detail: "A score out of 100 and how many checks you pass, right away and free." },
          {
            title: "Fix what fails",
            detail: "Sign up free to see each failed check with its fix and examples from your own resume. Your text stays in your browser while you do.",
          },
        ],
        faqs: [
          {
            q: "What is an ATS resume checker?",
            a: "An applicant tracking system (ATS) is the software companies use to collect and search resumes. An ATS checker tests whether that software can read yours: contact details, standard sections and clear text it can search.",
          },
          {
            q: "What is a good ATS score?",
            a: "Aim to pass every check. Each failed one is a concrete fix, such as adding a phone number, renaming a section or adding numbers to your points.",
          },
          {
            q: "How is this different from the free resume score?",
            a: "The ATS checker looks at how your resume is written and laid out. The resume score compares what's in it with what recent job posts for your role ask for. Use both.",
          },
          {
            q: "Is the ATS checker free? Do you keep my resume?",
            a: "Yes, it's free; the full list of fixes needs a free account (no card, no sparks). Your resume is read, checked and not saved on our servers.",
          },
        ],
        relatedLinks: [
          { label: "Free ATS Resume Builder", href: "/resume-builder", note: "Rebuild in an ATS-friendly template" },
          { label: "Resume Keyword Checker", href: "/resume-keyword-checker", note: "Match your resume to one job" },
          { label: "Free Resume Score", href: "/resume-score", note: "Compare with recent job posts" },
        ],
      }}
    />
  );
}
