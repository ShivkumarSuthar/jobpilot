/* Small things every part of Auto apply uses. The rest of the panel (panel.js) is a normal script, so its functions
   (confirmModal, toast, needSparks, noteAccount...) and `state` can be used here by name. */
export const site = () => state.baseUrl;

const CLASSES = { main: "pri-btn", "": "sec-btn", text: "sec-btn sm" };
export function el(tag, props = {}, ...kids) {
  const { aria, ...rest } = props;
  if (tag === "button") Object.assign(rest, { type: "button", className: CLASSES[rest.className || ""] ?? rest.className });
  const n = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(aria || {})) n.setAttribute(k === "role" ? "role" : `aria-${k}`, v);
  n.append(...kids.flat().filter((k) => k != null && k !== false && k !== ""));
  return n;
}
export const link = (text, url, className = "link") => el("a", { href: /^https?:\/\//i.test(url || "") ? url : "#", target: "_blank", rel: "noopener noreferrer", className, textContent: text });
export const sparks = (n) => (n === 1 ? "1 spark" : `${n} sparks`);

/* status 0 = no answer at all: the work may still be running on the server, so nothing is assumed about it. */
export class CallError extends Error {
  constructor(message, status, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/* Something the user can fix, said in a popup like a server's answer (any other Error is our bug and is reported). */
export const cant = (message) => new CallError(message, 400);

const CALM = "Our server is under heavy load right now. Please try again in a minute.";

/* Not panel.js's api(): the queue has to know "no answer" from "refused", and why (X-Ar-Code). */
async function call(path, method = "GET", body) {
  const who = state.me && state.me.id;
  if (who == null) throw new CallError("Please log in to ApplyAlter.", 401);
  let res;
  try {
    res = await fetch(`${site()}${path}`, {
      method, credentials: "include", cache: "no-store",
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), "X-Expect-Account": String(who) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new CallError("Can't reach ApplyAlter. Check your internet and try again.", 0);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) {
    state.me = null;
    render(); // the panel's own login screen
    throw new CallError("Please log in to ApplyAlter.", 401);
  }
  noteAccount(res); // someone else logged in on this browser: the panel switches and calls ApplyReady.reset()
  const now = res.headers.get("X-Account");
  if (now && now !== String(who)) throw new CallError("You're now signed in as another account.", 409, "account");
  if (!res.ok) {
    const next = res.headers.get("X-Next-Step");
    if (next && state.me) {
      state.me.next_step = next;
      setTimeout(render, 0); // the panel's own "verify your number" screen
    }
    // a proxy that gave up answers with its own page, not with our JSON: the work may still be running
    const status = !data && res.status >= 500 ? 0 : res.status;
    throw new CallError(typeof data?.detail === "string" ? data.detail : CALM, status, next ? "verify" : res.headers.get("X-Ar-Code") || "");
  }
  return data;
}
export const ar = (path, method, body) => call(`/api/ar${path}`, method, body);
export const app = (path, method, body) => call(`/api${path}`, method, body);

/* Run a function in every frame of a tab the user has open. Null = Chrome doesn't let us into that page. */
export async function inTab(tabId, func, args = [], frameId) {
  try {
    const target = frameId === undefined ? { tabId, allFrames: true } : { tabId, frameIds: [frameId] };
    return (await chrome.scripting.executeScript({ target, func, args })).filter((r) => r.result != null);
  } catch {
    return null;
  }
}

/* LinkedIn forbids tools that read its pages or fill its forms, so Auto apply leaves its pages alone. */
export function isLinkedIn(url) {
  try { return /(^|\.)linkedin\.com$/i.test(new URL(url).hostname); } catch { return false; }
}
