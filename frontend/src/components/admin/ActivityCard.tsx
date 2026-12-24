"use client";

import { Activity } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { AdminActivity } from "@/lib/types";
import { Card, ErrorBox, Skeleton } from "../ui";

const RANGES = [7, 30, 90];
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
export const mins = (m: number) =>
  m < 1
    ? `${Math.round(m * 60)} s`
    : m < 60
      ? `${m.toFixed(m < 10 ? 1 : 0)} min`
      : `${(m / 60).toFixed(1)} h`;

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string | number;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border border-border px-3 py-2.5">
      <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">
        {label}
      </p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-[11px] text-muted">{sub}</p>}
    </div>
  );
}

/* How people use the product (backend agent/activity.py): visits, active minutes, how far new people get, which
   screens they open and what they do. Admin -> Users. Clicking a person opens their timeline (onOpenUser). */
export function ActivityCard({
  onOpenUser,
}: {
  onOpenUser?: (id: number) => void;
}) {
  const [days, setDays] = useState(30);
  const [d, setD] = useState<AdminActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      api.admin
        .activity(days)
        .then((res) => (setD(res), setError(null)))
        .catch((e) =>
          setError(e instanceof Error ? e.message : "Failed to load activity"),
        ),
    [days],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);
  const top = d?.funnel[0]?.n || 0;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Activity className="h-4 w-4" aria-hidden /> How people use ApplyAlter
        </h2>
        <div className="flex gap-1" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              aria-pressed={days === r}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${days === r ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
            >
              {r} days
            </button>
          ))}
        </div>
      </div>
      <ErrorBox message={error} />
      {!d ? (
        !error && <Skeleton className="mt-4 h-48 !rounded-xl" />
      ) : (
        <div className="mt-4 space-y-6">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat
              label="People active"
              value={d.people}
              sub={`${d.today} today · ${d.week} this week`}
            />
            <Stat
              label="Visits"
              value={d.visits}
              sub={`${d.visits_per_person} per person`}
            />
            <Stat
              label="Active time"
              value={mins(d.minutes)}
              sub={`${mins(d.minutes_per_person)} per person`}
            />
            <Stat
              label="In the extension"
              value={mins(d.extension_minutes)}
              sub={
                d.minutes
                  ? `${Math.round((100 * d.extension_minutes) / d.minutes)}% of the time`
                  : ""
              }
            />
          </div>

          <div>
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">
              How far people who signed up in the last {d.days} days got
            </p>
            <ul className="mt-2 space-y-1.5">
              {d.funnel.map((s, i) => {
                const prev = i ? d.funnel[i - 1].n : s.n;
                const lost = prev - s.n;
                return (
                  <li key={s.key} title={`${s.n} of ${top} (${s.pct}%)`}>
                    <div className="flex justify-between gap-3 text-sm">
                      <span>{s.label}</span>
                      <span className="tabular-nums">
                        {s.n} <span className="text-muted">· {s.pct}%</span>
                        {i > 0 && lost > 0 && (
                          <span className="ml-2 text-[11px] text-[var(--danger,#b42318)]">
                            −{lost}
                          </span>
                        )}
                      </span>
                    </div>
                    <div
                      className="mt-1 h-1.5 rounded-full bg-surface-2"
                      aria-hidden
                    >
                      <div
                        className="h-full rounded-full bg-[var(--green)]"
                        style={{ width: `${s.pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-[11px] text-muted">
              The biggest red number is where most people stop.
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">
              People, most time first
            </p>
            {d.people_list.length === 0 ? (
              <p className="mt-2 text-xs text-muted">
                Nobody yet: visits are counted from this release on.
              </p>
            ) : (
              <div className="mt-2 max-h-80 overflow-auto rounded-xl border border-border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-surface-2 text-left text-muted">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Person</th>
                      <th className="px-2 py-1.5 text-right font-medium">
                        Visits
                      </th>
                      <th className="px-2 py-1.5 text-right font-medium">
                        Days
                      </th>
                      <th className="px-2 py-1.5 text-right font-medium">
                        Active
                      </th>
                      <th className="px-2 py-1.5 text-right font-medium">
                        Actions
                      </th>
                      <th className="px-3 py-1.5 text-right font-medium">
                        Last
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {d.people_list.map((p) => (
                      <tr
                        key={p.id}
                        className={
                          onOpenUser ? "cursor-pointer hover:bg-surface-2" : ""
                        }
                        onClick={() => onOpenUser?.(p.id)}
                      >
                        <td
                          className="max-w-[220px] truncate px-3 py-1.5"
                          title={p.email}
                        >
                          {p.name || p.email}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {p.visits}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {p.days}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {mins(p.minutes)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {p.actions}
                        </td>
                        <td className="px-3 py-1.5 text-right text-muted">
                          {when(p.last_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">Where people hit a wall</p>
            {d.walls.length === 0 ? (
              <p className="mt-2 text-xs text-muted">Nothing yet.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {d.walls.map((w) => (
                  <li key={w.label} className="flex justify-between gap-3">
                    <span className="truncate text-[var(--danger,#b42318)]">{w.label}</span>
                    <span className="shrink-0 text-muted tabular-nums">
                      {w.people} people · {w.n}×
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">
                Screens opened
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {d.top_pages.length === 0 && (
                  <li className="text-xs text-muted">Nothing yet.</li>
                )}
                {d.top_pages.map((p) => (
                  <li
                    key={`${p.client}${p.page}`}
                    className="flex justify-between gap-3"
                  >
                    <span className="truncate">
                      {p.page}{" "}
                      {p.client === "extension" && (
                        <span className="text-[11px] text-muted">
                          (extension)
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted">
                      {p.people} people · {p.n}×
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">
                What they did
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {d.top_actions.length === 0 && (
                  <li className="text-xs text-muted">Nothing yet.</li>
                )}
                {d.top_actions.map((a) => (
                  <li
                    key={`${a.client}${a.page}`}
                    className="flex justify-between gap-3"
                    title={a.page}
                  >
                    <span className="truncate">
                      {a.label}{" "}
                      {a.client === "extension" && (
                        <span className="text-[11px] text-muted">
                          (extension)
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted">
                      {a.people} people · {a.n}×
                      {a.failed > 0 && (
                        <span className="ml-1 text-[var(--danger,#b42318)]">
                          · {a.failed} failed
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-[11px] text-muted">
            Active time counts only while the screen is in front and the person
            used it in the last minute. A visit ends after 30 minutes without
            activity. Admins are left out. Failed = the action got an error, a
            missing step or &quot;not enough sparks&quot;: open the person to
            see which.
          </p>
        </div>
      )}
    </Card>
  );
}
