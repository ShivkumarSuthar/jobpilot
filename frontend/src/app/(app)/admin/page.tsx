"use client";

import {
  Activity,
  AlarmClock,
  Ban,
  Check,
  Coins,
  Database,
  KeyRound,
  Mail,
  Play,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { KeyRow } from "@/components/ApiKeysCard";
import { useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, PageHeader, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AdminOverview, AdminUser, PlatformKeyName, PlatformKeyStatus, PlatformSettings } from "@/lib/types";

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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Users />} label="Users" value={overview?.users} sub={overview ? `${overview.active_today} active today` : ""} />
        <Stat icon={<Activity />} label="AI runs today" value={overview?.runs_today} sub={overview ? `${overview.kits_today} kits today` : ""} />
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
            <p className="mt-1 font-medium text-emerald-600 dark:text-emerald-400">Sending enabled</p>
          ) : (
            <>
              <p className="mt-1 font-medium text-amber-600 dark:text-amber-400">Not set up</p>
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
          <Labeled label="Daily automatic search">
            <select className={INPUT} value={s.auto_run_enabled ? "on" : "off"} onChange={(e) => set("auto_run_enabled", e.target.value === "on")}>
              <option value="on">On — search for every active user each morning</option>
              <option value="off">Off — users click &quot;Find jobs now&quot; themselves</option>
            </select>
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
          <Labeled label="Email verification" hint="Needs email (SMTP) set up">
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
                    {u.runs_today} runs · {u.kits_today} kits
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
