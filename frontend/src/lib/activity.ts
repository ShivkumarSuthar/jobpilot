// What a signed-in person does in the web app, for Admin -> Users -> Activity (backend agent/activity.py).
// Screens opened + active time. A visit ends after 30 minutes without activity (as analytics tools count them);
// time counts only while this tab is in front AND the person moved, typed, scrolled or clicked in the last minute,
// so a forgotten tab adds nothing. Actions (score, tailor, upload...) are seen by the API itself, not sent from here.
// First-party (our own server), no cookies of its own, no page text, no query strings (the server strips them).

const SID_KEY = "aa_visit";
const VISIT_GAP_MS = 30 * 60_000;
// One beat a minute: visits are 30-minute windows, so a 30 s beat only doubled the requests.
const BEAT_MS = 60_000;
const IDLE_MS = 60_000;
// The most one beat may add, the same as the server's cap (backend activity.BEAT_MAX_S): a late timer
// (a busy tab) still counts its real time, up to here.
const BEAT_MAX_MS = 90_000;

type Pending = { event: string; page: string; detail?: string };

let pending: Pending[] = [];
let lastInput = Date.now();
let lastTick = Date.now();
let activeMs = 0;
let timer: number | null = null;

function newSid(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The current visit's id: shared by every tab of this browser (two tabs = one visit), renewed after 30 minutes
 *  without activity. */
function visitId(): string {
  const now = Date.now();
  try {
    const raw = localStorage.getItem(SID_KEY);
    const saved = raw ? (JSON.parse(raw) as { id: string; at: number }) : null;
    const id = saved && now - saved.at < VISIT_GAP_MS ? saved.id : newSid();
    localStorage.setItem(SID_KEY, JSON.stringify({ id, at: now }));
    return id;
  } catch {
    return newSid();
  }
}

function countActive(): void {
  const now = Date.now();
  const delta = now - lastTick;
  lastTick = now;
  if (document.visibilityState === "visible" && now - lastInput < IDLE_MS)
    activeMs += Math.min(delta, BEAT_MAX_MS);
}

function send(final = false): void {
  countActive();
  const seconds = Math.round(activeMs / 1000);
  if (!pending.length && seconds < 1) return;
  const body = JSON.stringify({
    client: "web",
    sid: visitId(),
    active_seconds: seconds,
    events: pending.slice(0, 30),
  });
  pending = pending.slice(30);
  activeMs = 0;
  try {
    // keepalive lets the last beat leave while the tab closes
    void fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body,
      keepalive: final,
    }).catch(() => {});
  } catch {
    /* analytics must never break the page */
  }
}

/** A screen was opened (route change). */
export function trackView(page: string): void {
  pending.push({ event: "view", page });
  lastInput = Date.now(); // opening a screen is activity
  if (pending.length >= 10) send();
}

/** A named moment the API can't see (a popup answered "Cancel", the payment window closed). Event names: lowercase
 *  letters, digits, _ . : - only; the server's MOMENT_LABELS has them in words. Sent at once: it often comes right
 *  before the person leaves, and some pages (the extension's pay page) don't run the tracker. */
export function trackMoment(event: string, detail = ""): void {
  if (typeof window === "undefined") return;
  pending.push({ event, page: location.pathname, detail: detail.slice(0, 80) });
  send();
}

/** Start counting; returns a stop function. Safe to call once per app mount. */
export function startActivity(): () => void {
  if (timer !== null || typeof window === "undefined") return () => {};
  const onInput = () => {
    lastInput = Date.now();
  };
  const onHide = () => {
    if (document.visibilityState === "hidden") send(true);
    else lastTick = Date.now(); // time away from the tab is not counted
  };
  const onLeave = () => send(true);
  const inputs = [
    "pointerdown",
    "keydown",
    "scroll",
    "mousemove",
    "touchstart",
  ] as const;
  inputs.forEach((e) =>
    window.addEventListener(e, onInput, { passive: true, capture: true }),
  );
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onLeave);
  lastTick = Date.now();
  timer = window.setInterval(() => send(), BEAT_MS);
  window.setTimeout(() => send(), 3_000); // the visit exists before the first action, not a minute later
  return () => {
    send(true);
    inputs.forEach((e) =>
      window.removeEventListener(e, onInput, { capture: true }),
    );
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onLeave);
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  };
}
