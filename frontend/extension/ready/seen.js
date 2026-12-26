/* Jobs already looked at. Kept only in this browser, 90 days, as id -> time: no titles, nothing sent to the server. */
const KEEP_MS = 90 * 86400_000;
const MAX = 5000;

const store = () => `applyalterReadySeen:${state.me?.id ?? 0}`; // two people can share one browser

export async function seenJobs() {
  const key = store();
  return (await chrome.storage.local.get(key))[key] || {};
}

export function prune(seen, now = Date.now()) {
  return Object.fromEntries(Object.entries(seen).filter(([, t]) => now - t < KEEP_MS).sort((a, b) => b[1] - a[1]).slice(0, MAX));
}

export async function markSeen(key) {
  const seen = prune({ ...(await seenJobs()), [key]: Date.now() });
  await chrome.storage.local.set({ [store()]: seen });
  return seen;
}

/* The same key for a job wherever it is met: LinkedIn puts a new query string on every link. */
export function jobKey(url) {
  const id = (/linkedin\.com\/jobs\/view\/(?:[^/?#]*?-)?(\d{6,})/.exec(url || "") || /linkedin\.com\/.*[?&]currentJobId=(\d{6,})/.exec(url || "") || [])[1];
  return id ? `li:${id}` : (url || "").split("#")[0].replace(/\/$/, "").toLowerCase();
}
