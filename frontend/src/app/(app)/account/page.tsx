"use client";

import { Accordion } from "@/components/Accordion";
import {
  BadgeCheck,
  CreditCard,
  KeyRound,
  MailWarning,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AccountDataCard } from "@/components/AccountDataCard";
import { inputCls } from "@/components/AuthForm";
import { CoinsSection, fmtDay, useCheckout } from "@/components/Coins";
import { LegalLinks, primeUserCache, resetUserCache } from "@/components/Nav";
import { useToast } from "@/components/Toast";
import { Button, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { User } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

/* Account: who I am (name, email, password), my coins (balance, buy, prices, history), my payments, my data. */
export default function AccountPage() {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .me()
      .then(setUser)
      .catch((e) => setError(e.message));
  }, []);

  function updated(u: User) {
    resetUserCache();
    primeUserCache(u);
    setUser(u);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account"
        subtitle="Your profile, coins, payments and data."
      />
      <ErrorBox message={error} />
      <div id="coins" className="scroll-mt-24">
        <SafeSection name="Coins">
          <CoinsSection />
        </SafeSection>
      </div>
      <div className="space-y-3">
        {user ? (
          <>
            <SafeSection name="Profile">
              <ProfileCard user={user} onSaved={updated} />
            </SafeSection>
            <SafeSection name="Password">
              <PasswordCard onSaved={updated} />
            </SafeSection>
          </>
        ) : (
          <Skeleton className="h-32 !rounded-2xl" />
        )}
        <SafeSection name="Payments">
          <Payments />
        </SafeSection>
        <SafeSection name="Your data">
          <AccountDataCard />
        </SafeSection>
      </div>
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
            Used in the app and in letters and emails the AI writes for you.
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
            <span>{user.email}</span>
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

function PasswordCard({ onSaved }: { onSaved: (u: User) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function save() {
    if (next !== again) {
      setError("The new passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.changePassword(current, next));
      setCurrent("");
      setNext("");
      setAgain("");
      toast("Password changed. Other devices were logged out.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the password");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Accordion id="password" icon={<KeyRound />} title="Password" desc="Change your password">
      <div className="space-y-3">
        <input
          className={inputCls}
          type="password"
          autoComplete="current-password"
          placeholder="Current password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <input
          className={inputCls}
          type="password"
          autoComplete="new-password"
          placeholder="New password (at least 8 characters)"
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        <input
          className={inputCls}
          type="password"
          autoComplete="new-password"
          placeholder="New password again"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
        <ErrorBox message={error} />
        <Button
          variant="primary"
          onClick={save}
          loading={busy}
          disabled={!current || !next || !again}
        >
          Change password
        </Button>
        <p className="text-xs text-muted">
          Changing it logs you out on every other device.
        </p>
      </div>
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
                <th className="py-1.5 font-medium">Coins</th>
                <th className="py-1.5 font-medium">Amount</th>
                <th className="py-1.5 font-medium">Status</th>
                <th className="py-1.5 text-right font-medium">Order</th>
              </tr>
            </thead>
            <tbody>
              {b.payments.map((p) => (
                <tr key={p.order_id} className="border-t border-border">
                  <td data-label="Date" className="py-2">{fmtDay(p.paid_at || p.created_at)}</td>
                  <td data-label="Coins" className="py-2 tabular-nums">
                    {p.coins ? p.coins.toLocaleString("en-IN") : "-"}
                  </td>
                  <td data-label="Amount" className="py-2 tabular-nums">
                    ₹{Math.round(p.amount_paise / 100).toLocaleString("en-IN")}
                  </td>
                  <td data-label="Status" className="py-2">{STATUS[p.status] ?? p.status}</td>
                  <td data-label="Order" className="py-2 text-right font-mono text-xs break-all text-muted">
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
