/* What a visitor typed into a free tool, kept in this browser while they sign up or log in, so the tool can
   fill itself back in and run the full check when they return (…?run=1). Cleared once the full result is shown,
   and dropped after a day: a resume shouldn't sit in localStorage longer than needed. */

const PREFIX = "aa:tool-draft:";
const TTL_MS = 24 * 60 * 60 * 1000;

export function saveDraft<T>(tool: string, data: T): void {
  try {
    localStorage.setItem(PREFIX + tool, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* storage full or blocked: the visitor just pastes again */
  }
}

export function loadDraft<T>(tool: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + tool);
    if (!raw) return null;
    const { at, data } = JSON.parse(raw) as { at: number; data: T };
    if (Date.now() - at > TTL_MS) {
      localStorage.removeItem(PREFIX + tool);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function clearDraft(tool: string): void {
  try {
    localStorage.removeItem(PREFIX + tool);
  } catch {
    /* ignore */
  }
}

/** True once, when the page was opened by the post-login redirect (…?run=1); removes the flag from the URL. */
export function takeRunFlag(): boolean {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  if (url.searchParams.get("run") !== "1") return false;
  url.searchParams.delete("run");
  window.history.replaceState(null, "", url.pathname + (url.search ? url.search : "") + url.hash);
  return true;
}

/** /signup or /login that comes back to this tool and runs it. */
export function unlockHref(kind: "signup" | "login", path: string): string {
  return `/${kind}?next=${encodeURIComponent(`${path}?run=1`)}`;
}
