import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "@/components/ContactForm";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { ContactDetails, ContactIntro, DirectEmail, ContactResponseTime, H, LegalPage, List } from "@/components/LegalPage";
import { buildRouteMetadata } from "@/lib/seo";
import { EXTENSION_ONLY } from "@/lib/siteMode";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/contact", {
    title: "Contact",
    description: "Contact ApplyAlter support and business details.",
  });
}

const a = "font-semibold underline";

/* Contact details (set by the admin: Admin -> Email & site) and what to send for each kind of request. The
   self-help links point at real pages; keep them in step when pages move. */
export default function ContactPage() {
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: "Contact", path: "/contact" }]} />
      <LegalPage title="Contact us" updated="1 December 2026">
      <p>
        <ContactIntro fallback="Questions about your account, sparks and payments, refunds, the Chrome extension, privacy or deleting your data: write to us. We read every message." />
        <DirectEmail />
      </p>

      <ContactDetails />

      <ContactForm />

      <H>You may not need to write</H>
      <List>
        <li>
          <b>Forgot your password?</b>{" "}
          <Link href="/forgot-password" className={a}>
            Reset it here
          </Link>
          ; the link arrives by email within a few minutes (check spam too).
        </li>
        <li>
          <b>No confirmation email?</b> Log in and press <b>Resend link</b> on the banner at the top of the app.
        </li>
        <li>
          <b>Sparks and payments:</b> your balance, what each spark was spent on and every payment are in{" "}
          <Link href="/account#coins" className={a}>
            Settings → Sparks &amp; billing
          </Link>
          . If an AI action failed, its sparks were already returned.
        </li>
        <li>
          <b>Refunds:</b> who can get one and how is on the{" "}
          <Link href="/refund-policy" className={a}>
            Refunds &amp; Cancellation
          </Link>{" "}
          page.
        </li>
        <li>
          <b>Your data:</b> download it or delete your account in{" "}
          <Link href="/account#data" className={a}>
            Settings → Invite &amp; your data
          </Link>
          . Your Apply profile and saved answers are in{" "}
          {EXTENSION_ONLY ? (
            <>the Chrome extension under <b>Search &amp; answers</b>; turn off emails in <b>Daily jobs</b>.</>
          ) : (
            <>
              <Link href="/settings/apply" className={a}>
                Settings → Apply profile
              </Link>
              ; turn off emails in Settings → Job search.
            </>
          )}
        </li>
        <li>
          <b>Something broke?</b> Press <b>Report this problem</b> on the error message, on the site or in the
          extension: it reaches us at once with the details we need.
        </li>
        <li>
          <b>A fake or closed job?</b> Report it on the job page under <b>Is this hiring real?</b>, so other users see
          it too.
        </li>
      </List>

      <H>What to include</H>
      <List>
        <li>
          <b>Always:</b> write from the email address of your ApplyAlter account (or tell us that address).
        </li>
        <li>
          <b>A payment or refund:</b> the date, the amount, and the <b>order ID</b> from{" "}
          <Link href="/account#payments" className={a}>
            Settings → Sparks &amp; billing
          </Link>{" "}
          (it starts with <code>order_</code>). If the sparks never arrived, the payment may not be listed there: send
          the <b>Razorpay payment ID</b> from your payment confirmation instead (UPI app, bank SMS or Razorpay&apos;s
          email; it starts with <code>pay_</code>).
        </li>
        <li>
          <b>The extension or filling a form:</b> the link to the job or its application page, the site it was on (for
          example Workday, Greenhouse, LinkedIn), what went wrong, and a screenshot if you can. Your browser and its
          version help too.
        </li>
        <li>
          <b>Privacy requests</b> (a copy of your data, a correction, deletion, or a complaint under India&apos;s
          Digital Personal Data Protection Act, 2023): say what you&apos;d like us to do. We may ask you to confirm the
          request from your account&apos;s email address.
        </li>
      </List>

      <H>Keep yourself safe</H>
      <p>
        Never send your password, OTPs, full card numbers or ID documents. ApplyAlter will never ask for them, by
        email, phone or chat. We also never ask you to pay to get a job.
      </p>

      <H>When we reply</H>
      <p>
        <ContactResponseTime fallback="We answer within 2 working days." /> Payment problems are handled first.
      </p>
    </LegalPage>
    </>
  );
}
