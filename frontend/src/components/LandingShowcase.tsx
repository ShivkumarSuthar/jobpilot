"use client";

import {
  Briefcase,
  Calendar,
  Check,
  Columns2,
  FileText,
  Mail,
  MoreHorizontal,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
} from "lucide-react";
import { useState } from "react";
import { BrandLogoIcon } from "@/components/BrandMark";
import { sparks } from "@/lib/sparks";

type PreviewTab = "match" | "apply" | "daily";

/**
 * Interactive Chrome + ApplyAlter side-panel preview shown on the landing page when no screen recording is set.
 * Reflects the real extension tabs (This tab / Apply / Daily jobs) and the green/blue/purple autofill outlines.
 */
export function ExtensionPreview() {
  const [tab, setTab] = useState<PreviewTab>("match");

  const tabs: { id: PreviewTab; label: string }[] = [
    { id: "match", label: "1. Match & Tailor" },
    { id: "apply", label: "2. Form Autofill" },
    { id: "daily", label: "3. Daily & Outreach" },
  ];

  return (
    <div className="overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.28)]">
      {/* Chrome top bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--line)] bg-[var(--background)] px-3.5 py-3 sm:gap-3 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2" aria-hidden="true">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--border-strong)] sm:h-3 sm:w-3" />
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--border-strong)] sm:h-3 sm:w-3" />
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--border-strong)] sm:h-3 sm:w-3" />
          <span className="ml-1 min-w-0 truncate rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] text-[var(--muted)] sm:ml-2 sm:px-3 sm:text-[12px]">
            {tab === "apply"
              ? "boards.greenhouse.io/acme/jobs/backend-engineer"
              : tab === "daily"
                ? "naukri.com/jobs-in-bengaluru"
                : "linkedin.com/jobs/view/senior-backend-engineer"}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Extension preview tabs">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`focus-ring rounded-full px-2.5 py-1 text-[12px] font-semibold transition sm:px-3 sm:text-[12.5px] ${
                  active
                    ? "bg-[var(--deep)] text-white"
                    : "border border-[var(--line)] bg-[var(--surface)] text-body hover:border-[var(--border-strong)]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Browser page + Side panel split */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]">
        {/* Left: Job post / application form in the browser tab */}
        <div className="min-w-0 border-b border-[var(--line)] bg-[var(--background)] p-4 text-left sm:p-7 lg:border-r lg:border-b-0">
          {tab === "match" && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--foreground)]">
                  Open in your tab
                </span>
                <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--success)]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Scam check: clean
                </span>
              </div>
              <h3 className="mt-4 text-[20px] font-bold tracking-[-0.02em] text-[var(--foreground)] sm:text-[22px]">
                Backend Engineer (Python / FastAPI)
              </h3>
              <p className="mt-1 text-[13.5px] text-[var(--muted)]">Acme Payments · Bengaluru (Hybrid) · 2–4 yrs · Posted 6h ago</p>

              <div className="mt-5 space-y-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-[13.5px] leading-[1.6] text-body">
                <p className="font-semibold text-[var(--foreground)]">What the job asks for</p>
                <p>
                  Build high-throughput APIs in <span className="aa-highlight">Python</span> and{" "}
                  <span className="aa-highlight">FastAPI</span> backed by <span className="aa-highlight">PostgreSQL</span>,{" "}
                  <span className="aa-highlight">Redis</span>, and Docker. Experience with payment webhooks and{" "}
                  <span className="rounded border border-dashed border-[var(--warning)] px-1.5 py-0.5 text-[12.5px] font-semibold text-[var(--warning)]">
                    Kafka
                  </span>{" "}
                  is a plus.
                </p>
              </div>

              <div className="mt-4 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <p className="text-[12px] font-semibold tracking-[0.06em] text-[var(--muted)] uppercase">
                  Tailored bullet preview (from your real resume)
                </p>
                <p className="mt-2 text-[13px] text-[var(--muted)]">
                  <span className="aa-strike">Worked on backend APIs for internal billing services.</span>
                </p>
                <p className="mt-1.5 text-[13.5px] font-medium text-[var(--foreground)]">
                  Built FastAPI + PostgreSQL REST endpoints handling billing webhooks with Redis caching.
                </p>
              </div>
            </div>
          )}

          {tab === "apply" && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--foreground)]">
                  Application form in your tab
                </span>
                <span className="text-[12px] font-medium text-[var(--muted)]">Color-coded before you submit</span>
              </div>

              <div className="mt-4 space-y-3 text-[13px]">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[12px] border-2 border-[var(--success)] bg-[var(--surface)] px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold text-[var(--success)]">Apply profile · Green</p>
                    <p className="mt-0.5 font-medium text-[var(--foreground)]">Asha Rao</p>
                  </div>
                  <div className="rounded-[12px] border-2 border-[var(--success)] bg-[var(--surface)] px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold text-[var(--success)]">Apply profile · Green</p>
                    <p className="mt-0.5 font-medium text-[var(--foreground)]">+91 98••• ••210 · 30 days notice</p>
                  </div>
                </div>

                <div className="rounded-[12px] border-2 border-[var(--info)] bg-[var(--surface)] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[var(--info)]">Saved answer · Blue (reused free)</p>
                  <p className="mt-0.5 text-[12px] text-[var(--muted)]">Are you eligible to work in India without sponsorship?</p>
                  <p className="mt-0.5 font-medium text-[var(--foreground)]">Yes, Indian citizen based in Bengaluru.</p>
                </div>

                <div className="rounded-[12px] border-2 border-[var(--accent)] bg-[var(--surface)] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[var(--accent)]">AI answer · Purple (only when clicked)</p>
                  <p className="mt-0.5 text-[12px] text-[var(--muted)]">Why do you want to join Acme Payments?</p>
                  <p className="mt-0.5 font-medium text-[var(--foreground)]">
                    My FastAPI and PostgreSQL webhook experience maps directly to your settlement pipeline...
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5">
                  <span className="inline-flex items-center gap-2 font-medium text-[var(--foreground)]">
                    <Upload className="h-4 w-4 text-[var(--success)]" aria-hidden="true" />
                    Asha_Rao_Resume_Acme_Payments.pdf attached
                  </span>
                  <span className="rounded-[8px] border border-[var(--border-strong)] px-2.5 py-1 text-[12px] font-semibold text-[var(--foreground)]">
                    You press Submit
                  </span>
                </div>
              </div>
            </div>
          )}

          {tab === "daily" && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--foreground)]">
                  Search &amp; profile tools
                </span>
                <span className="text-[12px] font-medium text-[var(--muted)]">Sorted newest first · New / Seen tags</span>
              </div>

              <div className="mt-4 space-y-2.5">
                {[
                  { title: "Backend Engineer · Razorpay", meta: "Bengaluru · 2h ago", badge: "New", score: "91%" },
                  { title: "Python API Developer · FinBox", meta: "Remote (India) · 5h ago", badge: "New", score: "86%" },
                  { title: "Platform Engineer · Postman", meta: "Bengaluru · 1d ago", badge: "Seen", score: "82%" },
                ].map((job) => (
                  <div
                    key={job.title}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--foreground)]">{job.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            job.badge === "New"
                              ? "bg-[var(--success-soft)] text-[var(--success)]"
                              : "bg-[var(--panel)] text-[var(--muted)]"
                          }`}
                        >
                          {job.badge}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">{job.meta}</p>
                    </div>
                    <span className="rounded-full bg-[var(--deep)] px-3 py-1 text-[12.5px] font-bold text-white tabular-nums">
                      {job.score} fit
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: ApplyAlter Chrome Side Panel (Emerald Studio) */}
        <div className="flex min-w-0 flex-col justify-between bg-[var(--surface)] p-4 text-left sm:p-5">
          <div>
            {/* Side panel brand header — keeps ApplyAlter's exact 3-color chevron logo */}
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <BrandLogoIcon size={22} />
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-bold tracking-[-0.01em] text-[var(--foreground)]">
                    applyalter{" "}
                    <span className="font-normal text-[var(--muted)]">
                      · {tab === "match" ? "This tab" : tab === "apply" ? "Apply" : "Daily jobs"}
                    </span>
                  </p>
                  <p className="truncate text-[11.5px] text-[var(--muted)]">
                    {tab === "match"
                      ? "Backend Engineer · Acme Payments"
                      : tab === "apply"
                        ? "Greenhouse application form"
                        : "Fresh shortlist & recruiter reach"}
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--background)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--foreground)] tabular-nums">
                <Sparkles className="h-3 w-3 text-[var(--green)]" aria-hidden="true" />
                96 Sparks
              </span>
            </div>

            {/* 1-tap section pills inside This tab */}
            <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden="true">
              {[
                { id: "Overview", active: tab === "daily" },
                { id: "Fit", active: tab === "match" },
                { id: "Resume", active: false },
                { id: "Apply", active: tab === "apply" },
                { id: "Reach", active: false },
              ].map((pill) => (
                <span
                  key={pill.id}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    pill.active
                      ? "bg-[var(--green)] text-white"
                      : "border border-[var(--line)] bg-[var(--background)] text-[var(--muted)]"
                  }`}
                >
                  {pill.id}
                </span>
              ))}
            </div>

            {tab === "match" && (
              <div className="mt-3.5 space-y-3.5">
                {/* Circular Fit Score Ring card */}
                <div className="flex items-center gap-4 rounded-[16px] border border-[var(--line)] bg-[var(--background)] p-3.5">
                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
                    <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                      <circle cx="32" cy="32" r="26" fill="none" stroke="var(--line)" strokeWidth="6" />
                      <circle
                        cx="32"
                        cy="32"
                        r="26"
                        fill="none"
                        stroke="var(--green)"
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray="163.36"
                        strokeDashoffset="19.6"
                      />
                    </svg>
                    <span className="absolute text-[15px] font-bold tracking-[-0.02em] text-[var(--foreground)] tabular-nums">
                      88%
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--success)]">
                        Strong fit
                      </span>
                      <span className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                        Scam check: clean
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13px] font-semibold text-[var(--foreground)]">
                      Ready to tailor for this role
                    </p>
                    <p className="text-[11.5px] text-[var(--muted)]">Uses only verified facts from your resume.</p>
                  </div>
                </div>

                <div>
                  <p className="text-[11.5px] font-semibold text-[var(--muted)]">Matched from your resume</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {["Python", "FastAPI", "PostgreSQL", "Redis", "Docker"].map((s) => (
                      <span
                        key={s}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--success)]"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" /> {s}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11.5px] font-semibold text-[var(--muted)]">Missing (listed as nice-to-have)</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--warning)]">
                      Kafka · optional
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--mint)]/60 px-3 py-2 text-[12px]">
                  <span className="font-semibold text-[var(--foreground)]">Tailored Resume Ready</span>
                  <span className="font-medium text-[var(--muted)]">0 invented facts</span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-[12px] bg-[var(--green)] px-3 py-2.5 text-center text-[13px] font-semibold text-white">
                    Tailor resume · 3 Sparks
                  </div>
                  <div className="rounded-[12px] border border-[var(--border-strong)] bg-[var(--background)] px-3 py-2.5 text-center text-[13px] font-semibold text-[var(--foreground)]">
                    Cover letter · 2 Sparks
                  </div>
                </div>
              </div>
            )}

            {tab === "apply" && (
              <div className="mt-3.5 space-y-3">
                <div className="rounded-[14px] border border-[var(--line)] bg-[var(--background)] p-3.5">
                  <p className="text-[12.5px] font-semibold text-[var(--foreground)]">Ready to fill 9 empty fields</p>
                  <ul className="mt-2 space-y-1.5 text-[12.5px] text-body">
                    <li className="flex items-center justify-between">
                      <span>6 from Apply profile</span>
                      <span className="font-semibold text-[var(--success)]">Free</span>
                    </li>
                    <li className="flex items-center justify-between">
                      <span>2 from Saved answers</span>
                      <span className="font-semibold text-[var(--info)]">Free</span>
                    </li>
                    <li className="flex items-center justify-between">
                      <span>1 open question (optional AI)</span>
                      <span className="font-semibold text-[var(--accent)]">1 Spark</span>
                    </li>
                  </ul>
                </div>

                <div className="rounded-[14px] border border-[var(--line)] bg-[var(--background)] p-3.5 text-[12.5px] text-body">
                  <p className="font-semibold text-[var(--foreground)]">Left for you (never auto-filled)</p>
                  <p className="mt-1 text-[var(--muted)]">
                    Personal declarations, consent checkboxes, and pressing the final Submit button.
                  </p>
                </div>

                <div className="rounded-[12px] bg-[var(--green)] px-4 py-2.5 text-center text-[13px] font-semibold text-white">
                  Fill This Form · Free
                </div>
              </div>
            )}

            {tab === "daily" && (
              <div className="mt-3.5 space-y-2.5">
                <div className="rounded-[14px] border border-[var(--line)] bg-[var(--background)] p-3.5">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--foreground)]">
                    <Mail className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                    Recruiter &amp; alumni outreach
                  </p>
                  <p className="mt-1 text-[12.5px] text-body">
                    Find hiring managers or alumni at the company, verify work email, and send via your Gmail.
                  </p>
                </div>

                <div className="rounded-[14px] border border-[var(--line)] bg-[var(--background)] p-3.5">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--foreground)]">
                    <UserCheck className="h-3.5 w-3.5 text-[var(--success)]" aria-hidden="true" />
                    LinkedIn &amp; Naukri profile check
                  </p>
                  <p className="mt-1 text-[12.5px] text-body">
                    Open your own profile to see your free recruiter-search score and headline fixes.
                  </p>
                </div>

                <div className="rounded-[14px] border border-[var(--line)] bg-[var(--background)] p-3.5">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--foreground)]">
                    <FileText className="h-3.5 w-3.5 text-[var(--info)]" aria-hidden="true" />
                    Morning shortlist · Free
                  </p>
                  <p className="mt-1 text-[12.5px] text-body">
                    Fresh matched jobs arrive in your Daily jobs tab before you start applying.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom 5-tab navigation + safety line */}
          <div className="mt-4 border-t border-[var(--line)] pt-3">
            <div className="grid grid-cols-5 gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--background)] p-1 text-center text-[10.5px] font-semibold" aria-hidden="true">
              {[
                { label: "This tab", Icon: Columns2, active: tab !== "daily" },
                { label: "Daily", Icon: Calendar, active: tab === "daily" },
                { label: "Jobs", Icon: Briefcase, active: false },
                { label: "Resume", Icon: FileText, active: false },
                { label: "More", Icon: MoreHorizontal, active: false },
              ].map(({ label, Icon, active }) => (
                <div
                  key={label}
                  className={`flex flex-col items-center gap-0.5 rounded-[9px] py-1.5 ${
                    active ? "bg-[var(--surface)] text-[var(--green)] shadow-xs" : "text-[var(--muted)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </div>
              ))}
            </div>
            <p className="mt-2.5 text-center text-[11px] text-[var(--muted)]">
              Chrome, Edge &amp; Brave · Never clicks Submit · Never stores passwords
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

type Pack = { code: string; name: string; price_inr: number; coins: number };

/**
 * Interactive Sparks planner: lets a visitor estimate monthly Sparks from real action rates and live packs,
 * factoring in welcome Sparks and weekday daily Sparks.
 */
export function SparksCalculator({
  packs,
  signupCoins,
  dailyCoins,
  rates,
}: {
  packs: Pack[];
  signupCoins: number;
  dailyCoins: number;
  rates: { score: number; resume: number; cover_letter: number; email: number };
}) {
  const [appsPerMonth, setAppsPerMonth] = useState(15);
  const [withTailor, setWithTailor] = useState(true);
  const [withCover, setWithCover] = useState(false);
  const [withOutreach, setWithOutreach] = useState(true);

  const perApp =
    rates.score +
    (withTailor ? rates.resume : 0) +
    (withCover ? rates.cover_letter : 0) +
    (withOutreach ? rates.email : 0);

  const neededSparks = appsPerMonth * Math.max(1, perApp);
  // 4 weeks × 5 weekdays = ~20 weekdays of free daily Sparks per month when enabled
  const monthlyDailyFree = dailyCoins > 0 ? dailyCoins * 20 : 0;
  const totalFreeFirstMonth = signupCoins + monthlyDailyFree;
  const extraNeeded = Math.max(0, neededSparks - signupCoins);

  const sortedPacks = [...packs].sort((a, b) => a.price_inr - b.price_inr);
  const suggestedPack = sortedPacks.find((p) => p.coins >= extraNeeded) ?? sortedPacks[sortedPacks.length - 1];

  return (
    <div className="rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-4 sm:p-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center lg:gap-8">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-[12.5px] font-bold tracking-[0.1em] text-[var(--accent)] uppercase">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Sparks estimator
          </p>
          <h3 className="mt-2 text-[24px] leading-[1.12] font-bold tracking-[-0.03em] sm:text-[32px]">
            Only pay for the AI help you actually click.
          </h3>
          <p className="mt-2 text-[14.5px] leading-[1.6] text-body">
            Form autofill, daily job shortlist, saved answers and the tracker are always free. Slide to see how far your free Sparks go.
          </p>

          <div className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold">
              <label htmlFor="apps-slider">Applications you review this month</label>
              <span className="rounded-full bg-[var(--mint)] px-3 py-0.5 tabular-nums">{appsPerMonth} jobs</span>
            </div>
            <input
              id="apps-slider"
              type="range"
              min={5}
              max={60}
              step={5}
              value={appsPerMonth}
              onChange={(e) => setAppsPerMonth(Number(e.target.value))}
              className="mt-3 w-full accent-[var(--green)]"
            />
            <div className="mt-1 flex justify-between text-[12px] text-[var(--muted)] tabular-nums">
              <span>5</span>
              <span>20</span>
              <span>40</span>
              <span>60</span>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[13px] font-semibold text-[var(--foreground)]">
              <Check className="h-3.5 w-3.5 text-[var(--success)]" aria-hidden="true" />
              Match score ({rates.score})
            </span>
            {[
              { label: `Tailored resume (${rates.resume})`, checked: withTailor, set: setWithTailor },
              { label: `Cover letter (${rates.cover_letter})`, checked: withCover, set: setWithCover },
              { label: `Recruiter mail (${rates.email})`, checked: withOutreach, set: setWithOutreach },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                aria-pressed={opt.checked}
                onClick={() => opt.set(!opt.checked)}
                className={`focus-ring inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold transition ${
                  opt.checked
                    ? "bg-[var(--deep)] text-white"
                    : "border border-[var(--line)] bg-[var(--surface)] text-body hover:border-[var(--border-strong)]"
                }`}
              >
                {opt.checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-w-0 rounded-[18px] bg-[var(--deep)] p-5 text-white sm:p-6">
          <p className="text-[12px] font-semibold tracking-[0.08em] text-[var(--on-deep-muted)] uppercase">
            Estimated Sparks
          </p>
          <p className="mt-2 text-[34px] leading-none font-bold tracking-[-0.04em] tabular-nums sm:text-[40px]">
            {sparks(neededSparks)}
          </p>
          <p className="mt-1.5 text-[13.5px] text-[var(--on-deep-muted)] tabular-nums">
            {perApp} Sparks per application × {appsPerMonth} jobs
          </p>

          <div className="mt-5 space-y-2 border-t border-white/15 pt-4 text-[13.5px]">
            <div className="flex justify-between">
              <span className="text-[var(--on-deep-muted)]">Welcome Sparks (free)</span>
              <span className="font-semibold tabular-nums">{sparks(signupCoins)}</span>
            </div>
            {monthlyDailyFree > 0 && (
              <div className="flex justify-between">
                <span className="text-[var(--on-deep-muted)]">Weekday claimable (~20 days)</span>
                <span className="font-semibold tabular-nums">+{sparks(monthlyDailyFree)}</span>
              </div>
            )}
          </div>

          <div className="mt-5 rounded-[12px] bg-white/10 p-3.5 text-[13.5px]">
            {neededSparks <= totalFreeFirstMonth ? (
              <p>
                <span className="font-bold">₹0 needed</span> — your free welcome{monthlyDailyFree > 0 ? " + weekday" : ""} Sparks cover this.
              </p>
            ) : suggestedPack ? (
              <p>
                One-time <span className="font-bold">{suggestedPack.name} pack (₹{suggestedPack.price_inr.toLocaleString("en-IN")})</span> gives{" "}
                <span className="font-semibold">{sparks(suggestedPack.coins)}</span> — nothing renews monthly.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
