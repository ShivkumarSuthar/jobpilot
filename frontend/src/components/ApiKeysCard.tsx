"use client";

import { CheckCircle2, ExternalLink, Eye, EyeOff, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { swalConfirm } from "./Toast";
import { Button, ErrorBox } from "./ui";

/* Key input row, used by the admin page for platform API keys. */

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
            <Button
              size="sm"
              variant="danger"
              loading={busy === "remove"}
              onClick={async () => {
                const ok = await swalConfirm({
                  title: `Remove ${title}?`,
                  text: "Features that depend on this key will stop until another key is saved.",
                  confirmText: "Remove",
                });
                if (ok) void run("remove", onRemove);
              }}
            >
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
      {error && (
        <div className="mt-2">
          <ErrorBox message={error} />
        </div>
      )}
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
          ApplyAlter login password here, and offered to "save the password" after a key was saved. A text field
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
