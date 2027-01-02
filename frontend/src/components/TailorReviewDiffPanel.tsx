"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Button, Chip } from "@/components/ui";
import type { TailorAuditState, TailorConfirmations, TailoredResume } from "@/lib/types";

const FIELD_CLS =
  "focus-ring w-full rounded-[8px] border border-border bg-background px-3 py-2 text-xs leading-relaxed text-foreground";

function norm(s: string) {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

export function TailorReviewDiffPanel({
  draft,
  master,
  auditState,
  savingLabel,
  refining,
  onChange,
  onConfirmAndView,
  onRefine,
}: {
  draft: TailoredResume;
  master?: TailoredResume | null;
  auditState?: TailorAuditState | null;
  savingLabel: string;
  refining: boolean;
  onChange: (next: TailoredResume) => void;
  onConfirmAndView: () => void;
  onRefine: (updates: TailorConfirmations, saveToMaster: boolean) => void;
}) {
  const [pickedSkills, setPickedSkills] = useState<string[]>([]);
  const [extraNote, setExtraNote] = useState("");
  const [saveToMaster, setSaveToMaster] = useState(true);

  const cov = auditState?.coverage;
  const fitWarning = draft.notes?.fit_warning?.trim() || auditState?.audit?.warnings?.[0] || "";
  const shortlistTip = draft.notes?.shortlist_tip?.trim() || auditState?.audit?.shortlist_advice?.[0] || "";
  const refinementsLeft = auditState?.refinements_left ?? 3;

  const rawMissing = [...(cov?.missing ?? []), ...(draft.notes?.not_claimed ?? [])];
  const missingSkills = Array.from(
    new Map(rawMissing.map((s) => [s.trim().toLowerCase(), s.trim()])).values(),
  ).filter(Boolean);

  function findMasterExp(company: string, title: string, idx: number) {
    if (!master?.experience?.length) return null;
    return (
      master.experience.find(
        (e) =>
          (company && norm(e.company) === norm(company)) ||
          (title && norm(e.title) === norm(title)),
      ) ?? master.experience[idx] ?? null
    );
  }

  function findMasterProj(name: string, idx: number) {
    if (!master?.projects?.length) return null;
    return (
      master.projects.find((p) => name && norm(p.name) === norm(name)) ??
      master.projects[idx] ??
      null
    );
  }

  function applySkillWeave() {
    if (!pickedSkills.length && !extraNote.trim()) return;
    onRefine(
      {
        confirmed_skills: pickedSkills.map((skill) => ({ skill, placement: "experience" })),
        custom_notes: extraNote.trim() || undefined,
      },
      saveToMaster,
    );
    setPickedSkills([]);
    setExtraNote("");
  }

  const layout = draft.layout === "projects_first" ? "projects_first" : "experience_first";

  return (
    <div className="space-y-4">
      {/* 1. Compact Header: Before -> After Match + Finalize Action */}
      <div className="rounded-[12px] border border-border bg-surface-2/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-foreground">
                What we updated for this job
              </span>
              {cov && cov.before_pct !== null && cov.after_pct !== null && (
                <Chip tone="good">
                  <CheckCircle2 className="h-3 w-3" />
                  JD match: {cov.before_pct}% → {cov.after_pct}%
                </Chip>
              )}
              <span className="text-[11px] text-muted">{savingLabel}</span>
            </div>
            {draft.notes?.changes && (
              <p className="text-xs leading-relaxed text-muted">{draft.notes.changes}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" onClick={onConfirmAndView}>
              <Eye className="h-3.5 w-3.5" /> Save &amp; view resume
            </Button>
          </div>
        </div>

        {(fitWarning || shortlistTip) && (
          <div className="mt-3 flex items-start gap-2 rounded-[8px] border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-foreground">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
            <div className="space-y-0.5">
              {fitWarning && <p>{fitWarning}</p>}
              {shortlistTip && <p className="text-muted">Tip: {shortlistTip}</p>}
            </div>
          </div>
        )}

        {/* Quick Section Order Switch */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5 text-xs">
          <span className="font-medium text-muted">Section order:</span>
          {(
            [
              ["experience_first", "Experience first"],
              ["projects_first", "Projects first (Career switch / Entry)"],
            ] as const
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              onClick={() => onChange({ ...draft, layout: val })}
              className={`rounded-[8px] border px-2.5 py-1 font-medium transition ${
                layout === val
                  ? "border-accent bg-accent/12 text-foreground"
                  : "border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Headline (Before -> Editable Updated) */}
      <DiffSection title="Headline">
        {master?.headline && norm(master.headline) !== norm(draft.headline) && (
          <BeforeRow
            text={master.headline}
            onRevert={() => onChange({ ...draft, headline: master.headline })}
          />
        )}
        <input
          type="text"
          value={draft.headline}
          onChange={(e) => onChange({ ...draft, headline: e.target.value })}
          className={`${FIELD_CLS} font-medium`}
          placeholder="Target role headline"
        />
      </DiffSection>

      {/* 3. Professional Summary (Before -> Editable Updated) */}
      <DiffSection title="Professional Summary">
        {master?.summary && norm(master.summary) !== norm(draft.summary) && (
          <BeforeRow
            text={master.summary}
            onRevert={() => onChange({ ...draft, summary: master.summary })}
          />
        )}
        <textarea
          rows={3}
          value={draft.summary}
          onChange={(e) => onChange({ ...draft, summary: e.target.value })}
          className={FIELD_CLS}
          placeholder="Summary aimed at this job"
        />
      </DiffSection>

      {/* 4. Technical Skills */}
      <DiffSection
        title="Technical Skills"
        action={
          master?.skills?.length ? (
            <button
              type="button"
              onClick={() => onChange({ ...draft, skills: master.skills })}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" /> Revert all skills
            </button>
          ) : null
        }
      >
        {master?.skills?.length ? (
          <p className="rounded-[8px] bg-surface-2/50 px-3 py-1.5 text-[11px] text-muted">
            <span className="font-semibold text-body">Before: </span>
            {master.skills.map((g) => `${g.group ? `${g.group}: ` : ""}${g.items.join(", ")}`).join(" · ")}
          </p>
        ) : null}
        <div className="space-y-2">
          {draft.skills.map((g, i) => (
            <div key={i} className="grid items-center gap-2 sm:grid-cols-[150px_1fr_auto]">
              <input
                type="text"
                value={g.group}
                onChange={(e) => {
                  const next = [...draft.skills];
                  next[i] = { ...g, group: e.target.value };
                  onChange({ ...draft, skills: next });
                }}
                placeholder="Category"
                className={`${FIELD_CLS} font-semibold`}
              />
              <input
                type="text"
                value={g.items.join(", ")}
                onChange={(e) => {
                  const next = [...draft.skills];
                  next[i] = {
                    ...g,
                    items: e.target.value.split(",").map((x) => x.trim()).filter(Boolean),
                  };
                  onChange({ ...draft, skills: next });
                }}
                placeholder="Comma-separated skills"
                className={FIELD_CLS}
              />
              <button
                type="button"
                onClick={() => onChange({ ...draft, skills: draft.skills.filter((_, j) => j !== i) })}
                aria-label="Remove skill group"
                className="rounded-[8px] p-1.5 text-muted hover:bg-surface-2 hover:text-danger"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => onChange({ ...draft, skills: [...draft.skills, { group: "Relevant Tools", items: [] }] })}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
          >
            <Plus className="h-3.5 w-3.5" /> Add skill group
          </button>
        </div>
      </DiffSection>

      {/* 5. Work Experience (Before -> Editable Updated Bullets) */}
      {draft.experience.length > 0 && (
        <DiffSection title="Work Experience">
          <div className="space-y-4">
            {draft.experience.map((exp, idx) => {
              const orig = findMasterExp(exp.company, exp.title, idx);
              return (
                <div key={idx} className="space-y-2 rounded-[8px] border border-border/80 bg-surface-2/30 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">
                      {exp.title} {exp.company ? `— ${exp.company}` : ""}
                    </p>
                    <span className="text-[11px] text-muted">
                      {[exp.start, exp.end].filter(Boolean).join(" – ")}
                    </span>
                  </div>
                  {orig && orig.bullets.length > 0 && (
                    <details className="rounded-[8px] bg-surface px-2.5 py-1.5 text-[11px] text-muted">
                      <summary className="cursor-pointer font-medium hover:text-foreground">
                        Show original {orig.bullets.length} bullets before tailoring
                      </summary>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4">
                        {orig.bullets.map((b, bi) => (
                          <li key={bi}>{b}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <div className="space-y-2">
                    {exp.bullets.map((b, bi) => {
                      const origBullet = orig?.bullets[bi];
                      const changed = origBullet && norm(origBullet) !== norm(b);
                      return (
                        <div key={bi} className="space-y-1">
                          {changed && (
                            <BeforeRow
                              text={origBullet}
                              onRevert={() => {
                                const nextExp = [...draft.experience];
                                const nextBullets = [...exp.bullets];
                                nextBullets[bi] = origBullet;
                                nextExp[idx] = { ...exp, bullets: nextBullets };
                                onChange({ ...draft, experience: nextExp });
                              }}
                            />
                          )}
                          <div className="flex items-start gap-1.5">
                            <textarea
                              rows={2}
                              value={b}
                              onChange={(e) => {
                                const nextExp = [...draft.experience];
                                const nextBullets = [...exp.bullets];
                                nextBullets[bi] = e.target.value;
                                nextExp[idx] = { ...exp, bullets: nextBullets };
                                onChange({ ...draft, experience: nextExp });
                              }}
                              className={FIELD_CLS}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const nextExp = [...draft.experience];
                                nextExp[idx] = { ...exp, bullets: exp.bullets.filter((_, k) => k !== bi) };
                                onChange({ ...draft, experience: nextExp });
                              }}
                              aria-label="Remove bullet"
                              className="mt-1 rounded-[8px] p-1.5 text-muted hover:bg-surface-2 hover:text-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        const nextExp = [...draft.experience];
                        nextExp[idx] = { ...exp, bullets: [...exp.bullets, ""] };
                        onChange({ ...draft, experience: nextExp });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add bullet
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </DiffSection>
      )}

      {/* 6. Projects (Before -> Editable Updated) */}
      <DiffSection
        title="Projects"
        action={
          <button
            type="button"
            onClick={() =>
              onChange({
                ...draft,
                projects: [...draft.projects, { name: "New Project", link: "", tech: [], bullets: [""] }],
              })
            }
            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
          >
            <Plus className="h-3.5 w-3.5" /> Add project
          </button>
        }
      >
        {draft.projects.length === 0 ? (
          <p className="text-xs text-muted">No projects yet. Click &ldquo;Add project&rdquo; if you want to showcase one.</p>
        ) : (
          <div className="space-y-3">
            {draft.projects.map((p, idx) => {
              const orig = findMasterProj(p.name, idx);
              return (
                <div key={idx} className="space-y-2 rounded-[8px] border border-border/80 bg-surface-2/30 p-3">
                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <input
                      type="text"
                      value={p.name}
                      onChange={(e) => {
                        const next = [...draft.projects];
                        next[idx] = { ...p, name: e.target.value };
                        onChange({ ...draft, projects: next });
                      }}
                      placeholder="Project name"
                      className={`${FIELD_CLS} font-semibold`}
                    />
                    <input
                      type="text"
                      value={p.tech.join(", ")}
                      onChange={(e) => {
                        const next = [...draft.projects];
                        next[idx] = {
                          ...p,
                          tech: e.target.value.split(",").map((x) => x.trim()).filter(Boolean),
                        };
                        onChange({ ...draft, projects: next });
                      }}
                      placeholder="Tech stack (comma-separated)"
                      className={FIELD_CLS}
                    />
                    <button
                      type="button"
                      onClick={() => onChange({ ...draft, projects: draft.projects.filter((_, j) => j !== idx) })}
                      aria-label="Remove project"
                      className="rounded-[8px] p-1.5 text-muted hover:bg-surface-2 hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {orig && orig.bullets.length > 0 && (
                    <details className="rounded-[8px] bg-surface px-2.5 py-1.5 text-[11px] text-muted">
                      <summary className="cursor-pointer font-medium hover:text-foreground">
                        Before tailoring ({orig.bullets.length} bullets)
                      </summary>
                      <ul className="mt-1 list-disc space-y-1 pl-4">
                        {orig.bullets.map((b, bi) => (
                          <li key={bi}>{b}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {p.bullets.map((b, bi) => (
                    <div key={bi} className="flex items-start gap-1.5">
                      <textarea
                        rows={2}
                        value={b}
                        onChange={(e) => {
                          const next = [...draft.projects];
                          const nb = [...p.bullets];
                          nb[bi] = e.target.value;
                          next[idx] = { ...p, bullets: nb };
                          onChange({ ...draft, projects: next });
                        }}
                        className={FIELD_CLS}
                        placeholder="Project bullet..."
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...draft.projects];
                          next[idx] = { ...p, bullets: p.bullets.filter((_, k) => k !== bi) };
                          onChange({ ...draft, projects: next });
                        }}
                        aria-label="Remove project bullet"
                        className="mt-1 rounded-[8px] p-1.5 text-muted hover:bg-surface-2 hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...draft.projects];
                      next[idx] = { ...p, bullets: [...p.bullets, ""] };
                      onChange({ ...draft, projects: next });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add bullet
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </DiffSection>

      {/* 7. Certifications */}
      <DiffSection
        title="Certifications"
        action={
          <button
            type="button"
            onClick={() => onChange({ ...draft, certifications: [...draft.certifications, ""] })}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
          >
            <Plus className="h-3.5 w-3.5" /> Add certification
          </button>
        }
      >
        {draft.certifications.length === 0 ? (
          <p className="text-xs text-muted">No certifications listed.</p>
        ) : (
          <div className="space-y-1.5">
            {draft.certifications.map((cert, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={cert}
                  onChange={(e) => {
                    const next = [...draft.certifications];
                    next[i] = e.target.value;
                    onChange({ ...draft, certifications: next });
                  }}
                  className={FIELD_CLS}
                  placeholder="Certification name"
                />
                <button
                  type="button"
                  onClick={() =>
                    onChange({ ...draft, certifications: draft.certifications.filter((_, j) => j !== i) })
                  }
                  aria-label="Remove certification"
                  className="rounded-[8px] p-1.5 text-muted hover:bg-surface-2 hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </DiffSection>

      {/* 8. Optional AI Weave for Missing JD Keywords */}
      {missingSkills.length > 0 && (
        <div className="space-y-2.5 rounded-[12px] border border-border bg-surface-2/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              Left out honestly (not in your master resume) — tap any you actually know to weave into bullets:
            </span>
            <span className="text-[11px] text-muted">
              {refinementsLeft > 0 ? `${refinementsLeft} free AI updates left` : "1 spark per AI update"}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {missingSkills.map((sk) => {
              const on = pickedSkills.includes(sk);
              return (
                <button
                  key={sk}
                  type="button"
                  onClick={() =>
                    setPickedSkills((prev) => (prev.includes(sk) ? prev.filter((x) => x !== sk) : [...prev, sk]))
                  }
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    on
                      ? "border-success bg-success text-[var(--background)]"
                      : "border-border bg-surface text-foreground hover:border-foreground/40"
                  }`}
                >
                  {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 text-muted" />}
                  {sk}
                </button>
              );
            })}
          </div>
          {(pickedSkills.length > 0 || extraNote.trim()) && (
            <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
              <input
                type="text"
                value={extraNote}
                onChange={(e) => setExtraNote(e.target.value)}
                placeholder="Optional note (e.g. used in Dev Technosys project)..."
                className={FIELD_CLS}
              />
              <Button size="sm" variant="secondary" loading={refining} onClick={applySkillWeave} className="shrink-0">
                <Sparkles className="h-3.5 w-3.5" /> Weave into resume
              </Button>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted">
              <input
                type="checkbox"
                checked={saveToMaster}
                onChange={(e) => setSaveToMaster(e.target.checked)}
                className="accent-accent"
              />
              <span>Save newly weaved skills to Master Resume too</span>
            </label>
          </div>
        </div>
      )}

      {/* 9. Bottom Finalize Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-surface-2/60 p-4">
        <span className="text-xs text-muted">
          All edits save automatically. Happy with the changes?
        </span>
        <Button size="md" variant="primary" onClick={onConfirmAndView}>
          Save &amp; view resume <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function DiffSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2 rounded-[12px] border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h4>
        {action}
      </div>
      {children}
    </div>
  );
}

function BeforeRow({ text, onRevert }: { text: string; onRevert: () => void }) {
  return (
    <div className="flex items-start justify-between gap-2 rounded-[8px] bg-surface-2/60 px-2.5 py-1.5 text-[11px] text-muted">
      <span className="min-w-0 flex-1">
        <strong className="font-semibold text-body">Before: </strong>
        <span className="line-through opacity-80">{text}</span>
      </span>
      <button
        type="button"
        onClick={onRevert}
        className="inline-flex shrink-0 items-center gap-1 font-medium text-body hover:text-foreground"
        title="Restore original wording"
      >
        <RotateCcw className="h-3 w-3" /> Revert
      </button>
    </div>
  );
}
