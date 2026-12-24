/** Remember the Role + City a visitor picked on /signup across email submit or Google OAuth redirect,
 *  so their dashboard immediately seeds real starter jobs from job_pool instead of opening empty. */

const KEY = "applyalter:signup-preview";

export interface SavedPreviewChoice {
  role: string;
  city: string;
  roleName?: string;
  cityName?: string;
  /** The visitor clicked this role / city chip (an auto-picked one seeds jobs but isn't saved as their search). */
  choseRole?: boolean;
  choseCity?: boolean;
  at: number;
}

export function savePreviewChoice(choice: Omit<SavedPreviewChoice, "at">) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...choice, at: Date.now() }));
  } catch {
    /* private browsing */
  }
}

export function readPreviewChoice(): SavedPreviewChoice | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPreviewChoice;
    if (!parsed?.role || !parsed?.at || Date.now() - parsed.at > 86_400_000) {
      localStorage.removeItem(KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPreviewChoice() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/* Tracks an in-flight starter-job seeding call so /dashboard waits cleanly instead of flashing QuickSetup. */
let activeSeed: Promise<unknown> | null = null;

export function setSeedingPromise(p: Promise<unknown> | null) {
  activeSeed = p;
  if (p) {
    p.finally(() => {
      if (activeSeed === p) activeSeed = null;
    });
  }
}

export function getSeedingPromise(): Promise<unknown> | null {
  return activeSeed;
}
