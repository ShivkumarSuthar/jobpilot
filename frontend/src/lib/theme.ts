"use client";

import { useCallback, useEffect, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "color-scheme";
const THEME_EVENT = "applyalter:theme";

let memoryPref: ThemePreference | null = null;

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

function syncMeta(pref: ThemePreference) {
  if (typeof document === "undefined") return;
  let meta = document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);
  }
  meta.content = pref === "system" ? "light dark" : pref;
}

export function setThemePreference(pref: ThemePreference) {
  memoryPref = pref;
  if (typeof window !== "undefined") {
    try {
      if (pref === "system") window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      /* session fallback kept in memoryPref */
    }
    syncMeta(pref);
    window.dispatchEvent(new Event(THEME_EVENT));
  }
}

export function toggleTheme() {
  const pref = readStoredPref();
  const sys = getSystemTheme();
  const rendered: ResolvedTheme = pref === "system" ? sys : pref;
  const target: ResolvedTheme = rendered === "dark" ? "light" : "dark";
  // Only check divergence at toggle time: revert to "system" when matching OS, pin when differing.
  setThemePreference(target === sys ? "system" : target);
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>("light");

  useEffect(() => {
    const sync = () => {
      const next = readStoredPref();
      setPreferenceState(next);
      syncMeta(next);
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
  const setPreference = useCallback((next: ThemePreference) => setThemePreference(next), []);
  const toggle = useCallback(() => toggleTheme(), []);

  return { preference, systemTheme, resolved, setPreference, toggle };
}
