"use client";

import { ArrowUpRight, Check, MapPin, Target, TrendingUp, X } from "lucide-react";
import type { ReactNode } from "react";
import type { MarketScore, ScorePart } from "@/lib/types";
import { Card, ScoreRing, SectionTitle } from "./ui";

/* The resume market score: total, the five parts, what to fix first, what the market asks for, and where you
   fit. Shared by the in-app page and the free public check (which gets a shorter result). */

const PARTS: { id: ScorePart; label: string; hint: string }[] = [
  { id: "skills", label: "Skills the market asks for", hint: "Weighted by how many matching jobs ask for each skill" },
  { id: "level", label: "Experience level signals", hint: "What's expected at your years of experience" },
  { id: "impact", label: "Impact", hint: "Results with numbers in your points" },
  { id: "ats", label: "ATS-ready", hint: "Contact details, sections, length, tone" },
  { id: "profile", label: "Profile", hint: "Summary, projects, links, titles with dates" },
];
const BAND = { fresher: "a fresher / early-career", mid: "a mid-level", senior: "a senior" };
const STACKS = /^(mern|mean|mevn|pern|lamp)$/i;
/** "mern, react, node" -> "MERN, React, Node"; "MERN developer" stays as typed (capitalised). */
const roleName = (r: string) =>
  r
    .split(",")
    .map((phrase) => phrase.trim().split(/\s+/).map((w) => (STACKS.test(w) ? w.toUpperCase() : w)).join(" "))
    .filter(Boolean)
    .map((phrase) => phrase[0].toUpperCase() + phrase.slice(1))
    .join(", ");

export function MarketScoreView({ s, extra }: { s: MarketScore; extra?: ReactNode }) {
  const m = s.market;
  const years = s.years === null ? "experience unknown" : `${s.years} year${s.years === 1 ? "" : "s"}`;
  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="flex flex-col items-center">
            <ScoreRing score={s.total} size={120} />
            <p className="mt-2 text-xs text-muted">out of 100</p>
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">
              {roleName(s.role) || "Your role"} · {years}
            </h2>
            <p className="text-sm text-muted">
              Compared as {BAND[s.band]} candidate
              {s.years_source === "resume dates" && " (years read from your resume's dates; set them in Settings → Profile)"}.
            </p>
            {m.enough ? (
              <p className="mt-3 text-sm">
                Based on <b>{m.n} recent job posts</b> for {m.filters}.{" "}
                <b>
                  {s.fit.jobs} of {s.fit.of}
                </b>{" "}
                fit your resume today (you cover 60%+ of what they ask for).
              </p>
            ) : (
              <p className="mt-3 rounded-xl border-2 border-dashed border-foreground p-3 text-sm">
                <b>Not enough matching jobs yet</b> ({m.n} found) to judge your skills against the market honestly, so
                that part isn&apos;t scored. The rest of the score still applies. More jobs arrive with every daily search.
              </p>
            )}
            {extra}
          </div>
        </div>

        <div className="mt-6 space-y-3 border-t border-border pt-5">
          {PARTS.map((p) => {
            const v = s.parts[p.id];
            const w = s.weights[p.id];
            return (
              <div key={p.id}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">
                    {p.label} <span className="font-normal text-muted">· {p.hint}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {v === null ? <span className="text-muted">not scored</span> : <b>{Math.round(v)}</b>}
                    <span className="text-muted"> / {w}</span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--border)] dark:bg-surface-2">
                  <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${v === null ? 0 : (v / w) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {s.actions.length > 0 && (
        <Card>
          <SectionTitle icon={<TrendingUp className="h-4 w-4" />}>What to fix first</SectionTitle>
          <ol className="space-y-3">
            {s.actions.map((a, i) => (
              <li key={a.title} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {a.title} <span className="font-normal text-muted">(+{a.gain} pts)</span>
                  </p>
                  <p className="text-sm text-muted">{a.detail}</p>
                </div>
              </li>
            ))}
          </ol>
          {!!s.more_actions && (
            <p className="mt-3 text-sm text-muted">+{s.more_actions} more fixes in your full report.</p>
          )}
          <p className="mt-4 text-xs text-muted">
            Only add skills you really have. A missing skill that many jobs ask for is a good thing to learn next.
          </p>
        </Card>
      )}

      {m.demand.length > 0 && (
        <Card>
          <SectionTitle icon={<Target className="h-4 w-4" />}>What these jobs ask for</SectionTitle>
          <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
            {m.demand.map((d) => (
              <li key={d.skill} className="text-sm">
                <div className="flex items-center gap-2">
                  {d.have ? (
                    <Check className="h-4 w-4 shrink-0" aria-label="On your resume" />
                  ) : (
                    <X className="h-4 w-4 shrink-0 text-muted" aria-label="Not on your resume" />
                  )}
                  <span className={`min-w-0 flex-1 truncate ${d.have ? "font-medium" : "text-muted"}`}>{d.skill}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">{d.pct}%</span>
                </div>
                <div className="mt-1 ml-6 h-1.5 overflow-hidden rounded-full bg-[var(--border)] dark:bg-surface-2">
                  <div className={`h-full rounded-full ${d.have ? "bg-[var(--green)]" : "bg-[#d9a441]"}`} style={{ width: `${d.pct}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-muted">% = share of the {m.n} matching jobs that mention the skill. ✓ = on your resume.</p>
        </Card>
      )}

      {m.by_city.length > 0 && (
        <Card>
          <SectionTitle icon={<MapPin className="h-4 w-4" />}>City by city</SectionTitle>
          <div className="overflow-x-auto">
            <table className="rtable w-full min-w-[420px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted">
                  <th className="py-2 pr-3 font-medium">Skill</th>
                  {m.by_city.map((c) => (
                    <th key={c.city} className="px-3 py-2 font-medium">
                      {c.city} <span className="font-normal">({c.n})</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.keys(m.by_city[0].pct).map((skill) => (
                  <tr key={skill} className="border-b border-border last:border-0">
                    <td className="rt-main py-2 pr-3 font-medium">{skill}</td>
                    {m.by_city.map((c) => (
                      <td key={c.city} data-label={`${c.city} (${c.n})`} className="px-3 py-2 tabular-nums">
                        {c.pct[skill]}%
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {s.history && s.history.length > 1 && (() => {
        const hist = s.history;
        const first = hist[0].total;
        const latest = hist[hist.length - 1].total;
        const delta = latest - first;
        const dayCounts = hist.reduce<Record<string, number>>((acc, item) => {
          const d = new Date(item.at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
          acc[d] = (acc[d] ?? 0) + 1;
          return acc;
        }, {});
        return (
          <Card>
            <SectionTitle
              icon={<ArrowUpRight className="h-4 w-4" />}
              aside={
                <span className="inline-flex items-center gap-2 text-xs text-muted">
                  <span className="rounded-full bg-surface-2 px-2.5 py-0.5 font-medium text-foreground tabular-nums">
                    {delta > 0 ? `+${delta} pts` : delta < 0 ? `${delta} pts` : "No change yet"}
                  </span>
                  <span>{hist.length} checks</span>
                </span>
              }
            >
              Your progress
            </SectionTitle>
            <div
              className="relative flex h-36 items-end gap-4 overflow-x-auto border-b border-border px-2 pt-6 pb-2 sm:gap-6"
              role="img"
              aria-label={`Scores over time: ${hist.map((h) => h.total).join(", ")}`}
            >
              {hist.map((h, i) => {
                const isLatest = i === hist.length - 1;
                const dt = new Date(h.at);
                const dayLabel = dt.toLocaleDateString(undefined, { day: "numeric", month: "short" });
                const label =
                  dayCounts[dayLabel] > 1
                    ? `${dayLabel} · ${dt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
                    : dayLabel;
                return (
                  <div
                    key={`${h.at}-${i}`}
                    title={`${h.role || "Resume score"}: ${h.total}/100`}
                    className="flex w-16 shrink-0 flex-col items-center gap-1.5"
                  >
                    <span className={`text-xs tabular-nums ${isLatest ? "font-bold text-foreground" : "font-medium text-muted"}`}>
                      {h.total}
                    </span>
                    <div
                      className={`w-9 rounded-t-lg transition-all ${
                        isLatest ? "bg-accent shadow-sm" : "bg-surface-2 border border-border"
                      }`}
                      style={{ height: `${Math.max(10, Math.round(h.total * 0.88))}px` }}
                    />
                    <span className="max-w-full truncate text-[10px] text-muted">{label}</span>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })()}
    </div>
  );
}
