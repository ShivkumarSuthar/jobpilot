"use client";

import { ArrowUpRight, Copy, GraduationCap, Handshake, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type { Job, Person, WarmGroup, WarmResponse } from "@/lib/types";
import { useToast } from "./Toast";
import { LiveProgress } from "./LiveProgress";
import { Button } from "./ui";

/* "People you may know": people at this company from the user's college or past companies.
   A referral from them is the strongest way to get shortlisted. Free LinkedIn searches always work; the list
   comes from Google results (backend, cached 14 days). The referral message is a free template, editable. */

const LI_PEOPLE = "https://www.linkedin.com/search/results/people/";
const NOTE_LIMIT = 200;

function referralNote(person: Person | null, g: WarmGroup, company: string, title: string): string {
  const first = person?.name.split(/\s+/)[0] ?? "";
  const link = g.kind === "college" ? `fellow ${g.term} alum` : `ex-${g.term} colleague`;
  const note =
    `Hi${first ? ` ${first}` : ""}, I'm a ${link}. I'm applying for the ${title} role at ${company} and would ` +
    `really value a referral, or a quick word on the team. Happy to share my resume. Thanks!`;
  return note.length <= NOTE_LIMIT ? note : note.slice(0, NOTE_LIMIT - 1).replace(/\s+\S*$/, "") + "…";
}

export function WarmContacts({ job, company }: { job: Job; company: string }) {
  const [data, setData] = useState<WarmResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ key: string; text: string } | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.warm(job.id).then(setData).catch(() => setData(null));
  }, [job.id]);

  // A background task (lib/tasks.ts): leaving the page doesn't stop the search.
  const task = useTask<WarmResponse>(`job:${job.id}:warm`, {
    onDone: (res) => setData(res),
    onError: (message, status) => {
      if (status !== 402) setError(message);
    },
  });
  const busy = task.running;

  async function find() {
    const ok = await confirmCoinAction({ kinds: ["warm"], action: `alumni search at ${company}` });
    if (!ok) return;
    setError(null);
    task.run(() => api.findWarm(job.id), {
      label: "alumni search",
      doneMessage: `People you may know at ${company} found`,
      href: `/jobs/${job.id}`,
    });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied. Paste it as the note when you connect on LinkedIn.");
    } catch {
      toast("Couldn't copy. Select the text and copy it.", "error");
    }
  }

  if (!data) return null;
  const groups = data.groups;
  const label = <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">People you may know</p>;

  if (groups.length === 0) {
    return (
      <div>
        {label}
        <p className="text-xs leading-relaxed text-muted">
          A referral is the strongest way in. Add your college and past companies in{" "}
          <Link href="/settings" className="font-medium text-foreground underline">
            Settings
          </Link>{" "}
          and ApplyAlter looks for alumni and ex-colleagues at {company}.
        </p>
      </div>
    );
  }

  const searched = groups.every((g) => g.people !== null);
  const noteBox = (key: string) =>
    note?.key === key && (
      <div className="mt-2 space-y-1.5">
        <textarea
          value={note.text}
          onChange={(e) => setNote({ key, text: e.target.value.slice(0, NOTE_LIMIT) })}
          rows={4}
          className="focus-ring w-full rounded-[8px] border border-border bg-background p-2 text-xs leading-relaxed"
          aria-label="Referral message"
        />
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-muted tabular-nums">
            {note.text.length}/{NOTE_LIMIT}
          </span>
          <Button size="sm" variant="secondary" onClick={() => copy(note.text)}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
        </div>
      </div>
    );

  return (
    <div>
      {label}
      <div className="space-y-3">
        {groups.map((g) => {
          const key = `${g.kind}:${g.term}`;
          return (
            <div key={key} className="rounded-[12px] border border-border p-3">
              <div className="flex items-center gap-2 text-xs font-semibold">
                {g.kind === "college" ? <GraduationCap className="h-3.5 w-3.5" /> : <Handshake className="h-3.5 w-3.5" />}
                <span className="min-w-0 flex-1 truncate">
                  {g.kind === "college" ? `${g.term} alumni` : `Ex-${g.term}`} at {company}
                </span>
                <a
                  href={`${LI_PEOPLE}?keywords=${encodeURIComponent(`"${company}" "${g.term}"`)}&origin=GLOBAL_SEARCH_HEADER`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-0.5 font-medium text-muted hover:text-foreground"
                  title="Search LinkedIn with your own login"
                >
                  LinkedIn <ArrowUpRight className="h-3 w-3" />
                </a>
              </div>
              {g.people && g.people.length > 0 ? (
                <ul className="mt-2 divide-y divide-border">
                  {g.people.map((p) => (
                    <li key={p.url} className="py-2">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold hover:underline">
                            {p.name}
                          </a>
                          {p.headline && <p className="text-xs leading-snug text-muted">{p.headline}</p>}
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setNote(note?.key === p.url ? null : { key: p.url, text: referralNote(p, g, company, job.title) })
                          }
                        >
                          Ask
                        </Button>
                      </div>
                      {noteBox(p.url)}
                    </li>
                  ))}
                </ul>
              ) : g.people ? (
                <p className="mt-1.5 text-xs text-muted">
                  None in search results. The LinkedIn search finds more (it uses your own network).
                </p>
              ) : null}
              {g.people !== null && (
                <button
                  onClick={() => setNote(note?.key === key ? null : { key, text: referralNote(null, g, company, job.title) })}
                  className="mt-1 text-[11px] font-medium text-muted underline hover:text-foreground"
                >
                  Referral message
                </button>
              )}
              {noteBox(key)}
            </div>
          );
        })}
      </div>
      {!searched &&
        (data.configured ? (
          <div className="mt-3 space-y-2.5">
            <Button className="w-full" variant="soft" loading={busy} onClick={find}>
              {!busy && <Search className="h-4 w-4" />} Find alumni &amp; ex-colleagues
            </Button>
            <LiveProgress
              active={busy}
              compact
              title={`Searching your network at ${company}`}
              steps={[
                "Checking alumni connections",
                "Checking ex-colleague overlaps",
                "Preparing referral notes",
              ]}
              intervalMs={2000}
            />
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted">Use the LinkedIn links: the people list isn&apos;t set up on this platform.</p>
        ))}
      {error && <p className="mt-2 text-xs text-muted">{error}</p>}
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Ask politely, mention the exact role, and offer your resume. Most people are happy to refer a fellow alum.
      </p>
    </div>
  );
}
