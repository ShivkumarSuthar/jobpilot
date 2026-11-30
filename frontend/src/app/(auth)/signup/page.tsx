import { Suspense } from "react";
import { AuthForm } from "@/components/AuthForm";
import { loadOAuthProviders } from "@/lib/oauth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign up" };

export default async function SignupPage() {
  const providers = await loadOAuthProviders();
  return (
    <Suspense>
      <AuthForm mode="signup" initialProviders={providers} />
    </Suspense>
  );
}
