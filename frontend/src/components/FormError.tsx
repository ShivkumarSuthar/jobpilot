"use client";

import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { adminDebugFor, isOurProblem } from "@/lib/api";
import { ErrorBox } from "./ui";

export type BadField = "email" | "password" | "confirm" | "phone" | "code" | null;

/** The field a login/verification answer is about, so the form can turn that box red. null = none (offline, "wait 30
 *  seconds"). Same rules as `authBadField` in extension/panel.js: keep them in step. */
export function badField(message: string | null | undefined): BadField {
  if (!message) return null;
  if (/passwords don't match/i.test(message)) return "confirm";
  if (/password/i.test(message)) return "password";
  if (/already exists|valid email/i.test(message)) return "email";
  if (/mobile number|this number/i.test(message)) return "phone";
  if (/^(incorrect|wrong)\b.*code|6-digit code|code has expired|no active code|too many wrong/i.test(message)) return "code";
  return null;
}

/** Red border for the box the message is about (`.ft-bad` in globals.css). */
export const badCls = (bad: boolean) => (bad ? " ft-bad" : "");

/* What went wrong in a login or verification form, written in the form itself: no popup to close, the typed text stays
   and the cursor goes back to the red box. Only a problem on our side still gets the popup (it carries "Report"). */
export function FormError({ message, className = "" }: { message: string | null; className?: string }) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (!message) return;
    const input = ref.current?.closest("form, [role=dialog]")?.querySelector<HTMLInputElement>("input.ft-bad");
    input?.focus();
    input?.select();
  }, [message]);

  if (!message) return null;
  if (isOurProblem(message) || /heavy load/i.test(message) || adminDebugFor(message)) return <ErrorBox message={message} />;

  const link = "font-semibold underline underline-offset-2";
  return (
    <p ref={ref} role="alert" className={`flex items-start gap-1.5 text-left text-[13.5px] leading-snug text-danger ${className}`}>
      <AlertCircle className="mt-[2px] h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        {/incorrect email or password/i.test(message) ? (
          <>
            Wrong email or password. Try again or{" "}
            <Link href="/forgot-password" className={link}>
              reset your password
            </Link>
            .
          </>
        ) : /account with this email already exists/i.test(message) ? (
          <>
            An account with this email already exists.{" "}
            <Link href="/login" className={link}>
              Log in
            </Link>
          </>
        ) : (
          message
        )}
      </span>
    </p>
  );
}
