"use client";

import { Eye, Mail, Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { Select } from "@/components/Select";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { DirectEmailPreview, DirectEmailTemplate, DirectEmailTemplatesResponse } from "@/lib/types";

const CARD = "rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]";
const INPUT = "focus-ring h-10 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]";

const QUICK_PAGES = [
  { path: "", label: "No button" },
  { path: "/dashboard", label: "Dashboard (/dashboard)" },
  { path: "/score", label: "Resume (/score)" },
  { path: "/settings", label: "Role & cities (/settings)" },
  { path: "/jobs", label: "Jobs (/jobs)" },
  { path: "/tracker", label: "Tracker (/tracker)" },
  { path: "/account", label: "Sparks & account (/account)" },
  { path: "/chrome-extension", label: "Chrome extension" },
];

type Draft = Omit<DirectEmailTemplate, "id" | "updated_at">;

const BLANK: Draft = {
  name: "",
  subject: "",
  body: "Hi {name},\n\n",
  button_label: "",
  button_path: "",
  respect_consent: true,
};

const fail = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Comms -> Templates: reusable direct email templates used by Users -> Send email (backend agent/admin/users.py). */
export function AdminEmailTemplates() {
  const [data, setData] = useState<DirectEmailTemplatesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const toast = useToast();

  const load = useCallback(
    () =>
      api.admin
        .emailTemplates()
        .then((d) => (setData(d), setError(null)))
        .catch((e) => setError(fail(e))),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  async function remove(tpl: DirectEmailTemplate) {
    const ok = await swalConfirm({
      title: `Delete "${tpl.name}"?`,
      text: "This removes the template from the Send email dropdown. Previously sent emails aren't affected.",
      confirmText: "Delete",
    });
    if (!ok) return;
    try {
      await api.admin.deleteEmailTemplate(tpl.id);
      toast("Template deleted");
      void load();
    } catch (e) {
      toast(fail(e), "error");
    }
  }

  return (
    <div className="space-y-[14px]">
      <ErrorBox message={error} />
      {!data ? (
        !error && <Skeleton className="h-64 !rounded-[22px]" />
      ) : editing ? (
        <TemplateEditor
          key={editing.id ?? "new"}
          id={editing.id}
          initial={editing.draft}
          mergeTags={data.merge_tags}
          onClose={(saved) => {
            setEditing(null);
            if (saved) void load();
          }}
        />
      ) : (
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-[17px] font-semibold text-[var(--ink)]">
                <Mail className="h-4 w-4 text-[var(--accent)]" /> Email templates
              </h2>
              <p className="mt-1 text-[13px] text-[var(--grey)]">
                Reusable templates with dynamic user data ({data.merge_tags.slice(0, 5).map((t) => `{${t.key}}`).join(", ")}…). Pick them inside{" "}
                <Link href="/admin/users" className="font-semibold text-[var(--accent)] hover:underline">
                  Users → Send email
                </Link>
                .
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={() => setEditing({ id: null, draft: BLANK })}>
              <Plus className="h-4 w-4" /> New template
            </Button>
          </div>

          {data.templates.length === 0 ? (
            <p className="mt-5 text-[14px] text-[var(--grey)]">No saved templates yet. Create your first one above.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead className="border-y border-[var(--line)] text-[11.5px] text-[var(--grey)] uppercase">
                  <tr>
                    <th className="py-2.5 pr-3 font-medium">Template</th>
                    <th className="px-3 py-2.5 font-medium">Subject</th>
                    <th className="px-3 py-2.5 font-medium">Button</th>
                    <th className="px-3 py-2.5 font-medium">Default mode</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {data.templates.map((tpl) => (
                    <tr key={tpl.id} className="align-top">
                      <td className="py-3.5 pr-3">
                        <b className="text-[14px] text-[var(--ink)]">{tpl.name}</b>
                      </td>
                      <td className="px-3 py-3.5 text-[var(--grey)]">
                        <span className="line-clamp-1 max-w-[300px]" title={tpl.subject}>
                          {tpl.subject}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-[12.5px] text-[var(--grey)]">
                        {tpl.button_label ? `${tpl.button_label} (${tpl.button_path})` : "—"}
                      </td>
                      <td className="px-3 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            tpl.respect_consent
                              ? "bg-success-soft text-success"
                              : "bg-accent-soft text-accent"
                          }`}
                        >
                          {tpl.respect_consent ? "Opted-in only" : "Support notice"}
                        </span>
                      </td>
                      <td className="py-3.5 pl-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${tpl.name}`}
                            onClick={() =>
                              setEditing({
                                id: tpl.id,
                                draft: {
                                  name: tpl.name,
                                  subject: tpl.subject,
                                  body: tpl.body,
                                  button_label: tpl.button_label,
                                  button_path: tpl.button_path,
                                  respect_consent: tpl.respect_consent,
                                },
                              })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${tpl.name}`}
                            onClick={() => void remove(tpl)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function TemplateEditor({
  id,
  initial,
  mergeTags,
  onClose,
}: {
  id: string | null;
  initial: Draft;
  mergeTags: { key: string; label: string }[];
  onClose: (saved: boolean) => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [preview, setPreview] = useState<DirectEmailPreview | null>(null);
  const [busy, setBusy] = useState<"save" | "preview" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const patch = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((x) => ({ ...x, [k]: v }));
  };

  async function save() {
    setError(null);
    setBusy("save");
    try {
      if (id) await api.admin.updateEmailTemplate(id, d);
      else await api.admin.createEmailTemplate(d);
      toast(id ? "Template updated" : "Template created");
      onClose(true);
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(null);
    }
  }

  async function loadPreview() {
    setError(null);
    setBusy("preview");
    try {
      setPreview(
        await api.admin.previewEmailTemplate({
          subject: d.subject,
          body: d.body,
          button_label: d.button_label,
          button_path: d.button_path,
          respect_consent: d.respect_consent,
        }),
      );
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(null);
    }
  }

  const canSave =
    d.name.trim().length >= 2 &&
    d.subject.trim().length >= 2 &&
    d.body.trim().length >= 2 &&
    Boolean(d.button_label.trim()) === Boolean(d.button_path.trim());

  return (
    <div className="grid items-start gap-[14px] xl:grid-cols-2">
      <section className={`${CARD} space-y-4`}>
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-semibold text-[var(--ink)]">{id ? "Edit template" : "New template"}</h2>
          <Button size="sm" variant="ghost" onClick={() => onClose(false)}>
            <X className="h-4 w-4" /> Close
          </Button>
        </div>

        <div>
          <label htmlFor="tpl-name" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
            Template name
          </label>
          <input
            id="tpl-name"
            maxLength={80}
            value={d.name}
            onChange={(e) => patch("name", e.target.value)}
            placeholder="e.g. Add resume reminder"
            className={INPUT}
          />
        </div>

        <div>
          <span className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Default sending mode</span>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => patch("respect_consent", true)}
              className={`focus-ring rounded-xl border-[1.5px] p-3 text-left ${
                d.respect_consent ? "border-[var(--accent)] bg-[var(--accent-soft)]/50" : "border-[var(--line)]"
              }`}
            >
              <b className="block text-[13px]">Opted-in only</b>
              <span className="text-[11.5px] text-[var(--grey)]">Tips / reminders with unsubscribe link</span>
            </button>
            <button
              type="button"
              onClick={() => patch("respect_consent", false)}
              className={`focus-ring rounded-xl border-[1.5px] p-3 text-left ${
                !d.respect_consent ? "border-[var(--accent)] bg-[var(--accent-soft)]/50" : "border-[var(--line)]"
              }`}
            >
              <b className="block text-[13px]">Support / account notice</b>
              <span className="text-[11.5px] text-[var(--grey)]">Account help, billing, direct replies</span>
            </button>
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--grey)] uppercase">Insert dynamic tag into message</span>
          <div className="flex flex-wrap gap-1.5">
            {mergeTags.map((tag) => (
              <button
                key={tag.key}
                type="button"
                title={tag.label}
                onClick={() => patch("body", `${d.body}{${tag.key}}`)}
                className="rounded-md bg-[var(--surface-2)] px-2 py-1 text-[11.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
              >
                + {`{${tag.key}}`}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="tpl-subject" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
            Subject
          </label>
          <input
            id="tpl-subject"
            maxLength={150}
            value={d.subject}
            onChange={(e) => patch("subject", e.target.value)}
            placeholder="{name}, your {role} matches are ready"
            className={INPUT}
          />
        </div>

        <div>
          <label htmlFor="tpl-body" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
            Message
          </label>
          <textarea
            id="tpl-body"
            rows={7}
            maxLength={4000}
            value={d.body}
            onChange={(e) => patch("body", e.target.value)}
            className={`${INPUT} !h-auto py-2.5`}
          />
          <p className="mt-1 text-[11.5px] text-[var(--grey)]">Empty line = new paragraph, <code>- </code> = bullet list.</p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label htmlFor="tpl-btn-label" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">
              Button label <span className="font-normal text-[var(--grey)]">(optional)</span>
            </label>
            <input
              id="tpl-btn-label"
              maxLength={40}
              value={d.button_label}
              onChange={(e) => patch("button_label", e.target.value)}
              placeholder="Upload resume"
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="tpl-btn-path" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">
              Button link / page
            </label>
            <Select
              id="tpl-btn-path"
              value={QUICK_PAGES.some((p) => p.path === d.button_path) ? d.button_path : "__custom"}
              onChange={(e) => {
                if (e.target.value !== "__custom") patch("button_path", e.target.value);
              }}
              className={INPUT}
            >
              {QUICK_PAGES.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.label}
                </option>
              ))}
              <option value="__custom">Custom URL / path</option>
            </Select>
          </div>
        </div>
        {(!QUICK_PAGES.some((p) => p.path === d.button_path) || d.button_path.startsWith("https://")) && (
          <input
            maxLength={500}
            value={d.button_path}
            onChange={(e) => patch("button_path", e.target.value)}
            placeholder="/score or https://..."
            className={INPUT}
          />
        )}

        <ErrorBox message={error} />

        <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
          <Button variant="primary" size="sm" loading={busy === "save"} disabled={!canSave} onClick={() => void save()}>
            Save template
          </Button>
          <Button size="sm" loading={busy === "preview"} onClick={() => void loadPreview()}>
            <Eye className="h-3.5 w-3.5" /> Preview branded HTML
          </Button>
        </div>
      </section>

      <section className={CARD}>
        <h2 className="text-[17px] font-semibold text-[var(--ink)]">Branded HTML Preview</h2>
        {!preview ? (
          <p className="mt-2 text-[13px] text-[var(--grey)]">
            Click <b>Preview branded HTML</b> to see how this template renders inside the real ApplyAlter email shell using
            sample dynamic user data.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            <p className="text-[12px] text-[var(--grey)]">
              Sample values:{" "}
              <span className="text-[var(--ink)]">
                {Object.entries(preview.vars)
                  .slice(0, 6)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(" · ")}
              </span>
            </p>
            <iframe
              title="Template HTML preview"
              sandbox=""
              srcDoc={preview.html}
              className="h-[600px] w-full rounded-xl border border-[var(--line)]"
            />
          </div>
        )}
      </section>
    </div>
  );
}
