"use client";

import { Check, ClipboardPaste, Copy, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { AlertSettings, AlertImportResult } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

/* Jobs from the alert emails Naukri, LinkedIn, Indeed... already send you. Paste one (the browser copies it
   with its links), upload the .eml, or forward alerts automatically to a private address. */
export function AlertImport() {
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AlertImportResult | null>(null);
  const [pasted, setPasted] = useState<{ html: string; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    api.alertSettings().then(setSettings).catch(() => {});
  }, []);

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
        Naukri, LinkedIn and Indeed email you job alerts. Paste one here and its jobs are added to your list, ready to
        score and tailor.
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
          className={`focus-ring flex min-h-24 cursor-text flex-col items-center justify-center gap-1 rounded-xl border border-dashed p-4 text-center transition ${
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
          <p className="mt-3 rounded-xl bg-success-soft/60 p-3 text-sm">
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

      {/* automatic forwarding: only when the site has it switched on (otherwise there is nothing to do here) */}
      {settings?.address && (
        <div className="border-t border-border pt-5">
          <p className="mb-2 text-sm font-semibold">Or forward alerts automatically</p>
          <ForwardingSetup address={settings.address} recent={settings.recent} onCopy={() => toast("Address copied")} />
        </div>
      )}
    </div>
  );
}

function ForwardingSetup({
  address,
  recent,
  onCopy,
}: {
  address: string;
  recent: AlertSettings["recent"];
  onCopy: () => void;
}) {
  const confirmation = recent.find((r) => r.confirmation)?.confirmation;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2 rounded-xl border border-border p-2.5">
        <code className="min-w-0 flex-1 truncate text-xs">{address}</code>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => navigator.clipboard.writeText(address).then(onCopy, () => {})}
        >
          <Copy className="h-3.5 w-3.5" /> Copy
        </Button>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-muted">
        <li>Gmail → Settings → Forwarding and POP/IMAP → Add a forwarding address → paste the address above.</li>
        <li>
          Gmail sends a confirmation here.{" "}
          {confirmation ? (
            confirmation.startsWith("http") ? (
              <a href={confirmation} target="_blank" rel="noopener noreferrer" className="font-semibold text-foreground underline">
                Click to confirm
              </a>
            ) : (
              <b className="text-foreground">Your code: {confirmation}</b>
            )
          ) : (
            "It appears on this page within a minute (refresh)."
          )}
        </li>
        <li>
          Create a filter: From <code>jobalerts-noreply@linkedin.com OR naukri.com OR indeed.com</code> → Forward to the
          address. Only those emails are forwarded, nothing else.
        </li>
      </ol>
      {recent.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-muted uppercase">Received</p>
          <ul className="space-y-1 text-xs text-muted">
            {recent.slice(0, 5).map((r) => (
              <li key={r.received_at + r.subject} className="truncate">
                {new Date(r.received_at).toLocaleString()} · {r.subject || "(no subject)"} · {r.added} added
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
