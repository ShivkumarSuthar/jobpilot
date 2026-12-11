"use client";

import {
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Copy,
  Mail,
  MailSearch,
  PenLine,
  Search,
  Send,
  UserSearch,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { confirmCoinAction, costLabel, sparkCost } from "@/lib/coinConfirm";
import { sparks } from "@/lib/sparks";
import { useTask } from "@/lib/tasks";
import type { Job, PeopleResponse, Person } from "@/lib/types";
import { useUser } from "./Nav";
import { useToast } from "./Toast";
import { LiveProgress } from "./LiveProgress";
import { Button, buttonClass } from "./ui";
import { WarmContacts } from "./WarmContacts";

/* "Reach the recruiter":
   1. emails written in the job post,
   2. a list of recruiters / hiring managers (from Google results via the backend; LinkedIn is never scraped),
   3. an AI connection note (max 300 characters, LinkedIn's limit) for a person or for "a recruiter",
   4. LinkedIn search links the user opens with their own login.
   Verified work emails (backend contact_email.py): shown only when a mailbox check proved them valid at this
   company. No verified email = no email shown; the LinkedIn note is the way in. Nothing is ever guessed. */

const LI = "https://www.linkedin.com/search/results";
const NOTE_LIMIT = 300;

function company(job: Job) {
  const c = (job.company || "").trim();
  return /^[a-z0-9-]+$/.test(c) ? c.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()) : c;
}

function managerKeywords(title: string): string {
  const t = title.toLowerCase();
  if (/(engineer|developer|sre|devops|programmer|architect)/.test(t)) return '"engineering manager" OR "head of engineering" OR CTO';
  if (/(design|ux|ui)/.test(t)) return '"design manager" OR "head of design"';
  if (/(product)/.test(t)) return '"head of product" OR "director of product"';
  if (/(data|analyst|scientist|machine learning|ml|ai)/.test(t)) return '"head of data" OR "data science manager"';
  if (/(sales|account|business development|bdr|sdr)/.test(t)) return '"sales manager" OR "head of sales"';
  if (/(market|growth|seo|content)/.test(t)) return '"marketing manager" OR "head of marketing"';
  if (/(support|success|customer)/.test(t)) return '"customer success manager" OR "head of support"';
  return "manager OR head OR director";
}

const people = (keywords: string) => `${LI}/people/?keywords=${encodeURIComponent(keywords)}&origin=GLOBAL_SEARCH_HEADER`;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const NOT_HIRING = /^(accommodat|accessib|privacy|dpo|legal|noreply|no-reply|support|security|gdpr|ada|disabilit|benefits|press|media|abuse)/i;

export function hiringEmails(description: string | undefined): string[] {
  const found = (description ?? "").match(EMAIL) ?? [];
  return [...new Set(found.map((e) => e.replace(/[.,;:]+$/, "")))].filter(
    (e) => !NOT_HIRING.test(e) && !/\.(png|jpe?g|gif|svg)$/i.test(e),
  );
}

const Label = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-2 text-xs font-medium text-muted uppercase">{children}</p>
);

export function RecruiterCard({ job, onUseEmail }: { job: Job; onUseEmail?: (email: string, name: string) => void }) {
  const toast = useToast();
  const user = useUser();
  const name = company(job);
  const q = `"${name}"`;
  const emails = hiringEmails(job.description);

  const [data, setData] = useState<PeopleResponse | null>(null);

  const [tab, setTab] = useState<"recruiters" | "managers">("recruiters");
  // The note being written: for a person (by profile url) or "general" (to a recruiter at the company).
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [writingFor, setWritingFor] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState<string | null>(null); // profile url whose email is being looked up

  useEffect(() => {
    api.people(job.id).then(setData).catch(() => setData(null));
  }, [job.id]);

  /* Background tasks (lib/tasks.ts): they keep going if the user leaves the page, and come back with it. */
  const onError = (message: string, status: number) => {
    if (status !== 402) toast(message, "error");
  };
  const peopleTask = useTask<PeopleResponse>(`job:${job.id}:people`, {
    onDone: (res) => setData(res),
    onError,
  });
  const noteTask = useTask<{ note: string; key: string }>(`job:${job.id}:linkedin-note`, {
    onDone: (res) => {
      setNote(res.note);
      setNoteFor(res.key);
      setWritingFor(null);
    },
    onError: (message, status) => {
      setWritingFor(null);
      onError(message, status);
    },
  });
  const searching = peopleTask.running;
  // Which note is being written ("pending" when it was started before the user left and came back).
  const writing = noteTask.running ? (writingFor ?? "pending") : null;

  async function find() {
    const ok = await confirmCoinAction({ kinds: ["people"], action: `recruiter search for ${name}` });
    if (!ok) return;
    peopleTask.run(() => api.findPeople(job.id), {
      label: "recruiter search",
      doneMessage: `Recruiters at ${name} found`,
      href: `/jobs/${job.id}`,
    });
  }

  async function writeNote(key: string, person?: Person) {
    const ok = await confirmCoinAction({
      kinds: ["linkedin_note"],
      action: "LinkedIn connection note",
      isRedo: noteFor === key,
    });
    if (!ok) return;
    setWritingFor(key);
    noteTask.run(
      async () => ({ note: (await api.linkedinNote(job.id, person?.name ?? "", person?.headline ?? "")).note, key }),
      { label: "LinkedIn note", doneMessage: `Your LinkedIn note for ${name} is ready`, href: `/jobs/${job.id}` },
    );
  }

  async function findEmail(p: Person) {
    const ok = await confirmCoinAction({
      kinds: ["email_find"],
      action: `verified email for ${p.name}`,
      summary: "Sparks are taken only if a verified email is found.",
    });
    if (!ok) return;
    setLookingUp(p.url);
    try {
      const r = await api.findPersonEmail(job.id, p.url);
      const mark = (xs: Person[]) => xs.map((x) => (x.url === p.url ? { ...x, email: r.email, email_status: r.status } : x));
      setData((d) =>
        d?.result ? { ...d, result: { ...d.result, recruiters: mark(d.result.recruiters), managers: mark(d.result.managers) } } : d,
      );
      if (r.status === "valid") toast(`Verified email found for ${p.name}`, "success");
      else toast(`No verified email for ${p.name}. No sparks used. Send a LinkedIn note instead.`);
    } catch (e) {
      const err = e as { message?: string; status?: number };
      if (err.status !== 402) toast(err.message || "Couldn't look up the email. Please try again.", "error");
    } finally {
      setLookingUp(null);
    }
  }

  const emailRow = (p: Person) => {
    if (p.email_status === "valid" && p.email) {
      const email = p.email;
      return (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
            <BadgeCheck className="h-3.5 w-3.5" /> Verified
          </span>
          <span className="min-w-0 truncate text-xs font-medium">{email}</span>
          <button
            onClick={() => copy(email, "Email")}
            className="focus-ring rounded-md p-1 text-muted hover:text-foreground"
            aria-label={`Copy ${email}`}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          {onUseEmail && (
            <Button size="sm" variant="soft" className="ml-auto" onClick={() => onUseEmail(email, p.name)}>
              <Send className="h-3.5 w-3.5" /> Use in Mail
            </Button>
          )}
        </div>
      );
    }
    if (p.email_status === "none")
      return <p className="mt-1 text-[11px] text-muted">No verified email. Reach them on LinkedIn with a note.</p>;
    if (!data?.email_finder) return null;
    return (
      <Button
        size="sm"
        variant="ghost"
        className="mt-1 -ml-2"
        loading={lookingUp === p.url}
        disabled={!!lookingUp}
        onClick={() => findEmail(p)}
        title="Looks for a verified work email. Sparks only if one is found."
      >
        {lookingUp !== p.url && <MailSearch className="h-3.5 w-3.5" />} Find verified email
        {sparkCost(user, ["email_find"]) ? ` (${sparks(sparkCost(user, ["email_find"]) ?? 0)} if found)` : ""}
      </Button>
    );
  };

  const copy = (text: string, what: string) =>
    navigator.clipboard.writeText(text).then(() => toast(`${what} copied`, "success"));

  const noteBox = (key: string, profileUrl?: string) =>
    noteFor === key && (
      <div className="mt-2 space-y-2">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, NOTE_LIMIT))}
          rows={5}
          className="focus-ring w-full rounded-xl border border-border bg-background p-3 text-sm leading-relaxed"
          aria-label="LinkedIn connection note"
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted tabular-nums">
            {note.length}/{NOTE_LIMIT}
          </span>
          <Button size="sm" variant={profileUrl ? "ghost" : "primary"} className="ml-auto" onClick={() => copy(note, "Note")}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
          {profileUrl && (
            // one click: the note is on the clipboard and their profile opens, ready to paste
            <a
              href={profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => copy(note, "Note")}
              className={buttonClass("primary", "sm")}
            >
              Copy &amp; open profile <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
        <p className="text-[11px] text-muted">
          On LinkedIn: Connect → Add a note → paste{profileUrl ? " (it's already copied)" : ""}.
        </p>
      </div>
    );

  const result = data?.result;
  const list = result ? result[tab] : [];

  return (
    <div className="space-y-5">
      {emails.length > 0 && (
        <div>
          <Label>Contact in the job post</Label>
          <ul className="space-y-1.5">
            {emails.map((e) => (
              <li key={e} className="flex items-center gap-2 text-sm">
                <Mail className="h-4 w-4 shrink-0" />
                <a href={`mailto:${e}`} className="min-w-0 truncate font-medium hover:underline">
                  {e}
                </a>
                <button
                  onClick={() => copy(e, "Email")}
                  className="focus-ring ml-auto rounded-md p-1 text-muted hover:text-foreground"
                  aria-label={`Copy ${e}`}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* alumni and ex-colleagues first: a referral beats a cold message */}
      <WarmContacts job={job} company={name} />

      {/* people list */}
      <div>
        <Label>People at {name}</Label>
        {data === null ? (
          <div className="skeleton h-10" />
        ) : !data.configured && !result ? (
          <p className="text-xs leading-relaxed text-muted">
            Finding people here isn’t available right now. The LinkedIn searches below find recruiters and hiring
            managers at {name} using your own network.
          </p>
        ) : !result ? (
          <div className="space-y-2.5">
            <Button className="w-full" loading={searching} onClick={find}>
              {!searching && <Search className="h-4 w-4" />} Find recruiters &amp; hiring managers{costLabel(user, ["people"])}
            </Button>
            <LiveProgress
              active={searching}
              compact
              title={`Finding contacts at ${name}`}
              steps={[
                "Searching recruiters & talent leads",
                "Searching hiring managers",
                "Filtering matching profiles",
              ]}
              intervalMs={2000}
            />
          </div>
        ) : (
          <>
            <div className="mb-3 flex gap-1">
              {(
                [
                  ["recruiters", `Recruiters (${result.recruiters.length})`],
                  ["managers", `Hiring managers (${result.managers.length})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={`focus-ring rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    tab === k ? "bg-surface-2 font-semibold text-foreground" : "text-muted hover:bg-surface-2 hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {list.length === 0 ? (
              <p className="text-xs text-muted">
                No one found in search results. Try the LinkedIn search below; it searches with your own login.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {list.map((p) => (
                  <li key={p.url} className="py-2.5 first:pt-0">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sm font-semibold hover:underline"
                        >
                          {p.name} <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                        {p.headline && <p className="text-xs leading-snug text-muted">{p.headline}</p>}
                        {emailRow(p)}
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={writing === p.url}
                        disabled={!!writing}
                        onClick={() => writeNote(p.url, p)}
                        title={`AI writes a connection note to this person${costLabel(user, ["linkedin_note"])}`}
                      >
                        {writing !== p.url && <PenLine className="h-3.5 w-3.5" />} Note
                      </Button>
                    </div>
                    {noteBox(p.url, p.url)}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[11px] leading-relaxed text-muted">
              From Google search results, saved {new Date(result.fetched_at).toLocaleDateString()}. People change jobs:
              check the profile before messaging. Emails marked Verified passed a mailbox check at this company; we
              never guess an address.
            </p>
          </>
        )}
      </div>

      {/* general note */}
      <div className="space-y-2.5">
        <Button
          variant="soft"
          className="w-full"
          loading={writing === "general"}
          disabled={!!writing}
          onClick={() => writeNote("general")}
        >
          {writing !== "general" && <PenLine className="h-4 w-4" />} Write LinkedIn connection note
          {costLabel(user, ["linkedin_note"])}
        </Button>
        <LiveProgress
          active={!!writing}
          compact
          title="Writing LinkedIn connection note"
          steps={[
            "Picking a relevant hook from your resume",
            "Drafting concise under-300-char message",
          ]}
          intervalMs={1600}
        />
        {noteBox("general")}
      </div>

      {/* LinkedIn searches */}
      <div>
        <Label>Search on LinkedIn</Label>
        <div className="space-y-2">
          {[
            {
              icon: UserSearch,
              label: "Recruiters & HR",
              href: people(`${q} (recruiter OR "talent acquisition" OR "technical recruiter" OR HR)`),
            },
            { icon: Users, label: "Hiring managers", href: people(`${q} (${managerKeywords(job.title)})`) },
            { icon: Building2, label: "Company page", href: `${LI}/companies/?keywords=${encodeURIComponent(name)}` },
          ].map(({ icon: Icon, label, href }) => (
            <a
              key={label}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("secondary", "sm", "w-full !justify-start")}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="flex-1 text-left">{label}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          ))}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Opens LinkedIn with your own login. A connection request with a short note gets far more replies than one
          without.
        </p>
      </div>
    </div>
  );
}
