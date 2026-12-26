"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { ArrowUpRight, CheckCircle2, Eye, Pencil, Plus, Send, Trash2, X } from "lucide-react";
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
const STAGE_SHORT: Record<string, string> = {
  email: "No email confirm",
  phone: "No mobile number",
  resume: "No resume",
  role: "No role",
  action: "No job action",
  away: "Away 10d+",
  active: "Active",
};
const STAGE_CONDITION_KEYS: Record<string, string[]> = {
  phone: ["no_phone"],
  resume: ["no_resume"],
  role: ["no_role"],
  action: ["no_action", "never_tailored", "never_applied"],
  away: ["away"],
};
const fail = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Comms -> Auto emails: stage coverage, campaign KPIs, and automated email rules (backend agent/auto_emails.py). */
export function AdminAutoEmails() {
  const [data, setData] = useState<AutoEmailList | null>(null);
  const [stuck, setStuck] = useState<StuckUsers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: number | null; draft: AutoEmailDraft } | null>(null);
  const toast = useToast();

  const load = useCallback(
    () =>
      Promise.all([
        api.admin.autoEmails().then(setData),
        api.admin.stuckUsers("").then(setStuck),
      ]).then(
        () => setError(null),
        (e) => setError(fail(e)),
      ),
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

  const activeRules = data ? data.rules.filter((r) => r.enabled).length : 0;
  const totalSent = data ? data.rules.reduce((sum, r) => sum + r.sent, 0) : 0;
  const totalReplies = data ? data.rules.reduce((sum, r) => sum + r.answers.reduce((a, [, n]) => a + n, 0), 0) : 0;
  const coverageStages = stuck ? stuck.stages.filter((s) => s.key !== "active") : [];

  function stageCoverage(stageKey: string) {
    if (stageKey === "email") return { kind: "info" as const, label: "Needs confirm" };
    const keys = STAGE_CONDITION_KEYS[stageKey] ?? [];
    if (!data || !keys.length) return { kind: "gap" as const, label: "No rule" };
    const matches = data.rules.filter((r) => r.conditions.some((c) => keys.includes(c.key)));
    const on = matches.filter((r) => r.enabled).length;
    if (on > 0) return { kind: "on" as const, label: `${on} rule${on === 1 ? "" : "s"} ON` };
    if (matches.length > 0) return { kind: "off" as const, label: `${matches.length} rule OFF` };
    return { kind: "gap" as const, label: "No rule" };
  }

  return (
    <div className="space-y-[14px]">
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
        <>
          {/* 4 Campaign KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile
              label="Reachable opted-in"
              value={data.agreed.toLocaleString("en-IN")}
              sub={`of ${data.people.toLocaleString("en-IN")} active users`}
            />
            <KpiTile label="Active rules" value={String(activeRules)} sub={`${data.rules.length} total rules`} />
            <KpiTile label="Total sent" value={totalSent.toLocaleString("en-IN")} sub={`Max ${data.limits.week}/wk per user`} />
            <KpiTile label="Replies" value={totalReplies.toLocaleString("en-IN")} sub="One-click answers" />
          </div>

          {/* Stage coverage bar linking directly to Users table (?stage=) */}
          {coverageStages.length > 0 && (
            <section className={CARD}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--ink)]">Stage coverage</h2>
                  <p className="mt-0.5 text-[12.5px] text-[var(--grey)]">
                    Click any stage to open those users and send a direct email.
                  </p>
                </div>
                <Link
                  href="/admin/users"
                  className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--accent)] hover:underline"
                >
                  Open Users <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="mt-3.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                {coverageStages.map((s) => {
                  const cov = stageCoverage(s.key);
                  return (
                    <Link
                      key={s.key}
                      href={`/admin/users?stage=${encodeURIComponent(s.key)}`}
                      className="focus-ring group rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3 transition hover:border-[var(--accent)] hover:bg-[var(--surface-2)]/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[22px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">
                          {s.count.toLocaleString("en-IN")}
                        </span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-[var(--grey)] opacity-0 transition group-hover:opacity-100" />
                      </div>
                      <span className="mt-1.5 block truncate text-[12.5px] font-medium text-[var(--ink)]" title={s.label}>
                        {STAGE_SHORT[s.key] ?? s.label}
                      </span>
                      <span
                        className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          cov.kind === "on"
                            ? "bg-success-soft text-success"
                            : cov.kind === "gap"
                              ? "bg-warning-soft text-warning"
                              : "bg-[var(--surface-2)] text-[var(--grey)]"
                        }`}
                      >
                        {cov.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {/* Rules Table */}
          <section className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-[17px] font-semibold text-[var(--ink)]">Auto email rules</h2>
                  {data.email_configured ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-success">
                      <CheckCircle2 className="h-3 w-3" /> Brevo connected
                    </span>
                  ) : (
                    <Link
                      href="/admin/settings/email"
                      className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-warning hover:underline"
                    >
                      Brevo not set up · Configure
                    </Link>
                  )}
                </div>
                <p className="mt-1 text-[13px] text-[var(--grey)]">
                  Each email goes once per opted-in user, {data.limits.from_hour} AM–{data.limits.to_hour - 12} PM IST, at most{" "}
                  {data.limits.week}/week. Permission wording lives in{" "}
                  <Link href="/admin/settings/email" className="font-semibold text-[var(--accent)] hover:underline">
                    Settings → Email
                  </Link>
                  .
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={() => setEditing({ id: null, draft: BLANK })}>
                <Plus className="h-4 w-4" /> New rule
              </Button>
            </div>

            {data.rules.length === 0 ? (
              <p className="mt-4 text-[14px] text-[var(--grey)]">No rules yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-[13px]">
                  <thead className="border-y border-[var(--line)] text-[11.5px] text-[var(--grey)] uppercase">
                    <tr>
                      <th className="py-2.5 pr-3 font-medium">Email</th>
                      <th className="px-3 py-2.5 font-medium">Who &amp; When</th>
                      <th className="px-3 py-2.5 text-right font-medium">Sent</th>
                      <th className="px-3 py-2.5 text-right font-medium">Replies</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {data.rules.map((r) => {
                      const replies = r.answers.reduce((sum, [, n]) => sum + n, 0);
                      return (
                        <tr key={r.id} className="align-top">
                          <td className="py-3.5 pr-3">
                            <b className="block text-[14px] text-[var(--ink)]">{r.name}</b>
                            <span className="mt-0.5 block max-w-[260px] truncate text-[12px] text-[var(--grey)]" title={r.subject}>
                              {r.subject}
                            </span>
                            {r.answers.length > 0 && (
                              <details className="mt-2 rounded-lg bg-[var(--surface-2)] px-2.5 py-1.5 text-[12px]">
                                <summary className="cursor-pointer font-semibold text-[var(--ink)]">
                                  View answers ({replies})
                                </summary>
                                <div className="mt-1.5 space-y-1">
                                  {r.answers.map(([text, n]) => (
                                    <div key={text} className="flex justify-between gap-3">
                                      <span>{text}</span>
                                      <b className="tabular-nums">{n}</b>
                                    </div>
                                  ))}
                                  {r.notes.map((n) => (
                                    <p key={n.user_id} className="border-t border-[var(--line)] pt-1.5">
                                      <Link href={`/admin/users?user=${n.user_id}`} className="font-semibold underline">
                                        {n.name}
                                      </Link>
                                      : {n.note}
                                    </p>
                                  ))}
                                </div>
                              </details>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-[12.5px] text-[var(--grey)]">
                            <span className="block text-[var(--ink)]">
                              {r.conditions.map((c) => conditionText(data, c)).join(" + ")}
                            </span>
                            <span className="mt-0.5 block">
                              Day {r.after_days}+ · {r.new_only ? "new sign-ups only" : "all opted-in users"}
                            </span>
                          </td>
                          <td className="px-3 py-3.5 text-right tabular-nums">
                            <b className="text-[var(--ink)]">{r.sent}</b>
                            {r.sent > 0 && (
                              <span className="block text-[11.5px] text-[var(--grey)]">{r.moved_on} moved on</span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-right tabular-nums text-[var(--ink)]">{replies}</td>
                          <td className="px-3 py-3.5">
                            <AsyncButton
                              type="button"
                              role="switch"
                              aria-checked={r.enabled}
                              aria-label={`${r.enabled ? "Switch off" : "Switch on"} ${r.name}`}
                              onClick={() => flip(r)}
                              className={`focus-ring inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition ${
                                r.enabled
                                  ? "bg-success-soft text-success hover:opacity-85"
                                  : "bg-[var(--surface-2)] text-[var(--grey)] hover:text-[var(--ink)]"
                              }`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${r.enabled ? "bg-success" : "bg-[var(--grey)]/60"}`}
                                aria-hidden="true"
                              />
                              {r.enabled ? "On" : "Off"}
                            </AsyncButton>
                          </td>
                          <td className="py-3.5 pl-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Edit ${r.name}`}
                                onClick={() => setEditing({ id: r.id, draft: toDraft(r) })}
                              >
                                <Pencil className="h-3.5 w-3.5" /> Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Delete ${r.name}`}
                                onClick={() => remove(r)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** Mounted under Settings -> Email so Comms -> Auto emails stays focused on campaigns & rules. */
export function EmailConsentCard() {
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.admin
      .autoEmails()
      .then((d) => (setValue(d.consent_text), setError(null)))
      .catch((e) => setError(fail(e)));
  }, []);

  async function save() {
    if (value === null) return;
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
      <h2 className="text-[16px] font-semibold text-[var(--ink)]">Reminder email permission wording</h2>
      <p className="mt-1 mb-3 text-[13px] text-[var(--grey)]">
        Shown beside the sign-up checkbox, on the dashboard, and in user Settings. Earlier answers keep the exact wording
        people saw when they opted in.
      </p>
      <ErrorBox message={error} />
      {value === null ? (
        !error && <Skeleton className="h-10 !rounded-xl" />
      ) : (
        <div className="flex flex-wrap gap-2">
          <input
            className={`${INPUT} min-w-0 flex-1 basis-[280px]`}
            aria-label="Permission question"
            maxLength={200}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button loading={busy} disabled={value.trim().length < 10} onClick={() => void save()}>
            Save
          </Button>
        </div>
      )}
    </section>
  );
}

function KpiTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
      <span className="text-[12px] font-medium text-[var(--grey)]">{label}</span>
      <p className="mt-1 text-[23px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">{value}</p>
      <span className="mt-1.5 block text-[11.5px] text-[var(--grey)]">{sub}</span>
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

function Editor({
  data,
  id,
  start,
  onClose,
}: {
  data: AutoEmailList;
  id: number | null;
  start: AutoEmailDraft;
  onClose: (saved: boolean) => void;
}) {
  const [d, setD] = useState(start);
  const [preview, setPreview] = useState<{ subject: string; html: string; fits: number; can_email: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const set = <K extends keyof AutoEmailDraft>(k: K, v: AutoEmailDraft[K]) => (
    setD((x) => ({ ...x, [k]: v })),
    setPreview(null)
  );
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
          <Button size="sm" variant="ghost" onClick={() => onClose(false)}>
            <X className="h-4 w-4" /> Close
          </Button>
        </div>
        <Field label="Name" hint="only you see it">
          <input
            className={INPUT}
            aria-label="Name"
            maxLength={80}
            value={d.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Resume missing, day 1"
          />
        </Field>
        <Field label="Who gets it" hint="all of these must be true">
          <div className="space-y-2">
            {d.conditions.map((c, i) => {
              const def = data.conditions.find((x) => x.key === c.key);
              const change = (patch: Partial<typeof c>) =>
                set(
                  "conditions",
                  d.conditions.map((x, n) => (n === i ? { ...x, ...patch } : x)),
                );
              return (
                <div key={c.key} className="flex items-center gap-2">
                  <Select
                    className={INPUT}
                    aria-label="Condition"
                    value={c.key}
                    onChange={(e) => change({ key: e.target.value, value: null })}
                  >
                    {data.conditions
                      .filter((x) => x.key === c.key || unused.includes(x))
                      .map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                  </Select>
                  {def?.unit && (
                    <>
                      <input
                        type="number"
                        min={1}
                        aria-label={def.unit}
                        className={`${INPUT} !w-20`}
                        value={c.value ?? ""}
                        onChange={(e) => change({ value: Number(e.target.value) || null })}
                      />
                      <span className="text-[13px] text-[var(--grey)]">{def.unit}</span>
                    </>
                  )}
                  {d.conditions.length > 1 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Remove condition"
                      onClick={() =>
                        set(
                          "conditions",
                          d.conditions.filter((_, n) => n !== i),
                        )
                      }
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              );
            })}
            {unused.length > 0 && d.conditions.length < 8 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => set("conditions", [...d.conditions, { key: unused[0].key, value: null }])}
              >
                <Plus className="h-4 w-4" /> Add a condition
              </Button>
            )}
          </div>
        </Field>
        <Field label="When">
          <div className="flex items-center gap-2 text-[14px]">
            From day
            <input
              type="number"
              min={0}
              max={365}
              aria-label="Days after sign-up"
              className={`${INPUT} !w-20`}
              value={d.after_days}
              onChange={(e) => set("after_days", Number(e.target.value))}
            />
            after sign-up
          </div>
          <label className="mt-2 flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={d.new_only} onChange={(e) => set("new_only", e.target.checked)} />
            Only people who sign up after I switch it on
          </label>
        </Field>
        <Field label="Subject" hint="{name} and {sparks} are filled in">
          <input
            className={INPUT}
            aria-label="Subject"
            maxLength={120}
            value={d.subject}
            onChange={(e) => set("subject", e.target.value)}
          />
        </Field>
        <Field label="Text" hint={'an empty line starts a new paragraph, "- " makes a list'}>
          <textarea
            className={`${INPUT} !h-40 py-2`}
            aria-label="Text"
            maxLength={2000}
            value={d.body}
            onChange={(e) => set("body", e.target.value)}
          />
        </Field>
        <Field label="Button" hint="optional">
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              className={INPUT}
              aria-label="Button text"
              maxLength={40}
              placeholder="Add my resume"
              value={d.button_label}
              onChange={(e) => set("button_label", e.target.value)}
            />
            <Select
              className={INPUT}
              aria-label="Button opens"
              value={d.button_path}
              onChange={(e) => set("button_path", e.target.value)}
            >
              <option value="">Opens…</option>
              {d.button_path && !data.pages.some((p) => p.path === d.button_path) && (
                <option value={d.button_path}>{d.button_path}</option>
              )}
              {data.pages.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.label}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label="Answers to click" hint="optional, to ask people why (up to 6)">
          <div className="space-y-2">
            {d.reasons.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input
                  className={INPUT}
                  aria-label={`Answer ${i + 1}`}
                  maxLength={60}
                  value={r}
                  onChange={(e) =>
                    set(
                      "reasons",
                      d.reasons.map((x, n) => (n === i ? e.target.value : x)),
                    )
                  }
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Remove answer"
                  onClick={() =>
                    set(
                      "reasons",
                      d.reasons.filter((_, n) => n !== i),
                    )
                  }
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {d.reasons.length < 6 && (
              <Button size="sm" variant="ghost" onClick={() => set("reasons", [...d.reasons, ""])}>
                <Plus className="h-4 w-4" /> Add an answer
              </Button>
            )}
          </div>
        </Field>
        <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
          <Button
            variant="primary"
            loading={busy === "save"}
            onClick={() =>
              void act("save", async () => {
                await api.admin.saveAutoEmail(id, d);
                toast(id ? "Saved" : "Saved. It stays off until you switch it on.");
                onClose(true);
              })
            }
          >
            Save
          </Button>
          <Button
            loading={busy === "preview"}
            onClick={() => void act("preview", async () => setPreview(await api.admin.previewAutoEmail(d)))}
          >
            <Eye className="h-4 w-4" /> Preview
          </Button>
          <Button
            loading={busy === "test"}
            onClick={() =>
              void act("test", async () => toast(`Test sent to ${(await api.admin.testAutoEmail(d)).to}`))
            }
          >
            <Send className="h-4 w-4" /> Send me a test
          </Button>
        </div>
      </section>
      <section className={CARD}>
        <h2 className="text-[17px] font-semibold text-[var(--ink)]">Preview</h2>
        {!preview ? (
          <p className="mt-2 text-[13px] text-[var(--grey)]">Press Preview to see the email and how many people fit.</p>
        ) : (
          <>
            <p className="mt-2 mb-3 text-[14px]">
              <b>{preview.fits}</b> {preview.fits === 1 ? "person fits" : "people fit"} today, <b>{preview.can_email}</b> of
              them agreed to emails.
              {d.new_only && " With “only new sign-ups” on, none of them get it: it starts with the next sign-ups."}
            </p>
            {/* sandboxed: the admin's text is escaped by the server, and nothing in it may run here */}
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={preview.html}
              className="h-[640px] w-full rounded-xl border border-[var(--line)]"
            />
          </>
        )}
      </section>
    </div>
  );
}
