"use client";

import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  Mail,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, Skeleton } from "@/components/ui";
import { AdminRefreshButton, useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { adminHref } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type {
  ContactMessage,
  ContactMessageStatus,
  ContactTopic,
  EmailStatus,
  PlatformSettings,
  TeamMember,
} from "@/lib/types";

const DEFAULT_TOPICS: ContactTopic[] = [
  { id: "account", label: "Account or login" },
  { id: "coins", label: "Sparks and payments" },
  { id: "refund", label: "Refund" },
  { id: "extension", label: "Chrome extension" },
  { id: "privacy", label: "Privacy or my data" },
  { id: "careers", label: "Careers / role application" },
  { id: "other", label: "Something else" },
];

const DEFAULT_HOURS = "Mon-Sat, 10 AM - 7 PM IST";
const DEFAULT_RESPONSE_TIME = "We answer within 2 working days.";
const DEFAULT_INTRO =
  "Questions about your account, sparks and payments, refunds, the Chrome extension, privacy or deleting your data: write to us. We read every message.";
const DEFAULT_FORM_TITLE = "Send us a message";

const INPUT = "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-accent";

function slugifyTopicId(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      <span>{label}</span>
      {children}
      {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function AdminContactManager() {
  const toast = useToast();
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [emailStatus, setEmailStatus] = useState<EmailStatus | null>(null);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [counts, setCounts] = useState<Record<ContactMessageStatus | "all", number>>({
    new: 0,
    replied: 0,
    archived: 0,
    all: 0,
  });
  const [statusFilter, setStatusFilter] = useState<ContactMessageStatus | "">("");
  const [loading, setLoading] = useState(true);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [inboxRefreshedAt, setInboxRefreshedAt] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTopicLabel, setNewTopicLabel] = useState("");
  const [section, setSection] = useState<"contact" | "team" | "inbox">("contact");
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [busyMsgId, setBusyMsgId] = useState<number | null>(null);

  const loadInbox = useCallback(async (filter: ContactMessageStatus | "" = statusFilter) => {
    setLoadingInbox(true);
    try {
      const res = await api.admin.contactMessages(filter);
      setMessages(res.items);
      setCounts(res.counts);
      setInboxRefreshedAt(new Date());
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const m of res.items) {
          if (next[m.id] === undefined) next[m.id] = m.admin_note;
        }
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load contact inbox");
    } finally {
      setLoadingInbox(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    Promise.all([
      api.admin.settings(),
      api.admin.emailStatus().catch(() => null),
      api.admin.contactMessages(""),
    ])
      .then(([s, es, inbox]) => {
        setSettings({
          ...s,
          contact_hours: s.contact_hours || DEFAULT_HOURS,
          contact_response_time: s.contact_response_time || DEFAULT_RESPONSE_TIME,
          contact_intro: s.contact_intro || DEFAULT_INTRO,
          contact_form_enabled: s.contact_form_enabled ?? true,
          contact_form_title: s.contact_form_title || DEFAULT_FORM_TITLE,
          contact_topics: s.contact_topics && s.contact_topics.length > 0 ? s.contact_topics : DEFAULT_TOPICS,
          team_members: Array.isArray(s.team_members) ? s.team_members : [],
        });
        setEmailStatus(es);
        setMessages(inbox.items);
        setCounts(inbox.counts);
        setInboxRefreshedAt(new Date());
        const notes: Record<number, string> = {};
        for (const m of inbox.items) notes[m.id] = m.admin_note;
        setNoteDrafts(notes);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load contact settings"))
      .finally(() => setLoading(false));
  }, []);
  useAdminRefresh(() => loadInbox(statusFilter));

  if (loading || !settings) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-44 !rounded-[22px]" />
        <Skeleton className="h-64 !rounded-[22px]" />
      </div>
    );
  }

  const topics = settings.contact_topics && settings.contact_topics.length > 0 ? settings.contact_topics : DEFAULT_TOPICS;
  const team = settings.team_members || [];
  const generalChannelReady = emailStatus?.general?.transport === "brevo" && Boolean(settings.support_reply_to || settings.general_from_email);
  const formEnabled = settings.contact_form_enabled ?? true;
  const formLive = formEnabled && generalChannelReady;

  function patchField<K extends keyof PlatformSettings>(key: K, value: PlatformSettings[K]) {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function setTeam(next: TeamMember[]) {
    patchField("team_members", next);
  }

  function addTeamMember(defaultRole: string) {
    const id = `member-${Date.now()}-${team.length + 1}`;
    setTeam([
      ...team,
      {
        id,
        name: "",
        role: defaultRole,
        bio: "",
        linkedin_url: "",
        x_url: "",
        email: "",
      },
    ]);
  }

  function updateTeamMember(index: number, patch: Partial<TeamMember>) {
    setTeam(team.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  }

  function moveTeamMember(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= team.length) return;
    const next = [...team];
    [next[index], next[target]] = [next[target], next[index]];
    setTeam(next);
  }

  function removeTeamMember(index: number) {
    setTeam(team.filter((_, i) => i !== index));
  }

  function setTopics(next: ContactTopic[]) {
    patchField("contact_topics", next);
  }

  function addTopic() {
    const label = newTopicLabel.trim();
    if (!label) return;
    const baseId = slugifyTopicId(label) || "topic";
    let id = baseId;
    let n = 2;
    while (topics.some((t) => t.id === id)) {
      id = `${baseId.slice(0, 28)}-${n++}`;
    }
    setTopics([...topics, { id, label: label.slice(0, 60) }]);
    setNewTopicLabel("");
  }

  function moveTopic(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= topics.length) return;
    const next = [...topics];
    [next[index], next[target]] = [next[target], next[index]];
    setTopics(next);
  }

  function updateTopicLabel(index: number, label: string) {
    setTopics(topics.map((t, i) => (i === index ? { ...t, label } : t)));
  }

  function removeTopic(index: number) {
    if (topics.length <= 1) {
      toast("Keep at least one contact topic", "error");
      return;
    }
    setTopics(topics.filter((_, i) => i !== index));
  }

  async function saveAll() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    try {
      const cleanedTopics = (settings.contact_topics || [])
        .map((t) => ({ id: slugifyTopicId(t.id) || slugifyTopicId(t.label), label: t.label.trim() }))
        .filter((t) => t.id && t.label);
      const cleanedTeam = (settings.team_members || [])
        .map((m, i) => ({
          id: slugifyTopicId(m.id || m.name) || `member-${i + 1}`,
          name: m.name.trim(),
          role: m.role.trim(),
          bio: (m.bio || "").trim(),
          linkedin_url: (m.linkedin_url || "").trim(),
          x_url: (m.x_url || "").trim(),
          email: (m.email || "").trim(),
        }))
        .filter((m) => m.name || m.role);
      const saved = await api.admin.saveSettings({
        operator_name: settings.operator_name,
        contact_email: settings.contact_email,
        operator_phone: settings.operator_phone,
        operator_address: settings.operator_address,
        support_reply_to: settings.support_reply_to,
        contact_whatsapp: settings.contact_whatsapp || "",
        contact_hours: settings.contact_hours || "",
        contact_response_time: settings.contact_response_time || "",
        contact_intro: settings.contact_intro || "",
        contact_form_enabled: settings.contact_form_enabled ?? true,
        contact_form_title: settings.contact_form_title || DEFAULT_FORM_TITLE,
        contact_topics: cleanedTopics,
        team_members: cleanedTeam,
      });
      setSettings({
        ...saved,
        contact_topics: saved.contact_topics && saved.contact_topics.length > 0 ? saved.contact_topics : DEFAULT_TOPICS,
        team_members: Array.isArray(saved.team_members) ? saved.team_members : [],
      });
      toast("Contact details, team, and form settings saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  async function handleFilter(next: ContactMessageStatus | "") {
    setStatusFilter(next);
    await loadInbox(next);
  }

  async function updateMessageStatus(msg: ContactMessage, status: ContactMessageStatus) {
    setBusyMsgId(msg.id);
    try {
      const updated = await api.admin.updateContactMessage(msg.id, { status });
      setMessages((prev) =>
        statusFilter && statusFilter !== status
          ? prev.filter((x) => x.id !== msg.id)
          : prev.map((x) => (x.id === msg.id ? updated : x)),
      );
      await loadInbox(statusFilter);
      toast(`Marked as ${status}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update message", "error");
    } finally {
      setBusyMsgId(null);
    }
  }

  async function saveNote(msg: ContactMessage) {
    setBusyMsgId(msg.id);
    try {
      const updated = await api.admin.updateContactMessage(msg.id, { admin_note: noteDrafts[msg.id] ?? "" });
      setMessages((prev) => prev.map((x) => (x.id === msg.id ? updated : x)));
      toast("Note saved");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save note", "error");
    } finally {
      setBusyMsgId(null);
    }
  }

  async function deleteMessage(msg: ContactMessage) {
    setBusyMsgId(msg.id);
    try {
      await api.admin.deleteContactMessage(msg.id);
      setMessages((prev) => prev.filter((x) => x.id !== msg.id));
      await loadInbox(statusFilter);
      toast("Message deleted");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not delete message", "error");
    } finally {
      setBusyMsgId(null);
    }
  }

  return (
    <div className="space-y-4">
      <ErrorBox message={error} />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-border bg-surface px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              formLive
                ? "bg-[var(--mint)] text-[var(--gdark)]"
                : !formEnabled
                  ? "bg-surface-2 text-muted"
                  : "bg-warning-soft text-warning"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {formLive
              ? "Contact form live on /contact"
              : !formEnabled
                ? "Contact form paused by admin"
                : "Needs Brevo key or support inbox in Email & site"}
          </span>
          {!generalChannelReady && (
            <a href={adminHref("site")} className="text-xs font-medium underline underline-offset-2 text-muted hover:text-ink">
              Open Email &amp; site
            </a>
          )}
        </div>
        <div className="flex items-center gap-2">
          <a
            href={section === "team" ? "/about#team" : "/contact"}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold hover:bg-surface-2"
          >
            Preview {section === "team" ? "/about#team" : "/contact"} <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <Button variant="primary" loading={saving} onClick={saveAll}>
            <Save className="h-3.5 w-3.5" /> Save all changes
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Contact and team sections">
        {(
          [
            ["contact", "Contact & form"],
            ["team", `Team & founders (${team.length})`],
            ["inbox", `Enquiries inbox (${counts.new > 0 ? `${counts.new} new` : counts.all})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={section === k}
            onClick={() => setSection(k)}
            className={`focus-ring rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              section === k
                ? "bg-[var(--deep)] text-white"
                : "border border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {section === "contact" && (
        <>
      {/* Card 1: Public Business & Contact Details */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Contact details &amp; channels</h2>
            <p className="mt-0.5 text-xs text-muted">
              Shown publicly on Contact, Privacy, Terms, and Refund pages (also mirrored in Google structured data).
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Business / Operator name" hint="Shown on Contact & legal pages.">
            <input
              className={INPUT}
              value={settings.operator_name}
              maxLength={120}
              placeholder="e.g. ApplyAlter"
              onChange={(e) => patchField("operator_name", e.target.value)}
            />
          </Field>
          <Field label="Public contact email" hint="Shown directly on Contact & legal pages.">
            <input
              type="email"
              className={INPUT}
              value={settings.contact_email}
              maxLength={200}
              placeholder="support@applyalter.in"
              onChange={(e) => patchField("contact_email", e.target.value)}
            />
          </Field>
          <Field label="Form inbox (Reply-To)" hint="Where Contact form emails arrive via Brevo.">
            <input
              type="email"
              className={INPUT}
              value={settings.support_reply_to}
              maxLength={200}
              placeholder="hello@applyalter.in"
              onChange={(e) => patchField("support_reply_to", e.target.value)}
            />
          </Field>
          <Field label="Support phone" hint="Format: +91 98765 43210">
            <input
              type="tel"
              className={INPUT}
              value={settings.operator_phone}
              maxLength={40}
              placeholder="+91 98765 43210"
              onChange={(e) => patchField("operator_phone", e.target.value)}
            />
          </Field>
          <Field label="WhatsApp / secondary phone" hint="Optional. Leave blank to hide WhatsApp row.">
            <input
              type="tel"
              className={INPUT}
              value={settings.contact_whatsapp || ""}
              maxLength={40}
              placeholder="+91 98765 43210"
              onChange={(e) => patchField("contact_whatsapp", e.target.value)}
            />
          </Field>
          <Field label="Support hours" hint="Shown in the Contact details box.">
            <input
              className={INPUT}
              value={settings.contact_hours || ""}
              maxLength={120}
              placeholder={DEFAULT_HOURS}
              onChange={(e) => patchField("contact_hours", e.target.value)}
            />
          </Field>
          <Field label="Reply time / SLA note" hint="Shown under the Send button and in confirmation.">
            <input
              className={INPUT}
              value={settings.contact_response_time || ""}
              maxLength={160}
              placeholder={DEFAULT_RESPONSE_TIME}
              onChange={(e) => patchField("contact_response_time", e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Business address" hint="Required by Indian consumer & Razorpay compliance.">
              <textarea
                className={`${INPUT} h-auto min-h-20 py-2`}
                value={settings.operator_address}
                maxLength={400}
                placeholder="Street, city, state, PIN"
                onChange={(e) => patchField("operator_address", e.target.value)}
              />
            </Field>
          </div>
        </div>
      </Card>

      {/* Card 2: Contact Page Intro, Form Toggle, Heading & Topics */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Contact form configuration</h2>
            <p className="mt-0.5 text-xs text-muted">
              Customize the /contact intro text, form heading, dropdown topics, or temporarily pause submissions.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-1.5 text-sm font-medium">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--accent)]"
              checked={formEnabled}
              onChange={(e) => patchField("contact_form_enabled", e.target.checked)}
            />
            Show contact form
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Form heading" hint="Title displayed at the top of the contact form.">
            <input
              className={INPUT}
              value={settings.contact_form_title || ""}
              maxLength={120}
              placeholder={DEFAULT_FORM_TITLE}
              onChange={(e) => patchField("contact_form_title", e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Contact page intro text" hint="Opening paragraph shown above the details card on /contact.">
              <textarea
                className={`${INPUT} h-auto min-h-20 py-2`}
                value={settings.contact_intro || ""}
                maxLength={600}
                placeholder={DEFAULT_INTRO}
                onChange={(e) => patchField("contact_intro", e.target.value)}
              />
            </Field>
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Form topics ({topics.length})</h3>
              <p className="text-xs text-muted">Options visitors pick under &ldquo;About&rdquo; before writing.</p>
            </div>
            <button
              type="button"
              onClick={() => setTopics(DEFAULT_TOPICS)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-muted hover:bg-surface-2 hover:text-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset defaults
            </button>
          </div>

          <ul className="mt-3 space-y-2">
            {topics.map((t, idx) => (
              <li key={`${t.id}-${idx}`} className="flex items-center gap-2">
                <code className="hidden w-28 shrink-0 truncate rounded-lg bg-surface-2 px-2 py-1.5 text-xs text-muted sm:block">
                  {t.id}
                </code>
                <input
                  className={INPUT}
                  value={t.label}
                  maxLength={60}
                  onChange={(e) => updateTopicLabel(idx, e.target.value)}
                  aria-label={`Topic ${idx + 1} label`}
                />
                <button
                  type="button"
                  onClick={() => moveTopic(idx, -1)}
                  disabled={idx === 0}
                  className="rounded-lg border border-border p-2 text-muted hover:bg-surface-2 disabled:opacity-40"
                  title="Move up"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveTopic(idx, 1)}
                  disabled={idx === topics.length - 1}
                  className="rounded-lg border border-border p-2 text-muted hover:bg-surface-2 disabled:opacity-40"
                  title="Move down"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeTopic(idx)}
                  className="rounded-lg border border-border p-2 text-muted hover:bg-danger/10 hover:text-danger"
                  title="Remove topic"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex gap-2">
            <input
              className={INPUT}
              value={newTopicLabel}
              maxLength={60}
              placeholder="Add new topic (e.g. Enterprise partnerships)"
              onChange={(e) => setNewTopicLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTopic();
                }
              }}
            />
            <Button variant="secondary" onClick={addTopic} disabled={!newTopicLabel.trim()}>
              <Plus className="h-3.5 w-3.5" /> Add topic
            </Button>
          </div>
        </div>

        <div className="mt-5 flex justify-end border-t border-border pt-4">
          <Button variant="primary" loading={saving} onClick={saveAll}>
            <Save className="h-3.5 w-3.5" /> Save all changes
          </Button>
        </div>
      </Card>
        </>
      )}

      {section === "team" && (
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Users className="h-4 w-4 text-accent" /> Founders &amp; Team ({team.length})
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Add your Founder, Co-founders, and core team members. Shown publicly in the Team section on{" "}
              <a href="/about#team" target="_blank" rel="noopener noreferrer" className="underline">
                /about
              </a>
              .
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => addTeamMember("Founder")}>
              <Plus className="h-3.5 w-3.5" /> Add Founder
            </Button>
            <Button variant="secondary" onClick={() => addTeamMember("Co-founder")}>
              <Plus className="h-3.5 w-3.5" /> Add Co-founder
            </Button>
            <Button variant="secondary" onClick={() => addTeamMember("Growth & Marketing")}>
              <Plus className="h-3.5 w-3.5" /> Add Member
            </Button>
          </div>
        </div>

        {team.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">
            No custom team members added yet — <span className="font-medium text-ink">/about</span> is currently showing
            the default single Founder fallback. Click <b>Add Founder</b> or <b>Add Co-founder</b> above to build your
            team list.
          </div>
        ) : (
          <ul className="mt-4 space-y-4">
            {team.map((m, idx) => (
              <li key={m.id} className="rounded-2xl border border-border bg-surface-2/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                  <span className="text-xs font-semibold text-muted">
                    Member #{idx + 1} {m.name ? `· ${m.name}` : ""} {m.role ? `(${m.role})` : ""}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => moveTeamMember(idx, -1)}
                      disabled={idx === 0}
                      className="rounded-lg border border-border bg-background p-1.5 text-muted hover:bg-surface-2 disabled:opacity-40"
                      title="Move up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveTeamMember(idx, 1)}
                      disabled={idx === team.length - 1}
                      className="rounded-lg border border-border bg-background p-1.5 text-muted hover:bg-surface-2 disabled:opacity-40"
                      title="Move down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeTeamMember(idx)}
                      className="rounded-lg border border-border bg-background p-1.5 text-muted hover:bg-danger/10 hover:text-danger"
                      title="Remove member"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Full name">
                    <input
                      className={INPUT}
                      value={m.name}
                      maxLength={80}
                      placeholder="e.g. Shivkumar Suthar"
                      onChange={(e) => updateTeamMember(idx, { name: e.target.value })}
                    />
                  </Field>
                  <Field label="Role / Title" hint="e.g. Founder, Co-founder, Co-founder & CTO">
                    <input
                      className={INPUT}
                      value={m.role}
                      maxLength={80}
                      placeholder="Co-founder"
                      onChange={(e) => updateTeamMember(idx, { role: e.target.value })}
                    />
                  </Field>
                  <Field label="Public email (optional)">
                    <input
                      type="email"
                      className={INPUT}
                      value={m.email || ""}
                      maxLength={200}
                      placeholder="name@applyalter.in"
                      onChange={(e) => updateTeamMember(idx, { email: e.target.value })}
                    />
                  </Field>
                  <Field label="LinkedIn profile URL (optional)">
                    <input
                      type="url"
                      className={INPUT}
                      value={m.linkedin_url || ""}
                      maxLength={300}
                      placeholder="https://www.linkedin.com/in/..."
                      onChange={(e) => updateTeamMember(idx, { linkedin_url: e.target.value })}
                    />
                  </Field>
                  <Field label="X / Twitter URL (optional)">
                    <input
                      type="url"
                      className={INPUT}
                      value={m.x_url || ""}
                      maxLength={300}
                      placeholder="https://x.com/..."
                      onChange={(e) => updateTeamMember(idx, { x_url: e.target.value })}
                    />
                  </Field>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <Field label="Short bio (optional)" hint="Shown on /about under their name & role.">
                      <textarea
                        className={`${INPUT} h-auto min-h-20 py-2`}
                        value={m.bio}
                        maxLength={400}
                        placeholder="What they lead at ApplyAlter and their background..."
                        onChange={(e) => updateTeamMember(idx, { bio: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5 flex justify-end border-t border-border pt-4">
          <Button variant="primary" loading={saving} onClick={saveAll}>
            <Save className="h-3.5 w-3.5" /> Save team changes
          </Button>
        </div>
      </Card>
      )}

      {section === "inbox" && (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <MessageSquare className="h-4 w-4 text-accent" /> Enquiries inbox ({counts.all})
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Every message submitted through /contact is stored here in addition to being emailed via Brevo.
            </p>
          </div>
          <AdminRefreshButton
            onRefresh={() => loadInbox(statusFilter)}
            lastRefreshedAt={inboxRefreshedAt}
            label="Refresh"
            size="md"
            loading={loadingInbox}
            ariaLabel="Refresh contact inbox"
          />
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              ["", `All (${counts.all})`],
              ["new", `New (${counts.new})`],
              ["replied", `Replied (${counts.replied})`],
              ["archived", `Archived (${counts.archived})`],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val || "all"}
              type="button"
              onClick={() => handleFilter(val)}
              className={`focus-ring rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                statusFilter === val ? "bg-[var(--deep)] text-white" : "bg-surface-2 text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {messages.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">
            No contact enquiries {statusFilter ? `with status "${statusFilter}"` : "yet"}.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-border">
            {messages.map((m) => (
              <li key={m.id} className="py-4 first:pt-1 last:pb-1">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">{m.name}</span>
                      <a href={`mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.topic_label}`)}`} className="inline-flex items-center gap-1 text-xs underline text-muted hover:text-ink">
                        <Mail className="h-3 w-3" /> {m.email}
                      </a>
                      <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium">
                        {m.topic_label || m.topic_id}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          m.status === "new"
                            ? "bg-[var(--mint)] text-[var(--gdark)]"
                            : m.status === "replied"
                              ? "bg-surface-2 text-ink"
                              : "bg-surface-2 text-muted"
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {new Date(m.created_at).toLocaleString()} {m.emailed ? "· forwarded by email" : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.status !== "replied" && (
                      <Button
                        variant="secondary"
                        disabled={busyMsgId === m.id}
                        onClick={() => updateMessageStatus(m, "replied")}
                      >
                        Mark replied
                      </Button>
                    )}
                    {m.status !== "archived" ? (
                      <Button
                        variant="secondary"
                        disabled={busyMsgId === m.id}
                        onClick={() => updateMessageStatus(m, "archived")}
                      >
                        Archive
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={busyMsgId === m.id}
                        onClick={() => updateMessageStatus(m, "new")}
                      >
                        Reopen
                      </Button>
                    )}
                    <button
                      type="button"
                      disabled={busyMsgId === m.id}
                      onClick={() => deleteMessage(m)}
                      className="rounded-lg border border-border p-2 text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                      title="Delete enquiry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p className="mt-2.5 whitespace-pre-wrap rounded-xl bg-surface-2/60 p-3 text-sm leading-relaxed">
                  {m.message}
                </p>

                <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    className={`${INPUT} h-9 flex-1 text-xs`}
                    value={noteDrafts[m.id] ?? m.admin_note}
                    maxLength={1000}
                    placeholder="Internal admin note (never sent to user)..."
                    onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))}
                  />
                  <Button
                    variant="secondary"
                    disabled={busyMsgId === m.id || (noteDrafts[m.id] ?? "") === m.admin_note}
                    onClick={() => saveNote(m)}
                  >
                    Save note
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      )}
    </div>
  );
}
