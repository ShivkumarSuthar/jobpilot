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
