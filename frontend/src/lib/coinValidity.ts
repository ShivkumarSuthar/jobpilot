/* How long coins stay valid, as the admin set it (Admin -> Coins; backend coins.config signup_days and
   purchase_days). 0 days = the coins never expire. */

/** "1 year", "2 years", "30 days", "1 day". */
export function duration(days: number): string {
  if (days > 0 && days % 365 === 0) return `${days / 365} year${days === 365 ? "" : "s"}`;
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** "never expire" or "valid for 30 days". */
export function validity(days: number | undefined): string {
  return days && days > 0 ? `valid for ${duration(days)}` : "never expire";
}

/** coin_lots.expires_at of a lot that never expires (backend coins.NEVER); the user's lots send null instead. */
export const NEVER_PREFIX = "9999-";

export const neverExpires = (expiresAt: string | null | undefined) => !expiresAt || expiresAt.startsWith(NEVER_PREFIX);
