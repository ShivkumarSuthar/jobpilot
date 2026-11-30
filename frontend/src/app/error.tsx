"use client";

import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { reportError } from "@/lib/reportError";

/* A public page (home, pricing, legal pages, sign-up) crashed: keep the site's look, report it, offer a way on.
   Without this, any error there fell through to the bare last-resort screen (global-error.tsx). */
export default function SiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => reportError(error), [error]);
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-16">
        <div className="mx-auto max-w-md text-center">
          <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
          <p className="mt-2 text-sm text-muted">
            It has been reported automatically. Try again, or continue to the app.
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <button onClick={reset} className={buttonClass("primary")}>
              <RotateCcw className="h-4 w-4" /> Try again
            </button>
            <Link href="/login" className={buttonClass("secondary")}>
              Log in
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
