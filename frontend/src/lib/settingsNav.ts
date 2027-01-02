"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/* Settings and Account are one place for the user (2027-01-02): one frame with one menu on the left
   (components/SettingsFrame.tsx), and only the right side changes. /settings/<tab> and /account#<part> stay as they
   were, so old links keep working. Which part is open is read here, by the menu and by the pages. */
export type SettingsTab = "profile" | "apply" | "search";
export type AccountPart = "profile" | "billing" | "more";

export const isSettingsPath = (p: string) => p === "/settings" || p.startsWith("/settings/");
export const isAccountPath = (p: string) => p === "/account" || p.startsWith("/account/");

/** One page for React although its address changes inside it: it is never thrown away and loaded again on a tab click. */
export function pageKey(pathname: string): string {
  if (isSettingsPath(pathname)) return "/settings";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "/admin";
  return pathname;
}

const SETTINGS_TAB_EVENT = "applyalter:settings-tab";

export function settingsTabOf(pathname: string, hash = ""): SettingsTab {
  const seg = pathname.replace(/^\/settings\/?/, "").split("/")[0];
  if (seg === "apply" || seg === "search" || seg === "profile") return seg;
  return hash === "#apply" ? "apply" : hash === "#search" || hash === "#daily" ? "search" : "profile";
}

/** Open a Settings tab while on Settings: only the address changes, what was typed stays. */
export function showSettingsTab(t: SettingsTab) {
  if (window.location.pathname !== `/settings/${t}` || window.location.hash)
    window.history.pushState(window.history.state, "", `/settings/${t}`);
  window.dispatchEvent(new Event(SETTINGS_TAB_EVENT));
}

export function accountPartOf(hash: string, search = ""): AccountPart {
  const h = hash.replace(/^#/, "").toLowerCase();
  if (["coins", "buy", "payments", "billing"].includes(h)) return "billing";
  if (["more", "invite", "feedback", "data"].includes(h)) return "more";
  // ?buy=... (the low-sparks bell, "Add sparks" links) opens Sparks & billing like #buy does
  return !h && new URLSearchParams(search).has("buy") ? "billing" : "profile";
}

/** Reads something from the address and follows it: links, back/forward, and our own tab clicks. */
function useFromAddress<T>(read: () => T, first: T): T {
  const pathname = usePathname();
  const [value, setValue] = useState<T>(first);
  useEffect(() => {
    const sync = () => setValue(read());
    sync();
    const events = ["hashchange", "popstate", SETTINGS_TAB_EVENT];
    for (const e of events) window.addEventListener(e, sync);
    return () => events.forEach((e) => window.removeEventListener(e, sync));
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps -- `read` is a plain function of the address
  return value;
}

/** Starts with the tab in the path, which the server knows too: after a refresh of /settings/apply the menu marked none. */
export const useSettingsTab = () => useFromAddress(() => settingsTabOf(window.location.pathname, window.location.hash), settingsTabOf(usePathname()));
export const useAccountPart = () => useFromAddress(() => accountPartOf(window.location.hash, window.location.search), "profile");

/** The parts opened so far. They stay drawn (hidden), so going back to one is instant and keeps what was typed. */
export function useOpened<T extends string>(now: T): (t: T) => boolean {
  const [opened, setOpened] = useState<T[]>([now]);
  useEffect(() => setOpened((o) => (o.includes(now) ? o : [...o, now])), [now]);
  return (t) => t === now || opened.includes(t);
}
