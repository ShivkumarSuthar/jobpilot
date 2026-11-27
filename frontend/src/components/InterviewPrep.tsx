"use client";

import { ArrowUpRight, ChevronDown, ClipboardCopy, Globe, Lightbulb, Mic, ShieldAlert, Swords } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import type { InterviewPrompts } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, Skeleton } from "./ui";

/* Interview prep without AI cost: ready-made prompts the user pastes into their own Gemini / ChatGPT / Claude.
   One click copies the prompt and opens the assistant in a new tab. */

const ASSISTANTS = [
  { name: "Gemini", href: "https://gemini.google.com/app" },
  { name: "ChatGPT", href: "https://chatgpt.com/" },
  { name: "Claude", href: "https://claude.ai/new" },
];

type Round = "mixed" | "technical" | "hr";

export function InterviewPrep({ jobId }: { jobId: number }) {
  const [round, setRound] = useState<Round>("mixed");
  const [questions, setQuestions] = useState(8);
  const [data, setData] = useState<InterviewPrompts | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .interviewPrompts(jobId, round, questions)
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"));
  }, [jobId, round, questions]);
  useEffect(load, [load]);

  if (error) return <p className="text-sm text-muted">{error}</p>;
  if (!data) return <Skeleton className="h-64 !rounded-xl" />;

  return (
    <div className="space-y-6">
      <div className="flex gap-3 rounded-xl border-2 border-foreground p-4 text-sm leading-relaxed">
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">Free: use your own AI assistant</p>
          <p className="mt-1 text-muted">
            Each button <b className="text-foreground">copies a ready-made prompt</b> (this job and your resume are
            already inside) and opens the assistant. Just <b className="text-foreground">paste</b> (Ctrl+V) and send.
            Works with the free versions of Gemini, ChatGPT and Claude.
          </p>
        </div>
      </div>

      {!data.has_resume && (
        <div className="flex gap-3 rounded-xl border border-dashed border-foreground p-4 text-sm">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Upload your resume in{" "}
            <Link href="/settings" className="font-semibold underline">
              Settings
            </Link>{" "}
            to unlock the prep pack and mock interview. They are built from your resume.
          </p>
        </div>
      )}

      {data.prep && (
        <PromptBlock
          step={1}
          icon={<Lightbulb className="h-4 w-4" />}
          title="Interview prep pack"
          body="15 likely questions (each with why it's likely and an answer outline from your resume), your weak spots, questions to ask them, and a company research checklist."
          note="Predicted from the job post and your resume, not this company's real questions."
          prompt={data.prep}
        />
      )}

      {data.mock && (
        <PromptBlock
          step={2}
          icon={<Swords className="h-4 w-4" />}
          title="Mock interview"
          body="The assistant plays the interviewer: one question at a time, a score and a better answer after each of yours, and a final report."
          prompt={data.mock}
          options={
            <div className="flex flex-wrap gap-2">
              <select
                value={round}
                onChange={(e) => setRound(e.target.value as Round)}
                className="focus-ring h-9 rounded-lg border border-border bg-background px-2.5 text-sm"
                aria-label="Interview round"
              >
                <option value="mixed">Mixed round</option>
                <option value="technical">Technical round</option>
                <option value="hr">HR round</option>
              </select>
              <select
                value={questions}
                onChange={(e) => setQuestions(Number(e.target.value))}
                className="focus-ring h-9 rounded-lg border border-border bg-background px-2.5 text-sm"
                aria-label="Number of questions"
              >
                {[5, 8, 10, 15].map((n) => (
                  <option key={n} value={n}>
                    {n} questions
                  </option>
                ))}
              </select>
            </div>
          }
          tip={
            <span className="inline-flex items-start gap-1.5">
              <Mic className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Want to practise speaking? Use the voice mode in the Gemini or ChatGPT mobile app: paste the prompt, then
              answer out loud.
            </span>
          }
        />
      )}

      <PromptBlock
        step={data.has_resume ? 3 : 1}
        icon={<Globe className="h-4 w-4" />}
        title="Real interview experiences"
        body="Asks the assistant to search the web for what candidates reported about this company's interviews (rounds, questions, tips), with a source link for each."
        note="Needs web search: Gemini and ChatGPT search by default; in Claude turn on web search. If nothing is found, it should say so."
        prompt={data.experiences}
      />

      <p className="text-[11px] leading-relaxed text-muted">
        Prompts 1 and 2 contain your resume. You paste them yourself into the assistant you choose; JobPilot sends
        nothing anywhere. The web-search prompt does not include your resume.
      </p>
    </div>
  );
}

export function PromptBlock({
  step,
  icon,
  title,
  body,
  note,
  prompt,
  options,
  tip,
}: {
  step: number;
  icon: ReactNode;
  title: string;
  body: string;
  note?: string;
  prompt: string;
  options?: ReactNode;
  tip?: ReactNode;
}) {
  const toast = useToast();
  const [text, setText] = useState(prompt);
  const [open, setOpen] = useState(false);
  useEffect(() => setText(prompt), [prompt]);

  function copy(openUrl?: string, name?: string) {
    // Open first (still inside the click, so pop-up blockers allow it), then copy.
    if (openUrl) window.open(openUrl, "_blank", "noopener,noreferrer");
    navigator.clipboard.writeText(text).then(
      () => toast(name ? `Prompt copied. Paste it in ${name} (Ctrl+V)` : "Prompt copied", "success"),
      () => toast("Couldn't copy. Open “See / edit the prompt” and copy it by hand.", "error"),
    );
  }

  return (
    <section className="rounded-2xl border border-border p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">
          {step}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[15px] font-semibold">
            {icon} {title}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>
          {note && <p className="mt-1 text-xs text-muted italic">{note}</p>}
        </div>
      </div>

      {options && <div className="mt-4">{options}</div>}

      <div className="mt-4 flex flex-wrap gap-2">
        {ASSISTANTS.map((a) => (
          <Button key={a.name} size="sm" variant="soft" onClick={() => copy(a.href, a.name)}>
            Copy &amp; open {a.name} <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
        ))}
        <Button size="sm" onClick={() => copy()}>
          <ClipboardCopy className="h-3.5 w-3.5" /> Copy only
        </Button>
      </div>
      {tip && <p className="mt-3 text-xs text-muted">{tip}</p>}

      <button
        onClick={() => setOpen((v) => !v)}
        className="focus-ring mt-4 inline-flex items-center gap-1 rounded text-xs font-medium text-muted hover:text-foreground"
        aria-expanded={open}
      >
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} /> See / edit the prompt
      </button>
      {open && (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={14}
          className="focus-ring mt-2 w-full rounded-xl border border-border bg-background p-3 font-mono text-xs leading-relaxed"
          aria-label={`${title} prompt`}
        />
      )}
    </section>
  );
}

export const interviewTabHref = (jobId: number) => `/jobs/${jobId}?tab=interview`;
