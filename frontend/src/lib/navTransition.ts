"use client";

import { useSyncExternalStore } from "react";

const APP_PREFIXES = [
  "/dashboard",
  "/jobs",
  "/tracker",
  "/settings",
  "/account",
  "/score",
  "/portals",
  "/auto-apply",
  "/share",
  "/guide",
  "/admin",
] as const;

let pendingPath: string | null = null;
let safetyTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function isAppRoute(pathname: string): boolean {
  return APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function startNavTransition(targetPathname: string) {
  if (!isAppRoute(targetPathname)) return;
  if (safetyTimer) clearTimeout(safetyTimer);
  pendingPath = targetPathname;
  safetyTimer = setTimeout(() => {
    pendingPath = null;
    safetyTimer = null;
    emit();
  }, 15000);
  emit();
}

export function clearNavTransition() {
  if (safetyTimer) {
    clearTimeout(safetyTimer);
    safetyTimer = null;
  }
  if (pendingPath !== null) {
    pendingPath = null;
    emit();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return pendingPath;
}

function getServerSnapshot() {
  return null;
}

/** Returns the target pathname immediately when an in-app navigation begins, else null. */
export function usePendingPath(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
