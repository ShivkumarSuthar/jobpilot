"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent } from "react";

/* The clicking part of <Button> (components/ui.tsx). When onClick returns a promise (an async handler: a coin
   confirm, a server call), the button shows a spinner and ignores further clicks until it settles. So every
   button answers the click at once, even when the server is slow, and a double click never sends twice.
   Kept out of ui.tsx so server pages can still import buttonClass from there. */
export function AsyncButton({
  loading = false,
  disabled,
  onClick,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  const [pending, setPending] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  function handle(e: MouseEvent<HTMLButtonElement>) {
    if (pending) return;
    const result = (onClick as ((e: MouseEvent<HTMLButtonElement>) => unknown) | undefined)?.(e);
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true);
      (result as Promise<unknown>).then(
        () => alive.current && setPending(false),
        () => alive.current && setPending(false),
      );
    }
  }

  const busy = loading || pending;
  return (
    <button {...props} onClick={handle} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}
