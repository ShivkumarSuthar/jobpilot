"use client";

import {
  AlertTriangle,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  FolderGit2,
  Gauge,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { Button, Chip } from "@/components/ui";
import type { TailorAudit, TailorConfirmations, TailorFitTier } from "@/lib/types";
import { Select } from "@/components/Select";

type SkillMode = "skip" | "have" | "learning";
type SkillDraft = {
  mode: SkillMode;
  placement: "experience" | "project" | "skills_only" | "learning";
  target: string;
  context: string;
};

const TIER_META: Record<
  TailorFitTier,
  { label: string; tone: "good" | "accent" | "bad"; border: string; bg: string }
> = {
  strong: { label: "Strong JD fit", tone: "good", border: "border-emerald-500/30", bg: "bg-emerald-500/5" },
  partial_gap: { label: "Missing key JD skills", tone: "accent", border: "border-amber-500/35", bg: "bg-amber-500/5" },
  experience_gap: { label: "Experience level gap", tone: "accent", border: "border-amber-500/40", bg: "bg-amber-500/8" },
  domain_mismatch: { label: "Major domain mismatch", tone: "bad", border: "border-red-500/35", bg: "bg-red-500/5" },
};

const INPUT_CLS =
  "focus-ring w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground placeholder:text-muted/70";

export function TailorConfirmationPanel({
  audit,
  submitting,
  onGenerate,
  onSkipAndGenerate,
  onRerunCheck,
}: {
  audit: TailorAudit;
  submitting: boolean;
  onGenerate: (confirmations: TailorConfirmations, saveToMaster: boolean) => void;
  onSkipAndGenerate: () => void;
  onRerunCheck?: () => void;
}) {
  const tier = TIER_META[audit.fit_tier] ?? TIER_META.partial_gap;
  const [strategy, setStrategy] = useState<"auto" | "hybrid_projects_first" | "transferable">(
    audit.fit_tier === "domain_mismatch" ? "hybrid_projects_first" : "auto",
  );

  const [skills, setSkills] = useState<Record<string, SkillDraft>>(() => {
    const init: Record<string, SkillDraft> = {};
    for (const s of audit.missing_skills) {
      init[s.skill] = {
        mode: "skip",
        placement: "experience",
        target: s.suggested_targets[0] ?? "",
        context: "",
      };
    }
    return init;
  });

  // 1-tap quick chips selected + optional custom text toggles
  const [expSelected, setExpSelected] = useState<Record<string, string[]>>({});
  const [expCustomOpen, setExpCustomOpen] = useState<Record<string, boolean>>({});
  const [expAnswers, setExpAnswers] = useState<Record<string, string>>({});

  const [projSelected, setProjSelected] = useState<Record<string, string[]>>({});
  const [projCustomOpen, setProjCustomOpen] = useState<Record<string, boolean>>({});
  const [projAnswers, setProjAnswers] = useState<Record<string, string>>({});

  const [selectedCerts, setSelectedCerts] = useState<Record<string, boolean>>({});
  const [customCertOpen, setCustomCertOpen] = useState(false);
  const [customCert, setCustomCert] = useState("");
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [metricAnswers, setMetricAnswers] = useState<Record<number, string>>({});
  const [customNotes, setCustomNotes] = useState("");
  const [saveToMaster, setSaveToMaster] = useState(true);

  function toggleSkillTap(skill: string) {
    setSkills((prev) => {
      const cur = prev[skill] ?? { mode: "skip", placement: "experience", target: "", context: "" };
      const nextMode: SkillMode = cur.mode === "skip" ? "have" : "skip";
      return {
        ...prev,
        [skill]: {
          ...cur,
          mode: nextMode,
          placement: nextMode === "have" ? (cur.placement === "learning" ? "experience" : cur.placement) : "experience",
        },
      };
    });
  }

  function setSkill(skill: string, patch: Partial<SkillDraft>) {
    setSkills((prev) => ({ ...prev, [skill]: { ...prev[skill], ...patch } }));
  }

  function toggleChip(map: Record<string, string[]>, setMap: React.Dispatch<React.SetStateAction<Record<string, string[]>>>, id: string, opt: string) {
    setMap((prev) => {
      const cur = prev[id] ?? [];
      return { ...prev, [id]: cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt] };
    });
  }

  function buildConfirmations(): TailorConfirmations {
    const confirmed_skills = audit.missing_skills
      .map((item) => {
        const d = skills[item.skill];
        if (!d || d.mode === "skip") return null;
        return {
          skill: item.skill,
          placement: d.mode === "learning" ? ("learning" as const) : d.placement,
          target: d.mode === "have" ? d.target : undefined,
          context: d.context.trim() || undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const experience_notes = audit.experience_prompts
      .map((p) => {
        const parts = [...(expSelected[p.id] ?? []), (expAnswers[p.id] ?? "").trim()].filter(Boolean);
        return { label: p.label, answer: parts.join("; ") };
      })
      .filter((x) => x.answer);

    const project_updates = audit.project_prompts
      .map((p) => {
        const parts = [...(projSelected[p.id] ?? []), (projAnswers[p.id] ?? "").trim()].filter(Boolean);
        return { target_project: p.target_project, answer: parts.join("; ") };
      })
      .filter((x) => x.answer);

    const confirmed_certs = [
      ...audit.cert_suggestions.filter((c) => selectedCerts[c.name]).map((c) => c.name),
      ...customCert.split(",").map((c) => c.trim()).filter(Boolean),
    ];

    const metric_answers = audit.metric_prompts
      .map((m, idx) => ({ bullet: m.bullet, answer: (metricAnswers[idx] ?? "").trim() }))
      .filter((x) => x.answer);

    return {
      strategy,
      confirmed_skills,
      experience_notes,
      project_updates,
      confirmed_certs,
      metric_answers,
      custom_notes: customNotes.trim() || undefined,
    };
  }

  const draft = buildConfirmations();
  const activeCount =
    (draft.confirmed_skills?.length ?? 0) +
    (draft.experience_notes?.length ?? 0) +
    (draft.project_updates?.length ?? 0) +
    (draft.confirmed_certs?.length ?? 0) +
    (draft.metric_answers?.length ?? 0) +
    (draft.custom_notes ? 1 : 0);

  const selectedSkills = audit.missing_skills.filter((s) => skills[s.skill]?.mode !== "skip");
  const projectedPct = Math.min(
    96,
    audit.match_pct +
      (draft.confirmed_skills?.filter((s) => s.placement !== "learning").length ?? 0) * 6 +
      (draft.experience_notes?.length ?? 0) * 5 +
      (draft.project_updates?.length ?? 0) * 6 +
      (draft.confirmed_certs?.length ?? 0) * 4,
  );

  return (
    <div className="space-y-4">
      {/* 1. Honest Fit & Projected Boost Banner */}
      <div className={`rounded-xl border p-4 ${tier.border} ${tier.bg}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={tier.tone}>
                {audit.fit_tier === "strong" ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                {tier.label}
              </Chip>
              <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-foreground ring-1 ring-border">
                Current fit: {audit.match_pct}%
                {activeCount > 0 && projectedPct > audit.match_pct && (
                  <span className="ml-1 text-emerald-600 dark:text-emerald-400">→ ~{projectedPct}%</span>
                )}
              </span>
              {audit.jd_required_years && (
                <span className="text-xs text-muted">
                  JD: <strong className="text-foreground">{audit.jd_required_years}</strong>
                  {audit.candidate_years ? ` · You: ${audit.candidate_years}` : ""}
                </span>
              )}
            </div>
            {audit.jd_target_title && (
              <p className="text-xs text-muted">
                Target role: <span className="font-medium text-foreground">{audit.jd_target_title}</span>
              </p>
            )}
          </div>
          {onRerunCheck && (
            <button
              type="button"
              onClick={onRerunCheck}
              disabled={submitting}
              className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" /> Re-check JD
            </button>
          )}
        </div>

        <p className="mt-2 text-sm leading-relaxed text-foreground">{audit.headline_summary}</p>

        {audit.warnings.length > 0 && (
          <ul className="mt-2.5 space-y-1 rounded-lg border border-amber-500/25 bg-surface/85 p-2.5 text-xs text-foreground">
            {audit.warnings.map((w, i) => (
              <li key={i} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}

        {audit.shortlist_advice.length > 0 && (
          <div className="mt-2.5 text-xs text-muted">
            <span className="font-semibold text-foreground">To get shortlisted: </span>
            {audit.shortlist_advice.join(" · ")}
          </div>
        )}
      </div>

      {/* 2. 1-Tap Missing Skills Grid (Zero typing unless they want to add context) */}
      {audit.missing_skills.length > 0 && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="h-4 w-4 text-accent" /> Tap skills you actually know
              </h4>
              <p className="text-xs text-muted">
                Tap any missing JD skill to weave it directly into your bullets &amp; projects (never faked).
              </p>
            </div>
            {selectedSkills.length > 0 && (
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                {selectedSkills.length} selected
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {audit.missing_skills.map((item) => {
              const cur = skills[item.skill];
              const active = cur && cur.mode !== "skip";
              return (
                <button
                  key={item.skill}
                  type="button"
                  onClick={() => toggleSkillTap(item.skill)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? cur.mode === "learning"
                        ? "border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                        : "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                      : "border-border bg-surface-2/60 text-foreground hover:border-foreground/40"
                  }`}
                >
                  {active ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5 text-muted" />}
                  <span>{item.skill}</span>
                  {item.importance === "must_have" && !active && (
                    <span className="rounded bg-red-500/15 px-1 py-0.2 text-[9px] font-bold tracking-wide text-red-600 uppercase dark:text-red-300">
                      Key
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Compact drawer ONLY for skills the user tapped */}
          {selectedSkills.length > 0 && (
            <div className="space-y-2 border-t border-border/70 pt-3">
              {selectedSkills.map((item) => {
                const cur = skills[item.skill];
                return (
                  <div key={item.skill} className="grid items-center gap-2 rounded-lg bg-surface-2/50 p-2 sm:grid-cols-[120px_170px_1fr]">
                    <span className="truncate text-xs font-semibold text-foreground">{item.skill}</span>
                    <Select
                      value={cur.mode === "learning" ? "learning" : cur.placement}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "learning") setSkill(item.skill, { mode: "learning", placement: "learning" });
                        else setSkill(item.skill, { mode: "have", placement: val as SkillDraft["placement"] });
                      }}
                      className={INPUT_CLS}
                      aria-label={`Where to add ${item.skill}`}
                    >
                      <option value="experience">Add to Experience</option>
                      <option value="project">Add to Projects</option>
                      <option value="skills_only">Skills section only</option>
                      <option value="learning">Still learning</option>
                    </Select>
                    <input
                      type="text"
                      value={cur.context}
                      onChange={(e) => setSkill(item.skill, { context: e.target.value })}
                      placeholder={item.suggested_targets[0] ? `Optional context (e.g. ${item.suggested_targets[0]})` : "Optional 1-line note..."}
                      className={INPUT_CLS}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Tap-First Experience & Project Boosters */}
      {(audit.experience_prompts.length > 0 || audit.project_prompts.length > 0) && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
          {audit.experience_prompts.map((p) => {
            const picked = expSelected[p.id] ?? [];
            const opts = p.quick_options ?? [];
            return (
              <div key={p.id} className="space-y-2 border-b border-border/60 pb-3 last:border-b-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Briefcase className="h-3.5 w-3.5 text-accent" /> {p.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpCustomOpen((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                    className="text-[11px] font-medium text-muted hover:text-foreground"
                  >
                    {expCustomOpen[p.id] ? "Hide note" : "+ Custom note"}
                  </button>
                </div>
                <p className="text-xs text-muted">{p.question}</p>
                {opts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {opts.map((opt) => {
                      const on = picked.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => toggleChip(expSelected, setExpSelected, p.id, opt)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-left text-xs transition ${
                            on
                              ? "border-accent bg-accent/12 font-medium text-foreground"
                              : "border-border bg-surface-2/40 text-muted hover:border-foreground/30 hover:text-foreground"
                          }`}
                        >
                          {on ? <Check className="h-3 w-3 shrink-0 text-accent" /> : <Plus className="h-3 w-3 shrink-0" />}
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {(expCustomOpen[p.id] || opts.length === 0) && (
                  <textarea
                    rows={2}
                    value={expAnswers[p.id] ?? ""}
                    onChange={(e) => setExpAnswers((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    placeholder={p.placeholder || "Add real freelance/internship/ownership note (optional)..."}
                    className={INPUT_CLS}
                  />
                )}
              </div>
            );
          })}

          {audit.project_prompts.map((p) => {
            const picked = projSelected[p.id] ?? [];
            const opts = p.quick_options ?? [];
            return (
              <div key={p.id} className="space-y-2 border-b border-border/60 pb-3 last:border-b-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <FolderGit2 className="h-3.5 w-3.5 text-accent" /> Project: {p.target_project}
                  </span>
                  <button
                    type="button"
                    onClick={() => setProjCustomOpen((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                    className="text-[11px] font-medium text-muted hover:text-foreground"
                  >
                    {projCustomOpen[p.id] ? "Hide note" : "+ Add project details"}
                  </button>
                </div>
                <p className="text-xs text-muted">{p.question}</p>
                {opts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {opts.map((opt) => {
                      const on = picked.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => toggleChip(projSelected, setProjSelected, p.id, opt)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-left text-xs transition ${
                            on
                              ? "border-accent bg-accent/12 font-medium text-foreground"
                              : "border-border bg-surface-2/40 text-muted hover:border-foreground/30 hover:text-foreground"
                          }`}
                        >
                          {on ? <Check className="h-3 w-3 shrink-0 text-accent" /> : <Plus className="h-3 w-3 shrink-0" />}
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {(projCustomOpen[p.id] || opts.length === 0) && (
                  <textarea
                    rows={2}
                    value={projAnswers[p.id] ?? ""}
                    onChange={(e) => setProjAnswers((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    placeholder={p.suggestion || "Describe a real project or tech stack detail to include..."}
                    className={INPUT_CLS}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 4. Compact Row: Layout Order + Certs + Metrics */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
        <span className="text-xs font-semibold text-muted">Section order:</span>
        {[
          { id: "auto", label: "Experience first" },
          { id: "hybrid_projects_first", label: "Projects first (Career switch)" },
          { id: "transferable", label: "Transferable focus" },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setStrategy(opt.id as typeof strategy)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              strategy === opt.id
                ? "border-accent bg-accent/12 text-foreground"
                : "border-border bg-surface-2/50 text-muted hover:text-foreground"
            }`}
          >
            {opt.label}
          </button>
        ))}

        {audit.cert_suggestions.map((c) => {
          const on = !!selectedCerts[c.name];
          return (
            <button
              key={c.name}
              type="button"
              onClick={() => setSelectedCerts((prev) => ({ ...prev, [c.name]: !prev[c.name] }))}
              title={c.why}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition ${
                on ? "border-emerald-600 bg-emerald-600/12 font-medium text-emerald-700 dark:text-emerald-300" : "border-border text-muted hover:text-foreground"
              }`}
            >
              <Award className="h-3 w-3" /> {on ? `✓ ${c.name}` : `+ ${c.name}`}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setCustomCertOpen((v) => !v)}
          className="text-xs font-medium text-muted hover:text-foreground"
        >
          {customCertOpen ? "Hide cert" : "+ Other cert"}
        </button>

        {audit.metric_prompts.length > 0 && (
          <button
            type="button"
            onClick={() => setMetricsOpen((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
          >
            <Gauge className="h-3 w-3" /> {metricsOpen ? "Hide numbers" : `+ Add numbers (${audit.metric_prompts.length})`}
          </button>
        )}
      </div>

      {customCertOpen && (
        <input
          type="text"
          value={customCert}
          onChange={(e) => setCustomCert(e.target.value)}
          placeholder="Add completed/ongoing certifications (comma-separated)..."
          className={INPUT_CLS}
        />
      )}

      {metricsOpen && audit.metric_prompts.length > 0 && (
        <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
          {audit.metric_prompts.map((m, idx) => (
            <div key={idx} className="space-y-1">
              <p className="text-[11px] italic text-muted">&ldquo;{m.bullet}&rdquo;</p>
              <input
                type="text"
                value={metricAnswers[idx] ?? ""}
                onChange={(e) => setMetricAnswers((prev) => ({ ...prev, [idx]: e.target.value }))}
                placeholder={m.question}
                className={INPUT_CLS}
              />
            </div>
          ))}
        </div>
      )}

      {/* Optional 1-line note */}
      <input
        type="text"
        value={customNotes}
        onChange={(e) => setCustomNotes(e.target.value)}
        placeholder="Optional 1-line instruction (e.g. emphasize SaaS billing work or notice period)..."
        className={INPUT_CLS}
      />

      {/* 5. Sticky Bottom Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-2/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={saveToMaster}
            onChange={(e) => setSaveToMaster(e.target.checked)}
            disabled={activeCount === 0 || submitting}
            className="accent-accent"
          />
          <span>Save confirmed updates to Master Resume too</span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" disabled={submitting} onClick={onSkipAndGenerate}>
            Tailor as-is
          </Button>
          <Button
            size="md"
            variant="primary"
            loading={submitting}
            onClick={() => onGenerate(draft, saveToMaster)}
          >
            <Sparkles className="h-4 w-4" />
            {activeCount > 0 ? `Generate with ${activeCount} update${activeCount > 1 ? "s" : ""}` : "Generate tailored resume"}
            <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold">0 extra sparks</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
