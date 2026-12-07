"use client";

import { Copy, Hammer, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import type { ProofPost } from "@/lib/types";

/** Get found: a "proof" post about one real result from the resume (problem -> what I built -> result ->
 *  open to roles), plus a short DM to a hiring manager. Engineering managers read work, not "open to work". */
export function ProofPostCard() {
  const [options, setOptions] = useState<string[] | null>(null);
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<ProofPost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .proofOptions()
      .then((r) => {
        setOptions(r.achievements);
        setPicked(r.achievements[0] ?? "");
      })
      .catch(() => setOptions([]));
  }, []);

  async function write() {
    if (!picked) return;
    const ok = await confirmCoinAction({ kinds: ["social_post"], action: "proof post + hiring manager message" });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      setOut(await api.writeProofPost(picked, note));
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status !== 402) setError(e instanceof Error ? e.message : "Couldn't write the post");
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
    } catch {
      toast("Couldn't copy. Select the text and press Ctrl+C.", "error");
    }
  }

  if (options === null) return null;
  return (
    <Card>
      <SectionTitle icon={<Hammer className="h-4 w-4" />}>Proof post: show your work</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Hiring managers skip &quot;looking for a job&quot; posts and read real work. Pick one result from your resume: we
        write it as problem, what you built, the result, and that you&apos;re open to roles. Plus a short message for a
        hiring manager.
      </p>
      {options.length === 0 ? (
        <p className="text-sm text-muted">
          Your resume has no bullet with a measurable result (a %, users, time saved). Add one to your resume, then
          come back.
        </p>
      ) : (
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium">Which result?</legend>
            {options.map((a) => (
              <label
                key={a}
                className={`flex cursor-pointer gap-2.5 rounded-xl border p-3 text-sm ${
                  picked === a ? "border-[var(--green)] bg-[var(--mint)]" : "border-border"
                }`}
              >
                <input
                  type="radio"
                  name="proof"
                  checked={picked === a}
                  onChange={() => (setPicked(a), setOut(null))}
                  className="mt-0.5 accent-[var(--deep)]"
                />
                <span>{a}</span>
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">
              Anything to add? <span className="font-normal text-muted">optional</span>
            </span>
            <input
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. the hardest part was the payment retries"
              className="focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" loading={busy} onClick={write}>
              {!busy && <Sparkles className="h-4 w-4" />} {out ? "Write it again" : "Write proof post"}
            </Button>
            <span className="text-xs text-muted">Uses AI (sparks). Lines your resume doesn&apos;t back up are removed.</span>
          </div>
          <ErrorBox message={error} onDismiss={() => setError(null)} />
          {out && (
            <div className="space-y-3">
              {[
                ["LinkedIn post", out.post],
                ["Message to a hiring manager", out.dm],
              ].map(([title, text]) =>
                text ? (
                  <div key={title} className="rounded-xl border border-border p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{title}</span>
                      <Button size="sm" onClick={() => copy(text, title)}>
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </Button>
                    </div>
                    <p className="text-sm whitespace-pre-wrap">{text}</p>
                  </div>
                ) : null,
              )}
              {out.removed.length > 0 && (
                <p className="text-xs text-muted">
                  Removed {out.removed.length} line{out.removed.length === 1 ? "" : "s"} your resume doesn&apos;t back up.
                </p>
              )}
              {out.tips.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
                  {out.tips.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
