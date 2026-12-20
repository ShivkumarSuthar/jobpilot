import type { Metadata } from "next";
import Link from "next/link";
import { GuideArticle, type GuideFaq, type GuideSection } from "@/components/GuideArticle";
import { buildRouteMetadata } from "@/lib/seo";

/* /naukri-auto-apply: for people searching "naukri auto apply" / "naukri auto apply extension". Honest angle: what
   the bots do and what can go wrong, then a faster way that keeps the person in control (ApplyAlter never presses
   Apply or Submit for them). We could not read Naukri's terms ourselves (their site refuses automated reads), so this
   page states no Naukri rule or daily limit: it tells readers to check the terms. Only describe what the extension
   really does on Naukri today (panel.js: fit score, search-card badges, tailored PDF onto the Naukri profile,
   Naukri profile audit, 7-day search links). */

const PATH = "/naukri-auto-apply";
const TITLE = "Naukri Auto Apply: The Risks and a Safer, Faster Way";
const DESCRIPTION =
  "Thinking of a Naukri auto apply bot? What they really do, the risks, and a faster way that keeps you in control: daily matches, tailored resumes, autofill.";
const PUBLISHED = "2026-12-20";
const UPDATED = "2026-12-20";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata(PATH, { title: TITLE, description: DESCRIPTION });
}

const SECTIONS: GuideSection[] = [
  {
    id: "what",
    title: "What “Naukri auto apply” tools do",
    body: (
      <>
        <p>
          Search for “Naukri auto apply” and you’ll find Chrome extensions, scripts and paid services that promise to
          apply to hundreds of jobs while you sleep. Most work the same way: you log in to Naukri, give the tool a job
          title and a city, and it opens one listing after another and presses Apply with the resume on your profile.
          When a job asks screening questions (notice period, expected CTC, years with a skill), the tool fills them from
          a fixed list or guesses.
        </p>
        <p>
          That gets you a big number of applications fast. It doesn’t check whether each job fits you, and it sends the
          same resume to every one.
        </p>
      </>
    ),
  },
  {
    id: "risks",
    title: "What can go wrong",
    body: (
      <>
        <ul>
          <li>
            <strong>Poor-fit applications.</strong> A bot applies to every listing that matches a keyword, including roles
            that ask for far more (or less) experience than you have. Those are usually filtered out before anyone reads
            the resume.
          </li>
          <li>
            <strong>Wrong answers to screening questions.</strong> A guessed notice period or expected salary can rule
            you out of a job you’d have got, or set the wrong expectation with a recruiter who calls you.
          </li>
          <li>
            <strong>The same resume everywhere.</strong> Recruiters search and skim for the job’s own words. A resume
            that isn’t tailored is easy to pass over.
          </li>
          <li>
            <strong>Your account.</strong> Job sites write rules about automated tools in their terms of use. Read
            Naukri’s terms before you let any tool act on your account, and think twice before giving a third-party
            service your Naukri password.
          </li>
          <li>
            <strong>Applications you can’t remember.</strong> When a recruiter calls about a job a bot applied to,
            you may not know which company or role it was.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "more",
    title: "Why more applications rarely means more calls",
    body: (
      <>
        <p>
          If 100 applications get no reply, 500 of the same usually won’t either. The cause is nearly always one of a
          few things: the resume doesn’t use the job’s words, the jobs don’t fit your level, you apply late, or nobody
          at the company knows your name. Fix those and fewer applications start getting answers.
        </p>
        <p>
          We wrote a full checklist of the 8 common reasons and how to spot yours:{" "}
          <Link href="/why-no-interview-calls">why you’re not getting interview calls</Link>.
        </p>
      </>
    ),
  },
  {
    id: "faster",
    title: "The faster way that keeps you in control",
    body: (
      <>
        <p>
          The slow part of applying on Naukri isn’t pressing Apply. It’s finding the jobs that fit, reading each one,
          changing your resume for it and filling the same details again on company sites. That is the part worth
          speeding up, while you still decide and press Apply yourself:
        </p>
        <ol>
          <li>
            <strong>Search only fresh jobs.</strong> Open Naukri’s search for your role and city with jobs from the last
            7 days. Recent posts are still being shortlisted.
          </li>
          <li>
            <strong>See the fit before you open a job.</strong> Score each job against your resume: must-have skills,
            experience range, what you’re missing. Skip the poor fits instead of applying to them.
          </li>
          <li>
            <strong>Tailor the resume for the jobs you keep.</strong> Lead with the experience and skills this job asks
            for, in its words, without adding anything you haven’t done.
          </li>
          <li>
            <strong>Put that resume where Naukri uses it.</strong> Naukri applies with the resume on your profile, so
            update the file on your profile before you press Apply on a job you care about.
          </li>
          <li>
            <strong>Answer the questions yourself.</strong> Notice period, CTC and location are quick to type and too
            important to guess.
          </li>
          <li>
            <strong>Write down what you applied to.</strong> Company, role, date and who to follow up with.
          </li>
        </ol>
      </>
    ),
  },
  {
    id: "routine",
    title: "A 20-minute daily routine",
    body: (
      <>
        <ul>
          <li>5 minutes: read today’s new matching jobs and keep the 3–5 that really fit.</li>
          <li>10 minutes: tailor the resume for each, check it, and apply.</li>
          <li>5 minutes: send one short note to a recruiter or alumnus at your best match, and one follow-up.</li>
        </ul>
        <p>
          Done every weekday, that is 15–25 careful applications a week, each with a resume written for the job.
        </p>
      </>
    ),
  },
  {
    id: "profile",
    title: "Let recruiters find you on Naukri too",
    body: (
      <>
        <p>
          Recruiters also search Naukri’s resume database by role, skills and city. A headline that names the role you
          want and your main skills, a complete skills list and a recently updated profile all help you show up in
          those searches, without applying to anything.
        </p>
        <p>
          Check yours with the free <Link href="/naukri-profile-checker">Naukri profile checker</Link> (no account
          needed).
        </p>
      </>
    ),
  },
];

const FAQS: GuideFaq[] = [
  {
    q: "Is there a Naukri auto apply extension?",
    a: "Yes, several Chrome extensions and paid services apply to Naukri jobs automatically. They apply with the same resume to every match and guess screening answers. ApplyAlter's Chrome extension does the slow parts instead (fit score, tailored resume, putting it on your Naukri profile, filling forms on company sites) and leaves pressing Apply to you.",
  },
  {
    q: "Is it safe to auto apply on Naukri?",
    a: "Read Naukri's terms of use before letting any tool act on your account, and be careful about giving a third-party service your Naukri password. Besides the account, the bigger cost is usually poor-fit, untailored applications that don't get replies.",
  },
  {
    q: "Does ApplyAlter apply to Naukri jobs for me?",
    a: "No. ApplyAlter is an AI-powered assistant: it finds and scores jobs, tailors your resume honestly, fills forms and tracks what you applied to. You review everything and press Apply or Submit yourself.",
  },
  {
    q: "How many jobs should I apply to on Naukri every day?",
    a: "There is no magic number. Three to five well-matched jobs a day, each with a tailored resume and a follow-up, usually gets more replies than dozens of untailored applications.",
  },
  {
    q: "Is ApplyAlter free?",
    a: "You can start free. The tracker and filling forms from your saved details cost nothing; AI-powered actions (fit scores, tailored resumes) use sparks, and new accounts get free sparks to try them. The resume, keyword, profile and fake job checkers are free with no account.",
  },
];

export default function NaukriAutoApplyPage() {
  return (
    <GuideArticle
      path={PATH}
      crumb="Naukri auto apply"
      eyebrow="Job search guide · Naukri"
      title={TITLE}
      h1="Naukri auto apply: a safer, faster way to apply"
      description={DESCRIPTION}
      published={PUBLISHED}
      updated={UPDATED}
      shortAnswer={
        <p>
          Naukri auto apply bots press Apply on many jobs for you, with the same resume and guessed answers. That brings
          volume, not interview calls, and it puts your account in the hands of a tool. The faster way that keeps you in
          control: look only at fresh jobs, check the fit first, tailor the resume for the few that fit, and apply
          yourself. An AI-powered assistant can do the searching, scoring, tailoring and form filling; you decide and
          press Apply.
        </p>
      }
      sections={SECTIONS}
      fits={
        <>
          <p>ApplyAlter does the slow parts of the routine above, and never applies on its own:</p>
          <ul>
            <li>A list of fresh jobs that match your resume, ready every morning.</li>
            <li>
              In the Chrome extension: Naukri search links for the last 7 days, match badges on the search results, and a
              fit score on any job you open.
            </li>
            <li>An honest tailored resume for the job, and help putting it on your Naukri profile.</li>
            <li>Form filling on company career sites, a free Naukri profile check, and a tracker with follow-ups.</li>
          </ul>
        </>
      }
      faqs={FAQS}
      related={[
        { href: "/why-no-interview-calls", label: "Why you're not getting interview calls" },
        { href: "/naukri-profile-checker", label: "Free Naukri profile checker" },
        { href: "/ai-resume-tailoring", label: "Tailoring your resume for every application, honestly" },
        { href: "/linkedin-easy-apply-autofill", label: "LinkedIn Easy Apply autofill, the safe way" },
        { href: "/guides", label: "All job search guides" },
      ]}
    />
  );
}
