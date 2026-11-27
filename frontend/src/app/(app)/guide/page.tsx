"use client";

import {
  ArrowRight,
  Ban,
  CalendarClock,
  Check,
  CircleDashed,
  FilePenLine,
  Ghost,
  Handshake,
  MessageSquareText,
  OctagonAlert,
  Search,
  Send,
  ShieldCheck,
  Sun,
  Target,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { buttonClass, Card, PageHeader, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import type { Stats } from "@/lib/types";

/* How to use JobPilot to get shortlisted. The setup checklist is live (from /api/stats);
   everything else is advice, written as advice, with no promised results. */

export default function GuidePage() {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    api.stats().then(setStats).catch(() => setStats(null));
  }, []);

  const setup: { done: boolean | undefined; title: string; body: string; href: string; cta: string }[] = [
    {
      done: stats?.resume_found,
      title: "Upload your resume",
      body: "Everything depends on it: match scores, tailored resumes, notes. Keep it complete and up to date; the AI only uses facts written in it.",
      href: "/settings",
      cta: "Settings",
    },
    {
      done: stats?.search_reviewed,
      title: "Set what you're looking for",
      body: "Job titles, skills, cities, remote, experience and minimum salary. Precise keywords = fewer, better matches.",
      href: "/settings",
      cta: "Settings",
    },
    {
      done: stats?.ai_key_set,
      title: "AI ready",
      body: "Needed for match scores, job resumes, cover letters and LinkedIn notes. Uses the platform's AI, or your own Claude / Gemini key (no daily limits).",
      href: "/settings",
      cta: "Settings",
    },
    {
      done: stats?.adzuna_key_set,
      title: "More Indian job sources (optional)",
      body: "A free Adzuna key adds many India-based jobs on top of the default sources.",
      href: "/settings",
      cta: "Settings",
    },
  ];
  const doneCount = setup.filter((s) => s.done).length;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader
        title="How to get shortlisted"
        subtitle="A simple routine that uses every JobPilot tool. About 30 minutes a day."
      />

      {/* honest expectations */}
      <Card className="border-2 !border-foreground">
        <div className="flex gap-4">
          <Target className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-2 text-sm leading-relaxed">
            <p className="font-semibold">What actually gets you shortlisted</p>
            <p className="text-muted">
              Recruiters shortlist people who <b className="text-foreground">fit the role</b>, who{" "}
              <b className="text-foreground">applied early</b>, whose resume{" "}
              <b className="text-foreground">clearly shows the skills asked for</b>, and who{" "}
              <b className="text-foreground">a real person noticed</b> (a message, or better, a referral). JobPilot helps
              with each of these. It can&apos;t add experience you don&apos;t have, and no tool can promise interviews.
            </p>
          </div>
        </div>
      </Card>

      {/* 1. setup */}
      <section>
        <SectionTitle aside={stats && <span className="text-xs text-muted">{doneCount}/{setup.length} done</span>}>
          1. One-time setup
        </SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {setup.map((s) => (
            <Card key={s.title} className="flex gap-3 !p-4">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  s.done ? "bg-foreground text-background" : "border-2 border-dashed border-border text-muted"
                }`}
                aria-label={s.done ? "Done" : "Not done"}
              >
                {s.done ? <Check className="h-4 w-4" /> : <CircleDashed className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{s.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">{s.body}</p>
                {!s.done && stats && (
                  <Link href={s.href} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold hover:underline">
                    Open {s.cta} <ArrowRight className="h-3 w-3" />
                  </Link>
                )}
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* 2. daily routine */}
      <section>
        <SectionTitle>2. Every day (about 30 minutes)</SectionTitle>
        <Card padded={false}>
          <ol className="divide-y divide-border">
            <Step n={1} icon={<Sun className="h-4 w-4" />} title="Open the Dashboard in the morning" time="2 min">
              The agent searches automatically every morning. Click <b>Find jobs now</b> if you want a fresh search.
              Look at <b>Top matches</b> first.
            </Step>
            <Step n={2} icon={<Target className="h-4 w-4" />} title="Pick 3 to 5 jobs, not 30" time="5 min">
              Prefer a match score of <b>75+</b> and a <b>Verified employer</b> label. Skip jobs marked <b>Scam risk</b>,
              and don&apos;t pin hopes on a <b>Possible ghost job</b>. Mark the rest as Skipped so tomorrow&apos;s list
              stays clean.
            </Step>
            <Step n={3} icon={<FilePenLine className="h-4 w-4" />} title="Create a Job Resume for each" time="3 min / job">
              On the job page click <b>Create Job Resume</b>. Read it once: fix anything that isn&apos;t exactly true,
              then <b>Download PDF</b>. It puts the job&apos;s own keywords first, which helps with automatic resume
              filters (ATS).
            </Step>
            <Step n={4} icon={<Send className="h-4 w-4" />} title="Apply the same day" time="5 min / job">
              Click <b>Apply now</b> and upload the job resume. Many recruiters review the earliest applicants first.
              Then mark the job <b>Applied</b> so it moves to your Tracker.
            </Step>
            <Step n={5} icon={<Handshake className="h-4 w-4" />} title="Reach a real person" time="3 min / job">
              In <b>Reach the recruiter</b>: open a recruiter and the hiring manager for the team, click <b>Note</b>,
              check the note, then on LinkedIn: Connect → Add a note → paste. Two people per job is enough.
            </Step>
          </ol>
        </Card>
      </section>

      {/* 3. follow-up timeline */}
      <section>
        <SectionTitle>3. After you apply</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-4">
          <Timeline day="Day 0" icon={<Send className="h-4 w-4" />}>
            Apply + connection notes to a recruiter and the hiring manager.
          </Timeline>
          <Timeline day="When they accept" icon={<MessageSquareText className="h-4 w-4" />}>
            Thank them, one line on why you fit, attach the job resume. Ask if they could refer you or pass it on.
          </Timeline>
          <Timeline day="Day 5 to 7" icon={<CalendarClock className="h-4 w-4" />}>
            No reply? One short, polite follow-up. Use <b>Write Mail</b> if the post has an email.
          </Timeline>
          <Timeline day="Day 14" icon={<ArrowRight className="h-4 w-4" />}>
            Still nothing? Move on, keep the job in Tracker, and put the energy into new matches.
          </Timeline>
        </div>
      </section>

      {/* 4. messages */}
      <section className="grid gap-6 md:grid-cols-2">
        <Card>
          <SectionTitle icon={<Check className="h-4 w-4" />}>Messages that get replies</SectionTitle>
          <ul className="space-y-2.5 text-sm leading-relaxed">
            <Tip ok>Name the exact role (and job link if you can).</Tip>
            <Tip ok>One concrete fact: &quot;Built X used by Y&quot;, &quot;4 years of Python payments APIs&quot;.</Tip>
            <Tip ok>A small, easy ask: &quot;Could I share my resume?&quot; or &quot;Would you be open to referring me?&quot;</Tip>
            <Tip ok>Short. LinkedIn notes are max 300 characters; the AI note respects that.</Tip>
          </ul>
        </Card>
        <Card>
          <SectionTitle icon={<X className="h-4 w-4" />}>Avoid</SectionTitle>
          <ul className="space-y-2.5 text-sm leading-relaxed">
            <Tip>&quot;Hi&quot;, &quot;Dear Sir/Madam&quot;, or &quot;Please refer me&quot; with nothing else.</Tip>
            <Tip>Messaging 10 people at one company on the same day.</Tip>
            <Tip>Claiming skills you don&apos;t have. It falls apart in the interview.</Tip>
            <Tip>Daily follow-ups. Once after a week is enough.</Tip>
          </ul>
        </Card>
      </section>

      {/* 5. fake hiring */}
      <section>
        <SectionTitle>4. Stay safe from fake hiring</SectionTitle>
        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Label icon={<OctagonAlert className="h-4 w-4" />} title="Scam risk" solid>
              The post asks for a fee, ID / bank details / OTP, or uses a cheque or gift-card trick.
            </Label>
            <Label icon={<Ghost className="h-4 w-4" />} title="Possible ghost job" dashed>
              Listed for months, reposted, or &quot;talent pool&quot; wording. Apply if you like; don&apos;t wait on it.
            </Label>
            <Label icon={<ShieldCheck className="h-4 w-4" />} title="Verified employer">
              Posted on the company&apos;s own hiring system. The safest kind of job.
            </Label>
          </div>
          <p className="mt-4 flex items-start gap-2 border-t border-border pt-4 text-sm">
            <Ban className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <b>A real employer never asks you to pay</b> for a job, training or &quot;registration&quot;. Seen a fake
              job? Use <b>Report</b> on its page, it warns other users too.
            </span>
          </p>
        </Card>
      </section>

      {/* 6. interview */}
      <section>
        <SectionTitle>5. Got an interview?</SectionTitle>
        <Card>
          <ol className="space-y-3 text-sm leading-relaxed">
            <Tip ok>
              Move the job to <b>Interview</b> in the Tracker, then open <b>Interview prep</b> on its card (or the{" "}
              <b>Interview prep</b> tab on the job page).
            </Tip>
            <Tip ok>
              <b>Prep pack:</b> one click copies a ready-made prompt with the job and your resume and opens Gemini,
              ChatGPT or Claude. Paste and send. You get likely questions, answer outlines from your resume, and your
              weak spots.
            </Tip>
            <Tip ok>
              <b>Real experiences:</b> the assistant searches the web for what candidates reported about this
              company&apos;s interviews, with links.
            </Tip>
            <Tip ok>
              <b>Mock interview:</b> 2 or 3 sessions before the real one. Answer out loud with the voice mode in the
              Gemini or ChatGPT app, and read the feedback after each answer.
            </Tip>
            <Tip ok>The night before: re-read the job post, your own resume, and your 3 best project stories.</Tip>
          </ol>
          <p className="mt-4 border-t border-border pt-3 text-xs text-muted">
            Predicted questions come from the job post and your resume. They are good preparation, not a leak of the
            real questions.
          </p>
        </Card>
      </section>

      {/* 6. weekly */}
      <section>
        <SectionTitle>6. Once a week</SectionTitle>
        <Card>
          <ul className="space-y-2.5 text-sm leading-relaxed">
            <Tip ok>
              Check <b>Skills in demand</b> on the Dashboard: skills that keep showing up as missing are worth learning
              or, if you already have them, adding to your resume.
            </Tip>
            <Tip ok>Update your resume in Settings after a new project, certificate or job.</Tip>
            <Tip ok>
              Getting few matches? Widen your job titles or cities in Settings. Too many weak ones? Narrow them.
            </Tip>
          </ul>
        </Card>
      </section>

      <div className="flex flex-wrap gap-3 pb-4">
        <Link href="/" className={buttonClass("primary")}>
          <Search className="h-4 w-4" /> Go to today&apos;s matches
        </Link>
        <Link href="/tracker" className={buttonClass("secondary")}>
          Open Tracker
        </Link>
      </div>
    </div>
  );
}

function Step({ n, icon, title, time, children }: { n: number; icon: ReactNode; title: string; time: string; children: ReactNode }) {
  return (
    <li className="flex gap-4 p-5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="flex items-center gap-2 text-sm font-semibold">
            {icon} {title}
          </p>
          <span className="text-xs text-muted">{time}</span>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{children}</p>
      </div>
    </li>
  );
}

function Timeline({ day, icon, children }: { day: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Card className="!p-4">
      <p className="flex items-center gap-2 text-xs font-bold uppercase">
        {icon} {day}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted">{children}</p>
    </Card>
  );
}

function Tip({ ok = false, children }: { ok?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      {ok ? <Check className="mt-0.5 h-4 w-4 shrink-0" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-muted" />}
      <span>{children}</span>
    </li>
  );
}

function Label({
  icon,
  title,
  solid,
  dashed,
  children,
}: {
  icon: ReactNode;
  title: string;
  solid?: boolean;
  dashed?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
          solid
            ? "bg-foreground text-background"
            : dashed
              ? "border-2 border-dashed border-foreground"
              : "bg-surface-2 ring-1 ring-border ring-inset"
        }`}
      >
        {icon} {title}
      </span>
      <p className="mt-2 text-sm leading-relaxed text-muted">{children}</p>
    </div>
  );
}
