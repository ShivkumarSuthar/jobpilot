import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm } from "@/components/AuthForm";
import { loadOAuthProviders } from "@/lib/oauth";
import { buildRouteMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/signup", {
    title: "Join ApplyAlter",
    description: "Create a free ApplyAlter account.",
    noindex: true, // a form, not a search result; links from it are still followed
  });
}

export default async function SignupPage() {
  const providers = await loadOAuthProviders();
  return (
    <Suspense>
      <AuthForm mode="signup" initialProviders={providers} />
    </Suspense>
  );
}
