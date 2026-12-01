"use client";

import { duration } from "@/lib/coinValidity";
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
          <b>{p.name}</b>: ₹{p.price_inr} for {p.coins.toLocaleString("en-IN")} coins
        </li>
      ))}
      <li>
        What each AI action costs:{" "}
        {kinds.map((k) => `${b.labels[k] ?? k} ${b.rates[k]} coin${b.rates[k] === 1 ? "" : "s"}`).join(", ")}. Job
        search, the tracker, follow-ups and saved results are free.
      </li>
      {b.signup_coins > 0 && (
        <li>
          New accounts get {b.signup_coins} free coins once, when the email is confirmed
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
      <H>Coins, payment, delivery and refunds</H>
      <CoinPrices b={b} />
      <List>
        <li>
          AI features (match scores, tailored resumes, letters, emails, notes, interview practice, recruiter and
          alumni searches, AI answers on application forms) use coins. Coins are bought in packs, paid once through Razorpay (UPI, cards, netbanking). Prices include
          applicable taxes unless shown otherwise at checkout.
        </li>
        <li>
          <b>Delivery:</b> coins are a digital service. They are added to your account immediately after the payment
          succeeds; nothing is shipped.
        </li>
        <li>
          <b>No auto-renewal:</b> nothing is charged again. You buy more coins only if you choose to.
        </li>
        <li>
          <b>Expiry:</b>{" "}
          {b.purchase_days > 0 ? `bought coins are valid for ${duration(b.purchase_days)} from purchase` : "bought coins don't expire"};{" "}
          {b.signup_days > 0 ? `free coins are valid for ${duration(b.signup_days)}` : "free coins don't expire"}. Each
          batch keeps its own expiry: buying more doesn&apos;t change the expiry of coins you already have, and the coins
          that expire first are used first. Coin prices of AI actions may change, and coins you hold are then spent at
          the new prices. Coins have no cash value, can&apos;t be transferred and are not refunded when they expire.
        </li>
        <li>
          <b>Failed AI actions:</b> if an AI action fails, its coins are returned automatically.
        </li>
        <li>
          <b>Cancellation and refunds:</b> write to <Contact /> within <b>{b.refund_hours} hours</b> of paying for a
          full refund to the original payment method (usually within 5-7 working days), if you have used less than{" "}
          {b.refund_max_use_pct}% of the coins in that pack. If a payment was taken but the coins weren&apos;t added,
          write to us and we&apos;ll add them or refund it.
        </li>
        <li>
          <b>Fair use:</b> accounts are for one person looking for a job. Automated or scripted use can get an account
          stopped.
        </li>
        <li>Coins pay for AI features; they don&apos;t change the &quot;No guarantee of jobs or interviews&quot; above.</li>
      </List>
    </>
  );
}
