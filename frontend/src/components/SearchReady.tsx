"use client";

import { ArrowRight, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { AppConfig, Job } from "@/lib/types";
import { JobRow, ROW_ACTION } from "./RunPanel";

/* The end of the first search: one job per row (the user wants rows, not cards), best first, with search, role filters
   and sort (the bar from the user's own picture, 2026-12-27). */

const PAGE = 12;
type Sort = "best" | "newest";

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim()} `;
const skillsOf = (j: Job) => (j.matching?.length ? j.matching : (j.skill_matches ?? []));
const isRemote = (j: Job) => /remote|work from home/i.test(`${j.location} ${j.title}`);
/** "Full stack" also finds "Fullstack"; "REST" never finds "interest". */
function hasRole(j: Job, role: string): boolean {
  const text = words(`${j.title} ${skillsOf(j).join(" ")}`);
  const want = words(role);
  return text.includes(want) || (want.trim().includes(" ") && text.includes(` ${want.replace(/ /g, "")} `));
}

export function SearchReady({
  jobs,
  total,
  config,
  onReview,
  onOpen,
  onTailor,
  onClose,
}: {
  /** Best to weakest (backend dashboard "ranked"). */
  jobs: Job[];
  /** All jobs waiting to be reviewed, not only the ranked ones. */
  total: number;
  config?: AppConfig | null;
  onReview: () => void;
  onOpen: (id: number) => void;
  onTailor: (e: React.MouseEvent, job: Job) => void;
  onClose: () => void;
}) {
  const [rest, setRest] = useState<Job[]>([]);
  const [text, setText] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [remote, setRemote] = useState(false);
  const [sort, setSort] = useState<Sort>("best");
  const [shown, setShown] = useState(PAGE);

  // The ranked ten are here at once; the others come after, so search and filters look at every job.
  useEffect(() => {
    let alive = true;
    api.jobs().then(
      (all) => alive && setRest(all.filter((j) => (j.status === "new" || j.status === "shortlisted") && j.trust?.level !== "scam")),
      () => {}, // the ranked list stays usable
    );
    return () => {
      alive = false;
    };
  }, []);

  const all = useMemo(() => {
    const ranked = new Set(jobs.map((j) => j.id));
    return [...jobs, ...rest.filter((j) => !ranked.has(j.id))];
  }, [jobs, rest]);
  const bestId = jobs[0]?.id;
  const roles = (config?.search.keywords ?? []).slice(0, 3);
  const list = useMemo(() => {
    const q = text.trim().toLowerCase();
    const found = all.filter(
      (j) =>
        (!q || `${j.title} ${j.company} ${j.location} ${skillsOf(j).join(" ")}`.toLowerCase().includes(q)) &&
        (!role || hasRole(j, role)) &&
        (!remote || isRemote(j)),
    );
    // `posted` is free text on many boards ("2 days ago"), so newest = the day we found it, then the newest row
    return sort === "newest" ? found.sort((a, b) => b.fetched_at.localeCompare(a.fetched_at) || b.id - a.id) : found;
  }, [all, text, role, remote, sort]);
  const filtered = !!text.trim() || !!role || remote;
  const chip = (on: boolean) =>
    `focus-ring h-[38px] max-w-[200px] truncate rounded-[10px] border px-3.5 text-[13.5px] font-medium first-letter:uppercase ${
      on ? "border-[var(--green)] bg-[var(--accent-soft)] text-[var(--gdark)]" : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]"
    }`;
  const reset = () => setShown(PAGE);

  return (
    <section aria-label="Your jobs">
      <h1 className="text-[26px] leading-[1.1] sm:text-[32px]">
        {total} {total === 1 ? "job" : "jobs"} for you, best first
      </h1>

      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <label className="relative w-full sm:w-[300px]">
          <span className="sr-only">Search these jobs</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
          <input
            type="search"
            value={text}
            onChange={(e) => (setText(e.target.value), reset())}
            placeholder="Search jobs, skills or companies..."
            className="focus-ring h-[40px] w-full rounded-[10px] border border-[var(--border-strong)] bg-[var(--surface)] pr-3 pl-10 text-[14px] text-[var(--ink)]"
          />
        </label>
        {roles.map((r) => (
          <button key={r} type="button" aria-pressed={role === r} onClick={() => (setRole(role === r ? null : r), reset())} className={chip(role === r)}>
            {r}
          </button>
        ))}
        <button type="button" aria-pressed={remote} onClick={() => (setRemote(!remote), reset())} className={chip(remote)}>
          Remote
        </button>
        <select
          value={sort}
          onChange={(e) => (setSort(e.target.value as Sort), reset())}
          aria-label="Sort jobs"
          className="focus-ring h-[38px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px] font-medium text-[var(--ink)]"
        >
          <option value="best">Sort: Best match</option>
          <option value="newest">Sort: Newest</option>
        </select>
        <button
          type="button"
          onClick={onReview}
          className="focus-ring inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--green)] px-4 text-[14px] font-semibold whitespace-nowrap text-white hover:opacity-95 sm:ml-auto sm:w-auto"
        >
          Review one by one <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {list.length > 0 ? (
        <ol className="mt-5 divide-y divide-[var(--line)] rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 sm:px-6">
          {list.slice(0, shown).map((j, i) => (
            <JobRow key={j.id} n={i + 1} job={{ ...j, score: j.score ?? null, skills: skillsOf(j) }} onOpen={() => onOpen(j.id)}>
              {j.id === bestId ? (
                <Link href={`/jobs/${j.id}`} onClick={(e) => onTailor(e, j)} className={`${ROW_ACTION} bg-[var(--green)] text-white hover:opacity-95`}>
                  Tailor
                </Link>
              ) : (
                <button type="button" onClick={() => onOpen(j.id)} className={`${ROW_ACTION} btn-press`}>
                  Review
                </button>
              )}
            </JobRow>
          ))}
        </ol>
      ) : (
        <p className="mt-5 rounded-[16px] border border-dashed border-[var(--border-strong)] px-5 py-10 text-center text-[14px] text-[var(--muted)]">
          No job fits these filters.{" "}
          <button type="button" onClick={() => (setText(""), setRole(null), setRemote(false), reset())} className="focus-ring rounded font-semibold text-[var(--ink)] underline underline-offset-2">
            Clear filters
          </button>
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13.5px] font-bold">
        {list.length > shown ? (
          <button type="button" onClick={() => setShown(shown + PAGE)} className="focus-ring rounded text-[var(--ink)] hover:underline">
            Show more jobs
          </button>
        ) : (
          !filtered &&
          total > list.length && (
            <Link href="/jobs" className="focus-ring rounded text-[var(--ink)] hover:underline">
              See all {total} jobs
            </Link>
          )
        )}
        <button type="button" onClick={onClose} className="focus-ring rounded text-[var(--ink)] hover:underline">
          Go to dashboard
        </button>
      </div>
    </section>
  );
}
