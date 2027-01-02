"use client";

import { X, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BUY_COINS_EVENT, UPGRADE_EVENT } from "@/lib/api";
import { duration } from "@/lib/coinValidity";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { CustomBuy, PackGrid, useCheckout } from "./Coins";
import { Portal } from "./Portal";
import { buttonClass, EmptyState, ErrorBox, Skeleton } from "./ui";

/* The one place coins are bought. Opens two ways:
   - "need": the backend answered 402 (not enough coins for an AI action). Says why, then the packs.
   - "buy": the user chose to buy (Buy coins on Account, the sidebar's Buy link, or /account#buy).
   Mounted once in the app layout; api.ts fires UPGRADE_EVENT, openBuyCoins() fires BUY_COINS_EVENT. */

type Mode = { kind: "need"; message: string } | { kind: "buy" };

function Packs({ mode, onDone }: { mode: Mode; onDone: () => void }) {
  const { b, busy, error, buy } = useCheckout();
  if (!b) return <Skeleton className="h-64 !rounded-[16px]" />;
  // Nothing can be bought: three prices with dead buttons under them help nobody.
  if (!b.enabled)
    return (
      <EmptyState
        bare
        icon={<Zap className="h-6 w-6" />}
        title="You can't buy sparks yet"
        action={
          <Link href="/contact" onClick={onDone} className={buttonClass("primary", "lg")}>
            Ask us for more
          </Link>
        }
      >
        Payments aren&apos;t open right now. Your free daily sparks keep coming.
      </EmptyState>
    );
  return (
    <>
      <PackGrid b={b} busy={busy} buy={buy} showFree={false} />
      {/* Nothing preset, even after a 402: the user picks how many (user 2026-12-19: nobody buys only the 1 missing) */}
      <CustomBuy b={b} busy={busy} buy={buy} initial={null} />
      <ErrorBox message={error} />
      <p className="mt-5 text-center text-xs leading-relaxed text-muted">
        {b.purchase_days > 0 ? `Bought sparks stay valid for ${duration(b.purchase_days)}.` : "Bought sparks never expire."}{" "}
        <b>All purchases are final: spark packs are not refundable.</b>{" "}
        <Link href="/refund-policy" onClick={onDone} className="underline hover:text-foreground">
          Refund policy
        </Link>
        {mode.kind === "need" && (
          <>
            {" · "}
            <Link href="/account" onClick={onDone} className="underline hover:text-foreground">
              Your sparks
            </Link>
          </>
        )}
      </p>
    </>
  );
}

export function UpgradeModal() {
  const [mode, setMode] = useState<Mode | null>(null);
  const close = () => setMode(null);
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(panel, !!mode);

  useEffect(() => {
    const need = (e: Event) =>
      setMode({ kind: "need", message: (e as CustomEvent<string>).detail || "You don't have enough sparks for this." });
    const wantBuy = () => setMode({ kind: "buy" });
    // /account#buy (old links, the sidebar's Buy): open the popup, then drop the hash so a reload doesn't reopen it
    const fromHash = () => {
      if (window.location.hash !== "#buy") return;
      setMode({ kind: "buy" });
      history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    fromHash();
    window.addEventListener(UPGRADE_EVENT, need);
    window.addEventListener(BUY_COINS_EVENT, wantBuy);
    window.addEventListener("hashchange", fromHash);
    return () => {
      window.removeEventListener(UPGRADE_EVENT, need);
      window.removeEventListener(BUY_COINS_EVENT, wantBuy);
      window.removeEventListener("hashchange", fromHash);
    };
  }, []);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMode(null);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [mode]);

  if (!mode) return null;
  return (
    <Portal>
      <div
        className="modal-backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-title"
        onClick={close}
      >
        {/* phones: a sheet from the bottom; larger screens: a centred window */}
        <div
          ref={panel}
          className="modal-panel-in flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-[20px] border border-border bg-surface shadow-[var(--shadow-lg)] sm:rounded-[20px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <h2 id="upgrade-title" className="text-lg font-semibold tracking-tight">
                {mode.kind === "need" ? "Get more sparks to keep going" : "Buy sparks"}
              </h2>
              <p className="mt-0.5 text-sm text-muted">
                {mode.kind === "need" ? mode.message : "One payment by UPI, card or netbanking. No subscription."}
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              className="focus-ring -mr-1.5 rounded-[12px] p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
            <Packs mode={mode} onDone={close} />
          </div>
        </div>
      </div>
    </Portal>
  );
}
