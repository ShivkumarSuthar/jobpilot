import type { Metadata } from "next";
import { ContactDetails, H, LegalPage, List } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Contact · JobPilot" };

export default function ContactPage() {
  return (
    <LegalPage title="Contact us" updated="27 November 2026">
      <p>Questions, payment problems, refund requests, privacy or account deletion: reach us here.</p>

      <ContactDetails />

      <H>What to include</H>
      <List>
        <li>The email address of your JobPilot account.</li>
        <li>For a payment: the date, the amount, and the Razorpay payment ID from your receipt (it starts with <code>pay_</code>).</li>
        <li>Never send your password, OTPs or full card numbers.</li>
      </List>

      <H>When we reply</H>
      <p>We answer within 2 working days. Payment problems are handled first.</p>
    </LegalPage>
  );
}
