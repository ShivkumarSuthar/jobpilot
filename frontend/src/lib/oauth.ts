export type OAuthProvider = { id: string; name: string };

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

/** Preload configured OAuth providers on the server so /login and /signup render them immediately. */
export async function loadOAuthProviders(): Promise<OAuthProvider[] | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/auth/oauth/providers`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { providers?: OAuthProvider[] };
    return Array.isArray(data.providers) ? data.providers : null;
  } catch {
    return null;
  }
}
