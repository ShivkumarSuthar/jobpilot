"use client";

import Link from "next/link";
import { Contact, H, List, useLegalInfo } from "./LegalPage";

/* Refund, cancellation and delivery policy. Always shown (payment gateways review it before payments are switched
   on); price, pass length and refund window come from the admin settings so the page matches what is charged. */
export function RefundPolicy() {
  const b = useLegalInfo().billing;
  const refundDays = b?.refund_days ?? 7;
  return (
    <>
      <p>
        {b?.enabled ? (
          <>
            JobPilot is free to use with daily limits. The optional <b>Pro pass</b> costs <b>₹{b.price_inr}</b> for{" "}
            <b>{b.days} days</b>, paid once through Razorpay.
          </>
        ) : (
          <>
            JobPilot is free to use with daily limits. When the optional <b>Pro pass</b> is on sale, these rules apply
            to it.
          </>
        )}
      </p>

      <H>Delivery</H>
      <p>
        Pro is a digital service. It switches on in your account immediately after the payment succeeds. Nothing is
        shipped.
      </p>

      <H>Cancellation</H>
      <List>
        <li>Pro is a one-time payment, not a subscription: nothing is charged again and there is nothing to cancel.</li>
        <li>When the pass ends you return to the free limits, unless you buy another one.</li>
        <li>You can delete your account at any time in Settings → Your data.</li>
      </List>

      <H>Refunds</H>
      <List>
        {refundDays > 0 ? (
          <li>
            Not happy with Pro? Write to <Contact /> within <b>{refundDays} days</b> of paying for a full refund. No
            questions asked.
          </li>
        ) : (
          <li>Passes are not refundable once bought, except where the law requires it. Write to <Contact /> with any problem.</li>
        )}
        <li>
          If money was taken but Pro didn&apos;t switch on, write to us with the Razorpay payment ID: we switch it on
          or refund it in full.
        </li>
        <li>
          Refunds go back to the original payment method (UPI, card or bank account), usually within 5-7 working days
          after we approve them. Your bank may take longer to show it.
        </li>
        <li>When a refund is made, Pro is switched off for that pass.</li>
      </List>

      <p>
        Full terms: <Link href="/terms" className="font-semibold underline">Terms of Use</Link>. Contact details:{" "}
        <Link href="/contact" className="font-semibold underline">Contact us</Link>.
      </p>
    </>
  );
}
