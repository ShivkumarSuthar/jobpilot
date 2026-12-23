"use client";

import { Mail } from "lucide-react";
import { useState } from "react";
import { primeUserCache, useUser } from "@/components/Nav";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

/* Permission for reminder and tip emails (backend agent/auto_emails.py). The words come from the admin and are kept
   with each answer, so they are always shown exactly as the server sent them. */

function useTipsAnswer() {
  const me = useUser();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  async function answer(yes: boolean, source: "prompt" | "settings") {
    if (!me) return;
    setSaving(true);
    try {
      await api.emailConsent(yes, source);
      primeUserCache({ ...me, tips_emails: yes }, true);
      toast(yes ? "Saved. You can stop these emails any time." : "Saved. We won't send these emails.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    } finally {
      setSaving(false);
    }
  }
  return { me, saving, answer };
}

/** Asked once, on the dashboard, to anyone the sign-up form didn't ask (Google, LinkedIn, GitHub, the extension). */
export function TipsPrompt() {
  const { me, saving, answer } = useTipsAnswer();
  if (!me || me.role === "admin" || me.tips_emails !== null) return null;
  return (
    <section className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
      <div className="min-w-0 flex-1 basis-[280px]">
        <h2 className="m-0 flex items-center gap-2 text-[16px] font-semibold text-[var(--ink)]">
          <Mail className="h-4 w-4 text-[var(--green)]" aria-hidden="true" /> May we email you?
        </h2>
        <p className="mt-1 text-[14px] text-[var(--grey)]">{me.tips_text}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={saving} onClick={() => void answer(false, "prompt")}>
          No thanks
        </Button>
        <Button variant="primary" loading={saving} onClick={() => void answer(true, "prompt")}>
          Yes, email me
        </Button>
      </div>
    </section>
  );
}

export function TipsSetting() {
  const { me, saving, answer } = useTipsAnswer();
  if (!me || me.role === "admin") return null;
  const on = !!me.tips_emails;
  return (
    <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-3.5">
      <div>
        <b className="block text-[15px] font-semibold text-[var(--ink)]">Reminders and tips by email</b>
        <div className="text-[13px] text-[var(--grey)]">{me.tips_text}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Reminders and tips by email"
        disabled={saving}
        onClick={() => void answer(!on, "settings")}
        className={`focus-ring relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          on ? "bg-[var(--green)]" : "bg-[var(--border-strong)] dark:bg-[var(--border)]"
        }`}
      >
        <span className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[21px]" : "left-[3px]"}`} />
      </button>
    </div>
  );
}
