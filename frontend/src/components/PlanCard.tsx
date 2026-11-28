"use client";

import { Check, Crown, Lock, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { BillingStatus, Counter, Limits, PackInfo, PlanInfo, PlanQuote } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "./ui";

/* Plans and passes (backend agent/plans.py): the user's plan with what is left, every plan to buy or upgrade
   to, and add-on packs. Paid once by UPI, card or netbanking through Razorpay Checkout; nothing renews. */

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

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
export const POPULAR = "sprint";

/** Load billing status and buy an item (plan or pack) with Razorpay Checkout. */
export function useCheckout() {
  const [b, setB] = useState<BillingStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const reload = useCallback(() => api.billing().then(setB).catch((e) => setError(e.message)), []);
  useEffect(() => {
    reload();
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
        description: order.days ? `${order.label}: ${order.days} days` : order.label,
        prefill: { name: order.name, email: order.email },
        theme: { color: "#0a0a0a" },
        handler: async (resp: RazorpayResponse) => {
          try {
            setB(await api.billingVerify(resp));
            toast(`Payment received. ${order.label} is on!`);
          } catch (e) {
            setError(e instanceof Error ? e.message : "Couldn't confirm the payment");
          } finally {
            setBusy(null);
          }
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rzp.on("payment.failed", () => {
        setError("The payment didn't go through. No money was taken; try again or use another method.");
        setBusy(null);
      });
      rzp.open();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the payment");
      setBusy(null);
    }
  }

  return { b, busy, error, buy, reload };
}

function features(p: PlanInfo): { text: string; locked?: boolean }[] {
  const free = p.code === "free";
  return [
    { text: free ? `Today's top ${p.jobs_per_day ?? 20} matching jobs` : "Every matching job" },
    { text: `${p.score_per_day} AI match score${p.score_per_day > 1 ? "s" : ""} a day` },
    {
      text: free
        ? "1 application (lifetime): tailored resume + cover letter + mail"
        : `${p.applications} applications: tailored resume + cover letter + mail`,
    },
    p.practice ? { text: `${p.practice} interview practice (prep pack or mock)` } : { text: "Interview practice", locked: true },
    p.recruiter ? { text: `${p.recruiter} recruiter searches` } : { text: "Recruiter search", locked: true },
    { text: "Tracker, follow-ups, scam check, daily email, extension" },
  ];
}

function PlanTile({
  p,
  quote,
  current,
  enabled,
  busy,
  onBuy,
}: {
  p: PlanInfo;
  quote: PlanQuote | null;
  current: Limits | null;
  enabled: boolean;
  busy: boolean;
  onBuy: () => void;
}) {
  const popular = p.code === POPULAR;
  const isCurrent = current?.plan.code === p.code;
  const free = p.code === "free";
  const save = quote ? quote.price_paise - quote.amount_paise : 0;
  const perDay = p.days ? Math.round(p.price_inr / p.days) : 0;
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
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{p.name}</h3>
        {isCurrent && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold">Your plan</span>}
      </div>
      <div className="mt-3 flex items-baseline gap-1.5">
        {save > 0 && <span className="text-sm text-muted line-through">₹{p.price_inr}</span>}
        <span className="text-3xl font-semibold tracking-tight">{quote ? rupees(quote.amount_paise) : `₹${p.price_inr}`}</span>
        <span className="text-sm text-muted">{free ? "forever" : `/ ${p.days} days`}</span>
      </div>
      <p className="mt-1 h-4 text-xs text-muted">
        {quote && quote.credit_paise > 0
          ? `${rupees(quote.credit_paise)} credit from your current pass`
          : quote && quote.discount_paise > 0
            ? `${rupees(quote.discount_paise)} off for renewing in a row`
            : perDay
              ? `About ₹${perDay} a day`
              : ""}
      </p>
      <ul className="mt-4 flex-1 space-y-2 border-t border-border pt-4 text-sm">
        {features(p).map((f) => (
          <li key={f.text} className={`flex gap-2 ${f.locked ? "text-muted" : ""}`}>
            {f.locked ? <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{f.text}</span>
          </li>
        ))}
      </ul>
      {!free && (
        <div className="mt-5">
          <Button
            variant={popular ? "primary" : "secondary"}
            className="w-full"
            loading={busy}
            disabled={!enabled}
            onClick={onBuy}
          >
            {!enabled
              ? "Payments open soon"
              : isCurrent
                ? `Add ${p.days} more days`
                : quote?.starts_now === false
                  ? "Buy (starts after your pass)"
                  : current && current.plan.code !== "free"
                    ? `Upgrade to ${p.name}`
                    : `Get ${p.name}`}
          </Button>
          {quote && !quote.starts_now && enabled && (
            <p className="mt-1.5 text-center text-[11px] text-muted">Starts {fmtDate(quote.starts_at)}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Shown while the admin hasn't switched payments on: the plans are visible but can't be bought yet. */
export function SoonNote() {
  return (
    <div className="mb-2 rounded-xl border border-foreground px-4 py-3 text-sm">
      <b>Paid plans open soon.</b> Until then you can keep using everything in the free plan. Need more right now?{" "}
      <Link href="/contact" className="font-medium underline">
        Contact us
      </Link>
      .
    </div>
  );
}

/** Free + every plan this user can buy, side by side. */
export function PlanGrid({
  b,
  busy,
  buy,
  showFree = true,
}: {
  b: BillingStatus;
  busy: string | null;
  buy: (item: string) => void;
  showFree?: boolean;
}) {
  const tiles = [...(showFree ? [{ ...b.free, quote: null }] : []), ...b.plans];
  return (
    <div className={`grid gap-4 pt-3 sm:grid-cols-2 ${tiles.length >= 4 ? "xl:grid-cols-4" : "lg:grid-cols-3"}`}>
      {tiles.map((p) => (
        <PlanTile
          key={p.code}
          p={p}
          quote={p.quote}
          current={b.current}
          enabled={b.enabled}
          busy={busy === p.code}
          onBuy={() => buy(p.code)}
        />
      ))}
    </div>
  );
}

function Meter({ label, c, hint }: { label: string; c: Counter; hint?: string }) {
  const locked = c.limit === 0;
  const pct = locked ? 0 : Math.min(100, (c.used / Math.max(1, c.limit)) * 100);
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted">{label}</span>
        <span className="font-semibold tabular-nums">
          {locked ? (
            <span className="inline-flex items-center gap-1 text-muted">
              <Lock className="h-3.5 w-3.5" /> Paid plans
            </span>
          ) : (
            `${Math.max(0, c.limit - c.used)} left`
          )}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-foreground transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-muted">{locked ? "Not in the free plan" : `${c.used} of ${c.limit} used${hint ? ` · ${hint}` : ""}`}</p>
    </div>
  );
}

/** What's left in the user's plan. */
export function PlanUsage({ u }: { u: Limits }) {
  if (u.admin) {
    return <p className="text-sm text-muted">You&apos;re an admin: no plan limits apply to your account.</p>;
  }
  const s = u.score;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Meter
        label="AI match scores today"
        // pack scores used today are already out of extra_left, so add them back to today's total
        c={{ used: s.used_today, limit: s.per_day + s.extra_left + Math.max(0, s.used_today - s.per_day) }}
        hint={s.extra ? `+${s.extra_left} from packs` : "resets at midnight"}
      />
      <Meter label="Applications" c={u.applications} hint={u.plan.code === "free" ? "lifetime" : "this pass"} />
      <Meter label="Interview practice" c={u.practice} hint="this pass" />
      <Meter label="Recruiter searches" c={u.recruiter} hint="this pass" />
    </div>
  );
}

function PackRow({ packs, enabled, busy, buy }: { packs: PackInfo[]; enabled: boolean; busy: string | null; buy: (i: string) => void }) {
  if (!packs.length) return null;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-semibold">Need a little more?</h3>
      <p className="mt-0.5 text-xs text-muted">Add-on packs last until your current pass ends.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {packs.map((k) => (
          <Button key={k.code} size="sm" loading={busy === k.code} disabled={!enabled} onClick={() => buy(k.code)}>
            <Plus className="h-3.5 w-3.5" /> {k.name.replace(/^\+/, "")} · ₹{k.price_inr}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function PlanCard() {
  const { b, busy, error, buy } = useCheckout();

  if (!b) return <Skeleton className="h-96 !rounded-2xl" />;
  const u = b.current;
  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle
          icon={<Crown className="h-4 w-4" />}
          aside={
            <span className="rounded-full bg-foreground px-2.5 py-0.5 text-xs font-semibold text-background">{u.plan.name}</span>
          }
        >
          Your plan
        </SectionTitle>
        <p className="-mt-2 mb-4 text-sm text-muted">
          {u.pass
            ? `${u.plan.name} until ${fmtDate(u.pass.ends_at)} (${u.pass.days_left} day${u.pass.days_left === 1 ? "" : "s"} left). Nothing renews automatically.`
            : "You're on the free plan. Jobs, tracker and follow-ups are always free."}
          {u.upcoming.length > 0 &&
            ` Next: ${u.upcoming.map((x) => `${x.plan} from ${fmtDate(x.starts_at)}`).join(", ")}.`}
        </p>
        <PlanUsage u={u} />
        <PackRow packs={b.packs} enabled={b.enabled} busy={busy} buy={buy} />
      </Card>

      <div>
        <h2 className="text-[15px] font-semibold">Plans</h2>
        <p className="mt-1 text-sm text-muted">
          One payment by UPI, card or netbanking. No auto-renewal. A bigger plan starts at once and the unused part of your
          pass is taken off its price.
        </p>
        {!b.enabled && <div className="mt-3"><SoonNote /></div>}
        <PlanGrid b={b} busy={busy} buy={buy} />
        <p className="mt-4 text-xs text-muted">
          Refund within {b.refund_hours} hours if you used less than {b.refund_max_use_pct}% of the pass.{" "}
          <Link href="/refund-policy" className="underline">
            Refund policy
          </Link>{" "}
          ·{" "}
          <Link href="/terms" className="underline">
            Terms
          </Link>
        </p>
        <ErrorBox message={error} />
      </div>
    </div>
  );
}
