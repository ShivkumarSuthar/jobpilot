"use client";

import { useEffect } from "react";
import { ApiError } from "@/lib/api";
import { reportError } from "@/lib/reportError";
import { swalError } from "./Toast";

/* Any error anywhere in the page that nothing else caught (a script that throws, a promise nobody awaited) is
   reported with its stack (Admin -> Errors, the email, data/logs/errors.log) and shown as a popup with the calm
   message (user, 2026-12-19): users never see the real cause. Render crashes are handled by error.tsx. */
const CALM = "Our server is under heavy load right now. Please try again in a minute.";

// Noise that isn't ours: browser extensions injecting scripts, a harmless layout warning, aborted fetches.
const IGNORE = /ResizeObserver loop|chrome-extension:|moz-extension:|AbortError|The user aborted|Load failed$/i;

function handle(err: unknown) {
  const e = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Unknown error");
  if (IGNORE.test(`${e.message}\n${e.stack ?? ""}`)) return;
  if (err instanceof ApiError) {
    // api.ts already turned it into the right words (and 401/402 into the login / sparks flows)
    if (err.status === 401 || err.status === 402) return;
    swalError(err.message);
    return;
  }
  reportError(e);
  swalError(CALM);
}

export function GlobalErrorCatcher() {
  useEffect(() => {
    const onError = (ev: ErrorEvent) => handle(ev.error ?? ev.message);
    const onRejection = (ev: PromiseRejectionEvent) => handle(ev.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
