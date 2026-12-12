import { ExternalLink, Github, Star } from "lucide-react";
import { LinkedText } from "@/components/Url";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { SITE, SITE_URL } from "@/lib/site";
import type { TalentPage } from "@/lib/types";
import { TalentContactForm } from "./ContactForm";

export const dynamic = "force-dynamic";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

async function fetchTalent(slug: string, count: boolean): Promise<TalentPage | null> {
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/talent/${slug}${count ? "?count=true" : ""}`, { cache: "no-store" });
    return res.ok ? ((await res.json()) as TalentPage) : null;
  } catch {
    return null;
  }
}

function summary(t: TalentPage) {
  return [t.role, t.experience, t.city].filter(Boolean).join(" · ");
}

/** ProfilePage + Person for listed profiles only, built from what the page already shows (no contact details). */
function talentJsonLd(t: TalentPage): Record<string, unknown> {
  const url = `${SITE_URL}/talent/${t.slug}`;
  const person: Record<string, unknown> = {
    "@type": "Person",
    "@id": `${url}#person`,
    name: t.name,
    url,
    ...(t.role ? { jobTitle: t.role } : {}),
    ...(t.about ? { description: t.about.slice(0, 500) } : {}),
    ...(t.skills.length > 0 ? { knowsAbout: t.skills } : {}),
    ...(t.city ? { homeLocation: { "@type": "Place", name: t.city } } : {}),
    ...(t.github ? { sameAs: [`https://github.com/${t.github.username}`] } : {}),
  };
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    "@id": url,
    url,
    name: `${t.name}${t.role ? `, ${t.role}` : ""}`,
    ...(t.updated_at ? { dateModified: t.updated_at } : {}),
    isPartOf: { "@id": `${SITE_URL}/#website` },
    mainEntity: person,
  };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const t = await fetchTalent(slug, false);
  if (!t) return { title: "Not found", robots: { index: false, follow: false } };
  const title = `${t.name}${t.role ? ` · ${t.role}` : ""}`;
  const description = [summary(t), t.skills.slice(0, 6).join(", ")].filter(Boolean).join(". ").slice(0, 160);
  return {
    title: { absolute: `${title} | ${SITE.name}` },
    description,
    alternates: { canonical: `${SITE_URL}/talent/${t.slug}` },
    // Only owners who chose "Let search engines find it" are indexed; everyone else stays out of search.
    robots: t.listed ? { index: true, follow: false } : { index: false, follow: false },
    openGraph: { type: "profile", title, description, url: `${SITE_URL}/talent/${t.slug}`, siteName: SITE.name },
  };
}

export default async function TalentPublicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = await fetchTalent(slug, true);
  if (!t) notFound();
  const first = t.name.split(" ")[0] || "them";
  const facts = [
    t.experience && ["Experience", t.experience],
    t.city && ["Based in", t.city],
    t.open_to.length > 0 && ["Open to", t.open_to.join(", ")],
    t.notice && ["Availability", t.notice],
  ].filter(Boolean) as [string, string][];
  const card = "rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 sm:rounded-[22px] sm:p-6";

  return (
    <>
      {t.listed && <JsonLd data={talentJsonLd(t)} />}
      <PublicHeader />
      <main className="mx-auto w-full max-w-[860px] space-y-4 px-4 py-8 sm:px-6 sm:py-12">
        <section
          className="rounded-[22px] border border-[var(--line)] p-5 sm:p-7"
          style={{ background: "linear-gradient(140deg, var(--mint) 0%, var(--surface) 70%)" }}
        >
          <p className="text-[14px] text-[var(--muted)]">Talent profile</p>
          <h1 className="mt-1 text-[30px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[38px]">{t.name}</h1>
          {t.role && <p className="mt-2 text-[18px] font-semibold sm:text-[20px]">{t.role}</p>}
          {facts.length > 0 && (
            <dl className="mt-4 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
              {facts.map(([k, v]) => (
                <div key={k} className="flex gap-2">
                  <dt className="text-[var(--muted)]">{k}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <a
            href="#contact"
            className="btn-press btn-press-fill focus-ring mt-5 inline-block rounded-[12px] px-5 py-[11px] text-[14px] font-bold"
          >
            Message {first}
          </a>
        </section>

        {(t.about || t.skills.length > 0) && (
          <section className={card}>
            {t.about && <p className="text-[15px] leading-relaxed whitespace-pre-line"><LinkedText text={t.about} /></p>}
            {t.skills.length > 0 && (
              <>
                <h2 className={`text-[15px] font-semibold ${t.about ? "mt-5" : ""}`}>Skills</h2>
                <ul className="mt-2.5 flex flex-wrap gap-2">
                  {t.skills.map((s) => (
                    <li key={s} className="rounded-full bg-[var(--mint)] px-3 py-1 text-[13px] font-semibold">
                      {s}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[12.5px] text-[var(--muted)]">Skills shown are ones {first}&apos;s resume backs up.</p>
              </>
            )}
          </section>
        )}

        {t.projects.length > 0 && (
          <section className={card}>
            <h2 className="text-[17px] font-semibold">Proof of work</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {t.projects.map((p, i) => (
                <article key={i} className="rounded-[16px] border border-[var(--line)] p-4">
                  {p.title && <h3 className="font-semibold">{p.title}</h3>}
                  {p.text && <p className="mt-1 text-[14px] text-body">{p.text}</p>}
                  {p.link && (
                    <a
                      href={p.link}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                      className="focus-ring mt-2 inline-flex items-center gap-1 text-[13px] font-semibold hover:underline"
                    >
                      Open <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {t.github && t.github.repos.length > 0 && (
          <section className={card}>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold">
              <Github className="h-4 w-4" aria-hidden="true" /> On GitHub
            </h2>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              Public repositories of{" "}
              <a
                href={`https://github.com/${t.github.username}`}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="font-semibold hover:underline"
              >
                @{t.github.username}
              </a>
              , the account {first}&apos;s resume links to.
            </p>
            <ul className="mt-3 divide-y divide-[var(--line)]">
              {t.github.repos.map((r) => (
                <li key={r.url} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
                  <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold hover:underline">
                    {r.name}
                  </a>
                  {r.language && <span className="text-[13px] text-[var(--muted)]">{r.language}</span>}
                  {r.stars > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[13px] text-[var(--muted)]">
                      <Star className="h-3 w-3" aria-hidden="true" /> {r.stars}
                    </span>
                  )}
                  {r.homepage && (
                    <a
                      href={r.homepage}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                      className="text-[13px] font-semibold hover:underline"
                    >
                      Live
                    </a>
                  )}
                  {r.description && <p className="w-full text-[14px] text-body">{r.description}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="contact" className={`${card} scroll-mt-24`}>
          <h2 className="text-[17px] font-semibold">Hiring? Message {first}</h2>
          <div className="mt-3">
            <TalentContactForm slug={t.slug} firstName={first} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
