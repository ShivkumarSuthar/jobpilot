"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AuthShell } from "@/components/AuthForm";
import { FormError } from "@/components/FormError";
import { ResultCard, SmallPage } from "@/components/ResultCard";
import { Button, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";

export default function EmailReplyPage() {
  return (
    <Suspense>
      <EmailReply />
    </Suspense>
  );
}

/* Where an answer clicked in an email lands ("I got a job", "It costs too much"...). The clicked one is already
   picked; nothing is saved until the person presses Send, because mail scanners open links too. */
function EmailReply() {
  const params = useSearchParams();
  const u = params.get("u") ?? "";
  const r = params.get("r") ?? "";
  const t = params.get("t") ?? "";
  const [reasons, setReasons] = useState<string[] | null>(null);
  const [choice, setChoice] = useState(Number(params.get("c") ?? 0) || 0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null); // the form stays, with what they typed

  useEffect(() => {
    api
      .emailReplyOptions(u, r, t)
      .then((x) => setReasons(x.reasons))
      .catch((e) => setError(e instanceof Error ? e.message : "This link is not valid."));
  }, [u, r, t]);

  async function send() {
    setBusy(true);
    setSendError(null);
    try {
      await api.emailReply(u, r, t, choice, note);
      setDone(true);
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const home = (variant: "primary" | "secondary") => (
    <Link href="/" className={buttonClass(variant, "lg", "w-full")}>
      Open ApplyAlter
    </Link>
  );
  if (error)
    return (
      <SmallPage>
        <ResultCard tone="stopped" title="This link didn't work" action={home("primary")}>
          {error}
        </ResultCard>
      </SmallPage>
    );
  if (done)
    return (
      <SmallPage>
        <ResultCard tone="done" title="Thank you for telling us" action={home("secondary")}>
          We read every answer. You can come back to ApplyAlter any time.
        </ResultCard>
      </SmallPage>
    );
  if (!reasons)
    return (
      <SmallPage>
        <ResultCard icon={Loader2} title="Opening your answer" className="[&_svg]:animate-spin">
          This takes a second.
        </ResultCard>
      </SmallPage>
    );
  return (
    <AuthShell title="What was the reason?">
      <div className="space-y-2" role="radiogroup" aria-label="Reason">
        {reasons.map((text, i) => (
          <label
            key={text}
            className={`flex cursor-pointer items-center gap-3 rounded-[12px] border p-3.5 text-[15px] ${
              i === choice ? "border-accent font-semibold" : "border-border"
            }`}
          >
            <input type="radio" name="reason" className="h-4 w-4 accent-[var(--accent)]" checked={i === choice} onChange={() => setChoice(i)} />
            {text}
          </label>
        ))}
      </div>
      <label className="mt-5 block text-[14px] font-semibold">
        Anything else? <span className="font-normal text-muted">(optional)</span>
        <textarea
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          className="focus-ring mt-1.5 h-24 w-full rounded-[12px] border border-border bg-surface p-3 text-[15px] font-normal"
        />
      </label>
      <FormError message={sendError} className="mt-3" />
      <Button variant="primary" size="lg" className="mt-4 w-full" loading={busy} onClick={send}>
        Send my answer
      </Button>
    </AuthShell>
  );
}
