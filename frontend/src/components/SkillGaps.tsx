"use client";

import { BookOpen, Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { SkillGap } from "@/lib/types";

const SHOW_FIRST = 4; // most asked first; it stands beside the resume, not under it

/**
 * Skills the user's good matches ask for that the resume lacks, most asked first. "I have it" goes to the skill
 * bank, so tailoring can use it; "I don't" turns the row into a learning pointer. Free: built from stored scores.
 */
export function SkillGaps() {
  const [data, setData] = useState<{ total_jobs: number; items: SkillGap[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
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
    <section className="rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:p-5">
      <h2 className="text-[16px] font-semibold text-[var(--ink)]">Skills your matches ask for</h2>
      <p className="mt-0.5 text-[13px] text-[var(--muted)]">Not on your resume. Have one? Your tailored resumes will use it.</p>

      {!data ? (
        <div className="mt-4 space-y-3">
          {[0, 1, 2].map((k) => (
            <Skeleton key={k} className="h-10 !rounded-[12px]" />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <p className="mt-4 rounded-[16px] bg-[var(--panel)] p-4 text-[13px] text-[var(--grey)]">
          {data.total_jobs === 0
            ? "Once your jobs are scored, the skills they ask for that your resume lacks show up here."
            : "Your resume covers what your matches ask for. Nice."}
        </p>
      ) : (
        <>
        <ul className="mt-2 divide-y divide-[var(--line)]">
          {(all ? data.items : data.items.slice(0, SHOW_FIRST)).map((g) => (
              <li key={g.key} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-[14px] font-semibold text-[var(--ink)]">{g.skill}</b>
                  <span
                    className="block text-[12px] text-[var(--muted)] tabular-nums"
                    title={g.jobs.map((j) => [j.title, j.company].filter(Boolean).join(", ")).join("\n")}
                  >
                    {g.count} of {data.total_jobs} jobs
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {g.has === true ? (
                    <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--success)]">
                      <Check className="h-3 w-3" aria-hidden="true" /> You have it
                    </span>
                  ) : g.has === false ? (
                    <a
                      href={`https://www.google.com/search?q=${encodeURIComponent(`learn ${g.skill} free course`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-[var(--ink)] hover:underline"
                    >
                      <BookOpen className="h-3 w-3" aria-hidden="true" /> Find a free course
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
          ))}
        </ul>
        {data.items.length > SHOW_FIRST && (
          <button
            type="button"
            onClick={() => setAll((v) => !v)}
            className="focus-ring mt-2 rounded text-[13px] font-semibold text-[var(--ink)] hover:underline"
          >
            {all ? "Show fewer" : `Show all ${data.items.length}`}
          </button>
        )}
        </>
      )}
    </section>
  );
}
