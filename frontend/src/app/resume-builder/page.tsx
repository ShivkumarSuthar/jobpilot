import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { ResumeBuilder } from "@/components/ResumeBuilder";
import { SiteFooter } from "@/components/SiteFooter";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/resume-builder", {
    title: "Free ATS resume builder",
    description:
      "Build an ATS-friendly resume with 3 recruiter-approved templates and live A4 preview without logging in. Sign up free to download PDFs and unlock AI resume review & market score.",
  });
}

export default function PublicResumeBuilderPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Free ATS Resume Builder", path: "/resume-builder" }]} />
      <PublicHeader active="builder" wide />
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2 py-4">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.7rem]">Build an ATS-ready resume</h1>
          <p className="text-xs text-muted sm:text-sm">
            Preview all 3 templates free without logging in. Sign up free to download PDF &amp; check Market Score.
          </p>
        </div>
        <ResumeBuilder mode="public" />
      </main>
      <SiteFooter wide />
    </div>
  );
}
