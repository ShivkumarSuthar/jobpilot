"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ResultCard, SmallPage } from "@/components/ResultCard";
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
    <SmallPage>
      <ResultCard
        tone="stopped"
        title="This page didn't open"
        action={
          <>
            <button onClick={reset} className={buttonClass("primary", "lg", "w-full")}>
              Try again
            </button>
            <Link href="/" className={buttonClass("secondary", "lg", "w-full")}>
              Go to the home page
            </Link>
          </>
        }
      >
        The problem is on our side and has been reported.
      </ResultCard>
    </SmallPage>
  );
}
