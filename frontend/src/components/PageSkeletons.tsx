import { PublicHeader } from "./PublicHeader";
import { Skeleton } from "./ui";

/* Placeholders shown the moment a page is opened, while its code or data is still on the way
   (the loading.tsx files under app/, the AccessGate check, the admin check). They copy each page's rough shape
   so nothing jumps when the real content lands. */

/** A page inside the logged-in app: header, a row of stat tiles, then a list of cards. */
export function AppPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48 sm:h-8" />
          <Skeleton className="h-4 w-72 max-w-[70vw]" />
        </div>
        <Skeleton className="h-10 w-32 !rounded-xl" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card space-y-3 p-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-14" />
          </div>
        ))}
      </div>
      <div className="space-y-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card flex gap-4 p-5">
            <Skeleton className="h-12 w-12 shrink-0 !rounded-xl" />
            <div className="flex-1 space-y-3">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-3 w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The whole app frame (sidebar + page) for the first open, before we know who is signed in. */
export function AppShellSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col gap-2 border-r border-border bg-[var(--sidebar)] p-4 lg:flex">
        <Skeleton className="mb-4 h-8 w-32" />
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full !rounded-xl" />
        ))}
      </aside>
      <div className="flex min-h-screen flex-col lg:pl-64">
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-8 sm:px-6 sm:pt-8 lg:px-8">
          <AppPageSkeleton />
        </main>
      </div>
    </div>
  );
}

export function JobsPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading jobs" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-36 sm:h-8" />
          <Skeleton className="h-4 w-64 max-w-[70vw]" />
        </div>
        <Skeleton className="h-10 w-32 !rounded-xl" />
      </div>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-20 !rounded-full" />
        ))}
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card flex items-center gap-4 p-4">
            <Skeleton className="h-10 w-10 shrink-0 !rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-9 w-9 shrink-0 !rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function JobDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading job" className="space-y-6">
      <Skeleton className="h-4 w-28" />
      <div className="card space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <Skeleton className="h-12 w-12 shrink-0 !rounded-2xl" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-64 max-w-[65vw]" />
              <Skeleton className="h-4 w-44" />
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-10 w-28 !rounded-xl" />
            <Skeleton className="h-10 w-32 !rounded-xl" />
          </div>
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <div className="card space-y-4 p-6">
          <div className="flex gap-3 border-b border-border pb-3">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-7 w-24" />
            ))}
          </div>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
        <div className="space-y-4">
          <div className="card space-y-3 p-5">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-16 w-full !rounded-xl" />
          </div>
          <div className="card space-y-3 p-5">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-10 w-full !rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function TrackerSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading tracker" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-40 sm:h-8" />
          <Skeleton className="h-4 w-64 max-w-[70vw]" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-10 w-28 !rounded-xl" />
          <Skeleton className="h-10 w-28 !rounded-xl" />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, col) => (
          <div key={col} className="card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-7 !rounded-full" />
            </div>
            {Array.from({ length: 3 }, (_, item) => (
              <div key={item} className="space-y-2 rounded-xl border border-border p-3">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Pick a matching skeleton immediately for the destination route. */
export function SkeletonForRoute(pathname: string) {
  if (/^\/jobs\/\d+/.test(pathname)) return <JobDetailSkeleton />;
  if (pathname === "/jobs" || pathname.startsWith("/jobs?")) return <JobsPageSkeleton />;
  if (pathname.startsWith("/tracker")) return <TrackerSkeleton />;
  return <AppPageSkeleton />;
}

/** Public pages that wait on the server (blog list, blog post, CMS pages). */
export function PublicPageSkeleton({ variant = "list" }: { variant?: "list" | "article" }) {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main aria-busy="true" aria-label="Loading" className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        {variant === "article" ? (
          <div className="mx-auto max-w-3xl space-y-4">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-4 w-48" />
            <Skeleton className="my-6 aspect-[16/9] w-full !rounded-2xl" />
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className={`h-4 ${i % 3 === 2 ? "w-2/3" : "w-full"}`} />
            ))}
          </div>
        ) : (
          <>
            <Skeleton className="h-9 w-40" />
            <Skeleton className="mt-3 h-4 w-80 max-w-full" />
            <div className="mt-8 flex gap-2 border-b border-border pb-5">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-8 w-20 !rounded-full" />
              ))}
            </div>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="card overflow-hidden">
                  <Skeleton className="aspect-[16/9] w-full !rounded-none" />
                  <div className="space-y-3 p-5">
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-3 w-2/3" />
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
