"use client";

import { Accordion } from "./Accordion";
import { Check, ClipboardList, Puzzle, RotateCcw, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { CHROME_STORE_URL } from "@/lib/site";
import type { ApplyProfile, ApplyProfileResponse } from "@/lib/types";
import { swalConfirm, useToast } from "./Toast";
import { Button, ErrorBox, Skeleton } from "./ui";

/* The Apply profile: what the ApplyAlter extension fills into job application forms (Greenhouse, Lever, Ashby,
   Recruitee and most career pages), next to the resume it attaches. Free. Personal questions (gender, category,
   birth date...) are never stored or filled: the user answers those on the form. */

const inputCls =
  "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3.5 text-sm transition placeholder:text-muted/70 focus:border-accent";

type Key = keyof ApplyProfile;
const GROUPS: { title: string; keys: Key[] }[] = [
  { title: "Contact", keys: ["first_name", "last_name", "email", "phone"] },
  { title: "Address", keys: ["address_line", "city", "state", "postal_code", "country"] },
  { title: "Work", keys: ["current_company", "current_title", "experience_years", "notice_period_days", "current_ctc_lpa", "expected_ctc_lpa", "relocate"] },
  { title: "Links", keys: ["linkedin", "github", "portfolio"] },
  { title: "Education", keys: ["degree", "college", "graduation_year"] },
];
const PLACEHOLDER: Partial<Record<Key, string>> = {
  phone: "+91 98765 43210",
  address_line: "Flat 12, MG Road, Kothrud",
  state: "Maharashtra",
  postal_code: "411038",
  linkedin: "linkedin.com/in/you",
  github: "github.com/you",
  portfolio: "you.dev",
  notice_period_days: "30",
  current_ctc_lpa: "12",
  expected_ctc_lpa: "16",
};

export function ApplyProfileCard() {
  const [d, setD] = useState<ApplyProfileResponse | null>(null);
  const [p, setP] = useState<ApplyProfile | null>(null);
  const [savedProfile, setSavedProfile] = useState<ApplyProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api
      .applyProfile()
      .then((r) => {
        setD(r);
        // First time: start from what ApplyAlter already knows (account, resume, search settings).
        if (r.saved) {
          setP(r.profile);
          setSavedProfile(r.profile);
        } else {
          setP(r.suggested);
          setSavedProfile(r.suggested);
          setDirty(true);
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load your Apply profile"));
  }, []);

  function set(k: Key, v: string) {
    setP((x) => (x ? { ...x, [k]: v } : x));
    setDirty(true);
  }

  function fillGaps() {
    if (!d || !p) return;
    const next = { ...p };
    let n = 0;
    for (const k of Object.keys(d.suggested) as Key[]) {
      if ((next[k] === "" || next[k] === null) && d.suggested[k] !== "") {
        (next as Record<Key, unknown>)[k] = d.suggested[k];
        n++;
      }
    }
    setP(next);
    setDirty(true);
    toast(n ? `Filled ${n} empty field${n === 1 ? "" : "s"} from your resume and account` : "Nothing new to fill in", n ? "success" : "info");
  }

  async function save() {
    if (!p) return;
    setSaving(true);
    setError(null);
    try {
      const r = await api.saveApplyProfile(p);
      setP(r.profile);
      setSavedProfile(r.profile);
      setD((x) => (x ? { ...x, profile: r.profile, saved: true, missing: r.missing } : x));
      setDirty(false);
      toast("Apply profile saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  async function discard() {
    if (!savedProfile) return;
    const ok = await swalConfirm({
      title: "Discard unsaved changes?",
      text: "Your Apply profile edits will be reverted.",
      confirmText: "Yes, discard",
      cancelText: "Keep editing",
      icon: "warning",
    });
    if (!ok) return;
    setP(savedProfile);
    setDirty(false);
    setError(null);
    toast("Changes discarded");
  }

  if (error && !d) return <ErrorBox message={error} />;
  if (!d || !p) return <Skeleton className="h-96 !rounded-2xl" />;

  const missing = (d.essential || []).filter((k) => p[k] === "" || p[k] === null);

  return (
    <Accordion
      id="apply-profile"
      defaultOpen
      icon={<ClipboardList />}
      title="Apply profile"
      desc="What the browser extension fills into application forms"
    >

      {!d.saved && (
        <div className="mb-5 rounded-xl border border-accent/30 bg-accent-soft/60 p-3.5 text-sm">
          <b>Filled from your resume and account.</b> Check every field and press <b>Save</b>.
        </div>
      )}
      {d.saved && missing.length > 0 && (
        <p className="mb-5 text-sm">
          Most forms also ask for: <b>{missing.map((k) => d.fields[k]?.label.toLowerCase()).join(", ")}</b>.
        </p>
      )}

      {/* helpers for filling the form, above the fields they fill */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Button variant="soft" size="sm" onClick={fillGaps}>
          <Sparkles className="h-3.5 w-3.5" /> Fill empty fields from resume
        </Button>
        {CHROME_STORE_URL ? (
          <a
            href={CHROME_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-foreground"
          >
            <Puzzle className="h-4 w-4" /> Get the Chrome extension
          </a>
        ) : (
          <Link href="/extension/download" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-foreground">
            <Puzzle className="h-4 w-4" /> Get the extension
          </Link>
        )}
      </div>

      <div className="space-y-6">
        {GROUPS.map((g) => (
          <fieldset key={g.title}>
            <legend className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">{g.title}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {g.keys.map((k) => (
                <Field key={k} label={d.fields[k]?.label ?? k}>
                  {k === "relocate" ? (
                    <select value={p.relocate} onChange={(e) => set(k, e.target.value)} className={inputCls}>
                      <option value="">Don&apos;t answer</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  ) : (
                    <input
                      type={d.fields[k]?.kind === "number" ? "number" : d.fields[k]?.kind === "email" ? "email" : d.fields[k]?.kind === "phone" ? "tel" : "text"}
                      inputMode={d.fields[k]?.kind === "number" ? "decimal" : undefined}
                      step={d.fields[k]?.kind === "number" ? "any" : undefined}
                      value={p[k] ?? ""}
                      placeholder={PLACEHOLDER[k] ?? ""}
                      onChange={(e) => set(k, e.target.value)}
                      className={inputCls}
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      <p className="mt-5 text-xs text-muted">
        Gender, category, disability, date of birth and similar questions are never saved or filled. You answer them on
        the form.
      </p>
      <ErrorBox message={error} />
      {/* Save bar: only while something changed, and it follows the scroll so it is never lost below the form.
          On phones it sits above the bottom tab bar. */}
      {(dirty || !d.saved) && (
        <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 mt-5 flex items-center gap-2 rounded-xl border border-border bg-surface/95 p-2 pl-4 shadow-[var(--shadow-lg)] backdrop-blur lg:bottom-4">
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{dirty ? "Unsaved changes" : "Check and save"}</span>
          {dirty && (
            <Button variant="ghost" size="sm" onClick={discard} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5" /> Discard
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={!dirty && d.saved}>
            <Check className="h-3.5 w-3.5" /> Save
          </Button>
        </div>
      )}
    </Accordion>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}
