import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { buildBreadcrumbJsonLd, fetchJobMarketPage, fetchPublicBootstrap } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";
import type { JobMarketPage } from "@/lib/types";

/* /resume-keywords/<role>: the skills recent job posts in India ask for one role, from the same job-pool snapshot
   as /jobs-in/india/<role> (agent/seo_jobs.py). Data no competitor has; every number comes from that snapshot.
   Indexed only with enough posts and at least MIN_SKILLS skills (same rule in seo_jobs.sitemap_entries). */
export const revalidate = 86400;
export async function generateStaticParams() {
  return [];
}

const MIN_SKILLS = 5;
type Params = { params: Promise<{ role: string }> };

const fmtMonth = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

function faqs(p: JobMarketPage): { q: string; a: string }[] {
  const role = p.role.name;
  const top = p.skills.slice(0, 5);
  const out = [
    {
      q: `What keywords should a ${role} resume have?`,
      a: `In ${p.skills_sample} recent ${role} job posts in India with full descriptions, the most asked-for skills were ${top
        .map((s) => `${s.skill} (${s.pct}%)`)
        .join(", ")}. Add the ones you have really used, in your skills list and in the work or project lines that prove them.`,
    },
    {
      q: `How many skills should I list on a ${role} resume?`,
      a: "About 10 to 15, most important first. A short list where each skill is backed by a project or work line is stronger than a long list of tools you have only heard of.",
    },
    {
      q: "Where do these numbers come from?",
      a: `From job posts ApplyAlter collected from job boards, Google Jobs and company career pages for its daily job search, seen in the last ${p.window_days} days. The percentage is the share of posts with a full description that mention each skill.`,
    },
    {
      q: "How do I check my resume against these keywords?",
      a: `Use the free resume score: pick ${role}, upload your resume and see which in-demand skills it shows and which it misses. For one specific job, paste the post into the free keyword checker.`,
    },
  ];
  if (p.levels.fresher > 0) {
    out.push({
      q: `Are there ${role} jobs for freshers?`,
      a: `Yes: ${p.levels.fresher} of the ${p.openings} recent openings were open to freshers (0–1 years). Freshers should show these skills through projects and internships.`,
    });
  }
  return out;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { role } = await params;
  const [p, boot] = await Promise.all([fetchJobMarketPage("india", role), fetchPublicBootstrap()]);
  if (!p) notFound();
  const g = boot?.global;
  const base = g?.resolved_base_url || SITE_URL;
  const core = `${p.role.name} Resume Keywords: Top Skills (${fmtMonth(p.updated_at)})`;
  const title = core.length <= 62 ? core : `${p.role.name} Resume Keywords`;
  const top = p.skills.slice(0, 3).map((s) => s.skill).join(", ");
  const full = `The skills ${p.skills_sample} recent ${p.role.name} job posts in India ask for${top ? `, led by ${top}` : ""}. Where to put them in your resume, and a free check.`;
  const description = full.length <= 160 ? full : `${full.slice(0, 157).replace(/\s+\S*$/, "")}…`;
  const url = `${base}/resume-keywords/${p.role.slug}`;
  const index = p.indexable && p.skills.length >= MIN_SKILLS && (g ? g.default_index : true);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    robots: { index, follow: true },
    openGraph: { type: "article", siteName: g?.brand_name || SITE.name, title, description, url },
  };
}

export default async function ResumeKeywordsRolePage({ params }: Params) {
  const { role } = await params;
  const [p, boot] = await Promise.all([fetchJobMarketPage("india", role), fetchPublicBootstrap()]);
  if (!p) notFound();
  const base = boot?.global.resolved_base_url || SITE_URL;
  const name = p.role.name;
  const qa = faqs(p);
  const enough = p.skills.length >= MIN_SKILLS;
  const top3 = p.skills.slice(0, 3).map((s) => s.skill);
  const byCat = p.skills.reduce<Record<string, string[]>>((acc, s) => {
    (acc[s.category] ||= []).push(s.skill);
    return acc;
  }, {});

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={buildBreadcrumbJsonLd(
          [
            { name: "Resume keywords", path: "/resume-keywords" },
            { name: name, path: `/resume-keywords/${p.role.slug}` },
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

      <main id="main-content" className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <Link href="/resume-keywords" className="hover:text-foreground">Resume keywords</Link>
          <span>/</span>
          <span className="font-medium text-foreground">{name}</span>
        </nav>

        <header className="border-b border-border pb-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            From {p.openings} job posts in India · updated <time dateTime={p.updated_at}>{fmtDate(p.updated_at)}</time>
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-balance sm:text-4xl">{name} resume keywords</h1>
          <p className="mt-4 max-w-2xl leading-relaxed text-body">
            The skills employers in India ask for most in {name} job posts, counted from real posts seen in the last{" "}
            {p.window_days} days. Use the ones you really have, where they prove something.
          </p>
        </header>

        <section className="mt-10">
          <h2 className="text-xl font-bold tracking-tight">Top skills in {name} job posts</h2>
          {enough ? (
            <>
              <p className="mt-1 text-sm text-muted">Share of {p.skills_sample} posts with full descriptions that mention each skill.</p>
              <ol className="mt-5 space-y-2.5">
                {p.skills.map((s, i) => (
                  <li key={s.skill} className="grid grid-cols-[28px_150px_minmax(0,1fr)_44px] items-center gap-3 text-sm">
                    <span className="text-muted tabular-nums">{i + 1}</span>
                    <span className="truncate font-medium">{s.skill}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <span className="block h-full rounded-full bg-[var(--deep)]" style={{ width: `${s.pct}%` }} />
                    </span>
                    <span className="text-right tabular-nums text-muted">{s.pct}%</span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted">Not enough posts with full descriptions yet to show skill percentages honestly.</p>
          )}
        </section>

        <div className="mt-10 flex flex-wrap items-center gap-3 rounded-[20px] bg-[var(--deep)] p-6 text-white sm:p-8">
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold">Which of these does your resume show?</p>
            <p className="mt-1 text-sm text-[var(--on-deep-muted)]">Free resume score against real {name} posts. No card, nothing saved.</p>
          </div>
          <Link href="/resume-score" className={buttonClass("primary", "md")}>
            Check my resume
          </Link>
        </div>

        {enough && (
          <section className="mt-12">
            <h2 className="text-xl font-bold tracking-tight">Where to put these keywords</h2>
            <div className="mt-4 space-y-4 leading-relaxed text-body">
              <p>
                <b className="text-foreground">Summary (2–3 lines).</b> Name the role and your strongest matching skills. Template:{" "}
                <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[13px]">
                  {name} with [X] years of experience in {top3.join(", ")}. [One result with a number.]
                </span>
              </p>
              <p>
                <b className="text-foreground">Skills section.</b> List the ones you have, most-asked first. Grouped the way these
                posts use them:
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                {Object.entries(byCat).map(([cat, list]) => (
                  <li key={cat}>
                    <span className="font-medium capitalize text-foreground">{cat}:</span> {list.join(", ")}
                  </li>
                ))}
              </ul>
              <p>
                <b className="text-foreground">Work and project lines.</b> A skill counts most where it proves a result. Template:{" "}
                <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[13px]">
                  [Built / Improved / Reduced] [what] using {top3[0]}, [result with a number].
                </span>
              </p>
              <p>
                Only add skills you have really used: interviews test every line. If a top skill is new to you, it is one of the
                most useful things to learn next for {name} roles.
              </p>
            </div>
          </section>
        )}

        <section className="mt-12">
          <h2 className="text-xl font-bold tracking-tight">Questions</h2>
          <div className="mt-4 divide-y divide-border border-y border-border">
            {qa.map((f) => (
              <div key={f.q} className="py-5">
                <h3 className="font-semibold">{f.q}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <nav aria-label="Related" className="mt-10 flex flex-wrap gap-2 text-sm">
          <Link href={`/jobs-in/india/${p.role.slug}`} className="rounded-full border border-border px-3 py-1.5 font-semibold hover:border-foreground">
            {name} jobs in India
          </Link>
          <Link href="/resume-keyword-checker" className="rounded-full border border-border px-3 py-1.5 font-semibold hover:border-foreground">
            Keyword checker for one job
          </Link>
          <Link href="/ats-resume-checker" className="rounded-full border border-border px-3 py-1.5 font-semibold hover:border-foreground">
            ATS resume checker
          </Link>
          <Link href="/resume-keywords" className="rounded-full border border-border px-3 py-1.5 font-semibold hover:border-foreground">
            All roles
          </Link>
        </nav>
      </main>
      <SiteFooter />
    </div>
  );
}
