"use client";

import { Ban, Check, Coins, RotateCcw, ShieldCheck, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, Chip, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AdminPayments, AdminUser } from "@/lib/types";

const USD_TO_INR = 85;
export const money = (usd: number) => `$${usd.toFixed(2)} (≈₹${Math.round(usd * USD_TO_INR).toLocaleString("en-IN")})`;

export function PaymentsCard() {
  const [data, setData] = useState<AdminPayments | null>(null);
  useEffect(() => {
    api.admin.payments().then(setData).catch(() => {});
  }, []);
  if (!data || (data.payments.length === 0 && data.active_pro === 0)) return null;
  return (
    <Card>
      <SectionTitle icon={<Coins className="h-4 w-4" />}>
        Payments
        <span className="text-xs font-normal text-muted">
          ₹{(data.revenue_month_paise / 100).toLocaleString("en-IN")} this month · {data.active_pro} Pro users now
        </span>
      </SectionTitle>
      {data.payments.length > 0 && (
        <ul className="divide-y divide-border text-sm">
          {data.payments.slice(0, 20).map((p) => (
            <li key={p.order_id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span className="font-medium">{p.email}</span>
              <span className="text-xs text-muted tabular-nums">
                ₹{(p.amount_paise / 100).toLocaleString("en-IN")} · {p.days} days · {new Date(p.paid_at).toLocaleString()} · {p.payment_id}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function UsersTable({ users, onChange }: { users: AdminUser[] | null; onChange: (u: AdminUser) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);

  async function patch(u: AdminUser, body: Parameters<typeof api.admin.updateUser>[1], msg: string) {
    setBusy(u.id);
    try {
      onChange(await api.admin.updateUser(u.id, body));
      toast(msg);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card padded={false}>
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <SectionTitle icon={<Users className="h-4 w-4" />}>Users</SectionTitle>
      </div>
      {!users ? (
        <div className="p-6">
          <Skeleton className="h-32 !rounded-xl" />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted uppercase">
                <th className="px-6 py-3 font-medium">User</th>
                <th className="px-3 py-3 font-medium">Jobs</th>
                <th className="px-3 py-3 font-medium">Today</th>
                <th className="px-3 py-3 font-medium">AI cost (month)</th>
                <th className="px-3 py-3 font-medium">Daily limits</th>
                <th className="px-6 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={`border-b border-border last:border-0 ${u.disabled ? "opacity-60" : ""}`}>
                  <td className="px-6 py-3">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {u.name}
                      {u.role === "admin" && <Chip tone="accent"><ShieldCheck className="h-3 w-3" /> Admin</Chip>}
                      {u.disabled && <Chip tone="bad">Disabled</Chip>}
                      {!u.email_verified && <Chip tone="bad">Unverified</Chip>}
                      {u.has_own_ai_key && <Chip tone="good">Own AI key</Chip>}
                    </div>
                    <div className="text-xs text-muted">{u.email}</div>
                  </td>
                  <td className="px-3 py-3 tabular-nums">{u.jobs}</td>
                  <td className="px-3 py-3 text-xs text-muted tabular-nums">
                    {u.runs_today} runs · {u.kits_today} AI docs
                  </td>
                  <td className="px-3 py-3 tabular-nums">{money(u.platform_cost_month)}</td>
                  <td className="px-3 py-3">
                    <LimitEditor u={u} busy={busy === u.id} onSave={(b) => patch(u, b, "Limits updated")} />
                  </td>
                  <td className="px-6 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy === u.id}
                        onClick={() => patch(u, { role: u.role === "admin" ? "user" : "admin" }, "Role updated")}
                      >
                        {u.role === "admin" ? "Make user" : "Make admin"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy === u.id}
                        onClick={async () => {
                          if (!window.confirm(`Give ${u.name} 30 days of Pro for free?`)) return;
                          try {
                            const r = await api.admin.grantPro(u.id, 30);
                            toast(`Pro until ${new Date(r.pro_until).toLocaleDateString()}`);
                          } catch (e) {
                            toast(e instanceof Error ? e.message : "Failed", "error");
                          }
                        }}
                      >
                        +30d Pro
                      </Button>
                      <Button
                        size="sm"
                        variant={u.disabled ? "secondary" : "danger"}
                        disabled={busy === u.id}
                        onClick={() => patch(u, { disabled: !u.disabled }, u.disabled ? "User enabled" : "User disabled")}
                      >
                        {u.disabled ? <Check className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                        {u.disabled ? "Enable" : "Disable"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function LimitEditor({
  u,
  busy,
  onSave,
}: {
  u: AdminUser;
  busy: boolean;
  onSave: (body: Parameters<typeof api.admin.updateUser>[1]) => void;
}) {
  const [runs, setRuns] = useState(u.run_limit?.toString() ?? "");
  const [kits, setKits] = useState(u.kit_limit?.toString() ?? "");
  useEffect(() => {
    setRuns(u.run_limit?.toString() ?? "");
    setKits(u.kit_limit?.toString() ?? "");
  }, [u.run_limit, u.kit_limit]);

  const changed = runs !== (u.run_limit?.toString() ?? "") || kits !== (u.kit_limit?.toString() ?? "");
  const custom = u.run_limit !== null || u.kit_limit !== null;
  const small = "focus-ring h-8 w-14 rounded-lg border border-border bg-background px-2 text-xs tabular-nums focus:border-accent";

  function save() {
    onSave({
      ...(runs === "" ? { reset_run_limit: true } : { run_limit: Number(runs) }),
      ...(kits === "" ? { reset_kit_limit: true } : { kit_limit: Number(kits) }),
    });
  }

  return (
    <div className="flex items-center gap-1.5 text-xs text-muted">
      <input className={small} placeholder="def." value={runs} inputMode="numeric" onChange={(e) => setRuns(e.target.value.replace(/\D/g, ""))} title="AI runs per day (empty = platform default)" />
      runs
      <input className={small} placeholder="def." value={kits} inputMode="numeric" onChange={(e) => setKits(e.target.value.replace(/\D/g, ""))} title="Kits per day (empty = platform default)" />
      kits
      {changed && (
        <Button size="sm" variant="soft" loading={busy} onClick={save}>
          Save
        </Button>
      )}
      {!changed && custom && (
        <button
          className="rounded p-1 hover:bg-surface-2"
          title="Back to platform defaults"
          onClick={() => onSave({ reset_run_limit: true, reset_kit_limit: true })}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
