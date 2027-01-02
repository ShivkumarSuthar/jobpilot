"use client";

import { Loader2, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CUSTOM, useCheckout } from "@/components/Coins";
import { ResultCard, SmallPage } from "@/components/ResultCard";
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
  const { b, busy, error: failed, unsure, buy } = useCheckout((n) => setPaid(n));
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

  const back = (variant: "primary" | "secondary") => (
    <Button variant={variant} size="lg" className="w-full" onClick={goBack}>
      Go back to my job
    </Button>
  );

  let card;
  if (paid != null)
    card = (
      <ResultCard tone="done" title={`${sparks(paid)} added`} action={back("secondary")}>
        Payment received. Taking you back to your job.
      </ResultCard>
    );
  else if (unsure)
    card = (
      <ResultCard tone="wait" title="Payment not confirmed yet" action={back("primary")}>
        If money was taken, your sparks are added by themselves within a few minutes. Otherwise it is refunded. You
        don&apos;t need to pay again.
      </ResultCard>
    );
  else if (!b)
    card = failed ? (
      <ResultCard
        tone="stopped"
        title="The payment page didn't open"
        action={
          <>
            <Button variant="primary" size="lg" className="w-full" onClick={() => window.location.reload()}>
              Try again
            </Button>
            {back("secondary")}
          </>
        }
      >
        Nothing was paid.
      </ResultCard>
    ) : (
      <ResultCard icon={Loader2} title="Getting your order ready" className="[&_svg]:animate-spin">
        This takes a second.
      </ResultCard>
    );
  else if (!b.enabled)
    card = (
      <ResultCard icon={Zap} title="You can't buy sparks yet" action={back("primary")}>
        Payments aren&apos;t open right now. Your free daily sparks keep coming.
      </ResultCard>
    );
  else if (!valid)
    card = (
      <ResultCard tone="stopped" title="This payment link is old" action={back("primary")}>
        Nothing was paid. Go back to ApplyAlter on the job page and press Buy again.
      </ResultCard>
    );
  else
    card = (
      <ResultCard
        icon={Zap}
        title={opened && !busy ? "Payment closed" : "Buy sparks"}
        action={
          <>
            <Button variant="primary" size="lg" className="w-full" loading={!!busy} onClick={start}>
              {busy ? "Opening the payment" : opened ? "Try again" : "Pay"}
            </Button>
            {!busy && back("secondary")}
          </>
        }
        more="UPI, cards or net banking through Razorpay. One payment, nothing renews."
      >
        {opened && !busy && <p>No money was taken.</p>}
        <p className="font-semibold text-foreground">{what}</p>
      </ResultCard>
    );
  return <SmallPage>{card}</SmallPage>;
}
