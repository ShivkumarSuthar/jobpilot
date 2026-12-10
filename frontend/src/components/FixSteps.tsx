"use client";

/* The Fix view of a tailored resume, one question at a time.
   Everything the rule check (backend resume_rules.py) and the tailor's notes found becomes either
     - an automatic fix (listed, untickable: the AI repairs it from facts already in the resume), or
     - one short question with tap-to-answer chips (only the person knows the answer).
   Nothing is written that the person didn't pick. One Apply sends it all as one refine. */
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import type { ResumeIssue, TailoredResume } from "@/lib/types";

type Kind = "must" | "job" | "opt";
type Step = {
  key: string;
  kind: Kind;
  q: string;
  why: string;
  chips: string[];
  multi?: boolean;
  no?: string; // the "no / skip" chip, if this question has one
  // the line sent to the AI for an answer
  fact: (picked: string[], own: string) => string;
  noFact?: string; // what "no" means for the resume, if anything
};

/** Clean AI wording into a bare label: no "(not documented...)" notes, no "I know" prefix. */
function label(s: string) {
  return s.replace(/\s*\([^)]*\)\s*/g, " ").replace(/^\s*i\s+(know|have)\s+/i, "").replace(/\s+/g, " ").trim();
}

export function uniq(list: string[]) {
  return Array.from(new Map(list.map(label).filter(Boolean).map((s) => [s.toLowerCase(), s])).values());
}

const KIND = { must: "Must fix", job: "Job asks", opt: "Optional" } as const;
const DOT = { must: "bg-danger", job: "bg-warning", opt: "bg-[var(--muted)]" } as const;
// Things a line can count. The first one found in a job's lines becomes "about how many ...?"
const COUNTABLE = /\b(dashboards?|pages?|screens?|templates?|components?|modules?|features?|apis?|endpoints?|clients?|brands?|users?|students?|customers?|projects?|apps?|websites?|reports?|tests?|bugs?)\b/i;

function buildSteps(resume: TailoredResume, issues: ResumeIssue[], dismissed: string[]): Step[] {
  const jobs = resume.experience.map((e) => e.company || e.title).filter(Boolean);
  const at = (where: string[]) => where.join(", ");
  const steps: Step[] = [];

  for (const it of issues.filter((i) => i.fix === "user")) {
    const name = it.items?.[0] ?? "this job";
    if (it.id === "role_empty" || it.id === "role_thin") {
      steps.push({
        key: `${it.id}:${name}`,
        kind: "must",
        q: it.id === "role_empty" ? `What did you mainly do at ${name}?` : `One more thing you did at ${name}?`,
        why: it.id === "role_empty" ? "It has no lines. A job with nothing under it reads as “did nothing there”." : "Every job needs at least 2 lines.",
        chips: ["Built UI screens", "Fixed bugs and UI issues", "Landing / marketing pages", "Worked on an existing product", "Built APIs / backend"],
        multi: true,
        fact: (p, own) => `At ${name} I: ${[...p, own].filter(Boolean).join("; ")}. Write 2-3 lines under ${name} from exactly this.`,
      });
    } else if (it.id === "skill_no_proof") {
      for (const sk of (it.items ?? []).slice(0, 4)) {
        steps.push({
          key: `proof:${sk}`,
          kind: it.severity === "low" ? "opt" : "must",
          q: `Where did you use ${sk}?`,
          why: "It's in Skills, but no line says where. Interviewers ask.",
          chips: [...jobs, "Side project"],
          multi: true,
          no: "Don't know it · remove",
          fact: (p, own) => `I used ${sk} at ${at([...p, own].filter(Boolean))}. Mention it in a line there.`,
          noFact: `Remove ${sk} from Skills.`,
        });
      }
    } else if (it.id === "no_numbers") {
      const role = resume.experience.find((e) => (e.company || e.title) === name);
      const hit = role?.bullets.map((b) => b.match(COUNTABLE)?.[1]).find(Boolean);
      const noun = hit ? (hit.toLowerCase().endsWith("s") ? hit.toLowerCase() : `${hit.toLowerCase()}s`) : "";
      steps.push({
        key: `num:${name}`,
        kind: "opt",
        q: noun ? `About how many ${noun} at ${name}?` : `Something you can count at ${name}?`,
        why: "Optional. One real number makes a line far more believable. A rough number is fine.",
        chips: noun ? ["3", "5+", "10+", "20+", "50+"] : [],
        no: "Not sure",
        fact: (p, own) => (noun && p[0] ? `At ${name}: about ${p[0]} ${noun}${own ? ` (${own})` : ""}.` : `At ${name}: ${own}.`) + " Put this number in the matching line.",
      });
    }
  }

  const companyChips = jobs.map((j) => `Yes, at ${j}`);
  const fromYes = (p: string[]) => p.map((x) => x.replace(/^Yes, at /, ""));
  for (const sk of uniq(resume.notes?.not_claimed ?? [])) {
    if (dismissed.includes(sk.toLowerCase())) continue;
    steps.push({
      key: `skill:${sk}`,
      kind: "job",
      q: `Have you used ${sk}?`,
      why: "The job asks for it. Only say yes if you have.",
      chips: [...companyChips, "Yes, in a side project"],
      multi: true,
      no: "No",
      fact: (p, own) => `I have used ${sk} at ${at([...fromYes(p), own].filter(Boolean))}. Add it to Skills and to a line there.`,
    });
  }
  for (const w of uniq(resume.notes?.not_shown ?? [])) {
    if (dismissed.includes(w.toLowerCase())) continue;
    steps.push({
      key: `work:${w}`,
      kind: "job",
      q: `Have you done this: ${w.charAt(0).toLowerCase()}${w.slice(1)}?`,
      why: "The job asks for it. Tap where, or add a few words on what it was.",
      chips: companyChips,
      multi: true,
      no: "No",
      fact: (p, own) => `I have done "${w}" at ${at(fromYes(p))}${own ? `: ${own}` : ""}. Write it in my own terms under that job, not copied from the job post.`,
    });
  }

  const order = { must: 0, job: 1, opt: 2 };
  return steps.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 10);
}

export function FixSteps({
  jobId,
  resume,
  issues,
  score,
  refinementsLeft,
  refining,
  onRefine,
}: {
  jobId: number;
  resume: TailoredResume;
  issues: ResumeIssue[];
  score: number | null;
  refinementsLeft: number;
  refining: boolean;
  onRefine: (note: string) => Promise<boolean>;
}) {
  // "No" to a job ask stays answered for this job, so a refine doesn't ask it again
  const storeKey = `applyalter:not-mine:${jobId}`;
  const [dismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(storeKey) ?? "[]");
    } catch {
      return [];
    }
  });
  const steps = useMemo(() => buildSteps(resume, issues, dismissed), [resume, issues, dismissed]);
  const autos = issues.filter((i) => i.fix === "ai");
  const [off, setOff] = useState<string[]>([]); // auto-fixes the person unticked
  const [showAuto, setShowAuto] = useState(false);
  const [ans, setAns] = useState<Record<string, string[] | "no" | "skip">>({}); // "skip" changes nothing; "no" may (e.g. remove a skill)
  const [own, setOwn] = useState<Record<string, string>>({});
  const [ownOpen, setOwnOpen] = useState(false);
  const [i, setI] = useState(0);
  const [finished, setFinished] = useState(steps.length === 0);
  const [extra, setExtra] = useState("");
  const cost = refinementsLeft > 0 ? "free" : "uses sparks";

  const autoOn = autos.filter((a) => !off.includes(a.title));
  const answered = steps.filter((s) => ans[s.key] === "no" ? !!s.noFact : (Array.isArray(ans[s.key]) && ans[s.key]!.length > 0) || !!own[s.key]?.trim());
  const changes = autoOn.length + answered.length + (extra.trim() ? 1 : 0);
  const left = steps.filter((s) => ans[s.key] === undefined && !own[s.key]?.trim()).length;

  if (!autos.length && !steps.length)
    return (
      <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-5 text-center">
        <p className="text-[24px]">✓</p>
        <p className="text-[15px] font-semibold">Nothing a recruiter would question</p>
        <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">Every job has its own lines, every skill has proof, the years add up.</p>
      </section>
    );

  const s = steps[i];
  const a = s ? ans[s.key] : undefined;
  const picked = Array.isArray(a) ? a : [];
  const canNext = !!s && (a !== undefined || !!own[s.key]?.trim());

  function pick(c: string) {
    if (!s) return;
    setAns((x) => {
      if (c === "no") return { ...x, [s.key]: "no" };
      const cur = Array.isArray(x[s.key]) ? (x[s.key] as string[]) : [];
      const next = s.multi ? (cur.includes(c) ? cur.filter((v) => v !== c) : [...cur, c]) : [c];
      const copy = { ...x };
      if (next.length) copy[s.key] = next;
      else delete copy[s.key];
      return copy;
    });
  }
  function go(d: number) {
    setOwnOpen(false);
    if (d > 0 && i >= steps.length - 1) setFinished(true);
    else setI((v) => Math.max(0, v + d));
  }

  async function apply() {
    const lines: string[] = [];
    if (autoOn.length)
      lines.push(
        "Fix these resume problems using ONLY facts already in the resume or master resume. Never invent a tool, number or duty, and never move a line to a different job:",
        ...autoOn.map((it) => `- ${it.title}. ${it.detail}${it.items?.length ? ` (${it.items.slice(0, 5).join("; ")})` : ""}`),
      );
    const facts = steps
      .map((st) => {
        const v = ans[st.key];
        if (v === "no") return st.noFact ?? "";
        if (v === "skip") return "";
        const p = Array.isArray(v) ? v : [];
        const o = own[st.key]?.trim() ?? "";
        return p.length || o ? st.fact(p, o) : "";
      })
      .filter(Boolean);
    if (facts.length) lines.push("The candidate's own answers (true facts; use them exactly, under the right job):", ...facts.map((f) => `- ${f}`));
    if (extra.trim()) lines.push(`Also add, from the candidate: ${extra.trim()}`);
    // remember the job asks they said no to
    const noes = steps.filter((st) => ans[st.key] === "no" && (st.key.startsWith("skill:") || st.key.startsWith("work:"))).map((st) => st.key.split(":").slice(1).join(":").toLowerCase());
    if (noes.length)
      try {
        localStorage.setItem(storeKey, JSON.stringify([...dismissed, ...noes]));
      } catch {
        /* ignore */
      }
    if (!lines.length) return;
    if (await onRefine(lines.join("\n"))) {
      setAns({});
      setOwn({});
      setExtra("");
      setI(0);
    }
  }

  return (
    <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
      <div className="flex items-center gap-2">
        <b className="text-[14.5px]">{finished ? "✓ Ready to apply" : `${left} question${left !== 1 ? "s" : ""} · about ${Math.max(1, Math.ceil(left / 4))} min`}</b>
        {score !== null && <span className="ml-auto text-[18px] font-semibold tabular-nums">{score}%</span>}
      </div>

      {autos.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setShowAuto((v) => !v)}
            aria-expanded={showAuto}
            className="mt-2.5 block w-full truncate rounded-[10px] bg-success-soft px-2.5 py-1.5 text-left text-[12.5px] font-semibold text-success"
          >
            ✓ {autoOn.length} fixed for you <span className="font-normal">· {autos.map((x) => x.title).join(", ")}</span> ▾
          </button>
          {showAuto && (
            <div className="mt-1 flex flex-col">
              {autos.map((x) => (
                <label key={x.title} className="flex cursor-pointer items-start gap-2 px-2.5 py-1 text-[13px]">
                  <input
                    type="checkbox"
                    checked={!off.includes(x.title)}
                    onChange={() => setOff((o) => (o.includes(x.title) ? o.filter((t) => t !== x.title) : [...o, x.title]))}
                    className="mt-[3px] accent-[var(--green)]"
                  />
                  <span>
                    {x.title}
                    <span className="block text-[12px] text-[var(--muted)]">{x.detail}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </>
      )}

      {steps.length > 0 && (
        <div className="mt-3 flex gap-1" aria-hidden="true">
          {steps.map((st, k) => (
            <span
              key={st.key}
              className={`h-1 flex-1 rounded-full ${
                k === i && !finished ? "bg-[var(--ink)]" : ans[st.key] === "no" || ans[st.key] === "skip" ? "bg-[var(--line)]" : ans[st.key] || own[st.key]?.trim() ? "bg-success" : "bg-[var(--surface-2)]"
              }`}
            />
          ))}
        </div>
      )}

      {finished || !s ? (
        <div className="mt-3">
          <p className="text-[14px] font-semibold">{changes ? `${changes} change${changes > 1 ? "s" : ""} ready` : "Nothing picked yet"}</p>
          <p className="text-[12.5px] text-[var(--muted)]">You&apos;ll land on your resume with each change marked.</p>
          <input
            type="text"
            value={extra}
            maxLength={600}
            onChange={(e) => setExtra(e.target.value)}
            placeholder="Anything else to add? (optional) e.g. mentored 2 junior devs"
            className="focus-ring mt-2.5 h-9 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--background)] px-3 text-[13px]"
          />
          <div className="mt-3 flex items-center gap-3">
            {steps.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => { setFinished(false); setI(steps.length - 1); }}>
                ← Back
              </Button>
            )}
            <Button variant="primary" className="ml-auto" loading={refining} disabled={!changes} onClick={apply}>
              Apply {changes || ""} ({cost})
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-[var(--muted)]">
            <span className={`h-[7px] w-[7px] rounded-full ${DOT[s.kind]}`} />
            {KIND[s.kind]} · {i + 1} of {steps.length}
          </p>
          <p className="mt-1 text-[16px] leading-[1.35] font-semibold">{s.q}</p>
          <p className="mb-2.5 text-[12.5px] text-[var(--muted)]">
            {s.why}
            {s.multi && s.chips.length > 1 ? " Pick all that fit." : ""}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {s.chips.map((c) => (
              <Chip key={c} on={picked.includes(c)} onClick={() => pick(c)}>
                {c}
              </Chip>
            ))}
            <Chip on={ownOpen || !!own[s.key]?.trim()} onClick={() => setOwnOpen((v) => !v)}>
              ✎ Own words
            </Chip>
            {s.no && (
              <Chip on={a === "no"} dashed onClick={() => pick("no")}>
                {s.no}
              </Chip>
            )}
          </div>
          {(ownOpen || !!own[s.key]?.trim() || s.chips.length === 0) && (
            <input
              type="text"
              autoFocus
              value={own[s.key] ?? ""}
              maxLength={300}
              onChange={(e) => setOwn((o) => ({ ...o, [s.key]: e.target.value }))}
              onKeyDown={(e) => e.key === "Enter" && canNext && go(1)}
              placeholder="Say it your way, e.g. made the booking flow for a travel client"
              className="focus-ring mt-2 h-9 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--background)] px-3 text-[13px]"
            />
          )}
          {/* One forward button: "Skip →" until something is picked, then "Next →". Back only after step 1. */}
          <div className="mt-3.5 flex items-center gap-2">
            {i > 0 && (
              <Button variant="ghost" size="sm" onClick={() => go(-1)}>
                ← Back
              </Button>
            )}
            <Button
              variant={canNext ? "primary" : "secondary"}
              size="sm"
              className="ml-auto min-w-[96px] justify-center"
              onClick={() => {
                if (!canNext) setAns((x) => ({ ...x, [s.key]: "skip" }));
                go(1);
              }}
            >
              {canNext ? (i < steps.length - 1 ? "Next →" : "Done") : "Skip →"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function Chip({ on, dashed = false, onClick, children }: { on: boolean; dashed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-[10px] border-[1.5px] px-2.5 py-1.5 text-[13px] transition ${
        on
          ? "border-[var(--ink)] bg-[var(--ink)] font-semibold text-white"
          : `${dashed ? "border-dashed text-[var(--muted)]" : ""} border-[var(--line)] bg-[var(--background)] hover:border-[var(--ink)]`
      }`}
    >
      {children}
    </button>
  );
}
