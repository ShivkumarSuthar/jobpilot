"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { Smartphone } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { EXTENSION_ONLY } from "@/lib/siteMode";
import type { User } from "@/lib/types";
import { Accordion } from "./Accordion";
import { FormError, badCls, badField } from "./FormError";
import { Button } from "./ui";

const INPUT =
  "min-h-[44px] w-full rounded-[12px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3.5 text-[15px] text-foreground outline-none focus:border-[var(--border-strong)] focus-ring";

/* Mobile number check: number -> 6-digit SMS code -> verified (backend agent/sms_otp.py). Used before the app
   opens (AccessGate) and in Account to add or change the number. */
export function PhoneVerifyForm({
  onVerified,
  channel = "sms",
}: {
  onVerified: (u: User) => void | Promise<void>;
  channel?: "sms" | "whatsapp";
}) {
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sentChannel, setSentChannel] = useState<"sms" | "whatsapp">(channel);
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSentChannel(channel);
  }, [channel]);

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.phoneSend(phone);
      setSentTo(r.phone);
      if (r.channel) setSentChannel(r.channel);
      setWait(r.resend_in);
      setCode("");
      window.setTimeout(() => codeRef.current?.focus(), 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the code");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onVerified(await api.phoneVerify(code));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check the code");
    } finally {
      setBusy(false);
    }
  }

  if (!sentTo) {
    return (
      <form onSubmit={send} className="text-left">
        <label htmlFor="phone" className="text-[13px] font-semibold text-foreground">
          Mobile number
        </label>
        <div className="mt-1.5 flex gap-2">
          <span className="flex min-h-[44px] items-center rounded-[12px] border-[1.5px] border-[var(--line)] bg-surface-2 px-3 text-[15px] font-semibold text-foreground">
            +91
          </span>
          <input
            id="phone"
            className={`${INPUT}${badCls(badField(error) === "phone")}`}
            aria-invalid={badField(error) === "phone" || undefined}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="98765 43210"
            maxLength={14}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              if (error) setError(null);
            }}
            required
          />
        </div>
        <FormError message={error} className="mt-2" />
        <Button type="submit" variant="primary" className="mt-4 w-full" loading={busy}>
          Send code
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="text-left">
      <p className="text-sm text-muted">
        We sent a 6-digit code {sentChannel === "whatsapp" ? "on WhatsApp " : ""}to{" "}
        <b className="text-foreground">{sentTo}</b>.{" "}
        <button
          type="button"
          className="font-semibold text-accent underline underline-offset-2"
          onClick={() => {
            setSentTo(null);
            setError(null);
          }}
        >
          Change number
        </button>
      </p>
      <label htmlFor="otp" className="mt-4 block text-[13px] font-semibold text-foreground">
        Code
      </label>
      <input
        id="otp"
        ref={codeRef}
        className={`${INPUT} mt-1.5 text-center font-mono text-[22px] tracking-[0.5em]${badCls(badField(error) === "code")}`}
        aria-invalid={badField(error) === "code" || undefined}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        placeholder="••••••"
        value={code}
        onChange={(e) => {
          setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
          if (error) setError(null);
        }}
        required
      />
      <FormError message={error} className="mt-2" />
      <Button type="submit" variant="primary" className="mt-4 w-full" loading={busy} disabled={code.length !== 6}>
        Verify
      </Button>
      <p className="mt-3 text-center text-sm text-muted">
        {wait > 0 ? (
          <>Didn&apos;t get it? Send again in 0:{String(wait).padStart(2, "0")}</>
        ) : (
          <AsyncButton type="button" className="font-semibold text-accent underline underline-offset-2" onClick={() => send()}>
            Send the code again
          </AsyncButton>
        )}
      </p>
    </form>
  );
}

/** "21 Dec 2026" from the backend's ISO deadline. */
export function deadlineLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/* Account -> Mobile number: shows the verified number, adds one, or changes it (a new code to the new number). */
export function PhoneCard({ user, onSaved }: { user: User; onSaved: (u: User) => void }) {
  const [changing, setChanging] = useState(false);
  const by = deadlineLabel(user.phone_prompt?.deadline);
  return (
    <Accordion
      id="phone"
      icon={<Smartphone />}
      title="Mobile number"
      desc={user.phone_verified ? `Verified · ${user.phone}` : by ? `Not verified yet: please verify by ${by}` : "Not verified yet"}
      defaultOpen={!user.phone_verified}
    >
      {user.phone_verified && !changing ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            <b className="text-foreground">{user.phone}</b> is verified. It is used only to secure your account and is
            never shared.
          </p>
          <Button size="sm" onClick={() => setChanging(true)}>
            Change number
          </Button>
        </div>
      ) : (
        <div className="max-w-sm">
          <PhoneVerifyForm
            channel={user.phone_otp_channel}
            onVerified={(u) => {
              setChanging(false);
              onSaved(u);
            }}
          />
        </div>
      )}
    </Accordion>
  );
}

/* Profile completion: a bar and what's left (backend account.completion). 100% needs a confirmed email and a
   verified mobile number. Hidden once complete. */
export function ProfileCompletion({ user }: { user: User | null }) {
  const p = user?.profile;
  if (!p || p.percent >= 100) return null;
  const left = p.items.filter((i) => !i.done);
  const webDisabled = EXTENSION_ONLY && user.role !== "admin" && !user.act_as_user;
  const fallbackRoute = webDisabled ? "/chrome-extension" : "/settings";
  const href: Record<string, string> = {
    phone: "/account#phone",
    email: "/account",
    resume: webDisabled ? "/chrome-extension" : "/score",
    target_role: fallbackRoute,
    apply_profile: fallbackRoute,
  };
  return (
    <div className="rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <b className="text-[15px] font-semibold text-[var(--ink)]">Profile {p.percent}% complete</b>
        <span className="text-[13px] text-[var(--grey)]">
          {left.length} step{left.length === 1 ? "" : "s"} left
        </span>
      </div>
      <div
        className="mt-2.5 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]"
        role="progressbar"
        aria-valuenow={p.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Profile completion"
      >
        <div className="h-full rounded-full bg-[var(--green)] transition-all" style={{ width: `${p.percent}%` }} />
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {left.map((i) => (
          <li key={i.key}>
            <Link
              href={href[i.key] ?? fallbackRoute}
              className="inline-flex items-center rounded-full border-[1.5px] border-[var(--line)] px-3 py-1 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-2)]"
            >
              {i.label} →
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
