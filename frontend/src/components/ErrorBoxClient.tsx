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
  if (dismissedMsg === message) return null;

  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border border-foreground/25 bg-surface-2/80 px-4 py-3 text-sm text-foreground"
    >
      {popup && <SwalOnError message={message} />}
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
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
