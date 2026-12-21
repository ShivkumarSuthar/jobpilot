"use client";

import { useUrlParam, useUrlText } from "@/lib/useUrlParam";
import { Activity, AlarmClock, Briefcase, Bug, CheckCheck, Flag, Loader2, Mail, Play, Plus, Power, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AddJob } from "@/components/AddJob";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { AdminRefreshButton, useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { usePoll } from "@/lib/usePoll";
import type { AdminOverview, AppErrorRow, JobReportRow, PostedJob, SourceCoverage, SourceHealth, SourceQuota } from "@/lib/types";
import { ADMIN_SETTINGS_EVENT, hourLabel } from "./AdminKeysAndSettings";
import { BulkPill, RowBox, SelectAllBox, SortTh, runEach, useClientSort, useSelection } from "./TableKit";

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
                  <summary className="cursor-pointer text-xs font-medium text-danger underline underline-offset-2">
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
          <p className="mt-1 font-medium text-muted">
            Account (Resend):{" "}
            {overview.email_configured ? `${overview.email.auth.sent_today}${overview.email.auth.limit ? ` / ${overview.email.auth.limit}` : ""} today` : "not set up"}
          </p>
          <p className="font-medium text-muted">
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

  const filledSegs = Math.max(1, Math.min(10, Math.round((pct / 100) * 10)));

  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-4 rounded-[22px] bg-[var(--deep)] p-5 text-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--on-deep-muted)]">
        <div className="flex min-w-0 items-center gap-2 font-medium text-white">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--on-deep-accent)]" />
          <span className="truncate">{live?.phase || "Daily search · running now"}</span>
        </div>
        <span className="shrink-0 tabular-nums">{elapsedSec}s elapsed</span>
      </div>

      <p className="mt-3 text-[44px] font-light leading-none tracking-[-0.03em] tabular-nums">{pct}%</p>

      <div className="mt-3.5 flex gap-1" aria-hidden="true">
        {Array.from({ length: 10 }, (_, idx) => (
          <span
            key={idx}
            className={`h-2 flex-1 rounded-[4px] ${idx < filledSegs ? "bg-[var(--green)]" : "bg-[var(--on-deep-line)]"}`}
          />
        ))}
      </div>

      {live && (
        <>
          <div className="mt-3.5 flex flex-wrap gap-2 text-[12px] text-[var(--border-strong)]">
            {live.catalog_total > 0 && (
              <span className="rounded-lg bg-[var(--on-deep-line)] px-2.5 py-1 tabular-nums">
                Catalog: <b className="text-white">{live.catalog_done}/{live.catalog_total}</b>
              </span>
            )}
            <span className="rounded-lg bg-[var(--on-deep-line)] px-2.5 py-1 tabular-nums">
              Users: <b className="text-white">{live.users_done}/{live.users_total}</b>
            </span>
            <span className="rounded-lg bg-[var(--on-deep-line)] px-2.5 py-1 tabular-nums">
              Ran: <b className="text-white">{live.users_run}</b> · Skipped: {live.users_skipped}
            </span>
            <span className="rounded-lg bg-[var(--on-deep-line)] px-2.5 py-1 tabular-nums">
              Emails: <b className="text-white">{live.emails_sent}</b>
            </span>
            {live.errors_count > 0 && (
              <span className="rounded-lg bg-danger-soft px-2.5 py-1 text-danger tabular-nums">
                Errors: <b className="text-white">{live.errors_count}</b>
              </span>
            )}
          </div>

          {(currentItems.length > 0 || live.recent_done.length > 0) && (
            <div className="mt-3.5 grid gap-3 border-t border-white/15 pt-3 text-[12px] sm:grid-cols-2">
              <div>
                <p className="mb-1 text-[11px] font-semibold tracking-wide text-[var(--on-deep-muted)] uppercase">Doing right now</p>
                {currentItems.length === 0 ? (
                  <p className="text-[var(--on-deep-muted)]">Preparing next step…</p>
                ) : (
                  <ul className="space-y-1 text-[var(--mint)]">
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

const AUTOFIX_BADGE: Record<NonNullable<AppErrorRow["autofix_status"]>, { label: string; tone: string; tip: string }> = {
  sending: { label: "Sending to GitHub…", tone: "bg-surface-2 text-muted", tip: "The issue is being opened" },
  working: { label: "AI is working", tone: "bg-accent-soft text-accent", tip: "The workflow is running the AI on this error" },
  pr_open: { label: "Fix ready: review PR", tone: "bg-success-soft text-success", tip: "A pull request waits for your review and merge" },
  needs_human: { label: "AI couldn't fix: look yourself", tone: "bg-warning-soft text-warning", tip: "No AI made a change; the issue has its notes" },
  closed: { label: "Closed without fix", tone: "bg-surface-2 text-muted", tip: "The issue or PR was closed without merging" },
  came_back: { label: "Came back after fix", tone: "bg-danger-soft text-danger", tip: "Its fix was merged in the last 3 days: not deployed yet, or the fix didn't work" },
  unknown: { label: "Status unknown", tone: "bg-surface-2 text-muted", tip: "GitHub didn't answer: check the token's access (Issues + Pull requests)" },
};

export function ErrorsCard() {
  const [rows, setRows] = useState<AppErrorRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useUrlParam<"recent" | "frequent">("sort", "recent", ["recent", "frequent"]);
  const [query, setQuery] = useUrlText("q");
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setRows(await api.admin.errors());
      setLastRefreshedAt(new Date());
      setLoadError(null);
    } catch (e) {
      // never "No open errors" when we simply couldn't check
      setLoadError(e instanceof Error ? e.message : "Couldn't load the error list");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  const [sending, setSending] = useState<string | null>(null);
  async function sendToAutofix(fp: string) {
    setSending(fp);
    try {
      const { issue_url } = await api.admin.sendErrorToAutofix(fp);
      setRows((rs) => (rs ?? []).map((x) => (x.fingerprint === fp ? { ...x, issue_url } : x)));
      toast("Sent to auto-fix: the AI will open a pull request");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't send it", "error");
    } finally {
      setSending(null);
    }
  }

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
            <AdminRefreshButton
              onRefresh={load}
              lastRefreshedAt={lastRefreshedAt}
              label="Refresh"
              loading={refreshing}
              ariaLabel="Refresh errors"
            />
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

      {loadError && <ErrorBox message={loadError} />}
      {!rows ? (
        loadError ? null : <Skeleton className="h-16" />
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
                      <span className="rounded bg-danger-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-danger">
                        {r.kind}
                      </span>
                      <span className="text-xs text-muted">
                        {r.place} · {r.count}× · last {new Date(r.last_at).toLocaleString()}
                      </span>
                      {r.autofix_status && (
                        <span
                          title={AUTOFIX_BADGE[r.autofix_status].tip}
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${AUTOFIX_BADGE[r.autofix_status].tone}`}
                        >
                          {AUTOFIX_BADGE[r.autofix_status].label}
                          {r.autofix_agent && r.autofix_status === "pr_open" ? ` (${r.autofix_agent})` : ""}
                        </span>
                      )}
                    </div>
                    <p className={`mt-1 text-sm font-medium text-foreground ${isOpen ? "break-words" : "truncate"}`}>
                      {r.message || "(no message)"}
                    </p>
                  </button>
                  {r.issue_url ? (
                    <a
                      href={r.autofix_pr_url || r.issue_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring shrink-0 self-center rounded-lg px-2 py-1 text-xs font-semibold text-accent underline"
                      title={r.autofix_pr_url ? "Open the fix pull request on GitHub" : "Open the auto-fix GitHub issue"}
                    >
                      {r.autofix_pr_url ? "Open PR" : "Open issue"}
                    </a>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={sending === r.fingerprint}
                      disabled={!!r.issue_at && sending !== r.fingerprint}
                      onClick={() => sendToAutofix(r.fingerprint)}
                      title="Open a GitHub issue for this error: an AI writes a fix as a pull request for you to review"
                    >
                      {r.issue_at ? "Sending…" : "Send to auto-fix"}
                    </Button>
                  )}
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
  const [q, setQ] = useUrlText("q");
  const [statusFilter, setStatusFilter] = useUrlParam<"active" | "removed" | "all">("status", "active", ["active", "removed", "all"]);
  const toast = useToast();
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(() => {
    return api.admin
      .postedJobs()
      .then((r) => (setRows(r), setLoadError(null)))
      .catch((e) => (setLoadError(e instanceof Error ? e.message : "Couldn't load posted jobs"), setRows([])));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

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

  const jobsSort = useClientSort(
    filteredRows,
    {
      job: (r) => r.title.toLowerCase(),
      posted: (r) => Date.parse(r.created_at),
      delivered: (r) => r.delivered,
      applied: (r) => r.applied,
    },
    "posted",
  );
  const jobSel = useSelection(jobsSort.sorted, (r) => r.id, (r) => !r.removed_at);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  async function bulkRemove() {
    const picked = jobSel.picked;
    const ok = await swalConfirm({
      title: `Remove ${picked.length} posted ${picked.length === 1 ? "job" : "jobs"}?`,
      text: "They disappear from every user's job list.",
      confirmText: "Remove",
    });
    if (!ok) return;
    setBulkBusy("remove");
    const failed = await runEach(picked, (r) => api.admin.removePostedJob(r.id));
    setBulkBusy(null);
    jobSel.clear();
    load();
    toast(failed ? `${picked.length - failed} removed, ${failed} failed.` : `Removed · ${picked.length}`, failed ? "error" : "success");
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
      {loadError && <ErrorBox message={loadError} />}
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
                    <th className="w-8 py-3 pr-0 pl-6"><SelectAllBox sel={jobSel} label="Select all posted jobs" /></th>
                    <SortTh label="Job" col="job" firstAsc sort={jobsSort.sort} onSort={jobsSort.setSort} className="px-3 py-3 font-medium" />
                    <th className="px-3 py-3 font-medium">For</th>
                    <SortTh label="In lists" col="delivered" sort={jobsSort.sort} onSort={jobsSort.setSort} className="px-3 py-3 font-medium" />
                    <SortTh label="Applied" col="applied" sort={jobsSort.sort} onSort={jobsSort.setSort} className="px-3 py-3 font-medium" />
                    <th className="px-6 py-3 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {jobsSort.sorted.map((r) => (
                    <tr key={r.id} className={`border-b border-border last:border-0 ${r.removed_at ? "opacity-50" : ""}`}>
                      <td className="w-8 py-3 pr-0 pl-6">
                        {!r.removed_at && <RowBox checked={jobSel.has(r)} onChange={() => jobSel.toggle(r)} label={`Select ${r.title}`} />}
                      </td>
                      <td className="rt-main px-3 py-3">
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
      <BulkPill
        count={jobSel.picked.length}
        busy={bulkBusy}
        onClear={jobSel.clear}
        actions={[{ key: "remove", label: "Remove", busyLabel: "Removing...", icon: Trash2, danger: true, onClick: bulkRemove }]}
      />
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  jsearch: "JSearch (Google Jobs)",
  dataforseo: "DataForSEO (Google Jobs)",
  dedupe: "Duplicates removed",
  serper_discovery: "Company discovery (Serper)",
  smartrecruiters: "SmartRecruiters boards",
  workable: "Workable boards",
  careers: "Company careers pages",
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
  const [data, setData] = useState<{ sources: SourceHealth[]; quotas: SourceQuota[]; coverage?: SourceCoverage } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useUrlText("q");
  const [sourceFilter, setSourceFilter] = useUrlParam<"all" | "errors" | "today">("show", "all", ["all", "errors", "today"]);
  const load = useCallback(() => {
    return api.admin.sources().then((d) => {
      setData(d);
      setError(null);
    }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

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

  const srcSort = useClientSort(
    filteredSources,
    {
      source: (s) => (SOURCE_LABEL[s.source] ?? s.source).toLowerCase(),
      today: (s) => s.jobs_today,
      week: (s) => s.jobs_week,
      errors: (s) => s.errors_week,
      last: (s) => s.last_jobs_day,
    },
    "week",
  );

  return (
    <Card padded={false}>
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <SectionTitle icon={<Activity className="h-4 w-4" />}>Job sources</SectionTitle>
        <p className="-mt-2 mb-4 text-xs text-muted">Requests and jobs per source over the last 7 days.</p>
        <ErrorBox message={error} />
        {data?.coverage && (
          <div className="mb-5">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: "New jobs today", value: data.coverage.new_today },
                { label: "In India or remote", value: data.coverage.new_today_india_or_remote },
                { label: "Direct from company", value: data.coverage.new_today_direct },
                { label: "Agency posts", value: data.coverage.new_today_agency },
                { label: "Duplicates removed today", value: data.coverage.duplicates_today },
                { label: "Duplicates removed (7 days)", value: data.coverage.duplicates_week },
              ].map((t) => (
                <div key={t.label} className="rounded-[16px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)]">
                  <p className="text-[12px] text-[var(--grey)]">{t.label}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{t.value.toLocaleString()}</p>
                </div>
              ))}
            </div>
            {data.coverage.per_source.length > 0 && (
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Live jobs in the shared pool (seen in the last 7 days):{" "}
                {data.coverage.per_source
                  .map((p) => `${SOURCE_LABEL[p.source] ?? p.source} ${p.live_week.toLocaleString()} (+${p.new_today} today)`)
                  .join(" · ")}
              </p>
            )}
          </div>
        )}
        {data && (
          <div className="mb-5 grid gap-3 sm:grid-cols-2">
            {data.quotas.map((q) => {
              const pct = q.limit ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 0;
              return (
                <div
                  key={q.source}
                  className={`rounded-[16px] p-4 ${pct >= 80 ? "bg-warning-soft ring-1 ring-warning" : "bg-[var(--surface)] shadow-[0_0_0_1px_var(--line)]"}`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[14px] font-semibold">{SOURCE_LABEL[q.source] ?? q.source}</span>
                    <span className="text-[12px] text-[var(--grey)] tabular-nums">
                      {q.limit ? `${q.used} / ${q.limit}` : `${q.used}, no limit`} {q.period === "month" ? "this month" : "today"}
                    </span>
                  </div>
                  {q.limit > 0 && (
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)] dark:bg-surface-2">
                      <div
                        className={`h-full rounded-full ${pct >= 80 ? "bg-warning" : "bg-[var(--green)]"}`}
                        style={{ width: `${pct}%` }}
                      />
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
                    <SortTh label="Source" col="source" firstAsc sort={srcSort.sort} onSort={srcSort.setSort} className="px-6 py-3 font-medium" />
                    <SortTh label="Today" col="today" sort={srcSort.sort} onSort={srcSort.setSort} className="px-3 py-3 font-medium" />
                    <SortTh label="Last 7 days" col="week" sort={srcSort.sort} onSort={srcSort.setSort} className="px-3 py-3 font-medium" />
                    <SortTh label="Errors (7d)" col="errors" sort={srcSort.sort} onSort={srcSort.setSort} className="px-3 py-3 font-medium" />
                    <SortTh label="Last jobs" col="last" sort={srcSort.sort} onSort={srcSort.setSort} className="px-6 py-3 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {srcSort.sorted.map((s) => {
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
  const [q, setQ] = useUrlText("q");
  const [riskOnly, setRiskOnly] = useState(false);
  const load = useCallback(() => {
    return api.admin.reports().then((r) => {
      setRows(r);
      setError(null);
    }).catch((e) => (setError(e.message), setRows([])));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  const filteredReports = useMemo(() => {
    if (!rows) return [];
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (riskOnly && r.scam < 2) return false;
      if (needle && !`${r.title ?? ""} ${r.company ?? ""} ${r.job_key}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, q, riskOnly]);

  const repSort = useClientSort(
    filteredReports,
    {
      job: (r) => (r.title || r.job_key).toLowerCase(),
      scam: (r) => r.scam,
      not_hiring: (r) => r.not_hiring,
      closed: (r) => r.closed,
      last: (r) => Date.parse(r.last_at),
    },
    "last",
  );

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
                    <SortTh label="Job" col="job" firstAsc sort={repSort.sort} onSort={repSort.setSort} className="px-6 py-3 font-medium" />
                    <SortTh label="Scam" col="scam" sort={repSort.sort} onSort={repSort.setSort} className="px-3 py-3 font-medium" />
                    <SortTh label="Not hiring" col="not_hiring" sort={repSort.sort} onSort={repSort.setSort} className="px-3 py-3 font-medium" />
                    <SortTh label="Closed" col="closed" sort={repSort.sort} onSort={repSort.setSort} className="px-3 py-3 font-medium" />
                    <SortTh label="Last report" col="last" sort={repSort.sort} onSort={repSort.setSort} className="px-6 py-3 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {repSort.sorted.map((r) => (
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

/** Top of Ops like the design: the daily search (dark card) and four health numbers. Each number opens its section below. */
export function OpsSummary({ overview, onOpen }: { overview: AdminOverview; onOpen: (section: string) => void }) {
  const [sources, setSources] = useState<SourceHealth[] | null>(null);
  const [errors, setErrors] = useState<AppErrorRow[] | null>(null);
  const [reports, setReports] = useState<JobReportRow[] | null>(null);
  const [failed, setFailed] = useState<Set<string>>(new Set()); // tiles whose numbers couldn't be loaded: "—", not 0
  const load = useCallback(() => {
    const fail = (k: string) => () => setFailed((f) => new Set(f).add(k));
    return Promise.all([
      api.admin.sources().then((d) => setSources(d.sources)).catch(fail("sources")),
      api.admin.errors().then(setErrors).catch(fail("errors")),
      api.admin.reports().then(setReports).catch(fail("reports")),
    ]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  const a = overview.auto_run;
  const live = a.running ? a.live : null;
  const pct = live
    ? live.stage === "users" && live.users_total
      ? Math.round((live.users_done / live.users_total) * 100)
      : live.catalog_total
        ? Math.round((live.catalog_done / live.catalog_total) * 50)
        : 0
    : null;
  const filled = pct === null ? (a.last_report ? 10 : 0) : Math.round(pct / 10);
  const weekAgo = Date.now() - 7 * 864e5;
  const jobSources = sources?.filter((s) => s.jobs_source !== false); // not company discovery (calls only)
  const working = jobSources?.filter((s) => s.jobs_week > 0).length;
  const jobsToday = jobSources?.reduce((n, s) => n + s.jobs_today, 0);
  const reportsWeek = reports?.filter((r) => Date.parse(r.last_at) >= weekAgo).length;
  const r = a.last_report;

  const Num = ({ label, value, danger, section }: { label: string; value: ReactNode; danger?: boolean; section: string }) => (
    <button type="button" onClick={() => onOpen(section)} className="focus-ring rounded-[12px] p-2 text-left transition hover:bg-[var(--panel)]">
      <span className="text-[13px] text-[var(--grey)]">{label}</span>
      <p className={`mt-2 text-[28px] font-light leading-none tracking-[-0.035em] tabular-nums min-[1440px]:text-[34px] ${danger ? "text-danger" : "text-[var(--ink)]"}`}>
        {value ?? <Skeleton className="h-8 w-12" />}
      </p>
    </button>
  );

  return (
    <div className="grid gap-[14px] xl:grid-cols-12">
      <button
        type="button"
        onClick={() => onOpen("run")}
        className="focus-ring rounded-[22px] bg-[var(--deep)] p-5 text-left text-white transition hover:bg-[var(--deep-hover)] xl:col-span-5"
      >
        <div className="flex items-baseline justify-between gap-2 text-[13px] text-[var(--on-deep-muted)]">
          <span>{a.running ? "Daily search · doing right now" : a.enabled ? "Daily search" : "Daily search · paused"}</span>
          <span>{live ? `started ${new Date(live.started_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : `runs at ${hourLabel(a.hour)}`}</span>
        </div>
        <p className="mt-3.5 text-[34px] font-light leading-none tracking-[-0.03em] tabular-nums min-[1440px]:text-[42px]">
          {pct !== null ? `${pct}%` : r ? "Done" : "Not run yet"}
        </p>
        <div className="mt-3.5 flex gap-1" aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className={`h-2 flex-1 rounded-[4px] ${i < filled ? "bg-[var(--green)]" : "bg-[var(--on-deep-line)]"}`} />
          ))}
        </div>
        <p className="mt-3.5 text-[14px] text-[var(--border-strong)]">
          {live
            ? live.stage === "users"
              ? `Scoring jobs for ${live.users_done} of ${live.users_total} users`
              : `Reading company boards · ${live.catalog_done} of ${live.catalog_total}`
            : r
              ? `Last run ${a.last_date ?? ""}: ${r.users_run} users · ${r.emails_sent} emails${r.errors.length ? ` · ${r.errors.length} errors` : ""}`
              : "Open to start a run now."}
        </p>
      </button>
      <div className="grid grid-cols-2 gap-2 rounded-[22px] bg-[var(--surface)] p-3 shadow-[0_0_0_1px_var(--line)] sm:grid-cols-4 xl:col-span-7 xl:p-4">
        <Num
          label="Sources working"
          section="sources"
          value={failed.has("sources") ? "—" : working === undefined ? undefined : (<>{working}<small className="text-[0.5em]"> / {jobSources?.length ?? 0}</small></>)}
        />
        <Num label="Open errors" section="errors" value={failed.has("errors") ? "—" : errors?.length} danger={!!errors?.length} />
        <Num label="Jobs found today" section="sources" value={failed.has("sources") ? "—" : jobsToday?.toLocaleString("en-IN")} />
        <Num label="Reports this week" section="reports" value={failed.has("reports") ? "—" : reportsWeek} />
      </div>
    </div>
  );
}

/** Top of "AI & Job sources" like the design: how many sources find jobs, and which model scores. */
export function AiSummary() {
  const [sources, setSources] = useState<SourceHealth[] | null>(null);
  const [model, setModel] = useState<{ provider: string; scoring: string; writing: string } | null>(null);
  const load = useCallback(() => {
    return Promise.all([
      api.admin.sources().then((d) => setSources(d.sources)).catch(() => setSources([])),
      api.admin
        .settings()
        .then((s) => {
          const gemini = s.ai_provider === "gemini";
          setModel({
            provider: gemini ? "Gemini" : "Claude",
            scoring: gemini ? s.gemini_scoring_model : s.scoring_model,
            writing: gemini ? s.gemini_writing_model : s.writing_model,
          });
        })
        .catch(() => setModel(null)),
    ]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);
  const jobSources = sources?.filter((s) => s.jobs_source !== false); // not company discovery (calls only)
  const working = jobSources?.filter((s) => s.jobs_week > 0).length ?? 0;
  const idle = (jobSources?.length ?? 0) - working;
  const tile = "rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]";
  return (
    <div className="grid gap-[14px] sm:grid-cols-2">
      <div className={tile}>
        <span className="text-[13px] text-[var(--grey)]">Active sources</span>
        {sources === null ? (
          <Skeleton className="mt-3 h-9 w-20" />
        ) : (
          <p className="mt-2.5 text-[34px] font-light leading-none tracking-[-0.035em] tabular-nums min-[1440px]:text-[40px]">
            {working}
            <small className="text-[0.5em] text-[var(--grey)]"> / {jobSources?.length ?? 0}</small>
          </p>
        )}
        <span
          className={`mt-2.5 inline-block rounded-full px-2 py-0.5 text-[12px] font-bold ${
            idle > 0 ? "bg-warning-soft text-warning" : "bg-success-soft text-success"
          }`}
        >
          {sources === null ? "Checking" : idle > 0 ? `${idle} found no jobs in 7 days` : "All finding jobs"}
        </span>
      </div>
      <div className={tile}>
        <span className="text-[13px] text-[var(--grey)]">Scoring model · {model?.provider ?? "…"}</span>
        {model === null ? (
          <Skeleton className="mt-3 h-6 w-40" />
        ) : (
          <p className="mt-2.5 truncate text-[16px] font-semibold text-[var(--ink)]">{model.scoring || "Default"}</p>
        )}
        <span className="mt-2.5 inline-block max-w-full truncate rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[12px] font-bold text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--grey)]">
          Writing: {model?.writing || "Default"}
        </span>
      </div>
    </div>
  );
}
