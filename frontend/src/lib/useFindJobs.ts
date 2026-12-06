"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import { usePoll } from "@/lib/usePoll";

/**
 * "Find jobs now" from any page: starts a search (free, no AI), follows it until it ends, then calls `onFinished`
 * so the page can reload its list. Also notices a search that is already running (started on another page or by
 * the daily run), so the button shows "Searching…" instead of starting a second one.
 */
export function useFindJobs(onFinished: () => void) {
  const [running, setRunning] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api
      .runStatus()
      .then((s) => setRunning(s.running))
      .catch(() => {});
  }, []);

  usePoll(
    async () => {
      const s = await api.runStatus();
      if (s.running) return;
      setRunning(false);
      if (s.error) toast(s.error, "error");
      else {
        const n = s.result?.new_jobs;
        toast(n ? `Search done: ${n} new ${n === 1 ? "job" : "jobs"}` : "Search done: no new jobs this time");
      }
      onFinished();
    },
    running,
    3000,
  );

  const start = useCallback(
    async (quiet = false) => {
      try {
        await api.startRun(false);
        setRunning(true);
        if (!quiet) toast("Searching job boards for your roles…");
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Could not start the search";
        // A search already running is fine: just follow it.
        if (/already in progress/i.test(msg)) setRunning(true);
        else if (!quiet) toast(msg, "error");
      }
    },
    [toast],
  );

  return { running, start };
}
