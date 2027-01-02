"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { LinkedText } from "@/components/Url";
import { MessageSquareHeart, Star, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { MyFeedback } from "@/lib/types";
import { Accordion } from "./Accordion";
import { FEEDBACK_OPEN_EVENT } from "./FeedbackPrompt";
import { swalConfirm, useToast } from "./Toast";
import { Button } from "./ui";

const STATUS: Record<MyFeedback["status"], string> = {
  new: "Waiting for a check",
  approved: "Shown on the site",
  hidden: "Not shown on the site",
};

/* Account: give feedback any time, see what you sent, and take it back (it leaves the site and our records). */
export function MyFeedbackCard() {
  const [items, setItems] = useState<MyFeedback[] | null>(null);
  const toast = useToast();
  const load = () => api.myFeedback().then(setItems).catch(() => setItems([]));
  useEffect(() => {
    load();
  }, []);

  async function remove(f: MyFeedback) {
    const ok = await swalConfirm({
      title: "Delete this feedback?",
      text: f.status === "approved" ? "It comes off the site and out of our records." : "It's removed from our records.",
      confirmText: "Delete",
    });
    if (!ok) return;
    try {
      await api.deleteFeedback(f.id);
      setItems((xs) => (xs ?? []).filter((x) => x.id !== f.id));
      toast("Deleted");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't delete", "error");
    }
  }

  return (
    <Accordion id="feedback" icon={<MessageSquareHeart />} title="Your feedback" desc="Tell us what works and what doesn't">
      <div className="space-y-4">
        <Button variant="secondary" onClick={() => window.dispatchEvent(new Event(FEEDBACK_OPEN_EVENT))}>
          Give feedback
        </Button>
        {items && items.length > 0 && (
          <ul className="divide-y divide-border">
            {items.map((f) => (
              <li key={f.id} className="flex items-start gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-0.5" aria-label={`${f.rating} of 5 stars`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-3.5 w-3.5 ${n <= f.rating ? "fill-[var(--warning)] text-[var(--warning)]" : "text-muted"}`}
                        aria-hidden="true"
                      />
                    ))}
                    <span className="ml-2 text-xs text-muted">
                      {new Date(f.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                      {" · "}
                      {f.public_ok ? STATUS[f.status] : "Private"}
                    </span>
                  </p>
                  {f.body && <p className="mt-1 whitespace-pre-line"><LinkedText text={f.body} /></p>}
                </div>
                <AsyncButton swap
                  type="button"
                  onClick={() => remove(f)}
                  aria-label="Delete this feedback"
                  className="focus-ring rounded-[8px] p-1.5 text-muted hover:text-foreground"
                >
                  <Trash2 className="h-4 w-4" />
                </AsyncButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Accordion>
  );
}
