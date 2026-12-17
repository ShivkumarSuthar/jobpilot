import type { Metadata } from "next";
import { AtsChecker } from "@/components/AtsChecker";
import { FreeToolPage } from "@/components/FreeToolPage";
import { buildRouteMetadata } from "@/lib/seo";

/* Every claim about the checker matches backend/agent/resume_check.py `checks()`: 9 pass/fail checks, score = share
   passed. Keep both in step when a check changes. */

const DESCRIPTION =
  "Free ATS resume checker for India: see if applicant tracking systems can read your resume. 9 checks, a score out of 100 and a fix for each. No card.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/ats-resume-checker", {
    title: "Free ATS Resume Checker for India: Score Out of 100",
    description: DESCRIPTION,
  });
}

export default function AtsResumeCheckerPage() {
  return (
    <FreeToolPage
      path="/ats-resume-checker"
      crumb="ATS Resume Checker"
      title="Will an ATS read your resume?"
      intro="Upload your resume and get an ATS score out of 100 from 9 checks: contact details, sections, results with numbers, wording and length. Free, in seconds."
      appName="ApplyAlter ATS Resume Checker"
      appDescription={DESCRIPTION}
      tool={<AtsChecker />}
      checks={{
        title: "The 9 checks behind your ATS score",
        items: [
          { name: "1. Email address", detail: "An email at the top. Without it, no recruiter can reply, however good the rest is." },
          { name: "2. Phone number", detail: "A number recruiters can call, written with +91. Indian recruiters still call first." },
          { name: "3. LinkedIn link", detail: "Your linkedin.com/in/ URL. Most recruiters open it before they call." },
          {
            name: "4. GitHub or portfolio",
            detail: "For tech and design roles: GitHub, GitLab, Behance, Dribbble or a portfolio link, so they can see your work.",
          },
          {
            name: "5. Standard sections",
            detail: "At least three plain headings such as Experience, Skills, Projects and Education. Creative headings can hide whole sections from an ATS.",
          },
          {
            name: "6. Results with numbers",
            detail: "At least 40% of your bullet points show a number: users, %, time saved, revenue or team size. Aim for half.",
          },
          { name: "7. Strong first words", detail: "At most one point starting with weak phrases like \"Responsible for\". Start with Built, Led, Reduced, Shipped." },
          {
            name: "8. Length",
            detail: "Between 300 and 900 words. About one page (400–700 words) under five years of experience, at most two after.",
          },
          { name: "9. No \"I / my / me\"", detail: "Used at most twice. Write \"Built X\", not \"I built X\"." },
        ],
      }}
      article={{
        selfCheck: {
          title: "A 10-point ATS self-check before you apply",
          intro: "Run the checker above, then go through this list once. It takes five minutes.",
          items: [
            "Your name, phone (+91), email and city are in the body of the page, not in the header or footer.",
            "One column. No tables, text boxes or skill bars for important details.",
            "Plain section headings: Summary, Experience, Projects, Skills, Education.",
            "Job titles, company names and dates (Jan 2023 – Present) on every role.",
            "The exact job title you want appears in your summary or latest role.",
            "The skills named in the job post appear in your Skills section and in your bullet points.",
            "At least half your points show a result with a number.",
            "A standard font (Arial, Calibri, Inter) and a text-based PDF, not a scanned image.",
            "File name like Asha-Rao-Frontend-Developer.pdf, not resume_final_v3.pdf.",
            "No photo, date of birth, religion or marital status unless the job asks for them.",
          ],
        },
        sections: [
          {
            title: "What is an ATS, and why does it matter in India?",
            paras: [
              "An applicant tracking system (ATS) is the software a company uses to collect applications, store resumes and let recruiters search them. Companies hiring in India use systems like Workday, Greenhouse, Lever, SuccessFactors, Zoho Recruit and Darwinbox, and job portals like Naukri and LinkedIn index your resume in a similar way.",
              "An ATS rarely \"rejects\" you by itself. The real problem is quieter: if the software can't read your resume properly, your phone number lands in the wrong field, your experience section disappears, or your skills never match the recruiter's search. A recruiter searching for \"React developer Bengaluru\" simply never sees you.",
            ],
          },
          {
            title: "Why resumes fail an ATS: the common problems",
            list: [
              "Two-column or table layouts that the parser reads in the wrong order.",
              "Contact details placed in the page header, which many parsers skip.",
              "Headings like \"My Journey\" or \"What I Bring\" instead of Experience and Skills.",
              "Skills shown as icons, logos or rating bars instead of words.",
              "A scanned or image-only PDF that has no text to read at all.",
              "Points that describe duties (\"Responsible for testing\") with no result, so nothing stands out even when it is read.",
            ],
          },
          {
            title: "Turn weak points into points that pass",
            paras: [
              "Checks 6 and 7 are where most resumes lose points. Use only facts that are true for you: if you don't know the exact number, use a careful estimate you can explain in an interview.",
            ],
            pairs: [
              { bad: "Responsible for testing the mobile app", good: "Tested 40+ releases of the Android app, cutting crash reports by 30%" },
              { bad: "Worked on the checkout page", good: "Built the React checkout used by 40,000 users a month" },
              { bad: "Handled customer queries", good: "Resolved 60+ customer queries a day with a 92% satisfaction score" },
              { bad: "I was part of the sales team", good: "Closed ₹18 lakh of new business in FY 2024-25, 120% of target" },
            ],
          },
          {
            title: "Freshers: how to pass with little experience",
            paras: [
              "With no full-time job yet, your Projects, Internships and Education sections do the work. Put Projects above Education if they are stronger, and give each project a result: users, accuracy, marks, or what you built and with which tools.",
              "Keep it to one page. A short, readable fresher resume of 350–500 words passes the length check and is easier for a recruiter to scan than a padded two-page one.",
            ],
          },
          {
            title: "Is my resume ATS friendly? How to test it yourself",
            list: [
              "Open your PDF and press Ctrl+A, then paste into a plain text editor. If text is missing or jumbled, an ATS sees the same mess.",
              "Upload it to the checker above and fix every failed check.",
              "Paste a real job post into the free keyword checker to see which of its skills your resume is missing.",
              "Upload it on Naukri or a company career page and look at what their form auto-fills. Wrong fields mean the parser struggled.",
            ],
          },
          {
            title: "What this free checker does not do",
            paras: [
              "It checks how your resume is written and laid out. It does not compare your resume with one specific job: use the resume keyword checker for that. It does not judge your design or fix spelling, and a high score is a guide, not a guarantee of a call. Your resume is read, checked and not saved on our servers.",
            ],
          },
        ],
      }}
      guide={{
        stepsTitle: "How to check your resume's ATS score",
        steps: [
          { title: "Upload your resume", detail: "A PDF, TXT or MD file up to 5 MB, or paste the text. Nothing is saved on our servers." },
          { title: "Get your ATS score", detail: "A score out of 100 from 9 checks, and how many you pass, right away and free." },
          {
            title: "Fix what fails",
            detail: "Sign up free to see each failed check with its fix and examples from your own resume. No card, no Sparks.",
          },
        ],
        faqs: [
          {
            q: "What is an ATS resume checker?",
            a: "An applicant tracking system (ATS) is the software companies use to collect and search resumes. An ATS checker tests whether that software can read yours: contact details, standard sections and clear, searchable text.",
          },
          {
            q: "How is the ATS score calculated?",
            a: "Your resume goes through 9 pass/fail checks: email, phone, LinkedIn, GitHub or portfolio, standard sections, results with numbers, strong first words, length and first-person words. The score is the share of checks you pass, out of 100. The same resume always gets the same score.",
          },
          {
            q: "What is a good ATS score?",
            a: "Aim to pass all 9 checks. Each failed one is a concrete fix, such as adding a phone number, renaming a section or adding numbers to your points. For non-tech roles, the GitHub or portfolio check matters less.",
          },
          {
            q: "Is this ATS checker really free?",
            a: "Yes. The score is free with no signup. The full list of fixes with examples from your resume needs a free account: no card and no Sparks.",
          },
          {
            q: "Do you keep my resume?",
            a: "No. Your resume is read, checked and not saved on our servers.",
          },
          {
            q: "Does it work for Naukri resumes?",
            a: "Yes. The same rules help on Naukri, LinkedIn and company career sites: plain headings, contact details in the body, the job's skills written as words, and results with numbers.",
          },
          {
            q: "Can an ATS read a PDF resume?",
            a: "Yes, if it is a text-based PDF made from Word, Google Docs or a resume builder. A scanned or image-only PDF has no text for the ATS to read. Test it by selecting all the text in your PDF and pasting it into a notepad.",
          },
          {
            q: "Should I use a two-column resume template?",
            a: "It's safer not to. Many parsers read two columns in the wrong order or skip one. A clean one-column layout reads correctly everywhere and still looks professional.",
          },
          {
            q: "Is a 2-page resume bad for ATS?",
            a: "No. The ATS doesn't count pages, but recruiters skim. Keep to one page under five years of experience and two pages at most after that. The checker passes anything between 300 and 900 words.",
          },
          {
            q: "Should I add a photo or date of birth?",
            a: "Usually not. They don't help an ATS, take space and can lead to bias. Add them only when a job post asks.",
          },
          {
            q: "How is this different from the free resume score and keyword checker?",
            a: "The ATS checker looks at how your resume is written and laid out. The keyword checker compares it with one job post. The resume score compares it with what recent job posts for your role ask for. Use all three.",
          },
          {
            q: "My score is high but I still get no calls. Why?",
            a: "Being readable is only the first step. The usual next reasons are missing the job's keywords, applying to old or fake posts, and a summary that doesn't name the role. Try the keyword checker on a job you want, and read why applications get no reply.",
          },
        ],
        relatedLinks: [
          { label: "Resume Keyword Checker", href: "/resume-keyword-checker", note: "Match your resume to one job" },
          { label: "Free Resume Score", href: "/resume-score", note: "Compare with recent job posts" },
          { label: "Free ATS Resume Builder", href: "/resume-builder", note: "Rebuild in an ATS-friendly template" },
        ],
      }}
    />
  );
}
