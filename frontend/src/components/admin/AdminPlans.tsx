"use client";

import { Check, History, Megaphone, RotateCcw, Tags, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AuditRow, PlansConfig, PlansConfigRow } from "@/lib/types";

/* Plans & prices editor, announcements, and the admin audit log. */

const LABELS: Record<string, string> = {
  price_inr: "Price ₹",
  days: "Days",
  score_per_day: "AI scores / day",
  applications: "Applications",
  practice: "Interview practice",
  recruiter: "Recruiter searches",
  jobs_per_day: "Jobs shown / day",
  amount: "Adds",
};
const NUM = "focus-ring h-9 w-full rounded-lg border border-border bg-background px-2 text-sm tabular-nums";

type Edits = { plans: Record<string, Record<string, number>>; packs: Record<string, Record<string, number>> };

function Row({
  row,
  section,
  edits,
  onEdit,
}: {
  row: PlansConfigRow;
  section: "plans" | "packs";
  edits: Edits;
  onEdit: (section: "plans" | "packs", code: string, field: string, v: number) => void;
}) {
  const fields = Object.keys(row.values);
  return (
    <div className="rounded-xl border border-border p-4">
      <p className="mb-3 flex flex-wrap items-baseline gap-2 text-sm font-semibold">
        {row.name}
        {row.min_passes ? <span className="text-xs font-normal text-muted">offered after {row.min_passes} passes</span> : null}
        {row.plans && <span className="text-xs font-normal text-muted">for {row.plans.join(", ")}</span>}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {fields.map((f) => {
          const v = edits[section][row.code]?.[f] ?? row.values[f];
          const changed = v !== row.defaults[f];
          return (
            <label key={f} className="block text-xs">
              <span className="mb-1 block text-muted">{LABELS[f] ?? f}</span>
              <input
                type="number"
                className={`${NUM} ${changed ? "border-foreground font-semibold" : ""}`}
                value={v}
                onChange={(e) => onEdit(section, row.code, f, Number(e.target.value))}
              />
              {changed && <span className="mt-0.5 block text-[11px] text-muted">default {row.defaults[f]}</span>}
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function PlansEditor() {
  const [cfg, setCfg] = useState<PlansConfig | null>(null);
  const [edits, setEdits] = useState<Edits>({ plans: {}, packs: {} });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    api.admin.plans().then(setCfg).catch((e) => setError(e.message));
  }, []);
  const dirty = Object.keys(edits.plans).length + Object.keys(edits.packs).length > 0;

  function onEdit(section: "plans" | "packs", code: string, field: string, v: number) {
    setEdits((e) => ({ ...e, [section]: { ...e[section], [code]: { ...e[section][code], [field]: v } } }));
  }

  async function save(patch: Edits, msg: string) {
    setSaving(true);
    setError(null);
    try {
      setCfg(await api.admin.savePlans(patch));
      setEdits({ plans: {}, packs: {} });
      toast(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function resetAll() {
    if (!cfg || !window.confirm("Put every plan and pack back to the default prices and limits?")) return;
    const back = (rows: PlansConfigRow[]) => Object.fromEntries(rows.map((r) => [r.code, r.defaults]));
    save({ plans: back(cfg.plans), packs: back(cfg.packs) }, "Back to defaults");
  }

  return (
    <Card>
      <SectionTitle
        icon={<Tags className="h-4 w-4" />}
        aside={
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={resetAll} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5" /> Defaults
            </Button>
            <Button size="sm" variant="primary" onClick={() => save(edits, "Plans saved")} loading={saving} disabled={!dirty}>
              <Check className="h-3.5 w-3.5" /> Save
            </Button>
          </div>
        }
      >
        Plans &amp; prices
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Changes apply to everyone at once: new prices for the next purchase, new limits for everyone (running passes keep
        their dates). The website, plan page, legal pages and emails all show these values. Keep AI cost in mind:
        each AI score costs about ₹0.06 and each application about ₹0.55 on Haiku.
      </p>
      <ErrorBox message={error} />
      {!cfg ? (
        <Skeleton className="h-64 !rounded-xl" />
      ) : (
        <div className="space-y-3">
          {cfg.plans.map((r) => <Row key={r.code} row={r} section="plans" edits={edits} onEdit={onEdit} />)}
          <h3 className="pt-3 text-sm font-semibold">Add-on packs</h3>
          {cfg.packs.map((r) => <Row key={r.code} row={r} section="packs" edits={edits} onEdit={onEdit} />)}
        </div>
      )}
    </Card>
  );
}

export function AnnouncementCard() {
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [subject, setSubject] = useState("");
  const [days, setDays] = useState(7);
  const [audience, setAudience] = useState<"all" | "free" | "paid">("all");
  const [banner, setBanner] = useState(true);
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function send() {
    if (email && !window.confirm(`Email this to every ${audience === "all" ? "" : `${audience}-plan `}user who has emails on?`)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.admin.announce({ text, link, subject, days, audience, banner, email });
      toast(
        [r.banner && "Banner is live", email && `${r.emails} emails ${r.email_configured ? "sending" : "logged (SMTP not set)"}`]
          .filter(Boolean)
          .join(" · "),
      );
      setText("");
      setSubject("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    await api.admin.clearAnnouncement();
    toast("Banner removed", "info");
  }

  const INPUT = "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm";
  return (
    <Card>
      <SectionTitle
        icon={<Megaphone className="h-4 w-4" />}
        aside={
          <Button size="sm" variant="ghost" onClick={clear}>
            <Trash2 className="h-3.5 w-3.5" /> Remove banner
          </Button>
        }
      >
        Announcement
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        A banner at the top of the app, an email, or both. Emails go only to confirmed users who keep emails on.
      </p>
      <ErrorBox message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-sm font-medium">Message <span className="text-xs font-normal text-muted">{text.length}/300</span></span>
          <textarea className={`${INPUT} h-20 py-2`} maxLength={300} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Launch offer: Max Sprint for ₹449 until Sunday." />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Link <span className="text-xs font-normal text-muted">optional</span></span>
          <input className={INPUT} value={link} onChange={(e) => setLink(e.target.value)} placeholder="/settings#billing" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Who</span>
          <select className={INPUT} value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
            <option value="all">Everyone</option>
            <option value="free">Free plan users</option>
            <option value="paid">Paid plan users</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={banner} onChange={(e) => setBanner(e.target.checked)} /> Show a banner for
          <input type="number" min={1} max={60} className="focus-ring h-8 w-16 rounded-lg border border-border bg-background px-2" value={days}
            onChange={(e) => setDays(Number(e.target.value))} /> days
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Also send an email
        </label>
        {email && (
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-medium">Email subject</span>
            <input className={INPUT} maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="A week of Max Sprint for ₹449" />
          </label>
        )}
      </div>
      <div className="mt-4">
        <Button variant="primary" onClick={send} loading={busy} disabled={text.trim().length < 3 || (!banner && !email)}>
          <Megaphone className="h-4 w-4" /> Publish
        </Button>
      </div>
    </Card>
  );
}

export function AuditCard() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  useEffect(() => {
    api.admin.audit(200).then(setRows).catch(() => setRows([]));
  }, []);
  return (
    <Card>
      <SectionTitle icon={<History className="h-4 w-4" />}>Audit log</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">Every admin action: plans given, passes ended, users disabled, settings and keys changed (never the key itself).</p>
      {!rows ? (
        <Skeleton className="h-32 !rounded-xl" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted uppercase">
                <th className="py-2 pr-3 font-medium">When</th>
                <th className="py-2 pr-3 font-medium">Admin</th>
                <th className="py-2 pr-3 font-medium">Action</th>
                <th className="py-2 pr-3 font-medium">User</th>
                <th className="py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-b border-border last:border-0 align-top">
                  <td className="py-2 pr-3 text-xs whitespace-nowrap text-muted">{new Date(a.created_at).toLocaleString()}</td>
                  <td className="py-2 pr-3 text-xs">{a.admin_email}</td>
                  <td className="py-2 pr-3 font-medium">{a.action.replaceAll("_", " ")}</td>
                  <td className="py-2 pr-3 text-xs">{a.target_email ?? "—"}</td>
                  <td className="py-2 text-xs break-all text-muted">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
