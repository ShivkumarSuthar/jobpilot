import { AlertTriangle, Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buildRouteMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/status", {
    title: "System Status",
    description: "Live operational status for ApplyAlter web application, backend API, database, and email services.",
  });
}

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

async function checkServices() {
  const checkedAt = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });
  let apiOk = false;
  let dbOk = false;
  let mailOk: boolean | null = null;
  let billingEnabled: boolean | null = null;

  try {
    const res = await fetch(`${BACKEND_URL}/api/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; db?: boolean };
      apiOk = Boolean(data.ok);
      dbOk = Boolean(data.db);
    }
  } catch {
    apiOk = false;
    dbOk = false;
  }

  try {
    const res = await fetch(`${BACKEND_URL}/api/public/legal`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data = (await res.json()) as { contact_form?: boolean; billing?: { enabled?: boolean } };
      mailOk = Boolean(data.contact_form);
      billingEnabled = typeof data.billing?.enabled === "boolean" ? data.billing.enabled : null;
    }
  } catch {
    /* ignore */
  }

  return { checkedAt, apiOk, dbOk, mailOk, billingEnabled };
}

export default async function StatusPage() {
  const { checkedAt, apiOk, dbOk, mailOk, billingEnabled } = await checkServices();
  const allGood = apiOk && dbOk;

  // Words for people, not for us. Something we simply haven't switched on is "Not open yet", never a fault.
  const parts: { name: string; detail: string; state: "ok" | "down" | "off" }[] = [
    { name: "Website", detail: "Pages and free tools", state: "ok" },
    { name: "Your account and jobs", detail: "Log in, job search, resumes, tracker", state: allGood ? "ok" : "down" },
    ...(mailOk === null ? [] : [{ name: "Email", detail: "Codes, daily jobs and replies from us", state: mailOk ? ("ok" as const) : ("off" as const) }]),
    ...(billingEnabled === null ? [] : [{ name: "Payments", detail: "Buying sparks", state: billingEnabled ? ("ok" as const) : ("off" as const) }]),
  ];
  const WORDS = { ok: "Working", down: "Not working", off: "Not open yet" };

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Status", path: "/status" }]} />
      <PublicHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-12 sm:py-16">
        <span
          className={`grid h-14 w-14 place-items-center rounded-full ${allGood ? "bg-success-soft text-success" : "bg-danger-soft text-danger"}`}
          aria-hidden="true"
        >
          {allGood ? <Check className="h-6 w-6" strokeWidth={2.25} /> : <AlertTriangle className="h-6 w-6" />}
        </span>
        <h1 className="mt-5 text-[32px] leading-[1.1] text-balance sm:text-[40px]">
          {allGood ? "ApplyAlter is working" : "ApplyAlter has a problem right now"}
        </h1>
        <p className="mt-3 text-[15px] text-muted">
          {allGood ? "" : "We know about it. Your data is safe. "}Checked {checkedAt}, India time.
        </p>

        <ul className="mt-9 divide-y divide-border border-y border-border">
          {parts.map((c) => (
            <li key={c.name} className="flex items-center justify-between gap-4 py-4">
              <span>
                <span className="block text-[15px] font-semibold">{c.name}</span>
                <span className="block text-[13px] text-muted">{c.detail}</span>
              </span>
              <span
                className={`flex shrink-0 items-center gap-2 text-[14px] font-semibold ${
                  c.state === "ok" ? "text-success" : c.state === "down" ? "text-danger" : "text-muted"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
                {WORDS[c.state]}
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-7 text-[14px] text-muted">
          Something not working for you?{" "}
          <Link href="/contact" className="font-semibold text-foreground underline">
            Write to us
          </Link>
          . We reply within 2 working days.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
