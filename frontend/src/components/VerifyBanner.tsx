"use client";

import { MailWarning } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { statsFresh } from "@/lib/statsCache";
import type { Stats } from "@/lib/types";
import { useAdminMode } from "./Nav";
import { useToast } from "./Toast";
import { Button } from "./ui";

/** Shown until the user confirms their email, when it matters: the daily search (and its emails) waits for it.
 *  Skipped on /dashboard because the dashboard keeps a single priority nudge slot above the fold. */
export function VerifyBanner() {
  const adminMode = useAdminMode();
  const pathname = usePathname();
  const onDashboard = pathname === "/dashboard";
  const [stats, setStats] = useState<Stats | null>(null);
  const [sending, setSending] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (adminMode || onDashboard) return;
    statsFresh().then(setStats).catch(() => {});
  }, [adminMode, onDashboard]);

  if (adminMode || onDashboard || !stats || stats.email_verified || !(stats.verification_required || stats.daily_search?.needs_email)) return null;

  async function resend() {
    setSending(true);
    try {
      toast((await api.resendVerification()).message);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not send the email", "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm">
      <span className="flex items-center gap-2.5 text-[var(--ink)]">
        <MailWarning className="h-4 w-4 shrink-0 text-[var(--gdark)]" />
        <span>
          <b>Confirm your email</b> to turn on the daily job search and match emails. We sent you a link.
        </span>
      </span>
      <Button size="sm" variant="secondary" onClick={resend} loading={sending}>
        Resend link
      </Button>
    </div>
  );
}
