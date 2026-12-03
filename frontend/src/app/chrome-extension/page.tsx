import { ArrowRight, Check, Download, Lock, Puzzle, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd, JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { buildRouteMetadata, buildSoftwareApplicationJsonLd } from "@/lib/seo";
import { CHROME_STORE_URL } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/chrome-extension", {
    title: "ApplyAlter Chrome Extension · Job Saver & Application Form Autofill",
    description:
      "Save jobs from LinkedIn, Naukri, Indeed, and company career sites, see your AI match score, and fill multi-step application forms from your profile in the Chrome side panel.",
  });
}

const SUPPORTED_FLOWS = [
  {
    name: "Job boards & portals",
    detail: "Reads open job posts on LinkedIn, Naukri, Indeed, and company career pages so you can save and score them in one click.",
  },
  {
    name: "ATS application forms",
    detail: "Fills empty fields on Greenhouse (including iframes), Lever, Ashby, Recruitee, Workday, SuccessFactors, iCIMS, Taleo, LinkedIn Easy Apply, and Indeed.",
  },
  {
    name: "Multi-step forms & saved answers",
    detail: "Attaches your tailored resume and cover letter PDFs, reuses your saved answers on repeat questions, and optionally drafts AI answers for open questions.",
  },
  {
    name: "Human always in control",
    detail: "Never clicks Submit or Next, never creates accounts or reads passwords, and leaves personal questions (gender, caste, DOB, religion) for you.",
  },
];

const INSTALL_STEPS = [
  "Download the ApplyAlter extension ZIP and extract it to an applyalter-extension folder containing manifest.json.",
  "Open chrome://extensions in Chrome (or Edge / Brave) and enable Developer mode in the top-right corner.",
  "Click Load unpacked, select the extracted folder, pin ApplyAlter from the puzzle icon, and sign in to ApplyAlter in the same browser.",
];

const STORE_STEPS = [
  "Click Add to Chrome to install ApplyAlter directly from the official Chrome Web Store.",
  "Pin ApplyAlter from your browser's puzzle icon and sign in to your ApplyAlter account in the same browser.",
  "Open any job post on LinkedIn, Naukri, Indeed, Greenhouse, Lever, or Workday and click the ApplyAlter icon to open the side panel.",
];

export default function ChromeExtensionPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Chrome extension", path: "/chrome-extension" }]} />
      <JsonLd
        data={buildSoftwareApplicationJsonLd({
          name: "ApplyAlter Chrome Extension",
          path: "/chrome-extension",
          operatingSystem: "Chrome, Edge, Brave",
          installUrl: CHROME_STORE_URL || undefined,
          description:
            "Manifest V3 Chrome extension side panel for saving jobs and filling multi-step application forms.",
        })}
      />
      <PublicHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-14 sm:pt-16 sm:pb-20">
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Chrome extension</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
              Save jobs and fill application forms right beside the job post
            </h1>
            <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
              The ApplyAlter Manifest V3 side panel brings match scores, tailored resume PDFs, recruiter contacts, and
              profile-based form filling directly into Chrome, Edge, and Brave.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {CHROME_STORE_URL ? (
                <a href={CHROME_STORE_URL} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "lg")}>
                  <Puzzle className="h-4 w-4" aria-hidden /> Add to Chrome (Web Store)
                </a>
              ) : (
                <a href="/extension/download" download className={buttonClass("primary", "lg")}>
                  <Download className="h-4 w-4" aria-hidden /> Download extension (.zip)
                </a>
              )}
              <Link href="/signup" className={buttonClass("secondary", "lg")}>
                Create free account <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
            <p className="mt-3 text-xs text-muted">
              {CHROME_STORE_URL
                ? "Live on the Chrome Web Store · free to install · uses your ApplyAlter web login · works on Chrome 120+, Edge, and Brave"
                : "Free to install · uses your ApplyAlter web login cookie · works on Chrome 120+, Edge, and Brave"}
            </p>
          </div>

          <div className="mt-14 grid gap-5 md:grid-cols-2">
            {SUPPORTED_FLOWS.map((item) => (
              <div key={item.name} className="card p-6">
                <h2 className="text-base font-semibold">{item.name}</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{item.detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-10 rounded-2xl border border-border bg-surface p-6 sm:p-7">
            <h2 className="text-lg font-semibold">
              {CHROME_STORE_URL ? "Get started in 3 steps" : "Manual install steps (while Web Store listing is under review)"}
            </h2>
            <ol className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
              {(CHROME_STORE_URL ? STORE_STEPS : INSTALL_STEPS).map((step, idx) => (
                <li key={step} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-surface p-6">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4" aria-hidden />
                <h2 className="text-base font-semibold">Privacy &amp; permissions transparency</h2>
              </div>
              <ul className="mt-3 space-y-2 text-sm text-muted">
                <li className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                  <span>Acts only on the open tab when you open the side panel or click Fill this form.</span>
                </li>
                <li className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                  <span>Never reads browsing history, background tabs, or passwords on other websites.</span>
                </li>
                <li className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                  <span>
                    Full details in the{" "}
                    <Link href="/privacy" className="font-semibold text-foreground underline underline-offset-2">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </li>
              </ul>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-6">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" aria-hidden />
                <h2 className="text-base font-semibold">Color-coded review before you submit</h2>
              </div>
              <ul className="mt-3 space-y-2 text-sm text-muted">
                <li>
                  <b className="text-foreground">Green outline:</b> filled from your Apply profile (name, phone, notice
                  period, CTC, links).
                </li>
                <li>
                  <b className="text-foreground">Blue outline:</b> filled from your previously saved form answers.
                </li>
                <li>
                  <b className="text-foreground">Purple outline:</b> optional AI answer written from your resume when you
                  click Write with AI.
                </li>
              </ul>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
