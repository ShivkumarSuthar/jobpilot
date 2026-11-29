"use client";

import { ArrowLeft, Sparkles } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { ThemeToggleButton } from "./ThemeControl";

type Info = {
  operator_name: string;
  contact_email: string;
  operator_address?: string;
  operator_phone?: string;
  billing?: {
    enabled: boolean;
    packs: { code: string; name: string; price_inr: number; coins: number }[];
    rates: Record<string, number>;
    labels: Record<string, string>;
    signup_coins: number;
    signup_days: number;
    purchase_days: number;
    refund_hours: number;
    refund_max_use_pct: number;
  };
};
const InfoCtx = createContext<Info>({ operator_name: "", contact_email: "" });

/** Site details for client components inside a legal page (operator, contact, coin packs). */
export function useLegalInfo(): Info {
  return useContext(InfoCtx);
}

/** Who runs the site, as set by the admin. Honest placeholder text when it isn't set yet. */
export function Operator() {
  const { operator_name } = useContext(InfoCtx);
  return <b>{operator_name || "the operator of this website"}</b>;
}

export function Contact() {
  const { contact_email } = useContext(InfoCtx);
  return contact_email ? (
    <a href={`mailto:${contact_email}`} className="font-semibold underline">
      {contact_email}
    </a>
  ) : (
    <span>the site admin (contact email not published yet)</span>
  );
}

/** Full contact block for the Contact and Refund pages. Missing details are said plainly, never invented. */
export function ContactDetails() {
  const { operator_name, operator_address, operator_phone } = useContext(InfoCtx);
  const rows: [string, ReactNode][] = [
    ["Business", operator_name || <span className="text-muted">not published yet</span>],
    ["Email", <Contact key="e" />],
    ["Phone", operator_phone ? <a href={`tel:${operator_phone.replace(/[^\d+]/g, "")}`} className="font-semibold underline">{operator_phone}</a> : <span className="text-muted">not published yet</span>],
    ["Address", operator_address ? <span className="whitespace-pre-line">{operator_address}</span> : <span className="text-muted">not published yet</span>],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 rounded-2xl border border-border p-5 sm:grid-cols-[120px_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-sm text-muted">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  const [info, setInfo] = useState<Info>({ operator_name: "", contact_email: "" });
  useEffect(() => {
    api.legalInfo().then(setInfo).catch(() => {});
  }, []);

  return (
    <InfoCtx.Provider value={info}>
      <div className="mx-auto max-w-3xl px-5 py-10 sm:py-14">
        <div className="mb-10 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl">
              <Sparkles className="h-[18px] w-[18px]" />
            </span>
            <span className="text-lg font-semibold">ApplyAlter</span>
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggleButton variant="pill" />
            <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
              <ArrowLeft className="h-4 w-4" /> Back
            </Link>
          </div>
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted">Last updated: {updated}</p>
        <div className="legal mt-8 space-y-6 text-[15px] leading-relaxed">{children}</div>
        <p className="mt-12 border-t border-border pt-6 text-sm text-muted">
          <Link href="/privacy" className="underline">
            Privacy Policy
          </Link>{" "}
          ·{" "}
          <Link href="/terms" className="underline">
            Terms of Use
          </Link>{" "}
          ·{" "}
          <Link href="/refund-policy" className="underline">
            Refunds & Cancellation
          </Link>{" "}
          ·{" "}
          <Link href="/contact" className="underline">
            Contact
          </Link>
        </p>
      </div>
    </InfoCtx.Provider>
  );
}

export function H({ children }: { children: ReactNode }) {
  return <h2 className="pt-2 text-lg font-semibold">{children}</h2>;
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}
