"use client";

import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { ReportProblem } from "@/components/ReportProblem";
import { buttonClass } from "@/components/ui";
import { reportError } from "@/lib/reportError";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN } from "@/lib/siteMode";

/* A page crashed: say so calmly, report it, and offer a way back. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportError(error), [error]);
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
      <p className="mt-2 text-sm text-muted">
        It has been reported automatically. Your data is safe. Try again, or go back to {EXTENSION_ONLY ? "your account" : "the dashboard"}.
      </p>
      <div className="mt-6 flex justify-center gap-2">
        <button onClick={reset} className={buttonClass("primary")}>
          <RotateCcw className="h-4 w-4" /> Try again
        </button>
        <Link href={HOME_AFTER_LOGIN} className={buttonClass("secondary")}>
          {EXTENSION_ONLY ? "Account" : "Dashboard"}
        </Link>
      </div>
      <div className="mt-6">
        <ReportProblem message={`Page crashed: ${error.message}`.slice(0, 500)} />
      </div>
    </div>
  );
}
