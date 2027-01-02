"use client";

import { format, isAfter, parse, startOfDay } from "date-fns";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return { open, setOpen, ref };
}

/** Month & year selector popover (`YYYY-MM`) styled to match the ApplyAlter theme. */
export function MonthPicker({
  value,
  onChange,
  maxMonth,
  ariaLabel = "Select month",
  className = "",
}: {
  value: string;
  onChange: (ym: string) => void;
  maxMonth?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const { open, setOpen, ref } = usePopover();
  const parsed = /^\d{4}-\d{2}$/.test(value) ? parse(`${value}-01`, "yyyy-MM-dd", new Date()) : new Date();
  const selectedYear = parsed.getFullYear();
  const selectedMonthIdx = parsed.getMonth();
  const [viewYear, setViewYear] = useState(selectedYear);

  const maxY = maxMonth && /^\d{4}-\d{2}$/.test(maxMonth) ? Number(maxMonth.slice(0, 4)) : null;
  const maxM = maxMonth && /^\d{4}-\d{2}$/.test(maxMonth) ? Number(maxMonth.slice(5, 7)) - 1 : null;
  const currentYm = format(new Date(), "yyyy-MM");

  return (
    <div ref={ref} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => {
          setViewYear(selectedYear);
          setOpen((v) => !v);
        }}
        aria-label={ariaLabel}
        aria-expanded={open}
        className="focus-ring inline-flex h-8 cursor-pointer items-center gap-2 rounded-[8px] border border-border bg-background px-2.5 text-xs font-medium text-foreground transition hover:border-foreground/50"
      >
        <Calendar className="h-3.5 w-3.5 shrink-0 text-muted" />
        <span className="whitespace-nowrap">{format(parsed, "MMM yyyy")}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className="card absolute right-0 z-50 mt-1.5 w-60 p-3 shadow-[var(--shadow-lg)]"
          role="dialog"
          aria-label="Choose month"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setViewYear((y) => y - 1)}
              aria-label="Previous year"
              className="focus-ring flex h-7 w-7 items-center justify-center rounded-[8px] text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-semibold tabular-nums">{viewYear}</span>
            <button
              type="button"
              disabled={maxY !== null && viewYear >= maxY}
              onClick={() => setViewYear((y) => y + 1)}
              aria-label="Next year"
              className="focus-ring flex h-7 w-7 items-center justify-center rounded-[8px] text-muted hover:bg-surface-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {MONTHS.map((m, idx) => {
              const disabled = maxY !== null && maxM !== null && (viewYear > maxY || (viewYear === maxY && idx > maxM));
              const active = viewYear === selectedYear && idx === selectedMonthIdx;
              const ym = `${viewYear}-${String(idx + 1).padStart(2, "0")}`;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onChange(ym);
                    setOpen(false);
                  }}
                  className={`focus-ring rounded-[8px] py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-foreground text-background"
                      : "text-foreground hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-30"
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>

          {value !== currentYm && (
            <button
              type="button"
              onClick={() => {
                onChange(currentYm);
                setOpen(false);
              }}
              className="mt-2.5 w-full rounded-[8px] border border-border py-1 text-[11px] font-medium text-muted hover:border-foreground hover:text-foreground"
            >
              This month ({format(new Date(), "MMM yyyy")})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Single-day calendar picker popover (`YYYY-MM-DD`) powered by `react-day-picker`. */
export function DatePicker({
  value,
  onChange,
  maxDate,
  ariaLabel = "Select date",
  className = "",
}: {
  value: string;
  onChange: (ymd: string) => void;
  maxDate?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const { open, setOpen, ref } = usePopover();
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(value) ? parse(value, "yyyy-MM-dd", new Date()) : new Date();
  const maxD = maxDate && /^\d{4}-\d{2}-\d{2}$/.test(maxDate) ? startOfDay(parse(maxDate, "yyyy-MM-dd", new Date())) : undefined;

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel}
        aria-expanded={open}
        className="focus-ring flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] border border-border bg-background px-3 text-sm text-foreground transition hover:border-foreground/50"
      >
        <span className="flex items-center gap-2 truncate">
          <Calendar className="h-4 w-4 shrink-0 text-muted" />
          <span className="tabular-nums">{format(selected, "dd MMM yyyy")}</span>
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className="card absolute left-0 z-50 mt-1.5 p-3 shadow-[var(--shadow-lg)]"
          role="dialog"
          aria-label="Choose date"
        >
          <DayPicker
            mode="single"
            selected={selected}
            defaultMonth={selected}
            disabled={maxD ? (day) => isAfter(startOfDay(day), maxD) : undefined}
            onSelect={(day) => {
              if (!day) return;
              onChange(format(day, "yyyy-MM-dd"));
              setOpen(false);
            }}
            classNames={{
              root: "text-xs select-none",
              months: "flex flex-col",
              month: "space-y-2.5",
              month_caption: "flex items-center justify-between px-1 pb-1",
              caption_label: "text-xs font-semibold text-foreground",
              nav: "flex items-center gap-1",
              button_previous:
                "focus-ring flex h-7 w-7 items-center justify-center rounded-[8px] text-muted hover:bg-surface-2 hover:text-foreground",
              button_next:
                "focus-ring flex h-7 w-7 items-center justify-center rounded-[8px] text-muted hover:bg-surface-2 hover:text-foreground",
              month_grid: "w-full border-collapse",
              weekdays: "flex",
              weekday: "w-8 py-1 text-center text-[11px] font-medium text-muted",
              week: "flex mt-0.5",
              day: "h-8 w-8 p-0 text-center",
              day_button:
                "focus-ring flex h-8 w-8 items-center justify-center rounded-[8px] text-xs font-medium transition hover:bg-surface-2",
              selected:
                "[&>button]:!bg-foreground [&>button]:!text-background [&>button]:font-semibold",
              today: "[&>button]:border [&>button]:border-foreground/40",
              outside: "opacity-35",
              disabled: "opacity-25 pointer-events-none",
            }}
            components={{
              Chevron: ({ orientation }) =>
                orientation === "left" ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />,
            }}
          />
          <div className="mt-2 border-t border-border pt-2">
            <button
              type="button"
              onClick={() => {
                onChange(format(new Date(), "yyyy-MM-dd"));
                setOpen(false);
              }}
              className="w-full rounded-[8px] py-1 text-[11px] font-medium text-muted hover:bg-surface-2 hover:text-foreground"
            >
              Today ({format(new Date(), "dd MMM")})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
