"use client";

import { Check, Clock, Mail, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Select } from "@/components/Select";
import { useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import type { AppConfig, DailyJob, DailyStatus } from "@/lib/types";

/* The daily job search: set-up steps until it can run, then its status (next list, last list) and the jobs the
   last one found, the same list the morning email shows, so the work is visible in the app too.
   The user picks the hour the list should arrive by; the server starts each search in the hour before it, at a
   minute fixed per user, so a popular hour doesn't start everyone at once (backend scheduler.py). */

const timeOf = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true });
const indiaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

function dayWord(iso: string): string {
  const day = iso.slice(0, 10);
  const today = indiaDay(new Date());
  if (day === today) return "today";
  if (day === indiaDay(new Date(Date.now() + 86_400_000))) return "tomorrow";
  if (day === indiaDay(new Date(Date.now() - 86_400_000))) return "yesterday";
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function clockOf(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

/** Sent after something else (the after-search prompt) changes the daily settings, so this card reloads. */
export const DAILY_CHANGED_EVENT = "applyalter:daily-changed";

/** What the settings form keeps in config.schedule, so its own Save doesn't undo a change made here. */
export function scheduleOf(s: DailyStatus): NonNullable<AppConfig["schedule"]> {
  return { daily_run: s.chosen, email_digest: s.email_digest, hour: s.custom_hour ? s.hour : null };
}

export function DailySearchCard({
  variant = "dashboard",
  onChange,
}: {
  variant?: "dashboard" | "settings";
  onChange?: (s: DailyStatus) => void;
}) {
  const [st, setSt] = useState<DailyStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const load = () =>
      api
        .daily()
        .then((s) => {
          setSt(s);
          setFailed(false);
        })
        .catch(() => setFailed(true));
    void load();
    window.addEventListener(DAILY_CHANGED_EVENT, load);
    return () => window.removeEventListener(DAILY_CHANGED_EVENT, load);
  }, []);

  async function save(b: Parameters<typeof api.saveDaily>[0]) {
    setSaving(true);
    try {
      const next = await api.saveDaily(b);
      setSt(next);
      onChange?.(next);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    } finally {
      setSaving(false);
    }
  }

  // In Settings it sits inside the "Daily search" card, so no second frame there.
  const shell = variant === "settings" ? "py-3.5" : "rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5";
  if (failed) {
    return (
      <section className={shell}>
        <h2 className="m-0 text-[16px] font-semibold text-[var(--ink)]">Daily job list</h2>
        <p className="mt-2 text-[13px] text-[var(--grey)]">Couldn&apos;t load your daily search. Refresh the page to try again.</p>
      </section>
    );
  }
  if (!st) {
    return (
      <section className={shell} aria-busy="true">
        <h2 className="m-0 text-[16px] font-semibold text-[var(--ink)]">Daily job list</h2>
        <p className="mt-2 text-[13px] text-[var(--grey)]">Loading…</p>
      </section>
    );
  }

  const missing = Object.values(st.steps).filter((v) => !v).length;
  const pill = !st.admin_on
    ? { text: "Paused by ApplyAlter", tone: "bg-[var(--surface-2)] text-[var(--grey)]" }
    : !st.ready
      ? { text: `${missing} step${missing > 1 ? "s" : ""} left`, tone: "bg-[var(--surface-2)] text-[var(--ink)]" }
      : st.on
        ? { text: "On", tone: "" }
        : { text: "Off", tone: "bg-[var(--surface-2)] text-[var(--grey)]" };

  return (
    <section className={shell} id={variant === "settings" ? "daily" : undefined}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="m-0 flex items-center gap-2 text-[16px] font-semibold text-[var(--ink)]">
            <Sparkles className="h-4 w-4 text-[var(--green)]" aria-hidden="true" />
            Fresh jobs every day
          </h2>
          <p className="mt-1 text-[13px] text-[var(--grey)]">
            We search every source for you once a day and keep the best new matches ready here
            {st.email_digest ? " and in your inbox" : ""}.
          </p>
        </div>
        {/* "On" is what the switch below already says */}
        {pill.text !== "On" && <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${pill.tone}`}>{pill.text}</span>}
      </div>

      {!st.ready && <Steps st={st} />}

      <div className="mt-4 grid gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-2">
        <label className="text-[13px] text-[var(--grey)]">
          <span className="mb-1 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Have my list ready by (India time)
          </span>
          <Select
            className="w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)]"
            value={st.custom_hour ? String(st.hour) : "default"}
            disabled={saving}
            onChange={(e) =>
              void save(e.target.value === "default" ? { default_hour: true } : { hour: Number(e.target.value) })
            }
          >
            <option value="default">{timeOf(st.default_hour)} (usual time)</option>
            {st.hours
              .filter((h) => h !== st.default_hour)
              .map((h) => (
                <option key={h} value={h}>
                  {timeOf(h)}
                </option>
              ))}
          </Select>
        </label>
        <div className="flex flex-col justify-end gap-2 text-[14px] text-[var(--ink)]">
          <Toggle
            label="Search for me every day"
            checked={st.chosen}
            disabled={saving}
            onChange={(v) => void save({ on: v })}
          />
          <Toggle
            label="Also email me the list"
            icon={<Mail className="h-3.5 w-3.5" aria-hidden="true" />}
            checked={st.email_digest}
            disabled={saving || !st.chosen}
            onChange={(v) => void save({ email_digest: v })}
          />
        </div>
      </div>

      <Status st={st} />
      {variant === "dashboard" && st.last?.status === "done" && <DailyList />}
    </section>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  disabled,
  icon,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5">
        {icon}
        {label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`focus-ring relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? "bg-[var(--green)]" : "bg-[var(--border-strong)] dark:bg-[var(--border)]"
        }`}
      >
        <span
          className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[21px]" : "left-[3px]"}`}
        />
      </button>
    </div>
  );
}

function Steps({ st }: { st: DailyStatus }) {
  const [sending, setSending] = useState(false);
  const toast = useToast();
  async function resend() {
    setSending(true);
    try {
      toast((await api.resendVerification()).message);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not send the email", "error");
    } finally {
      setSending(false);
    }
  }
  const rows: { done: boolean; text: string; action: ReactNode }[] = [
    {
      done: st.steps.search,
      text: "Tell us the role you want",
      action: (
        <Link href="/settings/search" className="font-semibold underline underline-offset-2">
          Add a role
        </Link>
      ),
    },
    {
      done: st.steps.verified,
      text: "Verify your mobile number",
      action: (
        <Link href="/account" className="font-semibold underline underline-offset-2">
          Verify
        </Link>
      ),
    },
    {
      done: st.steps.email,
      text: "Confirm your email (the list is sent there)",
      action: (
        <button type="button" onClick={resend} disabled={sending} className="font-semibold underline underline-offset-2 disabled:opacity-50">
          {sending ? "Sending…" : "Send the link"}
        </button>
      ),
    },
  ];
  return (
    <ol className="mt-4 space-y-2">
      {rows.map((r) => (
        <li key={r.text} className="flex items-center justify-between gap-3 text-[14px]">
          <span className={`flex items-center gap-2 ${r.done ? "text-[var(--grey)] line-through" : "text-[var(--ink)]"}`}>
            <span
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${r.done ? "border-[var(--green)] bg-[var(--green)] text-white" : "border-[var(--line)]"}`}
              aria-hidden="true"
            >
              {r.done && <Check className="h-3 w-3" />}
            </span>
            {r.text}
          </span>
          {!r.done && <span className="shrink-0 text-[13px] text-[var(--ink)]">{r.action}</span>}
        </li>
      ))}
    </ol>
  );
}

function Status({ st }: { st: DailyStatus }) {
  const last = st.last;
  let next = "";
  if (st.on && st.next_at) {
    next = st.soon
      ? "Today's search starts in a minute or two."
      : `Next list: ${dayWord(st.next_at)} by ${timeOf(st.hour)}.`;
  } else if (!st.admin_on) {
    next = "The daily search is paused for everyone right now. Your settings are kept.";
  } else if (!st.chosen) {
    next = "Switched off. Turn it on to get fresh jobs every day.";
  } else if (!st.ready) {
    next = `Finish the step${Object.values(st.steps).filter((v) => !v).length > 1 ? "s" : ""} above and your first list comes by ${timeOf(st.hour)}.`;
  }
  let lastText = "";
  if (last) {
    const when = `${dayWord(last.date)}${last.finished_at ? ` at ${clockOf(last.finished_at)}` : ""}`;
    if (last.status === "done") {
      lastText = `Last list: ${when} · ${last.new_jobs} new job${last.new_jobs === 1 ? "" : "s"}${last.emailed ? " · emailed" : ""}`;
    } else if (last.status === "queued" || last.status === "running") {
      lastText = "Searching for today's jobs now…";
    } else if (last.status === "skipped") {
      lastText = `Skipped ${dayWord(last.date)}: ${last.reason ?? "something was missing."}`;
    } else {
      lastText = `${dayWord(last.date)}'s search hit a problem. We'll try again at your next time.`;
    }
  }
  if (!next && !lastText) return null;
  return (
    <div className="mt-4 space-y-1 border-t border-[var(--line)] pt-3 text-[13px]">
      {next && <p className="m-0 font-semibold text-[var(--ink)]">{next}</p>}
      {lastText && <p className="m-0 text-[var(--grey)]">{lastText}</p>}
      <p className="m-0 text-[12px] text-[var(--grey)]">Not opened ApplyAlter for 14 days? We pause it and let you know. One visit restarts it.</p>
    </div>
  );
}

const SHOW = 5;

function DailyList() {
  const [data, setData] = useState<{ date: string | null; jobs: DailyJob[] } | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    api
      .dailyJobs()
      .then(setData)
      .catch(() => setData({ date: null, jobs: [] }));
  }, []);
  if (!data) return <p className="mt-4 text-[13px] text-[var(--grey)]">Loading your daily list…</p>;
  if (!data.jobs.length) return null;
  const shown = all ? data.jobs : data.jobs.slice(0, SHOW);
  return (
    <div className="mt-4 border-t border-[var(--line)] pt-4">
      <h3 className="m-0 text-[14px] font-semibold text-[var(--ink)]">
        Picked for you {data.date ? dayWord(data.date) : ""}
        <span className="ml-1.5 font-normal text-[var(--grey)]">({data.jobs.length})</span>
      </h3>
      <ul className="mt-2 divide-y divide-[var(--line)]">
        {shown.map((j) => (
          <li key={j.id}>
            <Link href={`/jobs/${j.id}`} className="focus-ring -mx-2 flex items-start justify-between gap-3 rounded-[8px] px-2 py-2.5 hover:bg-[var(--surface-2)]">
              <span className="min-w-0">
                <b className="block truncate text-[14px] font-semibold text-[var(--ink)]">{j.title}</b>
                <span className="block truncate text-[13px] text-[var(--grey)]">
                  {j.company} · {j.location || "Location flexible"}
                </span>
                {j.skills.length > 0 && (
                  <span className="mt-1 block truncate text-[12px] text-[var(--grey)]">Matches: {j.skills.join(", ")}</span>
                )}
              </span>
              <span className="shrink-0 rounded-full bg-[var(--mint)] px-2 py-0.5 text-[12px] font-semibold text-[var(--deep-hover)]">
                {j.score != null ? `${j.score}%` : `${j.skill_count} skill${j.skill_count === 1 ? "" : "s"}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {data.jobs.length > SHOW && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-[13px] font-semibold text-[var(--ink)] underline underline-offset-2">
          {all ? "Show fewer" : `Show all ${data.jobs.length}`}
        </button>
      )}
    </div>
  );
}
