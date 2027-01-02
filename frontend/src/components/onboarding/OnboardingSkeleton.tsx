import { BrandLockup } from "../BrandMark";
import { Skeleton } from "../ui";
import { SECTIONS } from "./sections";

/* Setup while it loads. Setup always opens on its first step, so everything that never changes (the bar, the step list, the
   step's title) is really there from the start and only what we still have to read is a grey shape: nothing jumps when it
   comes. Same classes as OnboardingFlow: change both. */
export function OnboardingSkeleton() {
  return (
    <div className="aa-app-bg" aria-busy="true" aria-label="Loading">
      <div className="aa-wrap">
        <div className="aa-frame">
          <header className="aa-top flex items-center justify-between gap-4 px-3 sm:px-5" style={{ minBlockSize: 64 }}>
            <BrandLockup variant="dark" iconSize={28} textClassName="text-[20px]" />
            <span className="hidden text-[14px] font-medium text-[var(--on-deep-muted)] md:block">
              Set up once. Every form is filled from these details.
            </span>
          </header>
          <div className="aa-inner">
            <div className="grid min-h-0 grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)]">
              <aside className="hidden flex-col border-r border-[var(--line)] bg-[var(--panel)] p-5 lg:flex">
                <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-center justify-between text-[13px] font-bold">
                    <span className="text-[var(--ink)]">Profile strength</span>
                    <Skeleton className="h-3 w-8" />
                  </div>
                  <Skeleton className="mt-2 h-2 w-full !rounded-full" />
                  <p className="mt-2 text-[12px] leading-[1.4] text-[var(--muted)]">
                    The more you fill in, the fewer questions forms leave open.
                  </p>
                </div>
                <div className="mt-5 flex flex-col gap-1">
                  {SECTIONS.map((s, i) => (
                    <div
                      key={s.id}
                      className={`flex items-center justify-between gap-2 rounded-[12px] px-3 py-2.5 text-[14px] ${
                        i === 0 ? "bg-[var(--deep)] font-semibold text-white" : "font-medium text-[var(--anav-text)]"
                      }`}
                    >
                      <span className="truncate">{s.label}</span>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          i === 0 ? "bg-white text-[var(--deep)]" : "bg-[var(--line)] text-[var(--muted)]"
                        }`}
                      >
                        {s.num}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-auto px-2 pt-5 text-[12px] leading-[1.45] text-[var(--muted)]">
                  Saved after every step.
                  <br />
                  We never ask for gender, caste, disability, date of birth, Aadhaar or PAN.
                </p>
              </aside>

              <main className="flex min-w-0 flex-col overflow-y-auto px-4 py-5 sm:px-8 sm:py-7 lg:px-12 lg:py-6">
                <div className="mb-4 flex gap-2 overflow-x-auto pb-1 lg:hidden">
                  {SECTIONS.map((s, i) => (
                    <span
                      key={s.id}
                      className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold ${
                        i === 0
                          ? "bg-[var(--deep)] text-white"
                          : "border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]"
                      }`}
                    >
                      {s.num}. {s.label}
                    </span>
                  ))}
                </div>
                <div className="mx-auto flex w-full max-w-[1160px] flex-col">
                  <StepOneTitle />
                  <section className="card p-6 sm:p-7">
                    <div className="flex flex-col items-center justify-center gap-3 rounded-[16px] border-2 border-dashed border-[var(--border-strong)] bg-[var(--off)] px-6 py-14">
                      <Skeleton className="h-12 w-12 !rounded-[12px]" />
                      <Skeleton className="my-1 h-4 w-52 max-w-full" />
                      <Skeleton className="my-1 h-3 w-36" />
                      <Skeleton className="mt-1 h-[42px] w-[116px] !rounded-[12px]" />
                    </div>
                    <div className="mt-5 flex justify-center border-t border-[var(--line)] pt-5">
                      <Skeleton className="my-1 h-3 w-48" />
                    </div>
                  </section>
                </div>
              </main>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The first step's title, the same while it loads and after. */
export function StepOneTitle() {
  return (
    <div className="mb-5">
      <p className="text-[13px] font-semibold text-[var(--green)]">Step 1 of 6</p>
      <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">Upload your resume</h1>
      <p className="mt-1 text-[15px] text-[var(--muted)]">We read your details from it. You check them in the next steps.</p>
    </div>
  );
}
