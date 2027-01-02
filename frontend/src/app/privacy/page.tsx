import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { Contact, H, LegalPage, List, Operator } from "@/components/LegalPage";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/privacy", {
    title: "Privacy Policy",
    description: "Privacy Policy for ApplyAlter.",
  });
}

/* Written to match what the code actually does (backend agent/*, the extension in frontend/extension). If you
   change what is stored, read, or who it is sent to, update this page too, and the Chrome Web Store listing. */
export default function PrivacyPage() {
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: "Privacy Policy", path: "/privacy" }]} />
      <LegalPage title="Privacy Policy" updated="2 January 2027">
      <p>
        ApplyAlter is run by <Operator />. This page explains what we store about you, what the ApplyAlter Chrome
        extension reads and does, who else receives your data, how long we keep it, and how you can see, correct or
        delete it. Questions or requests: <Contact />.
      </p>

      <H>What we store</H>
      <List>
        <li>
          <b>Account:</b> your name and email address, and your password stored only as a salted bcrypt hash that
          nobody can read. If you sign in with Google, we receive your name and verified email
          from them; no password is stored until you set one. We also keep when you agreed to our Terms and this policy,
          and which version.
        </li>
        <li>
          <b>Approximate location and how you found us:</b> when you sign up and log in, we work out your country,
          state and city from your IP address, using an offline database on our own server (IP Geolocation by{" "}
          <a href="https://db-ip.com" className="underline">DB-IP</a>). We keep only the place, never the IP address.
          If you allow analytics, we also note how your first visit reached us (for example Google, LinkedIn or a
          shared link) and the first page you saw. We use this only to understand where our users come from.
        </li>
        <li>
          <b>Mobile number:</b> the Indian mobile number you verify with a one-time SMS code. It is used only to keep
          accounts real (one number, one account) and is never shared or used for marketing. We keep a scrambled copy
          of each code (not the code itself) for a short time to check it.
        </li>
        <li>
          <b>Resume and job preferences:</b> the text of the resume you upload (the file itself is not kept) and your
          search settings: job titles, skills, cities, experience, salary, and the colleges and past companies you add
          for finding alumni.
        </li>
        <li>
          <b>Jobs and documents:</b> jobs found for you or added by you, their AI scores, your application status and
          notes, and what you create for them: tailored resumes, cover letters, recruiter emails, LinkedIn notes,
          interview prep packs, and your mock-interview answers with their feedback. Also your resume market scores.
        </li>
        <li>
          <b>People you contact on LinkedIn with our extension:</b> their name, headline and public profile link, the job
          it was for, the dates, and how far it is (request sent, accepted, answered). When you ask us to check, the
          extension reads this on the LinkedIn page open in your browser. We don&apos;t keep what they write to you; if
          you ask the AI to write an answer, their message is used for that one answer only. You can remove a person
          at any time, and they go when you delete the job or your account.
        </li>
        <li>
          <b>Apply profile:</b> what you enter for filling application forms (Settings → Apply profile): name, email,
          phone, address, city, state, PIN code, country, current company and title, experience, notice period, current
          and expected salary (CTC), willingness to relocate, profile links, degree, college and graduation year.
        </li>
        <li>
          <b>Applications filled with the extension:</b> for each form it filled, the resume and cover letter that
          went in (their content, so you can download exactly what you sent), the address of the form&apos;s page, how
          many answers came from your profile, your saved answers or AI, and when you submitted it.
        </li>
        <li>
          <b>Saved answers:</b> if you allow it (on by default, Settings → Apply profile), the answers you typed
          yourself to other questions on forms you submitted, for example &quot;Are you open to night shifts?&quot;, so
          they can be filled next time. An answer that names a company is used for that company only.
        </li>
        <li>
          <b>Job-alert emails</b> you forward or upload: we read them to find the jobs in them, and keep the subject,
          which site sent it, how many jobs were found, added and left out, and the email provider&apos;s
          forwarding-confirmation link. Not the rest of the email. With the Gmail filter from our setup, only emails from
          LinkedIn&apos;s, Naukri&apos;s and Indeed&apos;s job alerts are forwarded. Job sources → &quot;Stop these
          emails&quot; ends it on our side; you delete the filter in Gmail.
        </li>
        <li>
          <b>Sparks and payments:</b> your spark balance and history (what each spark was spent on), and for purchases
          the Razorpay order and payment IDs, amount and date.
        </li>
        <li>
          <b>Usage records:</b> when you ran a search or used an AI feature, which AI model was used, and its cost.
          Used for spark charges and cost control.
        </li>
        <li>
          <b>How you use ApplyAlter (signed in, website and Chrome extension):</b> which screens you open, which
          actions you take (for example scoring a job or tailoring a resume, and whether it worked), and how long and
          how often you use it. Kept on our own server for 180 days, never sent to analytics companies, and used only to
          find what is confusing or broken and improve the product. It never includes your resume text, your answers,
          your emails or the pages you visit outside ApplyAlter.
        </li>
        <li>
          <b>Problem reports and errors:</b> if you press &quot;Report this problem&quot;, the error message, the page
          and what you wrote. Errors that happen while you use the site are recorded with your account so we can fix
          them.
        </li>
        <li>
          <b>Fake-job reports</b> you submit. Other users see only the count of reports on a job, never who reported
          it.
        </li>
        <li>
          <b>Feedback and reviews</b> you send: your rating, what you wrote, and the name and role you chose. It is shown
          on our website only if you tick &quot;Show my words on applyalter.in&quot; and we approve it, exactly as you
          wrote it, never with your email. You can delete it any time under Account → Your feedback.
        </li>
      </List>
      <p>
        We never store your card, UPI or bank details, your browsing history, your passwords for other sites, or your
        answers to personal questions on application forms (gender, caste or category, disability, date of birth,
        religion and similar).
      </p>

      <H>How we use it</H>
      <p>
        Only to run ApplyAlter for you: find and rank jobs, write the documents you ask for, fill the forms you ask
        it to fill, track your applications and show what got replies, send emails (password reset, email
        confirmation, a reminder before your sparks expire, and, unless you turn emails off in Settings → Daily search,
        your daily matches and occasional news about ApplyAlter; reminders to finish your setup and job search tips only if
        you say yes to them, and we keep a record of that answer), charge sparks, prevent abuse, and fix problems. We don&apos;t
        sell your data, use it for advertising, use it to decide creditworthiness, or use it to train AI models.
      </p>

      <H>Cookies and browser storage</H>
      <List>
        <li>
          <b>session:</b> keeps you logged in. It is http-only and lasts 7 days after you log in, or until you log
          out.
        </li>
        <li>
          <b>oauth_state:</b> only while you sign in with Google, for at most 10 minutes, to make
          sure the sign-in is yours.
        </li>
        <li>
          <b>Browser storage</b> (stays on your device, not sent to us): your light/dark theme, your cookie-consent
          choice (<code>applyalter_cookie_consent</code>), which account this browser is using (so two people on one
          computer never see each other&apos;s data), your job-list view, today&apos;s ticks on the Guide and Job
          portals pages, and which announcement you closed.
        </li>
        <li>
          <b>Optional website analytics (only with your consent):</b> if analytics are enabled and you choose{" "}
          <b>Accept All</b> on the cookie banner, we load Google Analytics 4 (with IP anonymization enabled), Google
          Tag Manager and Microsoft Clarity to measure page traffic, feature usage and usability issues (such as
          broken buttons or layout problems). Choosing <b>Decline Optional</b> keeps Clarity disabled and analytics
          storage denied. We do not use advertising cookies or sell analytics data.
        </li>
      </List>

      <H>Chrome extension</H>
      <p>
        The ApplyAlter Chrome extension opens as a box on the page when you click it, and works only on the pages where
        you opened it and the pages you go on to from there.
      </p>
      <List>
        <li>
          <b>The small &quot;Open ApplyAlter&quot; button:</b> on job boards&apos; and companies&apos; job pages the
          extension shows this button. To choose its words it checks, inside your browser, whether the page has an
          application form. Nothing is sent to us until you click it, and × hides it on that site.
        </li>
        <li>
          <b>Reading job posts:</b> it reads the job on the open tab (title, company, location, description and link)
          to show whether it is already saved. To read a LinkedIn job it may load that job&apos;s public LinkedIn page,
          without your LinkedIn login.
        </li>
        <li>
          <b>Finding an application form:</b> on a saved job&apos;s application page it looks at the form&apos;s
          questions (their labels and whether they are filled) to tell you what it can fill. It does not read what you
          typed at this point.
        </li>
        <li>
          <b>Filling it:</b> only when you press <b>Fill this form</b>, it fills empty fields with your Apply profile,
          your saved answers and, if you press <b>Write with AI</b>, AI answers, and attaches the resume and cover
          letter you chose. It never submits a form, never presses Next, never creates accounts or touches passwords,
          and never answers personal questions.
        </li>
        <li>
          <b>Setting up your job sites:</b> only after you press Start, it opens your own LinkedIn, Naukri and Indeed
          profile, their job-alert and visibility settings, and Gmail&apos;s forwarding and filter settings. It reads your
          name, headline, About, jobs, education and skills there and sends them to our server once to see what is
          missing; we don&apos;t keep them. You see the list of changes first, then it fills in the new text. You press
          every button that saves, creates or confirms something yourself, except on Indeed: there it counts down five seconds, which you can stop, then saves
          your job titles, remote work and pay, and turns on the job alerts of that list. We never delete a job, a school or an alert of yours. Your resume file goes to Naukri or Indeed only if you
          left it ticked in that list: it counts down first and you can stop it. Where a
          resume of yours is already on Indeed, the new one replaces it, and Indeed keeps no copy of the old one. Your old headline and About stay on your computer, so you can bring them
          back. We keep your answers (such as &quot;open to work&quot;) and which steps are done. In Gmail it looks at these
          settings only, never at your inbox.
        </li>
        <li>
          <b>After filling:</b> on that page, until you leave it (at most 30 minutes), it notices when a new step of
          the form opens (to fill it too) and when you press Submit, and it reads the page&apos;s confirmation message
          to mark the job as applied. When you submit, it reads the answers you typed yourself to other questions, to
          save them for next time if you allow it; personal questions, consent boxes, ID numbers, phone numbers and
          email addresses are left out.
        </li>
        <li>
          <b>What it sends to ApplyAlter:</b> the job details when you save a job; when you fill a form, the
          form&apos;s page address and its questions (to find your saved answers); when you submit, your answers (if
          saving answers is on). Nothing else: not your browsing history, not other tabs, not your passwords.
        </li>
        <li>
          <b>What the employer receives:</b> the extension sends nothing to employers itself. When <b>you</b> press
          Submit, the company&apos;s site (or its hiring system, such as Workday, Greenhouse, LinkedIn or Indeed)
          receives what is in the form, under that site&apos;s own privacy policy.
        </li>
        <li>
          <b>What it keeps in your browser:</b> your choices (site address, theme, sites where you hid the button, the
          email you last logged in with, messages you already saw). Until you close the browser it also keeps the job
          and form each tab is working on, so moving to the next page doesn&apos;t lose them. You stay logged in through
          the website&apos;s session cookie.
        </li>
      </List>
      <p>
        The extension&apos;s use of this information is limited to the features above. We don&apos;t sell it,
        transfer it except as described on this page, use it for advertising, use it to decide creditworthiness, or let
        people read it except as needed to run and fix the service.
      </p>

      <H>Who else receives data</H>
      <p>Only what each service needs to do its job:</p>
      <List>
        <li>
          <b>AI providers</b> (Anthropic for Claude, Google for Gemini), only when you use an AI feature: your resume
          text, your preferences and the job description, so the AI can score a job or write a document for it. Also,
          per feature: your mock-interview answers; for <b>AI answers on a form</b>, the questions&apos; text and from
          your Apply profile only your name, city, current company and title, experience and education (not your
          phone, address or salary). Anthropic and Google don&apos;t train their models on data sent through their
          paid APIs; if this site uses Google&apos;s free Gemini tier, Google&apos;s terms for that tier apply.
        </li>
        <li>
          <b>Job sources</b> (for example Remotive, Adzuna, Jooble, Careerjet, Hacker News, company career boards and
          careers pages): only search keywords and locations, or nothing at all for a company&apos;s board. Not your
          name, email or resume.
        </li>
        <li>
          <b>Recruiter and alumni search</b> (Serper.dev, if enabled): the company name and role type, and for alumni
          search the names of the colleges and past companies you added. Results are public search results, saved for
          14 days so other users don&apos;t trigger a new search.
        </li>
        <li>
          <b>Email delivery</b> (the site&apos;s email provider): your email address and the message.
        </li>
        <li>
          <b>SMS delivery</b> (MSG91): your mobile number and the one-time code.
        </li>
        <li>
          <b>Payments</b> (Razorpay, only if you buy sparks): Razorpay handles your card, UPI or bank details; we never
          see or store them.
        </li>
        <li>
          <b>Sign-in provider</b> (Google), only if you choose to sign in with it.
        </li>
        <li>
          <b>Email forwarding</b> (only if you set up job-alert forwarding): the alert emails pass through the
          site&apos;s inbound email service on their way to ApplyAlter.
        </li>
        <li>
          <b>Hosting:</b> the companies that run our servers, database and backups store the data for us.
        </li>
        <li>
          <b>Website analytics (if enabled and consented to):</b> Google Analytics 4 / Google Tag Manager (Google) and
          Microsoft Clarity (Microsoft) receive standard page-view and interaction data (page address, device and
          browser type, and aggregated session behavior) only when you accept optional cookies. Passwords, tokens and
          your resume contents are not sent to analytics tools.
        </li>
      </List>
      <p>
        Interview-prep prompts are copied by <b>you</b> into an AI assistant you choose; ApplyAlter does not send them
        anywhere.
      </p>

      <H>How long we keep it</H>
      <p>
        As long as your account exists (saved answers can also be deleted any time in Settings → Apply profile).
        When you delete your account, everything listed under &quot;What we store&quot; is deleted at once;
        error records are kept to fix the bug but no longer linked to you, and records of actions our staff took on
        your account (for example sparks given) keep no email address. Copies in backups disappear as the backups
        expire, within 30 days. Shared job listings and saved public recruiter search results are not personal data
        about you and stay. Your payment records (order and payment IDs, amount and date) are kept for our accounts
        and tax records as the law requires, without your name, email or anything else that links them to you.
        Razorpay keeps its own payment records as the law requires it to.
      </p>

      <H>Your rights</H>
      <List>
        <li>
          <b>See your data:</b> Account → Your data → <b>Download my data</b> (a JSON file of everything stored about
          you, including your Apply profile, saved answers and the forms filled).
        </li>
        <li>
          <b>Correct it:</b> edit your resume on the Resume page, your profile and preferences in Settings, and your Apply profile and saved
          answers in Settings → Apply profile, at any time.
        </li>
        <li>
          <b>Stop or limit it:</b> turn off saving answers (Settings → Apply profile), delete saved answers one by
          one or all at once, turn off the daily search and emails (Settings → Daily search), or remove the extension.
        </li>
        <li>
          <b>Delete it:</b> Account → Your data → <b>Delete my account</b>.
        </li>
        <li>
          <b>Complaints or questions</b> (including under India&apos;s Digital Personal Data Protection Act, 2023):
          contact <Contact />.
        </li>
      </List>

      <H>Security</H>
      <p>
        Everything travels over HTTPS. Passwords are hashed, the session cookie is http-only, logins are
        rate-limited, every request only sees the logged-in user&apos;s data, and service keys are stored encrypted.
        No system is perfectly secure; if we learn of a breach affecting your data, we will tell you by email.
      </p>

      <H>Changes</H>
      <p>
        If this policy changes in a way that matters, we will show a notice in the app or email you. The date at the
        top shows the latest version.
      </p>
    </LegalPage>
    </>
  );
}
