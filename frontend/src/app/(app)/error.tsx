"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ReportProblem } from "@/components/ReportProblem";
import { ResultCard } from "@/components/ResultCard";
import { buttonClass } from "@/components/ui";
import { reportError } from "@/lib/reportError";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN } from "@/lib/siteMode";

/* A page crashed: say so calmly, report it, and offer a way back. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportError(error), [error]);
  return (
    <div className="flex justify-center py-10 sm:py-16">
      <ResultCard
        tone="stopped"
        title="This page didn't open"
        action={
          <>
            <button onClick={reset} className={buttonClass("primary", "lg", "w-full")}>
              Try again
            </button>
            <Link href={HOME_AFTER_LOGIN} className={buttonClass("secondary", "lg", "w-full")}>
              {EXTENSION_ONLY ? "Go to my account" : "Go to my dashboard"}
            </Link>
          </>
        }
        more={<ReportProblem message={`Page crashed: ${error.message}`.slice(0, 500)} />}
      >
        The problem is on our side and has been reported. Your data is safe.
      </ResultCard>
    </div>
  );
}
