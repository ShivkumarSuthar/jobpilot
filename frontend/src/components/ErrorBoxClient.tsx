"use client";

import { AlertCircle, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { SwalOnError } from "./SwalOnError";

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

  // When popup=true (default) and there is no admin traceback to expand, the Toast already displays
  // the message and "Report this problem" button — avoid rendering a duplicate inline alert box.
  if (popup && !adminDebug) {
    return <SwalOnError message={message} />;
  }

  if (dismissedMsg === message) return null;

  return (
    <div
      role="alert"
      className="fade-up flex items-start gap-3 rounded-[12px] border border-danger/25 bg-danger-soft/60 px-4 py-3 text-sm text-foreground"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      <div className="min-w-0 flex-1">
        <span className="break-words">{message}</span>
        {adminDebug && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs font-semibold text-muted underline underline-offset-2 hover:text-foreground">
              Technical traceback (Admin)
            </summary>
            <pre className="mt-2 max-h-56 select-all overflow-auto rounded-[8px] border border-border bg-surface p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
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
        className="focus-ring -mt-0.5 -mr-1 shrink-0 rounded-[8px] p-1 text-muted transition hover:bg-surface hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
