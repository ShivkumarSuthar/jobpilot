"use client";

import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { isOurProblem, UPGRADE_EVENT } from "@/lib/api";
import { ReportProblem } from "./ReportProblem";
import { Button } from "./ui";

type Tone = "success" | "error" | "info";
interface Toast {
  id: number;
  tone: Tone;
  message: string;
}

export interface ErrorPopupItem {
  id: number;
  title?: string;
  message: string;
}

export const ERROR_POPUP_EVENT = "applyalter:error";

export function swalError(message: string, title?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ERROR_POPUP_EVENT, { detail: { message, title } }));
}

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const ICONS = {
  success: <CheckCircle2 className="h-4 w-4 text-neutral-500" />,
  error: <XCircle className="h-4 w-4 text-neutral-500" />,
  info: <Info className="h-4 w-4 text-accent" />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [errors, setErrors] = useState<ErrorPopupItem[]>([]);
  const lastUpgradeAt = useRef(0);

  const pushError = useCallback((message: string, title?: string) => {
    const id = Date.now() + Math.random();
    setErrors((prev) => [...prev, { id, title, message }]);
  }, []);

  const dismissError = useCallback(() => {
    setErrors((prev) => prev.slice(1));
  }, []);

  const push = useCallback(
    (message: string, tone: Tone = "success") => {
      if (tone === "error") {
        // Skip duplicate error popup when UpgradeModal just opened from an HTTP 402 response.
        if (Date.now() - lastUpgradeAt.current < 150) return;
        pushError(message);
        return;
      }
      const id = Date.now() + Math.random();
      setToasts((t) => [...t, { id, tone, message }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
    },
    [pushError],
  );

  useEffect(() => {
    const onUpgrade = () => {
      lastUpgradeAt.current = Date.now();
    };
    const onError = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string; title?: string } | string>).detail;
      if (typeof detail === "string") pushError(detail);
      else if (detail?.message) pushError(detail.message, detail.title);
    };
    window.addEventListener(UPGRADE_EVENT, onUpgrade);
    window.addEventListener(ERROR_POPUP_EVENT, onError);
    return () => {
      window.removeEventListener(UPGRADE_EVENT, onUpgrade);
      window.removeEventListener(ERROR_POPUP_EVENT, onError);
    };
  }, [pushError]);

  const currentError = errors[0] ?? null;

  useEffect(() => {
    if (!currentError) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismissError();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [currentError, dismissError]);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="toast-in card pointer-events-auto flex max-w-sm items-center gap-3 px-4 py-3 text-sm"
            style={{ boxShadow: "var(--shadow-lg)" }}
          >
            {ICONS[t.tone]}
            {t.message}
          </div>
        ))}
      </div>
      {currentError && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="swal-error-title"
          aria-describedby="swal-error-msg"
          onClick={dismissError}
        >
          <div
            className="toast-in card relative w-full max-w-md p-6 text-center"
            style={{ boxShadow: "var(--shadow-lg)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={dismissError}
              className="focus-ring absolute top-4 right-4 rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
              aria-label="Close error dialog"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-foreground bg-surface-2 text-foreground">
              <XCircle className="h-6 w-6" />
            </div>
            <h2 id="swal-error-title" className="mt-4 text-lg font-semibold tracking-tight">
              {currentError.title || "Something went wrong"}
            </h2>
            <p id="swal-error-msg" className="mt-2 whitespace-pre-line break-words text-sm text-muted">
              {currentError.message}
            </p>
            {isOurProblem(currentError.message) && <ReportProblem key={currentError.id} message={currentError.message} />}
            <div className="mt-6 flex justify-center">
              <Button variant="primary" className="min-w-28" onClick={dismissError} autoFocus>
                OK
              </Button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}
