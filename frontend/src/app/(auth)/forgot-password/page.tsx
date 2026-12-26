"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthShell, Field, inputCls } from "@/components/AuthForm";
import { FormError, badCls, badField } from "@/components/FormError";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to choose a new password.">
      {sent ? (
        <div className="space-y-4">
          <div className="flex gap-3 rounded-xl border border-border bg-surface-2 p-4 text-sm">
            <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-muted" />
            <span>
              {sent} The link expires in 1 hour. Check your spam folder if it doesn&apos;t arrive in a few minutes.
            </span>
          </div>
          <Link href="/login" className="block text-center text-sm font-medium text-accent hover:underline">
            Back to log in
          </Link>
        </div>
      ) : (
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
      )}
    </AuthShell>
  );
}
