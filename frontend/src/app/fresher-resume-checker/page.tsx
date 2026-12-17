import type { Metadata } from "next";
import { FreeToolPage } from "@/components/FreeToolPage";
import { PublicScore } from "@/components/PublicScore";
import { buildRouteMetadata } from "@/lib/seo";

/* Fresher landing page for the resume score (agent/market.py evaluate(), years = 0 → band "fresher"): fresher level
   signals are projects, internship or real-world work, a GitHub or portfolio link, hackathons / open source /
   certifications, and results in projects. Keep in step with market.LEVEL_SIGNALS. */

const DESCRIPTION =
  "Free resume checker for freshers in India: a score out of 100 against real entry-level job posts, the skills to show, and the fresher signals recruiters look for.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/fresher-resume-checker", {
    title: "Fresher Resume Checker: Free Score for Freshers (India)",
    description: DESCRIPTION,
  });
}

export default function FresherResumeCheckerPage() {
  return (
    <FreeToolPage
      path="/fresher-resume-checker"
      crumb="Fresher Resume Checker"
      title="Is your fresher resume ready for your first job?"
      intro="Enter the role you want and upload your resume. We compare it with what recent entry-level job posts in India ask for and check the signals recruiters look for in a fresher. Free."
      appName="ApplyAlter Fresher Resume Checker"
      appDescription={DESCRIPTION}
      tool={<PublicScore initialYears="0" path="/fresher-resume-checker" />}
      checks={{
        title: "What recruiters look for in a fresher resume",
        items: [
          { name: "A Projects section", detail: "Your best 2–3 projects, college or personal, with the tools you used. For freshers this is the experience section." },
          { name: "Internship or real-world work", detail: "Internships, freelance work, college roles with responsibility or a part-time job." },
          { name: "GitHub or portfolio link", detail: "For tech and design roles, a link where recruiters can see your work." },
          { name: "Hackathons, open source or certifications", detail: "Proof you go beyond the syllabus: competitions, contributions or relevant certificates." },
          { name: "Results in your projects", detail: "Numbers that make a project real: users, accuracy, speed, marks or ranking." },
          { name: "Skills entry-level posts ask for", detail: "The skills recent fresher-friendly job posts for your role mention most, and which of them your resume shows." },
        ],
      }}
      article={{
        selfCheck: {
          title: "A 10-point fresher resume checklist",
          intro: "Go through this before every application season. One page is enough.",
          items: [
            "One page, one column, a plain text PDF.",
            "Name, phone (+91), email, city and LinkedIn at the top. GitHub or portfolio for tech and design.",
            "A 2–3 line summary naming the role you want and your top skills, not a generic objective.",
            "Projects above Education if they are your strongest proof.",
            "Each project: what you built, the tools, and one result with a number.",
            "Internships with what you did and what changed, not just the company name.",
            "Skills grouped (languages, tools, frameworks) and matching the job posts you target.",
            "Education with degree, college, year and CGPA or percentage if it helps.",
            "Certifications and hackathons that relate to the role.",
            "No photo, date of birth, father's name or declaration paragraph.",
          ],
        },
        sections: [
          {
            title: "What a fresher resume needs, and what it doesn't",
            paras: [
              "With no full-time job yet, recruiters judge a fresher on proof they can do the work: projects, internships, skills that match the post, and links where they can see the work. Long objectives, hobbies and a list of every subject you studied take space without proving anything.",
              "This checker scores freshers on fresher signals, not on things only experienced people have. A fresher isn't marked down for missing leadership or architecture; they are for missing projects or proof.",
            ],
          },
          {
            title: "Write project points like work experience",
            pairs: [
              { bad: "Made a college project on face recognition", good: "Built a face-recognition attendance system in Python and OpenCV, 94% accuracy on 200 students" },
              { bad: "Did an e-commerce website project", good: "Built a MERN e-commerce site with cart and Razorpay test payments; deployed on Vercel" },
              { bad: "Internship at XYZ Pvt Ltd", good: "Automated a weekly Excel report with Python during a 2-month internship, saving the team 3 hours a week" },
            ],
          },
          {
            title: "Fresher resume format for India",
            list: [
              "Header: name, phone, email, city, LinkedIn, GitHub or portfolio.",
              "Summary: 2–3 lines for the role you want.",
              "Skills: grouped and matched to the job posts.",
              "Projects: 2–3, each with tools and a result.",
              "Internships and experience, if any.",
              "Education: degree, college, year, CGPA; Class 12 only if it is strong or asked for.",
              "Certifications, hackathons and achievements.",
            ],
          },
          {
            title: "No internship? What to show instead",
            list: [
              "A personal or college project built end to end, with a live link or GitHub repo.",
              "Freelance or volunteer work for a small business, NGO or college club.",
              "Open-source contributions, even small fixes.",
              "Hackathons, coding contests or case competitions, with your result.",
              "A certification that matches the role, with a project that uses it.",
            ],
          },
          {
            title: "What this checker does not do",
            paras: [
              "It compares your resume with recent job posts for one role at a time and checks fresher signals; it doesn't judge design or check spelling. If too few recent posts match the role you typed, it says so: try a broader title like \"Software Engineer\" or \"Data Analyst\". Your resume is read, scored and not saved on our servers.",
            ],
          },
        ],
      }}
      guide={{
        stepsTitle: "How to check your fresher resume",
        steps: [
          { title: "Enter the role you want", detail: "For example Java Developer or Data Analyst. Experience is already set to 0 years; change it if you have more." },
          { title: "Upload your resume", detail: "A PDF, TXT or MD file up to 5 MB, or paste the text. Nothing is saved on our servers." },
          { title: "Get your score and fixes", detail: "A score out of 100 right away. Sign up free for the skills in demand, the fresher signals you miss and every fix." },
        ],
        faqs: [
          {
            q: "How is a fresher resume scored?",
            a: "The same five parts as the resume score: skills in demand for your role (35), level fit (25), impact (15), ATS readability (10) and profile basics (15). With under 1.5 years, level fit looks for fresher signals: projects, internships, a GitHub or portfolio link, hackathons or certifications, and results in projects.",
          },
          {
            q: "Should a fresher resume be one page?",
            a: "Yes. One page holds everything a recruiter needs from a fresher. Check it with the free resume length checker.",
          },
          {
            q: "What should a fresher write instead of work experience?",
            a: "Projects and internships, written like work: what you built, the tools you used and one result with a number.",
          },
          {
            q: "Should I write a career objective?",
            a: "Replace it with a 2–3 line summary that names the role you want and your top skills. Generic objectives (\"seeking a challenging position\") are skipped by recruiters.",
          },
          {
            q: "Should I add CGPA and Class 10/12 marks?",
            a: "Add your degree CGPA or percentage if it helps or the job asks for a cut-off. Class 10 and 12 marks are optional; add them if they are strong or the employer asks.",
          },
          {
            q: "Is it free? Do you save my resume?",
            a: "Yes. The score is free with no signup; the full breakdown and every fix need a free account (no card, no Sparks). Your resume is read, scored and not saved on our servers.",
          },
        ],
        relatedLinks: [
          { label: "Resume Length Checker", href: "/resume-length-checker", note: "Keep it to one page" },
          { label: "Resume Bullet Point Checker", href: "/resume-bullet-checker", note: "Make project points strong" },
          { label: "Free ATS Resume Builder", href: "/resume-builder", note: "One-page fresher templates" },
        ],
      }}
    />
  );
}
