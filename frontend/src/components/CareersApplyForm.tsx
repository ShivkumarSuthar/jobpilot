"use client";

import { Url } from "@/components/Url";
import { CheckCircle2, Mail, Send } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button, ErrorBox } from "@/components/ui";
import { trackEvent } from "@/lib/analytics";
import { api } from "@/lib/api";

const INPUT = "focus-ring h-10 w-full rounded-[12px] border border-border bg-background px-3 text-sm focus:border-accent";

export function CareersApplyForm({
  roleTitle,
  fallbackEmail = "",
}: {
  roleTitle: string;
  fallbackEmail?: string;
}) {
  const [contactFormEnabled, setContactFormEnabled] = useState<boolean | null>(null);
  const [contactEmail, setContactEmail] = useState(fallbackEmail);
  const [form, setForm] = useState({
    name: "",
    email: "",
    links: "",
    availability: "",
    pitch: "",
    website: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .legalInfo()
      .then((data) => {
        if (!alive) return;
        setContactFormEnabled(Boolean(data.contact_form));
        if (data.contact_email) setContactEmail(data.contact_email);
      })
      .catch(() => {
        if (alive) setContactFormEnabled(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const mailtoHref = contactEmail
    ? `mailto:${contactEmail}?subject=${encodeURIComponent(`Application: ${roleTitle}`)}`
    : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const composed = [
      `Role: ${roleTitle}`,
      form.links.trim() ? `Portfolio / LinkedIn / Work links: ${form.links.trim()}` : null,
      form.availability.trim() ? `Weekly hours & stipend expectation: ${form.availability.trim()}` : null,
      "",
      form.pitch.trim(),
    ]
      .filter((line) => line !== null)
      .join("\n");

    try {
      await api.contact({
        name: form.name,
        email: form.email,
        topic: "careers",
        message: composed,
        website: form.website,
      });
      trackEvent("enquiry_submit", { topic: "careers", role: roleTitle });
      setSent(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't send your application right now. Please email us directly instead.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="mt-6 flex items-start gap-3 rounded-[20px] border border-border bg-background p-5 text-sm">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
        <div>
          <p className="font-semibold">Application sent</p>
          <p className="mt-1 text-muted">
            Thanks for applying for <b>{roleTitle}</b>. We read every note ourselves and will reply to{" "}
            <b><Url text={form.email} /></b> if there&apos;s a fit.
          </p>
        </div>
      </div>
    );
  }

  if (contactFormEnabled === false) {
    return (
      <div className="mt-6 rounded-[20px] border border-border bg-background p-5 text-sm">
        <p className="font-semibold">Apply by email</p>
        <p className="mt-1.5 leading-relaxed text-muted">
          Send your LinkedIn/portfolio links, 1–2 marketing ideas you&apos;d try first for ApplyAlter, your weekly
          availability, and expected monthly stipend
          {contactEmail ? (
            <>
              {" "}
              to{" "}
              <a href={mailtoHref} className="font-semibold text-foreground underline underline-offset-2">
                <Url text={contactEmail} />
              </a>
              .
            </>
          ) : (
            " via our Contact page."
          )}
        </p>
        {mailtoHref && (
          <a
            href={mailtoHref}
            className="focus-ring mt-4 inline-flex h-10 items-center gap-2 rounded-[12px] bg-foreground px-4 text-sm font-semibold text-background transition hover:opacity-90"
          >
            <Mail className="h-4 w-4" aria-hidden />
            Email application
          </a>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-6 grid gap-4 rounded-[20px] border border-border bg-background p-5 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2">
        <p className="text-[15px] font-semibold">Apply for {roleTitle}</p>
        <p className="mt-0.5 text-xs text-muted">
          No 6-round process. Share proof of what you&apos;ve built, written, or grown — plus 1–2 ideas for ApplyAlter.
        </p>
      </div>

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Your name
        <input
          className={INPUT}
          value={form.name}
          onChange={set("name")}
          maxLength={100}
          required
          autoComplete="name"
          placeholder="Full name"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Email
        <input
          type="email"
          className={INPUT}
          value={form.email}
          onChange={set("email")}
          maxLength={200}
          required
          autoComplete="email"
          placeholder="you@example.com"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        LinkedIn, portfolio, or past work links
        <input
          className={INPUT}
          value={form.links}
          onChange={set("links")}
          maxLength={400}
          placeholder="LinkedIn URL, reels/posts, or Drive portfolio"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Weekly hours &amp; stipend expectation
        <input
          className={INPUT}
          value={form.availability}
          onChange={set("availability")}
          maxLength={200}
          placeholder="e.g. 15 hrs/week, Rs 10k-12k/month"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
        Short note — what have you marketed before &amp; how would you grow ApplyAlter?
        <textarea
          className={`${INPUT} h-auto min-h-32 py-2.5`}
          value={form.pitch}
          onChange={set("pitch")}
          minLength={10}
          maxLength={4000}
          required
          placeholder="Keep it real: what channels or campaigns worked for you, and 1-2 experiments you would run in your first two weeks."
        />
      </label>

      {/* Honeypot */}
      <input
        type="text"
        name="website"
        value={form.website}
        onChange={set("website")}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute -left-[9999px] h-px w-px opacity-0"
      />

      <div className="sm:col-span-2">
        <ErrorBox message={error} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
        <Button type="submit" variant="primary" size="md" loading={busy}>
          <Send className="h-4 w-4" aria-hidden />
          Send application
        </Button>
        {mailtoHref && (
          <a href={mailtoHref} className="text-xs text-muted underline underline-offset-2 hover:text-foreground">
            Or email <Url text={contactEmail} /> directly
          </a>
        )}
      </div>
    </form>
  );
}
