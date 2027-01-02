"use client";

import { Copy, Download, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import type { User } from "@/lib/types";
import { Accordion } from "./Accordion";
import { inputCls } from "./AuthForm";
import { useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

export function MfaCard({ user, onSaved }: { user: User; onSaved: (u: User) => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauth_url: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [disabling, setDisabling] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null); // recovery codes, shown once
  const [renewing, setRenewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function startSetup() {
    setBusy(true);
    setError(null);
    try {
      setSetup(await api.mfaSetup());
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start 2FA setup");
    } finally {
      setBusy(false);
    }
  }

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const { recovery_codes, ...updated } = await api.mfaEnable(code);
      onSaved(updated);
      setSetup(null);
      setCode("");
      setCodes(recovery_codes);
      toast("Two-factor authentication enabled");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid code");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.mfaDisable(password, code);
      onSaved(updated);
      setDisabling(false);
      setPassword("");
      setCode("");
      toast("Two-factor authentication turned off");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not turn off 2FA");
    } finally {
      setBusy(false);
    }
  }

  async function renewCodes() {
    setBusy(true);
    setError(null);
    try {
      const { recovery_codes, ...updated } = await api.mfaRecoveryCodes(code);
      onSaved(updated);
      setCodes(recovery_codes);
      setRenewing(false);
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid code");
    } finally {
      setBusy(false);
    }
  }

  function copyCodes() {
    if (!codes) return;
    navigator.clipboard.writeText(codes.join("\n")).then(
      () => toast("Recovery codes copied"),
      () => toast("Couldn't copy the codes", "error"),
    );
  }

  function downloadCodes() {
    if (!codes) return;
    const text = `ApplyAlter recovery codes for ${user.email}\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "applyalter-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  function copySecret() {
    if (!setup) return;
    navigator.clipboard.writeText(setup.secret).then(
      () => toast("Setup key copied"),
      () => toast("Couldn't copy key", "error"),
    );
  }

  return (
    <Accordion
      id="mfa"
      icon={<ShieldCheck />}
      title="Two-factor authentication (2FA)"
      desc={
        user.mfa_enabled
          ? "Enabled with an authenticator app"
          : user.admin_mfa_required
            ? "Required: turn this on to open the admin panel"
            : "Required for admin accounts"
      }
      defaultOpen={!!user.admin_mfa_required || !!codes}
    >
      {codes ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold">Save your recovery codes now</p>
          <p className="text-sm text-muted">
            If you lose your phone, each of these codes lets you sign in once. They are shown only this time. Keep
            them in a password manager or print them.
          </p>
          <ul className="grid grid-cols-2 gap-1.5 rounded-[12px] border border-border bg-surface-2/60 p-3 font-mono text-sm">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={copyCodes}>
              <Copy className="h-3.5 w-3.5" /> Copy
            </Button>
            <Button variant="secondary" size="sm" onClick={downloadCodes}>
              <Download className="h-3.5 w-3.5" /> Download
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCodes(null)}>
              I saved them
            </Button>
          </div>
        </div>
      ) : user.mfa_enabled ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Signing in asks for a 6-digit code from your authenticator app, with a password or with Google.
          </p>
          {user.role !== "admin" && (
            <p className="text-sm text-muted">2-step login is now only for admin accounts. You can turn it off below.</p>
          )}
          <p className={`text-sm ${(user.recovery_codes_left ?? 0) <= 3 ? "font-semibold text-danger" : "text-muted"}`}>
            Recovery codes left: {user.recovery_codes_left ?? 0} of 10
            {(user.recovery_codes_left ?? 0) <= 3 && user.role === "admin" && ". Make new ones so you don't get locked out."}
          </p>
          {renewing ? (
            <div className="space-y-3 rounded-[12px] border border-border bg-surface-2/40 p-4">
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="6-digit authenticator code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={`${inputCls} font-mono tracking-widest`}
                aria-label="6-digit authenticator code"
              />
              <ErrorBox message={error} />
              <div className="flex gap-2">
                <Button variant="primary" size="sm" loading={busy} disabled={code.trim().length < 6} onClick={renewCodes}>
                  Make new codes
                </Button>
                <Button variant="ghost" size="sm" onClick={() => (setRenewing(false), setCode(""), setError(null))}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : !disabling ? (
            <div className="flex flex-wrap gap-2">
              {user.role === "admin" && (
                <Button variant="secondary" size="sm" onClick={() => (setRenewing(true), setCode(""), setError(null))}>
                  New recovery codes
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => (setDisabling(true), setCode(""), setError(null))}>
                Turn off 2FA
              </Button>
            </div>
          ) : (
            <div className="space-y-3 rounded-[12px] border border-border bg-surface-2/40 p-4">
              <input
                type="password"
                autoComplete="current-password"
                placeholder="Current password (if set)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
                aria-label="Current password"
              />
              <input
                autoComplete="one-time-code"
                autoCapitalize="off"
                maxLength={12}
                placeholder="Authenticator code or recovery code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={`${inputCls} font-mono tracking-widest`}
                aria-label="Authenticator code or recovery code"
              />
              {user.role === "admin" && (
                <p className="text-xs text-muted">Admins on the live site need 2FA: the admin panel closes until you set it up again.</p>
              )}
              <ErrorBox message={error} />
              <div className="flex gap-2">
                <Button variant="danger" size="sm" loading={busy} disabled={code.trim().length < 6} onClick={disable}>
                  Confirm turn off
                </Button>
                <Button variant="ghost" size="sm" onClick={() => (setDisabling(false), setError(null))}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : setup ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Add this key in Google Authenticator, 1Password, or Authy (Time-based / TOTP), then enter the 6-digit code
            below to verify.
          </p>
          <div className="flex items-center justify-between gap-2 rounded-[12px] border border-border bg-surface-2/60 px-3 py-2">
            <code className="truncate font-mono text-xs font-semibold">{setup.secret}</code>
            <Button variant="ghost" size="sm" onClick={copySecret}>
              <Copy className="h-3.5 w-3.5" /> Copy
            </Button>
          </div>
          <a href={setup.otpauth_url} className="inline-block text-xs font-medium underline">
            Open in authenticator app
          </a>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            placeholder="Enter 6-digit code to activate"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${inputCls} font-mono tracking-widest`}
            aria-label="Enter 6-digit code to activate"
          />
          <ErrorBox message={error} />
          <div className="flex gap-2">
            <Button variant="primary" size="sm" loading={busy} disabled={code.trim().length < 6} onClick={enable}>
              Verify &amp; enable 2FA
            </Button>
            <Button variant="ghost" size="sm" onClick={() => (setSetup(null), setError(null))}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Protect your account with an authenticator app (Google Authenticator, Authy, 1Password).
          </p>
          <ErrorBox message={error} />
          <Button variant="secondary" size="sm" loading={busy} onClick={startSetup}>
            Set up authenticator 2FA
          </Button>
        </div>
      )}
    </Accordion>
  );
}
