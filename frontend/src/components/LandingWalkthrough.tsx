"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { BrandLogoIcon } from "@/components/BrandMark";

type DemoStepId = "match" | "tailor" | "autofill" | "outreach" | "profile" | "platform";

type DemoStep = {
  id: DemoStepId;
  num: string;
  label: string;
  badge: string;
  url: string;
  chip: string;
  caption: string;
  progress: number;
};

const JOB_URL = "careers.northwindlabs.example/jobs/senior-frontend-engineer";

/* One story across the whole home page: Asha Rao, 4 years frontend, applying to Northwind Labs. The numbers
   match the resume example and the morning shortlist further up the page. */
const STEPS: DemoStep[] = [
  {
    id: "match",
    num: "01",
    label: "Match score",
    badge: "In Chrome",
    url: JOB_URL,
    chip: "Side panel",
    caption: "Open a job on LinkedIn, Naukri, Indeed or a company site. The side panel shows how well you match and which skills are missing.",
    progress: 17,
  },
  {
    id: "tailor",
    num: "02",
    label: "Tailor resume",
    badge: "In Chrome",
    url: JOB_URL,
    chip: "Side panel",
    caption: "Rewrites your resume for this job using only facts you gave. Edit any line, preview the PDF, then download it.",
    progress: 34,
  },
  {
    id: "autofill",
    num: "03",
    label: "Fill the form",
    badge: "In Chrome",
    url: `${JOB_URL}/apply`,
    chip: "Side panel",
    caption: "Fills the application form and attaches your resume. You check everything and press Submit yourself.",
    progress: 50,
  },
  {
    id: "outreach",
    num: "04",
    label: "Reach out",
    badge: "In Chrome",
    url: JOB_URL,
    chip: "Side panel",
    caption: "Shows the recruiter and people from your college at the company, with a short note ready to copy.",
    progress: 67,
  },
  {
    id: "profile",
    num: "05",
    label: "Profile check",
    badge: "In Chrome",
    url: "naukri.com/mnjuser/profile",
    chip: "Side panel",
    caption: "Open your own Naukri or LinkedIn profile to see the search words recruiters use that your profile is missing.",
    progress: 83,
  },
  {
    id: "platform",
    num: "06",
    label: "Web dashboard",
    badge: "On the web",
    url: "applyalter.in/dashboard",
    chip: "Web app",
    caption: "A shortlist of fresh jobs every morning at {time}. Jobs you save in Chrome show up in the same tracker.",
    progress: 100,
  },
];


/**
 * Step-by-step demo of the Chrome extension and web app.
 * Keeps motion compositor-friendly and gives keyboard users a visible Pause/Play control.
 */
export function LandingWalkthrough({ morningLabel }: { morningLabel: string }) {
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(true);
  const baseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPlaying(false);
    }
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setActive((prev) => (prev + 1) % STEPS.length);
    }, 4400);
    return () => window.clearInterval(id);
  }, [playing]);

  const selectStep = (idx: number, focus = false) => {
    const next = (idx + STEPS.length) % STEPS.length;
    setActive(next);
    setPlaying(false);
    if (focus) tabRefs.current[next]?.focus();
    tabRefs.current[next]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };


  const current = STEPS[active];

  return (
    <>
      <section
        id="walkthrough"
        aria-label="Demo of the Chrome extension and web app"
        className="mx-auto mt-10 max-w-[1240px] scroll-mt-20 px-5 pb-16 sm:mt-12 sm:px-8"
      >
        <div className="rounded-[24px] border border-white/10 bg-[var(--deep)] p-4 text-white shadow-[0_24px_60px_rgba(21,26,35,0.18)] sm:p-5">
          {/* Top controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div
              role="tablist"
              aria-label="Demo steps"
              className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {STEPS.map((step, i) => {
                const selected = i === active;
                return (
                  <button
                    key={step.id}
                    ref={(el) => {
                      tabRefs.current[i] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`${baseId}-tab-${step.id}`}
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectStep(i)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowRight") {
                        e.preventDefault();
                        selectStep(active + 1, true);
                      } else if (e.key === "ArrowLeft") {
                        e.preventDefault();
                        selectStep(active - 1, true);
                      } else if (e.key === "Home") {
                        e.preventDefault();
                        selectStep(0, true);
                      } else if (e.key === "End") {
                        e.preventDefault();
                        selectStep(STEPS.length - 1, true);
                      }
                    }}
                    className={`focus-ring relative inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border px-3 py-2 text-[13px] font-semibold transition ${
                      selected
                        ? "border-white bg-white text-[#151a23]"
                        : "border-white/10 bg-white/[0.06] text-[#cbd5e1] hover:bg-white/[0.12] hover:text-white"
                    }`}
                  >
                    <span className="text-[11px] tabular-nums opacity-70">{step.num}</span>
                    <span>{step.label}</span>
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="absolute right-2.5 bottom-[3px] left-2.5 border-b-[2.5px] border-[var(--green)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="focus-ring inline-flex items-center gap-1.5 rounded-[9px] border border-white/20 bg-white/10 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-white/20"
              >
                {playing ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
                <span>{playing ? "Pause" : "Play"}</span>
              </button>
            </div>
          </div>

          {/* Browser + Side Panel Mockup */}
          <div
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${current.id}`}
            tabIndex={0}
            className="overflow-hidden rounded-[16px] border border-white/15 bg-[var(--surface)] text-[var(--foreground)]"
          >
            <div className="flex h-10 items-center gap-3 border-b border-[var(--line)] bg-[var(--surface-2)] px-3.5">
              <div className="flex gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </div>
              <div className="min-w-0 flex-1 truncate rounded-[7px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[12px] text-[var(--muted)]">
                {current.url}
              </div>
              <div className="inline-flex shrink-0 items-center gap-1.5 rounded-[7px] bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--accent)]">
                <BrandLogoIcon size={15} />
                <span className="hidden sm:inline">{current.chip}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_375px]">
              {/* Left: the page the user is on */}
              <div className="hidden border-r border-[var(--line)] bg-[var(--surface)] p-7 lg:block">
                {current.id === "match" && (
                  <>
                    <p className="text-[12px] font-bold tracking-[0.06em] text-[var(--accent)] uppercase">
                      Job post · read from the open tab
                    </p>
                    <h3 className="mt-1.5 text-[24px] font-bold tracking-[-0.02em]">Senior Frontend Engineer</h3>
                    <p className="mt-1 text-[14px] text-[var(--muted)]">Northwind Labs · Bengaluru · Hybrid · 3–6 years</p>
                    <p className="mt-4 text-[14.5px] leading-[1.6] text-body">
                      We’re looking for a frontend engineer with strong <b>React</b> and <b>TypeScript</b>, experience
                      with <b>Next.js</b> and <b>Node.js</b>, and some <b>GraphQL</b>.
                    </p>
                    <div className="mt-5 rounded-[12px] bg-[var(--accent-soft)] px-3.5 py-3 text-[13px] font-semibold text-[var(--accent)]">
                      Save the job from the side panel and it shows up in your tracker on the web.
                    </div>
                  </>
                )}

                {current.id === "tailor" && (
                  <>
                    <p className="text-[12px] font-bold tracking-[0.06em] text-[var(--success)] uppercase">
                      Only your own facts
                    </p>
                    <h3 className="mt-1.5 text-[22px] font-bold tracking-[-0.02em]">Your resume, rewritten for this job</h3>
                    <ul className="mt-4 space-y-2.5 text-[14.5px] text-body">
                      <li>• Skills the job asks for move to the top.</li>
                      <li>• Vague lines get the numbers that are already in your resume.</li>
                      <li>• Nothing you didn’t write gets added. Edit any line before you download.</li>
                      <li>• Want a bigger screen? Open the same resume in the web editor.</li>
                    </ul>
                  </>
                )}

                {current.id === "autofill" && (
                  <>
                    <div className="mb-3 flex items-center justify-between rounded-[10px] bg-[var(--success-soft)] px-3.5 py-2.5 text-[13px] font-semibold text-[var(--success)]">
                      <span>✓ Resume attached</span>
                      <span>Asha_Rao_Northwind.pdf</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 text-[13px]">
                      {[
                        ["Full name", "Asha Rao"],
                        ["Phone", "+91 98XXX XXXXX"],
                        ["Notice period", "30 days"],
                        ["Expected CTC", "You fill this"],
                      ].map(([k, v], i) => (
                        <div
                          key={k}
                          className={`flex items-center justify-between rounded-[9px] px-3 py-2.5 font-semibold ${
                            i < 3 ? "bg-[var(--success-soft)] text-[var(--success)]" : "bg-[var(--surface-2)] text-[var(--muted)]"
                          }`}
                        >
                          <span>{k}</span>
                          <span>{v}</span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-4 text-[13px] text-[var(--muted)]">
                      Works on Greenhouse, Lever, Ashby, Workday, LinkedIn Easy Apply and Naukri.
                    </p>
                  </>
                )}

                {current.id === "outreach" && (
                  <>
                    <p className="text-[12px] font-bold tracking-[0.06em] text-[var(--accent)] uppercase">
                      Get noticed, not just filed
                    </p>
                    <h3 className="mt-1.5 text-[22px] font-bold tracking-[-0.02em]">Find who to write to at Northwind Labs</h3>
                    <p className="mt-3 text-[14.5px] leading-[1.6] text-body">
                      The likely recruiter, the hiring manager and people from your college who work there, with a short
                      note written from your resume. You copy it and send it yourself.
                    </p>
                  </>
                )}

                {current.id === "profile" && (
                  <>
                    <p className="text-[12px] font-bold tracking-[0.06em] text-[var(--success)] uppercase">Your own profile</p>
                    <h3 className="mt-1.5 text-[22px] font-bold tracking-[-0.02em]">
                      Check your Naukri or LinkedIn profile on the page
                    </h3>
                    <p className="mt-3 text-[14.5px] leading-[1.6] text-body">
                      Compares your headline, summary and skills with live jobs for the role you want, and lists the search
                      words you’re missing. You approve every change. ApplyAlter never asks for your password.
                    </p>
                  </>
                )}

                {current.id === "platform" && (
                  <>
                    <p className="text-[12px] font-bold tracking-[0.06em] text-[var(--accent)] uppercase">
                      This morning · {morningLabel}
                    </p>
                    <h3 className="mt-1.5 text-[22px] font-bold tracking-[-0.02em]">Your shortlist is ready</h3>
                    <div className="mt-4 space-y-2 text-[13px] font-semibold">
                      <div className="flex items-center justify-between rounded-[9px] bg-[var(--success-soft)] px-3.5 py-2.5 text-[var(--success)]">
                        <span>92 · Senior Frontend Engineer · Northwind Labs</span>
                        <span>Resume tailored</span>
                      </div>
                      <div className="flex items-center justify-between rounded-[9px] bg-[var(--success-soft)] px-3.5 py-2.5 text-[var(--success)]">
                        <span>84 · Full Stack Developer · Kestrel Pay</span>
                        <span>2 people to ask</span>
                      </div>
                      <div className="flex items-center justify-between rounded-[9px] bg-[var(--surface-2)] px-3.5 py-2.5 text-[var(--muted)]">
                        <span className="line-through">Data Entry, work from home · ₹2,000 fee</span>
                        <span>Removed</span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Right: the Chrome side panel (or, for the last step, the web dashboard's actions) */}
              <div className="flex flex-col gap-3 bg-[var(--background)] p-4">
                <div className="flex items-center gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5">
                  <div className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-[var(--accent-soft)] text-[14px] font-bold text-[var(--accent)]">
                    {current.id === "profile" ? "A" : "N"}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-bold">
                      {current.id === "profile" ? "Asha Rao · your profile" : "Senior Frontend Engineer"}
                    </p>
                    <p className="truncate text-[11.5px] text-[var(--muted)]">
                      {current.id === "profile" ? "Naukri · Frontend engineer" : "Northwind Labs · Bengaluru"}
                    </p>
                  </div>
                </div>

                {current.id === "match" && (
                  <>
                    <div className="rounded-[16px] bg-[var(--deep)] p-4 text-white">
                      <div className="flex justify-between text-[11.5px] text-[var(--on-deep-muted)]">
                        <span>MATCH SCORE</span>
                        <span>4 of 5 skills</span>
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2.5">
                        <span className="text-[40px] leading-none font-bold tabular-nums">92</span>
                        <span className="text-[12px] text-[var(--on-deep-muted)]">Fits your 4 years and the role’s level</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">✓ React</span>
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">✓ TypeScript</span>
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">✓ Next.js</span>
                        <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-red-300">× GraphQL</span>
                      </div>
                    </div>
                    <div className="space-y-2 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3">
                      <div className="rounded-[10px] bg-[var(--green)] px-3.5 py-2.5 text-center text-[13px] font-bold text-white">
                        Tailor my resume →
                      </div>
                      <div className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-center text-[13px] font-semibold">
                        Find who to contact →
                      </div>
                    </div>
                  </>
                )}

                {current.id === "tailor" && (
                  <div className="space-y-2.5">
                    <div className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
                      <p className="text-[13px] font-bold">Resume tailored for this job</p>
                      <p className="aa-strike mt-2 text-[12px]">Helped team with performance</p>
                      <p className="mt-1 rounded-[8px] bg-[var(--success-soft)] px-2.5 py-2 text-[12px] font-medium text-[var(--success)]">
                        Cut page load from 4.1s to 1.6s with Next.js image and code splitting
                      </p>
                      <p className="mt-2 font-mono text-[11.5px] text-[var(--muted)]">‸ the numbers were in your old resume</p>
                    </div>
                    <div className="space-y-2 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3">
                      <div className="rounded-[10px] bg-[var(--green)] px-3.5 py-2.5 text-center text-[13px] font-bold text-white">
                        ↓ Download PDF
                      </div>
                      <div className="rounded-[10px] border border-[var(--border-strong)] px-3.5 py-2.5 text-center text-[13px] font-semibold">
                        Fill the form →
                      </div>
                    </div>
                  </div>
                )}

                {current.id === "autofill" && (
                  <div className="space-y-2.5">
                    <div className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
                      <p className="text-[16px] font-bold">Filled 13 of 14 fields</p>
                      <p className="text-[12px] text-[var(--muted)]">1 question left for you to answer</p>
                      <div className="mt-2.5 space-y-1.5 text-[12px] font-semibold">
                        <div className="flex justify-between rounded-[7px] bg-[var(--success-soft)] px-2.5 py-1.5 text-[var(--success)]">
                          <span>✓ Profile details</span>
                          <span>8 fields</span>
                        </div>
                        <div className="flex justify-between rounded-[7px] bg-[var(--success-soft)] px-2.5 py-1.5 text-[var(--success)]">
                          <span>✓ Resume attached</span>
                          <span>Done</span>
                        </div>
                      </div>
                    </div>
                    <div className="rounded-[10px] border border-[var(--border-strong)] px-3.5 py-2.5 text-center text-[13px] font-semibold">
                      Check the form, then press Submit
                    </div>
                  </div>
                )}

                {current.id === "outreach" && (
                  <div className="space-y-2.5">
                    <div className="space-y-1.5 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3 text-[12.5px] font-semibold">
                      <div className="flex justify-between rounded-[8px] bg-[var(--accent-soft)] px-2.5 py-2 text-[var(--accent)]">
                        <span>Meera N. · Recruiter</span>
                        <span>Selected</span>
                      </div>
                      <div className="flex justify-between rounded-[8px] bg-[var(--surface-2)] px-2.5 py-2">
                        <span>Riya D. · From your college</span>
                        <span className="text-[var(--muted)]">Message</span>
                      </div>
                    </div>
                    <div className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3 text-[12px] leading-relaxed text-body">
                      “Hi Meera, I just applied for the Senior Frontend Engineer role at Northwind Labs. I have 4 years of
                      React and TypeScript, and cut our checkout load time from 4.1s to 1.6s. Happy to share more.”
                      <div className="mt-2.5 rounded-[9px] bg-[var(--green)] px-3 py-2 text-center text-[12.5px] font-bold text-white">
                        Copy LinkedIn note (192 / 300)
                      </div>
                    </div>
                  </div>
                )}

                {current.id === "profile" && (
                  <div className="space-y-2.5">
                    <div className="rounded-[16px] bg-[var(--deep)] p-4 text-white">
                      <p className="text-[11.5px] text-[var(--on-deep-muted)]">PROFILE SCORE</p>
                      <div className="mt-1 flex items-baseline gap-2.5">
                        <span className="text-[38px] leading-none font-bold tabular-nums">64</span>
                        <span className="text-[12px] text-emerald-300">82 after 3 fixes</span>
                      </div>
                      <p className="mt-2 text-[12px] text-[var(--on-deep-muted)]">Missing: Next.js, Frontend Developer, Web Performance</p>
                    </div>
                    <div className="space-y-2 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3">
                      <div className="rounded-[10px] bg-[var(--green)] px-3.5 py-2.5 text-center text-[13px] font-bold text-white">
                        Copy new headline
                      </div>
                      <div className="rounded-[10px] border border-[var(--border-strong)] px-3.5 py-2.5 text-center text-[13px] font-semibold">
                        See all 3 fixes
                      </div>
                    </div>
                  </div>
                )}

                {current.id === "platform" && (
                  <div className="space-y-2.5">
                    <div className="rounded-[16px] bg-[var(--deep)] p-4 text-white">
                      <p className="text-[11.5px] text-[var(--on-deep-muted)]">YOUR TRACKER</p>
                      <p className="mt-1.5 text-[13.5px] leading-snug text-white">Saved 6 · Applied 4 · Interview 1</p>
                      <p className="mt-1 text-[12px] text-[var(--on-deep-muted)]">Follow-up due today: Kestrel Pay</p>
                    </div>
                    <div className="space-y-2 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3">
                      <div className="rounded-[10px] bg-[var(--green)] px-3.5 py-2.5 text-center text-[13px] font-bold text-white">
                        Open tracker →
                      </div>
                      <div className="rounded-[10px] border border-[var(--border-strong)] px-3.5 py-2.5 text-center text-[13px] font-semibold">
                        Edit resume on the web
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Caption + progress bar */}
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="flex items-center gap-2.5 text-[13.5px] text-[#e2e8f0]">
              <span className="shrink-0 rounded-[6px] border border-indigo-400/50 bg-indigo-500/35 px-2.5 py-0.5 text-[11.5px] font-bold text-indigo-200">
                {current.badge}
              </span>
              <span>{current.caption.replace("{time}", morningLabel)}</span>
            </p>
            <div aria-hidden="true" className="h-1.5 w-48 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-indigo-400 transition-[width] duration-300"
                style={{ width: `${current.progress}%` }}
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
