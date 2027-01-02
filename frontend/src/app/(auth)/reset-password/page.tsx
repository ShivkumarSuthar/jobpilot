"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { AuthShell, Field, inputCls } from "@/components/AuthForm";
import { resetUserCache } from "@/components/Nav";
import { FormError, badCls, badField } from "@/components/FormError";
import { ResultCard, SmallPage } from "@/components/ResultCard";
import { Button, buttonClass } from "@/components/ui";
import { api, setAccount } from "@/lib/api";
import { HOME_AFTER_LOGIN } from "@/lib/siteMode";

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the account has 2-step login (admins): the password is changed, the login waits for the code.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);

  // Same ending as a normal login (AuthForm finishAuth): other tabs of a previous account switch, fresh /me.
  function finish(userId: number, usedRecoveryCode = false) {
    setAccount(userId);
    resetUserCache();
    // A recovery code means the phone may be lost: go straight to the 2-step login settings.
    router.replace(usedRecoveryCode ? "/account#mfa" : HOME_AFTER_LOGIN);
    router.refresh();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.resetPassword(token, password);
      if ("mfa_required" in res && res.mfa_required) {
        setMfaToken(res.mfa_token);
        setMfaCode("");
        setLoading(false);
        return;
      }
      if ("id" in res) finish(res.id);
      else {
        router.replace(HOME_AFTER_LOGIN);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    if (mfaToken === null) return;
    setLoading(true);
    setError(null);
    try {
      const user = await api.mfaVerify(mfaToken, mfaCode);
      finish(user.id, !!user.used_recovery_code);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  }

  const expired = /link is invalid|expired/i.test(error ?? "") && mfaToken === null;
  if (!token || expired) {
    return (
      <SmallPage>
        <ResultCard
          tone="stopped"
          title={expired ? "This link has expired" : "This link didn't work"}
          action={
            <Link href="/forgot-password" className={buttonClass("primary", "lg", "w-full")}>
              Email me a new link
            </Link>
          }
        >
          {expired
            ? "A reset link works once, for 1 hour. Your password hasn't changed."
            : "Part of the link is missing. Open it again from the email, or get a new one."}
        </ResultCard>
      </SmallPage>
    );
  }

  if (mfaToken !== null) {
    return (
      <AuthShell
        title="One more step"
        subtitle="Password changed. Enter the code from your authenticator app to log in."
      >
        <form onSubmit={submitCode} className="space-y-4">
          <Field label={useRecovery ? "Recovery code" : "Authenticator code"}>
            <input
              required
              autoFocus
              inputMode={useRecovery ? "text" : "numeric"}
              autoComplete="one-time-code"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={useRecovery ? 12 : 8}
              value={mfaCode}
              onChange={(e) => (setMfaCode(e.target.value), setError(null))}
              aria-invalid={badField(error) === "code" || undefined}
              className={`${inputCls} font-mono tracking-[0.25em]${badCls(badField(error) === "code")}`}
              placeholder={useRecovery ? "abcd-efgh" : "123456"}
            />
          </Field>
          <button
            type="button"
            onClick={() => (setUseRecovery(!useRecovery), setMfaCode(""), setError(null))}
            className="text-xs font-medium text-muted underline hover:text-foreground"
          >
            {useRecovery ? "Use the authenticator app instead" : "Lost your phone? Use a recovery code"}
          </button>
          <FormError message={error} />
          <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
            Log in
          </Button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="You'll be logged out on all other devices.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password">
          <input
            required
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={(e) => (setPassword(e.target.value), setError(null))}
            aria-invalid={badField(error) === "password" || undefined}
            className={`${inputCls}${badCls(badField(error) === "password")}`}
            placeholder="At least 8 characters"
          />
        </Field>
        <Field label="Repeat new password">
          <input
            required
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={confirm}
            onChange={(e) => (setConfirm(e.target.value), setError(null))}
            aria-invalid={badField(error) === "confirm" || undefined}
            className={`${inputCls}${badCls(badField(error) === "confirm")}`}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
          Save new password
        </Button>
      </form>
    </AuthShell>
  );
}
