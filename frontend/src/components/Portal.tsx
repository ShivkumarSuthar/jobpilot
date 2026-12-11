"use client";

import { createPortal } from "react-dom";
import { useSyncExternalStore, type ReactNode } from "react";

const noop = () => () => {};

/* Renders a popup (dialog, drawer, full-screen preview) at the end of <body>. Inside the page it could be trapped
   by an animated ancestor (a CSS transform makes "fixed" relative to that ancestor), so its dark backdrop stopped
   short and the footer and phone tab bar showed on top of it.
   It renders nothing on the server and in the first browser pass, then the portal: a drawer that is always mounted
   (closed) no longer differs between the server HTML and the browser, which made React throw away and rebuild
   the whole page (a hydration mismatch). */
export function Portal({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  if (!mounted) return null;
  return createPortal(children, document.body);
}
