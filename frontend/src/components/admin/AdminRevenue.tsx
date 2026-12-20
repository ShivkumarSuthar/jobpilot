"use client";

import { Url } from "@/components/Url";
import { Coins, Download, Search, Table2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MonthPicker } from "@/components/DatePicker";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { AdminRefreshButton, useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { downloadCsv } from "@/lib/csv";
import type { AdminPayments, AdminRevenue } from "@/lib/types";
import { Select } from "@/components/Select";
import { SortTh, useClientSort } from "./TableKit";

/* Money in vs money out (backend /api/admin/revenue): this month's sales, refunds, Razorpay fees, AI cost and
   profit; what sold; conversion and renewals; and a 30-day chart of sales against AI cost. */

/** Fired after an expense is added or removed (AdminExpenses), so the Revenue card re-reads its profit. */
export const EXPENSES_EVENT = "applyalter:expenses";

export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/* Two series on one rupee axis: sales (solid, ink) and AI cost (dashed, muted). The app is black and white, so
   the series differ by line style as well as tone, with a legend and a crosshair tooltip. */
function SalesChart({ series }: { series: AdminRevenue["series"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = 220, L = 48, R = 12, T = 12, B = 26;
  const max = Math.max(100, ...series.map((d) => Math.max(d.revenue, d.ai_cost)));
  const nice = (() => {
    const step = 10 ** Math.floor(Math.log10(max));
    return Math.ceil(max / step) * step;
  })();
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, series.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / nice);
  const path = (k: "revenue" | "ai_cost") => series.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join("");
  const ticks = [0, nice / 2, nice];
  const h = hover !== null ? series[hover] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[13px] text-[var(--grey)]">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[var(--green)]" aria-hidden />
          Sales
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px] bg-warning" aria-hidden />
          AI cost
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[var(--deep)]" aria-hidden />
          Today
        </span>
      </div>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label="Sales and AI cost per day, last 30 days"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const i = Math.round(((px - L) / (W - L - R)) * (series.length - 1));
            setHover(Math.max(0, Math.min(series.length - 1, i)));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--grey)">
                {inr(t)}
              </text>
            </g>
          ))}
          {series.map((d, i) => {
            const barW = Math.max(4, (W - L - R) / Math.max(1, series.length) - 4);
            const hBar = Math.max(2, H - B - y(d.revenue));
            const isLast = i === series.length - 1;
            return (
              <rect
                key={d.day}
                x={x(i) - barW / 2}
                y={y(d.revenue)}
                width={barW}
                height={hBar}
                rx={3}
                fill={isLast ? "var(--deep)" : "var(--green)"}
              />
            );
          })}
          {series.map((d, i) =>
            // every 7th day, plus the last one - but not when it would sit on top of the previous label
            (i % 7 === 0 && series.length - 1 - i >= 4) || i === series.length - 1 ? (
              <text key={`lbl-${d.day}`} x={x(i)} y={H - 6} fontSize="11" fill="var(--grey)"
                textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"}>
                {new Date(d.day).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
              </text>
            ) : null,
          )}
          <path d={path("ai_cost")} fill="none" stroke="var(--warning)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          {hover !== null && h && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--deep)" strokeOpacity={0.35} strokeWidth="1" />
              <circle cx={x(hover)} cy={y(h.revenue)} r="4" fill="var(--green)" stroke="var(--surface)" strokeWidth="2" />
              <circle cx={x(hover)} cy={y(h.ai_cost)} r="4" fill="var(--warning)" stroke="var(--surface)" strokeWidth="2" />
            </g>
          )}
        </svg>
        {hover !== null && h && (
          <div
            className="pointer-events-none absolute top-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-[var(--shadow-lg)]"
            style={{ left: `${Math.min(78, Math.max(2, (x(hover) / W) * 100 - 8))}%` }}
          >
            <p className="font-semibold">{new Date(h.day).toLocaleDateString(undefined, { day: "numeric", month: "long" })}</p>
            <p className="mt-1 flex justify-between gap-4"><span className="text-muted">Sales</span><b className="tabular-nums">{inr(h.revenue)}</b></p>
            <p className="flex justify-between gap-4"><span className="text-muted">AI cost</span><b className="tabular-nums">{inr(h.ai_cost)}</b></p>
            <p className="flex justify-between gap-4"><span className="text-muted">Sign-ups</span><b className="tabular-nums">{h.signups}</b></p>
          </div>
        )}
      </div>
    </div>
  );
}

function SeriesTable({ series }: { series: AdminRevenue["series"] }) {
  const rows = useMemo(() => [...series].reverse().filter((d) => d.revenue || d.ai_cost || d.signups), [series]);
  const { sorted, sort, setSort } = useClientSort(
    rows,
    { day: (d) => d.day, sales: (d) => d.revenue, cost: (d) => d.ai_cost, signups: (d) => d.signups },
    "day",
  );
  if (!rows.length) return <p className="text-sm text-muted">No sales, AI use or sign-ups in this period.</p>;
  return (
    <div className="max-h-72 overflow-auto rounded-xl border border-border">
      <table className="rtable rtable-inset w-full text-sm">
        <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted uppercase">
          <tr>
            <SortTh label="Day" col="day" sort={sort} onSort={setSort} className="px-4 py-2 font-medium" />
            <SortTh label="Sales" col="sales" align="right" sort={sort} onSort={setSort} className="px-4 py-2 text-right font-medium" />
            <SortTh label="AI cost" col="cost" align="right" sort={sort} onSort={setSort} className="px-4 py-2 text-right font-medium" />
            <SortTh label="Sign-ups" col="signups" align="right" sort={sort} onSort={setSort} className="px-4 py-2 text-right font-medium" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((d) => (
            <tr key={d.day} className="border-t border-border">
              <td className="rt-main px-4 py-2 font-medium">{d.day}</td>
              <td data-label="Sales" className="px-4 py-2 text-right tabular-nums">{inr(d.revenue)}</td>
              <td data-label="AI cost" className="px-4 py-2 text-right tabular-nums">{inr(d.ai_cost)}</td>
              <td data-label="Sign-ups" className="px-4 py-2 text-right tabular-nums">{d.signups}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RANGE_OPTIONS = [7, 30, 90] as const;

export function RevenueCard() {
  const thisMonth = new Date().toLocaleDateString("en-CA").slice(0, 7);
  const [days, setDays] = useState<number>(30);
  const [month, setMonth] = useState<string>(thisMonth);
  const [r, setR] = useState<AdminRevenue | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState(false);

  const load = useCallback(() => {
    return api.admin
      .revenue(days, month === thisMonth ? "" : month)
      .then((d) => {
        setR(d);
        setLastRefreshedAt(new Date());
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load revenue"));
  }, [days, month, thisMonth]);

  useEffect(() => {
    void load();
    const onExp = () => {
      void load();
    };
    window.addEventListener(EXPENSES_EVENT, onExp); // an expense was added or removed: profit changed
    return () => {
      window.removeEventListener(EXPENSES_EVENT, onExp);
    };
  }, [load]);
  useAdminRefresh(load);

  if (error && !r) return <ErrorBox message={error} />;
  if (!r) return <Skeleton className="h-96 !rounded-2xl" />;
  const m = r.month;
  const monthLabel =
    month === thisMonth
      ? "This month"
      : new Date(`${month}-01`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const payments = r.by_item.reduce((a, it) => a + it.sold, 0);
  const maxItem = Math.max(1, ...r.by_item.map((it) => it.revenue));
  const outflows: [string, number, string][] = [
    ["Refunds", m.refunds, "var(--danger)"],
    ["Razorpay fees", m.razorpay_fees, "var(--border-strong)"],
    ["AI cost", m.ai_cost, "var(--warning)"],
    ["Other costs", m.expenses ?? 0, "var(--border-strong)"],
  ];
  const pct = (n: number) => (m.sales > 0 ? Math.min(100, (n / m.sales) * 100) : 0);

  return (
    <div className="space-y-[14px]">
      {/* period controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] font-semibold text-[var(--ink)]">{monthLabel}</p>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker value={month} maxMonth={thisMonth} onChange={(m) => setMonth(m || thisMonth)} ariaLabel="Filter revenue by month" />
          <div className="inline-flex gap-1 rounded-[12px] bg-[var(--surface-2)] p-[3px] text-[13px] dark:bg-[var(--surface-2)]">
            {RANGE_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-[10px] px-3 py-1.5 transition ${
                  days === d
                    ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                {d} days
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              downloadCsv(
                `applyalter-revenue-${month}-${days}d.csv`,
                ["Day", "Sales (INR)", "AI Cost (INR)", "Sign-ups"],
                r.series.map((s) => [s.day, s.revenue, s.ai_cost, s.signups]),
              )
            }
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
          <AdminRefreshButton
            onRefresh={load}
            lastRefreshedAt={lastRefreshedAt}
            ariaLabel="Refresh revenue"
          />
        </div>
      </div>
      {error && <ErrorBox message={error} />}

      {/* bento like the design */}
      <div className="grid grid-cols-2 gap-[14px] xl:grid-cols-12">
        <Kpi label="Sales" value={inr(m.sales)} sub={`${m.payers} paying user${m.payers === 1 ? "" : "s"}`} tone="up" />
        <Kpi label="Profit" value={inr(m.profit)} sub={m.sales > 0 ? `${Math.round((m.profit / m.sales) * 100)}% of sales` : "No sales yet"} dark />
        <Kpi label="Paying users" value={m.payers.toLocaleString("en-IN")} sub={`${m.new_payers} new`} tone="up" />
        <Kpi label="Avg per payer" value={inr(m.arpu)} sub={`${payments} ${payments === 1 ? "payment" : "payments"}`} />

        <section className={`${CARD} col-span-2 xl:col-span-8`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className={H2}>Sales and AI cost, last {days} days</h2>
            <Button size="sm" variant="ghost" onClick={() => setTable((v) => !v)}>
              <Table2 className="h-3.5 w-3.5" /> {table ? "Chart" : "Table"}
            </Button>
          </div>
          {table ? <SeriesTable series={r.series} /> : <SalesChart series={r.series} />}
        </section>

        <section className={`${CARD} col-span-2 xl:col-span-4`}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className={H2}>Where the money went</h2>
            <span className="text-[13px] text-[var(--grey)]">{monthLabel}</span>
          </div>
          <div className="mt-2">
            <WfRow label="Sales" value={`+${inr(m.sales)}`} width={m.sales > 0 ? 100 : 0} color="var(--green)" first />
            {outflows.map(([label, n, color]) => (
              <WfRow key={label} label={label} value={`−${inr(n)}`} width={pct(n)} color={color} />
            ))}
            <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t-[1.5px] border-[var(--deep)] pt-[13px] text-[14px] dark:border-[var(--line)]">
              <b>Profit</b>
              <b className={`text-[17px] tabular-nums ${m.profit >= 0 ? "text-[var(--gdark)]" : "text-[var(--danger)]"}`}>{inr(m.profit)}</b>
            </div>
          </div>
        </section>

        <section className={`${CARD} col-span-2 xl:col-span-5`}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className={H2}>{month === thisMonth ? "What sold this month" : `What sold in ${monthLabel}`}</h2>
            <span className="text-[13px] text-[var(--grey)]">{payments} packs</span>
          </div>
          {r.by_item.length === 0 ? (
            <p className="mt-3 text-[13px] text-[var(--grey)]">
              {month === thisMonth ? "No sales yet this month." : `No sales in ${monthLabel}.`}
            </p>
          ) : (
            <>
              <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_64px_92px] gap-3 py-2 text-[13px] text-[var(--grey)]">
                <span>Pack</span>
                <span className="text-right">Sold</span>
                <span className="text-right">Revenue</span>
              </div>
              {r.by_item.map((it) => (
                <div key={it.item} className="grid grid-cols-[minmax(0,1fr)_64px_92px] items-center gap-x-3 gap-y-1.5 border-t border-[var(--line)] py-3 text-[14px]">
                  <b className="truncate">{it.name}</b>
                  <span className="text-right tabular-nums">{it.sold}</span>
                  <span className="text-right tabular-nums">{inr(it.revenue)}</span>
                  <div className="col-span-3 h-1.5 rounded-[4px] bg-[var(--surface-2)] dark:bg-[var(--surface-2)]">
                    <i className="block h-1.5 rounded-[4px] bg-[var(--green)]" style={{ width: `${(it.revenue / maxItem) * 100}%` }} />
                  </div>
                </div>
              ))}
            </>
          )}
        </section>

        <section className="col-span-2 rounded-[22px] bg-[var(--mint)] p-5 xl:col-span-3">
          <span className="text-[13px] text-[var(--deep-hover)] dark:text-[var(--grey)]">Sparks spent this month</span>
          <p className={`${MONEY} text-[var(--deep)] dark:text-[var(--foreground)]`}>{r.coins_spent_month.toLocaleString("en-IN")}</p>
          <p className="mt-3 border-t border-[var(--mint-mid)] pt-3 text-[13.5px] text-[var(--deep-hover)] dark:border-[var(--line)] dark:text-[var(--grey)]">
            {r.coins_outstanding.toLocaleString("en-IN")} sparks bought but not used yet
          </p>
        </section>

        <section className={`${CARD} col-span-2 xl:col-span-4`}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className={H2}>From sign-up to paying</h2>
            <span className="text-[13px] text-[var(--grey)]">All time</span>
          </div>
          <div className="mt-3 flex flex-col gap-2 text-[14px]">
            <div className="flex items-center justify-between rounded-[12px] bg-[var(--panel)] px-3.5 py-[11px]">
              <span>Signed up</span>
              <b className="text-[22px] font-light tabular-nums">{r.users.toLocaleString("en-IN")}</b>
            </div>
            <div className="mr-[14%] flex items-center justify-between rounded-[12px] bg-[var(--mint)] px-3.5 py-[11px]">
              <span>Paid at least once</span>
              <b className="text-[22px] font-light tabular-nums">{r.paying_ever.toLocaleString("en-IN")}</b>
            </div>
            <div className="mr-[28%] flex items-center justify-between rounded-[12px] bg-[var(--mint-mid)] px-3.5 py-[11px] dark:bg-[var(--surface-2)]">
              <span>Bought again</span>
              <b className="text-[22px] font-light tabular-nums">{r.renewal_pct}%</b>
            </div>
          </div>
          <p className="mt-2.5 text-[13px] text-[var(--grey)]">{r.conversion_pct}% of sign-ups pay</p>
        </section>
      </div>
      <p className="text-xs text-muted">{r.note}</p>
    </div>
  );
}

const CARD = "rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]";
const H2 = "text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]";
const MONEY = "mt-2.5 text-[28px] font-light leading-none tracking-[-0.035em] tabular-nums whitespace-nowrap sm:text-[34px] min-[1440px]:text-[40px]";

function Kpi({ label, value, sub, dark, tone }: { label: string; value: string; sub?: string; dark?: boolean; tone?: "up" }) {
  return (
    <div
      className={`col-span-1 rounded-[22px] p-4 sm:p-5 xl:col-span-3 ${
        dark ? "bg-[var(--deep)] text-white" : "bg-[var(--surface)] text-[var(--ink)] shadow-[0_0_0_1px_var(--line)]"
      }`}
    >
      <span className={`text-[13px] ${dark ? "text-[var(--on-deep-muted)]" : "text-[var(--grey)]"}`}>{label}</span>
      <p className={MONEY}>{value}</p>
      {sub && (
        <span
          className={`mt-2.5 inline-block rounded-full px-2 py-0.5 text-[12px] font-bold ${
            dark
              ? "bg-[var(--on-deep-line)] text-[var(--on-deep-accent)]"
              : tone === "up"
                ? "bg-[var(--mint)] text-[var(--gdark)]"
                : "bg-[var(--surface-2)] text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--grey)]"
          }`}
        >
          {sub}
        </span>
      )}
    </div>
  );
}

function WfRow({ label, value, width, color, first }: { label: string; value: string; width: number; color: string; first?: boolean }) {
  return (
    <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-[11px] text-[14px] ${first ? "" : "border-t border-[var(--line)]"}`}>
      <span>{label}</span>
      <b className="tabular-nums">{value}</b>
      <div className="col-span-2 h-1.5 overflow-hidden rounded-[4px] bg-[var(--surface-2)] dark:bg-[var(--surface-2)]">
        <i className="block h-1.5 rounded-[4px]" style={{ width: `${Math.max(width, width > 0 ? 1 : 0)}%`, background: color }} />
      </div>
    </div>
  );
}

const STATUSES = [
  { id: "", label: "All" },
  { id: "paid", label: "Paid" },
  { id: "created", label: "Not completed" },
  { id: "partially_refunded", label: "Partly refunded" },
  { id: "refunded", label: "Refunded" },
];

const PAYMENT_DAYS = [
  { id: 0, label: "All time" },
  { id: 1, label: "Today" },
  { id: 7, label: "Last 7d" },
  { id: 30, label: "Last 30d" },
];

const PACK_FILTERS = [
  { id: "", label: "All packs" },
  { id: "c99", label: "Starter" },
  { id: "c199", label: "Popular" },
  { id: "c499", label: "Pro" },
];

export function PaymentsCard() {
  const [data, setData] = useState<AdminPayments | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [pack, setPack] = useState("");
  const [days, setDays] = useState<number>(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(() => {
    return api.admin
      .payments(status, { q: query, pack, days })
      .then((d) => {
        setData(d);
        setLastRefreshedAt(new Date());
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load payments"));
  }, [status, query, pack, days]);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const summary = useMemo(() => {
    const rows = data?.payments ?? [];
    // money actually kept: completed payments minus what was given back (orders never paid count nothing)
    const totalRs = rows
      .filter((p) => p.status === "paid" || p.status === "partially_refunded" || p.status === "refunded")
      .reduce((acc, p) => acc + (p.amount_paise - (p.refunded_paise ?? 0)) / 100, 0);
    return { count: rows.length, totalRs };
  }, [data]);

  async function refunded(orderId: string, email: string | null) {
    const ok = await swalConfirm({
      title: "Record full refund?",
      text: `Record a full refund for ${email ?? "a deleted account"}'s order ${orderId}? Their unused sparks from it are removed. (Make the refund in the Razorpay dashboard; this only updates ApplyAlter.)`,
      confirmText: "Record refund",
    });
    if (!ok) return;
    setBusy(orderId);
    try {
      await api.admin.markRefunded(orderId);
      toast("Refund recorded, sparks removed");
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <SectionTitle
        icon={<Coins className="h-4 w-4" />}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            {data && data.payments.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  downloadCsv(
                    "applyalter-payments.csv",
                    ["Email", "Pack", "Sparks", "Amount (INR)", "Status", "Order ID", "Payment ID", "Date"],
                    data.payments.map((p) => [
                      p.email ?? "(deleted account)",
                      p.item ?? "",
                      p.coins ?? "",
                      p.amount_paise / 100,
                      p.status,
                      p.order_id,
                      p.payment_id ?? "",
                      p.paid_at ?? p.created_at,
                    ]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </Button>
            )}
            <AdminRefreshButton
              onRefresh={load}
              lastRefreshedAt={lastRefreshedAt}
              variant="ghost"
              ariaLabel="Refresh payments"
            />
          </div>
        }
      >
        Payments
      </SectionTitle>

      {/* Filter Toolbar */}
      <div className="mb-4 space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search email, order ID, or payment ID…"
              aria-label="Search payments"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-8 pl-9 text-sm"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label="Clear payment search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Select
            value={pack}
            onChange={(e) => setPack(e.target.value)}
            aria-label="Filter by pack"
            className="focus-ring h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium"
          >
            {PACK_FILTERS.map((pk) => (
              <option key={pk.id} value={pk.id}>
                {pk.label}
              </option>
            ))}
          </Select>
          <Select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            aria-label="Filter by date window"
            className="focus-ring h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium"
          >
            {PAYMENT_DAYS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatus(s.id)}
                className={`rounded-full px-3 py-1 text-[13px] font-semibold transition ${
                  status === s.id
                    ? "bg-[var(--deep)] text-white"
                    : "bg-[var(--surface)] text-[var(--ink)] shadow-[inset_0_0_0_1.5px_var(--line)] hover:bg-[var(--mint)]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {data && (
            <span className="text-xs text-muted tabular-nums">
              Showing {summary.count} · {inr(summary.totalRs)} kept

            </span>
          )}
        </div>
      </div>

      {error && !data ? (
        <ErrorBox message={error} />
      ) : !data ? (
        <Skeleton className="h-24 !rounded-xl" />
      ) : data.payments.length === 0 ? (
        <p className="text-sm text-muted">No matching payments found.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {data.payments.map((p) => (
            <li key={p.order_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                {p.email ? <Url className="font-medium" text={p.email} /> : <i className="text-muted">Deleted account</i>}{" "}
                <span className="text-xs text-muted">· {p.coins ? `${p.coins} sparks` : p.item ?? "sparks"}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
                <b className="text-foreground">₹{(p.amount_paise / 100).toLocaleString("en-IN")}</b>
                <Chip tone={p.status === "paid" ? "good" : p.status === "refunded" ? "bad" : "neutral"}>{p.status.replace("_", " ")}</Chip>
                {!!p.refunded_paise && p.status === "partially_refunded" && (
                  <span>₹{(p.refunded_paise / 100).toLocaleString("en-IN")} back</span>
                )}
                {new Date(p.paid_at ?? p.created_at).toLocaleString()} · {p.payment_id ?? p.order_id}
                {(p.status === "paid" || p.status === "partially_refunded") && (
                  <Button size="sm" variant="ghost" loading={busy === p.order_id} onClick={() => refunded(p.order_id, p.email)}>
                    Mark refunded
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
