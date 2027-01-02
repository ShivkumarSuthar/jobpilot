import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { SITE, SITE_URL } from "@/lib/site";

/* One long-form guide page (built-in, not a CMS blog post): eyebrow, H1, "short answer" box for readers and answer
   engines, sections, a "where ApplyAlter fits" box, FAQ and related links. Article + FAQPage + Breadcrumb JSON-LD.
   Used by the search-intent pages (/naukri-auto-apply, /linkedin-easy-apply-autofill...). Same look as
   /why-no-interview-calls. Every claim about another site must come from that site's own page (link it). */

export type GuideSection = { id: string; title: string; body: ReactNode };
export type GuideFaq = { q: string; a: string };

export function GuideArticle({
  path,
  crumb,
  eyebrow,
  title,
  h1,
  description,
  published,
  updated,
  shortAnswer,
  sections,
  fits,
  faqs,
  related,
}: {
  path: string;
  crumb: string;
  eyebrow: string;
  /** the SEO title (Article headline) */
  title: string;
  h1: string;
  description: string;
  published: string;
  updated: string;
  shortAnswer: ReactNode;
  sections: GuideSection[];
  /** "Where ApplyAlter fits": what the product does for this task, today */
  fits: ReactNode;
  faqs: GuideFaq[];
  related: { href: string; label: string }[];
}) {
  const url = `${SITE_URL}${path}`;
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Guides", path: "/guides" }, { name: crumb, path }]} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: title,
          description,
          url,
          mainEntityOfPage: url,
          inLanguage: "en-IN",
          datePublished: published,
          dateModified: updated,
          author: { "@id": `${SITE_URL}/#org` },
          publisher: { "@id": `${SITE_URL}/#org` },
          image: `${SITE_URL}/og-image?page=${encodeURIComponent(path)}`,
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <PublicHeader />
      <main id="main-content" className="flex-1">
        <article className="mx-auto max-w-3xl px-5 pt-12 pb-16 sm:pt-16">
          <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">{eyebrow}</p>
          <h1 className="mt-3 text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">{h1}</h1>
          <p className="mt-3 text-sm text-muted">
            By the {SITE.name} team · Updated{" "}
            <time dateTime={updated}>
              {new Date(updated).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
            </time>
          </p>

          <div className="mt-6 rounded-[16px] border border-border bg-surface p-5">
            <p className="font-semibold">Short answer</p>
            <div className="mt-2 space-y-3 leading-relaxed">{shortAnswer}</div>
          </div>

          <nav aria-label="On this page" className="mt-8">
            <p className="text-sm font-semibold">On this page</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="underline underline-offset-2">
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          {sections.map((s) => (
            <section key={s.id} id={s.id} className="mt-12 scroll-mt-24">
              <h2 className="text-2xl font-bold tracking-tight">{s.title}</h2>
              <div className="mt-3 space-y-3 leading-relaxed [&_h3]:mt-5 [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_a]:underline [&_a]:underline-offset-2">
                {s.body}
              </div>
            </section>
          ))}

          <section className="mt-12 rounded-[16px] border border-border bg-surface p-6">
            <h2 className="text-xl font-bold tracking-tight">Where {SITE.name} fits</h2>
            <div className="mt-2 space-y-3 leading-relaxed [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">{fits}</div>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/signup" className={buttonClass("primary", "md")}>
                Start free <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href="/chrome-extension" className={buttonClass("secondary", "md")}>
                See the Chrome extension
              </Link>
            </div>
          </section>

          <section className="mt-12">
            <h2 className="text-2xl font-bold tracking-tight">Frequently asked questions</h2>
            <div className="mt-4 space-y-5">
              {faqs.map((f) => (
                <div key={f.q}>
                  <h3 className="font-semibold">{f.q}</h3>
                  <p className="mt-1 leading-relaxed text-muted">{f.a}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-12 border-t border-border pt-8">
            <h2 className="text-lg font-bold">Related guides</h2>
            <ul className="mt-3 space-y-2">
              {related.map((r) => (
                <li key={r.href}>
                  <Link href={r.href} className="underline underline-offset-2">
                    {r.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
