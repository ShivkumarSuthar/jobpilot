"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { Plus, ReceiptText, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { DatePicker, MonthPicker } from "@/components/DatePicker";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { ExpenseMonth } from "@/lib/types";
import { EXPENSES_EVENT, inr } from "./AdminRevenue";

// first-time suggestions; after that the categories you actually used come first
const STARTER_CATEGORIES = ["Domain", "Hosting", "Email", "Marketing", "Ads", "Tools", "AI / API"];

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time
const thisMonth = () => today().slice(0, 7);
const field = "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm";

/* Costs outside the app (domain, email, marketing, tools...) added by hand. Revenue subtracts this month's
   total from profit. */
export function ExpensesCard() {
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<ExpenseMonth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [catFilter, setCatFilter] = useState("");
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ spent_on: today(), category: "", note: "", amount: "" });
  const suggestions = [...new Set([...(data?.categories ?? []), ...STARTER_CATEGORIES])];

  const filteredExpenses = useMemo(() => {
    const rows = data?.expenses ?? [];
    const needle = q.trim().toLowerCase();
    return rows.filter((e) => {
      if (catFilter && e.category !== catFilter) return false;
      if (needle && !`${e.category} ${e.note ?? ""}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [data, catFilter, q]);

  const load = useCallback(() => {
    return api.admin
      .expenses(month)
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load expenses"));
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  async function add(e: FormEvent) {
    e.preventDefault();
    const amount = Number(form.amount);
    const category = form.category.trim();
    if (!category) {
      toast("Enter a category, like Domain or Ads", "error");
      return;
    }
    if (!(amount > 0)) {
      toast("Enter an amount above ₹0", "error");
      return;
    }
    setSaving(true);
    try {
      await api.admin.addExpense({ spent_on: form.spent_on, category, note: form.note.trim(), amount });
      setForm((f) => ({ ...f, category: "", note: "", amount: "" }));
      toast(`Added ${inr(amount)} · ${category}`);
      if (form.spent_on.slice(0, 7) !== month) setMonth(form.spent_on.slice(0, 7));
      else load();
      window.dispatchEvent(new Event(EXPENSES_EVENT));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't add the expense", "error");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: number, label: string) {
    const ok = await swalConfirm({ title: "Delete this expense?", text: label, confirmText: "Delete", icon: "warning" });
    if (!ok) return;
    try {
      await api.admin.removeExpense(id);
      load();
      window.dispatchEvent(new Event(EXPENSES_EVENT));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't delete", "error");
    }
  }

  return (
    <Card>
      <SectionTitle
        icon={<ReceiptText className="h-4 w-4" />}
        aside={
          <MonthPicker
            value={month}
            maxMonth={thisMonth()}
            onChange={(m) => m && setMonth(m)}
            ariaLabel="Month"
          />
        }
      >
        Expenses
      </SectionTitle>

      {/* add one: date, category, what it was, amount */}
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[165px_190px_minmax(0,1fr)_140px_auto] xl:items-end">
        <div className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Date</span>
          <DatePicker
            value={form.spent_on}
            maxDate={today()}
            onChange={(ymd) => setForm((f) => ({ ...f, spent_on: ymd }))}
            ariaLabel="Expense date"
          />
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Category</span>
          <input
            required
            list="expense-categories"
            maxLength={60}
            value={form.category}
            placeholder="Domain, Ads, Email…"
            onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
            className={field}
          />
          <datalist id="expense-categories">
            {suggestions.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="block sm:col-span-2 xl:col-span-1">
          <span className="mb-1 block text-xs font-medium text-muted">What for (optional)</span>
          <input
            value={form.note}
            maxLength={200}
            placeholder="e.g. applyalter.in renewal, Zoho Mail, Instagram ads"
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            className={field}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Amount (₹)</span>
          <input
            type="number"
            required
            min="0.01"
            step="0.01"
            inputMode="decimal"
            value={form.amount}
            placeholder="0"
            onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            className={`${field} tabular-nums`}
          />
        </label>
        <Button type="submit" variant="primary" loading={saving} className="h-10">
          {!saving && <Plus className="h-4 w-4" />} Add
        </Button>
      </form>

      <div className="mt-6">
        <ErrorBox message={error} />
        {!data && !error ? (
          <Skeleton className="h-24" />
        ) : data ? (
          <>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm">
                <span className="text-muted">Total for {new Date(`${data.month}-01`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}: </span>
                <b className="tabular-nums">{inr(data.total)}</b>
              </p>
              {Object.keys(data.by_category).length > 1 && (
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                  {Object.entries(data.by_category).map(([c, n]) => (
                    <span key={c}>
                      {c} <b className="text-foreground tabular-nums">{inr(n)}</b>
                    </span>
                  ))}
                </p>
              )}
            </div>
            {data.expenses.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted">
                No expenses for this month yet.
              </p>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="relative min-w-[200px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                    <input
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Filter expenses by category or note…"
                      aria-label="Filter expenses"
                      className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-8 pl-8 text-xs"
                    />
                    {q && (
                      <button
                        type="button"
                        onClick={() => setQ("")}
                        aria-label="Clear expense filter"
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setCatFilter("")}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium ${!catFilter ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
                    >
                      All
                    </button>
                    {Object.keys(data.by_category).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCatFilter((curr) => (curr === c ? "" : c))}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium ${catFilter === c ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredExpenses.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted">
                    No matching expenses.
                  </p>
                ) : (
                  <ul className="divide-y divide-border rounded-xl border border-border">
                    {filteredExpenses.map((e) => {
                      const label = `${e.category}${e.note ? ` · ${e.note}` : ""}`;
                      return (
                        <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                          <span className="w-14 shrink-0 text-xs text-muted tabular-nums">
                            {new Date(e.spent_on).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="font-medium">{e.category}</span>
                            {e.note && <span className="block truncate text-xs text-muted sm:inline sm:before:content-['_·_']">{e.note}</span>}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums">{inr(e.amount)}</span>
                          <AsyncButton swap
                            type="button"
                            onClick={() => remove(e.id, `${label} · ${inr(e.amount)}`)}
                            aria-label={`Delete ${label}`}
                            title="Delete"
                            className="focus-ring shrink-0 rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
                          >
                            <Trash2 className="h-4 w-4" />
                          </AsyncButton>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </>
        ) : null}
      </div>
    </Card>
  );
}
