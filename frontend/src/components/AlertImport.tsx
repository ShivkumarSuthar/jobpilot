"use client";

import { Copy, Inbox, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { AlertSettings, AlertImportResult } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, Card, ErrorBox, SectionTitle } from "./ui";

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
    <Card>
      <div id="alerts" className="scroll-mt-24" />
      <SectionTitle icon={<Inbox className="h-4 w-4" />}>Import job-alert emails</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Naukri, LinkedIn, Indeed and others email you job alerts. Bring those jobs here to score them, tailor your
        resume and find who to contact. Set up alerts on each site first (Naukri: Job Alerts; LinkedIn: Jobs → Set
        alert).
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1.5 text-sm font-semibold">Paste an alert email</p>
          <div
            contentEditable
            suppressContentEditableWarning
            onPaste={onPaste}
            onKeyDown={(e) => {
              if (!(e.ctrlKey || e.metaKey)) e.preventDefault(); // paste only
            }}
            role="textbox"
            aria-label="Paste the alert email here"
            className="focus-ring flex min-h-28 items-center justify-center rounded-xl border-2 border-dashed border-border p-4 text-center text-sm text-muted"
          >
            {pasted
              ? `Email pasted (${pasted.html ? "with links" : "text only"}). Click Import.`
              : "Open the alert email, select all (Ctrl+A), copy (Ctrl+C), click here and paste (Ctrl+V)."}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              disabled={!pasted}
              onClick={() => pasted && run(() => api.importAlert(pasted.html, pasted.text))}
            >
              Import jobs
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Upload .eml
            </Button>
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
          <p className="mt-1.5 text-xs text-muted">.eml: in Gmail open the email → ⋮ → Download message.</p>
          <ErrorBox message={error} />
          {result && (
            <p className="mt-3 rounded-xl bg-surface-2 p-3 text-sm">
              <b>{result.added} new job{result.added === 1 ? "" : "s"} added</b> from {result.found} found
              {result.duplicates > 0 && ` (${result.duplicates} already in your list)`}.
              {result.with_details > 0 && ` ${result.with_details} with full details from LinkedIn.`}{" "}
              <Link href="/jobs" className="font-medium underline">
                See them in Jobs
              </Link>
              . They get a match score on your next search, or open one and click Score this job.
            </p>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-sm font-semibold">Or forward alerts automatically</p>
          {settings?.address ? (
            <ForwardingSetup address={settings.address} recent={settings.recent} onCopy={() => toast("Address copied")} />
          ) : (
            <p className="text-sm text-muted">
              Automatic forwarding isn&apos;t switched on for this site yet. Paste or upload alert emails meanwhile.
            </p>
          )}
        </div>
      </div>
    </Card>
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
