"use client";

/* The tailored resume, inside the job's Resume tab. Built to answer three questions with as little as possible on
   screen: is it ready (status line), what changed (highlighted on the resume itself, the full before -> after list
   in its own view) and what now (Download PDF / Apply). Below the status line, three views of one resume:
   Resume (read + edit), Fix gaps (what the job asks that isn't shown) and Changes (before -> now). Never another page.
   Every "change" is computed here by comparing the master resume with the tailored one; keywords come from the
   tailor's own notes, and the skills it refused to claim become yes/no questions. */
import { ChevronDown, Loader2, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { FixSteps, uniq } from "@/components/FixSteps";
import { RESUME_TEMPLATES } from "@/components/ResumeDocument";
import { StrongerSteps } from "@/components/StrongerSteps";
import { useToast } from "@/components/Toast";
import { Button, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { MY_DESIGN, myDesignDesc, useResumeFileKind } from "@/lib/myDesign";
import type { PdfLook, ResumeIssue, TailorCoverage, TailoredResume } from "@/lib/types";

type Change = { key: string; section: string; sub: string; before: string; after: string };
type View = "resume" | "gaps" | "changes";

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function has(text: string, kw: string) {
  return new RegExp(`(^|[^a-z0-9])${esc(kw.toLowerCase())}([^a-z0-9]|$)`).test(text.toLowerCase());
}

function flatSkills(r: TailoredResume) {
  return r.skills.flatMap((g) => g.items).filter(Boolean);
}

/** Before -> after, only where the text really differs. Keys match the lines of the sheet below. */
function diff(master: TailoredResume | null, t: TailoredResume): Change[] {
  const out: Change[] = [];
  const add = (key: string, section: string, sub: string, before: string, after: string) => {
    if (norm(before) !== norm(after)) out.push({ key, section, sub, before, after });
  };
  const m = master;
  add("headline", "Headline", "Top title", m?.headline ?? "", t.headline);
  add("summary", "Summary", "Top intro", m?.summary ?? "", t.summary);
  const used = new Set<number>();
  t.experience.forEach((e, i) => {
    let j = (m?.experience ?? []).findIndex((x, k) => !used.has(k) && !!e.company && norm(x.company) === norm(e.company));
    if (j < 0 && m?.experience[i] && !used.has(i)) j = i;
    if (j >= 0) used.add(j);
    const before = j >= 0 ? m!.experience[j].bullets : [];
    for (let b = 0; b < Math.max(before.length, e.bullets.length); b++)
      add(`exp-${i}-${b}`, `${e.company || e.title} · Bullet ${b + 1}`, "Experience", before[b] ?? "", e.bullets[b] ?? "");
  });
  const usedP = new Set<number>();
  t.projects.forEach((p, i) => {
    const j = (m?.projects ?? []).findIndex((x, k) => !usedP.has(k) && norm(x.name) === norm(p.name));
    if (j >= 0) usedP.add(j);
    const before = j >= 0 ? m!.projects[j].bullets : [];
    for (let b = 0; b < Math.max(before.length, p.bullets.length); b++)
      add(`proj-${i}-${b}`, `${p.name} · Bullet ${b + 1}`, "Project", before[b] ?? "", p.bullets[b] ?? "");
  });
  if (m) add("skills", "Skills", "Skills block", flatSkills(m).join(", "), flatSkills(t).join(", "));
  return out;
}

function why(c: Change, keywords: string[]) {
  const added = keywords.filter((k) => has(c.after, k) && !has(c.before, k));
  if (!c.before.trim()) return { chip: "Added", note: added.length ? `Brings in ${added.join(", ")}.` : "New line from your own experience." };
  if (!c.after.trim()) return { chip: "Removed", note: "Less relevant here, so it made room for what is." };
  if (c.key === "skills" && norm([...c.before.split(", ")].sort().join()) === norm([...c.after.split(", ")].sort().join()))
    return { chip: "Reordered", note: "The job's must-haves moved to the front." };
  if (added.length) return { chip: `+${added.length} keyword${added.length > 1 ? "s" : ""}`, note: added.join(", ") };
  return { chip: "Reworded", note: "Same facts, in this job's language." };
}

/** Highlight the job's keywords inside a text. */
function Hl({ text, keywords }: { text: string; keywords: string[] }) {
  const ks = keywords.filter((k) => k.trim().length > 1).sort((a, b) => b.length - a.length);
  if (!ks.length || !text) return <>{text}</>;
  const re = new RegExp(`(${ks.map(esc).join("|")})`, "gi");
  return (
    <>
      {text.split(re).map((part, i) =>
        ks.some((k) => k.toLowerCase() === part.toLowerCase()) ? (
          <span key={i} className="rounded-[4px] bg-[var(--btn-fill)] px-[5px] py-px font-semibold">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}


export function TailorResult({
  jobId,
  resume,
  master,
  coverage,
  issues = [],
  refinementsLeft,
  refining,
  applyUrl,
  onApply,
  onSaved,
  onRefine,
  onRerun,
}: {
  jobId: number;
  resume: TailoredResume;
  master: TailoredResume | null;
  coverage: TailorCoverage | null;
  issues?: ResumeIssue[];
  refinementsLeft: number;
  refining: boolean;
  applyUrl: string;
  onApply: () => void;
  onSaved: (r: TailoredResume, coverage?: TailorCoverage | null) => void;
  onRefine: (note: string) => Promise<boolean>;
  onRerun: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<TailoredResume>(resume);
  const [shownFrom, setShownFrom] = useState(resume);
  if (shownFrom !== resume) {
    setShownFrom(resume); // a refine or re-run brought a new version
    setDraft(resume);
  }
  const [dirty, setDirty] = useState(0);
  const [saving, setSaving] = useState(false);
  const [view, setViewState] = useState<View>(() => {
    if (typeof window === "undefined") return "resume";
    const v = new URLSearchParams(window.location.search).get("view");
    return v === "gaps" || v === "changes" ? v : "resume";
  });

  // The open view lives in the address too (/jobs/12?tab=resume&view=gaps), so a refresh or a shared link lands on it.
  function setView(v: View) {
    setViewState(v);
    const u = new URL(window.location.href);
    if (v === "resume") u.searchParams.delete("view");
    else u.searchParams.set("view", v);
    window.history.replaceState(window.history.state, "", u);
  }

  const keywords = useMemo(() => resume.notes?.keywords_used ?? [], [resume]);
  const changes = useMemo(() => diff(master, resume), [master, resume]);
  const before = coverage?.before_pct ?? null;
  const serious = issues.filter((i) => i.severity !== "low").length;
  const blocking = issues.filter((i) => i.severity === "high").length;
  // Proven match: a keyword counts fully only where a job/project line shows it. Never 100% while a recruiter
  // would still find something wrong.
  const rawAfter = coverage?.proven_pct ?? coverage?.after_pct ?? null;
  const after = rawAfter !== null && serious > 0 ? Math.min(rawAfter, 95) : rawAfter;
  const gapSkills = resume.notes?.not_claimed ?? [];
  const gapWork = resume.notes?.not_shown ?? [];
  const gaps = useMemo(() => uniq([...gapSkills, ...gapWork]).length, [gapSkills, gapWork]);
  const toFix = gaps + issues.length;
  const fitWarning = resume.notes?.fit_warning ?? "";
  const shortlistTip = resume.notes?.shortlist_tip ?? "";

  async function refineThenShow(note: string) {
    const ok = await onRefine(note);
    if (ok) {
      setView("resume"); // see what the refine changed, highlighted on the sheet
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    return ok;
  }

  // Edits on the sheet save themselves a moment after the last change.
  // (refs, so a parent re-render never restarts or repeats the save)
  const latest = useRef({ draft, onSaved, toast });
  useEffect(() => {
    latest.current = { draft, onSaved, toast };
  });
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(async () => {
      setSaving(true);
      try {
        const r = await api.saveJobResume(jobId, latest.current.draft);
        setShownFrom(r.tailored_resume);
        latest.current.onSaved(r.tailored_resume, r.coverage); // the edit re-counts the match score
      } catch (e) {
        latest.current.toast(e instanceof Error ? e.message : "Could not save your edit", "error");
      } finally {
        setSaving(false);
      }
    }, 900);
    return () => clearTimeout(t);
  }, [dirty, jobId]);

  function edit(fn: (r: TailoredResume) => TailoredResume) {
    setDraft((d) => fn(structuredClone(d)));
    setDirty((n) => n + 1);
  }


  return (
    <div className="flex flex-col gap-4 pb-28 sm:pb-0">
      {/* 1. Is it ready? + what now */}
      <section
        className="flex flex-col gap-3.5 rounded-[18px] border border-[var(--line)] p-4 sm:flex-row sm:items-center sm:justify-between"
        style={{ background: "linear-gradient(135deg, var(--mint) 0%, var(--surface) 70%)" }}
      >
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            {blocking > 0 ? (
              <button type="button" onClick={() => setView("gaps")} className="rounded-full bg-warning-soft px-3 py-1 text-[13px] font-bold text-warning hover:underline">
                ⚠ {blocking} must-fix before sending
              </button>
            ) : (
              <span className="rounded-full bg-[var(--deep)] px-3 py-1 text-[13px] font-bold text-white">✓ Ready to send</span>
            )}
            {before !== null && after !== null && (
              <span className="text-[14px] font-semibold" title="Job keywords, counted fully only where a job or project line shows them">
                Proven match {before}% → <span className={serious ? "text-warning" : "text-success"}>{after}%</span>
              </span>
            )}
            <span className="text-[12.5px] font-medium text-[var(--muted)]">· {saving ? "Saving…" : "✓ Saved"}</span>
          </p>
          {/* A count you can read in a second, not the AI's keyword-stuffed sentence (that one opens the Changes view) */}
          <p className="mt-1.5 text-[13.5px]">
            {changes.length > 0 ? `${changes.length} line${changes.length > 1 ? "s" : ""} changed` : "No lines changed"}
            {keywords.length > 0 && ` · ${keywords.length} job keyword${keywords.length > 1 ? "s" : ""} added`}
            {changes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setView("changes");
                  document.getElementById("tr-tab-changes")?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
                className="ml-2 font-semibold underline-offset-2 hover:underline"
              >
                See changes →
              </button>
            )}
          </p>
        </div>
        <div className="hidden shrink-0 items-center gap-2 sm:flex">
          <DownloadButton resume={draft} />
          <a href={applyUrl} target="_blank" rel="noopener noreferrer" onClick={onApply} className={buttonClass("secondary", "md")}>
            Apply ↗
          </a>
          <RetailorButton onClick={onRerun} />
        </div>
      </section>

      {/* 2. Three views of the same resume: read & edit it, fix what's missing, see what changed */}
      <SubTabs
        view={view}
        setView={setView}
        tabs={[
          { id: "resume", label: "Resume" },
          { id: "gaps", label: "Fix", badge: toFix ? String(toFix) : "✓", warn: toFix > 0 },
          { id: "changes", label: "Changes", badge: changes.length ? String(changes.length) : undefined },
        ]}
      />

      {/* Resume: the sheet itself, changed lines marked, click any text to edit */}
      <div role="tabpanel" id="tr-panel-resume" aria-labelledby="tr-tab-resume" hidden={view !== "resume"}>
        {serious > 0 ? (
          <button
            type="button"
            onClick={() => setView("gaps")}
            className="mb-3 flex w-full items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] bg-warning-soft px-3.5 py-2.5 text-left text-[13.5px] hover:border-[var(--border-strong)]"
          >
            <span>
              <b>{serious} problem{serious > 1 ? "s" : ""}</b> a recruiter would notice: {issues.filter((i) => i.severity !== "low").slice(0, 2).map((i) => i.title).join(" · ")}
              {serious > 2 ? " …" : ""}
            </span>
            <span className="shrink-0 font-semibold whitespace-nowrap">Fix →</span>
          </button>
        ) : gaps > 0 && (
          <button
            type="button"
            onClick={() => setView("gaps")}
            className="mb-3 flex w-full items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] bg-warning-soft px-3.5 py-2.5 text-left text-[13.5px] hover:border-[var(--border-strong)]"
          >
            <span>
              <b>{gaps} thing{gaps > 1 ? "s" : ""}</b> the job asks for {gaps > 1 ? "aren't" : "isn't"} on your resume. Know any? Add {gaps > 1 ? "them" : "it"} for a better match.
            </span>
            <span className="shrink-0 font-semibold whitespace-nowrap">Fix gaps →</span>
          </button>
        )}
        <p className="mb-2 text-[12.5px] text-[var(--muted)]">Click any text to edit. It saves by itself.</p>
        <Sheet resume={draft} edit={edit} />
      </div>

      {/* Fix gaps: what the job asks for that the resume doesn't show. Stays mounted so ticks survive a tab switch. */}
      <div role="tabpanel" id="tr-panel-gaps" aria-labelledby="tr-tab-gaps" hidden={view !== "gaps"} className={`${view === "gaps" ? "flex" : "hidden"} flex-col gap-3`}>
        {fitWarning && <p className="rounded-[14px] bg-warning-soft px-3.5 py-2.5 text-[13.5px] text-warning">⚠ {fitWarning}</p>}
        <FixSteps
          key={`${issues.map((x) => x.title).join("|")}#${gapSkills.join("|")}#${gapWork.join("|")}`} /* new findings start a fresh walk-through */
          jobId={jobId}
          resume={resume}
          issues={issues}
          score={after}
          refinementsLeft={refinementsLeft}
          refining={refining}
          onRefine={refineThenShow}
        />
        <StrongerSteps key={resume.summary /* a new resume asks fresh questions */} jobId={jobId} refining={refining} onRefine={refineThenShow} />
        {shortlistTip && (
          <p className="rounded-[14px] border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[13.5px]">
            <b>Tip to get shortlisted:</b> {shortlistTip}
          </p>
        )}
      </div>

      {/* Changes: every line before -> now, with why */}
      <div role="tabpanel" id="tr-panel-changes" aria-labelledby="tr-tab-changes" hidden={view !== "changes"}>
        {resume.notes?.changes && <p className="mb-3 rounded-[14px] bg-[var(--panel)] px-3.5 py-2.5 text-[13.5px] leading-[1.55]">{resume.notes.changes}</p>}
        {changes.length > 0 ? (
          <ChangesTable changes={changes} keywords={keywords} hasMaster={!!master} />
        ) : (
          <p className="rounded-[14px] bg-[var(--panel)] p-4 text-[13.5px] text-[var(--muted)]">Nothing differs from your master resume yet.</p>
        )}
      </div>

      {/* phone: the two actions stay in reach */}
      <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-20 flex gap-2 border-t border-[var(--line)] bg-[var(--surface)] px-4 py-3 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] sm:hidden">
        <DownloadButton resume={draft} className="flex-1" up />
        <a href={applyUrl} target="_blank" rel="noopener noreferrer" onClick={onApply} className={buttonClass("secondary", "md", "flex-1 justify-center")}>
          Apply ↗
        </a>
        <RetailorButton onClick={onRerun} />
      </div>
    </div>
  );
}

/** Underline tabs inside the Resume tab (the job page's own tabs are pills, so the two levels don't look alike).
    Phones: three equal columns. Arrow keys move between them. */
function SubTabs({
  view,
  setView,
  tabs,
}: {
  view: View;
  setView: (v: View) => void;
  tabs: { id: View; label: string; badge?: string; warn?: boolean }[];
}) {
  function onKey(e: KeyboardEvent, i: number) {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = tabs[(i + d + tabs.length) % tabs.length].id;
    setView(next);
    document.getElementById(`tr-tab-${next}`)?.focus();
  }
  return (
    <div role="tablist" aria-label="Tailored resume" className="grid grid-cols-3 border-b border-[var(--line)] sm:flex sm:gap-6">
      {tabs.map((t, i) => {
        const on = view === t.id;
        return (
          <button
            key={t.id}
            id={`tr-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`tr-panel-${t.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => setView(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`focus-ring -mb-px inline-flex items-center justify-center gap-1.5 border-b-[2.5px] px-1 pt-1 pb-2.5 text-[14px] font-semibold transition-colors ${
              on ? "border-[var(--ink)] text-[var(--ink)]" : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {t.label}
            {t.badge && (
              <span
                className={`rounded-full px-1.5 py-px text-[11px] font-bold tabular-nums ${
                  t.warn ? "bg-warning-soft text-warning" : t.badge === "✓" ? "bg-success-soft text-success" : "bg-[var(--surface-2)] text-[var(--muted)]"
                }`}
              >
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Download PDF: the template is picked right here, and the file downloads straight away. Made on the server
    (agent/pdf.py): real selectable text, so ATS parsers read it, no print dialog. */
function DownloadButton({ resume, className = "", up = false }: { resume: TailoredResume; className?: string; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  // One click downloads in the look used last time (Classic at first); the ▾ beside it changes the look
  const [tpl, setTpl] = useState<PdfLook>(() => {
    try {
      const v = localStorage.getItem("applyalter:pdf-template");
      return v === MY_DESIGN.id || RESUME_TEMPLATES.some((t) => t.id === v) ? (v as PdfLook) : "classic";
    } catch {
      return "classic";
    }
  });
  // My design shows only when a Word or PDF resume was uploaded
  const fileKind = useResumeFileKind();
  const look = tpl === MY_DESIGN.id && fileKind === null ? "classic" : tpl;
  async function download(template: PdfLook) {
    setOpen(false);
    setTpl(template);
    try {
      localStorage.setItem("applyalter:pdf-template", template);
    } catch {
      /* ignore */
    }
    setBusy(true);
    try {
      const { blob, filename } = await api.downloadResumePdf(resume, template);
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), { href: url, download: filename });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not make the PDF", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`relative ${className}`}>
      <div className="flex w-full">
        <Button variant="primary" className="flex-1 justify-center !rounded-r-none" loading={busy} onClick={() => download(look)}>
          Download PDF
        </Button>
        <Button
          variant="primary"
          aria-label={`Change look (now ${look === MY_DESIGN.id ? MY_DESIGN.name : RESUME_TEMPLATES.find((t) => t.id === look)?.name})`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="!rounded-l-none border-l border-white/25 !px-2.5"
        >
          <ChevronDown className="h-4 w-4" />
        </Button>
      </div>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            className={`absolute right-0 z-40 w-[260px] rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-lg)] ${up ? "bottom-full mb-2" : "top-full mt-2"} max-sm:left-0`}
          >
            <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">Pick a look</p>
            {fileKind && (
              <button
                type="button"
                onClick={() => download(MY_DESIGN.id)}
                title={myDesignDesc(fileKind)}
                className="block w-full rounded-[10px] px-2.5 py-2 text-left hover:bg-[var(--surface-2)]"
              >
                <span className="block text-[13.5px] font-semibold">
                  {MY_DESIGN.name}
                  {look === MY_DESIGN.id && <span className="ml-1.5 text-[11.5px] font-medium text-[var(--muted)]">· last used</span>}
                </span>
                <span className="block text-[12px] text-[var(--muted)]">{MY_DESIGN.tag}</span>
              </button>
            )}
            {RESUME_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => download(t.id)}
                className="block w-full rounded-[10px] px-2.5 py-2 text-left hover:bg-[var(--surface-2)]"
              >
                <span className="block text-[13.5px] font-semibold">
                  {t.name}
                  {t.id === look && <span className="ml-1.5 text-[11.5px] font-medium text-[var(--muted)]">· last used</span>}
                </span>
                <span className="block text-[12px] text-[var(--muted)]">{t.tag}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Start over from the master resume. The coin confirm comes from the page, so a stray tap costs nothing. */
function RetailorButton({ onClick }: { onClick: () => void }) {
  return (
    <Button aria-label="Re-tailor from scratch" title="Re-tailor from scratch · uses sparks" onClick={onClick} className="!px-3">
      <RotateCcw className="h-4 w-4" />
    </Button>
  );
}

function ChangesTable({ changes, keywords, hasMaster }: { changes: Change[]; keywords: string[]; hasMaster: boolean }) {
  return (
    <div className="mb-3 overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)]">
      {!hasMaster && (
        <p className="m-3 rounded-[10px] bg-warning-soft px-3 py-2 text-[12.5px] text-warning">
          Your master resume isn&apos;t saved in structured form yet, so every line shows as new.
        </p>
      )}
      <table className="w-full border-collapse text-left text-[13px] leading-[1.5]">
        <thead className="hidden sm:table-header-group">
          <tr>
            {[
              ["18%", "Section"],
              ["30%", "Before"],
              ["34%", "Now"],
              ["18%", "Why"],
            ].map(([w, l]) => (
              <th key={l} style={{ width: w }} className="border-b border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[11px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase">
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {changes.map((c) => {
            const w = why(c, keywords);
            return (
              <tr key={c.key} className="block border-b border-[var(--line)] px-3.5 py-2.5 last:border-b-0 sm:table-row sm:p-0">
                <Td col="Section">
                  <span className="font-bold text-[var(--ink)]">{c.section}</span>
                  <span className="block text-[11.5px] text-[var(--muted)]">{c.sub}</span>
                </Td>
                <Td col="Before" className="text-[var(--muted)]">
                  {c.before || <em>Not there</em>}
                </Td>
                <Td col="Now">{c.after ? <Hl text={c.after} keywords={keywords} /> : <em className="text-[var(--muted)]">Removed</em>}</Td>
                <Td col="Why">
                  <span className="inline-flex rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-success">{w.chip}</span>
                  <span className="mt-0.5 block text-[11.5px] text-[var(--muted)]">{w.note}</span>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Td({ col, className = "", children }: { col: string; className?: string; children: ReactNode }) {
  return (
    <td className={`block py-1 align-top sm:table-cell sm:border-b sm:border-[var(--line)] sm:px-3.5 sm:py-3 [tr:last-child>&]:border-b-0 ${className}`}>
      <span className="text-[11px] font-bold text-[var(--muted)] uppercase sm:hidden">{col}: </span>
      {children}
    </td>
  );
}

/** One piece of resume text you can click and edit in place. Saved on blur. */
function Ed({ value, onChange, className = "", label }: { value: string; onChange: (v: string) => void; className?: string; label: string }) {
  return (
    <span
      key={value}
      role="textbox"
      aria-label={label}
      contentEditable
      suppressContentEditableWarning
      onBlur={(e) => {
        const v = e.currentTarget.innerText.replace(/\s+/g, " ").trim();
        if (v !== value.trim()) onChange(v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={`cursor-text rounded-[3px] outline-none hover:bg-black/[0.04] focus:bg-[#fff7e3] focus:ring-1 focus:ring-[#e1e4ea] ${className}`}
    >
      {value}
    </span>
  );
}

function SheetH({ children }: { children: ReactNode }) {
  return <p className="mt-4 mb-2 border-b border-[#e1e4ea] pb-1 text-[11px] font-bold tracking-[0.08em] text-[#151a23] uppercase">{children}</p>;
}

/** The resume as a paper sheet, clean like the PDF. Every text editable; what changed lives in the Changes view. */
function Sheet({
  resume: r,
  edit,
}: {
  resume: TailoredResume;
  edit: (fn: (r: TailoredResume) => TailoredResume) => void;
}) {
  const contact = [r.contact.location, r.contact.email, r.contact.phone, ...r.contact.links].filter(Boolean).join(" · ");
  const bullet = (list: "experience" | "projects", i: number, b: number) => (v: string) =>
    edit((d) => {
      const bs = d[list][i].bullets;
      if (v) bs[b] = v;
      else bs.splice(b, 1);
      return d;
    });
  return (
    <div className="rounded-[16px] border border-[var(--line)] bg-white px-[18px] py-5 text-[14px] leading-[1.56] text-[#151a23] shadow-[0_8px_24px_rgba(36,65,74,0.08)] sm:px-[34px] sm:py-[30px]">
      <h3 className="text-[22px] font-bold">
        <Ed label="Name" value={r.name} onChange={(v) => edit((d) => ({ ...d, name: v }))} />
      </h3>
        <Ed label="Headline" className="block text-[13.5px] font-semibold" value={r.headline} onChange={(v) => edit((d) => ({ ...d, headline: v }))} />
      {contact && <p className="mt-0.5 text-[12.5px] text-[#5b6474]">{contact}</p>}

      {r.summary && (
        <>
          <SheetH>Summary</SheetH>
            <Ed label="Summary" className="block" value={r.summary} onChange={(v) => edit((d) => ({ ...d, summary: v }))} />
        </>
      )}

      {r.experience.length > 0 && (
        <>
          <SheetH>Experience</SheetH>
          {r.experience.map((e, i) => (
            <div key={i} className={i ? "mt-3" : ""}>
              <p>
                <strong>
                  {e.title}
                  {e.company ? ` · ${e.company}` : ""}
                </strong>
                {(e.start || e.end) && ` (${[e.start, e.end].filter(Boolean).join(" – ")})`}
              </p>
              <ul className="mt-1.5 ml-[18px] list-disc">
                {e.bullets.map((b, j) => (
                  <li key={j}>
                      <Ed label={`${e.company} bullet ${j + 1}`} value={b} onChange={bullet("experience", i, j)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}

      {r.projects.length > 0 && (
        <>
          <SheetH>Projects</SheetH>
          {r.projects.map((p, i) => (
            <div key={i} className={i ? "mt-3" : ""}>
              <p>
                <strong>{p.name}</strong>
                {p.tech.length > 0 && ` · ${p.tech.join(", ")}`}
              </p>
              <ul className="mt-1.5 ml-[18px] list-disc">
                {p.bullets.map((b, j) => (
                  <li key={j}>
                      <Ed label={`${p.name} bullet ${j + 1}`} value={b} onChange={bullet("projects", i, j)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}

      {r.skills.length > 0 && (
        <>
          <SheetH>Skills</SheetH>
            {r.skills.map((g, i) => (
              <span key={i} className="block">
                {g.group && <strong>{g.group}: </strong>}
                <Ed
                  label={`${g.group || "Skills"} list`}
                  value={g.items.join(" · ")}
                  onChange={(v) =>
                    edit((d) => {
                      d.skills[i].items = v.split(/\s*[·,]\s*/).filter(Boolean);
                      return d;
                    })
                  }
                />
              </span>
            ))}
        </>
      )}

      {r.education.length > 0 && (
        <>
          <SheetH>Education</SheetH>
          {r.education.map((e, i) => (
            <p key={i}>{[e.degree, e.school, e.year].filter(Boolean).join(" · ")}</p>
          ))}
        </>
      )}
      {r.certifications.length > 0 && (
        <>
          <SheetH>Certifications</SheetH>
          <p>{r.certifications.join(" · ")}</p>
        </>
      )}
      {r.other_sections.map((s, i) => (
        <div key={i}>
          <SheetH>{s.title}</SheetH>
          <p>{s.items.join(" · ")}</p>
        </div>
      ))}
    </div>
  );
}

/** While the tailor runs (about half a minute). The steps follow the real pipeline; the last one waits for the server. */
export function TailorRunning({ company }: { company: string }) {
  const steps = [
    "Read job requirements & core keywords",
    "Matched against your master resume proof",
    "Rewrote summary, bullets & skill order",
    "Verified zero invented claims & built comparison",
  ];
  const [cur, setCur] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setCur((c) => Math.min(c + 1, steps.length - 1)), 6000);
    return () => clearInterval(t);
  }, [steps.length]);
  return (
    <section className="mx-auto my-3 w-full max-w-[720px] rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5" aria-live="polite">
      <div className="mb-3.5">
        <h2 className="text-[25px] leading-[1.15] font-semibold">Tailoring your resume now…</h2>
        <p className="mt-1 text-[13.5px] text-[var(--muted)]">
          Aligning your master resume with {company ? `${company}'s` : "this job's"} JD. Takes about half a minute; you can keep browsing.
        </p>
      </div>
      <div className="grid gap-2">
        {steps.map((label, i) => {
          const state = i < cur ? "done" : i === cur ? "running" : "next";
          return (
            <div
              key={label}
              className={`flex items-center gap-3 rounded-[12px] border px-3.5 py-3 text-[14px] font-semibold ${
                state === "done"
                  ? "border-transparent bg-success-soft text-success"
                  : state === "running"
                    ? "border-[var(--border-strong)] bg-[var(--panel)] text-[var(--ink)]"
                    : "border-[var(--line)] bg-[var(--background)] text-[var(--muted)]"
              }`}
            >
              <span
                className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border text-[12px] font-bold ${
                  state === "done"
                    ? "border-success bg-success text-white"
                    : state === "running"
                      ? "border-[var(--green)] bg-[var(--green)] text-white"
                      : "border-[var(--line)] bg-[var(--surface)]"
                }`}
              >
                {state === "done" ? "✓" : state === "running" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Working" /> : i + 1}
              </span>
              {label}
            </div>
          );
        })}
      </div>
    </section>
  );
}
