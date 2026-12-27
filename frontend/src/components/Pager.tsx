"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

/** 1 … 4 5 6 … 12: the first, the last and the pages around the open one (0 = a gap). */
export function pageNumbers(page: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const from = Math.max(2, Math.min(page - 1, pages - 4));
  const to = Math.min(pages - 1, Math.max(page + 1, 5));
  const middle = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [1, ...(from > 2 ? [0] : []), ...middle, ...(to < pages - 1 ? [0] : []), pages];
}

const STEP =
  "btn-press focus-ring inline-flex h-10 items-center justify-center gap-1 rounded-[11px] px-3 text-[13.5px] font-bold disabled:pointer-events-none disabled:opacity-40";

/** Page numbers under a list; phones get "Page 2 of 12" between the arrows. Nothing when all of it fits on one page. */
export function Pager({ page, pages, onPage, label }: { page: number; pages: number; onPage: (page: number) => void; label: string }) {
  if (pages < 2) return null;
  return (
    <nav aria-label={label} className="flex w-full items-center justify-between gap-1.5 sm:w-auto sm:justify-end">
      <button type="button" className={STEP} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
      </button>
      <span className="text-[13.5px] text-[var(--muted)] sm:hidden">
        Page {page} of {pages}
      </span>
      {pageNumbers(page, pages).map((n, i) =>
        n === 0 ? (
          <span key={`gap${i}`} aria-hidden="true" className="hidden w-5 text-center text-[var(--muted)] sm:block">
            …
          </span>
        ) : (
          <button
            key={n}
            type="button"
            onClick={() => onPage(n)}
            aria-label={`Page ${n}`}
            aria-current={n === page ? "page" : undefined}
            className={`focus-ring hidden h-10 min-w-10 items-center justify-center rounded-[11px] px-2 text-[13.5px] font-bold tabular-nums sm:inline-flex ${
              n === page ? "bg-[var(--deep)] text-white" : "text-[var(--foreground)] hover:bg-[var(--surface-2)]"
            }`}
          >
            {n}
          </button>
        ),
      )}
      <button type="button" className={STEP} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
        Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
