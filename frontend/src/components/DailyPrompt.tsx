"use client";

import { Bell, Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AsyncButton } from "@/components/AsyncButton";
import { DAILY_CHANGED_EVENT } from "@/components/DailySearchCard";
import { Portal } from "@/components/Portal";
import { useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import type { DailyStatus } from "@/lib/types";
import { usePopup } from "@/lib/usePopup";

/* Asked right after a search the user started finishes: "want a list like this every day, by what time?".
   That moment is when the daily search makes the most sense to them. A popup, not a card on the page (user,
   2026-12-27; its look: user, 2027-01-01, pictures dist/redesign/daily-popup-1.png + the second time choice of daily-time-all.png).
   Asked once per browser: answering either way (or closing it) stores PROMPT_KEY. Skipped when they
   already picked their own time, the account isn't set up for the daily search yet, or the site's daily search is off. */

const PROMPT_KEY = "aa_daily_prompt";
const timeOf = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
/** Another window is open (a job, a gift, another question): wait, never cover or replace it. The phone menu is always
    in the page, `inert` while closed. */
const windowOpen = () => !!document.querySelector('[aria-modal="true"]:not([inert])');

export function DailyPrompt({ onClose }: { onClose: () => void }) {
  const [daily, setDaily] = useState<DailyStatus | null>(null);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;

    async function askThem() {
      try {
        if (localStorage.getItem(PROMPT_KEY)) return;
      } catch {
        return;
      }
      const s = await api.daily().catch(() => null);
      if (gone || !s?.admin_on || !s.ready || s.custom_hour || !s.hours.length) return;
      while (windowOpen()) {
        await new Promise((r) => (timer = setTimeout(r, 1000)));
        if (gone) return;
      }
      setDaily(s);
    }

    timer = setTimeout(() => void askThem(), 600); // the new list is seen first
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, []);

  return daily && <Ask daily={daily} onClose={onClose} />;
}

function Ask({ daily, onClose }: { daily: DailyStatus; onClose: () => void }) {
  const toast = useToast();
  const first = Math.min(...daily.hours);
  const last = Math.max(...daily.hours);
  const [hour, setHour] = useState(Math.min(last, Math.max(first, daily.hour)));

  function done() {
    try {
      localStorage.setItem(PROMPT_KEY, "1");
    } catch {
      /* private mode: it may ask again, harmless */
    }
    onClose();
  }
  const { box, onKeyDown } = usePopup(done);

  async function yes() {
    try {
      const now = await api.saveDaily({ on: true, hour });
      window.dispatchEvent(new Event(DAILY_CHANGED_EVENT));
      toast(`Your new matches will be ready every day by ${timeOf(now.hour)}${now.email_digest ? ", here and in your inbox" : ""}. Change the time in Settings.`);
      done();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    }
  }
  const step = useCallback((by: number) => setHour((h) => Math.min(last, Math.max(first, h + by))), [first, last]);

  return (
    <Portal>
      <div className="modal-backdrop-in fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[4px]">
        <div
          ref={box}
          role="dialog"
          aria-modal="true"
          aria-labelledby="daily-title"
          aria-describedby="daily-why"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="modal-panel-in relative m-auto w-full max-w-[520px] overflow-hidden rounded-[20px] bg-[var(--surface)] shadow-[var(--shadow-lg)] outline-none"
        >
          <div className="art-panel overflow-hidden px-5 pt-16 sm:px-14 sm:pt-9">
            <div aria-hidden="true" className="rounded-t-[16px] bg-[var(--surface)] px-[18px] pt-3.5 pb-1.5 text-[var(--ink)] shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
              <p className="flex items-center gap-2 pb-2.5 text-[13px] font-semibold">
                <Bell className="h-4 w-4 text-[var(--success)]" /> Your jobs are ready
                <span className="ml-auto text-[12px] font-normal text-[var(--muted)]">Example · {timeOf(hour)}</span>
              </p>
              {[
                ["F", "Frontend Developer", "FinPay Labs, Jaipur"],
                ["N", "React Developer", "Northwind, Remote"],
              ].map(([tile, title, where]) => (
                <div key={title} className="flex items-center gap-3 border-t border-[var(--line)] py-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--surface-2)] text-[13px] font-bold">{tile}</span>
                  <span className="min-w-0 flex-1">
                    <b className="block text-[13px] font-semibold">{title}</b>
                    <span className="block text-[12px] text-[var(--muted)]">{where}</span>
                  </span>
                  <b className="text-[13px] font-semibold text-[var(--success)]">New</b>
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={done}
            aria-label="Close"
            className="focus-ring absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-[12px] bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="px-5 pt-6 pb-4 sm:px-8">
            <h2 id="daily-title" className="text-[28px] leading-[1.15] font-semibold tracking-[-0.03em] text-[var(--ink)]">
              Fresh jobs every day?
            </h2>
            <p id="daily-why" className="mt-2 text-[15px] leading-[1.5] text-[var(--muted)]">
              We run this search once a day. New matches wait on your dashboard{daily.email_digest ? " and in your email" : ""}.
            </p>

            <div role="group" aria-label="Ready every day by" className="mt-5 flex items-center justify-between gap-4 rounded-[16px] bg-[var(--surface-2)] px-[18px] py-3.5">
              <div>
                <span className="block text-[13px] text-[var(--muted)]">Ready every day by</span>
                <b aria-live="polite" className="mt-0.5 block text-[28px] leading-[1.2] font-semibold tracking-[-0.02em] text-[var(--ink)] tabular-nums">
                  {timeOf(hour).replace(" ", ":00 ")}
                </b>
              </div>
              <div className="flex gap-2">
                <StepButton label="One hour earlier" off={hour <= first} onStep={() => step(-1)}>
                  <Minus className="h-5 w-5" aria-hidden="true" />
                </StepButton>
                <StepButton label="One hour later" off={hour >= last} onStep={() => step(1)}>
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </StepButton>
              </div>
            </div>

            <AsyncButton
              type="button"
              onClick={yes}
              className="focus-ring mt-5 inline-flex h-[48px] w-full items-center justify-center gap-2 rounded-[12px] bg-[var(--green)] px-6 text-[15px] font-bold text-white hover:bg-[var(--green-hover)] disabled:opacity-60"
            >
              Yes, every day
            </AsyncButton>
            <button
              type="button"
              onClick={done}
              className="focus-ring mt-1 flex h-[44px] w-full items-center justify-center rounded-[12px] text-[14px] font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

/* One press = one hour; held down it goes on by itself, so 6 pm isn't twelve presses away. */
function StepButton({ label, off, onStep, children }: { label: string; off: boolean; onStep: () => void; children: React.ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => {
    if (off) stop(); // a button switched off hears no "let go"
  }, [off]);
  useEffect(() => stop, []);
  const again = () => {
    onStep();
    timer.current = setTimeout(again, 130);
  };
  return (
    <button
      type="button"
      aria-label={label}
      disabled={off}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        stop();
        onStep();
        timer.current = setTimeout(again, 450);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()} // a long press on a phone
      onClick={(e) => {
        if (e.detail === 0) onStep(); // the keyboard; a press was already counted
      }}
      className="focus-ring flex h-11 w-11 touch-manipulation items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] select-none hover:border-[var(--border-strong)] disabled:opacity-40"
    >
      {children}
    </button>
  );
}
