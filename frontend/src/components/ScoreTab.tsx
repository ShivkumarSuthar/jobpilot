"use client";

import { ChevronDown, Copy } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type { MarketScore, ResumeAiReview, ResumeCheckResult, ScorePart } from "@/lib/types";
import { PromptBlock } from "./InterviewPrep";
import { LiveProgress } from "./LiveProgress";
import type { BuilderSection } from "./ResumeBuilder";
import { useToast } from "./Toast";
import { Button, Card, ErrorBox } from "./ui";

/* Resume -> Market score (user, 2027-01-02, dist/redesign/layout-resume-market-score.png): what to do on the left, the
   number and what it is made of on the right. The free public check keeps its own view (MarketScoreView). */

const PARTS: Record<ScorePart, string> = {
  impact: "Results with numbers",
  ats: "Easy for software to read",
  profile: "Summary, projects, links",
  level: "Experience at your level",
  skills: "Skills the market asks for",
};

/** The server's fixes (market.score, by kind + key) as something to do: [what, how]. A new key there without words here
    still shows, in the server's own words. */
const WORDS: Record<string, [string, string]> = {
  "level:projects": ["Add a Projects section", "2 or 3 projects: what you built, the tech and a link."],
  "level:internship": ["Show real work you did", "An internship, freelance work or a college project for a real user."],
  "level:links": ["Add a GitHub or portfolio link", "Recruiters look at a fresher's code."],
  "level:extra": ["Show what you did outside class", "Hackathons, open source, coding profiles or certificates."],
  "level:results": ["Give your projects a number", "Users, stars, speed or accuracy."],
  "level:ownership": ["Show a feature you owned", "“Owned the checkout module from design to release”."],
  "level:performance": ["Show what you made faster or cheaper", "With the number before and after."],
  "level:quality": ["Show how you keep quality up", "Tests, CI/CD, code reviews or production monitoring."],
  "level:collab": ["Show who you worked with", "Product, design or clients, not only alone."],
  "level:scale": ["Show the scale you worked at", "Number of users, requests or data."],
  "level:leadership": ["Show people you led or mentored", "“Mentored 3 juniors”, “Led a team of 5”. Expected at your level."],
  "level:architecture": ["Show a design decision you made", "A system you designed or a big migration, and why."],
  "level:business": ["Show the business result", "Revenue, cost saved, conversion or uptime."],
  "level:process": ["Show how you shaped the team", "Hiring, roadmaps or standards you set up."],
  "impact:numbers": ["Put a number in more of your points", "Users, %, time saved, money or team size."],
  "impact:weak_starts": ["Start your points with a strong word", "Built, Led, Reduced, Shipped, Improved."],
  "ats:email": ["Add your email", "At the top of the resume."],
  "ats:phone": ["Add your phone number", "With +91, so recruiters can call."],
  "ats:sections": ["Use plain headings", "Experience, Skills, Projects, Education. Software looks for these."],
  "ats:first_person": ["Leave out “I” and “my”", "“Built X”, not “I built X”."],
  "profile:summary": ["Add a short summary at the top", "2 or 3 lines: your role, years, main skills and best result."],
  "profile:projects": ["Add a Projects section", "Your best 2 or 3, with tech and results."],
  "profile:linkedin": ["Add your LinkedIn link", "Recruiters check it first."],
  "profile:github": ["Add a GitHub or portfolio link", "So they can see your work."],
  "profile:titles": ["Write dates next to your job titles", "“Developer, Acme (Jan 2023 - Present)”."],
};

/** Where in the builder each fix is made. */
const PLACE: Record<string, BuilderSection> = {
  "level:projects": "projects", "level:results": "projects", "level:links": "contact", "level:extra": "extra",
  "ats:email": "contact", "ats:phone": "contact",
  "profile:summary": "summary", "profile:projects": "projects", "profile:linkedin": "contact", "profile:github": "contact",
};

type Fix = { id: string; title: string; detail: string; gain: number; place: BuilderSection; lines: string[] };

function fixesOf(s: MarketScore, checks: ResumeCheckResult | null): Fix[] {
  // `gain` is in the parts' own points; a part that isn't scored is left out of the total, so the rest counts for more.
  const scored = (Object.keys(s.parts) as ScorePart[]).filter((p) => s.parts[p] !== null);
  const max = scored.reduce((n, p) => n + s.weights[p], 0) || 100;
  const out: Fix[] = [];
  for (const a of s.actions) {
    const id = `${a.kind}:${a.key ?? a.title}`;
    const [title, detail] =
      a.kind === "skill" && a.key
        ? [`Add ${a.key}, if you have used it`, a.title.replace(/^.*?: (\d+%)/, "$1") + ". Not used it yet? Good to learn next."]
        : id === "ats:length"
          ? [`${/short/i.test(a.detail) ? "Write a little more" : "Make it shorter"} (${a.title} now)`, a.detail.replace(/^It looks short: d/, "D")]
          : (WORDS[id] ?? [a.title, a.detail]);
    const same = out.find((f) => f.title === title); // a fresher's Projects section counts in two parts
    if (same) {
      same.gain += (a.gain * 100) / max;
      continue;
    }
    out.push({
      id, title, detail,
      gain: (a.gain * 100) / max,
      place: a.kind === "skill" ? "skills" : (PLACE[id] ?? "experience"),
      lines: id === "impact:numbers" ? (checks?.checks.examples.no_numbers ?? []) : id === "impact:weak_starts" ? (checks?.checks.examples.weak ?? []) : [],
    });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

const points = (n: number) => `+${Math.max(1, Math.round(n))}`;
const clip = (t: string) => (t.length > 180 ? `${t.slice(0, 180)}…` : t);
const SHOW = 6;

export function ScoreTab({ s, checks, onFix, onResumeUpdated }: {
  s: MarketScore;
  checks: ResumeCheckResult | null;
  onFix: (place: BuilderSection) => void;
  onResumeUpdated: () => void;
}) {
  const [all, setAll] = useState(false);
  const [review, setReview] = useState<ResumeAiReview | null>(null);
  const fixes = fixesOf(s, checks);
  const shown = all ? fixes : fixes.slice(0, SHOW);
  const left = Math.min(100 - s.total, Math.round(fixes.reduce((n, f) => n + f.gain, 0)));
  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
      {/* on a phone: the number, what to do, then the review; on a computer number and review stand beside the list */}
      <div className="contents lg:order-2 lg:block lg:min-w-0 lg:space-y-[14px]">
        <div className="min-w-0"><ScoreCard s={s} /></div>
        <div className="order-3 min-w-0"><ReviewCard checks={checks} review={review} onReview={setReview} /></div>
      </div>
      <div className="order-2 min-w-0 space-y-[14px] lg:order-1">
        {review && <ReviewResult review={review} onResumeUpdated={onResumeUpdated} />}
        <Card>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[16px] font-semibold">What raises your score most</h2>
            {fixes.length > 0 && (
              <span className="shrink-0 text-[13px] text-muted">
                {fixes.length} thing{fixes.length === 1 ? "" : "s"}{left > 0 && `, up to +${left}`}
              </span>
            )}
          </div>
          {fixes.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted">Nothing to fix. Your resume has what recruiters look for at your level.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {shown.map((f) => (
                <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 py-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold">{f.title}</p>
                    <p className="text-[13px] text-muted">{f.detail}</p>
                  </div>
                  <span className="text-[14px] font-semibold text-success tabular-nums" title="Points this adds to your score">{points(f.gain)}</span>
                  <Button size="sm" aria-label={`Fix: ${f.title}`} onClick={() => onFix(f.place)}>Fix</Button>
                  {f.lines.length > 0 && (
                    <details className="col-span-3 mt-1 text-[13px]">
                      <summary className="focus-ring w-fit cursor-pointer rounded font-semibold">Show the lines</summary>
                      <ul className="mt-1.5 space-y-1.5 border-l-2 border-border pl-3 text-muted">
                        {f.lines.map((l) => <li key={l}>“{clip(l)}”</li>)}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          {fixes.length > SHOW && (
            <div className="border-t border-border pt-3.5 text-center">
              <button type="button" onClick={() => setAll((v) => !v)} className="focus-ring rounded px-2 text-[13px] font-semibold hover:underline">
                {all ? "Show fewer" : `Show ${fixes.length - SHOW} more`}
              </button>
            </div>
          )}
        </Card>
        {s.market.demand.length > 0 && <DemandCard s={s} />}
      </div>
    </div>
  );
}

function ScoreCard({ s }: { s: MarketScore }) {
  const m = s.market;
  const role = s.role.split(",").map((r) => r.trim()).filter(Boolean);
  const years = s.years === null ? "experience not known" : `${s.years} year${s.years === 1 ? "" : "s"}`;
  const rate = (p: ScorePart) => (s.parts[p] === null ? -1 : (s.parts[p] as number) / s.weights[p]);
  const hist = s.history ?? [];
  const first = hist[0];
  return (
    <Card>
      <h2 className="text-[16px] font-semibold">Market score</h2>
      <p className="mt-2 text-[48px] leading-none font-semibold tracking-[-0.04em] tabular-nums">
        {s.total}
        <span className="ml-1.5 text-[15px] font-normal tracking-normal text-muted">of 100</span>
      </p>
      <p className="mt-2.5 text-[13px] text-muted" title={role.join(", ")}>
        {role.slice(0, 2).join(", ") || "Your role"}{role.length > 2 && ` and ${role.length - 2} more`} · {years} ·{" "}
        <Link href="/settings/search" className="focus-ring rounded font-semibold text-foreground hover:underline">Change</Link>
      </p>
      {s.years_source === "resume dates" && <p className="mt-0.5 text-[13px] text-muted">Years read from the dates in your resume.</p>}
      {first && hist.length > 1 && first.total !== s.total && (
        <p className="mt-0.5 text-[13px] text-muted">
          {first.total} on {new Date(first.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}, {s.total} now.
        </p>
      )}
      <dl className="mt-4 space-y-3.5 border-t border-border pt-4">
        {(Object.keys(PARTS) as ScorePart[]).sort((a, b) => rate(b) - rate(a)).map((p) => {
          const v = s.parts[p];
          return (
            <div key={p}>
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <dt>{PARTS[p]}</dt>
                <dd className="shrink-0 text-[13px] text-muted tabular-nums">
                  {v === null ? "Not scored yet" : <><b className="font-semibold text-foreground">{Math.round(v)}</b> of {s.weights[p]}</>}
                </dd>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${Math.max(0, rate(p)) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </dl>
      <p className="mt-4 text-[13px] text-muted">
        {m.enough
          ? `From ${m.n} job posts of the last 60 days for ${m.filters}. ${s.fit.jobs} of ${s.fit.of} fit your resume today.`
          : "Skills are scored once enough jobs for your role have come in."}
      </p>
    </Card>
  );
}

function DemandCard({ s }: { s: MarketScore }) {
  const m = s.market;
  return (
    <Card>
      <h2 className="text-[16px] font-semibold">What these jobs ask for</h2>
      <p className="mt-0.5 text-[13px] text-muted">How many of the {m.n} jobs name each skill.</p>
      <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
        {m.demand.map((d) => (
          <li key={d.skill} className="flex items-baseline gap-3 border-b border-border py-2 text-[14px]">
            <span className="min-w-0 flex-1 truncate">{d.skill}</span>
            {!d.have && <span className="shrink-0 text-[13px] text-muted">Not on your resume</span>}
            <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{d.pct}%</span>
          </li>
        ))}
      </ul>
      {m.by_city.length > 0 && (
        <details className="group mt-3">
          <summary className="focus-ring flex w-fit cursor-pointer list-none items-center gap-1 rounded text-[13px] font-semibold">
            City by city <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[420px] text-[14px]">
              <thead>
                <tr className="border-b border-border text-left text-[13px] text-muted">
                  <th className="py-2 pr-3 font-medium">Skill</th>
                  {m.by_city.map((c) => <th key={c.city} className="px-3 py-2 font-medium">{c.city} ({c.n})</th>)}
                </tr>
              </thead>
              <tbody>
                {Object.keys(m.by_city[0].pct).map((skill) => (
                  <tr key={skill} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3">{skill}</td>
                    {m.by_city.map((c) => <td key={c.city} className="px-3 py-2 tabular-nums">{c.pct[skill]}%</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </Card>
  );
}

/* A background task (lib/tasks.ts): the review goes on if the user leaves, and shows when they come back. */
function ReviewCard({ checks, review, onReview }: { checks: ResumeCheckResult | null; review: ResumeAiReview | null; onReview: (r: ResumeAiReview) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(false);
  const toast = useToast();
  const task = useTask<{ review: ResumeAiReview }>("resume:review", {
    onDone: (res, late) => {
      onReview(res.review);
      if (!late) toast("Your resume is reviewed");
    },
    onError: (message, status) => {
      if (status !== 402) setError(message);
    },
  });

  async function start() {
    if (!(await confirmCoinAction({ kinds: ["resume_review"], action: "AI resume review", isRedo: !!review }))) return;
    setError(null);
    task.run(() => api.resumeReview(), { label: "AI resume review", doneMessage: "Your AI resume review is ready", href: "/score?tab=score" });
    trackEvent("activation_resume_check", { source: "resume_review" });
  }

  return (
    <Card>
      <h2 className="text-[16px] font-semibold">Every line, reviewed by AI</h2>
      <p className="mt-0.5 text-[13px] text-muted">Scores your resume and rewrites weak lines. Nothing is made up.</p>
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
        <Button size="sm" loading={task.running} onClick={start}>{review ? "Review it again" : "Start the review"}</Button>
        {checks && (
          <button type="button" aria-expanded={prompt} onClick={() => setPrompt((v) => !v)} className="focus-ring rounded text-[13px] text-muted hover:text-foreground hover:underline">
            {prompt ? "Hide the prompt" : "or copy a prompt"}
          </button>
        )}
      </div>
      {task.running && (
        <div className="mt-3.5">
          <LiveProgress active compact title="Reading your resume" steps={["Reading every line", "Scoring it", "Finding weak lines", "Writing them better from your facts"]} intervalMs={3500} />
        </div>
      )}
      <ErrorBox message={error} onDismiss={() => setError(null)} />
      {prompt && checks && (
        <div className="mt-3.5 border-t border-border pt-4">
          <PromptBlock bare title="Ask ChatGPT or Gemini yourself" body="Your resume is already in the prompt." prompt={checks.prompt} />
        </div>
      )}
    </Card>
  );
}

function ReviewResult({ review, onResumeUpdated }: { review: ResumeAiReview; onResumeUpdated: () => void }) {
  const [applying, setApplying] = useState<string | null>(null);
  const [used, setUsed] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const toast = useToast();
  // it can come in above or below what is on screen: show it
  useEffect(() => box.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), [review]);

  async function copy(text: string) {
    await navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy. Select the text and copy it.", "error"));
  }

  async function use(key: string, before: string, after: string) {
    setApplying(key);
    try {
      const res = await api.applyResumeFix(key === "summary" ? "summary" : "bullet", before, after);
      if (!res.applied) {
        await navigator.clipboard.writeText(after).catch(() => {});
        toast("We couldn't find that line in your resume. The new text is copied: paste it in the builder.", "info");
        return;
      }
      setUsed((u) => [...u, key]);
      toast("Put in your resume");
      onResumeUpdated();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update resume", "error");
    } finally {
      setApplying(null);
    }
  }

  const buttons = (key: string, before: string, after: string) => (
    <div className="flex shrink-0 items-center gap-1">
      {used.includes(key) ? (
        <span className="px-2 text-[13px] text-muted">In your resume</span>
      ) : (
        <Button size="sm" loading={applying === key} onClick={() => use(key, before, after)}>Use it</Button>
      )}
      <button type="button" onClick={() => copy(after)} aria-label="Copy" className="focus-ring flex h-9 w-9 items-center justify-center rounded-[12px] text-muted hover:bg-surface-2 hover:text-foreground">
        <Copy className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <div ref={box} className="scroll-mt-4">
      <Card>
        <h2 className="text-[16px] font-semibold">What the review found</h2>
        {review.scores.length > 0 && (
          <dl className="mt-3 grid gap-x-6 gap-y-3 border-b border-border pb-4 sm:grid-cols-2">
            {review.scores.map((x) => (
              <div key={x.area}>
                <dt className="flex items-baseline justify-between gap-2 text-[14px] font-semibold">
                  {x.area} <span className="tabular-nums">{x.score} of 10</span>
                </dt>
                <dd className="text-[13px] text-muted">{x.reason}</dd>
              </div>
            ))}
          </dl>
        )}
        {review.suggested_summary && (
          <section className="border-b border-border py-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[14px] font-semibold">A better summary</h3>
              {buttons("summary", "", review.suggested_summary)}
            </div>
            <p className="mt-1 text-[14px] leading-relaxed">{review.suggested_summary}</p>
          </section>
        )}
        {review.bullet_rewrites.length > 0 && (
          <section className="border-b border-border py-4">
            <h3 className="text-[14px] font-semibold">Stronger lines</h3>
            <ul className="divide-y divide-border">
              {review.bullet_rewrites.map((b, i) => (
                <li key={i} className="py-3 text-[14px]">
                  <p className="text-[13px] text-muted">Now: {b.before}</p>
                  <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-[200px] flex-1 leading-relaxed">{b.after}</p>
                    {buttons(`b-${i}`, b.before, b.after)}
                  </div>
                  {b.ask_metric && <p className="mt-1 text-[13px] text-muted">If you know it, add: {b.ask_metric}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {review.top_fixes.length > 0 && (
          <section className="pt-4">
            <h3 className="text-[14px] font-semibold">What to change first</h3>
            <ul className="divide-y divide-border">
              {review.top_fixes.map((f, i) => (
                <li key={i} className="py-3 text-[14px]">
                  <p className="font-semibold">{f.issue}</p>
                  {f.current_line && <p className="mt-0.5 text-[13px] text-muted">Now: {f.current_line}</p>}
                  <p className="mt-0.5">{f.suggested_wording}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Card>
    </div>
  );
}
