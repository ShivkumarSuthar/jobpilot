"use client";

import { useEffect, useRef } from "react";

/**
 * Invisible marker placed after a list: calls `onMore` when it scrolls near view.
 * Works inside nested scroll containers (the app's <main> scrolls, not the window).
 */
export function InfiniteSentinel({ onMore, disabled = false, count = 0 }: { onMore: () => void; disabled?: boolean; count?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onMore);
  cb.current = onMore;

  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && cb.current(), {
      rootMargin: "0px 0px 400px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [disabled, count]); // re-observe after each batch so a short page keeps filling

  return <div ref={ref} aria-hidden="true" className="h-px w-full" />;
}
