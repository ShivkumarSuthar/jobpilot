"use client";

import { Copy, ShieldCheck } from "lucide-react";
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
      const updated = await api.mfaEnable(code);
      onSaved(updated);
      setSetup(null);
      setCode("");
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
      desc={user.mfa_enabled ? "Enabled with an authenticator app" : "Recommended for admin accounts"}
    >
      {user.mfa_enabled ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Your account requires a 6-digit code from your authenticator app when signing in with email and password.
          </p>
          {!disabling ? (
            <Button variant="secondary" size="sm" onClick={() => (setDisabling(true), setError(null))}>
              Turn off 2FA
            </Button>
          ) : (
            <div className="space-y-3 rounded-xl border border-border bg-surface-2/40 p-4">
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
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-2/60 px-3 py-2">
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
