"use client";

import { Check, Lock, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { api } from "@/lib/api";
import { clearDraft, loadDraft, saveDraft, takeRunFlag } from "@/lib/toolDraft";
import type { AtsCheck } from "@/lib/types";
import { appendResume, ResumeField, resumeReady } from "./ResumeField";
import { ToolUnlock } from "./ToolUnlock";
import { Button, Card, ErrorBox } from "./ui";

const TOOL = "ats";
const PATH = "/ats-resume-checker";
type Draft = { text: string };

/* ATS resume checker: can applicant-tracking software read this resume (contact details, sections, numbers in
   bullets, length...)? Without an account: the score; logged in: every check with its fix (resume_check.checks). */
export function AtsChecker() {
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AtsCheck | null>(null);

  async function run(d: { file: File | null; text: string; paste: boolean }) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    appendResume(form, d.file, d.text, d.paste);
    try {
      const r = await api.atsCheck(form);
      setResult(r);
      if (r.locked) saveDraft<Draft>(TOOL, { text: r.resume_text || d.text });
      else clearDraft(TOOL);
      trackEvent("free_tool_check", { tool: TOOL, locked: r.locked });
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the resume");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const d = loadDraft<Draft>(TOOL);
    if (!d) return;
    setText(d.text);
    setPaste(true);
    if (takeRunFlag()) void run({ file: null, text: d.text, paste: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const failed = result ? result.total - result.passed : 0;

  return (
    <div className="space-y-6">
      <Card>
        <ResumeField file={file} text={text} paste={paste} onFile={setFile} onText={setText} onPaste={setPaste} />
        <ErrorBox message={error} />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" loading={busy} disabled={!resumeReady(file, text, paste)} onClick={() => run({ file, text, paste })}>
            Check my resume
          </Button>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden /> Free. Nothing is saved on our servers.
          </span>
        </div>
      </Card>

      {result && (
        <div id="result" className="scroll-mt-6 space-y-4">
          <Card>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
              <p className="text-5xl font-bold tabular-nums">{result.score}</p>
              <p className="pb-1 text-sm text-muted">
                out of 100 · {result.passed} of {result.total} checks passed
              </p>
            </div>
          </Card>
          {result.locked ? (
            failed > 0 ? (
              <ToolUnlock
                nextStep={result.next_step}
                path={PATH}
                title={`See the ${failed} thing${failed === 1 ? "" : "s"} to fix`}
                points={["Each failed check and exactly how to fix it", "Examples from your own resume: weak lines and points without numbers"]}
              />
            ) : null
          ) : (
            <Card>
              <ul className="divide-y divide-border">
                {result.items.map((i) => (
                  <li key={i.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    {i.ok ? (
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Passed" />
                    ) : (
                      <X className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-label="Fix this" />
                    )}
                    <div>
                      <p className="text-sm font-medium">{i.text}</p>
                      {!i.ok && <p className="mt-0.5 text-sm text-muted">{i.fix}</p>}
                    </div>
                  </li>
                ))}
              </ul>
              {(result.examples.weak.length > 0 || result.examples.no_numbers.length > 0) && (
                <div className="mt-5 rounded-xl bg-surface-2 p-4 text-sm">
                  {result.examples.weak.length > 0 && (
                    <>
                      <p className="font-medium">Lines to start with a stronger verb</p>
                      <ul className="mt-1 list-disc pl-5 text-muted">
                        {result.examples.weak.map((b) => <li key={b}>{b}</li>)}
                      </ul>
                    </>
                  )}
                  {result.examples.no_numbers.length > 0 && (
                    <>
                      <p className="mt-3 font-medium">Points that could use a number</p>
                      <ul className="mt-1 list-disc pl-5 text-muted">
                        {result.examples.no_numbers.map((b) => <li key={b}>{b}</li>)}
                      </ul>
                    </>
                  )}
                </div>
              )}
              <p className="mt-4 text-sm text-muted">
                Next: <Link href="/resume-score" className="font-medium text-foreground underline">compare your resume with real job posts</Link> or{" "}
                <Link href="/resume-builder" className="font-medium text-foreground underline">rebuild it in an ATS-friendly template</Link>.
              </p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
