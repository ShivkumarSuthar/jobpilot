"use client";

import { X } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { inputCls } from "@/components/AuthForm";
import { Select } from "@/components/Select";
import { swalError, useToast } from "@/components/Toast";
import { Button, Card, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import type { AutoRole, AutoSetup, AutoSetupAnswer, SkillLevel } from "@/lib/autoApplyTypes";

const LEVELS: [SkillLevel, string][] = [["strong", "Strong"], ["ok", "OK"], ["weak", "Weak"]];
const MAX_ROLES = 12;
const MAX_SKILLS = 80;

function start({ setup, suggested: s }: AutoSetupAnswer): AutoSetup {
  return setup ?? {
    mode: "auto", cover_letter: true, daily_target: 15, max_age_days: 7, years: s.years, cities: s.cities, remote_ok: s.remote_ok, roles: s.roles, skills: s.skills,
  };
}

const onEnter = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Enter") return;
  e.preventDefault(); // not the whole form
  fn();
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1.5 text-sm font-medium"><span>{label}</span>{children}</label>;
}
function Choice({ type, name, checked, onChange, children }: { type: "radio" | "checkbox"; name?: string; checked: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input type={type} name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="focus-ring mt-0.5 h-4 w-4 shrink-0 accent-[var(--green)]" />
      <span>{children}</span>
    </label>
  );
}

export function AutoApplySetup({ data, onSaved }: { data: AutoSetupAnswer; onSaved: (s: AutoSetup) => void }) {
  const toast = useToast();
  const [f, setF] = useState<AutoSetup>(() => start(data));
  const [cities, setCities] = useState(f.cities.join(", "));
  const [role, setRole] = useState("");
  const [skill, setSkill] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<AutoSetup>) => setF((now) => ({ ...now, ...patch }));
  const has = (n: string) => f.roles.some((r) => r.name.toLowerCase() === n.toLowerCase());
  const addRole = (r: AutoRole) => {
    if (has(r.name)) return;
    if (f.roles.length >= MAX_ROLES) return swalError(`You can choose up to ${MAX_ROLES} roles. Remove one first.`);
    set({ roles: [...f.roles, r] });
  };
  const toggle = (r: AutoRole) => (has(r.name) ? set({ roles: f.roles.filter((x) => x.name.toLowerCase() !== r.name.toLowerCase()) }) : addRole(r));
  const typedRole = () => {
    const name = role.trim().replace(/\s+/g, " ");
    if (name.length < 2) return;
    addRole(data.catalog.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? { name, aliases: [] });
    setRole("");
  };
  const typedSkill = () => {
    const name = skill.trim().replace(/\s+/g, " ").slice(0, 40);
    if (f.skills.length >= MAX_SKILLS) return swalError(`You can list up to ${MAX_SKILLS} skills. Remove one first.`);
    if (name && !f.skills.some((s) => s.skill.toLowerCase() === name.toLowerCase())) set({ skills: [{ skill: name, level: "ok" }, ...f.skills] });
    setSkill("");
  };
  const roles = [...f.roles, ...data.catalog.filter((c) => !has(c.name))]; // everything chosen, then the rest

  async function save(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!f.roles.length) return swalError("Choose at least one role.");
    if (!f.skills.length) return swalError("Add at least one skill.");
    setSaving(true);
    try {
      const r = await api.autoApply.saveSetup({ ...f, cities: cities.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 10) });
      toast("Saved. Your jobs are ordered by this now.");
      onSaved(r.setup);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <Card>
        <SectionTitle>Roles you want</SectionTitle>
        <p className="mb-4 text-sm text-muted">
          {data.setup ? "Choose every role you would take." : data.suggested.has_resume ? "We filled this in from your resume and search settings. Correct anything that's wrong." : "Add your resume first, or choose your roles and skills here."}
        </p>
        <ul className="flex flex-wrap gap-2">
          {roles.map((r) => (
            <li key={r.name}>
              <button type="button" aria-pressed={has(r.name)} onClick={() => toggle(r)}
                className={`focus-ring min-h-9 cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${has(r.name) ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-foreground"}`}>
                {r.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex max-w-md gap-2">
          <input className={inputCls} aria-label="Another role" placeholder="Another role" maxLength={60} value={role} onChange={(e) => setRole(e.target.value)} onKeyDown={onEnter(typedRole)} />
          <Button type="button" onClick={typedRole}>Add</Button>
        </div>
      </Card>

      <Card>
        <SectionTitle>Your skills</SectionTitle>
        <p className="mb-4 text-sm text-muted">Strong: you can show your work. OK: you have used it. Weak: you are still learning it. We never write a weak skill as a strong one.</p>
        <div className="mb-3 flex max-w-md gap-2">
          <input className={inputCls} aria-label="Another skill" placeholder="Another skill" maxLength={40} value={skill} onChange={(e) => setSkill(e.target.value)} onKeyDown={onEnter(typedSkill)} />
          <Button type="button" onClick={typedSkill}>Add</Button>
        </div>
        <ul className="divide-y divide-border">
          {f.skills.map((s) => (
            <li key={s.skill} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 text-sm font-medium break-words">{s.skill}</span>
              <span className="flex items-center gap-1" role="group" aria-label={s.skill}>
                {LEVELS.map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={s.level === v} onClick={() => set({ skills: f.skills.map((x) => (x.skill === s.skill ? { ...x, level: v } : x)) })}
                    className={`focus-ring min-h-9 cursor-pointer rounded-[10px] px-3 text-[13px] font-medium ${s.level === v ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2"}`}>
                    {label}
                  </button>
                ))}
                <button type="button" aria-label={`Remove ${s.skill}`} onClick={() => set({ skills: f.skills.filter((x) => x.skill !== s.skill) })}
                  className="focus-ring grid h-9 w-9 cursor-pointer place-items-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-foreground">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <SectionTitle>Where you can work</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Cities, separated by commas">
            <input className={inputCls} value={cities} placeholder="Bengaluru, Pune" onChange={(e) => setCities(e.target.value)} />
          </Field>
          <Field label="Years of experience">
            <input className={inputCls} type="number" min={0} max={45} step={0.5} value={f.years ?? ""} onChange={(e) => set({ years: e.target.value === "" ? null : Number(e.target.value) })} />
          </Field>
        </div>
        <div className="mt-4"><Choice type="checkbox" checked={f.remote_ok} onChange={(on) => set({ remote_ok: on })}>Remote jobs are fine too</Choice></div>
      </Card>

      <Card>
        <SectionTitle>Getting applications ready</SectionTitle>
        <div className="space-y-4">
          <Choice type="radio" name="mode" checked={f.mode === "auto"} onChange={() => set({ mode: "auto" })}>
            <b className="font-semibold">Automatic</b><br /><span className="text-muted">Open a job and we prepare it. We ask first when a main skill is weak or missing.</span>
          </Choice>
          <Choice type="radio" name="mode" checked={f.mode === "manual"} onChange={() => set({ mode: "manual" })}>
            <b className="font-semibold">Step by step</b><br /><span className="text-muted">You press a button for each step.</span>
          </Choice>
          <Choice type="checkbox" checked={f.cover_letter} onChange={(on) => set({ cover_letter: on })}>Write a cover letter too</Choice>
          <div className="max-w-56">
            <Field label="Jobs you want to apply to in a day">
              <Select className={inputCls} value={String(f.daily_target)} onChange={(e) => set({ daily_target: Number(e.target.value) })}>
                {[...new Set([5, 10, 15, 20, 30, 50, f.daily_target])].sort((a, b) => a - b).map((n) => <option key={n} value={String(n)}>{n}</option>)}
              </Select>
            </Field>
          </div>
        </div>
      </Card>
      <Button type="submit" variant="primary" size="lg" loading={saving}>Save</Button>
    </form>
  );
}
