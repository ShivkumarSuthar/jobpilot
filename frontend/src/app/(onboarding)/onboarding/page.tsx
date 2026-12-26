import type { Metadata } from "next";
import { AccessGate } from "@/components/AccessGate";
import { ActivityTracker } from "@/components/ActivityTracker";
import { OnboardingFlow } from "@/components/onboarding/OnboardingFlow";

export const metadata: Metadata = {
  title: "Set up your profile | ApplyAlter",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function OnboardingPage() {
  return (
    <AccessGate>
      <ActivityTracker />
      <OnboardingFlow />
    </AccessGate>
  );
}
