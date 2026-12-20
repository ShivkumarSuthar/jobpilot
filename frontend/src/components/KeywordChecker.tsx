"use client";

import { Check, Lock, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { api } from "@/lib/api";
import { EXTENSION_ONLY } from "@/lib/siteMode";
import { clearDraft, loadDraft, saveDraft, takeRunFlag } from "@/lib/toolDraft";
import type { KeywordCheck } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { appendResume, ResumeField, resumeReady } from "./ResumeField";
import { ToolUnlock } from "./ToolUnlock";
import { Button, Card, ErrorBox } from "./ui";

const TOOL = "keywords";
const PATH = "/resume-keyword-checker";
type Draft = { jd: string; text: string };

const years = (y: [number, number] | null) => (y ? (y[0] === y[1] ? `${y[0]} years` : `${y[0]}–${y[1]} years`) : null);

/* Resume vs job description: which of the post's skills the resume shows and which it misses.
   Without an account: the match % and counts; logged in: the skill lists (agent/routes_tools.py). */
export function KeywordChecker() {
  const [jd, setJd] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<KeywordCheck | null>(null);

  async function run(d: { jd: string; file: File | null; text: string; paste: boolean }) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("jd", d.jd);
    appendResume(form, d.file, d.text, d.paste);
    try {
      const r = await api.keywordCheck(form);
      setResult(r);
      if (r.locked) saveDraft<Draft>(TOOL, { jd: d.jd, text: r.resume_text || d.text });
      else clearDraft(TOOL);
      trackEvent("free_tool_check", { tool: TOOL, locked: r.locked });
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the resume");
    } finally {
      setBusy(false);
    }
  }

  // Back from sign-up / login: fill the form in again and run the full check.
  useEffect(() => {
    const d = loadDraft<Draft>(TOOL);
    if (!d) return;
    setJd(d.jd);
    setText(d.text);
    setPaste(true);
    if (takeRunFlag()) void run({ jd: d.jd, file: null, text: d.text, paste: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const ready = jd.trim().length >= 150 && resumeReady(file, text, paste);

  return (
    <div className="space-y-6">
      <Card>
        <div className="grid gap-5 lg:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Job description</span>
            <textarea
              value={jd}
              onChange={(e) => setJd(e.target.value)}
              rows={10}
              placeholder="Paste the full job post, including the requirements"
              className={`${inputCls} leading-relaxed`}
            />
          </label>
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">Your resume</span>
            <ResumeField file={file} text={text} paste={paste} onFile={setFile} onText={setText} onPaste={setPaste} />
          </div>
        </div>
        <ErrorBox message={error} />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" loading={busy} disabled={!ready} onClick={() => run({ jd, file, text, paste })}>
            Check my keywords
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
              <p className="text-5xl font-bold tabular-nums">{result.match_pct}%</p>
              <p className="pb-1 text-sm text-muted">
                {result.locked
                  ? `${result.matched_count} of ${result.matched_count + result.missing_count} skills from the job post are in your resume · ${result.missing_count} missing`
                  : `${result.matched.length} of ${result.matched.length + result.missing.length} skills from the job post are in your resume`}
              </p>
            </div>
            {result.jd_years && (
              <p className="mt-2 text-sm">
                The post asks for <strong>{years(result.jd_years)}</strong> of experience
                {!result.locked && result.resume_years !== null && <> · your resume shows about {result.resume_years} years</>}.
              </p>
            )}
          </Card>

          {result.locked ? (
            <ToolUnlock
              nextStep={result.next_step}
              path={PATH}
              title={`See the ${result.missing_count} missing skills`}
              points={[
                "Every skill from the post you're missing, most-mentioned first",
                "The ones you already match, to put higher in your resume",
                "Your experience against what the post asks for",
              ]}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <h2 className="font-semibold">Missing from your resume ({result.missing.length})</h2>
                <p className="mt-1 text-xs text-muted">
                  Add the ones you really have, in your skills and in a project or work line. Don&apos;t add what you
                  haven&apos;t used: interviews check.
                </p>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {result.missing.map((s) => (
                    <li key={s.skill} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <X className="h-4 w-4 text-danger" aria-hidden /> {s.skill}
                      </span>
                      <span className="text-xs text-muted">mentioned {s.mentions}×</span>
                    </li>
                  ))}
                </ul>
              </Card>
              <Card>
                <h2 className="font-semibold">Already in your resume ({result.matched.length})</h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {result.matched.map((s) => (
                    <li key={s.skill} className="flex items-center gap-2">
                      <Check className="h-4 w-4 text-success" aria-hidden /> {s.skill}
                    </li>
                  ))}
                </ul>
                {result.extra_skills.length > 0 && (
                  <p className="mt-4 text-xs text-muted">
                    Also in your resume, not asked for here: {result.extra_skills.join(", ")}.
                  </p>
                )}
              </Card>
              <p className="text-sm text-muted md:col-span-2">
                Next: <Link href="/resume-score" className="font-medium text-foreground underline">score your resume against many posts</Link>{" "}
                or{" "}
                <Link href={EXTENSION_ONLY ? "/chrome-extension" : "/dashboard"} className="font-medium text-foreground underline">
                  {EXTENSION_ONLY ? "tailor your resume in the Chrome extension" : "get a tailored resume for this job"}
                </Link>.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
