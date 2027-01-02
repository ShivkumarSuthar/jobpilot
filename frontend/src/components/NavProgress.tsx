"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { clearNavTransition, isAppRoute, startNavTransition } from "@/lib/navTransition";
import { pageKey } from "@/lib/settingsNav";

/** Next changes the hash without the browser's "hashchange", so a link to another part of the open page (/account#coins
 *  on /account) did nothing: the tabs and accordions wait for that event. Sent once the address has changed. */
function tellHash(hash: string) {
  let tries = 0;
  const t = setInterval(() => {
    if (window.location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
    if (window.location.hash === hash || ++tries > 40) clearInterval(t);
  }, 25);
}

/**
 * Listens for in-app navigation clicks and triggers an instant destination skeleton inside the app shell
 * instead of showing a top progress bar while waiting on the old page.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    document.documentElement.classList.remove("nav-loading");

    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) {
        if (url.hash !== window.location.hash) tellHash(url.hash);
        return; // same page / hash / query tab
      }
      if (pageKey(url.pathname) === pageKey(window.location.pathname)) return; // a tab with its own address
      if (isAppRoute(url.pathname)) {
        // After the click, not during it: the skeleton replaces the page, and a link that is gone before React sees
        // its click makes the browser reload the whole site instead.
        setTimeout(() => startNavTransition(url.pathname), 0);
      }
    }

    function onPopState() {
      clearNavTransition();
    }

    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    clearNavTransition();
  }, [pathname, search]);

  return null;
}
