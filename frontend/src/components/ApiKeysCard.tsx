"use client";

import { CheckCircle2, ExternalLink, Eye, EyeOff, KeyRound, Lock, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import type { KeyStatus, Stats } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, Card, Skeleton } from "./ui";

export function ApiKeysCard() {
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.keys().then(setStatus).catch(() => {});
  }, []);

  // Re-check billing after the user adds or removes a key (own key -> no platform limits).
  useEffect(() => {
    api.stats().then(setStats).catch(() => {});
  }, [status]);

  const lim = stats?.limits;

  return (
    <Card>
      <div id="keys" className="mb-5 flex scroll-mt-24 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <KeyRound className="h-[18px] w-[18px]" />
        </span>
        <div>
          <h2 className="text-[15px] font-semibold">API keys</h2>
          <p className="text-sm text-muted">
            {stats?.ai_billing === "platform"
              ? "Optional: AI is already included for you. Add your own key for unlimited use; you then pay the provider directly."
              : "Add a Gemini or Claude key to turn on AI scoring, tailored resumes and cover letters. You pay the provider directly."}{" "}
            Keys are encrypted and never shown again in full.
          </p>
        </div>
      </div>

      {stats?.ai_billing === "platform" && lim && (
        <div className="mb-4 rounded-xl border border-neutral-500/30 bg-neutral-500/5 px-4 py-3 text-sm">
          <b>AI is included</b> — no key needed.{" "}
          {lim.applies ? (
            <span className="text-muted">
              Daily allowance: {lim.run_limit} AI runs and {lim.kit_limit} application kits (used today: {lim.runs_today}{" "}
              runs, {lim.kits_today} kits).
            </span>
          ) : (
            <span className="text-muted">No daily limits on your account.</span>
          )}
        </div>
      )}

      {!status ? (
        <div className="space-y-3">
          <Skeleton className="h-24 !rounded-xl" />
          <Skeleton className="h-24 !rounded-xl" />
        </div>
      ) : (
        <div className="space-y-4">
          <KeyRow
            title="Gemini API key"
            tag={{ label: "Free", tone: "good" }}
            help="Free AI scoring and cover letters from Google AI Studio. Daily limits apply. On the free tier Google may use what you send (resume, job text) to improve its products."
            link={{ href: "https://aistudio.google.com/apikey", label: "Get a free key" }}
            state={status.gemini}
            fields={[{ name: "gemini_key", placeholder: "AIza...", secret: true }]}
            onSave={async (v) => {
              setStatus(await api.saveKeys({ gemini_key: v.gemini_key }));
              toast("Gemini key verified and saved");
            }}
            onRemove={async () => {
              setStatus(await api.saveKeys({ gemini_key: "" }));
              toast("Gemini key removed", "info");
            }}
          />
          <KeyRow
            title="Claude API key"
            tag={{ label: "Paid", tone: "neutral" }}
            help="Optional. Higher quality, pay-as-you-go from Anthropic."
            link={{ href: "https://console.anthropic.com/settings/keys", label: "Get a key" }}
            state={status.anthropic}
            fields={[{ name: "anthropic_key", placeholder: "sk-ant-...", secret: true }]}
            onSave={async (v) => {
              const s = await api.saveKeys({ anthropic_key: v.anthropic_key });
              setStatus(s);
              toast("Claude key verified and saved");
            }}
            onRemove={async () => {
              setStatus(await api.saveKeys({ anthropic_key: "" }));
              toast("Claude key removed", "info");
            }}
          />
          <KeyRow
            title="Adzuna keys"
            help="Optional, free. Adds jobs from Indian cities (Bangalore, Pune, Jaipur...)."
            link={{ href: "https://developer.adzuna.com/signup", label: "Get free keys" }}
            state={status.adzuna}
            fields={[
              { name: "adzuna_app_id", placeholder: "App ID" },
              { name: "adzuna_app_key", placeholder: "App Key", secret: true },
            ]}
            onSave={async (v) => {
              setStatus(await api.saveKeys({ adzuna_app_id: v.adzuna_app_id, adzuna_app_key: v.adzuna_app_key }));
              toast("Adzuna keys saved");
            }}
            onRemove={async () => {
              setStatus(await api.saveKeys({ adzuna_app_id: "", adzuna_app_key: "" }));
              toast("Adzuna keys removed", "info");
            }}
          />
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" /> Stored encrypted on the server. Only used to call these services for you.
          </p>
        </div>
      )}
    </Card>
  );
}

type Field = { name: string; placeholder: string; secret?: boolean };

export function KeyRow({
  title,
  help,
  link,
  state,
  fields,
  tag,
  note,
  onSave,
  onRemove,
}: {
  title: string;
  help: string;
  link?: { href: string; label: string };
  state: { set: boolean; preview: string | null };
  fields: Field[];
  tag?: { label: string; tone: "good" | "neutral" };
  note?: string;
  onSave: (values: Record<string, string>) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(!state.set);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setEditing(!state.set), [state.set]);

  async function run(kind: "save" | "remove", fn: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      setValues({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  const complete = fields.every((f) => values[f.name]?.trim());

  return (
    <div className={`rounded-xl border p-4 transition ${state.set ? "border-neutral-500/30 bg-neutral-500/5" : "border-border"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            {title}
            {tag && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  tag.tone === "good"
                    ? "bg-neutral-500/15 text-neutral-700 dark:text-neutral-300"
                    : "bg-surface-2 text-muted"
                }`}
              >
                {tag.label}
              </span>
            )}
          </p>
          <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted">{help}</p>
          {note && <p className="mt-1 text-xs font-medium text-neutral-700 dark:text-neutral-300">{note}</p>}
        </div>
        {link && (
          <a href={link.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
            {link.label} <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      {state.set && !editing ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 font-mono text-sm">
            <CheckCircle2 className="h-4 w-4 text-neutral-500" />
            {state.preview}
          </span>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setEditing(true)}>
              Replace
            </Button>
            <Button size="sm" variant="danger" loading={busy === "remove"} onClick={() => run("remove", onRemove)}>
              <Trash2 className="h-3.5 w-3.5" /> Remove
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="mt-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete) run("save", () => onSave(values));
          }}
        >
          {fields.map((f) => (
            <SecretInput
              key={f.name}
              secret={!!f.secret}
              placeholder={f.placeholder}
              value={values[f.name] ?? ""}
              onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
            />
          ))}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" loading={busy === "save"} disabled={!complete}>
              {busy === "save" ? "Checking..." : "Save"}
            </Button>
            {state.set && (
              <Button type="button" variant="ghost" onClick={() => (setEditing(false), setError(null))}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">{error}</p>}
    </div>
  );
}

function SecretInput({
  value,
  onChange,
  placeholder,
  secret,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  secret: boolean;
}): ReactNode {
  const [show, setShow] = useState(false);
  const masked = secret && !show;
  return (
    <div className="relative flex-1">
      {/* Not type="password": browsers ignore autocomplete="off" on password fields, filled in the user's saved
          JobPilot login password here, and offered to "save the password" after a key was saved. A text field
          masked with CSS gets neither; password managers are told to skip it too. */}
      <input
        type="text"
        name={`api-key-${placeholder.replace(/\W+/g, "").toLowerCase() || "value"}`}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore=""
        data-lpignore="true"
        data-bwignore=""
        data-form-type="other"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={masked ? ({ WebkitTextSecurity: "disc" } as React.CSSProperties) : undefined}
        className="focus-ring h-10 w-full rounded-xl border border-border bg-background px-3.5 pr-10 font-mono text-sm placeholder:font-sans placeholder:text-muted/70 focus:border-accent"
      />
      {secret && (
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="absolute top-1/2 right-3 -translate-y-1/2 text-muted hover:text-foreground"
          aria-label={show ? "Hide" : "Show"}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}
