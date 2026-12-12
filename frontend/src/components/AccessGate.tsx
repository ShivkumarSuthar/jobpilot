"use client";

import { Url } from "@/components/Url";
import { MailCheck } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { sendAiTouch } from "@/lib/analytics";
import { api, SWITCHED_KEY } from "@/lib/api";
import type { User } from "@/lib/types";
import { primeUserCache, resetUserCache } from "./Nav";
import { AppShellSkeleton } from "./PageSkeletons";
import { ThemeToggleButton } from "./ThemeControl";
import { swalConfirm, useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

/* Before the app opens, a new user confirms their email (when the site requires it); then they get their
   welcome coins. The backend enforces the same step (account.gate): until it's done, other API calls answer 403. */
export function AccessGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  // Admin mode: the admin's home is the Admin panel (and their Account). The user app opens with "Open user app".
  const adminMode = !!user && user.role === "admin" && !user.act_as_user;
  const userPage = !pathname.startsWith("/admin") && !pathname.startsWith("/account");
  useEffect(() => {
    if (adminMode && userPage) router.replace("/admin");
  }, [adminMode, userPage, router]);

  const toast = useToast();
  const load = useCallback(async () => {
    resetUserCache();
    const u = await api.me();
    primeUserCache(u);
    setUser(u);
    void sendAiTouch(api.aiTouch, true);  // a new account that came from an AI answer
    try {
      if (sessionStorage.getItem(SWITCHED_KEY) === "switched") {
        sessionStorage.removeItem(SWITCHED_KEY);
        toast(`Another account logged in on this browser, so the previous one was logged out here. You're now ${u.email}.`);
      }
    } catch {
      /* no storage: no notice */
    }
  }, [toast]);

  useEffect(() => {
    load().catch(() => { }); // 401 redirects to login inside api
  }, [load]);

  if (!user) return <AppShellSkeleton pathname={pathname} />;
  if (user.next_step === "verify_email") return <VerifyStep user={user} onDone={load} />;
  if (adminMode && userPage) return <AppShellSkeleton pathname={pathname} />;
  return <>{children}</>;
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  async function logout() {
    const ok = await swalConfirm({
      title: "Log out?",
      text: "You can sign back in anytime.",
      confirmText: "Log out",
      cancelText: "Stay signed in",
      icon: "question",
    });
    if (!ok) return;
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
      <div className="mb-4 flex justify-end">
        <ThemeToggleButton variant="pill" />
      </div>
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
    const again = () => document.visibilityState === "visible" && onDone().catch(() => { });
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
      <div className="mx-auto max-w-md rounded-[22px] border border-border bg-surface p-6 text-center sm:p-8">
        <MailCheck className="mx-auto h-10 w-10" />
        <h1 className="mt-4 text-xl font-semibold">Confirm your email</h1>
        <p className="mt-2 text-sm text-muted">
          We sent a link to <b className="text-foreground"><Url text={user.email} /></b>. Open it to start using ApplyAlter. Can&apos;t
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
