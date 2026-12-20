import { Check, Lock, Mail, Sparkles } from "lucide-react";
import { BrandLogoIcon } from "@/components/BrandMark";

/** Option 1 centered-spotlight product stage: unified browser window pairing the Web App workspace
 *  (daily shortlist, ATS resume tailor diff, verified recruiter email) with the docked Chrome extension
 *  side panel (88% fit ring, skill chips, Tailor Resume, Fill This Form + PDF attached). */
export function LandingHeroShowcase({ runClock }: { runClock: string }) {
  return (
    <div className="anim-enter anim-enter-delay-2 mx-auto mt-10 max-w-[1080px] sm:mt-12">
      <div className="overflow-hidden rounded-[24px] border border-[var(--line)] bg-[var(--surface)] shadow-[0_24px_64px_-28px_rgba(15,23,42,0.22)]">
        {/* Browser Chrome Top Bar */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--background)] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ef4444]/75" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#f59e0b]/75" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#22c55e]/75" />
          </div>

          <div className="flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1 text-[12px] text-[var(--muted)]">
            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">applyalter.in/dashboard</span>
          </div>

          <span className="hidden text-[11.5px] font-semibold text-[var(--muted)] sm:inline">
            Web App + Side Panel
          </span>
        </div>

        {/* Main Browser Viewport: Left = Web App · Right = Docked Chrome Extension Side Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.68fr)_minmax(290px,0.92fr)]">
          {/* Left: Web App Dashboard */}
          <div className="bg-[var(--background)]/55 p-4 sm:p-6">
            {/* Morning Shortlist Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold sm:text-[14px]">
                <Sparkles className="h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" />
                <span>
                  This morning ({runClock}) · 38 jobs scanned → <strong>4 best matches</strong>
                </span>
              </div>
              <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--foreground)]">
                Scams filtered
              </span>
            </div>

            {/* Two Interior Workspace Cards */}
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,0.92fr)_minmax(0,1.15fr)]">
              {/* Left Stack: Shortlisted Role + Recruiter Email Draft */}
              <div className="flex flex-col gap-3.5">
                <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-bold tracking-[-0.015em]">Senior Frontend Engineer</p>
                      <p className="mt-0.5 truncate text-[12.5px] text-[var(--muted)]">
                        Northwind Labs · Bengaluru
                      </p>
                    </div>
                    <span className="shrink-0 rounded-[7px] bg-[var(--mint)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--foreground)] tabular-nums">
                      92% Match
                    </span>
                  </div>
                  <p className="mt-3 text-[12px] text-[var(--muted)]">₹24–32 LPA · Hybrid · 2 days ago</p>
                </div>

                <div className="flex-1 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-bold">
                      <Mail className="h-3.5 w-3.5 text-[var(--green)]" aria-hidden="true" />
                      Recruiter email ready
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--green)]">Verified</span>
                  </div>
                  <p className="mt-2 truncate text-[12px] font-medium text-[var(--muted)]">
                    To: hiring@northwind.in
                  </p>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-[1.45] text-body">
                    “Hi Priya, as a Senior Frontend Engineer with 4+ years building React &amp; Next.js payment flows…”
                  </p>
                  <div className="mt-3 inline-flex items-center rounded-[8px] bg-[var(--green)] px-3 py-1.5 text-[12px] font-semibold text-white">
                    Send from Gmail
                  </div>
                </div>
              </div>

              {/* Right Card: ATS Resume Tailor Diff */}
              <div className="flex flex-col justify-between rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[14.5px] font-bold tracking-[-0.015em]">ATS Resume Tailor</p>
                    <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--foreground)] tabular-nums">
                      61% → 88% match
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--muted)]">Tailored bullet improvements</p>

                  <div className="mt-3.5 space-y-2.5">
                    <div className="rounded-[12px] border border-[var(--green)]/25 bg-[var(--mint)]/45 p-3 dark:bg-[var(--mint)]/15">
                      <p className="text-[12.5px] leading-[1.45] font-semibold text-[var(--foreground)]">
                        + Built real-time payment checkout dashboard using React &amp; Next.js (40k monthly users)
                      </p>
                    </div>
                    <div className="rounded-[12px] border border-[var(--line)] bg-[var(--background)] p-3">
                      <p className="aa-strike text-[12.5px] leading-[1.45]">
                        Worked on website UI and checkout flows with JavaScript
                      </p>
                    </div>
                  </div>
                </div>

                <p className="mt-3.5 font-mono text-[11px] text-[var(--muted)]">
                  Only real facts from your resume · Editable A4 PDF
                </p>
              </div>
            </div>
          </div>

          {/* Right: Docked Chrome Extension Side Panel */}
          <aside
            aria-label="Chrome extension side panel preview"
            className="flex flex-col justify-between border-t border-[var(--line)] bg-[var(--deep)] p-5 text-white lg:border-t-0 lg:border-l lg:border-[var(--on-deep-line)]"
          >
            <div>
              {/* Side panel header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BrandLogoIcon size={20} variant="dark" />
                  <div className="leading-tight">
                    <span className="block text-[14px] font-bold tracking-[-0.02em]">applyalter</span>
                    <span className="block text-[11px] text-[var(--on-deep-muted)]">Chrome Extension</span>
                  </div>
                </div>
                <span className="h-2 w-2 rounded-full bg-[var(--mint)]" aria-hidden="true" />
              </div>

              {/* Fit Score Ring */}
              <div className="mt-6 flex flex-col items-center">
                <div className="relative flex h-[116px] w-[116px] items-center justify-center">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="none"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="9"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="none"
                      stroke="var(--mint)"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={314.16}
                      strokeDashoffset={314.16 * 0.12}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[28px] leading-none font-bold tracking-[-0.03em] tabular-nums">88%</span>
                    <span className="mt-1 text-[11px] font-medium text-[var(--on-deep-muted)]">Fit Score</span>
                    <span className="text-[10.5px] font-semibold text-[var(--mint)]">High Match</span>
                  </div>
                </div>

                {/* Matched skill pills */}
                <div className="mt-4 flex flex-wrap justify-center gap-1.5 text-[11.5px] font-semibold">
                  {["React", "TypeScript", "Next.js"].map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1 rounded-[7px] border border-white/15 bg-white/10 px-2.5 py-1 text-[var(--on-deep-chip)]"
                    >
                      {skill}
                      <Check className="h-3 w-3 text-[var(--mint)]" aria-hidden="true" />
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Action buttons & PDF attachment confirmation */}
            <div className="mt-6 space-y-2.5">
              <div className="rounded-[10px] border border-white/20 bg-white/10 px-3 py-2 text-center text-[13px] font-semibold text-white">
                Tailor Resume
              </div>
              <div className="rounded-[10px] bg-[var(--green)] px-3 py-2.5 text-center text-[13.5px] font-bold text-white shadow-sm">
                Fill This Form
              </div>
              <p className="flex items-center justify-center gap-1.5 pt-1 text-[11.5px] text-[var(--on-deep-muted)]">
                <Check className="h-3.5 w-3.5 text-[var(--mint)]" aria-hidden="true" />
                <span>Asha_Resume.pdf attached</span>
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
