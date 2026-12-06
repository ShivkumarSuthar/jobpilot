"use client";

import { Ban, Check, Coins, Download, KeyRound, MailCheck, MailPlus, RefreshCw, Search, ShieldCheck, Trash2, Users, X } from "lucide-react";
import { Portal } from "@/components/Portal";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { swalConfirm, swalGrantCoins, swalPrompt, useToast } from "@/components/Toast";
import { neverExpires } from "@/lib/coinValidity";
import { Button, Card, Chip, ErrorBox, Skeleton } from "@/components/ui";
import { api, type BulkUserAction } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import type { AdminUser, AdminUserDetail, AdminUsersPage } from "@/lib/types";
import { InfiniteSentinel } from "@/components/InfiniteSentinel";
import { Select } from "@/components/Select";
import { BulkPill, SortTh } from "@/components/admin/TableKit";

const USD_TO_INR = 94; // keep in step with backend agent/llm.py
export const money = (usd: number) => `$${usd.toFixed(2)} (≈₹${Math.round(usd * USD_TO_INR).toLocaleString("en-IN")})`;

const FILTERS = [
  { id: "", label: "All" },
  { id: "paid", label: "Bought coins" },
  { id: "free", label: "Never paid" },
  { id: "no_coins", label: "No coins left" },
  { id: "unverified", label: "Unverified" },
  { id: "disabled", label: "Disabled" },
  { id: "admin", label: "Admins" },
];
const SORTS = [
  { id: "", label: "Newest first" },
  { id: "joined_asc", label: "Oldest first" },
  { id: "name_asc", label: "Name A–Z" },
  { id: "name", label: "Name Z–A" },
  { id: "coins", label: "Most coins" },
  { id: "coins_asc", label: "Fewest coins" },
  { id: "cost", label: "Highest AI cost" },
  { id: "cost_asc", label: "Lowest AI cost" },
  { id: "paid", label: "Most paid" },
  { id: "paid_asc", label: "Least paid" },
  { id: "active", label: "Recently active" },
];
const PAGE = 25;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

export function UsersTable() {
  const [data, setData] = useState<AdminUsersPage | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const toast = useToast();
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const load = useCallback(() => {
    api.admin
      .users({ q: query, status, sort, limit, offset: 0 })
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(e.message));
  }, [query, status, sort, limit]);
  useEffect(load, [load]);
  useEffect(() => setSelected(new Set()), [query, status, sort]);
  useEffect(() => {
    const t = setTimeout(() => (setQuery(q), setLimit(PAGE)), 300);
    return () => clearTimeout(t);
  }, [q]);

  // Admins can't be bulk-deleted (the last admin is protected server-side, and it's never a bulk job).
  const selectable = (data?.users ?? []).filter((u) => u.role !== "admin");
  const allOn = selectable.length > 0 && selectable.every((u) => selected.has(u.id));
  const someOn = selectable.some((u) => selected.has(u.id));
  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(selectable.map((u) => u.id)));

  const sortBy = (s: string) => (setSort(s), setLimit(PAGE));
  const picked = () => (data?.users ?? []).filter((u) => selected.has(u.id));

  /** Runs one admin action for every selected user and reports how many worked. */
  /** One request for the whole batch; the server skips rows that don't fit and says why. */
  async function runBulk(
    key: string,
    done: string,
    action: BulkUserAction,
    targets = picked(),
    extra: { coins?: number; note?: string; confirm?: string } = {},
  ) {
    if (!targets.length) return false;
    setBulkBusy(key);
    try {
      const res = await api.admin.bulkUsers({ ids: targets.map((u) => u.id), action, ...extra });
      const n = res.done;
      const skip = res.skipped.length;
      const mailNote = res.email_configured === false ? " Email isn't set up, so nothing was sent." : "";
      toast(
        `${done} · ${n} ${n === 1 ? "user" : "users"}${skip ? `, ${skip} skipped (${res.skipped[0].reason.toLowerCase()})` : ""}.${mailNote}`,
        skip || mailNote ? "info" : "success",
      );
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Bulk action failed", "error");
      return false;
    } finally {
      setBulkBusy(null);
      load();
    }
  }

  async function bulkCoins() {
    const n = picked().length;
    const res = await swalGrantCoins(`${n} ${n === 1 ? "user" : "users"}`, null, "add");
    if (!res || res.coins <= 0) return;
    runBulk("coins", `+${res.coins} coins added`, "grant_coins", picked(), { coins: res.coins, note: res.note });
  }

  async function bulkDisable(disabled: boolean) {
    const targets = picked().filter((u) => u.disabled !== disabled);
    if (!targets.length) return toast(disabled ? "All selected users are already disabled." : "All selected users are already enabled.");
    if (disabled) {
      const ok = await swalConfirm({
        title: `Disable ${targets.length} ${targets.length === 1 ? "account" : "accounts"}?`,
        text: "They will be logged out and can't sign in until you enable them again.",
        confirmText: "Disable",
      });
      if (!ok) return;
    }
    runBulk(disabled ? "disable" : "enable", disabled ? "Disabled" : "Enabled", disabled ? "disable" : "enable", targets);
  }

  async function bulkDelete() {
    const targets = picked();
    if (!targets.length) return;
    const n = targets.length;
    const typed = await swalPrompt({
      title: `Delete ${n} ${n === 1 ? "account" : "accounts"}?`,
      text: "This deletes their accounts and all their data, for good. Type DELETE to confirm:",
      placeholder: "DELETE",
      confirmText: `Delete ${n}`,
    });
    if (typed === null) return;
    if (typed.trim() !== "DELETE") return toast("Type DELETE exactly to confirm.", "error");
    await runBulk("delete", "Deleted", "delete", targets, { confirm: "DELETE" });
    setSelected(new Set());
  }

  const unverified = picked().filter((u) => !u.email_verified);
  const active = picked().filter((u) => !u.disabled);
  const anyDisabled = picked().some((u) => u.disabled);

  // laptop+: the clicked user (or the first one) shows in the side panel; smaller screens open the drawer
  const shownId = open ?? data?.users[0]?.id ?? null;
  const shownRow = data?.users.find((u) => u.id === shownId);

  return (
    <div className="grid gap-[14px] xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start min-[1440px]:grid-cols-[minmax(0,1fr)_400px]">
    <Card padded={false} className="min-w-0">
      <div className="space-y-3 p-5 pb-3 sm:p-6 sm:pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 flex items-center gap-2 text-[15px] font-semibold">
            <Users className="h-4 w-4 text-[var(--green)]" /> Users
            {data && <span className="rounded-full bg-[var(--mint)] px-2 py-0.5 text-[12px] font-semibold tabular-nums">{data.total}</span>}
          </h2>
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or email"
              aria-label="Search users"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-8 pl-9 text-sm"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Select
            value={status}
            onChange={(e) => (setStatus(e.target.value), setLimit(PAGE))}
            aria-label="Filter users"
            className={`focus-ring h-9 rounded-xl border px-3 text-xs font-medium ${
              status ? "border-[#12372a] bg-[var(--mint)]" : "border-border bg-background"
            }`}
          >
            {FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id ? f.label : "All users"}
              </option>
            ))}
          </Select>
          <Select
            value={sort}
            onChange={(e) => (setSort(e.target.value), setLimit(PAGE))}
            aria-label="Sort users"
            className="focus-ring h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium"
          >
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
          {data && data.users.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              title="Download loaded users as CSV"
              onClick={() =>
                downloadCsv(
                  "applyalter-users.csv",
                  ["Name", "Email", "Role", "Verified", "Disabled", "Coins", "AI Cost Month ($)", "Paid Total (INR)", "Joined"],
                  data.users.map((u) => [
                    u.name,
                    u.email,
                    u.role,
                    u.email_verified ? "yes" : "no",
                    u.disabled ? "yes" : "no",
                    u.coins,
                    u.platform_cost_month,
                    u.paid_total_paise / 100,
                    u.created_at,
                  ]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh users" title="Refresh">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <BulkPill
        count={selected.size}
        busy={bulkBusy}
        onClear={() => setSelected(new Set())}
        actions={[
          { key: "coins", label: "Add coins", busyLabel: "Adding...", icon: Coins, onClick: bulkCoins },
          { key: "disable", label: "Disable", busyLabel: "Disabling...", icon: Ban, onClick: () => bulkDisable(true), hidden: active.length === 0 },
          { key: "enable", label: "Enable", busyLabel: "Enabling...", icon: Check, onClick: () => bulkDisable(false), hidden: active.length > 0 || !anyDisabled },
          { key: "delete", label: "Delete", busyLabel: "Deleting...", icon: Trash2, onClick: bulkDelete, danger: true },
        ]}
        more={[
          { key: "verify", label: "Mark email verified", icon: MailCheck, count: unverified.length, disabled: !unverified.length,
            onClick: () => runBulk("verify", "Email marked as confirmed", "verify", unverified) },
          { key: "resend", label: "Resend confirm link", icon: MailPlus, count: unverified.length, disabled: !unverified.length,
            onClick: () => runBulk("resend", "Confirmation link sent", "resend_verification", unverified) },
          { key: "reset", label: "Send password reset", icon: KeyRound, count: active.length, disabled: !active.length,
            onClick: () => runBulk("reset", "Password reset link sent", "reset_password", active) },
        ]}
      />
      <ErrorBox message={error} />
      {!data ? (
        <div className="p-6"><Skeleton className="h-32 !rounded-xl" /></div>
      ) : data.users.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-muted">No users match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="rtable rtable-wide rtable-inset w-full min-w-[560px] min-[1440px]:min-w-[760px] text-sm">
            <thead>
              <tr className="border-y border-border text-left text-xs text-muted uppercase min-[1440px]:whitespace-nowrap">
                <th className="w-10 py-3 pr-0 pl-6">
                  <input
                    type="checkbox"
                    aria-label="Select all users"
                    checked={allOn}
                    ref={(el) => {
                      if (el) el.indeterminate = someOn && !allOn;
                    }}
                    onChange={toggleAll}
                    disabled={selectable.length === 0}
                    className="h-4 w-4 accent-[#12372a]"
                  />
                </th>
                <SortTh label="User" col="name" firstAsc sort={sort} onSort={sortBy} className="px-3 py-3 font-medium" />
                <SortTh label="Coins" col="coins" sort={sort} onSort={sortBy} className="px-3 py-3 font-medium" />
                <th className="hidden px-3 py-3 font-medium min-[1440px]:table-cell">Today</th>
                <SortTh label="AI cost (month)" col="cost" sort={sort} onSort={sortBy} className="px-3 py-3 font-medium" />
                <SortTh label="Paid" col="paid" sort={sort} onSort={sortBy} className="px-3 py-3 font-medium" />
                <SortTh label="Joined" col="joined" defaultCol="joined" sort={sort} onSort={sortBy} className="px-6 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => {
                const sel = wide && u.id === shownId;
                return (
                <tr
                  key={u.id}
                  onClick={() => setOpen(u.id)}
                  aria-selected={sel || undefined}
                  className={`cursor-pointer border-b border-border last:border-0 ${
                    sel ? "bg-[#f4f9f6] dark:bg-[var(--surface-2)]" : "hover:bg-surface-2/60"
                  } ${u.disabled ? "opacity-60" : ""}`}
                >
                  <td
                    className={`w-10 py-3 pr-0 pl-6 ${sel ? "shadow-[inset_3px_0_0_var(--green)]" : ""}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {u.role !== "admin" && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${u.email}`}
                        checked={selected.has(u.id)}
                        onChange={() => toggle(u.id)}
                        className="h-4 w-4 accent-[#12372a]"
                      />
                    )}
                  </td>
                  <td className="rt-main px-3 py-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-[var(--mint)] text-[12px] font-bold text-[#12372a]"
                        aria-hidden="true"
                      >
                        {(u.name || u.email || "?").slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-semibold text-[var(--ink)]">
                          {u.name}
                          {u.role === "admin" && <Chip tone="accent"><ShieldCheck className="h-3 w-3" /> Admin</Chip>}
                          {u.disabled && <Chip tone="bad">Disabled</Chip>}
                          {!u.email_verified && <Chip tone="bad">Unverified</Chip>}
                        </div>
                        <div className="text-[12px] text-[var(--grey)]">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td data-label="Coins" className="px-3 py-3 text-xs">
                    <b className="tabular-nums">{u.role === "admin" ? "-" : u.coins.toLocaleString("en-IN")}</b>
                    <span className="block text-muted">{u.paid ? "bought" : "free only"} · {u.coins_spent_month} spent this month</span>
                  </td>
                  <td data-label="Today" className="hidden px-3 py-3 text-xs min-[1440px]:table-cell text-muted tabular-nums">{u.scores_today} scores · {u.docs_today} docs</td>
                  <td data-label="AI cost (month)" className="px-3 py-3 whitespace-nowrap tabular-nums">{money(u.platform_cost_month)}</td>
                  <td data-label="Paid in total" className="px-3 py-3 whitespace-nowrap tabular-nums">₹{(u.paid_total_paise / 100).toLocaleString("en-IN")}</td>
                  <td data-label="Joined" className="px-6 py-3 text-xs whitespace-nowrap text-muted">{day(u.created_at)}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && (
        <div className="border-t border-border px-6 py-3 text-xs text-muted">
          Showing {data.users.length} of {data.total}
          {data.users.length < data.total && (
            <InfiniteSentinel
              count={data.users.length}
              disabled={data.users.length < limit}
              onMore={() => setLimit((n) => n + PAGE)}
            />
          )}
        </div>
      )}
      {!wide && open !== null && (
        <UserDrawer id={open} row={data?.users.find((u) => u.id === open)} onClose={() => setOpen(null)} onChanged={load} />
      )}
    </Card>
    {wide && (
      <aside
        aria-label="Selected user"
        className="sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]"
      >
        {shownId === null ? (
          <p className="text-[14px] text-[var(--grey)]">{data ? "No user to show." : "Loading…"}</p>
        ) : (
          <UserDetail key={shownId} id={shownId} row={shownRow} onClose={() => setOpen(null)} onChanged={load} />
        )}
      </aside>
    )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

type DetailProps = { id: number; row?: AdminUser; onClose: () => void; onChanged: () => void };

/** Small screens: the user detail in a slide-over drawer. */
function UserDrawer(props: DetailProps) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex justify-end bg-black/45" onClick={onClose} role="dialog" aria-modal="true" aria-label="User details">
        <div className="h-full w-full max-w-xl overflow-y-auto bg-surface p-6 shadow-[var(--shadow-lg)]" onClick={(e) => e.stopPropagation()}>
          <UserDetail {...props} closable />
        </div>
      </div>
    </Portal>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] py-[11px] text-[14px] first:border-0">
      <span className="text-[var(--grey)]">{k}</span>
      <b className="text-right font-semibold tabular-nums">{v}</b>
    </div>
  );
}

/** One user: summary, coins (balance, batches, history, give coins), payments, AI use, support actions, admin history. */
function UserDetail({ id, row, onClose, onChanged, closable }: DetailProps & { closable?: boolean }) {
  const [d, setD] = useState<AdminUserDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [histFilter, setHistFilter] = useState<"all" | "added" | "spent">("all");
  const toast = useToast();
  const load = useCallback(() => {
    setErr(null);
    return api.admin
      .user(id)
      .then(setD)
      .catch((e) => {
        const msg = e instanceof Error ? e.message : "Could not load user";
        setErr(msg);
        toast(msg, "error");
      });
  }, [id, toast]);
  useEffect(() => {
    load();
  }, [load]);

  async function act(key: string, fn: () => Promise<unknown>, msg: string) {
    setBusy(key);
    try {
      await fn();
      toast(msg);
      await load();
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  const u = d?.user;
  const now = new Date().toISOString();
  async function adjustCoins(mode: "add" | "deduct") {
    if (!u || !d) return;
    const res = await swalGrantCoins(u.name, d.coins.balance, mode);
    if (!res) return;
    const label = res.coins > 0 ? `+${res.coins} coins added` : `${Math.abs(res.coins)} coins deducted`;
    act("grant", () => api.admin.grantCoins(u.id, res.coins, res.note), label);
  }

  const name = u?.name ?? row?.name ?? "…";
  const email = u?.email ?? row?.email ?? "";
  const joined = u?.created_at ?? row?.created_at ?? null;

  return (
    <>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--mint)] text-[15px] font-bold text-[#12372a]"
              aria-hidden="true"
            >
              {(name || email || "?").slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-semibold text-[var(--ink)]">{name}</h2>
              <p className="truncate text-[13px] text-[var(--grey)]">
                {email}
                {joined ? ` · joined ${day(joined)}` : ""}
              </p>
            </div>
          </div>
          {closable && (
            <button type="button" onClick={onClose} className="focus-ring rounded-lg p-1.5 text-muted hover:bg-surface-2" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        {err ? (
          <div className="mt-6 space-y-3">
            <ErrorBox message={err} />
            <Button size="sm" variant="secondary" onClick={load}>
              Retry
            </Button>
          </div>
        ) : !d || !u ? (
          <Skeleton className="mt-6 h-64 !rounded-xl" />
        ) : (
          <div className="mt-4 space-y-7">
            <div>
              <Kv k="Coins left" v={d.coins.balance.toLocaleString("en-IN")} />
              <Kv k="Paid so far" v={row ? `₹${(row.paid_total_paise / 100).toLocaleString("en-IN")}` : "—"} />
              <Kv k="AI cost this month" v={row ? money(row.platform_cost_month) : "—"} />
              <Kv k="Applications" v={u.jobs.toLocaleString("en-IN")} />
              <Kv k="Last active" v={day(u.last_active)} />
            </div>

            <Section title="Coins">
              <p className="text-sm">
                Balance <b className="tabular-nums">{d.coins.balance.toLocaleString("en-IN")}</b>
                {d.coins.expiring_soon > 0 && d.coins.expiring_at && (
                  <span className="text-muted"> · {d.coins.expiring_soon} expire {day(d.coins.expiring_at)}</span>
                )}
              </p>
              {d.lots.length > 0 && (
                <ul className="divide-y divide-border rounded-xl border border-border text-xs">
                  {d.lots.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span>
                        <b className="tabular-nums">{l.remaining}</b> of {l.coins} · {l.source}
                        {l.note ? ` · ${l.note}` : ""}
                      </span>
                      {l.expires_at && !neverExpires(l.expires_at) ? (
                        <span className={l.expires_at > now ? "text-muted" : "text-muted line-through"}>until {day(l.expires_at)}</span>
                      ) : (
                        <span className="text-muted">never expires</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" loading={busy === "grant"} onClick={() => adjustCoins("add")}>
                  + Add coins
                </Button>
                {d.coins.balance > 0 && (
                  <Button size="sm" variant="secondary" loading={busy === "grant"} onClick={() => adjustCoins("deduct")}>
                    − Remove
                  </Button>
                )}
              </div>
            </Section>

            <Section title="Coin history">
              {d.history.length === 0 ? (
                <p className="text-sm text-muted">Nothing yet.</p>
              ) : (
                <div className="space-y-2">
                  <div className="flex gap-1">
                    {(
                      [
                        { id: "all", label: `All (${d.history.length})` },
                        { id: "added", label: "Added (+)" },
                        { id: "spent", label: "Spent / Deducted (−)" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setHistFilter(f.id)}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-medium ${histFilter === f.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
                    {d.history
                      .filter((h) => (histFilter === "added" ? h.delta > 0 : histFilter === "spent" ? h.delta < 0 : true))
                      .map((h) => (
                        <li key={h.id} className="flex flex-wrap justify-between gap-2">
                          <span className={h.refunded ? "text-muted line-through" : ""}>
                            {h.label}
                            {h.job_title ? ` · ${h.job_title}` : ""}
                          </span>
                          <span className="tabular-nums">
                            <b>{h.delta > 0 ? `+${h.delta}` : h.delta}</b> <span className="text-muted">{day(h.created_at)}</span>
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </Section>

            <Section title="Payments">
              {d.payments.length === 0 ? (
                <p className="text-sm text-muted">No payments.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {d.payments.map((p) => (
                    <li key={p.order_id} className="flex flex-wrap justify-between gap-2">
                      <span>{p.item ?? "coins"} · ₹{p.amount_paise / 100} · <b>{p.status.replace("_", " ")}</b></span>
                      <span className="text-muted">{day(p.paid_at ?? p.created_at)} · {p.payment_id ?? p.order_id}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="AI use, last 30 days">
              {d.ai_last_30_days.length === 0 ? (
                <p className="text-sm text-muted">None.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-1 text-xs">
                  {d.ai_last_30_days.map((r) => (
                    <li key={r.kind} className="flex justify-between rounded-lg bg-surface-2 px-3 py-1.5">
                      <span>{r.kind.replace("_", " ")}</span>
                      <span className="tabular-nums">{r.n} · {money(r.cost_usd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Account">
              <div className="flex flex-wrap gap-2">
                {!u.email_verified && (
                  <>
                    <Button size="sm" loading={busy === "verify"} onClick={() => act("verify", () => api.admin.verifyUser(u.id), "Email marked as confirmed")}>
                      <Check className="h-3.5 w-3.5" /> Mark email confirmed
                    </Button>
                    <Button size="sm" loading={busy === "resend"} onClick={() => act("resend", () => api.admin.resendVerification(u.id), "Confirmation link sent")}>
                      Resend confirmation
                    </Button>
                  </>
                )}
                <Button size="sm" loading={busy === "reset"} onClick={() => act("reset", () => api.admin.sendReset(u.id), "Password reset link sent")}>
                  Send password reset
                </Button>
                <Button size="sm" loading={busy === "role"} onClick={() => act("role", () => api.admin.updateUser(u.id, { role: u.role === "admin" ? "user" : "admin" }), "Role updated")}>
                  {u.role === "admin" ? "Make user" : "Make admin"}
                </Button>
                <Button size="sm" variant={u.disabled ? "secondary" : "danger"} loading={busy === "disable"} onClick={() => act("disable", () => api.admin.updateUser(u.id, { disabled: !u.disabled }), u.disabled ? "User enabled" : "User disabled and logged out")}>
                  {u.disabled ? <Check className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                  {u.disabled ? "Enable" : "Disable"}
                </Button>
                <Button size="sm" variant="danger" loading={busy === "delete"} onClick={async () => {
                  const typed = await swalPrompt({
                    title: `Delete ${u.name}'s account?`,
                    text: "This deletes their account and all data, for good. Type their email to confirm:",
                    inputType: "email",
                    placeholder: u.email,
                    confirmText: "Delete account",
                  });
                  if (!typed) return;
                  setBusy("delete");
                  api.admin
                    .deleteUser(u.id, typed)
                    .then(() => (toast("User deleted"), onChanged(), onClose()))
                    .catch((e) => toast(e instanceof Error ? e.message : "Failed", "error"))
                    .finally(() => setBusy(null));
                }}>
                  Delete
                </Button>
              </div>
              <p className="text-xs text-muted">
                Joined {day(u.created_at)} · last active {day(u.last_active)} · {u.jobs} jobs
              </p>
            </Section>

            <Section title="Admin actions on this user">
              {d.audit.length === 0 ? (
                <p className="text-sm text-muted">None yet.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {d.audit.map((a, i) => (
                    <li key={i} className="flex flex-wrap justify-between gap-2">
                      <span><b>{a.action.replaceAll("_", " ")}</b>{a.detail ? ` · ${a.detail}` : ""}</span>
                      <span className="text-muted">{a.admin_email} · {new Date(a.created_at).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        )}
    </>
  );
}

export type { AdminUser };
