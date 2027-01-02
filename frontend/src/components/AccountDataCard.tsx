"use client";

import { Accordion } from "./Accordion";
import { Download, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { inputCls } from "./AuthForm";
import { Button, buttonClass, ErrorBox } from "./ui";

/* "Your data": download everything stored about me, or delete the account for good. */
export function AccountDataCard() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(password);
      window.location.href = "/signup?deleted=1";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the account");
      setBusy(false);
    }
  }

  return (
    <Accordion id="data" icon={<ShieldCheck />} title="Your data" desc="Download a copy or delete your account">
      <div className="-my-2 divide-y divide-border">
        <div className="flex items-center gap-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Download your data</p>
            <p className="mt-0.5 text-[13px] text-muted">
              Everything we store, as one file.{" "}
              <Link href="/privacy" className="underline hover:text-foreground">
                Privacy Policy
              </Link>
            </p>
          </div>
          {/* A plain link: the browser downloads the JSON file with the session cookie. */}
          <a href="/api/account/export" download className={buttonClass("secondary", "sm", "shrink-0")}>
            <Download className="h-3.5 w-3.5" /> Download
          </a>
        </div>
        {!open && (
          <div className="flex items-center gap-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-danger">Delete account</p>
              <p className="mt-0.5 text-[13px] text-muted">Permanently removes your account and data.</p>
            </div>
            <Button variant="danger" size="sm" className="shrink-0" onClick={() => setOpen(true)}>
              Delete
            </Button>
          </div>
        )}
      </div>

      {open && (
        <div className="mt-4 space-y-3 rounded-[12px] border border-danger/30 bg-danger-soft/40 p-4">
          <p className="text-sm font-semibold text-danger">Delete your account permanently</p>
          <p className="text-sm text-muted">
            This deletes your profile, resume, saved jobs, generated resumes and letters and usage history.
            It can&apos;t be undone. Download your data first if you want a copy. (Copies in server backups are
            removed as backups expire, within 14 days.)
          </p>
          <input
            type="password"
            autoComplete="current-password"
            placeholder="Your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputCls}
            aria-label="Your password"
          />
          <input
            placeholder='Type "DELETE" to confirm'
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={inputCls}
            aria-label="Type DELETE to confirm"
          />
          <ErrorBox message={error} />
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" loading={busy} disabled={!password || confirm !== "DELETE"} onClick={remove}>
              <Trash2 className="h-4 w-4" /> Delete permanently
            </Button>
            <Button variant="ghost" onClick={() => (setOpen(false), setPassword(""), setConfirm(""), setError(null))}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Accordion>
  );
}
