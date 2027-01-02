import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";

export interface FeatureStep {
  title: string;
  detail: string;
}

export interface FeatureHighlight {
  icon: ReactNode;
  title: string;
  body: string;
}

export interface FeatureFaq {
  q: string;
  a: string;
}

export interface FeatureShowcaseProps {
  slug: string;
  breadcrumbLabel: string;
  eyebrow: string;
  title: string;
  lead: string;
  primaryCta: { label: string; href: string };
  secondaryCta: { label: string; href: string };
  highlights: FeatureHighlight[];
  stepsTitle: string;
  steps: FeatureStep[];
  exampleTitle: string;
  exampleSubtitle: string;
  examplePoints: string[];
  faqs: FeatureFaq[];
  relatedLinks: { label: string; href: string; note: string }[];
}

/** Shared layout for public feature detail pages (/ai-resume-job-matching, /ai-resume-tailoring, /job-application-tracker,
 *  /recruiter-outreach, /profile-optimizer). */
export function FeatureShowcasePage(p: FeatureShowcaseProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Features", path: "/features" }, { name: p.breadcrumbLabel, path: p.slug }]} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: p.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <PublicHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-14 sm:pt-16 sm:pb-20">
          <div className="anim-enter mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">{p.eyebrow}</p>
            <h1 className="mt-3 text-[24px] leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">{p.title}</h1>
            <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">{p.lead}</p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link href={p.primaryCta.href} className={buttonClass("primary", "lg")}>
                {p.primaryCta.label} <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href={p.secondaryCta.href} className={buttonClass("secondary", "lg")}>
                {p.secondaryCta.label}
              </Link>
            </div>
          </div>

          <div className="anim-stagger mt-14 grid gap-5 md:grid-cols-3">
            {p.highlights.map((h) => (
              <div key={h.title} className="card card-hover p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-accent-soft">{h.icon}</span>
                <h2 className="mt-4 text-base font-semibold">{h.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{h.body}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            <div data-reveal="" className="card-hover rounded-[20px] border border-border bg-surface p-6 sm:p-7">
              <h2 className="text-lg font-semibold">{p.stepsTitle}</h2>
              <ol className="mt-5 space-y-4">
                {p.steps.map((s, idx) => (
                  <li key={s.title} className="flex gap-3.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">
                      {idx + 1}
                    </span>
                    <div>
                      <p className="text-sm font-semibold">{s.title}</p>
                      <p className="mt-0.5 text-sm leading-relaxed text-muted">{s.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div data-reveal="" className="card-hover rounded-[20px] border border-border bg-surface p-6 sm:p-7">
              <h2 className="text-lg font-semibold">{p.exampleTitle}</h2>
              <p className="mt-1 text-sm text-muted">{p.exampleSubtitle}</p>
              <ul className="mt-5 space-y-2.5 border-t border-border pt-5 text-sm leading-relaxed text-muted">
                {p.examplePoints.map((pt) => (
                  <li key={pt} className="flex gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="border-t border-border bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:py-16">
            <h2 className="text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
            <div className="mt-6 grid gap-5 md:grid-cols-2">
              {p.faqs.map((f) => (
                <div key={f.q} data-reveal="" className="rounded-[20px] border border-border bg-background p-5">
                  <h3 className="text-sm font-semibold">{f.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{f.a}</p>
                </div>
              ))}
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-3">
              {p.relatedLinks.map((r) => (
                <Link key={r.href} href={r.href} className="card block p-5 transition hover:border-foreground">
                  <p className="text-sm font-semibold">{r.label}</p>
                  <p className="mt-1 text-xs text-muted">{r.note}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
