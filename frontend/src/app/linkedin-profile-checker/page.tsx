import type { Metadata } from "next";
import { FreeToolPage } from "@/components/FreeToolPage";
import { ProfileChecker } from "@/components/ProfileChecker";
import { buildRouteMetadata } from "@/lib/seo";

/* Claims match backend/agent/profile_check.py `report()`: up to 14 weighted checks in 4 gates (found, clicked,
   shortlisted, trusted, from PROFILE-RULES.md); score = weighted share passed. Keep in step with that file. */

const DESCRIPTION =
  "Paste your LinkedIn or Naukri headline, About or Profile Summary and skills to get a profile score out of 100, what to fix, and the skills recent job posts in India for your role ask for. Free.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/linkedin-profile-checker", {
    title: "Free LinkedIn & Naukri Profile Checker: Score Out of 100",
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
      article={{
        selfCheck: {
          title: "A 10-point LinkedIn and Naukri profile checklist",
          intro: "Recruiters search, skim a snippet, then read. Fix the profile in that order.",
          items: [
            "Headline starts with the job title recruiters search for, within the first 40 characters.",
            "Headline names 2 to 4 of your main skills.",
            "Headline is at least 50 characters, and says what you offer, not \"looking for opportunities\".",
            "The first 2 to 3 lines of your About or Profile Summary say your role and what you work on.",
            "About shows 2 to 3 results with numbers: users, %, time saved, projects shipped.",
            "About names at least 4 tools or skills you use.",
            "At most one overused word like \"passionate\", \"hardworking\" or \"team player\".",
            "Skills list has at least 10 skills on LinkedIn, or 8 key skills on Naukri, strongest first.",
            "Your profile mentions most of the skills job posts for your target role ask for.",
            "LinkedIn: About ends with how to reach you. Naukri: keep the profile updated so it shows as recent.",
          ],
        },
        sections: [
          {
            title: "How recruiters actually find and read your profile",
            paras: [
              "A recruiter's process has four steps, and the score follows them. Found: they type a job title, skills and a city into LinkedIn Recruiter or Naukri's resume search. Clicked: in the results they see only your name, headline and current role. Shortlisted: they skim the first lines of your About. Trusted: they look for numbers and proof.",
              "Fixing a later step is wasted if an earlier one fails. A perfect About section doesn't help if your headline never matches a search, so the checks for being found carry the most weight.",
            ],
          },
          {
            title: "Write a headline that gets found and clicked",
            pairs: [
              { bad: "Looking for opportunities | Open to work", good: "Data Analyst | SQL, Power BI, Python | Retail and sales analytics" },
              { bad: "Student at XYZ College of Engineering", good: "Java Developer (Fresher) | Spring Boot, MySQL, REST APIs | 3 projects on GitHub" },
              { bad: "Passionate and hardworking professional", good: "Digital Marketing Executive | SEO, Google Ads, Meta Ads | Grew leads 2x for a D2C brand" },
            ],
          },
          {
            title: "LinkedIn vs Naukri: what's different",
            list: [
              "LinkedIn headline: up to 220 characters. Naukri resume headline: one clear line, up to about 250.",
              "LinkedIn About: 500 to 2,600 characters works well. Naukri Profile Summary: shorter, about 250 to 1,000 characters.",
              "Skills: LinkedIn matches recruiter searches against your skills list, so list at least 10. On Naukri, list at least 8 Key Skills, most important first.",
              "On LinkedIn, use the Open to Work setting instead of writing it in your headline.",
              "On Naukri, recruiters see when the profile was last updated, so refresh it regularly while you're looking.",
            ],
          },
          {
            title: "Skills for your target role",
            paras: [
              "Pick a role in the checker to compare your profile with the skills recent job posts in India ask for most for that role, from the posts ApplyAlter collects for its job search. You pass this check when your profile mentions at least 60% of them. If there aren't enough recent posts for a role, we say so instead of guessing.",
            ],
          },
          {
            title: "What this checker does not do",
            paras: [
              "It reads only the text you paste: headline, About or Profile Summary and skills. It never logs in to LinkedIn or Naukri and doesn't see your photo, experience entries or recommendations. To check your live profile page, use the profile optimizer in the ApplyAlter Chrome extension.",
            ],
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
            q: "How is the profile score calculated?",
            a: "Up to 14 checks, grouped in the order recruiters work: found (title and skills match searches), clicked (headline), shortlisted (first lines of your About) and trusted (results with numbers). Checks for being found carry the most weight. The score is the weighted share you pass, out of 100.",
          },
          {
            q: "How long should a LinkedIn headline be?",
            a: "At least 50 characters, so it can hold your role and 2 to 4 skills. LinkedIn allows up to 220. Put the job title first: only the start shows in some search results.",
          },
          {
            q: "Should I write \"Open to work\" in my headline?",
            a: "No. It takes the space your role and skills need, and recruiters don't search for it. On LinkedIn, turn on the Open to Work setting instead.",
          },
          {
            q: "How many skills should I add?",
            a: "At least 10 on LinkedIn and at least 8 Key Skills on Naukri, your strongest and most-asked first. Also name your main tools in your About, because recruiters search that text too.",
          },
          {
            q: "Does it log in to my LinkedIn or Naukri account?",
            a: "Never. You copy and paste the text yourself, and it's checked and not saved on our servers.",
          },
          {
            q: "Is it free? Do you save my profile?",
            a: "Yes, it's free; the full list of fixes needs a free account (no card, no Sparks). What you paste is checked and not saved on our servers, and we never log in to your LinkedIn or Naukri account.",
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
