"use client";

import { Activity, AlarmClock, Briefcase, Bug, CheckCheck, Flag, Loader2, Mail, Play, Plus, Power, RefreshCw, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AddJob } from "@/components/AddJob";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { usePoll } from "@/lib/usePoll";
import type { AdminOverview, AppErrorRow, JobReportRow, PostedJob, SourceHealth, SourceQuota } from "@/lib/types";
import { ADMIN_SETTINGS_EVENT, hourLabel } from "./AdminKeysAndSettings";

export function DailyRunCard({
  overview,
  onRefresh,
}: {
  overview: AdminOverview;
  onRefresh: () => void | boolean | Promise<void | boolean>;
}) {
  const a = overview.auto_run;
  const r = a.last_report;
  const [starting, setStarting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const toast = useToast();

  usePoll(onRefresh, a.running, 5000);

  async function toggleAutoRun() {
    const next = !a.enabled;
    setToggling(true);
    try {
      const saved = await api.admin.saveSettings({ auto_run_enabled: next });
      window.dispatchEvent(new CustomEvent(ADMIN_SETTINGS_EVENT, { detail: saved }));
      toast(
        next
          ? `Daily automatic search turned ON (${hourLabel(a.hour)})`
          : "Daily automatic search turned OFF — scheduled runs paused",
      );
      onRefresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update schedule", "error");
    } finally {
      setToggling(false);
    }
  }

  async function runNow() {
    setStarting(true);
    try {
      await api.admin.runDailyNow();
      toast("Daily search started for all active users");
      onRefresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start", "error");
    } finally {
      setStarting(false);
    }
  }

  return (
    <Card>
      <SectionTitle
        icon={<AlarmClock className="h-4 w-4" />}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={a.enabled ? "primary" : "secondary"}
              onClick={toggleAutoRun}
              loading={toggling}
              aria-pressed={a.enabled}
              title={a.enabled ? "Turn off scheduled daily search" : "Turn on scheduled daily search"}
            >
              <Power className="h-3.5 w-3.5" /> {a.enabled ? "Auto: ON" : "Auto: OFF"}
            </Button>
            <Button size="sm" variant="soft" onClick={runNow} loading={starting || a.running}>
              <Play className="h-3.5 w-3.5" /> {a.running ? "Running..." : "Run now"}
            </Button>
          </div>
        }
      >
        Daily automatic search
      </SectionTitle>
      <div className="grid gap-4 text-sm sm:grid-cols-3">
        <div>
          <p className="text-xs text-muted uppercase">Schedule</p>
          <p className="mt-1 font-medium">{a.enabled ? `Every day at ${hourLabel(a.hour)}` : "Off — paused"}</p>
          <p className="text-xs text-muted">
            {a.enabled ? "Server time (IST). Change it below." : "Scheduled runs paused to save server load."}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted uppercase">Last run</p>
          {r ? (
            <>
              <p className="mt-1 font-medium">
                {r.users_run} users searched, {r.emails_sent} emails
              </p>
              <p className="text-xs text-muted">
                {r.started_at.replace("T", " ")}
                {r.errors.length > 0 && ` · ${r.errors.length} error(s)`}
              </p>
              {r.errors.length > 0 && (
                <details className="mt-1.5">
                  <summary className="cursor-pointer text-xs font-medium text-red-600 underline underline-offset-2 dark:text-red-400">
                    View {r.errors.length} run error(s)
                  </summary>
                  <ul className="mt-1.5 max-h-36 space-y-1 overflow-auto rounded-lg border border-border bg-surface-2 p-2.5 font-mono text-[11px] text-foreground">
                    {r.errors.map((err, idx) => (
                      <li key={idx} className="break-words">{err}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          ) : (
            <p className="mt-1 font-medium">{a.last_date ? `On ${a.last_date}` : "Not yet"}</p>
          )}
        </div>
        <div>
          <p className="flex items-center gap-1.5 text-xs text-muted uppercase">
            <Mail className="h-3 w-3" /> Email
          </p>
          <p className="mt-1 font-medium text-neutral-600 dark:text-neutral-400">
            Account (Resend):{" "}
            {overview.email_configured ? `${overview.email.auth.sent_today}${overview.email.auth.limit ? ` / ${overview.email.auth.limit}` : ""} today` : "not set up"}
          </p>
          <p className="font-medium text-neutral-600 dark:text-neutral-400">
            Job emails (Brevo):{" "}
            {overview.general_email_configured ? `${overview.email.general.sent_today}${overview.email.general.limit ? ` / ${overview.email.general.limit}` : ""} today` : "not set up"}
          </p>
          {overview.email.general.queued > 0 && (
            <p className="text-xs text-muted">{overview.email.general.queued} waiting for the daily limit.</p>
          )}
          {overview.email.auth.failed_today + overview.email.general.failed_today > 0 && (
            <p className="text-xs text-muted">
              {overview.email.auth.failed_today + overview.email.general.failed_today} failed today (see Email &amp; site).
            </p>
          )}
          {!(overview.email_configured && overview.general_email_configured) && (
            <p className="text-xs text-muted">Set it up under Admin → Email &amp; site.</p>
          )}
          {overview.unverified_users > 0 && (
            <p className="mt-1 text-xs text-muted">{overview.unverified_users} users haven&apos;t confirmed their email.</p>
          )}
        </div>
      </div>
      {a.running && <LiveDailyRun live={a.live ?? null} />}
    </Card>
  );
}

function LiveDailyRun({ live }: { live: NonNullable<AdminOverview["auto_run"]["live"]> | null }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const startedMs = live?.started_at ? new Date(live.started_at).getTime() : nowMs;
  const elapsedSec = Math.max(0, Math.floor((nowMs - (Number.isFinite(startedMs) ? startedMs : nowMs)) / 1000));

  const pct = useMemo(() => {
    if (!live) return 8;
    if (live.stage === "catalog") {
      if (!live.catalog_total) return 15;
      return Math.max(8, Math.min(45, Math.round((live.catalog_done / live.catalog_total) * 40) + 5));
    }
    if (live.stage === "users") {
      if (!live.users_total) return 95;
      return Math.max(45, Math.min(98, 45 + Math.round((live.users_done / live.users_total) * 53)));
    }
    return 10;
  }, [live]);

  const currentItems = live
    ? live.stage === "catalog" && live.catalog_current.length > 0
      ? [`Scanning boards: ${live.catalog_current.join(", ")}`]
      : live.active_tasks
    : [];

  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-4 rounded-xl border border-border bg-surface-2/60 p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 font-semibold text-foreground">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span className="truncate">{live?.phase || "Starting daily automatic search…"}</span>
        </div>
        <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
          {pct}% · {elapsedSec}s
        </span>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-foreground transition-all duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      {live && (
        <>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-muted">
            {live.catalog_total > 0 && (
              <span className="rounded-md border border-border bg-surface px-2 py-0.5 tabular-nums">
                Catalog: <b className="text-foreground">{live.catalog_done}/{live.catalog_total}</b>
              </span>
            )}
            <span className="rounded-md border border-border bg-surface px-2 py-0.5 tabular-nums">
              Users: <b className="text-foreground">{live.users_done}/{live.users_total}</b>
            </span>
            <span className="rounded-md border border-border bg-surface px-2 py-0.5 tabular-nums">
              Ran: <b className="text-foreground">{live.users_run}</b> · Skipped: {live.users_skipped}
            </span>
            <span className="rounded-md border border-border bg-surface px-2 py-0.5 tabular-nums">
              Emails: <b className="text-foreground">{live.emails_sent}</b>
            </span>
            {live.errors_count > 0 && (
              <span className="rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-red-600 tabular-nums dark:text-red-400">
                Errors: <b>{live.errors_count}</b>
              </span>
            )}
          </div>

          {(currentItems.length > 0 || live.recent_done.length > 0) && (
            <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
              <div>
                <p className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Doing right now</p>
                {currentItems.length === 0 ? (
                  <p className="text-muted">Preparing next step…</p>
                ) : (
                  <ul className="space-y-1 text-foreground">
                    {currentItems.map((item, idx) => (
                      <li key={idx} className="truncate font-mono text-[11px]">• {item}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Done so far</p>
                {live.recent_done.length === 0 ? (
                  <p className="text-muted">Waiting for first batch to finish…</p>
                ) : (
                  <ul className="max-h-28 space-y-1 overflow-y-auto text-muted">
                    {[...live.recent_done].reverse().map((line, idx) => (
                      <li key={idx} className="truncate font-mono text-[11px]">{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function ErrorsCard() {
  const [rows, setRows] = useState<AppErrorRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"recent" | "frequent">("recent");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setRows(await api.admin.errors());
    } catch {
      setRows([]);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function resolve(fp: string) {
    try {
      await api.admin.resolveError(fp);
      setRows((r) => (r ?? []).filter((x) => x.fingerprint !== fp));
      toast("Marked as fixed. It comes back if it happens again.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  }

  async function resolveAll() {
    if (!rows || rows.length === 0) return;
    const ok = await swalConfirm({
      title: `Clear all ${rows.length} error logs?`,
      text: "Only clear once you have reviewed them. Any error that happens again will re-appear automatically.",
      confirmText: "Clear all",
      icon: "warning",
    });
    if (!ok) return;
    try {
      const res = await api.admin.resolveAllErrors();
      setRows([]);
      toast(`Cleared ${res.cleared} error log(s)`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  }

  const sources = useMemo(() => {
    if (!rows) return [];
    return ["all", ...Array.from(new Set(rows.map((r) => r.source))).sort()];
  }, [rows]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (sourceFilter !== "all" && r.source !== sourceFilter) return false;
      if (q) {
        const hay = `${r.kind} ${r.message} ${r.place} ${r.source} ${r.detail || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === "frequent") {
      return [...list].sort((a, b) => b.count - a.count || b.last_at.localeCompare(a.last_at));
    }
    return list;
  }, [rows, sourceFilter, query, sortBy]);

  return (
    <Card>
      <div id="errors" className="scroll-mt-24" />
      <SectionTitle
        icon={<Bug className="h-4 w-4" />}
        aside={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" loading={refreshing} onClick={load}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            {rows && rows.length > 0 && (
              <Button size="sm" variant="ghost" onClick={resolveAll}>
                <CheckCheck className="h-3.5 w-3.5" /> Clear all
              </Button>
            )}
          </div>
        }
      >
        Errors &amp; Diagnostics
        {rows && rows.length > 0 && <span className="text-xs font-normal text-muted">{rows.length} open</span>}
      </SectionTitle>

      {rows && rows.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {sources.map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setSourceFilter(src)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition ${
                  sourceFilter === src ? "bg-foreground text-background" : "bg-surface-2 text-muted hover:text-foreground"
                }`}
              >
                {src}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:flex-1 sm:justify-end">
            <div className="inline-flex rounded-lg border border-border bg-surface-2/60 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSortBy("recent")}
                className={`rounded-md px-2 py-1 font-medium ${sortBy === "recent" ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
              >
                Latest
              </button>
              <button
                type="button"
                onClick={() => setSortBy("frequent")}
                className={`rounded-md px-2 py-1 font-medium ${sortBy === "frequent" ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
              >
                Most frequent
              </button>
            </div>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search error, endpoint, user..."
              className="focus-ring h-9 w-full rounded-xl border border-border bg-surface px-3 text-xs sm:max-w-xs"
            />
          </div>
        </div>
      )}

      {!rows ? (
        <Skeleton className="h-16" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">No open errors. Unexpected backend, AI, scheduler, or browser failures show up here with full tracebacks.</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted">No errors match this filter.</p>
      ) : (
        <ul className="divide-y divide-border">
          {filtered.map((r) => {
            const isOpen = open === r.fingerprint;
            return (
              <li key={r.fingerprint} className="py-3.5">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => setOpen((o) => (o === r.fingerprint ? null : r.fingerprint))}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-muted">
                        {r.source}
                      </span>
                      <span className="rounded bg-red-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-red-600 dark:text-red-400">
                        {r.kind}
                      </span>
                      <span className="text-xs text-muted">
                        {r.place} · {r.count}× · last {new Date(r.last_at).toLocaleString()}
                      </span>
                    </div>
                    <p className={`mt-1 text-sm font-medium text-foreground ${isOpen ? "break-words" : "truncate"}`}>
                      {r.message || "(no message)"}
                    </p>
                  </button>
                  <Button size="sm" variant="ghost" onClick={() => resolve(r.fingerprint)}>
                    Mark fixed
                  </Button>
                </div>
                {isOpen && (
                  <div className="mt-2.5 space-y-2">
                    <pre className="max-h-72 overflow-auto rounded-xl border border-border bg-surface-2 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
                      {r.detail || "(no detailed stack trace captured)"}
                    </pre>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(
                            `${r.kind}: ${r.message}\nWhere: ${r.source} · ${r.place}\nSeen ${r.count}x, last ${r.last_at}\n\n${r.detail || ""}`,
                          )
                          .then(() => toast("Full log copied"))
                          .catch(() => toast("Couldn't copy. Select the log and copy it.", "info"))
                      }
                    >
                      Copy full log
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function PostedJobsCard() {
  const [rows, setRows] = useState<PostedJob[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"active" | "removed" | "all">("active");
  const toast = useToast();
  const load = useCallback(() => {
    api.admin.postedJobs().then(setRows).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  const filteredRows = useMemo(() => {
    if (!rows) return [];
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === "active" && r.removed_at) return false;
      if (statusFilter === "removed" && !r.removed_at) return false;
      if (needle && !`${r.title} ${r.company} ${r.location ?? ""}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, q, statusFilter]);

  async function remove(r: PostedJob) {
    const ok = await swalConfirm({
      title: `Remove "${r.title}"?`,
      text: "It disappears from lists where users haven't acted on it.",
      confirmText: "Remove",
    });
    if (!ok) return;
    setBusy(r.id);
    try {
      const res = await api.admin.removePostedJob(r.id);
      toast(`Removed from ${res.removed_from_lists} job list${res.removed_from_lists === 1 ? "" : "s"}`);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {open ? (
        <AddJob admin onClose={() => setOpen(false)} onPosted={load} />
      ) : (
        <Card>
          <SectionTitle
            icon={<Briefcase className="h-4 w-4" />}
            aside={
              <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4" /> Post a job
              </Button>
            }
          >
            Jobs you posted for users
          </SectionTitle>
          <p className="-mt-2 text-xs text-muted">
            Found a good opening on LinkedIn, Naukri or in a group? Post it here and it goes into the job list of every user whose search fits.
          </p>
        </Card>
      )}
      {rows && rows.length > 0 && (
        <Card padded={false}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-6">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search posted jobs…"
                aria-label="Search posted jobs"
                className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-8 pl-8 text-xs"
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
            <div className="flex gap-1">
              {(["active", "removed", "all"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize ${statusFilter === s ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          {filteredRows.length === 0 ? (
            <p className="px-6 py-5 text-sm text-muted">No posted jobs match this filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="rtable rtable-inset w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted uppercase">
                    <th className="px-6 py-3 font-medium">Job</th>
                    <th className="px-3 py-3 font-medium">For</th>
                    <th className="px-3 py-3 font-medium">In lists</th>
                    <th className="px-3 py-3 font-medium">Applied</th>
                    <th className="px-6 py-3 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((r) => (
                    <tr key={r.id} className={`border-b border-border last:border-0 ${r.removed_at ? "opacity-50" : ""}`}>
                      <td className="rt-main px-6 py-3">
                        {r.url ? (
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                            {r.title}
                          </a>
                        ) : (
                          <span className="font-medium">{r.title}</span>
                        )}
                        <div className="text-xs text-muted">
                          {r.company}
                          {r.location && ` · ${r.location}`} · {new Date(r.created_at).toLocaleDateString()}
                        </div>
                      </td>
                      <td data-label="For" className="px-3 py-3 text-xs text-muted">{r.audience === "all" ? "Everyone" : "Matching users"}</td>
                      <td data-label="In lists" className="px-3 py-3 tabular-nums">{r.delivered}</td>
                      <td data-label="Applied" className="px-3 py-3 tabular-nums">{r.applied}</td>
                      <td className="rt-actions px-6 py-3 text-right">
                        {r.removed_at ? (
                          <span className="text-xs text-muted">Removed</span>
                        ) : (
                          <Button size="sm" variant="ghost" loading={busy === r.id} onClick={() => remove(r)}>
                            Remove
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  jsearch: "JSearch (Google Jobs)",
  adzuna: "Adzuna",
  jooble: "Jooble",
  greenhouse: "Greenhouse boards",
  lever: "Lever boards",
  ashby: "Ashby boards",
  recruitee: "Recruitee boards",
  remotive: "Remotive",
  remoteok: "Remote OK",
  jobicy: "Jobicy",
  himalayas: "Himalayas",
  weworkremotely: "We Work Remotely",
  arbeitnow: "Arbeitnow",
};

export function SourcesCard() {
  const [data, setData] = useState<{ sources: SourceHealth[]; quotas: SourceQuota[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | "errors" | "today">("all");
  useEffect(() => {
    api.admin.sources().then(setData).catch((e) => setError(e.message));
  }, []);

  const filteredSources = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.sources.filter((s) => {
      if (sourceFilter === "errors" && s.errors_week === 0) return false;
      if (sourceFilter === "today" && s.calls_today === 0) return false;
      const label = (SOURCE_LABEL[s.source] ?? s.source).toLowerCase();
      if (needle && !label.includes(needle) && !s.source.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [data, q, sourceFilter]);

  return (
    <Card padded={false}>
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <SectionTitle icon={<Activity className="h-4 w-4" />}>Job sources</SectionTitle>
        <p className="-mt-2 mb-4 text-xs text-muted">Requests and jobs per source over the last 7 days.</p>
        <ErrorBox message={error} />
        {data && (
          <div className="mb-5 grid gap-3 sm:grid-cols-2">
            {data.quotas.map((q) => {
              const pct = q.limit ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 0;
              return (
                <div key={q.source} className={`rounded-xl border p-4 ${pct >= 80 ? "border-2 border-foreground" : "border-border"}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-semibold">{SOURCE_LABEL[q.source] ?? q.source}</span>
                    <span className="text-xs text-muted tabular-nums">
                      {q.limit ? `${q.used} / ${q.limit}` : `${q.used}, no limit`} {q.period === "month" ? "this month" : "today"}
                    </span>
                  </div>
                  {q.limit > 0 && (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full bg-foreground" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {!data && !error ? (
        <div className="p-6">
          <Skeleton className="h-20 !rounded-xl" />
        </div>
      ) : data && data.sources.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-muted">No searches in the last 7 days.</p>
      ) : data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border px-5 py-3 sm:px-6">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search source…"
                aria-label="Search sources"
                className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-8 pl-8 text-xs"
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
            <div className="flex gap-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "today", label: "Active today" },
                  { id: "errors", label: "With errors" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSourceFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${sourceFilter === f.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          {filteredSources.length === 0 ? (
            <p className="px-6 py-5 text-sm text-muted">No sources match this filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="rtable rtable-inset w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted uppercase">
                    <th className="px-6 py-3 font-medium">Source</th>
                    <th className="px-3 py-3 font-medium">Today</th>
                    <th className="px-3 py-3 font-medium">Last 7 days</th>
                    <th className="px-3 py-3 font-medium">Errors (7d)</th>
                    <th className="px-6 py-3 font-medium">Last jobs</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSources.map((s) => {
                    const broken = s.errors_week > 0 && s.jobs_week === 0;
                    return (
                      <tr key={s.source} className="border-b border-border last:border-0">
                        <td className="rt-main px-6 py-3 font-medium">
                          {SOURCE_LABEL[s.source] ?? s.source}
                          {broken && (
                            <span className="ml-2">
                              <Chip tone="bad">failing</Chip>
                            </span>
                          )}
                        </td>
                        <td data-label="Today" className="px-3 py-3 text-xs text-muted tabular-nums">{s.calls_today} req · {s.jobs_today} jobs</td>
                        <td data-label="Last 7 days" className="px-3 py-3 text-xs text-muted tabular-nums">
                          {s.calls_week} req · {s.jobs_week.toLocaleString("en-IN")} jobs
                          {s.skipped_week > 0 && ` · ${s.skipped_week} skipped`}
                        </td>
                        <td data-label="Errors (7d)" className={`px-3 py-3 tabular-nums ${s.errors_week ? "font-semibold" : "text-muted"}`}>{s.errors_week}</td>
                        <td data-label="Last jobs" className="px-6 py-3 text-xs text-muted">{s.last_jobs_day ?? "none this week"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </Card>
  );
}

export function ReportsCard() {
  const [rows, setRows] = useState<JobReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [riskOnly, setRiskOnly] = useState(false);
  useEffect(() => {
    api.admin.reports().then(setRows).catch((e) => (setError(e.message), setRows([])));
  }, []);

  const filteredReports = useMemo(() => {
    if (!rows) return [];
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (riskOnly && r.scam < 2) return false;
      if (needle && !`${r.title ?? ""} ${r.company ?? ""} ${r.job_key}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, q, riskOnly]);

  return (
    <Card padded={false}>
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <SectionTitle icon={<Flag className="h-4 w-4" />}>Fake-hiring reports</SectionTitle>
        <p className="-mt-2 mb-4 text-xs text-muted">
          Jobs users reported. A job reported as a scam by 2 or more users is labelled &quot;Scam risk&quot; for everyone.
        </p>
        <ErrorBox message={error} />
      </div>
      {!rows ? (
        <div className="p-6">
          <Skeleton className="h-20 !rounded-xl" />
        </div>
      ) : rows.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-muted">No reports yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border px-5 py-3 sm:px-6">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search reported job or company…"
                aria-label="Search reported jobs"
                className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-8 pl-8 text-xs"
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
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setRiskOnly(false)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${!riskOnly ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
              >
                All ({rows.length})
              </button>
              <button
                type="button"
                onClick={() => setRiskOnly(true)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${riskOnly ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
              >
                Scam risk (2+)
              </button>
            </div>
          </div>
          {filteredReports.length === 0 ? (
            <p className="px-6 py-5 text-sm text-muted">No reports match this filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="rtable rtable-inset w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted uppercase">
                    <th className="px-6 py-3 font-medium">Job</th>
                    <th className="px-3 py-3 font-medium">Scam</th>
                    <th className="px-3 py-3 font-medium">Not hiring</th>
                    <th className="px-3 py-3 font-medium">Closed</th>
                    <th className="px-6 py-3 font-medium">Last report</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReports.map((r) => (
                    <tr key={r.job_key} className="border-b border-border last:border-0">
                      <td className="rt-main px-6 py-3">
                        {r.url ? (
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                            {r.title || r.job_key}
                          </a>
                        ) : (
                          <span className="font-medium">{r.title || r.job_key}</span>
                        )}
                        <div className="text-xs text-muted">{r.company || "Unknown company"} · {r.job_key.split(":")[0]}</div>
                      </td>
                      <td data-label="Scam" className="px-3 py-3 tabular-nums">{r.scam}</td>
                      <td data-label="Not hiring" className="px-3 py-3 tabular-nums">{r.not_hiring}</td>
                      <td data-label="Closed" className="px-3 py-3 tabular-nums">{r.closed}</td>
                      <td data-label="Last report" className="px-6 py-3 text-xs text-muted">{new Date(r.last_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
