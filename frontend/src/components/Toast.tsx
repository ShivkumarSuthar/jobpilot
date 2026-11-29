"use client";

import { CheckCircle2, Info } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";
import { isOurProblem, UPGRADE_EVENT } from "@/lib/api";
import { ReportProblem } from "./ReportProblem";

type Tone = "success" | "error" | "info";
interface Toast {
  id: number;
  tone: "success" | "info";
  message: string;
}

export const ERROR_POPUP_EVENT = "applyalter:error";

const SWAL_BTN_PRIMARY =
  "focus-ring inline-flex h-10 min-w-28 cursor-pointer items-center justify-center rounded-xl px-5 text-sm btn-press btn-press-fill font-bold";
const SWAL_BTN_SECONDARY =
  "focus-ring inline-flex h-10 cursor-pointer items-center justify-center rounded-xl px-4 text-sm btn-press font-semibold";

let lastUpgradeAt = 0;
let lastErrorShown: { message: string; at: number } | null = null;

function openSwalError(message: string, title?: string) {
  if (typeof window === "undefined") return;
  if (Date.now() - lastUpgradeAt < 150) return;
  if (lastErrorShown && lastErrorShown.message === message && Date.now() - lastErrorShown.at < 1000) return;
  lastErrorShown = { message, at: Date.now() };

  const showReport = isOurProblem(message);
  let footerEl: HTMLDivElement | undefined;
  let footerRoot: Root | null = null;
  if (showReport) {
    footerEl = document.createElement("div");
    footerEl.className = "w-full text-center";
  }

  void Swal.fire({
    icon: "error",
    title: title || "Something went wrong",
    text: message,
    confirmButtonText: "OK",
    buttonsStyling: false,
    heightAuto: false,
    allowOutsideClick: true,
    allowEscapeKey: true,
    customClass: {
      popup: "applyalter-swal-popup",
      title: "applyalter-swal-title",
      htmlContainer: "applyalter-swal-text",
      actions: "gap-3",
      confirmButton: SWAL_BTN_PRIMARY,
      footer: "applyalter-swal-footer",
    },
    ...(footerEl ? { footer: footerEl } : {}),
    didOpen: () => {
      if (footerEl) {
        footerRoot = createRoot(footerEl);
        footerRoot.render(<ReportProblem message={message} />);
      }
    },
    didDestroy: () => {
      footerRoot?.unmount();
      footerRoot = null;
    },
  });
}

export function swalError(message: string, title?: string) {
  if (typeof window === "undefined") return;
  openSwalError(message, title);
}

export async function swalConfirm({
  title,
  text,
  confirmText = "Confirm",
  cancelText = "Cancel",
  icon = "warning",
}: {
  title: string;
  text?: string;
  confirmText?: string;
  cancelText?: string;
  icon?: "warning" | "question" | "info";
}): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const res = await Swal.fire({
    icon,
    title,
    text,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    buttonsStyling: false,
    heightAuto: false,
    reverseButtons: true,
    customClass: {
      popup: "applyalter-swal-popup",
      title: "applyalter-swal-title",
      htmlContainer: "applyalter-swal-text",
      actions: "gap-3",
      confirmButton: SWAL_BTN_PRIMARY,
      cancelButton: SWAL_BTN_SECONDARY,
    },
  });
  return res.isConfirmed;
}

export async function swalPrompt({
  title,
  text,
  defaultValue = "",
  placeholder = "",
  inputType = "text",
  confirmText = "Confirm",
  cancelText = "Cancel",
}: {
  title: string;
  text?: string;
  defaultValue?: string;
  placeholder?: string;
  inputType?: "text" | "email" | "number";
  confirmText?: string;
  cancelText?: string;
}): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const res = await Swal.fire({
    icon: "warning",
    title,
    text,
    input: inputType,
    inputValue: defaultValue,
    inputPlaceholder: placeholder,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    buttonsStyling: false,
    heightAuto: false,
    reverseButtons: true,
    customClass: {
      popup: "applyalter-swal-popup",
      title: "applyalter-swal-title",
      htmlContainer: "applyalter-swal-text",
      input: "applyalter-swal-input",
      actions: "gap-3",
      confirmButton: SWAL_BTN_PRIMARY,
      cancelButton: SWAL_BTN_SECONDARY,
    },
  });
  return res.isConfirmed && typeof res.value === "string" && res.value.trim() ? res.value.trim() : null;
}

export async function swalGrantCoins(userName: string): Promise<{ coins: number; days: number; note: string } | null> {
  if (typeof window === "undefined") return null;
  const res = await Swal.fire({
    title: `Give coins to ${userName}`,
    html:
      '<div class="space-y-3 text-left text-sm">' +
      '<label class="block"><span class="mb-1 block text-xs font-medium">Coins</span>' +
      '<input id="swal-coins-amt" type="number" min="1" value="500" class="applyalter-swal-input m-0 w-full"></label>' +
      '<label class="block"><span class="mb-1 block text-xs font-medium">Valid for (days)</span>' +
      '<input id="swal-coins-days" type="number" min="1" value="30" class="applyalter-swal-input m-0 w-full"></label>' +
      '<label class="block"><span class="mb-1 block text-xs font-medium">Note (shown to user, optional)</span>' +
      '<input id="swal-coins-note" type="text" value="Coins from ApplyAlter" class="applyalter-swal-input m-0 w-full"></label>' +
      "</div>",
    showCancelButton: true,
    confirmButtonText: "Give coins",
    cancelButtonText: "Cancel",
    buttonsStyling: false,
    heightAuto: false,
    reverseButtons: true,
    customClass: {
      popup: "applyalter-swal-popup",
      title: "applyalter-swal-title",
      htmlContainer: "applyalter-swal-text",
      actions: "gap-3",
      confirmButton: SWAL_BTN_PRIMARY,
      cancelButton: SWAL_BTN_SECONDARY,
    },
    preConfirm: () => {
      const coins = Number((document.getElementById("swal-coins-amt") as HTMLInputElement | null)?.value);
      const days = Number((document.getElementById("swal-coins-days") as HTMLInputElement | null)?.value);
      const note = (document.getElementById("swal-coins-note") as HTMLInputElement | null)?.value ?? "";
      if (!(coins > 0) || !(days > 0)) {
        Swal.showValidationMessage("Enter a positive number of coins and days.");
        return false;
      }
      return { coins, days, note };
    },
  });
  return res.isConfirmed && res.value ? (res.value as { coins: number; days: number; note: string }) : null;
}

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const TOAST_ICONS = {
  success: <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />,
  info: <Info className="h-4 w-4 shrink-0 text-accent" />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((message: string, tone: Tone = "success") => {
    if (tone === "error") {
      openSwalError(message);
      return;
    }
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  useEffect(() => {
    const onUpgrade = () => {
      lastUpgradeAt = Date.now();
    };
    const onError = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string; title?: string } | string>).detail;
      if (typeof detail === "string") openSwalError(detail);
      else if (detail?.message) openSwalError(detail.message, detail.title);
    };
    window.addEventListener(UPGRADE_EVENT, onUpgrade);
    window.addEventListener(ERROR_POPUP_EVENT, onError);
    return () => {
      window.removeEventListener(UPGRADE_EVENT, onUpgrade);
      window.removeEventListener(ERROR_POPUP_EVENT, onError);
    };
  }, []);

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
            {TOAST_ICONS[t.tone]}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
