import type { ReactNode } from "react";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { ToolGuide } from "@/components/ToolGuide";
import { buildSoftwareApplicationJsonLd } from "@/lib/seo";

type Guide = Parameters<typeof ToolGuide>[0];

/* Shared layout of the free tool pages (/resume-keyword-checker, /fake-job-checker, /ats-resume-checker,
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

        <ToolGuide {...guide} />
      </main>
      <SiteFooter />
    </div>
  );
}
