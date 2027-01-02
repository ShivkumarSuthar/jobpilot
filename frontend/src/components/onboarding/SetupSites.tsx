"use client";

import { ArrowRight, Check, Loader2, Clock, Minus, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddToChrome } from "@/components/AddToChrome";
import { AsyncButton } from "@/components/AsyncButton";
import { Portal } from "@/components/Portal";
import { Select } from "@/components/Select";
import { useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import { ask, extensionHere, type SetupRun, type SetupRunStep } from "@/lib/extensionLink";
import { useSetupSites } from "@/lib/startJobs";
import type { AlertSettings, AlertSite, SetupAnswers, SetupState } from "@/lib/types";
import { usePopup } from "@/lib/usePopup";

/* The complete setup of the job sites (user, 2027-01-02, pictures dist/redesign/setup-1-sawaal-a.png and setup-3-hisaab-a.png): first
   what only the person can answer, then one site at a time in its own tab (the extension reads it, shows what will change and fills it in),
   then the next site at once. The jobs come when every site is done (user, 2027-01-02: "why does it show jobs when the next setup
   should come?", pictures setup-4-agla-a.png and setup-4-har-haal.png); what is put off waits on the dashboard.
   A popup over the page one is on, never a page of its own (user, 2027-01-01). Computers only. "Open to work" is never touched
   without the answer given here, so nothing is chosen beforehand. */

type Site = AlertSite;
/* A site, its job alerts alone (it was done before they could be set up), or Gmail. */
type Part = Site | `${Site}-alerts` | "gmail";
const siteOf = (p: Part): Site | null => (p === "gmail" ? null : (p.replace("-alerts", "") as Site));
const onlyAlerts = (p: Part) => p.endsWith("-alerts");
export const SITE_INFO: Record<Site, { name: string; minutes: number; does: string; mail: string }> = {
  linkedin: { name: "LinkedIn", minutes: 5, does: "Profile, experience, skills, open to work", mail: "job alerts" },
  naukri: { name: "Naukri", minutes: 3, does: "Resume, profile, privacy", mail: "job alerts" },
  indeed: { name: "Indeed", minutes: 2, does: "Resume, visibility", mail: "job alerts" },
};
const ORDER: Site[] = ["linkedin", "naukri", "indeed"];
const nameOf = (p: Part) => { const s = siteOf(p); return s ? SITE_INFO[s].name + (onlyAlerts(p) ? " job alerts" : "") : "Gmail"; };
const nameOfSite = (p?: Part) => { const s = p && siteOf(p); return s ? SITE_INFO[s].name : "Gmail"; };
const minutesOf = (p: Part) => { const s = siteOf(p); return !s || onlyAlerts(p) ? 2 : SITE_INFO[s].minutes; };
const accountsOf = (s: SetupState) => ORDER.filter((x) => (s.answers?.accounts ?? ORDER).includes(x));
/** What nobody has gone through yet, in its order: the sites, then Gmail, which brings their alert emails. `not` = the one that was just done. */
const partsLeft = (s: SetupState, not: Part | "" = ""): Part[] => [...accountsOf(s).flatMap((x): Part[] => (!s.sites[x].state ? [x] : s.alerts_left?.includes(x) ? [`${x}-alerts`] : [])), ...(s.gmail_left ? (["gmail"] as const) : [])].filter((x) => x !== not);
/** The dashboard's line: {part, its name, its minutes}, or null when nothing is left. */
export function nextPart(s: SetupState) {
  const part = partsLeft(s)[0];
  return part ? { part, name: nameOf(part), minutes: minutesOf(part) } : null;
}

const NOTICE = [0, 15, 30, 60, 90];
const noticeWord = (d: number) => (d === 0 ? "I can join now" : d % 30 === 0 ? `${d / 30} ${d === 30 ? "month" : "months"}` : `${d} days`);
const Link = "focus-ring rounded-[8px] font-semibold text-[var(--ink)] underline underline-offset-4 disabled:opacity-60";
const Filled =
  "focus-ring inline-flex h-[48px] min-w-[200px] items-center justify-center gap-2 rounded-[12px] bg-[var(--green)] px-6 text-[15px] font-bold text-white hover:bg-[var(--green-hover)] disabled:opacity-60";
const Plain = "focus-ring inline-flex h-[48px] items-center rounded-[12px] px-4 text-[14px] font-semibold text-[var(--muted)] hover:text-[var(--ink)]";
const Title = "text-[28px] leading-[1.15] font-semibold tracking-[-0.015em] [word-spacing:0.06em] text-balance text-[var(--ink)]";

function Pick<T extends string>({ name, value, onPick, options }: { name: string; value: T | null; onPick: (v: T) => void; options: [T, string][] }) {
  return (
    <div role="radiogroup" aria-label={name} className="flex shrink-0 rounded-[12px] bg-[var(--surface-2)] p-1">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onPick(v)}
          className={`focus-ring h-9 rounded-[8px] px-3.5 text-[14px] font-semibold ${value === v ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--ink)]"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Row({ q, hint, children }: { q: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[62px] items-center justify-between gap-6 border-t border-[var(--line)] py-2.5">
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-[var(--ink)]">{q}</p>
        {hint && <p className="mt-0.5 text-[13px] leading-[1.45] text-[var(--muted)]">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

/* What only the person knows. Each question is there only when it has a use: a site without an account asks nothing. */
function Questions({ data, onStart, onSkip }: { data: SetupState; onStart: (a: SetupAnswers) => Promise<void>; onSkip: () => void }) {
  const old = data.answers;
  const yesNo = (v: boolean | undefined) => (v === undefined ? null : v ? "yes" : "no");
  const [accounts, setAccounts] = useState<Site[]>(old?.accounts ?? ORDER);
  const [open, setOpen] = useState<SetupAnswers["open_to_work"] | null>(old?.open_to_work ?? null);
  const [hide, setHide] = useState<SetupAnswers["hide_from"] | null>(old?.hide_from ?? null);
  const [salary, setSalary] = useState<"yes" | "no" | null>(yesNo(old?.salary));
  const [visible, setVisible] = useState<"yes" | "no" | null>(yesNo(old?.indeed_visible));
  const [notice, setNotice] = useState<number | null>(data.notice_days);
  const has = (s: Site) => accounts.includes(s);
  const asks = { open: has("linkedin"), hide: has("naukri") && !!data.company, salary: has("naukri") && !!data.expected_ctc_lpa, visible: has("indeed") };
  const left = [asks.open && !open, asks.hide && !hide, asks.salary && !salary, asks.visible && !visible].filter(Boolean).length;
  const first = ORDER.find(has);
  const days = notice !== null && !NOTICE.includes(notice) ? [...NOTICE, notice].sort((a, b) => a - b) : NOTICE;
  return (
    <div className="p-8">
      <h2 id="sites-title" className={Title}>
        A few questions first
      </h2>
      <p id="sites-why" className="mt-1.5 text-[15px] leading-[1.5] text-[var(--muted)]">
        Only you can answer these. The rest comes from your resume.
      </p>
      <div className="mt-5 border-b border-[var(--line)]">
        <Row q="Where do you have an account?">
          <div className="flex shrink-0 gap-5">
            {ORDER.map((s) => (
              <button
                key={s}
                type="button"
                role="checkbox"
                aria-checked={has(s)}
                onClick={() => setAccounts((a) => (a.includes(s) ? a.filter((x) => x !== s) : ORDER.filter((x) => x === s || a.includes(x))))}
                className="focus-ring flex h-9 items-center gap-2 rounded-[8px] text-[14px] font-semibold text-[var(--ink)]"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-[22px] w-[22px] items-center justify-center rounded-[8px] border ${has(s) ? "border-[var(--deep)] bg-[var(--deep)] text-white" : "border-[var(--line)] bg-[var(--surface)]"}`}
                >
                  {has(s) && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </span>
                {SITE_INFO[s].name}
              </button>
            ))}
          </div>
        </Row>
        {asks.open && (
          <Row
            q="Tell recruiters you’re open to work?"
            hint={
              open === "everyone"
                ? "On LinkedIn, also as a green ring on your photo. Your company can see it too."
                : open === "no"
                  ? "We don’t touch it on LinkedIn."
                  : "On LinkedIn. It tries to hide this from your company, but can’t promise it."
            }
          >
            <Pick name="Tell recruiters you’re open to work?" value={open} onPick={setOpen} options={[["no", "No"], ["recruiters", "Recruiters only"], ["everyone", "Everyone"]]} />
          </Row>
        )}
        {asks.hide && (
          <Row q={`Hide your profile from ${data.company}?`} hint="On Naukri. It’s the company you work at now.">
            <Pick name={`Hide your profile from ${data.company}?`} value={hide} onPick={setHide} options={[["yes", "Yes"], ["no", "No"], ["left", "I left"]]} />
          </Row>
        )}
        {(has("naukri") || notice === null) && accounts.length > 0 && (
          <Row q="What is your notice period?" hint="Recruiters filter by it.">
            <div className="w-[170px] shrink-0">
              <Select className="focus-ring h-11 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-[14px] font-semibold text-[var(--ink)]" aria-label="What is your notice period?" value={notice === null ? "" : String(notice)} onChange={(e) => setNotice(e.target.value === "" ? null : Number(e.target.value))}>
                <option value="">Choose</option>
                {days.map((d) => (
                  <option key={d} value={d}>
                    {noticeWord(d)}
                  </option>
                ))}
              </Select>
            </div>
          </Row>
        )}
        {asks.salary && (
          <Row q="Put your salary on Naukri?" hint={`What you expect: ₹${data.expected_ctc_lpa} lakh a year.`}>
            <Pick name="Put your salary on Naukri?" value={salary} onPick={setSalary} options={[["yes", "Yes"], ["no", "No"]]} />
          </Row>
        )}
        {asks.visible && (
          <Row q="Let employers find you on Indeed?" hint="Off until you allow it.">
            <Pick name="Let employers find you on Indeed?" value={visible} onPick={setVisible} options={[["yes", "Yes"], ["no", "No"]]} />
          </Row>
        )}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <AsyncButton
          type="button"
          disabled={left > 0 || !first}
          onClick={() =>
            onStart({
              accounts,
              open_to_work: (asks.open && open) || "no",
              hide_from: (asks.hide && hide) || "no",
              salary: asks.salary && salary === "yes",
              indeed_visible: asks.visible && visible === "yes",
              notice_days: notice,
            })
          }
          className={Filled}
        >
          Start with {SITE_INFO[first ?? "linkedin"].name} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </AsyncButton>
        <button type="button" onClick={onSkip} className={Plain}>
          Skip for now
        </button>
        {left > 0 && first && (
          <p className="ml-auto text-[13px] text-[var(--muted)]">
            {left} {left === 1 ? "question" : "questions"} left
          </p>
        )}
      </div>
    </div>
  );
}

const Side = ({ children }: { children: React.ReactNode }) => <aside className="art-panel hidden flex-col px-7 pt-[72px] pb-7 md:flex">{children}</aside>;

const wordsOf = (s: Site, mail: boolean) => `${SITE_INFO[s].does}${mail ? `, ${SITE_INFO[s].mail}` : ""}`;

/* "Your setup": the same steps beside every view, the jobs always last. `now` = the one it is about, "jobs" = all done. */
function Steps({ data, alerts, mail, jobs, now, running = "" }: { data: SetupState | null; alerts: AlertSettings | null; mail: boolean; jobs: number; now: Part | "jobs" | ""; running?: string }) {
  const at = now && now !== "jobs" ? (siteOf(now) ?? "gmail") : now; // a site's alerts alone are still that site's step
  const rows: { id: Site | "gmail" | "jobs"; name: string; text: string; done: boolean }[] = [
    ...(data ? accountsOf(data) : ORDER).map((s) => {
      const done = !!data?.sites[s].state && s !== at;
      return { id: s, name: SITE_INFO[s].name, text: done && data ? doneWords(data, alerts, s) : now === `${s}-alerts` ? "Profile is done, now its job alerts" : wordsOf(s, mail), done };
    }),
    ...(mail ? [{ id: "gmail" as const, name: "Gmail", text: gmailOn(alerts) ? "Connected" : gmailWaits(alerts) ? "Waiting for Google’s email" : "Alert emails into your job list", done: gmailOn(alerts) && at !== "gmail" }] : []),
    { id: "jobs", name: "Your jobs", text: jobs > 0 ? `${jobs} found${now === "jobs" ? "" : ", they wait for you"}` : "The search is already running", done: false },
  ];
  return (
    <Side>
      <h3 className="text-[16px] font-semibold text-white">Your setup</h3>
      <ol className="mt-2">
        {rows.map(({ id, name, text, done }, i) => {
          const here = id === at;
          const nothing = done && id !== "jobs" && id !== "gmail" && !data?.sites[id].steps.some(good);
          return (
            <li key={id} aria-current={here ? "step" : undefined} className={`flex gap-3.5 py-3 ${i ? "border-t border-white/15" : ""}`}>
              <span
                aria-hidden="true"
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${done && !nothing ? "bg-[var(--success)] text-white" : here ? "bg-white text-black" : "border border-white/40 text-white/80"}`}
              >
                {done ? nothing ? <Minus className="h-3.5 w-3.5" strokeWidth={3} /> : <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <b className={`block text-[15px] ${done || here ? "font-semibold text-white" : "font-medium text-white/80"}`}>{name}</b>
                <span className="block text-[13px] leading-[1.5] text-white/70">{here && running ? running : text}</span>
              </span>
              <span className={`shrink-0 text-[13px] ${here ? "font-semibold text-white" : "text-white/70"}`}>{here ? "Now" : done || id === "jobs" ? "" : `${minutesOf(id)} min`}</span>
            </li>
          );
        })}
      </ol>
      {now !== "jobs" && now !== "gmail" && <p className="mt-auto pt-6 text-[13px] leading-[1.5] text-white/70">Nothing changes until you press Save on the site.</p>}
    </Side>
  );
}

/* While it goes on in the other tab. */
function Running({ run, site, undo, skipTo, onShow, onAgain, onSite, onDone }: {
  run: SetupRun; site: Part; undo: boolean; skipTo: Part | ""; onShow: () => Promise<void>; onAgain: () => Promise<void>; onSite: (s: Part) => Promise<void>; onDone: () => void;
}) {
  const name = nameOf(site);
  const now = run.steps.find((s) => !s.status);
  const words: Record<string, string> = { read: "We read your profile there. Nothing is changed yet.", list: "Look at the list there and say what may change.", check: "We look if everything you saved is there." };
  const says = words[run.phase ?? ""];
  const saved = run.steps.filter((s) => s.status === "saved").length;
  return (
    <div className="flex min-h-[520px] flex-col p-8">
      <h2 id="sites-title" className={Title}>
        {run.on ? `Go on in the ${name} tab` : `Your ${name} isn’t finished`}
      </h2>
      <p id="sites-why" className="mt-1.5 text-[15px] leading-[1.5] text-[var(--muted)]">
        {run.on ? (says ?? "We fill it in there, you press the button with the red line. This page waits for you.") : saved ? `The tab was closed. ${saved} of ${run.steps.length} things are saved, we go on from there.` : "The tab was closed before anything was saved."}
      </p>
      {run.steps.length > 0 ? (
        <ul className="mt-5 max-h-[360px] overflow-y-auto border-b border-[var(--line)]">
          {run.steps.map((s) => (
            <Line key={s.id} s={s} now={run.on && !says && s === now} left={!run.on} />
          ))}
        </ul>
      ) : (
        <p className="mt-8 flex items-center gap-3 text-[14px] text-[var(--muted)]">
          {run.on && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
          {run.on ? `${name} is open beside this page` : ""}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        <AsyncButton type="button" onClick={run.on ? onShow : onAgain} className={Filled}>
          {run.on ? `Open the ${name} tab` : `Go on with ${name}`} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </AsyncButton>
        {run.on ? null : skipTo && !undo ? (
          <AsyncButton type="button" onClick={() => onSite(skipTo)} className={Plain}>
            Skip to {nameOf(skipTo)}
          </AsyncButton>
        ) : (
          <button type="button" onClick={onDone} className={Plain}>
            Do it later
          </button>
        )}
      </div>
    </div>
  );
}

const good = (s: { status: string }) => s.status === "saved" || s.status === "right";
/* `left` = the tab was closed before this one; `onDo` = the way back to something the person skipped: no warning, it was their own choice. */
function Line({ s, now = false, left = false, onDo }: { s: SetupRunStep; now?: boolean; left?: boolean; onDo?: () => Promise<void> }) {
  const end = now ? "Open now" : s.status === "right" ? s.text || "Already right" : s.status === "saved" ? s.text || "Saved" : s.status === "unseen" ? "Please look at it" : s.status === "skip" ? (s.off ? "Left as it was" : "Skipped") : left ? "Left" : "";
  return (
    <li className="flex min-h-[44px] items-center gap-3 border-t border-[var(--line)] py-2 text-[14px]">
      <span aria-hidden="true" className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${good(s) ? "bg-[var(--success)] text-white" : "bg-[var(--surface-2)] text-[var(--muted)]"}`}>
        {good(s) ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : now ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : s.status || left ? <Minus className="h-3.5 w-3.5" strokeWidth={3} /> : null}
      </span>
      <b className={`min-w-0 truncate font-semibold ${s.status || now ? "text-[var(--ink)]" : "text-[var(--muted)]"}`}>{s.title}</b>
      <span className="ml-auto shrink-0 text-[13px] text-[var(--muted)]">
        {end}
        {onDo && !good(s) && (
          <>
            {" · "}
            <AsyncButton type="button" onClick={onDo} aria-label={`Do it now: ${s.title}`} className={`${Link} text-[13px]`}>
              Do it now
            </AsyncButton>
          </>
        )}
      </span>
    </li>
  );
}

/* Three jobs are one line: "Experience, 3 jobs". */
function shortened(steps: SetupRunStep[]): SetupRunStep[] {
  const out: SetupRunStep[] = [];
  for (const s of steps) {
    const kind = s.id.match(/^(?:li|na)(job|edu)\d$/)?.[1];
    const first = kind && out.find((x) => x.id === `${kind}-${s.status}`);
    if (first) Object.assign(first, { n: (first.n ?? 1) + 1, text: /\. Check /.test(s.text ?? "") ? s.text : first.text }); // what the user should still look at never gets lost
    else out.push(kind ? { ...s, id: `${kind}-${s.status}`, n: 1 } : s);
  }
  return out.map((s) => {
    const job = s.id.startsWith("job-");
    if (!s.n) return s;
    if (/\. Check /.test(s.text ?? "")) return { ...s, title: job ? "Experience" : "Education" };
    const many = s.n > 1 ? `${s.n} ${job ? "jobs" : "schools"}` : "";
    return { ...s, title: job ? "Experience" : "Education", text: s.status === "right" ? (many ? `${many}, already right` : "Already right") : s.status === "saved" ? (many ? `${many} done` : s.text) : s.text };
  });
}

const gmailOn = (a: AlertSettings | null) => ["on", "working"].includes(a?.gmail.state ?? "");
/* The person did their part, Google's email to us isn't here yet: neither connected nor skipped (user, 2027-01-02). */
const gmailWaits = (a: AlertSettings | null) => a?.gmail.state === "later";
/* One site in a few words. Only what really happened is said: the profile and the job alerts are two things (user, 2027-01-02: "LinkedIn is
   ready" was wrong, only the profile was done). */
function doneWords(data: SetupState, alerts: AlertSettings | null, s: Site) {
  const own = data.sites[s].steps.filter((x) => !x.id.endsWith("alerts"));
  const unseen = own.filter((x) => x.status === "unseen");
  const on = !!alerts?.address && alerts.sites[s]?.state === "on";
  const profile = unseen.length === 1 ? `${unseen[0].title}: please check` : unseen.length ? `${unseen.length} things to check` : own.some((x) => x.status === "saved") ? "Profile updated" : own.some((x) => x.status === "right") ? "Profile was right already" : "";
  return [profile, on ? (profile ? "job alerts on" : "Job alerts on") : data.alerts_left?.includes(s) && profile ? "job alerts left" : ""].filter(Boolean).join(", ") || "Skipped";
}

/* What we do there, before it starts. Only what the person's answers allow. */
function planOf(data: SetupState, part: Part, mail: boolean): [string, string][] {
  const a = data.answers;
  const alerts: [string, string][] = mail ? [["Job alerts", "For your roles and cities"]] : [];
  if (onlyAlerts(part)) return [["Alerts for your roles and cities", "Filled in"], ["How they come", "Every day, by email"]];
  if (part === "gmail") return [["Job-alert emails", "Come into your job list"], ["All your other emails", "Stay with you"]];
  if (part === "indeed") return [["Your resume file", "You send it"], ...(a?.indeed_visible ? ([["Employers can find you", "Turned on"]] as [string, string][]) : []), ["Roles, remote, pay", "Filled in"], ...alerts];
  if (part === "naukri")
    return [
      ["Your resume file", "You send it"],
      ["Headline, skills, jobs, education", "Filled in"],
      ...(a?.hide_from === "yes" && data.company ? ([["Your profile", `Hidden from ${data.company}`]] as [string, string][]) : []),
      [a?.salary ? "Notice period, cities, salary" : "Notice period and cities", "Filled in"],
      ...alerts,
    ];
  return [
    ["Posts about your changes", "Turned off first"],
    ...(a && a.open_to_work !== "no" ? ([["Open to work", a.open_to_work === "everyone" ? "Everyone" : "Recruiters only"]] as [string, string][]) : []),
    ["Headline and About", "From your resume"],
    ["Experience, education, skills", "Only what is missing"],
    ...alerts,
  ];
}

/* After a site: the next one is the main thing, what came of the last one is a line above it. Only when none is left come the jobs. */
function Account({ data, alerts, steps, site, undo, jobs, fresh, canUndo, onSite, onUndo, onDone }: {
  data: SetupState; alerts: AlertSettings | null; steps: SetupRunStep[]; site: Part; undo: boolean; jobs: number; fresh: boolean; canUndo: boolean;
  onSite: (s: Part) => Promise<void>; onUndo: () => Promise<void>; onDone: () => void;
}) {
  const [seen, setSeen] = useState<Site | "">(""); // "See what changed" of this site
  const mail = !!alerts?.address;
  const gmailLate = mail && gmailWaits(alerts); // their part there is done: never "Next: connect Gmail" from the start again (user, 2027-01-02)
  const next = partsLeft(data, site).filter((x) => !(x === "gmail" && gmailLate))[0] ?? "";
  const accounts = accountsOf(data);
  const stepsOf = (s: Part): SetupRunStep[] => (s === site && steps.length ? steps : !siteOf(s) ? [] : data.sites[siteOf(s)!].steps);
  const side = <Steps data={data} alerts={alerts} mail={mail} jobs={jobs} now={next || "jobs"} />;
  const undoButton = canUndo && !undo && (
    <AsyncButton type="button" onClick={onUndo} className={Plain}>
      Bring my old text back
    </AsyncButton>
  );

  if (seen)
    return (
      <>
        <div className="flex min-h-[520px] flex-col p-8">
          <h2 id="sites-title" className={Title}>
            What changed on {SITE_INFO[seen].name}
          </h2>
          <p id="sites-why" className="mt-1.5 text-[15px] leading-[1.5] text-[var(--muted)]">
            {seen !== "indeed" && stepsOf(seen).some((s) => s.status === "saved") ? "We looked at your profile again after it." : "What you skip stays as it was."}
          </p>
          <ul className="mt-5 max-h-[440px] overflow-y-auto border-b border-[var(--line)]">
            {shortened(stepsOf(seen)).map((s) => (
              <Line key={s.id} s={s} onDo={() => onSite(seen)} />
            ))}
          </ul>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
            <button type="button" onClick={() => setSeen("")} className="focus-ring inline-flex h-[48px] items-center rounded-[12px] border border-[var(--line)] px-6 text-[15px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-2)]">
              Back
            </button>
            {seen === "linkedin" && undoButton}
          </div>
        </div>
        {side}
      </>
    );

  // What is still open there: not seen on the profile, or skipped (user, 2027-01-02: the orange box stays for that too). What was taken out of the list isn't.
  const isOpen = (x: SetupRunStep) => !good(x) && !x.off;
  const bad = (next ? [site] : [site, ...accounts.filter((s) => s !== siteOf(site))]).find((s) => !(s === "gmail" && gmailLate) && stepsOf(s).some(isOpen));
  const open = bad ? shortened(stepsOf(bad).filter(isOpen)) : [];
  const waits = !bad && !next && !undo && gmailLate;
  const here = waits && (alerts?.gmail.asked_at ?? "") > (alerts?.gmail.at ?? ""); // Google's email came meanwhile
  const unseen = open.filter((s) => s.status === "unseen");
  const names = (l: SetupRunStep[]) => (l.length > 3 ? `${l.slice(0, 3).map((s) => s.title).join(", ")} and ${l.length - 3} more` : l.map((s) => s.title).join(", "));
  const warning = (bad || waits) && (
    <div className="mb-5 flex items-center gap-4 rounded-[12px] bg-[var(--warning-soft)] px-4 py-3">
      <TriangleAlert className="h-5 w-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-[var(--ink)]">
          {undo ? "Your old text" : waits ? "Gmail is nearly connected" : names(open)}
        </p>
        <p className="text-[13px] text-[var(--ink)] opacity-75">{waits ? (here ? "Google’s email is here. One more minute and it is connected." : "Your part is done. Google’s email to us isn’t here yet.") : unseen.length ? `We didn’t find ${unseen.length < open.length ? "all of it" : "it"} on your ${nameOfSite(bad)} profile. Please look at it there.` : `Skipped on ${nameOfSite(bad)}. What is saved stays as it is.`}</p>
      </div>
      <AsyncButton type="button" onClick={undo ? onUndo : () => onSite(bad || "gmail")} className={`${Link} shrink-0 text-[14px]`}>
        {waits ? "Finish it" : "Do it now"}
      </AsyncButton>
    </div>
  );

  const own = stepsOf(site);
  const saved = own.filter((s) => s.status === "saved").length, right = own.filter((s) => s.status === "right").length, skipped = own.filter((s) => !good(s) && s.status !== "unseen").length;
  const none = !saved && !right;
  const said = [saved ? `${saved} saved` : "", right ? `${right} right already` : "", skipped ? `${skipped} skipped` : ""].filter(Boolean).join(", ");
  const name = nameOf(site);
  const profile = own.filter((s) => !s.id.endsWith("alerts") && s.id !== "gmail"), alertsOn = own.some((s) => s.id.endsWith("alerts") && good(s));
  const title = undo ? (none ? "Your text was not changed" : "Your old text is back on LinkedIn")
    : site === "gmail" ? (none ? (gmailWaits(alerts) ? "Gmail is nearly connected" : "Gmail isn’t connected yet") : "Gmail is connected")
    : onlyAlerts(site) ? (none ? `${name} aren’t on yet` : `${name} are on`)
    : none ? `Nothing was changed on ${name}`
    : `${name}: ${[profile.some((s) => s.status === "saved") ? "profile updated" : profile.some(good) ? "profile was right already" : "", alertsOn ? "job alerts on" : ""].filter(Boolean).join(", ")}`;

  if (!next) {
    const allGood = accounts.every((s) => data.sites[s].steps.some(good));
    return (
      <>
        <div className="flex min-h-[520px] flex-col p-8">
          {warning}
          {undo && !warning && (
            <p className="mb-6 flex items-center gap-3 border-b border-[var(--line)] pb-4 text-[14px] font-semibold text-[var(--ink)]">
              <Mark ok={!none} /> {title}
            </p>
          )}
          <h2 id="sites-title" className={Title}>
            {allGood ? (accounts.length === 1 ? `Your ${SITE_INFO[accounts[0]].name} profile is done` : "All your profiles are done") : "Your setup is done"}
          </h2>
          <p id="sites-why" className="mt-1.5 text-[15px] leading-[1.5] text-[var(--muted)]">
            {gmailOn(alerts) && mail ? "New jobs from your alerts come into your list. " : ""}
            {jobs > 0 ? `${jobs} ${jobs === 1 ? "job is" : "jobs are"} waiting for you.` : "Your jobs come next."}
          </p>
          <ul className="mt-5 border-b border-[var(--line)]">
            {accounts.map((s) => (
              <li key={s} className="flex min-h-[46px] items-center gap-3 border-t border-[var(--line)] py-2 text-[14px]">
                <Mark ok={data.sites[s].steps.some(good)} />
                <b className="font-semibold text-[var(--ink)]">{SITE_INFO[s].name}</b>
                <span className="ml-auto text-[13px] text-[var(--muted)]">{doneWords(data, alerts, s)}</span>
                <button type="button" onClick={() => setSeen(s)} aria-label={`See what changed on ${SITE_INFO[s].name}`} className={`${Link} text-[13px]`}>
                  See
                </button>
              </li>
            ))}
            {mail && (
              <li className="flex min-h-[46px] items-center gap-3 border-t border-[var(--line)] py-2 text-[14px]">
                <Mark ok={gmailOn(alerts)} wait={gmailWaits(alerts)} />
                <b className="font-semibold text-[var(--ink)]">Gmail</b>
                <span className="ml-auto text-[13px] text-[var(--muted)]">{gmailOn(alerts) ? "Connected" : gmailWaits(alerts) ? "Waiting for Google’s email" : "Not connected"}</span>
                {!gmailOn(alerts) && (
                  <AsyncButton type="button" onClick={() => onSite("gmail")} className={`${Link} text-[13px]`}>
                    {gmailWaits(alerts) ? "Finish it" : "Connect"}
                  </AsyncButton>
                )}
              </li>
            )}
          </ul>
          <p className="mt-3 text-[13px] leading-[1.5] text-[var(--muted)]">A clear photo, your projects and certificates make it stronger. Add them yourself when you have time.</p>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
            <ToJobs label={jobs > 0 ? `See my ${jobs} ${jobs === 1 ? "job" : "jobs"}` : "See my jobs"} auto={fresh && !undo && !bad} onGo={onDone} />
            {undoButton}
          </div>
        </div>
        {side}
      </>
    );
  }

  return (
    <>
      <div className="flex min-h-[520px] flex-col p-8">
        <div className={`flex items-center gap-3 ${warning ? "mb-4" : "mb-6 border-b border-[var(--line)] pb-4"}`}>
          <Mark ok={!none} />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-[var(--ink)]">{title}</p>
            {said && <p className="text-[13px] text-[var(--muted)]">{said}</p>}
          </div>
          {site !== "gmail" && !onlyAlerts(site) && !none && (
            <button type="button" onClick={() => setSeen(siteOf(site) ?? "")} className={`${Link} shrink-0 text-[14px]`}>
              See what changed
            </button>
          )}
        </div>
        {warning}
        <h2 id="sites-title" className={Title}>
          {next === "gmail" ? "Next: connect Gmail" : onlyAlerts(next) ? `Next: ${nameOf(next)}` : `Next: your ${nameOf(next)} profile`}
        </h2>
        <p id="sites-why" className="mt-1.5 text-[15px] leading-[1.5] text-[var(--muted)]">
          {next === "gmail" ? "We open the right place, you confirm it there." : onlyAlerts(next) ? "We fill it in, you switch each one on." : "We fill it in, you press Save on each one."} About {minutesOf(next)} minutes.
        </p>
        <ul className="mt-5 border-b border-[var(--line)]">
          {planOf(data, next, mail).map(([what, how]) => (
            <li key={what} className="flex min-h-[44px] items-center gap-3 border-t border-[var(--line)] py-2 text-[14px]">
              <span aria-hidden="true" className="h-[22px] w-[22px] shrink-0 rounded-full border border-[var(--line)]" />
              <b className="font-semibold text-[var(--ink)]">{what}</b>
              <span className="ml-auto text-right text-[13px] text-[var(--muted)]">{how}</span>
            </li>
          ))}
        </ul>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
          <AsyncButton type="button" onClick={() => onSite(next)} className={Filled}>
            {next === "gmail" ? "Connect Gmail" : onlyAlerts(next) ? "Turn on job alerts" : `Set up ${nameOf(next)}`} <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </AsyncButton>
          <button type="button" onClick={onDone} className={Plain}>
            Do it later
          </button>
        </div>
      </div>
      {side}
    </>
  );
}

const JOBS_IN = 10;
/* After the last step the jobs open by themselves (user, 2027-01-02): ten seconds, enough to read four lines. Only when nothing here is left to decide, and any press, key or
   "Stay here" stops it. A tab nobody looks at doesn't count down. */
function ToJobs({ label, auto, onGo }: { label: string; auto: boolean; onGo: () => void }) {
  const [left, setLeft] = useState(JOBS_IN);
  const [stay, setStay] = useState(false);
  const go = useRef(onGo);
  useEffect(() => {
    go.current = onGo;
  });
  const counting = auto && !stay;
  useEffect(() => {
    if (!counting) return;
    const stop = () => setStay(true);
    const timer = setInterval(() => document.visibilityState === "visible" && setLeft((n) => n - 1), 1000);
    window.addEventListener("pointerdown", stop);
    window.addEventListener("keydown", stop);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
  }, [counting]);
  useEffect(() => {
    if (counting && left <= 0) go.current();
  }, [counting, left]);
  return (
    <>
      <button type="button" onClick={onGo} aria-label={label} className={`${Filled} tabular-nums`}>
        {counting ? `${label} in ${Math.max(1, left)}` : label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
      {counting && (
        <button type="button" onClick={() => setStay(true)} className={Plain}>
          Stay here
        </button>
      )}
    </>
  );
}

const Mark = ({ ok, wait = false }: { ok: boolean; wait?: boolean }) => (
  <span aria-hidden="true" className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${ok ? "bg-[var(--success)] text-white" : "bg-[var(--surface-2)] text-[var(--muted)]"}`}>
    {ok ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : wait ? <Clock className="h-3.5 w-3.5" strokeWidth={2.5} /> : <Minus className="h-3.5 w-3.5" strokeWidth={3} />}
  </span>
);

/** `begin` = opened from the dashboard's "Go on": the next site starts at once. */
export function SetupSites({ onDone, begin = false }: { onDone: () => void; begin?: boolean }) {
  const open = useSetupSites();
  const toast = useToast();
  const [data, setData] = useState<SetupState | null>(null);
  const [alerts, setAlerts] = useState<AlertSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [jobs, setJobs] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [run, setRun] = useState<SetupRun | null>(null);
  const [job, setJob] = useState<{ site: Part; undo: boolean } | null>(null); // what goes on, or went on last
  const [adding, setAdding] = useState<(() => void) | null>(null); // the extension isn't there: the same box asks for it
  const over = !!run && run.over && !run.on;
  const view = adding ? "add" : !data ? "load" : run ? (over ? "over" : "run") : data.answers && ORDER.some((s) => data.sites[s].state) ? "account" : "ask";
  const { box, onKeyDown } = usePopup(adding ? () => setAdding(null) : onDone, view);

  const load = useCallback(async () => {
    setFailed(false);
    const [s, a, n, old] = await Promise.all([api.setup().catch(() => null), api.alertSettings().catch(() => null), api.jobCounts().catch(() => null), ask("old", {}, 1500)]);
    if (s) setData(s);
    else setFailed(true);
    setAlerts(a);
    setJobs(n?.counts.new ?? 0);
    setCanUndo(!!old?.ok);
    return s;
  }, []);

  const go = useCallback(
    async (site: Part, undo = false) => {
      if (!(await extensionHere())) return setAdding(() => () => void go(site, undo));
      setAdding(null);
      const r = await open(undo ? { undo } : site === "gmail" ? { only: site } : onlyAlerts(site) ? { only: siteOf(site)! } : { site: siteOf(site)! });
      if (r !== "open") return;
      setJob({ site, undo });
      setRun({ on: true, over: false, phase: undo || site === "gmail" || onlyAlerts(site) ? "do" : "read", steps: [] });
    },
    [open],
  );

  const last = data && ORDER.filter((s) => data.sites[s].state).sort((a, b) => (data.sites[b].at ?? "").localeCompare(data.sites[a].at ?? ""))[0];
  const site = job?.site ?? last ?? "linkedin";
  /* Its tab to the front. Not there any more (closed, or the extension was updated meanwhile and forgot it) = it is opened again, never a dead button. */
  const show = async () => {
    if (!(await ask("show", {}, 2000))?.ok) await go(site, job?.undo);
  };

  const began = useRef(false);
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    void load().then(async (s) => {
      const live = (await ask("run", {}, 1000))?.run; // this page was refreshed while it goes on in the other tab
      if (live?.on) {
        setJob({ site: (live.part ?? "linkedin") as Part, undo: !!live.undo });
        return setRun(live);
      }
      const next = s && s.answers ? partsLeft(s)[0] : undefined;
      if (begin && next) void go(next);
    });
  }, [load, go, begin]);

  // While it goes on in the other tab this popup stays and says how far it is (user, 2027-01-01).
  const going = !!run?.on;
  useEffect(() => {
    if (!going) return;
    let gone = false, unknown = 0;
    const look = async () => {
      const said = await ask("run", {}, 1000), now = said?.run;
      if (gone) return;
      if (said && !now && ++unknown > 2) return setRun((r) => r && { ...r, on: false }); // it answers, but knows of no such tab any more
      if (!now) return; // no answer: the extension is just being updated
      unknown = 0;
      if (now.over && !now.on) await load(); // what is left, and how many jobs there are by now
      if (!gone) setRun(now);
    };
    const timer = setInterval(look, 1500);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [going, load]);

  // The next site can be started from the extension's own end screen ("Next: Naukri"): this popup goes along.
  useEffect(() => {
    if (!over) return;
    const timer = setInterval(async () => {
      const now = (await ask("run", {}, 1000))?.run;
      if (!now?.on) return;
      setJob({ site: (now.part ?? "linkedin") as Part, undo: !!now.undo });
      setRun(now);
    }, 2000);
    return () => clearInterval(timer);
  }, [over]);

  async function answered(a: SetupAnswers) {
    try {
      setData(await api.saveSetup(a));
    } catch (e) {
      return toast(e instanceof Error ? e.message : "It wasn’t saved. Try again.", "error");
    }
    await go(a.accounts[0]);
  }

  const mail = !!alerts?.address;
  const wide = view === "ask" || view === "load" ? "max-w-[1080px] md:grid-cols-[minmax(0,1fr)_330px]" : "max-w-[940px] md:grid-cols-[minmax(0,1fr)_340px]";
  return (
    <Portal>
      <div className="modal-backdrop-in fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[4px]">
        <div
          ref={box}
          role="dialog"
          aria-modal="true"
          aria-labelledby={adding ? "add-title" : "sites-title"}
          aria-describedby={adding ? "add-why" : "sites-why"}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className={`modal-panel-in relative m-auto w-full overflow-hidden rounded-[20px] bg-[var(--surface)] shadow-[var(--shadow-lg)] outline-none ${adding ? "max-w-[880px]" : `grid ${wide}`}`}
        >
          {adding ? (
            <AddToChrome why="profiles" onAdded={adding} onNo={() => setAdding(null)} />
          ) : (
            <>
              {!data ? (
                <>
                  <div className="min-h-[520px] p-8">
                    <h2 id="sites-title" className={Title}>
                      {failed ? "The setup didn’t load" : "Opening your setup"}
                    </h2>
                    <p id="sites-why" className="mt-1.5 text-[15px] text-[var(--muted)]">
                      {failed ? "Our server is under heavy load right now." : "We look at what is done and what comes next."}
                    </p>
                    {failed ? (
                      <AsyncButton type="button" onClick={load} className={`${Filled} mt-6`}>
                        Try again
                      </AsyncButton>
                    ) : (
                      <div aria-busy="true" aria-label="Loading" className="mt-5 space-y-3">
                        {[0, 1, 2, 3, 4].map((i) => (
                          <div key={i} className="h-[52px] animate-pulse rounded-[12px] bg-[var(--surface-2)]" />
                        ))}
                      </div>
                    )}
                  </div>
                  <Steps data={null} alerts={null} mail={false} jobs={0} now="" />
                </>
              ) : view === "ask" ? (
                <>
                  <Questions data={data} onStart={answered} onSkip={onDone} />
                  <Steps data={data} alerts={alerts} mail={mail} jobs={jobs} now="" />
                </>
              ) : view === "run" && run ? (
                <>
                  <Running run={run} site={site} undo={!!job?.undo} skipTo={partsLeft(data, site)[0] ?? ""} onShow={show} onAgain={() => go(site, job?.undo)} onSite={(s) => go(s)} onDone={onDone} />
                  <Steps data={data} alerts={alerts} mail={mail} jobs={jobs} now={site} running={run.on ? "Open in its own tab" : "Not finished"} />
                </>
              ) : (
                <Account
                  key={`${site}${job?.undo ? "-undo" : ""}`}
                  data={data}
                  alerts={alerts}
                  steps={run?.steps ?? data.sites[siteOf(site) ?? "linkedin"].steps}
                  site={site}
                  undo={!!job?.undo}
                  jobs={jobs}
                  fresh={over || !begin}
                  canUndo={canUndo}
                  onSite={(s) => go(s)}
                  onUndo={() => go("linkedin", true)}
                  onDone={onDone}
                />
              )}
              <button
                type="button"
                onClick={onDone}
                aria-label="Close"
                className="focus-ring absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-[12px] bg-[var(--surface-2)] text-[var(--ink)] md:bg-white/10 md:text-white md:hover:bg-white/20"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}
