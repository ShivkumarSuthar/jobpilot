import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { Contact, H, LegalPage, List, Operator } from "@/components/LegalPage";
import { PaidPlanTerms } from "@/components/PaidPlanTerms";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/terms", {
    title: "Terms of Use",
    description: "Terms of Use for ApplyAlter.",
  });
}

/* Written to match what the service and the extension actually do. Prices, coin rules and refunds come from the
   backend (components/PaidPlanTerms), so they always match what is charged. Keep in step with the Privacy Policy. */
export default function TermsPage() {
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: "Terms of Use", path: "/terms" }]} />
      <LegalPage title="Terms of Use" updated="30 November 2026">
      <p>
        These terms apply to your use of ApplyAlter (the website and the ApplyAlter Chrome extension), run by{" "}
        <Operator />. By creating an account or using the extension you agree to them. If you don&apos;t agree, please
        don&apos;t use the service. Questions: <Contact />.
      </p>

      <H>What ApplyAlter does</H>
      <p>
        ApplyAlter collects job listings from public job sources, ranks them against your resume, helps you write
        application documents with AI, points you to recruiters, alumni and interview preparation, and tracks your
        applications. The Chrome extension lets you do this on any job post, and can fill a job&apos;s application
        form for you when you ask it to.
      </p>
      <p>
        <b>ApplyAlter never applies to jobs on its own.</b> It doesn&apos;t submit forms, press Next, create accounts on
        other sites or send messages to employers. You decide what to send, and you press Submit.
      </p>

      <H>No guarantee of jobs or interviews</H>
      <p>
        We can&apos;t promise that you will be shortlisted, interviewed or hired. Match scores, reply-rate comparisons,
        predicted interview questions and similar features are estimates.
      </p>

      <H>Check everything before you send it</H>
      <List>
        <li>
          AI can make mistakes. Read every resume, cover letter, email, note and form answer before you use it, and
          fix anything that isn&apos;t accurate.
        </li>
        <li>
          When the extension fills an application form, <b>check every field before you submit</b>: forms differ from
          site to site, and an answer can land in the wrong box or be left out. Questions it doesn&apos;t answer
          (personal questions, declarations, anything it isn&apos;t sure of) are yours to answer.
        </li>
        <li>
          You are responsible for everything you send to employers. Only claim skills, experience and details that are
          true, and keep your Apply profile and saved answers up to date.
        </li>
      </List>

      <H>Job listings and other sites</H>
      <List>
        <li>
          Listings are published by third parties. We don&apos;t employ anyone through ApplyAlter and can&apos;t
          confirm that every listing is genuine, open or accurate.
        </li>
        <li>
          Labels like <b>Verified employer</b>, <b>Possible ghost job</b> and <b>Scam risk</b> are automatic signals,
          not guarantees. Never pay money or share ID, bank details or OTPs to get a job.
        </li>
        <li>
          Recruiter names and profiles come from public search results and may be out of date. Contact people
          politely and in line with the rules of the site you use.
        </li>
        <li>
          When you use the extension on another site (LinkedIn, Indeed, Naukri, a company&apos;s careers site or its
          hiring system such as Workday or Greenhouse), that site&apos;s own terms apply to what you do there, and what
          you submit goes to that company under its privacy policy. Follow those terms; for example, don&apos;t use
          ApplyAlter to send mass applications.
        </li>
        <li>
          LinkedIn, Indeed, Naukri, Workday, Greenhouse and the other names mentioned are trademarks of their owners.
          ApplyAlter is not affiliated with or endorsed by them.
        </li>
      </List>

      <H>Your account</H>
      <List>
        <li>
          Give a real email address and keep your password private. If you sign in with Google, GitHub or LinkedIn,
          keep that account secure too. You are responsible for activity on your account.
        </li>
        <li>One account per person.</li>
        <li>
          We send emails the service needs (password reset, email confirmation, a reminder before your sparks expire)
          and, unless you turn emails off in Settings → Daily search, your daily job matches and occasional news about
          ApplyAlter.
        </li>
      </List>

      <H>Your content</H>
      <p>
        Your resume, profile, saved answers and the documents created for you remain yours. You let us store and
        process them only to run ApplyAlter for you, as described in the{" "}
        <Link href="/privacy" className="font-semibold underline">
          Privacy Policy
        </Link>
        , including sending them to the AI provider when you use an AI feature. You may use the documents ApplyAlter
        writes for you however you like.
      </p>

      <H>The Chrome extension</H>
      <List>
        <li>
          You may install and use the extension with your ApplyAlter account. It works only on the tab you are using,
          and only does what you ask in its panel; what it reads and sends is described in the Privacy Policy.
        </li>
        <li>
          Form filling is offered as is: job sites change their forms, and some fields or whole sites may not be filled.
          You can always fill a form yourself.
        </li>
        <li>
          Keep the extension up to date. Don&apos;t modify it to submit forms automatically or to use it at scale.
        </li>
      </List>

      <H>Fair use</H>
      <p>Please don&apos;t:</p>
      <List>
        <li>use ApplyAlter to spam recruiters, send bulk unsolicited messages or mass applications;</li>
        <li>try to get around spark charges or limits, access other users&apos; data, or attack or overload the service;</li>
        <li>use bots or scripts with ApplyAlter, scrape the service or resell its content;</li>
        <li>use it to submit false information to employers;</li>
        <li>submit false fake-job reports or false problem reports.</li>
      </List>
      <p>We may limit, suspend or close accounts that break these rules.</p>

      <H>Sparks, free use and changes</H>
      <List>
        <li>
          Job search, the tracker, follow-ups, saved results, the Apply profile and filling forms from it are free. AI
          features use sparks (earlier called coins): match scores, tailored resumes, cover letters, emails, notes, interview practice,
          recruiter and alumni searches, and AI answers on application forms (charged only for answers actually
          written).
        </li>
        <li>
          New accounts get free sparks once the email is confirmed. Sparks may have a validity period, shown in your
          Account before you get or buy them; once expired they can&apos;t be used. Sparks have no cash value and can&apos;t
          be transferred. If an AI action fails, its sparks are returned automatically.
        </li>
        <li>
          Features, spark prices and what they include may change. We may change or stop the service; for big changes
          we will give notice where we reasonably can. You can stop using it and delete your account at any time
          (Account → Your data).
        </li>
      </List>

      <PaidPlanTerms />

      <H>Liability</H>
      <p>
        ApplyAlter is provided &quot;as is&quot;. To the extent the law allows, <Operator /> is not liable for job
        outcomes, for decisions made by employers, for the content of third-party listings or sites, for what you
        submit in an application (including fields the extension filled that you didn&apos;t check), for other sites
        being unavailable or changing their forms, or for indirect losses from using the service.
      </p>

      <H>Privacy</H>
      <p>
        How we handle your data, including what the extension reads and sends, is described in the{" "}
        <Link href="/privacy" className="font-semibold underline">
          Privacy Policy
        </Link>
        .
      </p>

      <H>Changes to these terms</H>
      <p>
        If these terms change in a way that matters, we will show a notice in the app or email you before the change
        applies. The date at the top shows the latest version. Using ApplyAlter after that means you accept the new
        terms.
      </p>

      <H>Law and contact</H>
      <p>
        These terms are governed by the laws of India. For questions, complaints or grievances, contact <Contact />.
      </p>
    </LegalPage>
    </>
  );
}
