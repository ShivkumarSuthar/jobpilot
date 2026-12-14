"use client";

import { CalendarClock, X } from "lucide-react";
import { useEffect, useState } from "react";
import { DAILY_CHANGED_EVENT } from "@/components/DailySearchCard";
import { Select } from "@/components/Select";
import { useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import type { DailyStatus } from "@/lib/types";

/* Asked right after a search the user started finishes: "want a list like this every day, by what time?".
   That moment is when the daily search makes the most sense to them. Shown once per browser: answering either
   way (or closing it) stores PROMPT_KEY. Skipped when they already picked their own time, the account isn't
   set up for the daily search yet, or the site's daily search is off. */

const PROMPT_KEY = "aa_daily_prompt";
const timeOf = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true });

export function DailyPrompt({ found, onClose }: { found: number | null; onClose: () => void }) {
  const [st, setSt] = useState<DailyStatus | null>(null);
  const [hour, setHour] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<DailyStatus | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (found == null) return;
    try {
      if (localStorage.getItem(PROMPT_KEY)) return;
    } catch {
      return;
    }
    api
      .daily()
      .then((s) => {
        if (s.admin_on && s.ready && !s.custom_hour) {
          setSt(s);
          setHour(s.hour);
        }
      })
      .catch(() => {});
  }, [found]);

  function remember() {
    try {
      localStorage.setItem(PROMPT_KEY, "1");
    } catch {
      /* private mode: it may ask again, harmless */
    }
  }

  function close() {
    remember();
    setSt(null);
    setDone(null);
    onClose();
  }

  async function yes() {
    if (hour == null) return;
    setSaving(true);
    try {
      const s = await api.saveDaily({ on: true, hour });
      remember();
      setDone(s);
      window.dispatchEvent(new Event(DAILY_CHANGED_EVENT));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    } finally {
      setSaving(false);
    }
  }

  if (found == null || !st || hour == null) return null;

  return (
    <section
      aria-live="polite"
      className="relative rounded-[22px] border border-[var(--green)] bg-[var(--mint)] p-5 text-[var(--ink)]"
    >
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="focus-ring absolute top-3 right-3 rounded-full p-1 text-[var(--grey)] hover:text-[var(--ink)]"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      {done ? (
        <div className="pr-6">
          <h2 className="m-0 text-[16px] font-semibold">You&apos;re set 🎉</h2>
          <p className="mt-1 text-[14px]">
            Every day we&apos;ll search again and have your new matches ready by {timeOf(done.hour)}
            {done.email_digest ? ", here and in your inbox" : ""}. Change the time any day from the Daily job list card.
          </p>
        </div>
      ) : (
        <div className="pr-6">
          <h2 className="m-0 flex items-center gap-2 text-[16px] font-semibold">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            {found > 0 ? `${found} new job${found === 1 ? "" : "s"} found!` : "Search done!"} Want this every day?
          </h2>
          <p className="mt-1 text-[14px]">
            We&apos;ll run this search for you once a day and keep the fresh matches ready{st.email_digest ? ", with an email" : ""}.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[14px]">
              Ready by
              <Select
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[14px]"
                value={String(hour)}
                disabled={saving}
                onChange={(e) => setHour(Number(e.target.value))}
              >
                {st.hours.map((h) => (
                  <option key={h} value={h}>
                    {timeOf(h)}
                  </option>
                ))}
              </Select>
            </label>
            <button
              type="button"
              onClick={() => void yes()}
              disabled={saving}
              className="btn-press focus-ring rounded-[12px] bg-[var(--ink)] px-4 py-2 text-[14px] font-bold text-[var(--surface)] disabled:opacity-60"
            >
              {saving ? "Saving…" : "Yes, every day"}
            </button>
            <button type="button" onClick={close} className="px-2 text-[14px] font-semibold underline underline-offset-2">
              Not now
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
