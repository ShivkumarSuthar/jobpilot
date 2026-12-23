"use client";

import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  GripVertical,
  Lock,
  MessageSquare,
  Phone,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { adminHref } from "@/lib/adminTabs";
import type { ContactTopic, PlatformSettings } from "@/lib/types";
import {
  DEFAULT_FORM_TITLE,
  DEFAULT_HOURS,
  DEFAULT_INTRO,
  DEFAULT_RESPONSE_TIME,
  DEFAULT_TOPICS,
  diffContactFieldCount,
  INPUT_CLS,
  slugifyTopicId,
  TEXTAREA_CLS,
} from "./shared";

interface ContactSettingsPaneProps {
  draft: PlatformSettings;
  savedSnapshot: PlatformSettings;
  generalChannelReady: boolean;
  saving: boolean;
  onPatch: <K extends keyof PlatformSettings>(key: K, value: PlatformSettings[K]) => void;
  onDiscard: () => void;
  onSave: () => Promise<void>;
}

function Field({
  label,
  hint,
  required,
  optional,
  counter,
  className = "",
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  optional?: boolean;
  counter?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="flex items-center justify-between gap-2 text-[12px] font-semibold text-foreground">
        <span>
          {label} {required && <span className="text-accent">*</span>}
        </span>
        {optional && <span className="text-[10.5px] font-medium text-muted">Optional</span>}
        {counter && <span className="text-[10.5px] font-medium tabular-nums text-muted">{counter}</span>}
      </span>
      {children}
      {hint && <span className="text-[11px] font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function ContactSettingsPane({
  draft,
  savedSnapshot,
  generalChannelReady,
  saving,
  onPatch,
  onDiscard,
  onSave,
}: ContactSettingsPaneProps) {
  const toast = useToast();
  const [newTopicLabel, setNewTopicLabel] = useState("");
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  const topics = draft.contact_topics && draft.contact_topics.length > 0 ? draft.contact_topics : DEFAULT_TOPICS;
  const formEnabled = draft.contact_form_enabled ?? true;
  const changedFields = diffContactFieldCount(draft, savedSnapshot);
  const isDirty = changedFields.length > 0;

  function setTopics(next: ContactTopic[]) {
    onPatch("contact_topics", next);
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

  function updateTopicLabel(index: number, label: string) {
    setTopics(topics.map((t, i) => (i === index ? { ...t, label } : t)));
  }

  function moveTopic(index: number, target: number) {
    if (target < 0 || target >= topics.length || target === index) return;
    const next = [...topics];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setTopics(next);
  }

  function removeTopic(index: number) {
    if (topics.length <= 1) {
      toast("Keep at least one contact topic", "error");
      return;
    }
    setTopics(topics.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[1.38fr_1fr]">
        {/* Left Column: Structured Configuration */}
        <div className="space-y-4">
          <section className="rounded-[14px] border border-border bg-surface p-4 sm:p-5">
            <div className="mb-4 border-b border-border pb-3">
              <h2 className="flex items-center gap-2 text-[14px] font-bold text-foreground">
                <Phone className="h-4 w-4 text-accent" /> Public Contact Channels
              </h2>
              <p className="mt-0.5 text-[12px] text-muted">
                Synced across /contact, Privacy, Terms, Refund policy, and JSON-LD schema.
              </p>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Business / Operator name" required>
                <input
                  className={INPUT_CLS}
                  value={draft.operator_name}
                  maxLength={120}
                  placeholder="e.g. ApplyAlter"
                  onChange={(e) => onPatch("operator_name", e.target.value)}
                />
              </Field>
              <Field label="Public contact email" required>
                <input
                  type="email"
                  className={INPUT_CLS}
                  value={draft.contact_email}
                  maxLength={200}
                  placeholder="support@applyalter.in"
                  onChange={(e) => onPatch("contact_email", e.target.value)}
                />
              </Field>
              <Field label="Form inbox (Reply-To)" required>
                <input
                  type="email"
                  className={INPUT_CLS}
                  value={draft.support_reply_to}
                  maxLength={200}
                  placeholder="hello@applyalter.in"
                  onChange={(e) => onPatch("support_reply_to", e.target.value)}
                />
              </Field>
              <Field label="Support phone">
                <input
                  type="tel"
                  className={INPUT_CLS}
                  value={draft.operator_phone}
                  maxLength={40}
                  placeholder="+91 98765 43210"
                  onChange={(e) => onPatch("operator_phone", e.target.value)}
                />
              </Field>
              <Field label="WhatsApp number" optional>
                <input
                  type="tel"
                  className={INPUT_CLS}
                  value={draft.contact_whatsapp || ""}
                  maxLength={40}
                  placeholder="Leave blank to hide row"
                  onChange={(e) => onPatch("contact_whatsapp", e.target.value)}
                />
              </Field>
              <Field label="Support hours">
                <input
                  className={INPUT_CLS}
                  value={draft.contact_hours || ""}
                  maxLength={120}
                  placeholder={DEFAULT_HOURS}
                  onChange={(e) => onPatch("contact_hours", e.target.value)}
                />
              </Field>
              <Field
                label="Business address"
                hint="Required for Razorpay & Indian consumer compliance."
                className="sm:col-span-2"
              >
                <textarea
                  rows={2}
                  className={TEXTAREA_CLS}
                  value={draft.operator_address}
                  maxLength={400}
                  placeholder="Street, city, state, PIN"
                  onChange={(e) => onPatch("operator_address", e.target.value)}
                />
              </Field>
            </div>
          </section>

          <section className="rounded-[14px] border border-border bg-surface p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-[14px] font-bold text-foreground">
                  <MessageSquare className="h-4 w-4 text-accent" /> Contact Form &amp; Topics
                </h2>
                <p className="mt-0.5 text-[12px] text-muted">
                  Control form visibility, copy, and the options visitors pick under &ldquo;About&rdquo;.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={formEnabled}
                onClick={() => onPatch("contact_form_enabled", !formEnabled)}
                className="focus-ring inline-flex items-center gap-2.5 rounded-lg text-[12.5px] font-semibold text-foreground"
              >
                <span>Accept submissions</span>
                <span
                  className={`relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-colors ${
                    formEnabled ? "bg-accent" : "bg-border"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      formEnabled ? "translate-x-[21px]" : "translate-x-[3px]"
                    }`}
                  />
                </span>
              </button>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Form heading">
                <input
                  className={INPUT_CLS}
                  value={draft.contact_form_title || ""}
                  maxLength={120}
                  placeholder={DEFAULT_FORM_TITLE}
                  onChange={(e) => onPatch("contact_form_title", e.target.value)}
                />
              </Field>
              <Field label="Reply time / SLA note">
                <input
                  className={INPUT_CLS}
                  value={draft.contact_response_time || ""}
                  maxLength={160}
                  placeholder={DEFAULT_RESPONSE_TIME}
                  onChange={(e) => onPatch("contact_response_time", e.target.value)}
                />
              </Field>
              <Field
                label="Intro copy"
                counter={`${(draft.contact_intro || "").length} / 600`}
                className="sm:col-span-2"
              >
                <textarea
                  rows={2}
                  className={TEXTAREA_CLS}
                  value={draft.contact_intro || ""}
                  maxLength={600}
                  placeholder={DEFAULT_INTRO}
                  onChange={(e) => onPatch("contact_intro", e.target.value)}
                />
              </Field>
            </div>

            <div className="mt-4 border-t border-border pt-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-bold text-foreground">
                  Dropdown Topics{" "}
                  <span className="font-medium text-muted">({topics.length} active · drag to reorder)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setTopics(DEFAULT_TOPICS)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-semibold text-muted hover:bg-surface-2 hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset defaults
                </button>
              </div>

              <ul className="space-y-1.5">
                {topics.map((t, idx) => (
                  <li
                    key={`${t.id}-${idx}`}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOverIdx(idx);
                    }}
                    onDragLeave={() => setOverIdx((prev) => (prev === idx ? null : prev))}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIdx !== null) moveTopic(dragIdx, idx);
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    className={`group flex items-center gap-2 rounded-[9px] border bg-background/60 px-2 py-1.5 transition ${
                      overIdx === idx && dragIdx !== idx
                        ? "border-accent bg-accent-soft/40"
                        : "border-border"
                    }`}
                  >
                    <span
                      className="cursor-grab text-muted/60 active:cursor-grabbing"
                      title="Drag to reorder"
                      aria-hidden
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                    <input
                      value={t.label}
                      maxLength={60}
                      onChange={(e) => updateTopicLabel(idx, e.target.value)}
                      aria-label={`Topic ${idx + 1} label`}
                      className="focus-ring h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-[12.5px] font-medium text-foreground hover:border-border focus:border-accent focus:bg-surface"
                    />
                    <span className="hidden shrink-0 rounded-[5px] bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] text-muted sm:inline">
                      {t.id}
                    </span>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => moveTopic(idx, idx - 1)}
                        disabled={idx === 0}
                        className="rounded p-1 text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-30"
                        title="Move up"
                        aria-label={`Move ${t.label} up`}
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveTopic(idx, idx + 1)}
                        disabled={idx === topics.length - 1}
                        className="rounded p-1 text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-30"
                        title="Move down"
                        aria-label={`Move ${t.label} down`}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTopic(idx)}
                        className="rounded p-1 text-muted hover:bg-danger-soft hover:text-danger"
                        title="Remove topic"
                        aria-label={`Remove ${t.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="mt-2.5 flex gap-2">
                <input
                  className={INPUT_CLS}
                  value={newTopicLabel}
                  maxLength={60}
                  placeholder="Add new topic (e.g. Campus partnerships)..."
                  onChange={(e) => setNewTopicLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTopic();
                    }
                  }}
                />
                <Button size="sm" variant="secondary" onClick={addTopic} disabled={!newTopicLabel.trim()}>
                  <Plus className="h-3.5 w-3.5" /> Add topic
                </Button>
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Email Health + Live /contact Preview */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${
                  generalChannelReady ? "bg-success-soft text-success" : "bg-warning-soft text-warning"
                }`}
              >
                <ShieldCheck className="h-[17px] w-[17px]" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-foreground">
                  {generalChannelReady ? "Email Delivery Healthy" : "Email Channel Incomplete"}
                </p>
                <p className="truncate text-[11.5px] text-muted">
                  {generalChannelReady ? (
                    <>
                      Brevo channel → <span className="font-mono">{draft.support_reply_to || draft.general_from_email}</span>
                    </>
                  ) : (
                    "Configure Brevo key or support inbox to enable live delivery."
                  )}
                </p>
              </div>
            </div>
            <a
              href={adminHref("settings", "email")}
              className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground hover:bg-surface-2"
            >
              Email settings <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="flex flex-1 flex-col overflow-hidden rounded-[14px] border border-border bg-surface xl:sticky xl:top-4">
            <div className="flex items-center gap-2 border-b border-border bg-surface-2/70 px-3.5 py-2.5 text-[11px] font-semibold text-muted">
              <span className="flex gap-1.5" aria-hidden>
                <i className="h-2.5 w-2.5 rounded-full bg-border" />
                <i className="h-2.5 w-2.5 rounded-full bg-border" />
                <i className="h-2.5 w-2.5 rounded-full bg-border" />
              </span>
              <span className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-foreground">
                <Lock className="h-3 w-3 shrink-0 text-muted" />
                <span className="truncate">applyalter.in/contact</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-accent">
                <Eye className="h-3.5 w-3.5" /> Live Preview
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-3.5 bg-background/70 p-4">
              <div>
                <h3 className="text-[18px] font-bold tracking-tight text-foreground">Contact us</h3>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                  {draft.contact_intro || DEFAULT_INTRO}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-[10px] border border-border bg-surface p-3 text-[11px]">
                <div className="min-w-0">
                  <p className="text-[9.5px] font-semibold tracking-wider text-muted uppercase">Email</p>
                  <p className="mt-0.5 truncate font-semibold text-foreground">{draft.contact_email || "—"}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[9.5px] font-semibold tracking-wider text-muted uppercase">Phone</p>
                  <p className="mt-0.5 truncate font-semibold text-foreground">{draft.operator_phone || "—"}</p>
                </div>
                {draft.contact_whatsapp && (
                  <div className="min-w-0">
                    <p className="text-[9.5px] font-semibold tracking-wider text-muted uppercase">WhatsApp</p>
                    <p className="mt-0.5 truncate font-semibold text-foreground">{draft.contact_whatsapp}</p>
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[9.5px] font-semibold tracking-wider text-muted uppercase">Hours</p>
                  <p className="mt-0.5 truncate font-semibold text-foreground">{draft.contact_hours || DEFAULT_HOURS}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[9.5px] font-semibold tracking-wider text-muted uppercase">Operator</p>
                  <p className="mt-0.5 truncate font-semibold text-foreground">{draft.operator_name || "—"}</p>
                </div>
                {draft.operator_address && (
                  <div className="col-span-2 border-t border-border pt-2">
                    <p className="text-[9.5px] font-semibold tracking-wider text-muted uppercase">Registered Address</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-body">{draft.operator_address}</p>
                  </div>
                )}
              </div>

              {formEnabled ? (
                <div className="space-y-2 rounded-[10px] border border-border bg-surface p-3.5">
                  <p className="text-[13px] font-bold text-foreground">
                    {draft.contact_form_title || DEFAULT_FORM_TITLE}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex h-7 items-center rounded-[7px] border border-border bg-background/60 px-2 text-[11px] text-muted">
                      Your name
                    </div>
                    <div className="flex h-7 items-center rounded-[7px] border border-border bg-background/60 px-2 text-[11px] text-muted">
                      you@email.com
                    </div>
                  </div>
                  <select
                    aria-label="Preview contact topic dropdown"
                    className="h-7 w-full rounded-[7px] border border-border bg-background/60 px-2 text-[11px] font-medium text-foreground"
                  >
                    {topics.map((t, i) => (
                      <option key={`${t.id}-${i}`}>{t.label || "Untitled topic"}</option>
                    ))}
                  </select>
                  <div className="flex h-16 items-start rounded-[7px] border border-border bg-background/60 p-2 text-[11px] text-muted">
                    Write your message here...
                  </div>
                  <div className="grid h-8 place-items-center rounded-[8px] bg-accent text-[11.5px] font-semibold text-accent-fg">
                    Send message
                  </div>
                  <p className="text-center text-[10.5px] text-muted">
                    {draft.contact_response_time || DEFAULT_RESPONSE_TIME}
                  </p>
                </div>
              ) : (
                <div className="rounded-[10px] border border-dashed border-border bg-surface p-5 text-center">
                  <p className="text-[12.5px] font-semibold text-foreground">Contact form paused</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Visitors will only see your public contact channels above.
                  </p>
                </div>
              )}

              <p className="mt-auto flex items-center gap-1.5 text-[10.5px] text-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
                Preview updates instantly as you edit fields on the left.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Conditional Sticky Unsaved Changes Bar */}
      {isDirty && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-[var(--deep)] px-4 py-3 text-[var(--on-deep-chip)] shadow-[var(--shadow-lg)]">
          <div className="flex min-w-0 items-center gap-2.5 text-[12.5px]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" aria-hidden />
            <span className="truncate">
              <strong>
                {changedFields.length} unsaved change{changedFields.length > 1 ? "s" : ""}
              </strong>{" "}
              <span className="text-[var(--on-deep-muted)]">
                — {changedFields.slice(0, 3).join(", ")}
                {changedFields.length > 3 ? ` +${changedFields.length - 3} more` : ""}
              </span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onDiscard}
              disabled={saving}
              className="focus-ring rounded-[8px] border border-[var(--on-deep-line)] px-3 py-1.5 text-[12px] font-semibold text-[var(--on-deep-faint)] hover:bg-white/10 disabled:opacity-50"
            >
              Discard
            </button>
            <Button size="sm" variant="primary" loading={saving} onClick={onSave}>
              <Save className="h-3.5 w-3.5" /> Save changes
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
