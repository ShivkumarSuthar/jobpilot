"use client";

import Link from "next/link";
import { duration } from "@/lib/coinValidity";
import { Contact, H, List, useLegalInfo } from "./LegalPage";
import { CoinPrices } from "./PaidPlanTerms";

/* Refund, cancellation and delivery policy. Always shown (payment gateways review it before payments are switched
   on). Packs, prices and validity come from the backend (agent/coins.py, billing.py), so the page matches what is
   charged. Spark packs are not refundable; the only money back is for a payment that went wrong (taken but no
   sparks, or charged twice). An admin records such a refund (Admin -> Revenue); a full refund removes the unused
   coins of that pack (coins.revoke_order). */
export function RefundPolicy() {
  const b = useLegalInfo().billing;
  return (
    <>
      <p>
        ApplyAlter is free to use: job search, the tracker, follow-ups, saved results and filling application forms
        from your Apply profile cost nothing. AI features use <b>sparks</b>, bought in packs and paid once through
        Razorpay (UPI, cards, netbanking){b?.enabled ? "" : ", when spark sales are open"}. This page explains how
        sparks are delivered, why there is nothing to cancel, and why spark packs are not refundable.
      </p>
      {b && <CoinPrices b={b} />}
      <p>
        Prices include applicable taxes unless shown otherwise at checkout.{" "}
        {b && b.purchase_days > 0 ? (
          <>
            Bought sparks are valid for <b>{duration(b.purchase_days)}</b> from purchase.
          </>
        ) : b ? (
          <>
            Bought sparks <b>don&apos;t expire</b>.
          </>
        ) : (
          "How long bought sparks stay valid is shown before you pay."
        )}
      </p>

      <H>Delivery</H>
      <List>
        <li>Sparks are a digital service. Nothing is shipped.</li>
        <li>
          They are added to your account as soon as the payment succeeds, and appear in Account → Sparks and in
          Account → Payments.
        </li>
        <li>
          If you close the payment window right after paying, the sparks are still added automatically, usually within
          a few minutes.
        </li>
      </List>

      <H>Cancellation</H>
      <List>
        <li>
          A spark pack is a one-time payment, not a subscription. Nothing renews and nothing is charged again, so there
          is nothing to cancel.
        </li>
        <li>
          You can delete your account at any time (Account → Your data). Deleting it removes all your sparks, bought
          or free, and they are not refunded.
        </li>
      </List>

      <H>No refunds on spark packs</H>
      <List>
        <li>
          <b>All spark purchases are final.</b> Sparks are delivered the moment you pay, so bought packs are not
          refundable, whether the sparks are used, unused, partly used or expired, and including a change of mind.
        </li>
        <li>
          <b>Try before you buy:</b> every new account gets free welcome sparks
          {b && b.daily_enabled ? ", plus free daily sparks on weekdays" : ""}, so you can see how the AI features
          work before paying anything.
        </li>
      </List>

      <H>When a payment goes wrong</H>
      <p>The only money we send back is for a payment that went wrong:</p>
      <List>
        <li>
          <b>Money taken but no sparks:</b> if your payment succeeded but the sparks were never added, write to us and
          we add the sparks or refund the payment in full, whatever you prefer.
        </li>
        <li>
          <b>Charged twice:</b> if the same order was charged more than once, we refund the extra payment in full.
        </li>
        <li>
          <b>How to ask:</b> write to <Contact /> (or use the{" "}
          <Link href="/contact" className="font-semibold underline">
            Contact page
          </Link>
          ) from your account&apos;s email address, with the <b>order ID</b> from Account → Payments. If the sparks never
          arrived, the purchase may not be listed there: send the <b>Razorpay payment ID</b> from your payment
          confirmation (UPI app, bank SMS or Razorpay&apos;s email) instead.
        </li>
        <li>
          <b>Where the money goes:</b> back to the original payment method (UPI, card or bank account), usually within
          5-7 working days after the refund is made. Your bank may take longer to show it.
        </li>
        <li>
          <b>Your sparks after such a refund:</b> when a payment is refunded in full, the unused sparks it added are
          removed from your account. Sparks already spent from it are not charged back.
        </li>
      </List>

      <H>What isn&apos;t refunded</H>
      <List>
        <li>Bought spark packs, used or unused, and sparks that have expired.</li>
        <li>
          Free sparks: welcome sparks, bonus sparks for reporting a problem, and sparks given by ApplyAlter. They have no
          cash value.
        </li>
        <li>Sparks can&apos;t be exchanged for cash or moved to another account.</li>
      </List>
      <p>
        If an AI action fails, you lose nothing: its sparks go back to your account automatically (sparks, not money).
        AI answers on application forms are charged only for answers actually written.
      </p>

      <H>Questions or a problem with a payment</H>
      <p>
        Write to <Contact /> first: most payment problems are solved quickly with the order or payment ID. Full terms:{" "}
        <Link href="/terms" className="font-semibold underline">
          Terms of Service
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
