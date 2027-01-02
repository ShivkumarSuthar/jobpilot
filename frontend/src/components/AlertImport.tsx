"use client";

import { Check, ClipboardPaste, Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import type { AlertImportResult } from "@/lib/types";
import { Button, ErrorBox } from "./ui";

/* Jobs from the alert emails Naukri, LinkedIn, Indeed... already send you. Paste one (the browser copies it
   with its links) or upload the .eml. Alerts that come by themselves: AlertSites. */
export function AlertImport() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AlertImportResult | null>(null);
  const [pasted, setPasted] = useState<{ html: string; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function run(job: () => Promise<AlertImportResult>) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await job();
      setResult(r);
      setPasted(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    // Copying from an email in the browser carries HTML (with the job links); plain text loses them.
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    setPasted({ html, text });
  }

  return (
    <div className="space-y-5">
      <p className="text-[13px] text-muted">
        Have one alert email open? Paste it here and its jobs are added to your list.
      </p>

      <div>
        <div
          contentEditable
          suppressContentEditableWarning
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey)) e.preventDefault(); // paste only
          }}
          role="textbox"
          aria-label="Paste the alert email here"
          className={`focus-ring flex min-h-24 cursor-text flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed p-4 text-center transition ${
            pasted ? "border-success/50 bg-success-soft/50" : "border-border-strong hover:bg-surface-2/50"
          }`}
        >
          {pasted ? (
            <span className="flex items-center gap-1.5 text-sm font-medium text-success">
              <Check className="h-4 w-4" /> Email pasted{pasted.html ? " with its links" : ""}
            </span>
          ) : (
            <>
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <ClipboardPaste className="h-4 w-4 text-muted" /> Click here and paste
              </span>
              <span className="text-xs text-muted">Open the alert email · Ctrl+A · Ctrl+C · then Ctrl+V here</span>
            </>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          {pasted && (
            <Button variant="primary" size="sm" loading={busy} onClick={() => run(() => api.importAlert(pasted.html, pasted.text))}>
              Import jobs
            </Button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-foreground disabled:opacity-50"
            title="In Gmail: open the email → ⋮ → Download message"
          >
            <Upload className="h-3.5 w-3.5" /> {pasted ? "Or upload" : "Upload"} a .eml file instead
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".eml,message/rfc822"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) run(() => api.uploadAlert(f));
            }}
          />
        </div>
        <ErrorBox message={error} />
        {result && (
          <p className="mt-3 rounded-[12px] bg-success-soft/60 p-3 text-sm">
            <b>
              {result.added} new job{result.added === 1 ? "" : "s"} added
            </b>{" "}
            from {result.found} found
            {result.duplicates > 0 && ` (${result.duplicates} already in your list)`}.{" "}
            <Link href="/jobs" className="font-medium underline">
              See them in Jobs
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
