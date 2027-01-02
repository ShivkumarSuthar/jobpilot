/* How long ago a job was posted, when the source gives a real posting date.
   Greenhouse's date is the last *update* (an edit makes an old job look new), so it is treated as unknown.
   Keep in sync with backend/agent/trust.py, which ignores it for the same reason. */
import type { Job } from "./types";

const UNRELIABLE_DATE = new Set(["greenhouse"]);
export const FRESH_HOURS = 48;

export function postedHoursAgo(job: Pick<Job, "posted" | "source">, now = Date.now()): number | null {
  if (!job.posted || UNRELIABLE_DATE.has(job.source)) return null;
  const t = Date.parse(job.posted);
  if (Number.isNaN(t)) return null;
  return Math.max(0, (now - t) / 3_600_000);
}

export function isFresh(job: Pick<Job, "posted" | "source">): boolean {
  const h = postedHoursAgo(job);
  return h !== null && h <= FRESH_HOURS;
}

export function agoLabel(hours: number): string {
  if (hours < 1) return "Posted just now";
  if (hours < 24) return `Posted ${Math.round(hours)}h ago`;
  const d = Math.round(hours / 24);
  return `Posted ${d} day${d > 1 ? "s" : ""} ago`;
}

/** Today's date (YYYY-MM-DD) on this device. */
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Found by today's search (the daily run, or "Find jobs now" today): shown first, with a "New today" tag. */
export function isNewToday(job: Pick<Job, "fetched_at">): boolean {
  return !!job.fetched_at && job.fetched_at.slice(0, 10) === todayKey();
}

/** When we found a job whose post says no date: "Found 3d ago". */
export function foundShort(job: Pick<Job, "fetched_at">): string {
  const t = Date.parse((job.fetched_at || "").slice(0, 10));
  if (Number.isNaN(t)) return "";
  const d = Math.round((Date.parse(todayKey()) - t) / 86_400_000);
  return d < 1 ? "Found today" : d < 60 ? `Found ${d}d ago` : "";
}

/** Short, human "posted" text for lists: "3h ago", "12d ago". Never shows a raw ISO timestamp. */
export function postedShort(job: Pick<Job, "posted" | "source">, fallback = "—"): string {
  if (!job.posted) return fallback;
  const t = Date.parse(job.posted);
  if (Number.isNaN(t)) return job.posted; // already human text from the source, e.g. "3 days ago"
  if (UNRELIABLE_DATE.has(job.source)) return fallback;
  const h = Math.max(0, (Date.now() - t) / 3_600_000);
  if (h < 1) return "Just now";
  if (h < 24) return `${Math.round(h)}h ago`;
  const d = Math.round(h / 24);
  return d < 60 ? `${d}d ago` : new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
