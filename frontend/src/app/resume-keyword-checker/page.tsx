import type { Metadata } from "next";
import { FreeToolPage } from "@/components/FreeToolPage";
import { KeywordChecker } from "@/components/KeywordChecker";
import { buildRouteMetadata } from "@/lib/seo";

const DESCRIPTION =
  "Paste a job description and your resume: see your keyword match %, the skills the job asks for that your resume is missing, and the experience it wants. Free.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-keyword-checker", {
    title: "Free Resume Keyword Checker: match your resume to a job description",
    description: DESCRIPTION,
  });
}

export default function ResumeKeywordCheckerPage() {
  return (
    <FreeToolPage
      path="/resume-keyword-checker"
      crumb="Resume Keyword Checker"
      title="Does your resume have the keywords this job asks for?"
      intro="Paste the job description and your resume. See your match %, the skills you're missing (most-mentioned first) and the experience the post wants, in seconds."
      appName="ApplyAlter Resume Keyword Checker"
      appDescription={DESCRIPTION}
      tool={<KeywordChecker />}
      checks={{
        title: "What the keyword checker looks at",
        items: [
          {
            name: "Skills and tools in the job post",
            detail:
              "Over 130 common skills, tools and frameworks are recognised with their usual spellings (ReactJS, React.js and React count as one), so the match isn't fooled by formatting. Skills outside that list aren't counted yet.",
          },
          {
            name: "Which ones your resume shows",
            detail:
              "Each skill the post asks for is looked up in your resume. Missing ones are sorted by how often the post mentions them, so you see what matters most to this employer first.",
          },
          {
            name: "Experience the post asks for",
            detail:
              "We read the years of experience the post states (for example 3–5 years) and, when signed in, compare them with the years your resume's dates show.",
          },
          {
            name: "Skills you have that it doesn't ask for",
            detail:
              "Useful for trimming: a one-page resume has room for what this employer wants, so lesser-used extras can move lower.",
          },
        ],
      }}
      guide={{
        stepsTitle: "How to use the resume keyword checker",
        steps: [
          { title: "Paste the job description", detail: "Copy the whole post from Naukri, LinkedIn or the company's careers page, including the requirements." },
          { title: "Add your resume", detail: "Upload a PDF, TXT or MD file (up to 5 MB) or paste the text. Nothing is saved on our servers." },
          {
            title: "See the match, then the gaps",
            detail: "Your match % shows right away. Sign up free to see every missing and matching skill; your input stays in your browser so the full result appears as soon as you're back.",
          },
        ],
        faqs: [
          {
            q: "What is a good keyword match for a resume?",
            a: "Aim to show most of the skills the post mentions more than once. A match around 60–80% with the core skills present is usually enough for a recruiter or ATS search to find you; 100% often means keyword stuffing.",
          },
          {
            q: "Should I add every missing keyword?",
            a: "Only the ones you have really used. Put them in your skills list and in a project or work line that shows how you used them. Interviews test what's on your resume.",
          },
          {
            q: "Is the keyword checker free?",
            a: "Yes. The match % is free without an account; the full list of missing and matching skills needs a free account. No card and no sparks are used.",
          },
          {
            q: "Do you save my resume or the job description?",
            a: "No. They're read, checked and dropped. While you sign up, the text stays only in your own browser so the check can run when you're back, and it's removed once you see the result.",
          },
        ],
        relatedLinks: [
          { label: "ATS Resume Checker", href: "/ats-resume-checker", note: "Can ATS software read your resume?" },
          { label: "Free Resume Score", href: "/resume-score", note: "Compare with many recent job posts" },
          { label: "AI Resume Tailoring", href: "/ai-resume-tailoring", note: "A tailored resume for each job" },
        ],
      }}
    />
  );
}
