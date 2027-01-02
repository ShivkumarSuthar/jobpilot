"use client";

import { Check, Lock, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { api } from "@/lib/api";
import { clearDraft, loadDraft, saveDraft, takeRunFlag } from "@/lib/toolDraft";
import type { LengthCheck } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { appendResume, ResumeField, resumeReady } from "./ResumeField";
import { ToolUnlock } from "./ToolUnlock";
import { Button, Card, ErrorBox } from "./ui";

const TOOL = "length";
const PATH = "/resume-length-checker";
type Draft = { text: string; years: string };

const VERDICT = {
  short: { title: "Too short", tone: "text-[var(--warning)]" },
  good: { title: "The right length", tone: "text-success" },
  long: { title: "Too long", tone: "text-danger" },
} as const;

const SECTION_NAMES: Record<string, string> = {
  header: "Name & contact",
  summary: "Summary",
  experience: "Experience",
  projects: "Projects",
  skills: "Skills",
  education: "Education",
  certifications: "Certifications & awards",
};

/* Resume length checker (agent/length_check.py): words and pages against the band for the person's experience.
   Without an account: the verdict; logged in: words per section, long bullets and every fix. */
export function LengthChecker() {
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [paste, setPaste] = useState(false);
  const [years, setYears] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LengthCheck | null>(null);

  async function run(d: { file: File | null; text: string; paste: boolean; years: string }) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("years", d.years);
    appendResume(form, d.file, d.text, d.paste);
    try {
      const r = await api.lengthCheck(form);
      setResult(r);
      if (r.locked) saveDraft<Draft>(TOOL, { text: r.resume_text || d.text, years: d.years });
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
    setYears(d.years);
    setPaste(true);
    if (takeRunFlag()) void run({ file: null, text: d.text, paste: true, years: d.years });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const ready = years !== "" && resumeReady(file, text, paste);
  const v = result ? VERDICT[result.verdict] : null;

  return (
    <div className="space-y-6">
      <Card>
        <label className="mb-4 block max-w-[220px] space-y-1.5">
          <span className="block text-sm font-medium">Years of experience</span>
          <input
            type="number"
            min={0}
            max={50}
            step={0.5}
            value={years}
            onChange={(e) => setYears(e.target.value)}
            placeholder="e.g. 0 for a fresher"
            className={inputCls}
          />
        </label>
        <ResumeField file={file} text={text} paste={paste} onFile={setFile} onText={setText} onPaste={setPaste} />
        <ErrorBox message={error} />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" loading={busy} disabled={!ready} onClick={() => run({ file, text, paste, years })}>
            Check my resume length
          </Button>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden /> Free. Nothing is saved on our servers.
          </span>
        </div>
      </Card>

      {result && v && (
        <div id="result" className="scroll-mt-6 space-y-4">
          <Card>
            <p className={`text-3xl font-bold ${v.tone}`}>{v.title}</p>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {result.words} words ·{" "}
              {result.pdf_pages ? `${result.pdf_pages} page${result.pdf_pages > 1 ? "s" : ""} (PDF)` : `about ${result.est_pages} pages`}
            </p>
            <p className="mt-3 text-sm">
              For {result.band.label.toLowerCase()}: <b>{result.band.min}–{result.band.max} words</b>, at most{" "}
              <b>
                {result.band.pages} page{result.band.pages > 1 ? "s" : ""}
              </b>
              .
            </p>
            <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
              <div
                className={`h-full rounded-full ${result.verdict === "good" ? "bg-[var(--green)]" : "bg-[var(--warning)]"}`}
                style={{ width: `${Math.min(100, Math.round((100 * result.words) / (result.band.max * 1.4)))}%` }}
              />
            </div>
          </Card>

          {result.locked ? (
            result.fix_count > 0 ? (
              <ToolUnlock
                nextStep={result.next_step}
                path={PATH}
                title={`See ${result.fix_count === 1 ? "the fix" : `the ${result.fix_count} fixes`}`}
                points={["Words in each section, so you know where to cut or add", "Your bullets that are too long to skim"]}
              />
            ) : null
          ) : (
            <Card>
              {result.fixes.length > 0 ? (
                <ul className="space-y-2">
                  {result.fixes.map((f) => (
                    <li key={f} className="flex gap-2 text-sm">
                      <X className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden /> {f}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2 text-sm text-success">
                  <Check className="h-4 w-4" aria-hidden /> Nothing to fix: the length suits your experience.
                </p>
              )}
              {result.sections.length > 0 && (
                <div className="mt-5">
                  <p className="text-sm font-semibold">Words per section</p>
                  <ul className="mt-2 space-y-1.5 text-sm">
                    {result.sections.map((s, i) => (
                      <li key={`${s.name}-${i}`} className="grid grid-cols-[170px_minmax(0,1fr)_44px] items-center gap-3">
                        <span className="truncate">{SECTION_NAMES[s.name] || s.name}</span>
                        <span className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                          <span className="block h-full rounded-full bg-[var(--deep)]" style={{ width: `${Math.round((100 * s.words) / Math.max(1, result.words))}%` }} />
                        </span>
                        <span className="text-right tabular-nums text-muted">{s.words}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result.long_bullets.length > 0 && (
                <div className="mt-5 rounded-[12px] bg-surface-2 p-4 text-sm">
                  <p className="font-medium">Bullets to shorten</p>
                  <ul className="mt-1 list-disc pl-5 text-muted">
                    {result.long_bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="mt-4 text-sm text-muted">
                Next: <Link href="/resume-bullet-checker" className="font-medium text-foreground underline">score each bullet</Link> or{" "}
                <Link href="/resume-builder" className="font-medium text-foreground underline">rebuild it in a one-page template</Link>.
              </p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
