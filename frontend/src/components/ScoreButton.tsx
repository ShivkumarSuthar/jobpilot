"use client";

import { useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type { Job } from "@/lib/types";

/** "Check match": the AI match score for one job, straight from a list (the cheap first step, before tailoring).
 *  Same flow as the job page's ScoreNow: the price question (confirmCoinAction, never `quick`), the "Not enough
 *  sparks" question on a 402 (useTask), and a bell note when it finishes after the person left the page. */
export function ScoreButton({
  job,
  onScored,
  primary = false,
  small = false,
}: {
  job: Job;
  onScored: (j: Job) => void;
  primary?: boolean;
  /** the dashed pill that sits in a table's score column */
  small?: boolean;
}) {
  const toast = useToast();
  const task = useTask<Job>(`job:${job.id}:score`, {
    onDone: (j, late) => {
      onScored(j);
      if (!late) toast(`${j.score ?? "—"}% match for ${job.title}`);
    },
    // 402 (not enough sparks) already got its own question from api.ts; anything else is shown as an error popup
    onError: (message, status, late) => {
      if (status !== 402 && !late) toast(message, "error");
    },
  });

  async function score() {
    const ok = await confirmCoinAction({ kinds: ["score"], action: "AI match score" });
    if (!ok) return;
    task.run(() => api.scoreJob(job.id), {
      label: "AI match score",
      doneMessage: "Your AI match score is ready",
      href: `/jobs/${job.id}`,
    });
  }

  return (
    <button
      type="button"
      onClick={score}
      disabled={task.running}
      title={small ? "Get the AI match score for this job" : undefined}
      className={
        small
          ? "focus-ring rounded-full border border-dashed border-[var(--line)] px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap text-[var(--muted)] hover:border-[var(--foreground)] hover:text-[var(--foreground)] disabled:opacity-60"
          : `btn-press focus-ring rounded-[12px] px-4 py-[11px] text-[14px] font-bold whitespace-nowrap ${primary ? "btn-press-fill" : ""}`
      }
    >
      {task.running ? "Checking…" : "Check match"}
    </button>
  );
}
