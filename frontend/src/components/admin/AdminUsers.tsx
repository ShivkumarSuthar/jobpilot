"use client";

import { Url } from "@/components/Url";
import { useUrlText } from "@/lib/useUrlParam";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  BookmarkPlus,
  Check,
  Coins,
  Copy,
  Download,
  KeyRound,
  Mail,
  MailCheck,
  MailPlus,
  MoreHorizontal,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { Portal } from "@/components/Portal";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { swalConfirm, swalGrantCoins, swalPrompt, useToast } from "@/components/Toast";
import { neverExpires } from "@/lib/coinValidity";
import { Button, Card, Chip, ErrorBox, Skeleton } from "@/components/ui";
import { api, type BulkUserAction } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import type {
  AdminUser,
  AdminUserActivity,
  AdminUserDetail,
  AdminUsersPage,
  DirectEmailPreview,
  DirectEmailTemplate,
} from "@/lib/types";
import { mins } from "@/components/admin/ActivityCard";
import { Pager } from "@/components/Pager";
import { Select } from "@/components/Select";
import { sparks } from "@/lib/sparks";
import { BulkPill, SortTh } from "@/components/admin/TableKit";

const NOTICE_MAX = 5; // keep in step with admin/users.py NOTICE_MAX
const DIRECT_EMAIL_MAX = 200; // admin/users.py DirectEmailBody.user_ids max_length

const USD_TO_INR = 94; // keep in step with backend agent/llm.py
export const money = (usd: number) => `$${usd.toFixed(2)} (≈₹${Math.round(usd * USD_TO_INR).toLocaleString("en-IN")})`;

const FILTERS = [
  { id: "", label: "All users" },
  { id: "paid", label: "Bought sparks" },
  { id: "free", label: "Never paid" },
  { id: "no_coins", label: "No sparks left" },
  { id: "unverified", label: "Unverified" },
  { id: "no_phone", label: "No mobile number" },
  { id: "disabled", label: "Disabled" },
  { id: "admin", label: "Admins" },
];

const STAGE_OPTIONS = [
  { id: "", label: "All stages" },
  { id: "email", label: "No email confirm" },
  { id: "phone", label: "No mobile number" },
  { id: "resume", label: "No resume" },
  { id: "role", label: "No role" },
  { id: "action", label: "No job action" },
  { id: "away", label: "Away 10d+" },
  { id: "active", label: "Active" },
  { id: "emails_ok", label: "Email OK (opted in)" },
  { id: "no_email_ok", label: "No email opt-in" },
];

const STAGE_META: Record<string, { short: string; className: string }> = {
  email: { short: "No email", className: "bg-danger-soft text-danger ring-danger/20" },
  phone: { short: "No phone", className: "bg-warning-soft text-warning ring-warning/20" },
  resume: { short: "No resume", className: "bg-accent-soft text-accent ring-accent/20" },
  role: { short: "No role", className: "bg-accent-soft text-accent ring-accent/20" },
  action: { short: "No action", className: "bg-surface-2 text-foreground ring-border" },
  away: { short: "Away 10d+", className: "bg-warning-soft text-warning ring-warning/20" },
  active: { short: "Active", className: "bg-success-soft text-success ring-success/20" },
};

const QUICK_PAGES = [
  { path: "", label: "No button" },
  { path: "/dashboard", label: "Dashboard (/dashboard)" },
  { path: "/score", label: "Resume (/score)" },
  { path: "/settings", label: "Role & cities (/settings)" },
  { path: "/jobs", label: "Jobs (/jobs)" },
  { path: "/tracker", label: "Tracker (/tracker)" },
  { path: "/account", label: "Sparks & account (/account)" },
  { path: "/chrome-extension", label: "Chrome extension" },
];

const SORTS = [
  { id: "", label: "Newest first" },
  { id: "joined_asc", label: "Oldest first" },
  { id: "name_asc", label: "Name A–Z" },
  { id: "name", label: "Name Z–A" },
  { id: "coins", label: "Most sparks" },
  { id: "coins_asc", label: "Fewest sparks" },
  { id: "cost", label: "Highest AI cost" },
  { id: "cost_asc", label: "Lowest AI cost" },
  { id: "paid", label: "Most paid" },
  { id: "paid_asc", label: "Least paid" },
  { id: "active", label: "Recently active" },
];

const PAGE = 50;
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
const stamp = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function StageBadge({ stage, label }: { stage?: string; label?: string }) {
  if (!stage || !STAGE_META[stage]) return <span className="text-xs text-muted">—</span>;
  const meta = STAGE_META[stage];
  return (
    <span
      title={label || meta.short}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset ${meta.className}`}
    >
      {meta.short}
    </span>
  );
}

function EmailOkBadge({ ok, verified }: { ok?: boolean; verified: boolean }) {
  if (ok) {
    return (
      <span
        title="Verified email and opted into reminders/tips"
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-success ring-1 ring-inset ring-success/20"
      >
        <Check className="h-3 w-3" /> Yes
      </span>
    );
  }
  return (
    <span
      title={verified ? "User has not opted into reminder/tip emails" : "Email address is not verified yet"}
      className="inline-flex items-center whitespace-nowrap rounded-full bg-surface-2 px-2 py-0.5 text-[11.5px] font-medium text-muted ring-1 ring-inset ring-border"
    >
      No
    </span>
  );
}

export function UsersTable() {
  const [data, setData] = useState<AdminUsersPage | null>(null);
  // search, filters and the opened user live in the address: /admin/users?q=priya&status=paid&stage=resume&user=42
  const [q, setQ] = useUrlText("q");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useUrlText("status");
  const [stage, setStage] = useUrlText("stage");
  const [sort, setSort] = useUrlText("sort");
  const [page, setPage] = useState(1);
  const asked = useRef(0);
  const listTop = useRef<HTMLDivElement>(null);
  const [openRaw, setOpenRaw] = useUrlText("user");
  const open = /^\d+$/.test(openRaw) ? Number(openRaw) : null;
  const setOpen = useCallback((id: number | null) => setOpenRaw(id ? String(id) : ""), [setOpenRaw]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const [emailTargets, setEmailTargets] = useState<AdminUser[] | null>(null);
  const toast = useToast();

  const load = useCallback(() => {
    const mine = ++asked.current; // pages turned quickly: only the last answer counts
    return api.admin
      .users({ q: query, status, stage, sort, limit: PAGE, offset: (page - 1) * PAGE })
      .then((p) => {
        if (mine !== asked.current) return;
        const last = Math.max(1, Math.ceil(p.total / PAGE));
        if (page > last) return setPage(last); // the last page emptied (accounts deleted)
        setData(p);
        setError(null);
      })
      .catch((e) => {
        if (mine === asked.current) setError(e instanceof Error ? e.message : "Couldn't load users");
      });
  }, [query, status, stage, sort, page]);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);
  // Bulk actions work on the rows on screen, so nothing stays ticked out of sight on another page.
  useEffect(() => setSelected(new Set()), [query, status, stage, sort, page]);
  useEffect(() => {
    const t = setTimeout(() => (setQuery(q), setPage(1)), 300);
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

  const sortBy = (s: string) => (setSort(s), setPage(1));
  const picked = () => (data?.users ?? []).filter((u) => selected.has(u.id));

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
    runBulk("coins", `+${sparks(res.coins)} added`, "grant_coins", picked(), { coins: res.coins, note: res.note });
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

  // Full-focus inline User Details V2 workspace
  if (open !== null) {
    const loaded = data?.users ?? [];
    const idx = loaded.findIndex((u) => u.id === open);
    const prevId = idx > 0 ? loaded[idx - 1].id : null;
    const nextId = idx >= 0 && idx < loaded.length - 1 ? loaded[idx + 1].id : null;
    return (
      <>
        <UserDetailWorkspace
          key={open}
          id={open}
          row={idx >= 0 ? loaded[idx] : undefined}
          onClose={() => setOpen(null)}
          onChanged={load}
          onEmailUser={(user) => setEmailTargets([user])}
          onPrev={prevId !== null ? () => setOpen(prevId) : undefined}
          onNext={nextId !== null ? () => setOpen(nextId) : undefined}
          positionLabel={idx >= 0 ? `${idx + 1} of ${loaded.length}` : undefined}
        />
        {emailTargets && (
          <DirectEmailModal
            recipients={emailTargets}
            onClose={() => setEmailTargets(null)}
            onSent={() => {
              setEmailTargets(null);
              void load();
            }}
          />
        )}
      </>
    );
  }

  const unverified = picked().filter((u) => !u.email_verified);
  const active = picked().filter((u) => !u.disabled);
  const anyDisabled = picked().some((u) => u.disabled);
  const counts = data?.stage_counts;

  return (
    <Card padded={false} className="min-w-0">
      <div ref={listTop} className="scroll-mt-4 space-y-3 p-5 pb-3 sm:p-6 sm:pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 flex items-center gap-2 text-[15px] font-semibold">
            <Users className="h-4 w-4 text-[var(--accent)]" /> Users
            {data && (
              <span className="rounded-full bg-[var(--mint)] px-2 py-0.5 text-[12px] font-semibold tabular-nums">
                {data.total}
              </span>
            )}
          </h2>
          <div className="relative min-w-[200px] flex-1">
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
            value={stage}
            onChange={(e) => (setStage(e.target.value), setPage(1))}
            aria-label="Filter by stage"
            className={`focus-ring h-9 rounded-xl border px-3 text-xs font-medium ${
              stage ? "border-[var(--deep)] bg-[var(--mint)]" : "border-border bg-background"
            }`}
          >
            {STAGE_OPTIONS.map((opt) => {
              const n = opt.id && counts ? counts[opt.id] : undefined;
              return (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                  {n !== undefined ? ` (${n})` : ""}
                </option>
              );
            })}
          </Select>
          <Select
            value={status}
            onChange={(e) => (setStatus(e.target.value), setPage(1))}
            aria-label="Filter users"
            className={`focus-ring h-9 rounded-xl border px-3 text-xs font-medium ${
              status ? "border-[var(--deep)] bg-[var(--mint)]" : "border-border bg-background"
            }`}
          >
            {FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </Select>
          <Select
            value={sort}
            onChange={(e) => (setSort(e.target.value), setPage(1))}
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
                  [
                    "Name",
                    "Email",
                    "Role",
                    "Stage",
                    "Email OK",
                    "Verified",
                    "Mobile",
                    "Signup location",
                    "Latest location",
                    "Source",
                    "Medium",
                    "Campaign",
                    "Disabled",
                    "Sparks",
                    "AI Cost Month ($)",
                    "Paid Total (INR)",
                    "Joined",
                  ],
                  data.users.map((u) => [
                    u.name,
                    u.email,
                    u.role,
                    u.stage_label ?? "",
                    u.emails_ok ? "yes" : "no",
                    u.email_verified ? "yes" : "no",
                    u.phone_verified ? u.phone ?? "" : "",
                    u.signup_location,
                    u.last_location,
                    u.source ?? "",
                    u.signup_medium ?? "",
                    u.signup_campaign ?? "",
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
        </div>
        {(stage || status || q) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>Active filters:</span>
            {stage && (
              <button
                type="button"
                onClick={() => (setStage(""), setPage(1))}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mint)] px-2.5 py-0.5 font-medium text-[var(--ink)] hover:opacity-80"
              >
                Stage: {STAGE_OPTIONS.find((s) => s.id === stage)?.label ?? stage} <X className="h-3 w-3" />
              </button>
            )}
            {status && (
              <button
                type="button"
                onClick={() => (setStatus(""), setPage(1))}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mint)] px-2.5 py-0.5 font-medium text-[var(--ink)] hover:opacity-80"
              >
                {FILTERS.find((f) => f.id === status)?.label ?? status} <X className="h-3 w-3" />
              </button>
            )}
            {q && (
              <button
                type="button"
                onClick={() => (setQ(""), setPage(1))}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mint)] px-2.5 py-0.5 font-medium text-[var(--ink)] hover:opacity-80"
              >
                Search: &ldquo;{q}&rdquo; <X className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => (setStage(""), setStatus(""), setQ(""), setPage(1))}
              className="font-semibold text-[var(--accent)] hover:underline"
            >
              Clear all
            </button>
          </div>
        )}
      </div>

      <BulkPill
        count={selected.size}
        busy={bulkBusy}
        onClear={() => setSelected(new Set())}
        actions={[
          {
            key: "email",
            label: "Send email",
            icon: Mail,
            onClick: () => {
              const list = picked();
              // the server takes 200 per send (DirectEmailBody): say so instead of a bare "invalid request"
              if (list.length > DIRECT_EMAIL_MAX) {
                toast(`Send email works for up to ${DIRECT_EMAIL_MAX} people at a time. You picked ${list.length}.`, "error");
                return;
              }
              setEmailTargets(list);
            },
          },
          { key: "coins", label: "Add sparks", busyLabel: "Adding...", icon: Coins, onClick: bulkCoins },
          {
            key: "disable",
            label: "Disable",
            busyLabel: "Disabling...",
            icon: Ban,
            onClick: () => bulkDisable(true),
            hidden: active.length === 0,
          },
          {
            key: "enable",
            label: "Enable",
            busyLabel: "Enabling...",
            icon: Check,
            onClick: () => bulkDisable(false),
            hidden: active.length > 0 || !anyDisabled,
          },
          { key: "delete", label: "Delete", busyLabel: "Deleting...", icon: Trash2, onClick: bulkDelete, danger: true },
        ]}
        more={[
          {
            key: "verify",
            label: "Mark email verified",
            icon: MailCheck,
            count: unverified.length,
            disabled: !unverified.length,
            onClick: () => runBulk("verify", "Email marked as confirmed", "verify", unverified),
          },
          {
            key: "resend",
            label: "Resend confirm link",
            icon: MailPlus,
            count: unverified.length,
            disabled: !unverified.length,
            onClick: () => runBulk("resend", "Confirmation link sent", "resend_verification", unverified),
          },
          {
            key: "reset",
            label: "Send password reset",
            icon: KeyRound,
            count: active.length,
            disabled: !active.length,
            onClick: () => runBulk("reset", "Password reset link sent", "reset_password", active),
          },
        ]}
      />

      <ErrorBox message={error} />
      {!data ? (
        <div className="p-6">
          <Skeleton className="h-32 !rounded-xl" />
        </div>
      ) : data.users.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-muted">No users match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="rtable rtable-wide rtable-inset w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-y border-border text-left text-xs text-muted uppercase whitespace-nowrap">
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
                    className="h-4 w-4 accent-[var(--deep)]"
                  />
                </th>
                <SortTh label="User" col="name" firstAsc sort={sort} onSort={sortBy} className="px-3 py-3 font-medium" />
                <th className="px-3 py-3 font-medium">Stage</th>
                <th className="px-3 py-3 font-medium">Email OK</th>
                <SortTh label="Sparks" col="coins" sort={sort} onSort={sortBy} className="px-3 py-3 font-medium" />
                <SortTh label="AI cost (mo)" col="cost" sort={sort} onSort={sortBy} className="hidden px-3 py-3 font-medium xl:table-cell" />
                <SortTh label="Paid" col="paid" sort={sort} onSort={sortBy} className="px-3 py-3 font-medium" />
                <SortTh label="Joined" col="joined" defaultCol="joined" sort={sort} onSort={sortBy} className="px-6 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => setOpen(u.id)}
                  className={`cursor-pointer border-b border-border last:border-0 hover:bg-surface-2/60 ${
                    u.disabled ? "opacity-60" : ""
                  }`}
                >
                  <td className="w-10 py-3 pr-0 pl-6" onClick={(e) => e.stopPropagation()}>
                    {u.role !== "admin" && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${u.email}`}
                        checked={selected.has(u.id)}
                        onChange={() => toggle(u.id)}
                        className="h-4 w-4 accent-[var(--deep)]"
                      />
                    )}
                  </td>
                  <td className="rt-main px-3 py-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-[var(--mint)] text-[12px] font-bold text-[var(--deep)] dark:text-[var(--border-strong)]"
                        aria-hidden="true"
                      >
                        {(u.name || u.email || "?").slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-semibold text-[var(--ink)]">
                          {u.name}
                          {u.role === "admin" && (
                            <Chip tone="accent">
                              <ShieldCheck className="h-3 w-3" /> Admin
                            </Chip>
                          )}
                          {u.disabled && <Chip tone="bad">Disabled</Chip>}
                        </div>
                        <div className="text-[12px] text-[var(--grey)]">
                          <Url text={u.email} />
                          {u.phone_verified && u.phone ? ` · ${u.phone}` : ""}
                        </div>
                        {(u.signup_location || u.last_location || u.source) && (
                          <div className="text-[12px] text-[var(--grey)]">
                            {u.last_location || u.signup_location}
                            {u.source ? `${u.last_location || u.signup_location ? " · " : ""}via ${u.source}` : ""}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td data-label="Stage" className="px-3 py-3">
                    <StageBadge stage={u.stage} label={u.stage_label} />
                  </td>
                  <td data-label="Email OK" className="px-3 py-3">
                    <EmailOkBadge ok={u.emails_ok} verified={u.email_verified} />
                  </td>
                  <td data-label="Sparks" className="px-3 py-3 text-xs">
                    <b className="tabular-nums">{u.role === "admin" ? "-" : u.coins.toLocaleString("en-IN")}</b>
                    <span className="block text-muted">
                      {u.paid ? "bought" : "free only"} · {u.coins_spent_month} spent
                    </span>
                  </td>
                  <td data-label="AI cost (mo)" className="hidden px-3 py-3 whitespace-nowrap tabular-nums xl:table-cell">
                    {money(u.platform_cost_month)}
                  </td>
                  <td data-label="Paid" className="px-3 py-3 whitespace-nowrap tabular-nums">
                    ₹{(u.paid_total_paise / 100).toLocaleString("en-IN")}
                  </td>
                  <td data-label="Joined" className="px-6 py-3 text-xs whitespace-nowrap text-muted">
                    {day(u.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-3 text-xs text-muted">
          <span>
            {data.offset + 1}–{data.offset + data.users.length} of {data.total} users
          </span>
          <Pager
            page={page}
            pages={Math.ceil(data.total / PAGE)}
            onPage={(n) => {
              setPage(n);
              listTop.current?.scrollIntoView({ block: "start" });
            }}
            label="Pages of users"
          />
        </div>
      )}

      {emailTargets && (
        <DirectEmailModal
          recipients={emailTargets}
          onClose={() => setEmailTargets(null)}
          onSent={() => {
            setEmailTargets(null);
            setSelected(new Set());
            void load();
          }}
        />
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ Direct Email Composer Modal */
function DirectEmailModal({
  recipients,
  onClose,
  onSent,
}: {
  recipients: AdminUser[];
  onClose: () => void;
  onSent: () => void;
}) {
  const [templates, setTemplates] = useState<DirectEmailTemplate[]>([]);
  const [mergeTags, setMergeTags] = useState<{ key: string; label: string }[]>([
    { key: "name", label: "First name" },
    { key: "sparks", label: "Sparks balance" },
    { key: "role", label: "Target role" },
    { key: "city", label: "City" },
    { key: "jobs", label: "Jobs in list" },
    { key: "applied", label: "Applied jobs" },
  ]);
  const [selectedTplId, setSelectedTplId] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("Hi {name},\n\n");
  const [buttonLabel, setButtonLabel] = useState("");
  const [buttonPath, setButtonPath] = useState("");
  // Opted-in is the safe default; an account notice (no consent needed) goes to a few people only (server: max 5).
  const noticeAllowed = recipients.length <= NOTICE_MAX;
  const [respectConsent, setRespectConsent] = useState(true);
  const [sending, setSending] = useState(false);
  const [savingTpl, setSavingTpl] = useState(false);
  const [preview, setPreview] = useState<DirectEmailPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !sending && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  // Load saved reusable templates from backend
  useEffect(() => {
    api.admin
      .emailTemplates()
      .then((res) => {
        setTemplates(res.templates);
        if (res.merge_tags?.length) setMergeTags(res.merge_tags);
      })
      .catch(() => {
        /* keep blank composer usable even if template list fails */
      });
  }, []);

  const active = useMemo(() => recipients.filter((u) => !u.disabled), [recipients]);
  const eligible = useMemo(
    () => (respectConsent ? active.filter((u) => Boolean(u.emails_ok)) : active),
    [active, respectConsent],
  );
  const skippedConsent = respectConsent ? active.length - eligible.length : 0;
  const sample = eligible[0] ?? active[0] ?? recipients[0];
  const sampleFirst = (sample?.name || "").trim().split(" ", 1)[0] || "there";

  // Debounced live branded HTML preview using real dynamic DB fields for the first eligible user
  useEffect(() => {
    const t = window.setTimeout(() => {
      setPreviewLoading(true);
      api.admin
        .previewEmailTemplate({
          subject: subject || "Your subject line",
          body: body || "Start writing your message…",
          button_label: buttonLabel.trim(),
          button_path: buttonPath.trim(),
          respect_consent: respectConsent,
          user_id: sample?.id,
        })
        .then(setPreview)
        .catch(() => setPreview(null))
        .finally(() => setPreviewLoading(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [subject, body, buttonLabel, buttonPath, respectConsent, sample?.id]);

  function applyTemplate(tplId: string) {
    setSelectedTplId(tplId);
    if (!tplId) return;
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setSubject(tpl.subject);
    setBody(tpl.body);
    setButtonLabel(tpl.button_label);
    setButtonPath(tpl.button_path);
    setRespectConsent(tpl.respect_consent || !noticeAllowed);
  }

  async function saveAsTemplate() {
    const name = await swalPrompt({
      title: "Save as reusable template",
      text: "Give this template a short name so you can pick it again next time:",
      placeholder: "e.g. Weekend follow-up",
      confirmText: "Save template",
    });
    if (!name || name.trim().length < 2) return;
    setSavingTpl(true);
    try {
      const created = await api.admin.createEmailTemplate({
        name: name.trim(),
        subject: subject.trim(),
        body: body.trim(),
        button_label: buttonLabel.trim(),
        button_path: buttonPath.trim(),
        respect_consent: respectConsent,
      });
      setTemplates((prev) => [...prev, created]);
      setSelectedTplId(created.id);
      toast(`Saved template "${created.name}"`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save template", "error");
    } finally {
      setSavingTpl(false);
    }
  }

  const canSend =
    !sending &&
    eligible.length > 0 &&
    subject.trim().length >= 2 &&
    body.trim().length >= 2 &&
    Boolean(buttonLabel.trim()) === Boolean(buttonPath.trim());

  async function submit() {
    if (!canSend) return;
    setError(null);
    setSending(true);
    try {
      const res = await api.admin.sendUsersEmail({
        user_ids: recipients.map((u) => u.id),
        subject: subject.trim(),
        body: body.trim(),
        button_label: buttonLabel.trim(),
        button_path: buttonPath.trim(),
        respect_consent: respectConsent,
        template_id: selectedTplId,
      });
      const parts = [`Queued for ${res.sent} ${res.sent === 1 ? "user" : "users"}`];
      if (res.skipped_no_consent > 0) parts.push(`${res.skipped_no_consent} skipped (no opt-in)`);
      if (res.skipped_missing > 0) parts.push(`${res.skipped_missing} skipped (disabled/error)`);
      toast(parts.join(" · "), res.sent > 0 ? "success" : "info");
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send email");
    } finally {
      setSending(false);
    }
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-3 sm:p-5"
        onClick={() => !sending && onClose()}
        role="dialog"
        aria-modal="true"
        aria-label="Send direct email"
      >
        <div
          className="max-h-[94vh] w-full max-w-[1040px] overflow-y-auto rounded-[22px] bg-[var(--surface)] shadow-[0_0_0_1px_var(--line),0_24px_60px_rgba(0,0,0,0.28)]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-6 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-[17px] font-semibold text-[var(--ink)]">
                <Mail className="h-4 w-4 text-[var(--accent)]" />
                {recipients.length === 1 ? `Email ${recipients[0].name}` : `Send email to ${recipients.length} users`}
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[var(--grey)]">
                Pick a template to auto-fill with real dynamic user data ({sampleFirst}, sparks, role, city, jobs).
              </p>
            </div>
            <button
              type="button"
              disabled={sending}
              onClick={onClose}
              aria-label="Close"
              className="focus-ring rounded-lg p-1.5 text-muted hover:bg-surface-2"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="grid gap-5 p-6 lg:grid-cols-[1.1fr_1fr]">
            <div className="space-y-4">
              {/* Recipient chips */}
              <div>
                <span className="mb-1.5 block text-[12px] font-semibold text-[var(--grey)] uppercase">Recipients</span>
                <div className="flex flex-wrap gap-1.5">
                  {recipients.slice(0, 5).map((u) => (
                    <span
                      key={u.id}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium ring-1 ring-inset ${
                        u.emails_ok || !respectConsent
                          ? "bg-[var(--surface-2)] text-[var(--ink)] ring-[var(--line)]"
                          : "bg-warning-soft/60 text-warning ring-warning/20 line-through"
                      }`}
                      title={u.email}
                    >
                      {u.name}
                    </span>
                  ))}
                  {recipients.length > 5 && (
                    <span className="inline-flex items-center rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-[12px] font-medium text-[var(--grey)]">
                      +{recipients.length - 5} more
                    </span>
                  )}
                </div>
              </div>

              {/* Template picker */}
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="dm-template" className="text-[13px] font-semibold text-[var(--ink)]">
                    Which email to send? (Template)
                  </label>
                  <Link
                    href="/admin/comms/templates"
                    onClick={onClose}
                    className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    Manage templates ↗
                  </Link>
                </div>
                <Select
                  id="dm-template"
                  value={selectedTplId}
                  onChange={(e) => applyTemplate(e.target.value)}
                  className="focus-ring h-10 w-full rounded-[10px] border-[1.5px] border-[var(--accent)]/40 bg-[var(--accent-soft)]/30 px-3 text-[13.5px] font-semibold text-[var(--ink)]"
                >
                  <option value="">Custom / Blank email</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </div>

              {/* Consent mode toggle */}
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setRespectConsent(true)}
                  className={`focus-ring rounded-xl border-[1.5px] p-3 text-left transition ${
                    respectConsent ? "border-[var(--accent)] bg-[var(--accent-soft)]/50" : "border-[var(--line)] bg-[var(--surface)]"
                  }`}
                >
                  <b className="block text-[13px] text-[var(--ink)]">Opted-in only</b>
                  <span className="mt-0.5 block text-[11.5px] text-[var(--grey)]">
                    Includes unsubscribe link (k=tips). Skips non-consenting users.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRespectConsent(false)}
                  disabled={!noticeAllowed}
                  title={noticeAllowed ? undefined : `An account notice goes to at most ${NOTICE_MAX} people.`}
                  className={`focus-ring rounded-xl border-[1.5px] p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    !respectConsent ? "border-[var(--accent)] bg-[var(--accent-soft)]/50" : "border-[var(--line)] bg-[var(--surface)]"
                  }`}
                >
                  <b className="block text-[13px] text-[var(--ink)]">Support / account notice</b>
                  <span className="mt-0.5 block text-[11.5px] text-[var(--grey)]">
                    {noticeAllowed
                      ? "About their account (billing, replies, help). Skips people who said no to emails."
                      : `Only for up to ${NOTICE_MAX} people at a time.`}
                  </span>
                </button>
              </div>

              {respectConsent && skippedConsent > 0 && (
                <p className="rounded-xl bg-warning-soft px-3 py-2 text-[12.5px] text-warning">
                  {skippedConsent} {skippedConsent === 1 ? "user will" : "users will"} be skipped because they haven&apos;t
                  verified their email or opted into reminders.
                </p>
              )}

              {/* Subject */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="dm-subject" className="text-[13px] font-semibold text-[var(--ink)]">
                    Subject
                  </label>
                  <button
                    type="button"
                    onClick={() => setSubject((s) => `${s}${s && !s.endsWith(" ") ? " " : ""}{name}`)}
                    className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:opacity-80"
                  >
                    + {"{name}"}
                  </button>
                </div>
                <input
                  id="dm-subject"
                  maxLength={150}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Quick question about your ApplyAlter setup"
                  className="focus-ring h-10 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                />
              </div>

              {/* Dynamic Merge Tags + Message body */}
              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
                  <label htmlFor="dm-body" className="text-[13px] font-semibold text-[var(--ink)]">
                    Message
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {mergeTags.slice(0, 6).map((tag) => (
                      <button
                        key={tag.key}
                        type="button"
                        title={tag.label}
                        onClick={() => setBody((b) => `${b}{${tag.key}}`)}
                        className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                      >
                        +{`{${tag.key}}`}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  id="dm-body"
                  maxLength={4000}
                  rows={5}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="focus-ring w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] p-3 text-[14px]"
                />
                <p className="mt-1 text-[11.5px] text-[var(--grey)]">
                  Empty line = new paragraph, <code>- </code> = bullet list. Values fill per user when sent.
                </p>
              </div>

              {/* Optional button */}
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="dm-btn-label" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">
                    Button label <span className="font-normal text-[var(--grey)]">(optional)</span>
                  </label>
                  <input
                    id="dm-btn-label"
                    maxLength={40}
                    value={buttonLabel}
                    onChange={(e) => setButtonLabel(e.target.value)}
                    placeholder="Upload resume"
                    className="focus-ring h-9 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor="dm-btn-path" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">
                    Button link / page
                  </label>
                  <Select
                    id="dm-btn-path"
                    value={QUICK_PAGES.some((p) => p.path === buttonPath) ? buttonPath : "__custom"}
                    onChange={(e) => {
                      if (e.target.value !== "__custom") setButtonPath(e.target.value);
                    }}
                    className="focus-ring h-9 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-2.5 text-[13px]"
                  >
                    {QUICK_PAGES.map((p) => (
                      <option key={p.path} value={p.path}>
                        {p.label}
                      </option>
                    ))}
                    <option value="__custom">Custom URL / path</option>
                  </Select>
                </div>
              </div>
              {(!QUICK_PAGES.some((p) => p.path === buttonPath) || buttonPath.startsWith("https://")) && (
                <input
                  maxLength={500}
                  value={buttonPath}
                  onChange={(e) => setButtonPath(e.target.value)}
                  placeholder="/score or https://..."
                  className="focus-ring h-9 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]"
                />
              )}

              <ErrorBox message={error} />
            </div>

            {/* Real Branded HTML Preview with Dynamic DB Values */}
            <div className="flex flex-col rounded-[16px] border border-[var(--line)] bg-[var(--surface-2)]/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[var(--grey)] uppercase">
                  Branded HTML preview {sample ? `· ${sampleFirst}` : ""}
                </span>
                {previewLoading && <span className="text-[11px] text-[var(--grey)]">Updating…</span>}
              </div>
              {preview?.vars && (
                <p className="mt-1.5 rounded-lg bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--grey)]">
                  <b className="text-[var(--ink)]">Live data:</b>{" "}
                  {preview.vars.name} · {preview.vars.sparks} sparks · {preview.vars.role} · {preview.vars.city} ·{" "}
                  {preview.vars.jobs} jobs
                </p>
              )}
              <div className="mt-2.5 flex-1 overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                {preview ? (
                  <iframe
                    title="Branded email preview"
                    sandbox=""
                    srcDoc={preview.html}
                    className="h-[520px] w-full border-0"
                  />
                ) : (
                  <div className="flex h-[320px] items-center justify-center p-4 text-center text-[13px] text-[var(--grey)]">
                    Loading branded HTML preview…
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-6 py-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[12.5px] text-[var(--grey)]">
                <b className="text-[var(--ink)] tabular-nums">{eligible.length}</b> eligible
                {skippedConsent > 0 && ` · ${skippedConsent} skipped (no opt-in)`}
              </span>
              <Button
                variant="ghost"
                size="sm"
                loading={savingTpl}
                disabled={subject.trim().length < 2 || body.trim().length < 2}
                onClick={() => void saveAsTemplate()}
              >
                <BookmarkPlus className="h-3.5 w-3.5" /> Save as template
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" disabled={sending} onClick={onClose}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" loading={sending} disabled={!canSend} onClick={() => void submit()}>
                <Send className="h-3.5 w-3.5" />
                {eligible.length === 1 ? "Send to 1 user" : `Send to ${eligible.length} users`}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}

/* ------------------------------------------------------------------ User Details V2 Full-Focus Workspace */
type DetailTab = "overview" | "activity" | "billing" | "security";

function UserDetailWorkspace({
  id,
  row,
  onClose,
  onChanged,
  onEmailUser,
  onPrev,
  onNext,
  positionLabel,
}: {
  id: number;
  row?: AdminUser;
  onClose: () => void;
  onChanged: () => void;
  onEmailUser: (user: AdminUser) => void;
  onPrev?: () => void;
  onNext?: () => void;
  positionLabel?: string;
}) {
  const [d, setD] = useState<AdminUserDetail | null>(null);
  const [actData, setActData] = useState<AdminUserActivity | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [histFilter, setHistFilter] = useState<"all" | "added" | "spent">("all");
  const [actFilter, setActFilter] = useState<"all" | "actions" | "failed">("all");
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  const load = useCallback(() => {
    setErr(null);
    return Promise.all([
      api.admin.user(id).then(setD),
      api.admin
        .userActivity(id)
        .then(setActData)
        .catch(() => setActData(null)),
    ]).catch((e) => {
      const msg = e instanceof Error ? e.message : "Could not load user";
      setErr(msg);
      toast(msg, "error");
    });
  }, [id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !moreOpen) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, moreOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => moreRef.current && !moreRef.current.contains(e.target as Node) && setMoreOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [moreOpen]);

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

  async function adjustCoins(mode: "add" | "deduct") {
    if (!u || !d) return;
    const res = await swalGrantCoins(u.name, d.coins.balance, mode);
    if (!res) return;
    const label = res.coins > 0 ? `+${sparks(res.coins)} added` : `${sparks(Math.abs(res.coins))} deducted`;
    void act("grant", () => api.admin.grantCoins(u.id, res.coins, res.note), label);
  }

  async function copyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      toast("Email copied");
    } catch {
      toast("Couldn't copy email", "error");
    }
  }

  async function handleDelete(target: AdminUser) {
    const typed = await swalPrompt({
      title: `Delete ${target.name}'s account?`,
      text: "This deletes their account and all data, for good. Type their email to confirm:",
      inputType: "email",
      placeholder: target.email,
      confirmText: "Delete account",
    });
    if (!typed) return;
    setBusy("delete");
    api.admin
      .deleteUser(target.id, typed)
      .then(() => (toast("User deleted"), onChanged(), onClose()))
      .catch((e) => toast(e instanceof Error ? e.message : "Failed", "error"))
      .finally(() => setBusy(null));
  }

  const u = d?.user;
  const displayName = u?.name ?? row?.name ?? "…";
  const displayEmail = u?.email ?? row?.email ?? "";
  const wallCount = (actData?.timeline ?? []).filter((t) => t.failed).length;
  const paidInr = u ? u.paid_total_paise / 100 : 0;
  const aiCostInr = u ? u.platform_cost_month * USD_TO_INR : 0;
  const netMarginInr = Math.round(paidInr - aiCostInr);
  const maxAiCost = Math.max(
    ...(d?.ai_last_30_days.map((r) => r.cost_usd) ?? [0]),
    0.0001,
  );
  const now = new Date().toISOString();

  // Smart diagnosis banner for fast support triage
  const diagnosis: { tone: "bad" | "warn"; text: string } | null = u
    ? u.disabled
      ? { tone: "bad", text: "Account is currently disabled and logged out of all sessions." }
      : !u.email_verified
        ? { tone: "warn", text: "Email isn't confirmed yet — user can't receive auto emails or passwordless verification perks." }
        : wallCount > 0
          ? { tone: "warn", text: `Hit ${wallCount} failed action${wallCount === 1 ? "" : "s"} / limit wall${wallCount === 1 ? "" : "s"} recently. Check Activity tab.` }
          : u.stage === "away"
            ? { tone: "warn", text: "Hasn't opened ApplyAlter in 10+ days. Consider sending a quick check-in email." }
            : null
    : null;

  return (
    <div className="space-y-4">
      {/* Top Breadcrumb + Prev/Next Pager */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <button
            type="button"
            onClick={onClose}
            className="focus-ring inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-[var(--grey)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
          >
            <ArrowLeft className="h-4 w-4" /> Users
          </button>
          <span className="text-[var(--grey)]">/</span>
          <span className="truncate font-semibold text-[var(--ink)]">
            {displayName} <span className="font-normal text-[var(--grey)]">(#{id})</span>
          </span>
        </div>
        {(onPrev || onNext) && (
          <div className="flex items-center gap-1.5">
            {positionLabel && <span className="mr-1 text-[12px] text-[var(--grey)] tabular-nums">{positionLabel}</span>}
            <Button size="sm" variant="secondary" disabled={!onPrev} onClick={onPrev} aria-label="Previous user">
              <ArrowUp className="h-3.5 w-3.5" /> Prev
            </Button>
            <Button size="sm" variant="secondary" disabled={!onNext} onClick={onNext} aria-label="Next user">
              <ArrowDown className="h-3.5 w-3.5" /> Next
            </Button>
          </div>
        )}
      </div>

      {/* Main Header Card */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--mint)] text-[15px] font-bold text-[var(--deep)] dark:text-[var(--border-strong)]"
              aria-hidden="true"
            >
              {(displayName || displayEmail || "?").slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink)]">{displayName}</h2>
                {u?.role === "admin" && (
                  <Chip tone="accent">
                    <ShieldCheck className="h-3 w-3" /> Admin
                  </Chip>
                )}
                {u?.disabled && <Chip tone="bad">Disabled</Chip>}
                {u && <StageBadge stage={u.stage} label={u.stage_label} />}
                {u && <EmailOkBadge ok={u.emails_ok} verified={u.email_verified} />}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--grey)]">
                <Url text={displayEmail} />
                {displayEmail && (
                  <button
                    type="button"
                    onClick={() => void copyEmail(displayEmail)}
                    className="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                )}
                {u?.created_at && <span>· Joined {day(u.created_at)}</span>}
                {d?.terms && (
                  <span title={`Terms of ${d.terms.terms_version}, Privacy Policy of ${d.terms.privacy_version} (${d.terms.source})`}>
                    · Agreed to Terms {day(d.terms.created_at)}
                  </span>
                )}
                {(u?.last_location || u?.signup_location) && <span>· {u.last_location || u.signup_location}</span>}
                {u?.source && <span>· via {u.source}</span>}
              </div>
            </div>
          </div>

          {u && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => onEmailUser(u)}>
                <Mail className="h-3.5 w-3.5" /> Email user
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={busy === "reset"}
                onClick={() => void act("reset", () => api.admin.sendReset(u.id), "Password reset link sent")}
              >
                <KeyRound className="h-3.5 w-3.5" /> Send reset
              </Button>
              <Button size="sm" variant="secondary" loading={busy === "grant"} onClick={() => void adjustCoins("add")}>
                + Add sparks
              </Button>
              <div className="relative" ref={moreRef}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="More user actions"
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((v) => !v)}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
                {moreOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 z-30 mt-1.5 w-56 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-1.5 text-[13px] text-[var(--ink)]"
                    style={{ boxShadow: "var(--shadow-lg)" }}
                  >
                    {!u.email_verified && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => (setMoreOpen(false), void act("verify", () => api.admin.verifyUser(u.id), "Email marked as confirmed"))}
                          className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium hover:bg-[var(--mint)]"
                        >
                          <Check className="h-3.5 w-3.5 text-muted" /> Mark email confirmed
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => (setMoreOpen(false), void act("resend", () => api.admin.resendVerification(u.id), "Confirmation link sent"))}
                          className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium hover:bg-[var(--mint)]"
                        >
                          <MailPlus className="h-3.5 w-3.5 text-muted" /> Resend confirmation
                        </button>
                      </>
                    )}
                    {d && d.coins.balance > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => (setMoreOpen(false), void adjustCoins("deduct"))}
                        className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium hover:bg-[var(--mint)]"
                      >
                        <Coins className="h-3.5 w-3.5 text-muted" /> Remove sparks
                      </button>
                    )}
                    {u.phone_verified && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() =>
                          (setMoreOpen(false),
                          void act("phone", () => api.admin.clearPhone(u.id), "Mobile number removed"))
                        }
                        className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium hover:bg-[var(--mint)]"
                      >
                        <X className="h-3.5 w-3.5 text-muted" /> Remove phone
                      </button>
                    )}
                    <div className="my-1 border-t border-[var(--line)]" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() =>
                        (setMoreOpen(false),
                        void act(
                          "disable",
                          () => api.admin.updateUser(u.id, { disabled: !u.disabled }),
                          u.disabled ? "User enabled" : "User disabled and logged out",
                        ))
                      }
                      className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-[var(--danger)] hover:bg-danger-soft"
                    >
                      <Ban className="h-3.5 w-3.5" /> {u.disabled ? "Enable account" : "Disable account"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => (setMoreOpen(false), void handleDelete(u))}
                      className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-[var(--danger)] hover:bg-danger-soft"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete account
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Smart diagnosis banner */}
        {diagnosis && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-[13px] font-medium ${
              diagnosis.tone === "bad" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning"
            }`}
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {diagnosis.text}
            </span>
            {wallCount > 0 && !u?.disabled && u?.email_verified && (
              <button type="button" onClick={() => setTab("activity")} className="font-semibold underline">
                Open Activity
              </button>
            )}
          </div>
        )}
      </Card>

      {err ? (
        <Card className="space-y-3">
          <ErrorBox message={err} />
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      ) : !d || !u ? (
        <Skeleton className="h-72 !rounded-[22px]" />
      ) : (
        <>
          {/* 5 KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard
              label="Sparks left"
              value={d.coins.balance.toLocaleString("en-IN")}
              sub={
                d.coins.expiring_soon > 0 && d.coins.expiring_at
                  ? `${d.coins.expiring_soon} expire ${day(d.coins.expiring_at)}`
                  : `${u.coins_spent_month} spent this mo`
              }
            />
            <KpiCard label="Paid so far" value={`₹${paidInr.toLocaleString("en-IN")}`} sub={`${d.payments.length} order${d.payments.length === 1 ? "" : "s"}`} />
            <KpiCard label="AI cost (30d)" value={`₹${Math.round(aiCostInr).toLocaleString("en-IN")}`} sub={`$${u.platform_cost_month.toFixed(2)} USD`} />
            <KpiCard
              label="Net margin (30d)"
              value={`${netMarginInr >= 0 ? "+" : "−"}₹${Math.abs(netMarginInr).toLocaleString("en-IN")}`}
              sub={netMarginInr >= 0 ? "Paid minus AI cost" : "Cost above paid"}
              tone={netMarginInr >= 0 ? "good" : "bad"}
            />
            <KpiCard label="Applications" value={(u.applied ?? 0).toLocaleString("en-IN")} sub={`${u.jobs.toLocaleString("en-IN")} jobs saved/list`} />
          </div>

          {/* 4-Tab Bar */}
          <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[11px] bg-[var(--surface-2)] p-1">
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "activity", label: "Activity", badge: wallCount > 0 ? wallCount : undefined },
                { id: "billing", label: "Sparks & Billing" },
                { id: "security", label: "Account & Security" },
              ] as { id: DetailTab; label: string; badge?: number }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`focus-ring inline-flex shrink-0 items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-[13px] font-semibold whitespace-nowrap transition ${
                  tab === t.id
                    ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                {t.label}
                {t.badge !== undefined && (
                  <span className="rounded-full bg-danger-soft px-1.5 py-0.5 text-[10.5px] font-bold text-danger tabular-nums">
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* TAB 1: OVERVIEW */}
          {tab === "overview" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="space-y-4">
                <h3 className="text-[14px] font-semibold text-[var(--ink)]">AI spend breakdown (30d)</h3>
                {d.ai_last_30_days.length === 0 ? (
                  <p className="text-sm text-muted">No AI usage in the last 30 days.</p>
                ) : (
                  <ul className="space-y-3">
                    {d.ai_last_30_days.map((r) => {
                      const pct = Math.max(4, Math.round((r.cost_usd / maxAiCost) * 100));
                      return (
                        <li key={r.kind} className="space-y-1 text-[13px]">
                          <div className="flex justify-between gap-2">
                            <span className="capitalize text-[var(--ink)]">
                              {r.kind.replaceAll("_", " ")} <span className="text-muted">· {r.n}</span>
                            </span>
                            <span className="font-semibold tabular-nums">{money(r.cost_usd)}</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                            <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>

              <Card>
                <h3 className="mb-2 text-[14px] font-semibold text-[var(--ink)]">Profile &amp; acquisition</h3>
                <Kv k="Stage" v={<StageBadge stage={u.stage} label={u.stage_label} />} />
                <Kv k="Email permission" v={<EmailOkBadge ok={u.emails_ok} verified={u.email_verified} />} />
                <Kv k="Phone" v={u.phone_verified && u.phone ? u.phone : "Not verified"} />
                <Kv k="Signup location" v={u.signup_location || "—"} />
                <Kv k="Latest location" v={u.last_location || "—"} />
                <Kv k="Source / Medium" v={[u.source, u.signup_medium].filter(Boolean).join(" / ") || "—"} />
                <Kv k="Campaign" v={u.signup_campaign || "—"} />
                <Kv k="Last active" v={u.last_active ? stamp(u.last_active) : "—"} />
              </Card>

              <Card className="lg:col-span-2">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[14px] font-semibold text-[var(--ink)]">Recent admin actions</h3>
                  {d.audit.length > 5 && (
                    <button type="button" onClick={() => setTab("security")} className="text-xs font-semibold text-[var(--accent)] hover:underline">
                      View all ({d.audit.length})
                    </button>
                  )}
                </div>
                {d.audit.length === 0 ? (
                  <p className="text-sm text-muted">No admin actions recorded on this user yet.</p>
                ) : (
                  <ul className="divide-y divide-[var(--line)] text-[13px]">
                    {d.audit.slice(0, 5).map((a, i) => (
                      <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                        <span>
                          <b>{a.action.replaceAll("_", " ")}</b>
                          {a.detail ? ` · ${a.detail}` : ""}
                        </span>
                        <span className="text-xs text-muted">
                          <Url text={a.admin_email} /> · {stamp(a.created_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}

          {/* TAB 2: ACTIVITY */}
          {tab === "activity" && (
            <Card className="space-y-4">
              {!actData ? (
                <p className="text-sm text-muted">No visits recorded yet (counted from this release on).</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <KpiCard label="Visits (30d)" value={String(actData.visits_30)} sub={`${mins(actData.minutes_30)} active`} compact />
                    <KpiCard label="All time" value={`${actData.visits}`} sub={`${actData.days_active} days · ${mins(actData.minutes)}`} compact />
                    <KpiCard label="Extension" value={mins(actData.extension_minutes)} sub="Active time" compact />
                    <KpiCard label="Failed / walls" value={String(wallCount)} sub="In loaded timeline" compact tone={wallCount > 0 ? "bad" : undefined} />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: "all", label: `All (${actData.timeline.length})` },
                        { id: "actions", label: "Actions only" },
                        { id: "failed", label: `Errors / walls (${wallCount})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setActFilter(f.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                          actFilter === f.id ? "bg-foreground text-background" : "bg-[var(--surface-2)] text-muted hover:text-foreground"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <ul className="max-h-[460px] divide-y divide-[var(--line)] overflow-y-auto text-[13px]">
                    {actData.timeline
                      .filter((t) => (actFilter === "actions" ? t.kind !== "view" : actFilter === "failed" ? t.failed : true))
                      .map((t, i) => (
                        <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2" title={`${t.page} ${t.detail}`}>
                          <span className={t.failed ? "font-medium text-danger" : t.kind === "view" ? "text-muted" : "text-[var(--ink)]"}>
                            {t.label}
                            {t.failed ? ` (${t.detail.split(" ")[1] ?? "failed"})` : ""}
                            {t.client === "extension" && <span className="text-muted"> · extension</span>}
                          </span>
                          <span className="shrink-0 text-xs text-muted tabular-nums">{stamp(t.at)}</span>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </Card>
          )}

          {/* TAB 3: SPARKS & BILLING */}
          {tab === "billing" && (
            <div className="space-y-4">
              <Card className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-semibold text-[var(--ink)]">Active &amp; past spark lots</h3>
                    <p className="text-xs text-muted">
                      Balance <b className="tabular-nums">{d.coins.balance.toLocaleString("en-IN")}</b>
                      {d.coins.expiring_soon > 0 && d.coins.expiring_at && ` · ${d.coins.expiring_soon} expire ${day(d.coins.expiring_at)}`}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" loading={busy === "grant"} onClick={() => void adjustCoins("add")}>
                      + Add sparks
                    </Button>
                    {d.coins.balance > 0 && (
                      <Button size="sm" variant="secondary" loading={busy === "grant"} onClick={() => void adjustCoins("deduct")}>
                        − Remove
                      </Button>
                    )}
                  </div>
                </div>
                {d.lots.length === 0 ? (
                  <p className="text-sm text-muted">No spark lots yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-[13px]">
                      <thead className="border-y border-[var(--line)] text-xs text-muted uppercase">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Source</th>
                          <th className="px-3 py-2 font-medium">Remaining</th>
                          <th className="px-3 py-2 font-medium">Note</th>
                          <th className="py-2 pl-3 text-right font-medium">Expiry</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)]">
                        {d.lots.map((l) => (
                          <tr key={l.id}>
                            <td className="py-2 pr-3 font-medium capitalize">{l.source}</td>
                            <td className="px-3 py-2 tabular-nums">
                              <b>{l.remaining}</b> <span className="text-muted">/ {l.coins}</span>
                            </td>
                            <td className="px-3 py-2 text-muted">{l.note || "—"}</td>
                            <td className="py-2 pl-3 text-right text-xs">
                              {l.expires_at && !neverExpires(l.expires_at) ? (
                                <span className={l.expires_at > now ? "text-muted" : "text-muted line-through"}>
                                  {day(l.expires_at)}
                                </span>
                              ) : (
                                <span className="text-muted">Never</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-[var(--ink)]">Spark history</h3>
                    <div className="flex gap-1">
                      {(
                        [
                          { id: "all", label: `All (${d.history.length})` },
                          { id: "added", label: "+" },
                          { id: "spent", label: "−" },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setHistFilter(f.id)}
                          className={`rounded-lg px-2 py-0.5 text-[11.5px] font-medium ${
                            histFilter === f.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {d.history.length === 0 ? (
                    <p className="text-sm text-muted">Nothing yet.</p>
                  ) : (
                    <ul className="max-h-72 divide-y divide-[var(--line)] overflow-y-auto text-[12.5px]">
                      {d.history
                        .filter((h) => (histFilter === "added" ? h.delta > 0 : histFilter === "spent" ? h.delta < 0 : true))
                        .map((h) => (
                          <li key={h.id} className="flex justify-between gap-2 py-1.5">
                            <span className={h.refunded ? "text-muted line-through" : ""}>
                              {h.label}
                              {h.job_title ? ` · ${h.job_title}` : ""}
                            </span>
                            <span className="shrink-0 tabular-nums">
                              <b>{h.delta > 0 ? `+${h.delta}` : h.delta}</b> <span className="text-muted">{day(h.created_at)}</span>
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </Card>

                <Card className="space-y-3">
                  <h3 className="text-[14px] font-semibold text-[var(--ink)]">Payments</h3>
                  {d.payments.length === 0 ? (
                    <p className="text-sm text-muted">No payments yet.</p>
                  ) : (
                    <ul className="divide-y divide-[var(--line)] text-[12.5px]">
                      {d.payments.map((p) => (
                        <li key={p.order_id} className="flex flex-wrap justify-between gap-2 py-2">
                          <span>
                            {p.item ?? "sparks"} · <b>₹{p.amount_paise / 100}</b> · {p.status.replace("_", " ")}
                          </span>
                          <span className="text-muted">
                            {day(p.paid_at ?? p.created_at)} · {p.payment_id ?? p.order_id}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </div>
          )}

          {/* TAB 4: ACCOUNT & SECURITY */}
          {tab === "security" && (
            <div className="space-y-4">
              <Card className="space-y-3">
                <h3 className="text-[14px] font-semibold text-[var(--ink)]">Verification &amp; access</h3>
                <div className="flex flex-wrap gap-2">
                  {!u.email_verified && (
                    <>
                      <Button
                        size="sm"
                        loading={busy === "verify"}
                        onClick={() => void act("verify", () => api.admin.verifyUser(u.id), "Email marked as confirmed")}
                      >
                        <Check className="h-3.5 w-3.5" /> Mark email confirmed
                      </Button>
                      <Button
                        size="sm"
                        loading={busy === "resend"}
                        onClick={() => void act("resend", () => api.admin.resendVerification(u.id), "Confirmation link sent")}
                      >
                        Resend confirmation
                      </Button>
                    </>
                  )}
                  {u.phone_verified && (
                    <Button
                      size="sm"
                      loading={busy === "phone"}
                      onClick={() =>
                        void act(
                          "phone",
                          () => api.admin.clearPhone(u.id),
                          "Mobile number removed: they verify a new one at next login",
                        )
                      }
                    >
                      Remove mobile number ({u.phone})
                    </Button>
                  )}
                  <Button
                    size="sm"
                    loading={busy === "reset"}
                    onClick={() => void act("reset", () => api.admin.sendReset(u.id), "Password reset link sent")}
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Send password reset
                  </Button>
                </div>
              </Card>

              <Card className="space-y-3">
                <h3 className="text-[14px] font-semibold text-[var(--ink)]">Admin audit log</h3>
                {d.audit.length === 0 ? (
                  <p className="text-sm text-muted">No admin actions recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-[var(--line)] text-[13px]">
                    {d.audit.map((a, i) => (
                      <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                        <span>
                          <b>{a.action.replaceAll("_", " ")}</b>
                          {a.detail ? ` · ${a.detail}` : ""}
                        </span>
                        <span className="text-xs text-muted">
                          <Url text={a.admin_email} /> · {new Date(a.created_at).toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* Separated Danger Zone */}
              <div className="space-y-3 rounded-[18px] border border-danger/35 bg-danger-soft/30 p-5">
                <div>
                  <h3 className="text-[14px] font-semibold text-danger">Danger Zone</h3>
                  <p className="mt-0.5 text-[12.5px] text-muted">
                    These actions immediately change permissions, log the user out, or permanently erase their data.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busy === "role"}
                    onClick={() =>
                      void act(
                        "role",
                        () => api.admin.updateUser(u.id, { role: u.role === "admin" ? "user" : "admin" }),
                        "Role updated",
                      )
                    }
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> {u.role === "admin" ? "Make user" : "Make admin"}
                  </Button>
                  <Button
                    size="sm"
                    variant={u.disabled ? "secondary" : "danger"}
                    loading={busy === "disable"}
                    onClick={() =>
                      void act(
                        "disable",
                        () => api.admin.updateUser(u.id, { disabled: !u.disabled }),
                        u.disabled ? "User enabled" : "User disabled and logged out",
                      )
                    }
                  >
                    {u.disabled ? <Check className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                    {u.disabled ? "Enable account" : "Disable account"}
                  </Button>
                  <Button size="sm" variant="danger" loading={busy === "delete"} onClick={() => void handleDelete(u)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete permanently
                  </Button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone,
  compact,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "good" | "bad";
  compact?: boolean;
}) {
  return (
    <div className={`rounded-[16px] border border-[var(--line)] bg-[var(--surface)] ${compact ? "px-3.5 py-3" : "px-4 py-3.5"}`}>
      <span className="text-[12px] font-medium text-[var(--grey)]">{label}</span>
      <p
        className={`mt-1 leading-none tracking-[-0.03em] tabular-nums ${compact ? "text-[20px] font-semibold" : "text-[23px] font-light"} ${
          tone === "good" ? "text-success" : tone === "bad" ? "text-danger" : "text-[var(--ink)]"
        }`}
      >
        {value}
      </p>
      <span className="mt-1.5 block text-[11.5px] text-[var(--grey)]">{sub}</span>
    </div>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] py-[10px] text-[13.5px] first:border-0">
      <span className="text-[var(--grey)]">{k}</span>
      <span className="text-right font-semibold tabular-nums">{v}</span>
    </div>
  );
}

export type { AdminUser };
