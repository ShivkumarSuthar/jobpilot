"use client";

import {
  Activity,
  Briefcase,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  History,
  Inbox,
  Mail,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { Skeleton } from "@/components/ui";
import { useAdminBadges } from "@/lib/adminBadges";
import { showAdminTab } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type { AdminOverview, AdminRevenue, AuditRow, SourceCoverage, SourceHealth } from "@/lib/types";

function fmtInr(v: number): string {
  const rounded = Math.round(v);
  return `${rounded < 0 ? "−" : ""}₹${Math.abs(rounded).toLocaleString("en-IN")}`;
}

function fmtShortDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(5);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function relTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mins = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function Sparkline({
  values,
  stroke = "currentColor",
  fill,
}: {
  values: number[];
  stroke?: string;
  fill?: string;
}) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const w = 100;
  const h = 28;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 3 - (v / max) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${h} ${pts.join(" ")} ${w},${h}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-7 w-24 shrink-0 overflow-visible" aria-hidden>
      {fill && <polygon points={area} fill={fill} />}
      <polyline
        points={pts.join(" ")}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AdminOverviewHome({ overview }: { overview: AdminOverview | null }) {
  const badges = useAdminBadges(true);
  const [revenue, setRevenue] = useState<AdminRevenue | null>(null);
  const [sources, setSources] = useState<SourceHealth[] | null>(null);
  const [coverage, setCoverage] = useState<SourceCoverage | null>(null);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [chartMode, setChartMode] = useState<"money" | "signups">("money");

  const load = useCallback(async () => {
    const [rev, src, aud] = await Promise.allSettled([
      api.admin.revenue(14),
      api.admin.sources(),
      api.admin.audit(6),
    ]);
    if (rev.status === "fulfilled") setRevenue(rev.value);
    if (src.status === "fulfilled") {
      setSources(src.value.sources);
      setCoverage(src.value.coverage ?? null);
    }
    if (aud.status === "fulfilled") setAudit(aud.value);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useAdminRefresh(load);

  const monthRev = revenue?.month;
  const series = useMemo(() => (revenue?.series ?? []).slice(-14), [revenue]);
  const revSpark = useMemo(() => series.map((s) => s.revenue), [series]);
  const signupSpark = useMemo(() => series.map((s) => s.signups), [series]);
  const aiSpark = useMemo(() => series.map((s) => s.ai_cost), [series]);

  const aiMonthInr = overview ? Math.round(overview.platform_cost_month * overview.usd_to_inr) : null;
  const aiTodayInr = overview ? Math.round(overview.platform_cost_today * overview.usd_to_inr) : null;
  const jobSources = (sources ?? []).filter((s) => s.jobs_source !== false);
  const healthySources = jobSources.filter((s) => s.errors_today === 0).length;

  const inboxTotal = badges.enquiries + badges.requests + badges.reports + badges.reviews;
  const inboxRows = [
    {
      tag: "ENQUIRY",
      tagCls: "bg-warning-soft text-warning",
      title: "Unread enquiries",
      sub: "Contact form messages awaiting reply",
      count: badges.enquiries,
      suffix: "unread",
      onClick: () => showAdminTab("inbox", "enquiries"),
    },
    {
      tag: "JOB",
      tagCls: "bg-[var(--accent-soft)] text-[var(--gdark)]",
      title: "Pending job requests",
      sub: "User-submitted jobs waiting for approval",
      count: badges.requests,
      suffix: "pending",
      onClick: () => showAdminTab("inbox", "jobs"),
    },
    {
      tag: "SCAM",
      tagCls: "bg-danger-soft text-danger",
      title: "Fake / scam reports",
      sub: "Flagged listings needing review",
      count: badges.reports,
      suffix: "open",
      onClick: () => showAdminTab("inbox", "scam"),
    },
    {
      tag: "REVIEW",
      tagCls: "bg-[var(--surface-2)] text-[var(--grey)]",
      title: "User reviews waiting",
      sub: "Testimonials waiting for website approval",
      count: badges.reviews,
      suffix: "waiting",
      onClick: () => showAdminTab("inbox", "reviews"),
    },
  ];

  const webhookOk = !(overview?.setup_warnings ?? []).some((w) => w.toLowerCase().includes("webhook"));
  const authEmail = overview?.email?.auth;
  const genEmail = overview?.email?.general;
  const autoRun = overview?.auto_run;

  // Chart calculations (14-day bar chart)
  const chartMax = useMemo(() => {
    if (series.length === 0) return 1;
    if (chartMode === "signups") return Math.max(...series.map((s) => s.signups), 1);
    return Math.max(...series.map((s) => Math.max(s.revenue, s.ai_cost)), 1);
  }, [series, chartMode]);

  const sum14Rev = useMemo(() => series.reduce((a, b) => a + b.revenue, 0), [series]);
  const sum14Ai = useMemo(() => series.reduce((a, b) => a + b.ai_cost, 0), [series]);
  const sum14Signups = useMemo(() => series.reduce((a, b) => a + b.signups, 0), [series]);

  return (
    <div className="space-y-4">
      {/* Row 1: 4 Executive KPI Cards with real 14d sparklines */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => showAdminTab("revenue", "pnl")}
          className="focus-ring flex flex-col rounded-[16px] bg-[var(--deep)] p-4 text-left text-white transition hover:bg-[var(--deep-hover)]"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[var(--on-deep-muted)]">Net profit (month)</span>
            <TrendingUp className="h-4 w-4 text-[var(--on-deep-accent)]" aria-hidden />
          </div>
          <div className="mt-2 flex items-end justify-between gap-2">
            {!monthRev ? (
              <Skeleton className="h-8 w-24 opacity-25" />
            ) : (
              <p className="text-[28px] font-light leading-none tracking-[-0.03em] tabular-nums">
                {fmtInr(monthRev.profit)}
              </p>
            )}
            <Sparkline values={revSpark} stroke="var(--on-deep-accent)" />
          </div>
          <span className="mt-2.5 text-[11.5px] font-medium text-[var(--on-deep-muted)]">
            {monthRev
              ? `Sales ${fmtInr(monthRev.sales)} · Costs ${fmtInr(monthRev.expenses + monthRev.ai_cost + monthRev.razorpay_fees)}`
              : "Open Revenue"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => showAdminTab("users")}
          className="focus-ring flex flex-col rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-left transition hover:border-[var(--green)]"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[var(--grey)]">
              {overview?.active_week !== undefined ? "Active users (7d)" : "Active today"}
            </span>
            <Activity className="h-4 w-4 text-[var(--grey)]" aria-hidden />
          </div>
          <div className="mt-2 flex items-end justify-between gap-2">
            {!overview ? (
              <Skeleton className="h-8 w-16" />
            ) : (
              <p className="text-[28px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">
                {(overview.active_week ?? overview.active_today).toLocaleString("en-IN")}
              </p>
            )}
            <Sparkline values={signupSpark} stroke="var(--green)" fill="var(--accent-soft)" />
          </div>
          <span className="mt-2.5 text-[11.5px] font-semibold text-[var(--green)]">
            {overview
              ? `${overview.users.toLocaleString("en-IN")} total · +${overview.new_users_week ?? overview.new_users_today} ${
                  overview.new_users_week !== undefined ? "this week" : "today"
                }`
              : "View users"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => showAdminTab("revenue", "payments")}
          className="focus-ring flex flex-col rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-left transition hover:border-[var(--green)]"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[var(--grey)]">Paying users</span>
            <CreditCard className="h-4 w-4 text-[var(--grey)]" aria-hidden />
          </div>
          {!overview ? (
            <Skeleton className="mt-2 h-8 w-16" />
          ) : (
            <p className="mt-2 text-[28px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">
              {(overview.paying_users ?? monthRev?.payers ?? 0).toLocaleString("en-IN")}
            </p>
          )}
          <span className="mt-2.5 text-[11.5px] font-medium text-[var(--grey)]">
            {revenue
              ? `${revenue.conversion_pct}% conv · ${revenue.renewal_pct}% repeat${monthRev?.arpu ? ` · ${fmtInr(monthRev.arpu)} ARPU` : ""}`
              : overview && overview.users && overview.paying_users !== undefined
                ? `${((overview.paying_users / overview.users) * 100).toFixed(1)}% conversion`
                : "View payments"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => showAdminTab("revenue", "expenses")}
          className="focus-ring flex flex-col rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-left transition hover:border-[var(--green)]"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[var(--grey)]">AI spend (month)</span>
            <Sparkles className="h-4 w-4 text-[var(--grey)]" aria-hidden />
          </div>
          <div className="mt-2 flex items-end justify-between gap-2">
            {!overview ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="text-[28px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">
                {aiMonthInr !== null ? fmtInr(aiMonthInr) : `$${overview.platform_cost_month.toFixed(2)}`}
              </p>
            )}
            <Sparkline values={aiSpark} stroke="var(--warning)" />
          </div>
          <span className="mt-2.5 text-[11.5px] font-medium text-[var(--grey)]">
            {overview
              ? `$${overview.platform_cost_month.toFixed(2)} total · today ${fmtInr(aiTodayInr ?? 0)}`
              : "View expenses"}
          </span>
        </button>
      </div>

      {/* Row 2: Today's compact activity pulse strip */}
      <div className="grid grid-cols-2 gap-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 sm:grid-cols-4">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold tracking-wide text-[var(--grey)] uppercase">Searches today</div>
          <div className="mt-0.5 text-[17px] font-semibold text-[var(--ink)] tabular-nums">
            {overview ? overview.searches_today.toLocaleString("en-IN") : "—"}
          </div>
        </div>
        <div className="min-w-0 sm:border-l sm:border-[var(--line)] sm:pl-4">
          <div className="text-[11px] font-semibold tracking-wide text-[var(--grey)] uppercase">AI scores today</div>
          <div className="mt-0.5 text-[17px] font-semibold text-[var(--ink)] tabular-nums">
            {overview ? overview.ai_scores_today.toLocaleString("en-IN") : "—"}
          </div>
        </div>
        <div className="min-w-0 sm:border-l sm:border-[var(--line)] sm:pl-4">
          <div className="text-[11px] font-semibold tracking-wide text-[var(--grey)] uppercase">AI docs today</div>
          <div className="mt-0.5 text-[17px] font-semibold text-[var(--ink)] tabular-nums">
            {overview ? overview.ai_docs_today.toLocaleString("en-IN") : "—"}
          </div>
        </div>
        <div className="min-w-0 sm:border-l sm:border-[var(--line)] sm:pl-4">
          <div className="text-[11px] font-semibold tracking-wide text-[var(--grey)] uppercase">Pooled jobs</div>
          <div className="mt-0.5 text-[17px] font-semibold text-[var(--ink)] tabular-nums">
            {overview ? overview.pooled_jobs.toLocaleString("en-IN") : "—"}
            {coverage ? (
              <span className="ml-1.5 text-[11.5px] font-medium text-[var(--green)]">
                +{coverage.new_today.toLocaleString("en-IN")} today
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Row 3: Unified Inbox + 14-day Trend Chart */}
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="flex flex-col rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-[var(--grey)]" aria-hidden />
              <h2 className="text-[14.5px] font-semibold text-[var(--ink)]">Waiting on you</h2>
              {inboxTotal > 0 ? (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--gdark)] tabular-nums">
                  {inboxTotal}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => showAdminTab("inbox")}
              className="focus-ring text-[12.5px] font-semibold text-[var(--green)] hover:underline"
            >
              Open Inbox →
            </button>
          </div>

          {inboxTotal === 0 ? (
            <div className="my-auto flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--off)] py-10 text-center">
              <CheckCircle2 className="h-6 w-6 text-success" aria-hidden />
              <p className="mt-2 text-[13.5px] font-semibold text-[var(--ink)]">Inbox zero — all caught up</p>
              <p className="mt-0.5 text-[12px] text-[var(--grey)]">No pending enquiries, job requests, reports or reviews.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {inboxRows.map((row) => (
                <button
                  key={row.tag}
                  type="button"
                  onClick={row.onClick}
                  className="focus-ring flex w-full items-center gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--off)] px-3.5 py-2.5 text-left transition hover:border-[var(--green)] hover:bg-[var(--surface)]"
                >
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${row.tagCls}`}>
                    {row.tag}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-[var(--ink)]">{row.title}</div>
                    <div className="truncate text-[12px] text-[var(--grey)]">{row.sub}</div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-[var(--grey)] tabular-nums">
                    <span
                      className={`rounded-full px-2 py-0.5 ${
                        row.count > 0
                          ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_0_0_1px_var(--line)]"
                          : "text-[var(--grey)] opacity-70"
                      }`}
                    >
                      {row.count} {row.suffix}
                    </span>
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 14-day Trend Bar Chart */}
        <section className="flex flex-col rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[14.5px] font-semibold text-[var(--ink)]">Last 14 days</h2>
              <p className="text-[12px] text-[var(--grey)] tabular-nums">
                {chartMode === "money"
                  ? `Sales ${fmtInr(sum14Rev)} · AI ${fmtInr(sum14Ai)}`
                  : `${sum14Signups.toLocaleString("en-IN")} new sign-ups`}
              </p>
            </div>
            <div className="inline-flex rounded-[9px] bg-[var(--surface-2)] p-0.5">
              <button
                type="button"
                onClick={() => setChartMode("money")}
                className={`focus-ring rounded-[7px] px-2.5 py-1 text-[11.5px] font-semibold transition ${
                  chartMode === "money" ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm" : "text-[var(--grey)]"
                }`}
              >
                Money
              </button>
              <button
                type="button"
                onClick={() => setChartMode("signups")}
                className={`focus-ring rounded-[7px] px-2.5 py-1 text-[11.5px] font-semibold transition ${
                  chartMode === "signups" ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm" : "text-[var(--grey)]"
                }`}
              >
                Sign-ups
              </button>
            </div>
          </div>

          {series.length === 0 ? (
            <Skeleton className="mt-2 h-40 w-full !rounded-xl" />
          ) : (
            <div className="mt-auto">
              <div className="flex h-[156px] items-end gap-1.5 border-b border-[var(--line)] pb-1">
                {series.map((d) => {
                  const isToday = d.day === series[series.length - 1]?.day;
                  if (chartMode === "signups") {
                    const hPct = Math.max(d.signups > 0 ? 8 : 2, Math.round((d.signups / chartMax) * 100));
                    return (
                      <div
                        key={d.day}
                        title={`${fmtShortDay(d.day)}: ${d.signups} sign-up${d.signups === 1 ? "" : "s"}`}
                        className="flex h-full flex-1 flex-col items-center justify-end"
                      >
                        <div
                          className={`w-full rounded-t-[4px] transition-all ${
                            isToday ? "bg-[var(--deep)]" : "bg-[var(--green)]/80"
                          }`}
                          style={{ height: `${hPct}%` }}
                        />
                      </div>
                    );
                  }
                  const revH = Math.max(d.revenue > 0 ? 6 : 2, Math.round((d.revenue / chartMax) * 100));
                  const aiH = Math.max(d.ai_cost > 0 ? 6 : 0, Math.round((d.ai_cost / chartMax) * 100));
                  return (
                    <div
                      key={d.day}
                      title={`${fmtShortDay(d.day)}: Sales ${fmtInr(d.revenue)} · AI ${fmtInr(d.ai_cost)}`}
                      className="flex h-full flex-1 items-end justify-center gap-[2px]"
                    >
                      <div
                        className={`w-1/2 rounded-t-[3px] ${isToday ? "bg-[var(--deep)]" : "bg-[var(--green)]"}`}
                        style={{ height: `${revH}%` }}
                      />
                      {aiH > 0 && (
                        <div className="w-1/2 rounded-t-[3px] bg-warning/75" style={{ height: `${aiH}%` }} />
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-[var(--grey)]">
                <span>{fmtShortDay(series[0].day)}</span>
                {chartMode === "money" ? (
                  <span className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <i className="h-2 w-2 rounded-full bg-[var(--green)]" /> Sales
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <i className="h-2 w-2 rounded-full bg-warning/80" /> AI cost
                    </span>
                  </span>
                ) : (
                  <span>Daily new accounts</span>
                )}
                <span>Today</span>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 4: System Health + Recent Admin Activity */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-[var(--grey)]" aria-hidden />
              <h2 className="text-[14.5px] font-semibold text-[var(--ink)]">System health &amp; quotas</h2>
            </div>
            <button
              type="button"
              onClick={() => showAdminTab("ops", "run")}
              className="focus-ring text-[12px] font-semibold text-[var(--green)] hover:underline"
            >
              Ops →
            </button>
          </div>
          <div className="divide-y divide-[var(--line)] text-[13px]">
            <button
              type="button"
              onClick={() => showAdminTab("ops", "run")}
              className="focus-ring flex w-full items-center justify-between gap-2 py-2.5 text-left"
            >
              <span className="flex items-center gap-2 font-medium text-[var(--ink)]">
                <RefreshCw className="h-3.5 w-3.5 text-[var(--grey)]" aria-hidden /> Daily auto-search
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  autoRun?.running
                    ? "bg-[var(--accent-soft)] text-[var(--gdark)]"
                    : autoRun?.enabled
                      ? "bg-success-soft text-success"
                      : "bg-[var(--surface-2)] text-[var(--grey)]"
                }`}
              >
                {autoRun?.running
                  ? "Running"
                  : autoRun?.enabled
                    ? autoRun.last_date
                      ? `Idle · last ${autoRun.last_date}`
                      : "Idle"
                    : "Paused"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => showAdminTab("ops", "errors")}
              className="focus-ring flex w-full items-center justify-between gap-2 py-2.5 text-left"
            >
              <span className="font-medium text-[var(--ink)]">Backend errors</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  badges.errors > 0 ? "bg-danger-soft text-danger" : "bg-success-soft text-success"
                }`}
              >
                {badges.errors > 0 ? `${badges.errors} open` : "Clean"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => showAdminTab("jobs", "sources")}
              className="focus-ring flex w-full items-center justify-between gap-2 py-2.5 text-left"
            >
              <span className="font-medium text-[var(--ink)]">Job sources</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  sources === null
                    ? "bg-[var(--surface-2)] text-[var(--grey)]"
                    : healthySources === jobSources.length
                      ? "bg-success-soft text-success"
                      : "bg-warning-soft text-warning"
                }`}
              >
                {sources === null ? "—" : `${healthySources} / ${jobSources.length} OK`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => showAdminTab("settings", "email")}
              className="focus-ring flex w-full items-center justify-between gap-2 py-2.5 text-left"
            >
              <span className="flex items-center gap-2 font-medium text-[var(--ink)]">
                <Mail className="h-3.5 w-3.5 text-[var(--grey)]" aria-hidden /> Email (Resend / Brevo)
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  overview?.email_configured && overview?.general_email_configured
                    ? "bg-success-soft text-success"
                    : "bg-warning-soft text-warning"
                }`}
              >
                {authEmail || genEmail
                  ? `${authEmail?.sent_today ?? 0}${authEmail?.limit ? `/${authEmail.limit}` : ""} · ${
                      genEmail?.sent_today ?? 0
                    }${genEmail?.limit ? `/${genEmail.limit}` : ""}`
                  : overview?.email_configured && overview?.general_email_configured
                    ? "Ready"
                    : "Check setup"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => showAdminTab("settings", "payments")}
              className="focus-ring flex w-full items-center justify-between gap-2 py-2.5 text-left"
            >
              <span className="font-medium text-[var(--ink)]">Payments (Razorpay)</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  webhookOk ? "bg-success-soft text-success" : "bg-warning-soft text-warning"
                }`}
              >
                {webhookOk ? "Webhook OK" : "Check webhook"}
              </span>
            </button>
          </div>
        </section>

        <section className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--grey)]" aria-hidden />
              <h2 className="text-[14.5px] font-semibold text-[var(--ink)]">Recent admin activity</h2>
            </div>
            <button
              type="button"
              onClick={() => showAdminTab("ops", "audit")}
              className="focus-ring text-[12px] font-semibold text-[var(--green)] hover:underline"
            >
              Full log →
            </button>
          </div>

          {audit === null ? (
            <div className="space-y-2.5 pt-2">
              <Skeleton className="h-8 w-full !rounded-lg" />
              <Skeleton className="h-8 w-full !rounded-lg" />
              <Skeleton className="h-8 w-full !rounded-lg" />
            </div>
          ) : audit.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-[var(--grey)]">No admin actions recorded yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {audit.slice(0, 5).map((row, idx) => (
                <li key={row.id ?? `${row.created_at}-${idx}`} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-[var(--ink)]">{row.action.replace(/_/g, " ")}</span>
                    {(row.target_email || row.detail) && (
                      <span className="ml-1.5 truncate text-[var(--grey)]">
                        — {row.target_email || (row.detail ?? "").slice(0, 48)}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-[11.5px] text-[var(--grey)] tabular-nums">{relTime(row.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
