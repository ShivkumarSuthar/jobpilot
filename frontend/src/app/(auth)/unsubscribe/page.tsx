"use client";

import { Url } from "@/components/Url";
import { Loader2, MailX } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ResultCard, SmallPage } from "@/components/ResultCard";
import { Button, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN } from "@/lib/siteMode";

export default function UnsubscribePage() {
  return (
    <Suspense>
      <SmallPage>
        <Unsubscribe />
      </SmallPage>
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
      setState({ kind: "error", text: "Part of the link is missing. Open it again from the email." });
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

  const settings = (variant: "primary" | "secondary") => (
    <Link href={EXTENSION_ONLY ? HOME_AFTER_LOGIN : "/settings"} className={buttonClass(variant, "lg", "w-full")}>
      {EXTENSION_ONLY ? "Open my account" : "Open my settings"}
    </Link>
  );
  if (state.kind === "loading")
    return (
      <ResultCard icon={Loader2} title="Checking your link" className="[&_svg]:animate-spin">
        This takes a second.
      </ResultCard>
    );
  if (state.kind === "ask")
    return (
      <ResultCard
        icon={MailX}
        title="Stop these emails?"
        action={
          <Button variant="primary" size="lg" className="w-full" onClick={confirm} loading={busy}>
            Unsubscribe
          </Button>
        }
        more="Account emails, like a password reset, still arrive."
      >
        <b className="text-foreground"><Url text={state.email} /></b> won&apos;t get {what} any more.
      </ResultCard>
    );
  if (state.kind === "done")
    return (
      <ResultCard tone="done" title="You're unsubscribed" action={settings("secondary")}>
        <b className="text-foreground"><Url text={state.email} /></b> won&apos;t get {what} any more. You can turn them
        back on any time in {EXTENSION_ONLY ? "the Chrome extension (Daily jobs)" : "Settings, under Daily search"}.
      </ResultCard>
    );
  return (
    <ResultCard tone="stopped" title="This link didn't work" action={settings("primary")} more="You can also stop the emails there.">
      {state.text}
    </ResultCard>
  );
}
