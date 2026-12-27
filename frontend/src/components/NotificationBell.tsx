"use client";

/* The bell (backend notify.py): things about you that just happened and need a look, each opening the page to act
   on. Asks again every minute while the tab is visible, and when the menu opens. Admin mode shows the site's admin
   notices instead. */
import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  CheckCircle2,
  Coins,
  Bug,
  Flag,
  Gauge,
  MessageSquare,
  Receipt,
  Send,
  Settings2,
  Unplug,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useDialogFocus } from "@/lib/useDialogFocus";
import type { AppNotification, NotificationList } from "@/lib/types";

const ICONS: Record<string, typeof Bell> = {
  daily_ready: CalendarCheck,
  daily_skipped: AlertTriangle,
  followup: Send,
  task_done: CheckCircle2,
  billing_paid: Receipt,
  billing_refund: Receipt,
  sparks_low: Coins,
  sparks_owed: Coins,
  admin_payment: Receipt,
  admin_refund: Receipt,
  admin_daily: AlertTriangle,
  admin_feedback: MessageSquare,
  admin_report: Flag,
  admin_error: Bug,
  admin_email: AlertTriangle,
  admin_budget: Gauge,
  admin_source: Unplug,
};

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export function NotificationBell({ adminMode, small = false, side = false }: { adminMode: boolean; small?: boolean; /** in the left sidebar: the list opens to the right */ side?: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<NotificationList | null>(null);
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(panel, open);

  const load = useCallback(() => {
    api.notifications(adminMode).then(setData, () => {});
  }, [adminMode]);

  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const unread = data?.unread ?? 0;
  const markRead = (ids: number[]) => {
    setData((d) =>
      d && {
        ...d,
        items: d.items.map((i) => (!ids.length || ids.includes(i.id) ? { ...i, read_at: i.read_at ?? "now" } : i)),
        unread: ids.length ? d.items.filter((i) => !i.read_at && !ids.includes(i.id)).length : 0,
      },
    );
    api.notificationsRead(ids, adminMode).catch(() => {});
  };
  const openItem = (n: AppNotification) => {
    if (!n.read_at) markRead([n.id]);
    setOpen(false);
    if (n.link) router.push(n.link);
  };
  const toggleKind = (kind: string) => {
    if (!data) return;
    const off = data.off.includes(kind) ? data.off.filter((k) => k !== kind) : [...data.off, kind];
    setData({ ...data, off });
    api.notificationSettings(off).catch(load);
  };

  const items = data?.items ?? [];
  const groups: [string, AppNotification[]][] = [
    ["Today", items.filter((i) => isToday(i.created_at))],
    ["Earlier", items.filter((i) => !isToday(i.created_at))],
  ];

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!open) load();
          setOpen(!open);
          setPrefs(false);
        }}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        title="Notifications"
        className={`aa-ib focus-ring ${small ? "h-9 w-9" : ""}`}
      >
        <Bell className={small ? "h-4 w-4" : "h-[17px] w-[17px]"} aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--on-deep-accent)] px-1 text-[10px] font-bold leading-none text-[var(--deep)]"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Notifications"
          className={`fixed inset-x-3 top-16 z-50 flex max-h-[70vh] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] shadow-xl sm:absolute sm:inset-x-auto sm:top-11 sm:w-[360px] ${side ? "sm:left-0" : "sm:right-0"}`}
        >
          <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3">
            <p className="flex-1 text-sm font-semibold">{prefs ? "What to show here" : "Notifications"}</p>
            {!prefs && unread > 0 && (
              <button type="button" onClick={() => markRead([])} className="focus-ring rounded text-xs font-medium text-[var(--green)]">
                Mark all read
              </button>
            )}
            {!adminMode && (
              <button
                type="button"
                onClick={() => setPrefs(!prefs)}
                aria-label={prefs ? "Back to notifications" : "Notification settings"}
                title={prefs ? "Back" : "Settings"}
                className="focus-ring rounded p-1 text-muted hover:text-[var(--foreground)]"
              >
                <Settings2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {prefs && data ? (
            <div className="space-y-1 overflow-y-auto p-3">
              {Object.entries(data.kinds).map(([kind, label]) => (
                <label key={kind} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-[var(--panel)]">
                  <input type="checkbox" checked={!data.off.includes(kind)} onChange={() => toggleKind(kind)} />
                  {label}
                </label>
              ))}
              <p className="px-2 pt-2 text-xs text-muted">Emails (like the daily list) are set in Settings.</p>
            </div>
          ) : !data ? (
            <p className="p-6 text-center text-sm text-muted">Loading…</p>
          ) : !items.length ? (
            <div className="p-8 text-center">
              <Bell className="mx-auto h-6 w-6 text-muted" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium">You&apos;re all caught up</p>
              <p className="mt-1 text-xs text-muted">
                {adminMode ? "Payments, errors, failing job sources, the AI budget and reports show up here." : "Your daily list, follow-ups and finished tasks show up here."}
              </p>
            </div>
          ) : (
            <div className="overflow-y-auto py-1">
              {groups.map(([label, list]) =>
                list.length ? (
                  <div key={label}>
                    <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
                    {list.map((n) => {
                      const Icon = ICONS[n.kind] ?? Bell;
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => openItem(n)}
                          className={`focus-ring flex w-full gap-3 px-4 py-2.5 text-left hover:bg-[var(--panel)] ${n.read_at ? "" : "bg-[var(--mint)]/40"}`}
                        >
                          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            <span className={`block text-sm ${n.read_at ? "" : "font-semibold"}`}>{n.title}</span>
                            {n.body && <span className="mt-0.5 block text-xs text-muted">{n.body}</span>}
                            <span className="mt-0.5 block text-[11px] text-muted">{ago(n.created_at)}</span>
                          </span>
                          {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--green)]" aria-label="Unread" />}
                        </button>
                      );
                    })}
                  </div>
                ) : null,
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
