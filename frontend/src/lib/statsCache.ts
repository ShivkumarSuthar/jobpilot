import { api } from "./api";
import type { Stats } from "./types";

/* The last /stats answer, shared by the parts of the app shell (top bar sparks, email banner, daily gift) so
   moving between pages doesn't ask again each time. Same freshness as the top bar: a minute, and any spend or
   purchase (COINS_EVENT) re-asks through statsNow(). Pages that show the figures themselves still call api.stats(). */
const FRESH_MS = 60_000;
let last: { at: number; value: Promise<Stats> } | null = null;

/** Always asks the server, and keeps the answer for statsFresh(). */
export function statsNow(): Promise<Stats> {
  const value = api.stats();
  const entry = { at: Date.now(), value };
  last = entry;
  // A failed answer is never kept: the next caller asks again.
  value.catch(() => {
    if (last === entry) last = null;
  });
  return value;
}

/** The kept answer if it is under a minute old, otherwise a new one. */
export function statsFresh(): Promise<Stats> {
  if (last && Date.now() - last.at < FRESH_MS) return last.value;
  return statsNow();
}
