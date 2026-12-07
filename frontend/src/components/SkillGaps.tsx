"use client";

import { BookOpen, Check, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { SkillGap } from "@/lib/types";

/**
 * Skills the user's good matches ask for that the resume lacks, most asked first. "I have it" goes to the skill
 * bank, so tailoring can use it; "I don't" turns the row into a learning pointer. Free: built from stored scores.
 */
export function SkillGaps() {
  const [data, setData] = useState<{ total_jobs: number; items: SkillGap[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.skillGaps().then(setData).catch(() => setFailed(true));
  }, []);

  async function answer(g: SkillGap, has: boolean) {
    setBusy(g.key);
    try {
      await api.saveSkill({ label: g.skill, has });
      setData((d) => d && { ...d, items: d.items.map((x) => (x.key === g.key ? { ...x, has } : x)) });
      toast(has ? `Saved. Tailored resumes can now use ${g.skill}.` : `Noted. We won't claim ${g.skill} for you.`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    } finally {
      setBusy(null);
    }
  }

  if (failed) return null;

  return (
    <section className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">Skills your matches ask for</h2>
        {data && data.total_jobs > 0 && (
          <span className="text-[13px] text-[var(--grey)]">From your {data.total_jobs} good matches · free</span>
        )}
      </div>
      <p className="mt-0.5 text-[13px] text-[var(--grey)]">
        Missing from your resume. Have it? Say so and tailored resumes will use it. Don&apos;t? These are the ones
        worth learning first.
      </p>

      {!data ? (
        <div className="mt-4 space-y-3">
          {[0, 1, 2].map((k) => (
            <Skeleton key={k} className="h-10 !rounded-[12px]" />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <p className="mt-4 rounded-[14px] bg-[var(--panel)] p-4 text-[13px] text-[var(--grey)]">
          {data.total_jobs === 0
            ? "Once your jobs are scored, the skills they ask for that your resume lacks show up here."
            : "Your resume covers what your matches ask for. Nice."}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--line)]">
          {data.items.map((g) => {
            const pct = Math.max(4, Math.round((100 * g.count) / Math.max(1, data.total_jobs)));
            return (
              <li key={g.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-1 basis-[260px]">
                  <div className="flex items-center justify-between gap-3">
                    <b className="truncate text-[14.5px] text-[var(--ink)]">{g.skill}</b>
                    <span className="shrink-0 text-[12.5px] text-[var(--grey)] tabular-nums">
                      {g.count} of {data.total_jobs} jobs
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)] dark:bg-[var(--surface-2)]">
                    <div className="h-full rounded-full bg-[var(--gdark)]" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-1 truncate text-[12px] text-[var(--grey)]">
                    {g.jobs.map((j, i) => (
                      <span key={j.id}>
                        {i > 0 && " · "}
                        <Link href={`/jobs/${j.id}`} className="hover:text-[var(--ink)] hover:underline">
                          {j.title}
                          {j.company ? `, ${j.company}` : ""}
                        </Link>
                      </span>
                    ))}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {g.has === true ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mint)] px-2.5 py-1 text-[12px] font-bold text-[var(--gdark)]">
                      <Check className="h-3 w-3" aria-hidden="true" /> You have it · add it to your resume
                    </span>
                  ) : g.has === false ? (
                    <a
                      href={`https://www.google.com/search?q=${encodeURIComponent(`learn ${g.skill} free course`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-[12px] font-bold text-warning hover:underline"
                    >
                      <BookOpen className="h-3 w-3" aria-hidden="true" /> Worth learning · find a free course
                    </a>
                  ) : (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => answer(g, true)} disabled={busy === g.key}>
                        <Check className="h-3.5 w-3.5" /> I have it
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => answer(g, false)} disabled={busy === g.key}>
                        <X className="h-3.5 w-3.5" /> I don&apos;t
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
