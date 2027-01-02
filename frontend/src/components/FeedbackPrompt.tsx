"use client";

import { Star, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, FEEDBACK_EVENT } from "@/lib/api";
import { CHROME_STORE_URL } from "@/lib/site";
import type { FeedbackPrompt as Prompt, FeedbackReason } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { useToast } from "./Toast";
import { Button } from "./ui";

/** Open the card from anywhere (e.g. "Give feedback" on the Account page). */
export const FEEDBACK_OPEN_EVENT = "applyalter:feedback-open";

const HEADLINE: Record<FeedbackReason, string> = {
  offer: "Congratulations on the offer!",
  interview: "An interview call. Nice work!",
  tailored: "You've tailored 3 resumes so far.",
  manual: "Tell us what you think",
};

/* Asks how ApplyAlter is working, at a good moment (the backend decides when: agent/feedback.py). A corner card,
   never a popup that blocks the page. Every answer is kept, good or bad; it shows on the site only if the user
   ticks the box and an admin approves it, in their own words. */
export function FeedbackPrompt() {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [reason, setReason] = useState<FeedbackReason>("manual");
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [body, setBody] = useState("");
  const [publicOk, setPublicOk] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [sent, setSent] = useState<number | null>(null); // the rating that was sent
  // A quiet note after sending (not an error: failures are a popup).
  const [note, setNote] = useState<string | null>(null);
  const toast = useToast();

  const check = useCallback(() => {
    api
      .feedbackPrompt()
      .then((p) => {
        if (!p.ask || !p.reason) return;
        setPrompt(p);
        setReason(p.reason);
        setName((n) => n || p.name);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Never interrupt dashboard load after 2.5s; ask only after a real milestone event (tailor/interview/offer) or manual open.
    const later = () => setTimeout(check, 1500);
    const open = () =>
      api
        .feedbackPrompt()
        .then((p) => {
          setPrompt({ ...p, ask: true });
          setReason("manual");
          setName((n) => n || p.name);
        })
        .catch(() => setPrompt({ ask: true, reason: "manual", name: "" }));
    window.addEventListener(FEEDBACK_EVENT, later);
    window.addEventListener(FEEDBACK_OPEN_EVENT, open);
    return () => {
      window.removeEventListener(FEEDBACK_EVENT, later);
      window.removeEventListener(FEEDBACK_OPEN_EVENT, open);
    };
  }, [check]);

  if (!prompt) return null;

  const close = () => {
    setPrompt(null);
    setRating(0);
    setBody("");
    setPublicOk(false);
    setSent(null);
    setNote(null);
  };

  async function notNow() {
    if (sent === null && reason !== "manual") await api.dismissFeedback(reason).catch(() => null);
    close();
  }

  async function send() {
    setNote(null);
    try {
      const r = await api.sendFeedback({ rating, body, public_ok: publicOk, display_name: name, role_label: role, reason });
      setSent(rating);
      if (publicOk && !r.public_ok) setNote("Nothing to show on the site without a few words, so it stays private.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't send. Please try again.", "error");
    }
  }

  return (
    <aside
      aria-label="Feedback"
      className="card fixed bottom-4 right-4 z-40 w-[min(380px,calc(100vw-2rem))] space-y-3 p-4 shadow-xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">{sent === null ? HEADLINE[reason] : "Thank you!"}</p>
          {sent === null && <p className="text-xs text-muted">How is ApplyAlter working for you?</p>}
        </div>
        <button type="button" onClick={notNow} aria-label="Close" className="focus-ring rounded-[8px] p-1 text-muted hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>

      {sent === null ? (
        <>
          <div className="flex gap-1" role="radiogroup" aria-label="Your rating" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                onClick={() => setRating(n)}
                onMouseEnter={() => setHover(n)}
                className="focus-ring flex h-11 w-11 items-center justify-center rounded-[8px] hover:bg-surface-2"
              >
                <Star className={`h-6 w-6 ${(hover || rating) >= n ? "fill-[var(--warning)] text-[var(--warning)]" : "text-muted"}`} />
              </button>
            ))}
          </div>
          {rating > 0 && (
            <>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value.slice(0, 1000))}
                rows={3}
                className={inputCls}
                placeholder={rating >= 4 ? "What helped you most?" : "What should we fix first?"}
                aria-label="Your feedback"
              />
              <label className="flex items-start gap-2 text-xs">
                <input type="checkbox" checked={publicOk} onChange={(e) => setPublicOk(e.target.checked)} className="mt-0.5" />
                <span>Show my words on applyalter.in to help other job seekers</span>
              </label>
              {publicOk && (
                <div className="grid grid-cols-2 gap-2">
                  <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} className={inputCls} placeholder="Name shown" aria-label="Name shown" />
                  <input value={role} onChange={(e) => setRole(e.target.value.slice(0, 80))} className={inputCls} placeholder="e.g. Fresher, Pune" aria-label="Role and city (optional)" />
                </div>
              )}
              {publicOk && (
                <p className="text-[11px] text-muted">
                  We show your words exactly as written, after a quick check. Delete it any time from your Account page.
                </p>
              )}
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={notNow}>
              Not now
            </Button>
            <Button size="sm" variant="primary" disabled={!rating} onClick={send}>
              Send
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">
            {sent >= 4
              ? "That means a lot. We read every one."
              : "Thanks for being honest. We read every one and work on what you tell us."}
          </p>
          {note && <p className="text-xs text-muted">{note}</p>}
          {sent >= 4 && CHROME_STORE_URL && (
            <p className="text-sm">
              Using our Chrome extension? A rating on the{" "}
              <a href={`${CHROME_STORE_URL}/reviews`} target="_blank" rel="noopener noreferrer" className="font-medium underline">
                Chrome Web Store
              </a>{" "}
              helps other job seekers find it.
            </p>
          )}
          <div className="flex justify-end">
            <Button size="sm" variant="secondary" onClick={close}>
              Done
            </Button>
          </div>
        </>
      )}
    </aside>
  );
}
