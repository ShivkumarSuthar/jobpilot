"use client";

import { ChevronDown, Copy } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { PromptBlock } from "@/components/InterviewPrep";
import { LiveProgress } from "@/components/LiveProgress";
import { PortalFreshnessCard } from "@/components/PortalFreshness";
import { TalentPageEditor } from "@/components/TalentPageEditor";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, Card, EmptyState, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type { ProofPost, SocialPosts } from "@/lib/types";

/* Resume -> Get found (user, 2027-01-02, dist/redesign/layout-resume-get-found.png): one card that writes a post, either
   about one real result ("Show my work": hiring managers read work, not "open to work") or saying you're looking; beside
   it, the profiles to keep fresh. Two places only, LinkedIn and a WhatsApp/college group: the ones that bring replies.
   Everything comes from the resume's facts. Posting happens on the site itself. */

type Kind = "work" | "looking";
type Place = "linkedin_post" | "whatsapp";

const WHERE: { id: Place; label: string }[] = [
  { id: "linkedin_post", label: "LinkedIn" },
  { id: "whatsapp", label: "WhatsApp or college group" },
];
const WHO = [
  { id: "recruiters", label: "Recruiters and HR" },
  { id: "hiring_managers", label: "Hiring managers" },
  { id: "network", label: "People I know" },
  { id: "startups", label: "Startup founders" },
  { id: "other", label: "Someone else" },
];
const WHY = [
  { id: "looking", label: "I'm looking now" },
  { id: "fresher", label: "My first job" },
  { id: "switching", label: "Changing roles" },
  { id: "layoff", label: "After a layoff" },
  { id: "referral", label: "I want referrals" },
  { id: "relocating", label: "Moving city" },
  { id: "other", label: "Something else" },
];

const LINKEDIN_LIMIT = 3000;
const linkedinShare = (text: string) => `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`;
const INPUT = "focus-ring h-10 w-full rounded-[12px] border border-border bg-background px-3 text-sm";

type Written = { post: string; tips: string[]; where: Place; dm?: string; removed?: number };

export function GetFound() {
  const [kind, setKind] = useState<Kind>("work");
  const [results, setResults] = useState<string[] | null>(null);
  const [picked, setPicked] = useState("");
  const [data, setData] = useState<SocialPosts | null>(null);
  const [noResume, setNoResume] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [where, setWhere] = useState<Place>("linkedin_post");
  const [who, setWho] = useState("recruiters");
  const [whoOther, setWhoOther] = useState("");
  const [why, setWhy] = useState("looking");
  const [whyOther, setWhyOther] = useState("");
  const [note, setNote] = useState("");
  const [written, setWritten] = useState<Written | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<"template" | "prompt" | null>(null);

  useEffect(() => {
    api.proofOptions().then(
      (r) => {
        setResults(r.achievements);
        setPicked(r.achievements[0] ?? "");
        if (!r.achievements.length) setKind("looking"); // nothing to show yet: start with the one that works
      },
      () => (setResults([]), setKind("looking")),
    );
    api.socialPost().then(setData, (e) => {
      const message = e instanceof Error ? e.message : "";
      if (/resume/i.test(message)) setNoResume(true);
      else setLoadError(message || "Couldn't load this part");
    });
  }, []);

  /* Background tasks (lib/tasks.ts): writing goes on if the user leaves this page, and the post is here when they return. */
  const onError = (message: string, status: number) => {
    if (status !== 402) setError(message); // not enough sparks has its own question (api.ts)
  };
  const lookingTask = useTask<{ post: string; tips: string[]; platform: string }>("social:write", {
    onDone: (r) => setWritten({ post: r.post, tips: r.tips, where: r.platform === "whatsapp" ? "whatsapp" : "linkedin_post" }),
    onError,
  });
  const workTask = useTask<ProofPost & { where: Place }>("social:proof", {
    onDone: (r) => setWritten({ post: r.post, tips: r.tips, where: r.where, dm: r.dm, removed: r.removed.length }),
    onError,
  });
  const writing = lookingTask.running || workTask.running;

  async function write() {
    setError(null);
    if (kind === "looking" && who === "other" && !whoOther.trim()) return setError("Write who should notice it.");
    if (kind === "looking" && why === "other" && !whyOther.trim()) return setError("Write why you're looking.");
    if (!(await confirmCoinAction({ kinds: ["social_post"], action: "AI post", isRedo: !!written }))) return;
    const meta = { label: "post", doneMessage: "Your post is written", href: "/score?tab=found" };
    if (kind === "work") {
      workTask.run(async () => ({ ...(await api.writeProofPost(picked, note, where)), where }), meta);
      return;
    }
    lookingTask.run(
      () =>
        api.writePost({
          platform: where,
          audience: who,
          goal: why,
          note,
          platform_other: "",
          audience_other: who === "other" ? whoOther.trim() : "",
          goal_other: why === "other" ? whyOther.trim() : "",
        }),
      meta,
    );
  }

  if (noResume) {
    return (
      <EmptyState title="Add your resume first" action={<Link href="/score" className={buttonClass("primary", "md")}>Add my resume</Link>}>
        Your post is written from it.
      </EmptyState>
    );
  }

  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-[14px]">
        <Card>
          <h2 className="text-[16px] font-semibold">Write a post that recruiters notice</h2>
          <p className="mt-0.5 text-[13px] text-muted">We write it from your resume. You read it, change it and post it.</p>

          <div className="mt-4 inline-flex gap-1 rounded-[12px] bg-surface-2 p-[3px]" role="radiogroup" aria-label="What the post is about">
            {([["work", "Show my work"], ["looking", "Say I'm looking"]] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={kind === id}
                onClick={() => setKind(id)}
                className={`focus-ring min-h-[34px] rounded-[12px] px-3.5 py-1.5 text-[13px] transition ${
                  kind === id ? "bg-surface font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-muted hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-5 space-y-5">
            {kind === "work" ? (
              results === null ? (
                <Skeleton className="h-32" />
              ) : results.length === 0 ? (
                <p className="text-[14px] text-muted">
                  No line in your resume has a result with a number yet. Add one in the builder (users, %, time saved), or say you&apos;re looking instead.
                </p>
              ) : (
                <fieldset>
                  <legend className="text-[14px] font-semibold">Which result?</legend>
                  <div className="mt-1 divide-y divide-border">
                    {results.map((r) => (
                      <label key={r} className="flex cursor-pointer items-start gap-3 py-3 text-[14px]">
                        <input type="radio" name="result" checked={picked === r} onChange={() => setPicked(r)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--foreground)]" />
                        <span>{r}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )
            ) : (
              <>
                <Choice title="Who should notice it?" options={WHO} value={who} onChange={setWho} other={whoOther} onOther={setWhoOther} placeholder="Engineering leads, agency recruiters" />
                <Choice title="Why now?" options={WHY} value={why} onChange={setWhy} other={whyOther} onOther={setWhyOther} placeholder="Back after a break, open to contract work" />
              </>
            )}
            <Choice title="Where will you post it?" options={WHERE} value={where} onChange={(v) => setWhere(v as Place)} />
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-semibold">
                Anything to add? <span className="font-normal text-muted">You can leave this empty</span>
              </span>
              <input
                value={note}
                maxLength={200}
                onChange={(e) => setNote(e.target.value)}
                placeholder={kind === "work" ? "The hardest part was the payment retries" : "30 days notice, open to Pune or Bangalore"}
                className={INPUT}
              />
            </label>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <Button className="!border-foreground !bg-foreground !text-background" loading={writing} disabled={kind === "work" && !picked} onClick={write}>
                {written ? "Write it again" : "Write my post"}
              </Button>
              {data && (
                <span className="text-[13px] text-muted">
                  or use <Plain open={extra === "template"} onClick={() => setExtra((x) => (x === "template" ? null : "template"))}>a free template</Plain>
                  {" or "}
                  <Plain open={extra === "prompt"} onClick={() => setExtra((x) => (x === "prompt" ? null : "prompt"))}>your own AI</Plain>
                </span>
              )}
            </div>
            {writing && (
              <LiveProgress active compact title="Writing your post" steps={["Reading your resume", "Writing for the people you picked", "Checking every fact"]} intervalMs={2600} />
            )}
            <ErrorBox message={error} onDismiss={() => setError(null)} />
            <ErrorBox message={loadError} onDismiss={() => setLoadError(null)} />
          </div>
        </Card>

        {written && <WrittenPost key={written.post} w={written} />}
        {data && extra === "template" && <Template data={data} />}
        {data && extra === "prompt" && (
          <Card>
            <PromptBlock bare title="Write it with ChatGPT or Gemini" body="Your resume and roles are already in the prompt." prompt={data.prompt} />
          </Card>
        )}
      </div>

      <div className="min-w-0 space-y-[14px]">
        <PortalFreshnessCard />
        {/* The public talent page is parked (see ROADMAP): only someone who already published one sees it here,
            so they can still edit or unpublish it. */}
        <TalentPageEditor onlyIfPublished />
        <SmallThings />
      </div>
    </div>
  );
}

function Plain({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={open} onClick={onClick} className="focus-ring rounded font-semibold text-foreground hover:underline">
      {children}
    </button>
  );
}

function SmallThings() {
  return (
    <Card>
      <details className="group">
        <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-3 rounded-[12px]">
          <span>
            <span className="block text-[16px] font-semibold">5 small things that help</span>
            <span className="block text-[13px] text-muted">Open to work, headline, when to post</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted transition group-open:rotate-180" aria-hidden="true" />
        </summary>
        <ul className="mt-3 divide-y divide-border text-[13px] text-muted [&_b]:block [&_b]:text-[14px] [&_b]:font-semibold [&_b]:text-foreground [&_li]:py-2.5">
          <li>
            <b>Turn on “Open to work” on LinkedIn</b>Your profile, Open to, Finding a new job. Pick “Recruiters only” if you have a job now.
          </li>
          <li>
            <b>Say what you do in your headline</b>Role, main skills and one result: “React developer, TypeScript, built a checkout used by 40k people”.
          </li>
          <li>
            <b>Post Tuesday to Thursday, 8 to 10 am</b>Answer every comment in the first hour.
          </li>
          <li>
            <b>Ask 3 to 5 friends to comment</b>A comment shows your post to their people too. A like does less.
          </li>
          <li>
            <b>Change something on Naukri every week</b>A small edit is enough to count as updated.
          </li>
        </ul>
      </details>
    </Card>
  );
}

/* The free post, filled from the resume without AI, and what would make it stronger. */
function Template({ data }: { data: SocialPosts }) {
  const [text, setText] = useState(data.linkedin);
  return (
    <PostCard title="Free template" hint="Filled in from your resume and settings, without AI." text={text} setText={setText} where="linkedin_post">
      {data.missing.length > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <p className="text-[14px] font-semibold">This would make it stronger</p>
          <ul className="mt-1 space-y-1 text-[13px] text-muted">{data.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
    </PostCard>
  );
}

/* The written post: change it, copy it, open LinkedIn with it; the message to a hiring manager and the tips below it. */
function WrittenPost({ w }: { w: Written }) {
  const [text, setText] = useState(w.post);
  return (
    <PostCard
      title="Your post"
      hint={w.removed ? `We left out ${w.removed} line${w.removed === 1 ? "" : "s"} your resume doesn't back up.` : "Change anything you like."}
      text={text}
      setText={setText}
      where={w.where}
    >
      {w.dm && (
        <div className="mt-4 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[14px] font-semibold">A short message for a hiring manager</p>
            <CopyButton text={w.dm} small />
          </div>
          <p className="mt-1 text-[14px] leading-relaxed whitespace-pre-wrap">{w.dm}</p>
        </div>
      )}
      {w.tips.length > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <p className="text-[14px] font-semibold">Before you post</p>
          <ul className="mt-1 space-y-1 text-[13px] text-muted">{w.tips.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      )}
    </PostCard>
  );
}

function CopyButton({ text, small = false }: { text: string; small?: boolean }) {
  const toast = useToast();
  return (
    <Button
      size={small ? "sm" : "md"}
      onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy. Select the text and copy it.", "error"))}
    >
      <Copy className="h-4 w-4" aria-hidden="true" /> Copy
    </Button>
  );
}

function PostCard({ title, hint, text, setText, where, children }: {
  title: string;
  hint: string;
  text: string;
  setText: (t: string) => void;
  where: Place;
  children?: ReactNode;
}) {
  const toast = useToast();
  const linkedin = where === "linkedin_post";

  async function post() {
    // Open first (inside the click, so pop-up blockers allow it); also copy, in case the site drops the text.
    window.open(linkedinShare(text), "_blank", "noopener,noreferrer");
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
    toast(copied ? "LinkedIn is open with your post. If the box is empty, paste it (Ctrl+V)." : "LinkedIn is open.");
  }

  return (
    <Card>
      <h2 className="text-[16px] font-semibold">{title}</h2>
      <p className="mt-0.5 mb-3 text-[13px] text-muted">{hint}</p>
      <textarea
        value={text}
        onChange={(e) => setText(linkedin ? e.target.value.slice(0, LINKEDIN_LIMIT) : e.target.value)}
        rows={12}
        className="focus-ring w-full rounded-[12px] border border-border bg-background p-3 text-sm leading-relaxed"
        aria-label={title}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {linkedin && <Button onClick={post} disabled={!text.trim()}>Open in LinkedIn</Button>}
        <CopyButton text={text} />
        {linkedin && (
          <span className={`ml-auto text-[13px] tabular-nums ${text.length >= LINKEDIN_LIMIT ? "font-semibold" : "text-muted"}`}>
            {text.length} of {LINKEDIN_LIMIT}
          </span>
        )}
      </div>
      {children}
    </Card>
  );
}

function Choice({ title, options, value, onChange, other = "", onOther, placeholder }: {
  title: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  other?: string;
  onOther?: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <p className="mb-2 text-[14px] font-semibold">{title}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            onClick={() => onChange(o.id)}
            className={`focus-ring min-h-[36px] rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition ${
              value === o.id ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground/40"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {value === "other" && onOther && (
        <input value={other} maxLength={160} onChange={(e) => onOther(e.target.value)} placeholder={placeholder} aria-label={title} className={`${INPUT} mt-2.5`} />
      )}
    </div>
  );
}
