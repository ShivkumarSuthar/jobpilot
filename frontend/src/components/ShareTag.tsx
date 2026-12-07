import { Clock, Lock, Users } from "lucide-react";
import type { Job } from "@/lib/types";

/** For a job the user added by hand: who can see it. Nothing for jobs found by the search. */
export function ShareTag({ job, className = "" }: { job: Pick<Job, "share_status" | "share_reason">; className?: string }) {
  const s = job.share_status;
  if (!s) return null;
  const look = {
    pending: {
      icon: <Clock className="h-3 w-3" aria-hidden="true" />,
      label: "Only you · in review",
      title: "Only you can see this job. We're checking it; once approved, others looking for this role get it too.",
      cls: "bg-warning-soft text-warning",
    },
    approved: {
      icon: <Users className="h-3 w-3" aria-hidden="true" />,
      label: "Shared",
      title: "Approved: others whose search fits this role get it in their list too.",
      cls: "bg-[var(--mint)] text-[var(--gdark)]",
    },
    rejected: {
      icon: <Lock className="h-3 w-3" aria-hidden="true" />,
      label: "Only you",
      title: job.share_reason ? `Not shared with others: ${job.share_reason}` : "Not shared with others. It stays in your list.",
      cls: "bg-[var(--surface-2)] text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--grey)]",
    },
  }[s];
  return (
    <span
      title={look.title}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-[2px] text-[11.5px] font-bold whitespace-nowrap ${look.cls} ${className}`}
    >
      {look.icon}
      {look.label}
    </span>
  );
}
