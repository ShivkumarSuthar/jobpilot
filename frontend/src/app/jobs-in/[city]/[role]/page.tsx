import { ArrowUpRight, Building2, Briefcase, GraduationCap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { buildBreadcrumbJsonLd, fetchJobMarketPage, fetchPublicBootstrap, jobMarketTitle } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";
import type { JobMarketPage } from "@/lib/types";

/* /jobs-in/<city>/<role>: what recent job posts for one role in one city ask for, from ApplyAlter's job pool
   (agent/seo_jobs.py). Counts and links only; no job description is republished. Thin pages are noindex. */
// Cached and rebuilt in the background (ISR); see lib/siteFetch.ts.
export const revalidate = 86400;
// No pages at build time: each one is rendered on its first visit, then cached like the others.
export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ city: string; role: string }> };

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function daysAgo(iso: string | null, now: Date): string {
  if (!iso) return "";
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (!Number.isFinite(days) || days < 0) return "";
  return days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
}

const pct = (n: number, total: number) => (total ? Math.round((100 * n) / total) : 0);

/** One factual answer for the top of the page and for AI search: counts, top skills, freshers. */
function summary(p: JobMarketPage, title: string): string {
  const parts = [
    `As of ${fmtDate(p.updated_at)}, ${SITE.name} found ${p.openings} ${title.replace(/ jobs/, " openings")} from ${p.companies} ${p.companies === 1 ? "company" : "companies"}, seen in the last ${p.window_days} days.`,
  ];
  if (p.skills.length >= 3) {
    parts.push(
      `The most requested skills are ${p.skills
        .slice(0, 3)
        .map((s) => `${s.skill} (${s.pct}%)`)
        .join(", ")}.`,
    );
  }
  if (p.levels.fresher > 0) {
    parts.push(`${p.levels.fresher} ${p.levels.fresher === 1 ? "is" : "are"} open to freshers (0–1 years).`);
  }
  return parts.join(" ");
}

function faqs(p: JobMarketPage, title: string): { q: string; a: string }[] {
  const role = p.role.name;
  const where = p.city.slug === "remote" ? "remotely" : `in ${p.city.name}`;
  const out = [
    {
      q: `How many ${role} jobs are there ${where}?`,
      a: `${SITE.name} counted ${p.openings} ${title.replace(/ jobs/, " openings")} from ${p.companies} companies in the last ${p.window_days} days (each company's repeated posts counted once). The count updates as new posts come in.`,
    },
  ];
  if (p.skills.length >= 3) {
    out.push({
      q: `What skills do ${role} jobs ${where} ask for?`,
      a: `Across ${p.skills_sample} posts with full descriptions: ${p.skills
        .slice(0, 6)
        .map((s) => `${s.skill} (${s.pct}%)`)
        .join(", ")}. Put the ones you really have in your resume's skills and project lines.`,
    });
  }
  out.push({
    q: `Are there ${role} jobs ${where} for freshers?`,
    a:
      p.levels.fresher > 0
        ? `Yes. ${p.levels.fresher} of the ${p.openings} openings ask for 0–1 years of experience; ${p.levels.mid} ask for 1–5 years and ${p.levels.senior} for 5+ years. The rest don't state it.`
        : `None of the current openings state 0–1 years. ${p.levels.mid} ask for 1–5 years and ${p.levels.senior} for 5+ years; the rest don't state it.`,
  });
  if (p.top_companies.length >= 3) {
    out.push({
      q: `Which companies are hiring ${role}s ${where}?`,
      a: `Companies with recent posts include ${p.top_companies
        .slice(0, 6)
        .map((c) => c.name)
        .join(", ")}.`,
    });
  }
  return out;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { city, role } = await params;
  const [p, boot] = await Promise.all([fetchJobMarketPage(city, role), fetchPublicBootstrap()]);
  if (!p) notFound();
  const base = boot?.global.resolved_base_url || SITE_URL;
  const g = boot?.global;
  const title = jobMarketTitle(p.role.name, p.city);
  const month = new Date(p.updated_at).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  // Google shows about 60 characters: the role, city, count and month first; the brand only if it still fits.
  const core = `${title}: ${p.openings} openings (${month})`;
  const branded = `${core} · ${g?.brand_name || SITE.name}`;
  const fullTitle = branded.length <= 62 ? branded : core;
  const full = summary(p, title);
  const description = full.length <= 160 ? full : `${full.slice(0, 157).replace(/\s+\S*$/, "")}…`;
  const url = `${base}/jobs-in/${p.city.slug}/${p.role.slug}`;
  const image = `${base}/og-image?market=${encodeURIComponent(`${p.city.slug}/${p.role.slug}`)}`;
  const index = p.indexable && (g ? g.default_index : true);
  return {
    title: { absolute: fullTitle },
    description,
    alternates: { canonical: url },
    robots: { index, follow: true },
    openGraph: {
      type: "website",
      siteName: g?.brand_name || SITE.name,
      title,
      description,
      url,
      images: [{ url: image, width: 1200, height: 630, alt: title }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function JobMarketRolePage({ params }: Params) {
  const { city, role } = await params;
  const [p, boot] = await Promise.all([fetchJobMarketPage(city, role), fetchPublicBootstrap()]);
  if (!p) notFound();
  const base = boot?.global.resolved_base_url || SITE_URL;
  const title = jobMarketTitle(p.role.name, p.city);
  const qa = faqs(p, title);
  const now = new Date(p.updated_at);
  const known = p.levels.fresher + p.levels.mid + p.levels.senior;
  const levels = [
    { key: "Freshers (0–1 yrs)", n: p.levels.fresher },
    { key: "1–5 years", n: p.levels.mid },
    { key: "5+ years", n: p.levels.senior },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={buildBreadcrumbJsonLd(
          [
            { name: "Jobs by city", path: "/jobs-in" },
            { name: p.city.name, path: `/jobs-in/${p.city.slug}` },
            { name: p.role.name, path: `/jobs-in/${p.city.slug}/${p.role.slug}` },
          ],
          base,
        )}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: qa.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <PublicHeader />

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <Link href="/jobs-in" className="hover:text-foreground">Jobs by city</Link>
          <span>/</span>
          <Link href={`/jobs-in/${p.city.slug}`} className="hover:text-foreground">{p.city.name}</Link>
          <span>/</span>
          <span className="font-medium text-foreground">{p.role.name}</span>
        </nav>

        <header className="border-b border-border pb-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Job market · updated <time dateTime={p.updated_at}>{fmtDate(p.updated_at)}</time>
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-4 max-w-3xl text-base leading-relaxed sm:text-lg">{summary(p, title)}</p>
          {!p.indexable && (
            <p className="mt-3 max-w-3xl rounded-[12px] bg-surface-2 px-4 py-2.5 text-sm text-muted">
              Only a few recent posts so far, so treat these numbers as an early signal.
            </p>
          )}
          <div className="mt-6 grid max-w-3xl grid-cols-3 gap-3">
            {[
              { icon: Briefcase, label: "Openings", value: p.openings },
              { icon: Building2, label: "Companies", value: p.companies },
              { icon: GraduationCap, label: "For freshers", value: p.levels.fresher },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="rounded-[16px] border border-border bg-surface p-4">
                <Icon className="h-4 w-4 text-muted" aria-hidden />
                <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
                <p className="text-xs text-muted">{label}</p>
              </div>
            ))}
          </div>
        </header>

        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-10">
            <section>
              <h2 className="text-xl font-bold tracking-tight">Skills employers ask for</h2>
              {p.skills.length > 0 ? (
                <>
                  <p className="mt-1 text-sm text-muted">
                    Share of {p.skills_sample} posts with full descriptions that mention each skill.
                  </p>
                  <ul className="mt-4 space-y-2.5">
                    {p.skills.map((s) => (
                      <li key={s.skill} className="grid grid-cols-[140px_minmax(0,1fr)_44px] items-center gap-3 text-sm">
                        <span className="truncate font-medium">{s.skill}</span>
                        <span className="h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                          <span className="block h-full rounded-full bg-[var(--deep)]" style={{ width: `${s.pct}%` }} />
                        </span>
                        <span className="text-right tabular-nums text-muted">{s.pct}%</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="mt-2 text-sm text-muted">
                  Not enough posts with full descriptions yet to show skill percentages honestly.
                </p>
              )}
            </section>

            <section>
              <h2 className="text-xl font-bold tracking-tight">Experience asked for</h2>
              <ul className="mt-4 space-y-2.5">
                {levels.map((l) => (
                  <li key={l.key} className="grid grid-cols-[140px_minmax(0,1fr)_64px] items-center gap-3 text-sm">
                    <span className="font-medium">{l.key}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <span className="block h-full rounded-full bg-[var(--green)]" style={{ width: `${pct(l.n, p.openings)}%` }} />
                    </span>
                    <span className="text-right tabular-nums text-muted">{l.n}</span>
                  </li>
                ))}
              </ul>
              {known < p.openings && (
                <p className="mt-2 text-xs text-muted">{p.openings - known} posts don&apos;t state the experience they want.</p>
              )}
            </section>

            {p.latest.length > 0 && (
              <section>
                <h2 className="text-xl font-bold tracking-tight">Latest openings</h2>
                <p className="mt-1 text-sm text-muted">Links open the original post on the employer&apos;s or job board&apos;s site.</p>
                <ul className="mt-4 divide-y divide-border rounded-[16px] border border-border">
                  {p.latest.map((j) => (
                    <li key={j.url} className="flex items-start justify-between gap-4 p-4">
                      <div className="min-w-0">
                        <p className="font-semibold">{j.title}</p>
                        <p className="mt-0.5 text-sm text-muted">
                          {[j.company, j.location].filter(Boolean).join(" · ")}
                          {j.first_seen && <> · first seen {daysAgo(j.first_seen, now)}</>}
                        </p>
                      </div>
                      <a
                        href={j.url}
                        target="_blank"
                        rel="nofollow noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold hover:underline"
                        aria-label={`Open ${j.title} at ${j.company || "the employer"}`}
                      >
                        View <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="rounded-[16px] border border-border bg-surface p-6">
              <h2 className="text-xl font-bold tracking-tight">Frequently asked questions</h2>
              <div className="mt-4 divide-y divide-border">
                {qa.map((f) => (
                  <div key={f.q} className="py-4 first:pt-0 last:pb-0">
                    <h3 className="font-semibold">{f.q}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.a}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <aside className="space-y-6">
            <div className="rounded-[16px] bg-[var(--deep)] p-6 text-white">
              <h2 className="text-lg font-bold">Does your resume match these jobs?</h2>
              <p className="mt-1.5 text-sm text-[var(--on-deep-faint)]">
                Score your resume against real {p.role.name} posts: the skills you show, the ones you&apos;re missing, and what to
                fix. Free to check.
              </p>
              <Link href="/resume-score" className={`${buttonClass("secondary", "sm")} mt-4`}>
                Check my resume
              </Link>
            </div>

            {p.top_companies.length > 0 && (
              <div className="rounded-[16px] border border-border p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Hiring now</h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {p.top_companies.map((c) => (
                    <li key={c.name} className="flex justify-between gap-3">
                      <span className="truncate">{c.name}</span>
                      <span className="tabular-nums text-muted">{c.openings}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {p.same_role_other_cities.length > 0 && (
              <div className="rounded-[16px] border border-border p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">{p.role.name} in other cities</h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {p.same_role_other_cities.map((s) => (
                    <li key={s.city.slug}>
                      <Link href={`/jobs-in/${s.city.slug}/${s.role.slug}`} className="hover:underline">
                        {jobMarketTitle(s.role.name, s.city)}
                      </Link>{" "}
                      <span className="text-muted">({s.openings})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {p.same_city_other_roles.length > 0 && (
              <div className="rounded-[16px] border border-border p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">
                  {p.city.slug === "remote" ? "Other remote roles" : `Other roles in ${p.city.name}`}
                </h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {p.same_city_other_roles.map((s) => (
                    <li key={s.role.slug}>
                      <Link href={`/jobs-in/${s.city.slug}/${s.role.slug}`} className="hover:underline">
                        {s.role.name}
                      </Link>{" "}
                      <span className="text-muted">({s.openings})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
