import { Lock, Mail } from "lucide-react";
import { PanelMock } from "@/components/PanelMock";

/** One browser window on the home page: the web app's morning list, a tailored line and a recruiter email, with the
 *  extension's box beside it (`PanelMock`, the same picture as on /chrome-extension). */
export function LandingHeroShowcase({ runClock }: { runClock: string }) {
  return (
    <div className="anim-enter anim-enter-delay-2 mx-auto mt-10 max-w-[1080px] sm:mt-12">
      <div className="overflow-hidden rounded-[20px] border border-[var(--line)] bg-[var(--surface)] shadow-[0_24px_64px_-28px_rgba(15,23,42,0.22)]">
        {/* Browser Chrome Top Bar */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--background)] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
          </div>

          <div className="flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1 text-[12px] text-[var(--muted)]">
            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">applyalter.in/dashboard</span>
          </div>

          <span className="hidden text-[12px] font-semibold text-[var(--muted)] sm:inline">
            Web App + Extension
          </span>
        </div>

        {/* Left = the web app, right = the extension's box */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.68fr)_minmax(320px,0.95fr)]">
          {/* Left: Web App Dashboard */}
          <div className="flex flex-col bg-[var(--background)]/55 p-4 sm:p-6">
            {/* Morning Shortlist Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
              <span className="text-[14px] font-semibold">Ready at {runClock}: 4 new jobs that fit</span>
              <span className="text-[12px] text-[var(--muted)]">38 read, fake ones left out</span>
            </div>

            {/* Two Interior Workspace Cards */}
            <div className="mt-4 grid flex-1 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,0.92fr)_minmax(0,1.15fr)]">
              {/* Left Stack: Shortlisted Role + Recruiter Email Draft */}
              <div className="flex flex-col gap-3.5">
                <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-bold tracking-[-0.015em]">Senior Frontend Engineer</p>
                      <p className="mt-0.5 truncate text-[13px] text-[var(--muted)]">
                        Northwind Labs · Bengaluru
                      </p>
                    </div>
                    <span className="shrink-0 text-[16px] font-bold tracking-[-0.02em] text-[var(--success)] tabular-nums">
                      88%
                    </span>
                  </div>
                  <p className="mt-3 text-[12px] text-[var(--muted)]">₹24–32 LPA · Hybrid · 2 days ago</p>
                </div>

                <div className="flex-1 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-bold">
                      <Mail className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
                      Recruiter email ready
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--success)]">Verified</span>
                  </div>
                  <p className="mt-2 truncate text-[12px] font-medium text-[var(--muted)]">
                    To: hiring@northwind.in
                  </p>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-[1.45] text-body">
                    “Hi Priya, as a Senior Frontend Engineer with 4+ years building React &amp; Next.js payment flows…”
                  </p>
                  <div className="mt-3 inline-flex items-center rounded-[8px] border border-[var(--border-strong)] px-3 py-1.5 text-[12px] font-semibold">
                    Send from Gmail
                  </div>
                </div>
              </div>

              {/* Right Card: ATS Resume Tailor Diff */}
              <div className="flex flex-col justify-between rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[15px] font-bold tracking-[-0.015em]">Resume for this job</p>
                    <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[12px] font-bold text-[var(--foreground)] tabular-nums">
                      61% → 88%
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--muted)]">One line, before and after</p>

                  <div className="mt-3.5 space-y-2.5">
                    <div className="rounded-[12px] border border-[var(--green)]/25 bg-[var(--mint)]/45 p-3 dark:bg-[var(--mint)]/15">
                      <p className="text-[13px] leading-[1.45] font-semibold text-[var(--foreground)]">
                        + Built real-time payment checkout dashboard using React &amp; Next.js (40k monthly users)
                      </p>
                    </div>
                    <div className="rounded-[12px] border border-[var(--line)] bg-[var(--background)] p-3">
                      <p className="aa-strike text-[13px] leading-[1.45]">
                        Worked on website UI and checkout flows with JavaScript
                      </p>
                    </div>
                  </div>
                </div>

                <p className="mt-3.5 text-[12px] text-[var(--muted)]">
                  Only real facts from your resume · Editable A4 PDF
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[var(--background)]/55 p-4 pt-0 sm:p-6 sm:pt-0 lg:pt-6 lg:pl-0">
            <PanelMock view="job" role="Senior Frontend Engineer" company="Northwind Labs · Bengaluru" />
          </div>
        </div>
      </div>
    </div>
  );
}
