"use client";

import { Calculator, Check, ChevronDown, Coins, History, Megaphone, RefreshCw, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AuditRow, CoinConfig } from "@/lib/types";
import { CoinCalculatorModal, type PlanTarget } from "./CoinCalculatorModal";

/* Coin prices editor (what each AI action costs, coin packs, free coins, validity) with real AI cost vs. income per
   action, announcements, and the admin audit log. */

const NUM = "focus-ring h-9 w-full rounded-lg border border-border bg-background px-2 text-sm tabular-nums";

type Edits = {
  rates: Record<string, number>;
  packs: Record<string, { price_inr?: number; coins?: number }>;
  signup_coins?: number;
  signup_days?: number;
  purchase_days?: number;
};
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
        className={`${NUM} ${changed ? "border-foreground font-semibold" : ""}`}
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
  useEffect(() => {
    api.admin.coins().then(setCfg).catch((e) => setError(e.message));
  }, []);
  const dirty =
    Object.keys(edits.rates).length + Object.keys(edits.packs).length > 0 ||
    edits.signup_coins !== undefined ||
    edits.signup_days !== undefined ||
    edits.purchase_days !== undefined;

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
      title: "Reset coin settings?",
      text: "Put every coin price, pack, free coins and validity back to the defaults?",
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

  return (
    <Card>
      <SectionTitle
        icon={<Coins className="h-4 w-4" />}
        aside={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setCalcOpen(true)} disabled={!cfg}>
              <Calculator className="h-3.5 w-3.5" /> Calculate
            </Button>
            <Button size="sm" variant="ghost" onClick={resetAll} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5" /> Defaults
            </Button>
            <Button size="sm" variant="primary" onClick={() => save(edits, "Coin prices saved")} loading={saving} disabled={!dirty}>
              <Check className="h-3.5 w-3.5" /> Save
            </Button>
          </div>
        }
      >
        Coins &amp; prices
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Changes apply to everyone at once: new action prices from the next action, new pack prices from the next order
        (an order already started keeps its coins). A new validity applies to coins given from then on; coins already
        given keep their expiry. The website, Account page and
        legal pages all show these values.
      </p>
      <ErrorBox message={error} />
      {!cfg ? (
        <Skeleton className="h-64 !rounded-xl" />
      ) : (
        <div className="space-y-6">
          {/* folded: open when you need to change a price; a thin margin still shows on the closed row */}
          <details className="group rounded-xl border border-border px-4 py-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block text-sm font-semibold">What each AI action costs</span>
                <span className="block text-xs text-muted">
                  {(() => {
                    const low = cfg.rates.filter((r) => {
                      const cost = econ[r.kind]?.avg_cost_inr ?? null;
                      const income = (edits.rates[r.kind] ?? r.coins) * cfg.economics.net_per_coin_inr;
                      return cost !== null && income > 0 && (100 * (income - cost)) / income < 30;
                    }).length;
                    return low
                      ? `${low} action${low === 1 ? "" : "s"} under 30% margin: open to fix`
                      : `${cfg.rates.length} actions · coins, real AI cost and margin`;
                  })()}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-3 text-xs text-muted">
              Real cost is the average of the last {cfg.economics.days} days of AI calls (at ₹{cfg.economics.usd_to_inr}/$).
              Income is what the coins bring after GST and Razorpay: ₹{cfg.economics.net_per_coin_inr.toFixed(3)} a coin on
              the Popular pack.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="rtable w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1.5 font-medium">Action</th>
                    <th className="w-28 py-1.5 font-medium">Coins</th>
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
                        <td data-label="Coins" className="py-1.5 pr-3 [&_label]:w-24">
                          <NumField label="" value={v} def={r.default} onChange={(n) => setEdits((x) => ({ ...x, rates: { ...x.rates, [r.kind]: n } }))} />
                        </td>
                        <td data-label="Uses" className="py-1.5 text-right tabular-nums">{e?.uses ?? 0}</td>
                        <td data-label="Real AI cost" className="py-1.5 text-right tabular-nums">{inr(cost)}</td>
                        <td data-label="Income" className="py-1.5 text-right tabular-nums">{inr(income)}</td>
                        <td data-label="Margin" className={`py-1.5 text-right font-semibold tabular-nums ${margin !== null && margin < 30 ? "underline" : ""}`}>
                          {margin === null ? "-" : `${margin}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-xs text-muted">
              A margin under 30% is underlined: raise that action&apos;s coins, or switch its AI model to Haiku under AI settings.
            </p>
          </details>

          <div>
            <h3 className="text-sm font-semibold">Coin packs</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {cfg.packs.map((p) => {
                const e = edits.packs[p.code] ?? {};
                const price = e.price_inr ?? p.price_inr;
                const coins = e.coins ?? p.coins;
                const set = (field: "price_inr" | "coins", n: number) =>
                  setEdits((x) => ({ ...x, packs: { ...x.packs, [p.code]: { ...x.packs[p.code], [field]: n } } }));
                return (
                  <div key={p.code} className="rounded-xl border border-border p-4">
                    <p className="mb-3 text-sm font-semibold">{p.name}</p>
                    <div className="grid grid-cols-2 gap-3">
                      <NumField label="Price ₹" value={price} def={p.default_price_inr} onChange={(n) => set("price_inr", n)} />
                      <NumField label="Coins" value={coins} def={p.default_coins} onChange={(n) => set("coins", n)} />
                    </div>
                    <p className="mt-2 text-[11px] text-muted">₹{coins ? (price / coins).toFixed(3) : "-"} a coin</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold">Free coins and validity</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3 sm:items-end">
              <NumField
                label="Free coins at signup"
                value={edits.signup_coins ?? cfg.signup_coins}
                def={cfg.defaults.signup_coins}
                onChange={(n) => setEdits((x) => ({ ...x, signup_coins: n }))}
              />
              <NumField
                label="Free coins valid (days, 0 = never)"
                value={edits.signup_days ?? cfg.signup_days}
                def={cfg.defaults.signup_days}
                onChange={(n) => setEdits((x) => ({ ...x, signup_days: n }))}
              />
              <NumField
                label="Bought coins valid (days, 0 = never)"
                value={edits.purchase_days ?? cfg.purchase_days}
                def={cfg.defaults.purchase_days}
                onChange={(n) => setEdits((x) => ({ ...x, purchase_days: n }))}
              />
            </div>
            <p className="mt-1.5 text-xs text-muted">
              Free coins are given once, after the email is confirmed (problem-report bonus coins use the free coins&apos;
              validity; coins you give in Users never expire). Each batch keeps its own expiry, like a data pack: buying
              more doesn&apos;t change it. 0 days = never expire.
            </p>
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
    </Card>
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
  const toast = useToast();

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
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    await api.admin.clearAnnouncement();
    toast("Banner removed", "info");
  }

  const INPUT = "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm";
  return (
    <Card>
      <SectionTitle
        icon={<Megaphone className="h-4 w-4" />}
        aside={
          <Button size="sm" variant="ghost" onClick={clear}>
            <Trash2 className="h-3.5 w-3.5" /> Remove banner
          </Button>
        }
      >
        Announcement
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        A banner at the top of the app, an email, or both. Emails go only to confirmed users who keep emails on.
      </p>
      <ErrorBox message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-sm font-medium">Message <span className="text-xs font-normal text-muted">{text.length}/300</span></span>
          <textarea className={`${INPUT} h-20 py-2`} maxLength={300} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Launch offer: Max Sprint for ₹449 until Sunday." />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Link <span className="text-xs font-normal text-muted">optional</span></span>
          <input className={INPUT} value={link} onChange={(e) => setLink(e.target.value)} placeholder="/account#coins" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Who</span>
          <select className={INPUT} value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
            <option value="all">Everyone</option>
            <option value="free">Never bought coins</option>
            <option value="paid">Bought coins</option>
          </select>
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
            <span className="mb-1.5 block text-sm font-medium">Email subject</span>
            <input className={INPUT} maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="A week of Max Sprint for ₹449" />
          </label>
        )}
      </div>
      <div className="mt-4">
        <Button variant="primary" onClick={send} loading={busy} disabled={text.trim().length < 3 || (!banner && !email)}>
          <Megaphone className="h-4 w-4" /> Publish
        </Button>
      </div>
    </Card>
  );
}

const AUDIT_GROUPS = [
  { id: "all", label: "All" },
  { id: "coins", label: "Coins & Refunds" },
  { id: "users", label: "Users" },
  { id: "settings", label: "Settings & Keys" },
  { id: "jobs", label: "Jobs & Catalog" },
  { id: "cms", label: "CMS / Blog / SEO" },
] as const;

function auditGroup(action: string): string {
  const a = action.toLowerCase();
  if (a.includes("coin") || a.includes("refund")) return "coins";
  if (a.includes("user") || a.includes("verify") || a.includes("reset") || a.includes("disable")) return "users";
  if (a.includes("setting") || a.includes("key") || a.includes("announce")) return "settings";
  if (a.includes("job") || a.includes("catalog") || a.includes("error")) return "jobs";
  if (a.includes("cms") || a.includes("blog") || a.includes("seo") || a.includes("nav") || a.includes("redirect") || a.includes("media")) return "cms";
  return "other";
}

export function AuditCard() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string>("all");

  const load = useCallback(() => {
    api.admin.audit(200).then(setRows).catch(() => setRows([]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  return (
    <Card>
      <SectionTitle
        icon={<History className="h-4 w-4" />}
        aside={
          <div className="flex items-center gap-2">
            {rows && <span className="text-xs text-muted tabular-nums">{filtered.length}/{rows.length}</span>}
            <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh audit log">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        }
      >
        Audit log
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">Every admin action: coins given, prices changed, users disabled, settings and keys changed (never the key itself).</p>

      {rows && rows.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search admin, target user, action, or details…"
              aria-label="Search audit log"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-8 pl-9 text-sm"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label="Clear audit search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {AUDIT_GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGroup(g.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${group === g.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!rows ? (
        <Skeleton className="h-32 !rounded-xl" />
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted">{rows.length === 0 ? "Nothing yet." : "No matching audit entries."}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="rtable w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted uppercase">
                <th className="py-2 pr-3 font-medium">When</th>
                <th className="py-2 pr-3 font-medium">Admin</th>
                <th className="py-2 pr-3 font-medium">Action</th>
                <th className="py-2 pr-3 font-medium">User</th>
                <th className="py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => (
                <tr key={a.id} className="border-b border-border last:border-0 align-top">
                  <td data-label="When" className="py-2 pr-3 text-xs whitespace-nowrap text-muted">{new Date(a.created_at).toLocaleString()}</td>
                  <td data-label="Admin" className="py-2 pr-3 text-xs break-all">{a.admin_email}</td>
                  <td data-label="Action" className="py-2 pr-3 font-medium">{a.action.replaceAll("_", " ")}</td>
                  <td data-label="User" className="py-2 pr-3 text-xs break-all">{a.target_email ?? "—"}</td>
                  <td data-label="Details" className="py-2 text-xs break-all text-muted">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
