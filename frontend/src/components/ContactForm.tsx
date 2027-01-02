"use client";

import { Url } from "@/components/Url";
import { CheckCircle2, Send } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useLegalInfo } from "@/components/LegalPage";
import { Button, ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { Select } from "@/components/Select";

const DEFAULT_TOPICS = [
  { id: "account", label: "Account or login" },
  { id: "coins", label: "Sparks and payments" },
  { id: "refund", label: "Refund" },
  { id: "extension", label: "Chrome extension" },
  { id: "privacy", label: "Privacy or my data" },
  { id: "careers", label: "Careers / role application" },
  { id: "other", label: "Something else" },
];

const INPUT = "focus-ring h-10 w-full rounded-[12px] border border-border bg-background px-3 text-sm focus:border-accent";

/* The Contact page form. It reaches the support inbox by email (the backend sends it through Brevo, with
   Reply-To set to the visitor), so answers come back as a normal email. Shown only when enabled & mail is configured. */
export function ContactForm() {
  const { contact_form, contact_form_title, contact_topics, contact_response_time } = useLegalInfo();
  const topics = contact_topics && contact_topics.length > 0 ? contact_topics : DEFAULT_TOPICS;
  const responseTime = contact_response_time || "We reply by email within 2 working days.";
  const [form, setForm] = useState({ name: "", email: "", topic: "other", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (!contact_form) return null;

  const selectedTopic = topics.some((t) => t.id === form.topic) ? form.topic : topics[topics.length - 1]?.id || "other";

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.contact({ ...form, topic: selectedTopic });
      trackEvent("enquiry_submit", { topic: selectedTopic });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send your message. Please email us instead.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="mt-6 flex items-start gap-3 rounded-[20px] border border-border p-5 text-sm">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-accent" />
        <span>
          Thanks, your message is on its way. We reply to <b><Url text={form.email} /></b> ({responseTime.toLowerCase()} Check spam too).
        </span>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-6 grid gap-4 rounded-[20px] border border-border p-5 sm:grid-cols-2" noValidate>
      <p className="text-[15px] font-semibold sm:col-span-2">{contact_form_title || "Send us a message"}</p>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Your name
        <input className={INPUT} value={form.name} onChange={set("name")} maxLength={100} required autoComplete="name" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Your email
        <input
          type="email"
          className={INPUT}
          value={form.email}
          onChange={set("email")}
          maxLength={200}
          required
          autoComplete="email"
          placeholder="The one on your ApplyAlter account"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
        About
        <Select className={INPUT} value={selectedTopic} onChange={set("topic")}>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
        Message
        <textarea
          className={`${INPUT} h-auto min-h-32 py-2`}
          value={form.message}
          onChange={set("message")}
          minLength={10}
          maxLength={5000}
          required
          placeholder="What happened, and the order ID for a payment. Never send passwords or OTPs."
        />
      </label>
      {/* Hidden from people; bots fill it in, and the server then sends nothing. */}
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
      <div className="flex flex-col items-start gap-2 sm:col-span-2 sm:flex-row sm:items-center sm:gap-3">
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          disabled={!form.name.trim() || !form.email.trim() || form.message.trim().length < 10}
        >
          <Send className="h-3.5 w-3.5" /> Send message
        </Button>
        <span className="text-xs text-muted">{responseTime}</span>
      </div>
    </form>
  );
}
