"use client";

import { Accordion } from "./Accordion";
import { Coins as CoinsIcon, History, ListChecks, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, COINS_EVENT } from "@/lib/api";
import { duration, validity } from "@/lib/coinValidity";
import type { BillingStatus, CoinKind, CoinMove, CoinPack, CoinSummary } from "@/lib/types";
import { swalError, useToast } from "./Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "./ui";

/* Coins (backend agent/coins.py): the balance, coin packs bought once through Razorpay Checkout (UPI, card,
   netbanking; nothing renews), what each AI action costs, and where the coins went. */

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void };
  }
}

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    document.body.appendChild(s);
  });
}

export const POPULAR_PACK = "c199";
export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Order the actions for the price list: cheapest first, then by name. */
const ORDER: CoinKind[] = ["score", "email", "linkedin_note", "social_post", "form_answer", "cover_letter", "resume_review", "resume",
  "kit", "interview_prep", "people", "warm", "mock_interview"];

/** Load coins + payments, and buy a coin pack with Razorpay Checkout. */
export function useCheckout() {
  const [b, setB] = useState<BillingStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const reload = useCallback(() => api.billing().then(setB).catch((e) => setError(e.message)), []);
  useEffect(() => {
    reload();
    window.addEventListener(COINS_EVENT, reload);
    return () => window.removeEventListener(COINS_EVENT, reload);
  }, [reload]);

  async function buy(item: string) {
    setBusy(item);
    setError(null);
    try {
      await loadCheckout();
      const order = await api.billingOrder(item);
      const rzp = new window.Razorpay!({
        key: order.key_id,
        order_id: order.order_id,
        amount: order.amount,
        currency: order.currency,
        name: "ApplyAlter",
        description: order.label,
        prefill: { name: order.name, email: order.email },
        theme: { color: "#0a0a0a" },
        handler: async (resp: RazorpayResponse) => {
          try {
            setB(await api.billingVerify(resp));
            window.dispatchEvent(new Event(COINS_EVENT));
            toast(`Payment received. ${order.coins.toLocaleString("en-IN")} coins added.`);
          } catch (e) {
            // Money may have left the account here: never just a line on the page.
            swalError(
              `${e instanceof Error ? e.message : "We couldn't confirm the payment."}

If money was taken, your coins are added automatically within a few minutes. Otherwise it is refunded.`,
              "Payment not confirmed yet",
            );
          } finally {
            setBusy(null);
          }
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rzp.on("payment.failed", () => {
        swalError("No money was taken. Try again, or use another payment method.", "Payment didn't go through");
        setBusy(null);
      });
      rzp.open();
    } catch (e) {
      swalError(e instanceof Error ? e.message : "Please try again in a minute.", "Couldn't start the payment");
      setBusy(null);
    }
  }

  return { b, busy, error, buy, reload };
}

/** Shown while the admin hasn't switched payments on: packs are visible but can't be bought yet. */
export function SoonNote() {
  return (
    <div className="mb-2 rounded-xl border border-foreground px-4 py-3 text-sm">
      <b>Buying coins is coming soon.</b> Until then you can use your free coins. Need more right now?{" "}
      <Link href="/contact" className="font-medium underline">
        Contact us
      </Link>
      .
    </div>
  );
}

/** How many full job applications (score + tailored resume + cover letter + email) a number of coins covers. */
export function applicationsFor(coins: number, rates: Record<CoinKind, number>) {
  const one = rates.score + rates.resume + rates.cover_letter + rates.email;
  return one > 0 ? Math.floor(coins / one) : 0;
}

function PackTile({ p, rates, enabled, busy, onBuy }: { p: CoinPack; rates: Record<CoinKind, number>; enabled: boolean; busy: boolean; onBuy: () => void }) {
  const popular = p.code === POPULAR_PACK;
  const apps = applicationsFor(p.coins, rates);
  return (
    <div
      className={`relative flex flex-col rounded-2xl p-5 ${
        popular ? "border-2 border-foreground bg-surface shadow-[var(--shadow-lg)]" : "border border-border bg-surface"
      }`}
    >
      {popular && (
        <span className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-foreground px-3 py-1 text-[11px] font-semibold text-background">
          <Sparkles className="h-3 w-3" /> Most popular
        </span>
      )}
      <h3 className="text-base font-semibold">{p.name}</h3>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tracking-tight">₹{p.price_inr.toLocaleString("en-IN")}</span>
      </div>
      <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
        <CoinsIcon className="h-4 w-4" /> {p.coins.toLocaleString("en-IN")} coins
      </p>
      <p className="mt-1 text-xs text-muted">
        About {apps} full applications (tailored resume + cover letter + email) · ₹{(p.price_inr / p.coins).toFixed(2)} a coin
      </p>
      <div className="mt-5 flex-1" />
      <Button variant={popular ? "primary" : "secondary"} className="w-full" loading={busy} disabled={!enabled} onClick={onBuy}>
        {enabled ? `Buy ${p.coins.toLocaleString("en-IN")} coins` : "Coming soon"}
      </Button>
    </div>
  );
}

/** The free start every account gets: welcome coins, and everything without AI free for good. */
function FreeTile({ b }: { b: BillingStatus }) {
  const got = b.lots.some((l) => l.source === "signup") || b.history.some((h) => h.kind === "signup");
  return (
    <div className="relative flex flex-col rounded-2xl border border-dashed border-border bg-surface p-5">
      <h3 className="text-base font-semibold">Free</h3>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tracking-tight">₹0</span>
      </div>
      {b.signup_coins > 0 && (
        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
          <CoinsIcon className="h-4 w-4" /> {b.signup_coins.toLocaleString("en-IN")} welcome coins
        </p>
      )}
      <ul className="mt-2 space-y-1 text-xs text-muted">
        {b.signup_coins > 0 && (
          <li>
            Once, after you confirm your email · {validity(b.signup_days)} · about {applicationsFor(b.signup_coins, b.coins.rates)} full applications
          </li>
        )}
        <li>Job search, tracker, follow-ups and the extension are always free</li>
      </ul>
      <div className="mt-5 flex-1" />
      <Button variant="secondary" className="w-full" disabled>
        {got ? "Welcome coins added" : "Included with your account"}
      </Button>
    </div>
  );
}

/** The free start and every coin pack side by side. */
export function PackGrid({ b, busy, buy }: { b: BillingStatus; busy: string | null; buy: (item: string) => void }) {
  return (
    <div className={`grid gap-4 pt-3 sm:grid-cols-2 ${b.packs.length === 3 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
      <FreeTile b={b} />
      {b.packs.map((p) => (
        <PackTile key={p.code} p={p} rates={b.coins.rates} enabled={b.enabled} busy={busy === p.code} onBuy={() => buy(p.code)} />
      ))}
    </div>
  );
}

/** What each AI action costs. Everything not listed (search, tracker, follow-ups, saved results) is free. */
export function RatesList({ c, interviewPrepEnabled = false }: { c: Pick<CoinSummary, "rates" | "labels">; interviewPrepEnabled?: boolean }) {
  const kinds = ORDER.filter((k) => k in c.rates);
  return (
    <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
      {kinds.map((k) => {
        const soon = !interviewPrepEnabled && (k === "interview_prep" || k === "mock_interview");
        return (
          <li key={k} className="flex items-center justify-between gap-3 border-b border-border/60 py-1.5">
            <span className={soon ? "text-muted" : ""}>{c.labels[k]}</span>
            {soon ? (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted">Coming soon</span>
            ) : (
              <span className="font-semibold tabular-nums">
                {c.rates[k]} coin{c.rates[k] === 1 ? "" : "s"}
              </span>
            )}
          </li>
        );
      })}
      <li className="flex items-center justify-between gap-3 py-1.5 text-muted sm:col-span-2">
        <span>Job search, tracker, follow-ups, saved recruiters, scam check, extension</span>
        <span className="font-semibold">Free</span>
      </li>
    </ul>
  );
}

/** The balance, what expires soon, and the batches of coins by expiry (soonest first, the order they are spent in). */
export function BalanceCard({ b }: { b: BillingStatus }) {
  const c = b.coins;
  if (c.admin) return <p className="text-sm text-muted">You&apos;re an admin: AI actions don&apos;t cost you coins.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <p className="text-xs text-muted">Balance</p>
          <p className="flex items-center gap-2 text-4xl font-semibold tracking-tight tabular-nums">
            <CoinsIcon className="h-8 w-8" /> {c.balance.toLocaleString("en-IN")}
          </p>
        </div>
        <p className="pb-1 text-sm text-muted">
          About {applicationsFor(c.balance, c.rates)} full applications
          {c.expiring_soon > 0 && c.expiring_at && (
            <>
              {" · "}
              <b className="text-foreground">
                {c.expiring_soon} expire on {fmtDay(c.expiring_at)}
              </b>
            </>
          )}
        </p>
      </div>
      {b.lots.length > 0 && (
        <div className="overflow-x-auto">
          <table className="rtable w-full min-w-[420px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 font-medium">Coins</th>
                <th className="py-1.5 font-medium">From</th>
                <th className="py-1.5 text-right font-medium">Valid until</th>
              </tr>
            </thead>
            <tbody>
              {b.lots.map((l) => (
                <tr key={l.id} className="border-t border-border">
                  <td className="rt-main py-1.5 tabular-nums">
                    {l.remaining.toLocaleString("en-IN")} <span className="text-muted">of {l.coins.toLocaleString("en-IN")}</span>
                  </td>
                  <td data-label="From" className="py-1.5">{{ signup: "Welcome coins", purchase: "Bought", admin: "From ApplyAlter", reward: "Problem report bonus" }[l.source]}</td>
                  <td data-label="Valid until" className="py-1.5 text-right">{l.expires_at ? fmtDay(l.expires_at) : "Never expires"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-xs text-muted">Each batch keeps its own expiry. Coins that expire first are used first.</p>
        </div>
      )}
    </div>
  );
}

/** Where the coins went (and came from). */
export function CoinHistory({ rows }: { rows: CoinMove[] }) {
  const [kindFilter, setKindFilter] = useState<"all" | "added" | "spent" | "refunded">("all");
  if (!rows.length) return <p className="text-sm text-muted">Nothing yet.</p>;
  const shown = rows.filter((r) => {
    if (kindFilter === "added") return r.delta > 0 && !r.refunded;
    if (kindFilter === "spent") return r.delta < 0;
    if (kindFilter === "refunded") return r.refunded || r.kind === "refund";
    return true;
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">
        {(
          [
            { id: "all", label: `All (${rows.length})` },
            { id: "added", label: "Added (+)" },
            { id: "spent", label: "Spent (−)" },
            { id: "refunded", label: "Returned" },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setKindFilter(f.id)}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${kindFilter === f.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted">No matching entries.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="rtable w-full min-w-[480px] text-sm">
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-border first:border-t-0">
                  <td data-label="When" className="py-2 pr-3 text-xs text-muted whitespace-nowrap">{fmtWhen(r.created_at)}</td>
                  <td className="rt-main py-2 pr-3">
                    <span className={r.refunded ? "line-through text-muted" : ""}>{r.label}</span>
                    {r.job_id && r.job_title && (
                      <Link href={`/jobs/${r.job_id}`} className="ml-1.5 text-xs text-muted underline">
                        {r.job_title}
                        {r.job_company ? `, ${r.job_company}` : ""}
                      </Link>
                    )}
                    {r.refunded && <span className="ml-1.5 text-xs text-muted">(returned)</span>}
                  </td>
                  <td data-label="Coins" className={`py-2 text-right font-semibold tabular-nums ${r.delta > 0 ? "" : "text-muted"}`}>
                    {r.delta > 0 ? `+${r.delta}` : r.delta}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** The whole coins section: balance, packs, prices, history. Used on the Account page. */
export function CoinsSection() {
  const { b, busy, error, buy } = useCheckout();
  if (!b) return <Skeleton className="h-96 !rounded-2xl" />;
  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle icon={<CoinsIcon className="h-4 w-4" />}>Your coins</SectionTitle>
        <BalanceCard b={b} />
      </Card>

      <div className="space-y-3">
        {!b.coins.admin && (
          <Accordion
            id="buy"
            defaultOpen={b.coins.balance < (b.coins.rates.resume ?? 3) * 3}
            icon={<CoinsIcon />}
            title="Buy coins"
            desc="One payment by UPI, card or netbanking. Nothing renews."
          >
            <p className="text-sm text-muted">
              {b.purchase_days > 0
                ? `Bought coins stay valid for ${duration(b.purchase_days)}; buying more doesn't change the expiry of coins you already have.`
                : "Bought coins never expire: use them whenever you like."}
            </p>
            {!b.enabled && (
              <div className="mt-3">
                <SoonNote />
              </div>
            )}
            <PackGrid b={b} busy={busy} buy={buy} />
            <p className="mt-4 text-xs text-muted">
              Refund within {b.refund_hours} hours if you used less than {b.refund_max_use_pct}% of the coins you bought.{" "}
              <Link href="/refund-policy" className="underline">
                Refund policy
              </Link>{" "}
              ·{" "}
              <Link href="/terms" className="underline">
                Terms
              </Link>
            </p>
            <ErrorBox message={error} />
          </Accordion>
        )}

        <Accordion id="rates" icon={<ListChecks />} title="What each AI action costs" desc="If an AI action fails, its coins come back">
          <RatesList c={b.coins} interviewPrepEnabled={Boolean(b.interview_prep_enabled)} />
        </Accordion>

        <Accordion id="history" icon={<History />} title="Coin history" desc="Every coin added or used">
          <CoinHistory rows={b.history} />
        </Accordion>
      </div>
    </div>
  );
}
