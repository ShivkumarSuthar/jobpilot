"use client";

import { FileText, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { Portal } from "./Portal";

/* Renders the user's real original PDF directly onto high-DPI canvases using pdf.js (self-hosted worker in
   /pdf.worker.min.mjs). Avoids Chrome's native PDF iframe viewer (dark borders, dark scrollbar, corner bleed)
   and works consistently on desktop and mobile. */
export function FilePreview({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const [pageCount, setPageCount] = useState(0);
  const [rendering, setRendering] = useState(true);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  useDialogFocus(panel);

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

  useEffect(() => {
    let alive = true;
    const container = pagesRef.current;
    let destroyTask: (() => void) | null = null;
    let cancelRender: (() => void) | null = null;

    setRendering(true);
    setFailed(false);
    setPageCount(0);
    if (container) container.innerHTML = "";

    (async () => {
      try {
        const res = await fetch(src, { credentials: "same-origin" });
        if (!res.ok) throw new Error(String(res.status));
        const data = new Uint8Array(await res.arrayBuffer());
        if (!alive) return;

        const pdfjs = await import("pdfjs-dist");
        if (!alive) return;
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({ data });
        destroyTask = () => {
          void loadingTask.destroy().catch(() => {});
        };

        const pdf = await loadingTask.promise;
        if (!alive || !container) return;

        setPageCount(pdf.numPages);

        // Render at high sharpness (at least 2x CSS width) and scale smoothly via CSS width: 100%.
        const targetCssWidth = Math.max(320, Math.min(760, (container.clientWidth || 760)));
        const scaleMultiplier = Math.min(Math.max(window.devicePixelRatio || 1, 2), 2.5);

        for (let i = 1; i <= pdf.numPages; i += 1) {
          if (!alive) return;
          const page = await pdf.getPage(i);
          if (!alive) return;

          const baseViewport = page.getViewport({ scale: 1 });
          const renderScale = (targetCssWidth / baseViewport.width) * scaleMultiplier;
          const viewport = page.getViewport({ scale: renderScale });

          const card = document.createElement("div");
          card.className =
            "w-full overflow-hidden rounded-[8px] border border-border/80 bg-white shadow-[0_2px_8px_rgba(28,43,34,0.06),0_12px_28px_rgba(28,43,34,0.05)]";

          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.className = "block h-auto w-full bg-white";
          canvas.setAttribute("aria-label", `${name} — page ${i}`);
          card.appendChild(canvas);
          container.appendChild(card);

          const task = page.render({ canvas, viewport });
          cancelRender = () => {
            try {
              task.cancel();
            } catch {
              // ignore cancel race
            }
          };
          await task.promise;
          cancelRender = null;

          // Show the document right after the first page is painted so perceived load is instant.
          if (i === 1 && alive) setRendering(false);
        }

        if (alive) setRendering(false);
      } catch (err) {
        if (!alive) return;
        const e = err as { name?: string };
        if (e?.name === "RenderingCancelledException") return;
        setFailed(true);
        setRendering(false);
      }
    })();

    return () => {
      alive = false;
      cancelRender?.();
      destroyTask?.();
      if (container) container.innerHTML = "";
    };
  }, [src, name]);

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center p-0 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={name}
      >
        <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} />
        <div
          ref={panel}
          tabIndex={-1}
          className="relative isolate flex h-full w-full max-w-[820px] flex-col overflow-hidden bg-surface shadow-[var(--shadow-lg)] outline-none sm:h-[92vh] sm:rounded-[20px] sm:border sm:border-border"
        >
          <header className="flex shrink-0 items-center gap-2.5 border-b border-border bg-surface px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--success-soft)] text-[var(--green)]">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-foreground">{name}</p>
              {pageCount > 1 && <p className="text-[11px] font-medium text-muted">{pageCount} pages</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:outline-none flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-surface-2 text-muted transition hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>

          <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-surface-2 px-3 py-4 sm:rounded-b-[21px] sm:px-6 sm:py-5">
            {rendering && !failed && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-surface-2">
                <Loader2 className="h-5 w-5 animate-spin text-muted" aria-label="Loading" />
              </div>
            )}
            {failed ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted">
                Couldn&apos;t show the file here.
                <a href={src} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline">
                  Open it in a new tab
                </a>
              </div>
            ) : (
              <div ref={pagesRef} className="mx-auto flex w-full max-w-[760px] flex-col items-center gap-4" />
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
