"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton } from "@/components/ui";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { AutofillStats } from "@/lib/types";

/** How well the extension fills forms on each application system, so the admin sees where autofill needs work.
    Fill rate = fields filled / (filled + questions and required fields still empty after the last fill). */
export function AutofillStatsCard() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AutofillStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    return api.admin
      .autofill(days)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load autofill stats"));
  }, [days]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);
  useAdminRefresh(load);

  const card = "rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]";
  const tone = (n: number | null) =>
    n === null ? "text-[var(--grey)]" : n >= 80 ? "text-success" : n >= 60 ? "text-warning" : "text-danger";

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--ink)]">Autofill by site</h2>
          <p className="mt-0.5 text-[13px] text-[var(--grey)]">
            Share of each form the extension filled, counting what was still empty after the last fill.
          </p>
        </div>
        <div className="flex gap-1 rounded-full bg-[var(--panel)] p-1" role="radiogroup" aria-label="Period">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={days === d}
              onClick={() => setDays(d)}
              className={`rounded-full px-3 py-1 text-[12.5px] font-medium ${days === d ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm" : "text-[var(--grey)]"}`}
            >
              {d} days
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mt-3 rounded-[12px] bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      {!data && !error && <Skeleton className="mt-4 h-32 !rounded-[16px]" />}
      {data && data.forms === 0 && <p className="mt-4 text-[13px] text-[var(--grey)]">No forms filled in the last {data.days} days.</p>}
      {data && data.forms > 0 && (
        <>
          <p className="mt-4 text-[13px] text-[var(--grey)]">
            <b className="text-[var(--ink)] tabular-nums">{data.forms}</b> forms ·{" "}
            <b className={`tabular-nums ${tone(data.fill_rate)}`}>{data.fill_rate ?? "–"}%</b> filled overall
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-[var(--grey)]">
                  <th className="py-1.5 font-medium">Site</th>
                  <th className="py-1.5 text-right font-medium">Forms</th>
                  <th className="py-1.5 text-right font-medium">Filled</th>
                  <th className="py-1.5 text-right font-medium">Resume in</th>
                  <th className="py-1.5 text-right font-medium">Submitted</th>
                  <th className="py-1.5 text-right font-medium" title="Forms where nothing could be filled">Nothing filled</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.ats} className="border-t border-[var(--line)]">
                    <td className="py-1.5 text-[var(--ink)]">{r.ats}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.forms}</td>
                    <td className={`py-1.5 text-right font-medium tabular-nums ${tone(r.fill_rate)}`}>{r.fill_rate ?? "–"}%</td>
                    <td className="py-1.5 text-right tabular-nums">{r.resume_rate}%</td>
                    <td className="py-1.5 text-right tabular-nums">{r.submit_rate}%</td>
                    <td className={`py-1.5 text-right tabular-nums ${r.nothing ? "text-danger" : "text-[var(--grey)]"}`}>{r.nothing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[12px] text-[var(--grey)]">
            Low fill rate or many &ldquo;nothing filled&rdquo; on a site: save that form&apos;s HTML into the extension&apos;s
            test forms and fix it there.
          </p>
        </>
      )}
    </section>
  );
}
