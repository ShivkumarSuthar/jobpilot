"use client";

import { Url } from "@/components/Url";
import { CheckCircle2, Loader2, MailX, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AuthShell } from "@/components/AuthForm";
import { Button, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN } from "@/lib/siteMode";

export default function UnsubscribePage() {
  return (
    <Suspense>
      <Unsubscribe />
    </Suspense>
  );
}

type State =
  | { kind: "loading" }
  | { kind: "ask"; email: string }
  | { kind: "done"; email: string }
  | { kind: "error"; text: string };

/* The link in job emails and announcements. Opening it changes nothing (mail scanners open links too): the
   person presses the button. Mail apps' own "Unsubscribe" button posts to the API directly (one click). */
function Unsubscribe() {
  const params = useSearchParams();
  const u = params.get("u") ?? "";
  const t = params.get("t") ?? "";
  const k = params.get("k") ?? ""; // "tips" = from a reminder: stops only those
  const what = k === "tips" ? "reminders and tips" : "daily job emails, announcements and reminders";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!u || !t) {
      setState({ kind: "error", text: "This link is incomplete. Open the full link from the email." });
      return;
    }
    api
      .unsubscribeCheck(u, t, k)
      .then((r) => setState(r.subscribed ? { kind: "ask", email: r.email } : { kind: "done", email: r.email }))
      .catch((e) => setState({ kind: "error", text: e instanceof Error ? e.message : "This link is not valid." }));
  }, [u, t, k]);

  async function confirm() {
    setBusy(true);
    try {
      const r = await api.unsubscribe(u, t, k);
      setState({ kind: "done", email: r.email });
    } catch (e) {
      setState({ kind: "error", text: e instanceof Error ? e.message : "Couldn't unsubscribe. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Email preferences">
      <div className="flex items-start gap-3 rounded-xl border border-border p-4 text-sm">
        {state.kind === "loading" && <Loader2 className="h-5 w-5 shrink-0 animate-spin text-accent" />}
        {state.kind === "ask" && <MailX className="h-5 w-5 shrink-0 text-muted" />}
        {state.kind === "done" && <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />}
        {state.kind === "error" && <XCircle className="h-5 w-5 shrink-0 text-danger" />}
        <span>
          {state.kind === "loading" && "Checking your link..."}
          {state.kind === "ask" && (
            <>
              Stop {what} to <b><Url text={state.email} /></b>? Account emails (password resets, email
              confirmation) still arrive.
            </>
          )}
          {state.kind === "done" && (
            <>
              <b><Url text={state.email} /></b> won&apos;t get {what} any more. Turn them back on any time in{" "}
              {EXTENSION_ONLY ? "the Chrome extension (Daily jobs)" : "Settings → Daily search"}.
            </>
          )}
          {state.kind === "error" && state.text}
        </span>
      </div>
      {state.kind === "ask" && (
        <Button variant="primary" size="lg" className="mt-6 w-full" onClick={confirm} loading={busy}>
          Unsubscribe
        </Button>
      )}
      {(state.kind === "done" || state.kind === "error") && (
        <Link href={EXTENSION_ONLY ? HOME_AFTER_LOGIN : "/settings"} className={buttonClass("secondary", "lg", "mt-6 w-full")}>
          {EXTENSION_ONLY ? "Open Account" : "Open Settings"}
        </Link>
      )}
    </AuthShell>
  );
}
