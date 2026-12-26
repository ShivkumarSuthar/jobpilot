"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AnswerSource, AutoFollowup, AutoItem, AutoReport, AutoState, ReplyRate } from "@/lib/autoApplyTypes";
import { CHROME_STORE_URL } from "@/lib/site";

const SOURCE: Record<AnswerSource, string> = { profile: "Your profile", saved: "Saved answer", ai: "AI wrote it", you: "You" };
const STATE: Record<AutoState, string> = { applied: "Applied", ready: "Ready to apply", preparing: "Being prepared", waiting: "Waiting to be prepared", failed: "Needs a look", open: "Opened", skipped: "Skipped" };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
const rate = (r: ReplyRate) => (r.rate === null ? "None sent" : `${r.replied} of ${r.applied} (${r.rate}%)`);

function Sent({ j }: { j: AutoItem }) {
  const p = j.proof;
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0"><b className="block text-sm font-semibold break-words">{j.title}</b><span className="text-[13px] text-muted">{j.company}{p ? `, ${when(p.at)}` : ""}</span></span>
        <Chip tone="good">{j.replied ? "They answered" : "Applied"}</Chip>
      </div>
      {p && (
        <details className="mt-1.5 text-[13px]">
          <summary className="focus-ring cursor-pointer rounded font-medium">What was sent</summary>
          <ul className="mt-2 space-y-1.5">
            <li className="text-muted">{p.confirmed_by === "page" ? "The page confirmed it." : "You told us it was sent."}{j.mailed ? " Hiring team mailed." : ""}</li>
            {p.resume && (
              <li>Resume: {j.job_id && p.application_id ? <a className="font-medium text-accent hover:underline" href={`/api/jobs/${j.job_id}/applications/${p.application_id}/file`} target="_blank" rel="noreferrer">{p.resume}</a> : p.resume}{p.cover_letter ? ", with a cover letter" : ""}</li>
            )}
            {p.answers.map((a) => (
              <li key={a.question} className="flex justify-between gap-3"><span className="min-w-0 break-words">{a.question}{a.answer ? <>: <b className="font-medium">{a.answer}</b></> : null}</span><span className="shrink-0 text-muted">{SOURCE[a.source]}</span></li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function FollowupRow({ f, act }: { f: AutoFollowup; act: (action: string, body?: string) => Promise<void> }) {
  const [text, setText] = useState(f.body);
  const canSend = f.status === "asked" || f.status === "failed";
  const what = f.status === "warned" ? "Goes out on the next working day" : f.status === "asked" ? "Ready to send" : f.status === "failed" ? "Not sent"
    : f.status === "sending" ? "Being sent" : f.due_at ? `${f.mode === "auto" ? "Goes out around" : "We ask you on"} ${day(f.due_at)}` : "";
  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-3 text-sm"><b className="min-w-0 font-semibold break-words">{f.company}: {f.title}</b><span className={`shrink-0 text-[13px] ${f.status === "failed" ? "text-danger" : "text-muted"}`}>{what}</span></div>
      {f.error && <p className="text-[13px]">{f.error}</p>}
      {canSend ? (
        <textarea aria-label="Message" rows={6} value={text} onChange={(e) => setText(e.target.value)} className="focus-ring w-full rounded-xl border border-border bg-background p-3 text-sm" />
      ) : (
        <details className="text-[13px]"><summary className="focus-ring cursor-pointer rounded font-medium">Read the message</summary><p className="mt-2 whitespace-pre-wrap">{f.body}</p></details>
      )}
      {f.status !== "sending" && (
        <div className="flex flex-wrap gap-2">
          {canSend && <Button size="sm" variant="primary" disabled={!text.trim()} onClick={() => act("send", text)}>Send follow-up</Button>}
          <Button size="sm" onClick={() => act("answered")}>They answered</Button>
          {f.status !== "failed" && <Button size="sm" onClick={() => act(f.mode === "auto" ? "ask" : "auto")}>{f.mode === "auto" ? "Ask me first instead" : "Send it for me instead"}</Button>}
          <Button size="sm" variant="ghost" onClick={() => act("stop")}>Stop</Button>
        </div>
      )}
    </li>
  );
}

export function AutoApplyToday({ onSetup }: { onSetup: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<AutoReport | null>(null);
  const [follow, setFollow] = useState<AutoFollowup[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const failed = (e: unknown) => setError((e as Error).message);
    setError(null);
    api.autoApply.report().then(setData, failed);
    api.autoApply.followups().then((r) => setFollow(r.followups), failed);
  }, []);
  useEffect(() => {
    load();
    const again = () => { if (!document.hidden) load(); }; // back from applying in the panel
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [load]);
  const ready = !!data && !!follow;
  useEffect(() => { // the bell links to #followups
    if (ready && window.location.hash === "#followups") document.getElementById("followups")?.scrollIntoView();
  }, [ready]);

  if (!data) return error ? <div className="space-y-3"><ErrorBox message={error} /><Button onClick={load}>Try again</Button></div> : <Skeleton className="h-64 w-full rounded-2xl" />;
  const { today: t, learned: l } = data;
  const sent = t.jobs.filter((j) => j.state === "applied");
  const open = t.jobs.filter((j) => ["ready", "waiting", "preparing", "failed"].includes(j.state));
  const active = (follow ?? []).filter((f) => !["stopped", "done"].includes(f.status));
  const act = async (id: number, action: string, body = "") => {
    try {
      setFollow((await api.autoApply.followup(id, action, body)).followups);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <SectionTitle>{t.applied} of {t.target} applications sent today</SectionTitle>
        {t.left.length ? (
          <ul className="list-disc space-y-1 pl-5 text-sm">{t.left.map((x) => <li key={x}>{x}</li>)}</ul>
        ) : (
          <p className="text-sm">You looked at every role, opened every good job, and sent everything you prepared.</p>
        )}
        <p className="mt-4 text-sm text-muted">To go on, open the ApplyAlter panel in Chrome on a computer and press <b className="font-semibold text-foreground">Auto apply</b>.</p>
        <a className={buttonClass("secondary", "sm", "mt-3 max-lg:hidden")} href={CHROME_STORE_URL} target="_blank" rel="noreferrer">Get the Chrome extension</a>
      </Card>

      {open.length > 0 && (
        <Card>
          <SectionTitle>Not sent yet</SectionTitle>
          <ul className="divide-y divide-border">
            {open.map((j) => (
              <li key={j.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                <span className="min-w-0"><b className="block font-semibold break-words">{j.title}</b><span className="text-[13px] text-muted">{j.company}{j.error ? `. ${j.error}` : ""}</span></span>
                <Chip tone={j.state === "ready" ? "accent" : "neutral"}>{STATE[j.state]}</Chip>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {sent.length > 0 && <Card><SectionTitle>Sent today</SectionTitle><ul className="divide-y divide-border">{sent.map((j) => <Sent key={j.id} j={j} />)}</ul></Card>}

      <Card>
        <div id="followups" className="scroll-mt-24"><SectionTitle>Follow-ups</SectionTitle></div>
        {!follow ? <Skeleton className="h-16 w-full rounded-xl" /> : active.length ? (
          <>
            <p className="text-sm text-muted">We can&apos;t read your inbox. If someone answered, tell us here and nothing more is sent to them.</p>
            <ul className="divide-y divide-border">{active.map((f) => <FollowupRow key={`${f.id}${f.status}${f.mode}`} f={f} act={(a, b) => act(f.id, a, b)} />)}</ul>
          </>
        ) : <p className="text-sm text-muted">None planned. After you mail a hiring team, you can plan one in the panel.</p>}
      </Card>

      <Card>
        <SectionTitle>Last {l.days} days</SectionTitle>
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
          <dt>Answers, Auto apply</dt><dd className="tabular-nums">{rate(l.total)}</dd>
          <dt>Answers, applied another way</dt><dd className="tabular-nums">{rate(l.other)}</dd>
          {l.by_role.filter((r) => r.applied).map((r) => <div key={r.name} className="contents"><dt className="text-muted">{r.name}</dt><dd className="tabular-nums">{rate(r)}</dd></div>)}
        </dl>
        <p className="mt-3 text-[13px] text-muted">An answer counts when you mark a job as answered or interview. Fewer than {l.min_applied} applications say little.</p>
        {l.order && (
          <div className="mt-4 rounded-xl bg-surface-2 p-4 text-sm">
            <b className="font-semibold">Start with the roles that answer more?</b>
            <p className="mt-1 mb-3">{l.order.join(", ")}</p>
            <Button size="sm" variant="primary" onClick={async () => { try { await api.autoApply.acceptOrder(); load(); } catch (e) { toast((e as Error).message, "error"); } }}>Use this order</Button>
          </div>
        )}
        {l.gaps.length > 0 && (
          <div className="mt-4 text-sm">
            <b className="font-semibold">Skills these jobs asked for</b>
            <ul className="mt-1.5 space-y-1">{l.gaps.map((g) => <li key={g.skill}><b className="font-medium">{g.skill}</b>: in {g.jobs} of the {g.of} jobs you opened. {g.level === "weak" ? "You marked it weak." : "It isn't in your skills."}</li>)}</ul>
            <p className="mt-2 text-[13px] text-muted">If you know one of these already, change it under <button type="button" className="focus-ring cursor-pointer rounded font-medium text-accent hover:underline" onClick={onSetup}>Roles &amp; skills</button>.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
