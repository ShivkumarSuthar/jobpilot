import { ArrowRight, Check, Coins, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { duration } from "@/lib/coinValidity";
import { CustomAmountStrip, PaymentsClosedNote, STARTING_PRICE_NOTE } from "@/components/PricingExtras";
import { loadLandingConfig } from "@/lib/landingConfig";
import { buildRouteMetadata } from "@/lib/seo";
import { sparks } from "@/lib/sparks";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/pricing", {
    title: "Pricing · Pay-As-You-Use Spark Packs (No Subscription)",
    description:
      "Start free with welcome sparks. Job discovery, application tracking, and profile-based form filling are free. Buy one-time UPI/card spark packs when you need more AI actions.",
  });
}

const PRICING_FAQS = [
  {
    q: "Is there any monthly subscription or auto-renewal?",
    a: "No. Every spark pack is a one-time payment via Razorpay (UPI, cards, netbanking). Nothing renews automatically.",
  },
  {
    q: "What is always free on ApplyAlter?",
    a: "Daily job search, the application tracker, follow-up reminders, saved results, the Apply profile, and filling forms from your Apply profile or saved answers never cost sparks.",
  },
  {
    q: "What happens if an AI generation fails?",
    a: "If an AI action fails, the sparks spent on that action are automatically returned to your balance.",
  },
  {
    q: "Can I get a refund if I change my mind?",
    a: "No. Spark packs are not refundable once bought, used or unused. Try the AI features first with your free welcome sparks. If a payment was taken but the sparks weren't added, or you were charged twice, we add the sparks or refund that payment.",
  },
];

export default async function PricingPage() {
  const { plans, custom, billing, billingEnabled, interviewPrepEnabled } = await loadLandingConfig();
  const paidDays = Number(billing.purchase_days) || 0;

  const rateEntries = Object.entries(billing.rates).filter(
    ([key]) => interviewPrepEnabled || (key !== "interview_prep" && key !== "mock_interview"),
  );

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Pricing", path: "/pricing" }]} />
      <PublicHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-14 sm:pt-16 sm:pb-20">
          <div className="anim-enter mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Pricing</p>
            <h1 className="mt-3 text-[24px] leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
              Start free. Pay only for the AI actions you use.
            </h1>
            <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
              Every verified new account gets <b>{billing.signup_coins} welcome sparks</b>. Searching jobs, tracking
              applications, and filling forms from your profile are always free.
              {billingEnabled ? " Buy a one-time spark pack via UPI, card, or netbanking when you need more." : ""}
            </p>
          </div>

          <PaymentsClosedNote billing={billing} billingEnabled={billingEnabled} className="mx-auto mt-8 max-w-3xl" />

          <div className="anim-stagger mt-12 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {plans.map((p) => (
              <div
                key={p.name}
                className={`card-hover relative flex flex-col rounded-[16px] p-7 ${
                  p.featured
                    ? "border-2 border-foreground bg-surface shadow-[var(--shadow-lg)]"
                    : "border border-border bg-surface"
                }`}
              >
                {p.featured && (
                  <span className="absolute -top-3 left-7 rounded-full bg-foreground px-3 py-1 text-[11px] font-semibold text-background">
                    Most popular
                  </span>
                )}
                <h2 className="text-lg font-semibold">{p.name}</h2>
                <p className="mt-1 text-sm text-muted">{p.tag}</p>
                <p className="mt-5 flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tracking-tight">{p.price}</span>
                  <span className="text-sm text-muted">/ {p.per}</span>
                </p>
                <ul className="mt-6 flex-1 space-y-2.5 border-t border-border pt-6 text-sm">
                  {p.points.map((pt) => (
                    <li key={pt} className="flex gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
                <Link href="/signup" className={buttonClass(p.featured ? "primary" : "secondary", "lg", "mt-8 w-full")}>
                  {p.cta}
                </Link>
              </div>
            ))}
          </div>

          <CustomAmountStrip custom={custom} billingEnabled={billingEnabled} className="mt-5" />

          <div data-reveal="" className="mt-14 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <div className="card p-6 sm:p-7">
              <div className="flex items-center gap-2.5">
                <Coins className="h-5 w-5" aria-hidden />
                <h2 className="text-lg font-semibold">Sparks per AI action</h2>
              </div>
              <p className="mt-1.5 text-sm text-muted">
                You only spend sparks when you explicitly run an AI action. Failed AI calls are refunded automatically. {STARTING_PRICE_NOTE}
              </p>
              <div className="mt-5 divide-y divide-border text-sm">
                {rateEntries.map(([key, cost]) => (
                  <div key={key} className="flex items-center justify-between py-2.5">
                    <span className="text-foreground">{billing.labels[key] ?? key}</span>
                    <span className="font-mono text-xs font-semibold">
                      {sparks(cost)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card flex flex-col justify-between p-6 sm:p-7">
              <div>
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-5 w-5" aria-hidden />
                  <h2 className="text-lg font-semibold">Clear payment &amp; refund rules</h2>
                </div>
                <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-muted">
                  <li>
                    <b className="text-foreground">Validity:</b>{" "}
                    {paidDays > 0
                      ? `Purchased sparks are valid for ${duration(paidDays)} from purchase.`
                      : "Purchased sparks do not expire."}
                  </li>
                  <li>
                    <b className="text-foreground">No refunds:</b> spark packs are final once bought. Only a payment
                    that went wrong (money taken but no sparks, or charged twice) is refunded.
                  </li>
                  <li>
                    <b className="text-foreground">Payment methods:</b> UPI, debit/credit cards, and netbanking via
                    Razorpay.
                  </li>
                </ul>
              </div>
              <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-5 text-sm">
                <Link href="/refund-policy" className="font-semibold underline underline-offset-4">
                  Refunds &amp; cancellation policy
                </Link>
                <Link href="/terms" className="font-semibold underline underline-offset-4">
                  Terms of Service
                </Link>
              </div>
            </div>
          </div>

          <div data-reveal="" className="mt-14">
            <h2 className="text-2xl font-semibold tracking-tight">Pricing questions</h2>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {PRICING_FAQS.map((item) => (
                <div key={item.q} className="rounded-[16px] border border-border bg-surface p-5">
                  <h3 className="text-sm font-semibold">{item.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{item.a}</p>
                </div>
              ))}
            </div>
            <div className="mt-8 text-center">
              <Link href="/signup" className={buttonClass("primary", "lg")}>
                Create free account <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>
        </section>

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: PRICING_FAQS.map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: f.a },
              })),
            }),
          }}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
