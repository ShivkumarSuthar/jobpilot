"use client";

import {
  Archive,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Inbox,
  Lock,
  Mail,
  Reply,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import type { ContactMessage, ContactMessageStatus, ContactTopic } from "@/lib/types";
import { formatDurationCompact, formatRelativeTime, getInitials, TEXTAREA_CLS } from "./shared";

interface ContactInboxPaneProps {
  messages: ContactMessage[];
  counts: Record<ContactMessageStatus | "all", number>;
  topics: ContactTopic[];
  brevoReady: boolean;
  forwardAddress: string;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onMessagesChange: (next: ContactMessage[]) => void;
}

const AVATAR_TONES = [
  "bg-accent-soft text-accent",
  "bg-success-soft text-success",
  "bg-warning-soft text-warning",
  "bg-info-soft text-info",
];

function avatarTone(seed: number): string {
  return AVATAR_TONES[Math.abs(seed) % AVATAR_TONES.length];
}

export function ContactInboxPane({
  messages,
  counts,
  topics,
  brevoReady,
  forwardAddress,
  loading,
  onRefresh,
  onMessagesChange,
}: ContactInboxPaneProps) {
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState<ContactMessageStatus | "">("");
  const [topicFilter, setTopicFilter] = useState("");
  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [busyMsgId, setBusyMsgId] = useState<number | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  useEffect(() => {
    setNoteDrafts((prev) => {
      const next = { ...prev };
      for (const m of messages) {
        if (next[m.id] === undefined) next[m.id] = m.admin_note || "";
      }
      return next;
    });
  }, [messages]);

  const topicOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of topics) map.set(t.id, t.label);
    for (const m of messages) {
      if (m.topic_id && !map.has(m.topic_id)) {
        map.set(m.topic_id, m.topic_label || m.topic_id);
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [topics, messages]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = messages.filter((m) => {
      if (statusFilter && m.status !== statusFilter) return false;
      if (topicFilter && m.topic_id !== topicFilter) return false;
      if (q) {
        const hay = `${m.name} ${m.email} ${m.message} ${m.topic_label} #${m.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return sortOrder === "newest" ? tb - ta : ta - tb;
    });
  }, [messages, statusFilter, topicFilter, query, sortOrder]);

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!filtered.some((m) => m.id === selectedId)) {
      setSelectedId(filtered[0].id);
    }
  }, [filtered, selectedId]);

  const selectedIndex = filtered.findIndex((m) => m.id === selectedId);
  const selected = selectedIndex >= 0 ? filtered[selectedIndex] : null;

  const stats = useMemo(() => {
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const newMsgs = messages.filter((m) => m.status === "new");
    const oldestNewTs = newMsgs.reduce((min, m) => {
      const t = new Date(m.created_at).getTime();
      return Number.isFinite(t) && t < min ? t : min;
    }, Infinity);
    const oldestWait = Number.isFinite(oldestNewTs) ? formatDurationCompact(now - oldestNewTs) : null;

    const repliedMsgs = messages.filter((m) => m.status === "replied");
    const replied7d = repliedMsgs.filter((m) => new Date(m.updated_at).getTime() >= weekAgo).length;
    const deltas = repliedMsgs
      .map((m) => new Date(m.updated_at).getTime() - new Date(m.created_at).getTime())
      .filter((d) => Number.isFinite(d) && d > 0);
    const avgReply =
      deltas.length > 0 ? formatDurationCompact(deltas.reduce((s, d) => s + d, 0) / deltas.length) : "—";

    return { oldestWait, avgReply, replied7d };
  }, [messages]);

  async function updateStatus(msg: ContactMessage, status: ContactMessageStatus) {
    setBusyMsgId(msg.id);
    try {
      const updated = await api.admin.updateContactMessage(msg.id, { status });
      onMessagesChange(messages.map((x) => (x.id === msg.id ? updated : x)));
      await onRefresh();
      toast(`Marked as ${status}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update message", "error");
    } finally {
      setBusyMsgId(null);
    }
  }

  async function saveNote(msg: ContactMessage) {
    const draft = noteDrafts[msg.id] ?? "";
    setBusyMsgId(msg.id);
    try {
      const updated = await api.admin.updateContactMessage(msg.id, { admin_note: draft });
      onMessagesChange(messages.map((x) => (x.id === msg.id ? updated : x)));
      setNoteDrafts((prev) => ({ ...prev, [msg.id]: updated.admin_note || "" }));
      toast("Note saved");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save note", "error");
    } finally {
      setBusyMsgId(null);
    }
  }

  async function deleteMessage(msg: ContactMessage) {
    const ok = await swalConfirm({
      title: "Delete enquiry?",
      text: `Permanently remove the message from ${msg.name} (${msg.email})? This cannot be undone.`,
      confirmText: "Delete",
    });
    if (!ok) return;
    setBusyMsgId(msg.id);
    try {
      await api.admin.deleteContactMessage(msg.id);
      onMessagesChange(messages.filter((x) => x.id !== msg.id));
      await onRefresh();
      setMobileDetailOpen(false);
      toast("Enquiry deleted");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not delete message", "error");
    } finally {
      setBusyMsgId(null);
    }
  }

  async function copyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(true);
      toast("Email copied");
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      toast("Could not copy email", "error");
    }
  }

  function stepSelection(delta: -1 | 1) {
    const target = selectedIndex + delta;
    if (target >= 0 && target < filtered.length) {
      setSelectedId(filtered[target].id);
    }
  }

  const noteDraft = selected ? (noteDrafts[selected.id] ?? selected.admin_note ?? "") : "";
  const noteDirty = selected ? noteDraft !== (selected.admin_note || "") : false;
  const mailtoHref = selected
    ? `mailto:${selected.email}?subject=${encodeURIComponent(`Re: ${selected.topic_label || selected.topic_id || "Your enquiry"}`)}`
    : "#";

  return (
    <div className="space-y-3.5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">New enquiries</p>
            <p className="mt-0.5 text-[22px] leading-tight font-bold tracking-tight tabular-nums text-foreground">
              {counts.new}
            </p>
            <p className="mt-0.5 truncate text-[11.5px] text-muted">
              {stats.oldestWait ? `Oldest waiting ${stats.oldestWait}` : "Inbox zero — all clear"}
            </p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
            <Inbox className="h-[17px] w-[17px]" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Avg. reply time</p>
            <p className="mt-0.5 text-[22px] leading-tight font-bold tracking-tight tabular-nums text-foreground">
              {stats.avgReply}
            </p>
            <p className="mt-0.5 truncate text-[11.5px] text-muted">Across replied threads</p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-success-soft text-success">
            <Clock className="h-[17px] w-[17px]" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Replied (7 days)</p>
            <p className="mt-0.5 text-[22px] leading-tight font-bold tracking-tight tabular-nums text-foreground">
              {stats.replied7d}
            </p>
            <p className="mt-0.5 truncate text-[11.5px] text-muted">{counts.all} total stored enquiries</p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
            <Check className="h-[17px] w-[17px]" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Email forwarding</p>
            <p
              className={`mt-0.5 truncate text-[16px] leading-tight font-bold ${
                brevoReady ? "text-success" : "text-warning"
              }`}
            >
              {brevoReady ? "Brevo Active" : "Needs Setup"}
            </p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
              {forwardAddress || "No reply-to inbox set"}
            </p>
          </div>
          <div
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${
              brevoReady ? "bg-success-soft text-success" : "bg-warning-soft text-warning"
            }`}
          >
            <Mail className="h-[17px] w-[17px]" />
          </div>
        </div>
      </div>

      {/* Split-Pane Master-Detail Inbox */}
      <div className="grid min-h-[560px] overflow-hidden rounded-[16px] border border-border bg-surface lg:h-[640px] lg:grid-cols-[360px_1fr]">
        {/* Left Queue */}
        <div
          className={`flex min-h-0 flex-col border-border bg-surface lg:border-r ${
            mobileDetailOpen ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="space-y-2.5 border-b border-border bg-surface p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, email, or message..."
                aria-label="Search enquiries"
                className="focus-ring h-9 w-full rounded-[9px] border border-border bg-background pr-3 pl-9 text-[12.5px] text-foreground placeholder:text-muted/80 focus:border-accent"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by status">
                {(
                  [
                    ["", `All (${counts.all})`],
                    ["new", `New (${counts.new})`],
                    ["replied", "Replied"],
                    ["archived", "Archived"],
                  ] as const
                ).map(([val, label]) => {
                  const active = statusFilter === val;
                  return (
                    <button
                      key={val || "all"}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`focus-ring rounded-[7px] px-2 py-1 text-[11.5px] font-semibold transition ${
                        active ? "bg-[var(--deep)] text-[var(--on-deep-chip)]" : "text-muted hover:bg-surface-2 hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <select
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                aria-label="Filter by topic"
                className="focus-ring max-w-[130px] rounded-[7px] border border-border bg-surface px-2 py-1 text-[11.5px] font-medium text-foreground focus:border-accent"
              >
                <option value="">All topics</option>
                {topicOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border">
            {loading && messages.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted">Loading enquiries...</div>
            ) : filtered.length === 0 ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center p-6 text-center">
                <Inbox className="h-8 w-8 text-muted/60" />
                <p className="mt-2 text-sm font-medium text-foreground">No matching enquiries</p>
                <p className="mt-0.5 text-xs text-muted">
                  {query || statusFilter || topicFilter
                    ? "Try clearing your search or status filter."
                    : "Messages submitted via /contact will appear here."}
                </p>
                {(query || statusFilter || topicFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setStatusFilter("");
                      setTopicFilter("");
                    }}
                    className="mt-3 text-xs font-semibold text-accent hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              filtered.map((m) => {
                const isSelected = m.id === selected?.id;
                const isNew = m.status === "new";
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(m.id);
                      setMobileDetailOpen(true);
                    }}
                    className={`focus-ring block w-full px-3.5 py-3 text-left transition-colors ${
                      isSelected
                        ? "bg-accent-soft/80 shadow-[inset_3px_0_0_var(--accent)]"
                        : isNew
                          ? "bg-surface hover:bg-surface-2/60"
                          : "bg-background/40 hover:bg-surface-2/60"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {isNew && <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                      <span
                        className={`truncate text-[13px] ${
                          isNew ? "font-bold text-foreground" : "font-semibold text-body"
                        }`}
                      >
                        {m.name}
                      </span>
                      <span className="ml-auto shrink-0 text-[11px] font-medium text-muted">
                        {formatRelativeTime(m.created_at)}
                      </span>
                    </div>
                    <p className={`mt-0.5 truncate text-[11.5px] text-muted ${isNew ? "pl-[15px]" : ""}`}>
                      {m.email}
                    </p>
                    <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-body">{m.message}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-[6px] px-2 py-0.5 text-[10.5px] font-semibold capitalize ${
                          m.status === "new"
                            ? "bg-accent-soft text-accent"
                            : m.status === "replied"
                              ? "bg-success-soft text-success"
                              : "bg-surface-2 text-muted"
                        }`}
                      >
                        {m.status}
                      </span>
                      <span className="max-w-[180px] truncate rounded-[6px] border border-border bg-background px-2 py-0.5 text-[10.5px] font-medium text-body">
                        {m.topic_label || m.topic_id}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border bg-background/60 px-3.5 py-2.5 text-[11.5px] text-muted">
            <span>
              Showing {filtered.length} of {counts.all}
            </span>
            <button
              type="button"
              onClick={() => setSortOrder((prev) => (prev === "newest" ? "oldest" : "newest"))}
              className="font-semibold text-foreground hover:text-accent"
            >
              Sorted: {sortOrder === "newest" ? "Newest first" : "Oldest first"}
            </button>
          </div>
        </div>

        {/* Right Detail Pane */}
        <div className={`flex min-h-0 flex-col bg-surface ${mobileDetailOpen ? "flex" : "hidden lg:flex"}`}>
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-muted">
              <Mail className="h-9 w-9 opacity-45" />
              <p className="mt-2 text-sm font-medium text-foreground">Select an enquiry to view details</p>
              <p className="mt-0.5 text-xs">Choose a message from the queue on the left.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileDetailOpen(false)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border text-muted hover:bg-surface-2 lg:hidden"
                    aria-label="Back to inbox list"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold ${avatarTone(selected.id)}`}
                  >
                    {getInitials(selected.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-[16px] font-bold text-foreground">{selected.name}</h3>
                      <span
                        className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          selected.status === "new"
                            ? "bg-accent-soft text-accent"
                            : selected.status === "replied"
                              ? "bg-success-soft text-success"
                              : "bg-surface-2 text-muted"
                        }`}
                      >
                        {selected.status}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                      <span className="truncate">{selected.email}</span>
                      <button
                        type="button"
                        onClick={() => copyEmail(selected.email)}
                        className="inline-flex items-center gap-1 rounded-[5px] bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent hover:opacity-85"
                      >
                        {copiedEmail ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedEmail ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={mailtoHref}
                    className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-[9px] bg-accent px-3 py-1.5 text-[12.5px] font-semibold text-accent-fg hover:bg-accent-2"
                  >
                    <Reply className="h-3.5 w-3.5" /> Reply via email
                  </a>
                  {selected.status !== "replied" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyMsgId === selected.id}
                      onClick={() => updateStatus(selected, "replied")}
                    >
                      <Check className="h-3.5 w-3.5" /> Mark replied
                    </Button>
                  )}
                  {selected.status !== "archived" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyMsgId === selected.id}
                      onClick={() => updateStatus(selected, "archived")}
                    >
                      <Archive className="h-3.5 w-3.5" /> Archive
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyMsgId === selected.id}
                      onClick={() => updateStatus(selected, "new")}
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reopen
                    </Button>
                  )}
                  <button
                    type="button"
                    disabled={busyMsgId === selected.id}
                    onClick={() => deleteMessage(selected)}
                    className="focus-ring grid h-9 w-9 place-items-center rounded-[9px] border border-danger/30 text-danger transition hover:bg-danger-soft disabled:opacity-40"
                    title="Delete enquiry"
                    aria-label="Delete enquiry"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-border bg-background/60 px-5 py-2.5 text-[12px] text-muted">
                <span>
                  Topic: <strong className="font-semibold text-foreground">{selected.topic_label || selected.topic_id}</strong>
                </span>
                <span>
                  Submitted:{" "}
                  <strong className="font-semibold text-foreground">
                    {new Date(selected.created_at).toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </strong>
                </span>
                <span>
                  ID: <strong className="font-mono font-semibold text-foreground">#{selected.id}</strong>
                </span>
                {selected.emailed && (
                  <span className="inline-flex items-center gap-1 font-semibold text-success sm:ml-auto">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Forwarded via Brevo
                  </span>
                )}
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <div className="rounded-[12px] border border-border bg-background/70 p-4">
                  <div className="mb-2 flex items-center justify-between text-[11px] font-bold tracking-wider text-muted uppercase">
                    <span>Customer Message</span>
                    <span className="font-medium tracking-normal normal-case">Via /contact form</span>
                  </div>
                  <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground">
                    {selected.message}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-surface px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-foreground">Reply opens in your mail client</p>
                    <p className="mt-0.5 truncate font-mono text-[11.5px] text-muted">
                      To: {selected.email} · Re: {selected.topic_label || selected.topic_id}
                    </p>
                  </div>
                  <a
                    href={mailtoHref}
                    className="focus-ring inline-flex min-h-8 items-center gap-1.5 rounded-[8px] border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-foreground hover:bg-surface-2"
                  >
                    <Mail className="h-3.5 w-3.5" /> Open mail draft
                  </a>
                </div>

                <div className="rounded-[12px] border border-warning/35 bg-warning-soft/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-bold text-warning">
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5" /> Internal Admin Note
                    </span>
                    <span className="text-[11px] font-medium">Private · never shown to user</span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={noteDraft}
                    onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [selected.id]: e.target.value }))}
                    placeholder="Add triage notes, Razorpay payment IDs, or follow-up reminders..."
                    className={`${TEXTAREA_CLS} mt-2.5 border-warning/40 bg-surface text-[12.5px]`}
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-warning">
                    <span>
                      {noteDirty ? "Unsaved edit · " : "Saved · "}
                      {noteDraft.length} / 1000 characters
                    </span>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={busyMsgId === selected.id || !noteDirty}
                      onClick={() => saveNote(selected)}
                    >
                      Save note
                    </Button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border bg-background/60 px-5 py-2.5 text-[12px] text-muted">
                <span>
                  Enquiry {selectedIndex + 1} of {filtered.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="secondary" disabled={selectedIndex <= 0} onClick={() => stepSelection(-1)}>
                    <ChevronLeft className="h-3.5 w-3.5" /> Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={selectedIndex < 0 || selectedIndex >= filtered.length - 1}
                    onClick={() => stepSelection(1)}
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
