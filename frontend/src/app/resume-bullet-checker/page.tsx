import type { Metadata } from "next";
import { BulletChecker } from "@/components/BulletChecker";
import { FreeToolPage } from "@/components/FreeToolPage";
import { buildRouteMetadata } from "@/lib/seo";

/* Claims match backend/agent/bullet_check.py: 7 checks per bullet with weights start 20, result 25, length 15
   (8–30 words), person 10, active 10, buzz 5, believable 15; list score = average, minus 5 for 3+ same openers. */

const DESCRIPTION =
  "Free resume bullet point checker: a score for every bullet, with fixes for weak verbs, missing results, passive voice, buzzwords and numbers that look made up.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-bullet-checker", {
    title: "Resume Bullet Point Checker: Score Every Bullet (Free)",
    description: DESCRIPTION,
  });
}

export default function ResumeBulletCheckerPage() {
  return (
    <FreeToolPage
      path="/resume-bullet-checker"
      crumb="Resume Bullet Point Checker"
      title="Are your resume bullet points strong enough?"
      intro="Paste your bullet points. Each one gets a score out of 100 and exact fixes: the first word, the result, the length, and whether a recruiter will believe the numbers."
      appName="ApplyAlter Resume Bullet Point Checker"
      appDescription={DESCRIPTION}
      tool={<BulletChecker />}
      checks={{
        title: "The 7 checks on every bullet",
        items: [
          { name: "Strong first word (20)", detail: "Starts with an action verb like Built, Led, Reduced or Launched, not \"Responsible for\", \"Worked on\" or \"I\"." },
          { name: "A result with a number (25)", detail: "Users, %, ₹, time saved, team size or volume: what changed because of your work." },
          { name: "Believable numbers (15)", detail: "Over 100% with no starting point, or a bare \"100% success\", reads as made up. Give the base: \"from 2,000 to 15,000\"." },
          { name: "Readable length (15)", detail: "8 to 30 words: long enough to show the result, short enough to skim in a second." },
          { name: "No \"I / my / we\" (10)", detail: "Resume bullets drop the pronoun: \"Built X\", not \"I built X\"." },
          { name: "Active voice (10)", detail: "\"Cut costs by 20%\", not \"Costs were reduced\". Active voice shows who did the work." },
          { name: "No buzzwords (5)", detail: "\"Passionate\", \"hardworking\", \"team player\": words that take space and prove nothing." },
          { name: "Varied openers", detail: "Three or more bullets starting with the same word costs 5 points on the overall score." },
        ],
      }}
      article={{
        selfCheck: {
          title: "A 10-point check for every resume bullet",
          intro: "Read each bullet against this list. If it fails two or more, rewrite it.",
          items: [
            "It starts with a past-tense action verb (present tense for your current job).",
            "It says what you did, not what your duties were.",
            "It shows a result: a number, a before and after, or who used it.",
            "Every number is one you can explain in an interview.",
            "Big percentages have a starting point (from X to Y).",
            "It names the tool or skill you used, if the job asks for it.",
            "It fits on one or two lines.",
            "It has no \"I\", \"my\" or \"we\".",
            "It has no buzzwords like \"passionate\" or \"results-driven\".",
            "Your most impressive bullet comes first under each job.",
          ],
        },
        sections: [
          {
            title: "What makes a strong resume bullet point?",
            paras: [
              "A strong bullet answers three questions in one line: what did you do, how, and what changed. A simple formula is action verb + what you did + how or with what + the result. Recruiters skim a resume in seconds; a bullet that starts with an action and ends with a number is the one they stop on.",
            ],
            pairs: [
              { bad: "Responsible for testing the mobile app", good: "Tested 40+ Android releases with Appium, cutting crash reports by 30%" },
              { bad: "Worked on the website", good: "Rebuilt the product pages in Next.js, cutting load time from 4.1s to 1.6s" },
              { bad: "Handled customer complaints", good: "Resolved 60+ customer tickets a day with a 92% satisfaction score" },
              { bad: "Helped in recruitment", good: "Hired 25 engineers in 6 months, cutting time-to-hire from 45 to 30 days" },
            ],
          },
          {
            title: "Why \"believable\" matters as much as \"has a number\"",
            paras: [
              "Many resume checkers count any digit as a result, so \"increased revenue by 300% across 50 projects with 100% success\" scores well. A recruiter reads it differently: round, very large numbers with no starting point look made up, and they will ask about them in the interview.",
              "This checker counts a number as a result only when it reads as real. Give the base (\"grew sign-ups from 2,000 to 9,000\"), use an exact figure you can back up, or describe the scale (\"used by 6 regional sales teams\").",
            ],
          },
          {
            title: "Action verbs to start your bullets",
            list: [
              "Building: Built, Developed, Designed, Created, Launched, Shipped, Implemented.",
              "Improving: Reduced, Cut, Increased, Improved, Optimised, Automated, Simplified.",
              "Leading: Led, Managed, Mentored, Coordinated, Owned, Drove.",
              "Analysing: Analysed, Measured, Forecast, Identified, Researched, Tested.",
              "Selling and growing: Closed, Won, Grew, Negotiated, Expanded, Retained.",
            ],
          },
          {
            title: "No numbers? How to show a result anyway",
            list: [
              "Count something: tickets, releases, reports, clients, students, pages.",
              "Show scale: who used it (\"used by the finance team\", \"across 3 branches\").",
              "Show time: \"delivered 2 weeks early\", \"weekly reports now take 1 hour instead of 4\".",
              "Show quality: \"zero errors in audit\", \"adopted as the team standard\".",
              "Freshers: marks, project users, hackathon results, GitHub stars or accuracy of a model.",
            ],
          },
          {
            title: "What this checker does not do",
            paras: [
              "It reads each line as text: it doesn't know your job, check spelling or judge whether a skill matches a particular post. For that, use the resume keyword checker with the job description. What you paste is checked and not saved on our servers.",
            ],
          },
        ],
      }}
      guide={{
        stepsTitle: "How to check your resume bullet points",
        steps: [
          { title: "Paste your bullet points", detail: "Copy them from your resume, one per line. Headings and dates are skipped automatically. Up to 40 bullets." },
          { title: "See your score and your weakest bullet", detail: "An overall score out of 100, what's wrong in how many bullets, and your weakest bullet with its fixes. Free, no signup." },
          { title: "Fix every bullet", detail: "Sign up free to see the score and fixes for every bullet. No card, no Sparks. Your text stays in your browser while you do." },
        ],
        faqs: [
          {
            q: "How is each bullet scored?",
            a: "Seven checks add up to 100: a strong first word (20), a result with a number (25), believable numbers (15), 8 to 30 words (15), no \"I / my / we\" (10), active voice (10) and no buzzwords (5). The overall score is the average, minus 5 if three or more bullets start with the same word.",
          },
          {
            q: "What is a good bullet point score?",
            a: "Aim for 80 or more on every bullet. A bullet that starts with an action verb and ends with a believable result usually scores 90 to 100.",
          },
          {
            q: "How many bullet points should each job have?",
            a: "Three to five for recent or relevant jobs, one or two for older ones. Put the strongest first: recruiters often read only the first two.",
          },
          {
            q: "Should every bullet have a number?",
            a: "Aim for at least half. Where you have no number, show scale, time saved or who used your work. Never invent a figure: interviewers ask about them.",
          },
          {
            q: "Why did my bullet lose points for a big percentage?",
            a: "Percentages over 100% with no starting point, or a bare \"100% success\", look made up to recruiters. Add the base (\"from 2,000 to 15,000\") or use the exact number, and the check passes.",
          },
          {
            q: "Past or present tense?",
            a: "Past tense for previous jobs and finished work, present tense for what you still do in your current job. Keep one tense within a job.",
          },
          {
            q: "Is it free? Do you keep my text?",
            a: "Yes, it's free. The score and your weakest bullet are free with no signup; fixes for every bullet need a free account. What you paste is checked and not saved on our servers.",
          },
          {
            q: "Can ApplyAlter rewrite my bullets?",
            a: "Yes. When you tailor your resume for a job, ApplyAlter rewrites bullets using only facts already in your resume, and asks you for a number instead of inventing one.",
          },
        ],
        relatedLinks: [
          { label: "ATS Resume Checker", href: "/ats-resume-checker", note: "Check the whole resume" },
          { label: "Resume Keyword Checker", href: "/resume-keyword-checker", note: "Match your resume to one job" },
          { label: "AI-Powered Resume Tailoring", href: "/ai-resume-tailoring", note: "Honest rewrites for each job" },
        ],
      }}
    />
  );
}
