"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { AuthShell, Field, inputCls } from "@/components/AuthForm";
import { Button, ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api.resetPassword(token, password);
      router.replace(HOME_AFTER_LOGIN);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <AuthShell title="Link incomplete" subtitle="Open the full link from the email, or ask for a new one.">
        <Link href="/forgot-password" className="font-medium text-accent hover:underline">
          Send a new reset link
        </Link>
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
            onChange={(e) => setPassword(e.target.value)}
            className={inputCls}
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
            onChange={(e) => setConfirm(e.target.value)}
            className={inputCls}
          />
        </Field>
        <ErrorBox message={error} />
        {error?.includes("expired") && (
          <Link href="/forgot-password" className="block text-sm font-medium text-accent hover:underline">
            Send a new reset link
          </Link>
        )}
        <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
          Save new password
        </Button>
      </form>
    </AuthShell>
  );
}
