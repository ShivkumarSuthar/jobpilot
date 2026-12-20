"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { AuthShell } from "@/components/AuthForm";
import { buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN } from "@/lib/siteMode";

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<{ kind: "loading" | "ok" | "error"; text: string }>({ kind: "loading", text: "" });
  const done = useRef(false); // the token works once; don't send it twice in React dev mode

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (!token) {
      setState({ kind: "error", text: "This link is incomplete. Open the full link from the email." });
      return;
    }
    api
      .verifyEmail(token)
      .then((r) => setState({ kind: "ok", text: `${r.email} is confirmed.` }))
      .catch((e) => setState({ kind: "error", text: e instanceof Error ? e.message : "Verification failed" }));
  }, [token]);

  return (
    <AuthShell title="Confirm your email">
      <div className="flex items-start gap-3 rounded-xl border border-border p-4 text-sm">
        {state.kind === "loading" && <Loader2 className="h-5 w-5 shrink-0 animate-spin text-accent" />}
        {state.kind === "ok" && <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />}
        {state.kind === "error" && <XCircle className="h-5 w-5 shrink-0 text-danger" />}
        <span>{state.kind === "loading" ? "Checking your link..." : state.text}</span>
      </div>
      {state.kind !== "loading" && (
        <Link href={state.kind === "ok" ? HOME_AFTER_LOGIN : "/"} className={buttonClass("primary", "lg", "mt-6 w-full")}>
          {state.kind === "ok" ? (EXTENSION_ONLY ? "Continue to your account" : "Go to your dashboard") : "Open ApplyAlter"}
        </Link>
      )}
    </AuthShell>
  );
}
