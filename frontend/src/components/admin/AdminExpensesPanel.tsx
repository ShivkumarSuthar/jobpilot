"use client";

import { useCallback, useEffect, useState } from "react";
import { ExpensesCard } from "@/components/admin/AdminExpenses";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { ClaudeBillCard } from "@/components/admin/ClaudeBill";
import { Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AdminOverview } from "@/lib/types";

function fmtInr(v: number): string {
  const rounded = Math.round(v);
  return `${rounded < 0 ? "−" : ""}₹${Math.abs(rounded).toLocaleString("en-IN")}`;
}

export function AdminExpensesPanel({ overview }: { overview: AdminOverview | null }) {
  const [view, setView] = useState<"manual" | "claude">("manual");
  const [manualTotal, setManualTotal] = useState<number | null>(null);
  const [manualCount, setManualCount] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.admin.expenses();
      setManualTotal(res.total);
      setManualCount(res.expenses.length);
    } catch {
      setManualTotal(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useAdminRefresh(load);

  const aiInr = overview ? Math.round(overview.platform_cost_month * overview.usd_to_inr) : null;
  const total = manualTotal !== null && aiInr !== null ? manualTotal + aiInr : null;

  return (
    <div className="space-y-4">
      {/* Combined Total Cost summary strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-[16px] bg-[var(--deep)] p-4 text-white">
          <p className="text-[12.5px] font-medium text-[var(--on-deep-muted)]">Total costs (month)</p>
          {total === null ? (
            <Skeleton className="mt-2 h-8 w-24 opacity-25" />
          ) : (
            <p className="mt-1.5 text-[28px] font-light leading-none tracking-[-0.03em] tabular-nums">{fmtInr(total)}</p>
          )}
          <span className="mt-2 inline-block text-[11.5px] font-semibold text-[var(--on-deep-accent)]">
            Subtracted automatically in P&amp;L
          </span>
        </div>

        <button
          type="button"
          onClick={() => setView("manual")}
          className={`focus-ring rounded-[16px] border p-4 text-left transition ${
            view === "manual"
              ? "border-[var(--green)] bg-[var(--surface)] shadow-[0_1px_4px_rgba(0,0,0,0.05)]"
              : "border-[var(--line)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
          }`}
        >
          <p className="text-[12.5px] font-medium text-[var(--grey)]">Manual expenses</p>
          {manualTotal === null ? (
            <Skeleton className="mt-2 h-8 w-20" />
          ) : (
            <p className="mt-1.5 text-[28px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">
              {fmtInr(manualTotal)}
            </p>
          )}
          <span className="mt-2 inline-block text-[11.5px] font-semibold text-[var(--grey)]">
            {manualCount !== null ? `${manualCount} entr${manualCount === 1 ? "y" : "ies"} this month` : "Hosting, domain, tools"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setView("claude")}
          className={`focus-ring rounded-[16px] border p-4 text-left transition ${
            view === "claude"
              ? "border-[var(--green)] bg-[var(--surface)] shadow-[0_1px_4px_rgba(0,0,0,0.05)]"
              : "border-[var(--line)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
          }`}
        >
          <p className="text-[12.5px] font-medium text-[var(--grey)]">Claude AI bill</p>
          {aiInr === null ? (
            <Skeleton className="mt-2 h-8 w-20" />
          ) : (
            <p className="mt-1.5 text-[28px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">
              {fmtInr(aiInr)}
            </p>
          )}
          <span className="mt-2 inline-block text-[11.5px] font-semibold text-[var(--grey)]">
            {overview ? `$${overview.platform_cost_month.toFixed(2)} · Anthropic Usage API` : "View real bill"}
          </span>
        </button>
      </div>

      {view === "manual" ? <ExpensesCard /> : <ClaudeBillCard />}
    </div>
  );
}
