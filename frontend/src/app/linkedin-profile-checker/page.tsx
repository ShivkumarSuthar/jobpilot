import type { Metadata } from "next";
import { FreeToolPage } from "@/components/FreeToolPage";
import { ProfileChecker } from "@/components/ProfileChecker";
import { buildRouteMetadata } from "@/lib/seo";

const DESCRIPTION =
  "Paste your LinkedIn or Naukri headline, About or Profile Summary and skills to get a profile score out of 100, what to fix, and the skills recent job posts in India for your role ask for. Free.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/linkedin-profile-checker", {
    title: "Free LinkedIn & Naukri Profile Checker",
    description: DESCRIPTION,
  });
}

export default function LinkedinProfileCheckerPage() {
  return (
    <FreeToolPage
      path="/linkedin-profile-checker"
      crumb="LinkedIn Profile Checker"
      title="Will recruiters find your LinkedIn or Naukri profile?"
      intro="Paste your headline, About or Profile Summary and skills. Get a score out of 100, what to fix first, and which skills job posts for your role ask for. Free, and we never log in to your account."
      appName="ApplyAlter LinkedIn & Naukri Profile Checker"
      appDescription={DESCRIPTION}
      tool={<ProfileChecker />}
      checks={{
        title: "What the profile checker looks at",
        items: [
          {
            name: "Headline",
            detail: "A job title recruiters search for and 2–4 main skills, not only \"Student at XYZ\" or \"Looking for opportunities\".",
          },
          {
            name: "The first lines of your About or summary",
            detail: "Only the first 2–3 lines show before \"see more\": they should say your role and what you work on.",
          },
          { name: "Results with numbers", detail: "Two or three results people can picture: users, %, time saved, projects shipped, team size." },
          { name: "Skills, named", detail: "The tools you use, in your About and your skills list, because recruiter searches match on them." },
          { name: "Overused words", detail: "\"Hardworking\", \"passionate\", \"team player\": words that take space and say little." },
          {
            name: "Skills for your target role",
            detail: "Pick a role to see which skills recent job posts in India ask for most, and which of them your profile never mentions.",
          },
        ],
      }}
      guide={{
        stepsTitle: "How the profile checker works",
        steps: [
          {
            title: "Copy from your profile",
            detail: "Paste your headline, About (LinkedIn) or Profile Summary (Naukri) and your skills. We never log in to LinkedIn or Naukri.",
          },
          { title: "Get your profile score", detail: "A score out of 100, how many checks you pass and, with a role picked, how many of its top skills you show." },
          {
            title: "Fix what fails",
            detail: "Sign up free to see each failed check with its fix and the missing skills one by one. What you pasted stays in your browser while you do.",
          },
        ],
        faqs: [
          {
            q: "How do I check my LinkedIn profile?",
            a: "Copy your headline, About section and skills from your profile and paste them here. You get a score out of 100 and what to fix, for example a headline without a job title or an About section without any results.",
          },
          {
            q: "Does it work for Naukri profiles?",
            a: "Yes. Choose Naukri, then paste your Resume Headline, Profile Summary and Key Skills. The checks follow how recruiters skim and search Naukri profiles.",
          },
          {
            q: "Where does the skills comparison come from?",
            a: "From recent job posts in India that ApplyAlter collects for its job search, counted per role. If there aren't enough recent posts for a role, we say so instead of guessing.",
          },
          {
            q: "What makes a good LinkedIn headline?",
            a: "Your role, your 2–4 strongest skills and, if you have room, one result or focus area. For example: \"Data Analyst | SQL, Power BI, Python | Retail and sales analytics\".",
          },
          {
            q: "Is it free? Do you save my profile?",
            a: "Yes, it's free; the full list of fixes needs a free account (no card, no sparks). What you paste is checked and not saved on our servers, and we never log in to your LinkedIn or Naukri account.",
          },
        ],
        relatedLinks: [
          { label: "Naukri & LinkedIn Profile Optimizer", href: "/profile-optimizer", note: "Check your live profile with the extension" },
          { label: "ATS Resume Checker", href: "/ats-resume-checker", note: "Can ATS software read your resume?" },
          { label: "Free Resume Score", href: "/resume-score", note: "Compare your resume with recent job posts" },
        ],
      }}
    />
  );
}
