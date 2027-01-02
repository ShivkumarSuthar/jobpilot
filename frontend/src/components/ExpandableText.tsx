"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LinkedText } from "./Url";

/* Long text (a job description) shown folded to about a dozen lines with a fade, and a Show more / Show less
   toggle. The toggle only appears when the text really is longer than the fold (measured, not guessed). Folding
   it again scrolls back to where the text starts, so the reader isn't left somewhere in the middle of the page. */
export function ExpandableText({
  text,
  empty = "No description available.",
  collapsedHeight = 288, // ~12 lines at 15px / 1.6
}: {
  text: string | null | undefined;
  empty?: string;
  collapsedHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  // measure after layout, and again when the width changes (a phone rotating, the window resizing)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > collapsedHeight + 48); // a few lines over isn't worth folding
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, collapsedHeight]);

  useEffect(() => setOpen(false), [text]);

  function toggle() {
    if (open) {
      const top = ref.current?.getBoundingClientRect().top ?? 0;
      if (top < 80) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
    setOpen((v) => !v);
  }

  if (!text?.trim()) return <p className="text-sm text-muted">{empty}</p>;

  const folded = long && !open;
  return (
    <div>
      <div
        ref={ref}
        className="relative max-w-[70ch] scroll-mt-24 overflow-hidden text-[15px] leading-[1.65] whitespace-pre-line text-body"
        style={folded ? { maxHeight: collapsedHeight } : undefined}
      >
        <LinkedText text={text.trim()} />
        {folded && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24"
            style={{ background: "linear-gradient(to bottom, transparent, var(--surface))" }}
            aria-hidden
          />
        )}
      </div>
      {long && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="focus-ring mt-2 inline-flex items-center gap-1.5 rounded-[8px] py-1.5 text-sm font-semibold text-foreground hover:underline"
        >
          {open ? "Show less" : "Show full description"}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
}
