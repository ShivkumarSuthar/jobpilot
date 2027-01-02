"use client";

import { sparks } from "@/lib/sparks";
import { Gift } from "lucide-react";
import { useState } from "react";
import { api, COINS_EVENT } from "@/lib/api";
import type { DailyCoins } from "@/lib/types";
import { useToast } from "./Toast";

const DAY = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" });

function nextDayName(iso: string): string {
  return DAY.format(new Date(`${iso}T12:00:00+05:30`));
}

/** Collect today's daily coins (backend coins.claim_daily). Refreshes every coin balance on the page after. */
function useClaim() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function claim() {
    setBusy(true);
    try {
      const r = await api.claimDailyCoins();
      toast(
        r.bonus
          ? `+${sparks(r.coins)}, and +${r.bonus} streak bonus for ${r.daily.streak_days} days in a row!`
          : `+${sparks(r.coins)} collected. ${r.daily.streak_days - r.daily.streak_progress} more weekday${r.daily.streak_days - r.daily.streak_progress === 1 ? "" : "s"} for the +${r.daily.bonus} bonus.`,
      );
      // Paid back what was owed (an AI action that cost more than the balance): say so, with why.
      if (r.repaid)
        toast(
          `${sparks(r.repaid)} of it paid back what you owed from an AI action that cost more than you had. ${r.owed ? `${sparks(r.owed)} still owed.` : "All paid back."}`,
        );
      window.dispatchEvent(new Event(COINS_EVENT));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't collect the sparks", "error");
    } finally {
      setBusy(false);
    }
  }
  return { claim, busy };
}

/* Top bar: a small "+5" button, only while today's coins (Monday to Friday) are waiting. It glows gently so a
   gift put off with "Later" (DailyGift) isn't forgotten. */
export function DailyCoinsPill({ daily }: { daily: DailyCoins | null | undefined }) {
  const { claim, busy } = useClaim();
  if (!daily?.available) return null;
  return (
    <button
      type="button"
      onClick={() => void claim()}
      disabled={busy}
      title={`Collect today's ${sparks(daily.coins)}, free`}
      className="gift-pulse focus-ring inline-flex h-9 items-center gap-1.5 rounded-[12px] bg-[var(--mint)] px-3 text-[13px] font-bold text-[var(--foreground)] transition hover:brightness-95 disabled:opacity-60"
    >
      <Gift className="h-4 w-4" aria-hidden /> +{daily.coins}
      <span className="sr-only">sparks, collect today&apos;s daily sparks</span>
    </button>
  );
}

/* Account page: today's coins and the streak as dots (e.g. 3 of 5), weekends explained. */
export function DailyCoinsCard({ daily }: { daily: DailyCoins | null | undefined }) {
  const { claim, busy } = useClaim();
  if (!daily?.enabled) return null;
  const left = daily.streak_days - daily.streak_progress;
  return (
    <div className="rounded-[20px] border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-semibold">
            <Gift className="h-4 w-4" aria-hidden /> Daily sparks
          </p>
          <p className="mt-1 text-sm text-muted">
            {sparks(daily.coins)} free every weekday (Monday to Friday)
            {daily.bonus > 0 && <>, plus {sparks(daily.bonus)} bonus for {daily.streak_days} weekdays in a row</>}.
            {daily.days_valid > 0 && <> They last {daily.days_valid} days.</>}
          </p>
        </div>
        {daily.available ? (
          <button
            type="button"
            onClick={() => void claim()}
            disabled={busy}
            className="focus-ring inline-flex h-9 items-center rounded-[12px] bg-[var(--deep)] px-4 text-sm font-semibold text-white disabled:opacity-60"
          >
            Collect +{daily.coins}
          </button>
        ) : (
          <span className="text-sm text-muted">
            {daily.weekend ? "No daily sparks at weekends. " : "Collected today. "}
            Next: {nextDayName(daily.next_claim)}
          </span>
        )}
      </div>
      {daily.bonus > 0 && (
        <div className="mt-4">
          <div className="flex gap-1.5" aria-label={`Streak: ${daily.streak_progress} of ${daily.streak_days} weekdays`}>
            {Array.from({ length: daily.streak_days }, (_, i) => (
              <span
                key={i}
                className={`h-2 flex-1 rounded-full ${i < daily.streak_progress ? "bg-[var(--deep)]" : "bg-surface-2"}`}
              />
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted">
            {daily.streak_progress === daily.streak_days
              ? `Streak done: +${daily.bonus} bonus collected.`
              : `${daily.streak_progress} of ${daily.streak_days} weekdays. ${left} more for +${daily.bonus} bonus. Missing a weekday starts again; weekends don't count.`}
          </p>
        </div>
      )}
    </div>
  );
}
