"use client";

import { Url } from "@/components/Url";
import { MailCheck, Smartphone } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { sendAiTouch, sendFirstTouch } from "@/lib/analytics";
import { api, rememberedMe, SWITCHED_KEY } from "@/lib/api";
import { sendReferral } from "@/lib/referral";
import { applyPalette } from "@/lib/palette";
import { EXTENSION_ONLY, isWebAppPath } from "@/lib/siteMode";
import type { User } from "@/lib/types";
import { primeUserCache, resetUserCache } from "./Nav";
import { deadlineLabel, PhoneVerifyForm } from "./PhoneVerify";
import { AppShellSkeleton } from "./PageSkeletons";
import { ThemeToggleButton } from "./ThemeControl";
import { swalConfirm, useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

/* Before the app opens, a new user verifies their mobile number by SMS code (or, where SMS codes aren't set up,
   confirms their email); then they get their welcome coins. The backend enforces the same step (account.gate):
   until it's done, other API calls answer 403. People who joined before phone checks are asked too, but may skip
   (once per browser session) until the deadline (user.phone_prompt).
   After a refresh the app opens at once from the user kept from the last /me answer (rememberMe) and swaps in
   the fresh answer when it comes, instead of holding every page behind a skeleton until /me returns. */
const PHONE_SKIP_KEY = "aa_phone_skip";
export function AccessGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  // Admin mode: the admin's home is the Admin panel (and their Account). The user app opens with "Open user app".
  const adminMode = !!user && user.role === "admin" && !user.act_as_user;
  const userPage = !pathname.startsWith("/admin") && !pathname.startsWith("/account");
  const webBlocked = EXTENSION_ONLY && !!user && !adminMode && isWebAppPath(pathname);
  useEffect(() => {
    if (adminMode && userPage) router.replace("/admin");
    else if (webBlocked) router.replace("/account");
  }, [adminMode, userPage, webBlocked, router]);

  const toast = useToast();
  const load = useCallback(async () => {
    const u = await api.me();
    primeUserCache(u, true);
    applyPalette(u.brand_palette);  // the admin's latest theme, even if this page's HTML was cached
    setUser(u);
    void sendAiTouch(api.aiTouch, true);  // a new account that came from an AI answer
    void sendFirstTouch(api.firstTouch, true);  // ...and how any new account found us
    void sendReferral(api.referralClaim);  // ...and whose invite link they came through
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
    const kept = rememberedMe<User>();
    if (kept) {
      primeUserCache(kept);
      setUser(kept);
    }
    load().catch(() => { }); // 401 redirects to login inside api
  }, [load]);

  if (!user) return <AppShellSkeleton pathname={pathname} />;
  if (user.next_step === "verify_phone") return <PhoneStep channel={user.phone_otp_channel} onDone={load} />;
  if (user.next_step === "verify_email") return <VerifyStep user={user} onDone={load} />;
  if (user.phone_prompt && !phoneSkipped() && !(adminMode && userPage))
    return <PhoneStep channel={user.phone_otp_channel} onDone={load} deadline={user.phone_prompt.deadline} />;
  if (adminMode && userPage) return <AppShellSkeleton pathname={pathname} />;
  if (webBlocked) return <AppShellSkeleton pathname={pathname} />;
  return <>{children}</>;
}

function phoneSkipped(): boolean {
  try {
    return sessionStorage.getItem(PHONE_SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

/* The mobile number step. With `deadline` (joined before phone checks) it can be skipped for now. */
function PhoneStep({
  onDone,
  deadline,
  channel = "sms",
}: {
  onDone: () => Promise<void>;
  deadline?: string | null;
  channel?: "sms" | "whatsapp";
}) {
  const skippable = deadline !== undefined;
  const by = deadlineLabel(deadline);
  const toast = useToast();
  function skip() {
    try {
      sessionStorage.setItem(PHONE_SKIP_KEY, "1");
    } catch {
      /* no storage: asked again next time */
    }
    void onDone();
  }
  return (
    <Shell>
      <div className="mx-auto max-w-md rounded-[22px] border border-border bg-surface p-6 text-center sm:p-8">
        <Smartphone className="mx-auto h-10 w-10" />
        <h1 className="mt-4 text-xl font-semibold">Verify your mobile number</h1>
        <p className="mt-2 text-sm text-muted">
          We&apos;ll send a 6-digit code {channel === "whatsapp" ? "on WhatsApp" : "by SMS"}. It keeps ApplyAlter free of
          fake accounts. We never share your number.
        </p>
        {skippable && (
          <p className="mt-3 rounded-[12px] bg-warning-soft px-3 py-2 text-sm text-foreground">
            {by ? (
              <>
                Please verify by <b>{by}</b>. After that, ApplyAlter will ask for it before opening.
              </>
            ) : (
              <>New: we now verify each account&apos;s mobile number. It takes under a minute.</>
            )}
          </p>
        )}
        <div className="mt-6">
          <PhoneVerifyForm
            channel={channel}
            onVerified={async () => {
              toast("Mobile number verified.");
              await onDone();
            }}
          />
        </div>
        {skippable && (
          <Button variant="ghost" className="mt-2 w-full" onClick={skip}>
            Skip for now
          </Button>
        )}
      </div>
    </Shell>
  );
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
