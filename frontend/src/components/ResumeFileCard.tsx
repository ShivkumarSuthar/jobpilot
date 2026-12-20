"use client";

import { Check, CloudUpload, FileText, Pencil } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Accordion } from "@/components/Accordion";
import { FilePreview } from "@/components/FilePreview";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

/* The saved resume file: upload (or drop) a new one, paste/edit its text, preview it. Lives on the Resume page
   (it used to be in Settings too: one place now). A new resume can fill the job search from it ("personalized"). */

export type Personalized = Awaited<ReturnType<typeof api.uploadResume>>["personalized"];

export function ResumeFileCard({
  refreshKey = 0,
  onUploaded,
}: {
  refreshKey?: number;
  onUploaded?: (personalized: Personalized) => void;
}) {
  const [status, setStatus] = useState<{ found: boolean; name: string | null } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [editingText, setEditingText] = useState(false);
  const [resumeText, setResumeText] = useState("");
  const [savingText, setSavingText] = useState(false);
  const [info, setInfo] = useState<{ name: string; chars: number; preview: string } | null>(null);
  const [viewRev, setViewRev] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .resume()
      .then((r) => {
        const found = r.characters > 0;
        setStatus({ found, name: r.name });
        setResumeText(r.text || "");
        if (found) {
          setInfo({ name: r.name || "resume", chars: r.characters, preview: r.preview });
        }
      })
      .catch(() => {});
  }, [refreshKey]);

  async function upload(file: File) {
    setUploading(true);
    try {
      const r = await api.uploadResume(file);
      setInfo({ name: r.saved_as, chars: r.characters, preview: r.preview });
      setStatus({ found: true, name: r.saved_as });
      setViewRev((v) => v + 1);
      setEditingText(false);
      if (!r.personalized) toast("Resume uploaded");
      onUploaded?.(r.personalized);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  }

  async function saveText() {
    if (resumeText.trim().length < 50) {
      toast("Resume text must be at least 50 characters", "error");
      return;
    }
    setSavingText(true);
    try {
      const r = await api.saveResumeText(resumeText);
      setInfo({ name: r.saved_as, chars: r.characters, preview: r.preview });
      setStatus({ found: true, name: r.saved_as });
      setViewRev((v) => v + 1);
      setEditingText(false);
      if (!r.personalized) toast("Resume text saved");
      onUploaded?.(r.personalized);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSavingText(false);
    }
  }

  const viewHref = `/api/resume/view?v=${viewRev}`;
  const [preview, setPreview] = useState(false);

  return (
    <Accordion
      icon={<FileText />}
      title="Resume"
      desc={!status ? "Upload a PDF, Word, TXT or MD file, or paste the text" : status.found ? `Saved${status.name ? `: ${status.name}` : ""}` : "No resume yet: upload one to get matched"}
      defaultOpen={!!status && !status.found}
    >
      {status?.found && info && !editingText ? (
        /* The saved file as one card: click it to preview here; drop a new file on it to replace it. */
        <div
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) upload(f);
          }}
          className={`flex flex-col gap-3 rounded-2xl border p-3 transition sm:flex-row sm:items-center ${
            drag ? "border-foreground bg-accent-soft" : "border-border"
          }`}
        >
          <button
            type="button"
            onClick={() => setPreview(true)}
            className="focus-ring group flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 text-left"
            title="Preview resume"
          >
            <span className="flex h-12 w-10 shrink-0 flex-col items-center justify-end rounded-md border border-border bg-surface pb-1 shadow-[var(--shadow)]">
              <span className="rounded-sm bg-danger px-1 text-[9px] leading-3.5 font-bold text-[var(--background)] uppercase">{fileExt(info.name)}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold group-hover:underline">{uploading ? "Uploading..." : info.name}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                <Check className="h-3.5 w-3.5 text-success" /> Read {info.chars.toLocaleString()} characters · Click to preview
              </span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-2 border-t border-border pt-3 sm:border-0 sm:pt-0">
            <Button size="sm" variant="secondary" className="flex-1 sm:flex-none" loading={uploading} onClick={() => inputRef.current?.click()}>
              <CloudUpload className="h-3.5 w-3.5" /> Replace
            </Button>
            <Button size="sm" variant="ghost" className="flex-1 sm:flex-none" onClick={() => setEditingText(true)}>
              <Pencil className="h-3.5 w-3.5" /> Edit text
            </Button>
          </div>
        </div>
      ) : editingText ? (
        <div className="space-y-3">
          <textarea
            value={resumeText}
            onChange={(e) => setResumeText(e.target.value)}
            rows={12}
            placeholder="Paste or edit your master resume text here..."
            className="focus-ring w-full rounded-xl border border-border bg-background p-3.5 font-mono text-xs leading-relaxed"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted">{resumeText.trim().length.toLocaleString()} characters</span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditingText(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" loading={savingText} onClick={saveText}>
                Save resume text
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) upload(f);
          }}
          onClick={() => inputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
            drag ? "border-accent bg-accent-soft" : "border-border hover:border-accent/50 hover:bg-surface-2"
          }`}
        >
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <CloudUpload className={`h-6 w-6 ${uploading ? "animate-bounce" : ""}`} />
          </div>
          <p className="text-sm font-medium">{uploading ? "Uploading..." : "Drop your resume here, or click to browse"}</p>
          <p className="mt-1 text-xs text-muted">PDF, Word (.docx), TXT or MD</p>
          <button
            type="button"
            onClick={(e) => (e.stopPropagation(), setEditingText(true))}
            className="mt-3 text-xs font-medium text-muted underline hover:text-foreground"
          >
            or paste the text instead
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // picking the same file again still uploads
          if (f) upload(f);
        }}
      />

      {!editingText && (
        <p className="mt-3 text-xs text-muted">
          Want a cleaner resume?{" "}
          <Link href="/score?tab=builder" className="font-medium text-foreground underline">
            Open the Resume Builder
          </Link>
        </p>
      )}

      {preview && info && <FilePreview src={viewHref} name={info.name} onClose={() => setPreview(false)} />}
    </Accordion>
  );
}

/** "resume.pdf" -> "PDF" for the little file icon. */
function fileExt(name: string) {
  const m = /\.([a-z0-9]{1,4})$/i.exec(name);
  return m ? m[1] : "file";
}
