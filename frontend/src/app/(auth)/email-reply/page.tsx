"use client";

import { Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AuthShell } from "@/components/AuthForm";
import { Button } from "@/components/ui";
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

  useEffect(() => {
    api
      .emailReplyOptions(u, r, t)
      .then((x) => setReasons(x.reasons))
      .catch((e) => setError(e instanceof Error ? e.message : "This link is not valid."));
  }, [u, r, t]);

  async function send() {
    setBusy(true);
    try {
      await api.emailReply(u, r, t, choice, note);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <AuthShell title="Your answer"><p className="text-[15px]">{error}</p></AuthShell>;
  if (done)
    return (
      <AuthShell title="Thank you">
        <p className="text-[15px]">We read every answer. You can come back to ApplyAlter any time.</p>
      </AuthShell>
    );
  if (!reasons) return <AuthShell title="Your answer"><Loader2 className="h-5 w-5 animate-spin text-accent" /></AuthShell>;
  return (
    <AuthShell title="What was the reason?">
      <div className="space-y-2" role="radiogroup" aria-label="Reason">
        {reasons.map((text, i) => (
          <label
            key={text}
            className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 text-[15px] ${
              i === choice ? "border-accent font-semibold" : "border-border"
            }`}
          >
            <input type="radio" name="reason" checked={i === choice} onChange={() => setChoice(i)} />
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
          className="focus-ring mt-1.5 h-24 w-full rounded-xl border border-border bg-surface p-3 text-[15px] font-normal"
        />
      </label>
      <Button variant="primary" size="lg" className="mt-4 w-full" loading={busy} onClick={send}>
        Send
      </Button>
    </AuthShell>
  );
}
