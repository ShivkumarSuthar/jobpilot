"use client";

import { sparks } from "@/lib/sparks";
import { Check, Flag, Gift } from "lucide-react";
import { useState } from "react";
import { api, COINS_EVENT } from "@/lib/api";

/* "Report this problem" under an error that was on our side. The admin gets it at once with who/where (backend
   report_problem); if the server really recorded the problem for this user, they get bonus coins (once a day).
   No imports from ./ui, which uses this component. */
export function ReportProblem({ message, compact = false }: { message: string; compact?: boolean }) {
  const [state, setState] = useState<"idle" | "writing" | "sending" | "done">("idle");
  const [note, setNote] = useState("");
  const [coins, setCoins] = useState(0);

  async function send() {
    setState("sending");
    try {
      const page = typeof window === "undefined" ? "" : window.location.pathname + window.location.search;
      const r = await api.reportProblem(message, page, note);
      setCoins(r.coins);
      if (r.coins > 0) window.dispatchEvent(new Event(COINS_EVENT));
    } catch {
      /* the report itself failed (server down): still thank them; the error was recorded if the server saw it */
    }
    setState("done");
  }

  const btn =
    "focus-ring inline-flex items-center gap-1.5 rounded-[8px] border border-border px-2.5 py-1 text-xs font-medium transition hover:bg-surface-2 disabled:opacity-60";

  if (state === "done")
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-foreground">
        {coins > 0 ? <Gift className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
        {coins > 0
          ? `Thanks! We've added ${sparks(coins)} as a bonus to your account, and our team is fixing it.`
          : "Thanks! Our team has your report and is looking into it."}
      </p>
    );

  if (state === "writing" || state === "sending")
    return (
      <div className="mt-2 space-y-2 text-left">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 1000))}
          rows={2}
          autoFocus
          placeholder="What were you doing? (optional)"
          className="focus-ring w-full rounded-[8px] border border-border bg-background px-2.5 py-1.5 text-xs"
        />
        <div className="flex gap-2">
          <button type="button" className={btn} onClick={send} disabled={state === "sending"}>
            <Flag className="h-3.5 w-3.5" /> {state === "sending" ? "Sending…" : "Send report"}
          </button>
          <button type="button" className={btn} onClick={() => setState("idle")} disabled={state === "sending"}>
            Cancel
          </button>
        </div>
      </div>
    );

  return (
    <div className={`mt-2 flex flex-wrap items-center gap-2 ${compact ? "" : "justify-center"}`}>
      <button type="button" className={btn} onClick={() => setState("writing")}>
        <Flag className="h-3.5 w-3.5" /> Report this problem
      </button>
      <span className="flex items-center gap-1 text-xs text-muted">
        <Gift className="h-3.5 w-3.5" /> Get bonus sparks for a confirmed problem
      </span>
    </div>
  );
}
