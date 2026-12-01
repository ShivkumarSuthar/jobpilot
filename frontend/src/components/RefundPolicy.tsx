"use client";

import Link from "next/link";
import { duration } from "@/lib/coinValidity";
import { Contact, H, List, useLegalInfo } from "./LegalPage";
import { CoinPrices } from "./PaidPlanTerms";

/* Refund, cancellation and delivery policy. Always shown (payment gateways review it before payments are switched
   on). Packs, prices, validity and the refund rule come from the backend (agent/coins.py, billing.py), so the page
   matches what is charged. Matches the code: a full refund removes the unused coins of that pack (coins.revoke_order),
   a partial refund is only recorded (billing._refund), refunds are asked for by message (no button). */
export function RefundPolicy() {
  const b = useLegalInfo().billing;
  const hours = b?.refund_hours ?? 24;
  const pct = b?.refund_max_use_pct ?? 10;
  return (
    <>
      <p>
        ApplyAlter is free to use: job search, the tracker, follow-ups, saved results and filling application forms
        from your Apply profile cost nothing. AI features use <b>coins</b>, bought in packs and paid once through
        Razorpay (UPI, cards, netbanking){b?.enabled ? "" : ", when coin sales are open"}. This page explains how
        coins are delivered, why there is nothing to cancel, and when you get your money back.
      </p>
      {b && <CoinPrices b={b} />}
      <p>
        Prices include applicable taxes unless shown otherwise at checkout.{" "}
        {b && b.purchase_days > 0 ? (
          <>
            Bought coins are valid for <b>{duration(b.purchase_days)}</b> from purchase.
          </>
        ) : b ? (
          <>
            Bought coins <b>don&apos;t expire</b>.
          </>
        ) : (
          "How long bought coins stay valid is shown before you pay."
        )}
      </p>

      <H>Delivery</H>
      <List>
        <li>Coins are a digital service. Nothing is shipped.</li>
        <li>
          They are added to your account as soon as the payment succeeds, and appear in Account → Coins and in
          Account → Payments.
        </li>
        <li>
          If you close the payment window right after paying, the coins are still added automatically, usually within
          a few minutes.
        </li>
      </List>

      <H>Cancellation</H>
      <List>
        <li>
          A coin pack is a one-time payment, not a subscription. Nothing renews and nothing is charged again, so there
          is nothing to cancel.
        </li>
        <li>To get your money back for a pack you bought, ask for a refund (below).</li>
        <li>
          You can delete your account at any time (Account → Your data). Deleting it removes all your coins, so ask for
          any refund you are due <b>before</b> you delete it.
        </li>
      </List>

      <H>Refunds</H>
      <List>
        <li>
          <b>Change of mind:</b> a full refund within <b>{hours} hours</b> of paying, if you have used less than{" "}
          <b>{pct}%</b> of the coins in that pack.
        </li>
        <li>
          <b>Money taken but no coins:</b> write to us and we add the coins or refund the payment in full, whatever
          you prefer.
        </li>
        <li>
          <b>How to ask:</b> write to <Contact /> (or use the{" "}
          <Link href="/contact" className="font-semibold underline">
            Contact page
          </Link>
          ) from your account&apos;s email address, with the <b>order ID</b> from Account → Payments. If the coins never
          arrived, the purchase may not be listed there: send the <b>Razorpay payment ID</b> from your payment
          confirmation (UPI app, bank SMS or Razorpay&apos;s email) instead.
        </li>
        <li>
          <b>Where the money goes:</b> back to the original payment method (UPI, card or bank account), usually within
          5-7 working days after the refund is made. Your bank may take longer to show it.
        </li>
        <li>
          <b>Your coins after a refund:</b> when a pack is refunded in full, its unused coins are removed from your
          account. Coins already spent from it are not charged back.
        </li>
      </List>

      <H>What isn&apos;t refunded</H>
      <List>
        <li>Coins that have expired, and packs outside the refund rule above.</li>
        <li>
          Free coins: welcome coins, bonus coins for reporting a problem, and coins given by ApplyAlter. They have no
          cash value.
        </li>
        <li>Coins can&apos;t be exchanged for cash or moved to another account.</li>
      </List>
      <p>
        If an AI action fails, you lose nothing: its coins go back to your account automatically (coins, not money).
        AI answers on application forms are charged only for answers actually written.
      </p>

      <H>Questions or a problem with a payment</H>
      <p>
        Write to <Contact /> first: most payment problems are solved quickly with the order or payment ID. Full terms:{" "}
        <Link href="/terms" className="font-semibold underline">
          Terms of Use
        </Link>
        . How we handle payment data:{" "}
        <Link href="/privacy" className="font-semibold underline">
          Privacy Policy
        </Link>
        .
      </p>
    </>
  );
}
