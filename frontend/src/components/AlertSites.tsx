"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useSetupSites } from "@/lib/startJobs";
import type { AlertSettings, AlertSite } from "@/lib/types";
import { swalConfirm, useToast } from "./Toast";
import { AsyncButton } from "./AsyncButton";
import { buttonClass } from "./ui";

/* How each site's job alerts do: what came, what is wrong, and the way to stop it. They are set up by the extension
   (useSetupSites), so its buttons are there on computers only. Not shown when this site takes in no alert emails. */
const SITES: { id: AlertSite; name: string }[] = [
  { id: "linkedin", name: "LinkedIn" },
  { id: "naukri", name: "Naukri" },
  { id: "indeed", name: "Indeed" },
];
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function AlertSites() {
  const setup = useSetupSites();
  const toast = useToast();
  const [a, setA] = useState<AlertSettings | null>(null);
  useEffect(() => {
    const load = () => api.alertSettings().then(setA, () => {});
    load();
    const back = () => document.visibilityState === "visible" && load(); // back from the setup's tab
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);
  if (!a?.address) return null;

  const mail = a.gmail.state;
  const connected = mail === "on" || mail === "working";
  const says = (id: AlertSite) => {
    const s = a.sites[id];
    if (s.wrong) return `${s.wrong.out} of its last ${s.wrong.of} jobs were for other roles or cities`;
    if (s.quiet) return "Nothing for 7 days";
    if (s.last) return `${s.week} ${s.week === 1 ? "job" : "jobs"} this week`;
    return s.state === "on" ? (connected ? "On, no email yet" : "On, connect Gmail to get its jobs") : "Alerts are not on";
  };
  const gmail = {
    working: a.gmail.last ? `Last email: ${when(a.gmail.last)}` : "Connected",
    on: "Waiting for the first alert email",
    off: "Stopped",
  }[mail as "working" | "on" | "off"] ?? "Sends only job-alert emails to your list";
  const action = (label: string, only: AlertSite | "gmail") => (
    <AsyncButton type="button" onClick={() => setup({ only })} className={buttonClass("secondary", "sm", "max-lg:hidden")}>
      {label}
    </AsyncButton>
  );
  const row = (key: string, name: string, text: string, end: React.ReactNode) => (
    <li key={key} className="flex min-h-[60px] items-center gap-4 py-2.5">
      <div className="min-w-0 flex-1">
        <b className="block text-[14px] font-semibold">{name}</b>
        <span className="block text-[13px] text-muted">{text}</span>
      </div>
      {end}
    </li>
  );
  const fine = (
    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-success">
      <Check className="h-4 w-4" aria-hidden="true" /> Working
    </span>
  );

  async function stop() {
    const yes = await swalConfirm({
      title: "Stop these emails?",
      text: "We throw away what still comes. To end it in Gmail too: Settings, Filters, delete the one that forwards to ApplyAlter.",
      confirmText: "Stop",
      cancelText: "Keep",
      danger: true,
    });
    if (!yes) return;
    try {
      const r = await api.noteAlertSetup("gmail", "off");
      setA((old) => old && { ...old, ...r });
      toast("Stopped");
    } catch (e) {
      toast(e instanceof Error ? e.message : "It didn't stop. Try again.", "error");
    }
  }

  return (
    <div className="mb-6 border-b border-border pb-5">
      <p className="text-[13px] text-muted">
        These sites email you new jobs. The ones for your roles and cities come to your list by themselves; the rest is left out. It is
        what they email, not every job they have.
      </p>
      <ul className="mt-3 divide-y divide-border">
        {SITES.map(({ id, name }) => {
          const s = a.sites[id];
          const bad = s.wrong || s.quiet;
          return row(id, name, says(id), !bad && s.last && connected ? fine : action(bad ? "Fix it" : s.state === "on" ? "Check" : "Turn on", id));
        })}
        {row("gmail", "Gmail", gmail, connected ? null : action("Connect", "gmail"))}
      </ul>
      <div className="mt-3 flex items-center justify-between gap-4 text-[13px] text-muted">
        <span className="lg:hidden">Set this up on a computer, in Chrome.</span>
        {connected && (
          <AsyncButton type="button" onClick={stop} className="focus-ring ml-auto rounded font-semibold text-danger hover:underline">
            Stop these emails
          </AsyncButton>
        )}
      </div>
    </div>
  );
}
