import type { Metadata } from "next";
import Link from "next/link";
import { GuideArticle, type GuideFaq, type GuideSection } from "@/components/GuideArticle";
import { buildRouteMetadata } from "@/lib/seo";

/* /linkedin-easy-apply-autofill: for "linkedin easy apply extension" / "linkedin autofill" searches. Quotes LinkedIn's
   own rules (User Agreement 8.2 and the Help page on prohibited software, both read 2026-12-20; links below) and
   explains the difference between a bot that runs through jobs and filling the one form the user opened. Describes
   only what the extension does today (panel.js: reads the open Easy Apply dialog, fills each new step from the
   profile and saved answers, never presses Submit, never sends invites or messages). No promise about what LinkedIn
   decides. */

const PATH = "/linkedin-easy-apply-autofill";
const TITLE = "LinkedIn Easy Apply Autofill: Apply Faster Without a Bot";
const DESCRIPTION =
  "Fill LinkedIn Easy Apply forms faster without a bot: what LinkedIn's rules say about automation, and how autofill works while you stay in control.";
const PUBLISHED = "2026-12-20";
const UPDATED = "2026-12-20";
const CHECKED = "20 December 2026";
const UA_URL = "https://www.linkedin.com/legal/user-agreement";
const HELP_URL = "https://www.linkedin.com/help/linkedin/answer/a1341387";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata(PATH, { title: TITLE, description: DESCRIPTION });
}

const SECTIONS: GuideSection[] = [
  {
    id: "slow",
    title: "Why Easy Apply still takes so long",
    body: (
      <>
        <p>
          Easy Apply is quick for the first job. By the twentieth, you’ve typed your phone number, notice period,
          expected salary and “years of experience with React” twenty times, across forms with three to six steps. Many
          jobs also ask questions of their own, and the resume you upload is the same for every role.
        </p>
        <p>
          So people look for an “Easy Apply extension”. What they find falls into two very different kinds of tool.
        </p>
      </>
    ),
  },
  {
    id: "rules",
    title: "What LinkedIn’s rules say",
    body: (
      <>
        <p>
          LinkedIn’s <a href={UA_URL} target="_blank" rel="noopener noreferrer">User Agreement</a> (section 8.2, “Don’ts”)
          says members agree not to “use bots or other unauthorized automated methods to access the Services”, including
          to “add or download contacts, send or redirect messages”.
        </p>
        <p>
          Its Help page on{" "}
          <a href={HELP_URL} target="_blank" rel="noopener noreferrer">
            prohibited software and extensions
          </a>{" "}
          adds that LinkedIn doesn’t permit “unauthorized third party software” or “AI agents that copy data, modify the
          appearance of, or automate activity on LinkedIn’s website”, and that members who use such tools “risk having
          their account restricted”.
        </p>
        <p className="text-sm text-muted">Quotes checked on LinkedIn’s own pages on {CHECKED}. Read them yourself: rules change.</p>
      </>
    ),
  },
  {
    id: "two-kinds",
    title: "Auto-apply bots vs. filling the form you opened",
    body: (
      <>
        <h3>Auto-apply bots</h3>
        <p>
          You give the tool a search and it works through the results on its own: opens each job, presses Easy Apply,
          fills every step with fixed answers and presses Submit, often hundreds of times a day. This is the kind of
          automated activity LinkedIn’s pages describe. It also sends the same resume to every job and guesses answers to
          questions it doesn’t know.
        </p>
        <h3>Filling the form you opened</h3>
        <p>
          You open one job you chose, start the application, and a tool types your saved details into that form so you
          don’t have to. You read each step, change anything that’s wrong, and press Next and Submit yourself. Nothing
          happens on jobs you didn’t open, and no messages or invites are sent for you.
        </p>
        <p>
          The second kind saves most of the time without handing your account to a bot. We can’t tell you how LinkedIn
          will judge any particular tool; we can tell you that ApplyAlter is built to work this second way.
        </p>
      </>
    ),
  },
  {
    id: "how",
    title: "Easy Apply with ApplyAlter, step by step",
    body: (
      <>
        <ol>
          <li>
            <strong>Open a job on LinkedIn.</strong> Click the ApplyAlter icon: its box reads the job and shows how well it fits
            your resume: must-have skills, experience range, what you’re missing.
          </li>
          <li>
            <strong>Tailor the resume if the job is worth it.</strong> One click writes a version that leads with what
            this job asks for, in its words, without adding anything you haven’t done. Download it as a PDF.
          </li>
          <li>
            <strong>Start Easy Apply.</strong> The panel fills the fields of the open dialog from your profile and saved
            answers (contact details, experience, notice period, links). Questions it hasn’t seen before get a suggested
            answer for you to check.
          </li>
          <li>
            <strong>Check each step and press Next.</strong> When the next step appears, the panel fills its new fields.
            You change anything that’s wrong.
          </li>
          <li>
            <strong>You press Submit.</strong> ApplyAlter never does. The job is saved to your tracker so you know where
            you applied and when to follow up.
          </li>
        </ol>
      </>
    ),
  },
  {
    id: "answers",
    title: "Screening questions: what to never guess",
    body: (
      <>
        <ul>
          <li>
            <strong>Years with a skill.</strong> Count from real use at work or in projects. Recruiters ask about it in
            the first call.
          </li>
          <li>
            <strong>Notice period and joining date.</strong> Give the real one; “immediate” when it isn’t costs trust.
          </li>
          <li>
            <strong>Expected CTC.</strong> Use a range you’ve thought about for this role and city.
          </li>
          <li>
            <strong>Work authorisation and relocation.</strong> A wrong yes or no can end an application that would have
            worked.
          </li>
        </ul>
        <p>Save these once, read them on every form, and update them when they change.</p>
      </>
    ),
  },
  {
    id: "search",
    title: "Find better jobs to Easy Apply to",
    body: (
      <>
        <p>
          The fastest application is the one you skip. Sort LinkedIn’s search by most recent, look at the fit before you
          open a job, and apply to the few that match your experience. In the ApplyAlter extension, LinkedIn search
          results get a match badge and a “New” or “Seen” mark, so you don’t reread jobs you’ve already looked at.
        </p>
        <p>
          Not getting replies even to good fits? Start with the{" "}
          <Link href="/why-no-interview-calls">8 common reasons applications get no reply</Link> and the free{" "}
          <Link href="/linkedin-profile-checker">LinkedIn profile checker</Link>.
        </p>
      </>
    ),
  },
];

const FAQS: GuideFaq[] = [
  {
    q: "Is there an extension that autofills LinkedIn Easy Apply?",
    a: "Yes. Some are auto-apply bots that work through jobs and press Submit on their own; others fill the form you opened and leave the decisions to you. ApplyAlter's Chrome extension is the second kind: it fills the open Easy Apply steps from your saved details and never presses Submit.",
  },
  {
    q: "Can LinkedIn ban me for using an auto-apply bot?",
    a: "LinkedIn's User Agreement and its Help page on prohibited software say it doesn't permit bots or third-party software that automate activity on its website, and that members using them risk having their account restricted. Read those pages before using any automation.",
  },
  {
    q: "Does ApplyAlter send connection requests or messages on LinkedIn?",
    a: "No. It can find people at the company and draft a short note, which you copy and send yourself from their profile.",
  },
  {
    q: "Does it work on Naukri, Indeed and company career sites too?",
    a: "Yes. The same panel scores jobs and fills application forms on Indeed, company career sites and common hiring systems such as Workday, and helps with Naukri, which applies with the resume on your Naukri profile.",
  },
  {
    q: "Is ApplyAlter free?",
    a: "You can start free. Filling forms from your saved details, the tracker and the free checkers cost nothing; AI-powered actions (fit scores, tailored resumes, written answers) use sparks, and new accounts get free sparks to try them.",
  },
];

export default function LinkedInEasyApplyAutofillPage() {
  return (
    <GuideArticle
      path={PATH}
      crumb="LinkedIn Easy Apply autofill"
      eyebrow="Job search guide · LinkedIn"
      title={TITLE}
      h1="LinkedIn Easy Apply autofill, without a bot"
      description={DESCRIPTION}
      published={PUBLISHED}
      updated={UPDATED}
      shortAnswer={
        <p>
          You can fill LinkedIn Easy Apply forms much faster without letting a bot apply for you. LinkedIn’s own rules
          don’t permit bots or software that automate activity on its site, and auto-apply bots send the same resume with
          guessed answers. Instead, use a tool that fills the one form you opened from your saved details, check each step,
          and press Submit yourself. ApplyAlter’s AI-powered Chrome extension works that way, and tailors your resume for
          the job first.
        </p>
      }
      sections={SECTIONS}
      fits={
        <>
          <p>In ApplyAlter’s Chrome extension, beside every LinkedIn job:</p>
          <ul>
            <li>A fit score against your resume, before you apply.</li>
            <li>An honest tailored resume and cover letter for the job.</li>
            <li>Easy Apply steps filled from your saved details; you check them and press Submit.</li>
            <li>Recruiters at the company with a note to copy, and a tracker with follow-ups.</li>
          </ul>
        </>
      }
      faqs={FAQS}
      related={[
        { href: "/naukri-auto-apply", label: "Naukri auto apply: a safer, faster way" },
        { href: "/linkedin-profile-checker", label: "Free LinkedIn profile checker" },
        { href: "/ai-resume-tailoring", label: "Tailoring your resume for every application, honestly" },
        { href: "/recruiter-outreach", label: "Reaching recruiters without spamming" },
        { href: "/chrome-extension", label: "The ApplyAlter Chrome extension" },
      ]}
    />
  );
}
