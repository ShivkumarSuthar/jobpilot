"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { FormError, badCls, badField, meantEmail } from "./FormError";
import { Button } from "./ui";

/* When the code doesn't come: what happened to it, where to look, and a way to correct the address in the same account.
   Used by the sign-up card (AuthForm) and the verify popup in the app (VerifyModal). */

type CodeState = "waiting" | "sent" | "delivered" | "failed" | "bounced" | "verified";

const CHECK_MS = 5000;
const CHECK_FOR_MS = 3 * 60_000; // a bounce comes within seconds, at most a minute or two

/** What became of the newest code. `sentKey` changes with every new code, which starts the checks again. */
export function useCodeState(active: boolean, sentKey: number | string): CodeState {
  const [state, setState] = useState<CodeState>("waiting");
  useEffect(() => {
    setState("waiting");
    if (!active) return;
    let alive = true;
    const until = Date.now() + CHECK_FOR_MS;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      if (!document.hidden) {
        try {
          const { state: now } = await api.emailCodeStatus();
          if (!alive) return;
          setState(now);
          if (now === "failed" || now === "bounced" || now === "verified") return;
        } catch {
          /* offline for a moment: the next check may work, and the code itself is not affected */
        }
      }
      if (alive && Date.now() < until) timer = setTimeout(() => void check(), CHECK_MS);
    };
    timer = setTimeout(() => void check(), 2500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [active, sentKey]);
  return state;
}

export function CodeHelp({ state, onChangeEmail }: { state: CodeState; onChangeEmail: () => void }) {
  const link = "font-semibold text-[var(--green)] underline underline-offset-2";
  if (state === "bounced") {
    return (
      <p role="alert" className="text-center text-[13px] leading-[1.5] text-danger">
        This email address didn&rsquo;t work, so the code came back.{" "}
        <button type="button" onClick={onChangeEmail} className="font-semibold underline underline-offset-2">
          Correct your email
        </button>
      </p>
    );
  }
  if (state === "failed") {
    return (
      <p role="alert" className="text-center text-[13px] leading-[1.5] text-danger">
        We couldn&rsquo;t send your code. Your email is fine. Please try again in a minute, or{" "}
        <Link href="/contact" target="_blank" className="font-semibold underline underline-offset-2">
          contact us
        </Link>
        .
      </p>
    );
  }
  return (
    <p className="text-center text-[12.5px] leading-[1.5] text-[var(--muted)]">
      No code after a minute? Look in your spam folder, or{" "}
      <Link href="/contact" target="_blank" className={link}>
        contact us
      </Link>
      .
    </p>
  );
}

/** Not a <form>: on the sign-up card it sits inside one. */
export function ChangeEmail({
  current,
  onChanged,
  onCancel,
}: {
  current: string;
  onChanged: (email: string, resendIn: number) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [email, setEmail] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(""); // the address we asked "did you mean" about: sending it again means "yes, it's right"
  const bad = badField(error) === "email";

  async function save() {
    if (busy) return;
    const typed = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(typed)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.changeUnverifiedEmail(typed, asked.current === typed);
      await onChanged(res.email, res.resend_in || 30);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not change the email";
      if (meantEmail(message)) asked.current = typed;
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full space-y-2.5 text-left">
      <label className="block space-y-2.5">
        <span className="text-[14px] font-semibold">Your correct email</span>
        <input
          type="email"
          autoFocus
          autoComplete="email"
          value={email}
          onChange={(e) => (setEmail(e.target.value), setError(null))}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void save();
          }}
          aria-invalid={bad || undefined}
          placeholder="you@example.com"
          className={`focus-ring min-h-[44px] w-full rounded-[12px] border-[1.5px] border-[var(--border-strong)] bg-[var(--background)] px-[13px] py-[11px] text-[15px] text-[var(--ink)]${badCls(bad)}`}
        />
      </label>
      <FormError message={error} onUseEmail={(better) => (setEmail(better), setError(null))} />
      <Button type="button" variant="primary" className="w-full" loading={busy} onClick={() => save()}>
        Send code to this email
      </Button>
      <button
        type="button"
        onClick={onCancel}
        className="focus-ring block w-full py-1 text-center text-[13px] font-medium text-[var(--muted)] hover:text-[var(--foreground)]"
      >
        Back
      </button>
    </div>
  );
}
