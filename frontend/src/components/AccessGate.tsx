"use client";

import { MailCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { User } from "@/lib/types";
import { primeUserCache, resetUserCache } from "./Nav";
import { PlanGrid, SoonNote, useCheckout } from "./PlanCard";
import { useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

/* Before the app opens, a new user confirms their email, then chooses a plan (Free or paid).
   The backend enforces the same steps (account.gate): until they're done, other API calls answer 403. */
export function AccessGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);

  async function load() {
    resetUserCache();
    const u = await api.me();
    primeUserCache(u);
    setUser(u);
  }

  useEffect(() => {
    load().catch(() => {}); // 401 redirects to login inside api
  }, []);

  if (!user) return <div className="min-h-screen" />;
  if (user.next_step === "verify_email") return <VerifyStep user={user} onDone={load} />;
  if (user.next_step === "choose_plan") return <PlanStep onDone={load} />;
  return <>{children}</>;
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  async function logout() {
    try {
      await api.logout();
    } finally {
      resetUserCache();
      router.replace("/login");
      router.refresh();
    }
  }
  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-8 sm:py-16">
      {children}
      <p className="mt-10 text-center text-sm text-muted">
        <button type="button" className="underline" onClick={logout}>
          Log out
        </button>
      </p>
    </main>
  );
}

function VerifyStep({ user, onDone }: { user: User; onDone: () => Promise<void> }) {
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  // Coming back from the email link in another tab: check again.
  useEffect(() => {
    const again = () => document.visibilityState === "visible" && onDone().catch(() => {});
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [onDone]);

  async function resend() {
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

  async function check() {
    setChecking(true);
    setError(null);
    try {
      await onDone();
      setError("Not confirmed yet. Open the link in the email we sent you, then press this again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check");
    } finally {
      setChecking(false);
    }
  }

  return (
    <Shell>
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-surface p-8 text-center">
        <MailCheck className="mx-auto h-10 w-10" />
        <h1 className="mt-4 text-xl font-semibold">Confirm your email</h1>
        <p className="mt-2 text-sm text-muted">
          We sent a link to <b className="text-foreground">{user.email}</b>. Open it to start using ApplyAlter. Can&apos;t
          find it? Check your spam folder.
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <Button variant="primary" onClick={check} loading={checking}>
            I&apos;ve confirmed it
          </Button>
          <Button onClick={resend} loading={sending}>
            Send the link again
          </Button>
        </div>
        <div className="mt-4 text-left">
          <ErrorBox message={error} />
        </div>
      </div>
    </Shell>
  );
}

function PlanStep({ onDone }: { onDone: () => Promise<void> }) {
  const { b, busy, error, buy } = useCheckout();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // A paid plan was bought: the backend now counts the plan as chosen.
  const paid = b && b.current.plan.code !== "free";
  useEffect(() => {
    if (paid) onDone().catch(() => {});
  }, [paid, onDone]);

  async function free() {
    setSaving(true);
    setErr(null);
    try {
      await api.chooseFree();
      await onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
      setSaving(false);
    }
  }

  return (
    <Shell>
      <div className="text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Choose your plan</h1>
        <p className="mt-2 text-sm text-muted">Start free, or pick a plan for more. You can upgrade any time in Settings.</p>
        <div className="mt-5">
          <Button variant="primary" size="lg" onClick={free} loading={saving}>
            Continue with Free
          </Button>
        </div>
      </div>
      <div className="mt-8">
        <ErrorBox message={err || error} />
        {b ? (
          <>
            {!b.enabled && <SoonNote />}
            <PlanGrid b={b} busy={busy} buy={buy} />
          </>
        ) : null}
      </div>
    </Shell>
  );
}
