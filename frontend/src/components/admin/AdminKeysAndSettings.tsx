"use client";

import { Check, KeyRound, RotateCcw, Settings2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { KeyRow } from "@/components/ApiKeysCard";
import { resetUserCache } from "@/components/Nav";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { EmailChannel, EmailChannelStatus, EmailStatus, EmailTransport, PhoneRolloutStatus, PlatformKeyName, PlatformKeyStatus, PlatformSettings } from "@/lib/types";
import { Select } from "@/components/Select";

const CLAUDE_MODELS = [
  { id: "claude-haiku-5-5", label: "Haiku 5.5 — cheapest ($0.10 / $0.50 per 1M)" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5 — balanced ($2 / $10 per 1M)" },
  { id: "claude-opus-5-5", label: "Opus 5.5 — best ($4 / $20 per 1M)" },
];

export const hourLabel = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? "AM" : "PM"}`;

export type KeyGroup = "ai" | "sources" | "payments" | "email" | "login" | "autofix";
const KEY_GROUP: Record<string, KeyGroup> = {
  google_client_id: "login",
  msg91_auth_key: "login",
  anthropic_key: "ai",
  gemini_key: "ai",
  anthropic_admin_key: "ai",
  razorpay_key_id: "payments",
  razorpay_webhook_secret: "payments",
  smtp_password: "email",
  resend_api_key: "email",
  resend_webhook_secret: "email",
  brevo_api_key: "email",
  inbound_email_secret: "email",
  github_autofix_token: "autofix",
};

const KEY_ROWS: {
  title: string;
  help: string;
  link: { href: string; label: string };
  fields: { name: PlatformKeyName; placeholder: string; secret?: boolean }[];
  tag?: { label: string; tone: "good" | "neutral" };
}[] = [
  {
    title: "Claude API key",
    help: "Powers every AI feature for all users (scores, resumes, letters, interview practice). Set a monthly spend limit in the Anthropic Console.",
    link: { href: "https://console.anthropic.com/settings/keys", label: "Get a key" },
    fields: [{ name: "anthropic_key", placeholder: "sk-ant-...", secret: true }],
    tag: { label: "Paid", tone: "neutral" },
  },
  {
    title: "Claude Admin key (read-only bill)",
    help: "Optional. Lets this page show Claude's real bill next to our own figure and keep spark margins true to it. Make it in the Claude Console under Admin keys; it never runs AI calls.",
    link: { href: "https://console.anthropic.com/settings/admin-keys", label: "Get an admin key" },
    fields: [{ name: "anthropic_admin_key", placeholder: "sk-ant-admin...", secret: true }],
  },
  {
    title: "Gemini API key",
    help: "Writes the blog's AI topics and drafts (Admin -> Blog), whatever AI the rest of the site uses. Also an alternative AI provider for the app, though its free tier is too small to share between many users. Get it from Google AI Studio, not the Firebase console: open the link, sign in, click \"Create API key\", pick or create a project, copy the key (starts with AIza) and paste it here. Gemini usage is not priced in the cost figures on this page.",
    link: { href: "https://aistudio.google.com/apikey", label: "Get a key (AI Studio)" },
    fields: [{ name: "gemini_key", placeholder: "AIza...", secret: true }],
    tag: { label: "Free tier", tone: "good" },
  },
  {
    title: "GitHub token for auto-fix",
    help: "Lets the server open an issue in your repo for each new error; the repo's autofix workflow then has an AI write a fix as a pull request. Make a fine-grained token for that one repo only, with Issues: Read and write and Pull requests: Read only (nothing else; the error list reads each fix's status). The AI keys (Anthropic, Gemini, OpenAI) go in the repo's GitHub Actions secrets, not here.",
    link: { href: "https://github.com/settings/personal-access-tokens/new", label: "Make a token" },
    fields: [{ name: "github_autofix_token", placeholder: "github_pat_...", secret: true }],
  },
  {
    title: "Adzuna keys",
    help: "Jobs in Indian cities, for every user's search.",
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
    title: "Careerjet key",
    help: "Job search engine with jobs in Indian cities. Sign up as a partner with your site's address (Careerjet checks that calls come from it), then paste the API key.",
    link: { href: "https://www.careerjet.co.in/partners/", label: "Become a partner" },
    fields: [{ name: "careerjet_affid", placeholder: "API key", secret: true }],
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
    title: "DataForSEO (Google Jobs, more searches)",
    help: "More Google Jobs searches per run: listings from LinkedIn, Indeed, Naukri, Glassdoor and company sites that Google indexes, searched with each user's own role and city. About $0.0036 per search; each search is saved for 24 hours and shared by all users. Google Jobs gives no job description, so these jobs aren't AI-scored here (the extension scores them on the job's page). Use the API login and password from your DataForSEO dashboard.",
    link: { href: "https://app.dataforseo.com/api-access", label: "Get API access" },
    fields: [
      { name: "dataforseo_login", placeholder: "API login (email)", secret: false },
      { name: "dataforseo_password", placeholder: "API password", secret: true },
    ],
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
    title: "Hunter.io key (verified recruiter emails)",
    help: "Adds a \"Find email\" button next to each recruiter and hiring manager. Only emails Hunter verifies as valid at that company are shown, never guesses. You pay only when an email is found (free plan: 50 a month). Results are saved and shared by all users.",
    link: { href: "https://hunter.io/api-keys", label: "Get a key" },
    fields: [{ name: "hunter_key", placeholder: "Hunter API key", secret: true }],
    tag: { label: "Free plan", tone: "good" },
  },
  {
    title: "Razorpay keys (payments)",
    help: "To sell spark packs (UPI, cards, netbanking). Razorpay Dashboard -> Account & Settings -> API Keys.",
    link: { href: "https://dashboard.razorpay.com/app/website-app-settings/api-keys", label: "Get keys" },
    fields: [
      { name: "razorpay_key_id", placeholder: "rzp_live_... (Key ID)", secret: false },
      { name: "razorpay_key_secret", placeholder: "Key Secret", secret: true },
    ],
    tag: { label: "Payments", tone: "neutral" },
  },
  {
    title: "Razorpay webhook secret",
    help: "In the Razorpay Dashboard -> Webhooks, add https://<your site>/api/billing/webhook with the event order.paid (and refund.processed), type any secret there, and paste the same secret here. It adds the sparks even if the user closes the tab after paying.",
    link: { href: "https://dashboard.razorpay.com/app/webhooks", label: "Webhooks" },
    fields: [{ name: "razorpay_webhook_secret", placeholder: "The webhook secret", secret: true }],
    tag: { label: "Payments", tone: "neutral" },
  },
  {
    title: "MSG91 auth key (mobile number SMS codes)",
    help: "Sends the 6-digit code that verifies each account's mobile number. Also set the DLT-approved OTP template id under Site -> Mobile number check. Until both are set, the email link stays the sign-up check.",
    link: { href: "https://control.msg91.com/app/", label: "MSG91 dashboard" },
    fields: [{ name: "msg91_auth_key", placeholder: "MSG91 auth key", secret: true }],
    tag: { label: "SMS", tone: "good" },
  },
  {
    title: "Resend API key (account emails)",
    help: "Sends sign-up confirmations, password resets and error alerts, from the no-reply sender above. Verify your domain in Resend first. Account emails are never sent through Brevo.",
    link: { href: "https://resend.com/api-keys", label: "Resend API keys" },
    fields: [{ name: "resend_api_key", placeholder: "re_...", secret: true }],
    tag: { label: "Email", tone: "good" },
  },
  {
    title: "Resend signing secret (bounced emails)",
    help: "Lets the sign-up screen say \"this email address didn't work\" when a code comes back. In Resend -> Webhooks -> Add Webhook, enter https://<your site>/api/email/resend-webhook, choose the events email.delivered, email.delivery_delayed, email.bounced, email.suppressed, email.complained and email.failed, save, then paste the signing secret from that webhook's page here.",
    link: { href: "https://resend.com/webhooks", label: "Resend webhooks" },
    fields: [{ name: "resend_webhook_secret", placeholder: "whsec_...", secret: true }],
    tag: { label: "Optional", tone: "neutral" },
  },
  {
    title: "Brevo API key (job emails & news)",
    help: "Sends daily job emails, spark reminders and announcements, from the general sender above, with replies going to your support inbox. Never used for account emails.",
    link: { href: "https://app.brevo.com/settings/keys/api", label: "Brevo API keys" },
    fields: [{ name: "brevo_api_key", placeholder: "xkeysib-...", secret: true }],
    tag: { label: "Email", tone: "good" },
  },
  {
    title: "SMTP password (older setups)",
    help: "Only used by a channel that has no API key above, with the SMTP host under Email settings. Leave empty when both API keys are set.",
    link: { href: "https://resend.com/docs/send-with-smtp", label: "SMTP help" },
    fields: [{ name: "smtp_password", placeholder: "SMTP password", secret: true }],
    tag: { label: "Optional", tone: "neutral" },
  },
  {
    title: "Job-alert forwarding secret",
    help: "Optional. The secret your inbound-email service sends (header X-Inbound-Secret) when it posts forwarded job alerts to /api/alerts/inbound.",
    link: { href: "https://developers.cloudflare.com/email-routing/email-workers/", label: "Email Workers" },
    fields: [{ name: "inbound_email_secret", placeholder: "Inbound secret", secret: true }],
    tag: { label: "Optional", tone: "neutral" },
  },
  {
    title: "Login with Google",
    help: "Google Cloud Console -> APIs & Services -> Credentials -> Create OAuth client ID (Web application). Authorized redirect URI: https://<your site>/api/auth/oauth/google/callback. Set the consent screen to External and publish it.",
    link: { href: "https://console.cloud.google.com/apis/credentials", label: "Google Console" },
    fields: [
      { name: "google_client_id", placeholder: "Client ID (...apps.googleusercontent.com)" },
      { name: "google_client_secret", placeholder: "Client secret", secret: true },
    ],
    tag: { label: "Free", tone: "good" },
  },

];

const KEY_TITLES: Record<KeyGroup, string> = {
  ai: "AI keys",
  sources: "Job source keys",
  payments: "Razorpay keys",
  email: "Email secrets",
  login: "Auth & SMS keys (OAuth + MSG91)",
  autofix: "Auto-fix GitHub access",
};

const KEY_NOTES: Record<KeyGroup, string> = {
  ai: "Shared by all users: you pay for what they use, and their sparks pay you back.",
  sources: "Shared by all users; results are cached and reused, so cost stays flat as users grow.",
  payments: "Used to take payments for spark packs.",
  email: "Used to send email and to receive forwarded job alerts.",
  autofix: "Only used to open issues for new errors in your own repo.",
  login: "A \"Continue with...\" button appears on the login and sign-up pages once both keys of a provider are saved. Only emails the provider has verified are accepted.",
};

export function PlatformKeys({ group }: { group: KeyGroup }) {
  const [status, setStatus] = useState<PlatformKeyStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const toast = useToast();

  const load = () =>
    api.admin
      .keys()
      .then((d) => {
        setStatus(d);
        setLoadError(null);
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : "Couldn't load the keys"));

  useEffect(() => {
    void load();
  }, []);
  useAdminRefresh(load);

  return (
    <Card>
      <SectionTitle icon={<KeyRound className="h-4 w-4" />}>{KEY_TITLES[group]}</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        {KEY_NOTES[group]} Stored encrypted; never shown again in full. No server restart or .env file needed.
      </p>
      {loadError && !status ? (
        <ErrorBox message={loadError} />
      ) : !status ? (
        <Skeleton className="h-40 !rounded-xl" />
      ) : (
        <div className="space-y-4">
          {KEY_ROWS.filter((row) => (KEY_GROUP[row.fields[0].name] ?? "sources") === group).map((row) => {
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
                note={fromEnv ? "Found in the server's old .env file. Save it here once; then it can go from .env." : undefined}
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

/* Linear / Stripe style settings row: label + concise hint on the left, roomy control on the right. */
function Labeled({ label, hint, className = "", children }: { label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <label className={`grid gap-2 py-4 first:pt-1 last:pb-1 sm:grid-cols-[minmax(0,1fr)_minmax(280px,440px)] xl:grid-cols-[minmax(0,1fr)_minmax(340px,520px)] sm:items-center sm:gap-10 ${className}`}>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-semibold text-[var(--ink)]">{label}</span>
        {hint && <span className="mt-0.5 block text-[12px] leading-snug text-[var(--grey)]">{hint}</span>}
      </span>
      <span className="block w-full">{children}</span>
    </label>
  );
}

export type SettingsSection = "ai" | "sources" | "payments" | "site" | "sms" | "automation" | "email" | "autofix";
export const ADMIN_SETTINGS_EVENT = "applyalter:admin-settings";
const SECTION_TITLES: Record<SettingsSection, string> = {
  email: "Email senders and site address",
  ai: "AI settings",
  sources: "Job source limits",
  payments: "Selling sparks",
  site: "Site, sign-ups and contact details",
  sms: "Mobile OTP & SMS testing",
  automation: "Daily search settings",
  autofix: "Auto-fix errors with AI",
};

export function PlatformSettingsCard({ section, onSaved }: { section: SettingsSection; onSaved?: () => void }) {
  const [s, setS] = useState<PlatformSettings | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<PlatformSettings | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const loadSettings = () =>
    api
      .admin
      .settings()
      .then((x) => {
        setS(x);
        setSavedSnapshot(x);
        setError(null);
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    void loadSettings();
    const onSync = (e: Event) => {
      const updated = (e as CustomEvent<PlatformSettings>).detail;
      if (updated) {
        setS((cur) => (cur ? { ...cur, auto_run_enabled: updated.auto_run_enabled } : updated));
        setSavedSnapshot((cur) => (cur ? { ...cur, auto_run_enabled: updated.auto_run_enabled } : updated));
      }
    };
    window.addEventListener(ADMIN_SETTINGS_EVENT, onSync);
    return () => window.removeEventListener(ADMIN_SETTINGS_EVENT, onSync);
  }, []);
  useAdminRefresh(loadSettings, !dirty);

  function set<K extends keyof PlatformSettings>(k: K, v: PlatformSettings[K]) {
    setS((cur) => (cur ? { ...cur, [k]: v } : cur));
    setDirty(true);
  }

  async function save() {
    if (!s) return;
    setSaving(true);
    setError(null);
    try {
      const next = await api.admin.saveSettings(s);
      setS(next);
      setSavedSnapshot(next);
      setDirty(false);
      resetUserCache();
      onSaved?.();
      toast(`${SECTION_TITLES[section]} saved`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function discard() {
    if (!savedSnapshot) return;
    const ok = await swalConfirm({
      title: "Discard unsaved changes?",
      text: `Revert edits to ${SECTION_TITLES[section]} back to the last saved values?`,
      confirmText: "Yes, discard",
      cancelText: "Keep editing",
      icon: "warning",
    });
    if (!ok) return;
    setS(savedSnapshot);
    setDirty(false);
    setError(null);
    toast("Changes discarded");
  }

  const pricey = s && s.ai_provider === "claude" && (s.scoring_model !== "claude-haiku-5-5" || s.writing_model !== "claude-haiku-5-5");
  return (
    <Card>
      <SectionTitle
        icon={<Settings2 className="h-4 w-4" />}
        aside={
          <div className="flex items-center gap-2">
            {dirty && (
              <Button variant="ghost" size="sm" onClick={discard} disabled={saving}>
                <RotateCcw className="h-3.5 w-3.5" /> Discard
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={!dirty}>
              <Check className="h-3.5 w-3.5" /> Save
            </Button>
          </div>
        }
      >
        {SECTION_TITLES[section]}
      </SectionTitle>
      <ErrorBox message={error} />
      {!s ? (
        <Skeleton className="h-40 !rounded-xl" />
      ) : (
        <div className="flex flex-col divide-y divide-[var(--line)]">
          {section === "ai" && (
            <>
              <Labeled label="AI provider for the platform key">
                <Select className={INPUT} value={s.ai_provider} onChange={(e) => set("ai_provider", e.target.value as PlatformSettings["ai_provider"])}>
                  <option value="claude">Anthropic Claude</option>
                  <option value="gemini">Google Gemini</option>
                </Select>
              </Labeled>
              <Labeled label="Daily AI budget for the whole site ($)" hint="0 = no cap. AI stops for the day when reached.">
                <input type="number" min={0} className={INPUT} value={s.platform_daily_budget_usd} onChange={(e) => set("platform_daily_budget_usd", Number(e.target.value))} />
              </Labeled>
              {s.ai_provider === "claude" ? (
                <>
                  <Labeled label="Model for AI match scores" hint="Runs when a user checks a job">
                    <Select className={INPUT} value={s.scoring_model} onChange={(e) => set("scoring_model", e.target.value)}>
                      {CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </Select>
                  </Labeled>
                  <Labeled label="Model for resumes, letters, mails, interview practice" hint="Only when a user asks">
                    <Select className={INPUT} value={s.writing_model} onChange={(e) => set("writing_model", e.target.value)}>
                      {CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </Select>
                  </Labeled>
                  {pricey && (
                    <p className="rounded-xl border border-foreground px-4 py-3 text-sm col-span-full">
                      <b>Spark prices assume Haiku 5.5.</b> Sonnet costs about 20x and Opus about 40x more per call, so an AI action
                      can cost more than the sparks it earns.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted col-span-full">Gemini models are picked automatically from what the key can use.</p>
              )}
              <Labeled label="Email verification">
                <Select className={INPUT} value={s.require_email_verification ? "on" : "off"} onChange={(e) => set("require_email_verification", e.target.value === "on")}>
                  <option value="on">Required before using the AI</option>
                  <option value="off">Not required</option>
                </Select>
              </Labeled>
              <Labeled label="Interview preparation" hint="Off = Coming soon for users; On = Live">
                <Select
                  className={INPUT}
                  value={s.interview_prep_enabled ? "on" : "off"}
                  onChange={(e) => set("interview_prep_enabled", e.target.value === "on")}
                >
                  <option value="off">Off — Coming soon (not live yet)</option>
                  <option value="on">On — Live for all users</option>
                </Select>
              </Labeled>
              <Labeled label="Auto apply" hint="Admins can always use it, so you can try it first">
                <Select
                  className={INPUT}
                  value={s.apply_ready_enabled ? "on" : "off"}
                  onChange={(e) => set("apply_ready_enabled", e.target.value === "on")}
                >
                  <option value="off">Off: only admins see it</option>
                  <option value="on">On: live for all users</option>
                </Select>
              </Labeled>
              <Labeled label="Min skill matches for a job to be listed" hint="0-20">
                <input type="number" min={0} max={20} className={INPUT} value={s.min_skill_matches} onChange={(e) => set("min_skill_matches", Number(e.target.value))} />
              </Labeled>
              <Labeled label="Top matches: AI score at least" hint="0-100, the dashboard list">
                <input type="number" min={0} max={100} className={INPUT} value={s.show_min_score} onChange={(e) => set("show_min_score", Number(e.target.value))} />
              </Labeled>
              <Labeled label="Job text sent to the AI" hint="500-20000 characters; shorter is cheaper">
                <input type="number" min={500} max={20000} className={INPUT} value={s.max_description_chars} onChange={(e) => set("max_description_chars", Number(e.target.value))} />
              </Labeled>
            </>
          )}
          {section === "sources" && (
            <>
              <Labeled label="JSearch requests per month" hint="0 = no limit. Match your RapidAPI plan.">
                <input type="number" min={0} className={INPUT} value={s.jsearch_monthly_limit} onChange={(e) => set("jsearch_monthly_limit", Number(e.target.value))} />
              </Labeled>
              <Labeled label="Adzuna requests per day" hint="0 = no limit.">
                <input type="number" min={0} className={INPUT} value={s.adzuna_daily_limit} onChange={(e) => set("adzuna_daily_limit", Number(e.target.value))} />
              </Labeled>
              <Labeled label="DataForSEO searches per day" hint="0 = no limit. About $0.0036 each.">
                <input type="number" min={0} className={INPUT} value={s.dataforseo_daily_limit} onChange={(e) => set("dataforseo_daily_limit", Number(e.target.value))} />
              </Labeled>
              <Labeled label="Verified emails per month (Hunter)" hint="0 = no limit. Free plan: 50.">
                <input type="number" min={0} className={INPUT} value={s.email_finder_monthly_limit} onChange={(e) => set("email_finder_monthly_limit", Number(e.target.value))} />
              </Labeled>
            </>
          )}
          {section === "payments" && (
            <Labeled label="Sell sparks" hint="Needs Razorpay keys + webhook secret">
              <Select className={INPUT} value={s.billing_enabled ? "on" : "off"} onChange={(e) => set("billing_enabled", e.target.value === "on")}>
                <option value="off">Off</option>
                <option value="on">On — users can buy sparks</option>
              </Select>
            </Labeled>
          )}
          {section === "site" && (
            <>
              <Labeled label="New signups" hint="Close when you only want existing users">
                <Select className={INPUT} value={s.signup_open ? "open" : "closed"} onChange={(e) => set("signup_open", e.target.value === "open")}>
                  <option value="open">Open — anyone can sign up</option>
                  <option value="closed">Closed — existing users only</option>
                </Select>
              </Labeled>
              <Labeled label="Admin 2FA" hint="On the live site, admins must use an authenticator app before the admin panel opens">
                <Select
                  className={INPUT}
                  value={s.admin_mfa_required === false ? "off" : "on"}
                  onChange={(e) => set("admin_mfa_required", e.target.value === "on")}
                >
                  <option value="on">Required for every admin</option>
                  <option value="off">Optional (not recommended)</option>
                </Select>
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
            </>
          )}
          {section === "sms" && (
            <>
              <Labeled label="Mobile number check" hint="Verify mobile number before the app opens (uses MSG91 auth key + template)">
                <Select
                  className={INPUT}
                  value={s.require_phone_verification === false ? "off" : "on"}
                  onChange={(e) => set("require_phone_verification", e.target.value === "on")}
                >
                  <option value="on">Required for new users</option>
                  <option value="off">Off — email link only</option>
                </Select>
              </Labeled>
              <Labeled label="OTP delivery channel" hint="Choose WhatsApp OTP (no DLT needed) or DLT SMS via MSG91">
                <Select
                  className={INPUT}
                  value={s.phone_otp_channel === "whatsapp" ? "whatsapp" : "sms"}
                  onChange={(e) => set("phone_otp_channel", e.target.value === "whatsapp" ? "whatsapp" : "sms")}
                >
                  <option value="whatsapp">WhatsApp OTP (MSG91)</option>
                  <option value="sms">SMS OTP (MSG91 DLT)</option>
                </Select>
              </Labeled>
              {s.phone_otp_channel === "whatsapp" ? (
                <>
                  <Labeled label="WhatsApp integrated number" hint="Your approved MSG91 WhatsApp sender number with country code (e.g. 919876543210)">
                    <input
                      className={INPUT}
                      value={s.msg91_wa_integrated_number ?? ""}
                      maxLength={20}
                      placeholder="e.g. 919876543210"
                      onChange={(e) => set("msg91_wa_integrated_number", e.target.value.replace(/\D/g, ""))}
                    />
                  </Labeled>
                  <Labeled label="WhatsApp template name" hint="Exact approved template name in MSG91 / Meta (e.g. otp_verification)">
                    <input
                      className={INPUT}
                      value={s.msg91_wa_template_name ?? ""}
                      maxLength={120}
                      placeholder="e.g. otp_verification"
                      onChange={(e) => set("msg91_wa_template_name", e.target.value)}
                    />
                  </Labeled>
                  <Labeled label="WhatsApp template language" hint="Exact language code approved in Meta (usually en or en_US)">
                    <input
                      className={INPUT}
                      value={s.msg91_wa_lang ?? "en"}
                      maxLength={20}
                      placeholder="en"
                      onChange={(e) => set("msg91_wa_lang", e.target.value)}
                    />
                  </Labeled>
                  <Labeled label="WhatsApp template namespace" hint="Optional — paste if your MSG91 template payload shows a namespace UUID">
                    <input
                      className={INPUT}
                      value={s.msg91_wa_namespace ?? ""}
                      maxLength={120}
                      placeholder="e.g. 12345678_abcd_..."
                      onChange={(e) => set("msg91_wa_namespace", e.target.value)}
                    />
                  </Labeled>
                  <Labeled label="Meta Copy Code button" hint="On for Meta Authentication templates with Copy Code / One-tap button; Off for plain text templates">
                    <Select
                      className={INPUT}
                      value={s.msg91_wa_copy_button === false ? "off" : "on"}
                      onChange={(e) => set("msg91_wa_copy_button", e.target.value === "on")}
                    >
                      <option value="on">On — send button_1 OTP parameter</option>
                      <option value="off">Off — body_1 only</option>
                    </Select>
                  </Labeled>
                </>
              ) : (
                <>
                  <Labeled label="MSG91 OTP template id" hint="The DLT-approved OTP template in MSG91">
                    <input className={INPUT} value={s.msg91_template_id ?? ""} maxLength={100} placeholder="e.g. 65f1c0d2a1b2c3..." onChange={(e) => set("msg91_template_id", e.target.value)} />
                  </Labeled>
                  <Labeled label="Template variable for the code" hint="otp for ##otp## in the template">
                    <input className={INPUT} value={s.msg91_otp_var ?? "otp"} maxLength={40} placeholder="otp" onChange={(e) => set("msg91_otp_var", e.target.value)} />
                  </Labeled>
                </>
              )}
              <Labeled label="Grace period for existing users" hint="1-60 days to verify after you start the rollout">
                <input type="number" min={1} max={60} className={INPUT} value={s.phone_grace_days ?? 7} onChange={(e) => set("phone_grace_days", Number(e.target.value))} />
              </Labeled>
              <Labeled label="SMS dev mode" hint="No SMS at all: codes show under Users -> Phone rollout. Local / dev server only, never on the live site.">
                <Select className={INPUT} value={s.sms_otp_dev ? "on" : "off"} onChange={(e) => set("sms_otp_dev", e.target.value === "on")}>
                  <option value="off">Off</option>
                  <option value="on">On — show codes in Users, send no SMS</option>
                </Select>
              </Labeled>
              <Labeled label="Test numbers" hint="Up to 10, comma separated. No SMS is sent to them; they take the test code. Works on the live site once MSG91 is set up.">
                <input
                  className={INPUT}
                  value={(s.sms_test_numbers ?? []).join(", ")}
                  placeholder="e.g. 9999900001, 9999900002"
                  onChange={(e) => set("sms_test_numbers", e.target.value.split(",").map((x) => x.trim()))}
                />
              </Labeled>
              <Labeled label="Test code" hint="6 digits, hard to guess (not 123456): anyone who knows a test number and this code gets in">
                <input
                  className={INPUT}
                  value={s.sms_test_code ?? ""}
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="e.g. 482913"
                  onChange={(e) => set("sms_test_code", e.target.value.replace(/\D/g, ""))}
                />
              </Labeled>
            </>
          )}
          {section === "email" && <EmailFields s={s} set={set} />}
          {section === "autofix" && (
            <>
              <Labeled label="Auto-fix" hint="A NEW error opens a GitHub issue; an AI writes the fix as a pull request. You still review and merge.">
                <Select className={INPUT} value={s.autofix_enabled ? "on" : "off"} onChange={(e) => set("autofix_enabled", e.target.value === "on")}>
                  <option value="off">Off</option>
                  <option value="on">On: open an issue for each new error</option>
                </Select>
              </Labeled>
              <Labeled label="GitHub repo" hint="owner/name of your private repo (it must have .github/workflows/autofix.yml)">
                <input className={INPUT} value={s.autofix_repo} placeholder="owner/applyalter" onChange={(e) => set("autofix_repo", e.target.value)} />
              </Labeled>
              <Labeled label="AI to try first" hint="If it fails or its key is missing, the workflow tries the others.">
                <Select className={INPUT} value={s.autofix_agent} onChange={(e) => set("autofix_agent", e.target.value as PlatformSettings["autofix_agent"])}>
                  <option value="claude">Claude, then Gemini, then Codex</option>
                  <option value="gemini">Gemini, then Claude, then Codex</option>
                  <option value="codex">Codex, then Claude, then Gemini</option>
                </Select>
              </Labeled>
              <Labeled label="Issues per day" hint="0-50. Keeps AI cost down; over the limit, use “Send to auto-fix” on the error.">
                <input type="number" min={0} max={50} className={INPUT} value={s.autofix_daily_limit} onChange={(e) => set("autofix_daily_limit", Number(e.target.value))} />
              </Labeled>
            </>
          )}
          {section === "automation" && (
            <>
              <Labeled label="Daily automatic search">
                <Select className={INPUT} value={s.auto_run_enabled ? "on" : "off"} onChange={(e) => set("auto_run_enabled", e.target.value === "on")}>
                  <option value="on">On — search for every active user each morning</option>
                  <option value="off">Off — users click &quot;Find jobs now&quot; themselves</option>
                </Select>
              </Labeled>
              <Labeled label="Usual time for the daily list" hint="India time. Users can pick their own; searches start in the hour before, spread out.">
                <Select className={INPUT} value={s.auto_run_hour} onChange={(e) => set("auto_run_hour", Number(e.target.value))}>
                  {Array.from({ length: 18 }, (_, i) => i + 5).map((h) => (
                    <option key={h} value={h}>{hourLabel(h)}</option>
                  ))}
                </Select>
              </Labeled>
              <Labeled label="Users searched at the same time" hint="1-16. Each one uses more server memory; keep 1-2 on a small server.">
                <input type="number" min={1} max={16} className={INPUT} value={s.auto_run_parallel} onChange={(e) => set("auto_run_parallel", Number(e.target.value))} />
              </Labeled>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

function EmailFields({
  s,
  set,
}: {
  s: PlatformSettings;
  set: <K extends keyof PlatformSettings>(k: K, v: PlatformSettings[K]) => void;
}) {
  const [testing, setTesting] = useState<EmailChannel | null>(null);
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const toast = useToast();

  const refresh = () => api.admin.emailStatus().then(setStatus).catch(() => {});
  useEffect(() => {
    refresh();
  }, []);
  useAdminRefresh(refresh);

  async function test(channel: EmailChannel) {
    setTesting(channel);
    try {
      const r = await api.admin.testEmail(channel);
      toast(`Test email sent to ${r.to} via ${TRANSPORT_LABEL[r.transport ?? "none"]}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Test failed", "error");
    } finally {
      setTesting(null);
      refresh();
    }
  }

  const channelNote = (channel: EmailChannel) => {
    const t = status?.[channel].transport;
    return t ? `Sends via ${TRANSPORT_LABEL[t]}` : "Not set up: add its API key below";
  };
  const today = (channel: EmailChannel) => (status ? status[channel] : null);

  return (
    <>
      <Labeled label="Site address" hint="Used in email links. https:// also makes login cookies secure.">
        <input className={INPUT} value={s.app_url} placeholder="https://applyalter.in" onChange={(e) => set("app_url", e.target.value)} />
      </Labeled>
      <Labeled label="Job-alert forwarding domain" hint="Optional: users forward alerts to alerts+…@this domain">
        <input className={INPUT} value={s.inbound_email_domain} placeholder="jobs.applyalter.in" onChange={(e) => set("inbound_email_domain", e.target.value)} />
      </Labeled>

      <EmailGroup
        title="Account emails — Resend"
        text="Sign-up confirmation, password reset, error alerts. Sent from a no-reply address: replies are not read."
        note={channelNote("auth")}
        testing={testing === "auth"}
        onTest={() => test("auth")}
        today={today("auth")}
      >
        <Labeled label="No-reply sender address" hint="On a domain verified in Resend">
          <input type="email" className={INPUT} value={s.auth_from_email} placeholder="no-reply@applyalter.in" onChange={(e) => set("auth_from_email", e.target.value)} />
        </Labeled>
        <Labeled label="Sender name" hint="Empty = ApplyAlter">
          <input className={INPUT} value={s.auth_from_name} maxLength={80} placeholder="ApplyAlter" onChange={(e) => set("auth_from_name", e.target.value)} />
        </Labeled>
        <Labeled label="Resend emails per day" hint="Your Resend plan's daily limit (free: 100). Counted and warned at 80%; account emails are never held back. 0 = no limit.">
          <input type="number" min={0} className={INPUT} value={s.auth_daily_limit} onChange={(e) => set("auth_daily_limit", Number(e.target.value))} />
        </Labeled>
      </EmailGroup>

      <EmailGroup
        title="Job emails & news — Brevo"
        text="Daily job emails, spark reminders, announcements. Users can reply: replies go to the support inbox."
        note={channelNote("general")}
        testing={testing === "general"}
        onTest={() => test("general")}
        today={today("general")}
      >
        <Labeled label="General sender address" hint="On a domain verified in Brevo">
          <input type="email" className={INPUT} value={s.general_from_email} placeholder="hello@applyalter.in" onChange={(e) => set("general_from_email", e.target.value)} />
        </Labeled>
        <Labeled label="Sender name" hint="Empty = ApplyAlter">
          <input className={INPUT} value={s.general_from_name} maxLength={80} placeholder="ApplyAlter" onChange={(e) => set("general_from_name", e.target.value)} />
        </Labeled>
        <Labeled label="Replies go to" hint="A real inbox (mailbox or forwarding). Empty = the general sender address.">
          <input type="email" className={INPUT} value={s.support_reply_to} placeholder="hello@applyalter.in" onChange={(e) => set("support_reply_to", e.target.value)} />
        </Labeled>
        <Labeled label="Brevo emails per day" hint="Your Brevo plan's daily limit (free: 300). Emails over it wait in the queue for the next day. 0 = no limit.">
          <input type="number" min={0} className={INPUT} value={s.general_daily_limit} onChange={(e) => set("general_daily_limit", Number(e.target.value))} />
        </Labeled>
      </EmailGroup>

      {status && status.recent_failures.length > 0 && (
        <details className="rounded-xl border border-border px-4 py-3 col-span-full">
          <summary className="cursor-pointer text-sm font-medium">
            Latest emails that didn&apos;t go out ({status.recent_failures.length})
          </summary>
          <ul className="mt-3 space-y-2 text-xs">
            {status.recent_failures.map((f, i) => (
              <li key={i} className="rounded-lg bg-background px-3 py-2">
                <span className="font-medium">
                  {f.at.replace("T", " ")} · {f.channel === "auth" ? "Resend" : "Brevo"} · {f.kind} · {f.to}
                  {f.status === "expired" ? " · expired" : ""}
                </span>
                <span className="mt-0.5 block break-words text-muted">{f.error}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <details className="rounded-xl border border-border px-4 py-3 col-span-full">
        <summary className="cursor-pointer text-sm font-medium">SMTP (older setups, optional)</summary>
        <p className="mt-1 text-xs text-muted">
          Used only by a channel without its API key. Never needed when both the Resend and Brevo keys are set.
        </p>
        <div className="mt-3 flex flex-col divide-y divide-[var(--line)]">
          <Labeled label="SMTP host" hint="e.g. smtp.resend.com">
            <input className={INPUT} value={s.smtp_host} placeholder="smtp.resend.com" onChange={(e) => set("smtp_host", e.target.value)} />
          </Labeled>
          <Labeled label="SMTP port" hint="587 (STARTTLS), 465 (SSL), or 2525 if your host blocks 587">
            <input type="number" min={1} max={65535} className={INPUT} value={s.smtp_port} onChange={(e) => set("smtp_port", Number(e.target.value))} />
          </Labeled>
          <Labeled label="SMTP user" hint="Resend: resend">
            <input className={INPUT} value={s.smtp_user} placeholder="resend" onChange={(e) => set("smtp_user", e.target.value)} />
          </Labeled>
          <Labeled label="Fallback From address" hint="Used when a channel above has no sender of its own">
            <input className={INPUT} value={s.smtp_from} placeholder="ApplyAlter <no-reply@applyalter.in>" onChange={(e) => set("smtp_from", e.target.value)} />
          </Labeled>
        </div>
      </details>
    </>
  );
}

/** Today's figures for one channel (the providers' day starts at midnight UTC, 5:30 AM in India). */
function EmailToday({ today }: { today: EmailChannelStatus }) {
  const near = today.limit > 0 && today.sent_today >= 0.8 * today.limit;
  const cells: [string, string][] = [
    ["Sent today", today.limit ? `${today.sent_today} / ${today.limit}` : String(today.sent_today)],
    ["Waiting", String(today.queued)],
    ["Failed today", String(today.failed_today)],
    ["Expired today", String(today.expired_today)],
  ];
  return (
    <div className="mt-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-background px-3 py-2">
            <dt className="text-[11px] text-muted uppercase">{k}</dt>
            <dd className="text-sm font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {near && (
        <p className="mt-2 text-xs font-medium">
          Close to today&apos;s limit. The day restarts at midnight UTC (5:30 AM India time).
        </p>
      )}
    </div>
  );
}

const TRANSPORT_LABEL: Record<NonNullable<EmailTransport> | "none", string> = {
  resend: "Resend",
  brevo: "Brevo",
  smtp: "SMTP",
  none: "nothing",
};

function EmailGroup({
  title,
  text,
  note,
  testing,
  onTest,
  today,
  children,
}: {
  title: string;
  text: string;
  note: string;
  testing: boolean;
  onTest: () => void;
  today: EmailChannelStatus | null;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border px-4 py-4 col-span-full">
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-0.5 text-xs text-muted">{text}</p>
      {today && <EmailToday today={today} />}
      <div className="mt-3 flex flex-col divide-y divide-[var(--line)]">{children}</div>
      <div className="mt-4 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
        <Button size="sm" onClick={onTest} loading={testing}>
          Send me a test email
        </Button>
        <span className="text-xs text-muted">{note}. Save changes first.</span>
      </div>
    </div>
  );
}

/* Existing users and the mobile number check: status, and "start" = they must verify within the grace period
   (skippable until then), with an optional email telling them (backend admin_api.start_phone_rollout). */
export function PhoneRolloutPanel() {
  const [st, setSt] = useState<PhoneRolloutStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const load = () => api.admin.phoneRollout().then(setSt).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);
  useAdminRefresh(load);
  if (!st) return <ErrorBox message={error} />;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

  async function start() {
    const again = !!st?.rollout;
    const ok = await swalConfirm({
      title: again ? "Move the deadline?" : "Start the rollout?",
      text: `Existing users must verify their mobile number within ${st?.grace_days} days; they can skip until then. ${
        st?.pending_existing
      } of them will get an email about it.`,
      confirmText: again ? "Move deadline and email" : "Start and email them",
      cancelText: "Cancel",
      icon: "question",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.admin.startPhoneRollout(true);
      toast(
        r.email_configured
          ? `Deadline ${day(r.deadline)}. Emailing ${r.emails} user${r.emails === 1 ? "" : "s"}.`
          : `Deadline ${day(r.deadline)}. Job emails (Brevo) aren't set up, so no email was sent.`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border px-4 py-3 text-sm">
      <p className="font-semibold">
        Mobile number check ({st.channel === "whatsapp" ? "WhatsApp" : "SMS"}):{" "}
        {st.active
          ? st.dev_mode
            ? "on (dev mode: no message sent, codes below)"
            : "on"
          : st.sms_configured
            ? "off"
            : st.channel === "whatsapp"
              ? "waiting for MSG91 key + WhatsApp number & template"
              : "waiting for MSG91 key + template id"}
      </p>
      {!st.dev_allowed && (
        <p className="mt-1 text-muted">SMS dev mode can&apos;t run on the live site. Use test numbers here instead.</p>
      )}
      {st.test_numbers > 0 && (
        <p className="mt-1 text-muted">
          {st.test_numbers} test number{st.test_numbers === 1 ? "" : "s"}: no SMS, they take the test code
          {st.sms_configured ? "." : " (once MSG91 is set up, or with dev mode on)."}
        </p>
      )}
      {st.dev_mode && (
        <div className="mt-3 rounded-lg border border-border px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">Codes sent (not by SMS)</p>
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              Refresh
            </Button>
          </div>
          {st.outbox.length ? (
            <ul className="mt-1 space-y-1">
              {st.outbox.map((o) => (
                <li key={`${o.at}-${o.phone}-${o.code}`} className="flex justify-between gap-3 tabular-nums">
                  <span>{o.phone}</span>
                  <span className="font-semibold tracking-widest">{o.code}</span>
                  <span className="text-muted">{o.at.slice(11, 16)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-muted">No codes yet. Ask for one on the sign-up screen, then press Refresh.</p>
          )}
        </div>
      )}
      <p className="mt-1 text-muted">
        {st.verified_users} verified number{st.verified_users === 1 ? "" : "s"} · {st.pending_existing} existing user
        {st.pending_existing === 1 ? "" : "s"} without one
        {st.rollout ? ` · deadline ${day(st.rollout.deadline)}` : " · existing users can still skip (no deadline yet)"}
      </p>
      <Button size="sm" className="mt-3" onClick={start} loading={busy} disabled={!st.active}>
        {st.rollout ? "Move deadline and email again" : `Start: ${st.grace_days} days for existing users + email`}
      </Button>
      <div className="mt-2">
        <ErrorBox message={error} />
      </div>
    </div>
  );
}
