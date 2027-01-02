"use client";

import { Copy, Gift, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Accordion } from "@/components/Accordion";
import { useToast } from "@/components/Toast";
import { Button, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { Referral } from "@/lib/types";

/* Invite a friend (backend agent/referral.py): the user's own link, a ready WhatsApp message, and how it's going.
   Both people get sparks once the friend verifies their account. Hidden when the admin turned invites off. */
export function InviteCard() {
  const [r, setR] = useState<Referral | null>(null);
  const [failed, setFailed] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api
      .referral()
      .then(setR)
      .catch(() => setFailed(true)); // not shown at all: an invite link is a nice-to-have on this page
  }, []);

  if (failed || (r && (!r.enabled || !r.link))) return null;
  if (!r) return <Skeleton className="h-20 !rounded-[16px]" />;

  const link = r.link!;
  const message =
    `I use ApplyAlter for my job search: it finds matching jobs every morning and helps tailor my resume for each ` +
    `one (AI-powered, but I stay in control). Sign up with my link and we both get ${r.coins} free sparks: ${link}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast("Invite link copied");
    } catch {
      toast("Couldn't copy here. Select the link and copy it.", "error");
    }
  }

  async function share() {
    // The phone's share sheet when there is one (WhatsApp, Telegram, LinkedIn...), else WhatsApp on the web.
    if (navigator.share) {
      try {
        await navigator.share({ title: "ApplyAlter", text: message });
        return;
      } catch {
        return; // closed by the user
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  }

  const joined = r.joined ?? 0;
  const verified = r.verified ?? 0;
  return (
    <Accordion
      id="invite"
      defaultOpen
      icon={<Gift />}
      title="Invite friends, get sparks"
      desc={`You and each friend get ${r.coins} sparks when they join and verify their account`}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            readOnly
            value={link}
            aria-label="Your invite link"
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
          />
          <Button onClick={copy}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy link
          </Button>
          <Button variant="primary" onClick={share}>
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Share
          </Button>
        </div>
        <p className="text-xs text-[var(--grey)]">
          {joined === 0
            ? "No friends have joined with your link yet."
            : `${joined} joined · ${verified} verified · ${r.earned ?? 0} sparks earned`}
          {r.max_month > 0 ? ` Up to ${r.max_month} invite bonuses a month.` : ""} Sparks from invites are free sparks
          and expire like your sign-up sparks.
        </p>
      </div>
    </Accordion>
  );
}
