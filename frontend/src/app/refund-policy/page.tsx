import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { RefundPolicy } from "@/components/RefundPolicy";

export const metadata: Metadata = { title: "Refunds & Cancellation · JobPilot" };

export default function RefundPolicyPage() {
  return (
    <LegalPage title="Refunds, cancellation and delivery" updated="27 November 2026">
      <RefundPolicy />
    </LegalPage>
  );
}
