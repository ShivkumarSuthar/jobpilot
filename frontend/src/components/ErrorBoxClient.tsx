"use client";

import { AlertCircle, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { SwalOnError } from "./SwalOnError";

const AUTO_HIDE_MS = 8000;

export function ErrorBoxClient({
  message,
  popup = true,
  onDismiss,
  adminDebug,
  reportNode,
}: {
  message: string;
  popup?: boolean;
  onDismiss?: () => void;
  adminDebug: string | null;
  reportNode: ReactNode;
}) {
  const [dismissedMsg, setDismissedMsg] = useState<string | null>(null);
  // A toast already announced this error (popup): the box beside the form goes away on its own after a while.
  // Without a toast (a form's own error) it stays until fixed or closed, or the reader would never see why.
  useEffect(() => {
    if (!popup) return;
    const t = setTimeout(() => setDismissedMsg(message), AUTO_HIDE_MS);
    return () => clearTimeout(t);
  }, [message, popup]);
  if (dismissedMsg === message) return null;

  return (
    <div
      role="alert"
      className="fade-up flex items-start gap-3 rounded-xl border border-danger/25 bg-danger-soft/60 px-4 py-3 text-sm text-foreground"
    >
      {popup && <SwalOnError message={message} />}
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      <div className="min-w-0 flex-1">
        <span className="break-words">{message}</span>
        {adminDebug && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs font-semibold text-muted underline underline-offset-2 hover:text-foreground">
              Technical traceback (Admin)
            </summary>
            <pre className="mt-2 max-h-56 select-all overflow-auto rounded-lg border border-border bg-surface p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
              {adminDebug}
            </pre>
          </details>
        )}
        {reportNode}
      </div>
      <button
        type="button"
        onClick={() => {
          setDismissedMsg(message);
          onDismiss?.();
        }}
        aria-label="Dismiss error"
        title="Dismiss"
        className="focus-ring -mt-0.5 -mr-1 shrink-0 rounded-lg p-1 text-muted transition hover:bg-surface hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
