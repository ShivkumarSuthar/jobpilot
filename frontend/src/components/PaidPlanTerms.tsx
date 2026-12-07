"use client";

import { duration } from "@/lib/coinValidity";
import { sparks } from "@/lib/sparks";
import { Contact, H, List, useLegalInfo } from "./LegalPage";

type Billing = NonNullable<ReturnType<typeof useLegalInfo>["billing"]>;

/** Coin packs as charged, and what each AI action costs. */
export function CoinPrices({ b }: { b: Billing }) {
  if (!b.rates || !Array.isArray(b.packs)) return null; // an older backend during a deploy
  const kinds = Object.keys(b.rates).sort((x, y) => b.rates[x] - b.rates[y]);
  return (
    <List>
      {b.packs.map((p) => (
        <li key={p.code}>
          <b>{p.name}</b>: ₹{p.price_inr} for {sparks(p.coins)}
        </li>
      ))}
      <li>
        What each AI action costs:{" "}
        {kinds.map((k) => `${b.labels[k] ?? k} ${sparks(b.rates[k])}`).join(", ")}. Job
        search, the tracker, follow-ups and saved results are free.
      </li>
      {b.signup_coins > 0 && (
        <li>
          New accounts get {b.signup_coins} free sparks once, when the email is confirmed
          {b.signup_days > 0 ? `, valid for ${duration(b.signup_days)}` : "; they don't expire"}.
        </li>
      )}
    </List>
  );
}

/* Terms for buying coins: price, delivery, no auto-renewal, expiry, refunds. Only shown when payments are on;
   prices and the refund rule come from the backend (agent/coins.py), so the page always matches what is charged. */
export function PaidPlanTerms() {
  const b = useLegalInfo().billing;
  if (!b?.enabled || !b.rates) return null;
  return (
    <>
      <H>Sparks, payment, delivery and refunds</H>
      <CoinPrices b={b} />
      <List>
        <li>
          AI features (match scores, tailored resumes, letters, emails, notes, interview practice, recruiter and
          alumni searches, AI answers on application forms) use sparks. Sparks are bought in packs, paid once through Razorpay (UPI, cards, netbanking). Prices include
          applicable taxes unless shown otherwise at checkout.
        </li>
        <li>
          <b>Delivery:</b> sparks are a digital service. They are added to your account immediately after the payment
          succeeds; nothing is shipped.
        </li>
        <li>
          <b>No auto-renewal:</b> nothing is charged again. You buy more sparks only if you choose to.
        </li>
        <li>
          <b>Expiry:</b>{" "}
          {b.purchase_days > 0 ? `bought sparks are valid for ${duration(b.purchase_days)} from purchase` : "bought sparks don't expire"};{" "}
          {b.signup_days > 0 ? `free sparks are valid for ${duration(b.signup_days)}` : "free sparks don't expire"}. Each
          batch keeps its own expiry: buying more doesn&apos;t change the expiry of sparks you already have, and the sparks
          that expire first are used first. Spark prices of AI actions may change, and sparks you hold are then spent at
          the new prices. Sparks have no cash value, can&apos;t be transferred and are not refunded when they expire.
        </li>
        <li>
          <b>Failed AI actions:</b> if an AI action fails, its sparks are returned automatically.
        </li>
        <li>
          <b>No refunds:</b> spark packs are not refundable once bought, used or unused, and there is nothing to
          cancel. If a payment was taken but the sparks weren&apos;t added, or the same order was charged twice, write
          to <Contact /> and we&apos;ll add the sparks or refund that payment to the original payment method (usually
          within 5-7 working days).
        </li>
        <li>
          <b>Fair use:</b> accounts are for one person looking for a job. Automated or scripted use can get an account
          stopped.
        </li>
        <li>Sparks pay for AI features; they don&apos;t change the &quot;No guarantee of jobs or interviews&quot; above.</li>
      </List>
    </>
  );
}
