"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AuthShell, Field, FORGOT_EMAIL_KEY, inputCls } from "@/components/AuthForm";
import { FormError, badCls, badField } from "@/components/FormError";
import { ResultCard, SmallPage } from "@/components/ResultCard";
import { Button, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const typed = sessionStorage.getItem(FORGOT_EMAIL_KEY); // typed on the log-in form a moment ago
      if (typed) setEmail((now) => now || typed);
    } catch {
      /* storage blocked: they type it */
    }
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      setSent((await api.forgotPassword(email)).message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  if (sent)
    return (
      <SmallPage>
        <ResultCard
          icon={MailCheck}
          title="Check your email"
          action={
            <Link href="/login" className={buttonClass("primary", "lg", "w-full")}>
              Back to log in
            </Link>
          }
          more={
            <>
              Nothing after a few minutes? Look in spam, or{" "}
              <button type="button" onClick={() => setSent(null)} className="focus-ring rounded font-semibold text-foreground underline">
                try again
              </button>
              .
            </>
          }
        >
          {sent} The link works for 1 hour.
        </ResultCard>
      </SmallPage>
    );
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to choose a new password.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          <input
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => (setEmail(e.target.value), setError(null))}
            aria-invalid={badField(error) === "email" || undefined}
            className={`${inputCls}${badCls(badField(error) === "email")}`}
            placeholder="you@example.com"
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
          Send reset link
        </Button>
        <p className="text-center text-sm text-muted">
          Remembered it?{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Log in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
