"use client";

import { ArrowRight, Check, CircleAlert } from "lucide-react";
import Link from "next/link";
import { AsyncButton } from "@/components/AsyncButton";
import type { AppConfig, DailyStatus, DashboardApplications, Job } from "@/lib/types";

/* The cards of the dashboard (user, 2026-12-27). Two pages in one: someone who hasn't applied yet sees their first
   steps and one job to start with (four zeros would tell them nothing); after the first application it is numbers,
   what to do today, the best jobs and how the applications are going. */

const CARD = "rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5";
const LINK = "focus-ring rounded text-[13px] font-bold text-[var(--ink)] hover:underline";

/** "React, Node.js and SQL" */
const list = (w: string[]) => (w.length < 2 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`);

export function CardTitle({ children, side }: { children: React.ReactNode; side?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-[16px] font-bold text-[var(--ink)]">{children}</h2>
      {side}
    </div>
  );
}

/** One quiet band, not four boxes: the numbers are read together. */
export function KpiRow({ items }: { items: { label: string; value: number; note: string; good?: boolean; href: string }[] }) {
  return (
    <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-[20px] border border-[var(--line)] bg-[var(--line)] lg:grid-cols-4">
      {items.map((k) => (
        <li key={k.label} className="bg-[var(--surface)]">
          <Link href={k.href} className="focus-ring block h-full p-4 -outline-offset-4 transition-colors hover:bg-[var(--background)] sm:px-6 sm:py-5">
            <span className="block text-[13px] text-[var(--muted)]">{k.label}</span>
            <span className="mt-2 block text-[32px] leading-none font-semibold tracking-[-0.04em] text-[var(--ink)] tabular-nums sm:text-[40px]">
              {k.value.toLocaleString("en-IN")}
            </span>
            <span className={`mt-2 block truncate text-[13px] ${k.good ? "font-semibold text-[var(--success)]" : "text-[var(--muted)]"}`}>
              {k.note}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export type TodayTask = {
  key: string;
  tag: string;
  tone: "success" | "warning" | "accent";
  title: string;
  detail: string;
  action: string;
  href: string;
  onClick?: (e: React.MouseEvent) => void;
};

const TONE = {
  success: "bg-[var(--success-soft)] text-[var(--success)]",
  warning: "bg-[var(--warning-soft)] text-[var(--warning)]",
  accent: "bg-[var(--accent-soft)] text-[var(--ink)]",
};

export function TodayList({ tasks }: { tasks: TodayTask[] }) {
  return (
    <section className={CARD}>
      <CardTitle side={tasks.length > 0 && <span className="text-[13px] text-[var(--muted)]">{tasks.length} to do</span>}>Do these today</CardTitle>
      {tasks.length === 0 ? (
        <p className="mt-3 text-[14px] text-[var(--muted)]">Nothing is waiting for you. Pick a job below and apply.</p>
      ) : (
        <ul className="mt-1 divide-y divide-[var(--line)]">
          {tasks.map((t) => (
            <li key={t.key} className="flex items-center gap-3 py-3 sm:gap-3.5">
              <span className={`hidden w-[88px] shrink-0 rounded-full py-1 text-center text-[12px] font-semibold sm:block ${TONE[t.tone]}`}>{t.tag}</span>
              <span className="min-w-0 flex-1">
                <b className="block text-[15px] leading-snug text-[var(--ink)] sm:truncate">{t.title}</b>
                <span className="block text-[13px] text-[var(--muted)] sm:truncate">{t.detail}</span>
              </span>
              <Link
                href={t.href}
                onClick={t.onClick}
                className="btn-press focus-ring inline-flex h-[38px] w-[96px] shrink-0 items-center justify-center rounded-[12px] text-[13px] font-bold sm:w-[112px]"
              >
                {t.action}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const STAGES = [
  ["applied", "Applied"],
  ["replied", "Replied"],
  ["interview", "Interview"],
  ["offer", "Offer"],
] as const;

export function ApplicationsCard({ apps }: { apps: DashboardApplications }) {
  return (
    <section className={CARD}>
      <CardTitle
        side={
          <Link href="/tracker" className={LINK}>
            Tracker →
          </Link>
        }
      >
        Your applications
      </CardTitle>
      <dl className="mt-3.5 grid gap-3">
        {STAGES.map(([key, label]) => (
          <div key={key} className="grid grid-cols-2 gap-y-1.5">
            <dt className="text-[13px] text-[var(--muted)]">{label}</dt>
            <dd className="text-right text-[15px] leading-tight font-bold text-[var(--ink)] tabular-nums">{apps[key]}</dd>
            <div aria-hidden="true" className="col-span-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
              <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${apps.applied ? (100 * apps[key]) / apps.applied : 0}%` }} />
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

const weekName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function WeeksCard({ weeks }: { weeks: DashboardApplications["weeks"] }) {
  const max = Math.max(1, ...weeks.map((w) => w.count));
  return (
    <section className={CARD}>
      <CardTitle>Applied each week</CardTitle>
      <ol className="mt-3 flex items-end gap-4">
        {weeks.map((w) => (
          <li
            key={w.start}
            title={`Week from ${weekName(w.start)}: ${w.count} applied`}
            className="flex flex-1 flex-col items-center text-[13px] text-[var(--muted)] hover:opacity-80"
          >
            <b className="text-[13px] text-[var(--ink)] tabular-nums">{w.count}</b>
            <span aria-hidden="true" className="mt-1 w-6 rounded-t-[4px] bg-[var(--green)]" style={{ height: Math.round((72 * w.count) / max) }} />
            <span className="w-full border-t border-[var(--border-strong)] pt-1.5 text-center whitespace-nowrap">{weekName(w.start)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What is searched, when the next list comes, and a search right now. `line`: one row instead of a card. */
export function DailySearchInfo({
  config,
  status,
  nextText,
  onFind,
  busy,
  line = false,
  quiet = false,
}: {
  config: AppConfig | null;
  status?: DailyStatus;
  nextText: string;
  onFind: () => Promise<void>;
  busy: boolean;
  line?: boolean;
  /** The page has its own "Find jobs now" already. */
  quiet?: boolean;
}) {
  const places = [...(config?.search.locations ?? []), ...(config?.search.remote_ok ? ["Remote"] : [])];
  const roles = (config?.search.keywords ?? []).slice(0, 3).join(", ");
  const what = (
    <p className="min-w-0 text-[13px] leading-relaxed text-[var(--muted)]">
      {roles ? roles[0].toUpperCase() + roles.slice(1) : "No role set yet"}
      {line ? " · " : <br />}
      {places.slice(0, 4).join(", ") || "Anywhere"}
      {" · "}
      <Link href="/settings" className="focus-ring rounded font-bold text-[var(--ink)] hover:underline">
        Edit
      </Link>
    </p>
  );
  const next = (
    <p className="text-[13px] text-[var(--ink)]">
      {status?.on && status.next_at ? (
        <>
          Next list: <b>{nextText}</b>
        </>
      ) : (
        "Daily list is off"
      )}
      {" · "}
      <Link href="/settings#daily" className="focus-ring rounded font-bold hover:underline">
        {status?.on ? "Change" : "Turn on"}
      </Link>
    </p>
  );
  const find = (
    <AsyncButton type="button" onClick={onFind} disabled={busy} className="btn-press focus-ring h-[38px] shrink-0 rounded-[12px] px-3.5 text-[13px] font-bold">
      Find jobs now
    </AsyncButton>
  );
  if (line)
    return (
      <section aria-label="Daily search" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-5 py-3.5">
        {what}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
          {next}
          {!quiet && find}
        </div>
      </section>
    );
  return (
    <section className={`${CARD} flex-1`}>
      <CardTitle>Daily search</CardTitle>
      <div className="mt-2">{what}</div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
        {next}
        {find}
      </div>
    </section>
  );
}

export type FirstStep = { title: string; detail: string; done: boolean; href?: string; onClick?: (e: React.MouseEvent) => void };

export function FirstSteps({ steps }: { steps: FirstStep[] }) {
  const now = steps.findIndex((s) => !s.done);
  return (
    <section className={CARD}>
      <CardTitle side={<span className="text-[13px] text-[var(--muted)]">{steps.filter((s) => s.done).length} of {steps.length} done</span>}>
        Your first {steps.length} steps
      </CardTitle>
      <ol className="mt-3.5 grid gap-x-5 gap-y-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => {
          const body = (
            <>
              <span
                aria-hidden="true"
                className={`grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[13px] font-bold ${
                  s.done
                    ? "bg-[var(--success-soft)] text-[var(--success)]"
                    : i === now
                      ? "bg-[var(--green)] text-white"
                      : "border-2 border-[var(--border-strong)] text-[var(--muted)]"
                }`}
              >
                {s.done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0">
                <b className="block text-[14px] leading-snug text-[var(--ink)]">
                  {s.title}
                  {s.done && <span className="sr-only"> (done)</span>}
                </b>
                <span className="block text-[13px] text-[var(--muted)]">{s.detail}</span>
              </span>
            </>
          );
          return (
            <li key={s.title} aria-current={i === now ? "step" : undefined}>
              {!s.done && s.href ? (
                <Link href={s.href} onClick={s.onClick} className="focus-ring flex items-center gap-3 rounded-[12px] hover:opacity-80">
                  {body}
                </Link>
              ) : (
                <div className="flex items-center gap-3">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The one job to start with, and why. Without an AI score: a way to get one. */
export function BestMatchCard({
  job,
  onOpen,
  onTailor,
  onScore,
  scoring,
}: {
  job: Job;
  onOpen: () => void;
  onTailor: (e: React.MouseEvent) => void;
  /** Scores the ten best; missing when that can't run yet (no resume, not verified). */
  onScore?: () => Promise<void>;
  scoring: boolean;
}) {
  const has = (job.matching?.length ? job.matching : (job.skill_matches ?? [])).slice(0, 3);
  const lacks = (job.missing ?? []).slice(0, 2);
  const quiet = "focus-ring rounded-[12px] border border-white/25 px-4 text-[14px] font-bold text-white hover:bg-white/10";
  return (
    <section className="flex flex-col rounded-[20px] art-panel p-5 text-white sm:p-7">
      <h2 className="text-[14px] font-normal text-[var(--on-deep-muted)]">{job.score != null ? "Your best match" : "Top pick for your role"}</h2>
      {job.score != null ? (
        <p className="mt-3 text-[64px] leading-none font-bold tracking-[-0.04em] tabular-nums">
          {job.score}
          <span className="ml-1 text-[20px] font-semibold tracking-normal text-[var(--on-deep-chip)]">% match</span>
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border border-dashed border-white/30 px-3.5 py-3">
          <span className="min-w-0">
            <b className="block text-[14px]">See your exact % match</b>
            <span className="text-[12px] text-[var(--on-deep-muted)]">{onScore ? "Scores your 10 best jobs · 10 Sparks" : "Needs your resume and a verified account"}</span>
          </span>
          {onScore ? (
            <AsyncButton type="button" onClick={onScore} disabled={scoring} className={`${quiet} h-9`}>
              Score top 10
            </AsyncButton>
          ) : (
            <button type="button" onClick={onOpen} className={`${quiet} h-9`}>
              Score
            </button>
          )}
        </div>
      )}
      <p className="mt-5 text-[20px] leading-snug font-bold">{job.title}</p>
      <p className="mt-0.5 text-[14px] text-[var(--on-deep-muted)]">{[job.company, job.location, job.salary].filter(Boolean).join(" · ")}</p>
      {(has.length > 0 || lacks.length > 0) && (
        <>
          <h3 className="mt-5 text-[14px] font-bold">Why it fits</h3>
          <ul className="mt-1.5 space-y-1.5 text-[14px] text-white/90">
            {has.length > 0 && (
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#4ade80]" aria-hidden="true" /> You have {list(has)}
              </li>
            )}
            {lacks.length > 0 && (
              <li className="flex gap-2 text-[#fcd34d]">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> They ask for {list(lacks)}, not in your resume
              </li>
            )}
          </ul>
        </>
      )}
      <div className="mt-auto flex gap-2.5 pt-6">
        <Link
          href={`/jobs/${job.id}`}
          onClick={onTailor}
          className="focus-ring inline-flex h-[46px] flex-1 items-center justify-center gap-1.5 rounded-[12px] bg-[var(--green)] px-4 text-[14px] font-bold text-white hover:opacity-95"
        >
          {job.has_tailored_resume ? "Review and apply" : "Tailor my resume"} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <button type="button" onClick={onOpen} className={`${quiet} h-[46px]`}>
          See job
        </button>
      </div>
    </section>
  );
}
