"use client";

import { Crown, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { UPGRADE_EVENT } from "@/lib/api";
import { PlanGrid, SoonNote, useCheckout } from "./PlanCard";
import { ErrorBox, Skeleton } from "./ui";

/* Opens when the backend answers 402 (a feature isn't in the user's plan, or it is used up): says why and shows
   the plans to buy right there. Mounted once in the app layout; api.ts fires the event. */

function Plans({ onDone }: { onDone: () => void }) {
  const { b, busy, error, buy } = useCheckout();
  if (!b) return <Skeleton className="h-80 !rounded-2xl" />;
  return (
    <>
      {!b.enabled && <SoonNote />}
      <PlanGrid b={b} busy={busy} buy={buy} showFree={false} />
      <ErrorBox message={error} />
      <p className="mt-4 text-center text-xs text-muted">
        One payment by UPI, card or netbanking. Nothing renews automatically.{" "}
        <Link href="/settings#billing" onClick={onDone} className="underline">
          See your plan and usage
        </Link>
      </p>
    </>
  );
}

export function UpgradeModal() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const open = (e: Event) => setMessage((e as CustomEvent<string>).detail || "This is part of the paid plans.");
    window.addEventListener(UPGRADE_EVENT, open);
    return () => window.removeEventListener(UPGRADE_EVENT, open);
  }, []);

  useEffect(() => {
    if (!message) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMessage(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [message]);

  if (!message) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-title"
      onClick={() => setMessage(null)}
    >
      <div className="card w-full max-w-5xl p-6" style={{ boxShadow: "var(--shadow-lg)" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
              <Crown className="h-[18px] w-[18px]" />
            </span>
            <div>
              <h2 id="upgrade-title" className="text-lg font-semibold">
                Choose a plan to keep going
              </h2>
              <p className="mt-0.5 text-sm text-muted">{message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="focus-ring rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-4">
          <Plans onDone={() => setMessage(null)} />
        </div>
      </div>
    </div>
  );
}
