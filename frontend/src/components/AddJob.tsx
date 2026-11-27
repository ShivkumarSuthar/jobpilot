"use client";

import { Link2, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { inputCls } from "./AuthForm";
import { useToast } from "./Toast";
import { Button, Card, ErrorBox, SectionTitle } from "./ui";

/* Add a job found anywhere (Naukri, Instahyre, a company site...). Paste the link and JobPilot tries to read
   the details from the page; if the site doesn't allow that, paste the description. Saved jobs get the same
   score, tailored resume, recruiter search and tracker as the ones the agent finds. */
export function AddJob({ onClose, admin = false, onPosted }: { onClose: () => void; admin?: boolean; onPosted?: () => void }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [posted, setPosted] = useState("");
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [everyone, setEveryone] = useState(false); // admin: send to all users, not only matching ones
  const router = useRouter();
  const toast = useToast();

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
    setSaving(true);
    setError(null);
    try {
      const body = { url: url.trim(), title, company, location, description, posted };
      if (admin) {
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
        setSaving(false);
        onPosted?.();
        return;
      }
      const r = await api.addJob(body);
      toast(r.note);
      router.push(`/jobs/${r.job.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the job");
      setSaving(false);
    }
  }

  const ready = title.trim().length >= 2 && company.trim() && description.trim().length >= 80;

  return (
    <Card>
      <SectionTitle
        icon={<Plus className="h-4 w-4" />}
        aside={
          <button onClick={onClose} className="focus-ring rounded-lg p-1.5 text-muted hover:text-foreground" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        }
      >
        {admin ? "Post a job for users" : "Add a job you found"}
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        {admin
          ? "A job from LinkedIn, Naukri, a group or anywhere JobPilot doesn't fetch. It goes into the job list of every user whose search matches (role, stack, city), now and on their next search."
          : "From Naukri, Instahyre, LinkedIn, a company site, anywhere. It gets a match score, tailored resume, recruiter search and a place in your tracker."}
      </p>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Job link (https://...)"
          className={inputCls}
          aria-label="Job link"
          inputMode="url"
        />
        <Button variant="secondary" loading={reading} disabled={!/^https?:\/\/\S+\.\S+/i.test(url.trim())} onClick={read}>
          <Link2 className="h-4 w-4" /> Fetch details
        </Button>
      </div>
      {hint && <p className="mt-2 text-sm text-muted">{hint}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Job title" className={inputCls} aria-label="Job title" />
        <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company" className={inputCls} aria-label="Company" />
        <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="City or Remote" className={inputCls} aria-label="Location" />
      </div>
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={8}
        placeholder="Job description: paste the full text from the job page (responsibilities, requirements, skills)."
        className={`${inputCls} mt-3 leading-relaxed`}
        aria-label="Job description"
      />
      <p className="mt-1 text-xs text-muted">
        {description.trim().length < 80
          ? "Paste the full description: the score and tailored resume are only as good as what's here."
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
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" loading={saving} disabled={!ready} onClick={save}>
          <Plus className="h-4 w-4" /> {admin ? "Post to users" : "Save job"}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}
