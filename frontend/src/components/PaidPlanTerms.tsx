"use client";

import { Contact, H, List, useLegalInfo } from "./LegalPage";

type Billing = NonNullable<ReturnType<typeof useLegalInfo>["billing"]>;

/** Plan and pack prices, as charged. */
export function PlanPrices({ plans, packs }: { plans: Billing["plans"]; packs: Billing["packs"] }) {
  const paid = plans.filter((p) => p.price_inr > 0);
  return (
    <List>
      {paid.map((p) => (
        <li key={p.code}>
          <b>{p.name}</b>: ₹{p.price_inr} for {p.days} days
          {p.min_passes > 0 && ` (offered after ${p.min_passes} passes)`}
        </li>
      ))}
      {packs.length > 0 && (
        <li>
          Add-on packs for a running pass: {packs.map((k) => `${k.name} ₹${k.price_inr}`).join(", ")}
        </li>
      )}
    </List>
  );
}

/* Terms for paid plans: price, delivery, no auto-renewal, refunds. Only shown when payments are on; prices and
   the refund rule come from the backend, so the page always matches what is charged. */
export function PaidPlanTerms() {
  const b = useLegalInfo().billing;
  if (!b?.enabled) return null;
  return (
    <>
      <H>Paid plans, payment, delivery and refunds</H>
      <PlanPrices plans={b.plans} packs={b.packs} />
      <List>
        <li>
          Paid once through Razorpay (UPI, cards, netbanking). Prices include applicable taxes unless shown otherwise
          at checkout. From your third pass in a row there is 10% off.
        </li>
        <li>
          <b>Delivery:</b> a pass is a digital service. It switches on immediately after the payment succeeds; nothing
          is shipped. Buying the same or a smaller plan while a pass runs starts it when the current one ends. A
          bigger plan starts at once, and the unused part of the current pass is taken off its price.
        </li>
        <li>
          <b>No auto-renewal:</b> nothing is charged again. When the pass ends you return to the free plan unless you
          buy another one. Unused allowances don&apos;t carry over.
        </li>
        <li>
          <b>Cancellation and refunds:</b> write to <Contact /> within <b>{b.refund_hours} hours</b> of paying for a
          full refund to the original payment method (usually within 5-7 working days), if you have used less than{" "}
          {b.refund_max_use_pct}% of the pass. If a payment was taken but the pass didn&apos;t switch on, write to us
          and we&apos;ll fix it or refund it.
        </li>
        <li>
          <b>Fair use:</b> plans are for one person looking for a job. Automated or scripted use can get an account
          stopped.
        </li>
        <li>A paid plan raises what you can do; it doesn&apos;t change the &quot;No guarantee of jobs or interviews&quot; above.</li>
      </List>
    </>
  );
}
