"use client";

import { BarChart3 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Funnel, FunnelRow } from "@/lib/types";
import { Card, SectionTitle, Skeleton } from "./ui";

/* "Is this working?" Applied -> replied -> interview -> offer, and which habits get replies.
   Numbers come from the tracker: they are only as good as the statuses the user keeps up to date. */

const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 0, label: "All time" },
];

export function ResultsCard({ refreshKey = 0 }: { refreshKey?: number }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Funnel | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .funnel(days)
      .then((f) => (setData(f), setError(false)))
      .catch(() => setError(true));
  }, [days, refreshKey]);

  const t = data?.totals;
  const periodPicker = (
    <div className="flex rounded-[8px] border border-border p-0.5 text-xs">
      {PERIODS.map((p) => (
        <button
          key={p.days}
          onClick={() => setDays(p.days)}
          className={`focus-ring rounded-[8px] px-2 py-1 font-medium ${
            days === p.days ? "bg-surface-2 font-semibold text-foreground" : "text-muted hover:text-foreground"
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );

  return (
    <Card>
      <SectionTitle icon={<BarChart3 className="h-4 w-4" />} aside={periodPicker}>
        Your results
      </SectionTitle>

      {error ? (
        <p className="text-sm text-muted">Couldn&apos;t load your results.</p>
      ) : !data || !t ? (
        <Skeleton className="h-24" />
      ) : t.applied === 0 ? (
        <p className="text-sm text-muted">
          No applications {days ? `in the last ${days} days` : "yet"}. When you apply, move the job to <b>Applied</b> in
          the{" "}
          <Link href="/tracker" className="font-medium text-foreground underline">
            tracker
          </Link>
          , and mark replies and interviews there. This card then shows your reply rate and which habits (tailored
          resume, applying early, the job source) get you more replies.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-border bg-border sm:grid-cols-4">
            <Stage label="Applied" value={t.applied} />
            <Stage label="Got a reply" value={t.replied} rate={data.rates.reply} />
            <Stage label="Interview" value={t.interview} rate={data.rates.interview} />
            <Stage label="Offer" value={t.offer} rate={data.rates.offer} />
          </div>
          <p className="mt-3 text-xs text-muted">
            {t.waiting} waiting for an answer · {t.no_answer} with no answer after 2 weeks · {t.rejected} rejected
            {data.median_reply_days !== null && ` · replies usually came ${Math.round(data.median_reply_days) < 1 ? "the same day" : `after ${Math.round(data.median_reply_days)} ${Math.round(data.median_reply_days) === 1 ? "day" : "days"}`}`}
          </p>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            {data.breakdowns
              .filter((b) => b.rows.length > 0)
              .map((b) => (
                <Breakdown key={b.id} title={b.title} rows={b.rows} min={data.min_sample} />
              ))}
          </div>
          <p className="mt-4 text-xs text-muted">
            Rates are of applications sent. Groups with fewer than {data.min_sample} applications say very little yet.
            Keep the tracker up to date (mark <b>Got a reply</b> when a recruiter answers) so these numbers stay true.
          </p>
        </>
      )}
    </Card>
  );
}

function Stage({ label, value, rate }: { label: string; value: number; rate?: number }) {
  return (
    <div className="bg-surface px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">
        {value}
        {rate !== undefined && <span className="ml-1.5 text-sm font-medium text-muted">{rate}%</span>}
      </p>
    </div>
  );
}

function Breakdown({ title, rows, min }: { title: string; rows: FunnelRow[]; min: number }) {
  const best = Math.max(...rows.filter((r) => r.enough_data).map((r) => r.reply_rate), 0);
  return (
    <div>
      <p className="mb-2 text-sm font-semibold">{title}</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">{r.label}</span>
              <span className="shrink-0 text-xs text-muted tabular-nums">
                {r.enough_data ? (
                  <>
                    <b className="text-foreground">{r.reply_rate}%</b> replies · {r.interview_rate}% interviews
                  </>
                ) : (
                  `${r.applied} sent, too few to tell`
                )}
                {r.enough_data && <span className="ml-1">({r.applied})</span>}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full ${r.enough_data ? (r.reply_rate === best && best > 0 ? "bg-foreground" : "bg-muted") : "bg-border"}`}
                style={{ width: `${r.enough_data ? r.reply_rate : Math.min(100, (r.applied / min) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
