"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { buttonClass } from "@/components/ui";
import { withFreshFetch } from "@/lib/api";
import { ADMIN_REFRESH_EVENT, type AdminRefreshDetail } from "@/lib/adminTabs";

/**
 * Formats when a card or tab was last refreshed (relative + exact wall-clock time).
 */
export function formatLastRefreshed(at: Date | null, nowMs: number = Date.now()): string {
  if (!at) return "Not refreshed yet";
  const diffMs = Math.max(0, nowMs - at.getTime());
  const secs = Math.floor(diffMs / 1000);
  const mins = Math.floor(secs / 60);
  const hrs = Math.floor(mins / 60);
  const sameDay = new Date(nowMs).toDateString() === at.toDateString();
  const clock = at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const exact = sameDay
    ? clock
    : `${at.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${clock}`;

  if (secs < 10) return `Just now · ${exact}`;
  if (secs < 60) return `${secs}s ago · ${exact}`;
  if (mins < 60) return `${mins}m ago · ${exact}`;
  if (hrs < 24) return `${hrs}h ago · ${exact}`;
  return exact;
}

/**
 * Subscribes a card loader to the shared Admin header Refresh event, forcing a cache-bypassed reload
 * and registering its Promise so the header Refresh button waits until all active cards complete.
 */
export function useAdminRefresh(loadFn: () => unknown | Promise<unknown>, enabled = true): void {
  const fnRef = useRef(loadFn);
  fnRef.current = loadFn;

  useEffect(() => {
    if (!enabled) return;
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<AdminRefreshDetail>).detail;
      const res = withFreshFetch(() => fnRef.current());
      if (res && typeof (res as Promise<unknown>).then === "function" && detail?.promises) {
        detail.promises.push(res as Promise<unknown>);
      }
    };
    window.addEventListener(ADMIN_REFRESH_EVENT, handler);
    return () => window.removeEventListener(ADMIN_REFRESH_EVENT, handler);
  }, [enabled]);
}

interface AdminRefreshButtonProps {
  onRefresh: () => Promise<unknown> | unknown;
  lastRefreshedAt: Date | null;
  label?: string;
  variant?: "primary" | "secondary" | "ghost" | "soft";
  size?: "sm" | "md";
  ariaLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  tooltipAlign?: "right" | "left";
  className?: string;
}

/**
 * Shared Refresh button for Admin tabs & cards:
 * - On hover / focus: displays when data was last refreshed so the admin knows whether to refresh.
 * - On click: executes `onRefresh` under `withFreshFetch` to bypass browser, in-flight & proxy caches.
 */
export function AdminRefreshButton({
  onRefresh,
  lastRefreshedAt,
  label,
  variant = "secondary",
  size = "sm",
  ariaLabel = "Refresh",
  loading = false,
  disabled = false,
  tooltipAlign = "right",
  className = "",
}: AdminRefreshButtonProps) {
  const [pending, setPending] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const alive = useRef(true);
  const tooltipId = useId();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!hovered) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [hovered]);

  const busy = loading || pending;
  const lastText = formatLastRefreshed(lastRefreshedAt, nowMs);
  const titleText = lastRefreshedAt
    ? `Last refreshed: ${lastText} — Click to fetch fresh data`
    : "Not refreshed yet — Click to fetch fresh data";

  async function handleClick() {
    if (busy || disabled) return;
    const result = withFreshFetch(() => onRefresh());
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true);
      try {
        await result;
      } finally {
        if (alive.current) {
          setPending(false);
          setNowMs(Date.now());
        }
      }
    } else {
      setNowMs(Date.now());
    }
  }

  return (
    <div
      className="group/refresh relative inline-flex"
      onMouseEnter={() => {
        setNowMs(Date.now());
        setHovered(true);
      }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => {
        setNowMs(Date.now());
        setHovered(true);
      }}
      onBlur={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        aria-label={ariaLabel}
        aria-describedby={tooltipId}
        title={titleText}
        className={buttonClass(variant, size, className)}
      >
        <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
        {label && <span>{label}</span>}
      </button>
      <div
        id={tooltipId}
        role="tooltip"
        className={`pointer-events-none absolute top-full z-50 mt-2 w-max max-w-[260px] rounded-[12px] bg-[var(--deep)] px-3 py-2 text-left text-[12px] leading-snug text-white shadow-[0_10px_28px_rgba(0,0,0,0.28)] ring-1 ring-white/10 transition-opacity duration-100 ${
          hovered
            ? "visible opacity-100"
            : "invisible opacity-0 group-hover/refresh:visible group-hover/refresh:opacity-100 group-focus-within/refresh:visible group-focus-within/refresh:opacity-100"
        } ${tooltipAlign === "right" ? "right-0" : "left-0"}`}
      >
        <p className="font-semibold text-white">
          {lastRefreshedAt ? `Last refreshed: ${lastText}` : "Not refreshed yet"}
        </p>
        <p className="mt-0.5 text-[11px] text-[var(--on-deep-accent)]">
          Click to fetch fresh data (no cache)
        </p>
      </div>
    </div>
  );
}
