"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getStoredConsent, setStoredConsent, type ConsentStatus } from "@/lib/analytics";

interface CookieConsentProps {
  required?: boolean;
}

export function CookieConsent({ required = false }: CookieConsentProps) {
  const [consent, setConsent] = useState<ConsentStatus>("granted");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setConsent(getStoredConsent());
  }, []);

  if (!mounted || !required || consent !== null) {
    return null;
  }

  const handleAccept = () => {
    setStoredConsent("granted");
    setConsent("granted");
  };

  const handleDecline = () => {
    setStoredConsent("denied");
    setConsent("denied");
  };

  return (
    <aside
      aria-label="Cookie and Privacy Consent"
      role="region"
      className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-2xl animate-in fade-in slide-in-from-bottom-4 duration-300 sm:bottom-6"
    >
      <div className="rounded-2xl border border-border bg-surface/95 p-4 shadow-2xl backdrop-blur-md sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 text-xs text-muted sm:text-sm">
            <p className="font-semibold text-foreground">Cookie &amp; Privacy Preferences</p>
            <p>
              We use essential cookies for security and session state, plus optional analytics (GA4, Clarity) to
              improve your experience. You can accept or decline optional tracking at any time.
              {" "}
              <Link href="/privacy" className="text-accent underline underline-offset-2 hover:opacity-80">
                Privacy Policy
              </Link>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 pt-1 sm:pt-0">
            <button
              type="button"
              onClick={handleDecline}
              className="focus-ring rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-surface-hover"
            >
              Decline Optional
            </button>
            <button
              type="button"
              onClick={handleAccept}
              className="focus-ring rounded-xl bg-accent px-4 py-1.5 text-xs font-semibold text-accent-contrast shadow-sm transition hover:opacity-95"
            >
              Accept All
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
