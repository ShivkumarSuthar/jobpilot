"use client";

import { AlarmClock, Check, ChevronDown, Copy, Mail, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiError } from "@/lib/api";
import type { FollowUp } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { useToast } from "./Toast";
import { Button, buttonClass, Card } from "./ui";

const SHOW_FIRST = 5; // oldest first; the rest behind "Show all" so the board stays in view

/* Applications with no answer after a week, each with a ready (editable) follow-up message.
   Free: the message is a template from the backend, no AI call. */
export function FollowUps({ refreshKey = 0, onSent }: { refreshKey?: number; onSent?: () => void }) {
  const [items, setItems] = useState<FollowUp[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    api
      .followups()
      .then((f) => {
        setItems(f);
        setOpen((o) => o ?? (f.length === 1 ? f[0].job.id : null));
      })
      .catch(() => setItems([]));
  }, [refreshKey]);

  if (!items || items.length === 0) return null;

  return (
    <Card className="p-4 sm:px-5 sm:py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-sm">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] bg-warning-soft text-warning">
            <AlarmClock className="h-4 w-4" />
          </span>
          <div>
            <span className="font-semibold">
              {items.length} follow-up{items.length > 1 ? "s" : ""} ready to send
            </span>
            <span className="block text-xs text-muted">Applied 7+ days ago with no reply yet</span>
          </div>
        </div>
        <Button size="sm" variant={expanded ? "ghost" : "secondary"} onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Hide" : "Review messages"}
          <ChevronDown className={`h-3.5 w-3.5 transition ${expanded ? "rotate-180" : ""}`} />
        </Button>
      </div>

      {expanded && (
        <div className="mt-4 border-t border-border pt-2">
          <ul className="divide-y divide-border">
            {(all ? items : items.slice(0, SHOW_FIRST)).map((it) => (
              <FollowUpItem
                key={it.job.id}
                item={it}
                open={open === it.job.id}
                onToggle={() => setOpen((o) => (o === it.job.id ? null : it.job.id))}
                onSent={() => {
                  setItems((xs) => (xs ?? []).filter((x) => x.job.id !== it.job.id));
                  onSent?.();
                }}
              />
            ))}
          </ul>
          {items.length > SHOW_FIRST && (
            <button onClick={() => setAll((a) => !a)} className={buttonClass("ghost", "sm", "mt-1 w-full")}>
              {all ? "Show fewer" : `Show all ${items.length}`}
              <ChevronDown className={`h-3.5 w-3.5 transition ${all ? "rotate-180" : ""}`} />
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

/* The same follow-up, on the job's own page: shown only when this job's follow-up is due. */
export function JobFollowUp({ jobId, onSent }: { jobId: number; onSent?: () => void }) {
  const [item, setItem] = useState<FollowUp | null>(null);
  useEffect(() => {
    api
      .followups()
      .then((f) => setItem(f.find((x) => x.job.id === jobId) ?? null))
      .catch(() => setItem(null));
  }, [jobId]);
  if (!item) return null;
  return (
    <div className="rounded-[12px] border border-[var(--line)] bg-warning-soft/40 px-3.5 py-1">
      <p className="flex items-center gap-2 pt-2.5 text-sm font-semibold">
        <AlarmClock className="h-4 w-4 text-warning" /> No reply yet: a follow-up is ready (free)
      </p>
      <ul>
        <FollowUpItem
          item={item}
          open
          hideHeader
          onToggle={() => undefined}
          onSent={() => {
            setItem(null);
            onSent?.();
          }}
        />
      </ul>
    </div>
  );
}

function FollowUpItem({
  item,
  open,
  onToggle,
  onSent,
  hideHeader = false,
}: {
  item: FollowUp;
  open: boolean;
  hideHeader?: boolean;
  onToggle: () => void;
  onSent: () => void;
}) {
  const { job, message, mail } = item;
  const [subject, setSubject] = useState(message.subject);
  const [body, setBody] = useState(message.body);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const applied = job.applied_at ? new Date(job.applied_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      toast("Copied. Send it by email or as a LinkedIn message.");
    } catch {
      toast("Couldn't copy. Select the text and copy it.", "error");
    }
  }

  // Mailed from Gmail here: reply inside that same thread, so the recruiter sees the whole conversation
  async function sendInThread() {
    setBusy(true);
    try {
      await api.sendFollowup(job.id, { subject, body });
      toast(`Sent to ${mail?.to.join(", ")} in the same Gmail thread.${message.last ? "" : " Next reminder in a week."}`, "success");
      onSent();
    } catch (e) {
      const err = e as ApiError;
      toast(err.message || "Couldn't send. Please try again.", "error");
      setBusy(false);
    }
  }

  async function sent() {
    setBusy(true);
    try {
      await api.followupSent(job.id);
      toast(message.last ? "Marked as sent. No more reminders for this one." : "Marked as sent. Next reminder in a week.");
      onSent();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
      setBusy(false);
    }
  }

  return (
    <li className="py-3">
      {!hideHeader && (
      <button onClick={onToggle} className="focus-ring flex w-full items-center gap-3 rounded-[8px] text-left" aria-expanded={open}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{job.title}</span>
          <span className="block truncate text-xs text-muted">
            {job.company} · applied {applied} · follow-up {message.number} of 2
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
      </button>
      )}

      {open && (
        <div className={`${hideHeader ? "" : "mt-3 "}space-y-2.5`}>
          {mail && (
            <p className="text-xs text-muted">
              To <span className="font-medium text-foreground">{mail.to.join(", ")}</span>, as a reply in the same Gmail
              thread as your first mail.
            </p>
          )}
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            readOnly={!!mail}
            title={mail ? "Kept the same as your first mail, so Gmail keeps them in one thread" : undefined}
            className={`${inputCls} ${mail ? "text-muted" : ""}`}
            aria-label="Subject"
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={9}
            className={`${inputCls} leading-relaxed`}
            aria-label="Message"
          />
          {!mail && hideHeader && (
            <p className="text-xs text-muted">
              Send it to the recruiter or hiring manager (see &quot;Who to contact&quot; below), by email or LinkedIn. Then
              mark it as sent.
            </p>
          )}
          {!mail && !hideHeader && (
            <p className="text-xs text-muted">
              Send it to the recruiter or hiring manager (find them on the{" "}
            <Link href={`/jobs/${job.id}`} className="font-medium text-foreground underline">
              job page
            </Link>
            ), by email or LinkedIn. Then mark it as sent.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={copy}>
              <Copy className="h-3.5 w-3.5" /> Copy
            </Button>
            <a
              href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
              className={buttonClass("secondary", "sm")}
            >
              <Mail className="h-3.5 w-3.5" /> Open in email
            </a>
            {mail ? (
              <>
                <Button variant="ghost" size="sm" disabled={busy} onClick={sent}>
                  <Check className="h-3.5 w-3.5" /> I sent it myself
                </Button>
                <Button variant="primary" size="sm" loading={busy} onClick={sendInThread}>
                  <Send className="h-3.5 w-3.5" /> Send in Gmail thread
                </Button>
              </>
            ) : (
              <Button variant="primary" size="sm" loading={busy} onClick={sent}>
                <Check className="h-3.5 w-3.5" /> I sent it
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
