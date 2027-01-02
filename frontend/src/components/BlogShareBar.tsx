"use client";

import { Check, Link2, Share2 } from "lucide-react";
import { useState } from "react";
import { trackEvent } from "@/lib/analytics";

export function BlogShareBar({ title, url }: { title: string; url: string }) {
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      trackEvent("share_blog_copy", { title });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore clipboard error */
    }
  }

  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="inline-flex items-center gap-1.5 font-medium text-muted">
        <Share2 className="h-3.5 w-3.5" aria-hidden /> Share:
      </span>
      <a
        href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackEvent("share_blog_linkedin", { title })}
        className="rounded-[8px] border border-border bg-surface px-2.5 py-1 font-medium transition hover:bg-surface-2"
      >
        LinkedIn
      </a>
      <a
        href={`https://wa.me/?text=${encodedTitle}%20${encodedUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackEvent("share_blog_whatsapp", { title })}
        className="rounded-[8px] border border-border bg-surface px-2.5 py-1 font-medium transition hover:bg-surface-2"
      >
        WhatsApp
      </a>
      <a
        href={`https://x.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackEvent("share_blog_x", { title })}
        className="rounded-[8px] border border-border bg-surface px-2.5 py-1 font-medium transition hover:bg-surface-2"
      >
        X
      </a>
      <button
        type="button"
        onClick={copyLink}
        className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-border bg-surface px-2.5 py-1 font-medium transition hover:bg-surface-2"
      >
        {copied ? <Check className="h-3 w-3 text-success" /> : <Link2 className="h-3 w-3" />}
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
