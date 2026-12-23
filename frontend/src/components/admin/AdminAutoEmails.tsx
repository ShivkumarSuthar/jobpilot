"use client";

import { Eye, Plus, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { Select } from "@/components/Select";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AutoEmailDraft, AutoEmailList, AutoEmailRule, StuckUsers } from "@/lib/types";

const CARD = "rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]";
const INPUT = "focus-ring h-10 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]";
const BLANK: AutoEmailDraft = {
  name: "",
  conditions: [{ key: "no_resume", value: null }],
  after_days: 1,
  new_only: true,
  subject: "",
  body: "Hi {name},\n\n",
  button_label: "",
  button_path: "",
  reasons: [],
};
const fail = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Admin -> Auto emails: where people stop, and the emails that go out by themselves (backend agent/auto_emails.py). */
export function AdminAutoEmails() {
  const [data, setData] = useState<AutoEmailList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: number | null; draft: AutoEmailDraft } | null>(null);
  const toast = useToast();
  const load = useCallback(
    () => api.admin.autoEmails().then((d) => (setData(d), setError(null)), (e) => setError(fail(e))),
    [],
  );
  useEffect(() => void load(), [load]);
  useAdminRefresh(load);

  async function flip(r: AutoEmailRule) {
    if (!r.enabled) {
      const ok = await swalConfirm({
        title: `Switch on "${r.name}"?`,
        text: r.new_only
          ? "It goes only to people who sign up from now on and agreed to these emails."
          : "It also goes to people who signed up earlier, if they agreed to these emails.",
        confirmText: "Switch on",
        icon: "question",
      });
      if (!ok) return;
    }
    try {
      await api.admin.switchAutoEmail(r.id, !r.enabled);
      toast(r.enabled ? "Switched off" : "Switched on");
      void load();
    } catch (e) {
      toast(fail(e), "error");
    }
  }

  async function remove(r: AutoEmailRule) {
    const ok = await swalConfirm({
      title: `Delete "${r.name}"?`,
      text: "Its numbers and the answers people gave are deleted too. To keep them, switch it off instead.",
      confirmText: "Delete",
    });
    if (!ok) return;
    try {
      await api.admin.deleteAutoEmail(r.id);
      void load();
    } catch (e) {
      toast(fail(e), "error");
    }
  }

  return (
    <div className="space-y-[14px]">
      <StuckCard />
      <ErrorBox message={error} />
      {!data ? (
        !error && <Skeleton className="h-64 !rounded-[22px]" />
      ) : editing ? (
        <Editor
          key={editing.id ?? "new"}
          data={data}
          id={editing.id}
          start={editing.draft}
          onClose={(saved) => {
            setEditing(null);
            if (saved) void load();
          }}
        />
      ) : (
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--ink)]">Auto emails</h2>
              <p className="mt-1 text-[13px] text-[var(--grey)]">
                {data.agreed} of {data.people} users agreed to these emails and can get them. Each email reaches a person
                once, at most {data.limits.week} a week, {data.limits.from_hour} AM to {data.limits.to_hour - 12} PM.
              </p>
            </div>
            <Button variant="primary" onClick={() => setEditing({ id: null, draft: BLANK })}>
              <Plus className="h-4 w-4" /> New email
            </Button>
          </div>
          {!data.email_configured && (
            <p className="mt-3 rounded-xl bg-[var(--surface-2)] p-3 text-[13px]">
              General emails (Brevo) aren&apos;t set up, so nothing can be sent yet.{" "}
              <Link href="/admin/settings/email" className="font-semibold underline">Open Email settings</Link>
            </p>
          )}
          {data.rules.length === 0 && <p className="mt-4 text-[14px] text-[var(--grey)]">No emails yet.</p>}
          <ul className="mt-4">
            {data.rules.map((r) => (
              <li key={r.id} className="border-t border-[var(--line)] py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-[260px]">
                    <b className="text-[15px] text-[var(--ink)]">{r.name}</b>
                    <p className="mt-0.5 text-[13px] text-[var(--grey)]">
                      {r.conditions.map((c) => conditionText(data, c)).join(" + ")} · from day {r.after_days} after sign-up
                      {r.new_only ? " · new sign-ups only" : ""}
                    </p>
                    <p className="mt-1 text-[13px] text-[var(--ink)]">
                      {r.sent} sent{r.sent > 0 && ` · ${r.moved_on} have since moved on`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant={r.enabled ? "soft" : "primary"} onClick={() => void flip(r)}>
                      {r.enabled ? "On · switch off" : "Off · switch on"}
                    </Button>
                    <Button size="sm" onClick={() => setEditing({ id: r.id, draft: toDraft(r) })}>Edit</Button>
                    <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => void remove(r)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                {r.answers.length > 0 && (
                  <div className="mt-3 rounded-xl bg-[var(--surface-2)] p-3 text-[13px]">
                    <b>What people answered</b>
                    {r.answers.map(([text, n]) => (
                      <div key={text} className="mt-1 flex justify-between gap-3"><span>{text}</span><b>{n}</b></div>
                    ))}
                    {r.notes.map((n) => (
                      <p key={n.user_id} className="mt-2 border-t border-[var(--line)] pt-2">
                        <Link href={`/admin/users?user=${n.user_id}`} className="font-semibold underline">{n.name}</Link>: {n.note}
                      </p>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {data && !editing && <ConsentCard text={data.consent_text} />}
    </div>
  );
}

function toDraft(r: AutoEmailRule): AutoEmailDraft {
  const { name, conditions, after_days, new_only, subject, body, button_label, button_path, reasons } = r;
  return { name, conditions, after_days, new_only, subject, body, button_label, button_path, reasons };
}

function conditionText(data: AutoEmailList, c: { key: string; value?: number | null }) {
  const def = data.conditions.find((x) => x.key === c.key);
  return def ? `${def.label}${def.unit ? ` ${c.value} ${def.unit}` : ""}` : c.key;
}

function StuckCard() {
  const [stage, setStage] = useState("");
  const [data, setData] = useState<StuckUsers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () => api.admin.stuckUsers(stage).then((d) => (setData(d), setError(null)), (e) => setError(fail(e))),
    [stage],
  );
  useEffect(() => void load(), [load]);
  useAdminRefresh(load);
  return (
    <section className={CARD}>
      <h2 className="text-[17px] font-semibold text-[var(--ink)]">Where people stop</h2>
      <p className="mt-1 mb-4 text-[13px] text-[var(--grey)]">Each user is counted once, at their first unfinished step. Click one to see who.</p>
      <ErrorBox message={error} />
      {!data && !error && <Skeleton className="h-24 !rounded-xl" />}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {data?.stages.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={stage === s.key}
            onClick={() => setStage(stage === s.key ? "" : s.key)}
            className={`focus-ring rounded-xl border-[1.5px] p-3 text-left ${stage === s.key ? "border-[var(--green)]" : "border-[var(--line)]"}`}
          >
            <span className="block text-[22px] font-semibold text-[var(--ink)] tabular-nums">{s.count}</span>
            <span className="text-[13px] text-[var(--grey)]">{s.label}</span>
          </button>
        ))}
      </div>
      {stage && data && (
        <ul className="mt-4 max-h-[360px] overflow-y-auto">
          {data.users.length === 0 && <li className="text-[13px] text-[var(--grey)]">Nobody here.</li>}
          {data.users.map((u) => (
            <li key={u.id} className="flex flex-wrap justify-between gap-x-4 border-t border-[var(--line)] py-2.5 text-[13px]">
              <span className="min-w-0 break-words">
                <Link href={`/admin/users?user=${u.id}`} className="font-semibold underline">{u.name}</Link> {u.email}
              </span>
              <span className="text-[var(--grey)]">
                joined {day(u.created_at)} · last here {day(u.last_seen_at)}{u.emails_ok ? "" : " · no permission to email"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ConsentCard({ text }: { text: string }) {
  const [value, setValue] = useState(text);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function save() {
    setBusy(true);
    try {
      await api.admin.saveSettings({ tips_consent_text: value });
      toast("Saved");
    } catch (e) {
      toast(fail(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={CARD}>
      <h2 className="text-[16px] font-semibold text-[var(--ink)]">The permission question</h2>
      <p className="mt-1 mb-3 text-[13px] text-[var(--grey)]">
        Shown beside the sign-up checkbox, on the dashboard and in Settings. Earlier answers keep the words people saw.
      </p>
      <div className="flex flex-wrap gap-2">
        <input className={`${INPUT} min-w-0 flex-1 basis-[280px]`} aria-label="Permission question" maxLength={200} value={value} onChange={(e) => setValue(e.target.value)} />
        <Button loading={busy} disabled={value.trim().length < 10} onClick={() => void save()}>Save</Button>
      </div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-[14px] font-semibold text-[var(--ink)]">
        {label} {hint && <span className="text-xs font-normal text-[var(--grey)]">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

function Editor({ data, id, start, onClose }: {
  data: AutoEmailList;
  id: number | null;
  start: AutoEmailDraft;
  onClose: (saved: boolean) => void;
}) {
  const [d, setD] = useState(start);
  const [preview, setPreview] = useState<{ subject: string; html: string; fits: number; can_email: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const set = <K extends keyof AutoEmailDraft>(k: K, v: AutoEmailDraft[K]) => (setD((x) => ({ ...x, [k]: v })), setPreview(null));
  const unused = data.conditions.filter((c) => !d.conditions.some((x) => x.key === c.key));

  async function act(what: string, fn: () => Promise<unknown>) {
    setBusy(what);
    try {
      await fn();
    } catch (e) {
      toast(fail(e), "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid items-start gap-[14px] xl:grid-cols-2">
      <section className={`${CARD} space-y-4`}>
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-semibold text-[var(--ink)]">{id ? "Edit email" : "New email"}</h2>
          <Button size="sm" variant="ghost" onClick={() => onClose(false)}><X className="h-4 w-4" /> Close</Button>
        </div>
        <Field label="Name" hint="only you see it">
          <input className={INPUT} aria-label="Name" maxLength={80} value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="Resume missing, day 1" />
        </Field>
        <Field label="Who gets it" hint="all of these must be true">
          <div className="space-y-2">
            {d.conditions.map((c, i) => {
              const def = data.conditions.find((x) => x.key === c.key);
              const change = (patch: Partial<typeof c>) => set("conditions", d.conditions.map((x, n) => (n === i ? { ...x, ...patch } : x)));
              return (
                <div key={c.key} className="flex items-center gap-2">
                  <Select className={INPUT} aria-label="Condition" value={c.key} onChange={(e) => change({ key: e.target.value, value: null })}>
                    {data.conditions.filter((x) => x.key === c.key || unused.includes(x)).map((x) => (
                      <option key={x.key} value={x.key}>{x.label}</option>
                    ))}
                  </Select>
                  {def?.unit && (
                    <>
                      <input type="number" min={1} aria-label={def.unit} className={`${INPUT} !w-20`} value={c.value ?? ""} onChange={(e) => change({ value: Number(e.target.value) || null })} />
                      <span className="text-[13px] text-[var(--grey)]">{def.unit}</span>
                    </>
                  )}
                  {d.conditions.length > 1 && (
                    <Button size="sm" variant="ghost" aria-label="Remove condition" onClick={() => set("conditions", d.conditions.filter((_, n) => n !== i))}><X className="h-4 w-4" /></Button>
                  )}
                </div>
              );
            })}
            {unused.length > 0 && d.conditions.length < 8 && (
              <Button size="sm" variant="ghost" onClick={() => set("conditions", [...d.conditions, { key: unused[0].key, value: null }])}><Plus className="h-4 w-4" /> Add a condition</Button>
            )}
          </div>
        </Field>
        <Field label="When">
          <div className="flex items-center gap-2 text-[14px]">
            From day
            <input type="number" min={0} max={365} aria-label="Days after sign-up" className={`${INPUT} !w-20`} value={d.after_days} onChange={(e) => set("after_days", Number(e.target.value))} />
            after sign-up
          </div>
          <label className="mt-2 flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={d.new_only} onChange={(e) => set("new_only", e.target.checked)} />
            Only people who sign up after I switch it on
          </label>
        </Field>
        <Field label="Subject" hint="{name} and {sparks} are filled in">
          <input className={INPUT} aria-label="Subject" maxLength={120} value={d.subject} onChange={(e) => set("subject", e.target.value)} />
        </Field>
        <Field label="Text" hint={'an empty line starts a new paragraph, "- " makes a list'}>
          <textarea className={`${INPUT} !h-40 py-2`} aria-label="Text" maxLength={2000} value={d.body} onChange={(e) => set("body", e.target.value)} />
        </Field>
        <Field label="Button" hint="optional">
          <div className="grid gap-2 sm:grid-cols-2">
            <input className={INPUT} aria-label="Button text" maxLength={40} placeholder="Add my resume" value={d.button_label} onChange={(e) => set("button_label", e.target.value)} />
            <Select className={INPUT} aria-label="Button opens" value={d.button_path} onChange={(e) => set("button_path", e.target.value)}>
              <option value="">Opens…</option>
              {d.button_path && !data.pages.some((p) => p.path === d.button_path) && <option value={d.button_path}>{d.button_path}</option>}
              {data.pages.map((p) => <option key={p.path} value={p.path}>{p.label}</option>)}
            </Select>
          </div>
        </Field>
        <Field label="Answers to click" hint="optional, to ask people why (up to 6)">
          <div className="space-y-2">
            {d.reasons.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input className={INPUT} aria-label={`Answer ${i + 1}`} maxLength={60} value={r} onChange={(e) => set("reasons", d.reasons.map((x, n) => (n === i ? e.target.value : x)))} />
                <Button size="sm" variant="ghost" aria-label="Remove answer" onClick={() => set("reasons", d.reasons.filter((_, n) => n !== i))}><X className="h-4 w-4" /></Button>
              </div>
            ))}
            {d.reasons.length < 6 && <Button size="sm" variant="ghost" onClick={() => set("reasons", [...d.reasons, ""])}><Plus className="h-4 w-4" /> Add an answer</Button>}
          </div>
        </Field>
        <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
          <Button variant="primary" loading={busy === "save"} onClick={() => void act("save", async () => {
            await api.admin.saveAutoEmail(id, d);
            toast(id ? "Saved" : "Saved. It stays off until you switch it on.");
            onClose(true);
          })}>Save</Button>
          <Button loading={busy === "preview"} onClick={() => void act("preview", async () => setPreview(await api.admin.previewAutoEmail(d)))}><Eye className="h-4 w-4" /> Preview</Button>
          <Button loading={busy === "test"} onClick={() => void act("test", async () => toast(`Test sent to ${(await api.admin.testAutoEmail(d)).to}`))}><Send className="h-4 w-4" /> Send me a test</Button>
        </div>
      </section>
      <section className={CARD}>
        <h2 className="text-[17px] font-semibold text-[var(--ink)]">Preview</h2>
        {!preview ? (
          <p className="mt-2 text-[13px] text-[var(--grey)]">Press Preview to see the email and how many people fit.</p>
        ) : (
          <>
            <p className="mt-2 mb-3 text-[14px]">
              <b>{preview.fits}</b> {preview.fits === 1 ? "person fits" : "people fit"} today, <b>{preview.can_email}</b> of them agreed to emails.
              {d.new_only && " With “only new sign-ups” on, none of them get it: it starts with the next sign-ups."}
            </p>
            {/* sandboxed: the admin's text is escaped by the server, and nothing in it may run here */}
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[640px] w-full rounded-xl border border-[var(--line)]" />
          </>
        )}
      </section>
    </div>
  );
}
