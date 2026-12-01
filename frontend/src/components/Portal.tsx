"use client";

import { createPortal } from "react-dom";
import type { ReactNode } from "react";

/* Renders a popup (dialog, drawer, full-screen preview) at the end of <body>. Inside the page it could be trapped
   by an animated ancestor (a CSS transform makes "fixed" relative to that ancestor), so its dark backdrop stopped
   short and the footer and phone tab bar showed on top of it. Popups only open after a click, so there is no
   server render to match. */
export function Portal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}
