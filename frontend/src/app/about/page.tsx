import { ArrowRight, Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { loadLandingConfig } from "@/lib/landingConfig";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/about", {
    title: "About ApplyAlter · Built for Job Seekers in India",
    description:
      "Learn why ApplyAlter was built, how our honest AI job search workflow works, and who operates the service.",
  });
}

const PRINCIPLES = [
  "Never invent skills, companies, or experience on a tailored resume.",
  "Never auto-submit applications or spam recruiters on your behalf—you always review and click Submit.",
  "Flag fee-charging job scams, ghost jobs, and closed listings early instead of letting users waste time.",
  "Transparent one-time spark pricing with no recurring subscriptions or hidden auto-renewals.",
  "Full user control over personal data: export your JSON data or delete your account anytime.",
];

export default async function AboutPage() {
  const { operatorName, contactEmail, operatorAddress } = await loadLandingConfig();

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "About", path: "/about" }]} />
      <PublicHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-4xl px-5 pt-12 pb-16 sm:pt-16 sm:pb-20">
          <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">About ApplyAlter</p>
          <h1 className="mt-3 text-[26px] leading-[1.12] font-semibold tracking-tight text-balance sm:text-4xl">
            Fewer, stronger applications—with a real way into the company
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
            ApplyAlter is a job-hunting assistant built for candidates in India across tech, office, and remote roles.
            Instead of encouraging mass spray-and-pray applications, ApplyAlter helps you find relevant openings daily,
            tailor your resume honestly to each role, fill long ATS forms faster with our Chrome extension, and reach
            recruiters and alumni directly.
          </p>

          <div className="mt-10 rounded-[22px] border border-border bg-surface p-6 sm:p-7">
            <h2 className="text-lg font-semibold">How we build ApplyAlter</h2>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
              {PRINCIPLES.map((p) => (
                <li key={p} className="flex gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-8 rounded-[22px] border border-border bg-surface p-6 sm:p-7">
            <h2 className="text-lg font-semibold">Operator &amp; contact details</h2>
            <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[140px_1fr]">
              <dt className="text-muted">Operator</dt>
              <dd className="font-medium">{operatorName || "ApplyAlter"}</dd>
              <dt className="text-muted">Support email</dt>
              <dd>
                {contactEmail ? (
                  <a href={`mailto:${contactEmail}`} className="font-medium underline underline-offset-2">
                    {contactEmail}
                  </a>
                ) : (
                  <Link href="/contact" className="font-medium underline underline-offset-2">
                    Contact page
                  </Link>
                )}
              </dd>
              {operatorAddress && (
                <>
                  <dt className="text-muted">Address</dt>
                  <dd className="whitespace-pre-line text-muted">{operatorAddress}</dd>
                </>
              )}
            </dl>
          </div>

          <div className="mt-10 flex flex-wrap gap-3">
            <Link href="/signup" className={buttonClass("primary", "lg")}>
              Start free <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link href="/features" className={buttonClass("secondary", "lg")}>
              Explore features
            </Link>
            <Link href="/contact" className={buttonClass("secondary", "lg")}>
              Contact us
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
