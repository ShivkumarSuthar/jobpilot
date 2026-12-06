import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicScore } from "@/components/PublicScore";
import { SiteFooter } from "@/components/SiteFooter";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-score", {
    title: "Free resume score",
    description:
      "See how your resume compares with what real job posts ask for your role and experience: a score out of 100, the skills in demand, and what to fix first. Free, nothing saved.",
  });
}

export default function ResumeScorePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Free Resume Score", path: "/resume-score" }]} />
      <PublicHeader active="score" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pt-10 pb-20">
        <div className="mx-auto max-w-2xl pb-8 text-center">
          <h1 className="text-[26px] leading-[1.12] font-semibold tracking-tight text-balance sm:text-4xl">What&apos;s your resume worth in today&apos;s market?</h1>
          <p className="mt-3 text-muted">
            We compare your resume with what recent job posts ask of someone with your role and experience, and tell you
            exactly what to fix. Free, in a few seconds.
          </p>
        </div>
        <PublicScore />
      </main>
      <SiteFooter />
    </div>
  );
}
