"use client";

import { useState } from "react";
import { Send } from "lucide-react";

/** Phones and tablets only: Chrome extensions don't install there, so instead of a dead "Add to Chrome" button the
    visitor sends the page to their own computer (the phone's share sheet, or a copied link where there is none). */
export function SendToComputer({ className = "" }: { className?: string }) {
  const [copied, setCopied] = useState(false);

  async function send() {
    const url = `${window.location.origin}/chrome-extension`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "ApplyAlter for Chrome", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // closed the share sheet
      window.prompt("Copy this link and open it on your computer", url);
    }
  }

  return (
    <button
      type="button"
      onClick={() => send()}
      className={`focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 text-[15px] font-semibold text-[var(--foreground)] transition hover:border-[var(--border-strong)] lg:hidden ${className}`}
    >
      <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span aria-live="polite">{copied ? "Link copied" : "Send the extension to my computer"}</span>
    </button>
  );
}
