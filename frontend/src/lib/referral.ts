// Invite links (applyalter.in/?ref=CODE, backend agent/referral.py). The code is kept in this browser when someone
// arrives through a friend's link and sent once after they sign up, so it survives the sign-up form, Google login
// and phone verification. It is the visitor's own choice to follow a friend's link, so this isn't gated by the
// analytics consent (nothing is sent anywhere until they have an account).

const KEY = "applyalter:ref";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // a link opened over a month ago no longer counts

export function captureReferral(): void {
  if (typeof window === "undefined") return;
  try {
    const code = new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase() || "";
    if (!/^[A-Z0-9]{4,20}$/.test(code)) return;
    if (localStorage.getItem(KEY)) return; // the first friend's link wins
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* no storage: no invite */
  }
}

export async function sendReferral(send: (code: string) => Promise<unknown>): Promise<void> {
  if (typeof window === "undefined") return;
  let code = "";
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null") as { code?: string; at?: number } | null;
    if (!saved?.code) return;
    if (!saved.at || Date.now() - saved.at > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return;
    }
    code = saved.code;
  } catch {
    return;
  }
  try {
    await send(code);
    localStorage.removeItem(KEY); // saved, or the server said no (own code, old account): don't ask again
  } catch {
    /* offline or not signed in yet: try on the next page load */
  }
}
