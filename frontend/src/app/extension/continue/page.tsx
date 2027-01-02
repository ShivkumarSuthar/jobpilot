"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ResultCard, SmallPage } from "@/components/ResultCard";
import { Button } from "@/components/ui";
import { VerifyModal } from "@/components/VerifyModal";
import { api, openVerifyModal } from "@/lib/api";
import { FIRST_SEARCH_KEY } from "@/components/onboarding/OnboardingFlow";
import { EXT_DONE, markFromExtension } from "@/lib/fromExtension";
import type { User } from "@/lib/types";

/* The one address the extension's "Continue on ApplyAlter" opens, for a new account, an old one and a half-finished
   setup alike. Logged out = the middleware asks for the login first and comes back here. Something missing = setup, or
   the code; nothing missing = /extension/signed-in, where the extension closes this tab. */
export default function ExtensionContinuePage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [failed, setFailed] = useState(false);

  const look = useCallback(async () => {
    setFailed(false);
    try {
      const me = await api.me();
      const s = me.setup;
      if (me.role !== "admin" && s && s.details !== undefined && !(s.resume && s.target_role && s.details)) {
        markFromExtension(true);
        return router.replace("/onboarding");
      }
      if (me.role !== "admin" && me.next_step) return setUser(me);
      try {
        // Setup was finished before the code: its first search still has to start (as on the dashboard).
        if (sessionStorage.getItem(FIRST_SEARCH_KEY)) {
          sessionStorage.removeItem(FIRST_SEARCH_KEY);
          await api.startRun(false, true).catch(() => {});
        }
      } catch {
        /* storage blocked: "Find jobs now" is there */
      }
      markFromExtension(false);
      router.replace(EXT_DONE);
    } catch {
      setFailed(true); // logged out: request() already sends them to the login
    }
  }, [router]);

  useEffect(() => {
    void look();
  }, [look]);

  const code = useCallback(() => user && openVerifyModal({ step: user.next_step ?? undefined }), [user]);
  useEffect(() => {
    if (!user) return;
    const t = setTimeout(code, 0); // the popup listens once it is drawn
    return () => clearTimeout(t);
  }, [user, code]);

  if (user)
    return (
      <SmallPage>
        <ResultCard
          tone="plain"
          title={user.next_step === "verify_phone" ? "Confirm your mobile number" : "Confirm your email"}
          action={
            <Button variant="primary" size="lg" className="w-full" onClick={code}>
              Enter the code
            </Button>
          }
        >
          One code, then you are back on your job.
        </ResultCard>
        <VerifyModal user={user} onVerified={look} />
      </SmallPage>
    );
  return (
    <SmallPage>
      <ResultCard
        tone="plain"
        title={failed ? "We couldn't check your account" : "One moment"}
        action={
          failed ? (
            <Button variant="primary" size="lg" className="w-full" onClick={() => void look()}>
              Try again
            </Button>
          ) : undefined
        }
      >
        {failed ? "Check your internet and try again." : "Taking you back to your job."}
      </ResultCard>
    </SmallPage>
  );
}
