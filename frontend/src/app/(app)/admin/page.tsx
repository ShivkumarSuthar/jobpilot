"use client";

import {
  Activity,
  AlarmClock,
  AlertTriangle,
  Ban,
  Bug,
  Briefcase,
  Check,
  Coins,
  Database,
  Flag,
  KeyRound,
  Mail,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AddJob } from "@/components/AddJob";
import { KeyRow } from "@/components/ApiKeysCard";
import { useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, PageHeader, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type {
  AdminOverview,
  AdminPayments,
  AdminUser,
  AppErrorRow,
  JobReportRow,
  PlatformKeyName,
  PlatformKeyStatus,
  PlatformSettings,
  PostedJob,
  SourceHealth,
  SourceQuota,
} from "@/lib/types";

const USD_TO_INR = 85;

const CLAUDE_MODELS = [
  { id: "claude-haiku-5-5", label: "Haiku 5.5 — cheapest ($0.10 / $0.50 per 1M)" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5 — balanced ($2 / $10 per 1M)" },
  { id: "claude-opus-5-5", label: "Opus 5.5 — best ($4 / $20 per 1M)" },
];

// Rupees are a rough figure at a fixed rate, so they are always shown with "≈".
const money = (usd: number) => `$${usd.toFixed(2)} (≈₹${Math.round(usd * USD_TO_INR).toLocaleString("en-IN")})`;

export default function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, u] = await Promise.all([api.admin.overview(), api.admin.users()]);
      setOverview(o);
      setUsers(u);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error && !overview) return <ErrorBox message={error} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Admin" subtitle="Platform keys, limits and users. Changes apply to everyone immediately." />
      <ErrorBox message={error} />

      {overview && overview.setup_warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" /> Fix before going live ({overview.setup_warnings.length})
          </p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-amber-900 dark:text-amber-200">
            {overview.setup_warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Users />} label="Users" value={overview?.users} sub={overview ? `${overview.active_today} active today` : ""} />
        <Stat
          icon={<Activity />}
          label="Agent runs today"
          value={overview?.runs_today}
          sub={overview ? `${overview.ai_runs_today} with AI · ${overview.kits_today} AI documents` : ""}
        />
        <Stat
          icon={<Coins />}
          label="AI cost this month"
          value={overview ? money(overview.platform_cost_month) : undefined}
          sub={overview ? `Today ${money(overview.platform_cost_today)}` : ""}
        />
        <Stat icon={<Database />} label="Jobs in shared pool" value={overview?.pooled_jobs.toLocaleString("en-IN")} sub="Fetched once, reused by all" />
      </div>

      {overview && <DailyRunCard overview={overview} onRefresh={load} />}
      <PlatformKeys />
      <PlatformSettingsCard />
      <UsersTable users={users} onChange={(u) => setUsers((list) => list?.map((x) => (x.id === u.id ? u : x)) ?? null)} />
      <PaymentsCard />
      <ErrorsCard />
      <PostedJobsCard />
      <SourcesCard />
      <ReportsCard />
    </div>
  );
}

function Stat({ icon, label, value, sub }: { icon: ReactNode; label: string; value?: string | number; sub: string }) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent [&_svg]:h-[18px] [&_svg]:w-[18px]">
          {icon}
        </span>
      </div>
      {value === undefined ? (
        <Skeleton className="mt-3 h-8 w-16" />
      ) : (
        <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      )}
      <p className="mt-1 text-xs text-muted">{sub}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ daily run + email status */
const hourLabel = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? "AM" : "PM"}`;

function DailyRunCard({ overview, onRefresh }: { overview: AdminOverview; onRefresh: () => void }) {
  const a = overview.auto_run;
  const r = a.last_report;
  const [starting, setStarting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!a.running) return;
    const t = setInterval(onRefresh, 3000);
    return () => clearInterval(t);
  }, [a.running, onRefresh]);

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
          <Button size="sm" variant="soft" onClick={runNow} loading={starting || a.running}>
            <Play className="h-3.5 w-3.5" /> {a.running ? "Running..." : "Run now"}
          </Button>
        }
      >
        Daily automatic search
      </SectionTitle>
      <div className="grid gap-4 text-sm sm:grid-cols-3">
        <div>
          <p className="text-xs text-muted uppercase">Schedule</p>
          <p className="mt-1 font-medium">{a.enabled ? `Every day at ${hourLabel(a.hour)}` : "Off"}</p>
          <p className="text-xs text-muted">Server time. Change it in Platform settings.</p>
        </div>
        <div>
          <p className="text-xs text-muted uppercase">Last run</p>
          {r ? (
            <>
              <p className="mt-1 font-medium">
                {r.users_run} users ({r.with_ai} with AI), {r.emails_sent} emails
              </p>
              <p className="text-xs text-muted">
                {r.started_at.replace("T", " ")}
                {r.errors.length > 0 && ` · ${r.errors.length} errors (see server log)`}
              </p>
            </>
          ) : (
            <p className="mt-1 font-medium">{a.last_date ? `On ${a.last_date}` : "Not yet"}</p>
          )}
        </div>
        <div>
          <p className="flex items-center gap-1.5 text-xs text-muted uppercase">
            <Mail className="h-3 w-3" /> Email
          </p>
          {overview.email_configured ? (
            <p className="mt-1 font-medium text-neutral-600 dark:text-neutral-400">Sending enabled</p>
          ) : (
            <>
              <p className="mt-1 font-medium text-neutral-600 dark:text-neutral-400">Not set up</p>
              <p className="text-xs text-muted">
                Add SMTP_* settings to backend/.env. Until then, reset and verification links are printed in the
                server log, and email verification is not enforced.
              </p>
            </>
          )}
          {overview.unverified_users > 0 && (
            <p className="mt-1 text-xs text-muted">{overview.unverified_users} users haven&apos;t confirmed their email.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ platform keys */
const KEY_ROWS: {
  title: string;
  help: string;
  link: { href: string; label: string };
  fields: { name: PlatformKeyName; placeholder: string; secret?: boolean }[];
  tag?: { label: string; tone: "good" | "neutral" };
}[] = [
  {
    title: "Claude API key",
    help: "Powers AI scoring and cover letters for every user without their own key. Set a monthly spend limit in the Anthropic Console.",
    link: { href: "https://console.anthropic.com/settings/keys", label: "Get a key" },
    fields: [{ name: "anthropic_key", placeholder: "sk-ant-...", secret: true }],
    tag: { label: "Paid", tone: "neutral" },
  },
  {
    title: "Gemini API key",
    help: "Alternative AI provider. The free tier is too small to share between many users. Gemini usage is not priced in the cost figures on this page.",
    link: { href: "https://aistudio.google.com/apikey", label: "Get a key" },
    fields: [{ name: "gemini_key", placeholder: "AIza...", secret: true }],
  },
  {
    title: "Adzuna keys",
    help: "Jobs in Indian cities. Users with their own Adzuna keys use those instead.",
    link: { href: "https://developer.adzuna.com/signup", label: "Get free keys" },
    fields: [
      { name: "adzuna_app_id", placeholder: "App ID" },
      { name: "adzuna_app_key", placeholder: "App Key", secret: true },
    ],
    tag: { label: "Free", tone: "good" },
  },
  {
    title: "Jooble key",
    help: "Job aggregator with Indian city jobs from many sites.",
    link: { href: "https://jooble.org/api/about", label: "Request a key" },
    fields: [{ name: "jooble_key", placeholder: "Jooble API key", secret: true }],
    tag: { label: "Free", tone: "good" },
  },
  {
    title: "JSearch key (Google Jobs)",
    help: "Jobs from Google for Jobs (LinkedIn, Indeed, Glassdoor and other public job sites). Each search is billed by RapidAPI; results are cached 24h and shared by all users.",
    link: { href: "https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch", label: "RapidAPI" },
    fields: [{ name: "jsearch_key", placeholder: "X-RapidAPI-Key", secret: true }],
    tag: { label: "Paid", tone: "neutral" },
  },
  {
    title: "Serper.dev key (recruiter search)",
    help: "Finds recruiters and hiring managers on a job's page from Google results (name, title, LinkedIn link). LinkedIn itself is never scraped. About $1 per 1,000 searches; results are saved per company for 14 days and shared by all users.",
    link: { href: "https://serper.dev", label: "Get a key" },
    fields: [{ name: "serper_key", placeholder: "Serper API key", secret: true }],
    tag: { label: "Paid", tone: "neutral" },
  },
  {
    title: "Razorpay keys (payments)",
    help: "To sell the Pro pass (UPI, cards, netbanking). Dashboard → Account & Settings → API Keys. Start with test keys (rzp_test_...), switch to live keys after Razorpay activates your account. Also add a webhook (Settings → Webhooks) to https://<your site>/api/billing/webhook for the order.paid event, and put its secret in backend/.env as RAZORPAY_WEBHOOK_SECRET.",
    link: { href: "https://dashboard.razorpay.com/app/website-app-settings/api-keys", label: "Get keys" },
    fields: [
      { name: "razorpay_key_id", placeholder: "rzp_live_... (Key ID)", secret: false },
      { name: "razorpay_key_secret", placeholder: "Key Secret", secret: true },
    ],
    tag: { label: "Payments", tone: "neutral" },
  },
];

function PlatformKeys() {
  const [status, setStatus] = useState<PlatformKeyStatus | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.admin.keys().then(setStatus).catch(() => {});
  }, []);

  return (
    <Card>
      <SectionTitle icon={<KeyRound className="h-4 w-4" />}>Platform API keys</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Shared by all users. You pay for what they use, within the limits below. Users who add their own AI key use
        that instead and have no limits.
      </p>
      {!status ? (
        <Skeleton className="h-40 !rounded-xl" />
      ) : (
        <div className="space-y-4">
          {KEY_ROWS.map((row) => {
            const states = row.fields.map((f) => status[f.name]);
            const state = { set: states.every((s) => s.set), preview: states[0].preview };
            const fromEnv = states.some((s) => s.source === "env");
            const blank = Object.fromEntries(row.fields.map((f) => [f.name, ""]));
            return (
              <KeyRow
                key={row.title}
                title={row.title}
                help={row.help}
                link={row.link}
                tag={row.tag}
                note={fromEnv ? "Set in the server's .env file. Saving here overrides it." : undefined}
                state={state}
                fields={row.fields}
                onSave={async (v) => {
                  setStatus(await api.admin.saveKeys(v));
                  toast(`${row.title} saved`);
                }}
                onRemove={async () => {
                  setStatus(await api.admin.saveKeys(blank));
                  toast(`${row.title} removed`, "info");
                }}
              />
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ platform settings */
function PlatformSettingsCard() {
  const [s, setS] = useState<PlatformSettings | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.admin.settings().then(setS).catch((e) => setError(e.message));
  }, []);

  function set<K extends keyof PlatformSettings>(k: K, v: PlatformSettings[K]) {
    setS((cur) => (cur ? { ...cur, [k]: v } : cur));
    setDirty(true);
  }

  async function save() {
    if (!s) return;
    setSaving(true);
    setError(null);
    try {
      setS(await api.admin.saveSettings(s));
      setDirty(false);
      toast("Platform settings saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <SectionTitle
        icon={<Settings2 className="h-4 w-4" />}
        aside={
          <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={!dirty}>
            <Check className="h-3.5 w-3.5" /> Save
          </Button>
        }
      >
        Platform settings
      </SectionTitle>
      <ErrorBox message={error} />
      {!s ? (
        <Skeleton className="h-40 !rounded-xl" />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          <Labeled label="New signups" hint="Close when you only want existing users">
            <select className={INPUT} value={s.signup_open ? "open" : "closed"} onChange={(e) => set("signup_open", e.target.value === "open")}>
              <option value="open">Open — anyone can sign up</option>
              <option value="closed">Closed — existing users only</option>
            </select>
          </Labeled>
          <Labeled label="AI provider for the platform key">
            <select className={INPUT} value={s.ai_provider} onChange={(e) => set("ai_provider", e.target.value as PlatformSettings["ai_provider"])}>
              <option value="claude">Anthropic Claude</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </Labeled>
          {s.ai_provider === "claude" ? (
            <>
              <Labeled label="Model for scoring jobs" hint="Runs on every job; keep it cheap">
                <select className={INPUT} value={s.scoring_model} onChange={(e) => set("scoring_model", e.target.value)}>
                  {CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </Labeled>
              <Labeled label="Model for cover letters" hint="Only when a user asks">
                <select className={INPUT} value={s.writing_model} onChange={(e) => set("writing_model", e.target.value)}>
                  {CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </Labeled>
            </>
          ) : (
            <p className="text-sm text-muted sm:col-span-2">Gemini models are picked automatically from what the key can use.</p>
          )}
          <Labeled label="AI runs per user per day">
            <input type="number" min={0} max={100} className={INPUT} value={s.default_run_limit} onChange={(e) => set("default_run_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Application kits per user per day">
            <input type="number" min={0} max={100} className={INPUT} value={s.default_kit_limit} onChange={(e) => set("default_kit_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Recruiter searches per user per day" hint="Only new companies count; already-searched companies are free.">
            <input type="number" min={0} max={200} className={INPUT} value={s.default_people_limit} onChange={(e) => set("default_people_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="JSearch requests per month" hint="Match your RapidAPI plan (free plan: 200). Searches stop at the limit instead of failing. 0 = no limit.">
            <input type="number" min={0} className={INPUT} value={s.jsearch_monthly_limit} onChange={(e) => set("jsearch_monthly_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Adzuna requests per day" hint="On the platform's Adzuna key (users with their own key aren't limited). 0 = no limit.">
            <input type="number" min={0} className={INPUT} value={s.adzuna_daily_limit} onChange={(e) => set("adzuna_daily_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Site operator name" hint="Shown on the Privacy and Terms pages (you or your company).">
            <input className={INPUT} value={s.operator_name} maxLength={120} placeholder="e.g. Asha Labs" onChange={(e) => set("operator_name", e.target.value)} />
          </Labeled>
          <Labeled label="Contact email" hint="Shown on the Contact, Refund, Privacy and Terms pages.">
            <input type="email" className={INPUT} value={s.contact_email} maxLength={200} placeholder="support@yourdomain.com" onChange={(e) => set("contact_email", e.target.value)} />
          </Labeled>
          <Labeled label="Contact phone" hint="Shown on the Contact page. Razorpay requires one.">
            <input type="tel" className={INPUT} value={s.operator_phone} maxLength={40} placeholder="+91 98765 43210" onChange={(e) => set("operator_phone", e.target.value)} />
          </Labeled>
          <Labeled label="Business address" hint="Shown on the Contact page. Razorpay requires one.">
            <textarea className={`${INPUT} h-auto min-h-20 py-2`} value={s.operator_address} maxLength={400} placeholder="Street, city, state, PIN" onChange={(e) => set("operator_address", e.target.value)} />
          </Labeled>
          <Labeled label="Daily AI budget for the whole site ($)" hint="When today's platform AI cost reaches this, users without their own key get no AI until tomorrow. 0 = no cap.">
            <input type="number" min={0} className={INPUT} value={s.platform_daily_budget_usd} onChange={(e) => set("platform_daily_budget_usd", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Sell the Pro pass" hint="Needs the Razorpay keys above. Off: everyone uses the free limits.">
            <select className={INPUT} value={s.billing_enabled ? "on" : "off"} onChange={(e) => set("billing_enabled", e.target.value === "on")}>
              <option value="off">Off</option>
              <option value="on">On — users can buy Pro</option>
            </select>
          </Labeled>
          <Labeled label="Pro price (₹) and days" hint="One payment, no auto-renewal.">
            <div className="flex gap-2">
              <input type="number" min={1} className={INPUT} value={s.pro_price_inr} onChange={(e) => set("pro_price_inr", Number(e.target.value))} aria-label="Pro price in rupees" />
              <input type="number" min={1} max={365} className={INPUT} value={s.pro_days} onChange={(e) => set("pro_days", Number(e.target.value))} aria-label="Pro days" />
            </div>
          </Labeled>
          <Labeled label="Pro daily limits" hint="Searches with AI · AI documents · people searches">
            <div className="flex gap-2">
              <input type="number" min={0} className={INPUT} value={s.pro_run_limit} onChange={(e) => set("pro_run_limit", Number(e.target.value))} aria-label="Pro AI searches per day" />
              <input type="number" min={0} className={INPUT} value={s.pro_kit_limit} onChange={(e) => set("pro_kit_limit", Number(e.target.value))} aria-label="Pro AI documents per day" />
              <input type="number" min={0} className={INPUT} value={s.pro_people_limit} onChange={(e) => set("pro_people_limit", Number(e.target.value))} aria-label="Pro people searches per day" />
            </div>
          </Labeled>
          <Labeled label="Refund window (days)" hint="Shown in the Terms and on the plan card. 0 = no refund promise.">
            <input type="number" min={0} max={30} className={INPUT} value={s.refund_days} onChange={(e) => set("refund_days", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Daily automatic search">
            <select className={INPUT} value={s.auto_run_enabled ? "on" : "off"} onChange={(e) => set("auto_run_enabled", e.target.value === "on")}>
              <option value="on">On — search for every active user each morning</option>
              <option value="off">Off — users click &quot;Find jobs now&quot; themselves</option>
            </select>
          </Labeled>
          <Labeled label="Users searched at the same time" hint="Daily search. 4 suits a 2 GB server; raise it with more users (1-16).">
            <input type="number" min={1} max={16} className={INPUT} value={s.auto_run_parallel} onChange={(e) => set("auto_run_parallel", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Time of the daily search" hint="Server time">
            <select className={INPUT} value={s.auto_run_hour} onChange={(e) => set("auto_run_hour", Number(e.target.value))}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Email verification" hint="On a public (https) site it stays required even without SMTP; unverified users just get no included AI">
            <select
              className={INPUT}
              value={s.require_email_verification ? "on" : "off"}
              onChange={(e) => set("require_email_verification", e.target.value === "on")}
            >
              <option value="on">Required before using the platform AI</option>
              <option value="off">Not required</option>
            </select>
          </Labeled>
          <Labeled label="Max jobs AI scores per run" hint="Caps the cost of one run (1-50)">
            <input type="number" min={1} max={50} className={INPUT} value={s.max_jobs_to_score_per_run} onChange={(e) => set("max_jobs_to_score_per_run", Number(e.target.value))} />
          </Labeled>
        </div>
      )}
    </Card>
  );
}

const INPUT = "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-accent";

function Labeled({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline gap-2 text-sm font-medium">
        {label}
        {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

/* ------------------------------------------------------------------ users */
/* Pro pass sales. Shown once there is at least one payment or payments are on. */
function PaymentsCard() {
  const [data, setData] = useState<AdminPayments | null>(null);
  useEffect(() => {
    api.admin.payments().then(setData).catch(() => {});
  }, []);
  if (!data || (data.payments.length === 0 && data.active_pro === 0)) return null;
  return (
    <Card>
      <SectionTitle icon={<Coins className="h-4 w-4" />}>
        Payments
        <span className="text-xs font-normal text-muted">
          ₹{(data.revenue_month_paise / 100).toLocaleString("en-IN")} this month · {data.active_pro} Pro users now
        </span>
      </SectionTitle>
      {data.payments.length > 0 && (
        <ul className="divide-y divide-border text-sm">
          {data.payments.slice(0, 20).map((p) => (
            <li key={p.order_id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span className="font-medium">{p.email}</span>
              <span className="text-xs text-muted tabular-nums">
                ₹{(p.amount_paise / 100).toLocaleString("en-IN")} · {p.days} days · {new Date(p.paid_at).toLocaleString()} · {p.payment_id}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* Unexpected errors users hit (grouped). Empty is the goal. */
function ErrorsCard() {
  const [rows, setRows] = useState<AppErrorRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(() => {
    api.admin.errors().then(setRows).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  async function resolve(fp: string) {
    try {
      await api.admin.resolveError(fp);
      setRows((r) => (r ?? []).filter((x) => x.fingerprint !== fp));
      toast("Marked as fixed. It comes back if it happens again.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  }

  return (
    <Card>
      <div id="errors" className="scroll-mt-24" />
      <SectionTitle icon={<Bug className="h-4 w-4" />}>
        Errors
        {rows && rows.length > 0 && <span className="text-xs font-normal text-muted">{rows.length} open</span>}
      </SectionTitle>
      {!rows ? (
        <Skeleton className="h-16" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">No errors. Unexpected failures (server, agent runs, users&apos; browsers) show up here, and you get an email for new ones when email is set up.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.fingerprint} className="py-3">
              <div className="flex items-start gap-3">
                <button onClick={() => setOpen((o) => (o === r.fingerprint ? null : r.fingerprint))} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-sm font-semibold">
                    {r.kind}: {r.message || "(no message)"}
                  </p>
                  <p className="text-xs text-muted">
                    {r.source} · {r.place} · {r.count}× · last {new Date(r.last_at).toLocaleString()}
                  </p>
                </button>
                <Button size="sm" variant="ghost" onClick={() => resolve(r.fingerprint)}>
                  Mark fixed
                </Button>
              </div>
              {open === r.fingerprint && r.detail && (
                <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-[11px] leading-relaxed whitespace-pre-wrap">{r.detail}</pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* Jobs the admin posts for users: openings from LinkedIn, Naukri, groups... that JobPilot doesn't fetch. */
function PostedJobsCard() {
  const [rows, setRows] = useState<PostedJob[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const toast = useToast();
  const load = useCallback(() => {
    api.admin.postedJobs().then(setRows).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  async function remove(r: PostedJob) {
    if (!window.confirm(`Remove "${r.title}"? It disappears from lists where users haven't acted on it.`)) return;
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
            Found a good opening on LinkedIn, Naukri or in a group? Post it here and it goes into the job list of every
            user whose search fits.
          </p>
        </Card>
      )}
      {rows && rows.length > 0 && (
        <Card padded={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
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
                {rows.map((r) => (
                  <tr key={r.id} className={`border-b border-border last:border-0 ${r.removed_at ? "opacity-50" : ""}`}>
                    <td className="px-6 py-3">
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
                    <td className="px-3 py-3 text-xs text-muted">{r.audience === "all" ? "Everyone" : "Matching users"}</td>
                    <td className="px-3 py-3 tabular-nums">{r.delivered}</td>
                    <td className="px-3 py-3 tabular-nums">{r.applied}</td>
                    <td className="px-6 py-3 text-right">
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

/* Which job sources work, which fail, and how much of the paid API quotas is used. */
function SourcesCard() {
  const [data, setData] = useState<{ sources: SourceHealth[]; quotas: SourceQuota[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.admin.sources().then(setData).catch((e) => setError(e.message));
  }, []);

  return (
    <Card padded={false}>
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <SectionTitle icon={<Activity className="h-4 w-4" />}>Job sources</SectionTitle>
        <p className="-mt-2 mb-4 text-xs text-muted">
          Requests and jobs per source. A source with errors and no jobs for days probably changed its API: check it.
        </p>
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
                  {pct >= 100 ? (
                    <p className="mt-2 text-xs font-medium">Limit reached: these searches are skipped until it resets.</p>
                  ) : pct >= 80 ? (
                    <p className="mt-2 text-xs font-medium">Over 80% used. Consider a bigger plan or a higher limit.</p>
                  ) : null}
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
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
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
              {data.sources.map((s) => {
                const broken = s.errors_week > 0 && s.jobs_week === 0;
                return (
                  <tr key={s.source} className="border-b border-border last:border-0">
                    <td className="px-6 py-3 font-medium">
                      {SOURCE_LABEL[s.source] ?? s.source}
                      {broken && (
                        <span className="ml-2">
                          <Chip tone="bad">failing</Chip>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted tabular-nums">
                      {s.calls_today} req · {s.jobs_today} jobs
                    </td>
                    <td className="px-3 py-3 text-xs text-muted tabular-nums">
                      {s.calls_week} req · {s.jobs_week.toLocaleString("en-IN")} jobs
                      {s.skipped_week > 0 && ` · ${s.skipped_week} skipped (limit)`}
                    </td>
                    <td className={`px-3 py-3 tabular-nums ${s.errors_week ? "font-semibold" : "text-muted"}`}>{s.errors_week}</td>
                    <td className="px-6 py-3 text-xs text-muted">{s.last_jobs_day ?? "none this week"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}

function ReportsCard() {
  const [rows, setRows] = useState<JobReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.admin.reports().then(setRows).catch((e) => (setError(e.message), setRows([])));
  }, []);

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
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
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
              {rows.map((r) => (
                <tr key={r.job_key} className="border-b border-border last:border-0">
                  <td className="px-6 py-3">
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                        {r.title || r.job_key}
                      </a>
                    ) : (
                      <span className="font-medium">{r.title || r.job_key}</span>
                    )}
                    <div className="text-xs text-muted">
                      {r.company || "Unknown company"} · {r.job_key.split(":")[0]}
                    </div>
                  </td>
                  <td className="px-3 py-3 tabular-nums">{r.scam}</td>
                  <td className="px-3 py-3 tabular-nums">{r.not_hiring}</td>
                  <td className="px-3 py-3 tabular-nums">{r.closed}</td>
                  <td className="px-6 py-3 text-xs text-muted">{new Date(r.last_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function UsersTable({ users, onChange }: { users: AdminUser[] | null; onChange: (u: AdminUser) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);

  async function patch(u: AdminUser, body: Parameters<typeof api.admin.updateUser>[1], msg: string) {
    setBusy(u.id);
    try {
      onChange(await api.admin.updateUser(u.id, body));
      toast(msg);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card padded={false}>
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <SectionTitle icon={<Users className="h-4 w-4" />}>Users</SectionTitle>
      </div>
      {!users ? (
        <div className="p-6">
          <Skeleton className="h-32 !rounded-xl" />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted uppercase">
                <th className="px-6 py-3 font-medium">User</th>
                <th className="px-3 py-3 font-medium">Jobs</th>
                <th className="px-3 py-3 font-medium">Today</th>
                <th className="px-3 py-3 font-medium">AI cost (month)</th>
                <th className="px-3 py-3 font-medium">Daily limits</th>
                <th className="px-6 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={`border-b border-border last:border-0 ${u.disabled ? "opacity-60" : ""}`}>
                  <td className="px-6 py-3">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {u.name}
                      {u.role === "admin" && <Chip tone="accent"><ShieldCheck className="h-3 w-3" /> Admin</Chip>}
                      {u.disabled && <Chip tone="bad">Disabled</Chip>}
                      {!u.email_verified && <Chip tone="bad">Unverified</Chip>}
                      {u.has_own_ai_key && <Chip tone="good">Own AI key</Chip>}
                    </div>
                    <div className="text-xs text-muted">{u.email}</div>
                  </td>
                  <td className="px-3 py-3 tabular-nums">{u.jobs}</td>
                  <td className="px-3 py-3 text-xs text-muted tabular-nums">
                    {u.runs_today} runs · {u.kits_today} AI docs
                  </td>
                  <td className="px-3 py-3 tabular-nums">{money(u.platform_cost_month)}</td>
                  <td className="px-3 py-3">
                    <LimitEditor u={u} busy={busy === u.id} onSave={(b) => patch(u, b, "Limits updated")} />
                  </td>
                  <td className="px-6 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy === u.id}
                        onClick={() => patch(u, { role: u.role === "admin" ? "user" : "admin" }, "Role updated")}
                      >
                        {u.role === "admin" ? "Make user" : "Make admin"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy === u.id}
                        onClick={async () => {
                          if (!window.confirm(`Give ${u.name} 30 days of Pro for free?`)) return;
                          try {
                            const r = await api.admin.grantPro(u.id, 30);
                            toast(`Pro until ${new Date(r.pro_until).toLocaleDateString()}`);
                          } catch (e) {
                            toast(e instanceof Error ? e.message : "Failed", "error");
                          }
                        }}
                      >
                        +30d Pro
                      </Button>
                      <Button
                        size="sm"
                        variant={u.disabled ? "secondary" : "danger"}
                        disabled={busy === u.id}
                        onClick={() => patch(u, { disabled: !u.disabled }, u.disabled ? "User enabled" : "User disabled")}
                      >
                        {u.disabled ? <Check className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                        {u.disabled ? "Enable" : "Disable"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function LimitEditor({
  u,
  busy,
  onSave,
}: {
  u: AdminUser;
  busy: boolean;
  onSave: (body: Parameters<typeof api.admin.updateUser>[1]) => void;
}) {
  const [runs, setRuns] = useState(u.run_limit?.toString() ?? "");
  const [kits, setKits] = useState(u.kit_limit?.toString() ?? "");
  useEffect(() => {
    setRuns(u.run_limit?.toString() ?? "");
    setKits(u.kit_limit?.toString() ?? "");
  }, [u.run_limit, u.kit_limit]);

  const changed = runs !== (u.run_limit?.toString() ?? "") || kits !== (u.kit_limit?.toString() ?? "");
  const custom = u.run_limit !== null || u.kit_limit !== null;
  const small = "focus-ring h-8 w-14 rounded-lg border border-border bg-background px-2 text-xs tabular-nums focus:border-accent";

  function save() {
    onSave({
      ...(runs === "" ? { reset_run_limit: true } : { run_limit: Number(runs) }),
      ...(kits === "" ? { reset_kit_limit: true } : { kit_limit: Number(kits) }),
    });
  }

  return (
    <div className="flex items-center gap-1.5 text-xs text-muted">
      <input className={small} placeholder="def." value={runs} inputMode="numeric" onChange={(e) => setRuns(e.target.value.replace(/\D/g, ""))} title="AI runs per day (empty = platform default)" />
      runs
      <input className={small} placeholder="def." value={kits} inputMode="numeric" onChange={(e) => setKits(e.target.value.replace(/\D/g, ""))} title="Kits per day (empty = platform default)" />
      kits
      {changed && (
        <Button size="sm" variant="soft" loading={busy} onClick={save}>
          Save
        </Button>
      )}
      {!changed && custom && (
        <button
          className="rounded p-1 hover:bg-surface-2"
          title="Back to platform defaults"
          onClick={() => onSave({ reset_run_limit: true, reset_kit_limit: true })}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
