"use client";

import { Coins, Download, IndianRupee, RefreshCw, Search, Table2, TrendingUp, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import type { AdminPayments, AdminRevenue } from "@/lib/types";

/* Money in vs money out (backend /api/admin/revenue): this month's sales, refunds, Razorpay fees, AI cost and
   profit; what sold; conversion and renewals; and a 30-day chart of sales against AI cost. */

/** Fired after an expense is added or removed (AdminExpenses), so the Revenue card re-reads its profit. */
export const EXPENSES_EVENT = "applyalter:expenses";

export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

function Tile({ label, value, sub, strong }: { label: string; value: string; sub?: ReactNode; strong?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${strong ? "border-foreground" : "border-border"}`}>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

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
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke="var(--foreground)" strokeWidth="2" /></svg>
          Sales
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="6" aria-hidden>
            <line x1="0" y1="3" x2="22" y2="3" stroke="var(--muted)" strokeWidth="2" strokeDasharray="4 3" />
          </svg>
          AI cost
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
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth="1" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">
                {inr(t)}
              </text>
            </g>
          ))}
          {series.map((d, i) =>
            // every 7th day, plus the last one - but not when it would sit on top of the previous label
            (i % 7 === 0 && series.length - 1 - i >= 4) || i === series.length - 1 ? (
              <text key={d.day} x={x(i)} y={H - 6} fontSize="11" fill="var(--muted)"
                textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"}>
                {new Date(d.day).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
              </text>
            ) : null,
          )}
          <path d={path("ai_cost")} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" />
          <path d={path("revenue")} fill="none" stroke="var(--foreground)" strokeWidth="2" strokeLinejoin="round" />
          {hover !== null && h && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--muted)" strokeWidth="1" />
              <circle cx={x(hover)} cy={y(h.revenue)} r="4" fill="var(--foreground)" stroke="var(--surface)" strokeWidth="2" />
              <circle cx={x(hover)} cy={y(h.ai_cost)} r="4" fill="var(--muted)" stroke="var(--surface)" strokeWidth="2" />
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
  const rows = [...series].reverse().filter((d) => d.revenue || d.ai_cost || d.signups);
  if (!rows.length) return <p className="text-sm text-muted">No sales, AI use or sign-ups in this period.</p>;
  return (
    <div className="max-h-72 overflow-auto rounded-xl border border-border">
      <table className="rtable rtable-inset w-full text-sm">
        <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted uppercase">
          <tr><th className="px-4 py-2 font-medium">Day</th><th className="px-4 py-2 text-right font-medium">Sales</th><th className="px-4 py-2 text-right font-medium">AI cost</th><th className="px-4 py-2 text-right font-medium">Sign-ups</th></tr>
        </thead>
        <tbody>
          {rows.map((d) => (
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
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState(false);

  const load = useCallback(() => {
    api.admin
      .revenue(days, month === thisMonth ? "" : month)
      .then((d) => {
        setR(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load revenue"));
  }, [days, month, thisMonth]);

  useEffect(() => {
    load();
    window.addEventListener(EXPENSES_EVENT, load); // an expense was added or removed: profit changed
    return () => window.removeEventListener(EXPENSES_EVENT, load);
  }, [load]);

  if (error && !r) return <ErrorBox message={error} />;
  if (!r) return <Skeleton className="h-96 !rounded-2xl" />;
  const m = r.month;
  const monthLabel =
    month === thisMonth
      ? "This month"
      : new Date(`${month}-01`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <Card>
      <SectionTitle
        icon={<IndianRupee className="h-4 w-4" />}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={month}
              max={thisMonth}
              onChange={(e) => setMonth(e.target.value || thisMonth)}
              aria-label="Filter revenue by month"
              className="focus-ring h-8 rounded-lg border border-border bg-background px-2.5 text-xs"
            />
            <div className="inline-flex rounded-lg border border-border bg-surface-2/60 p-0.5 text-xs">
              {RANGE_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    days === d ? "bg-foreground text-background" : "text-muted hover:text-foreground"
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="ghost"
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
            <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh revenue">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        }
      >
        {monthLabel}
      </SectionTitle>
      {error && <div className="mb-3"><ErrorBox message={error} /></div>}
      {/* both tile groups use the same 2 / 4 column grid so their edges line up; Profit gets its own full row */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile label="Sales" value={inr(m.sales)} sub={`${m.payers} paying user${m.payers === 1 ? "" : "s"} · ARPU ${inr(m.arpu)}`} />
        <Tile label="Refunds" value={inr(m.refunds)} sub="Full refunds this month" />
        <Tile label="Razorpay fees" value={inr(m.razorpay_fees)} sub="2% + GST per payment" />
        <Tile label="AI cost" value={inr(m.ai_cost)} sub={`At ₹${r.usd_to_inr} per $`} />
        <div className="col-span-full xl:col-span-1">
          <Tile label="Other costs" value={inr(m.expenses ?? 0)} sub="Domain, email, marketing… (Expenses below)" />
        </div>
        <div className="col-span-full xl:col-span-3">
          <Tile label="Profit" value={inr(m.profit)} sub="Sales − fees − AI cost − other costs" strong />
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">{r.note}</p>

      <div className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile label="Coins spent this month" value={r.coins_spent_month.toLocaleString("en-IN")} sub={`${r.coins_outstanding.toLocaleString("en-IN")} coins unused in accounts`} />
        <Tile label="New paying users" value={String(m.new_payers)} sub="First payment this month" />
        <Tile label="Free → paid" value={`${r.conversion_pct}%`} sub={`${r.paying_ever} of ${r.users} users ever paid`} />
        <Tile label="Renewal" value={`${r.renewal_pct}%`} sub="Payers who bought 2+ packs" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr] xl:items-start">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><TrendingUp className="h-4 w-4" /> Last {days} days</h3>
            <Button size="sm" variant="ghost" onClick={() => setTable((v) => !v)}>
              <Table2 className="h-3.5 w-3.5" /> {table ? "Chart" : "Table"}
            </Button>
          </div>
          {table ? <SeriesTable series={r.series} /> : <SalesChart series={r.series} />}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">What sold this month</h3>
          {r.by_item.length === 0 ? (
            <p className="text-sm text-muted">No sales yet this month.</p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border text-sm">
              {r.by_item.map((it) => (
                <li key={it.item} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="flex items-center gap-2">
                    {it.name}
                    <Chip>{it.kind}</Chip>
                  </span>
                  <span className="tabular-nums text-muted">
                    {it.sold} × · <b className="text-foreground">{inr(it.revenue)}</b>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}

const STATUSES = [
  { id: "", label: "All" },
  { id: "paid", label: "Paid" },
  { id: "created", label: "Not completed" },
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
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [pack, setPack] = useState("");
  const [days, setDays] = useState<number>(0);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(() => {
    api.admin
      .payments(status, { q: query, pack, days })
      .then(setData)
      .catch(() => {});
  }, [status, query, pack, days]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const summary = useMemo(() => {
    const rows = data?.payments ?? [];
    const totalRs = rows.reduce((acc, p) => acc + p.amount_paise / 100, 0);
    return { count: rows.length, totalRs };
  }, [data]);

  async function refunded(orderId: string, email: string) {
    const ok = await swalConfirm({
      title: "Record full refund?",
      text: `Record a full refund for ${email}'s order ${orderId}? Their unused coins from it are removed. (Make the refund in the Razorpay dashboard; this only updates ApplyAlter.)`,
      confirmText: "Record refund",
    });
    if (!ok) return;
    setBusy(orderId);
    try {
      await api.admin.markRefunded(orderId);
      toast("Refund recorded, coins removed");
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
                    ["Email", "Pack", "Coins", "Amount (INR)", "Status", "Order ID", "Payment ID", "Date"],
                    data.payments.map((p) => [
                      p.email,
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
            <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh payments">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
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
          <select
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
          </select>
          <select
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
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {STATUSES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatus(s.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${status === s.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {data && (
            <span className="text-xs text-muted tabular-nums">
              Showing {summary.count} · {inr(summary.totalRs)}
            </span>
          )}
        </div>
      </div>

      {!data ? (
        <Skeleton className="h-24 !rounded-xl" />
      ) : data.payments.length === 0 ? (
        <p className="text-sm text-muted">No matching payments found.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {data.payments.map((p) => (
            <li key={p.order_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                <span className="font-medium">{p.email}</span>{" "}
                <span className="text-xs text-muted">· {p.coins ? `${p.coins} coins` : p.item ?? "coins"}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
                <b className="text-foreground">₹{(p.amount_paise / 100).toLocaleString("en-IN")}</b>
                <Chip tone={p.status === "paid" ? "good" : p.status === "refunded" ? "bad" : "neutral"}>{p.status.replace("_", " ")}</Chip>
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
