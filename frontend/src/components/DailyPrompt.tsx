"use client";

import { useEffect, useRef } from "react";
import { DAILY_CHANGED_EVENT } from "@/components/DailySearchCard";
import { swalChoose, useToast } from "@/components/Toast";
import { api } from "@/lib/api";

/* Asked right after a search the user started finishes: "want a list like this every day, by what time?".
   That moment is when the daily search makes the most sense to them. A popup, not a card on the page (user,
   2026-12-27). Asked once per browser: answering either way (or closing it) stores PROMPT_KEY. Skipped when they
   already picked their own time, the account isn't set up for the daily search yet, or the site's daily search is off. */

const PROMPT_KEY = "aa_daily_prompt";
const timeOf = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true });
/** Another window is open (a job, a gift, another question): wait, never cover or replace it. The phone menu is always
    in the page, `inert` while closed. */
const windowOpen = () => !!document.querySelector('[aria-modal="true"]:not([inert])');

export function DailyPrompt({ found, onClose }: { found: number; onClose: () => void }) {
  const toast = useToast();
  const close = useRef(onClose);
  close.current = onClose;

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
      if (gone || !s?.admin_on || !s.ready || s.custom_hour) return;
      while (windowOpen()) {
        await new Promise((r) => (timer = setTimeout(r, 1000)));
        if (gone) return;
      }
      let ready = "";
      const yes = await swalChoose({
        title: "Want this every day?",
        text: `${found > 0 ? `${found} new job${found === 1 ? "" : "s"} found! ` : ""}We'll run this search for you once a day and keep the fresh matches ready${s.email_digest ? ", with an email" : ""}.`,
        label: "Ready by",
        options: s.hours.map((h) => ({ value: String(h), label: timeOf(h) })),
        value: String(s.hour),
        confirmText: "Yes, every day",
        save: async (v) => {
          const now = await api.saveDaily({ on: true, hour: Number(v) });
          ready = `Your new matches will be ready every day by ${timeOf(now.hour)}${now.email_digest ? ", here and in your inbox" : ""}. Change the time in Settings.`;
          window.dispatchEvent(new Event(DAILY_CHANGED_EVENT));
        },
      });
      try {
        localStorage.setItem(PROMPT_KEY, "1");
      } catch {
        /* private mode: it may ask again, harmless */
      }
      if (yes) toast(ready);
      close.current();
    }

    timer = setTimeout(() => void askThem(), 600); // the new list is seen first
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [found, toast]);

  return null;
}
