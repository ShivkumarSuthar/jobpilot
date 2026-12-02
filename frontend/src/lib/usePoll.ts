"use client";

import { useEffect, useRef } from "react";

/**
 * Sequential, visibility-aware polling hook.
 * - Never overlaps: waits for the current `fn()` promise to settle before scheduling the next tick.
 * - Pauses when the browser tab is hidden and runs once when the tab becomes visible again.
 * - Applies exponential backoff when `fn()` rejects or returns `false`.
 */
export function usePoll(
  fn: () => void | boolean | Promise<void | boolean>,
  active: boolean,
  intervalMs: number,
  { maxIntervalMs = Math.max(intervalMs * 6, 30_000) }: { maxIntervalMs?: number } = {},
) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  }, [fn]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let fails = 0;

    const clear = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = () => {
      clear();
      if (!alive || document.visibilityState === "hidden") return;
      const delay = Math.min(intervalMs * Math.pow(2, fails), maxIntervalMs);
      timer = setTimeout(() => void run(), delay);
    };

    const run = async () => {
      if (!alive || inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const res = await fnRef.current();
        fails = res === false ? Math.min(fails + 1, 5) : 0;
      } catch {
        fails = Math.min(fails + 1, 5);
      } finally {
        inFlight = false;
        schedule();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        clear();
        void run();
      } else {
        clear();
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active, intervalMs, maxIntervalMs]);
}
