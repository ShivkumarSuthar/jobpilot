import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm } from "@/components/AuthForm";
import { loadOAuthProviders } from "@/lib/oauth";
import { buildRouteMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/login", {
    title: "Log in",
    description: "Log in to ApplyAlter.",
    noindex: true,
  });
}

export default async function LoginPage() {
  const providers = await loadOAuthProviders();
  return (
    <Suspense>
      <AuthForm mode="login" initialProviders={providers} />
    </Suspense>
  );
}
