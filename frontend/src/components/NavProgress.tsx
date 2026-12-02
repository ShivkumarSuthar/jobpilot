"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/* A thin bar across the top that starts the instant an in-site link is clicked and finishes when the new
   page is on screen, so a click never feels ignored while the next page's code or data is loading. */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [width, setWidth] = useState(0); // 0 = hidden
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopTimer() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    document.documentElement.classList.remove("nav-loading");
  }

  // Start on a click on a same-site link that goes to a different page.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // same page / #hash
      stopTimer();
      document.documentElement.classList.add("nav-loading"); // busy cursor until the new page shows
      setVisible(true);
      setWidth(8);
      // creep towards 90% while waiting; never reaches the end on its own
      const started = Date.now();
      timer.current = setInterval(() => {
        // Safety: if the address never changes (failed or cancelled navigation), give the cursor back after 15s.
        if (Date.now() - started > 15000) {
          stopTimer();
          setVisible(false);
          setWidth(0);
          return;
        }
        setWidth((w) => (w < 90 ? w + (90 - w) * 0.08 : w));
      }, 200);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // The address changed: the new page is showing (its loading skeleton or the page itself).
  useEffect(() => {
    if (!timer.current) return;
    stopTimer();
    setWidth(100);
    const t = setTimeout(() => {
      setVisible(false);
      setWidth(0);
    }, 250);
    return () => clearTimeout(t);
  }, [pathname, search]);

  useEffect(() => stopTimer, []);

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]"
      style={{ opacity: visible ? 1 : 0, transition: "opacity 200ms" }}
    >
      <div
        className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-400 shadow-[0_0_10px_rgba(59,130,246,0.65)]"
        style={{ width: `${width}%`, transition: width === 0 ? "none" : "width 200ms ease-out" }}
      />
    </div>
  );
}
