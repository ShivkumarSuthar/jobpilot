import { ArrowRight, Check, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { Url } from "@/components/Url";
import { loadLandingConfig } from "@/lib/landingConfig";
import { buildRouteMetadata, fetchPublicBootstrap } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/about", {
    title: "About ApplyAlter: who built it and why",
    description:
      "ApplyAlter was founded in December 2026 by Shivkumar Suthar to help job seekers in India stand out in an AI-filtered hiring market. Our story and principles.",
  });
}

/* Used only until the founder and founding date are filled in Admin → SEO (which also feeds the Organization schema). */
const FALLBACK_FOUNDER = "Shivkumar Suthar";
const FALLBACK_FOUNDED = "2026-12";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12" → "December 2026", "2026" → "2026". */
function foundedLabel(raw: string): string {
  const [y, m] = raw.split("-");
  const month = MONTHS[Number(m) - 1];
  return month ? `${month} ${y}` : y;
}

/** A readable name for a profile link: linkedin.com → LinkedIn. */
function profileLabel(url: string): string {
  const host = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0].toLowerCase();
  const known: Record<string, string> = {
    "linkedin.com": "LinkedIn",
    "in.linkedin.com": "LinkedIn",
    "instagram.com": "Instagram",
    "x.com": "X",
    "twitter.com": "X",
    "youtube.com": "YouTube",
    "github.com": "GitHub",
    "facebook.com": "Facebook",
    "chromewebstore.google.com": "Chrome Web Store",
    "chrome.google.com": "Chrome Web Store",
  };
  return known[host] ?? host;
}

const PROBLEM = [
  {
    title: "Software reads your resume first",
    body: "Many companies sort applications with an applicant tracking system before a person looks at them. A resume that doesn't use the words the job asks for, or that the software can't read, can be skipped without anyone seeing it.",
  },
  {
    title: "Every opening gets flooded",
    body: "AI tools make it easy to send a hundred applications in an afternoon, so recruiters now get far more of them, and many look the same. Sending more stopped being the answer.",
  },
  {
    title: "Not every post is real",
    body: "Old listings that were never taken down, roles that were already filled, and “offers” that ask for a registration fee all cost a job seeker the one thing they can't get back: time.",
  },
];

const DOES = [
  "Finds fresh openings every morning and keeps the ones that fit your skills, experience and city.",
  "Shows how well a job fits your resume before you spend time on it, with the skills you have and the ones you're missing.",
  "Rewrites your resume for one job at a time, using only what is already true in it.",
  "Writes the cover letter and a short note to the recruiter, and finds who to send it to.",
  "Fills the long application form in the Chrome extension, for you to check.",
  "Reminds you to follow up, and keeps every application in one place.",
];

const NEVER = [
  "Invent skills, companies, numbers or experience on your resume.",
  "Apply, submit a form or send a message without you pressing the button.",
  "Log in to your Naukri or LinkedIn account.",
  "Sell or share your resume. You can export your data or delete your account at any time.",
  "Lock you into a subscription. Spark packs are one-time payments and nothing renews.",
];

const FOR_WHO = [
  { title: "Freshers", body: "Who need their first call and don't know what recruiters look for yet." },
  { title: "Experienced people", body: "Who are switching jobs and want their real work to show up for each role." },
  { title: "Career switchers", body: "Who need to show how what they did before fits the job they want next." },
  { title: "Remote job seekers", body: "Looking for remote roles open to people in India." },
];

export default async function AboutPage() {
  const [{ operatorName, contactEmail, operatorAddress, teamMembers }, boot] = await Promise.all([
    loadLandingConfig(),
    fetchPublicBootstrap(),
  ]);
  const base = boot?.global.resolved_base_url || SITE_URL;
  const org = (boot?.global.organization_graph ?? []).find((n) => n["@type"] === "Organization") as
    | { founder?: { name?: string; "@id"?: string }; foundingDate?: string; sameAs?: string[] }
    | undefined;

  const teamFounders = teamMembers.filter((m) => /founder/i.test(m.role));
  const founder = org?.founder?.name || teamFounders[0]?.name || FALLBACK_FOUNDER;
  const founderNames = teamFounders.length > 0 ? teamFounders.map((m) => m.name).join(" & ") : founder;
  const founderStatLabel = teamFounders.length > 1 ? "Founders" : "Founder";
  const founded = foundedLabel(org?.foundingDate || FALLBACK_FOUNDED);
  const year = (org?.foundingDate || FALLBACK_FOUNDED).slice(0, 4);
  // the founder's author page, when Admin has an author with the same name
  const founderPage = org?.founder?.["@id"]?.replace(/#person$/, "").replace(base, "") || null;
  const profiles = (org?.sameAs ?? []).filter((u) => /^https?:\/\//i.test(u));

  const faq = [
    {
      q: "Who made ApplyAlter?",
      a: `ApplyAlter was founded by ${founderNames} in ${founded}. It is built and run in India.`,
    },
    {
      q: "Why was ApplyAlter built?",
      a: "It began as a tool to help two friends who were applying for jobs and getting no calls back. The same problems turned out to be common: resumes filtered out by software, openings flooded with applications, and fake or old job posts. ApplyAlter was built to help job seekers stand out in that market with fewer, better applications.",
    },
    {
      q: "Is ApplyAlter a recruitment agency?",
      a: "No. ApplyAlter does not hire for companies or charge employers. It is a tool for job seekers: it helps you find jobs, prepare each application and reach the right person. You apply yourself.",
    },
    {
      q: "Can ApplyAlter guarantee me a job?",
      a: "No tool can, and we don't claim to. ApplyAlter helps your application get read by making it match the job honestly and reach a real person. The interview and the offer are still yours to win.",
    },
  ];

  const operatorCard = (
    <div className="rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6 sm:p-7">
      <h2 className="text-[13px] font-semibold tracking-[0.14em] text-muted uppercase">Operator &amp; contact</h2>
      <dl className="mt-4 grid gap-x-6 gap-y-3 text-[15px] sm:grid-cols-[120px_1fr]">
        <dt className="text-muted">Operator</dt>
        <dd className="font-medium">{operatorName || "ApplyAlter"}</dd>
        <dt className="text-muted">Support</dt>
        <dd>
          {contactEmail ? (
            <a href={`mailto:${contactEmail}`} className="font-medium underline underline-offset-2">
              <Url text={contactEmail} />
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
      {teamMembers.length > 0 && profiles.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2">
          {profiles.map((u) => (
            <a
              key={u}
              href={u}
              target="_blank"
              rel="noopener noreferrer me"
              className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13.5px] font-semibold transition hover:border-[var(--border-strong)]"
            >
              {profileLabel(u)} ↗
            </a>
          ))}
        </div>
      )}
      <p className="mt-5 text-[14px] leading-[1.6] text-[var(--muted)]">
        Have feedback or found something wrong?{" "}
        <Link href="/contact" className="font-semibold text-foreground underline underline-offset-2">
          write to us
        </Link>
        .
      </p>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "About", path: "/about" }]} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "AboutPage",
          "@id": `${base}/about#page`,
          url: `${base}/about`,
          name: "About ApplyAlter",
          inLanguage: "en-IN",
          about: { "@id": `${base}/#org` },
          mainEntity: { "@id": `${base}/#org` },
          isPartOf: { "@id": `${base}/#website` },
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <PublicHeader />

      <main id="main-content" className="flex-1">
        {/* Intro */}
        <section className="mx-auto max-w-4xl px-5 pt-12 pb-12 sm:pt-16 sm:pb-16">
          <p className="text-[13px] font-semibold tracking-[0.16em] text-muted uppercase">About ApplyAlter</p>
          <h1 className="mt-3 text-[34px] leading-[1.08] font-bold tracking-tight text-balance sm:text-[52px] sm:leading-[1.04]">
            Built to help job seekers stand out when AI is reading first
          </h1>
          <p className="mt-5 max-w-[680px] text-[17px] leading-[1.65] text-pretty text-body sm:text-[19px]">
            ApplyAlter is an AI-powered job assistant for people in India, on the web and as a Chrome extension. It
            helps you check if a job fits, improve your resume honestly for each role, fill forms fast, and see who to
            contact. You stay in charge of every application.
          </p>

          <dl className="mt-9 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [founderStatLabel, founderNames],
              ["Started", founded],
              ["Built in", "India"],
              ["Made for", "Job seekers"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
                <dt className="text-[12.5px] text-[var(--muted)]">{k}</dt>
                <dd className="mt-1 text-[15px] font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Story */}
        <section aria-labelledby="story" className="bg-[var(--surface)] px-5 py-14 sm:py-20">
          <div className="mx-auto max-w-4xl">
            <h2 id="story" className="text-[30px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
              How it started
            </h2>
            <div className="mt-6 max-w-[680px] space-y-5 text-[16.5px] leading-[1.75] text-body">
              <p>
                ApplyAlter didn&apos;t start as a company. {founder} built the first version in {year} for two friends who
                were looking for jobs. They were doing everything they had been told to do: applying every day, to dozens
                of openings, on every job site. The calls weren&apos;t coming.
              </p>
              <p>
                Looking closely at what was going wrong, the same few problems kept showing up. Their resumes didn&apos;t use
                the words each job asked for. Some of the posts they applied to were old, already filled, or not real. And
                even when an application was right for the role, nobody at the company knew it had arrived.
              </p>
              <p>
                None of this was about talent. It was about how hiring works now. So the tool was built around fixing
                exactly those things, one application at a time, and it became ApplyAlter: something any job seeker in
                India can use.
              </p>
            </div>
          </div>
        </section>

        {/* The market */}
        <section aria-labelledby="market" className="px-5 py-14 sm:py-20">
          <div className="mx-auto max-w-4xl">
            <h2 id="market" className="text-[30px] leading-[1.1] font-bold tracking-tight text-balance sm:text-[40px]">
              Why job searching feels harder now
            </h2>
            <p className="mt-4 max-w-[680px] text-[16.5px] leading-[1.7] text-body">
              AI changed both sides of hiring. Companies use software to sort applications, and applicants use AI to send
              more of them. A good candidate can get lost in between.
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {PROBLEM.map((p) => (
                <div key={p.title} className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6">
                  <h3 className="text-[17px] font-bold">{p.title}</h3>
                  <p className="mt-2 text-[15px] leading-[1.6] text-body">{p.body}</p>
                </div>
              ))}
            </div>
            <p className="mt-8 max-w-[680px] text-[16.5px] leading-[1.7] text-body">
              ApplyAlter&apos;s answer is the opposite of sending more: <b>fewer applications, each one better.</b> Find the
              jobs that really fit, make the resume match the job honestly, skip the posts that waste your time, and get your
              name in front of a real person.
            </p>
          </div>
        </section>

        {/* What it does / never does */}
        <section aria-labelledby="principles" className="bg-[var(--surface)] px-5 py-14 sm:py-20">
          <div className="mx-auto max-w-4xl">
            <h2 id="principles" className="text-[30px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
              What ApplyAlter does, and what it never does
            </h2>
            <div className="mt-8 grid gap-4 lg:grid-cols-2">
              <div className="rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6 sm:p-7">
                <h3 className="text-[17px] font-bold">What it does for you</h3>
                <ul className="mt-4 space-y-3 text-[15px] leading-[1.6] text-body">
                  {DOES.map((d) => (
                    <li key={d} className="flex gap-2.5">
                      <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6 sm:p-7">
                <h3 className="text-[17px] font-bold">What it will never do</h3>
                <ul className="mt-4 space-y-3 text-[15px] leading-[1.6] text-body">
                  {NEVER.map((d) => (
                    <li key={d} className="flex gap-2.5">
                      <X className="mt-1 h-4 w-4 shrink-0 text-[var(--danger)]" aria-hidden />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Who it's for */}
        <section aria-labelledby="who" className="px-5 py-14 sm:py-20">
          <div className="mx-auto max-w-4xl">
            <h2 id="who" className="text-[30px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
              Who it&apos;s for
            </h2>
            <p className="mt-4 max-w-[680px] text-[16.5px] leading-[1.7] text-body">
              Anyone in India applying for tech or office roles who is sending applications and not hearing back.
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {FOR_WHO.map((w) => (
                <div key={w.title} className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6">
                  <h3 className="text-[17px] font-bold">{w.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-[1.6] text-body">{w.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Team / Founder + operator */}
        <section aria-labelledby="team" className="bg-[var(--surface)] px-5 py-14 sm:py-20">
          {teamMembers.length > 0 ? (
            <div className="mx-auto max-w-4xl space-y-6">
              <div>
                <h2 id="team" className="text-[13px] font-semibold tracking-[0.14em] text-muted uppercase">
                  Founders &amp; team
                </h2>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {teamMembers.map((m) => {
                    const initials = m.name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase())
                      .join("");
                    const links: { label: string; href: string }[] = [];
                    if (m.linkedin_url) links.push({ label: "LinkedIn", href: m.linkedin_url });
                    if (m.x_url) links.push({ label: "X", href: m.x_url });
                    const isFounderAuthor =
                      Boolean(founderPage) && m.name.trim().toLowerCase() === founder.trim().toLowerCase();
                    return (
                      <div key={m.id} className="rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6 sm:p-7">
                        <div className="flex items-center gap-4">
                          <span
                            aria-hidden="true"
                            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--deep)] text-[18px] font-bold text-white"
                          >
                            {initials || "AA"}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[19px] font-bold">
                              {isFounderAuthor && founderPage ? (
                                <Link href={founderPage} className="hover:underline">
                                  {m.name}
                                </Link>
                              ) : (
                                m.name
                              )}
                            </p>
                            <p className="text-[14px] text-[var(--muted)]">{m.role}</p>
                          </div>
                        </div>
                        {m.bio && <p className="mt-4 text-[15px] leading-[1.65] text-body">{m.bio}</p>}
                        {(links.length > 0 || m.email) && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            {links.map((l) => (
                              <a
                                key={l.href}
                                href={l.href}
                                target="_blank"
                                rel="noopener noreferrer me"
                                className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13.5px] font-semibold transition hover:border-[var(--border-strong)]"
                              >
                                {l.label} ↗
                              </a>
                            ))}
                            {m.email && (
                              <a
                                href={`mailto:${m.email}`}
                                className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13.5px] font-semibold transition hover:border-[var(--border-strong)]"
                              >
                                Email
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {operatorCard}
            </div>
          ) : (
          <div className="mx-auto grid max-w-4xl gap-4 lg:grid-cols-2">
            <div className="rounded-[22px] border border-[var(--line)] bg-[var(--background)] p-6 sm:p-7">
              <h2 id="team" className="text-[13px] font-semibold tracking-[0.14em] text-muted uppercase">
                Founder
              </h2>
              <div className="mt-4 flex items-center gap-4">
                <span
                  aria-hidden="true"
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--deep)] text-[18px] font-bold text-white"
                >
                  {founder
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase())
                    .join("")}
                </span>
                <div className="min-w-0">
                  <p className="text-[19px] font-bold">
                    {founderPage ? (
                      <Link href={founderPage} className="hover:underline">
                        {founder}
                      </Link>
                    ) : (
                      founder
                    )}
                  </p>
                  <p className="text-[14px] text-[var(--muted)]">Founder, ApplyAlter · since {founded}</p>
                </div>
              </div>
              <p className="mt-5 text-[15px] leading-[1.65] text-body">
                {founder} started ApplyAlter to help friends get past the filters and in front of a real person, and keeps
                building it around one idea: help job seekers stand out in today&apos;s AI-driven hiring market without pretending to be
                someone they aren&apos;t.
              </p>
              {profiles.length > 0 && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {profiles.map((u) => (
                    <a
                      key={u}
                      href={u}
                      target="_blank"
                      rel="noopener noreferrer me"
                      className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13.5px] font-semibold transition hover:border-[var(--border-strong)]"
                    >
                      {profileLabel(u)} ↗
                    </a>
                  ))}
                </div>
              )}
            </div>

            {operatorCard}
          </div>
          )}
        </section>

        {/* FAQ */}
        <section aria-labelledby="about-faq" className="px-5 py-14 sm:py-20">
          <div className="mx-auto max-w-4xl">
            <h2 id="about-faq" className="text-[30px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
              Questions about ApplyAlter
            </h2>
            <div className="mt-8 divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {faq.map((f) => (
                <div key={f.q} className="py-5">
                  <h3 className="text-[17px] font-bold">{f.q}</h3>
                  <p className="mt-2 text-[15px] leading-[1.65] text-body">{f.a}</p>
                </div>
              ))}
            </div>

            <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link href="/signup" className={buttonClass("primary", "lg")}>
                Start free <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href="/how-it-works" className={buttonClass("secondary", "lg")}>
                See how it works
              </Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
