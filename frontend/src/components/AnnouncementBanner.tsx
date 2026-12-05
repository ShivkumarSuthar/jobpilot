"use client";

import { Megaphone, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Announcement } from "@/lib/types";

/* The admin's message (Admin -> Announce), at the top of every app page until it expires or the user closes it. */
export function AnnouncementBanner() {
  const [a, setA] = useState<Announcement | null>(null);
  useEffect(() => {
    api
      .announcement()
      .then((r) => {
        const x = r.announcement;
        let seen = "";
        try {
          seen = localStorage.getItem("jp-announcement-closed") ?? "";
        } catch {
          /* storage blocked */
        }
        if (x && seen !== (x.created_at ?? x.text)) setA(x);
      })
      .catch(() => {});
  }, []);
  if (!a) return null;
  function close() {
    try {
      localStorage.setItem("jp-announcement-closed", a!.created_at ?? a!.text);
    } catch {
      /* storage blocked */
    }
    setA(null);
  }
  const external = a.link.startsWith("http");
  return (
    <div className="mb-5 flex items-start gap-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]" role="status">
      <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1">
        {a.text}{" "}
        {a.link &&
          (external ? (
            <a href={a.link} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
              Learn more
            </a>
          ) : (
            <Link href={a.link} className="font-semibold underline">
              Learn more
            </Link>
          ))}
      </p>
      <button type="button" onClick={close} className="rounded p-0.5 text-muted hover:text-foreground" aria-label="Close announcement">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
