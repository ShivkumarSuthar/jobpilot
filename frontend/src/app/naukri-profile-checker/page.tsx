import type { Metadata } from "next";
import { FreeToolPage } from "@/components/FreeToolPage";
import { ProfileChecker } from "@/components/ProfileChecker";
import { buildRouteMetadata } from "@/lib/seo";

/* Naukri landing page for the profile checker (agent/profile_check.py, platform "naukri"): Naukri limits there are
   headline 50-250 characters, Profile Summary 250-1,000 characters, at least 8 Key Skills. */

const DESCRIPTION =
  "Free Naukri profile checker: paste your resume headline, profile summary and key skills to get a score out of 100, what to fix, and the skills recruiters search for.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/naukri-profile-checker", {
    title: "Naukri Profile Checker: Score Your Naukri Profile Free",
    description: DESCRIPTION,
  });
}

export default function NaukriProfileCheckerPage() {
  return (
    <FreeToolPage
      path="/naukri-profile-checker"
      crumb="Naukri Profile Checker"
      title="Will recruiters find your Naukri profile?"
      intro="Paste your Resume Headline, Profile Summary and Key Skills from Naukri. Get a score out of 100, what to fix first, and which skills recruiters search for in your role. We never log in to Naukri."
      appName="ApplyAlter Naukri Profile Checker"
      appDescription={DESCRIPTION}
      tool={<ProfileChecker initialPlatform="naukri" path="/naukri-profile-checker" />}
      checks={{
        title: "What the Naukri profile checker looks at",
        items: [
          { name: "Resume Headline", detail: "The job title recruiters search for, near the start, with 2–4 key skills. 50 to 250 characters, one clear line." },
          { name: "No job-hunt phrases", detail: "\"Looking for a job\" or \"Seeking opportunities\" wastes the line recruiters skim first. Say what you offer." },
          { name: "Profile Summary opening", detail: "The first line says your role, years of experience and main skills." },
          { name: "Profile Summary length", detail: "250 to 1,000 characters: enough for your role, skills and best results, short enough to read." },
          { name: "Results and skills in the summary", detail: "2–3 results with numbers, and at least 4 tools or skills named, because recruiter search reads this text too." },
          { name: "Key Skills", detail: "At least 8 Key Skills, most important first, plus the skills recent job posts in India ask for in your role." },
        ],
      }}
      article={{
        selfCheck: {
          title: "A 10-point Naukri profile checklist",
          intro: "Recruiters on Naukri search by title, skills, city and experience, then open the profiles whose snippet fits.",
          items: [
            "Resume Headline starts with the exact role you want (\"Java Developer\", not \"IT Professional\").",
            "Headline names 2–4 key skills and, if you can, one result.",
            "Key Skills has 8 or more skills, the ones the job posts for your role ask for most first.",
            "Profile Summary opens with your role, years of experience and main skills.",
            "Profile Summary shows 2–3 results with numbers.",
            "Current designation and company match your resume exactly.",
            "Preferred locations include every city you'd really move to.",
            "Notice period and current / expected CTC are filled in honestly.",
            "Your latest resume is uploaded as a text PDF, not a scan.",
            "You update the profile regularly while job hunting: recruiters see the last-updated date.",
          ],
        },
        sections: [
          {
            title: "How recruiters search Naukri",
            paras: [
              "Recruiters use Naukri's resume search: they type a job title and skills, then filter by city, experience, notice period and salary. Profiles whose headline and Key Skills match the words they typed come first; the rest are never seen.",
              "In the results list they see only a snippet: your headline, current role, experience, city and when the profile was last updated. That snippet decides whether they open your profile. So the headline and Key Skills do most of the work, and the Profile Summary decides whether they call.",
            ],
          },
          {
            title: "Write a Naukri resume headline that gets clicks",
            pairs: [
              { bad: "Looking for a job in IT sector", good: "Java Developer | Spring Boot, Microservices, MySQL | 3 years in fintech" },
              { bad: "B.Com graduate seeking opportunity", good: "Accounts Executive | Tally, GST filing, reconciliations | 2 years, Pune" },
              { bad: "Fresher", good: "Fresher Data Analyst | SQL, Excel, Power BI | 3 dashboard projects" },
            ],
          },
          {
            title: "Key Skills: what to add and in what order",
            paras: [
              "Add the skills you really use, the most-searched ones for your role first. Pick a role in the checker to see which skills recent job posts in India ask for most, and which of them your profile never mentions.",
              "Use the spelling job posts use (\"Power BI\", \"Node.js\", \"GST\"), and remove skills you can't talk about in an interview: recruiters on Naukri often call and ask about the first few.",
            ],
          },
          {
            title: "Naukri vs LinkedIn: should they say the same thing?",
            paras: [
              "The facts should match, the wording can differ. Naukri is a search database: lead with title, skills, notice period and CTC. LinkedIn is read more like a profile: your About can tell a short story. Use the LinkedIn checker for your LinkedIn profile.",
            ],
          },
          {
            title: "What this checker does not do",
            paras: [
              "It reads only the text you paste. It never logs in to Naukri, can't see your CTC, notice period or resume file, and doesn't change anything on your profile. To check your live profile page, use the profile optimizer in the ApplyAlter Chrome extension.",
            ],
          },
        ],
      }}
      guide={{
        stepsTitle: "How to check your Naukri profile",
        steps: [
          { title: "Copy from your Naukri profile", detail: "Paste your Resume Headline, Profile Summary and Key Skills. Naukri is already selected. We never log in to Naukri." },
          { title: "Get your profile score", detail: "A score out of 100, how many checks you pass and, with a role picked, how many of its top skills you show." },
          { title: "Fix what fails", detail: "Sign up free to see each failed check with its fix and the missing skills one by one." },
        ],
        faqs: [
          {
            q: "How do I check my Naukri profile score?",
            a: "Copy your Resume Headline, Profile Summary and Key Skills from Naukri and paste them here. You get a score out of 100 and what to fix, based on how recruiters search and skim Naukri profiles.",
          },
          {
            q: "Is this Naukri's own profile score?",
            a: "No. ApplyAlter is not part of Naukri. This score comes from our own checks on the text you paste: what recruiters search for and what they see in the results list.",
          },
          {
            q: "What is a good Naukri resume headline?",
            a: "Your role, 2–4 key skills and one result or focus area, in one line of 50–250 characters. For example: \"Data Analyst | SQL, Power BI, Python | Retail sales analytics\".",
          },
          {
            q: "How many key skills should I add on Naukri?",
            a: "At least 8, most important first. Include the skills job posts for your role ask for most, but only ones you have used.",
          },
          {
            q: "How long should the Naukri profile summary be?",
            a: "250 to 1,000 characters: your role and years first, then main skills and 2–3 results with numbers.",
          },
          {
            q: "Does updating my Naukri profile help?",
            a: "Recruiters see when a profile was last updated, and recently updated profiles look active. Update it when something real changes, such as a new skill, project or result.",
          },
          {
            q: "Is it free? Do you save my profile?",
            a: "Yes, it's free; the full list of fixes needs a free account (no card, no Sparks). What you paste is checked and not saved, and we never log in to your Naukri account.",
          },
        ],
        relatedLinks: [
          { label: "LinkedIn Profile Checker", href: "/linkedin-profile-checker", note: "Check your LinkedIn profile" },
          { label: "Naukri & LinkedIn Profile Optimizer", href: "/profile-optimizer", note: "Check your live profile with the extension" },
          { label: "ATS Resume Checker", href: "/ats-resume-checker", note: "Check the resume you upload" },
        ],
      }}
    />
  );
}
