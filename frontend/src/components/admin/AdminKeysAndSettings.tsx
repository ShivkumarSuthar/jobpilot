"use client";

import { Check, KeyRound, Settings2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { KeyRow } from "@/components/ApiKeysCard";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { PlatformKeyName, PlatformKeyStatus, PlatformSettings } from "@/lib/types";

const CLAUDE_MODELS = [
  { id: "claude-haiku-5-5", label: "Haiku 5.5 — cheapest ($0.10 / $0.50 per 1M)" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5 — balanced ($2 / $10 per 1M)" },
  { id: "claude-opus-5-5", label: "Opus 5.5 — best ($4 / $20 per 1M)" },
];

export const hourLabel = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? "AM" : "PM"}`;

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
    help: "To sell the Pro pass (UPI, cards, netbanking). Dashboard -> Account & Settings -> API Keys. Also configure webhook /api/billing/webhook with RAZORPAY_WEBHOOK_SECRET in backend/.env.",
    link: { href: "https://dashboard.razorpay.com/app/website-app-settings/api-keys", label: "Get keys" },
    fields: [
      { name: "razorpay_key_id", placeholder: "rzp_live_... (Key ID)", secret: false },
      { name: "razorpay_key_secret", placeholder: "Key Secret", secret: true },
    ],
    tag: { label: "Payments", tone: "neutral" },
  },
];

export function PlatformKeys() {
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

export function PlatformSettingsCard() {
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
          <Labeled label="Recruiter searches per user per day" hint="Only new companies count.">
            <input type="number" min={0} max={200} className={INPUT} value={s.default_people_limit} onChange={(e) => set("default_people_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="JSearch requests per month" hint="0 = no limit.">
            <input type="number" min={0} className={INPUT} value={s.jsearch_monthly_limit} onChange={(e) => set("jsearch_monthly_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Adzuna requests per day" hint="0 = no limit.">
            <input type="number" min={0} className={INPUT} value={s.adzuna_daily_limit} onChange={(e) => set("adzuna_daily_limit", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Site operator name" hint="Shown on legal pages.">
            <input className={INPUT} value={s.operator_name} maxLength={120} placeholder="e.g. Asha Labs" onChange={(e) => set("operator_name", e.target.value)} />
          </Labeled>
          <Labeled label="Contact email" hint="Shown on Contact & legal pages.">
            <input type="email" className={INPUT} value={s.contact_email} maxLength={200} placeholder="support@yourdomain.com" onChange={(e) => set("contact_email", e.target.value)} />
          </Labeled>
          <Labeled label="Contact phone" hint="Shown on Contact page.">
            <input type="tel" className={INPUT} value={s.operator_phone} maxLength={40} placeholder="+91 98765 43210" onChange={(e) => set("operator_phone", e.target.value)} />
          </Labeled>
          <Labeled label="Business address" hint="Shown on Contact page.">
            <textarea className={`${INPUT} h-auto min-h-20 py-2`} value={s.operator_address} maxLength={400} placeholder="Street, city, state, PIN" onChange={(e) => set("operator_address", e.target.value)} />
          </Labeled>
          <Labeled label="Daily AI budget for the whole site ($)" hint="0 = no cap.">
            <input type="number" min={0} className={INPUT} value={s.platform_daily_budget_usd} onChange={(e) => set("platform_daily_budget_usd", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Sell the Pro pass" hint="Needs Razorpay keys.">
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
          <Labeled label="Pro daily limits" hint="Searches · AI documents · people">
            <div className="flex gap-2">
              <input type="number" min={0} className={INPUT} value={s.pro_run_limit} onChange={(e) => set("pro_run_limit", Number(e.target.value))} aria-label="Pro AI searches per day" />
              <input type="number" min={0} className={INPUT} value={s.pro_kit_limit} onChange={(e) => set("pro_kit_limit", Number(e.target.value))} aria-label="Pro AI documents per day" />
              <input type="number" min={0} className={INPUT} value={s.pro_people_limit} onChange={(e) => set("pro_people_limit", Number(e.target.value))} aria-label="Pro people searches per day" />
            </div>
          </Labeled>
          <Labeled label="Refund window (days)" hint="0 = no refund promise.">
            <input type="number" min={0} max={30} className={INPUT} value={s.refund_days} onChange={(e) => set("refund_days", Number(e.target.value))} />
          </Labeled>
          <Labeled label="Daily automatic search">
            <select className={INPUT} value={s.auto_run_enabled ? "on" : "off"} onChange={(e) => set("auto_run_enabled", e.target.value === "on")}>
              <option value="on">On — search for every active user each morning</option>
              <option value="off">Off — users click &quot;Find jobs now&quot; themselves</option>
            </select>
          </Labeled>
          <Labeled label="Users searched at the same time" hint="1-16.">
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
          <Labeled label="Email verification">
            <select
              className={INPUT}
              value={s.require_email_verification ? "on" : "off"}
              onChange={(e) => set("require_email_verification", e.target.value === "on")}
            >
              <option value="on">Required before using the platform AI</option>
              <option value="off">Not required</option>
            </select>
          </Labeled>
          <Labeled label="Max jobs AI scores per run" hint="1-50">
            <input type="number" min={1} max={50} className={INPUT} value={s.max_jobs_to_score_per_run} onChange={(e) => set("max_jobs_to_score_per_run", Number(e.target.value))} />
          </Labeled>
        </div>
      )}
    </Card>
  );
}
