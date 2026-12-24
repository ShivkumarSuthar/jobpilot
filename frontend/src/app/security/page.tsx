import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { Contact, H, LegalPage, List, Operator } from "@/components/LegalPage";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/security", {
    title: "Security & Data Protection",
    description:
      "How ApplyAlter protects user accounts, resumes, API keys, payments, and Chrome extension permissions.",
  });
}

export default function SecurityPage() {
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: "Security", path: "/security" }]} />
      <LegalPage title="Security & data protection" updated="3 December 2026">
        <p>
          ApplyAlter is operated by <Operator />. Because job seekers trust us with their resumes and career history, we
          keep security controls transparent and limited strictly to what is implemented in production.
        </p>

        <H>Transport &amp; session security</H>
        <List>
          <li>
            <b>HTTPS everywhere:</b> all traffic travels over HTTPS with HTTP Strict Transport Security (HSTS) and
            security headers (<code>X-Content-Type-Options: nosniff</code>, <code>X-Frame-Options: DENY</code>,
            strict referrer and permissions policies).
          </li>
          <li>
            <b>Password storage:</b> passwords are salted and hashed using <code>bcrypt</code>; plaintext passwords are
            never stored or logged.
          </li>
          <li>
            <b>Sessions:</b> login sessions use signed JWTs stored in <code>httpOnly</code>, <code>SameSite=Lax</code>{" "}
            cookies. Resetting your password increments your session epoch and invalidates all previous sessions.
          </li>
          <li>
            <b>Two-factor authentication (TOTP) for admins:</b> admin accounts, which can see user data and payment
            settings, sign in with an RFC 6238 authenticator-app code as well as their password.
          </li>
        </List>

        <H>Encryption, isolation &amp; abuse protection</H>
        <List>
          <li>
            <b>Encrypted service secrets:</b> platform API keys and TOTP secrets stored in the database are encrypted at
            rest using Fernet (AES + HMAC) derived from the server secret.
          </li>
          <li>
            <b>Per-user isolation:</b> every authenticated API endpoint scopes queries to the signed-in user&apos;s ID.
          </li>
          <li>
            <b>Rate limiting:</b> sliding-window rate limits protect login (per email+IP and per IP), signups, password
            reset emails, contact form submissions, and error reports.
          </li>
          <li>
            <b>Log scrubbing:</b> automatic error logs strip API keys, tokens, secrets, and passwords before saving.
          </li>
        </List>

        <H>Payments &amp; AI providers</H>
        <List>
          <li>
            <b>Payments via Razorpay:</b> ApplyAlter never sees or stores your card, UPI, or bank credentials. Checkout
            signatures and webhooks are verified using HMAC-SHA256.
          </li>
          <li>
            <b>AI processing:</b> resume text and job descriptions are sent to Anthropic (Claude) or Google (Gemini)
            only when you trigger an AI action. We never use your data to train our own models or sell it.
          </li>
        </List>

        <H>Chrome extension boundaries</H>
        <List>
          <li>
            Acts only on the active tab when you open the side panel or click <b>Fill this form</b>.
          </li>
          <li>
            Never auto-submits applications, never clicks Next, never reads passwords, and never collects browsing
            history across other tabs.
          </li>
          <li>
            Leaves sensitive personal questions (gender, category/caste, disability, date of birth, religion) blank for
            you to answer directly.
          </li>
        </List>

        <H>Your data rights &amp; reporting</H>
        <p>
          You can download all data stored for your account in JSON format or permanently delete your account anytime in{" "}
          <Link href="/account#data" className="font-semibold underline">
            Account → Your data
          </Link>
          . Read full details in our{" "}
          <Link href="/privacy" className="font-semibold underline">
            Privacy Policy
          </Link>
          . To report a security issue, please contact <Contact />.
        </p>
      </LegalPage>
    </>
  );
}
