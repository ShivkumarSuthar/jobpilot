/* How the public pages read the backend. A page is built once and then handed out as it is; building it again costs
   server time (on 2027-01-01 Vercel paused the site because every page was rebuilt once a minute). So:
   - the backend calls /site-refresh after an admin saved something, and the pages are rebuilt on their next visit;
   - without that (no SITE_REFRESH_SECRET) a page is at most an hour old, with it a day. */
export const SITE_TAG = "site";
export const SITE_REVALIDATE = process.env.SITE_REFRESH_SECRET ? 86_400 : 3_600;
/** When the backend didn't answer: a page built without its data is tried again after this many seconds. */
const RETRY_SECONDS = 60;

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

/** GET a public backend path, kept until the next refresh. null = no answer (timeout, 5xx or "too many", tried twice).
 *  The second try asks for a short life on purpose: Next.js gives a page the shortest life of its fetches, so a page
 *  built while the backend was down isn't kept for a day. */
export async function siteFetch(path: string, timeoutMs = 10_000): Promise<Response | null> {
  for (const revalidate of [SITE_REVALIDATE, RETRY_SECONDS]) {
    if (revalidate === RETRY_SECONDS) await new Promise((r) => setTimeout(r, 150));
    try {
      const res = await fetch(`${BACKEND_URL}${path}`, {
        next: { revalidate, tags: [SITE_TAG] },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status < 500 && res.status !== 429) return res;
    } catch {
      // Timeout or connection hiccup (cold start, ECONNRESET).
    }
  }
  return null;
}
