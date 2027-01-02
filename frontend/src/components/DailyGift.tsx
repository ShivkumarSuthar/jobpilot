"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, COINS_EVENT } from "@/lib/api";
import { statsFresh } from "@/lib/statsCache";
import { sparks } from "@/lib/sparks";
import type { DailyCoins } from "@/lib/types";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { useUser } from "./Nav";
import { Portal } from "./Portal";
import { useToast } from "./Toast";

/* Today's daily sparks, handed over as a gift: once a day (Monday to Friday, while today's sparks are waiting) a
   wrapped box pops up after the page has loaded; opening it collects them (backend coins.claim_daily) and counts
   the sparks up. "Later" closes it for today and the top bar's gift button keeps glowing. Users only: the backend
   sends no daily sparks to admins. Mounted once in the app layout. */

// The day (YYYY-MM-DD, India) the popup was last shown to this account in this browser; per account, so a second
// account on the same browser still gets its own gift popup.
const SEEN_KEY = "aa_daily_gift_seen";
const seenKey = (uid: number) => `${SEEN_KEY}:${uid}`;
const SHOW_AFTER_MS = 1200; // let the page appear first

type Claimed = { coins: number; bonus: number; balance: number; daily: DailyCoins; repaid?: number; owed?: number };

function seenToday(uid: number, day: string): boolean {
  try {
    return localStorage.getItem(seenKey(uid)) === day;
  } catch {
    return true; // no storage: never nag on every page load
  }
}

function markSeen(uid: number, day: string) {
  try {
    localStorage.setItem(seenKey(uid), day);
  } catch {
    /* no storage */
  }
}

/* Where each spark flies to when the box opens: evenly round the box, a little uneven so it looks alive. */
const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2;
  const r = 78 + (i % 3) * 18;
  return { dx: Math.round(Math.cos(a) * r), dy: Math.round(Math.sin(a) * r - 20), delay: (i % 4) * 40, big: i % 3 === 0 };
});

function GiftBox({ open }: { open: boolean }) {
  return (
    <div className={`relative mx-auto h-[132px] w-[132px] ${open ? "" : "gift-wiggle"}`} aria-hidden="true">
      {open &&
        SPARKS.map((s, i) => (
          <span
            key={i}
            className="gift-spark absolute top-[46%] left-1/2 -ml-1 rounded-full"
            style={
              {
                "--dx": `${s.dx}px`,
                "--dy": `${s.dy}px`,
                animationDelay: `${s.delay}ms`,
                width: s.big ? 10 : 6,
                height: s.big ? 10 : 6,
                background: i % 2 ? "var(--green)" : "var(--warning)",
              } as React.CSSProperties
            }
          />
        ))}
      <svg viewBox="0 0 132 132" className="h-full w-full overflow-visible">
        {/* box */}
        <rect x="22" y="58" width="88" height="62" rx="10" fill="var(--deep)" />
        <rect x="58" y="58" width="16" height="62" fill="var(--green)" />
        {/* lid + bow: lifts off when opened */}
        <g className={open ? "gift-lid-open" : ""}>
          <rect x="14" y="40" width="104" height="22" rx="8" fill="var(--deep-hover, var(--deep))" />
          <rect x="58" y="40" width="16" height="22" fill="var(--green)" />
          <path d="M66 40c-6-14-26-20-28-8-1 8 14 9 28 8z" fill="var(--green)" />
          <path d="M66 40c6-14 26-20 28-8 1 8-14 9-28 8z" fill="var(--green)" />
        </g>
      </svg>
    </div>
  );
}

/* Counts from 0 up to `to` once `run` turns on (straight to the number when motion is reduced). */
function useCountUp(to: number, run: boolean): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(to);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 800);
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, run]);
  return n;
}

function StreakDots({ done, of }: { done: number; of: number }) {
  return (
    <div className="mx-auto mt-3 flex max-w-[220px] gap-1.5" aria-label={`Streak: ${done} of ${of} weekdays`}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={`h-2 flex-1 rounded-full ${i < done ? "bg-[var(--green)]" : "bg-surface-2"}`} />
      ))}
    </div>
  );
}

export function DailyGift() {
  const router = useRouter();
  const [daily, setDaily] = useState<DailyCoins | null>(null);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState<Claimed | null>(null);
  const openBtn = useRef<HTMLButtonElement>(null);
  const matchesBtn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const user = useUser();
  const uid = user?.id ?? null;
  const needsStep = !!user?.next_step;
  useDialogFocus(panel, show && !!daily, openBtn);
  const total = got ? got.coins + got.bonus : 0;
  const counted = useCountUp(total, !!got);

  // Only show the gift popup once verified, after setup, on a calm visit with no other dialog open.
  useEffect(() => {
    if (uid === null || needsStep) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The top bar asked /stats a moment ago: reuse that answer (statsCache) instead of a second request.
    statsFresh()
      .then((s) => {
        const d = s.coins?.daily;
        if (!s.resume_found || !s.search_reviewed) return;
        if (!d?.available || seenToday(uid, d.next_claim)) return;
        setDaily(d);
        timer = setTimeout(() => {
          if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
          markSeen(uid, d.next_claim);
          setShow(true);
        }, Math.max(SHOW_AFTER_MS, 4500));
      })
      .catch(() => {});
    return () => clearTimeout(timer);
  }, [uid, needsStep]);

  // After opening, the "Open my gift" button is gone: move focus to the next thing to do.
  useEffect(() => {
    if (got) matchesBtn.current?.focus({ preventScroll: true });
  }, [got]);

  const close = () => setShow(false);

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShow(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [show]);

  async function open() {
    setBusy(true);
    try {
      const r = await api.claimDailyCoins();
      setGot(r);
      window.dispatchEvent(new Event(COINS_EVENT)); // the balance in the top bar updates too
    } catch (e) {
      // A verify step was already opened by api.ts; anything else is a popup, never red text in the box.
      if (!(e instanceof ApiError && e.nextStep))
        toast(e instanceof Error ? e.message : "Couldn't open your gift. Try the gift button at the top.", "error");
    } finally {
      setBusy(false);
    }
  }

  if (!show || !daily) return null;
  const bonusToday = daily.bonus > 0 && daily.streak_progress + 1 === daily.streak_days;
  const after = got?.daily;
  const left = after ? after.streak_days - after.streak_progress : 0;

  return (
    <Portal>
      <div
        className="modal-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gift-title"
        onClick={close}
      >
        <div
          ref={panel}
          className="modal-panel-in relative w-full max-w-sm overflow-hidden rounded-[20px] border border-border bg-surface px-6 pt-7 pb-6 text-center shadow-[var(--shadow-lg)]"
          style={{ background: "linear-gradient(170deg, var(--mint) 0%, var(--surface) 55%)" }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={close}
            className="focus-ring absolute top-3 right-3 rounded-[12px] p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => !got && !busy && void open()}
            disabled={busy || !!got}
            className="focus-ring block w-full rounded-[16px] disabled:cursor-default"
            aria-label={got ? "Gift opened" : "Open your gift"}
            tabIndex={-1}
          >
            <GiftBox open={!!got} />
          </button>

          {!got ? (
            <>
              <h2 id="gift-title" className="mt-3 text-[24px] font-semibold tracking-tight">
                Your daily gift is here
              </h2>
              <p className="mt-1.5 text-sm text-muted">
                {bonusToday ? (
                  <>
                    Day {daily.streak_days} of {daily.streak_days} in a row: there&apos;s a{" "}
                    <b className="text-foreground">+{daily.bonus} bonus</b> inside too!
                  </>
                ) : (
                  <>
                    <b className="text-foreground">{sparks(daily.coins)}</b>, free, for showing up today.
                  </>
                )}
              </p>
              {daily.bonus > 0 && <StreakDots done={daily.streak_progress} of={daily.streak_days} />}
              <button
                ref={openBtn}
                type="button"
                onClick={() => void open()}
                disabled={busy}
                className="btn-press btn-press-fill focus-ring mt-5 w-full rounded-[12px] px-4 py-3 text-[15px] font-bold disabled:opacity-60"
              >
                {busy ? "Opening…" : "Open my gift"}
              </button>
              <button type="button" onClick={close} className="focus-ring mt-2 rounded px-2 py-1 text-sm text-muted hover:text-foreground">
                Later
              </button>
            </>
          ) : (
            <>
              <p className="mt-3 text-[40px] leading-none font-semibold tracking-[-0.04em] tabular-nums" aria-hidden="true">
                +{counted}
              </p>
              <h2 id="gift-title" className="mt-2 text-[20px] font-semibold">
                {got.bonus ? `${sparks(got.coins)} + ${got.bonus} streak bonus!` : `${sparks(got.coins)} added`}
              </h2>
              <p className="mt-1 text-sm text-muted" aria-live="polite">
                You now have {sparks(got.balance)}.
                {daily.days_valid > 0 && <> Today&apos;s gift lasts {daily.days_valid} days.</>}
              </p>
              {!!got.repaid && (
                <p className="mt-3 rounded-[12px] bg-warning-soft px-3 py-2 text-left text-xs leading-relaxed">
                  {sparks(got.repaid)} of this paid back what you owed: an earlier AI action cost more than you had left,
                  and we finished it anyway.{" "}
                  {got.owed ? `${sparks(got.owed)} still owed, taken from your next daily sparks.` : "All paid back now."}
                </p>
              )}
              {after && after.bonus > 0 && (
                <>
                  <StreakDots done={after.streak_progress} of={after.streak_days} />
                  <p className="mt-1.5 text-xs text-muted">
                    {got.bonus
                      ? "Streak done. A new one starts next weekday."
                      : `Come back ${left} more weekday${left === 1 ? "" : "s"} in a row for +${after.bonus} bonus.`}
                  </p>
                </>
              )}
              {/* give the sparks a use right away: today's matches are where "Check match" spends them */}
              <button
                ref={matchesBtn}
                type="button"
                onClick={() => {
                  close();
                  if (window.location.pathname !== "/dashboard") router.push("/dashboard#matches");
                  else document.getElementById("matches")?.scrollIntoView({ behavior: "smooth" });
                }}
                className="btn-press btn-press-fill focus-ring mt-5 w-full rounded-[12px] px-4 py-3 text-[15px] font-bold"
              >
                Use them on today&apos;s matches
              </button>
              <button type="button" onClick={close} className="focus-ring mt-2 rounded px-2 py-1 text-sm text-muted hover:text-foreground">
                Close
              </button>
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}
