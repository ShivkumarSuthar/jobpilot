"use client";

import { AlertTriangle, Ghost, Info, OctagonAlert, ShieldCheck, ShieldQuestion, Undo2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import type { Job, ReportReason, TrustLevel } from "@/lib/types";
import { useToast } from "./Toast";
import { Button } from "./ui";

/* Fake-hiring check. Severity is shown by colour (red scam, amber worth checking, green verified) and the icon. */
export const TRUST: Record<TrustLevel, { label: string; short: string; icon: typeof ShieldCheck; cls: string; hint: string }> = {
  scam: {
    label: "Scam risk",
    short: "Scam risk",
    icon: OctagonAlert,
    cls: "bg-danger-soft text-danger ring-1 ring-inset ring-danger/25 font-semibold",
    hint: "This post shows clear signs of a job scam. Never pay money or share ID, bank details or OTPs to get a job.",
  },
  ghost: {
    label: "Possible ghost job",
    short: "Ghost job?",
    icon: Ghost,
    cls: "bg-warning-soft text-warning ring-1 ring-inset ring-warning/25 font-semibold",
    hint: "The company may not be actively hiring for this role. Applying is fine, but don't count on a reply.",
  },
  caution: {
    label: "Check before applying",
    short: "Check first",
    icon: AlertTriangle,
    cls: "bg-warning-soft text-warning font-medium",
    hint: "Something about this post is worth checking before you apply.",
  },
  unverified: {
    label: "Unverified employer",
    short: "Unverified",
    icon: ShieldQuestion,
    cls: "bg-surface-2 text-muted",
    hint: "From a job board or aggregator. No red flags found, but the employer is not verified.",
  },
  verified: {
    label: "Verified employer",
    short: "Verified employer",
    icon: ShieldCheck,
    cls: "bg-success-soft text-success font-medium",
    hint: "Posted on the company's own hiring system, where only the company can post. No red flags found.",
  },
};

export function TrustBadge({ job, full = false }: { job: Job; full?: boolean }) {
  if (!job.trust) return null;
  const t = TRUST[job.trust.level];
  const Icon = t.icon;
  const problems = job.trust.reasons.filter((r) => r.kind !== "ok" && r.kind !== "info").map((r) => r.text);
  const title = [t.label, ...problems].join("\n• ");
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs whitespace-nowrap ${t.cls}`}
      title={title}
    >
      <Icon className="h-3.5 w-3.5" />
      {full ? t.label : t.short}
    </span>
  );
}

const REPORTS: { reason: ReportReason; label: string }[] = [
  { reason: "scam", label: "Scam / asks for money" },
  { reason: "not_hiring", label: "Not really hiring" },
  { reason: "closed", label: "Job is closed" },
];

export function TrustPanel({ job, onChange }: { job: Job; onChange: (job: Job) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  if (!job.trust) return null;
  const t = TRUST[job.trust.level];
  const Icon = t.icon;
  const mine = job.trust.my_report;

  async function report(reason: ReportReason | null) {
    setBusy(reason ?? "undo");
    try {
      onChange(await api.reportJob(job.id, reason));
      toast(
        reason ? "Thanks, reported. Other users with this job will see it, and it was moved to Skipped for you." : "Report withdrawn",
        "success",
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex items-start gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] ${t.cls}`}>
          <Icon className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold">{t.label}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">{t.hint}</p>
        </div>
      </div>

      {job.trust.reasons.length > 0 && (
        <ul className="mt-4 space-y-2 text-sm">
          {job.trust.reasons.map((r, i) => (
            <li key={i} className="flex gap-2">
              {r.kind === "ok" ? (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              ) : r.kind === "info" ? (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
              ) : r.kind === "scam" ? (
                <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" />
              ) : r.kind === "ghost" ? (
                <Ghost className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span className={r.kind === "info" ? "text-muted" : ""}>{r.text}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-muted">
        Based on where the job came from, the post&apos;s text, how long it has been listed and user reports. These are
        warning signs, not proof.
      </p>

      <div className="mt-4 border-t border-border pt-4">
        {mine ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>
              You reported: <b>{REPORTS.find((r) => r.reason === mine)?.label}</b>
            </span>
            <Button size="sm" variant="ghost" loading={busy === "undo"} onClick={() => report(null)}>
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </Button>
          </div>
        ) : (
          <>
            <p className="mb-2 text-xs font-medium text-muted">Something wrong with this job? Report it:</p>
            <div className="grid gap-2 sm:flex sm:flex-wrap">
              {REPORTS.map((r) => (
                <Button key={r.reason} size="sm" loading={busy === r.reason} disabled={!!busy} onClick={() => report(r.reason)}>
                  {r.label}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
