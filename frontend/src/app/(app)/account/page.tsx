"use client";

import { Url } from "@/components/Url";
import { Accordion } from "@/components/Accordion";
import {
  BadgeCheck,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MailWarning,
  Puzzle,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AccountDataCard } from "@/components/AccountDataCard";
import { InviteCard } from "@/components/InviteCard";
import { MfaCard } from "@/components/MfaCard";
import { PhoneCard, ProfileCompletion } from "@/components/PhoneVerify";
import { MyFeedbackCard } from "@/components/MyFeedbackCard";
import { inputCls } from "@/components/AuthForm";
import { CoinsSection, fmtDay, useCheckout } from "@/components/Coins";
import { LegalLinks, ModeSwitch, displayName, primeUserCache, resetUserCache, useUser } from "@/components/Nav";
import { useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { CHROME_STORE_URL } from "@/lib/site";
import { EXTENSION_ONLY } from "@/lib/siteMode";
import type { User } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

/* Account / My Profile:
   - Admin mode (not acting as user): clean 2 tabs — Profile & Security | Data & Account (zero user-app clutter).
   - User mode: clean 3 tabs — Profile | Sparks & Billing | More (no 10-accordion scrolling dump).
   Existing hash anchors (#coins, #buy, #payments, #phone, #mfa, #profile, #password) auto-select the right tab. */
type UserTab = "profile" | "billing" | "more";
type AdminProfTab = "security" | "data";

function tabForHash(hash: string, isAdminMode: boolean): UserTab | AdminProfTab | null {
  const h = hash.replace(/^#/, "").toLowerCase();
  if (!h) return null;
  if (isAdminMode) {
    if (h === "data") return "data";
    return "security";
  }
  if (h === "coins" || h === "buy" || h === "payments" || h === "billing") return "billing";
  if (h === "more" || h === "invite" || h === "feedback" || h === "data") return "more";
  return "profile";
}

export default function AccountPage() {
  // The user AccessGate already knows draws the page at once (no /me wait); a save here shows its answer at once.
  const sharedUser = useUser();
  const [savedUser, setUser] = useState<User | null>(null);
  const user = savedUser ?? sharedUser;
  const hashApplied = useRef(false);
  const [userTab, setUserTab] = useState<UserTab>("profile");
  const [adminTab, setAdminTab] = useState<AdminProfTab>("security");

  useEffect(() => {
    if (!user) return;
    const onHash = () => {
      const adminMode = user.role === "admin" && !user.act_as_user;
      // ?buy=... (the low-sparks bell, "Add sparks" links) opens Sparks & Billing like #buy does
      const buyLink = new URLSearchParams(window.location.search).has("buy");
      const fromHash = tabForHash(window.location.hash || (buyLink ? "#buy" : ""), adminMode);
      if (fromHash) {
        if (adminMode) setAdminTab(fromHash as AdminProfTab);
        else setUserTab(fromHash as UserTab);
      }
    };
    // The link's #coins / #buy / ... picks the tab once, as soon as we know whether this is admin mode.
    if (!hashApplied.current) {
      hashApplied.current = true;
      onHash();
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [user]);

  function updated(u: User) {
    resetUserCache();
    primeUserCache(u);
    setUser(u);
  }

  const adminMode = !!user && user.role === "admin" && !user.act_as_user;
  const initials = user
    ? displayName(user.name, user.email)
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join("")
    : "";

  const tabBtn = (active: boolean) =>
    `focus-ring shrink-0 rounded-[9px] px-4 py-1.5 text-[13px] font-semibold whitespace-nowrap transition ${
      active
        ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_3px_rgba(0,0,0,0.07)]"
        : "text-[var(--grey)] hover:text-[var(--ink)]"
    }`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <span
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] text-[17px] font-bold text-white ${
              adminMode ? "bg-[var(--green)]" : "bg-[var(--deep)]"
            }`}
          >
            {initials || "A"}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-[22px] font-bold tracking-[-0.025em] text-[var(--ink)] sm:text-[25px]">
              {adminMode ? "My Profile" : "My Profile & Account"}
            </h1>
            <p className="truncate text-[13.5px] text-[var(--grey)]">
              {user
                ? `${displayName(user.name, user.email)} · ${user.email}`
                : adminMode
                  ? "Admin personal details & security."
                  : "Your profile, sparks, payments and data."}
            </p>
          </div>
        </div>
        {adminMode && <ModeSwitch compact />}
      </div>

      {EXTENSION_ONLY && (!user || !adminMode) && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[22px] bg-[var(--deep)] p-5 text-white sm:p-6">
          <div className="max-w-xl">
            <p className="inline-flex items-center gap-1.5 text-[12px] font-bold tracking-[0.08em] text-[var(--on-deep-muted)] uppercase">
              <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
              Chrome Extension Ready
            </p>
            <h2 className="mt-1.5 text-[19px] font-bold tracking-[-0.02em] sm:text-[21px]">
              You&apos;re signed in — open ApplyAlter from your Chrome toolbar
            </h2>
            <p className="mt-1 text-[13.5px] leading-[1.55] text-[var(--on-deep-muted)]">
              Open any job post on LinkedIn, Naukri, Indeed or a career site and click the ApplyAlter icon to score, tailor your resume and autofill forms.
            </p>
          </div>
          <a
            href={CHROME_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring inline-flex shrink-0 items-center justify-center gap-2 rounded-[12px] bg-[var(--green)] px-5 py-3 text-[14.5px] font-semibold text-white transition hover:bg-[var(--green-hover)]"
          >
            <Puzzle className="h-4 w-4" aria-hidden="true" />
            Add to Chrome
          </a>
        </div>
      )}

      {!user ? (
        <Skeleton className="h-48 !rounded-2xl" />
      ) : adminMode ? (
        <>
          <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-[12px] bg-[var(--surface-2)] p-1" role="tablist" aria-label="Admin profile sections">
            <button type="button" role="tab" aria-selected={adminTab === "security"} onClick={() => setAdminTab("security")} className={tabBtn(adminTab === "security")}>
              Profile &amp; Security
            </button>
            <button type="button" role="tab" aria-selected={adminTab === "data"} onClick={() => setAdminTab("data")} className={tabBtn(adminTab === "data")}>
              Data &amp; Account
            </button>
          </div>

          {adminTab === "security" && (
            <div className="space-y-3">
              <SafeSection name="Profile">
                <ProfileCard user={user} onSaved={updated} />
              </SafeSection>
              <SafeSection name="Mobile number">
                <PhoneCard user={user} onSaved={updated} />
              </SafeSection>
              <SafeSection name="Two-factor authentication">
                <MfaCard user={user} onSaved={updated} />
              </SafeSection>
              <SafeSection name="Password">
                <PasswordCard onSaved={updated} />
              </SafeSection>
            </div>
          )}

          {adminTab === "data" && (
            <div className="space-y-3">
              <SafeSection name="Your data">
                <AccountDataCard />
              </SafeSection>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-[12px] bg-[var(--surface-2)] p-1" role="tablist" aria-label="Account sections">
            <button type="button" role="tab" aria-selected={userTab === "profile"} onClick={() => setUserTab("profile")} className={tabBtn(userTab === "profile")}>
              Profile
            </button>
            <button type="button" role="tab" aria-selected={userTab === "billing"} onClick={() => setUserTab("billing")} className={tabBtn(userTab === "billing")}>
              Sparks &amp; Billing
            </button>
            <button type="button" role="tab" aria-selected={userTab === "more"} onClick={() => setUserTab("more")} className={tabBtn(userTab === "more")}>
              More
            </button>
          </div>

          {userTab === "profile" && (
            <div className="space-y-3">
              <ProfileCompletion user={user} />
              <SafeSection name="Profile">
                <ProfileCard user={user} onSaved={updated} />
              </SafeSection>
              <SafeSection name="Mobile number">
                <PhoneCard user={user} onSaved={updated} />
              </SafeSection>
              <SafeSection name="Password">
                <PasswordCard onSaved={updated} />
              </SafeSection>
              {user.mfa_enabled && (
                <SafeSection name="Two-factor authentication">
                  <MfaCard user={user} onSaved={updated} />
                </SafeSection>
              )}
            </div>
          )}

          {userTab === "billing" && (
            <div className="space-y-4">
              <div id="coins" className="scroll-mt-24">
                <SafeSection name="Sparks">
                  <CoinsSection />
                </SafeSection>
              </div>
              <SafeSection name="Payments">
                <Payments />
              </SafeSection>
            </div>
          )}

          {userTab === "more" && (
            <div className="space-y-3">
              <SafeSection name="Invite friends">
                <InviteCard />
              </SafeSection>
              <SafeSection name="Your feedback">
                <MyFeedbackCard />
              </SafeSection>
              <SafeSection name="Your data">
                <AccountDataCard />
              </SafeSection>
            </div>
          )}
        </>
      )}

      <LegalLinks className="justify-center gap-x-5 pt-2 text-xs" />
    </div>
  );
}

function ProfileCard({
  user,
  onSaved,
}: {
  user: User;
  onSaved: (u: User) => void;
}) {
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function resendEmail() {
    setResending(true);
    try {
      const r = await api.resendVerification();
      toast(r.message || "Confirmation email sent. Check your inbox or spam folder.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't send confirmation email", "error");
    } finally {
      setResending(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.updateProfile(name));
      toast("Name saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Accordion id="profile" defaultOpen icon={<UserRound />} title="Profile" desc="Your name and email">
      <div className="space-y-4">
        <label className="block text-sm">
          <span className="font-medium">Name</span>
          <span className="mt-0.5 block text-xs text-muted">
            Used in the app and in letters and emails you draft with AI help.
          </span>
          <input
            className={`${inputCls} mt-1.5`}
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="text-sm">
          <span className="font-medium">Email</span>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <Url text={user.email} />
            {user.email_verified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium">
                <BadgeCheck className="h-3.5 w-3.5" /> Confirmed
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted">
                  <MailWarning className="h-3.5 w-3.5" /> Not confirmed
                </span>
                <Button size="sm" variant="secondary" loading={resending} onClick={resendEmail}>
                  Resend confirmation email
                </Button>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-muted">
            To use another email, write to us from the Contact page.
          </p>
        </div>
        <ErrorBox message={error} />
        <Button
          variant="primary"
          onClick={save}
          loading={busy}
          disabled={!name.trim() || name.trim() === user.name}
        >
          Save name
        </Button>
      </div>
    </Accordion>
  );
}

/* Change the password with the current one, or, when it's forgotten (or the account came from Google and never
   had one), with a 6-digit code sent to the account's email. */
function PasswordCard({ onSaved }: { onSaved: (u: User) => void }) {
  const [mode, setMode] = useState<"current" | "code">("current");
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [next, setNext] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [wait, setWait] = useState(0); // seconds until "Resend" works
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  function switchTo(m: "current" | "code") {
    setMode(m);
    setError(null);
  }

  async function sendCode() {
    setSending(true);
    setError(null);
    try {
      const r = await api.sendPasswordCode();
      setSentTo(r.email);
      setWait(30);
      toast(`Code sent to ${r.email}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the code");
    } finally {
      setSending(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(mode === "code" ? await api.changePasswordWithCode(code, next) : await api.changePassword(current, next));
      setCurrent("");
      setCode("");
      setNext("");
      setSentTo(null);
      setMode("current");
      toast("Password changed. Other devices were logged out.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the password");
    } finally {
      setBusy(false);
    }
  }

  const ready = next.length >= 8 && (mode === "current" ? !!current : /^\d{6}$/.test(code));
  const label = "mb-1.5 block text-[13px] font-medium";

  return (
    <Accordion id="password" icon={<KeyRound />} title="Password" desc="Change your password">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) save();
        }}
      >
        {mode === "current" ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <label htmlFor="pw-current" className="text-[13px] font-medium">
                Current password
              </label>
              <button type="button" onClick={() => switchTo("code")} className="text-[13px] font-medium text-muted underline hover:text-foreground">
                Forgot it?
              </button>
            </div>
            <input
              id="pw-current"
              className={inputCls}
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
        ) : !sentTo ? (
          <div className="rounded-xl bg-surface-2 p-4">
            <p className="text-sm font-medium">Verify with an email code instead</p>
            <p className="mt-1 text-[13px] text-muted">
              We&apos;ll email a 6-digit code to your account&apos;s address. Use it to set a new password, no current password
              needed.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button type="button" variant="primary" size="sm" loading={sending} onClick={sendCode}>
                <Mail className="h-3.5 w-3.5" /> Send code
              </Button>
              <button type="button" onClick={() => switchTo("current")} className="text-[13px] font-medium text-muted hover:text-foreground">
                I know my password
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <label htmlFor="pw-code" className="text-[13px] font-medium">
                Code from your email
              </label>
              <button
                type="button"
                onClick={sendCode}
                disabled={wait > 0 || sending}
                className="text-[13px] font-medium text-muted underline hover:text-foreground disabled:no-underline disabled:opacity-60"
              >
                {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
              </button>
            </div>
            <input
              id="pw-code"
              className={`${inputCls} text-center font-mono text-lg tracking-[0.5em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="••••••"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              autoFocus
            />
            <p className="mt-1.5 text-xs text-muted">
              Sent to <b className="font-medium text-foreground">{sentTo}</b>. It expires in 10 minutes; check spam if it isn&apos;t there.
            </p>
          </div>
        )}

        {(mode === "current" || sentTo) && (
          <div>
            <label htmlFor="pw-new" className={label}>
              New password
            </label>
            <div className="relative">
              <input
                id="pw-new"
                className={`${inputCls} pr-11`}
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-foreground"
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className={`mt-1.5 text-xs ${next && next.length < 8 ? "text-warning" : "text-muted"}`}>
              At least 8 characters. Changing it logs you out on your other devices.
            </p>
          </div>
        )}

        <ErrorBox message={error} />

        {(mode === "current" || sentTo) && (
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" loading={busy} disabled={!ready}>
              Change password
            </Button>
            {mode === "code" && (
              <button type="button" onClick={() => (switchTo("current"), setSentTo(null), setCode(""))} className="text-[13px] font-medium text-muted hover:text-foreground">
                Cancel
              </button>
            )}
          </div>
        )}
      </form>
    </Accordion>
  );
}

const STATUS: Record<string, string> = {
  paid: "Paid",
  refunded: "Refunded",
  partially_refunded: "Partly refunded",
};

function Payments() {
  const { b } = useCheckout();
  if (!b || b.coins.admin) return null;
  return (
    <Accordion id="payments" icon={<CreditCard />} title="Payments" desc={`${b.payments.length} payment${b.payments.length === 1 ? "" : "s"}`}>
      {b.payments.length === 0 ? (
        <p className="text-sm text-muted">No payments yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="rtable w-full min-w-[480px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 font-medium">Date</th>
                <th className="py-1.5 font-medium">Sparks</th>
                <th className="py-1.5 font-medium">Amount</th>
                <th className="py-1.5 font-medium">Status</th>
                <th className="py-1.5 text-right font-medium">Order</th>
              </tr>
            </thead>
            <tbody>
              {b.payments.map((p) => (
                <tr key={p.order_id} className="border-t border-border">
                  <td data-label="Date" className="py-2">{fmtDay(p.paid_at || p.created_at)}</td>
                  <td data-label="Sparks" className="py-2 tabular-nums">
                    {p.coins ? p.coins.toLocaleString("en-IN") : "-"}
                  </td>
                  <td data-label="Amount" className="py-2 tabular-nums">
                    ₹{Math.round(p.amount_paise / 100).toLocaleString("en-IN")}
                  </td>
                  <td data-label="Status" className="py-2">{STATUS[p.status] ?? p.status}</td>
                  <td data-label="Order" className="wrap-url py-2 text-right font-mono text-xs text-muted">
                    {p.order_id}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">
            Need a receipt or a refund? Write to us from the Contact page with
            the order id.
          </p>
        </div>
      )}
    </Accordion>
  );
}
