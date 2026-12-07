"use client";

import { AlertTriangle, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { api } from "@/lib/api";
import { clearDraft, loadDraft, saveDraft, takeRunFlag } from "@/lib/toolDraft";
import type { FakeJobCheck, ScamLevel } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { ToolUnlock } from "./ToolUnlock";
import { Button, Card, ErrorBox } from "./ui";

const TOOL = "scam";
const PATH = "/fake-job-checker";
type Draft = { post: string; company: string; contact: string };

const LOOK: Record<ScamLevel, { icon: typeof ShieldAlert; cls: string; label: string }> = {
  high: { icon: ShieldAlert, cls: "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100", label: "High risk" },
  medium: { icon: AlertTriangle, cls: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100", label: "Be careful" },
  low: { icon: ShieldCheck, cls: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100", label: "No common red flags" },
};

/* Fake job checker: red flags in a job post or recruiter message (fees, ID/OTP requests, WhatsApp-only contact...).
   The risk level is always shown, with or without an account; the reasons need one (agent/routes_tools.py). */
export function FakeJobChecker() {
  const [post, setPost] = useState("");
  const [company, setCompany] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FakeJobCheck | null>(null);

  async function run(d: Draft) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("post", d.post);
    form.append("company", d.company);
    form.append("contact", d.contact);
    try {
      const r = await api.fakeJobCheck(form);
      setResult(r);
      if (r.locked) saveDraft<Draft>(TOOL, d);
      else clearDraft(TOOL);
      trackEvent("free_tool_check", { tool: TOOL, locked: r.locked, level: r.level });
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the post");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const d = loadDraft<Draft>(TOOL);
    if (!d) return;
    setPost(d.post);
    setCompany(d.company);
    setContact(d.contact);
    if (takeRunFlag()) void run(d);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const look = result ? LOOK[result.level] : null;
  const flagCount = result ? result.counts.scam + result.counts.caution + result.counts.ghost : 0;

  return (
    <div className="space-y-6">
      <Card>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Job post or message you received</span>
          <textarea
            value={post}
            onChange={(e) => setPost(e.target.value)}
            rows={9}
            placeholder="Paste the whole job post, WhatsApp / SMS message or email"
            className={`${inputCls} leading-relaxed`}
          />
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">
              Company name <span className="font-normal text-muted">(optional)</span>
            </span>
            <input value={company} onChange={(e) => setCompany(e.target.value)} className={inputCls} placeholder="As written in the post" />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">
              Recruiter&apos;s email or number <span className="font-normal text-muted">(optional)</span>
            </span>
            <input value={contact} onChange={(e) => setContact(e.target.value)} className={inputCls} placeholder="e.g. hr.jobs@gmail.com" />
          </label>
        </div>
        <ErrorBox message={error} />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" loading={busy} disabled={post.trim().length < 80} onClick={() => run({ post, company, contact })}>
            Check this job
          </Button>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden /> Free. Nothing is saved on our servers.
          </span>
        </div>
      </Card>

      {result && look && (
        <div id="result" className="scroll-mt-6 space-y-4">
          <div className={`rounded-2xl border p-5 ${look.cls}`}>
            <p className="flex items-center gap-2 text-lg font-bold">
              <look.icon className="h-5 w-5" aria-hidden /> {look.label}
            </p>
            <p className="mt-1 text-sm">{result.verdict}</p>
            {result.level !== "low" && (
              <p className="mt-2 text-sm font-semibold">
                Never pay a fee or share your Aadhaar, PAN, bank details or an OTP to get a job.
              </p>
            )}
          </div>

          {result.locked ? (
            flagCount > 0 ? (
              <ToolUnlock
                nextStep={result.next_step}
                path={PATH}
                title={`See the ${flagCount} red flag${flagCount === 1 ? "" : "s"} we found`}
                points={["What exactly looks wrong in this post, and why", "How to check the company before you reply"]}
              />
            ) : null
          ) : (
            flagCount > 0 && (
              <Card>
                <h2 className="font-semibold">What we found</h2>
                <ul className="mt-3 space-y-2 text-sm">
                  {result.flags.scam.map((f) => (
                    <li key={f} className="flex gap-2">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden /> {f}
                    </li>
                  ))}
                  {[...result.flags.caution, ...result.flags.ghost].map((f) => (
                    <li key={f} className="flex gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden /> {f}
                    </li>
                  ))}
                </ul>
              </Card>
            )
          )}
          <p className="text-xs text-muted">
            This reads the text for patterns common in job scams. It can&apos;t prove a job is real or fake: check the company&apos;s
            own website and careers page, and never pay to get hired.
          </p>
        </div>
      )}
    </div>
  );
}
