"use client";

import { ArrowRight, FileUp, Lock } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import type { MarketScore } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { LiveProgress } from "./LiveProgress";
import { MarketScoreView } from "./MarketScoreView";
import { Button, buttonClass, Card, ErrorBox } from "./ui";

/* Free resume score for visitors: no account, nothing saved. Shows the score, the market and the top 3 fixes;
   signing up unlocks the full plan, history and everything else. */
export function PublicScore() {
  const [role, setRole] = useState("");
  const [years, setYears] = useState("");
  const [city, setCity] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MarketScore | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const ready = role.trim().length >= 2 && years !== "" && (file || text.trim().length >= 200);

  async function submit() {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("role", role.trim());
    form.append("years", years);
    form.append("city", city.trim());
    if (file && !paste) form.append("file", file);
    else form.append("text", text);
    try {
      setResult(await api.publicResumeScore(form));
      trackEvent("activation_resume_score", { has_file: Boolean(file && !paste) });
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't score the resume");
    } finally {
      setBusy(false);
    }
  }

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
              className="focus-ring flex w-full flex-col items-center rounded-2xl border-2 border-dashed border-border px-6 py-8 text-center transition hover:border-foreground"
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
          <Button variant="primary" size="lg" loading={busy} disabled={!ready} onClick={submit}>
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
        <div id="result" className="scroll-mt-6">
          <MarketScoreView
            s={result}
            extra={
              <div className="mt-4 rounded-xl bg-foreground p-4 text-background">
                <p className="text-sm font-semibold">Get the full plan, free</p>
                <p className="mt-1 text-sm opacity-80">
                  Every fix, your score over time, tailored resumes for each job, fresh matching jobs every morning and
                  who to contact for a referral.
                </p>
                <Link
                  href="/signup"
                  className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-background px-4 text-sm font-bold text-foreground"
                >
                  Create a free account <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            }
          />
          <p className="mt-4 text-center text-xs text-muted">
            Already have an account?{" "}
            <Link href="/login?next=/score" className={buttonClass("ghost", "sm")}>
              Log in to see your saved score
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}
