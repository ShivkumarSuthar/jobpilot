"use client";

import { Gift, MailCheck, ShieldCheck, Smartphone, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, COINS_EVENT, VERIFY_EVENT, type VerifyPromptDetail } from "@/lib/api";
import type { User } from "@/lib/types";
import { deadlineLabel, PhoneVerifyForm } from "./PhoneVerify";
import { Portal } from "./Portal";
import { useToast } from "./Toast";
import { Url } from "./Url";
import { Button, ErrorBox } from "./ui";

/** Just-in-Time Verify Modal: opens over the live dashboard ONLY when the user clicks an AI/Sparks action
 *  (Tailor, Score, Claim Sparks) or an API returns 403 X-Next-Step. Never blocks free job browsing. */
export function VerifyModal({ user, onVerified }: { user: User; onVerified: () => Promise<void> }) {
  const [detail, setDetail] = useState<VerifyPromptDetail | null>(null);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<VerifyPromptDetail>).detail ?? {};
      // Already verified (e.g. from another tab): just run the action cleanly.
      if (!user.next_step && !d.step) {
        void d.onVerified?.();
        return;
      }
      setError(null);
      setDetail(d);
    };
    window.addEventListener(VERIFY_EVENT, onOpen);
    return () => window.removeEventListener(VERIFY_EVENT, onOpen);
  }, [user.next_step]);

  const close = useCallback(() => {
    setDetail(null);
    setError(null);
  }, []);

  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [detail, close]);

  if (!detail) return null;
  const step = detail.step ?? user.next_step ?? "verify_phone";
  const isPhone = step === "verify_phone";
  const pendingAction = detail.onVerified;

  async function finish() {
    await onVerified();
    window.dispatchEvent(new Event(COINS_EVENT));
    close();
    if (pendingAction) {
      toast("Verified! Free welcome Sparks unlocked — continuing your action.");
      await pendingAction();
    } else {
      toast("Verified! Your free welcome Sparks are now unlocked.");
    }
  }

  async function resendEmail() {
    setSending(true);
    setError(null);
    try {
      toast((await api.resendVerification()).message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the email");
    } finally {
      setSending(false);
    }
  }

  async function checkEmail() {
    setChecking(true);
    setError(null);
    try {
      const fresh = await api.me();
      if (!fresh.next_step) {
        await finish();
      } else {
        setError("Not confirmed yet. Open the link in the email we sent you, then press this again.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check");
    } finally {
      setChecking(false);
    }
  }

  const headline = isPhone
    ? detail.company
      ? `Unlock free Sparks & tailor for ${detail.company}`
      : "Unlock your free welcome Sparks"
    : "Confirm your email to unlock AI & Sparks";

  return (
    <Portal>
      <div
        className="modal-backdrop-in fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[4px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="jit-verify-title"
        onClick={close}
      >
        <div
          className="modal-panel-in relative w-full max-w-[460px] rounded-[26px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-lg)] sm:p-7"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="focus-ring absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[16px] border border-[var(--accent-mid,var(--line))] bg-[var(--accent-soft,var(--mint))] text-[var(--green)]">
            {isPhone ? <Smartphone className="h-6 w-6" aria-hidden="true" /> : <MailCheck className="h-6 w-6" aria-hidden="true" />}
          </div>

          <h2 id="jit-verify-title" className="mt-4 text-center text-[21px] font-bold leading-snug tracking-[-0.02em] text-[var(--ink)]">
            {headline}
          </h2>
          <p className="mt-1.5 text-center text-[13.5px] leading-relaxed text-[var(--muted)]">
            {isPhone && detail.legacyDeadline !== undefined
              ? `Please add your mobile number${deadlineLabel(detail.legacyDeadline) ? ` by ${deadlineLabel(detail.legacyDeadline)}` : ""}. After that, AI actions and Sparks need it. You can close this for now.`
              : isPhone
              ? detail.company
                ? detail.autoRuns
                  ? `One-time check — right after OTP, your ${detail.actionLabel || "AI action"} starts automatically.`
                  : `One-time check — right after OTP, we’ll open ${detail.company} ready to tailor.`
                : "One-time mobile check to unlock free Sparks, AI match scores, and tailored resumes."
              : <>We sent a confirmation link to <b className="text-[var(--foreground)]"><Url text={user.email} /></b>. Open it to unlock AI actions and free Sparks.</>}
          </p>

          {(detail.title || detail.company) && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--surface-2)]/65 px-3.5 py-2.5">
              <div className="min-w-0">
                {detail.title && <b className="block truncate text-[13.5px] text-[var(--ink)]">{detail.title}</b>}
                {detail.company && <span className="block truncate text-[12px] text-[var(--muted)]">{detail.company}</span>}
              </div>
              <span className="shrink-0 rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--success)]">
                Queued
              </span>
            </div>
          )}

          {detail.legacyDeadline === undefined && (
          <div className="mt-3 flex items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--accent-soft,var(--mint))]/60 px-3.5 py-2 text-[12.5px] font-semibold text-[var(--ink)]">
            <span className="flex items-center gap-1.5">
              <Gift className="h-3.5 w-3.5 text-[var(--green)]" aria-hidden="true" /> Free welcome Sparks included
            </span>
            <span className="text-[var(--green)]">Takes 20 sec</span>
          </div>
          )}

          <div className="mt-5">
            {isPhone ? (
              <PhoneVerifyForm
                channel={user.phone_otp_channel}
                onVerified={async () => {
                  await finish();
                }}
              />
            ) : (
              <div className="space-y-2.5">
                <Button variant="primary" className="w-full" onClick={checkEmail} loading={checking}>
                  I&apos;ve confirmed it
                </Button>
                <Button variant="secondary" className="w-full" onClick={resendEmail} loading={sending}>
                  Send the link again
                </Button>
                <ErrorBox message={error} />
              </div>
            )}
          </div>

          <p className="mt-3.5 flex items-center justify-center gap-1.5 text-center text-[12px] font-semibold text-[var(--success)]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Never shared · Zero spam calls or WhatsApp blasts
          </p>

          <button
            type="button"
            onClick={close}
            className="focus-ring mt-4 block w-full border-t border-[var(--line)] pt-3.5 text-center text-[13.5px] font-semibold text-[var(--muted)] transition hover:text-[var(--foreground)]"
          >
            Maybe later — keep browsing free jobs
          </button>
        </div>
      </div>
    </Portal>
  );
}
