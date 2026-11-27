import type { Metadata } from "next";
import Link from "next/link";
import { Contact, H, LegalPage, List, Operator } from "@/components/LegalPage";
import { PaidPlanTerms } from "@/components/PaidPlanTerms";

export const metadata: Metadata = { title: "Terms of Use · JobPilot" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use" updated="26 November 2026">
      <p>
        These terms apply to your use of JobPilot, run by <Operator />. By creating an account you agree to them. If
        you don&apos;t agree, please don&apos;t use the service. Questions: <Contact />.
      </p>

      <H>What JobPilot does</H>
      <p>
        JobPilot collects job listings from public job sources, ranks them against your resume with AI, helps you
        write application documents, and points you to recruiters and interview preparation. It is a tool to help
        your job search.
      </p>

      <H>No guarantee of jobs or interviews</H>
      <p>
        We can&apos;t promise that you will be shortlisted, interviewed or hired. Match scores, predicted interview
        questions and similar features are estimates.
      </p>

      <H>Check everything before you send it</H>
      <List>
        <li>
          AI can make mistakes. Read every resume, cover letter, email and note before you use it, and fix anything
          that isn&apos;t accurate.
        </li>
        <li>
          You are responsible for what you send to employers. Only claim skills and experience you really have.
        </li>
      </List>

      <H>Job listings come from other sites</H>
      <List>
        <li>
          Listings are published by third parties. We don&apos;t employ anyone through JobPilot and can&apos;t
          confirm that every listing is genuine, open or accurate.
        </li>
        <li>
          Labels like <b>Verified employer</b>, <b>Possible ghost job</b> and <b>Scam risk</b> are automatic signals,
          not guarantees. Never pay money or share ID, bank details or OTPs to get a job.
        </li>
        <li>
          Recruiter names and profiles come from public search results and may be out of date. Contact people
          politely and in line with the rules of the site you use (for example LinkedIn&apos;s User Agreement).
        </li>
      </List>

      <H>Your account</H>
      <List>
        <li>Give a real email address and keep your password private. You are responsible for activity on your account.</li>
        <li>One account per person.</li>
        <li>
          If you add your own API keys, the provider&apos;s terms and charges apply to that use, and you are
          responsible for them.
        </li>
      </List>

      <H>Fair use</H>
      <p>Please don&apos;t:</p>
      <List>
        <li>use JobPilot to spam recruiters or send bulk unsolicited messages;</li>
        <li>try to get around daily limits, access other users&apos; data, or attack or overload the service;</li>
        <li>scrape the service or resell its content;</li>
        <li>submit false fake-job reports.</li>
      </List>
      <p>We may limit, suspend or close accounts that break these rules.</p>

      <H>Free use, limits and changes</H>
      <p>
        Features and daily limits may change. We may change or stop the service; for big changes we will give notice
        where we reasonably can. You can stop using it and delete your account at any time (Settings → Your data).
      </p>

      <PaidPlanTerms />

      <H>Liability</H>
      <p>
        JobPilot is provided &quot;as is&quot;. To the extent the law allows, <Operator /> is not liable for job
        outcomes, for decisions made by employers, for content of third-party listings, or for indirect losses from
        using the service.
      </p>

      <H>Privacy</H>
      <p>
        How we handle your data is described in the{" "}
        <Link href="/privacy" className="font-semibold underline">
          Privacy Policy
        </Link>
        .
      </p>

      <H>Law</H>
      <p>These terms are governed by the laws of India.</p>
    </LegalPage>
  );
}
