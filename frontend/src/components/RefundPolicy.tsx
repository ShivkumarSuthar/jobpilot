"use client";

import Link from "next/link";
import { Contact, H, List, useLegalInfo } from "./LegalPage";
import { PlanPrices } from "./PaidPlanTerms";

/* Refund, cancellation and delivery policy. Always shown (payment gateways review it before payments are switched
   on); plans, prices and the refund rule come from the backend (agent/plans.py), so the page matches what is
   charged. */
export function RefundPolicy() {
  const b = useLegalInfo().billing;
  const hours = b?.refund_hours ?? 24;
  const pct = b?.refund_max_use_pct ?? 10;
  return (
    <>
      <p>
        ApplyAlter is free to use. Paid plans are passes for a fixed number of days, paid once through Razorpay
        {b?.enabled ? "" : " (when they are on sale)"}.
      </p>
      {b && <PlanPrices plans={b.plans} packs={b.packs} />}

      <H>Delivery</H>
      <p>
        A pass is a digital service. It switches on in your account immediately after the payment succeeds (or, if
        you already have a pass, the day that one ends). Nothing is shipped.
      </p>

      <H>Cancellation</H>
      <List>
        <li>A pass is a one-time payment, not a subscription: nothing is charged again and there is nothing to cancel.</li>
        <li>When the pass ends you return to the free plan, unless you buy another one. Your jobs and documents stay.</li>
        <li>Unused applications, practice or searches don&apos;t carry over to the next pass.</li>
        <li>You can delete your account at any time in Settings → Your data.</li>
      </List>

      <H>Refunds</H>
      <List>
        <li>
          Write to <Contact /> within <b>{hours} hours</b> of paying for a full refund, if you have used less than{" "}
          <b>{pct}%</b> of the pass (applications, interview practice and recruiter searches).
        </li>
        <li>
          If money was taken but the pass didn&apos;t switch on, write to us with the Razorpay payment ID: we switch it
          on or refund it in full.
        </li>
        <li>
          Refunds go back to the original payment method (UPI, card or bank account), usually within 5-7 working days
          after we approve them. Your bank may take longer to show it.
        </li>
        <li>When a refund is made, that pass (and any pack bought for it) is switched off.</li>
      </List>

      <p>
        Full terms: <Link href="/terms" className="font-semibold underline">Terms of Use</Link>. Contact details:{" "}
        <Link href="/contact" className="font-semibold underline">Contact us</Link>.
      </p>
    </>
  );
}
