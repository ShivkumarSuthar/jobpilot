"use client";

import { FileUp, Lock } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { EXTENSION_ONLY } from "@/lib/siteMode";
import { trackEvent } from "@/lib/analytics";
import { clearDraft, loadDraft, saveDraft, takeRunFlag } from "@/lib/toolDraft";
import type { MarketScore, PublicScoreLocked } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { LiveProgress } from "./LiveProgress";
import { MarketScoreView } from "./MarketScoreView";
import { ToolUnlock } from "./ToolUnlock";
import { Button, Card, ErrorBox } from "./ui";

const TOOL = "score";
type Draft = { role: string; years: string; city: string; text: string };

/* Free resume score on /resume-score. Nothing is saved. Without an account: the score and how many fixes were
   found; logged in: the full result (market, skills, every fix). The input is kept in this browser across sign-up
   so the full score runs by itself on return (lib/toolDraft.ts). */
export function PublicScore({
  initialYears = "",
  path = "/resume-score",
}: {
  /** /fresher-resume-checker starts at "0" years. */
  initialYears?: string;
  /** The page to come back to after sign-up. */
  path?: string;
} = {}) {
  const [role, setRole] = useState("");
  const [years, setYears] = useState(initialYears);
  const [city, setCity] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(MarketScore & { locked: false }) | PublicScoreLocked | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const ready = role.trim().length >= 2 && years !== "" && (paste ? text.trim().length >= 200 : Boolean(file));

  async function submit(d: { role: string; years: string; city: string; file: File | null; text: string; paste: boolean }) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("role", d.role.trim());
    form.append("years", d.years);
    form.append("city", d.city.trim());
    if (d.file && !d.paste) form.append("file", d.file);
    else form.append("text", d.text);
    try {
      const r = await api.publicResumeScore(form);
      setResult(r);
      if (r.locked) saveDraft<Draft>(TOOL, { role: d.role, years: d.years, city: d.city, text: r.resume_text || d.text });
      else clearDraft(TOOL);
      trackEvent("activation_resume_score", { has_file: Boolean(d.file && !d.paste), locked: r.locked });
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't score the resume");
    } finally {
      setBusy(false);
    }
  }

  // Back from sign-up / login: fill the form in again and run the full score.
  useEffect(() => {
    const d = loadDraft<Draft>(TOOL);
    if (!d) return;
    setRole(d.role);
    setYears(d.years);
    setCity(d.city);
    setText(d.text);
    setPaste(true);
    if (takeRunFlag()) void submit({ ...d, file: null, paste: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  return (
    <div className="space-y-6">
      <Card>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Role you want</span>
            <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. MERN developer" className={inputCls} />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Years of experience</span>
            <input
              type="number"
              min={0}
              max={50}
              step={0.5}
              value={years}
              onChange={(e) => setYears(e.target.value)}
              placeholder="e.g. 4"
              className={inputCls}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">
              City <span className="font-normal text-muted">(optional)</span>
            </span>
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Bangalore" className={inputCls} />
          </label>
        </div>

        <div className="mt-4">
          {paste ? (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              placeholder="Paste your whole resume text here"
              className={`${inputCls} leading-relaxed`}
              aria-label="Resume text"
            />
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="focus-ring flex w-full flex-col items-center rounded-[16px] border-2 border-dashed border-border px-6 py-8 text-center transition hover:border-foreground"
            >
              <FileUp className="mb-2 h-6 w-6" />
              <span className="text-sm font-medium">{file ? file.name : "Choose your resume (PDF, TXT or MD, up to 5 MB)"}</span>
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.txt,.md"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <button type="button" onClick={() => setPaste((p) => !p)} className="mt-2 text-xs font-medium text-muted underline">
            {paste ? "Upload a file instead" : "Or paste the text"}
          </button>
        </div>

        <ErrorBox message={error} />
        <LiveProgress
          active={busy}
          className="mt-4"
          title="Calculating your free market score"
          steps={[
            "Reading your resume",
            "Comparing against live hiring trends",
            "Identifying top 3 high-impact fixes",
          ]}
          intervalMs={2400}
        />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            size="lg"
            loading={busy}
            disabled={!ready}
            onClick={() => submit({ role, years, city, file, text, paste })}
          >
            Get my score
          </Button>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" /> Free. Your resume is read, scored and not saved.
          </span>
        </div>
        <p className="mt-3 text-xs text-muted">
          Want to build or reformat your resume first?{" "}
          <Link href="/resume-builder" className="font-medium text-foreground underline underline-offset-2">
            Try the free Resume Builder
          </Link>
          .
        </p>
      </Card>

      {result && (
        <div id="result" className="scroll-mt-6 space-y-4">
          {result.locked ? (
            <>
              <Card>
                <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
                  <p className="text-5xl font-bold tabular-nums">{result.total}</p>
                  <p className="pb-1 text-sm text-muted">
                    out of 100 for {result.role}
                    {result.market.enough ? ` · compared with ${result.market.n} recent job posts` : ""}
                  </p>
                </div>
                {result.fixes > 0 && (
                  <p className="mt-2 text-sm">
                    We found <strong>{result.fixes}</strong> fix{result.fixes === 1 ? "" : "es"} that would raise this score.
                  </p>
                )}
              </Card>
              <ToolUnlock
                nextStep={result.next_step}
                path={path}
                title={result.fixes > 0 ? `See your ${result.fixes} fixes and where you lose points` : "See where you lose points"}
                points={[
                  "Your score in five parts: skills, level, impact, ATS and profile",
                  "The skills recent posts ask for, and which ones your resume shows",
                  "Every fix, biggest gain first",
                ]}
              />
            </>
          ) : (
            <MarketScoreView
              s={result}
              extra={
                <p className="mt-4 text-sm text-muted">
                  {EXTENSION_ONLY ? (
                    <>
                      Want job-by-job match scores?{" "}
                      <Link href="/chrome-extension" className="font-medium text-foreground underline">
                        Use the ApplyAlter Chrome extension
                      </Link>
                      .
                    </>
                  ) : (
                    <>
                      Want this every week?{" "}
                      <Link href="/score" className="font-medium text-foreground underline">
                        Keep your score history in the app
                      </Link>
                      .
                    </>
                  )}
                </p>
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
