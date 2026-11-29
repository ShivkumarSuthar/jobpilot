"use client";

import Link from "next/link";
import { Contact, H, List, useLegalInfo } from "./LegalPage";
import { CoinPrices } from "./PaidPlanTerms";

/* Refund, cancellation and delivery policy. Always shown (payment gateways review it before payments are switched
   on); packs, prices and the refund rule come from the backend (agent/coins.py), so the page matches what is
   charged. */
export function RefundPolicy() {
  const b = useLegalInfo().billing;
  const hours = b?.refund_hours ?? 24;
  const pct = b?.refund_max_use_pct ?? 10;
  return (
    <>
      <p>
        ApplyAlter is free to use. AI features use coins, bought in packs and paid once through Razorpay
        {b?.enabled ? "" : " (when they are on sale)"}.
      </p>
      {b && <CoinPrices b={b} />}

      <H>Delivery</H>
      <p>
        Coins are a digital service. They are added to your account immediately after the payment succeeds. Nothing
        is shipped.
      </p>

      <H>Cancellation</H>
      <List>
        <li>A coin pack is a one-time payment, not a subscription: nothing is charged again and there is nothing to cancel.</li>
        <li>Coins expire at the end of their validity shown in your Account; expired coins are not refunded.</li>
        <li>If an AI action fails, its coins are returned to your account automatically.</li>
        <li>You can delete your account at any time in Account → Your data.</li>
      </List>

      <H>Refunds</H>
      <List>
        <li>
          Write to <Contact /> within <b>{hours} hours</b> of paying for a full refund, if you have used less than{" "}
          <b>{pct}%</b> of the coins in that pack.
        </li>
        <li>
          If money was taken but the coins weren&apos;t added, write to us with the Razorpay payment ID: we add them or
          refund it in full.
        </li>
        <li>
          Refunds go back to the original payment method (UPI, card or bank account), usually within 5-7 working days
          after we approve them. Your bank may take longer to show it.
        </li>
        <li>When a refund is made, the unused coins from that pack are removed from your account.</li>
      </List>

      <p>
        Full terms: <Link href="/terms" className="font-semibold underline">Terms of Use</Link>. Contact details:{" "}
        <Link href="/contact" className="font-semibold underline">Contact us</Link>.
      </p>
    </>
  );
}
