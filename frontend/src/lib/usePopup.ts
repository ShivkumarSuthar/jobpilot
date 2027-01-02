import { useEffect, useRef } from "react";

/* A popup of our own: the page behind doesn't scroll, Escape closes it and Tab stays inside. Put `box` and `onKeyDown` on the
   dialog (tabIndex -1). Not on the window: another popup can open over this one, with its own keys.
   `view` = what it shows now; when that changes the pressed button is gone, so the focus goes back to the box. */
export function usePopup(onClose: () => void, view: unknown = null) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => box.current?.focus(), [view]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") return onClose();
    if (e.key !== "Tab" || !box.current) return;
    const all = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const at = document.activeElement;
    const end = e.shiftKey ? all[0] : all[all.length - 1];
    if (at !== end && !(e.shiftKey && at === box.current)) return;
    e.preventDefault();
    (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
  }
  return { box, onKeyDown };
}
