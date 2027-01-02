"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ResultCard, SmallPage } from "@/components/ResultCard";
import { Url } from "@/components/Url";
import { buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN } from "@/lib/siteMode";

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <SmallPage>
        <Verify />
      </SmallPage>
    </Suspense>
  );
}

const HOME = EXTENSION_ONLY ? "Go to my account" : "Go to my dashboard";

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<{ kind: "loading" | "ok" | "error"; text: string }>({ kind: "loading", text: "" });
  const done = useRef(false); // the token works once; don't send it twice in React dev mode

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (!token) {
      setState({ kind: "error", text: "Part of the link is missing. Open it again from the email." });
      return;
    }
    api
      .verifyEmail(token)
      .then((r) => setState({ kind: "ok", text: r.email }))
      .catch((e) => setState({ kind: "error", text: e instanceof Error ? e.message : "We couldn't check this link." }));
  }, [token]);

  if (state.kind === "loading")
    return (
      <ResultCard icon={Loader2} title="Checking your link" className="[&_svg]:animate-spin">
        This takes a second.
      </ResultCard>
    );
  const go = (
    <Link href={HOME_AFTER_LOGIN} className={buttonClass("primary", "lg", "w-full")}>
      {HOME}
    </Link>
  );
  if (state.kind === "ok")
    return (
      <ResultCard tone="done" title="Your email is confirmed" action={go}>
        <b className="text-foreground"><Url text={state.text} /></b> is ready to use.
      </ResultCard>
    );
  return (
    <ResultCard
      tone="stopped"
      title="This link didn't work"
      action={go}
      more={EXTENSION_ONLY ? undefined : "Press Verify there and we'll email you a new code."}
    >
      {state.text}
    </ResultCard>
  );
}
