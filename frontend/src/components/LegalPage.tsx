"use client";

import Link from "next/link";
import { Url } from "@/components/Url";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { PublicHeader } from "./PublicHeader";
import { SiteFooter } from "./SiteFooter";

type Info = Awaited<ReturnType<typeof api.legalInfo>>;
const InfoCtx = createContext<Info>({ operator_name: "", contact_email: "" });

/** Site details for client components inside a legal page (operator, contact, coin packs). */
export function useLegalInfo(): Info {
  return useContext(InfoCtx);
}

/** Who runs the site, as set by the admin (Admin -> Website -> Contact & Team). */
export function Operator() {
  const { operator_name } = useContext(InfoCtx);
  return <b>{operator_name || "the operator of this website"}</b>;
}

export function Contact() {
  const { contact_email } = useContext(InfoCtx);
  return contact_email ? (
    <a href={`mailto:${contact_email}`} className="font-semibold underline">
      <Url text={contact_email} />
    </a>
  ) : (
    <Link href="/contact" className="font-semibold underline">
      our contact page
    </Link>
  );
}

export function ContactIntro({ fallback }: { fallback: string }) {
  const { contact_intro } = useContext(InfoCtx);
  return <>{contact_intro || fallback}</>;
}

export function ContactResponseTime({ fallback }: { fallback: string }) {
  const { contact_response_time } = useContext(InfoCtx);
  return <>{contact_response_time || fallback}</>;
}

/** "Direct email: ..." on the Contact page; nothing while there is no address. */
export function DirectEmail() {
  const { contact_email } = useContext(InfoCtx);
  return contact_email ? (
    <>
      {" "}
      Direct email: <Contact />.
    </>
  ) : null;
}

/** Contact block for the Contact and Refund pages. Only what the admin filled in: a row saying "not published yet" told a
 *  visitor nothing and made the company look unfinished. */
export function ContactDetails() {
  const { operator_name, operator_address, operator_phone, contact_email, contact_whatsapp, contact_hours } = useContext(InfoCtx);
  const waDigits = (contact_whatsapp || "").replace(/[^\d]/g, "");
  const rows: [string, ReactNode][] = [];
  if (operator_name) rows.push(["Business", operator_name]);
  if (contact_email) rows.push(["Email", <Contact key="e" />]);
  if (operator_phone)
    rows.push(["Phone", <a key="p" href={`tel:${operator_phone.replace(/[^\d+]/g, "")}`} className="font-semibold underline">{operator_phone}</a>]);
  if (contact_whatsapp) {
    rows.push([
      "WhatsApp",
      waDigits ? (
        <a
          href={`https://wa.me/${waDigits}`}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline"
        >
          {contact_whatsapp}
        </a>
      ) : (
        contact_whatsapp
      ),
    ]);
  }
  if (contact_hours) rows.push(["Hours", contact_hours]);
  if (operator_address) rows.push(["Address", <span key="a" className="whitespace-pre-line">{operator_address}</span>]);
  if (!rows.length) return null;
  return (
    <dl className="grid gap-x-6 gap-y-3 rounded-[16px] border border-border p-5 sm:grid-cols-[120px_1fr]">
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
      <div className="flex min-h-screen flex-col">
        <PublicHeader active="legal" />
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
          <div className="mx-auto max-w-3xl">
            <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-2 text-sm text-muted">Last updated: {updated}</p>
            <div className="legal mt-8 space-y-6 text-[15px] leading-relaxed">{children}</div>
          </div>
        </main>
        <SiteFooter />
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
