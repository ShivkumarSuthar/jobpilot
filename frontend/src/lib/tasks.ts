"use client";

/* Background AI tasks: work that costs coins keeps going when the user moves to another page.

   Before: an AI action (cover letter, score, resume review...) lived inside the page that started it. Leaving the
   page threw the answer away (the coins were spent, the user saw nothing) and coming back showed the button
   again, so a second click paid twice.

   Now every such action runs through runTask() and lives here, outside React, for as long as the tab is open:
     - the page that started it shows progress as before and gets the result (useTask)
     - leave the page while it runs: a toast says it continues in the background, and a small "working" card stays
       in the corner (components/Toast BackgroundTasks)
     - when it finishes and nobody is watching: a toast "Cover letter is ready" with a "See cover letter" link back to it
     - come back while it runs: the page shows it running again (no second click, no second charge)
     - come back after it finished: the page gets the result it missed
     - the same task (same key) is never started twice at once
     - closing or reloading the tab while something runs asks first (the server still finishes and saves job
       documents, but the answer to this tab is lost) */

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { api, ApiError } from "./api";

export const TOAST_EVENT = "applyalter:toast";
export interface ToastEventDetail {
  message: string;
  tone?: "success" | "info" | "warning" | "error" | "busy";
  action?: { label: string; href: string };
  durationMs?: number;
}
/** An error, shown by components/Toast. */
const ERROR_POPUP_EVENT = "applyalter:error";

export interface TaskMeta {
  /** What is being made, lower case, for sentences: "cover letter", "AI match score". */
  label: string;
  /** Toast when it finishes while the user is elsewhere: "Your cover letter is ready". */
  doneMessage: string;
  /** Where the result is seen. Default: the page it was started on. */
  href?: string;
  /** Where the result is seen when that is only known from the result (a job that was just added). */
  hrefFrom?: (result: unknown) => string;
}

interface Consumer {
  onDone: (result: unknown, late: boolean) => void;
  onError: (message: string, status: number, late: boolean) => void;
}

interface Entry {
  key: string;
  meta: TaskMeta & { href: string };
  status: "running" | "done" | "error";
  result?: unknown;
  error?: { message: string; status: number };
  consumers: Set<Consumer>;
  /** "Continues in the background" was shown (once per task). */
  announced: boolean;
  startedAt: number;
}

export interface RunningTask {
  key: string;
  label: string;
  href: string;
  /** Nobody on screen is showing its progress: it runs in the background. */
  background: boolean;
  startedAt: number;
}

/** A finished result nobody picked up is kept this long for the page to show when the user comes back. */
const KEEP_MS = 30 * 60_000;

const tasks = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: RunningTask[] = [];

function emit() {
  snapshot = [...tasks.values()]
    .filter((t) => t.status === "running")
    .map((t) => ({
      key: t.key,
      label: t.meta.label,
      href: t.meta.href,
      background: t.consumers.size === 0,
      startedAt: t.startedAt,
    }));
  syncUnloadGuard();
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
const getSnapshot = () => snapshot;
const EMPTY: RunningTask[] = [];
const getServerSnapshot = () => EMPTY;

function toast(detail: ToastEventDetail) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail }));
}

function samePage(href: string) {
  if (typeof window === "undefined") return false;
  return window.location.pathname === href.split(/[?#]/)[0];
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* Reloading or closing the tab drops the answer: ask first while something runs. */
let guarding = false;
function beforeUnload(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = ""; // older browsers need it set to show the prompt
}
function syncUnloadGuard() {
  if (typeof window === "undefined") return;
  const running = snapshot.length > 0;
  if (running && !guarding) window.addEventListener("beforeunload", beforeUnload);
  if (!running && guarding) window.removeEventListener("beforeunload", beforeUnload);
  guarding = running;
}

function settle(entry: Entry) {
  if (entry.consumers.size > 0) {
    // The page is open: it shows the result (and its own toast) as before.
    for (const c of entry.consumers) {
      if (entry.status === "done") c.onDone(entry.result, false);
      else c.onError(entry.error!.message, entry.error!.status, false);
    }
    tasks.delete(entry.key);
  } else if (entry.status === "done") {
    // Nobody is watching: tell the user, keep the result for when they open the page again.
    const href = entry.meta.hrefFrom?.(entry.result) ?? entry.meta.href;
    if (!samePage(href)) void api.notifyTaskDone(entry.meta.doneMessage, href).catch(() => {});
    toast({
      message: entry.meta.doneMessage,
      tone: "success",
      action: samePage(href) ? undefined : { label: `See ${entry.meta.label}`, href },
      durationMs: 10_000,
    });
    setTimeout(() => {
      if (tasks.get(entry.key) === entry) {
        tasks.delete(entry.key);
        emit();
      }
    }, KEEP_MS);
  } else {
    tasks.delete(entry.key);
    // Not enough coins already opened the coins popup (lib/api.ts).
    if (entry.error!.status !== 402 && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(ERROR_POPUP_EVENT, {
          detail: { title: `${capital(entry.meta.label)} wasn't made`, message: entry.error!.message },
        }),
      );
    }
  }
  emit();
}

function start(key: string, fn: () => Promise<unknown>, meta: TaskMeta, consumer: Consumer): void {
  const entry: Entry = {
    key,
    meta: { href: typeof window !== "undefined" ? window.location.pathname + window.location.search : "/", ...meta },
    status: "running",
    consumers: new Set([consumer]),
    announced: false,
    startedAt: Date.now(),
  };
  tasks.set(key, entry);
  emit();
  fn().then(
    (r) => {
      entry.status = "done";
      entry.result = r;
      settle(entry);
    },
    (e: unknown) => {
      entry.status = "error";
      entry.error = {
        message: e instanceof Error ? e.message : "Something went wrong. Please try again.",
        status: e instanceof ApiError ? e.status : 0,
      };
      settle(entry);
    },
  );
}

/** Start an AI task, or join the one already running under this key (never two at once: no double charge). */
export function runTask<T>(key: string, fn: () => Promise<T>, meta: TaskMeta): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const me: Consumer = {
      onDone: (r) => resolve(r as T),
      onError: (m, s) => reject(new ApiError(m, s)),
    };
    const existing = tasks.get(key);
    if (existing?.status === "running") existing.consumers.add(me);
    else start(key, fn, meta, me);
  });
}

/** The tasks running right now (for the corner indicator). */
export function useRunningTasks(): RunningTask[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * A page's view of one background task.
 *   const resume = useTask<Res>(`job:${id}:resume`, { onDone: (r, late) => ..., onError: (msg) => ... });
 *   resume.running        true while it runs (also after leaving and coming back)
 *   resume.run(fn, meta)  start it (does nothing if it already runs)
 * onDone gets `late = true` when the result arrived while the user was away (a toast already told them, so skip
 * the page's own "ready" toast). onError is called for problems while the page is open; when it isn't, the error
 * popup says it instead.
 */
export function useTask<T>(
  key: string | null,
  handlers: {
    onDone: (result: T, late: boolean) => void;
    onError?: (message: string, status: number, late: boolean) => void;
  },
) {
  const ref = useRef(handlers);
  ref.current = handlers;
  // This page's listener for the task; it leaves with the page (or when the key changes).
  const me = useRef<Consumer | null>(null);

  const running = useSyncExternalStore(
    subscribe,
    () => (key ? snapshot.some((t) => t.key === key) : false),
    () => false,
  );

  useEffect(() => {
    if (!key) return;
    const consumer: Consumer = {
      onDone: (r, late) => ref.current.onDone(r as T, late),
      onError: (m, s, late) => ref.current.onError?.(m, s, late),
    };
    me.current = consumer;
    const entry = tasks.get(key);
    if (entry?.status === "done") {
      // Finished while the user was away: show it now.
      tasks.delete(key);
      emit();
      consumer.onDone(entry.result, true);
    } else if (entry?.status === "running") {
      entry.consumers.add(consumer);
      emit();
    }
    return () => {
      me.current = null;
      const e = tasks.get(key);
      if (!e || e.status !== "running") return;
      e.consumers.delete(consumer);
      if (e.consumers.size === 0 && !e.announced) {
        e.announced = true;
        toast({
          message: `Still working on your ${e.meta.label}. Keep using the app; we'll let you know when it's ready.`,
          tone: "info",
          durationMs: 6000,
        });
      }
      emit();
    };
  }, [key]);

  const run = useCallback(
    (fn: () => Promise<T>, meta: TaskMeta) => {
      if (!key || !me.current) return;
      if (tasks.get(key)?.status === "running") return; // already running, and this page is watching it
      start(key, fn, meta, me.current);
    },
    [key],
  );

  return { running, run };
}
