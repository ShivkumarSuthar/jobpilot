"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { AdminRefreshButton, useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import type { ClaudeBill } from "@/lib/types";

const inr = (usd: number, rate: number) => `₹${(usd * rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/**
 * Claude's real bill (Anthropic Usage and Cost API, needs the read-only Admin key) next to our own figure,
 * so the admin can see whether the costs behind the coin prices are right.
 */
export function ClaudeBillCard() {
  const [bill, setBill] = useState<ClaudeBill | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback((refresh = false) => {
    setLoading(true);
    return api.admin
      .claudeBill(refresh)
      .then((d) => {
        setBill(d);
        setLastRefreshedAt(d.fetched_at ? new Date(d.fetched_at) : new Date());
      })
      .catch((e) => setBill({ connected: true, error: e instanceof Error ? e.message : "Could not load the bill", usd_to_inr: 94 }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(() => load(true));

  const card = "rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]";
  if (!bill) return <Skeleton className="h-40 !rounded-[22px]" />;

  if (!bill.connected)
    return (
      <section className={card}>
        <h2 className="text-[16px] font-semibold text-[var(--ink)]">Claude&apos;s real bill</h2>
        <p className="mt-1 text-[13px] text-[var(--grey)]">
          Add the read-only <b className="font-semibold text-[var(--ink)]">Claude Admin key</b> under AI keys below to see
          what Claude actually charged, next to our own figure. Spark margins then follow the real bill.
        </p>
      </section>
    );

  const rate = bill.usd_to_inr;
  const days = [...(bill.days ?? [])].reverse().slice(0, 14);
  const diff =
    bill.compared_ours_usd && bill.compared_real_usd !== undefined
      ? Math.round((100 * (bill.compared_real_usd - bill.compared_ours_usd)) / bill.compared_ours_usd)
      : null;

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--ink)]">Claude&apos;s real bill</h2>
          <p className="mt-0.5 text-[13px] text-[var(--grey)]">
            Last {bill.days_requested ?? 30} days, from Anthropic. Their report runs 4 to 24 hours behind.
            {bill.fetched_at && ` Checked ${new Date(bill.fetched_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`}
          </p>
        </div>
        <AdminRefreshButton
          onRefresh={() => load(true)}
          lastRefreshedAt={lastRefreshedAt}
          label="Check now"
          loading={loading}
          ariaLabel="Refresh Claude bill"
        />
      </div>

      {bill.error && (
        <p className="mt-3 rounded-[12px] bg-danger-soft px-3 py-2 text-[13px] text-danger">{bill.error}</p>
      )}

      {bill.days && (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-[16px] bg-[var(--panel)] p-4">
              <p className="text-[12.5px] text-[var(--grey)]">Claude charged</p>
              <p className="mt-1 text-[22px] font-semibold text-[var(--ink)] tabular-nums">{inr(bill.real_total_usd ?? 0, rate)}</p>
              <p className="text-[12px] text-[var(--grey)] tabular-nums">${(bill.real_total_usd ?? 0).toFixed(2)}</p>
            </div>
            <div className="rounded-[16px] bg-[var(--panel)] p-4">
              <p className="text-[12.5px] text-[var(--grey)]">Our own figure</p>
              <p className="mt-1 text-[22px] font-semibold text-[var(--ink)] tabular-nums">{inr(bill.ours_total_usd ?? 0, rate)}</p>
              <p className="text-[12px] text-[var(--grey)] tabular-nums">${(bill.ours_total_usd ?? 0).toFixed(2)}</p>
            </div>
            <div className="rounded-[16px] bg-[var(--deep)] p-4 text-white">
              <p className="text-[12.5px] text-[var(--on-deep-muted)]">Spark costs adjusted by</p>
              <p className="mt-1 text-[22px] font-semibold tabular-nums">{bill.factor ? `×${bill.factor.toFixed(2)}` : "Not yet"}</p>
              <p className="text-[12px] text-[var(--on-deep-muted)]">
                {bill.factor
                  ? `Claude charged ${diff !== null && diff >= 0 ? `${diff}% more` : `${Math.abs(diff ?? 0)}% less`} than we counted`
                  : "Needs ₹47+ of our own AI use to compare, and a gap under 3×"}
              </p>
            </div>
          </div>

          {days.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[420px] text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-[var(--grey)]">
                    <th className="py-1.5 font-medium">Day</th>
                    <th className="py-1.5 text-right font-medium">Claude charged</th>
                    <th className="py-1.5 text-right font-medium">Our figure</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.date} className="border-t border-[var(--line)]">
                      <td className="py-1.5 text-[var(--ink)]">
                        {new Date(`${d.date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{inr(d.real_usd, rate)}</td>
                      <td className="py-1.5 text-right tabular-nums text-[var(--grey)]">{inr(d.ours_usd, rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-[12px] text-[var(--grey)]">
            The bill covers your whole Anthropic organization. If you also use it outside ApplyAlter, keep ApplyAlter
            on its own organization so the two figures compare cleanly.
          </p>
        </>
      )}
    </section>
  );
}
