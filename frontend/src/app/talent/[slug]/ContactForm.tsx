"use client";

import { useState } from "react";
import { api } from "@/lib/api";

/** Recruiters reach the candidate through ApplyAlter: the message is emailed to them, their address stays hidden. */
export function TalentContactForm({ slug, firstName }: { slug: string; firstName: string }) {
  const [form, setForm] = useState({ name: "", email: "", company: "", message: "", website: "" });
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError(null);
    try {
      await api.contactTalent(slug, form);
      setState("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send. Try again.");
      setState("idle");
    }
  }

  if (state === "sent") {
    return (
      <p role="status" className="rounded-[14px] bg-[var(--mint)] p-4 text-[15px]">
        Sent. {firstName} gets your message by email and can reply to you directly.
      </p>
    );
  }
  const input = "focus-ring w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]";
  return (
    <form onSubmit={send} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <input required maxLength={100} value={form.name} onChange={set("name")} placeholder="Your name" aria-label="Your name" className={`${input} h-11`} />
        <input required type="email" maxLength={200} value={form.email} onChange={set("email")} placeholder="Work email" aria-label="Work email" className={`${input} h-11`} />
      </div>
      <input maxLength={120} value={form.company} onChange={set("company")} placeholder="Company (optional)" aria-label="Company" className={`${input} h-11`} />
      <textarea
        required
        minLength={10}
        maxLength={3000}
        rows={4}
        value={form.message}
        onChange={set("message")}
        placeholder={`The role, and why you'd like to talk to ${firstName}`}
        aria-label="Message"
        className={`${input} py-2.5`}
      />
      {/* honeypot: hidden from people */}
      <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} className="hidden" aria-hidden="true" />
      {error && (
        <p role="alert" className="text-[14px] text-[#b91c1c]">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={state === "sending"}
        className="btn-press btn-press-fill focus-ring rounded-[12px] px-5 py-[11px] text-[14px] font-bold disabled:opacity-70"
      >
        {state === "sending" ? "Sending…" : `Message ${firstName}`}
      </button>
      <p className="text-[12.5px] text-[var(--muted)]">
        Sent by email through ApplyAlter. {firstName}&apos;s address isn&apos;t shown; they reply from their own inbox.
      </p>
    </form>
  );
}
