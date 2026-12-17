import type { Metadata } from "next";
import { FreeToolPage } from "@/components/FreeToolPage";
import { LengthChecker } from "@/components/LengthChecker";
import { buildRouteMetadata } from "@/lib/seo";

/* Claims match backend/agent/length_check.py: bands fresher (<1.5 y) 300–550 words / 1 page, mid (<5 y) 400–700 /
   1 page, senior 600–900 / 2 pages; summary over 80 words, bullets over 30, paragraphs over 60 are flagged. */

const DESCRIPTION =
  "Free resume length checker: words, pages and words per section, checked against the right length for your experience. 1 page or 2? Find out in seconds.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-length-checker", {
    title: "Resume Length Checker: 1 Page or 2? (Free, India)",
    description: DESCRIPTION,
  });
}

export default function ResumeLengthCheckerPage() {
  return (
    <FreeToolPage
      path="/resume-length-checker"
      crumb="Resume Length Checker"
      title="Is your resume the right length?"
      intro="Enter your years of experience and upload your resume. See your word and page count against the right length for your level, and where to cut or add."
      appName="ApplyAlter Resume Length Checker"
      appDescription={DESCRIPTION}
      tool={<LengthChecker />}
      checks={{
        title: "The right resume length for your experience",
        items: [
          { name: "Fresher (under 1.5 years)", detail: "300 to 550 words on one page. Projects, internships and education carry it." },
          { name: "1.5 to 5 years", detail: "400 to 700 words on one page. Your recent roles get the most space." },
          { name: "5+ years", detail: "600 to 900 words, up to two pages. Older roles shrink to one or two lines." },
          { name: "Words per section", detail: "See how many words sit in your summary, experience, projects, skills and education, so you know where to cut or add." },
          { name: "Summary length", detail: "A summary over 80 words gets skipped. Two or three lines: role, years, top skills, one result." },
          { name: "Long bullets and paragraphs", detail: "Bullets over 30 words and paragraphs over 60 words are flagged: they are too long to skim." },
        ],
      }}
      article={{
        selfCheck: {
          title: "10 ways to fit your resume on one page",
          intro: "Cut in this order. The first ones save the most space without losing anything a recruiter reads.",
          items: [
            "Cut the objective statement; a 2–3 line summary does the same job better.",
            "Remove \"References available on request\", hobbies and a declaration paragraph.",
            "Drop personal details recruiters don't need: date of birth, father's name, marital status, full address.",
            "Shrink roles older than 7–10 years to the title, company, dates and one line.",
            "Keep 3–5 bullets for recent roles and 1–2 for older ones.",
            "Cut duties without a result (\"Attended daily stand-ups\").",
            "Merge your skills into one grouped list instead of rating bars or long paragraphs.",
            "Keep only your highest education plus one line for school if you are a fresher.",
            "Shorten bullets over 30 words to one idea each.",
            "Use 0.5–0.75 inch margins and a 10–11 pt font. Don't shrink below that to cram more in.",
          ],
        },
        sections: [
          {
            title: "1 page or 2 pages: what recruiters in India prefer",
            paras: [
              "Recruiters skim a resume in seconds and read the top half first. For most people under five years of experience, one page holds everything worth reading; a second page usually means padding, not more experience.",
              "With five or more years, two pages are fine if the second page earns its place: recent, relevant work with results. Three pages are almost never needed outside academic CVs.",
            ],
          },
          {
            title: "Why word count matters more than page count",
            paras: [
              "Page count depends on font, margins and template, so two resumes with the same content can be one page or two. Word count doesn't change. That's why the checker looks at both: the words tell you how much you've written, the PDF's page count tells you how it's laid out.",
              "As a rule of thumb, a one-column A4 resume holds about 450 words on a page. If you're well under the range for your level, add detail and results; if you're over, cut.",
            ],
          },
          {
            title: "Too short? What to add",
            list: [
              "A result for every recent bullet: users, %, ₹, time saved or team size.",
              "Projects with the tools you used and what they achieved, especially for freshers.",
              "Internships, freelance work, open-source contributions or college roles with responsibility.",
              "Certifications relevant to the jobs you want.",
              "A 2–3 line summary if you don't have one.",
            ],
          },
          {
            title: "Before and after: the same point, shorter",
            pairs: [
              {
                bad: "I was responsible for handling the complete testing of the mobile application along with my team members and ensured all bugs were fixed before every release",
                good: "Tested 40+ Android releases with the QA team, cutting crash reports by 30%",
              },
              {
                bad: "A highly motivated and passionate professional seeking a challenging position in a reputed organisation where I can utilise my skills",
                good: "Data Analyst with 2 years in retail: SQL, Power BI, Python; built dashboards used by 300 sales staff",
              },
            ],
          },
          {
            title: "What this checker does not do",
            paras: [
              "It counts words and, for a PDF, pages; it doesn't judge design or content quality. To check how each bullet is written, use the bullet point checker; to check whether software can read the file, use the ATS checker. Your resume is read, checked and not saved on our servers.",
            ],
          },
        ],
      }}
      guide={{
        stepsTitle: "How to check your resume length",
        steps: [
          { title: "Enter your experience", detail: "Your total years of work experience; 0 if you are a fresher." },
          { title: "Upload your resume", detail: "A PDF (we count its pages), TXT or MD file up to 5 MB, or paste the text. Nothing is saved on our servers." },
          { title: "See the verdict, then the fixes", detail: "Too short, right or too long, free. Sign up free for words per section, long bullets and every fix." },
        ],
        faqs: [
          {
            q: "How long should my resume be?",
            a: "Freshers: 300–550 words on one page. 1.5 to 5 years: 400–700 words on one page. 5+ years: 600–900 words, up to two pages.",
          },
          {
            q: "Is a 2-page resume bad?",
            a: "Not with 5 or more years of experience, if the second page has recent, relevant work. Under 5 years, two pages usually means padding: cut to one.",
          },
          {
            q: "How many words fit on one resume page?",
            a: "About 450 words on a one-column A4 page with normal margins and a 10–11 pt font. Templates with large headers or two columns hold fewer.",
          },
          {
            q: "Should a fresher's resume be one page?",
            a: "Yes. One page with projects, internships, skills and education is what recruiters expect for entry-level roles.",
          },
          {
            q: "How long should the resume summary be?",
            a: "Two or three lines, under 80 words: your role, years of experience, top skills and one result.",
          },
          {
            q: "Does resume length affect ATS?",
            a: "An ATS doesn't reject a resume for length, but very short resumes miss keywords and very long ones bury them. Recruiters read the result, so length still matters.",
          },
          {
            q: "Why does my PDF show more pages than the estimate?",
            a: "The estimate assumes about 450 words a page. Large fonts, wide margins, photos and two-column templates push content onto more pages. The PDF count is what a recruiter sees.",
          },
          {
            q: "Is it free? Do you save my resume?",
            a: "Yes, it's free. The verdict is free with no signup; words per section and every fix need a free account (no card, no Sparks). Your resume is read, checked and not saved on our servers.",
          },
        ],
        relatedLinks: [
          { label: "Resume Bullet Point Checker", href: "/resume-bullet-checker", note: "Score and shorten each bullet" },
          { label: "ATS Resume Checker", href: "/ats-resume-checker", note: "Can ATS software read your resume?" },
          { label: "Free ATS Resume Builder", href: "/resume-builder", note: "One-page ATS-friendly templates" },
        ],
      }}
    />
  );
}
