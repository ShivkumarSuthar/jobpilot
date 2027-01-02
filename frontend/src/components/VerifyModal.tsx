"use client";

import { MailCheck, Smartphone, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, COINS_EVENT, VERIFY_EVENT, type VerifyPromptDetail } from "@/lib/api";
import type { User } from "@/lib/types";
import { deadlineLabel, PhoneVerifyForm } from "./PhoneVerify";
import { Portal } from "./Portal";
import { useToast } from "./Toast";
import { Url } from "./Url";
import { ChangeEmail, CodeHelp, useCodeState } from "./EmailCodeHelp";
import { FormError, badCls, badField } from "./FormError";
import { AsyncButton } from "./AsyncButton";
import { Button } from "./ui";

/** Just-in-Time Verify Modal: opens over the live dashboard ONLY when the user clicks an AI/Sparks action
 *  (Tailor, Score, Claim Sparks) or an API returns 403 X-Next-Step. Never blocks free job browsing. */
export function VerifyModal({ user, onVerified }: { user: User; onVerified: () => Promise<void> }) {
  const [detail, setDetail] = useState<VerifyPromptDetail | null>(null);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentKey, setSentKey] = useState(0);
  const [changing, setChanging] = useState(false);
  const toast = useToast();
  // Opening the popup sends a code. The words follow what really happened: "sent" only once it was.
  const [mail, setMail] = useState<"sending" | "sent" | "failed">("sending");
  const busyRef = useRef(false); // two refused calls can open the popup twice in the same moment
  const codeState = useCodeState(!!detail && sentKey > 0 && !changing, sentKey);

  /** keep = the popup just opened: a code from the last minutes that still works is not replaced. */
  const sendCode = useCallback(
    async (keep: boolean) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setSending(true);
      setError(null);
      if (keep) setMail("sending");
      try {
        await api.sendEmailOtp(keep);
        setMail("sent");
        setSentKey((n) => n + 1);
        if (!keep) {
          setOtpCode("");
          toast("6-digit verification code sent to your email.");
        }
      } catch (e) {
        if (keep) setMail("failed"); // asking again too soon leaves the earlier code as it was
        setError(e instanceof Error ? e.message : "Could not send the code");
      } finally {
        busyRef.current = false;
        setSending(false);
      }
    },
    [toast],
  );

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
      if ((d.step ?? user.next_step) === "verify_email") void sendCode(true);
    };
    window.addEventListener(VERIFY_EVENT, onOpen);
    return () => window.removeEventListener(VERIFY_EVENT, onOpen);
  }, [user.next_step, sendCode]);

  const close = useCallback(() => {
    setDetail(null);
    setError(null);
    setChanging(false);
    setSentKey(0);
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
  const notSent = mail === "failed" || codeState === "failed" || codeState === "bounced";
  const address = (
    <b className="text-[var(--foreground)]">
      <Url text={user.email} />
    </b>
  );

  async function finish() {
    await onVerified();
    window.dispatchEvent(new Event(COINS_EVENT));
    close();
    if (pendingAction) {
      toast("Verified! Free welcome Sparks unlocked. Going on with what you started.");
      await pendingAction();
    } else {
      toast("Verified! Your free welcome Sparks are now unlocked.");
    }
  }

  async function verifyEmailCode() {
    const clean = otpCode.replace(/\D/g, "");
    if (clean.length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      await api.verifyEmailOtp(clean);
      await finish();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not verify code");
    } finally {
      setChecking(false);
    }
  }

  const headline = isPhone
    ? detail.company
      ? `Unlock free Sparks & tailor for ${detail.company}`
      : "Unlock your free welcome Sparks"
    : "Enter the code from your email";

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
          className="modal-panel-in relative w-full max-w-[460px] rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-lg)] sm:p-7"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="focus-ring absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-[12px] bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--ink)]">
            {isPhone ? <Smartphone className="h-6 w-6" aria-hidden="true" /> : <MailCheck className="h-6 w-6" aria-hidden="true" />}
          </div>

          <h2 id="jit-verify-title" className="mt-4 text-center text-[20px] font-bold leading-snug tracking-[-0.02em] text-[var(--ink)]">
            {headline}
          </h2>
          <p className="mt-1.5 text-center text-[14px] leading-relaxed text-[var(--muted)]">
            {isPhone && detail.legacyDeadline !== undefined
              ? `Please add your mobile number${deadlineLabel(detail.legacyDeadline) ? ` by ${deadlineLabel(detail.legacyDeadline)}` : ""}. After that, AI actions and Sparks need it. You can close this for now.`
              : isPhone
              ? detail.company
                ? detail.autoRuns
                  ? `Only once. Right after the code, your ${detail.actionLabel || "AI action"} starts automatically.`
                  : `Only once. Right after the code, we open ${detail.company} ready to tailor.`
                : "One-time mobile check to unlock free Sparks, AI match scores, and tailored resumes."
              : notSent
              ? <>We couldn&rsquo;t send a code to {address}.</>
              : mail === "sending"
              ? <>Sending a 6-digit code to {address}…</>
              : <>We sent a 6-digit code to {address}. It unlocks your free sparks.</>}
          </p>

          {(detail.title || detail.company) && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface-2)]/65 px-3.5 py-2.5">
              <div className="min-w-0">
                {detail.title && <b className="block truncate text-[14px] text-[var(--ink)]">{detail.title}</b>}
                {detail.company && <span className="block truncate text-[12px] text-[var(--muted)]">{detail.company}</span>}
              </div>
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
            ) : changing ? (
              <ChangeEmail
                current={user.email}
                onCancel={() => setChanging(false)}
                onChanged={async () => {
                  setOtpCode("");
                  setError(null);
                  await onVerified(); // reads /me again: the popup shows the new address
                  setChanging(false);
                  setMail("sent");
                  setSentKey((n) => n + 1);
                }}
              />
            ) : (
              <div className="space-y-2.5">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => (setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6)), setError(null))}
                  aria-invalid={badField(error) === "code" || undefined}
                  placeholder="Enter 6-digit code"
                  className={`focus-ring h-12 w-full rounded-[12px] border-[1.5px] border-[var(--border-strong)] bg-[var(--background)] px-4 text-center font-mono text-[20px] font-bold tracking-[0.35em] text-[var(--ink)] placeholder:font-sans placeholder:text-[14px] placeholder:font-normal placeholder:tracking-normal${badCls(badField(error) === "code")}`}
                />
                <FormError message={error} />
                <Button variant="primary" className="w-full" onClick={() => void verifyEmailCode()} loading={checking}>
                  Verify
                </Button>
                <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 pt-1.5 text-[13px] font-semibold text-[var(--ink)]">
                  <AsyncButton type="button" onClick={() => sendCode(false)} loading={sending} className="focus-ring rounded py-1 underline underline-offset-2">
                    {notSent ? "Send it again" : "Send a new code"}
                  </AsyncButton>
                  <button
                    type="button"
                    onClick={() => (setError(null), setChanging(true))}
                    className="focus-ring rounded py-1 underline underline-offset-2"
                  >
                    Change my email
                  </button>
                </div>
                {mail !== "sending" && <CodeHelp state={codeState} onChangeEmail={() => (setError(null), setChanging(true))} />}
              </div>
            )}
          </div>

          {isPhone && (
            <p className="mt-3 text-center text-[13px] text-[var(--muted)]">We use your number only to check your account.</p>
          )}

          <button
            type="button"
            onClick={close}
            className="focus-ring mt-4 block w-full border-t border-[var(--line)] pt-3.5 text-center text-[13px] font-medium text-[var(--muted)] transition hover:text-[var(--foreground)]"
          >
            Do this later
          </button>
        </div>
      </div>
    </Portal>
  );
}
