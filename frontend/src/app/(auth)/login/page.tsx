import { Suspense } from "react";
import { AuthForm } from "@/components/AuthForm";
import { loadOAuthProviders } from "@/lib/oauth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Log in" };

export default async function LoginPage() {
  const providers = await loadOAuthProviders();
  return (
    <Suspense>
      <AuthForm mode="login" initialProviders={providers} />
    </Suspense>
  );
}
