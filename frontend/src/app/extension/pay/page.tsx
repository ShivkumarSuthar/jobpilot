"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CUSTOM, useCheckout } from "@/components/Coins";
import { Button } from "@/components/ui";
import { sparks } from "@/lib/sparks";

/* The extension's "Buy" opens this page in a new tab: Chrome extensions can't run Razorpay's checkout script, so
   the payment runs here, with the very same Razorpay Checkout, order and verification as the website (useCheckout).
   ?item=<pack> or ?item=custom&sparks=<n>. The checkout opens by itself. When it's over (paid, or "Go back") the
   page sets #back: the panel watches this tab, closes it and returns the user to the tab they came from. A page
   can't close a tab the extension opened, so window.close() is only a fallback for an old popup window. */

function goBack() {
  window.location.hash = "back";
  window.close();
}

export default function ExtensionPayPage() {
  const [paid, setPaid] = useState<number | null>(null);
  const [opened, setOpened] = useState(false);
  const { b, busy, buy } = useCheckout((n) => setPaid(n));
  const started = useRef(false);
  const [item, setItem] = useState<string | null>(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setItem(q.get("item"));
    setCount(Number(q.get("sparks") || 0));
  }, []);

  const pack = b?.packs.find((p) => p.code === item);
  const valid = !!b && (item === CUSTOM ? !!b.custom?.enabled && count > 0 : !!pack);
  const what = item === CUSTOM ? sparks(count) : pack ? `${pack.name} · ${sparks(pack.coins)} · ₹${pack.price_inr}` : "";

  function start() {
    if (!item) return;
    setOpened(true);
    void buy(item, item === CUSTOM ? count : undefined);
  }

  useEffect(() => {
    if (!b || started.current || !valid || !b.enabled) return;
    started.current = true;
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the order details are known
  }, [b, valid]);

  useEffect(() => {
    if (paid == null) return;
    const t = setTimeout(goBack, 2000); // the panel also returns once it sees the new balance
    return () => clearTimeout(t);
  }, [paid]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
      {paid != null ? (
        <>
          <CheckCircle2 className="h-12 w-12 text-success" aria-hidden="true" />
          <h1 className="text-xl font-semibold">{sparks(paid)} added</h1>
          <p className="text-sm text-muted">Payment received. Taking you back to your job…</p>
          <Button variant="secondary" onClick={goBack}>
            Go back now
          </Button>
        </>
      ) : !b ? (
        <Loader2 className="h-8 w-8 animate-spin text-muted" aria-label="Loading" />
      ) : !b.enabled ? (
        <p className="text-sm">Buying sparks isn&apos;t open yet. Check back soon.</p>
      ) : !valid ? (
        <p className="text-sm">This payment link isn&apos;t valid any more. Go back to the extension and press Buy again.</p>
      ) : (
        <>
          <h1 className="text-lg font-semibold">Buy sparks</h1>
          <p className="text-sm text-muted">{what}</p>
          {busy ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening the payment…
            </p>
          ) : (
            <>
              {opened && <p className="text-sm">The payment was closed. No money was taken.</p>}
              <div className="flex gap-2">
                <Button variant="primary" onClick={start}>
                  {opened ? "Pay again" : "Pay"}
                </Button>
                <Button variant="secondary" onClick={goBack}>
                  Go back
                </Button>
              </div>
            </>
          )}
          <p className="text-xs text-muted">UPI, cards or net banking through Razorpay. One payment, nothing renews.</p>
        </>
      )}
    </main>
  );
}
