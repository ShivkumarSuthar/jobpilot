"use client";

import { Check, ChevronDown, ClipboardCheck, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ResumeCheckResult } from "@/lib/types";
import { PromptBlock } from "./InterviewPrep";
import { Card, Skeleton } from "./ui";

/* Base resume check: tailoring can't rescue a weak master resume. Instant free checks + a deep-review
   prompt for the user's own AI assistant (no AI runs on our side, cost zero). */
export function ResumeCheck({ refreshKey = 0 }: { refreshKey?: number }) {
  const [data, setData] = useState<ResumeCheckResult | null>(null);
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    api
      .resumeCheck()
      .then((d) => (setData(d), setMissing(false)))
      .catch(() => setMissing(true));
  }, [refreshKey]);

  if (missing) return null; // no resume yet: the upload card says so
  const c = data?.checks;

  return (
    <Card>
      {/* Collapsed to one fixed-height row by default: the page doesn't jump when the check loads. */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="focus-ring flex w-full items-center gap-3 rounded-xl text-left"
      >
        <span className="text-accent">
          <ClipboardCheck className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Check your resume</span>
          <span className="block truncate text-sm text-muted">
            {c ? `${c.passed} of ${c.total} checks passed. ${c.passed < c.total ? "See what to fix" : "Looks good"}, plus a free deep review.` : "Checking..."}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
      </button>

      {!open ? null : !c ? (
        <Skeleton className="mt-4 h-40" />
      ) : (
        <>
          <p className="mt-4 mb-4 text-sm text-muted">
            Every tailored resume starts from this one. Fix these once and every application gets better.
          </p>
          <ul className="space-y-2.5">
            {c.items.map((i) => (
              <li key={i.id} className="flex items-start gap-2.5 text-sm">
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                    i.ok ? "bg-foreground text-background" : "border border-dashed border-foreground"
                  }`}
                >
                  {i.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                </span>
                <span className="min-w-0">
                  <span className={i.ok ? "" : "font-medium"}>{i.text}</span>
                  {i.fix && <span className="block text-muted">{i.fix}</span>}
                </span>
              </li>
            ))}
          </ul>
          {(c.examples.weak.length > 0 || c.examples.no_numbers.length > 0) && (
            <div className="mt-4 rounded-xl bg-surface-2 p-4 text-xs">
              <p className="mb-1.5 font-semibold">Points to improve first</p>
              <ul className="list-disc space-y-1 pl-4 text-muted">
                {[...c.examples.weak, ...c.examples.no_numbers.filter((x) => !c.examples.weak.includes(x))]
                  .slice(0, 4)
                  .map((x) => (
                    <li key={x} className="line-clamp-2">
                      {x}
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <p className="mt-3 text-sm">
            <Link href="/score" className="font-semibold underline">
              See your market score
            </Link>{" "}
            <span className="text-muted">: how your skills compare with what jobs like yours ask for.</span>
          </p>
          <p className="mt-3 text-xs text-muted">
            These are quick text checks. For a real review (scores, rewritten points, a summary for your target roles),
            use the prompt below.
          </p>
          <div className="mt-4">
            <PromptBlock
              step={1}
              icon={<Sparkles className="h-4 w-4" />}
              title="Deep review with your AI assistant (free)"
              body="Your resume, target roles and the skills real job posts asked for are already inside. The assistant gives scores, the 10 most important fixes and rewritten points, and asks you for numbers instead of making them up."
              note="You paste it yourself; JobPilot sends nothing anywhere."
              prompt={data!.prompt}
            />
          </div>
        </>
      )}
    </Card>
  );
}
