import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";

type ToolGuideProps = {
  stepsTitle: string;
  steps: { title: string; detail: string }[];
  faqs: { q: string; a: string }[];
  relatedLinks: { label: string; href: string; note: string }[];
  /** When set, the steps are also published as HowTo structured data under this name. */
  howToName?: string;
};

/** Server-rendered "how it works" + FAQ under the free public tools (/resume-score, /resume-builder), so search
 *  engines and AI answer engines see real text, not only the client-side tool. */
export function ToolGuide(p: ToolGuideProps) {
  return (
    <section className="border-t border-border bg-surface">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: p.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      {p.howToName && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "HowTo",
            name: p.howToName,
            tool: { "@type": "HowToTool", name: "ApplyAlter (free, in the browser)" },
            step: p.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.detail })),
          }}
        />
      )}
      <div className="mx-auto max-w-6xl px-5 py-14 sm:py-16">
        <h2 className="text-2xl font-semibold tracking-tight">{p.stepsTitle}</h2>
        <ol className="mt-6 grid gap-5 md:grid-cols-3">
          {p.steps.map((s, idx) => (
            <li key={s.title} className="flex gap-3.5 rounded-[22px] border border-border bg-background p-5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">
                {idx + 1}
              </span>
              <div>
                <h3 className="text-sm font-semibold">{s.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{s.detail}</p>
              </div>
            </li>
          ))}
        </ol>

        <h2 className="mt-14 text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {p.faqs.map((f) => (
            <div key={f.q} className="rounded-[22px] border border-border bg-background p-5">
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
  );
}
