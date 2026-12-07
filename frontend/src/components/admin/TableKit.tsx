"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, MoreHorizontal, X, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Portal } from "@/components/Portal";

/* Shared admin table pieces: sortable headers, client-side sort, row selection and the floating bulk pill.
   Sort values are "<key>" (high→low) or "<key>_asc" (low→high), the same format the server-sorted Users table uses. */

/** Clickable column header. First click: high→low (or A→Z with firstAsc); second click flips it. */
export function SortTh({
  label,
  col,
  sort,
  onSort,
  firstAsc = false,
  defaultCol,
  className = "",
  align = "left",
}: {
  label: ReactNode;
  col: string;
  sort: string;
  onSort: (s: string) => void;
  firstAsc?: boolean;
  /** Column that an empty sort value stands for (server default), if any. */
  defaultCol?: string;
  className?: string;
  align?: "left" | "right";
}) {
  const base = sort.replace(/_asc$/, "") || defaultCol || "";
  const on = base === col;
  const asc = sort.endsWith("_asc");
  const plain = (k: string) => (k === defaultCol ? "" : k);
  const next = on ? (asc ? plain(col) : `${col}_asc`) : firstAsc ? `${col}_asc` : plain(col);
  const Icon = !on ? ArrowUpDown : asc ? ArrowUp : ArrowDown;
  return (
    <th className={className} aria-sort={on ? (asc ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(next)}
        className={`focus-ring inline-flex items-center gap-1 rounded transition hover:text-foreground ${
          align === "right" ? "flex-row-reverse" : ""
        } ${on ? "text-foreground" : ""}`}
      >
        {label}
        <Icon className={`h-3 w-3 shrink-0 ${on ? "" : "opacity-40"}`} aria-hidden="true" />
      </button>
    </th>
  );
}

type SortValue = string | number | boolean | null | undefined;

/** Sorts rows in the browser. `keys` maps a sort key to the value to compare; null/empty values always go last. */
export function useClientSort<T>(rows: T[], keys: Record<string, (row: T) => SortValue>, initial = "") {
  const [sort, setSort] = useState(initial);
  const sorted = useMemo(() => {
    const k = sort.replace(/_asc$/, "");
    const get = keys[k];
    if (!get) return rows;
    const dir = sort.endsWith("_asc") ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      const xe = x === null || x === undefined || x === "";
      const ye = y === null || y === undefined || y === "";
      if (xe || ye) return xe === ye ? 0 : xe ? 1 : -1;
      if (typeof x === "string" && typeof y === "string") return dir * x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
      return dir * (Number(x) - Number(y));
    });
    // keys is a fresh object each render; the sort only depends on rows and the chosen key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  return { sorted, sort, setSort };
}

/** Row selection over the rows currently shown. Selection drops ids that are no longer shown. */
export function useSelection<T>(rows: T[], idOf: (row: T) => number | string, canSelect: (row: T) => boolean = () => true) {
  const [selected, setSelected] = useState<Set<number | string>>(new Set());
  const selectable = rows.filter(canSelect);
  const ids = selectable.map(idOf);
  const idKey = ids.join(",");
  useEffect(() => {
    setSelected((prev) => {
      const keep = new Set(ids.filter((id) => prev.has(id)));
      return keep.size === prev.size ? prev : keep;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idKey]);
  const allOn = ids.length > 0 && ids.every((id) => selected.has(id));
  const someOn = ids.some((id) => selected.has(id));
  return {
    selected,
    picked: rows.filter((r) => selected.has(idOf(r))),
    has: (row: T) => selected.has(idOf(row)),
    toggle: (row: T) =>
      setSelected((prev) => {
        const next = new Set(prev);
        const id = idOf(row);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    toggleAll: () => setSelected(allOn ? new Set() : new Set(ids)),
    clear: () => setSelected(new Set()),
    allOn,
    someOn,
    canSelectAny: ids.length > 0,
  };
}

/** Header checkbox: checked when all are selected, "–" when some are. */
export function SelectAllBox({ sel, label = "Select all" }: { sel: { allOn: boolean; someOn: boolean; toggleAll: () => void; canSelectAny: boolean }; label?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={sel.allOn}
      ref={(el) => {
        if (el) el.indeterminate = sel.someOn && !sel.allOn;
      }}
      onChange={sel.toggleAll}
      disabled={!sel.canSelectAny}
      className="h-4 w-4 accent-[var(--deep)]"
    />
  );
}

export function RowBox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className="h-4 w-4 accent-[var(--deep)]"
    />
  );
}

export type BulkAction = {
  key: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  danger?: boolean;
  /** Shown while this action runs, e.g. "Deleting...". */
  busyLabel?: string;
  hidden?: boolean;
  disabled?: boolean;
  /** Small count shown in the More menu (how many selected rows it applies to). */
  count?: number;
};

const PILL_BTN =
  "focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 font-semibold whitespace-nowrap transition hover:bg-white/10 disabled:opacity-50";

/** Floating dark pill at the bottom of the screen with the main bulk actions; extra ones go under "More". */
export function BulkPill({
  count,
  actions,
  more = [],
  busy,
  onClear,
}: {
  count: number;
  actions: BulkAction[];
  more?: BulkAction[];
  busy: string | null;
  onClear: () => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const shownMore = more.filter((a) => !a.hidden);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => moreRef.current && !moreRef.current.contains(e.target as Node) && setMoreOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  if (count === 0) return null;
  return (
    <Portal>
      <div
        role="toolbar"
        aria-label="Bulk actions"
        className="fixed bottom-6 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-1 rounded-full bg-[var(--deep)] p-1.5 pl-4 text-[13px] text-white shadow-[0_12px_32px_rgba(0,0,0,0.28)]"
      >
        <b className="mr-2 whitespace-nowrap tabular-nums">{count} selected</b>
        <span className="mr-1 h-5 w-px bg-white/20" aria-hidden="true" />
        {actions
          .filter((a) => !a.hidden)
          .map(({ key, label, icon: Icon, onClick, danger, busyLabel, disabled }) => (
            <button
              key={key}
              type="button"
              disabled={!!busy || disabled}
              onClick={onClick}
              className={`${PILL_BTN} ${danger ? "text-[var(--on-deep-accent)] hover:!bg-[var(--deep-hover)]" : ""}`}
            >
              <Icon className="h-4 w-4" /> {busy === key ? busyLabel ?? "Working..." : label}
            </button>
          ))}
        {shownMore.length > 0 && (
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => setMoreOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              aria-label="More actions"
              className={PILL_BTN}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {moreOpen && (
              <div
                role="menu"
                className="absolute right-0 bottom-full mb-2 w-56 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-1.5 text-[13px] text-[var(--ink)]"
                style={{ boxShadow: "var(--shadow-lg)" }}
              >
                {shownMore.map(({ key, label, icon: Icon, onClick, disabled, count: n, danger }) => (
                  <button
                    key={key}
                    type="button"
                    role="menuitem"
                    disabled={disabled}
                    onClick={() => (setMoreOpen(false), onClick())}
                    className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left font-medium hover:bg-[var(--mint)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${
                      danger ? "text-[var(--danger)]" : ""
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${danger ? "" : "text-[var(--muted)]"}`} /> {label}
                    {n !== undefined && n > 0 && <span className="ml-auto text-[12px] text-[var(--muted)] tabular-nums">{n}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <span className="mx-1 h-5 w-px bg-white/20" aria-hidden="true" />
        <button type="button" onClick={() => (onClear(), setMoreOpen(false))} aria-label="Clear selection" className={`${PILL_BTN} !px-2`}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </Portal>
  );
}

/** Runs one action over many rows and returns how many failed. */
export async function runEach<T>(rows: T[], fn: (row: T) => Promise<unknown>) {
  const results = await Promise.allSettled(rows.map(fn));
  return results.filter((r) => r.status === "rejected").length;
}
