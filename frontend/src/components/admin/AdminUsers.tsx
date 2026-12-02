"use client";

import { Ban, Check, ChevronLeft, ChevronRight, Download, RefreshCw, Search, ShieldCheck, Users, X } from "lucide-react";
import { Portal } from "@/components/Portal";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { swalGrantCoins, swalPrompt, useToast } from "@/components/Toast";
import { neverExpires } from "@/lib/coinValidity";
import { Button, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import type { AdminUser, AdminUserDetail, AdminUsersPage } from "@/lib/types";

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
  { id: "paid", label: "Most paid" },
  { id: "cost", label: "Highest AI cost" },
  { id: "coins", label: "Most coins" },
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
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin
      .users({ q: query, status, sort, limit: PAGE, offset })
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(e.message));
  }, [query, status, sort, offset]);
  useEffect(load, [load]);
  useEffect(() => {
    const t = setTimeout(() => (setQuery(q), setOffset(0)), 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <Card padded={false}>
      <div className="space-y-3 p-5 pb-3 sm:p-6 sm:pb-3">
        <SectionTitle
          icon={<Users className="h-4 w-4" />}
          aside={
            <div className="flex items-center gap-2">
              {data && <span className="text-xs text-muted">{data.total} users</span>}
              {data && data.users.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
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
              <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh users">
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
          }
        >
          Users
        </SectionTitle>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or email"
              aria-label="Search users"
              className="focus-ring h-10 w-full rounded-xl border border-border bg-background pr-8 pl-9 text-sm"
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
          <select
            value={sort}
            onChange={(e) => (setSort(e.target.value), setOffset(0))}
            aria-label="Sort users"
            className="focus-ring h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium"
          >
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => (setStatus(f.id), setOffset(0))}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${status === f.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <ErrorBox message={error} />
      {!data ? (
        <div className="p-6"><Skeleton className="h-32 !rounded-xl" /></div>
      ) : data.users.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-muted">No users match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="rtable rtable-wide rtable-inset w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-y border-border text-left text-xs whitespace-nowrap text-muted uppercase">
                <th className="px-6 py-3 font-medium">User</th>
                <th className="px-3 py-3 font-medium">Coins</th>
                <th className="px-3 py-3 font-medium">Today</th>
                <th className="px-3 py-3 font-medium">AI cost (month)</th>
                <th className="px-3 py-3 font-medium">Paid in total</th>
                <th className="px-6 py-3 font-medium">Joined</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => setOpen(u.id)}
                  className={`cursor-pointer border-b border-border last:border-0 hover:bg-surface-2/60 ${u.disabled ? "opacity-60" : ""}`}
                >
                  <td className="rt-main px-6 py-3">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {u.name}
                      {u.role === "admin" && <Chip tone="accent"><ShieldCheck className="h-3 w-3" /> Admin</Chip>}
                      {u.disabled && <Chip tone="bad">Disabled</Chip>}
                      {!u.email_verified && <Chip tone="bad">Unverified</Chip>}
                    </div>
                    <div className="text-xs text-muted">{u.email}</div>
                  </td>
                  <td data-label="Coins" className="px-3 py-3 text-xs">
                    <b className="tabular-nums">{u.role === "admin" ? "-" : u.coins.toLocaleString("en-IN")}</b>
                    <span className="block text-muted">{u.paid ? "bought" : "free only"} · {u.coins_spent_month} spent this month</span>
                  </td>
                  <td data-label="Today" className="px-3 py-3 text-xs text-muted tabular-nums">{u.scores_today} scores · {u.docs_today} docs</td>
                  <td data-label="AI cost (month)" className="px-3 py-3 whitespace-nowrap tabular-nums">{money(u.platform_cost_month)}</td>
                  <td data-label="Paid in total" className="px-3 py-3 whitespace-nowrap tabular-nums">₹{(u.paid_total_paise / 100).toLocaleString("en-IN")}</td>
                  <td data-label="Joined" className="px-6 py-3 text-xs whitespace-nowrap text-muted">{day(u.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > PAGE && (
        <div className="flex items-center justify-between border-t border-border px-6 py-3 text-xs text-muted">
          <span>
            {offset + 1}–{Math.min(offset + PAGE, data.total)} of {data.total}
          </span>
          <div className="flex gap-2">
            <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} aria-label="Previous page">
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)} aria-label="Next page">
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
      {open !== null && <UserDrawer id={open} onClose={() => setOpen(null)} onChanged={load} />}
    </Card>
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

/** One user: coins (balance, batches, history, give coins), payments, AI use, support actions, admin history. */
function UserDrawer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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

  return (
    <Portal>
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45" onClick={onClose} role="dialog" aria-modal="true" aria-label="User details">
      <div className="h-full w-full max-w-xl overflow-y-auto bg-surface p-6 shadow-[var(--shadow-lg)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">{u?.name ?? "…"}</h2>
            <p className="text-sm text-muted">{u?.email}</p>
          </div>
          <button type="button" onClick={onClose} className="focus-ring rounded-lg p-1.5 text-muted hover:bg-surface-2" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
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
          <div className="mt-6 space-y-7">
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
                  + Give coins
                </Button>
                {d.coins.balance > 0 && (
                  <Button size="sm" variant="secondary" loading={busy === "grant"} onClick={() => adjustCoins("deduct")}>
                    − Deduct coins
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
      </div>
    </div>
    </Portal>
  );
}

export type { AdminUser };
