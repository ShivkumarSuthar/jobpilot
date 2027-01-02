export type OAuthProvider = { id: string; name: string };

import { siteFetch } from "@/lib/siteFetch";

/** Preload configured OAuth providers on the server so /login and /signup render them immediately. */
export async function loadOAuthProviders(): Promise<OAuthProvider[] | null> {
  const res = await siteFetch("/api/auth/oauth/providers", 2000);
  if (!res?.ok) return null;
  const data = (await res.json()) as { providers?: OAuthProvider[] };
  return Array.isArray(data.providers) ? data.providers : null;
}
