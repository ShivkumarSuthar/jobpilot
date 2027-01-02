import { ArrowRight, Check, Clock, Laptop, Megaphone, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CareersApplyForm } from "@/components/CareersApplyForm";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { loadLandingConfig } from "@/lib/landingConfig";
import { buildRouteMetadata, fetchPublicBootstrap } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/careers", {
    title: "Careers at ApplyAlter · Remote & Flexible Roles",
    description:
      "Join ApplyAlter. Open role: Growth & Marketing Associate (Part-Time, Remote in India, flexible hours, negotiable ₹8,000–₹15,000/month stipend).",
  });
}

const MARKETING_ROLE = {
  id: "growth-marketing-associate",
  title: "Growth & Marketing Associate (Part-Time)",
  team: "Growth, Content & Community",
  location: "Remote (India)",
  commitment: "Part-time · Flexible (~12–18 hrs/week)",
  compensation: "₹8,000 – ₹15,000 / month · Negotiable",
  summary:
    "We built ApplyAlter to solve real job-search pain in India — honest AI-powered resume matching, ATS resume tailoring, recruiter discovery, and a live Chrome Web Store extension. Now we need someone practical who can put the product in front of job seekers without cheesy clickbait or auto-apply hype.",
  responsibilities: [
    "Create clear, real-product demos and short-form content (LinkedIn posts, Instagram Reels, YouTube Shorts, X threads) showing how match scoring, resume tailoring, and extension autofill work.",
    "Grow organic community reach across college placement groups, early-career communities, LinkedIn, and relevant Indian career forums — sustainably and without spam.",
    "Shape positioning for our Chrome extension and free public tools (ATS Resume Builder & Resume Score) so candidates actually understand why ApplyAlter is different.",
    "Collaborate on high-intent SEO guides, comparison posts, and landing copy based on real search queries job seekers type.",
    "Track simple weekly acquisition metrics (views, clicks, free signups, and Chrome Web Store installs) and double down on channels that convert.",
  ],
  requirements: [
    "Hands-on experience (or strong proof of work) growing a SaaS product, Chrome extension, creator page, newsletter, or campus/tech community.",
    "Strong sense of how Indian freshers, developers, and job seekers look for roles across LinkedIn, Naukri, Indeed, and YouTube.",
    "Clear, natural writing and storytelling — comfort with both concise English and relatable Hinglish short-form hooks is a big plus.",
    "Self-starter in a flexible part-time setup: you enjoy proposing an experiment, shipping content fast, and measuring what worked.",
  ],
  compensationNotes: [
    "Flexible part-time schedule (~12–18 hours/week) built around your classes, freelance gigs, or existing schedule — zero fixed 9-to-5 shift.",
    "Early-stage bootstrapped budget: base monthly stipend starts in the ₹8,000 – ₹15,000/month range (negotiable based on your weekly hours, skills, and ownership).",
    "Performance-linked incentives and scope growth as user traction and revenue expand.",
  ],
};

const HOW_WE_WORK = [
  {
    icon: Clock,
    title: "Flexible part-time hours",
    desc: "Around 12–18 hours a week on your own schedule. We care about consistency and shipped work, not time-tracking screenshots.",
  },
  {
    icon: Laptop,
    title: "100% remote (India)",
    desc: "Work from anywhere in India with lightweight async updates and direct founder collaboration.",
  },
  {
    icon: Wallet,
    title: "Honest & negotiable pay",
    desc: "We're upfront about our early-stage budget right on this page, open to discussing scope, and eager to reward real impact.",
  },
];

export default async function CareersPage() {
  const [{ contactEmail, operatorName }, boot] = await Promise.all([
    loadLandingConfig(),
    fetchPublicBootstrap(),
  ]);
  const base = boot?.global.resolved_base_url || SITE_URL;
  const brand = boot?.global.brand_name || operatorName || SITE.name;

  const jobPostingSchema = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: MARKETING_ROLE.title,
    description: `${MARKETING_ROLE.summary} Responsibilities: ${MARKETING_ROLE.responsibilities.join(" ")}`,
    datePosted: "2026-12-03",
    employmentType: "PART_TIME",
    jobLocationType: "TELECOMMUTE",
    applicantLocationRequirements: {
      "@type": "Country",
      name: "India",
    },
    hiringOrganization: {
      "@type": "Organization",
      name: brand,
      sameAs: base,
    },
    baseSalary: {
      "@type": "MonetaryAmount",
      currency: "INR",
      value: {
        "@type": "QuantitativeValue",
        minValue: 8000,
        maxValue: 15000,
        unitText: "MONTH",
      },
    },
    url: `${base}/careers`,
  };

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Careers", path: "/careers" }]} />
      <JsonLd data={jobPostingSchema} />
      <PublicHeader />

      <main className="flex-1">
        <section className="mx-auto max-w-4xl px-5 pt-12 pb-16 sm:pt-16 sm:pb-20">
          <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Careers at ApplyAlter</p>
          <h1 className="mt-3 text-[24px] leading-[1.12] font-semibold tracking-tight text-balance sm:text-4xl">
            Build the growth engine behind a cleaner way to job hunt
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-muted sm:text-lg">
            ApplyAlter is a lean, founder-built product helping candidates in India match better roles, tailor resumes
            without inventing fake experience, and reach recruiters directly. Right now, we&apos;re looking for one
            sharp marketing generalist to grow alongside the product.
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {HOW_WE_WORK.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="rounded-[20px] border border-border bg-surface p-5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-[12px] bg-surface-2 text-foreground">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <h2 className="mt-3 text-sm font-semibold">{title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold tracking-tight">Open position (1)</h2>
              <span className="text-xs font-medium text-muted">Actively reviewing applications</span>
            </div>

            <article
              id={MARKETING_ROLE.id}
              className="mt-4 rounded-[20px] border border-border bg-surface p-6 sm:p-8"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
                <div>
                  <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-muted uppercase">
                    <Megaphone className="h-3.5 w-3.5 text-accent" aria-hidden />
                    <span>{MARKETING_ROLE.team}</span>
                  </div>
                  <h3 className="mt-2 text-2xl font-semibold tracking-tight">{MARKETING_ROLE.title}</h3>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
                    <span className="rounded-full border border-border bg-background px-3 py-1">
                      {MARKETING_ROLE.location}
                    </span>
                    <span className="rounded-full border border-border bg-background px-3 py-1">
                      {MARKETING_ROLE.commitment}
                    </span>
                    <span className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-foreground">
                      {MARKETING_ROLE.compensation}
                    </span>
                  </div>
                </div>
                <a href="#apply" className={buttonClass("primary", "md")}>
                  Apply now <ArrowRight className="h-4 w-4" aria-hidden />
                </a>
              </div>

              <p className="mt-6 text-sm leading-relaxed text-muted sm:text-[15px]">{MARKETING_ROLE.summary}</p>

              <div className="mt-7 grid gap-7">
                <div>
                  <h4 className="text-base font-semibold">What you&apos;ll do</h4>
                  <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted">
                    {MARKETING_ROLE.responsibilities.map((item) => (
                      <li key={item} className="flex gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h4 className="text-base font-semibold">Who will enjoy this role</h4>
                  <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted">
                    {MARKETING_ROLE.requirements.map((item) => (
                      <li key={item} className="flex gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-[12px] border border-border bg-surface-2/50 p-4 sm:p-5">
                  <h4 className="text-sm font-semibold">Hours &amp; compensation (upfront)</h4>
                  <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-muted">
                    {MARKETING_ROLE.compensationNotes.map((item) => (
                      <li key={item} className="flex gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div id="apply" className="mt-8 border-t border-border pt-6">
                <h4 className="text-lg font-semibold">Interested? Apply directly</h4>
                <CareersApplyForm roleTitle={MARKETING_ROLE.title} fallbackEmail={contactEmail} />
              </div>
            </article>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-border bg-surface p-5 text-sm">
            <div>
              <p className="font-semibold">Want to see what you&apos;ll be marketing first?</p>
              <p className="mt-0.5 text-muted">
                Try the web app or Chrome extension so you can share specific ideas when applying.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link href="/features" className={buttonClass("secondary", "md")}>
                Explore features
              </Link>
              <Link href="/chrome-extension" className={buttonClass("secondary", "md")}>
                Chrome extension
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
