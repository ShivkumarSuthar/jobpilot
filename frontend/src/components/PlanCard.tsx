"use client";

import { Check, Crown } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { BillingStatus } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, Card, ErrorBox, SectionTitle } from "./ui";

/* Free vs Pro, and buying a Pro pass with Razorpay Checkout (UPI, cards, netbanking). Hidden until the admin
   switches payments on. Nothing renews automatically. */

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

export function PlanCard() {
  const [b, setB] = useState<BillingStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.billing().then(setB).catch(() => {});
  }, []);

  if (!b || (!b.enabled && !b.pro)) return null;
  const until = b.pro_until ? new Date(b.pro_until).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "";

  async function buy() {
    setBusy(true);
    setError(null);
    try {
      await loadCheckout();
      const order = await api.billingOrder();
      const rzp = new window.Razorpay!({
        key: order.key_id,
        order_id: order.order_id,
        amount: order.amount,
        currency: order.currency,
        name: "JobPilot",
        description: `Pro for ${order.days} days`,
        prefill: { name: order.name, email: order.email },
        theme: { color: "#0a0a0a" },
        handler: async (resp: RazorpayResponse) => {
          try {
            setB(await api.billingVerify(resp));
            toast("Payment received. Pro is on!");
          } catch (e) {
            setError(e instanceof Error ? e.message : "Couldn't confirm the payment");
          } finally {
            setBusy(false);
          }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rzp.on("payment.failed", () => {
        setError("The payment didn't go through. No money was taken; try again or use another method.");
        setBusy(false);
      });
      rzp.open();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the payment");
      setBusy(false);
    }
  }

  const rows: [string, number, number][] = [
    ["AI job searches a day", b.free.runs, b.pro_limits.runs],
    ["Tailored resumes, letters & scores a day", b.free.docs, b.pro_limits.docs],
    ["Recruiter & referral searches a day", b.free.people, b.pro_limits.people],
  ];

  return (
    <Card>
      <SectionTitle icon={<Crown className="h-4 w-4" />}>
        Your plan
        <span className="rounded-full bg-foreground px-2 py-0.5 text-xs font-semibold text-background">{b.pro ? "Pro" : "Free"}</span>
      </SectionTitle>
      {b.pro && <p className="-mt-2 mb-4 text-sm text-muted">Pro until {until}. Nothing renews automatically.</p>}

      <div className="overflow-hidden rounded-xl border border-border text-sm">
        <div className="grid grid-cols-[1fr_64px_64px] bg-surface-2 px-4 py-2 text-xs font-semibold text-muted uppercase">
          <span />
          <span className="text-center">Free</span>
          <span className="text-center">Pro</span>
        </div>
        {rows.map(([label, free, pro]) => (
          <div key={label} className="grid grid-cols-[1fr_64px_64px] border-t border-border px-4 py-2.5">
            <span>{label}</span>
            <span className="text-center tabular-nums text-muted">{free}</span>
            <span className="text-center font-semibold tabular-nums">{pro}</span>
          </div>
        ))}
        <div className="grid grid-cols-[1fr_64px_64px] border-t border-border px-4 py-2.5">
          <span>Job search, tracker, follow-ups, job sites, interview prompts</span>
          <span className="flex justify-center"><Check className="h-4 w-4" /></span>
          <span className="flex justify-center"><Check className="h-4 w-4" /></span>
        </div>
      </div>

      {b.enabled && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" loading={busy} onClick={buy}>
            <Crown className="h-4 w-4" /> {b.pro ? `Add ${b.days} more days` : "Get Pro"}: ₹{b.price_inr}
          </Button>
          <span className="text-xs text-muted">
            One payment for {b.days} days, by UPI, card or netbanking. No auto-renewal.
            {b.refund_days > 0 && ` Full refund if you ask within ${b.refund_days} days.`}{" "}
            <Link href="/terms" className="underline">
              Terms
            </Link>
          </span>
        </div>
      )}
      <ErrorBox message={error} />
    </Card>
  );
}
