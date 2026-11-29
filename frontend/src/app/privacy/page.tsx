import type { Metadata } from "next";
import { Contact, H, LegalPage, List, Operator } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy" };

/* Written to match what the code actually does. If you change what is stored or who it is sent to,
   update this page too. */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="29 November 2026">
      <p>
        ApplyAlter is run by <Operator />. This page explains what we store about you, why, who else receives it, and
        how you can see or delete it. Questions or requests: <Contact />.
      </p>

      <H>What we store</H>
      <List>
        <li>
          <b>Account:</b> your name, email address and password. The password is stored only as a salted bcrypt
          hash; nobody can read it.
        </li>
        <li>
          <b>Your resume and job preferences:</b> the text of the resume you upload (the file itself is not kept)
          and your search settings (job titles, skills, cities, salary).
        </li>
        <li>
          <b>Jobs and documents:</b> jobs found for you, their AI scores, your status and notes, and documents you
          create (job resumes, cover letters, emails, LinkedIn notes).
        </li>
        <li>
          <b>Usage records:</b> when you ran a search or created a document, which AI model was used, and its cost.
          Used for your plan&apos;s allowances and cost control.
        </li>
        <li>
          <b>Fake-job reports</b> you submit. Other users see only the count of reports on a job, never who reported
          it.
        </li>
      </List>

      <H>Cookies</H>
      <p>
        One cookie: <b>session</b>, which keeps you logged in (it is http-only and lasts 7 days after you log in,
        or until you log out). No advertising or tracking cookies, and no analytics tools.
      </p>

      <H>Chrome extension</H>
      <p>The ApplyAlter Chrome extension works only while you have its side panel open:</p>
      <List>
        <li>
          <b>What it reads:</b> the job post on the tab you are looking at (job title, company, location, description
          and link), so it can show whether that job is already saved. It reads nothing while the panel is closed.
        </li>
        <li>
          <b>What it sends:</b> the job details are sent to ApplyAlter only when you save the job, and are then stored
          with your account like any other job (see &quot;What we store&quot;). Your browsing history, the other tabs
          you visit, and your passwords on other sites are never collected or sent.
        </li>
        <li>
          <b>What it keeps in your browser:</b> only the ApplyAlter site address and your light/dark theme choice. You
          stay logged in through the same session cookie as the website.
        </li>
        <li>
          <b>Who it talks to:</b> only ApplyAlter. To read a LinkedIn job it may also load that job&apos;s public
          LinkedIn page, without your LinkedIn login.
        </li>
      </List>
      <p>
        The extension&apos;s use of this information is limited to the features above. We don&apos;t sell it, use it
        for advertising, or use it to decide creditworthiness.
      </p>

      <H>Who else receives data</H>
      <p>Only what each service needs to do its job:</p>
      <List>
        <li>
          <b>AI providers</b> (Anthropic for Claude, Google for Gemini), only when you use an AI feature: your resume
          text, your preferences, and the job description, so the AI can score a job or write a document for it.
        </li>
        <li>
          <b>Job sources</b> (for example Remotive, Adzuna, Jooble, company career boards): only search keywords and
          locations. Not your name, email or resume.
        </li>
        <li>
          <b>Recruiter search</b> (Serper.dev, if enabled): only the company name and role type. Results are public
          search results and are saved for 14 days so other users don&apos;t trigger a new search.
        </li>
        <li>
          <b>Email delivery</b> (the site&apos;s email provider): your email address and the message, for password
          reset, email confirmation and the daily job digest.
        </li>
        <li>
          <b>Payments</b> (Razorpay, only if you buy a plan): Razorpay handles your card, UPI or bank details; we never
          see or store them. We keep the order and payment ID, amount and date.
        </li>
        <li>
          <b>Hosting:</b> the server and its backups hold the database.
        </li>
      </List>
      <p>
        Interview-prep prompts are copied by <b>you</b> into an AI assistant you choose; ApplyAlter does not send them
        anywhere. We don&apos;t sell your data or use it for advertising.
      </p>

      <H>How long we keep it</H>
      <p>
        As long as your account exists. When you delete your account, everything listed under &quot;What we
        store&quot; is deleted at once. Copies in server backups disappear as the backups expire (within 14 days).
        Shared job listings and saved public recruiter search results are not personal data about you and stay.
      </p>

      <H>Your rights</H>
      <List>
        <li>
          <b>See your data:</b> Settings → Your data → <b>Download my data</b> (a JSON file of everything stored
          about you).
        </li>
        <li>
          <b>Correct it:</b> edit your profile, resume and preferences in Settings at any time.
        </li>
        <li>
          <b>Delete it:</b> Settings → Your data → <b>Delete my account</b>.
        </li>
        <li>
          <b>Complaints or questions</b> (including under India&apos;s Digital Personal Data Protection Act, 2023):
          contact <Contact />.
        </li>
      </List>

      <H>Security</H>
      <p>
        Passwords are hashed, the session cookie is http-only, and logins are rate-limited.
        No system is perfectly secure; if we learn of a breach affecting your data, we will tell you by email.
      </p>

      <H>Changes</H>
      <p>
        If this policy changes in a way that matters, we will show a notice in the app or email you. The date at the
        top shows the latest version.
      </p>
    </LegalPage>
  );
}
