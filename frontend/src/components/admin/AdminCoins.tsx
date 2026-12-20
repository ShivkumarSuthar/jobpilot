"use client";

import { Url } from "@/components/Url";
import { Calculator, Check, Download, Megaphone, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import type { Announcement, AuditRow, CoinConfig } from "@/lib/types";
import { CoinCalculatorModal, type PlanTarget } from "./CoinCalculatorModal";
import { AdminRefreshButton, useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { Select } from "@/components/Select";
import { sparks } from "@/lib/sparks";
import { SortTh, useClientSort } from "./TableKit";

/* Coin prices editor (what each AI action costs, coin packs, free coins, validity) with real AI cost vs. income per
   action, announcements, and the admin audit log. */

const NUM = "focus-ring h-9 w-full rounded-lg border border-border bg-background px-2 text-sm tabular-nums";

type Edits = {
  rates: Record<string, number>;
  packs: Record<string, { price_inr?: number; coins?: number }>;
  signup_coins?: number;
  signup_days?: number;
  purchase_days?: number;
  daily_enabled?: number;
  daily_coins?: number;
  daily_days?: number;
  streak_days?: number;
  streak_bonus?: number;
  custom_enabled?: number;
  custom_min_inr?: number;
  custom_max_coins?: number;
  referral_enabled?: number;
  referral_coins?: number;
  referral_max_month?: number;
};
const DAILY_KEYS = [
  "daily_enabled",
  "daily_coins",
  "daily_days",
  "streak_days",
  "streak_bonus",
  "custom_enabled",
  "custom_min_inr",
  "custom_max_coins",
  "referral_enabled",
  "referral_coins",
  "referral_max_month",
] as const;
const EMPTY: Edits = { rates: {}, packs: {} };

function NumField({ label, value, def, onChange }: { label: string; value: number; def: number; onChange: (v: number) => void }) {
  const changed = value !== def;
  // While typing, the box holds its own text so it can be empty; it isn't forced back to "0".
  // Leading zeros are dropped ("0999" → "999"). On blur it shows the saved number again.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="block text-xs">
      <span className="mb-1 block text-muted">{label}</span>
      <input
        type="number"
        min={0}
        className={`${NUM} ${changed ? "border-[var(--green)] font-semibold" : ""}`}
        value={draft ?? String(value)}
        onChange={(e) => {
          const raw = e.target.value.replace(/^0+(?=\d)/, "");
          setDraft(raw);
          if (raw !== "") onChange(Number(raw));
        }}
        onBlur={() => setDraft(null)}
      />
      {changed && <span className="mt-0.5 block text-[11px] text-muted">default {def}</span>}
    </label>
  );
}

const inr = (v: number | null) => (v === null ? "-" : `₹${v < 1 ? v.toFixed(3) : v.toFixed(2)}`);

export function CoinsEditor() {
  const [cfg, setCfg] = useState<CoinConfig | null>(null);
  const [edits, setEdits] = useState<Edits>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const loadCoins = useCallback(() => {
    return api.admin.coins().then((d) => {
      setCfg(d);
      setError(null);
    }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    void loadCoins();
  }, [loadCoins]);
  const dirty =
    Object.keys(edits.rates).length + Object.keys(edits.packs).length > 0 ||
    edits.signup_coins !== undefined ||
    edits.signup_days !== undefined ||
    edits.purchase_days !== undefined ||
    DAILY_KEYS.some((k) => edits[k] !== undefined);
  useAdminRefresh(loadCoins, !dirty);

  async function save(patch: Edits, msg: string) {
    setSaving(true);
    setError(null);
    try {
      setCfg(await api.admin.saveCoins(patch));
      setEdits(EMPTY);
      toast(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function resetAll() {
    if (!cfg) return;
    const ok = await swalConfirm({
      title: "Reset spark settings?",
      text: "Put every spark price, pack, free sparks and validity back to the defaults?",
      confirmText: "Reset",
    });
    if (!ok) return;
    save(
      {
        rates: Object.fromEntries(cfg.rates.map((r) => [r.kind, r.default])),
        packs: Object.fromEntries(cfg.packs.map((p) => [p.code, { price_inr: p.default_price_inr, coins: p.default_coins }])),
        ...cfg.defaults,
      },
      "Back to defaults",
    );
  }

  const econ = cfg ? Object.fromEntries(cfg.economics.rows.map((r) => [r.kind, r])) : {};

  function applyCalculatorPatch(
    base: Edits,
    p: { plan: PlanTarget; price_inr?: number; coins: number },
  ): Edits {
    if (p.plan === "free") {
      return { ...base, signup_coins: p.coins };
    }
    return {
      ...base,
      packs: {
        ...base.packs,
        [p.plan]: { price_inr: p.price_inr, coins: p.coins },
      },
    };
  }

  // per-coin economics for the KPI row
  const earned = cfg?.economics.net_per_coin_inr ?? 0;
  const costPerCoin = cfg?.economics.avg_cost_per_coin_inr ?? null;
  const worstPerCoin = cfg?.economics.worst_cost_per_coin_inr ?? null;
  const marginPct = costPerCoin !== null && earned > 0 ? Math.round((100 * (earned - costPerCoin)) / earned) : null;
  const rateOf = (k: string) => (cfg ? edits.rates[k] ?? cfg.rates.find((r) => r.kind === k)?.coins : undefined);
  const fullApp = rateOf("kit") ?? (["score", "resume", "cover_letter", "email"] as const).reduce((a, k) => a + (rateOf(k) ?? 0), 0);

  return (
    <div className="space-y-[14px]">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setCalcOpen(true)} disabled={!cfg}>
            <Calculator className="h-3.5 w-3.5" /> Calculate
          </Button>
          <Button size="sm" variant="secondary" onClick={resetAll} disabled={saving}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset to defaults
          </Button>
          <Button size="sm" variant="primary" onClick={() => save(edits, "Spark prices saved")} loading={saving} disabled={!dirty}>
            <Check className="h-3.5 w-3.5" /> Save changes
          </Button>
        </div>
      </div>
      <ErrorBox message={error} />
      {!cfg ? (
        <Skeleton className="h-64 !rounded-[22px]" />
      ) : (
        <div className="space-y-[14px]">
          <div className="grid grid-cols-2 gap-[14px] xl:grid-cols-4">
            <CoinKpi label="Earned per spark" value={`₹${earned.toFixed(2)}`} sub="after GST and fees" />
            <CoinKpi
              label="AI cost per spark"
              value={costPerCoin === null ? "—" : `₹${costPerCoin.toFixed(2)}`}
              // worst_cost_per_coin_inr is the costliest kind of AI action per spark (not a day); it's only a warning
              // when that action costs more than a spark earns
              sub={worstPerCoin !== null ? `costliest action ₹${worstPerCoin.toFixed(2)}/spark` : `last ${cfg.economics.days} days`}
              warn={worstPerCoin !== null && worstPerCoin > earned}
            />
            <CoinKpi
              label="Margin per spark"
              value={marginPct === null ? "—" : `${marginPct}%`}
              sub={marginPct === null ? "no AI use yet" : marginPct >= 40 ? "healthy" : marginPct >= 25 ? "thin" : "too low"}
              dark
            />
            <CoinKpi label="Full application" value={sparks(fullApp)} sub={rateOf("kit") !== undefined ? "application kit" : "score + resume + letter + email"} />
          </div>

          <section className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="min-w-0">
                <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">What each action costs</h2>
                <span className="block text-[13px] text-[var(--grey)]">
                  {(() => {
                    const low = cfg.rates.filter((r) => {
                      const cost = econ[r.kind]?.avg_cost_inr ?? null;
                      const income = (edits.rates[r.kind] ?? r.coins) * cfg.economics.net_per_coin_inr;
                      return cost !== null && income > 0 && (100 * (income - cost)) / income < 30;
                    }).length;
                    return low
                      ? `${low} action${low === 1 ? "" : "s"} under 30% margin: open to fix`
                      : `${cfg.rates.length} actions · sparks, real AI cost and margin`;
                  })()}
                </span>
              </span>
              <span className="text-[13px] text-[var(--grey)]">Last {cfg.economics.days} days</span>
            </div>
            <p className="mt-2 text-xs text-muted">
              Real cost is the average of the last {cfg.economics.days} days of AI calls (at ₹{cfg.economics.usd_to_inr}/$)
              {cfg.economics.bill_factor
                ? `, adjusted ×${cfg.economics.bill_factor.toFixed(2)} to match Claude's real bill.`
                : "."}
              Income is what the sparks bring after GST and Razorpay: ₹{cfg.economics.net_per_coin_inr.toFixed(3)} a spark on
              the Popular pack.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="rtable w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1.5 font-medium">Action</th>
                    <th className="w-28 py-1.5 font-medium">Sparks</th>
                    <th className="py-1.5 text-right font-medium">Uses</th>
                    <th className="py-1.5 text-right font-medium">Real AI cost</th>
                    <th className="py-1.5 text-right font-medium">Income</th>
                    <th className="py-1.5 text-right font-medium">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {cfg.rates.map((r) => {
                    const v = edits.rates[r.kind] ?? r.coins;
                    const e = econ[r.kind];
                    const income = v * cfg.economics.net_per_coin_inr;
                    const cost = e?.avg_cost_inr ?? null;
                    const margin = cost !== null && income > 0 ? Math.round((100 * (income - cost)) / income) : null;
                    return (
                      <tr key={r.kind} className="border-t border-border">
                        <td className="rt-main py-1.5 pr-3 font-medium">{r.label}</td>
                        <td data-label="Sparks" className="py-1.5 pr-3 [&_label]:w-24">
                          <NumField label="" value={v} def={r.default} onChange={(n) => setEdits((x) => ({ ...x, rates: { ...x.rates, [r.kind]: n } }))} />
                        </td>
                        <td data-label="Uses" className="py-1.5 text-right tabular-nums">{e?.uses ?? 0}</td>
                        <td data-label="Real AI cost" className="py-1.5 text-right tabular-nums">{inr(cost)}</td>
                        <td data-label="Income" className="py-1.5 text-right tabular-nums">{inr(income)}</td>
                        <td data-label="Margin" className="py-1.5 text-right tabular-nums">
                          {margin === null ? (
                            "-"
                          ) : (
                            <span
                              className={`rounded-full px-[9px] py-[3px] text-[12px] font-bold ${
                                margin < 30 ? "bg-danger-soft text-danger underline" : "bg-success-soft text-success"
                              }`}
                            >
                              {margin}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-xs text-muted">
              A margin under 30% is underlined: raise that action&apos;s sparks, or switch its AI model to Haiku under AI settings.
            </p>
          </section>

          <div>
            <div className="grid gap-[14px] sm:grid-cols-2 xl:grid-cols-4">
              {cfg.packs.map((p) => {
                const e = edits.packs[p.code] ?? {};
                const price = e.price_inr ?? p.price_inr;
                const coins = e.coins ?? p.coins;
                const set = (field: "price_inr" | "coins", n: number) =>
                  setEdits((x) => ({ ...x, packs: { ...x.packs, [p.code]: { ...x.packs[p.code], [field]: n } } }));
                return (
                  <div key={p.code} className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">{p.name}</h2>
                      {p.code === "c199" && (
                        <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--gdark)]">
                          Most bought
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <NumField label="Price ₹" value={price} def={p.default_price_inr} onChange={(n) => set("price_inr", n)} />
                      <NumField label="Sparks" value={coins} def={p.default_coins} onChange={(n) => set("coins", n)} />
                    </div>
                    <p className="mt-3 text-[12px] text-[var(--grey)] tabular-nums">₹{coins ? (price / coins).toFixed(2) : "-"} per spark</p>
                  </div>
                );
              })}

              {/* Mint Free coins card matching 38_Admin_Coins */}
              <div className="rounded-[22px] bg-[var(--mint)] p-5 dark:bg-accent-soft/60">
                <h2 className="mb-3 text-[16px] font-semibold text-[var(--deep)] min-[1440px]:text-[17px] dark:text-[var(--ink)]">Free sparks</h2>
                <div className="space-y-2.5">
                  <NumField
                    label="On sign-up"
                    value={edits.signup_coins ?? cfg.signup_coins}
                    def={cfg.defaults.signup_coins}
                    onChange={(n) => setEdits((x) => ({ ...x, signup_coins: n }))}
                  />
                  <NumField
                    label="Free sparks last (days, 0 = never)"
                    value={edits.signup_days ?? cfg.signup_days}
                    def={cfg.defaults.signup_days}
                    onChange={(n) => setEdits((x) => ({ ...x, signup_days: n }))}
                  />
                  <NumField
                    label="Bought sparks last (days, 0 = never)"
                    value={edits.purchase_days ?? cfg.purchase_days}
                    def={cfg.defaults.purchase_days}
                    onChange={(n) => setEdits((x) => ({ ...x, purchase_days: n }))}
                  />
                </div>
              </div>
            </div>
            <p className="mt-3 text-xs text-[var(--grey)]">
              Free sparks are given once, after the email is confirmed (problem-report bonus sparks use the free sparks&apos;
              validity; sparks you give in Users never expire). Each batch keeps its own expiry, like a data pack: buying
              more doesn&apos;t change it. 0 days = never expire.
            </p>

            {/* Custom amount: users type how many sparks they want; priced at the packs' rates by the server. */}
            <div className="mt-5 rounded-[22px] border border-[var(--line)] p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">Custom amount of sparks</h2>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={Boolean(edits.custom_enabled ?? cfg.custom_enabled)}
                    onChange={(e) => setEdits((x) => ({ ...x, custom_enabled: e.target.checked ? 1 : 0 }))}
                  />
                  On
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <NumField
                  label="Smallest payment (₹)"
                  value={edits.custom_min_inr ?? cfg.custom_min_inr}
                  def={cfg.defaults.custom_min_inr}
                  onChange={(n) => setEdits((x) => ({ ...x, custom_min_inr: n }))}
                />
                <NumField
                  label="Most sparks in one buy"
                  value={edits.custom_max_coins ?? cfg.custom_max_coins}
                  def={cfg.defaults.custom_max_coins}
                  onChange={(n) => setEdits((x) => ({ ...x, custom_max_coins: n }))}
                />
              </div>
              <p className="mt-3 text-xs text-[var(--grey)]">
                Users type how many sparks they want. The price uses the rate of the biggest pack that number reaches
                (below the smallest pack, its rate), rounded up to whole rupees, so a custom amount never costs less per
                spark than a pack. When a pack gives as many sparks for no more money, users are pointed to the pack.
                Razorpay keeps about 2.4% of every payment, so very small payments earn little.
              </p>
            </div>

            {/* Invite a friend (agent/referral.py): both get sparks once the friend's account is verified. */}
            <div className="mt-5 rounded-[22px] border border-[var(--line)] p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">Invite a friend</h2>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={Boolean(edits.referral_enabled ?? cfg.referral_enabled)}
                    onChange={(e) => setEdits((x) => ({ ...x, referral_enabled: e.target.checked ? 1 : 0 }))}
                  />
                  On
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <NumField
                  label="Sparks for each of them"
                  value={edits.referral_coins ?? cfg.referral_coins}
                  def={cfg.defaults.referral_coins}
                  onChange={(n) => setEdits((x) => ({ ...x, referral_coins: n }))}
                />
                <NumField
                  label="Most bonuses per user a month (0 = no limit)"
                  value={edits.referral_max_month ?? cfg.referral_max_month}
                  def={cfg.defaults.referral_max_month}
                  onChange={(n) => setEdits((x) => ({ ...x, referral_max_month: n }))}
                />
              </div>
              <p className="mt-3 text-xs text-[var(--grey)]">
                Every user gets an invite link (Account page and the extension&apos;s Me tab). When a friend signs up
                through it and verifies their mobile number (or email, when phone checks are off), both get these
                sparks once, valid as long as the free sign-up sparks. Past the monthly limit the friend still gets
                theirs; the inviter gets none for that friend.
              </p>
            </div>

            {/* Daily coins: claimed Monday to Friday (India time), never at weekends; a bonus after a streak. */}
            <div className="mt-5 rounded-[22px] border border-[var(--line)] p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">Daily sparks (Mon–Fri)</h2>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={Boolean(edits.daily_enabled ?? cfg.daily_enabled)}
                    onChange={(e) => setEdits((x) => ({ ...x, daily_enabled: e.target.checked ? 1 : 0 }))}
                  />
                  On
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <NumField
                  label="Sparks per weekday"
                  value={edits.daily_coins ?? cfg.daily_coins}
                  def={cfg.defaults.daily_coins}
                  onChange={(n) => setEdits((x) => ({ ...x, daily_coins: n }))}
                />
                <NumField
                  label="Valid for (days, 0 = never)"
                  value={edits.daily_days ?? cfg.daily_days}
                  def={cfg.defaults.daily_days}
                  onChange={(n) => setEdits((x) => ({ ...x, daily_days: n }))}
                />
                <NumField
                  label="Streak length (weekdays)"
                  value={edits.streak_days ?? cfg.streak_days}
                  def={cfg.defaults.streak_days}
                  onChange={(n) => setEdits((x) => ({ ...x, streak_days: n }))}
                />
                <NumField
                  label="Streak bonus sparks (0 = none)"
                  value={edits.streak_bonus ?? cfg.streak_bonus}
                  def={cfg.defaults.streak_bonus}
                  onChange={(n) => setEdits((x) => ({ ...x, streak_bonus: n }))}
                />
              </div>
              <p className="mt-3 text-xs text-[var(--grey)]">
                Users press &quot;Collect&quot; once a day, Monday to Friday (India time); nothing at weekends, and a
                weekend doesn&apos;t break a streak. Missing a weekday starts the streak again. Every spark is real AI
                cost: keep this small, and keep the validity short so daily sparks can&apos;t be saved up.
              </p>
            </div>
          </div>

          <CoinCalculatorModal
            open={calcOpen}
            onClose={() => setCalcOpen(false)}
            packs={cfg.packs.map((p) => {
              const e = edits.packs[p.code] ?? {};
              return {
                code: p.code,
                name: p.name,
                price_inr: e.price_inr ?? p.price_inr,
                coins: e.coins ?? p.coins,
              };
            })}
            signupCoins={edits.signup_coins ?? cfg.signup_coins}
            rates={cfg.rates.map((r) => ({ kind: r.kind, coins: edits.rates[r.kind] ?? r.coins }))}
            economics={cfg.economics}
            saving={saving}
            onApply={(patch) => {
              setEdits((curr) => applyCalculatorPatch(curr, patch));
              toast("Applied to draft — press Save when ready");
            }}
            onApplyAndSave={async (patch) => {
              const nextEdits = applyCalculatorPatch(edits, patch);
              await save(nextEdits, "Plan pricing calculated & saved");
            }}
          />
        </div>
      )}
    </div>
  );
}

function CoinKpi({ label, value, sub, dark, warn }: { label: string; value: string; sub?: string; dark?: boolean; warn?: boolean }) {
  return (
    <div className={`rounded-[22px] p-4 sm:p-5 ${dark ? "bg-[var(--deep)] text-white" : "bg-[var(--surface)] text-[var(--ink)] shadow-[0_0_0_1px_var(--line)]"}`}>
      <span className={`text-[13px] ${dark ? "text-[var(--on-deep-muted)]" : "text-[var(--grey)]"}`}>{label}</span>
      <p className="mt-2.5 text-[28px] font-light leading-none tracking-[-0.035em] whitespace-nowrap tabular-nums sm:text-[34px] min-[1440px]:text-[40px]">{value}</p>
      {sub && (
        <span
          className={`mt-2.5 inline-block rounded-full px-2 py-0.5 text-[12px] font-bold ${
            dark
              ? "bg-[var(--on-deep-line)] text-[var(--on-deep-accent)]"
              : warn
                ? "bg-warning-soft text-warning"
                : "bg-[var(--surface-2)] text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--grey)]"
          }`}
        >
          {sub}
        </span>
      )}
    </div>
  );
}

export function AnnouncementCard() {
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [subject, setSubject] = useState("");
  const [days, setDays] = useState(7);
  const [audience, setAudience] = useState<"all" | "free" | "paid">("all");
  const [banner, setBanner] = useState(true);
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<AuditRow[] | null>(null);
  const [live, setLive] = useState<Announcement | null | undefined>(undefined); // the banner users see now
  const toast = useToast();
  const loadLive = useCallback(() => {
    api.announcement().then((r) => setLive(r.announcement), () => setLive(undefined));
  }, []);
  useEffect(loadLive, [loadLive]);

  const loadRecent = useCallback(() => {
    api.admin
      .audit(200)
      .then((rows) => setRecent(rows.filter((r) => r.action === "announce" || r.action === "announce_removed").slice(0, 8)))
      .catch(() => setRecent([]));
  }, []);
  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  async function send() {
    if (email) {
      const ok = await swalConfirm({
        title: "Send announcement email?",
        text: `Email this to every ${audience === "all" ? "" : audience === "paid" ? "paying " : "non-paying "}user who has emails on?`,
        confirmText: "Send",
      });
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.admin.announce({ text, link, subject, days, audience, banner, email });
      toast(
        [r.banner && "Banner is live", email && `${r.emails} emails ${r.email_configured ? "sending" : "not sent (Brevo not set up)"}`]
          .filter(Boolean)
          .join(" · "),
      );
      setText("");
      setSubject("");
      loadRecent();
      loadLive();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    try {
      await api.admin.clearAnnouncement();
      toast("Banner removed", "info");
      loadRecent();
      loadLive();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't remove the banner", "error");
    }
  }

  const INPUT = "focus-ring h-10 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]";
  const AUD: Record<string, string> = { all: "Everyone", free: "Never bought sparks", paid: "Bought sparks" };
  return (
    <div className="grid items-start gap-[14px] xl:grid-cols-2">
    <section className="rounded-[22px] bg-[var(--mint)] p-5 dark:bg-accent-soft/60">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">New announcement</h2>
      </div>
      <p className="mt-1 mb-4 text-[13px] text-[var(--deep-hover)] dark:text-[var(--grey)]">
        A banner at the top of the app, an email, or both. Emails go only to confirmed users who keep emails on.
      </p>
      <ErrorBox message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-[14px] font-semibold text-[var(--deep)] dark:text-[var(--ink)]">Message <span className="text-xs font-normal text-muted">{text.length}/300</span></span>
          <textarea className={`${INPUT} h-20 py-2`} maxLength={300} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Launch offer: Max Sprint for ₹449 until Sunday." />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-[var(--deep)] dark:text-[var(--ink)]">Link <span className="text-xs font-normal text-muted">optional</span></span>
          <input className={INPUT} value={link} onChange={(e) => setLink(e.target.value)} placeholder="/account#coins" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-[var(--deep)] dark:text-[var(--ink)]">Target users</span>
          <Select className={INPUT} value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
            <option value="all">Everyone</option>
            <option value="free">Never bought sparks</option>
            <option value="paid">Bought sparks</option>
          </Select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={banner} onChange={(e) => setBanner(e.target.checked)} /> Show a banner for
          <input type="number" min={1} max={60} className="focus-ring h-8 w-16 rounded-lg border border-border bg-background px-2" value={days}
            onChange={(e) => setDays(Number(e.target.value))} /> days
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Also send an email
        </label>
        {email && (
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-[14px] font-semibold text-[var(--deep)] dark:text-[var(--ink)]">Email subject</span>
            <input className={INPUT} maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="A week of Max Sprint for ₹449" />
          </label>
        )}
      </div>
      <Button className="mt-4 w-full justify-center" variant="primary" onClick={send} loading={busy} disabled={text.trim().length < 3 || (!banner && !email)}>
        <Megaphone className="h-4 w-4" /> Send now
      </Button>
    </section>

    <section className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">Recent announcements</h2>
        {live && (
          <Button size="sm" variant="ghost" onClick={clear}>
            <Trash2 className="h-3.5 w-3.5" /> Remove live banner
          </Button>
        )}
      </div>
      <p className="mt-1 text-[13px] text-[var(--grey)]">
        {live === undefined
          ? ""
          : live
            ? <>Live now: “{live.text}”{live.until && <> · until {new Date(live.until).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</>}</>
            : "No banner is live right now."}
      </p>
      {!recent ? (
        <Skeleton className="mt-3 h-24 !rounded-xl" />
      ) : recent.length === 0 ? (
        <p className="mt-3 text-[13px] text-[var(--grey)]">Nothing sent yet.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {recent.map((r) => {
            const when = new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
            if (r.action === "announce_removed")
              return (
                <p key={r.id} className="px-1 text-[13px] text-[var(--grey)]">
                  Banner removed · {when}
                </p>
              );
            // detail: "<audience> banner=<bool> email=<n>: <text>"
            const m = /^(\w+) banner=(\w+) email=(\d+): ([\s\S]*)$/.exec(r.detail ?? "");
            const msg = m ? m[4] : r.detail ?? "";
            const parts = m
              ? [AUD[m[1]] ?? m[1], m[2] === "True" || m[2] === "true" ? "banner" : null, Number(m[3]) ? `${m[3]} emails` : null]
              : [];
            return (
              <div key={r.id} className="rounded-[12px] border border-[var(--line)] p-3">
                <b className="mb-1 block line-clamp-2 text-[14px] font-semibold">{msg || "Announcement"}</b>
                <p className="text-[13px] text-[var(--grey)]">{[...parts.filter(Boolean), when].join(" · ")}</p>
              </div>
            );
          })}
        </div>
      )}
    </section>
    </div>
  );
}

const AUDIT_GROUPS = [
  { id: "all", label: "All" },
  { id: "coins", label: "Sparks & Refunds" },
  { id: "users", label: "Users" },
  { id: "settings", label: "Settings & Keys" },
  { id: "jobs", label: "Jobs & Catalog" },
  { id: "cms", label: "CMS / Blog / SEO" },
  { id: "other", label: "Other" },
] as const;

function auditGroup(action: string): string {
  const a = action.toLowerCase();
  if (a.includes("coin") || a.includes("refund")) return "coins";
  if (a.includes("user") || a.includes("verify") || a.includes("reset") || a.includes("disable") || a === "enable" ||
      a === "role" || a.includes("phone")) return "users";
  if (a.includes("setting") || a.includes("key") || a.includes("announce") || a.includes("expense") || a.includes("email")) return "settings";
  if (a.includes("job") || a.includes("catalog") || a.includes("error")) return "jobs";
  if (a.includes("cms") || a.includes("blog") || a.includes("seo") || a.includes("nav") || a.includes("redirect") || a.includes("media")) return "cms";
  return "other";
}

export function AuditCard() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string>("all");

  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(() => {
    return api.admin
      .audit(200)
      .then((r) => {
        setRows(r);
        setLastRefreshedAt(new Date());
        setLoadError(null);
      })
      .catch((e) => (setLoadError(e instanceof Error ? e.message : "Couldn't load the audit log"), setRows([])));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const needle = q.trim().toLowerCase();
    return rows.filter((a) => {
      if (group !== "all" && auditGroup(a.action) !== group) return false;
      if (
        needle &&
        !`${a.admin_email ?? ""} ${a.target_email ?? ""} ${a.action} ${a.detail ?? ""}`
          .toLowerCase()
          .includes(needle)
      )
        return false;
      return true;
    });
  }, [rows, q, group]);
  const audit = useClientSort(
    filtered,
    {
      when: (a) => Date.parse(a.created_at),
      admin: (a) => a.admin_email?.toLowerCase(),
      action: (a) => a.action,
      user: (a) => a.target_email?.toLowerCase(),
    },
    "when",
  );

  const exportCsv = () =>
    downloadCsv(
      "applyalter-audit-log.csv",
      ["When", "Admin", "Action", "User", "Details"],
      audit.sorted.map((a) => [a.created_at, a.admin_email ?? "", a.action, a.target_email ?? "", a.detail ?? ""]),
    );

  return (
    <div className="space-y-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-[var(--grey)]">Every admin action: sparks, prices, users, settings and keys (never the key itself).</p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[260px]">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search activity"
              aria-label="Search audit log"
              className="focus-ring h-10 w-full rounded-[12px] bg-[var(--surface-2)] pr-8 pl-9 text-[14px] placeholder:text-[var(--muted)] dark:bg-[var(--surface-2)]"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label="Clear audit search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--foreground)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            aria-label="Filter by kind"
            className={`focus-ring h-10 rounded-[12px] border-[1.5px] px-3 text-[14px] font-semibold ${
              group !== "all" ? "border-[var(--green)] bg-[var(--mint)]" : "border-[var(--line)] bg-[var(--surface)]"
            }`}
          >
            {AUDIT_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.id === "all" ? "All activity" : g.label}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!audit.sorted.length}>
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <AdminRefreshButton
            onRefresh={load}
            lastRefreshedAt={lastRefreshedAt}
            ariaLabel="Refresh audit log"
          />
        </div>
      </div>

      <section className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">Activity log</h2>
          {rows && (
            <span className="text-[13px] text-[var(--grey)] tabular-nums">
              Latest {rows.length} · showing {filtered.length}
            </span>
          )}
        </div>
        {!rows ? (
          <Skeleton className="mt-3 h-32 !rounded-xl" />
        ) : filtered.length === 0 ? (
          loadError ? (
            <div className="mt-3"><ErrorBox message={loadError} /></div>
          ) : (
            <p className="mt-3 text-sm text-muted">{rows.length === 0 ? "Nothing yet." : "No matching activity."}</p>
          )
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="rtable w-full min-w-[640px] text-[14px]">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[13px] text-[var(--grey)]">
                  <SortTh label="Event" col="action" firstAsc sort={audit.sort} onSort={audit.setSort} className="px-3 py-2.5 font-semibold" />
                  <th className="px-3 py-2.5 font-semibold">Details</th>
                  <SortTh label="When" col="when" sort={audit.sort} onSort={audit.setSort} className="px-3 py-2.5 font-semibold" />
                  <SortTh label="Who" col="admin" firstAsc sort={audit.sort} onSort={audit.setSort} className="px-3 py-2.5 font-semibold" />
                </tr>
              </thead>
              <tbody>
                {audit.sorted.map((a) => (
                  <tr key={a.id} className="border-b border-[var(--line)] align-top last:border-0">
                    <td data-label="Event" className="rt-main px-3 py-3.5 whitespace-nowrap text-[var(--grey)] first-letter:uppercase">
                      {a.action.replaceAll("_", " ")}
                    </td>
                    <td data-label="Details" className="px-3 py-3.5 break-words">
                      {a.target_email && <b className="font-semibold"><Url text={a.target_email} /></b>}
                      {a.target_email && a.detail ? " · " : ""}
                      {a.detail}
                      {!a.target_email && !a.detail && <span className="text-[var(--grey)]">—</span>}
                    </td>
                    <td data-label="When" className="px-3 py-3.5 whitespace-nowrap text-[13px] text-[var(--grey)]" title={new Date(a.created_at).toLocaleString()}>
                      {ago(a.created_at)}
                    </td>
                    <td data-label="Who" className="px-3 py-3.5 text-[13px] text-[var(--grey)]"><Url text={a.admin_email} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** "2 min ago", "3 hours ago", "Yesterday", or a date. */
function ago(iso: string) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const min = Math.round(ms / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
