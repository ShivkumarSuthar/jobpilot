"use client";

import { errorText, errorTitle } from "@/lib/errorTitle";
import { sparks } from "@/lib/sparks";
import { Check, Info, Loader2, X } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { adminDebugFor, isOurProblem, rememberedMe, UPGRADE_EVENT, VERIFY_EVENT } from "@/lib/api";
import { TOAST_EVENT, useRunningTasks, type ToastEventDetail } from "@/lib/tasks";
import { ReportProblem } from "./ReportProblem";

type Tone = "success" | "warning" | "error" | "info" | "busy";
interface Toast {
  id: number;
  tone: Tone;
  message: string;
  title?: string;
  /** our own fault: offers "Report this problem" */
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
const SWAL_BTN_SECONDARY =
  "focus-ring inline-flex h-10 cursor-pointer items-center justify-center rounded-xl px-4 text-sm btn-press font-semibold";

let lastUpgradeAt = 0;
let lastVerifyAt = 0;
let lastErrorShown: { message: string; at: number } | null = null;

/* Where a message shows (user, 2026-12-26, from their reference pictures): "saved", errors and waits = a coloured card
   top right (green done, blue info, yellow for what the user can fix, red + report for a fault on our side); a question
   (delete, log out) = a SweetAlert popup. Every error path (toast(msg, "error"), swalError, ErrorBox,
   ERROR_POPUP_EVENT) lands in openSwalError. Only an admin's traceback is still a popup: it needs the room. */
let errorSink: ((message: string, title?: string) => void) | null = null;
const pendingErrors: { message: string; title?: string }[] = [];

function openSwalError(message: string, title?: string) {
  if (typeof window === "undefined") return;
  if (Date.now() - lastUpgradeAt < 150) return; // the coins popup is already explaining it
  if (Date.now() - lastVerifyAt < 350) return; // the just-in-time verify modal is already explaining it
  if (lastErrorShown && lastErrorShown.message === message && Date.now() - lastErrorShown.at < 1000) return;
  lastErrorShown = { message, at: Date.now() };
  if (viewerIsAdmin() && adminDebugFor(message)) swalAdminError(message, title);
  else if (errorSink) errorSink(message, title);
  else pendingErrors.push({ message, title }); // the provider isn't mounted yet: it shows these when it is
}

/** The calm "heavy load" text is only ever used for our own problems (server or a crash in the page). */
const isOurFault = (message: string) => isOurProblem(message) || /heavy load/i.test(message);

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

/* Admins (user, 2026-12-21) see the real cause the backend sent (`admin_detail`: where + error + traceback) and never
   "Report this problem": reporting to themselves is pointless, they need the cause to fix it. */
function swalAdminError(message: string, title?: string) {
  const debug = adminDebugFor(message) ?? "";
  loadSwal().then(
    async (Swal) => {
      const r = await Swal.fire({
        icon: "error",
        // titleText, never title: SweetAlert2 renders `title` as HTML, and titles carry user-chosen names.
        titleText: title || "Server error (admin view)",
        html: `<p style="margin-bottom:8px">${escapeHtml(message)}</p><pre style="text-align:left;white-space:pre-wrap;word-break:break-word;max-height:50vh;overflow:auto;font-size:12px;padding:10px;border-radius:10px;background:rgba(127,127,127,.12)">${escapeHtml(debug)}</pre>`,
        showCancelButton: true,
        cancelButtonText: "Copy details",
        confirmButtonText: "OK",
        buttonsStyling: false,
        heightAuto: false,
        width: 760,
        customClass: { popup: "applyalter-swal-popup", confirmButton: SWAL_BTN_PRIMARY, cancelButton: SWAL_BTN_SECONDARY },
      });
      if (r.dismiss === Swal.DismissReason.cancel) void navigator.clipboard?.writeText(`${message}\n\n${debug}`).catch(() => {});
    },
    // The popup library couldn't be downloaded (offline mid-visit): the browser's own box still tells them.
    () => window.alert(message),
  );
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

export function swalError(message: string, title?: string) {
  if (typeof window === "undefined") return;
  openSwalError(message, title);
}

/* A delete/remove/clear/disable can't be undone: red button, and the cursor starts on Cancel. Read from the confirm
   word when the caller doesn't say (danger). */
const DANGER_WORDS = /^(delete|remove|clear|disable|disconnect|unpublish)\b/i;

export async function swalConfirm({
  title,
  text,
  confirmText = "Confirm",
  cancelText = "Cancel",
  icon = "warning",
  danger,
}: {
  title: string;
  text?: string;
  confirmText?: string;
  cancelText?: string;
  icon?: "warning" | "question" | "info";
  danger?: boolean;
}): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const red = danger ?? DANGER_WORDS.test(confirmText);
  const Swal = await loadSwal().catch(() => null);
  if (!Swal) return window.confirm(text ? `${title}\n\n${text}` : title);
  const res = await Swal.fire({
    icon: red ? "warning" : icon,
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
      popup: "applyalter-swal-popup",
      confirmButton: red ? `${SWAL_BTN_PRIMARY} swal-danger` : SWAL_BTN_PRIMARY,
      cancelButton: SWAL_BTN_SECONDARY,
    },
  });
  return res.isConfirmed;
}

/** A question with one list to choose from. `save` runs while the button shows it's working; what it throws is shown in
 *  the same popup, so the choice isn't lost. True = saved. */
export async function swalChoose({
  title,
  text,
  label,
  options,
  value,
  confirmText,
  cancelText = "Not now",
  save,
}: {
  title: string;
  text: string;
  label: string;
  options: { value: string; label: string }[];
  value: string;
  confirmText: string;
  cancelText?: string;
  save: (value: string) => Promise<void>;
}): Promise<boolean> {
  const Swal = await loadSwal().catch(() => null);
  if (!Swal) return false;
  const res = await Swal.fire({
    icon: "question",
    titleText: title,
    text,
    input: "select",
    inputLabel: label,
    inputOptions: new Map(options.map((o) => [o.value, o.label])), // a Map keeps the order
    inputValue: value,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    buttonsStyling: false,
    heightAuto: false,
    reverseButtons: true,
    showLoaderOnConfirm: true,
    allowOutsideClick: () => !Swal.isLoading(),
    preConfirm: async (v: string) => {
      try {
        await save(v);
        return true;
      } catch (e) {
        Swal.showValidationMessage(escapeHtml(e instanceof Error ? e.message : "Could not save"));
        return false;
      }
    },
    customClass: {
      popup: "applyalter-swal-popup",
      input: "applyalter-swal-input applyalter-swal-select",
      confirmButton: SWAL_BTN_PRIMARY,
      cancelButton: SWAL_BTN_SECONDARY,
    },
  });
  return res.isConfirmed;
}

/** "Logging you out…" in a message card, with a spinner. It stays until the next message takes its place
 *  ("You're logged out.") or the returned function is called. */
export function busyToast(message: string): () => void {
  const send = (detail: ToastEventDetail) => window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail }));
  send({ message, tone: "busy" });
  return () => send({ message: "", tone: "busy" });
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
      popup: "applyalter-swal-popup",
      input: "applyalter-swal-input",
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
      popup: "applyalter-swal-popup",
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

/* The "!" of a warning; lucide's has its own circle around it. */
const Bang = () => (
  <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v8.5M12 18.6h.01" />
  </svg>
);

const TOAST_ICONS: Record<Tone, ReactNode> = {
  success: <Check className="h-5 w-5" strokeWidth={2.8} aria-hidden="true" />,
  info: <Info className="h-[22px] w-[22px]" aria-hidden="true" />,
  warning: <Bang />,
  error: <X className="h-5 w-5" strokeWidth={3} aria-hidden="true" />,
  busy: <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2.6} aria-hidden="true" />,
};

/** Long enough to read it: about 15 letters a second, at least 4 s (yellow 6 s, red 12 s: it has a
 *  report button). Hovering stops the clock. */
const readTime = (text: string, tone: Tone) => Math.max(tone === "error" ? 12000 : tone === "warning" ? 6000 : 4000, text.length * 70);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  /* One message at a time: a new one takes the old one's place, so "Logging you out…" turns into "You're logged
     out." Only one with a link ("Your cover letter is ready · Open") stays above it until its own time is up. */
  const add = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all.filter((x) => x.action).slice(-1), ...(t.message ? [{ ...t, id }] : [])]);
  }, []);

  const show = useCallback(
    ({ message, tone = "success", action, durationMs }: ToastEventDetail) =>
      add({ tone, message, action, durationMs: durationMs ?? readTime(message, tone) }),
    [add],
  );

  const showError = useCallback(
    (message: string, title?: string) => {
      const report = isOurFault(message);
      const tone: Tone = report ? "error" : "warning";
      add({
        tone,
        report,
        title: title || (report ? "Something went wrong" : errorTitle(message)),
        message: title ? message : errorText(message),
        durationMs: readTime(message, tone),
      });
    },
    [add],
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
      {/* top right under the header, so its buttons stay clickable; full width on phones (respects the notch) */}
      <div className="pointer-events-none fixed top-[max(1rem,env(safe-area-inset-top))] right-4 left-4 z-[1100] flex flex-col items-end gap-3 sm:left-auto sm:w-[420px] lg:top-[72px] lg:right-6" aria-live="polite">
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

/* One message card. The timer is a hidden animation, so hovering or focusing inside pauses it. */
function ToastItem({ t, onDismiss }: { t: Toast; onDismiss: () => void }) {
  return (
    <div role={t.tone === "error" || t.tone === "warning" ? "alert" : "status"} data-tone={t.tone} className="toast-card toast-in group">
      <span className="toast-dot">{TOAST_ICONS[t.tone]}</span>
      <div className="min-w-0 flex-1 break-words">
        <p className="text-[15.5px] leading-snug font-bold">{t.title || t.message}</p>
        {t.title && <p className="mt-0.5 text-[14px] leading-snug text-muted">{t.message}</p>}
        {t.action && (
          <Link href={t.action.href} onClick={onDismiss} className="mt-1 inline-block text-[14px] font-semibold underline underline-offset-2">
            {t.action.label}
          </Link>
        )}
        {t.report && !viewerIsAdmin() && <ReportProblem message={t.message} compact />}
      </div>
      {t.tone !== "busy" && (
        <>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            className="focus-ring flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-muted transition hover:bg-surface hover:text-foreground"
          >
            <X className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <span
            aria-hidden
            onAnimationEnd={(e) => (e.stopPropagation(), onDismiss())}
            className="toast-timer pointer-events-none absolute top-0 left-0 h-0 w-0 opacity-0 group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused]"
            style={{ animationDuration: `${t.durationMs ?? 4000}ms` }}
          />
        </>
      )}
    </div>
  );
}
