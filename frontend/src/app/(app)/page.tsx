"use client";

import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Circle,
  Inbox,
  Send,
  Sparkles,
  Trophy,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { JobCard } from "@/components/JobCard";
import { RunPanel } from "@/components/RunPanel";
import { Card, EmptyState, ErrorBox, JobCardSkeleton, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { Job, Stats } from "@/lib/types";

const MIN_SCORE = 60;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, scored, unscored] = await Promise.all([
        api.stats(),
        api.jobs({ minScore: MIN_SCORE }),
        api.jobs({ status: "new" }),
      ]);
      setStats(s);
      const review = scored.filter((j) => j.status === "new" || j.status === "shortlisted");
      const pending = s.ai_key_set ? [] : unscored.filter((j) => j.score === null);
      setJobs([...review, ...pending]);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
      setJobs([]);
    }
  }, []);

  useEffect(() => {
    load();
    api.config().then((c) => setName(c.profile.name?.split(" ")[0] ?? "")).catch(() => {});
  }, [load]);

  const c = stats?.counts ?? {};
  const setupDone = stats && stats.resume_found && stats.ai_key_set && stats.adzuna_key_set;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-medium text-accent">{greeting()}{name ? `, ${name}` : ""} 👋</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Let&apos;s find your <span className="text-gradient">next role</span>
        </h1>
      </div>

      <ErrorBox message={error} />

      {stats && !setupDone && <SetupChecklist stats={stats} />}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard loading={!stats} icon={<Inbox />} tone="indigo" label="To review" value={(c.new ?? 0) + (c.shortlisted ?? 0)} />
        <StatCard loading={!stats} icon={<Send />} tone="sky" label="Applied" value={c.applied ?? 0} />
        <StatCard loading={!stats} icon={<Users />} tone="emerald" label="Interviews" value={c.interview ?? 0} />
        <StatCard loading={!stats} icon={<Trophy />} tone="amber" label="Offers" value={c.offer ?? 0} />
      </div>

      <RunPanel onFinished={load} aiReady={!!stats?.ai_key_set} />

      <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
        <section>
          <SectionTitle
            icon={<Sparkles className="h-4 w-4" />}
            aside={
              <Link href="/jobs" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                All jobs <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          >
            Top matches for you
          </SectionTitle>
          <div className="space-y-4">
            {jobs === null ? (
              <>
                <JobCardSkeleton />
                <JobCardSkeleton />
              </>
            ) : jobs.length === 0 ? (
              <EmptyState icon={<Briefcase className="h-6 w-6" />} title="No matches to review yet">
                Click <b>Find jobs now</b> and the agent will search, filter and rank jobs for you.
              </EmptyState>
            ) : (
              jobs.map((j) => (
                <JobCard
                  key={j.id}
                  job={j}
                  onChange={(u) => {
                    setJobs((prev) =>
                      (prev ?? []).flatMap((x) =>
                        x.id !== u.id ? [x] : ["new", "shortlisted"].includes(u.status) ? [u] : [],
                      ),
                    );
                    api.stats().then(setStats).catch(() => {});
                  }}
                />
              ))
            )}
          </div>
        </section>

        <aside className="space-y-6">
          <Card>
            <SectionTitle icon={<TrendingUp className="h-4 w-4" />}>Skills in demand</SectionTitle>
            {!stats ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => <Skeleton key={i} className="h-6" />)}
              </div>
            ) : stats.top_missing_skills.length === 0 ? (
              <p className="text-sm text-muted">
                After AI scores some jobs, the skills employers ask for that your resume lacks show up here.
              </p>
            ) : (
              <ul className="space-y-3">
                {stats.top_missing_skills.map((s) => {
                  const max = stats.top_missing_skills[0].count;
                  return (
                    <li key={s.skill}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span className="capitalize">{s.skill}</span>
                        <span className="text-muted tabular-nums">{s.count} jobs</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-2">
                        <div className="gradient-accent h-1.5 rounded-full" style={{ width: `${(s.count / max) * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <SectionTitle icon={<Briefcase className="h-4 w-4" />}>Pipeline</SectionTitle>
            <dl className="space-y-2.5 text-sm">
              <Row label="Jobs tracked" value={stats?.total_jobs} />
              <Row label="AI scored" value={stats?.scored} />
              <Row label="Average match" value={stats ? `${stats.avg_score || 0}%` : undefined} />
              <Row label="Skipped" value={c.skipped ?? (stats ? 0 : undefined)} />
              <Row label="Rejected" value={c.rejected ?? (stats ? 0 : undefined)} />
            </dl>
          </Card>
        </aside>
      </div>
    </div>
  );
}

const TONES = {
  indigo: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  sky: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
};

function StatCard({
  icon,
  label,
  value,
  tone,
  loading,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  tone: keyof typeof TONES;
  loading: boolean;
}) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl [&_svg]:h-[18px] [&_svg]:w-[18px] ${TONES[tone]}`}>
          {icon}
        </span>
      </div>
      {loading ? <Skeleton className="mt-3 h-8 w-12" /> : <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{value}</p>}
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | number }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{value ?? <Skeleton className="h-4 w-8" />}</dd>
    </div>
  );
}

function SetupChecklist({ stats }: { stats: Stats }) {
  const items = [
    { done: stats.resume_found, title: "Upload your resume", body: "So the AI can match jobs to you.", href: "/settings" },
    stats.ai_provider === "gemini"
      ? {
          done: stats.ai_key_set,
          title: "Add your free Gemini key",
          body: "Enables AI scoring and cover letters at no cost (daily limits apply).",
          href: "/settings#keys",
        }
      : {
          done: stats.ai_key_set,
          title: "Add your Claude API key",
          body: "Enables AI scoring and cover letters. You pay Anthropic directly for what you use.",
          href: "/settings#keys",
        },
    {
      done: stats.adzuna_key_set,
      title: "Add Adzuna keys (free)",
      body: "Optional. Unlocks jobs in Indian cities.",
      href: "/settings#keys",
    },
  ];
  const doneCount = items.filter((i) => i.done).length;

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">Finish setting up</h2>
          <p className="text-sm text-muted">{doneCount} of {items.length} done.</p>
        </div>
        <div className="h-2 w-32 rounded-full bg-surface-2">
          <div className="gradient-accent h-2 rounded-full transition-all" style={{ width: `${(doneCount / items.length) * 100}%` }} />
        </div>
      </div>
      <ul className="grid gap-3 md:grid-cols-3">
        {items.map((i) => (
          <li key={i.title}>
            <a
              href={i.href}
              target={i.href.startsWith("http") ? "_blank" : undefined}
              rel="noopener noreferrer"
              className={`flex h-full gap-3 rounded-xl border p-4 transition ${
                i.done ? "border-emerald-500/30 bg-emerald-500/5" : "border-border hover:border-accent/50 hover:bg-surface-2"
              }`}
            >
              {i.done ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              ) : (
                <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted" />
              )}
              <span>
                <span className={`block text-sm font-medium ${i.done ? "text-muted line-through" : ""}`}>{i.title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">{i.body}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}
