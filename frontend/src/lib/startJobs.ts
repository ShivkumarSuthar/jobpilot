"use client";

import { useCallback } from "react";
import type { AddReason } from "@/components/AddToChrome";
import { useUser } from "@/components/Nav";
import { loadSwal, SWAL_BTN_PRIMARY, SWAL_BTN_SECONDARY, useToast } from "@/components/Toast";
import { openVerifyModal } from "@/lib/api";
import { ask, extensionHere, type Due } from "@/lib/extensionLink";

/* "Start" on a list of jobs (user, 2026-12-30, picture dist/redesign/flow-1): our extension opens the first job in a new tab with its
   box beside it and goes on from job to job. Not there yet = "Add ApplyAlter to Chrome" first, and Start goes on by itself once it is.
   Then, once a week, the advice to update the profile. We talk to the extension with window messages (extension/site.js puts itself on
   our pages); phones can't have it, so Start buttons are shown from `lg` up only. */

const LOOK = { buttonsStyling: false, heightAuto: false, reverseButtons: true, showCancelButton: true } as const;
const classes = (popup = "") => ({ popup: `applyalter-swal-popup ${popup}`, confirmButton: SWAL_BTN_PRIMARY, cancelButton: SWAL_BTN_SECONDARY });

/** True once the extension is there; it says so itself, right after it was added. */
const addExtension = async (why: AddReason) => (await import("@/components/AddToChrome")).askToAdd(why);

/** The same words as the extension's own popup (extension/profile.js askProfile). Null = closed: nothing is started. */
async function askProfile(what: Due): Promise<"update" | "skip" | null> {
  const Swal = await loadSwal();
  const line = (site: string, parts: string) => `<div><span>${site}</span><b>${parts}</b></div>`;
  const r = await Swal.fire({
    ...LOOK,
    titleText: "Before you apply, update your profile",
    html: `Recruiters look at it. We fill it in from your resume, you press Save.<div class="start-two">${what.linkedin ? line("LinkedIn", "Headline, About, skills") : ""}${what.naukri ? line("Naukri", "Key skills, notice period") : ""}</div>`,
    confirmButtonText: "Update first",
    cancelButtonText: "Skip, start applying",
    customClass: classes("start-pop"),
  });
  return r.isConfirmed ? "update" : r.dismiss === Swal.DismissReason.cancel ? "skip" : null;
}

type Pick = number[] | (() => Promise<number[]>);

/** `start(ids)`: from the first of them on that still takes applications. `onNone` = none of them did: the list is an old one. */
export function useStartJobs(onNone?: () => void) {
  const me = useUser();
  const toast = useToast();
  return useCallback(
    async (pick: Pick) => {
      const go = async () => {
        try {
          if (!(await extensionHere()) && !(await addExtension("jobs"))) return;
          const [jobs, due] = await Promise.all([typeof pick === "function" ? pick() : pick, ask("due")]);
          const what = due?.what ?? null; // no answer never holds the jobs back
          const answer = what && (await askProfile(what));
          if (what && !answer) return;
          const r = jobs.length ? await ask("start", { jobs: jobs.slice(0, 100), what, answer }, 60_000) : { ok: false, none: true };
          if (r?.ok) return;
          toast(r?.none ? "These jobs are closed or already done. Find new jobs first" : "The job didn't open. Please try again", "error");
          if (r?.none) onNone?.();
        } catch (e) {
          toast(e instanceof Error ? e.message : "The job didn't open. Please try again", "error");
        }
      };
      // The box asks for the same check, so it is done here, before a job opens.
      if (me?.next_step && me.role !== "admin") return openVerifyModal({ step: me.next_step, actionLabel: "first job application", autoRuns: true, onVerified: go });
      await go();
    },
    [me, toast, onNone],
  );
}

/** The guided setup of LinkedIn, Naukri, Indeed and Gmail (extension/alerts.js): each site's profile, then its job alerts.
    `only` = one site's alerts again; `profiles` = both profiles, also when they were done this week (the button says so).
    "open" = it opened in a new tab and comes back to this one when it is done; "none" = nothing was left to do. */
export function useSetupSites() {
  const toast = useToast();
  return useCallback(
    async (only?: "linkedin" | "naukri" | "indeed" | "gmail", profiles = false): Promise<"open" | "none" | false> => {
      if (!(await extensionHere()) && !(await addExtension(only ? "alerts" : "profiles"))) return false;
      const r = await ask("setup", { what: { only, profiles } }, 30_000);
      if (r?.none) toast("Everything is set up already");
      else if (!r?.ok) toast("It didn't open. Update the ApplyAlter extension and try again", "error");
      return r?.ok ? "open" : r?.none ? "none" : false;
    },
    [toast],
  );
}

/** The list from this job on, then the ones before it: "Start" on a row begins there and still goes through all. */
export const fromJob = (ids: number[], id: number) => {
  const at = Math.max(0, ids.indexOf(id));
  return [...ids.slice(at), ...ids.slice(0, at)];
};
