/* Send a browser crash to the backend so the admin hears about it (agent/errors.py). Fire and forget. */
const sent = new Set<string>();

export function reportError(error: Error & { digest?: string }) {
  const key = `${error.message}|${location.pathname}`;
  if (sent.has(key)) return; // once per page load
  sent.add(key);
  try {
    fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: (error.message || "Unknown error").slice(0, 500),
        stack: `${error.digest ? `digest ${error.digest}\n` : ""}${error.stack ?? ""}`.slice(0, 4000),
        page: location.pathname,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* reporting must never cause another error */
  }
}
