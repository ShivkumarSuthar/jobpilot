"use client";

import { AlertTriangle, ArrowUpDown, Check, Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { TailorAuditState, TailorConfirmations, TailoredResume } from "@/lib/types";
import { Select } from "@/components/Select";

type Placement = "experience" | "project" | "skills_only" | "learning";

export function TailorPostFixPanel({
  resume,
  auditState,
  refining,
  onRefine,
}: {
  resume: TailoredResume;
  auditState?: TailorAuditState | null;
  refining: boolean;
  onRefine: (updates: TailorConfirmations, saveToMaster: boolean) => void;
}) {
  // Combine missing keywords from deterministic coverage + AI notes.not_claimed
  const rawMissing = [
    ...(auditState?.coverage?.missing ?? []),
    ...(resume.notes?.not_claimed ?? []),
  ];
  const missingList = Array.from(
    new Map(rawMissing.map((x) => [x.trim().toLowerCase(), x.trim()])).values(),
  ).filter(Boolean);

  const warnings = auditState?.audit?.warnings ?? [];
  const refinementsLeft = auditState?.refinements_left ?? 3;

  const [picked, setPicked] = useState<Record<string, { placement: Placement; context: string }>>({});
  const [note, setNote] = useState("");
  const [layoutPref, setLayoutPref] = useState<"keep" | "hybrid_projects_first" | "auto">("keep");
  const [saveToMaster, setSaveToMaster] = useState(true);

  if (missingList.length === 0 && warnings.length === 0) return null;

  function toggleSkill(skill: string) {
    setPicked((prev) => {
      if (prev[skill]) {
        const next = { ...prev };
        delete next[skill];
        return next;
      }
      return { ...prev, [skill]: { placement: "experience", context: "" } };
    });
  }

  const pickedNames = Object.keys(picked);
  const hasUpdates = pickedNames.length > 0 || note.trim().length > 0 || layoutPref !== "keep";

  function submit() {
    if (!hasUpdates) return;
    const updates: TailorConfirmations = {
      ...(layoutPref !== "keep" ? { strategy: layoutPref } : {}),
      confirmed_skills: pickedNames.map((skill) => ({
        skill,
        placement: picked[skill].placement,
        context: picked[skill].context.trim() || undefined,
      })),
      custom_notes: note.trim() || undefined,
    };
    onRefine(updates, saveToMaster);
    setPicked({});
    setNote("");
    setLayoutPref("keep");
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <span className="text-sm font-semibold text-foreground">
            Quick update — fix missing keywords &amp; warnings
          </span>
        </div>
        <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-medium text-muted ring-1 ring-border">
          {refinementsLeft > 0 ? `${refinementsLeft} free update${refinementsLeft > 1 ? "s" : ""} left` : "1 spark per update"}
        </span>
      </div>

      {warnings.length > 0 && (
        <ul className="space-y-1 text-xs text-muted">
          {warnings.map((w, i) => (
            <li key={i}>• {w}</li>
          ))}
        </ul>
      )}

      {missingList.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted">
            Tap any missing skill you actually have — we&apos;ll weave it directly into your resume bullets &amp; update JD match:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {missingList.map((skill) => {
              const on = !!picked[skill];
              return (
                <button
                  key={skill}
                  type="button"
                  onClick={() => toggleSkill(skill)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    on
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-border bg-surface text-foreground hover:border-foreground/40"
                  }`}
                >
                  {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 text-muted" />}
                  {skill}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {pickedNames.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-border/70 bg-surface p-2.5">
          {pickedNames.map((skill) => (
            <div key={skill} className="grid items-center gap-2 sm:grid-cols-[110px_155px_1fr]">
              <span className="truncate text-xs font-semibold text-foreground">{skill}</span>
              <Select
                value={picked[skill].placement}
                onChange={(e) =>
                  setPicked((prev) => ({ ...prev, [skill]: { ...prev[skill], placement: e.target.value as Placement } }))
                }
                className="focus-ring rounded-md border border-border bg-background px-2 py-1 text-xs"
              >
                <option value="experience">In Experience bullet</option>
                <option value="project">In Project bullet</option>
                <option value="skills_only">Skills only</option>
                <option value="learning">Learning (Summary)</option>
              </Select>
              <input
                type="text"
                value={picked[skill].context}
                onChange={(e) =>
                  setPicked((prev) => ({ ...prev, [skill]: { ...prev[skill], context: e.target.value } }))
                }
                placeholder="Where/how you used it (optional)..."
                className="focus-ring rounded-md border border-border bg-background px-2.5 py-1 text-xs"
              />
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a project, cert, metric (e.g. 'Built Docker setup' or '40% faster load')..."
          className="focus-ring flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-foreground placeholder:text-muted/70"
        />
        <button
          type="button"
          onClick={() =>
            setLayoutPref((cur) =>
              cur === "keep"
                ? resume.layout === "projects_first"
                  ? "auto"
                  : "hybrid_projects_first"
                : "keep",
            )
          }
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            layoutPref !== "keep"
              ? "border-accent bg-accent/12 text-foreground"
              : "border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
          {layoutPref === "hybrid_projects_first"
            ? "Switch: Projects first"
            : layoutPref === "auto"
              ? "Switch: Experience first"
              : resume.layout === "projects_first"
                ? "Put Experience first"
                : "Put Projects first"}
        </button>
      </div>

      {hasUpdates && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={saveToMaster}
              onChange={(e) => setSaveToMaster(e.target.checked)}
              className="accent-accent"
            />
            <span>Save added skills/projects to Master Resume</span>
          </label>
          <Button size="sm" variant="primary" loading={refining} onClick={submit}>
            <Sparkles className="h-3.5 w-3.5" />
            Apply updates to resume
          </Button>
        </div>
      )}
    </div>
  );
}
