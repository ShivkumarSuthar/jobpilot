import type { ReactNode } from "react";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { ToolGuide } from "@/components/ToolGuide";
import { buildSoftwareApplicationJsonLd } from "@/lib/seo";

type Guide = Parameters<typeof ToolGuide>[0];

/** Long-form guide under the tool (server-rendered, for searchers and AI answer engines). Every claim about the
    tool must match what it really checks; general advice must be true for job seekers in India. */
export type ToolArticle = {
  selfCheck?: { title: string; intro?: string; items: string[] };
  sections: {
    title: string;
    paras?: string[];
    list?: string[];
    /** Before/after examples, e.g. a weak resume line and a better one. */
    pairs?: { bad: string; good: string }[];
  }[];
};

/* Shared layout of the free tool pages (/resume-keyword-checker, /fake-job-checker, /ats-resume-checker, /resume-bullet-checker, /resume-length-checker, /naukri-profile-checker, /fresher-resume-checker,
   /linkedin-profile-checker):
   server-rendered heading, the client tool, a "what it checks" section, then steps + FAQ (FAQPage JSON-LD).
   The text is all on the page for search engines; only running a full check needs an account. */
export function FreeToolPage({
  path,
  crumb,
  title,
  intro,
  appName,
  appDescription,
  tool,
  checks,
  guide,
  article,
}: {
  path: string;
  crumb: string;
  title: string;
  intro: string;
  appName: string;
  appDescription: string;
  tool: ReactNode;
  checks: { title: string; items: { name: string; detail: string }[] };
  guide: Guide;
  article?: ToolArticle;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: crumb, path }]} />
      <JsonLd
        data={{
          ...buildSoftwareApplicationJsonLd({ name: appName, description: appDescription, path, operatingSystem: "Web" }),
          "@type": "WebApplication",
          applicationCategory: "BusinessApplication",
          offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
        }}
      />
      <PublicHeader />
      <main id="main-content" className="flex-1">
        <div className="mx-auto w-full max-w-6xl px-5 pt-10 pb-16">
          <div className="mx-auto max-w-2xl pb-8 text-center">
            <h1 className="text-[26px] leading-[1.12] font-semibold tracking-tight text-balance sm:text-4xl">{title}</h1>
            <p className="mt-3 text-muted">{intro}</p>
          </div>
          {tool}
        </div>

        <section className="mx-auto w-full max-w-6xl px-5 pb-16">
          <h2 className="text-2xl font-semibold tracking-tight">{checks.title}</h2>
          <dl className="mt-6 grid gap-5 md:grid-cols-2">
            {checks.items.map((c) => (
              <div key={c.name} className="rounded-[22px] border border-border p-5">
                <dt className="font-semibold">{c.name}</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-muted">{c.detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        {article && <ToolArticleView article={article} />}

        <ToolGuide {...guide} howToName={guide.howToName ?? guide.stepsTitle} />
      </main>
      <SiteFooter />
    </div>
  );
}

/** The long-form part under a tool: self-check box, then sections. Also used by /resume-score's own layout. */
export function ToolArticleView({ article }: { article: ToolArticle }) {
  return (
    <>
      {article.selfCheck && (
        <section className="mx-auto w-full max-w-6xl px-5 pb-16">
          <div className="rounded-[22px] bg-[var(--deep)] p-6 text-white sm:p-10">
            <h2 className="text-2xl font-semibold tracking-tight">{article.selfCheck.title}</h2>
            {article.selfCheck.intro && <p className="mt-2 max-w-2xl text-sm text-[var(--on-deep-muted)]">{article.selfCheck.intro}</p>}
            <ol className="mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
              {article.selfCheck.items.map((it, i) => (
                <li key={it} className="flex gap-3 text-[15px] leading-relaxed">
                  <span className="w-6 shrink-0 font-semibold tabular-nums text-[var(--on-deep-muted)]">{i + 1}.</span>
                  <span>{it}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {article.sections.length > 0 && (
        <article className="mx-auto w-full max-w-3xl px-5 pb-16">
          {article.sections.map((s) => (
            <section key={s.title} className="mt-12 first:mt-0">
              <h2 className="text-2xl font-semibold tracking-tight text-balance">{s.title}</h2>
              {s.paras?.map((p) => (
                <p key={p.slice(0, 40)} className="mt-4 leading-relaxed text-body">
                  {p}
                </p>
              ))}
              {s.list && (
                <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-body">
                  {s.list.map((li) => (
                    <li key={li}>{li}</li>
                  ))}
                </ul>
              )}
              {s.pairs && (
                <div className="mt-5 space-y-3">
                  {s.pairs.map((pr) => (
                    <div key={pr.bad} className="rounded-[18px] border border-border p-4 text-[15px]">
                      <p className="text-muted line-through">{pr.bad}</p>
                      <p className="mt-1.5 font-medium">{pr.good}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </article>
      )}
    </>
  );
}
