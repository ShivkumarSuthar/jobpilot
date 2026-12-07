"use client";

import { ArrowUpRight, ChevronDown, Copy, Lightbulb, Megaphone, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PromptBlock } from "@/components/InterviewPrep";
import { PortalFreshnessCard } from "@/components/PortalFreshness";
import { ProofPostCard } from "@/components/ProofPost";
import { TalentPageEditor } from "@/components/TalentPageEditor";
import { LiveProgress } from "@/components/LiveProgress";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, Card, ErrorBox, PageHeader, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type { SocialPosts } from "@/lib/types";

/* "Get found": first ask where the post goes, who should notice it and why, then write it for exactly that
   (AI, from the resume's facts only). Free LinkedIn / X templates stay below. Posting happens on the site itself. */

const WHERE = [
  { id: "linkedin_post", label: "LinkedIn post", share: "linkedin" as const },
  { id: "linkedin_profile", label: "LinkedIn headline + About", share: null },
  { id: "x", label: "X (Twitter)", share: "x" as const },
  { id: "whatsapp", label: "WhatsApp / college group", share: null },
  { id: "recruiter_dm", label: "Message to a recruiter", share: null },
  { id: "other", label: "Other", share: null },
];
const WHO = [
  { id: "recruiters", label: "Recruiters & HR" },
  { id: "hiring_managers", label: "Hiring managers" },
  { id: "network", label: "My network & alumni" },
  { id: "startups", label: "Startup founders" },
  { id: "other", label: "Other" },
];
const WHY = [
  { id: "looking", label: "Actively looking" },
  { id: "fresher", label: "Fresher, first job" },
  { id: "switching", label: "Switching roles" },
  { id: "layoff", label: "After a layoff" },
  { id: "referral", label: "Want referrals" },
  { id: "relocating", label: "Moving city" },
  { id: "other", label: "Other" },
];

const LINKEDIN_LIMIT = 3000;
const X_LIMIT = 280;
const linkedinShare = (text: string) => `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`;
const xShare = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`;

export default function SharePage() {
  const [data, setData] = useState<SocialPosts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [li, setLi] = useState("");
  const [x, setX] = useState("");
  const [where, setWhere] = useState("linkedin_post");
  const [whereOther, setWhereOther] = useState("");
  const [who, setWho] = useState("recruiters");
  const [whoOther, setWhoOther] = useState("");
  const [why, setWhy] = useState("looking");
  const [whyOther, setWhyOther] = useState("");
  const [note, setNote] = useState("");
  const [written, setWritten] = useState<{ post: string; tips: string[]; platform: string } | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);

  const toast = useToast();

  /* Background tasks (lib/tasks.ts): writing keeps going if the user leaves this page, and the post is here
     when they come back. */
  const writeTask = useTask<{ post: string; tips: string[]; platform: string }>("social:write", {
    onDone: (r) => {
      setWhere(r.platform);
      setWritten(r);
    },
    // not enough coins opens the coins popup (api.ts)
    onError: (message, status) => {
      if (status !== 402) setWriteError(message);
    },
  });
  const writing = writeTask.running;

  async function write() {
    setWriteError(null);
    if (where === "other" && !whereOther.trim()) {
      setWriteError("Please specify where you want to post it (Step 1).");
      return;
    }
    if (who === "other" && !whoOther.trim()) {
      setWriteError("Please specify who should notice it (Step 2).");
      return;
    }
    if (why === "other" && !whyOther.trim()) {
      setWriteError("Please specify your reason (Step 3).");
      return;
    }
    const ok = await confirmCoinAction({
      kinds: ["social_post"],
      action: "AI post generation",
      isRedo: !!written,
    });
    if (!ok) return;
    const brief = {
      platform: where,
      audience: who,
      goal: why,
      note,
      platform_other: where === "other" ? whereOther.trim() : "",
      audience_other: who === "other" ? whoOther.trim() : "",
      goal_other: why === "other" ? whyOther.trim() : "",
    };
    writeTask.run(() => api.writePost(brief), { label: "post", doneMessage: "Your post is written", href: "/share" });
  }

  // Set once AI posts are shown, so the free templates loading below don't replace them.
  const polished = useRef(false);
  const polishTask = useTask<{ linkedin: string; x: string }>("social:post", {
    onDone: (res, late) => {
      polished.current = true;
      setLi(res.linkedin);
      setX(res.x);
      if (!late) toast("Posts rewritten with AI");
    },
    onError: (message, status) => {
      if (status !== 402) setError(message);
    },
  });
  const aiBusy = polishTask.running;

  useEffect(() => {
    api
      .socialPost()
      .then((d) => {
        setData(d);
        if (!polished.current) {
          setLi(d.linkedin);
          setX(d.x);
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't build the post"));
  }, []);

  async function rewriteWithAi() {
    const ok = await confirmCoinAction({
      kinds: ["social_post"],
      action: "AI rewrite for LinkedIn & X templates",
      isRedo: polished.current,
    });
    if (!ok) return;
    setError(null);
    polishTask.run(() => api.generateSocialPost(), {
      label: "AI post rewrite",
      doneMessage: "Your posts are rewritten with AI",
      href: "/share",
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Get found"
        subtitle="Tell the right people you're looking. Pick where it goes, who should see it and why: we write it from your resume."
      />

      <PortalFreshnessCard />

      <TalentPageEditor />

      <ProofPostCard />

      <Card>
        <div className="space-y-5">
          <Choice
            step={1}
            title="Where will you post it?"
            options={WHERE}
            value={where}
            onChange={(v) => (setWhere(v), setWritten(null))}
            otherValue={whereOther}
            onOtherChange={setWhereOther}
            otherPlaceholder="e.g. Cold email, Naukri profile summary, Slack/Discord community…"
          />
          <Choice
            step={2}
            title="Who should notice it?"
            options={WHO}
            value={who}
            onChange={(v) => (setWho(v), setWritten(null))}
            otherValue={whoOther}
            onOtherChange={setWhoOther}
            otherPlaceholder="e.g. Engineering VPs, Angel investors, Agency recruiters…"
          />
          <Choice
            step={3}
            title="Why now?"
            options={WHY}
            value={why}
            onChange={(v) => (setWhy(v), setWritten(null))}
            otherValue={whyOther}
            onOtherChange={setWhyOther}
            otherPlaceholder="e.g. Returning after career break, Open for contract/freelance…"
          />
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">
              Anything to mention? <span className="font-normal text-muted">optional</span>
            </span>
            <input
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. 30 days notice, can join immediately, open to Pune or Bangalore"
              className="focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" loading={writing} onClick={write}>
              {!writing && <Sparkles className="h-4 w-4" />} {written ? "Write it again" : "Write it"}
            </Button>
            <span className="text-xs text-muted">Uses AI (sparks), only facts from your resume. You can edit everything.</span>
          </div>
          <LiveProgress
            active={writing}
            title="Writing your tailored post"
            steps={[
              "Reviewing your resume highlights",
              "Tuning tone for your audience",
              "Polishing hook & clear call to action",
            ]}
            intervalMs={2600}
          />
          <ErrorBox message={writeError} onDismiss={() => setWriteError(null)} />
        </div>
      </Card>

      {written && (
        <WrittenPost
          key={written.post}
          initial={written.post}
          tips={written.tips}
          where={(() => {
            const w = WHERE.find((x) => x.id === written.platform) ?? WHERE[0];
            return w.id === "other" ? { ...w, label: whereOther.trim() || "Custom post" } : w;
          })()}
        />
      )}
      {error && (
        <Card>
          {/* No resume yet is a normal first step, not a failure: say what to do, without an error popup. */}
          {error.includes("resume") ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm">
                <b>Add your resume first.</b> The post is written from it.
              </p>
              <Link href="/settings" className={buttonClass("primary", "md", "w-full sm:w-auto")}>
                Upload resume
              </Link>
            </div>
          ) : (
            <ErrorBox message={error} onDismiss={() => setError(null)} />
          )}
        </Card>
      )}

      {!data && !error ? (
        <Skeleton className="h-72" />
      ) : data ? (
        <>
          {data.missing.length > 0 && (
            <Card>
              <p className="mb-2 text-sm font-semibold">Make the post stronger</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
                {data.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </Card>
          )}

          <details className="rounded-2xl border border-border">
            <summary className="cursor-pointer px-5 py-3.5 text-sm font-medium">
              Free templates (no AI): a LinkedIn and an X post built from your resume
            </summary>
            <div className="space-y-4 border-t border-border p-4">
              <div className="flex justify-end">
                <Button size="sm" variant="secondary" loading={aiBusy} onClick={rewriteWithAi}>
                  <Sparkles className="h-3.5 w-3.5" /> Rewrite both with AI
                </Button>
              </div>
              <LiveProgress
                active={aiBusy}
                compact
                title="Rewriting LinkedIn & X templates"
                steps={[
                  "Reading your resume facts",
                  "Writing LinkedIn post",
                  "Crafting concise X post",
                ]}
                intervalMs={2400}
              />
          <PostCard
            title="LinkedIn post"
            hint="Written only from your resume and settings. Edit anything, then post it from your own account."
            text={li}
            setText={setLi}
            limit={LINKEDIN_LIMIT}
            rows={14}
            share={linkedinShare}
            network="LinkedIn"
          />
          <PostCard
            title="X (Twitter) version"
            hint="Shorter, for X's 280-character limit."
            text={x}
            setText={setX}
            limit={X_LIMIT}
            rows={4}
            share={xShare}
            network="X"
          />
            </div>
          </details>

          <details className="rounded-2xl border border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 text-xs font-medium text-muted hover:text-foreground">
              <span>Or copy prompt for ChatGPT / Gemini (optional)</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </summary>
            <div className="border-t border-border p-4">
              <PromptBlock
                step={1}
                icon={<Megaphone className="h-4 w-4" />}
                title="Write it with an external AI"
                body="Your resume and target roles are inside. Never invents numbers."
                prompt={data.prompt}
              />
            </div>
          </details>

          <Card>
            <SectionTitle icon={<Lightbulb className="h-4 w-4" />}>Get more out of it</SectionTitle>
            <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
              <li>
                <b className="text-foreground">Turn on &quot;Open to work&quot;</b> on LinkedIn (profile → Open to → Finding a
                new job). Choose <b className="text-foreground">Recruiters only</b> if you&apos;re employed and want it private.
              </li>
              <li>
                <b className="text-foreground">Headline:</b> role + main skills + what you&apos;ve done, e.g. &quot;React
                developer · TypeScript, Node.js · Built checkout used by 40k users&quot;.
              </li>
              <li>
                <b className="text-foreground">Post Tuesday to Thursday, 8-10 am.</b> Reply to every comment in the first hour:
                it shows the post to more people.
              </li>
              <li>
                <b className="text-foreground">Ask 3-5 friends or ex-colleagues to comment</b> (not just like). Comments reach
                their networks too.
              </li>
              <li>
                <b className="text-foreground">Naukri:</b> update your profile once a week (even a small edit). Recently
                updated profiles show higher in recruiter searches.
              </li>
            </ul>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function PostCard({
  title,
  hint,
  text,
  setText,
  limit,
  rows,
  share,
  network,
}: {
  title: string;
  hint: string;
  text: string;
  setText: (t: string) => void;
  limit: number;
  rows: number;
  share: (t: string) => string;
  network: string;
}) {
  const toast = useToast();

  async function copy(quiet = false) {
    try {
      await navigator.clipboard.writeText(text);
      if (!quiet) toast("Copied");
      return true;
    } catch {
      if (!quiet) toast("Couldn't copy. Select the text and copy it.", "error");
      return false;
    }
  }

  function post() {
    // Open first (inside the click, so pop-up blockers allow it); also copy, in case the site drops the text.
    window.open(share(text), "_blank", "noopener,noreferrer");
    copy(true).then((ok) =>
      toast(ok ? `${network} opened with your post. If the box is empty, paste it (Ctrl+V).` : `${network} opened.`),
    );
  }

  return (
    <Card>
      <SectionTitle icon={<Megaphone className="h-4 w-4" />}>{title}</SectionTitle>
      <p className="-mt-2 mb-3 text-sm text-muted">{hint}</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, limit))}
        rows={rows}
        className="focus-ring w-full rounded-xl border border-border bg-background p-3 text-sm leading-relaxed"
        aria-label={title}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={post} disabled={!text.trim()}>
          Post on {network} <ArrowUpRight className="h-4 w-4" />
        </Button>
        <Button variant="secondary" onClick={() => copy()}>
          <Copy className="h-4 w-4" /> Copy
        </Button>
        <span className={`ml-auto text-xs tabular-nums ${text.length >= limit ? "font-semibold" : "text-muted"}`}>
          {text.length}/{limit}
        </span>
      </div>
    </Card>
  );
}

function Choice({
  step,
  title,
  options,
  value,
  onChange,
  otherValue = "",
  onOtherChange,
  otherPlaceholder = "Please specify…",
}: {
  step: number;
  title: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  otherValue?: string;
  onOtherChange?: (val: string) => void;
  otherPlaceholder?: string;
}) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-2 text-sm font-medium">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[11px] font-semibold text-background">{step}</span>
        {title}
      </p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            onClick={() => onChange(o.id)}
            className={`focus-ring rounded-full border px-3.5 py-1.5 text-sm transition ${
              value === o.id ? "border-foreground/50 bg-surface-2 font-medium text-foreground" : "border-border text-muted hover:border-foreground/40 hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {value === "other" && onOtherChange && (
        <input
          value={otherValue}
          maxLength={160}
          onChange={(e) => onOtherChange(e.target.value)}
          placeholder={otherPlaceholder}
          aria-label={`Specify ${title}`}
          className="focus-ring mt-2.5 h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
        />
      )}
    </div>
  );
}

/* The written post: edit it, copy it, open the site with it (LinkedIn / X), and the tips for it. */
function WrittenPost({
  initial,
  tips,
  where,
}: {
  initial: string;
  tips: string[];
  where: { id: string; label: string; share: "linkedin" | "x" | null };
}) {
  const [text, setText] = useState(initial);
  if (where.share) {
    return (
      <>
        <PostCard
          title={`Your ${where.label}`}
          hint="Edit anything, then post it from your own account."
          text={text}
          setText={setText}
          limit={where.share === "x" ? X_LIMIT : LINKEDIN_LIMIT}
          rows={where.share === "x" ? 4 : 12}
          share={where.share === "x" ? xShare : linkedinShare}
          network={where.share === "x" ? "X" : "LinkedIn"}
        />
        <Tips tips={tips} />
      </>
    );
  }
  return (
    <>
      <CopyCard title={`Your ${where.label}`} text={text} setText={setText} />
      <Tips tips={tips} />
    </>
  );
}

function CopyCard({ title, text, setText }: { title: string; text: string; setText: (t: string) => void }) {
  const toast = useToast();
  return (
    <Card>
      <SectionTitle icon={<Megaphone className="h-4 w-4" />}>{title}</SectionTitle>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
        className="focus-ring w-full rounded-xl border border-border bg-background p-3 text-sm leading-relaxed"
        aria-label={title}
      />
      <Button
        className="mt-2"
        variant="primary"
        onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy", "error"))}
      >
        <Copy className="h-4 w-4" /> Copy
      </Button>
    </Card>
  );
}

function Tips({ tips }: { tips: string[] }) {
  if (!tips.length) return null;
  return (
    <Card>
      <SectionTitle icon={<Lightbulb className="h-4 w-4" />}>Make this one work</SectionTitle>
      <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
        {tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </Card>
  );
}
