"use client";

import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";
export type ThemeOrigin =
  | { x: number; y: number }
  | { clientX: number; clientY: number; currentTarget?: EventTarget | null }
  | null
  | undefined;

const STORAGE_KEY = "color-scheme";
const THEME_EVENT = "applyalter:theme";

let memoryPref: ThemePreference | null = null;
let fallbackTimer: number | null = null;

function readStoredPref(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    if (v === "light" || v === "dark") return v;
    if (v === null && memoryPref !== null) return memoryPref;
  } catch {
    if (memoryPref !== null) return memoryPref;
  }
  return "system";
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function resolvePref(pref: ThemePreference): ResolvedTheme {
  return pref === "system" ? getSystemTheme() : pref;
}

/** The chosen theme lives on <html data-theme> (globals.css reads it). Not on <meta name="color-scheme">:
 *  Next.js owns that tag and resets it on client navigation, which dropped the theme when changing pages. */
function applyTheme(pref: ThemePreference) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (pref === "system") delete root.dataset.theme;
  else root.dataset.theme = pref;
}

function resolveOrigin(origin: ThemeOrigin): { x: number; y: number } {
  if (typeof window === "undefined") return { x: 0, y: 0 };
  if (origin && "x" in origin && typeof origin.x === "number" && typeof origin.y === "number") {
    return { x: origin.x, y: origin.y };
  }
  if (origin && "clientX" in origin) {
    if (origin.clientX > 0 || origin.clientY > 0) {
      return { x: origin.clientX, y: origin.clientY };
    }
    if (origin.currentTarget instanceof Element) {
      const r = origin.currentTarget.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

function commitPreference(pref: ThemePreference) {
  memoryPref = pref;
  try {
    if (pref === "system") window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* session fallback kept in memoryPref */
  }
  applyTheme(pref);
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function setThemePreference(pref: ThemePreference, origin?: ThemeOrigin) {
  if (typeof window === "undefined") {
    memoryPref = pref;
    return;
  }

  const prevResolved = resolvePref(readStoredPref());
  const nextResolved = resolvePref(pref);
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  if (reducedMotion || prevResolved === nextResolved) {
    commitPreference(pref);
    return;
  }

  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
  };

  if (typeof doc.startViewTransition === "function") {
    const { x, y } = resolveOrigin(origin);
    const maxRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const root = document.documentElement;
    root.dataset.themeTransition = "1";

    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        commitPreference(pref);
      });
    });

    transition.ready
      .then(() => {
        root.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxRadius}px at ${x}px ${y}px)`],
          },
          {
            duration: 460,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {
        /* ignore aborted view transitions */
      });

    transition.finished.finally(() => {
      delete root.dataset.themeTransition;
    });
    return;
  }

  // Fallback for browsers without startViewTransition: brief color crossfade on root & surfaces.
  const root = document.documentElement;
  root.dataset.themeFallback = "1";
  if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
  commitPreference(pref);
  fallbackTimer = window.setTimeout(() => {
    delete root.dataset.themeFallback;
    fallbackTimer = null;
  }, 300);
}

export function toggleTheme(origin?: ThemeOrigin) {
  const pref = readStoredPref();
  const sys = getSystemTheme();
  const rendered: ResolvedTheme = pref === "system" ? sys : pref;
  const target: ResolvedTheme = rendered === "dark" ? "light" : "dark";
  // Keep what the user picked, even when it matches the OS: otherwise an OS switch (e.g. auto dark at night)
  // silently changes the site's theme after they chose one.
  setThemePreference(target, origin);
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>("light");

  useEffect(() => {
    const sync = () => {
      const next = readStoredPref();
      setPreferenceState(next);
      applyTheme(next);
    };
    const updateSys = () => setSystemTheme(getSystemTheme());
    sync();
    updateSys();

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) {
        memoryPref = null;
        sync();
      }
    };
    mq.addEventListener("change", updateSys);
    window.addEventListener("storage", onStorage);
    window.addEventListener(THEME_EVENT, sync);
    return () => {
      mq.removeEventListener("change", updateSys);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(THEME_EVENT, sync);
    };
  }, []);

  const resolved: ResolvedTheme = preference === "system" ? systemTheme : preference;
  const setPreference = useCallback((next: ThemePreference, origin?: ThemeOrigin) => setThemePreference(next, origin), []);
  const toggle = useCallback((origin?: ThemeOrigin) => toggleTheme(origin), []);

  return { preference, systemTheme, resolved, setPreference, toggle };
}
