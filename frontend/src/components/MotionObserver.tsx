"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Progressive-enhancement fallback for browsers that lack native CSS scroll-driven
 * animations (`animation-timeline: view()` + `animation-range: entry`) or CSS `sibling-index()`.
 * In supporting browsers, this component does no DOM observation at all.
 */
export function MotionObserver() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const motionOk = window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches ?? false;
    if (!motionOk) return;

    const root = document.documentElement;
    const needsSiblingFallback = !CSS.supports("animation-delay: calc(sibling-index() * 0.1s)");
    if (needsSiblingFallback) {
      document.querySelectorAll(".anim-stagger").forEach((container) => {
        Array.from(container.children).forEach((child, idx) => {
          if (child instanceof HTMLElement && !child.style.getPropertyValue("--sibling-index")) {
            child.style.setProperty("--sibling-index", String(idx + 1));
          }
        });
      });
    }

    const supportsScrollDriven = CSS.supports("(animation-timeline: view()) and (animation-range: entry)");
    if (supportsScrollDriven) {
      delete root.dataset.revealFallback;
      return;
    }

    root.dataset.revealFallback = "1";
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          el.dataset.revealed = "1";
          io.unobserve(el);
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -24px 0px" },
    );

    const observeTargets = () => {
      document.querySelectorAll<HTMLElement>("[data-reveal]:not([data-revealed='1'])").forEach((el) => {
        io.observe(el);
      });
    };

    observeTargets();

    const mo = new MutationObserver(() => observeTargets());
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname]);

  return null;
}
