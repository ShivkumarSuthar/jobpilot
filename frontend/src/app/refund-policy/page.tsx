import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { LegalPage } from "@/components/LegalPage";
import { RefundPolicy } from "@/components/RefundPolicy";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/refund-policy", {
    title: "Refunds & Cancellation",
    description: "Refunds and cancellation policy for ApplyAlter.",
  });
}

export default function RefundPolicyPage() {
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: "Refunds & Cancellation", path: "/refund-policy" }]} />
      <LegalPage title="Refunds, cancellation and delivery" updated="30 November 2026">
        <RefundPolicy />
      </LegalPage>
    </>
  );
}
