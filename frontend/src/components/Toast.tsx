"use client";

import { errorText, errorTitle } from "@/lib/errorTitle";
import { sparks } from "@/lib/sparks";
import { AlertCircle, Check, Info, Loader2, X } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { adminDebugFor, isOurProblem, rememberedMe, UPGRADE_EVENT, VERIFY_EVENT } from "@/lib/api";
import { TOAST_EVENT, useRunningTasks, type ToastEventDetail } from "@/lib/tasks";
import { ReportProblem } from "./ReportProblem";

type Tone = "success" | "error" | "info";
interface Toast {
  id: number;
  tone: Tone;
  message: string;
  title?: string;
  report?: boolean;
  action?: { label: string; href: string };
  /** how long it stays (paused while hovered or focused) */
  durationMs?: number;
}

export const ERROR_POPUP_EVENT = "applyalter:error";

/* SweetAlert2 (script + stylesheet) loads on the first popup instead of with every page: this provider sits in
   the root layout, so a static import shipped it on every public and SEO page too. ToastProvider warms it up once
   the page is idle, so a popup (even "you seem offline") doesn't wait for the download. */
type SwalApi = (typeof import("@/lib/swal"))["default"];
let swalLoad: Promise<SwalApi> | null = null;
function loadSwal(): Promise<SwalApi> {
  swalLoad ??= import("@/lib/swal").then(
    (m) => m.default,
    (e) => {
      swalLoad = null; // try again on the next popup
      throw e;
    },
  );
  return swalLoad;
}

const SWAL_BTN_PRIMARY =
  "focus-ring inline-flex h-10 min-w-28 cursor-pointer items-center justify-center rounded-xl px-5 text-sm btn-press btn-press-fill font-bold";
const SWAL_BTN_FULL =
  "focus-ring inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-xl px-5 text-sm btn-press btn-press-fill font-semibold";
const SWAL_BTN_SECONDARY =
  "focus-ring inline-flex h-10 cursor-pointer items-center justify-center rounded-xl px-4 text-sm btn-press font-semibold";

/* Every popup has an icon in the same rounded badge (user, 2026-12-22), drawn by us: SweetAlert's own animated
   icons don't match. kind picks the badge colour (warning, error, info, question); a glyph can swap the drawing. */
const SWAL_ICON_HTML = {
  info:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  question:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.3-2.4 3.6"/><path d="M12 17h.01"/></svg>',
  logout:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
  trash:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  sparkles:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v4M21 5h-4"/></svg>',
  warning:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/></svg>',
  error:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6"/><path d="M9 9l6 6"/></svg>',
};

let lastUpgradeAt = 0;
let lastVerifyAt = 0;
let lastErrorShown: { message: string; at: number } | null = null;

/* Every error and warning is a SweetAlert popup (user, 2026-12-19; before that they were toasts). Every path
   (toast(msg, "error"), swalError, ErrorBox, ERROR_POPUP_EVENT) lands in openSwalError -> swalErrorModal. The
   sink below is no longer fed; it stays so the provider's old wiring keeps compiling. */
let errorSink: ((message: string, title?: string) => void) | null = null;
const pendingErrors: { message: string; title?: string }[] = [];

function openSwalError(message: string, title?: string) {
  if (typeof window === "undefined") return;
  if (Date.now() - lastUpgradeAt < 150) return; // the coins popup is already explaining it
  if (Date.now() - lastVerifyAt < 350) return; // the just-in-time verify modal is already explaining it
  if (lastErrorShown && lastErrorShown.message === message && Date.now() - lastErrorShown.at < 1000) return;
  lastErrorShown = { message, at: Date.now() };
  swalErrorModal(message, title);
}

/** The error/warning popup. Our problem: "error" icon + Report this problem; anything the user can fix or that
 *  isn't available yet: "warning" icon, title from errorTitle. */
/** An admin who hasn't switched to the user app (same test as Nav's useAdminMode, read from the kept /me). */
function viewerIsAdmin(): boolean {
  const me = rememberedMe<{ role?: string; act_as_user?: boolean }>();
  return !!me && me.role === "admin" && !me.act_as_user;
}

/** Fetches the popup library once the page is idle (see loadSwal), so the first popup opens at once. Mounted
 *  only in the signed-in app's layout: public pages (blog, tools, landing) rarely open a popup, and there it
 *  loads on the first one instead of costing every visitor a download. */
export function SwalWarmup() {
  useEffect(() => {
    const warm = () => void loadSwal().catch(() => {});
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(warm, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(warm, 3000);
    return () => clearTimeout(t);
  }, []);
  return null;
}

export function swalErrorModal(message: string, title?: string) {
  if (typeof window === "undefined") return;
  // The popup library couldn't be downloaded (offline mid-visit): the browser's own box still tells them.
  loadSwal().then(
    (Swal) => showErrorModal(Swal, message, title),
    () => window.alert(message),
  );
}

function showErrorModal(Swal: SwalApi, message: string, title?: string) {
  // The calm "heavy load" text is only ever used for our own problems (server or a crash in the page).
  const ours = isOurProblem(message) || /heavy load/i.test(message);
  // Admins (user, 2026-12-21) see the real cause the backend sent (`admin_detail`: where + error + traceback) and
  // never "Report this problem": reporting to themselves is pointless, they need the cause to fix it.
  const admin = viewerIsAdmin();
  const debug = admin ? adminDebugFor(message) : null;
  if (debug) {
    void Swal.fire({
      icon: "error",
      iconHtml: SWAL_ICON_HTML.error,
      titleText: title || "Server error (admin view)",
      html: `<p style="margin-bottom:8px">${escapeHtml(message)}</p><pre style="text-align:left;white-space:pre-wrap;word-break:break-word;max-height:50vh;overflow:auto;font-size:12px;padding:10px;border-radius:10px;background:rgba(127,127,127,.12)">${escapeHtml(debug)}</pre>`,
      showCancelButton: true,
      cancelButtonText: "Copy details",
      confirmButtonText: "OK",
      buttonsStyling: false,
      heightAuto: false,
      showCloseButton: true,
      width: 760,
      customClass: {
        popup: "applyalter-swal-popup applyalter-swal-badge",
        title: "applyalter-swal-title",
        htmlContainer: "applyalter-swal-text",
        actions: "gap-3",
        confirmButton: SWAL_BTN_PRIMARY,
        cancelButton: SWAL_BTN_SECONDARY,
      },
    }).then((r) => {
      if (r.dismiss === Swal.DismissReason.cancel) void navigator.clipboard?.writeText(`${message}\n\n${debug}`).catch(() => {});
    });
    return;
  }
  const showReport = ours && !admin;
  let footerEl: HTMLDivElement | undefined;
  let footerRoot: Root | null = null;
  if (showReport) {
    footerEl = document.createElement("div");
    footerEl.className = "w-full text-center";
  }

  const kind = ours ? "error" : "warning";
  void Swal.fire({
    icon: kind,
    iconHtml: SWAL_ICON_HTML[kind],
    // titleText, never title: SweetAlert2 renders `title` as HTML, and titles carry user-chosen names.
    titleText: title || (ours ? "Something went wrong" : errorTitle(message)),
    text: title ? message : errorText(message),
    confirmButtonText: "OK",
    buttonsStyling: false,
    heightAuto: false,
    allowOutsideClick: true,
    allowEscapeKey: true,
    showCloseButton: false,
    customClass: {
      popup: "applyalter-swal-popup applyalter-swal-alert applyalter-swal-badge",
      title: "applyalter-swal-title",
      htmlContainer: "applyalter-swal-text",
      actions: "w-full",
      confirmButton: SWAL_BTN_FULL,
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

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

export function swalError(message: string, title?: string) {
  if (typeof window === "undefined") return;
  openSwalError(message, title);
}

/* What a confirm is about, read from its words when the caller doesn't say: a delete/remove/clear/disable can't be
   undone (red button + bin icon); a log out gets the log-out icon. Callers can still pass danger/glyph. */
const DANGER_WORDS = /^(delete|remove|clear|disable|disconnect|unpublish)\b/i;

export async function swalConfirm({
  title,
  text,
  confirmText = "Confirm",
  cancelText = "Cancel",
  icon = "warning",
  glyph,
  danger,
}: {
  title: string;
  text?: string;
  confirmText?: string;
  cancelText?: string;
  icon?: "warning" | "question" | "info";
  glyph?: "logout" | "trash" | "sparkles";
  danger?: boolean;
}): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const isLogout = /^log ?out\b/i.test(confirmText) || /^log ?out\b/i.test(title);
  const red = danger ?? DANGER_WORDS.test(confirmText);
  const kind = red ? "error" : isLogout ? "question" : icon;
  const drawing = glyph ?? (red && /^(delete|remove|clear)/i.test(confirmText) ? "trash" : isLogout ? "logout" : undefined);
  const Swal = await loadSwal().catch(() => null);
  if (!Swal) return window.confirm(text ? `${title}\n\n${text}` : title);
  const res = await Swal.fire({
    icon: kind,
    iconHtml: SWAL_ICON_HTML[drawing ?? kind],
    focusCancel: red,
    titleText: title,
    text,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    buttonsStyling: false,
    heightAuto: false,
    reverseButtons: true,
    customClass: {
      popup: "applyalter-swal-popup applyalter-swal-badge",
      title: "applyalter-swal-title",
      htmlContainer: "applyalter-swal-text",
      actions: "gap-3",
      confirmButton: red ? `${SWAL_BTN_PRIMARY} swal-danger` : SWAL_BTN_PRIMARY,
      cancelButton: SWAL_BTN_SECONDARY,
    },
  });
  return res.isConfirmed;
}

/* "Working on it" popup for a short step the user waits for (log out). Can't be dismissed; call the answer to close it. */
export async function swalBusy(title: string): Promise<() => void> {
  const Swal = await loadSwal().catch(() => null);
  if (!Swal) return () => {};
  void Swal.fire({
    titleText: title,
    html: '<span class="mx-auto block h-8 w-8 animate-spin rounded-full border-[3px] border-border border-t-foreground" aria-hidden="true"></span>',
    showConfirmButton: false,
    allowOutsideClick: false,
    allowEscapeKey: false,
    heightAuto: false,
    customClass: { popup: "applyalter-swal-popup", title: "applyalter-swal-title", htmlContainer: "applyalter-swal-text" },
  });
  const mine = Swal.getPopup();
  return () => {
    if (mine && Swal.getPopup() === mine) Swal.close(); // an error popup may have taken its place
  };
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
  const Swal = await loadSwal().catch(() => null);
  if (!Swal) return window.prompt(text ? `${title}\n\n${text}` : title, defaultValue)?.trim() || null;
  const res = await Swal.fire({
    icon: "question",
    iconHtml: SWAL_ICON_HTML.question,
    titleText: title,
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
      popup: "applyalter-swal-popup applyalter-swal-badge",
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

export async function swalGrantCoins(
  userName: string,
  /** null = several users at once: no single balance, so add only and no balance line. */
  currentBalance: number | null = 0,
  initialMode: "add" | "deduct" = "add",
): Promise<{ coins: number; note: string } | null> {
  if (typeof window === "undefined") return null;
  const bulk = currentBalance === null;
  let mode: "add" | "deduct" = bulk ? "add" : initialMode;
  const maxDeduct = Math.max(0, currentBalance ?? 0);
  const Swal = await loadSwal();
  const res = await Swal.fire({
    icon: "info",
    iconHtml: SWAL_ICON_HTML.sparkles,
    titleText: `Adjust sparks · ${userName}`,
    html:
      '<div class="space-y-3 text-left text-sm">' +
      (bulk
        ? '<p class="text-xs opacity-75">Each selected user gets this many sparks.</p>'
        : `<p class="text-xs opacity-75">Current balance: <b class="tabular-nums">${(currentBalance ?? 0).toLocaleString("en-IN")}</b> sparks</p>` +
          '<div class="grid grid-cols-2 gap-2">' +
          `<button type="button" id="swal-mode-add" class="rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer">+ Add sparks</button>` +
          `<button type="button" id="swal-mode-deduct" class="rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer" ${maxDeduct === 0 ? "disabled style='opacity:0.45;cursor:not-allowed'" : ""}>− Deduct sparks</button>` +
          "</div>") +
      '<label class="block"><span class="mb-1 block text-xs font-medium">Sparks amount</span>' +
      `<input id="swal-coins-amt" type="number" min="1" value="${initialMode === "deduct" ? Math.min(100, maxDeduct || 100) : 500}" class="applyalter-swal-input m-0 w-full"></label>` +
      '<label class="block"><span class="mb-1 block text-xs font-medium">Note (shown to user, optional)</span>' +
      `<input id="swal-coins-note" type="text" value="${initialMode === "deduct" ? "Adjusted by ApplyAlter" : "Sparks from ApplyAlter"}" class="applyalter-swal-input m-0 w-full"></label>` +
      "</div>",
    showCancelButton: true,
    confirmButtonText: initialMode === "deduct" ? "Deduct sparks" : "Give sparks",
    cancelButtonText: "Cancel",
    buttonsStyling: false,
    heightAuto: false,
    reverseButtons: true,
    customClass: {
      popup: "applyalter-swal-popup applyalter-swal-badge",
      title: "applyalter-swal-title",
      htmlContainer: "applyalter-swal-text",
      actions: "gap-3",
      confirmButton: SWAL_BTN_PRIMARY,
      cancelButton: SWAL_BTN_SECONDARY,
    },
    didOpen: () => {
      const addBtn = document.getElementById("swal-mode-add");
      const dedBtn = document.getElementById("swal-mode-deduct");
      const noteEl = document.getElementById("swal-coins-note") as HTMLInputElement | null;
      const confirmBtn = Swal.getConfirmButton();
      const sync = () => {
        if (addBtn) {
          addBtn.style.background = mode === "add" ? "var(--foreground)" : "transparent";
          addBtn.style.color = mode === "add" ? "var(--background)" : "inherit";
          addBtn.style.borderColor = mode === "add" ? "var(--foreground)" : "var(--border)";
        }
        if (dedBtn) {
          dedBtn.style.background = mode === "deduct" ? "var(--foreground)" : "transparent";
          dedBtn.style.color = mode === "deduct" ? "var(--background)" : "inherit";
          dedBtn.style.borderColor = mode === "deduct" ? "var(--foreground)" : "var(--border)";
        }
        if (confirmBtn) confirmBtn.textContent = mode === "deduct" ? "Deduct sparks" : "Give sparks";
        if (noteEl && (noteEl.value === "Sparks from ApplyAlter" || noteEl.value === "Adjusted by ApplyAlter")) {
          noteEl.value = mode === "deduct" ? "Adjusted by ApplyAlter" : "Sparks from ApplyAlter";
        }
      };
      addBtn?.addEventListener("click", () => {
        mode = "add";
        sync();
      });
      dedBtn?.addEventListener("click", () => {
        if (maxDeduct <= 0) return;
        mode = "deduct";
        sync();
      });
      sync();
    },
    preConfirm: () => {
      const amt = Math.floor(Number((document.getElementById("swal-coins-amt") as HTMLInputElement | null)?.value));
      const note = (document.getElementById("swal-coins-note") as HTMLInputElement | null)?.value ?? "";
      if (!(amt > 0)) {
        Swal.showValidationMessage("Enter a positive number of sparks.");
        return false;
      }
      if (mode === "deduct" && amt > maxDeduct) {
        Swal.showValidationMessage(`User only has ${sparks(maxDeduct)} left.`);
        return false;
      }
      return { coins: mode === "deduct" ? -amt : amt, note };
    },
  });
  return res.isConfirmed && res.value ? (res.value as { coins: number; note: string }) : null;
}

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const TOAST_STYLES: Record<Tone, { icon: ReactNode; chip: string; bar: string }> = {
  success: {
    icon: <Check className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />,
    chip: "bg-[var(--success-soft)] text-[var(--green)]",
    bar: "bg-[var(--green)]",
  },
  info: {
    icon: <Info className="h-[18px] w-[18px]" strokeWidth={2.1} aria-hidden="true" />,
    chip: "bg-[var(--info-soft)] text-[var(--info)]",
    bar: "bg-[var(--info)]",
  },
  error: {
    icon: <AlertCircle className="h-[18px] w-[18px]" strokeWidth={2.1} aria-hidden="true" />,
    chip: "bg-[var(--danger-soft)] text-[var(--danger)]",
    bar: "bg-[var(--danger)]",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const show = useCallback(
    ({ message, tone = "success", action, durationMs = 3500 }: ToastEventDetail) => {
      const id = Date.now() + Math.random();
      setToasts((t) => [...t, { id, tone, message, action, durationMs }]);
    },
    [],
  );

  const showError = useCallback(
    (message: string, title?: string) => {
      const id = Date.now() + Math.random();
      const report = isOurProblem(message);
      // at most 3 errors on screen; a report button needs time to be clicked
      setToasts((t) => [
        ...t.filter((x) => x.tone !== "error").concat(t.filter((x) => x.tone === "error").slice(-2)),
        { id, tone: "error", message, title, report, durationMs: report ? 12000 : 6000 },
      ]);
    },
    [],
  );

  useEffect(() => {
    errorSink = showError;
    pendingErrors.splice(0).forEach((e) => showError(e.message, e.title));
    return () => {
      if (errorSink === showError) errorSink = null;
    };
  }, [showError]);

  const push = useCallback(
    (message: string, tone: Tone = "success") => {
      if (tone === "error") {
        openSwalError(message);
        return;
      }
      show({ message, tone });
    },
    [show],
  );

  useEffect(() => {
    const onUpgrade = () => {
      lastUpgradeAt = Date.now();
    };
    const onVerify = () => {
      lastVerifyAt = Date.now();
    };
    const onError = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string; title?: string } | string>).detail;
      if (typeof detail === "string") openSwalError(detail);
      else if (detail?.message) openSwalError(detail.message, detail.title);
    };
    // Background AI tasks (lib/tasks.ts) report here: "still working", "your cover letter is ready".
    const onToast = (e: Event) => show((e as CustomEvent<ToastEventDetail>).detail);
    window.addEventListener(UPGRADE_EVENT, onUpgrade);
    window.addEventListener(VERIFY_EVENT, onVerify);
    window.addEventListener(ERROR_POPUP_EVENT, onError);
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(UPGRADE_EVENT, onUpgrade);
      window.removeEventListener(VERIFY_EVENT, onVerify);
      window.removeEventListener(ERROR_POPUP_EVENT, onError);
      window.removeEventListener(TOAST_EVENT, onToast);
    };
  }, [show]);

  return (
    <ToastContext.Provider value={push}>
      {children}
      {/* top-right below header bar so header buttons stay clickable; respects notch safe-area on phones */}
      <div className="pointer-events-none fixed top-[max(1rem,env(safe-area-inset-top))] right-5 left-5 z-[1100] flex flex-col items-end gap-2.5 sm:left-auto lg:top-[72px] lg:right-6" aria-live="polite">
        <BackgroundTasks />
        {toasts.map((t) => (
          <ToastItem key={t.id} t={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* AI work still running after the user left its page (lib/tasks.ts): a small card per task, so they know it
   hasn't stopped. It goes away when the task ends (a "ready" toast with an Open link takes its place). */
function BackgroundTasks() {
  const running = useRunningTasks().filter((t) => t.background);
  if (running.length === 0) return null;
  return (
    <div
      className="card pointer-events-auto w-72 max-w-[calc(100vw-2rem)] px-4 py-3 text-sm"
      style={{ boxShadow: "var(--shadow-lg)" }}
      role="status"
    >
      <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">Working in the background</p>
      <ul className="space-y-1.5">
        {running.map((t) => (
          <li key={t.key} className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
            <Link href={t.href} className="min-w-0 flex-1 truncate hover:underline">
              {t.label.charAt(0).toUpperCase() + t.label.slice(1)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* One toast (Option B: crisp white accent card, clean corners with no bottom timer bar). The timer runs via a
   hidden animation span so hovering or focusing inside pauses auto-dismiss seamlessly. */
function ToastItem({ t, onDismiss }: { t: Toast; onDismiss: () => void }) {
  const tone = TOAST_STYLES[t.tone];
  return (
    <div
      role={t.tone === "error" ? "alert" : "status"}
      className={`toast-in group pointer-events-auto relative flex w-full max-w-[440px] items-center gap-3.5 overflow-hidden rounded-[14px] border bg-white py-3.5 pr-3.5 pl-5 shadow-[0_12px_32px_rgba(28,43,34,0.14),0_2px_6px_rgba(28,43,34,0.06)] [[data-theme=dark]_&]:bg-[var(--surface)] sm:w-auto sm:min-w-[360px] ${
        t.tone === "error" ? "border-danger/35" : "border-border"
      }`}
    >
      <span aria-hidden="true" className={`absolute top-3 bottom-3 left-0 w-[3.5px] rounded-r-full ${tone.bar}`} />
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${tone.chip}`}>
        {tone.icon}
      </span>
      <div className="min-w-0 flex-1">
        {t.title && <p className="text-[14.5px] leading-snug font-semibold text-foreground">{t.title}</p>}
        <p className={t.title ? "mt-0.5 text-[13px] leading-snug text-muted" : "text-[14.5px] leading-snug font-semibold text-foreground"}>
          {t.message}
        </p>
        {t.report && !viewerIsAdmin() && <ReportProblem message={t.message} compact />}
      </div>
      {t.action && (
        <Link
          href={t.action.href}
          onClick={onDismiss}
          className="focus-ring shrink-0 rounded-[9px] border border-border bg-surface-2 px-3 py-1.5 text-[12.5px] font-semibold text-foreground transition hover:border-border-strong"
        >
          {t.action.label}
        </Link>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="focus-ring flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition hover:bg-surface-2 hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      <span
        aria-hidden
        onAnimationEnd={onDismiss}
        className="toast-timer pointer-events-none absolute top-0 left-0 h-0 w-0 opacity-0 group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused]"
        style={{ animationDuration: `${t.durationMs ?? 3500}ms` }}
      />
    </div>
  );
}
