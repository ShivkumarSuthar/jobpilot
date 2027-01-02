"use client";

import { Loader2, LockKeyhole, Pointer, Puzzle, X, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrandLogoIcon } from "@/components/BrandMark";
import { ask, FROM } from "@/lib/extensionLink";
import { CHROME_STORE_URL } from "@/lib/site";
import { usePopup } from "@/lib/usePopup";

/* "Add ApplyAlter to Chrome" (user, 2027-01-01, picture dist/redesign/add-to-chrome-3-v2.png): what it does as a small picture, then one
   button. Never a popup over a popup: the setup's popup (SetupSites) shows `AddToChrome` in its own box, `askToAdd` opens it alone.
   The extension says by itself that it is there, right after it was added, and what was pressed goes on. */

export type AddReason = "profiles" | "alerts" | "jobs";

const WORDS: Record<AddReason, { text: string; then: string; press: string; url: string; who: string; name: string; field: string; filled: string; box: string; rows: [string, string][] }> = {
  profiles: {
    text: "It fills in your LinkedIn and Naukri profile right on the page.",
    then: "LinkedIn then opens by itself.",
    press: "You press Save",
    url: "LinkedIn profile",
    who: "AS",
    name: "Aarav Sharma",
    field: "Headline",
    filled: "Frontend Developer | React, Next.js, TypeScript",
    box: "Your profile",
    rows: [["Headline", "Press Save"], ["About", "Next"], ["Skills", "Next"]],
  },
  alerts: {
    text: "It sets up your job alerts right on each site's own page.",
    then: "The setup then opens by itself.",
    press: "You press Save",
    url: "Job alerts",
    who: "JA",
    name: "New job alert",
    field: "Role and city",
    filled: "Frontend Developer, Jaipur",
    box: "Your job alerts",
    rows: [["LinkedIn", "Press Save"], ["Naukri", "Next"], ["Indeed", "Next"]],
  },
  jobs: {
    text: "It opens beside each job, writes your resume for it and fills the form.",
    then: "Your first job then opens by itself.",
    press: "You press Submit",
    url: "Job application",
    who: "FL",
    name: "Frontend Developer at FinPay Labs",
    field: "Resume",
    filled: "Aarav Sharma, written for this job",
    box: "This job",
    rows: [["Resume", "Ready"], ["Recruiter", "Next"], ["Form", "Next"]],
  },
};

/** The inside of the popup; the box around it is the caller's. */
export function AddToChrome({ why, onAdded, onNo }: { why: AddReason; onAdded: () => void; onNo: () => void }) {
  const w = WORDS[why];
  const [waiting, setWaiting] = useState(false);
  const added = useRef(onAdded);
  useEffect(() => {
    added.current = onAdded;
  });

  useEffect(() => {
    let done = false;
    const hear = async (e: MessageEvent) => {
      if (done || e.source !== window || e.origin !== location.origin || e.data?.from !== FROM || !e.data.here) return;
      done = true;
      await ask("front", {}, 2000); // back here from the store's page
      added.current();
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, []);

  const facts: [LucideIcon, string, string][] = [
    [Pointer, w.press, "We only fill it in"],
    [LockKeyhole, "You stay logged in", "No new account"],
    [Zap, "Goes on by itself", "As soon as it is added"],
  ];

  return (
    <div>
      <div className="art-panel relative overflow-hidden px-6 pt-9">
        <Picture w={w} />
        <button
          type="button"
          onClick={onNo}
          aria-label="Close"
          className="focus-ring absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-[12px] bg-white/10 text-white hover:bg-white/20"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="px-9 pt-7 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
          <div className="min-w-[300px] flex-1" aria-live="polite">
            <h2 id="add-title" className="text-[28px] leading-[1.15] font-semibold tracking-[-0.03em] text-[var(--ink)]">
              {waiting ? "Add it in the other tab" : "Add ApplyAlter to Chrome"}
            </h2>
            <p id="add-why" className="mt-1.5 text-[15px] leading-[1.5] text-[var(--muted)]">
              {waiting ? `Press Add to Chrome there. ${w.then}` : w.text}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onNo}
              className="focus-ring btn-press inline-flex h-[52px] items-center rounded-[12px] px-4 text-[14px] font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
            >
              {waiting ? "Cancel" : "Not now"}
            </button>
            {/* window.open inside the click, or the browser blocks it. While we wait it opens the store's page once more. */}
            <button
              type="button"
              onClick={() => {
                window.open(CHROME_STORE_URL, "_blank", "noopener");
                setWaiting(true);
              }}
              className={`focus-ring inline-flex h-[52px] items-center justify-center gap-2.5 rounded-[12px] px-6 text-[15px] font-bold ${
                waiting ? "border border-[var(--line)] text-[var(--ink)]" : "bg-[var(--green)] text-white hover:bg-[var(--green-hover)]"
              }`}
            >
              {waiting ? (
                <>
                  <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> Open the store again
                </>
              ) : (
                <>
                  <Puzzle className="h-[18px] w-[18px]" aria-hidden="true" /> Add to Chrome
                </>
              )}
            </button>
          </div>
        </div>

        <ul className="mt-6 grid gap-x-6 gap-y-4 border-t border-[var(--line)] pt-5 sm:grid-cols-3">
          {facts.map(([Icon, title, text]) => (
            <li key={title} className="flex gap-2.5">
              <Icon className="mt-px h-[18px] w-[18px] shrink-0 text-[var(--success)]" aria-hidden="true" />
              <span>
                <b className="block text-[14px] font-semibold text-[var(--ink)]">{title}</b>
                <span className="block text-[13px] text-[var(--muted)]">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const Logo = ({ size }: { size: number }) => (
  <span className="flex shrink-0 items-center justify-center rounded-[8px] bg-[var(--deep)]" style={{ width: size + 10, height: size + 10 }}>
    <BrandLogoIcon size={size} variant="dark" />
  </span>
);

/* A browser window that runs out of the picture at the bottom: the page being filled in, our box beside it. A made-up person. */
function Picture({ w }: { w: (typeof WORDS)[AddReason] }) {
  return (
    <div aria-hidden="true" className="relative mx-auto h-[226px] w-full max-w-[600px] text-[var(--ink)] select-none">
      <div className="absolute inset-0 overflow-hidden rounded-t-[16px] bg-[var(--surface)] shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
        <div className="flex h-[34px] items-center gap-1.5 bg-[var(--surface-2)] px-3">
          {[0, 1, 2].map((n) => (
            <i key={n} className="h-2 w-2 rounded-full bg-[var(--border-strong)]" />
          ))}
          <span className="ml-2.5 flex-1 rounded-full bg-[var(--surface)] px-3 py-0.5 text-[11px] text-[var(--muted)]">{w.url}</span>
          <Logo size={14} />
        </div>
        <div className="h-[38px] bg-[var(--off)]" />
        <div className="w-[calc(100%-214px)] px-5">
          <span className="-mt-[26px] flex h-[52px] w-[52px] items-center justify-center rounded-full border-[3px] border-[var(--surface)] bg-[var(--surface-2)] text-[15px] font-bold">
            {w.who}
          </span>
          <b className="mt-1.5 block truncate text-[14px]">{w.name}</b>
          <div className="mt-2 rounded-[8px] border-2 border-[var(--green)] px-2.5 py-2">
            <span className="block text-[11px] text-[var(--muted)]">{w.field}</span>
            <span className="block truncate text-[12px] font-semibold">{w.filled}</span>
          </div>
          <i className="mt-2.5 block h-[7px] w-[92%] rounded-full bg-[var(--surface-2)]" />
          <i className="mt-2 block h-[7px] w-[70%] rounded-full bg-[var(--surface-2)]" />
        </div>
      </div>
      <div className="absolute top-[52px] right-[-18px] w-[204px] rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-3.5 shadow-[0_16px_44px_rgba(0,0,0,0.35)]">
        <p className="flex items-center gap-2 text-[13px] font-bold">
          <Logo size={13} /> {w.box}
        </p>
        {w.rows.map(([title, state], i) => (
          <p
            key={title}
            className={`flex items-center justify-between gap-2 px-2.5 py-2 text-[12px] ${
              i === 0 ? "mt-2.5 rounded-[8px] bg-[var(--success-soft)] font-bold" : i > 1 ? "border-t border-[var(--line)]" : ""
            }`}
          >
            {title} <span className={i === 0 ? "text-[var(--success)]" : "text-[var(--muted)]"}>{state}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

function Alone({ why, onEnd }: { why: AddReason; onEnd: (added: boolean) => void }) {
  const { box, onKeyDown } = usePopup(() => onEnd(false));
  return (
    <div className="modal-backdrop-in fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[4px]">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-title"
        aria-describedby="add-why"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="modal-panel-in relative m-auto w-full max-w-[880px] overflow-hidden rounded-[20px] bg-[var(--surface)] shadow-[var(--shadow-lg)] outline-none"
      >
        <AddToChrome why={why} onAdded={() => onEnd(true)} onNo={() => onEnd(false)} />
      </div>
    </div>
  );
}

/** Opens it alone, from anywhere ("Start" on a job list). True = the extension is there now. */
export function askToAdd(why: AddReason): Promise<boolean> {
  return new Promise((resolve) => {
    const place = document.body.appendChild(document.createElement("div"));
    const before = document.activeElement as HTMLElement | null;
    const root = createRoot(place);
    let over = false;
    root.render(
      <Alone
        why={why}
        onEnd={(added) => {
          if (over) return;
          over = true;
          root.unmount();
          place.remove();
          before?.focus?.();
          resolve(added);
        }}
      />,
    );
  });
}
