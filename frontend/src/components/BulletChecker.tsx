"use client";

import { Check, Lock, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { api } from "@/lib/api";
import { clearDraft, loadDraft, saveDraft, takeRunFlag } from "@/lib/toolDraft";
import type { BulletCheck, BulletResult } from "@/lib/types";
import { ToolUnlock } from "./ToolUnlock";
import { Button, Card, ErrorBox } from "./ui";

const TOOL = "bullets";
const PATH = "/resume-bullet-checker";
type Draft = { text: string };

const SAMPLE = `- Responsible for testing the mobile app
- Increased revenue by 300% across 50 projects with 100% success
- Reduced payment API response time from 420ms to 180ms by adding Redis caching`;

const LABELS: Record<string, string> = {
  start: "weak first word",
  result: "no clear result",
  length: "length",
  person: "\"I / my / we\"",
  active: "passive voice",
  buzz: "buzzwords",
  believable: "number may look made up",
};

function tone(score: number): string {
  return score >= 80 ? "text-success" : score >= 55 ? "text-[var(--warning)]" : "text-danger";
}

function BulletCard({ b }: { b: BulletResult }) {
  const failed = b.items.filter((i) => !i.ok);
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <span className={`w-10 shrink-0 text-xl font-bold tabular-nums ${tone(b.score)}`}>{b.score}</span>
        <div className="min-w-0">
          <p className="text-sm font-medium">{b.text}</p>
          {failed.length === 0 ? (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-success">
              <Check className="h-4 w-4" aria-hidden /> Strong bullet
            </p>
          ) : (
            <ul className="mt-1.5 space-y-1">
              {failed.map((i) => (
                <li key={i.id} className="flex gap-2 text-sm">
                  <X className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
                  <span>
                    <span className="font-medium">{i.text}.</span> <span className="text-muted">{i.fix}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </li>
  );
}

/* Resume bullet point checker: a score per bullet (agent/bullet_check.py). Without an account: the overall score,
   issue counts and the weakest bullet in full; logged in: every bullet with its fixes. */
export function BulletChecker() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulletCheck | null>(null);

  async function run(t: string) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("text", t);
    try {
      const r = await api.bulletCheck(form);
      setResult(r);
      if (r.locked) saveDraft<Draft>(TOOL, { text: r.bullets_text || t });
      else clearDraft(TOOL);
      trackEvent("free_tool_check", { tool: TOOL, locked: r.locked });
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the bullet points");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const d = loadDraft<Draft>(TOOL);
    if (!d) return;
    setText(d.text);
    if (takeRunFlag()) void run(d.text);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const issues = result ? Object.entries(result.counts).filter(([, n]) => n > 0) : [];

  return (
    <div className="space-y-6">
      <Card>
        <label htmlFor="bullets" className="text-sm font-semibold">
          Your bullet points, one per line
        </label>
        <textarea
          id="bullets"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          maxLength={20000}
          placeholder={SAMPLE}
          className="mt-2 w-full rounded-[12px] border border-border bg-background p-3 text-sm leading-relaxed outline-none focus:border-foreground"
        />
        <ErrorBox message={error} />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" loading={busy} disabled={text.trim().length < 20} onClick={() => run(text)}>
            Check my bullets
          </Button>
          <button type="button" onClick={() => setText(SAMPLE)} className="text-sm font-medium underline underline-offset-2">
            Try an example
          </button>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden /> Free. Nothing is saved on our servers.
          </span>
        </div>
      </Card>

      {result && (
        <div id="result" className="scroll-mt-6 space-y-4">
          <Card>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
              <p className={`text-5xl font-bold tabular-nums ${tone(result.score)}`}>{result.score}</p>
              <p className="pb-1 text-sm text-muted">
                out of 100 · {result.count} bullet{result.count === 1 ? "" : "s"} checked
              </p>
            </div>
            {issues.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                {issues.map(([k, n]) => (
                  <span key={k} className="rounded-full bg-surface-2 px-2.5 py-1 font-medium">
                    {n} × {LABELS[k] || k}
                  </span>
                ))}
              </div>
            )}
            {result.repeated.length > 0 && (
              <p className="mt-3 text-sm text-muted">
                3 or more bullets start with {result.repeated.map((w) => `"${w}"`).join(", ")}: vary the first verb.
              </p>
            )}
          </Card>

          {result.locked ? (
            <>
              <Card>
                <p className="mb-3 text-sm font-semibold">Your weakest bullet</p>
                <ul>
                  <BulletCard b={result.weakest} />
                </ul>
              </Card>
              {result.count > 1 && (
                <ToolUnlock
                  nextStep={result.next_step}
                  path={PATH}
                  title={`See the fixes for all ${result.count} bullets`}
                  points={["A score and exact fixes for every bullet", "Which numbers a recruiter may not believe, and why"]}
                />
              )}
            </>
          ) : (
            <Card>
              <ul className="divide-y divide-border">
                {[...result.bullets]
                  .sort((a, b) => a.score - b.score)
                  .map((b) => (
                    <BulletCard key={b.text} b={b} />
                  ))}
              </ul>
              <p className="mt-4 text-sm text-muted">
                Next: <Link href="/ats-resume-checker" className="font-medium text-foreground underline">check the whole resume for ATS</Link> or{" "}
                <Link href="/resume-score" className="font-medium text-foreground underline">compare it with real job posts</Link>.
              </p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
