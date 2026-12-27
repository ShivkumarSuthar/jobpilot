"use client";

import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { adminDebugFor, isOurProblem } from "@/lib/api";
import { ErrorBox } from "./ui";

export type BadField = "email" | "password" | "confirm" | "phone" | "code" | null;

/** The field a login/verification answer is about, so the form can turn that box red. null = none (offline, "wait 30
 *  seconds"). Same rules as `authBadField` in extension/panel.js: keep them in step. */
export function badField(message: string | null | undefined): BadField {
  if (!message) return null;
  if (/did you mean|receive mail/i.test(message)) return "email";
  if (/passwords don't match/i.test(message)) return "confirm";
  if (/password/i.test(message)) return "password";
  if (/already exists|valid email/i.test(message)) return "email";
  if (/mobile number|this number/i.test(message)) return "phone";
  if (/^(incorrect|wrong)\b.*code|6-digit code|code has expired|no active code|too many wrong/i.test(message)) return "code";
  return null;
}

/** "Did you mean asha@gmail.com?" -> asha@gmail.com (backend email_check.problem). */
export const meantEmail = (message: string | null | undefined) =>
  message?.match(/did you mean (\S+@\S+?)\?/i)?.[1] ?? null;

/** Red border for the box the message is about (`.ft-bad` in globals.css). */
export const badCls = (bad: boolean) => (bad ? " ft-bad" : "");

/* What went wrong in a login or verification form: the same red bubble under the box it's about as for an empty field
   (`.ft-tip`, lib/fieldTips.ts; user, 2026-12-26). The typed text stays and the cursor goes back to that box; typing or
   sending again closes it. A message about no box in particular (offline, "wait 30 seconds") is a red line in the form.
   Only a problem on our side gets the message card (it carries "Report"). */
export function FormError({
  message,
  className = "",
  onUseEmail,
}: {
  message: string | null;
  className?: string;
  /** Puts the address we suggested in the box. */
  onUseEmail?: (email: string) => void;
}) {
  if (!message) return null;
  if (isOurProblem(message) || /heavy load/i.test(message) || adminDebugFor(message)) return <ErrorBox message={message} />;
  if (badField(message)) return <Bubble key={message} message={message} onUseEmail={onUseEmail} />;
  return (
    <p role="alert" className={`flex items-start gap-1.5 text-left text-[13.5px] leading-snug text-danger ${className}`}>
      <AlertCircle className="mt-[2px] h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );
}

function Bubble({ message, onUseEmail }: { message: string; onUseEmail?: (email: string) => void }) {
  const meant = meantEmail(message);
  const ref = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(true);

  useLayoutEffect(() => {
    const tip = ref.current;
    const form = tip?.closest("form, [role=dialog]");
    const input = form?.querySelector<HTMLInputElement>("input.ft-bad");
    if (!tip || !form || !input) return;
    const place = () => {
      const host = tip.offsetParent ?? document.body;
      const hr = host.getBoundingClientRect();
      const ir = input.getBoundingClientRect();
      tip.style.top = `${ir.bottom - hr.top - host.clientTop + host.scrollTop + 10}px`;
      tip.style.left = `${ir.left - hr.left - host.clientLeft + 12}px`;
      tip.style.maxWidth = `${Math.max(160, form.getBoundingClientRect().right - ir.left - 24)}px`;
    };
    place();
    input.focus({ preventScroll: true });
    input.select();
    tip.scrollIntoView({ block: "nearest" });
    const close = () => {
      form.querySelectorAll("input.ft-bad").forEach((el) => {
        el.classList.remove("ft-bad");
        el.removeAttribute("aria-invalid");
      });
      setOpen(false);
    };
    form.addEventListener("input", close);
    document.addEventListener("submit", close, true); // before the form's own check, which may show its bubble instead
    window.addEventListener("resize", place);
    return () => {
      form.removeEventListener("input", close);
      document.removeEventListener("submit", close, true);
      window.removeEventListener("resize", place);
    };
  }, []);

  if (!open) return null;
  const link = "font-semibold text-white underline underline-offset-2";
  return (
    // margin 0: the form's own spacing between rows would push it down
    <div ref={ref} role="alert" className="ft-tip" style={{ margin: 0 }}>
      <TipIcon />
      <span className="min-w-0 break-words">
        {/incorrect email or password/i.test(message) ? (
          <>
            <b>Wrong email or password</b>
            Try again or{" "}
            <Link href="/forgot-password" className={link}>
              reset your password
            </Link>
          </>
        ) : /account with this email already exists/i.test(message) ? (
          <>
            <b>You already have an account</b>
            <Link href="/login" className={link}>
              Log in
            </Link>{" "}
            with this email
          </>
        ) : meant && onUseEmail ? (
          <>
            <b>{/receive mail/i.test(message) ? "This email address doesn\u2019t work" : "Check your email"}</b>
            Did you mean{" "}
            <button type="button" onClick={() => onUseEmail(meant)} className={link}>
              {meant}
            </button>
            ?{!/receive mail/i.test(message) && " If yours is right, press the button again."}
          </>
        ) : /receive mail/i.test(message) ? (
          <>
            <b>This email address doesn&rsquo;t work</b>
            Check the part after the @
          </>
        ) : (
          <b>{message}</b>
        )}
      </span>
    </div>
  );
}

const TipIcon = () => (
  <span className="ft-ic" aria-hidden="true">
    <svg width="22" height="22" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="11" fill="#fff" />
      <path d="M12 6.8v6.4" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="12" cy="17" r="1.5" fill="currentColor" />
    </svg>
  </span>
);
