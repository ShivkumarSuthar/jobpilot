import { AlertTriangle, CheckCircle2, Mail } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { buildRouteMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/status", {
    title: "System Status",
    description: "Live operational status for ApplyAlter web application, backend API, database, and email services.",
  });
}

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

async function checkServices() {
  const checkedAt = new Date().toISOString();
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

  const components = [
    { name: "Web application (Frontend)", ok: true, detail: "Serving public & app routes" },
    { name: "Backend API", ok: apiOk, detail: apiOk ? "Healthy (/api/health)" : "Unreachable" },
    { name: "PostgreSQL database", ok: dbOk, detail: dbOk ? "Connected" : "Database check failed" },
    {
      name: "Support & general email delivery",
      ok: mailOk !== false,
      detail: mailOk === true ? "Configured" : mailOk === false ? "Degraded / not configured" : "Unknown",
    },
    {
      name: "Spark checkout (Razorpay)",
      ok: billingEnabled !== false,
      detail: billingEnabled === true ? "Enabled" : billingEnabled === false ? "Disabled" : "Unknown",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Status", path: "/status" }]} />
      <PublicHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-12 sm:py-16">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">System status</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">ApplyAlter operational status</h1>
          </div>
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium ${
              allGood ? "border-border bg-surface text-foreground" : "border-danger/40 bg-danger-soft text-danger"
            }`}
          >
            {allGood ? <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> : <AlertTriangle className="h-4 w-4" />}
            {allGood ? "All core systems operational" : "Service degradation detected"}
          </span>
        </div>

        <p className="mt-3 text-xs text-muted">Last checked (UTC): {checkedAt}</p>

        <div className="mt-8 divide-y divide-border rounded-2xl border border-border bg-surface">
          {components.map((c) => (
            <div key={c.name} className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <p className="text-sm font-medium">{c.name}</p>
                <p className="text-xs text-muted">{c.detail}</p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  c.ok ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-danger-soft text-danger"
                }`}
              >
                {c.ok ? "Operational" : "Issue"}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface p-5">
          <div>
            <p className="text-sm font-semibold">Seeing an issue not reflected here?</p>
            <p className="mt-0.5 text-xs text-muted">
              Use &ldquo;Report this problem&rdquo; in the app or message us directly—we reply within 2 working days.
            </p>
          </div>
          <Link href="/contact" className={buttonClass("secondary", "md")}>
            <Mail className="h-4 w-4" aria-hidden /> Contact support
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
