import type { Metadata } from "next";
import { FreeToolPage } from "@/components/FreeToolPage";
import { KeywordChecker } from "@/components/KeywordChecker";
import { buildRouteMetadata } from "@/lib/seo";

/* Claims about the checker match backend/agent/routes_tools.py `keyword_report()` and skills.py: match % = the
   post's recognised skills found in the resume; missing ones sorted by mentions; years read from the post. */

const DESCRIPTION =
  "Paste a job description and your resume: see your keyword match %, the skills the job asks for that your resume is missing, and the experience it wants. Free.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-keyword-checker", {
    title: "Resume Keyword Checker: Match Resume to a Job (Free)",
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
      article={{
        selfCheck: {
          title: "10 steps to match your resume to a job description",
          intro: "Do this for every job you really want. It takes about ten minutes once your base resume is ready.",
          items: [
            "Paste the full job post, including responsibilities and requirements, not just the title.",
            "Note the skills the post mentions more than once: those are what the recruiter searches for.",
            "Use the job's exact spelling: if it says \"Power BI\", don't write only \"BI tools\".",
            "Put the job title from the post in your summary, if it's honestly your role.",
            "Add missing skills only if you have used them, and show where in a work or project line.",
            "Move the most-asked skills to the start of your Skills section.",
            "Mirror key phrases from the duties (\"REST APIs\", \"stakeholder reporting\") in your bullet points.",
            "Check the years asked for against your own; if you're a little short, lead with results.",
            "Trim skills the job doesn't need, so the important ones stand out.",
            "Run the check again. A 60–80% match with the core skills present is a good target.",
          ],
        },
        sections: [
          {
            title: "What are resume keywords?",
            paras: [
              "Resume keywords are the words a recruiter or an applicant tracking system (ATS) looks for when deciding if you fit a job: tools (Python, Tally, SAP), skills (financial modelling, B2B sales), job titles (Data Analyst) and sometimes certifications.",
              "On Naukri, LinkedIn and company ATS software, recruiters search the resumes they receive with exactly these words. If \"Node.js\" is in the job post but your resume only says \"backend development\", a search for Node.js skips you, even if you've used it for years.",
            ],
          },
          {
            title: "How to find the keywords in a job description",
            list: [
              "Look at the requirements list first: \"Must have\" and \"Required\" items count most.",
              "Count repeats. A skill named three times in a post matters more than one named once. The checker sorts missing skills this way for you.",
              "Read the duties too. \"You will build dashboards in Power BI\" tells you Power BI is a core skill even if it isn't in the list.",
              "Note the years of experience and the level (fresher, mid, senior) the post asks for.",
              "Compare two or three similar posts. Skills that appear in all of them are worth learning if you don't have them yet.",
            ],
          },
          {
            title: "Where to put keywords in your resume",
            paras: [
              "A keyword counts most when it appears where you used it, not only in a list. Put it in three places: your summary (the role and two or three core skills), your Skills section (most important first) and the bullet points that prove it.",
            ],
            pairs: [
              { bad: "Skills: Python, SQL, Power BI, Excel (list only)", good: "Built 12 Power BI dashboards on SQL data used weekly by the sales team" },
              { bad: "Worked on backend development", good: "Built REST APIs in Node.js and MongoDB serving 50,000 users a month" },
              { bad: "Handled accounts", good: "Managed GST filing and reconciliations in Tally for 30+ clients" },
            ],
          },
          {
            title: "Keyword stuffing: why 100% is not the goal",
            paras: [
              "Pasting the whole job post into your resume, or listing every tool you've heard of, may raise a match score but fails the moment a person reads it. Recruiters ask about every skill on your resume in interviews, and a list of 40 tools with no proof looks less credible than 12 with results.",
              "Aim to show most of the skills the post mentions more than once, each backed by a line that says what you did with it.",
            ],
          },
          {
            title: "What this free checker does not do",
            paras: [
              "It recognises over 130 common skills and tools; rare or very new ones aren't counted yet, so read the post yourself too. It doesn't judge layout or whether an ATS can read your file: use the free ATS resume checker for that. Your resume and the job post are read, checked and not saved on our servers.",
            ],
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
            q: "How is the keyword match % calculated?",
            a: "We find the recognised skills and tools in the job post, then check which of them appear in your resume. The match % is the share found. Missing skills are sorted by how often the post mentions them.",
          },
          {
            q: "What is a good keyword match for a resume?",
            a: "Aim to show most of the skills the post mentions more than once. A match around 60–80% with the core skills present is usually enough for a recruiter or ATS search to find you; 100% often means keyword stuffing.",
          },
          {
            q: "Should I add every missing keyword?",
            a: "Only the ones you have really used. Put them in your skills list and in a project or work line that shows how you used them. Interviews test what's on your resume.",
          },
          {
            q: "Does it understand different spellings?",
            a: "Yes. Common variants count as one skill, for example ReactJS, React.js and React, or Node and Node.js.",
          },
          {
            q: "Does it work with Naukri and LinkedIn job posts?",
            a: "Yes. Copy the full text of any job post, from Naukri, LinkedIn, Indeed or a company's careers page, and paste it in.",
          },
          {
            q: "Do I need a different resume for every job?",
            a: "Not a new one, but a tuned one. Keep one base resume and adjust the summary, the order of skills and a few bullet points for each job you really want.",
          },
          {
            q: "Is it only for tech jobs?",
            a: "It works best for tech, data and design roles, where posts name tools and frameworks. For other roles fewer skills are recognised today, so also read the post's requirements yourself.",
          },
          {
            q: "Is the keyword checker free?",
            a: "Yes. The match % is free without an account; the full list of missing and matching skills needs a free account. No card and no Sparks are used.",
          },
          {
            q: "Do you save my resume or the job description?",
            a: "No. They're read, checked and dropped. While you sign up, the text stays only in your own browser so the check can run when you're back, and it's removed once you see the result.",
          },
          {
            q: "How is this different from the ATS checker?",
            a: "The ATS checker looks at whether software can read your resume at all. The keyword checker looks at whether it fits one specific job. Use the ATS checker once, and the keyword checker for every job you want.",
          },
          {
            q: "Can ApplyAlter tailor my resume for the job?",
            a: "Yes. In the Chrome extension or on the web, ApplyAlter rewrites your resume for a job using only facts already in it, and you can edit every line before downloading the PDF.",
          },
        ],
        relatedLinks: [
          { label: "ATS Resume Checker", href: "/ats-resume-checker", note: "Can ATS software read your resume?" },
          { label: "Free Resume Score", href: "/resume-score", note: "Compare with many recent job posts" },
          { label: "AI-Powered Resume Tailoring", href: "/ai-resume-tailoring", note: "A tailored resume for each job" },
        ],
      }}
    />
  );
}
