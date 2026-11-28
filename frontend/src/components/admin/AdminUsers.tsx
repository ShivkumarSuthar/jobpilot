"use client";

import { Ban, Check, ChevronLeft, ChevronRight, Search, ShieldCheck, Users, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AdminUser, AdminUserDetail, AdminUsersPage, PlanCode } from "@/lib/types";

const USD_TO_INR = 94; // keep in step with backend agent/llm.py
export const money = (usd: number) => `$${usd.toFixed(2)} (≈₹${Math.round(usd * USD_TO_INR).toLocaleString("en-IN")})`;

const PLAN_NAME: Record<PlanCode, string> = { free: "Free", base: "Base", max: "Max", sprint: "Max Sprint", month: "Max 30 days" };
const GRANTS: { code: Exclude<PlanCode, "free">; label: string }[] = [
  { code: "base", label: "Base (7 days)" },
  { code: "max", label: "Max (7 days)" },
  { code: "sprint", label: "Max Sprint (14 days)" },
  { code: "month", label: "Max 30 days" },
];
const FILTERS = [
  { id: "", label: "All" },
  { id: "paid", label: "Paid" },
  { id: "free", label: "Free" },
  { id: "unverified", label: "Unverified" },
  { id: "disabled", label: "Disabled" },
  { id: "admin", label: "Admins" },
];
const PAGE = 25;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

export function UsersTable() {
  const [data, setData] = useState<AdminUsersPage | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin
      .users({ q: query, status, plan, limit: PAGE, offset })
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(e.message));
  }, [query, status, plan, offset]);
  useEffect(load, [load]);
  useEffect(() => {
    const t = setTimeout(() => (setQuery(q), setOffset(0)), 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <Card padded={false}>
      <div className="space-y-3 p-5 pb-3 sm:p-6 sm:pb-3">
        <SectionTitle icon={<Users className="h-4 w-4" />} aside={data && <span className="text-xs text-muted">{data.total} users</span>}>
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
              className="focus-ring h-10 w-full rounded-xl border border-border bg-background pr-3 pl-9 text-sm"
            />
          </div>
          <select
            value={plan}
            onChange={(e) => (setPlan(e.target.value), setOffset(0))}
            aria-label="Filter by plan"
            className="focus-ring h-10 rounded-xl border border-border bg-background px-3 text-sm"
          >
            <option value="">Any plan</option>
            {(Object.keys(PLAN_NAME) as PlanCode[]).map((c) => (
              <option key={c} value={c}>{PLAN_NAME[c]}</option>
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
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-y border-border text-left text-xs text-muted uppercase">
                <th className="px-6 py-3 font-medium">User</th>
                <th className="px-3 py-3 font-medium">Plan</th>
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
                  <td className="px-6 py-3">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {u.name}
                      {u.role === "admin" && <Chip tone="accent"><ShieldCheck className="h-3 w-3" /> Admin</Chip>}
                      {u.disabled && <Chip tone="bad">Disabled</Chip>}
                      {!u.email_verified && <Chip tone="bad">Unverified</Chip>}
                    </div>
                    <div className="text-xs text-muted">{u.email}</div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <b>{PLAN_NAME[u.plan]}</b>
                    {u.plan_ends_at && <span className="block text-muted">until {day(u.plan_ends_at)}</span>}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted tabular-nums">{u.scores_today} scores · {u.docs_today} docs</td>
                  <td className="px-3 py-3 tabular-nums">{money(u.platform_cost_month)}</td>
                  <td className="px-3 py-3 tabular-nums">₹{(u.paid_total_paise / 100).toLocaleString("en-IN")}</td>
                  <td className="px-6 py-3 text-xs text-muted">{day(u.created_at)}</td>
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

/** One user: plan and usage, passes (end / extend), payments, AI use, support actions, admin history. */
function UserDrawer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<AdminUserDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(() => api.admin.user(id).then(setD).catch((e) => toast(e.message, "error")), [id, toast]);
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
  return (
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
        {!d || !u ? (
          <Skeleton className="mt-6 h-64 !rounded-xl" />
        ) : (
          <div className="mt-6 space-y-7">
            <Section title="Plan">
              <p className="text-sm">
                <b>{PLAN_NAME[u.plan]}</b>
                {d.usage.pass && ` until ${day(d.usage.pass.ends_at)} (${d.usage.pass.days_left} days left)`}
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <p className="rounded-lg bg-surface-2 px-3 py-2">AI scores today: <b>{d.usage.score.used_today} / {d.usage.score.per_day}</b></p>
                <p className="rounded-lg bg-surface-2 px-3 py-2">Applications: <b>{d.usage.applications.used} / {d.usage.applications.limit}</b></p>
                <p className="rounded-lg bg-surface-2 px-3 py-2">Interview practice: <b>{d.usage.practice.used} / {d.usage.practice.limit}</b></p>
                <p className="rounded-lg bg-surface-2 px-3 py-2">Recruiter searches: <b>{d.usage.recruiter.used} / {d.usage.recruiter.limit}</b></p>
              </div>
              <select
                className="focus-ring h-9 rounded-lg border border-border bg-background px-2 text-xs"
                value=""
                disabled={busy !== null}
                aria-label="Give a plan"
                onChange={(e) => {
                  const g = GRANTS.find((x) => x.code === e.target.value);
                  if (g && window.confirm(`Give ${u.name} ${g.label} for free? It starts after any pass they have.`))
                    act("grant", () => api.admin.grantPlan(u.id, g.code), `${g.label} given`);
                }}
              >
                <option value="">Give a plan for free…</option>
                {GRANTS.map((g) => <option key={g.code} value={g.code}>{g.label}</option>)}
              </select>
            </Section>

            <Section title="Passes">
              {d.passes.length === 0 ? (
                <p className="text-sm text-muted">No passes yet.</p>
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                  {d.passes.map((p) => {
                    const live = p.status === "active" && p.ends_at > now;
                    return (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                        <span>
                          <b>{PLAN_NAME[p.plan]}</b>{" "}
                          <span className="text-xs text-muted">
                            {day(p.starts_at)} → {day(p.ends_at)} · {p.source}
                            {p.amount_paise ? ` · ₹${p.amount_paise / 100}` : ""}
                          </span>
                        </span>
                        {live ? (
                          <span className="flex gap-1.5">
                            <Button size="sm" loading={busy === `x${p.id}`} onClick={() => {
                              const n = Number(window.prompt("Add how many days?", "3"));
                              if (n > 0) act(`x${p.id}`, () => api.admin.extendPass(p.id, n), `Added ${n} days`);
                            }}>
                              Extend
                            </Button>
                            <Button size="sm" variant="danger" loading={busy === `e${p.id}`} onClick={() => {
                              if (window.confirm(`End ${u.name}'s ${PLAN_NAME[p.plan]} pass now? This doesn't refund money.`))
                                act(`e${p.id}`, () => api.admin.endPass(p.id), "Pass ended");
                            }}>
                              End now
                            </Button>
                          </span>
                        ) : (
                          <Chip>{p.status === "active" ? "ended" : p.status}</Chip>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            <Section title="Payments">
              {d.payments.length === 0 ? (
                <p className="text-sm text-muted">No payments.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {d.payments.map((p) => (
                    <li key={p.order_id} className="flex flex-wrap justify-between gap-2">
                      <span>{p.item ?? "pass"} · ₹{p.amount_paise / 100} · <b>{p.status.replace("_", " ")}</b></span>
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
                <Button size="sm" variant="danger" loading={busy === "delete"} onClick={() => {
                  const typed = window.prompt(`This deletes ${u.name}'s account and all their data, for good. Type their email to confirm:`);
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
  );
}

export type { AdminUser };
