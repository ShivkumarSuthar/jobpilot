"use client";

import { Download, ExternalLink, FileText, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { Portal } from "./Portal";

/* A file (the user's resume) shown in a window over the page instead of a new tab. The file is fetched and shown
   from a blob: URL, because the site sends X-Frame-Options: DENY and a framed /api URL would be refused.
   Phone browsers often can't draw a PDF inside a page, so "Open in new tab" is always there. */
export function FilePreview({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(panel);

  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    fetch(src, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        if (!alive) return;
        made = URL.createObjectURL(b);
        setUrl(made);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [src]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <Portal>
      <div className="fixed inset-0 z-[60] flex items-center justify-center p-0 sm:p-6" role="dialog" aria-modal="true" aria-label={name}>
        <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
        <div ref={panel} tabIndex={-1} className="relative isolate flex h-full w-full max-w-[900px] flex-col overflow-hidden bg-surface shadow-[var(--shadow-lg)] outline-none sm:h-[92vh] sm:rounded-[22px] sm:border sm:border-border">
          <header className="flex shrink-0 items-center gap-2.5 border-b border-border bg-surface px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--success-soft)] text-[var(--green)]">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </span>
            <p className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground">{name}</p>
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:outline-none inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-muted transition hover:bg-surface-2 hover:text-foreground"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Open in new tab</span>
            </a>
            <a
              href={url ?? src}
              download={name}
              className="focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:outline-none inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--deep)] px-3.5 text-[13px] font-semibold text-white transition hover:bg-[var(--deep-hover)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Download</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:outline-none flex h-9 w-9 items-center justify-center rounded-lg bg-surface-2 text-muted transition hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>
          <div className="relative min-h-0 flex-1 overflow-hidden bg-surface-2 sm:rounded-b-[21px]">
            {url ? (
              <iframe
                src={`${url}#navpanes=0&toolbar=0&view=FitH&zoom=page-width`}
                title={name}
                className="block h-full w-full border-0 bg-white sm:rounded-b-[21px]"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted">
                {failed ? (
                  <>
                    Couldn&apos;t show the file here.
                    <a href={src} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline">
                      Open it in a new tab
                    </a>
                  </>
                ) : (
                  <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
