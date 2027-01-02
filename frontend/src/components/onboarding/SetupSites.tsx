"use client";

import { ArrowRight, Check, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AddToChrome } from "@/components/AddToChrome";
import { AsyncButton } from "@/components/AsyncButton";
import { Portal } from "@/components/Portal";
import { api } from "@/lib/api";
import { ask, extensionHere, type SetupRun } from "@/lib/extensionLink";
import { useSetupSites } from "@/lib/startJobs";
import type { AlertSettings } from "@/lib/types";
import { usePopup } from "@/lib/usePopup";

const EXAMPLE = [
  { label: "Headline", before: "Developer at FinPay Labs", now: "Frontend Developer | React, Next.js, TypeScript" },
  { label: "About", before: "", now: "4 years building payment dashboards in React." },
  { label: "Skills", before: "", now: "React, Next.js, TypeScript, Redux" },
];

/* The last part of the setup (user, 2026-12-31): LinkedIn, Naukri, Indeed and Gmail, one after the other. The extension opens and
   fills every page, the person presses the buttons there; meanwhile the first search runs, and the job list comes after it.
   A popup over the details that were just saved, never a page of its own (user, 2027-01-01). The roles and cities are the ones just
   typed, so "Change" goes back to them. Computers only (OnboardingFlow). */
export function SetupSites({ onEdit, onDone }: { onEdit: () => void; onDone: () => void }) {
  const setup = useSetupSites();
  const [a, setA] = useState<AlertSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState<SetupRun | null>(null);
  const finish = useRef(onDone);
  useEffect(() => {
    finish.current = onDone;
  });
  const [adding, setAdding] = useState(false); // the extension isn't there: the same box asks for it, never a popup over this one
  const { box, onKeyDown } = usePopup(adding ? () => setAdding(false) : onDone, adding);
  const ready = !!a || failed;

  useEffect(() => {
    api.alertSettings().then(setA, () => setFailed(true));
  }, []);

  const mail = !!a?.address; // without it the alerts can't come to us: only the profiles are set up
  const roles = a?.plan.roles ?? [];
  const where = [...(a?.plan.places ?? []), a?.plan.remote ? "Remote" : ""].filter(Boolean).join(", ") || "India";
  const steps = [
    { title: "LinkedIn", tile: "in", text: mail ? "Headline, About and skills, then job alerts" : "Headline, About and skills" },
    { title: "Naukri", tile: "N", text: mail ? "Key skills and notice period, then job alerts" : "Key skills and notice period" },
    ...(mail
      ? [
          { title: "Indeed", tile: "I", text: "Job alerts for your roles" },
          { title: "Gmail", tile: "G", text: "Sends only job-alert emails to your list" },
        ]
      : []),
  ];

  async function start() {
    if (!(await extensionHere())) return setAdding(true);
    setAdding(false);
    const r = await setup(undefined, true);
    if (r === "none") onDone();
    if (r === "open") setRun({ on: true, over: false, steps: [] });
  }

  // While it goes on in the other tab this popup stays and says how far it is. The jobs come only when it is through, or when
  // the person asks for them: it used to open them at once, so whoever came back early had lost the setup (user, 2027-01-01).
  const going = !!run?.on;
  useEffect(() => {
    if (!going) return;
    let gone = false;
    const look = async () => {
      const now = (await ask("run", {}, 1000))?.run;
      if (gone || !now) return; // no answer: the extension is just being updated
      if (now.over && !now.on) return finish.current();
      setRun(now);
    };
    const timer = setInterval(look, 1500);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [going]);
  const site = steps.find((s) => s.title.toLowerCase() === run?.steps.find((x) => !x.status)?.site)?.title ?? "LinkedIn";
  const state = (title: string) => {
    const own = run?.steps.filter((x) => x.site === title.toLowerCase()) ?? [];
    if (!run || !own.length) return "";
    if (own.every((x) => x.status)) return own.every((x) => x.status === "skip") ? "Skipped" : "Done";
    return title === site && run.on ? "Open now" : "Not done yet";
  };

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
          className="modal-panel-in relative m-auto w-full max-w-[880px] overflow-hidden rounded-[20px] bg-[var(--surface)] shadow-[var(--shadow-lg)] outline-none"
        >
          {adding ? (
            <AddToChrome why="profiles" onAdded={() => void start()} onNo={() => setAdding(false)} />
          ) : (
            <div className="grid md:grid-cols-[minmax(0,1fr)_360px]">
              <div className="p-8">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--success)]">
                  <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                  Details saved
                </p>
                <h2 id="sites-title" className="mt-3 text-[28px] leading-[1.15] font-semibold tracking-[-0.03em] text-balance text-[var(--ink)]">
                  {!run ? "Get your profiles ready for recruiters" : run.on ? `Go on in the ${site} tab` : "Your setup isn’t finished"}
                </h2>
                <p id="sites-why" className="mt-2 text-[15px] leading-[1.5] text-[var(--muted)]">
                  {!run
                    ? "They look at your profile before they reply. We fill it in from your resume, you check and save."
                    : run.on
                      ? "We fill it in there, you press the button with the green line. This page waits for you."
                      : "Its tab was closed. Go on now, what is already saved stays as it is."}
                </p>

                {ready ? (
                  <ol className="mt-5 border-b border-[var(--line)]">
                    {steps.map((s) => (
                      <li key={s.title} className={`flex items-center gap-4 border-t border-[var(--line)] ${mail ? "py-2.5" : "py-4"}`}>
                        <span
                          aria-hidden="true"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-2)] text-[16px] font-bold text-[var(--ink)]"
                        >
                          {s.tile}
                        </span>
                        <span className="min-w-0">
                          <b className="block text-[15px] font-semibold text-[var(--ink)]">{s.title}</b>
                          <span className="block text-[14px] text-[var(--muted)]">{s.text}</span>
                        </span>
                        {state(s.title) && (
                          <span
                            className={`ml-auto flex shrink-0 items-center gap-1.5 text-[13px] font-semibold ${
                              state(s.title) === "Done" ? "text-[var(--success)]" : state(s.title) === "Open now" ? "text-[var(--ink)]" : "text-[var(--muted)]"
                            }`}
                          >
                            {state(s.title) === "Done" && <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />}
                            {state(s.title) === "Open now" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                            {state(s.title)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div aria-busy="true" aria-label="Loading" className="mt-5 h-[155px] animate-pulse rounded-[12px] bg-[var(--surface-2)]" />
                )}

                {mail && roles.length > 0 && (
                  <p className="mt-4 text-[14px] leading-[1.5] text-[var(--muted)]">
                    Alerts for <b className="font-semibold text-[var(--ink)]">{roles.join(", ")}</b> in{" "}
                    <b className="font-semibold text-[var(--ink)]">{where}</b>.{" "}
                    <button type="button" onClick={onEdit} className="focus-ring rounded-[8px] font-semibold text-[var(--ink)] underline underline-offset-2">
                      Change
                    </button>
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <AsyncButton
                    type="button"
                    disabled={!ready}
                    onClick={run?.on ? () => ask("show", {}, 2000) : start}
                    className="focus-ring inline-flex h-[48px] min-w-[200px] items-center justify-center gap-2 rounded-[12px] bg-[var(--green)] px-6 text-[15px] font-bold text-white hover:bg-[var(--green-hover)] disabled:opacity-60"
                  >
                    {!run ? "Start with LinkedIn" : run.on ? `Open the ${site} tab` : "Go on with the setup"} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </AsyncButton>
                  <button
                    type="button"
                    onClick={onDone}
                    className="focus-ring btn-press inline-flex h-[48px] items-center rounded-[12px] px-4 text-[14px] font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                  >
                    {run ? "See my jobs" : "Skip for now"}
                  </button>
                </div>
                <p className="mt-4 flex items-center gap-2.5 pl-1 text-[13px] text-[var(--muted)]">
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[var(--success)] shadow-[0_0_0_4px_var(--success-soft)]" />
                  Your job search is running meanwhile
                </p>
              </div>

              {/* What changes on a profile, seen at a glance. Always the same made-up person, so it says "Example". */}
              <aside aria-label="Example of an updated LinkedIn profile" className="art-panel hidden flex-col justify-center px-7 py-16 md:flex">
                <div className="rounded-[16px] border border-white/15 bg-white/[0.07] px-5 pt-4 pb-2">
                  <p className="flex items-center justify-between gap-3 pb-3 text-[13px] font-semibold text-white">
                    LinkedIn profile <span className="font-normal text-white/65">Example</span>
                  </p>
                  {EXAMPLE.map((e) => (
                    <div key={e.label} className="border-t border-white/12 py-3">
                      <p className="text-[12px] text-white/65">{e.label}</p>
                      {e.before && <p className="mt-1 text-[13px] text-white/60 line-through">{e.before}</p>}
                      <p className="mt-1 text-[14px] leading-[1.45] font-semibold text-white">{e.now}</p>
                    </div>
                  ))}
                </div>
              </aside>

              <button
                type="button"
                onClick={onDone}
                aria-label="Close"
                className="focus-ring absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-[12px] bg-[var(--surface-2)] text-[var(--ink)] md:bg-white/10 md:text-white md:hover:bg-white/20"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}
