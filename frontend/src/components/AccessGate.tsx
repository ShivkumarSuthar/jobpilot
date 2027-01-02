"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { sendAiTouch, sendFirstTouch } from "@/lib/analytics";
import { api, ApiError, MSG, openVerifyModal, rememberedMe, SWITCHED_KEY } from "@/lib/api";
import { sendReferral } from "@/lib/referral";
import { applyPalette } from "@/lib/palette";
import { clearPreviewChoice, readPreviewChoice, setSeedingPromise } from "@/lib/signupPreview";
import { EXTENSION_ONLY, isWebAppPath } from "@/lib/siteMode";
import type { User } from "@/lib/types";
import { primeUserCache } from "./Nav";
import { AppShellSkeleton } from "./PageSkeletons";
import { useToast } from "./Toast";
import { ResultCard, SmallPage } from "./ResultCard";
import { Button } from "./ui";
import { VerifyModal } from "./VerifyModal";

/* Soft entry gate (Value First, Gate at AI Action):
   New users land straight inside the working dashboard so they can browse, save, skip, and preview real jobs
   immediately (zero OTP wall on entry!). Phone OTP / email confirmation is enforced server-side ONLY on
   welcome Sparks, daily Sparks, daily emails, and AI actions — opening VerifyModal right at that moment. */
const PHONE_SKIP_KEY = "aa_phone_skip"; // legacy accounts: asked once per browser session
export function AccessGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  // /me failed for a reason other than "not logged in" (a 502 right after sign-up...) and no kept user to show:
  // the calm message + "Try again" instead of a skeleton that never ends.
  const [failed, setFailed] = useState(false);
  const [fresh, setFresh] = useState(false); // user came from /me just now, not from sessionStorage (may be older than the setup)
  const pathname = usePathname();
  const router = useRouter();
  // Admin mode: the admin's home is the Admin panel (and their Account). The user app opens with "Open user app".
  const adminMode = !!user && user.role === "admin" && !user.act_as_user;
  const userPage = !pathname.startsWith("/admin") && !pathname.startsWith("/account");
  const webBlocked = EXTENSION_ONLY && !!user && !adminMode && isWebAppPath(pathname);
  // Setup isn't finished (resume, role, or the details every company form asks for): no way around /onboarding
  // (user, 2026-12-26: half-empty profiles send bad applications, which hurts our name). /account stays open.
  const s = user?.setup;
  const unfinished =
    fresh && !!user && user.role !== "admin" && userPage && pathname !== "/onboarding" &&
    !!s && s.details !== undefined && !(s.resume && s.target_role && s.details); // details unknown = older server
  useEffect(() => {
    if (adminMode && userPage) router.replace("/admin");
    else if (webBlocked) router.replace("/account");
    else if (unfinished) router.replace("/onboarding");
  }, [adminMode, userPage, webBlocked, unfinished, router]);

  const toast = useToast();
  const load = useCallback(async () => {
    const u = await api.me();
    primeUserCache(u, true);
    applyPalette(u.brand_palette);  // the admin's latest theme, even if this page's HTML was cached
    setUser(u);
    setFresh(true);
    void sendAiTouch(api.aiTouch, true);  // a new account that came from an AI answer
    void sendFirstTouch(api.firstTouch, true);  // ...and how any new account found us
    void sendReferral(api.referralClaim);  // ...and whose invite link they came through
    // If the visitor picked a Role + City on /signup, seed matching real starter jobs once right away.
    const picked = readPreviewChoice();
    if (picked && u.role !== "admin") {
      clearPreviewChoice();
      const seedTask = api
        .seedJobsFromPreview(picked.role, picked.city, !!picked.choseRole, !!picked.choseCity)
        .catch(() => {})
        .finally(() => {
          window.dispatchEvent(new Event("applyalter:jobs-seeded"));
        });
      setSeedingPromise(seedTask);
    }
    // People who joined before phone checks (phone_legacy) may skip until the deadline: ask once per browser
    // session, in the same popup the AI actions use (closing it = later).
    if (u.phone_prompt && !u.next_step && u.role !== "admin" && window.location.pathname !== "/onboarding") {
      try {
        if (!sessionStorage.getItem(PHONE_SKIP_KEY)) {
          sessionStorage.setItem(PHONE_SKIP_KEY, "1");
          setTimeout(() => {
            if (window.location.pathname === "/onboarding") return;
            openVerifyModal({ step: "verify_phone", legacyDeadline: u.phone_prompt?.deadline ?? null });
          }, 1500);
        }
      } catch {
        /* no storage: don't ask on every load */
      }
    }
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
    load().catch((e) => {
      if (!(e instanceof ApiError && e.status === 401)) setFailed(true); // 401 redirects to login inside api
    });
  }, [load]);

  const retry = useCallback(async () => {
    try {
      await load();
      setFailed(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
    }
  }, [load]);

  if (!user && failed)
    return (
      <SmallPage>
        <ResultCard
          tone="stopped"
          title="ApplyAlter didn't open"
          action={
            <Button variant="primary" size="lg" className="w-full" onClick={retry}>
              Try again
            </Button>
          }
        >
          {MSG.busy}
        </ResultCard>
      </SmallPage>
    );
  if (!user) return <AppShellSkeleton pathname={pathname} />;
  if (adminMode && userPage) return <AppShellSkeleton pathname={pathname} />;
  if (unfinished) return <AppShellSkeleton pathname="/onboarding" />; // what opens next, not the page they came from
  if (webBlocked) return <AppShellSkeleton pathname={pathname} />;
  return (
    <>
      {children}
      <VerifyModal user={user} onVerified={load} />
    </>
  );
}
