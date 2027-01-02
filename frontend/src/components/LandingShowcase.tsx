"use client";

import { Check, ShieldCheck, Sparkles, Upload } from "lucide-react";
import { useState } from "react";
import { PanelMock } from "@/components/PanelMock";
import { sparks } from "@/lib/sparks";

type PreviewTab = "match" | "apply" | "daily";

/**
 * A job page in Chrome with the ApplyAlter box beside it, shown when there is no screen recording. The box itself is
 * `PanelMock`; the outlines on the form are the ones the extension really draws (green, blue, purple).
 */
export function ExtensionPreview() {
  const [tab, setTab] = useState<PreviewTab>("match");

  const tabs: { id: PreviewTab; label: string }[] = [
    { id: "match", label: "Get a job ready" },
    { id: "apply", label: "Fill the form" },
    { id: "daily", label: "Your job list" },
  ];

  return (
    <div className="overflow-hidden rounded-[20px] border border-[var(--line)] bg-[var(--surface)] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.28)]">
      {/* Chrome top bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--line)] bg-[var(--background)] px-3.5 py-3 sm:gap-3 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2" aria-hidden="true">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--border-strong)] sm:h-3 sm:w-3" />
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--border-strong)] sm:h-3 sm:w-3" />
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--border-strong)] sm:h-3 sm:w-3" />
          <span className="ml-1 min-w-0 truncate rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[12px] text-[var(--muted)] sm:ml-2 sm:px-3 sm:text-[12px]">
            {tab === "apply"
              ? "boards.greenhouse.io/acme/jobs/backend-engineer"
              : tab === "daily"
                ? "ktechproducts.com/careers"
                : "linkedin.com/jobs/view/senior-backend-engineer"}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="What to show">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => setTab(t.id)}
                className={`focus-ring rounded-full px-2.5 py-1 text-[12px] font-semibold transition sm:px-3 sm:text-[13px] ${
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

      {/* The page, and the box on it */}
      <div className="grid grid-cols-1 bg-[var(--background)] lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* Left: Job post / application form in the browser tab */}
        <div className="min-w-0 bg-[var(--background)] p-4 text-left sm:p-7">
          {tab === "match" && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] text-[var(--muted)]">The job, open in your tab</span>
                <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--success)]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Scam check: clean
                </span>
              </div>
              <h3 className="mt-4 text-[20px] font-bold tracking-[-0.02em] text-[var(--foreground)] sm:text-[24px]">
                Backend Engineer (Python / FastAPI)
              </h3>
              <p className="mt-1 text-[14px] text-[var(--muted)]">Acme Payments · Bengaluru (Hybrid) · 2–4 yrs · Posted 6h ago</p>

              <div className="mt-5 space-y-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-[14px] leading-[1.6] text-body">
                <p className="font-semibold text-[var(--foreground)]">What the job asks for</p>
                <p>
                  Build high-throughput APIs in <span className="aa-highlight">Python</span> and{" "}
                  <span className="aa-highlight">FastAPI</span> backed by <span className="aa-highlight">PostgreSQL</span>,{" "}
                  <span className="aa-highlight">Redis</span>, and Docker. Experience with payment webhooks and{" "}
                  <span className="rounded border border-dashed border-[var(--warning)] px-1.5 py-0.5 text-[13px] font-semibold text-[var(--warning)]">
                    Kafka
                  </span>{" "}
                  is a plus.
                </p>
              </div>

              <div className="mt-4 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <p className="text-[13px] font-semibold text-[var(--foreground)]">
                  One line of your resume, before and after
                </p>
                <p className="mt-2 text-[13px] text-[var(--muted)]">
                  <span className="aa-strike">Worked on backend APIs for internal billing services.</span>
                </p>
                <p className="mt-1.5 text-[14px] font-medium text-[var(--foreground)]">
                  Built FastAPI + PostgreSQL REST endpoints handling billing webhooks with Redis caching.
                </p>
              </div>
            </div>
          )}

          {tab === "apply" && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] text-[var(--muted)]">The application form, in your tab</span>
                <span className="text-[12px] text-[var(--muted)]">Each colour says where an answer came from</span>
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
              <span className="text-[12px] text-[var(--muted)]">Start opens the first job, then the next one</span>
              <h3 className="mt-4 text-[20px] font-bold tracking-[-0.02em] text-[var(--foreground)] sm:text-[24px]">
                Platform Engineer
              </h3>
              <p className="mt-1 text-[14px] text-[var(--muted)]">KTech Products · Pune · 3–5 yrs</p>
              <div className="mt-5 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-[14px] leading-[1.6] text-body">
                <p className="font-semibold text-[var(--foreground)]">About the job</p>
                <p className="mt-2">
                  Own the internal platform our product teams ship on: Python services, PostgreSQL and a small Kubernetes
                  setup. You work with four backend engineers.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="min-w-0 p-4 pt-0 sm:p-5 sm:pt-0 lg:pt-5 lg:pl-0">
          <PanelMock
            view={tab === "match" ? "job" : tab === "apply" ? "form" : "home"}
            role="Backend Engineer"
            company="Acme Payments · Bengaluru"
          />
        </div>
      </div>
      <p className="border-t border-[var(--line)] px-4 py-3 text-center text-[12px] text-[var(--muted)]">
        Example. Chrome, Edge &amp; Brave · never clicks Submit · never stores passwords
      </p>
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
    <div className="rounded-[20px] border border-[var(--line)] bg-[var(--background)] p-4 sm:p-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center lg:gap-8">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-[13px] font-bold tracking-[0.1em] text-[var(--accent)] uppercase">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Sparks estimator
          </p>
          <h3 className="mt-2 text-[24px] leading-[1.12] font-bold tracking-[-0.03em] sm:text-[32px]">
            Only pay for the AI help you actually click.
          </h3>
          <p className="mt-2 text-[15px] leading-[1.6] text-body">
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

        <div className="min-w-0 art-panel rounded-[16px] p-5 text-white sm:p-6">
          <p className="text-[13px] text-[var(--on-deep-muted)]">
            Estimated Sparks
          </p>
          <p className="mt-2 text-[32px] leading-none font-bold tracking-[-0.04em] tabular-nums sm:text-[40px]">
            {sparks(neededSparks)}
          </p>
          <p className="mt-1.5 text-[14px] text-[var(--on-deep-muted)] tabular-nums">
            {perApp} Sparks per application × {appsPerMonth} jobs
          </p>

          <div className="mt-5 space-y-2 border-t border-white/15 pt-4 text-[14px]">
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

          <div className="mt-5 rounded-[12px] bg-white/10 p-3.5 text-[14px]">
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
