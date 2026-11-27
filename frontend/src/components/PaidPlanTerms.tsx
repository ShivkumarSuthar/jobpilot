"use client";

import { Contact, H, List, useLegalInfo } from "./LegalPage";

/* Terms for the Pro pass: price, delivery, no auto-renewal, refunds. Only shown when payments are on; the price
   and refund window come from the admin settings, so the page always matches what is charged. */
export function PaidPlanTerms() {
  const b = useLegalInfo().billing;
  if (!b?.enabled) return null;
  return (
    <>
      <H>Pro pass, payment, delivery and refunds</H>
      <List>
        <li>
          Pro costs <b>₹{b.price_inr}</b> for <b>{b.days} days</b>, paid once through Razorpay (UPI, cards,
          netbanking). Prices include applicable taxes unless shown otherwise at checkout.
        </li>
        <li>
          <b>Delivery:</b> Pro is a digital service. It switches on in your account immediately after the payment
          succeeds; nothing is shipped.
        </li>
        <li>
          <b>No auto-renewal:</b> nothing is charged again. When the pass ends you return to the free limits unless
          you buy another one. Buying while Pro is active adds the days to the end.
        </li>
        <li>
          <b>Cancellation and refunds:</b>{" "}
          {b.refund_days > 0 ? (
            <>
              if Pro isn&apos;t right for you, write to <Contact /> within <b>{b.refund_days} days</b> of paying for a
              full refund to the original payment method (usually within 5-7 working days).
            </>
          ) : (
            <>passes are not refundable once bought, except where the law requires; write to <Contact /> with any problem.</>
          )}{" "}
          If a payment was taken but Pro didn&apos;t switch on, write to us and we&apos;ll fix it or refund it.
        </li>
        <li>Pro raises daily limits; it doesn&apos;t change the &quot;No guarantee of jobs or interviews&quot; above.</li>
      </List>
    </>
  );
}
