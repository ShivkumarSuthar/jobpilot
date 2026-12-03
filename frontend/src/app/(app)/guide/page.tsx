"use client";

import { ArrowRight, Ban, Check, ChevronDown, ClipboardList, Puzzle, ShieldCheck, Target, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { buttonClass, Card, PageHeader, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { todayKey } from "@/lib/freshness";
import { CHROME_STORE_URL } from "@/lib/site";
import type { ApplyProfileResponse, Stats } from "@/lib/types";

/* Daily guide: today's plan as a checklist (ticks reset every day, kept in this browser), the mistakes most job
   seekers make with what to do instead, then the weekly routine, safety and interviews. Advice only: no promised
   results and no made-up statistics. Button names must match the app (Dashboard, Jobs, job page tabs, the
   extension's Apply tab). */

type Step = { id: string; title: string; why: string; href: string; cta: string; time: string };

const TODAY: Step[] = [
  {
    id: "review",
    title: "Look at today's new jobs",
    why: "The morning search has already run. Start with the \"New today\" list on the Dashboard.",
    href: "/dashboard",
    cta: "Open Dashboard",
    time: "2 min",
  },
  {
    id: "pick",
    title: "Pick 3 to 5 that really fit, and get their AI score",
    why: "A few strong applications beat 30 copy-paste ones. Press Get AI score; prefer 75 and above. Hide the rest with the thumbs-down.",
    href: "/jobs",
    cta: "Open Jobs",
    time: "5 min",
  },
  {
    id: "apply",
    title: "Tailor your resume and apply the same day",
    why: "On the job page, Resume tab → tailor it and read it once. Then open the company's application form, click the ApplyAlter extension → Apply tab → Fill this form: your details, the tailored resume and cover letter go in. Check every field, answer what's left, press Submit; the job moves to Applied by itself. Without the extension: download the PDF, apply, and mark it Applied. Early applicants are often read first.",
    href: "/jobs",
    cta: "Open Jobs",
    time: "5 min / job",
  },
  {
    id: "reach",
    title: "Message 1 or 2 people for each job",
    why: "Outreach tab on the job page: find the recruiter or hiring manager, write the note, send it on LinkedIn. A real person reading your name is what gets you shortlisted.",
    href: "/jobs",
    cta: "Open Jobs",
    time: "3 min / job",
  },
  {
    id: "followup",
    title: "Send the follow-ups that are due",
    why: "Applied a week ago and no reply? The Tracker has the message ready. One polite follow-up, not daily ones.",
    href: "/tracker",
    cta: "Open Tracker",
    time: "2 min",
  },
];

const MISTAKES: { mistake: string; instead: string }[] = [
  {
    mistake: "Sending the same resume to every job",
    instead: "Tailor it for each job so the skills the post asks for are easy to see. Software and recruiters both scan for them.",
  },
  {
    mistake: "Applying to dozens of jobs a day",
    instead: "Choose a handful that truly fit and do each one properly: tailored resume, a message to a person, a follow-up.",
  },
  {
    mistake: "Typing your details into every form, or attaching the wrong resume",
    instead: "Fill your Apply profile once. The extension fills each application form and attaches the resume tailored to that job; you only check and submit.",
  },
  {
    mistake: "Submitting AI-written answers without reading them",
    instead: "Read every answer before you press Submit and change anything that doesn't sound like you. Questions the AI can't answer truthfully are left for you.",
  },
  {
    mistake: "Applying a week after the job was posted",
    instead: "Check every morning and apply within a day or two. Many roles get most of their applicants in the first days.",
  },
  {
    mistake: "Only clicking Apply and waiting",
    instead: "Reach the recruiter, the hiring manager, or someone you know at the company. A referral or a reply moves you to the top of the pile.",
  },
  {
    mistake: "A resume that lists duties",
    instead: "Write results: what you built, for whom, and a number (users, %, time saved, money). See Resume score for the exact lines to fix.",
  },
  {
    mistake: "A LinkedIn profile nobody can find",
    instead: "Clear headline with your role and main skills, \"Open to work\" switched on, and one post saying you're looking (Get found).",
  },
  {
    mistake: "Never following up, or following up every day",
    instead: "One short, polite follow-up about a week after applying. Then move on and put the energy into new jobs.",
  },
  {
    mistake: "Claiming skills you don't have",
    instead: "It falls apart in the interview. Show what you really did, and learn the skills that keep coming up as missing.",
  },
  {
    mistake: "Walking into interviews unprepared",
    instead: "Prepare 3 to 5 stories from your work (situation, what you did, the result) and practise answering out loud.",
  },
  {
    mistake: "Stopping after a few rejections",
    instead: "Rejections are part of every search. Keep a steady weekly pace and look at your numbers, not single replies.",
  },
];

const DONE_KEY = () => `guide-done:${todayKey()}`;

export default function GuidePage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [applyProfile, setApplyProfile] = useState<ApplyProfileResponse | null>(null);
  useEffect(() => {
    api.stats().then(setStats).catch(() => setStats(null));
    api.applyProfile().then(setApplyProfile).catch(() => setApplyProfile(null));
    try {
      setDone(new Set(JSON.parse(localStorage.getItem(DONE_KEY()) || "[]")));
    } catch {
      /* no storage: ticks just won't be remembered */
    }
  }, []);

  function tick(id: string) {
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(DONE_KEY(), JSON.stringify([...next]));
      } catch {
        /* no storage */
      }
      return next;
    });
  }

  const setupMissing = stats && (!stats.resume_found || !stats.search_reviewed);
  // Apply faster: shown until the Apply profile is saved with the details most forms ask for.
  const applySetup = !setupMissing && applyProfile && (!applyProfile.saved || applyProfile.missing.length > 0);
  const pct = Math.round((done.size / TODAY.length) * 100);

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader title="Daily guide" subtitle="About 30 minutes a day. Do these in order, tick them off, and come back tomorrow." />

      {setupMissing && (
        <Card className="border-2 !border-foreground">
          <p className="text-sm font-semibold">Before you start</p>
          <p className="mt-1 text-sm text-muted">
            {!stats?.resume_found ? "Upload your resume" : "Set the roles and cities you're looking for"}: everything below depends on it.
          </p>
          <Link href="/settings" className={buttonClass("primary", "sm", "mt-3")}>
            Open Settings
          </Link>
        </Card>
      )}

      {applySetup && (
        <Card>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <ClipboardList className="h-4 w-4" /> Apply faster: set up once (5 minutes)
          </p>
          <p className="mt-1 text-sm text-muted">
            {applyProfile?.saved
              ? `Your Apply profile is missing: ${applyProfile.missing.map((k) => applyProfile.fields[k]?.label.toLowerCase() ?? k).join(", ")}. Most forms ask for these.`
              : "Save your Apply profile (it's filled from your resume; just check it), and add the Chrome extension. Then every application form is filled for you to check and submit."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/settings#apply" className={buttonClass("primary", "sm")}>
              <ClipboardList className="h-3.5 w-3.5" /> {applyProfile?.saved ? "Complete Apply profile" : "Set up Apply profile"}
            </Link>
            {CHROME_STORE_URL ? (
              <a href={CHROME_STORE_URL} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>
                <Puzzle className="h-3.5 w-3.5" /> Add Chrome extension
              </a>
            ) : (
              <a href="/extension/download" download className={buttonClass("secondary", "sm")}>
                <Puzzle className="h-3.5 w-3.5" /> Get the extension
              </a>
            )}
          </div>
        </Card>
      )}

      {/* today */}
      <section>
        <SectionTitle aside={<span className="text-xs text-muted tabular-nums">{done.size} of {TODAY.length} done</span>}>
          Today&apos;s plan
        </SectionTitle>
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-foreground transition-all" style={{ width: `${pct}%` }} />
        </div>
        <ol className="space-y-2.5">
          {TODAY.map((s, i) => {
            const on = done.has(s.id);
            return (
              <li key={s.id} className={`card flex flex-wrap items-start gap-x-4 gap-y-3 p-4 sm:flex-nowrap ${on ? "opacity-60" : ""}`}>
                <button
                  type="button"
                  onClick={() => tick(s.id)}
                  aria-pressed={on}
                  aria-label={on ? `Mark "${s.title}" not done` : `Mark "${s.title}" done`}
                  className={`focus-ring mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition ${
                    on ? "border-success/40 bg-success-soft text-success" : "border-border hover:border-foreground"
                  }`}
                >
                  {on ? <Check className="h-4 w-4" /> : i + 1}
                </button>
                {/* On phones the button goes under the text, so the text keeps the card's width. */}
                <div className="min-w-[calc(100%-2.75rem)] flex-1 sm:min-w-0">
                  <p className={`text-sm font-semibold ${on ? "line-through" : ""}`}>
                    {s.title} <span className="ml-1 text-xs font-normal text-muted">{s.time}</span>
                  </p>
                  <p className="mt-0.5 text-sm text-muted">{s.why}</p>
                </div>
                <Link href={s.href} className={buttonClass("secondary", "sm", "ml-11 shrink-0 sm:ml-0")}>
                  {s.cta} <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </li>
            );
          })}
        </ol>
        <p className="mt-2 text-xs text-muted">Ticks reset every day and are kept only in this browser.</p>
      </section>

      {/* mistakes */}
      <section>
        <SectionTitle icon={<Target className="h-4 w-4" />}>Mistakes most job seekers make</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {MISTAKES.map((m) => (
            <div key={m.mistake} className="card p-4">
              <p className="flex items-start gap-2 text-sm font-semibold">
                <X className="mt-0.5 h-4 w-4 shrink-0" /> {m.mistake}
              </p>
              <p className="mt-1.5 flex items-start gap-2 text-sm text-muted">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" /> {m.instead}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* weekly + safety + interviews, folded so the page stays short */}
      <section className="space-y-3">
        <Fold title="Once a week (15 minutes)">
          <Bullets
            items={[
              <>Look at <b>Skills these jobs ask for</b> on the Dashboard: learn the ones that keep coming up, or add them to your resume if you already have them.</>,
              <>Open <b>Your results</b> on the Dashboard: which resume, cover letter, site and habits got replies. Do more of what works.</>,
              <>Keep your <b>Apply profile</b> current (notice period, CTC, city) and tidy your <b>Saved answers</b> in Settings → Apply profile.</>,
              <>After a new project, certificate or job, upload the new resume on <b>Resume score</b> and fix the lines it points out.</>,
              <>Check <b>This week</b> on the Dashboard. Under your goal? Widen the roles or cities in your job search. Too many weak matches? Narrow them.</>,
              <>Post once on LinkedIn (<b>Get found</b>) and update your Naukri profile: recently updated profiles show higher in recruiter searches.</>,
            ]}
          />
        </Fold>
        <Fold title="Stay safe from fake hiring">
          <Bullets
            items={[
              <><b>A real employer never asks you to pay</b> for a job, training, a laptop or &quot;registration&quot;. Never share OTPs or bank details.</>,
              <>Jobs marked <b>Scam risk</b> or <b>Check first</b> show why on their page. Read it before you apply.</>,
              <>Seen a fake job? On its page, under <b>Is this hiring real?</b>, report it: it warns other users too.</>,
              <>Application forms never need your Aadhaar, PAN or bank details. Share them only after an offer, with an employer you&apos;ve checked. ApplyAlter never fills them.</>,
            ]}
            icon={<Ban className="mt-0.5 h-4 w-4 shrink-0" />}
          />
        </Fold>
        <Fold title="Got an interview?">
          <Bullets
            items={[
              <>Move the job to <b>Interview</b> in the Tracker, then open the <b>Interview</b> tab on the job page.</>,
              <>Create the <b>interview prep</b> pack: likely questions with answer outlines from your resume, your weak spots, and questions to ask them.</>,
              <>Do a <b>mock interview</b> once or twice, answering out loud.</>,
              <>The night before: re-read the job post, your resume and your 3 best stories.</>,
            ]}
            icon={<ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />}
          />
        </Fold>
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/dashboard" className={buttonClass("primary")}>
          Start with today&apos;s jobs <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="card group px-5 py-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="h-4 w-4 text-muted transition group-open:rotate-180" />
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

function Bullets({ items, icon }: { items: ReactNode[]; icon?: ReactNode }) {
  return (
    <ul className="space-y-2 text-sm text-muted">
      {items.map((it, i) => (
        <li key={i} className="flex items-start gap-2">
          {icon ?? <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />}
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}
