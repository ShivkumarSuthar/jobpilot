"use client";

import { ShieldCheck } from "lucide-react";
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
      className="cookie-consent fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-3xl animate-in fade-in slide-in-from-bottom-5 duration-300 sm:bottom-6"
    >
      <div className="rounded-[20px] border border-border/90 bg-surface/98 p-5 shadow-2xl backdrop-blur-xl ring-1 ring-black/5 dark:ring-white/10 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-surface-2 text-foreground">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Your Privacy &amp; Cookie Preferences
              </p>
              <p className="text-xs leading-relaxed text-muted sm:text-sm">
                We use cookies to maintain your session and improve site performance. Optional analytics (GA4 &amp; Clarity) are only loaded with your permission.{" "}
                <Link
                  href="/privacy"
                  className="font-medium text-foreground underline underline-offset-4 transition hover:text-muted"
                >
                  Privacy Policy
                </Link>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 pt-2 sm:pt-0">
            <button
              type="button"
              onClick={handleDecline}
              className="focus-ring flex h-10 cursor-pointer items-center justify-center rounded-[12px] border border-border bg-surface px-4 text-xs font-semibold text-foreground transition-all duration-150 hover:bg-surface-2 active:scale-95 sm:text-sm"
            >
              Decline Optional
            </button>
            <button
              type="button"
              onClick={handleAccept}
              className="focus-ring flex h-10 cursor-pointer items-center justify-center rounded-[12px] bg-foreground px-5 text-xs font-bold text-background shadow-lg transition-all duration-150 hover:opacity-90 active:scale-95 sm:text-sm"
            >
              Accept All
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
