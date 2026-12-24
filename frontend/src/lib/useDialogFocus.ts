"use client";

import { type RefObject, useEffect } from "react";

/* Keyboard focus for our own dialogs (UpgradeModal, JobDrawer, MatchReportDialog, FilePreview, the bell, DailyGift):
   when one opens, focus moves into it; Tab and Shift+Tab stay inside it; when it closes, focus goes back to the
   button that opened it. Without this a keyboard or screen-reader user tabs on through the page behind the dark
   backdrop. Escape stays with each dialog (they already close on it). */

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "[contenteditable='true']",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    // offsetParent is null for hidden elements (display: none), which can't take focus anyway
    (el) => el.getAttribute("aria-hidden") !== "true" && (el.offsetParent !== null || el === document.activeElement),
  );
}

/**
 * @param ref  the dialog's panel (the element whose contents keep focus)
 * @param open whether the dialog is showing (pass true for dialogs that are only mounted while open)
 * @param initial what to focus first; the first focusable element in the panel otherwise
 */
export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  open = true,
  initial?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const root = ref.current;
    if (!root) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!root.contains(document.activeElement)) {
      const first = initial?.current ?? focusables(root)[0];
      first?.focus({ preventScroll: true });
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const panel = ref.current;
      if (!panel) return;
      const active = document.activeElement;
      // Focus is in something above us (a SweetAlert popup has its own trap): leave it alone.
      if (active && active !== document.body && !panel.contains(active)) return;
      const els = focusables(panel);
      if (els.length === 0) {
        e.preventDefault();
        return;
      }
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && (active === first || !panel.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Back to the button that opened the dialog, if it is still on the page. Not when the user has already put
      // focus somewhere else (clicked a field outside the bell's panel, which closed it).
      const now = document.activeElement;
      const focusLost = !now || now === document.body || root.contains(now);
      if (focusLost && opener && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, [open, ref, initial]);
}
