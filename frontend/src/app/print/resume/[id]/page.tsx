"use client";

import { ArrowLeft, Check, Download, Loader2, Pencil, Printer } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";
import { RESUME_TEMPLATES, ResumeAddControls, ResumeDocument, type ResumeTemplate } from "@/components/ResumeDocument";
import { api } from "@/lib/api";
import type { TailoredResume } from "@/lib/types";

/** Print & full-screen preview/editor view of a job's tailored resume. */
export default function PrintResumePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const jobId = Number(id);
  const [resume, setResume] = useState<TailoredResume | null>(null);
  const [company, setCompany] = useState<string>("");
  const [jobTitle, setJobTitle] = useState<string>("");
  const [template, setTemplate] = useState<ResumeTemplate>("classic");
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraft = useRef<TailoredResume | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("template");
    if (t === "compact" || t === "modern" || t === "classic" || t === "skills") setTemplate(t);
    const isEdit = sp.get("mode") === "edit";
    setEditMode(isEdit);

    api
      .job(jobId)
      .then((j) => {
        if (!j.tailored_resume) throw new Error("This job has no tailored resume yet.");
        setResume(j.tailored_resume);
        latestDraft.current = j.tailored_resume;
        setCompany(j.company || "");
        setJobTitle(j.title || "");
        document.title = `${j.tailored_resume.name || "Resume"} - ${j.company}`.replace(/[\\/:*?"<>|]/g, "");
        if (!isEdit) {
          setTimeout(() => window.print(), 400);
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the resume"));
  }, [jobId]);

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  async function persistResume(next: TailoredResume) {
    setSaving("saving");
    try {
      const saved = (await api.saveJobResume(jobId, next)).tailored_resume;
      latestDraft.current = saved;
      setSaving("saved");
      try {
        localStorage.setItem(`applyalter:job-resume-updated:${jobId}`, String(Date.now()));
      } catch {
        /* ignore storage quota errors */
      }
    } catch {
      setSaving("error");
    }
  }

  function handleChange(next: TailoredResume) {
    setResume(next);
    latestDraft.current = next;
    setSaving("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void persistResume(next);
    }, 550);
  }

  async function handlePrint() {
    if (saveTimer.current && latestDraft.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
      await persistResume(latestDraft.current);
    }
    window.print();
  }

  return (
    <div className={`min-h-screen pb-10 print:bg-white print:py-0 print:pb-0 ${editMode ? "bg-neutral-200/80 dark:bg-neutral-900" : "bg-neutral-100 py-6"}`}>
      {editMode ? (
        <header className="no-print sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={`/jobs/${jobId}?tab=resume`}
                className="focus-ring inline-flex items-center gap-1.5 rounded-[8px] border border-border px-2.5 py-1.5 text-xs font-medium text-muted hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to job
              </Link>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    {resume?.name || "Tailored Resume"}
                    {company ? ` — ${company}` : ""}
                  </p>
                  {saving === "saving" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">
                      <Loader2 className="h-3 w-3 animate-spin" /> Saving...
                    </span>
                  )}
                  {saving === "saved" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      <Check className="h-3 w-3" /> Saved
                    </span>
                  )}
                  {saving === "error" && (
                    <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                      Save failed — check connection
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted">
                  {jobTitle ? `${jobTitle} · ` : ""}100% A4 preview · Click any text to edit
                </p>
              </div>
            </div>

            {resume && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap gap-1 rounded-[12px] border border-border bg-surface-2/60 p-1">
                  {RESUME_TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTemplate(t.id)}
                      className={`rounded-[8px] px-2.5 py-1 text-xs font-medium transition ${
                        template === t.id
                          ? "bg-foreground text-background"
                          : "text-muted hover:text-foreground"
                      }`}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="focus-ring inline-flex items-center gap-1.5 rounded-[12px] bg-foreground px-3.5 py-2 text-xs font-semibold text-background transition hover:opacity-90"
                >
                  <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                </button>
              </div>
            )}
          </div>
        </header>
      ) : (
        <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-4 text-sm text-neutral-700">
          <span>In the print window choose <b>Save as PDF</b> as the destination.</span>
          {resume && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as ResumeTemplate)}
                aria-label="Resume layout"
                className="rounded-[8px] border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium"
              >
                {RESUME_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setEditMode(true)}
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-neutral-300 bg-white px-3 py-1.5 font-medium text-neutral-800 hover:bg-neutral-50"
              >
                <Pencil className="h-3.5 w-3.5" /> Edit / Add
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-neutral-800 px-3 py-1.5 font-medium text-white hover:bg-neutral-900"
              >
                <Download className="h-4 w-4" /> Save as PDF
              </button>
            </div>
          )}
        </div>
      )}

      <main className={editMode ? "px-3 pt-5 sm:px-6 print:p-0" : ""}>
        {editMode && resume && (
          <div className="no-print mx-auto mb-4 max-w-[210mm] space-y-2">
            <ResumeAddControls resume={resume} onChange={handleChange} />
            <p className="px-1 text-[11px] text-muted">
              Click any text on the sheet below to edit it directly. Hover an item to remove it (×) or click &quot;+ add line&quot; inside bullets. Changes auto-save.
            </p>
          </div>
        )}

        {error ? (
          <p className="text-center text-sm text-neutral-600">{error}</p>
        ) : resume ? (
          <div className="mx-auto max-w-[210mm] shadow-lg print:shadow-none">
            <ResumeDocument
              resume={resume}
              template={template}
              onChange={editMode ? handleChange : undefined}
            />
          </div>
        ) : (
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-400" />
          </div>
        )}
      </main>
    </div>
  );
}
