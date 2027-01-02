"use client";

import { ArrowLeft, Loader2, Printer } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { RESUME_TEMPLATES, ResumeDocument } from "@/components/ResumeDocument";
import { api } from "@/lib/api";
import { loadResumePreview } from "@/lib/resumePreview";
import type { ResumeTemplateId, TailoredResume } from "@/lib/types";

export default function ResumeBuilderPreviewPage() {
  const [resume, setResume] = useState<TailoredResume | null>(null);
  const [template, setTemplate] = useState<ResumeTemplateId>("classic");
  const [isSample, setIsSample] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const snap = loadResumePreview();
    if (snap) {
      Promise.resolve().then(() => {
        if (!alive) return;
        setResume(snap.resume);
        setTemplate(snap.template || "classic");
        setIsSample(Boolean(snap.isSample));
        document.title = `${snap.resume.name || "Resume"} - A4 Preview`.replace(/[\\/:*?"<>|]/g, "");
        setLoading(false);
      });
      return () => {
        alive = false;
      };
    }
    api
      .resumeBuilder()
      .then((d) => {
        if (!alive) return;
        setResume(d.resume);
        setTemplate(d.template || "classic");
        document.title = `${d.resume.name || "Resume"} - A4 Preview`.replace(/[\\/:*?"<>|]/g, "");
      })
      .catch(() => {
        if (alive) setError("Open this page from Resume Builder to preview your live draft.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-neutral-200/80 pb-10 dark:bg-neutral-900 print:bg-white print:pb-0">
      <header className="no-print sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/resume-builder"
              className="focus-ring inline-flex items-center gap-1.5 rounded-[8px] border border-border px-2.5 py-1.5 text-xs font-medium text-muted hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Builder
            </Link>
            <div>
              <p className="text-sm font-semibold text-foreground">
                {resume?.name || "Resume"} — Full A4 Preview
                {isSample && (
                  <span className="ml-2 rounded-[8px] bg-surface-2 px-2 py-0.5 text-[11px] font-normal text-muted">
                    Sample
                  </span>
                )}
              </p>
              <p className="text-[11px] text-muted">100% A4 scale (210mm) · ATS-ready layout</p>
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
                onClick={() => window.print()}
                className="focus-ring inline-flex items-center gap-1.5 rounded-[12px] bg-foreground px-3.5 py-2 text-xs font-semibold text-background transition hover:opacity-90"
              >
                <Printer className="h-3.5 w-3.5" /> Print / Save PDF
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="px-3 pt-6 sm:px-6 print:p-0">
        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-muted" />
          </div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-[16px] border border-border bg-surface p-6 text-center text-sm">
            <p className="font-medium text-foreground">{error}</p>
            <Link
              href="/resume-builder"
              className="mt-4 inline-flex items-center gap-1.5 rounded-[12px] bg-foreground px-4 py-2 text-xs font-semibold text-background"
            >
              Go to Resume Builder
            </Link>
          </div>
        ) : resume ? (
          <div className="mx-auto max-w-[210mm] overflow-hidden rounded-sm bg-white shadow-2xl print:shadow-none">
            <ResumeDocument resume={resume} template={template} />
          </div>
        ) : null}
      </main>
    </div>
  );
}
