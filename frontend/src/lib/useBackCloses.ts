"use client";

import { useCallback, useEffect, useRef } from "react";

const KEY = "aaSheet";
// A close waits one tick before taking its history step back: React's development double-mount closes and reopens
// at once, and that must not count as a close.
let pending: ReturnType<typeof setTimeout> | null = null;

const onSheetStep = () => Boolean((window.history.state as Record<string, unknown> | null)?.[KEY]);

/** While `open`, the phone's Back button closes this sheet instead of leaving the page behind it.
    Opening adds one step to the browser history; closing any other way (X, Escape, outside tap) takes it back.
    A link inside the sheet calls the returned `leaving()` and navigates with `replace`, so the new page takes the
    sheet's step and one Back returns to the list. */
export function useBackCloses(open: boolean, onClose: () => void): () => void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const left = useRef(false);

  useEffect(() => {
    if (!open) return;
    left.current = false;
    if (pending) {
      clearTimeout(pending);
      pending = null;
    }
    // Next keeps its own data in the state: copy it, so its router still knows the page.
    if (!onSheetStep()) window.history.pushState({ ...window.history.state, [KEY]: true }, "");
    const onPop = () => {
      if (!onSheetStep()) close.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (left.current) return;
      pending = setTimeout(() => {
        pending = null;
        if (onSheetStep()) window.history.back();
      }, 0);
    };
  }, [open]);

  return useCallback(() => {
    left.current = true;
  }, []);
}
