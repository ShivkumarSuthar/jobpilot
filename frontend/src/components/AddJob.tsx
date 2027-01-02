"use client";

import { Plus, X } from "lucide-react";
import { Portal } from "./Portal";
import { useEffect, useState } from "react";
import { useBackCloses } from "@/lib/useBackCloses";
import { api } from "@/lib/api";
import { useTask } from "@/lib/tasks";
import type { Job } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { useToast } from "./Toast";
import { Button, Card, ErrorBox, SectionTitle } from "./ui";

/* Two uses. User (Tracker "+ Add application"): note a job applied to somewhere else; it goes straight to Applied. Jobs
   still to apply to are saved with the extension, on the job's own page. Opens as a centered modal so the board isn't
   pushed down. Admin: post a job for users, inline. */
export function AddJob({
  onClose,
  admin = false,
  onPosted,
  onAdded,
}: {
  onClose: () => void;
  admin?: boolean;
  onPosted?: () => void;
  onAdded?: () => void;
}) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [posted, setPosted] = useState("");
  const [reading, setReading] = useState(false);
  const [adminSaving, setAdminSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [everyone, setEveryone] = useState(false);
  useBackCloses(!admin, onClose); // admin: part of the page, not a window
  const toast = useToast();

  /* Adding a job may score it (coins), so it runs as a background task (lib/tasks.ts): closing this window or
     leaving the page doesn't stop it, and a toast with an Open link says when the job is in. */
  const addTask = useTask<{ job: Job; note: string }>("job:add", {
    onDone: (r, late) => {
      if (late) return; // the "job added" toast with its Open link already told the user
      toast(r.note);
      onAdded?.();
      onClose();
    },
    onError: (message, status) => {
      if (status !== 402) setError(message);
    },
  });
  const saving = adminSaving || addTask.running;

  useEffect(() => {
    if (admin) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [admin, onClose]);

  async function read() {
    setReading(true);
    setError(null);
    setHint(null);
    try {
      const d = await api.lookupJob(url.trim());
      setTitle(d.title);
      setCompany(d.company);
      setLocation(d.location);
      setDescription(d.description);
      setPosted(d.posted);
      setHint("Details filled in from the page. Check them, then save.");
    } catch (e) {
      setHint(e instanceof Error ? e.message : "Couldn't read that page. Paste the job description instead.");
    } finally {
      setReading(false);
    }
  }

  async function save() {
    setError(null);
    const body = { url: url.trim(), title, company, location, description, posted };
    if (!admin) {
      addTask.run(() => api.addJob({ ...body, applied: true }), {
        label: "new application",
        doneMessage: `${title.trim() || "Your application"} is added`,
        href: "/tracker",
        hrefFrom: (r) => `/jobs/${(r as { job: Job }).job.id}`,
      });
      return;
    }
    setAdminSaving(true);
    try {
      const r = await api.admin.postJob({ ...body, audience: everyone ? "all" : "match" });
      toast(
        r.delivered
          ? `Sent to ${r.delivered} ${r.delivered === 1 ? "user" : "users"}`
          : "Posted. No current user's search matches it yet; new matches get it on their next search.",
      );
      setUrl("");
      setTitle("");
      setCompany("");
      setLocation("");
      setDescription("");
      setPosted("");
      setHint(null);
      onPosted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the job");
    } finally {
      setAdminSaving(false);
    }
  }

  const ready = title.trim().length >= 2 && company.trim() && description.trim().length >= 80;

  const closeButton = (
    <button onClick={onClose} className="focus-ring rounded-[8px] p-1.5 text-muted hover:text-foreground" aria-label="Close">
      <X className="h-5 w-5" />
    </button>
  );
  const name = "mb-1.5 block text-[13px] font-semibold text-foreground";

  const content = (
    <Card className={admin ? "" : "w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-[var(--shadow-lg)]"}>
      {admin ? (
        <SectionTitle icon={<Plus className="h-4 w-4" />} aside={closeButton}>
          Post a job for users
        </SectionTitle>
      ) : (
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-[24px] leading-tight">Add an application</h2>
          {closeButton}
        </div>
      )}
      <p className={admin ? "-mt-2 mb-4 text-sm text-muted" : "mt-1.5 mb-6 text-[15px] text-muted"}>
        {admin
          ? "A job from LinkedIn, Naukri, a group or anywhere ApplyAlter doesn't fetch. It goes into the job list of every user whose search matches (role, stack, city), now and on their next search."
          : "Applied on another site? Paste the job's link and we fill in the rest. It goes under Applied."}
      </p>

      <label htmlFor="job-link" className={name}>
        Job link
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="job-link"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://"
          className={inputCls}
          inputMode="url"
          autoFocus={!admin}
        />
        <Button variant="secondary" loading={reading} disabled={!/^https?:\/\/\S+\.\S+/i.test(url.trim())} onClick={read}>
          Fill in the details
        </Button>
      </div>
      {hint && <p className="mt-2 text-sm text-muted">{hint}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label>
          <span className={name}>Job title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
        </label>
        <label>
          <span className={name}>Company</span>
          <input value={company} onChange={(e) => setCompany(e.target.value)} className={inputCls} />
        </label>
        <label>
          <span className={name}>City or Remote</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} className={inputCls} />
        </label>
      </div>
      <label htmlFor="job-text" className={`${name} mt-4`}>
        Job description
      </label>
      <textarea
        id="job-text"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={7}
        placeholder="Paste the full text from the job page"
        className={`${inputCls} h-auto py-2.5 leading-relaxed`}
      />
      <p className="mt-1.5 text-[13px] text-muted">
        {description.trim().length < 80
          ? "At least 80 characters, so the match is right."
          : `${description.trim().length.toLocaleString()} characters`}
      </p>

      {admin && (
        <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm">
          <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} className="mt-0.5 h-4 w-4" />
          <span>
            Show to everyone
            <span className="block text-xs text-muted">Off: only users whose search fits this job get it (recommended).</span>
          </span>
        </label>
      )}
      <ErrorBox message={error} />
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
        {!admin && <span className="mr-auto text-[13px] text-muted">Checking the match uses sparks.</span>}
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" loading={saving} disabled={!ready} onClick={save}>
          {admin ? "Post to users" : "Add application"}
        </Button>
      </div>
    </Card>
  );

  if (admin) return content;

  return (
    <Portal>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Add an application"
    >
      {content}
    </div>
    </Portal>
  );
}
