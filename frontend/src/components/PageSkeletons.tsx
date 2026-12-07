"use client";

import { usePathname } from "next/navigation";
import { BrandLockup } from "./BrandMark";
import { PublicHeader } from "./PublicHeader";
import { JobCardSkeleton, Skeleton } from "./ui";

/* Pixel-matched Soft Finance Bento skeletons for every route.
   Every route renders a skeleton matching its exact grid proportions so zero layout shift happens when data arrives. */

/** Dashboard Bento grid body (used inside DashboardShellSkeleton AND while dashboard data is fetching). */
export function DashboardBentoBody() {
  return (
    <div aria-busy="true" aria-label="Loading dashboard" className="mt-5 grid grid-cols-12 gap-[14px]">
      {/* Best match gradient hero (s5) + 7-day timeline (s7) */}
      <div
        className="col-span-12 rounded-[22px] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-5"
        style={{ background: "linear-gradient(140deg, var(--mint) 0%, var(--surface) 65%)" }}
      >
        <div className="flex justify-between">
          <Skeleton tone="mint" className="h-3.5 w-28" />
          <Skeleton tone="mint" className="h-3.5 w-12" />
        </div>
        <Skeleton tone="mint" className="mt-3 h-12 w-20 !rounded-[12px]" />
        <Skeleton className="mt-3.5 h-5 w-48" />
        <Skeleton className="mt-2 h-3.5 w-40" />
        <div className="mt-3 flex gap-1.5">
          <Skeleton tone="mint" className="h-6 w-14 !rounded-[6px]" />
          <Skeleton tone="mint" className="h-6 w-16 !rounded-[6px]" />
          <Skeleton tone="mint" className="h-6 w-14 !rounded-[6px]" />
        </div>
        <div className="mt-5 flex gap-2">
          <Skeleton tone="mint" className="h-10 w-28 !rounded-[12px]" />
          <Skeleton className="h-10 w-24 !rounded-[12px]" />
        </div>
      </div>

      <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-7">
        <div className="flex justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <Skeleton className="mt-4 h-[230px] w-full !rounded-[14px]" />
      </div>

      {/* 4 KPI tiles (s3 x 4) */}
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="col-span-6 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] sm:col-span-3">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="mt-3 h-9 w-16" />
          <Skeleton className="mt-3.5 h-2 w-full !rounded-[4px]" />
        </div>
      ))}

      {/* Recent matches (s8) + Skills in demand (s4) */}
      <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-52 !rounded-[11px]" />
        </div>
        <JobCardSkeleton />
        <JobCardSkeleton />
        <JobCardSkeleton />
      </div>

      <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-4">
        <Skeleton className="h-4 w-36" />
        <div className="mt-4 space-y-3.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="grid grid-cols-[80px_1fr_32px] items-center gap-2.5">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-2 w-full !rounded-[6px]" />
              <Skeleton className="h-3.5 w-7" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-5 h-10 w-full !rounded-[10px]" />
      </div>
    </div>
  );
}

/** Full Dashboard page skeleton with header + right .aa-side profile/pipeline column. */
export function DashboardShellSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading dashboard" className="aa-dash-grid">
      <div className="aa-dash-main">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-56 max-w-[70vw]" />
            <Skeleton className="h-9 w-64 max-w-[80vw]" />
          </div>
          <div className="flex gap-2.5">
            <Skeleton className="h-11 w-44 !rounded-[12px]" />
            <Skeleton tone="mint" className="h-11 w-28 !rounded-[12px]" />
          </div>
        </div>
        <DashboardBentoBody />
      </div>

      {/* Right panel .aa-side */}
      <aside className="aa-side">
        {/* "Searching for" card: role, experience, location, schedule */}
        <div className="rounded-[22px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)]">
          <div className="flex items-start justify-between gap-2.5">
            <div className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-[34px] w-[34px] !rounded-[10px]" />
          </div>
          <div className="mt-3 space-y-3 border-t border-[var(--line)] pt-3">
            <Skeleton className="h-3.5 w-36" />
            <Skeleton className="h-3.5 w-44" />
          </div>
        </div>
        <div className="rounded-[22px] bg-[var(--mint)] p-5">
          <Skeleton tone="mint" className="h-3.5 w-20" />
          <Skeleton tone="mint" className="mt-2.5 h-10 w-16" />
          <Skeleton tone="mint" className="mt-3 h-3 w-40" />
        </div>
        {/* Pipeline: 2x2 grid in one card */}
        <div className="rounded-[22px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)]">
          <Skeleton className="h-4 w-20" />
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[58px] w-full !rounded-[14px]" />
            ))}
          </div>
        </div>
        <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="mt-3 h-2 w-full !rounded-[4px]" />
          <Skeleton className="mt-3 h-3.5 w-32" />
        </div>
      </aside>
    </div>
  );
}

/** Jobs list skeleton matching 09_App_Jobs_list (4 KPI tiles + filter chips + table). */
export function JobsPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading jobs" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-56 max-w-[70vw]" />
          <Skeleton className="h-9 w-36" />
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Skeleton className="h-10 w-56 !rounded-[12px]" />
          <Skeleton tone="mint" className="h-10 w-28 !rounded-[12px]" />
        </div>
      </div>

      {/* 4 KPI Bento tiles (4th mint) */}
      <div className="grid grid-cols-12 gap-[14px]">
        {[0, 1, 2].map((i) => (
          <div key={i} className="col-span-6 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] sm:col-span-3">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-3 h-10 w-14" />
            <Skeleton className="mt-2.5 h-3 w-28" />
          </div>
        ))}
        <div className="col-span-6 rounded-[22px] bg-[var(--mint)] p-5 sm:col-span-3">
          <Skeleton tone="mint" className="h-3.5 w-24" />
          <Skeleton tone="mint" className="mt-3 h-10 w-14" />
          <Skeleton tone="mint" className="mt-2.5 h-3 w-24" />
        </div>

        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
          <div className="mb-3 flex flex-wrap gap-2 pb-1">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-8 w-20 !rounded-full" />
            ))}
          </div>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <JobCardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Job Detail skeleton matching 08_App_Job_detail (s8 mint hero + s4 dark match + s7/s5 + s8/s4). */
export function JobDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading job" className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-52 max-w-[60vw]" />
        <Skeleton className="h-9 w-28 !rounded-[10px]" />
      </div>

      <div className="grid grid-cols-12 gap-[14px]">
        {/* Hero s8 */}
        <div
          className="col-span-12 rounded-[22px] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-8"
          style={{ background: "linear-gradient(140deg, var(--mint) 0%, var(--surface) 65%)" }}
        >
          <div className="flex items-start gap-4">
            <Skeleton tone="mint" className="h-14 w-14 shrink-0 !rounded-[16px]" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <Skeleton className="h-7 w-72 max-w-full" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} tone="mint" className="h-6 w-16 !rounded-[6px]" />
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <Skeleton tone="mint" className="h-10 w-36 !rounded-[12px]" />
            <Skeleton className="h-10 w-28 !rounded-[12px]" />
            <Skeleton className="h-10 w-24 !rounded-[12px]" />
          </div>
        </div>

        {/* Match summary s4 */}
        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-4">
          <div className="flex justify-between">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3.5 w-20" />
          </div>
          <Skeleton tone="mint" className="mt-3 h-14 w-20 !rounded-[12px]" />
          <div className="mt-4 space-y-3 border-t border-[var(--line)] pt-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </div>
        </div>

        {/* Workspace s7 + People s5 */}
        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-7">
          <Skeleton className="h-4 w-40" />
          <div className="mt-4 space-y-2.5">
            <Skeleton className="h-10 w-full !rounded-[10px]" />
            <Skeleton tone="mint" className="h-12 w-full !rounded-[10px]" />
            <Skeleton className="h-10 w-full !rounded-[10px]" />
            <Skeleton tone="mint" className="h-12 w-full !rounded-[10px]" />
          </div>
        </div>
        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-5">
          <Skeleton className="h-4 w-36" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="mt-3.5 flex items-center gap-3 border-t border-[var(--line)] pt-3.5">
              <Skeleton tone="mint" className="h-10 w-10 shrink-0 !rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-8 w-20 !rounded-[10px]" />
            </div>
          ))}
        </div>

        {/* JD s8 + Kit s4 */}
        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-8">
          <Skeleton className="h-4 w-36" />
          <div className="mt-4 space-y-2.5">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3.5 w-full" />
          </div>
        </div>
        <div className="col-span-12 space-y-[14px] lg:col-span-4">
          <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-3 h-8 w-full" />
            <Skeleton className="mt-2.5 h-8 w-full" />
            <Skeleton className="mt-2.5 h-8 w-full" />
          </div>
          <div className="rounded-[22px] bg-[var(--mint)] p-5">
            <Skeleton tone="mint" className="h-4 w-32" />
            <Skeleton tone="mint" className="mt-2 h-12 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tracker skeleton matching 10_App_Tracker_board (amber follow-up + 2 KPIs + 5 Kanban columns). */
export function TrackerSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading tracker" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-36" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-10 w-24 !rounded-[12px]" />
          <Skeleton className="h-10 w-24 !rounded-[12px]" />
        </div>
      </div>

      <div className="grid grid-cols-12 gap-[14px]">
        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-8">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-2 h-3.5 w-64" />
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="col-span-6 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-2">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-3 h-9 w-16" />
          </div>
        ))}
      </div>

      {/* Phone: stage pills, then one column (matches the real tracker) */}
      <div className="flex gap-2 overflow-hidden sm:hidden">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} tone={i === 0 ? "mint" : undefined} className="h-8 w-24 shrink-0 !rounded-full" />
        ))}
      </div>

      {/* 5 Kanban columns */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
        {[0, 1, 2, 3, 4].map((col) => (
          <div key={col} className={`rounded-[20px] bg-[var(--panel)] p-3 ${col > 0 ? "hidden sm:block" : ""}`}>
            <div className="flex items-center justify-between px-1.5 pb-3">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-5 w-7 !rounded-full" />
            </div>
            {col === 4 ? (
              <div className="rounded-[16px] border border-dashed border-[var(--line)] p-5">
                <Skeleton className="mx-auto h-3.5 w-20" />
              </div>
            ) : (
              [0, 1].map((item) => (
                <div
                  key={item}
                  className="mb-2.5 space-y-2 rounded-[16px] bg-[var(--surface)] p-3.5 shadow-[0_0_0_1px_var(--line)]"
                >
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="mt-2 h-3 w-2/3" />
                </div>
              ))
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Resume & Score skeleton matching 11_App_Resume (s7 A4 stage + s5 Resume health + Tailored versions). */
export function ResumeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading resume" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-9 w-36" />
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Skeleton className="h-10 w-28 !rounded-[12px]" />
          <Skeleton className="h-10 w-32 !rounded-[12px]" />
          <Skeleton tone="mint" className="h-10 w-32 !rounded-[12px]" />
        </div>
      </div>

      <Skeleton className="h-10 w-80 max-w-full !rounded-[11px]" />

      <div className="grid grid-cols-12 gap-[14px]">
        <div className="col-span-12 rounded-[22px] bg-[var(--surface-2)] p-4 sm:p-7 lg:col-span-7">
          <div className="mx-auto max-w-[680px] space-y-4 rounded-[6px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] sm:p-8">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-3.5 w-72 max-w-full" />
            <Skeleton className="mt-4 h-3 w-full" />
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="mt-5 h-3 w-3/4" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
        <div className="col-span-12 space-y-[14px] lg:col-span-5">
          <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-3 h-12 w-24" />
            <Skeleton className="mt-3 h-2 w-full !rounded-[4px]" />
            <Skeleton className="mt-4 h-8 w-full" />
            <Skeleton className="mt-2 h-8 w-full" />
            <Skeleton className="mt-2 h-8 w-full" />
          </div>
          <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="mt-4 h-12 w-full" />
            <Skeleton className="mt-2.5 h-12 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Settings skeleton matching 12_App_Settings (s3 nav pills + s9 form cards). */
export function SettingsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading settings" className="space-y-5">
      <div className="space-y-2">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-9 w-36" />
      </div>

      <div className="grid grid-cols-12 gap-[14px]">
        <div className="col-span-12 space-y-2 rounded-[22px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] lg:col-span-3">
          <Skeleton tone="mint" className="h-10 w-full !rounded-[12px]" />
          <Skeleton className="h-10 w-full !rounded-[12px]" />
          <Skeleton className="h-10 w-full !rounded-[12px]" />
          <Skeleton className="h-10 w-full !rounded-[12px]" />
          <Skeleton className="h-10 w-full !rounded-[12px]" />
        </div>
        <div className="col-span-12 space-y-[14px] lg:col-span-9">
          <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <Skeleton className="h-5 w-44" />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-11 w-full !rounded-[12px]" />
              <Skeleton className="h-11 w-full !rounded-[12px]" />
              <Skeleton className="h-11 w-full !rounded-[12px]" />
              <Skeleton className="h-11 w-full !rounded-[12px]" />
            </div>
            <Skeleton className="mt-6 h-2 w-full !rounded-[6px]" />
          </div>
          <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="mt-4 h-12 w-full" />
            <Skeleton className="mt-3 h-12 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Admin skeleton matching 30_Admin_Revenue (4 KPI tiles w/ dark profit tile + bento charts). */
export function AdminPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading admin" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-52" />
          <Skeleton className="h-9 w-40" />
        </div>
        <Skeleton className="h-10 w-24 !rounded-[12px]" />
      </div>

      <div className="grid grid-cols-2 gap-[14px] xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-3 h-9 w-20" />
            <Skeleton className="mt-3 h-5 w-24 !rounded-full" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-12 gap-[14px]">
        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-8">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="mt-4 h-56 w-full !rounded-[14px]" />
        </div>
        <div className="col-span-12 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] lg:col-span-4">
          <Skeleton className="h-5 w-36" />
          <div className="mt-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Generic fallback app page skeleton inside the Soft Finance shell. */
export function AppPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-56 max-w-[70vw]" />
          <Skeleton className="h-9 w-48" />
        </div>
        <Skeleton className="h-10 w-32 !rounded-[12px]" />
      </div>
      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-3 h-8 w-14" />
          </div>
        ))}
      </div>
      <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
        {[0, 1, 2, 3].map((i) => (
          <JobCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

/** Pick a matching Soft Finance Bento skeleton for the destination route. */
export function SkeletonForRoute(pathname: string) {
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard?")) return <DashboardShellSkeleton />;
  if (/^\/jobs\/\d+/.test(pathname)) return <JobDetailSkeleton />;
  if (pathname === "/jobs" || pathname.startsWith("/jobs?")) return <JobsPageSkeleton />;
  if (pathname.startsWith("/tracker")) return <TrackerSkeleton />;
  if (pathname.startsWith("/score")) return <ResumeSkeleton />;
  if (pathname.startsWith("/settings")) return <SettingsSkeleton />;
  if (pathname.startsWith("/admin")) return <AdminPageSkeleton />;
  return <AppPageSkeleton />;
}

/** Client route-aware skeleton for `(app)/loading.tsx`. */
export function RouteAwareAppSkeleton() {
  const pathname = usePathname() || "/dashboard";
  const body = SkeletonForRoute(pathname);
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard?")) return body;
  return body;
}

/** Full app shell skeleton (top bar + rail/admin sidebar + route-matched page skeleton) while AccessGate loads `/api/auth/me`. */
export function AppShellSkeleton({ pathname = "/dashboard" }: { pathname?: string }) {
  const isAdmin = pathname.startsWith("/admin");

  return (
    <div aria-busy="true" aria-label="Loading" className="aa-app-bg">
      <div className="aa-wrap">
        <div className="aa-frame">
          <div className="hidden sm:block">
            <div className="aa-top">
              <div className="flex shrink-0 items-center gap-2.5">
                <BrandLockup variant="dark" iconSize={26} textClassName="text-[18px]" gapClassName="gap-[9px]" />
                {isAdmin && (
                  <span className="rounded-[7px] bg-[var(--green)] px-2 py-[3px] text-[12px] font-bold tracking-[0.04em] text-white">
                    Admin
                  </span>
                )}
              </div>
              <div className="flex flex-1 items-center gap-6">
                {!isAdmin && [0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} tone="dark" className="h-4 w-14 !rounded-md" />
                ))}
              </div>
              <Skeleton tone="dark" className="h-[38px] w-[38px] !rounded-[11px]" />
              <Skeleton tone="dark" className="h-[38px] w-[38px] !rounded-[11px]" />
              <Skeleton tone="dark" className="h-9 w-28 !rounded-full" />
            </div>
          </div>

          {/* Phone top bar: brand + bell + menu (matches MobileNav) */}
          <div className="flex items-center gap-2.5 bg-[var(--deep)] px-4 pt-3.5 pb-4 sm:hidden">
            <span className="flex-1">
              <BrandLockup variant="dark" iconSize={24} textClassName="text-[17px]" gapClassName="gap-2" />
            </span>
            <Skeleton tone="dark" className="h-9 w-9 !rounded-[11px]" />
            <Skeleton tone="dark" className="h-9 w-9 !rounded-[11px]" />
          </div>

          <div className="aa-inner">
            {isAdmin && (
              <aside className="aa-anav hidden lg:flex" aria-hidden="true">
                <Skeleton className="mx-2.5 my-2 h-3 w-16" />
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="my-0.5 h-9 w-full !rounded-[11px]" />
                ))}
                <Skeleton className="mx-2.5 mt-4 mb-2 h-3 w-16" />
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="my-0.5 h-9 w-full !rounded-[11px]" />
                ))}
                <Skeleton className="mx-2.5 mt-4 mb-2 h-3 w-16" />
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="my-0.5 h-9 w-full !rounded-[11px]" />
                ))}
              </aside>
            )}

            <main className="min-w-0 flex-1">
              <div className="aa-page">{SkeletonForRoute(pathname)}</div>
            </main>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Public pages that wait on the server (blog list, blog post, CMS pages). */
export function PublicPageSkeleton({ variant = "list" }: { variant?: "list" | "article" }) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)]">
      <PublicHeader />
      <main aria-busy="true" aria-label="Loading" className="mx-auto w-full max-w-[1240px] flex-1 px-5 py-10 sm:px-8 sm:py-14">
        {variant === "article" ? (
          <div className="mx-auto max-w-3xl space-y-4">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-4 w-48" />
            <Skeleton className="my-6 aspect-[16/9] w-full !rounded-[22px]" />
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className={`h-4 ${i % 3 === 2 ? "w-2/3" : "w-full"}`} />
            ))}
          </div>
        ) : (
          <>
            <Skeleton className="h-10 w-44" />
            <Skeleton className="mt-3 h-4 w-80 max-w-full" />
            <div className="mt-8 flex gap-2 border-b border-[var(--line)] pb-5">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-8 w-20 !rounded-full" />
              ))}
            </div>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="overflow-hidden rounded-[18px] bg-[var(--surface)] shadow-[0_0_0_1px_var(--line)]">
                  <Skeleton className="aspect-[16/9] w-full !rounded-none" />
                  <div className="space-y-3 p-5">
                    <Skeleton className="h-3.5 w-20" />
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-3.5 w-2/3" />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
