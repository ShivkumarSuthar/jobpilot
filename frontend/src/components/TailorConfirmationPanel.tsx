"use client";

import { AlertTriangle, Award, Briefcase, CheckCircle2, FolderGit2, Gauge, RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button, Chip } from "@/components/ui";
import type { TailorAudit, TailorConfirmations, TailorFitTier } from "@/lib/types";

type SkillChoice = "skip" | "learning" | "have";
type SkillDraft = {
  choice: SkillChoice;
  placement: "experience" | "project" | "skills_only" | "learning";
  target: string;
  context: string;
};

const TIER_META: Record<
  TailorFitTier,
  { label: string; tone: "good" | "accent" | "bad" | "neutral"; border: string; bg: string }
> = {
  strong: {
    label: "Strong JD fit",
    tone: "good",
    border: "border-emerald-500/30",
    bg: "bg-emerald-500/5",
  },
  partial_gap: {
    label: "Missing key JD skills",
    tone: "accent",
    border: "border-amber-500/35",
    bg: "bg-amber-500/5",
  },
  experience_gap: {
    label: "Experience level gap",
    tone: "accent",
    border: "border-amber-500/40",
    bg: "bg-amber-500/8",
  },
  domain_mismatch: {
    label: "Major domain / stack mismatch",
    tone: "bad",
    border: "border-red-500/35",
    bg: "bg-red-500/5",
  },
};

const INPUT_CLS =
  "focus-ring w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted/70";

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
        choice: "skip",
        placement: "experience",
        target: s.suggested_targets[0] ?? "",
        context: "",
      };
    }
    return init;
  });

  const [expAnswers, setExpAnswers] = useState<Record<string, string>>({});
  const [projAnswers, setProjAnswers] = useState<Record<string, string>>({});
  const [selectedCerts, setSelectedCerts] = useState<Record<string, boolean>>({});
  const [customCert, setCustomCert] = useState("");
  const [metricAnswers, setMetricAnswers] = useState<Record<number, string>>({});
  const [customNotes, setCustomNotes] = useState("");
  const [saveToMaster, setSaveToMaster] = useState(true);

  function setSkill(skill: string, patch: Partial<SkillDraft>) {
    setSkills((prev) => ({
      ...prev,
      [skill]: { ...prev[skill], ...patch },
    }));
  }

  function buildConfirmations(): TailorConfirmations {
    const confirmed_skills = audit.missing_skills
      .map((item) => {
        const d = skills[item.skill];
        if (!d || d.choice === "skip") return null;
        return {
          skill: item.skill,
          placement: d.choice === "learning" ? ("learning" as const) : d.placement,
          target: d.choice === "have" ? d.target : undefined,
          context: d.context.trim() || undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const experience_notes = audit.experience_prompts
      .map((p) => ({ label: p.label, answer: (expAnswers[p.id] ?? "").trim() }))
      .filter((x) => x.answer);

    const project_updates = audit.project_prompts
      .map((p) => ({ target_project: p.target_project, answer: (projAnswers[p.id] ?? "").trim() }))
      .filter((x) => x.answer);

    const confirmed_certs = [
      ...audit.cert_suggestions.filter((c) => selectedCerts[c.name]).map((c) => c.name),
      ...customCert
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean),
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

  const hasConfirmedAnything = (() => {
    const c = buildConfirmations();
    return Boolean(
      c.confirmed_skills?.length ||
        c.experience_notes?.length ||
        c.project_updates?.length ||
        c.confirmed_certs?.length ||
        c.metric_answers?.length ||
        c.custom_notes ||
        strategy !== "auto",
    );
  })();

  return (
    <div className="space-y-5">
      {/* Honest Fit & Gap Overview */}
      <div className={`rounded-xl border p-4 ${tier.border} ${tier.bg}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={tier.tone}>
                {audit.fit_tier === "strong" ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                {tier.label}
              </Chip>
              <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-foreground ring-1 ring-border">
                Current JD fit: {audit.match_pct}%
              </span>
              {audit.jd_required_years && (
                <span className="text-xs text-muted">
                  JD asks: <strong className="text-foreground">{audit.jd_required_years}</strong>
                  {audit.candidate_years ? ` · You show: ${audit.candidate_years}` : ""}
                </span>
              )}
            </div>
            {audit.jd_target_title && (
              <p className="text-xs font-medium text-muted">
                Target role detected: <span className="text-foreground">{audit.jd_target_title}</span>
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

        <p className="mt-2.5 text-sm leading-relaxed text-foreground">{audit.headline_summary}</p>

        {audit.warnings.length > 0 && (
          <ul className="mt-3 space-y-1.5 rounded-lg border border-amber-500/25 bg-surface/80 p-3 text-xs text-foreground">
            {audit.warnings.map((w, i) => (
              <li key={i} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}

        {audit.shortlist_advice.length > 0 && (
          <div className="mt-3 text-xs text-muted">
            <p className="font-semibold text-foreground">To improve your shortlist odds:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {audit.shortlist_advice.map((tip, i) => (
                <li key={i}>{tip}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Layout / Transition Strategy when domain or years mismatch */}
      {(audit.fit_tier === "domain_mismatch" || audit.fit_tier === "experience_gap") && (
        <div className="rounded-xl border border-border bg-surface-2/50 p-4">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Tailoring strategy</p>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
            {[
              { id: "auto", title: "Standard ATS", desc: "Keep Work Experience first, tighten bullets around JD." },
              {
                id: "hybrid_projects_first",
                title: "Projects & Skills First",
                desc: "Best for career switch: lead with Projects + Tech Skills.",
              },
              {
                id: "transferable",
                title: "Transferable Ownership",
                desc: "Spotlight architecture, problem-solving & cross-functional impact.",
              },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStrategy(opt.id as typeof strategy)}
                className={`rounded-lg border p-2.5 text-left transition ${
                  strategy === opt.id
                    ? "border-accent bg-accent/8 ring-1 ring-accent"
                    : "border-border bg-background hover:border-foreground/30"
                }`}
              >
                <p className="text-xs font-semibold text-foreground">{opt.title}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Missing JD Skills Confirmation */}
      {audit.missing_skills.length > 0 && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <div>
            <h4 className="flex items-center gap-1.5 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-accent" /> Missing JD skills — confirm what is true
            </h4>
            <p className="mt-0.5 text-xs text-muted">
              Only tick skills you actually know. Confirmed skills will be woven directly into your bullets &amp; projects (not just listed).
            </p>
          </div>
          <div className="space-y-2.5">
            {audit.missing_skills.map((item) => {
              const cur = skills[item.skill] ?? { choice: "skip", placement: "experience", target: "", context: "" };
              return (
                <div key={item.skill} className="rounded-lg border border-border bg-surface-2/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">{item.skill}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            item.importance === "must_have"
                              ? "bg-red-500/12 text-red-700 dark:text-red-300"
                              : "bg-surface-2 text-muted"
                          }`}
                        >
                          {item.importance === "must_have" ? "Must-have" : "Nice-to-have"}
                        </span>
                      </div>
                      {item.question && <p className="mt-0.5 text-xs text-muted">{item.question}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1 rounded-lg bg-surface p-0.5 ring-1 ring-border">
                      {(
                        [
                          ["skip", "Don't have"],
                          ["learning", "Learning"],
                          ["have", "I know it"],
                        ] as const
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            setSkill(item.skill, {
                              choice: val,
                              placement: val === "learning" ? "learning" : cur.placement === "learning" ? "experience" : cur.placement,
                            })
                          }
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                            cur.choice === val
                              ? val === "have"
                                ? "bg-emerald-600 text-white"
                                : val === "learning"
                                  ? "bg-amber-600 text-white"
                                  : "bg-foreground text-background"
                              : "text-muted hover:text-foreground"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {cur.choice === "have" && (
                    <div className="mt-2.5 grid gap-2 border-t border-border/60 pt-2.5 sm:grid-cols-2">
                      <select
                        value={cur.placement}
                        onChange={(e) => setSkill(item.skill, { placement: e.target.value as SkillDraft["placement"] })}
                        className={INPUT_CLS}
                        aria-label={`Where to add ${item.skill}`}
                      >
                        <option value="experience">Weave into Work Experience bullet</option>
                        <option value="project">Weave into a Project bullet</option>
                        <option value="skills_only">Add to Skills section only</option>
                      </select>
                      <input
                        type="text"
                        value={cur.context}
                        onChange={(e) => setSkill(item.skill, { context: e.target.value })}
                        placeholder={
                          cur.target ? `Where/how? e.g. ${cur.target}` : `How did you use ${item.skill}? (optional)`
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Experience & Ownership Prompts */}
      {audit.experience_prompts.length > 0 && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold">
            <Briefcase className="h-4 w-4 text-accent" /> Experience &amp; ownership details
          </h4>
          {audit.experience_prompts.map((p) => (
            <label key={p.id} className="block space-y-1">
              <span className="text-xs font-medium text-foreground">{p.label}</span>
              <p className="text-xs text-muted">{p.question}</p>
              <textarea
                rows={2}
                value={expAnswers[p.id] ?? ""}
                onChange={(e) => setExpAnswers((prev) => ({ ...prev, [p.id]: e.target.value }))}
                placeholder={p.placeholder || "Type only real experience/ownership you want included (or leave blank)..."}
                className={INPUT_CLS}
              />
            </label>
          ))}
        </div>
      )}

      {/* Project Prompts */}
      {audit.project_prompts.length > 0 && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold">
            <FolderGit2 className="h-4 w-4 text-accent" /> Projects alignment
          </h4>
          {audit.project_prompts.map((p) => (
            <div key={p.id} className="space-y-1.5 rounded-lg border border-border/70 bg-surface-2/30 p-3">
              <p className="text-xs font-semibold text-foreground">{p.target_project}</p>
              <p className="text-xs text-muted">{p.question}</p>
              {p.suggestion && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">Suggestion: {p.suggestion}</p>
              )}
              <textarea
                rows={2}
                value={projAnswers[p.id] ?? ""}
                onChange={(e) => setProjAnswers((prev) => ({ ...prev, [p.id]: e.target.value }))}
                placeholder="Describe real project details/tech to highlight or add a side project (optional)..."
                className={INPUT_CLS}
              />
            </div>
          ))}
        </div>
      )}

      {/* Certifications & Metrics */}
      {(audit.cert_suggestions.length > 0 || audit.metric_prompts.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {audit.cert_suggestions.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface p-4">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <Award className="h-4 w-4 text-accent" /> Certifications / Courses
              </h4>
              {audit.cert_suggestions.map((c) => (
                <label
                  key={c.name}
                  className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/70 p-2.5 text-xs hover:bg-surface-2/40"
                >
                  <input
                    type="checkbox"
                    checked={!!selectedCerts[c.name]}
                    onChange={(e) => setSelectedCerts((prev) => ({ ...prev, [c.name]: e.target.checked }))}
                    className="mt-0.5 accent-accent"
                  />
                  <span>
                    <strong className="block text-foreground">{c.name}</strong>
                    <span className="text-muted">{c.question || c.why}</span>
                  </span>
                </label>
              ))}
              <input
                type="text"
                value={customCert}
                onChange={(e) => setCustomCert(e.target.value)}
                placeholder="Add any completed/ongoing cert (comma-separated)"
                className={INPUT_CLS}
              />
            </div>
          )}

          {audit.metric_prompts.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface p-4">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <Gauge className="h-4 w-4 text-accent" /> Real impact numbers
              </h4>
              {audit.metric_prompts.map((m, idx) => (
                <div key={idx} className="space-y-1 rounded-lg border border-border/70 p-2.5">
                  <p className="line-clamp-2 text-[11px] italic text-muted">&ldquo;{m.bullet}&rdquo;</p>
                  <p className="text-xs font-medium text-foreground">{m.question}</p>
                  <input
                    type="text"
                    value={metricAnswers[idx] ?? ""}
                    onChange={(e) => setMetricAnswers((prev) => ({ ...prev, [idx]: e.target.value }))}
                    placeholder="e.g. 35% faster LCP, 20k users (optional)"
                    className={INPUT_CLS}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Extra context */}
      <div className="rounded-xl border border-border bg-surface p-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-foreground">Anything else we should highlight for this job? (optional)</span>
          <input
            type="text"
            value={customNotes}
            onChange={(e) => setCustomNotes(e.target.value)}
            placeholder="e.g. Built a similar multi-tenant portal, or open to relocating immediately..."
            className={INPUT_CLS}
          />
        </label>
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-2/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={saveToMaster}
            onChange={(e) => setSaveToMaster(e.target.checked)}
            disabled={!hasConfirmedAnything || submitting}
            className="accent-accent"
          />
          <span>Also save confirmed skills/projects/certs to my Master Resume</span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" disabled={submitting} onClick={onSkipAndGenerate}>
            Tailor as-is
          </Button>
          <Button
            size="md"
            variant="primary"
            loading={submitting}
            onClick={() => onGenerate(buildConfirmations(), saveToMaster)}
          >
            <Sparkles className="h-4 w-4" />
            Generate tailored resume
            <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold">0 extra coins</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
