const DEFAULT_BASE_URL = "http://localhost:3000";
const EXTENSION_ONLY = false; // matches frontend/src/lib/siteMode.ts (off since 2026-12-19): web-app links are shown

/* ApplyAlter panel (in a box on the page, box.js): read the job on the current tab, save and score it, and use ApplyAlter's tools on it
   (tailored resume, recruiters and referrals, messages, interview prep, status and follow-ups) without leaving
   the job page. Talks to the ApplyAlter site's own API with the user's login cookie. */

const MIN_DESC = 80;
const STATUS_LABELS = { shortlisted: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Rejected", skipped: "Skipped" };

const state = {
  baseUrl: DEFAULT_BASE_URL,
  me: null,
  page: null, // what was read from the tab
  job: null, // the saved ApplyAlter job (full)
  tab: "match",
  matchView: "tailored",
  descOpen: false,
  tailor: {
    view: "resume",
    mode: "resume",
    saveStatus: "saved",
    similar: undefined,
    similarJobId: null,
    fix: { i: 0, finished: false, showAuto: false, off: [], ans: {}, own: {}, ownOpen: false, extra: "" },
    strong: { qs: null, i: 0, open: "m", ans: {}, end: false, extra: "" },
  },
  busy: 0,
  pageChanged: false,
  people: undefined, // undefined = not loaded, null = loading failed
  warm: undefined,
  followup: undefined,
  note: null, // generated LinkedIn note {person, text}
  openAcc: {}, // open accordion section per group
  windowId: null,
  apply: null, // the Apply tab for the open job (freshApply)
  pendingSubmit: null, // {jobId, appId, at}: a form was submitted and the page then changed
  askSubmit: null, // {jobId, appId}: ask "Did your application go through?"
  marked: null, // {jobId, appId, previous}: just marked applied (Undo)
  applySession: null, // the form being filled: payload for the next steps, totals, questions left
  profileOffer: null, // {jobId, changes}: values the user changed on a submitted form, offered for the Apply profile
  pendingAnswers: {}, // appId -> {jobId, answers}: the user's answers, saved once the form is submitted
  lastJob: null, // {id, at}: the last saved job opened, for an apply page on another site (Indeed, Workday...)
  applyContext: null, // {jobId, url}: this page was taken as that job's application form
  dismissedContexts: new Set(), // pages the user said aren't that job's form
  savedJobs: [], // cached [{ id, url, title, company, status }] from /api/jobs
  searchTracker: { active: false, hideTracked: false, hideWeak: false, matched: 0, total: 0, weak: 0 },
  matchProfile: null, // what the user is looking for, for the local match % on search pages (from /api/config)
  profile: null, // portal profile optimizer for the open profile tab: {url, fields, own, trusted, audit, rewrite}
  view: "tab", // sidebar place: tab | today | new | jobs (Tracker) | resume | settings | profile | me
  jobFrom: null, // "today" | "new" | "jobs" | "resume": the open job was picked from that list (not read from the browser tab)
  today: null, // {at, due}: follow-ups due, for the Today tab and its badge
  jobsAt: 0, // when state.savedJobs was last read for the Tracker/Today tabs
  jobCounts: null, // {counts: {status: n}, total, at} from /api/jobs/counts: the numbers without the 300 rows
  jobsFilter: "all",
  jobsQuery: "",
  jobsTab: "", // "new" | "jobs": the part of Tracker looked at last
  settingsFrom: null, // view that opened Settings, so Back returns there
  accountOpen: false, // expanded security/account panel on Account & more hub
  verifyingPhone: false, // active mobile OTP screen (overrides header & hides refresh)
  dailyGiftChecked: false, // checked today's daily sparks gift in this session
};

/* ------------------------------------------------------------------ this tab */
/* The panel lives in a box on one page (box.js), so "the current tab" is always the tab it sits in, never the one the
   user happens to look at: several tabs can each have their own. */
let OWN_TAB = null;
const ownTabReady = chrome.tabs.getCurrent().then((t) => { OWN_TAB = t?.id ?? null; }, () => {});
async function ownTab() {
  await ownTabReady;
  if (OWN_TAB === null) return chrome.tabs.query({ active: true, currentWindow: true });
  const t = await chrome.tabs.get(OWN_TAB).catch(() => null);
  return t ? [t] : [];
}

/* The page takes the panel with it when it goes to its next page. What must not be lost is kept until Chrome closes:
   the last job, the form being filled, and what the form said while it was leaving (background.js keeps that part). */
const LAST_JOB_KEY = "applyalterLastJob";
const FILL_KEY = "applyalterFillSession"; // {tabId, uid, session}
const SENT_KEY = "applyalterSentForms";
const keep = (key, value) => chrome.storage.session.set({ [key]: value }).catch(() => {});
const kept = async (key) => (await chrome.storage.session.get(key).catch(() => ({})))[key];
function keepFill() {
  const f = state.applySession;
  if (!f || OWN_TAB === null) return;
  keep(FILL_KEY, f.submitted ? null : { tabId: OWN_TAB, uid: state.me?.id, session: { ...f, forYou: [...f.forYou] } });
}
/* What the last page's form said before it went, once. */
async function takeSentForm() {
  await ownTabReady;
  if (OWN_TAB === null) return null;
  const all = (await kept(SENT_KEY)) || {};
  const mine = all[OWN_TAB];
  if (!mine) return null;
  delete all[OWN_TAB];
  await keep(SENT_KEY, all);
  return mine;
}
async function restorePage() {
  const last = await kept(LAST_JOB_KEY);
  if (last?.uid === state.me.id) state.lastJob = { id: last.id, at: last.at };
  const sent = await takeSentForm();
  if (sent && window.ApplyReady && (await window.ApplyReady.takeSent(sent))) return;
  if (sent) {
    state.pendingAnswers = { ...sent.answers };
    if (sent.left) state.pendingSubmit = sent.left;
  }
  const f = await kept(FILL_KEY);
  if (f && f.uid === state.me.id && f.tabId === OWN_TAB && !state.applySession) state.applySession = { ...f.session, forYou: new Set(f.session.forYou) };
}
const boxStatus = (text) => { if (OWN_TAB !== null) chrome.tabs.sendMessage(OWN_TAB, { type: "applyalter-box-status", text }, { frameId: 0 }).catch(() => {}); };

/* ------------------------------------------------------------------ helpers */
const $ = (id) => document.getElementById(id);

/* append() and replaceChildren() turn null into the text "null": the panel builds lists with "cond ? node : null",
   so both skip empty slots everywhere (same as h() does for children). */
for (const name of ["append", "prepend", "replaceChildren"]) {
  const native = Element.prototype[name];
  Element.prototype[name] = function (...nodes) {
    return native.apply(this, nodes.filter((n) => n !== null && n !== undefined && n !== false));
  };
}

/* ---- Icons: Lucide (icons.js), the set the website uses. icon("check") gives an inline SVG that takes the text
   colour. Old labels written with a symbol ("Apply ↗", "✓ Saved", "← Back") get the matching icon in h(), so the
   whole panel uses one icon set. */
const SVG_NS = "http://www.w3.org/2000/svg";
function icon(name, size) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `ic ic-${name}`);
  if (size) {
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
  }
  svg.innerHTML = (typeof ICONS !== "undefined" && ICONS[name]) || ""; // fixed strings from icons.js, never user text
  return svg;
}

const GLYPH_ICONS = { "↗": "arrow-up-right", "→": "arrow-right", "←": "arrow-left", "↻": "refresh-cw", "✓": "check", "✕": "x", "⚠": "triangle-alert", "✦": "sparkles", "▾": "chevron-down", "▴": "chevron-up", "✎": "pencil", "★": "star", "↑": "upload", "↓": "download", "⧉": "copy" };
const NO_ICON_TAGS = new Set(["OPTION", "TEXTAREA", "INPUT", "TITLE", "SCRIPT", "STYLE", "PRE", "CODE"]);
/* "✓ View tailored resume →" -> [check icon, "View tailored resume", arrow icon]; null when there's no symbol. */
function iconize(str) {
  if (typeof str !== "string" || str.length > 90) return null;
  let t = str;
  let lead = null;
  let trail = null;
  const first = t.charAt(0);
  if (GLYPH_ICONS[first] && (t.length === 1 || t.charAt(1) === " ")) {
    lead = GLYPH_ICONS[first];
    t = t.slice(1).trimStart();
  }
  const last = t.charAt(t.length - 1);
  if (t.length && GLYPH_ICONS[last] && (t.length === 1 || t.charAt(t.length - 2) === " ")) {
    trail = GLYPH_ICONS[last];
    t = t.slice(0, -1).trimEnd();
  }
  if (!lead && !trail) return null;
  const mark = (el, cls) => (t && el.classList.add(cls), el); // a lone icon needs no spacing
  return [lead ? mark(icon(lead), "ic-lead") : null, t ? document.createTextNode(t) : null, trail ? mark(icon(trail), "ic-trail") : null].filter(Boolean);
}

/* Fill every <span data-icon="name"> in the static page (panel.html). */
function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll("[data-icon]")) {
    el.replaceWith(icon(el.dataset.icon));
  }
}

/* Every action shows it's working (user, 2026-12-26): a handler that returns a promise puts a spinner on its button and
   blocks a second click until it's done. Buttons run by act()/authAct() already show their own (they are disabled). */
function showBusy(el, result) {
  if (!result || typeof result.then !== "function" || el.classList.contains("is-busy")) return;
  const on = () => {
    if (el.disabled || (typeof Swal !== "undefined" && Swal.isVisible())) return; // its own spinner, or a question is open
    el.classList.add("is-busy");
    el.setAttribute("aria-busy", "true");
  };
  on();
  const off = () => {
    if (!el.classList.contains("is-busy")) return;
    el.classList.remove("is-busy");
    el.removeAttribute("aria-busy");
  };
  result.then(off, off);
}

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") {
      const parts = NO_ICON_TAGS.has(el.tagName) ? null : iconize(String(v));
      if (parts) el.append(...parts);
      else el.textContent = v;
    }
    else if (k === "onclick" && el.tagName === "BUTTON") el.addEventListener("click", (e) => showBusy(el, v.call(el, e)));
    else if (k === "onchange") el.addEventListener("change", (e) => showBusy(el, v.call(el, e)));
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.setAttribute("style", v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    if (c instanceof Node) el.append(c);
    else {
      const parts = NO_ICON_TAGS.has(el.tagName) ? null : iconize(String(c));
      if (parts) el.append(...parts);
      else el.append(String(c));
    }
  }
  return el;
}

function safeUrl(u) {
  return /^https?:\/\//i.test(u || "") ? u : null;
}

/* What the server may ask for before the app works (backend account.gate, header X-Next-Step). */
const GATE_STEPS = ["verify_phone", "verify_email"];

function link(href, label, cls = "btn sec-btn sm") {
  const url = safeUrl(href);
  return url ? h("a", { class: cls, href: url, target: "_blank", rel: "noopener noreferrer" }, label) : null;
}

/* "Send" for an email draft: a small sheet to pick where to write it. Gmail and Outlook open their compose page
   in a new tab with the draft filled in, which works on any computer. "Email app" uses mailto:, which Chrome
   blocks inside a side panel, so it goes through the active tab; it needs a default email app on the computer. */
function mailButton(cls, label, subjectArg, bodyArg, toArg = "") {
  const q = encodeURIComponent;
  // Each may be a function: read when the user presses Send, so edits typed in the sheet go along.
  const val = (v) => String((typeof v === "function" ? v() : v) || "");
  const waysNow = () => {
    const subject = val(subjectArg), body = val(bodyArg), to = val(toArg);
    return [
    ["gmail", "Gmail", "Opens Gmail with the email ready to send", `https://mail.google.com/mail/?view=cm&fs=1&to=${q(to)}&su=${q(subject || "")}&body=${q(body || "")}`],
    ["outlook", "Outlook", "Opens Outlook on the web with the email ready", `https://outlook.live.com/mail/0/deeplink/compose?to=${q(to)}&subject=${q(subject || "")}&body=${q(body || "")}`],
    ["app", "Email app on this computer", "Only if you've set a default email app", `mailto:${q(to)}?subject=${q(subject || "")}&body=${q(body || "")}`],
    ];
  };
  const open = async (id, url) => {
    try { localStorage.setItem("applyalter:mail-way", id); } catch { /* ignore */ }
    closeExtSheet();
    if (id === "app") {
      try {
        const [tab] = await ownTab();
        if (tab?.id != null) { await chrome.tabs.update(tab.id, { url }); return; }
      } catch { /* fall through */ }
    } else if (chrome?.tabs?.create) {
      chrome.tabs.create({ url });
      return;
    }
    window.open(url, "_blank", "noopener");
  };
  return h("button", {
    type: "button",
    class: cls,
    onclick: () => openExtSheet("Send with", (box) => {
      let last = "";
      try { last = localStorage.getItem("applyalter:mail-way") || ""; } catch { /* ignore */ }
      box.append(h("div", { class: "stack" }, ...waysNow().map(([id, title, sub, url]) =>
        h("button", { type: "button", class: `tpl-opt${last === id ? " on" : ""}`, onclick: () => open(id, url) },
          h("div", null, h("b", { style: "display:block", text: title }), h("span", { class: "small muted", text: sub })),
          last === id ? h("span", { class: "pill pill-good", text: "Last used" }) : null),
      )));
    }),
  }, ...iconize(label));
}

/* global Swal */

let toastTimer;
/* A short message at the bottom. With undo, it shows an Undo button and stays longer. */
function toast(msg, undo = null) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  if (undo) {
    const b = h("button", { class: "toast-undo", type: "button" }, "Undo");
    b.addEventListener("click", () => {
      t.classList.add("hidden");
      undo();
    });
    t.append(" ", b);
  }
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), undo ? 6000 : 2600);
}

/* Any crash in the panel's own code (a render that throws, a promise nobody caught) used to fail silently: the
   panel just stayed on the old screen. Now it is reported to the server with the full stack (Admin -> Errors, the
   email, data/logs/errors.log) and the user gets the calm message in a popup (user, 2026-12-19). */
const reportedCrashes = new Set();
function reportCrash(err, where) {
  const message = String((err && err.message) || err || "Unknown error").slice(0, 500);
  const key = `${message}|${where}`;
  if (reportedCrashes.has(key)) return;
  reportedCrashes.add(key);
  try {
    fetch(`${state.baseUrl}/api/client-error`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        stack: `extension ${chrome?.runtime?.getManifest?.().version || ""} · view ${state.view || "?"} · tab ${state.tab || "-"} · job ${state.job?.id || "-"}\n${(err && err.stack) || ""}`.slice(0, 4000),
        page: `extension:${where}`,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* reporting must never cause another error */ }
  showErrorModal(err instanceof ApiError ? userMessage(err) : MSG.busy, "That didn't work", !(err instanceof ApiError) || err.ours, "error");
}
window.addEventListener("error", (e) => reportCrash(e.error || e.message, state.view || "panel"));
window.addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  if (r instanceof ApiError && (r.status === 401 || r.status === 402)) return; // login screen / sparks question handle these
  reportCrash(r, state.view || "panel");
});

/* Every yes/no question is a SweetAlert popup with its own ring icon (user, 2026-12-26) and brand buttons, Cancel on the
   left. kind = warning | info | question; danger = a red confirm button for what can't be undone.
   Resolves true when the user confirms. */
function confirmModal({ kind = "question", title, text, confirmText = "OK", cancelText = "Cancel", danger = false, focusCancel = false }) {
  if (typeof Swal === "undefined") return Promise.resolve(false);
  return Swal.fire({
    icon: kind,
    titleText: title, // plain text: SweetAlert2 renders `title` as HTML
    text,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    reverseButtons: true,
    focusCancel,
    buttonsStyling: false,
    heightAuto: false,
    customClass: {
      popup: "applyalter-ext-popup sw-popup",
      title: "applyalter-ext-title",
      htmlContainer: "applyalter-ext-msg",
      confirmButton: danger ? "pri-btn sw-danger" : "pri-btn",
      cancelButton: "sec-btn",
      actions: "sw-actions",
    },
  }).then((r) => r.isConfirmed);
}

/* "Working on it" popup for a short step the user waits for (log out). Can't be dismissed; Swal.close() ends it. */
function busyModal(title) {
  if (typeof Swal === "undefined") return;
  void Swal.fire({
    titleText: title,
    didOpen: () => Swal.showLoading(), // SweetAlert's own ring in place of the button
    allowOutsideClick: false,
    allowEscapeKey: false,
    heightAuto: false,
    customClass: { popup: "applyalter-ext-popup", title: "applyalter-ext-title", htmlContainer: "applyalter-ext-msg" },
  });
}

/* The headline of an error popup, read from what the message says. Same list as the website's lib/errorTitle.ts. */
const ERROR_TITLES = [
  [/incorrect email or password/i, "Wrong email or password"],
  [/password is wrong|^wrong password/i, "Wrong password"],
  [/already exists/i, "You already have an account"],
  [/\bcode\b.*(wrong|expired|incorrect)|(wrong|invalid|incorrect|already used)\b.*\bcode\b/i, "That code didn't work"],
  [/offline|internet connection/i, "You're offline"],
  [/log in again/i, "You've been logged out"],
  [/too (large|big|long)|under \d+ ?MB/i, "That's too big"],
  [/too many|please wait|used up|try again (in an?|in \d+|tomorrow)|last hour/i, "Please wait a little"],
  [/expired|no longer/i, "This has expired"],
  [/(isn't|aren't|not) (set up|switched on|available)|turned off|coming soon|are closed/i, "Not available right now"],
  [/must be|at least \d|valid (email|web|link)/i, "Please check this"],
  [/^(please )?(enter|add|type|write|choose|upload|paste|select|pick|fill|tell|build|create|find|mark|check)\b|first\b/i, "One thing first"],
  [/could ?n[o']t|can't/i, "That didn't work"],
];
function errorTitle(message) {
  if (/heavy load/i.test(message)) return "Something went wrong";
  return (ERROR_TITLES.find(([words]) => words.test(message)) || [null, "Please check this"])[1];
}

/* Every error and warning is a SweetAlert popup (user, 2026-12-19), never a box inside the page. "warning" for
   things the user can fix or that aren't available; "error" (with Report this problem) when it's our fault. */
function showErrorModal(msg, title = errorTitle(String(msg)), ours = false, kind = "error", opts = {}) {
  if (typeof Swal === "undefined") return;
  const footer = opts.footer || (ours ? reportButton(msg) : undefined);
  void Swal.fire({
    icon: kind,
    titleText: title, // plain text: SweetAlert2 renders `title` as HTML
    text: msg,
    confirmButtonText: opts.confirmText || "OK",
    buttonsStyling: false,
    heightAuto: false,
    allowOutsideClick: true,
    allowEscapeKey: true,
    customClass: {
      popup: "applyalter-ext-popup",
      title: "applyalter-ext-title",
      htmlContainer: "applyalter-ext-msg",
      confirmButton: "pri-btn",
      footer: "applyalter-ext-footer",
    },
    ...(footer ? { footer } : {}),
  });
}

/* Some sites forbid the clipboard to everything on their page, our box too: the old way still works there. */
async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    if (!ok) throw new Error("copy");
  }
}

async function copy(text, what = "Copied") {
  try {
    await writeClipboard(text);
    toast(`${what} to clipboard`);
  } catch {
    showErrorModal("Couldn't copy. Select the text and press Ctrl+C.");
  }
}

/* Users never see raw errors (status codes, stack traces). These are the words they see instead; the server
   records the real cause for the admin (Admin -> Errors, plus an email). Same wording as the website (lib/api.ts). */
const MSG = {
  offline: "You seem to be offline. Check your internet connection and try again.",
  busy: "Our server is under heavy load right now. Please try again in a minute.",
  timeout: "This request took too long to respond. Please try again in a moment.",
  broken: "Our server is under heavy load right now. Please try again in a minute.",
  tooMany: "Too many tries in a short time. Please wait a minute and try again.",
  other: "That didn't work. Please try again. If it keeps happening, contact support.",
};

/* The web server couldn't get an answer from the API (asleep, restarting, overloaded). */
function proxyFailed(res) {
  if (res.status === 502 || res.status === 503 || res.status === 504) return true;
  return res.status >= 500 && !(res.headers.get("content-type") || "").includes("application/json");
}

function errorText(body, status) {
  const d = body && body.detail;
  if (status >= 500) return typeof d === "string" && d.trim() ? d : status >= 502 ? MSG.busy : MSG.broken;
  if (typeof d === "string" && d.trim()) return d; // our own 4xx messages are written for users
  if (Array.isArray(d) && d.length) {
    const names = { title: "Job title", company: "Company", location: "Location", description: "Description", url: "Job link" };
    return d
      .map((e) => `${names[(e.loc || []).slice(-1)[0]] || "A field"}: ${String(e.msg || "is not valid").replace(/^Value error, /, "")}`)
      .join(" · ");
  }
  if (status === 402) return "You don't have enough sparks for this.";
  if (status === 429) return MSG.tooMany;
  return MSG.other;
}

/* A problem on our side (server error, server unreachable, or the server's "AI / search is busy or down"
   messages): the error offers "Report this problem". */
const OURS = /heavy load|contact support|been told|couldn't reach our/i;

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.ours = status === 0 || status >= 500 || OURS.test(message);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const READ_TIMEOUT_MS = 30_000;
const WRITE_TIMEOUT_MS = 120_000;
const STREAM_IDLE_TIMEOUT_MS = 35_000;
const STREAM_TOTAL_TIMEOUT_MS = 115_000;

/* Which account the server answered as. Every signed-in answer carries X-Account (backend deps._resolve_user), so
   the panel learns from its normal calls that it is still the same person, and sameAccount() only asks /me when
   nothing has confirmed it for a minute (before, /me, the heaviest call, ran before every action and page read).
   An answer for another account (someone else logged in on the site in this Chrome) starts the usual switch once.
   No header (an older server, or it can't be read) = unknown: the 60 s /me rule still covers it. */
const ACCOUNT_FRESH_MS = 60_000;
let accountSeenAt = 0; // last time the server confirmed state.me's account
let siteNavAt = 0; // last page load / route change on the ApplyAlter site in any tab: maybe a login or logout there
let accountSwitchAt = 0;
function noteAccount(res) {
  const id = res && res.headers ? res.headers.get("X-Account") : null;
  if (!id || !state.me) return;
  if (id === String(state.me.id)) {
    accountSeenAt = Date.now();
    return;
  }
  accountSeenAt = 0;
  if (Date.now() - accountSwitchAt < 5_000) return; // a switch is already on its way: once, not once per answer
  accountSwitchAt = Date.now();
  setTimeout(() => sameAccount(), 0);
}

/* Which account this panel is showing, on every call: the server refuses a change made for one account while the
   cookie is now another's (409, deps._resolve_user), so a write in the minute noteAccount trusts can't land in the
   wrong account after someone logs in as someone else on the site. */
function accountHeaders(body) {
  const h = body ? { "Content-Type": "application/json" } : {};
  if (state.me && state.me.id != null) h["X-Expect-Account"] = String(state.me.id);
  return h;
}

async function api(path, { method = "GET", body, timeoutMs } = {}) {
  let res = null;
  let timedOut = false;
  const limitMs = timeoutMs || (method === "GET" || method === "HEAD" ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  // Reading is safe to repeat: while the server wakes up (free hosting sleeps) or is overloaded, wait and retry
  // quietly. Changes are never retried, so nothing happens twice (or costs coins twice).
  const waits = method === "GET" ? [1500, 4000] : [];
  for (let attempt = 0; ; attempt++) {
    timedOut = false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, limitMs);
    try {
      res = await fetch(`${state.baseUrl}${path}`, {
        method,
        signal: ctrl.signal,
        credentials: "include",
        headers: accountHeaders(body),
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      res = null;
    } finally {
      clearTimeout(timer);
    }
    if ((res && !proxyFailed(res)) || attempt >= waits.length) break;
    await sleep(waits[attempt]);
  }
  if (!res) throw new ApiError(navigator.onLine === false ? MSG.offline : timedOut ? MSG.timeout : MSG.busy, 0);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    state.me = null;
    accountSeenAt = 0;
    render();
    throw new ApiError("Please log in to ApplyAlter.", 401);
  }
  noteAccount(res);
  if (res.status === 403 && GATE_STEPS.includes(res.headers.get("X-Next-Step")) && state.me) {
    // The account must verify its mobile number / confirm its email first: show how, instead of a bare error.
    state.me.next_step = res.headers.get("X-Next-Step");
    setTimeout(render, 0);
  }
  if (!res.ok) throw new ApiError(proxyFailed(res) ? MSG.busy : errorText(data, res.status), res.status);
  return data;
}

/* Reads an NDJSON stream (POST): emits each parsed object to onEvent(ev) as it arrives and resolves with the
   final "done" payload. Falls back cleanly to a plain JSON response if the runtime buffers or doesn't stream. */
async function apiStream(path, { body, onEvent, idleTimeoutMs = STREAM_IDLE_TIMEOUT_MS, totalTimeoutMs = STREAM_TOTAL_TIMEOUT_MS } = {}) {
  let res = null;
  let timedOut = false;
  const ctrl = new AbortController();
  let idleTimer = null;
  const totalTimer = setTimeout(() => { timedOut = true; ctrl.abort(); }, totalTimeoutMs);
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { timedOut = true; ctrl.abort(); }, idleTimeoutMs);
  };
  resetIdle();
  try {
    try {
      res = await fetch(`${state.baseUrl}${path}`, {
        method: "POST",
        signal: ctrl.signal,
        credentials: "include",
        headers: accountHeaders(body),
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      res = null;
    }
    if (!res) throw new ApiError(navigator.onLine === false ? MSG.offline : timedOut ? MSG.timeout : MSG.busy, 0);
    if (res.status === 401) {
      state.me = null;
      accountSeenAt = 0;
      render();
      throw new ApiError("Please log in to ApplyAlter.", 401);
    }
    noteAccount(res);
    if (res.status === 403 && GATE_STEPS.includes(res.headers.get("X-Next-Step")) && state.me) {
      state.me.next_step = res.headers.get("X-Next-Step");
      setTimeout(render, 0);
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new ApiError(proxyFailed(res) ? MSG.busy : errorText(data, res.status), res.status);
    }

    let done = null;
    const handle = (ev) => {
      if (!ev || typeof ev !== "object") return;
      if (ev.t === "done") { done = ev.data; return; }
      if (ev.t === "error") {
        const err = new ApiError(errorText({ detail: ev.detail }, ev.status || 500), ev.status || 500);
        err.fromStream = true; // the route exists; the work itself failed
        throw err;
      }
      if (typeof onEvent === "function") {
        try { onEvent(ev); } catch (e) { reportPanelBug(e); } // a preview glitch must never fail the paid work
      }
    };

    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const dec = new TextDecoder("utf-8");
      let buf = "";
      try {
        while (true) {
          resetIdle();
          const { value, done: ended } = await reader.read();
          resetIdle();
          if (value) buf += dec.decode(value, { stream: !ended });
          let nl;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            let ev = null;
            try { ev = JSON.parse(line); } catch { /* ignore partial/non-json */ }
            if (ev) handle(ev);
          }
          if (ended) break;
        }
      } catch (e) {
        if (timedOut) throw new ApiError(MSG.timeout, 0);
        throw e;
      }
      const tail = buf.trim();
      if (tail) {
        let ev = null;
        try { ev = JSON.parse(tail); } catch { /* ignore */ }
        if (ev) handle(ev);
      }
      if (!done) throw new ApiError(timedOut ? MSG.timeout : MSG.busy, 0); // connection dropped before the result came
      return done;
    }

    const text = await res.text().catch(() => "");
    for (const line of text.split("\n")) {
      let ev = null;
      try { ev = JSON.parse(line.trim()); } catch { /* ignore */ }
      if (ev) handle(ev);
    }
    if (!done) throw new ApiError(timedOut ? MSG.timeout : MSG.busy, 0);
    return done;
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
  }
}

/* A bug in the panel itself (not the server): tell the admin, show the user calm words. */
function reportPanelBug(e) {
  try {
    fetch(`${state.baseUrl}/api/client-error`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `[extension ${chrome.runtime.getManifest().version}] ${String((e && e.message) || e)}`.slice(0, 500),
        stack: String((e && e.stack) || "").slice(0, 4000),
        page: "extension panel",
      }),
    }).catch(() => {});
  } catch {
    /* reporting must never cause another error */
  }
}

/* The user-facing message for anything an action threw. */
function userMessage(e) {
  if (e instanceof ApiError) return e.message;
  reportPanelBug(e);
  return MSG.broken;
}

/* "Report this problem" (with bonus coins when the server confirms it), under an error that was on our side.
   The admin gets it at once; see the backend's /api/report-problem. */
function reportButton(message, onCancel) {
  const box = h("div", { class: "report" });
  const show = () =>
    box.replaceChildren(
      h("button", { class: "link small", type: "button", onclick: openForm }, "Report this problem"),
      h("span", { class: "muted small", text: " · get bonus sparks for a confirmed problem" }),
    );
  function openForm() {
    const note = h("textarea", { rows: 2, maxlength: 1000, placeholder: "What were you doing? (optional)" });
    const sendBtn = h("button", { class: "pri-btn sm", type: "button" }, "Send report");
    sendBtn.addEventListener("click", async () => {
      sendBtn.disabled = true;
      sendBtn.textContent = "Sending…";
      let coins = 0;
      try {
        const r = await fetch(`${state.baseUrl}/api/report-problem`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, page: `extension: ${(state.page && state.page.url) || ""}`.slice(0, 300), note: note.value }),
        });
        coins = (await r.json().catch(() => ({}))).coins || 0;
      } catch {
        /* still thank them */
      }
      box.replaceChildren(
        h("p", {
          class: "small",
          text: coins > 0
            ? `Thanks! We've added ${coins} bonus ${coins === 1 ? "spark" : "sparks"} to your account, and our team is fixing it.`
            : "Thanks! Our team has your report and is looking into it.",
        }),
      );
      if (coins > 0) refreshCoins();
    });
    box.replaceChildren(note, h("div", { class: "row" }, sendBtn, h("button", { class: "link small", type: "button", onclick: onCancel || show }, "Cancel")));
    note.focus();
  }
  show();
  return box;
}

/* What an AI action costs. Buttons never show it, nor a low balance (user, 2026-12-19): the price is in the
   button's tooltip (costTip), a toast says what the work used (refreshCoins), and the sparks sheet lists every
   price. When the balance can't cover a click, the server's 402 asks one question (needSparks): "Add sparks?",
   which opens the usual sparks sheet; the user picks the amount. */
/* One set of words for a match score, the same everywhere (fit card, report, resume): the backend scoring guide's
   bands (scorer.build_system_prompt: 85 strong, 65 good, 40 weak). Before, the card, the report and the guide each
   had their own, so 78% read "Good match" on the card and "Strong fit" in the report. */
const VERDICT_WORDS = { strong: "Strong match", good: "Good match", weak: "Weak match", no: "Not a match" };
function scoreBand(s) {
  return s >= 85 ? "strong" : s >= 65 ? "good" : s >= 40 ? "weak" : "no";
}
const fitLabel = (s) => VERDICT_WORDS[scoreBand(s)];

function rateOf(kind) {
  const n = state.me && state.me.coin_rates ? state.me.coin_rates[kind] : null;
  return typeof n === "number" && n > 0 ? n : 0;
}
function cost(kind) {
  return ""; // kept for its many call sites in button labels: prices are no longer shown there
}
function costTip(kind) {
  const n = rateOf(kind);
  return n ? `Uses ${n} spark${n === 1 ? "" : "s"}` : "";
}
const SPARK_PRICES = [
  ["score", "Check my fit"], ["resume", "Tailor resume"], ["cover_letter", "Cover letter"], ["email", "Recruiter email"],
  ["linkedin_note", "LinkedIn note"], ["people", "Find recruiters"], ["warm", "Find people you know"],
  ["email_find", "Find an email (only if found)"], ["form_answer", "AI answer on a form"], ["interview_prep", "Interview prep"],
];

/* Is the page a job post? LinkedIn jobs and pages with a JobPosting record are. A description box or selected
   text only counts with a title and the usual words of a job post, so blogs, news and shops aren't saved as jobs. */
const JOB_WORDS = /\b(responsibilit\w*|requirements?|qualifications?|experience|skills?|salary|ctc|stipend|apply|applicants?|candidates?|hiring|full[- ]time|part[- ]time|internship|job description|about the role|we are looking for|you will|years? of)\b/gi;
function looksLikeJob(p) {
  if (!p || !p.readable) return false;
  if (p.how === "linkedin" || p.how === "jsonld") return true;
  const words = new Set(((p.description || "").match(JOB_WORDS) || []).map((w) => w.toLowerCase()));
  if (p.how === "pane") return !!p.title && words.size >= 3;
  if (p.how === "selection") return (p.description || "").length >= MIN_DESC && words.size >= 3;
  return false;
}

/* Several people can use one Chrome: the panel works as whoever is logged in on the site right now. Before an
   action, and when the page changes, check that it's still the same account; if not, switch the panel to the new
   one (and don't run the action for the wrong person). Returns true when it's the same account.
   Asks /me only when no answer confirmed the account (X-Account, see noteAccount) in the last minute, or when a tab
   has loaded the ApplyAlter site since (a login/logout there): an action never runs on an old confirmation then. */
async function sameAccount() {
  if (state.me && accountSeenAt > siteNavAt && Date.now() - accountSeenAt < ACCOUNT_FRESH_MS) return true;
  let res;
  try {
    res = await fetch(`${state.baseUrl}/api/auth/me`, { credentials: "include" });
  } catch {
    return true; // offline: the action itself will say so
  }
  if (res.status === 401 || res.status === 403) {
    state.me = null;
    renderAuth("logged-out");
    return false;
  }
  if (!res.ok) return true;
  const me = await res.json();
  const before = state.me;
  state.me = me;
  accountSeenAt = Date.now();
  showWho();
  if (before && before.id !== me.id) {
    clearJobWork();
    toast(`${before.email} was logged out here: ${me.email} logged in on ApplyAlter in this browser.`);
    detect();
    return false;
  }
  return true;
}

/* Run an action with a busy button and an inline error/live-progress spot. */
/* What the last act() ended with: 402 = short of sparks. A live run screen (fit check, tailoring) then goes back
   quietly instead of showing "Couldn't check your fit / Try again", which is untrue: the popup already asked. */
let lastActStatus = 0;

async function act(button, busyLabel, fn, errorSpot, progress) {
  lastActStatus = 0;
  const label = button ? [...button.childNodes] : [];
  const prevAria = button ? button.getAttribute("aria-label") : null;
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    if (busyLabel && !prevAria) button.setAttribute("aria-label", busyLabel);
    // An icon-only button (no text of its own) keeps its size: just the spinner in place of the icon. The busy
    // words would spill out of a small square button ("Opening…" over the row beside it).
    const iconOnly = !button.textContent.trim();
    button.replaceChildren(h("span", { class: "spinner xs", "aria-hidden": "true" }), ...(busyLabel && !iconOnly ? [busyLabel] : []));
  }
  const prog = errorSpot && progress ? liveProgress(progress) : null;
  if (errorSpot) errorSpot.replaceChildren(...(prog ? [prog.node] : []));
  state.busy++;
  try {
    if (!(await sameAccount())) return; // another account logged in on the site: switched, nothing run
    await fn();
    noteWin();
    if (errorSpot && errorSpot.isConnected) errorSpot.replaceChildren();
  } catch (e) {
    lastActStatus = e.status || 0;
    if (e.status === 402) {
      // Not enough sparks: one question, and "Add sparks" goes straight to the payment page.
      if (errorSpot && errorSpot.isConnected) errorSpot.replaceChildren();
      needSparks(e.message);
    } else if (e.status !== 401) {
      const msg = userMessage(e);
      const ours = !(e instanceof ApiError) || e.ours;
      // Always a popup (user, 2026-12-19): our fault = error with "Report this problem"; anything else (not set
      // up, bad input, not available) = warning that says the fix.
      if (errorSpot && errorSpot.isConnected) errorSpot.replaceChildren();
      showErrorModal(msg, ours ? "That didn't work" : errorTitle(msg), ours, ours ? "error" : "warning");
    }
  } finally {
    if (prog) prog.stop();
    refreshCoins();
    state.busy--;
    if (button && button.isConnected) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      if (prevAria === null) button.removeAttribute("aria-label");
      else button.setAttribute("aria-label", prevAria);
      button.replaceChildren(...label);
    }
  }
}

/* A collapsible section. Sections sharing a `group` open one at a time, so the panel stays short. */
function acc(title, body, { open = false, group, meta, id } = {}) {
  const remembered = group && id ? state.openAcc[group] : undefined;
  const el = h(
    "details",
    { class: "acc", open: remembered !== undefined ? remembered === id : open, name: group, id },
    h("summary", null, typeof title === "string" ? h("span", { class: "acc-title", text: title }) : h("span", { class: "acc-title" }, title), meta ? h("span", { class: "acc-meta", text: meta }) : null),
    h("div", { class: "acc-body" }, body),
  );
  if (group && id) el.addEventListener("toggle", () => { if (el.open) state.openAcc[group] = id; else if (state.openAcc[group] === id) state.openAcc[group] = ""; });
  return el;
}

function working(text) {
  return h("div", { class: "working" }, h("span", { class: "spinner" }), text);
}

/* Live multi-step progress card for extension actions; keeps elapsed seconds, bar & done/active checklist moving. */
function liveProgress(progress) {
  const steps = Array.isArray(progress) ? progress : [String(progress || "Working...")];
  const multi = steps.length > 1;
  const stepMs = steps.length > 2 ? 3200 : 2200;
  let elapsedMs = 0;

  const textEl = h("span", { class: "working-text", text: multi ? `Step 1 of ${steps.length}` : steps[0] });
  const timerEl = h("span", { class: "working-meta", text: "0s" });
  const fillEl = h("div", { class: "working-fill", style: "width: 14%" });
  const stepItems = multi
    ? steps.map((label, i) =>
        h(
          "li",
          { class: "working-step", "data-state": i === 0 ? "active" : "pending" },
          h("span", { class: "ws-icon ws-done", "aria-hidden": "true", text: "✓" }),
          h("span", { class: "ws-icon ws-spin spinner", "aria-hidden": "true" }),
          h("span", { class: "ws-icon ws-dot", "aria-hidden": "true" }),
          h("span", { text: label }),
        ),
      )
    : [];

  const node = h(
    "div",
    { class: "working-card", role: "status", "aria-live": "polite" },
    h(
      "div",
      { class: "working-head" },
      h("div", { class: "working-label" }, multi ? null : h("span", { class: "spinner sm" }), textEl),
      timerEl,
    ),
    h("div", { class: "working-track" }, fillEl),
    stepItems.length ? h("ul", { class: "working-list" }, ...stepItems) : null,
  );

  const id = setInterval(() => {
    if (!node.isConnected) {
      clearInterval(id);
      return;
    }
    elapsedMs += 250;
    const idx = Math.min(Math.floor(elapsedMs / stepMs), steps.length - 1);
    const inStep = Math.min(0.92, (elapsedMs - idx * stepMs) / Math.max(stepMs * 1.4, 2400));
    const pct = Math.min(93, Math.max(14, Math.round(((idx + Math.max(0.18, inStep)) / steps.length) * 92)));
    textEl.textContent = multi ? `Step ${idx + 1} of ${steps.length}` : steps[idx];
    timerEl.textContent = `${Math.floor(elapsedMs / 1000)}s`;
    fillEl.style.width = `${pct}%`;
    stepItems.forEach((li, i) => {
      li.setAttribute("data-state", i < idx ? "done" : i === idx ? "active" : "pending");
    });
  }, 250);

  return {
    node,
    stop() {
      clearInterval(id);
    },
  };
}

function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = "";
    let s = x.origin.toLowerCase() + x.pathname.replace(/\/+$/, "") + x.search;
    return s;
  } catch {
    return (u || "").trim();
  }
}

/* ------------------------------------------------------------------ reading the page
   Runs inside the active tab, so it must be self-contained (no outside variables).
   1. LinkedIn: the job's public record, by the job id in the URL.
   2. schema.org JobPosting JSON-LD (Greenhouse, Lever, Ashby, Naukri, many career pages).
   3. The job pane: find the description, then read title/company/location from the same pane.
      This handles split views (a job list on the left, the open job on the right) on Indeed, LinkedIn, Naukri.
   4. Text the user selected on the page wins as the description. */
async function extractFromPage() {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const textOf = (el) => (el ? clean(el.textContent) : "");
  const pick = (selectors, root = document) => {
    for (const sel of selectors) {
      for (const el of root.querySelectorAll(sel)) {
        const t = textOf(el);
        if (t && t.length < 200) return t;
      }
    }
    return "";
  };
  const htmlToText = (html) => {
    const marked = (html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n• ")
      .replace(/<\/(p|div|h[1-6]|ul|ol|li|section)>/gi, "\n");
    const text = new DOMParser().parseFromString(marked, "text/html").body.textContent || "";
    return text
      .split("\n")
      .map((l) => l.replace(/[ \t ]+/g, " ").trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  };

  const host = window.location.hostname;
  const params = new URLSearchParams(window.location.search);
  let url = window.location.href;
  let title = "";
  let company = "";
  let place = "";
  let description = "";
  let source = "";
  let how = ""; // linkedin | jsonld | pane | selection: how sure we are this is a job post

  // 1. LinkedIn
  if (/(^|\.)linkedin\.com$/.test(host)) {
    const id = params.get("currentJobId") || (window.location.pathname.match(/\/jobs\/view\/(?:[^/]*?-)?(\d+)/) || [])[1];
    if (id) {
      url = `https://www.linkedin.com/jobs/view/${id}/`;
      try {
        const res = await fetch(`/jobs-guest/jobs/api/jobPosting/${id}`, {
          credentials: "omit",
          signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(3500) : undefined,
        });
        if (res.ok) {
          const doc = new DOMParser().parseFromString(await res.text(), "text/html");
          title = pick([".top-card-layout__title", ".topcard__title"], doc);
          company = pick([".topcard__org-name-link", ".topcard__flavor a"], doc);
          place = pick([".topcard__flavor--bullet"], doc);
          const desc = doc.querySelector(".show-more-less-html__markup, .description__text");
          if (desc) description = htmlToText(desc.innerHTML);
          if (title && description) {
            source = "linkedin";
            how = "linkedin";
          }
        }
      } catch {
        /* read the page below */
      }
      // Fallback for signed-in LinkedIn SPA / /jobs/search-results/ (including newer hashed SDUI DOM)
      if (!source) {
        const findAboutContainer = () => {
          const listRoot = document.querySelector(".jobs-search-results-list, [class*='scaffold-layout__list']");
          const headings = [...document.querySelectorAll("h2, h3, h4, p, span, div")].filter((el) => {
            if (listRoot && listRoot.contains(el)) return false;
            const txt = clean(el.textContent);
            return /^about the job$/i.test(txt) && el.children.length <= 2;
          });
          for (const hEl of headings) {
            let cur = hEl.parentElement;
            for (let step = 0; cur && cur !== document.body && step < 5; step++) {
              if (listRoot && cur.contains(listRoot)) break;
              const t = (cur.innerText || "").trim();
              if (t.length >= 110 && t.length < 25000) return cur;
              cur = cur.parentElement;
            }
          }
          return null;
        };
        const liListRoot = document.querySelector(".jobs-search-results-list, [class*='scaffold-layout__list']");
        const detailRoot =
          document.querySelector(".jobs-search__job-details--container, .jobs-search__job-details, .jobs-details__main-content, .scaffold-layout__detail, .job-view-layout") ||
          (() => {
            const aboutBox = findAboutContainer();
            let cur = aboutBox?.parentElement || null;
            // Up to the box that also holds the job's header (its company link or h1). Any h2 isn't enough: the
            // "About the job" heading itself is one, which stopped here and left the title/company outside.
            for (let i = 0; cur && cur !== document.body && i < 8; i++) {
              if (liListRoot && cur.contains(liListRoot)) break;
              if (cur.querySelector("h1, a[href*='/company/']")) return cur;
              cur = cur.parentElement;
            }
            return aboutBox;
          })();
        const liDescEl =
          (detailRoot && detailRoot.querySelector("#job-details, .jobs-description__content, .jobs-description-content__text, .jobs-box__html-content, [data-testid='expandable-text-box'], .show-more-less-html__markup")) ||
          findAboutContainer();
        if (liDescEl) {
          const rawDesc = (liDescEl.innerText || "").replace(/^\s*About the job\s*/i, "").replace(/\s*(Show more|Show less|… more)\s*$/i, "").trim();
          if (rawDesc.length >= 80) description = rawDesc;
        }
        const scope = detailRoot || document;
        // Section headings in the job pane are never its title (this read "About the job" as the role).
        const LI_SECTION = /^(about the (job|company)|meet the hiring team|people you can reach out to|show match details|your profile and resume|job search faster|more jobs|similar jobs|premium|set alert|jobs based on)/i;
        for (const sel of [
          ".job-details-jobs-unified-top-card__job-title h1",
          ".job-details-jobs-unified-top-card__job-title",
          ".jobs-unified-top-card__job-title",
          "h1",
          `a[href*='/jobs/view/${id}']`,
          "h2",
          "a[href*='/jobs/view/']",
        ]) {
          const hit = [...scope.querySelectorAll(sel)].map(textOf).find((t) => t && t.length < 200 && !LI_SECTION.test(t));
          if (hit) {
            title = hit;
            break;
          }
        }
        // LinkedIn names the tab "<Title> | <Company> | LinkedIn" for the open job: the surest source when its
        // newer pages have no stable classes.
        const tabName = clean(document.title).replace(/^\(\d+\+?\)\s*/, "").split(/\s+\|\s+/);
        if (tabName.length >= 3 && /^linkedin$/i.test(tabName[tabName.length - 1])) {
          if (!title || LI_SECTION.test(title)) title = tabName[0];
          if (!company) company = tabName[1];
        }
        company = pick([
          ".job-details-jobs-unified-top-card__company-name a",
          ".job-details-jobs-unified-top-card__company-name",
          ".jobs-unified-top-card__company-name a",
          "a[href*='/company/']",
        ], scope) || company;
        const metaLine = pick([
          ".job-details-jobs-unified-top-card__primary-description-container",
          ".job-details-jobs-unified-top-card__tertiary-description-container",
          ".job-details-jobs-unified-top-card__bullet",
          ".jobs-unified-top-card__bullet",
        ], scope);
        if (metaLine) place = metaLine.split(/\s*[·•]\s*/)[0].trim();
        if (!place && detailRoot) {
          // newer pages: the line under the title reads "Gurugram, Haryana, India · 5 months ago · …"
          const line = [...detailRoot.querySelectorAll("p, span, div")].map(textOf)
            .filter((t) => t.length < 220 && /\s[·•]\s/.test(t) && /\b(ago|applicants?|people|clicked)\b/i.test(t)
              && !/\b(ago|applicants?|people|clicked|reposted|posted)\b/i.test(t.split(/\s*[·•]\s*/)[0]))
            .sort((a, b) => a.length - b.length)[0]; // the line itself, not a box that also holds the title
          if (line) place = line.split(/\s*[·•]\s*/)[0].trim();
        }
        // Backup title/company from the highlighted search card matching currentJobId
        if (!title || !company) {
          const activeCard =
            document.querySelector(`[data-occludable-job-id='${id}'], [data-job-id='${id}'], [aria-current='page'], [aria-current='true'], .jobs-search-results-list__list-item--active`) ||
            (document.querySelector(`a[href*='${id}']`)?.closest("li, .job-card-container"));
          if (activeCard) {
            if (!title) title = pick([".job-card-list__title--link", ".job-card-list__title", "a[href*='/jobs/view/']", "strong"], activeCard);
            if (!company) company = pick([".artdeco-entity-lockup__subtitle", ".job-card-container__primary-description", ".job-card-container__company-name"], activeCard);
            if (!place) place = pick([".artdeco-entity-lockup__caption", ".job-card-container__metadata-item"], activeCard);
          }
        }
        if (title && description.length >= 80) {
          source = "linkedin";
          how = "pane";
        }
      }
    }
  }

  // Indeed: the open job's key is in the URL (vjk/jk) or on the highlighted card / links in the job pane.
  if (/(^|\.)indeed\.[a-z.]+$/.test(host)) {
    let jk = params.get("vjk") || params.get("jk") || "";
    if (!jk) {
      const card = document.querySelector(
        ".vjs-highlight [data-jk], [data-jk].vjs-highlight, [aria-current='true'] [data-jk], [aria-current='true'][data-jk], [data-testid='right-pane'] [data-jk], #jobsearch-ViewjobPaneWrapper [data-jk]",
      );
      jk = card?.getAttribute("data-jk") || "";
    }
    if (!jk) {
      const a = document.querySelector("#jobsearch-ViewjobPaneWrapper a[href*='jk='], .jobsearch-RightPane a[href*='jk='], [data-testid='right-pane'] a[href*='jk=']");
      jk = (a?.getAttribute("href")?.match(/[?&](?:v?jk)=([a-f0-9]+)/i) || [])[1] || "";
    }
    if (/^[a-f0-9]{8,}$/i.test(jk)) url = `${window.location.origin}/viewjob?jk=${jk}`;
  }

  // 2. JSON-LD
  if (!source) {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent || "");
        const list = Array.isArray(data) ? data : data?.["@graph"] || [data];
        const jp = list.find((x) => x && (x["@type"] === "JobPosting" || (Array.isArray(x["@type"]) && x["@type"].includes("JobPosting"))));
        if (jp) {
          title = clean(jp.title);
          company = clean(jp.hiringOrganization?.name);
          const loc = Array.isArray(jp.jobLocation) ? jp.jobLocation[0] : jp.jobLocation;
          const addr = loc?.address;
          place = clean(addr?.addressLocality || addr?.addressRegion || (jp.jobLocationType === "TELECOMMUTE" ? "Remote" : ""));
          if (jp.description) description = htmlToText(jp.description);
          if (title && description) {
            source = "page";
            how = "jsonld";
          }
          break;
        }
      } catch {
        /* ignore malformed JSON-LD */
      }
    }
  }

  // 3. The job pane
  if (!source) {
    const DESC = [
      "#jobDescriptionText", // Indeed
      "#job-details", ".jobs-description__content", ".jobs-description-content__text", ".jobs-box__html-content", // LinkedIn (logged in)
      "[data-testid='expandable-text-box']", ".show-more-less-html__markup", // LinkedIn (public / newer search UI)
      "[class*='dang-inner-html']", "[class*='job-desc']", // Naukri
      ".job__description", "[class*='job__description']", // Greenhouse
      ".internship_details .text-container", ".text-container", // Internshala
      "[data-testid*='description' i]", "[class*='jobDescription']", "[class*='job-description']", "[id*='job-description']",
      "[class*='JobDescription']", "[itemprop='description']", "[class*='description' i]", "[id*='description' i]",
    ];
    let descEl = null;
    for (const sel of DESC) {
      descEl = [...document.querySelectorAll(sel)].find((el) => (el.innerText || "").trim().length >= 80);
      if (descEl) break;
    }

    if (descEl) {
      description = (descEl.innerText || "").trim();
      const TITLE_SELECTORS = [
        "[data-testid='jobsearch-JobInfoHeader-title']",
        "[data-testid='simpler-jobTitle']",
        "[data-testid*='jobTitle' i]",
        "[class*='JobInfoHeader-title']",
        ".job-details-jobs-unified-top-card__job-title",
        ".jobs-unified-top-card__job-title",
        "[class*='jd-header-title']",
        ".job__title",
        ".profile",
        "[class*='job-title']",
        "[class*='jobTitle']",
      ];
      // Section headings inside a job post (such as Indeed's "Job Post Details") are never the job's title.
      const SECTION = /^(about( the)? (job|role|position|company|us|this role)|(full )?job description|description|job (post details|posting details|post|posting|details|summary|overview|info|information|insights)|(role|position|posting) details|profile insights|details|responsibilities|key responsibilities|requirements|overview|qualifications|skills( required)?|what you('|’)ll do|who (we are|you are)|benefits|perks|pay|salary|compensation|shift( and schedule)?|work (setting|location)|location|company (info|overview)|activity on this job|similar jobs|report job)\b/i;
      const cleanTitle = (s) => clean(s).replace(/\s*[-–—]\s*job post$/i, "").trim();
      const isHeading = (el) => {
        const inner = /^H[1-3]$/.test(el.tagName) ? null : el.querySelector("h1, h2, h3");
        const t = cleanTitle((inner || el).textContent);
        return (
          !descEl.contains(el) &&
          t.length > 1 &&
          t.length < 150 &&
          !SECTION.test(t) &&
          (el.compareDocumentPosition(descEl) & Node.DOCUMENT_POSITION_FOLLOWING)
        );
      };
      // Walk up from the description to the smallest box holding a real job title; check specific selectors before generic headings.
      const findInAncestors = (selectors) => {
        let cur = descEl.parentElement;
        while (cur && cur !== document.body) {
          for (const sel of selectors) {
            const hit = [...cur.querySelectorAll(sel)].find(isHeading);
            if (hit) return { pane: cur, heading: hit };
          }
          cur = cur.parentElement;
        }
        return null;
      };
      const found = findInAncestors(TITLE_SELECTORS) || findInAncestors(["h1", "h2", "h3"]);
      const pane = found ? found.pane : null;
      const heading = found ? found.heading : null;
      if (heading) {
        // A title box can also hold the location (Greenhouse): use the real heading inside it when there is one.
        const inner = /^H[1-3]$/.test(heading.tagName) ? null : heading.querySelector("h1, h2, h3");
        title = cleanTitle(textOf(inner || heading));
        if (SECTION.test(title)) title = "";
        const root = pane || document;
        company = pick([
          "[data-testid='inlineHeader-companyName']", "[data-company-name]", ".job-details-jobs-unified-top-card__company-name",
          ".jobs-unified-top-card__company-name", "[class*='jd-header-comp-name']", ".company_name", "[class*='companyName']",
          "[class*='company-name']", "[class*='company_name']",
        ], root);
        place = pick([
          "[data-testid='inlineHeader-companyLocation']", "[data-testid='job-location']", "[data-testid*='location' i]",
          ".job__location", "#location_names", "[class*='location_link']",
          "[class*='jhc__loc']", "[class*='companyLocation']", "[class*='job-location']", "[class*='location']",
        ], root);
        // Still no company? The first link right after the title is almost always the company.
        if (!company) {
          const links = [...root.querySelectorAll("a")].filter(
            (a) => heading.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING && !descEl.contains(a) && textOf(a).length > 1 && textOf(a).length < 80,
          );
          company = textOf(links[0]);
        }
      }
      source = "page";
      how = "pane";
    }
  }

  // A company's own career site usually names itself.
  // Many pages are titled "<Job> at <Company>" or "Job Application for <Job> at <Company>".
  if (!company && source) company = ((document.title || "").match(/\bat\s+([^|–—-]{2,60}?)\s*(?:[|–—-]|$)/i) || [])[1] || "";
  if (!company && source) company = clean(document.querySelector("meta[property='og:site_name']")?.content);

  // Indeed company names and locations sometimes carry rating or link text; tidy the obvious bits.
  company = company.replace(/\s*\d(\.\d)?\s*out of 5 stars.*$/i, "").replace(/\s*\(opens in a new tab\)$/i, "").trim();
  place = place.split(/\s*•\s*/)[0].trim();

  // 4. Selected text wins
  const selected = (window.getSelection()?.toString() || "").trim();
  if (selected.length >= 80) {
    description = selected;
    source = source || "selection";
    if (!how || how === "pane") how = "selection";
  }

  // 5. Passive profile-ownership check for LinkedIn /in/<slug> pages (reads no profile fields text).
  let ownProfile = null;
  if (/(^|\.)linkedin\.com$/i.test(host) && /^\/in\/[^/]+/i.test(window.location.pathname)) {
    const mainEl = document.querySelector("main") || document.body;
    const cardScope = mainEl.querySelector("section, [data-view-name*='top-card'], [data-view-name*='profile-card']") || mainEl;
    const shortTxt = (el) => (el ? el.innerText ?? el.textContent ?? "" : "").trim();
    const editPath = /^\/in\/[^/]+\/(?:edit|add-edit|details)(?:\/|$)/i.test(window.location.pathname);
    const hasOwnDom =
      !!mainEl.querySelector('a[href*="/edit/intro"], a[href*="/add-edit/"], a[href*="/edit/forms/"], a[href*="/edit/skills"], button[aria-label*="Edit intro" i], button[aria-label*="Add profile section" i]') ||
      [...cardScope.querySelectorAll("button, a")].some((b) => /^(open to|add (profile )?section|enhance profile|create profile in another language)$/i.test(shortTxt(b)));
    const hasOtherDom = [...cardScope.querySelectorAll("button, a")].some(
      (b) =>
        /^(connect|follow|following|pending|accept|ignore|withdraw)$/i.test(shortTxt(b)) ||
        /^(invite .* to connect|connect with |follow |send .* a message|message )/i.test(b.getAttribute("aria-label") || ""),
    );
    if (editPath || hasOwnDom) ownProfile = true;
    else if (hasOtherDom || cardScope.querySelector('h1, h2, a[href*="contact-info"]')) ownProfile = false;
  }

  return {
    url: url.slice(0, 2000),
    title: title.slice(0, 200),
    company: company.slice(0, 120),
    location: place.slice(0, 120),
    description: description.slice(0, 20000),
    source,
    how,
    ownProfile,
    site: host.replace(/^www\./, ""),
  };
}

/* ------------------------------------------------------------------ reading the tab */
/* ------------------------------------------------------------------ filling an application form
   Runs inside the job's application form, in every frame of the tab (Greenhouse forms often sit in an iframe on
   the company's own site), so like extractFromPage it must be self-contained.
     mode "scan":   is there a form here, how many fields we know, is there a resume upload
     mode "fill":   fill the EMPTY fields we recognise from the Apply profile, attach the resume (and the cover
                    letter), outline what was filled, and list the form's other questions with a ref each (the panel
                    answers them from saved answers or AI). Then watch the page: report new steps (LinkedIn Easy Apply,
                    Indeed, Workday), remember the answers the user typed, and report Submit.
     mode "answer": put answers into questions by ref (from saved answers or AI).
   Custom dropdowns (Workday, SuccessFactors, iCIMS: a button that opens a list, or a search box with suggestions)
   are opened, the matching option is clicked, and they're closed again: that's why this function is async.
   Never submits, never presses Next, never answers personal questions (gender, caste, disability, birth date...).
   Inside an open dialog (LinkedIn / Indeed Easy Apply) only the dialog is read. */
async function applyForm(mode, payload) {
  const SENSITIVE = /\b(gender|sex|race|ethnic\w*|veteran|disab\w*|caste|(?<!(job|role|position|product|skill|functional) )category|religio\w*|birth|dob|age|marital|pronoun\w*|sexual\w*|nationality|passport|aadhaa?r|pan (card|number)|ssn|social security|password|signature|i (hereby )?(certify|confirm|agree|declare|consent)|terms|privacy policy|criminal|convict\w*|medical|health condition)\b/i;
  const RULES = [
    ["expected_ctc_lpa", /expected\s*(ctc|salary|compensation|pay|annual)|salary expectation|desired (salary|compensation|ctc)/i],
    ["current_ctc_lpa", /current\s*(ctc|salary|compensation|annual|fixed)|present ctc|\bctc\b/i],
    ["notice_period_days", /notice\s*period|how soon can you (join|start)|joining (time|period)|days to join|earliest start/i],
    ["experience_years", /total\s*(work\s*|professional\s*|it\s*)?experience|years of (total |work |professional |overall |relevant )?experience|^\s*experience\s*\(?(in )?(years|yrs)|^\s*(how many years|years of experience)\s*[*✱?]?\s*$|^\s*(work|total|overall|relevant|professional)?\s*experience\s*(\(?\s*(in )?(years|yrs)\s*\)?)?\s*[*✱]?\s*$/i],
    ["first_name", /first[\s_-]?name|given[\s_-]?name|\bfname\b|forename/i],
    ["last_name", /last[\s_-]?name|surname|family[\s_-]?name|\blname\b/i],
    ["email", /e-?mail/i],
    ["phone_country", /country\s*(phone\s*)?code|phone\s*(country\s*)?code|dial(l)?ing code|calling code|country.*phone.*code/i],
    ["phone_type", /phone\s*(device\s*)?type|type of phone/i],
    ["phone", /\bphone\b|mobile\s*(no|number|phone)|^\s*mobile\s*[*✱]?\s*$|contact\s*(number|no)|whatsapp/i],
    ["linkedin", /linked\s?in/i],
    ["github", /git\s?hub/i],
    ["portfolio", /portfolio|personal\s*(web)?site|\bwebsite\b|\bblog\b|other (link|url|website)/i],
    ["current_company", /current\s*(company|employer|organi[sz]ation)|present\s*(company|employer)|(latest|most recent)\s*(company|employer)/i],
    ["current_title", /current\s*(job\s*)?(title|role|designation|position)|present designation/i],
    ["graduation_month", /(graduation|passing|completion)\s*month|month of (graduation|passing|completion)/i],
    ["graduation_year", /graduation\s*(year|date)|year of (graduation|passing)|passing year/i],
    ["college", /college|university|(?<!high |secondary )\bschool\b|institute/i],
    ["degree", /\bdegree\b|highest qualification|education level|\bqualification\b/i],
    ["relocate", /relocat/i],
    ["postal_code", /postal|pin\s*code|\bpin\b|\bzip\b/i],
    ["address_line", /address\s*(line)?\s*1\b|street|^\s*address\s*[*✱]?\s*$|residential address|current address|^address line/i],
    ["state", /\bstate\b|province|\bregion\b/i],
    ["city", /current\s*(city|location)|^(?!.*\b(preferred|desired|willing|open to|comfortable|job|work|office)\b).*(\bcity\b|\blocation\b)|where are you (based|located)|residen/i],
    ["country", /\bcountry\b/i],
    ["full_name", /full[\s_-]?name|^\s*name\s*\*?\s*$|^your name|candidate name|legal name/i],
  ];
  // "How many years of experience do you have with React?" is about one skill, not total experience.
  const SKILL_YEARS = /years?\b.*\bexperience\b.*\b(with|in|using|on|working with)\b\s*\S|experience (with|in|using) .+ years?|years of (?!(total|work|professional|overall|relevant|it)\b)\S+ experience|\b(?!(total|work|professional|overall|relevant|it)\b)\w+ experience\s*\(?(in )?(years|yrs)/i;
  const AUTOCOMPLETE = { "given-name": "first_name", "family-name": "last_name", email: "email", tel: "phone", name: "full_name",
    "address-level2": "city", "country-name": "country", organization: "current_company", "organization-title": "current_title" };
  const TEXTLIKE = /^(text|email|tel|url|number|search|date|month|)$/;
  const JOIN_DATE = /date of joining|joining date|(expected |earliest |possible )?start(ing)? date|available (from|to (start|join))|availability date|earliest (start|joining)|when can you (start|join)|date you can (start|join)/i;
  // A field that wants a date: a date box, or a text box whose label / placeholder says date or shows a format.
  const GRAD_DATE = /graduat|date of passing|passing (date|month)|(course|degree) (completion|end)|completion date/i;
  const isDateField = (el) => el.type === "date" || el.type === "month" || /\b(dd|mm|yyyy)\b|\bdate\b/i.test(`${el.placeholder || ""} ${labelOf(el)}`);
  const COVER = /cover\s*letter|covering letter|motivation letter/i;
  const DONE = /thank(s| you) for (applying|your (application|interest))|application (was |has been )?(successfully )?(submitted|received|sent)|your application was sent|we('ve| have) received your application|successfully (submitted|applied)|you('ve| have) (successfully )?applied|application submitted/i;
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";

  // An open dialog with form fields (LinkedIn / Indeed Easy Apply) is the form; the page behind it is not.
  const dialogs = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(
    (d) => visible(d) && d.querySelector("input:not([type=hidden]), select, textarea"),
  );
  const root = dialogs.length ? dialogs[dialogs.length - 1] : document;
  // Some forms (SmartRecruiters, SuccessFactors) draw their fields inside web components, where querySelectorAll
  // can't see them: search open shadow roots too. Only elements that have a shadow root are walked into, and their
  // fields come after the page's own, so a page without web components gets exactly what it got before.
  const deepAll = (scope, sel) => {
    const out = [...scope.querySelectorAll(sel)];
    const walk = (node) => {
      for (const el of node.querySelectorAll("*")) {
        if (!el.shadowRoot) continue;
        out.push(...el.shadowRoot.querySelectorAll(sel));
        walk(el.shadowRoot);
      }
    };
    walk(scope);
    return out;
  };
  const deepOne = (scope, sel) => scope.querySelector(sel) || deepAll(scope, sel)[0] || null;

  function labelOf(el) {
    const parts = [];
    if (el.labels) for (const l of el.labels) parts.push(l.textContent);
    const by = el.getAttribute("aria-labelledby");
    if (by) for (const id of by.split(/\s+/)) parts.push(document.getElementById(id)?.textContent || "");
    if (!parts.join("").trim()) {
      // The question text near the field (Lever, Ashby): the closest ancestor holding only this one field.
      let p = el.parentElement;
      for (let i = 0; p && i < 4; i++, p = p.parentElement) {
        if (p.querySelectorAll("input:not([type=hidden]),select,textarea").length > (el.type === "radio" || el.type === "checkbox" ? 12 : 1)) break;
        const t = clean(p.textContent.replace(el.textContent || "", "")); // a select's own options aren't its label
        if (t) {
          parts.push(t.slice(0, 300));
          break;
        }
      }
    }
    return clean(parts.join(" ")).slice(0, 300);
  }
  function groupQuestion(el) {
    const set = el.closest("fieldset, [role=radiogroup], [role=group]");
    const legend = set?.querySelector("legend, [role=heading]")?.textContent || set?.getAttribute("aria-label");
    if (legend || set) return clean(legend || labelOf(set) || labelOf(el)).slice(0, 300);
    // No fieldset (Lever): the closest box holding the whole group and nothing else; its text minus the options.
    const name = el.name || el.id;
    const mates = name ? [...document.querySelectorAll(`input[name="${CSS.escape(name)}"]`)] : [el];
    let box = el.parentElement;
    while (box && !mates.every((m) => box.contains(m))) box = box.parentElement;
    for (let i = 0; box && i < 3; i++, box = box.parentElement) {
      if (box.querySelectorAll("input:not([type=hidden]),select,textarea").length > mates.length) break;
      let text = box.textContent;
      for (const m of mates) {
        const opt = m.closest("label")?.textContent || m.labels?.[0]?.textContent || "";
        if (opt) text = text.replace(opt, " ");
      }
      if (clean(text)) return clean(text).slice(0, 300);
    }
    return clean(labelOf(el)).slice(0, 300);
  }
  function describe(el) {
    return clean([labelOf(el), el.name, el.id, el.placeholder, el.getAttribute("aria-label"), el.getAttribute("data-automation-id")].filter(Boolean).join(" | "));
  }
  // Someone else's details ("Email of your reference", "Manager's phone"): never the user's own.
  const OTHER_PERSON = /\b(reference|referee|referrer|referred by|manager'?s?|supervisor|emergency|alternate|alternative|secondary|father|mother|spouse|guardian|parent)\b/i;
  const PERSONAL_KEYS = /^(email|phone|phone_country|phone_type|full_name|first_name|last_name)$/;
  function keyFor(el, desc) {
    const k = keyForRaw(el, desc);
    return k && PERSONAL_KEYS.test(k) && OTHER_PERSON.test(labelOf(el) || desc) ? null : k;
  }
  function keyForRaw(el, desc) {
    if (isDateField(el)) {
      const l = labelOf(el) || desc;
      if (/previous|past|former|last (job|company|employer)|current (job|company|employer|role)|employment|internship|project|course start/i.test(l)) return null; // work history dates: the user's
      return JOIN_DATE.test(l) ? "join_date" : GRAD_DATE.test(l) && !/\b(year)\b/i.test(l) ? "graduation_date" : GRAD_DATE.test(l) && el.type !== "date" ? "graduation_year" : null; // other dates: the user's
    }
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).pop();
    if (AUTOCOMPLETE[ac]) return AUTOCOMPLETE[ac];
    if (el.type === "email") return "email";
    if (el.type === "tel") return "phone";
    const label = labelOf(el) || desc;
    if (SKILL_YEARS.test(label)) return null;
    for (const [key, re] of RULES) if (re.test(label)) return key;
    if (!labelOf(el)) for (const [key, re] of RULES) if (re.test(desc)) return key;
    return null;
  }
  // Yes / no questions answered once in the Apply profile. Sponsorship before "authorized": "authorized to work
  // without sponsorship?" asks about authorization, "will you require sponsorship?" about sponsorship.
  const YES_NO = [
    ["needs_sponsorship", /\b(require|need)s?\b.*\bsponsor|\bsponsorship\b(?!.*\bwithout\b)/i],
    ["work_authorized", /(legally )?(authori[sz]ed|eligible|permitted|right) to work|work (authori[sz]ation|permit)\b/i],
    ["relocate", /relocat/i],
    ["office_ok", /work(ing)? from (the |our )?office|\bwfo\b|\bhybrid\b|on-?site|in[- ]office|(come|commute|report) to (the |our )?office|days? a week (in|at|from) (the )?office/i],
    ["shifts_ok", /night shifts?|rotational shifts?|\b(us|uk) shifts?\b|\bshifts?\b.*\b(ok|okay|comfortable|willing|fine)\b|\b(ok|okay|comfortable|willing|fine)\b.*\bshifts?\b/i],
    ["has_laptop", /\blaptop\b|own (computer|system|pc|device)/i],
    ["bond_ok", /\bbond\b|service agreement|employment agreement of/i],
  ];
  const prof = payload?.profile || null;
  const haveAnswer = (k) => !prof || prof[k] === "yes" || prof[k] === "no"; // scan: count it as known
  const yesNoKey = (q) => {
    if (!/\?|^\s*(are|do|does|is|will|would|can|have|has)\b/i.test(q) && !/\b(yes|no)\b/i.test(q)) return null;
    const hit = YES_NO.find(([, re]) => re.test(q));
    return hit && haveAnswer(hit[0]) ? hit[0] : null;
  };
  const yesNoOptions = (opts) => opts.some((o) => /^\s*yes\b/i.test(o)) && opts.some((o) => /^\s*no\b/i.test(o));
  // "How many years of React experience?": the skill named in the question, from the Apply profile's list.
  const normSkill = (s) => ` ${(s || "").toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim()} `;
  const skillYearsFor = (q) => {
    const list = Array.isArray(prof?.skill_years) ? prof.skill_years : [];
    const text = normSkill(q);
    let best = null;
    for (const r of list) {
      const base = normSkill(r.skill).trim().replace(/ ?js$/, "");
      if (!base) continue;
      for (const v of new Set([base, `${base}js`, `${base} js`])) {
        const i = text.indexOf(` ${v} `);
        if (i < 0) continue;
        const after = text.slice(i + v.length + 2).split(" ")[0];
        if (after === "native" && !/native/.test(base)) continue; // "React Native" is not "React"
        if (!best || v.length > best.len) best = { len: v.length, years: r.years };
      }
    }
    return best ? String(best.years) : null;
  };
  const isEmpty = (el) => (el.tagName === "SELECT" ? !el.value || el.selectedIndex <= 0 : !clean(el.value));
  const optionText = (sel) => [...sel.options].filter((o) => o.value !== "" && !o.disabled).map((o) => clean(o.textContent)).filter(Boolean);
  const radioLabel = (r) => clean(r.labels?.[0]?.textContent || r.closest("label")?.textContent || r.value);

  // Custom dropdowns: a button that opens a list (Workday "Select One"), or a search box with suggestions.
  const EMPTY_TEXT = /^(select( one| an option| one or more)?|choose( one| an option)?|please select|--+|none selected|search|)$/i;
  const comboInputs = [...root.querySelectorAll('input[role="combobox"], input[data-automation-id="searchBox"], input[aria-autocomplete="list"]')].filter(
    (el) => visible(el) && !el.disabled && !el.readOnly,
  );
  const comboSet = new Set(comboInputs);
  // (repeat-section fields are taken out of comboInputs / listButtons below, once the sections are known)
  const listButtons = [...root.querySelectorAll('button[aria-haspopup="listbox"], [role="button"][aria-haspopup="listbox"], [role="combobox"]:not(input)')].filter(
    (el) => visible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.querySelector("input"),
  );
  const isCustom = (el) => comboSet.has(el) || listButtons.includes(el);
  const pills = (el) => el.closest('[data-automation-id="multiselectInputContainer"], [data-uxi-widget-type="multiselect"], [data-automation-id="multiSelectContainer"]')?.querySelectorAll('[data-automation-id="selectedItem"], [data-automation-id="selectedItemList"] li');
  const customValue = (el) => {
    if (comboSet.has(el)) {
      const chosen = pills(el);
      return chosen && chosen.length ? [...chosen].map((c) => clean(c.textContent)).join(", ") : clean(el.value);
    }
    const t = clean(el.textContent);
    return EMPTY_TEXT.test(t) ? "" : t;
  };

  // ---- Work history / education sections that repeat a block per job ("Add" / "Add another", as on Workday).
  // Their fields are filled from the resume's jobs (fillHistory), never as the user's own current details.
  const HIST_ID = /^((workExperience|education)-\d+)--/i;
  const ADD_BTN = /^\s*(\+\s*)?add( another| more| new)?\s*(work experience|experience|employment|education|job|degree)?\s*$/i;
  const addButtonIn = (box) => [...box.querySelectorAll('button, [role="button"]')].find((b) => visible(b) && (ADD_BTN.test(clean(b.textContent)) || /^add\b/i.test(b.getAttribute("aria-label") || "")));
  const HEADS = {
    work: /^(work experience|employment( history)?|experience|work history|professional experience)\s*[*✱]?$/i,
    edu: /^(education|educational (details|qualifications?)|academics?)\s*[*✱]?$/i,
  };
  const HEADING = 'h2, h3, h4, h5, legend, [role="heading"], [data-automation-id*="sectionHeader" i]';
  const sectionFor = (kind) => {
    for (const h of root.querySelectorAll(HEADING)) {
      if (!HEADS[kind].test(clean(h.textContent))) continue;
      let box = h.parentElement;
      for (let i = 0; box && i < 4; i++, box = box.parentElement) {
        // never a box that also holds another section, or the user's own contact fields
        const otherHead = [...box.querySelectorAll(HEADING)].some((x) => x !== h && !h.contains(x) && (HEADS.work.test(clean(x.textContent)) || HEADS.edu.test(clean(x.textContent))));
        const contact = [...box.querySelectorAll("input")].some((x) => x.type === "email" || /e-?mail|first[\s_-]?name|given[\s_-]?name/i.test(`${x.id} ${x.name} ${x.getAttribute("autocomplete") || ""}`));
        if (otherHead || contact) break;
        if (addButtonIn(box)) return box;
      }
    }
    return null;
  };
  const histSections = { work: sectionFor("work"), edu: sectionFor("edu") };
  const inHistory = (el) => HIST_ID.test(el.id || "") || Object.values(histSections).some((s) => s && s.contains(el));

  const all = deepAll(root, "input, select, textarea");
  const fields = all.filter((el) => {
    if (el.disabled || el.readOnly || comboSet.has(el) || inHistory(el)) return false;
    if (el.tagName === "INPUT" && !TEXTLIKE.test((el.getAttribute("type") || "").toLowerCase()) && !/^(radio|checkbox)$/.test(el.type)) return false;
    return visible(el) || (/^(radio|checkbox)$/.test(el.type) && visible(el.closest("label, fieldset, div") || el));
  });
  const files = deepAll(root, 'input[type="file"]').filter((el) => !el.disabled);
  // File boxes are often hidden behind an "Attach" button or a drop area: read their text from around them too.
  const fileDesc = (f) => {
    const box = f.closest('[data-qa], [data-testid], [data-automation-id], [class*="upload" i], [class*="drop" i], [class*="attach" i], [class*="file" i]');
    return clean([describe(f), f.getAttribute("data-qa"), f.getAttribute("data-testid"), box && box.querySelectorAll('input[type="file"]').length === 1 ? box.textContent : "",
      box?.getAttribute("data-qa"), box?.getAttribute("data-testid"), box?.getAttribute("data-automation-id")].filter(Boolean).join(" | ")).slice(0, 400);
  };
  const isCoverInput = (f) => COVER.test(fileDesc(f));
  const OTHER_DOC = /photo|picture|headshot|image|transcript|certificate|mark ?sheet|id proof|identity|aadhaa?r|\bpan\b|passport|work sample|additional|supporting|other (doc|file)/i;
  const takesPdf = (f) => !f.accept || /pdf|application\/|\*|\.docx?/i.test(f.accept);
  const resumeInput =
    files.find((f) => /resume|\bcv\b|curriculum|bio ?data/i.test(fileDesc(f)) && !isCoverInput(f) && takesPdf(f)) ||
    files.find((f) => !isCoverInput(f) && !OTHER_DOC.test(fileDesc(f)) && takesPdf(f)) || null;
  // No file box at all, only a drop area (some career sites): the file is dropped on it.
  const dropZone = !files.length
    ? [...root.querySelectorAll('[class*="dropzone" i], [data-testid*="drop" i], [class*="file-drop" i], [class*="drop-zone" i]')].find((z) => visible(z) && /resume|\bcv\b|upload|drag/i.test(z.textContent))
    : null;
  const coverInput = files.find((f) => f !== resumeInput && isCoverInput(f) && takesPdf(f)) || null;

  // Sort every field: known profile fields, the cover-letter box, sensitive ones, and other questions.
  const known = [];
  const others = [];
  const groups = new Map(); // radio / checkbox groups by name
  let coverBox = null;
  let sensitive = 0;
  for (const el of fields) {
    if (/^(radio|checkbox)$/.test(el.type)) {
      const name = el.name || el.id;
      if (!name) continue;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(el);
      continue;
    }
    const desc = describe(el);
    const label = labelOf(el) || desc;
    if (SENSITIVE.test(label)) {
      sensitive++;
      continue;
    }
    if (el.tagName === "TEXTAREA" && COVER.test(label)) {
      coverBox = el;
      continue;
    }
    const key = el.tagName === "TEXTAREA" ? null : keyFor(el, desc);
    if (key) known.push({ el, key });
    else if (el.type === "date" || el.type === "month") continue;
    else if (el.tagName !== "TEXTAREA" && SKILL_YEARS.test(label) && (!prof || skillYearsFor(label))) known.push({ el, key: "skill_years", value: prof ? skillYearsFor(label) : "" });
    else if (el.tagName === "SELECT" && yesNoKey(label) && yesNoOptions(optionText(el))) known.push({ el, key: yesNoKey(label) });
    else if (label) others.push({ el, question: label });
  }
  for (const [name, els] of groups) {
    const q = groupQuestion(els[0]);
    if (!q) continue;
    if (SENSITIVE.test(q)) {
      sensitive++;
      continue;
    }
    const yn = els[0].type === "radio" ? yesNoKey(q) : null;
    if (yn && yesNoOptions(els.map(radioLabel))) known.push({ el: els[0], key: yn, group: els, label: q });
    else others.push({ el: els[0], question: q, group: els, name });
  }
  for (const el of [...listButtons, ...comboInputs]) {
    if (inHistory(el)) continue;
    const label = clean(labelOf(el) || el.getAttribute("aria-label") || "").replace(/\b(select one|required)\b/gi, "").trim();
    if (!label) continue;
    if (SENSITIVE.test(label)) {
      sensitive++;
      continue;
    }
    let key = null;
    if (!SKILL_YEARS.test(label)) for (const [k, re] of RULES) if (re.test(label)) {
      key = k;
      break;
    }
    if (!key && SKILL_YEARS.test(label) && (!prof || skillYearsFor(label))) known.push({ el, key: "skill_years", custom: true, label, value: prof ? skillYearsFor(label) : "" });
    else if (!key && yesNoKey(label)) known.push({ el, key: yesNoKey(label), custom: true, label });
    else if (key) known.push({ el, key, custom: true, label });
    else others.push({ el, question: label, custom: true });
  }
  const historyCount = (histSections.work ? 1 : 0) + (histSections.edu ? 1 : 0);
  const hasForm = known.length + historyCount >= 2 || ((!!resumeInput || !!dropZone) && known.length + historyCount >= 1) || (dialogs.length > 0 && (known.length + others.length > 0 || !!resumeInput));

  if (mode === "scan") {
    return { found: hasForm, fields: known.length + historyCount, questions: others.length, resumeUpload: !!resumeInput || !!dropZone, coverUpload: !!coverInput || !!coverBox, url: location.href };
  }

  const setValue = (el, v) => {
    const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    try {
      el.focus({ preventScroll: true });
    } catch {
      /* some fields refuse focus */
    }
    setter.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  };
  const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const nums = (s) => (s.match(/\d+(\.\d+)?/g) || []).map(Number);
  // "no" starts "No, I don't" but not "Not applicable"
  const startsWord = (t, want) => t.startsWith(want) && !/[a-z0-9]/i.test(t.charAt(want.length));
  // The option for a value: exact text, then starts-with, then a number inside a range ("3-5 years"), then contains.
  const pickFrom = (opts, textOf, key, v) => {
    const want = String(v).toLowerCase().trim();
    if (key === "graduation_month") {
      const i = MONTH_NAMES.findIndex((m) => m.toLowerCase() === want);
      if (i >= 0) {
        const n = String(i + 1);
        return opts.find((o) => { const t = textOf(o).toLowerCase(); return t.startsWith(want.slice(0, 3)) || t === n || t === n.padStart(2, "0"); }) || null;
      }
    }
    let hit = opts.find((o) => textOf(o).toLowerCase() === want) || opts.find((o) => startsWord(textOf(o).toLowerCase(), want));
    if (!hit && /^(experience_years|notice_period_days)$/.test(key) && !isNaN(Number(v))) {
      // "3-5 years", "15 days or less", "1 month", "10+ years", "Immediate": the option whose range holds the number
      const n = Number(v);
      const days = key === "notice_period_days";
      hit = opts.find((o) => {
        const t = textOf(o).toLowerCase();
        if (days && /immediate|serving|already/.test(t)) return n === 0 && /immediate/.test(t);
        const unit = days && /month/.test(t) ? 30 : days && /week/.test(t) ? 7 : 1;
        const [a0, b0] = nums(t);
        if (a0 === undefined) return false;
        const a = a0 * unit;
        const b = b0 === undefined ? undefined : b0 * unit;
        if (b !== undefined) return n >= a && n <= b;
        if (/\+|more|above|over|greater/.test(t)) return n >= a;
        if (/less|under|below|within|upto|up to/.test(t)) return n <= a;
        return days ? n === a : n >= a && n < a + 1;
      });
    }
    if (!hit && want.length >= 3) hit = opts.find((o) => textOf(o).toLowerCase().includes(want));
    // Phone country code: "India (+91)", "+91" when the country name isn't listed.
    if (!hit && key === "phone_country") {
      const code = (String(payload?.profile?.phone || "").match(/^\+(\d{1,3})/) || [])[1];
      if (code) hit = opts.find((o) => new RegExp(`\\+\\s?${code}\\b`).test(textOf(o)));
    }
    return hit || null;
  };
  const pickOption = (sel, key, v) => pickFrom([...sel.options].filter((o) => o.value !== "" && !o.disabled), (o) => clean(o.textContent), key, v);

  // Custom dropdowns: open, wait for the options, click the match, close. Never more than a couple of seconds.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const choiceText = (o) => clean(o.getAttribute("data-automation-label") || o.getAttribute("aria-label") || o.textContent);
  const optionsFor = (el) => {
    const id = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
    const scope = (id && document.getElementById(id)) || document;
    return [...scope.querySelectorAll('[role="option"], [data-automation-id="promptOption"], [data-automation-id="menuItem"]')].filter(
      (o) => visible(o) && o.getAttribute("aria-disabled") !== "true",
    );
  };
  const waitOptions = async (el, ms) => {
    const end = Date.now() + ms;
    for (;;) {
      const o = optionsFor(el);
      if (o.length || Date.now() > end) return o;
      await sleep(80);
    }
  };
  const press = (el) => {
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup"]) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    el.click();
  };
  const escape = (el) => {
    for (const target of [el, document.activeElement || document.body]) {
      target?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
    }
  };
  const chooseCustom = async (el, key, v) => {
    if (customValue(el)) return false;
    let opts;
    if (comboSet.has(el)) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
      setValue(el, String(v));
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      opts = await waitOptions(el, 2500);
    } else {
      el.click();
      opts = await waitOptions(el, 700);
      if (!opts.length) {
        press(el);
        opts = await waitOptions(el, 1500);
      }
    }
    const hit = pickFrom(opts, choiceText, key, v);
    if (!hit) {
      if (comboSet.has(el)) setValue(el, "");
      escape(el);
      await sleep(120);
      return false;
    }
    hit.scrollIntoView?.({ block: "nearest" });
    press(hit);
    await sleep(250);
    if (comboSet.has(el) && optionsFor(el).length) escape(el); // a multi-select stays open after a choice
    return true;
  };
  const COLORS = { profile: "#16a34a", memory: "#2563eb", ai: "#7c3aed" };
  const mark = (el, how = "profile") => {
    const target = /^(radio|checkbox)$/.test(el.type) ? el.closest("fieldset, [role=radiogroup], label") || el : el;
    target.style.outline = `2px solid ${COLORS[how] || COLORS.profile}`;
    target.style.outlineOffset = "1px";
    target.setAttribute("data-applyalter", how);
  };
  const putAnswer = (el, group, answer, how) => {
    const v = String(answer);
    if (group) {
      if (!group.length || group.some((r) => r.checked)) return false;
      if (group[0].type === "checkbox" && group.length === 1) {
        if (!/^(yes|true|checked|1)$/i.test(v)) return false;
        group[0].click();
        mark(group[0], how);
        return true;
      }
      const want = v.toLowerCase();
      const hit = group.find((r) => radioLabel(r).toLowerCase() === want) || group.find((r) => startsWord(radioLabel(r).toLowerCase(), want));
      if (!hit) return false;
      hit.click();
      mark(hit, how);
      return true;
    }
    if (!isEmpty(el)) return false;
    if (el.tagName === "SELECT") {
      const opt = pickOption(el, "", v);
      if (!opt) return false;
      setValue(el, opt.value);
    } else {
      const max = el.maxLength > 0 ? el.maxLength : 0;
      setValue(el, max ? v.slice(0, max) : v);
    }
    mark(el, how);
    return true;
  };
  const pdfFile = (f) => {
    const bin = atob(f.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], f.name, { type: "application/pdf", lastModified: Date.now() });
  };
  const dropFile = (zone, f) => {
    if (!zone || !f || !f.b64) return false;
    try {
      const dt = new DataTransfer();
      dt.items.add(pdfFile(f));
      for (const type of ["dragenter", "dragover", "drop"]) zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      mark(zone);
      return true;
    } catch {
      return false;
    }
  };
  const attachFile = (input, f) => {
    if (!input || !f || !f.b64) return false;
    try {
      const dt = new DataTransfer();
      dt.items.add(pdfFile(f));
      input.files = dt.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      const shown = input.closest("div,label,section") || input;
      if (input.files.length === 1 && visible(shown)) mark(shown);
      return input.files.length === 1;
    } catch {
      return false;
    }
  };

  // Every question gets a ref, kept on the element, so answers can be put in later (mode "answer").
  window.__applyalterRefs = window.__applyalterRefs || { n: 0, map: new Map() };
  const refs = window.__applyalterRefs;
  const refOf = (el) => {
    let r = el.getAttribute("data-applyalter-ref");
    if (!r) {
      r = `q${++refs.n}`;
      el.setAttribute("data-applyalter-ref", r);
    }
    return r;
  };

  // Required fields still empty right now (after the user's own edits), each with a ref to jump to.
  if (mode === "check") {
    const out = [];
    const seenGroups = new Set();
    const starred = (el) => /[*✱]\s*$/.test(labelOf(el)) || / required\b/i.test(el.getAttribute("aria-label") || "");
    for (const el of deepAll(root, "input:not([type=hidden]), select, textarea")) {
      if (el.disabled || el.readOnly) continue;
      const required = el.required || el.getAttribute("aria-required") === "true" || starred(el);
      if (!required) continue;
      if (el.type === "radio" || el.type === "checkbox") {
        const name = el.name || el.id;
        if (!name || seenGroups.has(name)) continue;
        seenGroups.add(name);
        const group = el.name ? [...document.querySelectorAll(`input[name="${CSS.escape(el.name)}"]`)] : [el];
        if (group.length && !group.some((r) => r.checked)) out.push({ ref: refOf(group[0]), label: groupQuestion(el) });
        continue;
      }
      if (el.type === "file") {
        if (!el.files?.length) out.push({ ref: refOf(el), label: labelOf(el) || "A file upload" });
        continue;
      }
      if (comboSet.has(el) ? !customValue(el) : visible(el) && isEmpty(el)) out.push({ ref: refOf(el), label: labelOf(el) || el.name || "A required field" });
    }
    for (const el of listButtons) {
      if ((el.getAttribute("aria-required") === "true" || starred(el)) && !customValue(el)) out.push({ ref: refOf(el), label: labelOf(el) || "A choice" });
    }
    return { empty: out.map((x) => ({ ...x, label: x.label.replace(/\s*[*✱]\s*$/, "").slice(0, 90) })), url: location.href };
  }
  if (mode === "focus") {
    const el = deepOne(document, `[data-applyalter-ref="${CSS.escape(payload.ref)}"]`);
    if (!el) return { found: false };
    const box = /^(radio|checkbox)$/.test(el.type) ? el.closest("fieldset, [role=radiogroup], li, div") || el : el;
    box.scrollIntoView({ block: "center", behavior: "smooth" });
    try {
      el.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
    const before = box.style.outline;
    box.style.outline = "3px solid #f59e0b";
    box.style.outlineOffset = "2px";
    setTimeout(() => (box.style.outline = before), 2500);
    return { found: true };
  }

  if (mode === "answer") {
    const filled = [];
    for (const a of payload.answers || []) {
      const el = deepOne(root, `[data-applyalter-ref="${CSS.escape(a.ref)}"]`) || deepOne(document, `[data-applyalter-ref="${CSS.escape(a.ref)}"]`);
      if (!el) continue;
      const how = a.source === "ai" ? "ai" : "memory";
      if (isCustom(el) || el.getAttribute("aria-haspopup") === "listbox" || el.getAttribute("role") === "combobox") {
        if (!comboSet.has(el) && !listButtons.includes(el)) {
          // the step re-rendered: treat it as a list button or a search box by what it is now
          if (el.tagName === "INPUT") comboSet.add(el);
          else listButtons.push(el);
        }
        if (await chooseCustom(el, "", a.answer)) {
          mark(el, how);
          filled.push(a.ref);
        }
        continue;
      }
      const group = /^(radio|checkbox)$/.test(el.type) && (el.name || el.id) ? [...document.querySelectorAll(`input[name="${CSS.escape(el.name || el.id)}"]`)] : null;
      if (putAnswer(el, group, a.answer, how)) filled.push(a.ref);
    }
    return { filled, url: location.href };
  }

  // ---- fill
  const p = payload.profile || {};
  // A separate country-code field means the phone field wants the number without "+91".
  const hasPhoneCode = known.some((k) => k.key === "phone_country");
  const valueFor = (key) => {
    if (key === "full_name") return [p.first_name, p.last_name].filter(Boolean).join(" ");
    if (key === "phone_country") return p.phone || p.country ? p.country || "India" : "";
    if (key === "phone_type") return p.phone ? "Mobile" : "";
    if (key === "graduation_month") return p.graduation_month ? MONTH_NAMES[Number(p.graduation_month) - 1] || "" : "";
    if (key === "graduation_date") {
      if (!p.graduation_year || !p.graduation_month) return ""; // no month: never guessed
      return `${p.graduation_year}-${String(p.graduation_month).padStart(2, "0")}-01`;
    }
    if (key === "join_date") {
      if (p.notice_period_days === "" || p.notice_period_days === undefined || p.notice_period_days === null) return "";
      const d = new Date();
      d.setDate(d.getDate() + Number(p.notice_period_days));
      return d.toISOString().slice(0, 10); // yyyy-mm-dd, put in the field's own format by fitValue
    }
    if (key === "phone" && hasPhoneCode) return String(p.phone || "").replace(/^\+\d{1,3}[\s-]*/, "").replace(/[\s-]/g, "");
    if (YES_NO.some(([k]) => k === key)) return p[key] === "yes" ? "Yes" : p[key] === "no" ? "No" : "";
    const v = p[key];
    return v === undefined || v === null ? "" : String(v);
  };
  // The profile keeps CTC in lakhs per year. A box that asks for rupees ("in INR", "per annum") or a monthly figure
  // gets it in that unit, so "6" never goes into a rupee field.
  const fitValue = (el, key, v) => {
    if (!v) return v;
    const label = `${labelOf(el)} ${el.placeholder || ""}`.toLowerCase();
    if (/_ctc_lpa$/.test(key) && !isNaN(Number(v))) {
      const lakhs = Number(v);
      const monthly = /per month|monthly|\/\s*month|p\.?m\b/.test(label);
      const rupees = /\binr\b|rupee|₹|\brs\.?\b|in numbers|absolute|amount/.test(label) && !/lakh|lac|\blpa\b/.test(label);
      if (monthly) return String(Math.round((lakhs * 100000) / 12));
      if (rupees) return String(Math.round(lakhs * 100000));
      return v;
    }
    if (el.type === "number" && key === "phone") return v.replace(/\D/g, "").slice(-10);
    if (key === "join_date" || key === "graduation_date") {
      if (el.type === "date") return v;
      if (el.type === "month") return v.slice(0, 7);
      const [y, m, d] = v.split("-");
      if (/^\s*yyyy\s*$/i.test(el.placeholder || "")) return y;
      const fmt = ((el.placeholder || "").match(/(dd|mm|yyyy|yy)[^a-z0-9]?(dd|mm|yyyy|yy)(?:[^a-z0-9]?(dd|mm|yyyy|yy))?/i) || [])[0];
      if (!fmt) return key === "graduation_date" ? `${m}/${y}` : `${d}/${m}/${y}`; // Indian forms: dd/mm/yyyy
      return fmt.replace(/yyyy/i, y).replace(/yy/i, y.slice(2)).replace(/mm/i, m).replace(/dd/i, d);
    }
    if (/^(experience_years|skill_years)$/.test(key) && /\bmonths?\b/.test(label) && !/\byears?\b/.test(label) && !isNaN(Number(v))) return String(Math.round(Number(v) * 12));
    if (key === "notice_period_days" && /month/.test(label) && !isNaN(Number(v))) return String(Math.round((Number(v) / 30) * 10) / 10);
    return v;
  };
  const LEARN = /^(city|state|address_line|postal_code|current_company|current_title|experience_years|notice_period_days|current_ctc_lpa|expected_ctc_lpa|linkedin|github|portfolio)$/;
  const filled = [];
  let alreadyFilled = 0;
  const seen = new Set();
  for (const { el, key, group, custom, label, value } of known) {
    const valueOf = () => (key === "skill_years" ? value || "" : valueFor(key));
    const rangeKey = key === "skill_years" ? "experience_years" : key;
    if (custom) {
      if (customValue(el)) {
        alreadyFilled++;
        continue;
      }
      if (key === "full_name" || ((key === "first_name" || key === "last_name") && seen.has("full_name"))) continue;
      const v = valueOf();
      if (v && (await chooseCustom(el, rangeKey, v))) {
        seen.add(key);
        mark(el);
        filled.push(label || key);
      }
      continue;
    }
    if (group) {
      if (group.some((r) => r.checked)) {
        alreadyFilled++;
        continue;
      }
      const v = valueOf();
      if (v && putAnswer(el, group, v, "profile")) filled.push(label || key);
      continue;
    }
    if (!isEmpty(el)) {
      alreadyFilled++;
      continue;
    }
    if ((key === "first_name" || key === "last_name") && seen.has("full_name")) continue;
    const v = fitValue(el, key, valueOf());
    if (!v) continue;
    if (el.tagName === "SELECT") {
      const opt = pickOption(el, rangeKey, v);
      if (!opt) continue;
      setValue(el, opt.value);
    } else {
      setValue(el, v);
    }
    seen.add(key);
    mark(el);
    // What went in, so a change the user makes can be offered for the Apply profile (only values put in as is).
    if (el.tagName !== "SELECT" && LEARN.test(key) && v === valueOf()) {
      el.setAttribute("data-applyalter-key", key);
      el.setAttribute("data-applyalter-val", v);
    }
    filled.push(labelOf(el) || key);
  }

  // ---- work history and education blocks
  const H = payload.history || {};
  const sig = (el) => `${el.id || ""} ${el.getAttribute("data-automation-id") || ""} ${el.name || ""} ${labelOf(el) || el.getAttribute("aria-label") || ""}`.toLowerCase();
  const blockFields = (box) => [...box.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea, button[aria-haspopup="listbox"], [role="combobox"]:not(input)')].filter((el) => !el.disabled);
  const blocksIn = (sec) => {
    // Workday: fields named "workExperience-3--jobTitle": one block per number
    const byId = new Map();
    for (const el of blockFields(sec)) {
      const m = (el.id || "").match(HIST_ID);
      if (m) {
        if (!byId.has(m[1])) byId.set(m[1], []);
        byId.get(m[1]).push(el);
      }
    }
    if (byId.size) return [...byId.values()];
    // elsewhere: each fieldset / group in the section that holds fields and no smaller group
    const groups = [...sec.querySelectorAll('fieldset, [role="group"]')].filter((g) => blockFields(g).length && !g.querySelector('fieldset, [role="group"]'));
    if (groups.length) return groups.map(blockFields);
    const own = blockFields(sec);
    return own.length >= 2 ? [own] : [];
  };
  const waitFor = async (ok, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (ok()) return true;
      await sleep(100);
    }
    return ok();
  };
  const putText = (el, v) => {
    if (v === null || v === undefined || v === "" || !isEmpty(el)) return false;
    if (el.tagName === "SELECT") {
      const opt = pickOption(el, "", String(v));
      if (!opt) return false;
      setValue(el, opt.value);
    } else setValue(el, el.maxLength > 0 ? String(v).slice(0, el.maxLength) : String(v));
    mark(el);
    return true;
  };
  const putChoice = async (el, values) => {
    if (customValue(el)) return false;
    if (el.tagName === "INPUT") comboSet.add(el);
    else if (!listButtons.includes(el)) listButtons.push(el);
    for (const v of values.filter(Boolean)) {
      if (await chooseCustom(el, "", v)) {
        mark(el);
        return true;
      }
    }
    return false;
  };
  const pad2 = (n) => String(n).padStart(2, "0");
  // A date in the block: separate month / year boxes, or one box ("MM/YYYY")
  const putDate = (el, s, year, month) => {
    if (!year) return false;
    if (/month/.test(s) && !/year/.test(s)) return month ? putText(el, pad2(month)) : false;
    if (/year/.test(s) && !/month/.test(s)) return putText(el, String(year));
    if (el.type === "month") return month ? putText(el, `${year}-${pad2(month)}`) : false;
    if (el.type === "date") return false; // a full date needs a day the resume doesn't have
    return putText(el, month ? `${pad2(month)}/${year}` : String(year));
  };
  const fillBlock = async (els, kind, e) => {
    let n = 0;
    for (const el of els) {
      const s = sig(el);
      const custom = el.tagName !== "INPUT" && el.tagName !== "SELECT" && el.tagName !== "TEXTAREA" || el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete") === "list" || el.getAttribute("data-automation-id") === "searchBox";
      let ok = false;
      if (kind === "work") {
        if (el.type === "checkbox") {
          if (/currently|current(ly)? work|present|still work/.test(s) && e.current && !el.checked) {
            el.click();
            mark(el);
            ok = true;
          }
        } else if (/description|responsibilit|summary|duties|achievements/.test(s)) ok = putText(el, e.description);
        else if (/start|from/.test(s) && /date|month|year/.test(s)) ok = putDate(el, s, e.start_year, e.start_month);
        else if (/end|\bto\b/.test(s) && /date|month|year/.test(s)) ok = e.current ? false : putDate(el, s, e.end_year, e.end_month);
        else if (/job ?title|jobtitle|designation|position|\btitle\b|\brole\b/.test(s)) ok = custom ? await putChoice(el, [e.title]) : putText(el, e.title);
        else if (/company|employer|organi[sz]ation/.test(s)) ok = custom ? await putChoice(el, [e.company]) : putText(el, e.company);
        else if (/location|city/.test(s)) ok = custom ? await putChoice(el, [e.location]) : putText(el, e.location);
      } else {
        if (/grade|gpa|cgpa|percentage|marks|score/.test(s)) continue;
        if (/field ?of ?study|fieldofstudy|major|speciali[sz]|discipline|branch|stream/.test(s)) ok = custom ? await putChoice(el, [e.field]) : putText(el, e.field);
        else if (/degree|qualification|course|education level/.test(s)) ok = custom || el.tagName === "SELECT" ? (custom ? await putChoice(el, [e.degree, e.level]) : putText(el, e.degree) || putText(el, e.level)) : putText(el, e.degree);
        else if (/school|universit|institut|college/.test(s)) ok = custom ? await putChoice(el, [e.school]) : putText(el, e.school);
        else if (/first ?year|from|start/.test(s) && /date|year|attended/.test(s)) ok = putDate(el, s, e.start_year, null);
        else if (/last ?year|\bto\b|end|graduat|passing|completion/.test(s) && /date|year|attended|graduat|passing/.test(s)) ok = putDate(el, s, e.end_year, null);
      }
      if (ok) n++;
    }
    return n;
  };
  const historyFilled = [];
  for (const [kind, list, cap] of [["work", H.experience || [], 5], ["edu", H.education || [], 3]]) {
    const sec = histSections[kind];
    if (!sec || !list.length) continue;
    let blocks = blocksIn(sec);
    // Only an empty section gets new blocks: when the site already made some (from the resume it read), those are filled.
    if (!blocks.length) {
      for (let i = 0; i < Math.min(list.length, cap); i++) {
        const add = addButtonIn(sec);
        if (!add) break;
        const before = blocksIn(sec).length;
        press(add);
        if (!(await waitFor(() => blocksIn(sec).length > before, 2500))) break;
      }
      blocks = blocksIn(sec);
    }
    for (let i = 0; i < blocks.length && i < list.length; i++) {
      if (await fillBlock(blocks[i], kind, list[i])) historyFilled.push(kind === "work" ? `Work experience ${i + 1}` : `Education ${i + 1}`);
    }
  }
  filled.push(...historyFilled);

  const attached = resumeInput
    ? !resumeInput.files?.length ? attachFile(resumeInput, payload.file) : true
    : dropZone && !dropZone.hasAttribute("data-applyalter") ? dropFile(dropZone, payload.file) : !!dropZone;
  let coverAttached = false;
  if (payload.coverLetter) {
    if (coverInput && !coverInput.files?.length) coverAttached = attachFile(coverInput, payload.coverLetter);
    else if (coverBox && isEmpty(coverBox) && payload.coverLetter.text) {
      setValue(coverBox, coverBox.maxLength > 0 ? payload.coverLetter.text.slice(0, coverBox.maxLength) : payload.coverLetter.text);
      mark(coverBox);
      coverAttached = true;
    }
  }

  // The other questions, still empty: the panel answers them from saved answers, or offers AI for open ones.
  const questions = [];
  for (const o of others) {
    const el = o.el;
    if (o.custom) {
      if (customValue(el)) continue;
      const required = el.getAttribute("aria-required") === "true" || / required\b|[*✱]/i.test(el.getAttribute("aria-label") || "");
      questions.push({ ref: refOf(el), question: o.question.replace(/\s*[*✱]\s*$/, "").slice(0, 300), kind: "select", options: [], custom: true, required, max_chars: 0 });
      continue;
    }
    if (o.group ? (!o.group.length || o.group.some((r) => r.checked)) : !isEmpty(el)) continue;
    const kind = o.group && o.group.length ? (o.group[0].type === "checkbox" ? "checkbox" : "radio") : el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : "text";
    const options = o.group ? o.group.map(radioLabel).filter(Boolean) : el.tagName === "SELECT" ? optionText(el) : [];
    const required = o.group ? o.group.some((r) => r.required) : el.required || el.getAttribute("aria-required") === "true";
    questions.push({ ref: refOf(el), question: o.question.replace(/\s*[*✱]\s*$/, "").slice(0, 300), kind, options: options.slice(0, 60), required: !!required, max_chars: el.maxLength > 0 ? el.maxLength : 0 });
  }

  // Required fields still empty (other than the questions above), for the user.
  const todo = [];
  for (const el of deepAll(root, "input:not([type=hidden]), select, textarea")) {
    if (el.disabled || !(el.required || el.getAttribute("aria-required") === "true")) continue;
    if (el.hasAttribute("data-applyalter-ref")) continue;
    if (el.type === "file") {
      if (!el.files?.length && el !== resumeInput && el !== coverInput) todo.push(labelOf(el) || "A file upload");
      continue;
    }
    if (el.type === "radio" || el.type === "checkbox") {
      if (el.name && ![...document.querySelectorAll(`input[name="${CSS.escape(el.name)}"]`)].some((r) => r.checked)) todo.push(groupQuestion(el));
      continue;
    }
    if (visible(el) && isEmpty(el)) todo.push(labelOf(el) || el.name || "A required field");
  }
  const missing = [...new Set(todo.map((t) => t.replace(/\s*[*✱]\s*$/, "").slice(0, 90)).filter(Boolean))].slice(0, 15);

  // ---- watch the page (once per page): new steps, the user's own answers, and Submit.
  const prevWatchJob = window.__applyalterApp?.jobId;
  window.__applyalterApp = { appId: payload.appId, jobId: payload.jobId };
  if (prevWatchJob && prevWatchJob !== payload.jobId && typeof window.__applyalterResetWatch === "function") {
    window.__applyalterResetWatch();
  }
  const send = (msg) => {
    try {
      chrome.runtime.sendMessage({ ...msg, ...window.__applyalterApp });
    } catch {
      /* the panel was closed or the extension reloaded */
    }
  };
  // The fields of the steps already seen, so only a new step is reported.
  window.__applyalterSeen = window.__applyalterSeen || new WeakSet();
  for (const el of deepAll(root, "input, select, textarea")) window.__applyalterSeen.add(el);
  if (!window.__applyalterWatch) {
    window.__applyalterWatch = true;
    // The watcher ends 30 minutes after the last fill (privacy page: "until you leave it, at most 30 minutes").
    // Each new fill in this tab starts the 30 minutes again (`__applyalterExtendWatch`), so a second job applied
    // for in the same LinkedIn/Indeed tab an hour later is still tracked.
    let until = Date.now() + 30 * 60_000;
    const live = () => Date.now() < until;
    let before = DONE.test(document.body?.innerText || "");
    const answers = new Map(); // question -> {answer, kind}: what the user answered, across steps
    const changes = new Map(); // profile key -> {key, label, was, value}: filled values the user changed
    const NUMBER_KEY = /^(experience_years|notice_period_days|current_ctc_lpa|expected_ctc_lpa)$/;
    const collect = () => {
      const scope = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(visible).pop() || document;
      const doneGroups = new Set();
      for (const el of deepAll(scope, "input, select, textarea")) {
        if (el.disabled || el.type === "hidden" || el.type === "file" || el.type === "password") continue;
        if (inHistory(el)) continue; // one job's details, not an answer to reuse
        const how = el.getAttribute("data-applyalter");
        if (how === "profile") {
          // profile fields are saved in the Apply profile already; a value the user changed is offered for it
          const k = el.getAttribute("data-applyalter-key");
          const was = el.getAttribute("data-applyalter-val");
          let now = clean(el.value);
          if (!k || !now || now === was) continue;
          if (NUMBER_KEY.test(k)) {
            if (!/^\s*[\d.,]+\s*(lpa|lakhs?|lacs?|days?|years?|yrs)?\s*$/i.test(now)) continue;
            now = String(Number(now.replace(/,/g, "").match(/\d+(\.\d+)?/)[0]));
            if (now === was) continue;
          }
          changes.set(k, { key: k, label: labelOf(el).replace(/\s*[*✱]\s*$/, "").slice(0, 80) || k, was, value: now.slice(0, 200) });
          continue;
        }
        let q = "";
        let a = "";
        let kind = "text";
        if (el.type === "radio" || el.type === "checkbox") {
          const name = el.name || el.id;
          if (!name || doneGroups.has(name)) continue;
          doneGroups.add(name);
          const group = el.name ? [...document.querySelectorAll(`input[name="${CSS.escape(el.name)}"]`)] : [el];
          const checked = group.filter((r) => r.checked);
          if (!checked.length) continue;
          q = groupQuestion(el);
          kind = el.type === "checkbox" ? "checkbox" : "radio";
          a = el.type === "checkbox" && group.length === 1 ? "Yes" : checked.map(radioLabel).join(", ");
        } else {
          if (!/^(text|email|tel|url|number|search|)$/.test(el.type || "") && el.tagName === "INPUT") continue;
          if (isEmpty(el)) continue;
          q = labelOf(el);
          kind = el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : "text";
          a = el.tagName === "SELECT" ? clean(el.options[el.selectedIndex]?.textContent) : el.value.trim();
          if (keyFor(el, describe(el)) || COVER.test(q)) continue; // profile fields and the cover letter
        }
        q = clean(q).replace(/\s*[*✱]\s*$/, "");
        if (!q || !a || SENSITIVE.test(q)) continue;
        answers.set(q, { question: q, answer: a.slice(0, 5000), kind });
      }
      // Custom dropdowns (Workday...): the chosen option is the button's text.
      for (const el of scope.querySelectorAll('button[aria-haspopup="listbox"], [role="button"][aria-haspopup="listbox"], [role="combobox"]:not(input)')) {
        if (el.getAttribute("data-applyalter") === "profile" || inHistory(el)) continue;
        const a = clean(el.textContent);
        const q = clean(labelOf(el) || el.getAttribute("aria-label") || "").replace(/\b(select one|required)\b/gi, "").replace(/\s*[*✱]\s*$/, "").trim();
        if (!q || !a || EMPTY_TEXT.test(a) || SENSITIVE.test(q) || RULES.some(([, re]) => re.test(q))) continue;
        answers.set(q, { question: q, answer: a.slice(0, 5000), kind: "select" });
      }
    };
    let watching = false;
    const onSubmit = () => {
      if (!live()) return;
      collect();
      if (watching) return;
      watching = true;
      let n = 0;
      const t = setInterval(() => {
        n++;
        if (!before && DONE.test(document.body?.innerText || "")) {
          clearInterval(t);
          watching = false;
          stopSteps();
          send({ type: "applyalter-answers", answers: [...answers.values()], changes: [...changes.values()] });
          send({ type: "applyalter-submit", state: "confirmed" });
        } else if (n >= 15) {
          clearInterval(t);
          watching = false;
          send({ type: "applyalter-submit", state: "unsure", answers: [...answers.values()], changes: [...changes.values()] });
        }
      }, 1000);
    };
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener(
      "click",
      (e) => {
        const b = e.target?.closest?.('button, input[type="submit"], [role="button"]');
        if (!b || !live()) return;
        const t = clean(b.innerText || b.value || b.getAttribute("aria-label") || "");
        if (/^(next|continue|review|save and continue|save & continue)\b/i.test(t)) collect(); // a step of a longer form
        else if (/^(submit|apply|send)\b|submit (your )?application|send application|apply now/i.test(t) && !/^apply with|^apply using/i.test(t)) onSubmit();
      },
      true,
    );
    window.addEventListener("pagehide", () => {
      if (!live()) return;
      collect();
      if (answers.size || changes.size) send({ type: "applyalter-answers", answers: [...answers.values()], changes: [...changes.values()], partial: !watching });
      if (watching) send({ type: "applyalter-submit", state: "left" });
    });

    // New step (LinkedIn / Indeed Easy Apply, Workday...): new empty fields appeared. Tell the panel, which fills
    // them the same way. Stops after 30 minutes or once the application is sent.
    let timer = null;
    const obs = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const fresh = deepAll(document, "input:not([type=hidden]), select, textarea").filter(
          (el) => !window.__applyalterSeen.has(el) && !el.disabled && (visible(el) || el.type === "file"),
        );
        if (!fresh.length) return;
        for (const el of fresh) window.__applyalterSeen.add(el);
        send({ type: "applyalter-step" });
      }, 700);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    const stopSteps = () => obs.disconnect();
    let stopTimer = setTimeout(stopSteps, 30 * 60_000);
    // Another fill: 30 more minutes from now, and the step watcher back on if it had stopped.
    window.__applyalterExtendWatch = () => {
      until = Date.now() + 30 * 60_000;
      clearTimeout(stopTimer);
      stopTimer = setTimeout(stopSteps, 30 * 60_000);
      obs.disconnect();
      obs.observe(document.body, { childList: true, subtree: true });
    };
    // A different job is filled in this tab: forget the last one's answers, and only a "thank you" that appears
    // from now on counts as this one going through.
    window.__applyalterResetWatch = () => {
      answers.clear();
      changes.clear();
      watching = false;
      before = DONE.test(document.body?.innerText || "");
      window.__applyalterExtendWatch();
    };
  } else if (typeof window.__applyalterExtendWatch === "function") {
    window.__applyalterExtendWatch();
  }

  return {
    found: hasForm,
    filled,
    alreadyFilled,
    attached,
    resumeUpload: !!resumeInput || !!dropZone,
    coverAttached,
    coverUpload: !!coverInput || !!coverBox,
    questions,
    missing,
    sensitive,
    url: location.href,
  };
}

/* After an application form was sent and the page changed: does the new page say it went through? (self-contained) */
function pageSaysApplied() {
  const DONE = /thank(s| you) for (applying|your (application|interest))|application (was |has been )?(successfully )?(submitted|received|sent)|your application was sent|we('ve| have) received your application|successfully (submitted|applied)|you('ve| have) (successfully )?applied|application submitted/i;
  return DONE.test(document.body?.innerText || "");
}

async function readTab() {
  const [tab] = await ownTab();
  const tabId = tab?.id || null;
  const tabUrl = tab?.url || "";
  if (!tabId || !/^https?:/.test(tabUrl)) return { url: "", title: "", company: "", location: "", description: "", source: "", site: "", tabId, tabUrl, readable: false };
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId }, func: extractFromPage });
    return { ...(results?.[0]?.result || {}), tabId, tabUrl, readable: true };
  } catch {
    return { url: tabUrl, title: "", company: "", location: "", description: "", source: "", site: "", tabId, tabUrl, readable: false };
  }
}

/* The parts of a link that name the job, the same list as the server's `_JOB_ID_PARAMS` (backend/agent/api.py).
   Everything else in the query string (tracking bits, session ids, a bank's or a mail site's tokens) and the #hash
   is cut before a link is sent: the server ignores them anyway when it matches a saved job. */
const JOB_ID_PARAMS = new Set(["jk", "vjk", "currentjobid", "jobid", "job_id", "gh_jid", "id", "jid", "lever-via", "reqid"]);
function lookupUrl(u) {
  try {
    const x = new URL(u);
    const keep = [...x.searchParams].filter(([k]) => JOB_ID_PARAMS.has(k.toLowerCase()));
    x.search = keep.length ? `?${new URLSearchParams(keep)}` : "";
    x.hash = "";
    return x.toString();
  } catch {
    return "";
  }
}

/* Only pages that could hold a job are looked up: a job post (looksLikeJob), a LinkedIn/Indeed job in the link, or a
   job board / ATS / careers site. Any other tab (mail, bank, news) never leaves the browser (privacy: we don't
   collect what people browse). A thank-you page after a submit still finds its job through `pendingSubmit`. */
function worthLookingUp(page) {
  if (!page) return false;
  if (looksLikeJob(page)) return true;
  return [page.tabUrl, page.url].some((u) => u && (boardJobKey(u) || looksLikeCareersSite(u)));
}

/* Is this page's job already in ApplyAlter? Match by link first, then by title + company. */
async function findSaved(page) {
  if (!page || (!page.url && !page.title) || !worthLookingUp(page)) return null;
  // Ask the server first: it ignores tracking bits in the link (Naukri's ?src=&sid= change every visit) and looks
  // through every saved job, not only the 300 the list returns. A job checked once opens as checked next time.
  // Its answer is final, {id: null} included; only a server without /find (404/405) falls back to the job list.
  // Sent as a POST body so the page's address stays out of the server's access logs.
  const ask = { url: lookupUrl(page.url || ""), title: page.title || "", company: page.company || "", location: page.location || "" };
  const missing = (e) => e && (e.status === 404 || e.status === 405);
  try {
    const r = await api("/api/jobs/find", { method: "POST", body: ask, timeoutMs: READ_TIMEOUT_MS });
    return (r && r.id) || null;
  } catch (e) {
    if (!missing(e)) throw e;
  }
  try {
    // an older server: the same question as a GET (still without the query string)
    const r = await api(`/api/jobs/find?${new URLSearchParams(ask)}`);
    return (r && r.id) || null;
  } catch (e) {
    if (!missing(e)) throw e;
  }
  const jobs = await api("/api/jobs");
  state.savedJobs = Array.isArray(jobs) ? jobs : [];
  state.jobsAt = Date.now();
  const u = normUrl(page.url);
  const t = (page.title || "").toLowerCase().trim();
  const c = (page.company || "").toLowerCase().trim();
  const hit =
    (u && state.savedJobs.find((j) => j.url && normUrl(j.url) === u)) ||
    (t && c && state.savedJobs.find((j) => (j.title || "").toLowerCase().trim() === t && (j.company || "").toLowerCase().trim() === c));
  return hit ? hit.id : null;
}

/* Match % badges on job search pages, OFF for now (user, 2026-12-22): it treated LinkedIn's /jobs/ home as a search
   and showed "0 jobs" before the list had loaded. Off = search pages get the plain "You're on <site>" screen and
   nothing is drawn on the page. Turn back on once it finds the list from the page itself instead of the URL. */
const SEARCH_BADGES = false;

function isSearchResultsUrl(u) {
  if (!u || !SEARCH_BADGES) return false;
  return (
    /(?:linkedin\.com\/jobs\/?(?:[?#].*)?$|linkedin\.com\/jobs\/(?:search|collections))/i.test(u) ||
    /indeed\.com\/jobs/i.test(u) ||
    /naukri\.com\/.*jobs/i.test(u) ||
    /foundit\.in\/srp\/results/i.test(u)
  );
}

/* Annotates visible job cards on LinkedIn, Naukri, Indeed or Foundit with ApplyAlter tracker badges.
   Runs purely locally in the active tab; nothing from the page is uploaded. */
function annotateSearchCardsInTab({ jobs, hideTracked, clear, profile, hideWeak, seen }) {
  const normText = (s) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const extractKey = (rawUrl) => {
    if (!rawUrl) return "";
    const li = rawUrl.match(/linkedin\.com\/jobs\/view\/(?:[^/]*?-)?(\d+)/i) || rawUrl.match(/currentJobId=(\d+)/i);
    if (li) return `li:${li[1]}`;
    const ind = rawUrl.match(/[?&]jk=([a-z0-9]+)/i);
    if (ind) return `ind:${ind[1].toLowerCase()}`;
    try {
      const u = new URL(rawUrl, window.location.origin);
      return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
    } catch {
      return rawUrl.trim().toLowerCase();
    }
  };

  const cardSelectors = [
    "li[data-occludable-job-id]",
    ".job-card-container",
    ".jobs-search-results__list-item",
    ".srp-jobtuple-wrapper",
    "article.jobTuple",
    ".jobTuple",
    ".job_seen_beacon",
    ".tapItem",
    ".srpResultCard",
  ];
  const cards = [];
  const seenCards = new Set();
  for (const sel of cardSelectors) {
    for (const el of document.querySelectorAll(sel)) {
      if (seenCards.has(el)) continue;
      // Skip nested matches inside an outer card already collected
      let nested = false;
      for (const existing of seenCards) {
        if (existing.contains(el) || el.contains(existing)) {
          nested = true;
          break;
        }
      }
      if (!nested) {
        seenCards.add(el);
        cards.push(el);
      }
    }
  }

  // Infinite scroll or a new results page drawn in place: tell the panel when the number of cards changes, so the
  // badges follow without a manual Rescan. The badges themselves aren't cards, so drawing them doesn't trigger it.
  const countCards = () => document.querySelectorAll(cardSelectors.join(",")).length;
  if (window.__applyalterCardsObs) {
    window.__applyalterCardsObs.disconnect();
    window.__applyalterCardsObs = null;
  }
  if (!clear && document.body) {
    let last = countCards();
    let timer = 0;
    const obs = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = countCards();
        if (now === last) return;
        last = now;
        try {
          chrome.runtime.sendMessage({ type: "applyalter-cards", url: location.href }).catch(() => obs.disconnect());
        } catch {
          obs.disconnect(); // the extension was reloaded: stop
        }
      }, 1200);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    window.__applyalterCardsObs = obs;
  }

  if (clear) {
    for (const b of document.querySelectorAll("[data-applyalter-badge], [data-applyalter-match]")) b.remove();
    for (const c of cards) {
      c.style.opacity = "";
      c.style.display = "";
      delete c.dataset.applyalterTracked;
    }
    return { total: cards.length, matched: 0 };
  }

  const byUrl = new Map();
  const byTitleCo = new Map();
  for (const j of jobs || []) {
    const k = extractKey(j.url);
    if (k) byUrl.set(k, j);
    const tc = `${normText(j.title)}|${normText(j.company)}`;
    if (normText(j.title) && normText(j.company)) byTitleCo.set(tc, j);
  }

  const labels = {
    shortlisted: ["Saved", "#1d4ed8", "#dbeafe"],
    applied: ["Applied ✓", "#15803d", "#dcfce7"],
    interview: ["Interview", "#0369a1", "#e0f2fe"],
    offer: ["Offer ★", "#15803d", "#dcfce7"],
    rejected: ["Rejected", "#52525b", "#f4f4f5"],
    skipped: ["Skipped", "#52525b", "#f4f4f5"],
  };

  /* Local match % (no AI, nothing leaves the page): title 50 + skills 25 + level 25.
     Words are matched whole ("java" is not in "javascript"). */
  const words = (s) => ` ${normText(s).replace(/[^a-z0-9+#./]+/g, " ").trim()} `;
  const has = (text, term) => term && words(text).includes(words(term));
  const GENERIC = new Set(["developer", "engineer", "software", "sde", "senior", "junior", "lead", "and", "of", "the", "jr", "sr", "i", "ii", "iii"]);
  const cores = profile
    ? [...new Set(profile.titles.flatMap((t) => words(t).trim().split(" ")).filter((w) => w.length > 1 && !GENERIC.has(w)))]
    : [];
  const AGENCY = /consultan|placement|staffing|manpower|recruitment|recruiters|hr services|hiring for (a |an |our )?(client|top|leading|mnc)/i;
  function matchOf(card) {
    const titleEl = card.querySelector("h2, h3, a.title, .job-card-list__title, .job-card-list__title--link, .jobTitle span[title], [class*='jobTitle'], a[class*='title']");
    const title = (titleEl?.textContent || "").trim();
    const text = card.textContent || "";
    if (!title) return null;
    const why = [];
    let score = 0;
    // title
    const full = profile.titles.find((t) => has(title, t));
    const core = cores.find((c) => has(title, c));
    const skillInTitle = profile.skills.find((s) => has(title, s));
    if (full) (score += 50), why.push(`title matches "${full}"`);
    else if (core) (score += 38), why.push(`title has "${core}"`);
    else if (skillInTitle) (score += 25), why.push(`title has ${skillInTitle}`);
    else why.push("title is a different role");
    // skills shown on the card (Naukri and Foundit show them; LinkedIn cards mostly don't)
    // (a card without a skills list, like most LinkedIn cards, isn't marked down when its title already fits)
    const found = profile.skills.filter((s) => has(text, s));
    if (found.length >= 2) {
      score += Math.min(25, Math.round((found.length / Math.min(3, profile.skills.length)) * 25));
      why.push(`${found.length} of your skills`);
    } else if (full || core) score += 15;
    else score += found.length * 8;
    // level: wrong-level title word, or the "2-5 Yrs" range the card shows
    const badWord = profile.levelBad.find((w) => has(title, w));
    const yrs = text.match(/(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*(?:yrs?|years?)/i);
    if (badWord) why.push(`"${badWord}" level`);
    else if (yrs && typeof profile.years === "number") {
      const lo = Number(yrs[1]), hi = Number(yrs[2]);
      if (profile.years >= lo - 1 && profile.years <= hi + 1) (score += 25), why.push(`${lo}-${hi} yrs fits`);
      else (score += 3), why.push(`asks ${lo}-${hi} yrs`);
    } else score += 18;
    const excluded = profile.excludes.find((w) => has(title, w));
    if (excluded) (score = Math.min(score, 10)), why.push(`has "${excluded}"`);
    if (badWord) score = Math.min(score, 30);
    const agency = AGENCY.test(text);
    if (agency) (score = Math.max(0, score - 10)), why.push("posted by an agency");
    return { score: Math.max(0, Math.min(100, score)), why, agency };
  }

  let matched = 0;
  let weak = 0;
  let fresh = 0;
  const seenSet = new Set(seen || []);
  const scores = [];
  for (const card of cards) {
    for (const old of card.querySelectorAll("[data-applyalter-badge], [data-applyalter-match]")) old.remove();
    card.style.opacity = "";
    card.style.display = "";

    const m = profile ? matchOf(card) : null;
    if (m) {
      scores.push(m.score);
      const tone = m.score >= 70 ? ["#14532d", "#dcfce7"] : m.score >= 45 ? ["#7a4e00", "#fdf1d6"] : ["#52525b", "#f4f4f5"];
      const tag = document.createElement("span");
      tag.setAttribute("data-applyalter-match", "1");
      tag.textContent = `${m.score}% match${m.agency ? " · Agency" : ""}`;
      tag.title = `ApplyAlter (on this page only, no AI): ${m.why.join(", ")}`;
      tag.style.cssText = `display:inline-flex;align-items:center;margin:4px 6px 2px 0;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;line-height:1.4;color:${tone[0]};background:${tone[1]};border:1px solid ${tone[0]}33;z-index:2;`;
      const at = card.querySelector("h2, h3, .job-card-list__title, a.title, .jobTitle") || card.firstElementChild;
      if (at && at.parentNode) at.parentNode.insertBefore(tag, at.nextSibling);
      else card.prepend(tag);
      if (m.score < 45) {
        weak++;
        if (hideWeak) card.style.display = "none";
        else card.style.opacity = "0.55";
      }
    }

    const liId = card.getAttribute("data-occludable-job-id") || card.getAttribute("data-job-id");
    const link = card.querySelector("a[href]");
    const rawHref = link ? link.getAttribute("href") || link.href : "";
    const indJk = card.getAttribute("data-jk") || card.querySelector("[data-jk]")?.getAttribute("data-jk");
    let cardKey = liId ? `li:${liId}` : indJk ? `ind:${indJk.toLowerCase()}` : extractKey(rawHref);
    if (!cardKey && rawHref) cardKey = extractKey(rawHref);

    let hit = cardKey ? byUrl.get(cardKey) : null;
    if (!hit) {
      const titleEl = card.querySelector("h2, h3, a.title, .job-card-list__title, .jobTitle span[title], [class*='jobTitle']");
      const compEl = card.querySelector(".job-card-container__primary-description, .companyName, [class*='comp-name'], [data-testid='company-name'], .artdeco-entity-lockup__subtitle");
      const tc = `${normText(titleEl?.textContent)}|${normText(compEl?.textContent)}`;
      if (tc !== "|") hit = byTitleCo.get(tc) || null;
    }

    if (!hit) {
      /* Not tracked yet: "New" until the user opens it once, then "Seen", so a job looked at but not acted on is
         still easy to find again (nothing is hidden). Remembered in the extension's storage, per job id. */
      if (!cardKey) continue;
      const opened = seenSet.has(cardKey);
      if (!opened) fresh++;
      const tag = document.createElement("span");
      tag.setAttribute("data-applyalter-badge", "1");
      const paint = (isSeen) => {
        tag.textContent = isSeen ? "Seen" : "New";
        tag.title = isSeen ? "ApplyAlter: you opened this job before" : "ApplyAlter: you haven't opened this job yet";
        const [fg, bg] = isSeen ? ["#52525b", "#f4f4f5"] : ["#1d4ed8", "#dbeafe"];
        tag.style.cssText = `display:inline-flex;align-items:center;margin:4px 0 2px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;line-height:1.4;color:${fg};background:${bg};border:1px solid ${fg}33;z-index:2;`;
      };
      paint(opened);
      const at = card.querySelector("h2, h3, .job-card-list__title, a.title, .jobTitle") || card.firstElementChild;
      if (at && at.parentNode) at.parentNode.insertBefore(tag, at.nextSibling);
      else card.prepend(tag);
      if (!card.dataset.applyalterSeenHook) {
        card.dataset.applyalterSeenHook = "1";
        card.addEventListener("click", () => {
          const k = card.dataset.applyalterKey;
          if (!k || seenSet.has(k)) return;
          seenSet.add(k);
          for (const b of card.querySelectorAll("[data-applyalter-badge]")) if (/^(New|Seen)$/.test(b.textContent)) {
            b.textContent = "Seen";
            b.style.color = "#52525b";
            b.style.background = "#f4f4f5";
          }
          try {
            chrome.storage.local.get("applyalterSeenCards").then((o) => {
              const list = (o.applyalterSeenCards || []).filter((x) => x !== k);
              list.push(k);
              chrome.storage.local.set({ applyalterSeenCards: list.slice(-3000) });
            }).catch(() => {});
          } catch {
            /* the extension was reloaded */
          }
        }, true);
      }
      card.dataset.applyalterKey = cardKey;
      continue;
    }
    matched++;
    card.dataset.applyalterTracked = hit.status;

    const [text, fg, bg] = labels[hit.status] || ["Tracked", "#191a23", "#e4e4e7"];
    const badge = document.createElement("span");
    badge.setAttribute("data-applyalter-badge", "1");
    badge.textContent = `ApplyAlter: ${text}`;
    badge.style.cssText = `display:inline-flex;align-items:center;margin:4px 0 2px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;line-height:1.4;color:${fg};background:${bg};border:1px solid ${fg}33;z-index:2;`;

    const anchorTarget = card.querySelector("h2, h3, .job-card-list__title, a.title, .jobTitle") || card.firstElementChild;
    if (anchorTarget && anchorTarget.parentNode) {
      anchorTarget.parentNode.insertBefore(badge, anchorTarget.nextSibling);
    } else {
      card.prepend(badge);
    }

    if (hit.status === "applied" || hit.status === "skipped" || hit.status === "rejected") {
      if (hideTracked) card.style.display = "none";
      else card.style.opacity = "0.48";
    }
  }
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  return { total: cards.length, matched, weak, fresh, scored: scores.length, avg, good: scores.filter((s) => s >= 70).length };
}

/* The same job under other names: kept in step with ROLE_FAMILIES in the web app (src/lib/portals.ts). */
const ROLE_FAMILIES = [
  { match: ["react", "reactjs", "react.js", "react js", "react developer"], variants: ["React Developer", "ReactJS Developer", "React.js Developer", "Frontend Developer", "Frontend Engineer"] },
  { match: ["react native"], variants: ["React Native Developer", "React Native Engineer", "Mobile App Developer"] },
  { match: ["mobile developer", "mobile app developer", "mobile application developer", "app developer"], variants: ["Mobile App Developer", "Mobile Developer", "Mobile Application Developer"] },
  { match: ["next.js", "nextjs", "next js"], variants: ["Next.js Developer", "React Developer", "Frontend Developer"] },
  { match: ["angular", "angularjs", "angular developer"], variants: ["Angular Developer", "AngularJS Developer", "Frontend Developer"] },
  { match: ["vue", "vue.js", "vuejs", "vue developer"], variants: ["Vue.js Developer", "VueJS Developer", "Frontend Developer"] },
  { match: ["frontend", "front end", "front-end", "ui developer"], variants: ["Frontend Developer", "Front End Developer", "Frontend Engineer", "UI Developer"] },
  { match: ["javascript", "javascript developer"], variants: ["JavaScript Developer", "Frontend Developer", "Full Stack Developer"] },
  { match: ["node", "node.js", "nodejs", "node js"], variants: ["Node.js Developer", "NodeJS Developer", "Backend Developer", "Backend Engineer"] },
  { match: ["backend", "back end", "back-end"], variants: ["Backend Developer", "Backend Engineer", "Back End Developer"] },
  { match: ["python", "python developer", "django", "fastapi", "flask"], variants: ["Python Developer", "Python Engineer", "Backend Developer"] },
  { match: ["java", "java developer", "spring boot", "spring"], variants: ["Java Developer", "Java Engineer", "Spring Boot Developer", "Backend Developer"] },
  { match: ["mern", "mern stack"], variants: ["MERN Stack Developer", "MERN Developer", "Full Stack Developer"] },
  { match: ["full stack", "fullstack", "full-stack"], variants: ["Full Stack Developer", "Fullstack Developer", "Full Stack Engineer"] },
  { match: ["software engineer", "software developer", "sde"], variants: ["Software Engineer", "Software Developer", "SDE"] },
  { match: ["data analyst", "data analytics"], variants: ["Data Analyst", "BI Analyst", "Business Intelligence Analyst"] },
  { match: ["business analyst"], variants: ["Business Analyst"] },
  { match: ["data scientist", "data science"], variants: ["Data Scientist", "Data Science"] },
  { match: ["machine learning", "ml engineer", "ai engineer", "ai/ml"], variants: ["Machine Learning Engineer", "ML Engineer", "AI Engineer", "AI/ML Engineer"] },
  { match: ["devops", "dev ops", "sre", "site reliability"], variants: ["DevOps Engineer", "Site Reliability Engineer", "SRE", "Platform Engineer"] },
  { match: ["cloud engineer", "aws engineer"], variants: ["Cloud Engineer", "AWS Engineer", "DevOps Engineer"] },
  { match: ["android", "kotlin"], variants: ["Android Developer", "Android Engineer", "Kotlin Developer"] },
  { match: ["ios", "swift", "swiftui"], variants: ["iOS Developer", "iOS Engineer", "Swift Developer"] },
  { match: ["flutter"], variants: ["Flutter Developer", "Flutter Engineer", "Mobile App Developer"] },
  { match: ["qa", "sdet", "quality assurance", "test engineer", "automation testing", "tester"], variants: ["QA Engineer", "SDET", "Quality Assurance Engineer", "Automation Test Engineer", "Software Tester"] },
  { match: ["ui/ux", "ux", "ui ux", "ux designer", "ui designer", "product designer"], variants: ["UI/UX Designer", "UX Designer", "UI Designer", "Product Designer"] },
  { match: ["product manager", "apm", "associate product manager", "product owner"], variants: ["Product Manager", "Associate Product Manager", "APM", "Product Owner"] },
  { match: ["digital marketing", "performance marketing", "growth marketing"], variants: ["Digital Marketing Executive", "Digital Marketing Specialist", "Performance Marketing Executive"] },
  { match: ["seo"], variants: ["SEO Specialist", "SEO Executive", "SEO Analyst"] },
  { match: ["content writer", "copywriter", "content marketing"], variants: ["Content Writer", "Copywriter", "Content Specialist"] },
  { match: ["technical writer"], variants: ["Technical Writer", "Documentation Writer"] },
  { match: ["hr", "human resources", "talent acquisition", "recruiter", "people operations"], variants: ["HR Executive", "HR Generalist", "Talent Acquisition", "Recruiter"] },
];

/* Copied from src/lib/portals.ts (ROLE_AREAS, SKILL_TITLES): a broad role also covers the skill titles of its
   area the user has ("Frontend Developer" + React -> "React Developer"). Keep both copies the same. */
const ROLE_AREAS = [
  { areas: ["fe"], roles: ["frontend", "front end", "front-end", "ui developer", "ui engineer"] },
  { areas: ["be"], roles: ["backend", "back end", "back-end", "api developer", "server side"] },
  { areas: ["fs", "fe", "be"], roles: ["full stack", "fullstack", "full-stack", "mern", "mean"] },
  { areas: ["be", "fe", "fs", "mob", "crm"], roles: ["software engineer", "software developer", "sde", "programmer", "web developer", "application developer", "it developer"] },
  { areas: ["mob"], roles: ["mobile", "app developer", "android", "ios"] },
  { areas: ["bi"], roles: ["data analyst", "business analyst", "bi analyst", "bi developer", "mis", "reporting analyst", "analytics"] },
  { areas: ["ds"], roles: ["data scientist", "machine learning", "ml engineer", "ai engineer", "ai/ml", "nlp", "deep learning"] },
  { areas: ["de"], roles: ["data engineer", "etl", "big data"] },
  { areas: ["ops"], roles: ["devops", "dev ops", "cloud engineer", "sre", "site reliability", "platform engineer", "system administrator", "sysadmin", "infrastructure"] },
  { areas: ["qa"], roles: ["qa", "sdet", "tester", "test engineer", "testing", "quality assurance", "quality analyst"] },
  { areas: ["des"], roles: ["designer", "ui/ux", "ux", "graphic design", "video editor", "motion graphics"] },
  { areas: ["mkt"], roles: ["marketing", "seo", "growth", "social media", "content writer", "copywriter"] },
  { areas: ["acc"], roles: ["accountant", "accounts", "accounting", "finance executive", "bookkeeper", "audit", "taxation"] },
  { areas: ["hr"], roles: ["hr", "human resources", "recruiter", "talent acquisition", "payroll"] },
  { areas: ["crm"], roles: ["crm", "erp", "sap", "salesforce", "servicenow", "dynamics"] },
];
const SKILL_TITLES = [
  // frontend
  { title: "React Developer", areas: ["fe"], need: [["react", "reactjs", "react.js"]] },
  { title: "Next.js Developer", areas: ["fe"], need: [["next.js", "nextjs"]] },
  { title: "Angular Developer", areas: ["fe"], need: [["angular", "angularjs"]] },
  { title: "Vue.js Developer", areas: ["fe"], need: [["vue", "vue.js", "vuejs", "nuxt"]] },
  { title: "JavaScript Developer", areas: ["fe"], need: [["javascript"]] },
  { title: "Shopify Developer", areas: ["fe", "fs"], need: [["shopify", "liquid"]] },
  { title: "WordPress Developer", areas: ["fe", "fs", "be"], need: [["wordpress"]] },
  // full stack
  { title: "MERN Stack Developer", areas: ["fs"], need: [["mern"]] },
  { title: "MERN Stack Developer", areas: ["fs"], need: [["react", "reactjs", "react.js"], ["node", "node.js", "nodejs", "express"]] },
  { title: "MEAN Stack Developer", areas: ["fs"], need: [["mean"]] },
  { title: "MEAN Stack Developer", areas: ["fs"], need: [["angular", "angularjs"], ["node", "node.js", "nodejs", "express"]] },
  { title: "Java Full Stack Developer", areas: ["fs"], need: [["java", "spring boot", "spring"], ["react", "reactjs", "react.js", "angular", "angularjs", "vue", "javascript", "html", "typescript"]] },
  { title: "Python Full Stack Developer", areas: ["fs"], need: [["python", "django", "flask", "fastapi"], ["react", "reactjs", "react.js", "angular", "angularjs", "vue", "javascript", "html", "typescript"]] },
  { title: ".NET Full Stack Developer", areas: ["fs"], need: [[".net", "c#", "asp.net"], ["react", "reactjs", "react.js", "angular", "angularjs", "vue", "javascript", "html", "typescript"]] },
  // backend
  { title: "Node.js Developer", areas: ["be"], need: [["node", "node.js", "nodejs", "express", "nestjs"]] },
  { title: "Java Developer", areas: ["be"], need: [["java", "spring boot", "spring"]] },
  { title: "Python Developer", areas: ["be", "ds", "de"], need: [["python", "django", "flask", "fastapi"]] },
  { title: "Golang Developer", areas: ["be"], need: [["go", "golang"]] },
  { title: "PHP Developer", areas: ["be"], need: [["php"]] },
  { title: "Laravel Developer", areas: ["be"], need: [["laravel"]] },
  { title: ".NET Developer", areas: ["be"], need: [[".net", "c#", "asp.net"]] },
  { title: "Ruby on Rails Developer", areas: ["be"], need: [["ruby", "rails", "ruby on rails"]] },
  { title: "C++ Developer", areas: ["be"], need: [["c++"]] },
  // mobile
  { title: "Android Developer", areas: ["mob"], need: [["android", "kotlin"]] },
  { title: "iOS Developer", areas: ["mob"], need: [["ios", "swift", "swiftui"]] },
  { title: "Flutter Developer", areas: ["mob"], need: [["flutter", "dart"]] },
  { title: "React Native Developer", areas: ["mob"], need: [["react native"]] },
  // data analysis / BI
  { title: "Power BI Developer", areas: ["bi"], need: [["power bi", "powerbi"]] },
  { title: "Tableau Developer", areas: ["bi"], need: [["tableau"]] },
  { title: "SQL Developer", areas: ["de"], need: [["sql", "pl/sql", "t-sql"]] },
  { title: "MIS Executive", areas: ["bi"], need: [["advanced excel", "mis", "vba"]] },
  // data science / AI
  { title: "Generative AI Engineer", areas: ["ds"], need: [["generative ai", "genai", "llm", "llms", "langchain", "rag"]] },
  { title: "NLP Engineer", areas: ["ds"], need: [["nlp", "natural language processing"]] },
  { title: "Computer Vision Engineer", areas: ["ds"], need: [["computer vision", "opencv"]] },
  // data engineering
  { title: "PySpark Developer", areas: ["de"], need: [["pyspark", "spark", "apache spark"]] },
  { title: "Snowflake Developer", areas: ["de"], need: [["snowflake"]] },
  { title: "Databricks Engineer", areas: ["de"], need: [["databricks"]] },
  { title: "Azure Data Engineer", areas: ["de"], need: [["azure", "azure data factory", "adf"]] },
  { title: "AWS Data Engineer", areas: ["de"], need: [["aws", "glue", "redshift"]] },
  // devops / cloud
  { title: "AWS DevOps Engineer", areas: ["ops"], need: [["aws"]] },
  { title: "Azure DevOps Engineer", areas: ["ops"], need: [["azure"]] },
  { title: "GCP Cloud Engineer", areas: ["ops"], need: [["gcp", "google cloud"]] },
  { title: "Kubernetes Engineer", areas: ["ops"], need: [["kubernetes", "k8s"]] },
  { title: "Linux Administrator", areas: ["ops"], need: [["linux"]] },
  // QA
  { title: "Selenium Automation Tester", areas: ["qa"], need: [["selenium"]] },
  { title: "Playwright Automation Engineer", areas: ["qa"], need: [["playwright"]] },
  { title: "Cypress Automation Engineer", areas: ["qa"], need: [["cypress"]] },
  { title: "Mobile Automation Tester", areas: ["qa"], need: [["appium"]] },
  { title: "API Tester", areas: ["qa"], need: [["postman", "rest assured", "api testing"]] },
  { title: "Performance Tester", areas: ["qa"], need: [["jmeter", "loadrunner", "performance testing"]] },
  { title: "Manual Tester", areas: ["qa"], need: [["manual testing"]] },
  // design
  { title: "Motion Graphic Designer", areas: ["des"], need: [["after effects", "motion graphics"]] },
  { title: "Video Editor", areas: ["des"], need: [["premiere pro", "video editing", "final cut pro", "davinci resolve"]] },
  // marketing
  { title: "SEO Executive", areas: ["mkt"], need: [["seo"]] },
  { title: "PPC Executive", areas: ["mkt"], need: [["google ads", "ppc", "sem"]] },
  { title: "Performance Marketing Executive", areas: ["mkt"], need: [["performance marketing", "meta ads", "facebook ads"]] },
  { title: "Social Media Executive", areas: ["mkt"], need: [["social media marketing", "social media", "smm"]] },
  { title: "Email Marketing Executive", areas: ["mkt"], need: [["email marketing"]] },
  { title: "Content Writer", areas: ["mkt"], need: [["content writing", "copywriting"]] },
  // accounts / finance
  { title: "Tally Accountant", areas: ["acc"], need: [["tally", "tally erp", "tally prime"]] },
  { title: "GST Accountant", areas: ["acc"], need: [["gst"]] },
  { title: "Tax Accountant", areas: ["acc"], need: [["taxation", "income tax", "tds"]] },
  { title: "Payroll Executive", areas: ["acc", "hr"], need: [["payroll"]] },
  // HR
  { title: "IT Recruiter", areas: ["hr"], need: [["it recruitment", "technical recruitment", "tech hiring"]] },
  // CRM / ERP platforms
  { title: "Salesforce Developer", areas: ["crm"], need: [["salesforce", "apex"]] },
  { title: "SAP ABAP Developer", areas: ["crm"], need: [["abap", "sap abap"]] },
  { title: "SAP FICO Consultant", areas: ["crm", "acc"], need: [["sap fico", "fico"]] },
  { title: "ServiceNow Developer", areas: ["crm"], need: [["servicenow"]] },
  { title: "Dynamics 365 Developer", areas: ["crm"], need: [["dynamics 365", "d365"]] },
];
/* STACK-DATA-END */

function stackTitles(role, skills) {
  const w = (s) => ` ${(s || "").toLowerCase().replace(/[^a-z0-9+#./]+/g, " ").trim()} `;
  const picked = ROLE_AREAS.filter((r) => r.roles.some((p) => w(role).includes(w(p))));
  if (!picked.length) return [];
  const main = picked[0].areas[0];
  const areas = new Set(picked.flatMap((r) => r.areas));
  const at = (group) => skills.findIndex((s) => group.some((x) => w(s).includes(w(x))));
  const out = [];
  for (const st of SKILL_TITLES) {
    if (!st.areas.some((x) => areas.has(x))) continue;
    const where = st.need.map(at);
    if (where.every((i) => i >= 0)) out.push({ title: st.title, at: Math.max(...where), main: st.areas[0] === main });
  }
  out.sort((x, y) => Number(y.main) - Number(x.main) || x.at - y.at);
  return [...new Set(out.map((x) => x.title))];
}

/** The user's titles plus the other names of the same jobs ("Frontend Developer" also matches "UI Developer"). */
function expandTitles(titles, skills = []) {
  const w = (s) => ` ${(s || "").toLowerCase().replace(/[^a-z0-9+#./]+/g, " ").trim()} `;
  const out = new Map(titles.map((x) => [w(x), x]));
  for (const t of titles) {
    const hits = ROLE_FAMILIES.flatMap((f) => f.match.filter((m) => w(t).includes(w(m))).map((m) => ({ f, m })));
    for (const { f, m } of hits) {
      if (hits.some((o) => o.m.length > m.length && w(o.m).includes(w(m)))) continue; // "react native" beats "react"
      for (const v of f.variants) if (!out.has(w(v))) out.set(w(v), v);
    }
  }
  for (const t of titles) for (const v of stackTitles(t, skills)) if (!out.has(w(v))) out.set(w(v), v);
  return [...out.values()];
}

/** Title words that mark the wrong level (same rule as the web app's Portals page), minus the user's own titles. */
function levelWords(years, titles) {
  const list =
    typeof years !== "number"
      ? ["Intern", "Internship", "Trainee", "Unpaid"]
      : years <= 2
        ? ["Senior", "Lead", "Sr", "Principal", "Staff", "Manager", "Director", "Architect", "Head", "Unpaid"]
        : years <= 5
          ? ["Intern", "Internship", "Fresher", "Trainee", "Principal", "Director", "Head", "Unpaid"]
          : ["Intern", "Internship", "Fresher", "Trainee", "Junior", "Jr", "Unpaid"];
  const own = titles.join(" ").toLowerCase().split(/[^a-z]+/);
  return list.filter((w) => !own.includes(w.toLowerCase()));
}

async function loadMatchProfile() {
  if (state.matchProfile) return state.matchProfile;
  try {
    const cfg = await api("/api/config");
    const s = cfg?.search || {};
    const titles = [...(s.keywords || []), ...(s.title_must_include || [])].filter(Boolean);
    const years = cfg?.profile?.experience_years;
    // the same titles the Portals page searches: AI titles for the profile, minus the ones switched off, plus own
    let picked = { ai: [], removed: [], added: [] };
    try {
      const st = await api("/api/search-titles");
      picked = { ai: st.ai || [], removed: st.removed || [], added: st.added || [] };
    } catch {
      /* the built-in titles are enough */
    }
    const off = new Set(picked.removed.map((x) => x.toLowerCase()));
    const own = [...picked.ai, ...picked.added];
    const matchTitles = [...expandTitles(titles, (s.skills || []).filter(Boolean)), ...own].filter((x, i, a) => !off.has(x.toLowerCase()) && a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
    state.matchProfile = titles.length
      ? { titles: matchTitles.length ? matchTitles : titles, skills: (s.skills || []).filter(Boolean), excludes: (s.title_exclude || []).filter(Boolean), years: typeof years === "number" ? years : null, levelBad: levelWords(years, titles) }
      : null;
    // what "Find jobs for me" searches: prefer a real role title (e.g. "Frontend Developer") over bare keywords like "rest"
    const cleanRole =
      picked.added[0] ||
      picked.ai[0] ||
      (s.keywords || []).find((k) => /\s/.test(String(k))) ||
      (s.title_must_include || []).find((k) => /\s/.test(String(k))) ||
      (s.keywords || [])[0] ||
      titles[0];
    state.searchPlan = (cleanRole || titles.length)
      ? { role: cleanRole || titles[0], city: (s.locations || []).filter(Boolean)[0] || "", remote: !!s.remote_ok }
      : null;
  } catch {
    state.matchProfile = null;
    state.searchPlan = null;
  }
  return state.matchProfile;
}

/* "Find jobs for me": the portal's own search page for the user's role and city, opened in this tab with the
   user's own login (nothing runs in the background, nothing is fetched by us). The same links as the web app's
   Portals page (src/lib/portals.ts). When the page has loaded, match % runs on its cards by itself. */
const NAUKRI_CITY = { bengaluru: "bangalore", gurugram: "gurgaon", "new delhi": "delhi", "delhi ncr": "delhi-ncr", kochi: "cochin", mysuru: "mysore", thiruvananthapuram: "trivandrum", vadodara: "baroda" };
const portalSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const FIND_PORTALS = [
  { id: "linkedin", name: "LinkedIn", url: (kw, city, remote) => `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(kw)}&location=${encodeURIComponent(city || "India")}&f_TPR=r604800&sortBy=DD${remote && !city ? "&f_WT=2" : ""}` },
  { id: "indeed", name: "Indeed", url: (kw, city) => `https://in.indeed.com/jobs?q=${encodeURIComponent(kw)}&l=${encodeURIComponent(city || "India")}&fromage=7&sort=date` },
  { id: "naukri", name: "Naukri", url: (kw, city) => `https://www.naukri.com/${portalSlug(kw)}-jobs${city ? `-in-${NAUKRI_CITY[city.trim().toLowerCase()] || portalSlug(city)}` : ""}?jobAge=7` },
  { id: "foundit", name: "Foundit", url: (kw, city) => `https://www.foundit.in/srp/results?query=${encodeURIComponent(kw)}&locations=${encodeURIComponent(city || "India")}` },
];

async function openPortalSearch(portal) {
  const plan = state.searchPlan;
  if (!plan) return;
  const url = portal.url(plan.role, plan.city, plan.remote);
  const [tab] = await ownTab();
  state.autoHighlight = { host: new URL(url).hostname, at: Date.now() };
  if (tab?.id) await chrome.tabs.update(tab.id, { url });
  else await chrome.tabs.create({ url });
}

const PORTAL_SITES = [
  { id: "linkedin", name: "LinkedIn", hostRx: /(^|\.)linkedin\.com$/i },
  { id: "naukri", name: "Naukri", hostRx: /(^|\.)naukri\.com$/i },
  { id: "indeed", name: "Indeed", hostRx: /(^|\.)indeed\.[a-z.]+$/i },
  { id: "foundit", name: "Foundit", hostRx: /(^|\.)foundit\.in$/i },
  { id: "instahyre", name: "Instahyre", hostRx: /(^|\.)instahyre\.com$/i },
  { id: "wellfound", name: "Wellfound", hostRx: /(^|\.)wellfound\.com$/i },
  { id: "internshala", name: "Internshala", hostRx: /(^|\.)internshala\.com$/i },
  { id: "glassdoor", name: "Glassdoor", hostRx: /(^|\.)glassdoor\.[a-z.]+$/i },
];

function detectJobPortalSite(u) {
  if (!u) return null;
  try {
    const host = new URL(u).hostname;
    return PORTAL_SITES.find((p) => p.hostRx.test(host)) || null;
  } catch {
    return null;
  }
}

function looksLikeCareersSite(u) {
  if (!u) return false;
  if (detectJobPortalSite(u)) return true;
  return /(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|workable\.com|icims\.com|bamboohr\.com|jobvite\.com|applytojob\.com|darwinbox\.|zohorecruit\.|keka\.com|rippling\.com|careers\.|jobs\.|\/careers\b|\/jobs?\b|\/openings\b|\/vacancies\b)/i.test(u);
}

function jobMatchesPortal(job, portalId) {
  if (!job || !portalId) return false;
  const src = String(job.source || "").toLowerCase();
  if (src === portalId) return true;
  try {
    const p = PORTAL_SITES.find((x) => x.id === portalId);
    return !!(p && job.url && p.hostRx.test(new URL(job.url).hostname));
  } catch {
    return false;
  }
}

function findJobsCard(currentPortal = null) {
  if (state.searchPlan === undefined) {
    loadMatchProfile().then(() => render());
    return null;
  }
  const plan = state.searchPlan;
  const activeSearchPortal = currentPortal ? FIND_PORTALS.find((p) => p.id === currentPortal.id) : null;
  const otherPortals = activeSearchPortal ? FIND_PORTALS.filter((p) => p.id !== activeSearchPortal.id) : FIND_PORTALS;
  return h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "row between", style: "align-items:flex-start" },
      h(
        "div",
        null,
        h("p", { class: "card-title", text: activeSearchPortal ? `Search ${activeSearchPortal.name} for your role` : "Search a job site" }),
        plan
          ? h("p", { class: "muted small", text: `${plan.role} · ${plan.city || "India"} · last 7 days` })
          : h("p", { class: "muted small", text: "Add the roles you want in Settings first, then search in one click." }),
      ),
      plan ? h("button", { class: "link small", type: "button", onclick: () => setView("settings") }, "Change") : null,
    ),
    !plan
      ? h("button", { class: "pri-btn sm", type: "button", onclick: () => setView("settings") }, "Open Settings")
      : activeSearchPortal
        ? h(
            "div",
            { class: "stack", style: "gap:8px" },
            h("button", { class: "pri-btn full", type: "button", onclick: () => openPortalSearch(activeSearchPortal) }, `Search ${activeSearchPortal.name} jobs ↗`),
            h(
              "div",
              { class: "portal-more" },
              h("span", { class: "muted small", text: "Other sites:" }),
              ...otherPortals.map((p) => h("button", { class: "portal-chip", type: "button", onclick: () => openPortalSearch(p) }, `${p.name} ↗`)),
            ),
          )
        : h(
            "div",
            { class: "portal-grid" },
            ...FIND_PORTALS.map((p) =>
              h(
                "button",
                { class: "portal-btn", type: "button", onclick: () => openPortalSearch(p) },
                h("span", { text: p.name }),
                h("span", { class: "muted", text: "↗" }),
              ),
            ),
          ),
    plan && SEARCH_BADGES
      ? h("p", { class: "muted small", text: "Results open with your match % on every job." })
      : null,
  );
}

/* On a job site but not on one job (LinkedIn's jobs home, a list...): only the next step, nothing else (user,
   2026-12-22: the old search shortcuts and saved-jobs list here were noise). A small picture of clicking a job in
   the list and its match showing in the panel, then what the panel does with it. */
function portalHome(siteName) {
  const bar = (w) => h("em", { style: `width:${w}%` });
  const row = (hot, a, b) => h("div", { class: `ph-row${hot ? " hot" : ""}` }, h("i"), h("div", null, bar(a), bar(b)),
    hot ? h("span", { class: "ph-ptr" }, icon("mouse-pointer-click")) : null);
  const step = (ic, title, text) => h("div", { class: "ph-step" }, h("span", null, icon(ic)), h("b", { text: title }), h("small", { text }));
  return h("section", { class: "ph-hero" },
    h("div", { class: "ph-illo", "aria-hidden": "true" },
      h("div", { class: "ph-list" }, row(false, 70, 45), row(true, 80, 50), row(false, 60, 40)),
      h("span", { class: "ph-arrow" }, icon("arrow-right")),
      h("div", { class: "ph-mini" }, h("div", { class: "ph-ring" }, h("b", { text: "82" })), bar(80), bar(60), h("span", { class: "ph-btn" }))),
    h("h2", { text: `Open any job on ${siteName}` }),
    h("p", { text: "Click a job in the list on the left. ApplyAlter reads it here in a second." }),
    h("div", { class: "ph-steps" },
      step("target", "See your fit", "Match % and what's missing"),
      step("file-text", "Tailor your resume", "Honest, for this job"),
      step("wand-sparkles", "Autofill the form", "You check, you submit")));
}

function portalJobsCard(portalSite) {
  if (!portalSite) return null;
  const rank = (j) => (j.status === "shortlisted" || j.status === "interview" ? 2000 : 0) + (typeof j.score === "number" ? 100 + j.score : 0);
  const list = (state.savedJobs || [])
    .filter((j) => j.status !== "skipped" && jobMatchesPortal(j, portalSite.id))
    .slice()
    .sort((a, b) => rank(b) - rank(a) || String(b.fetched_at || b.status_at || "").localeCompare(String(a.fetched_at || a.status_at || "")));
  const shown = list.slice(0, 6);
  return h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "row between", style: "align-items:center" },
      h("p", { class: "big", text: `Your ${portalSite.name} jobs` }),
      h("span", { class: "pill", text: `${list.length} job${list.length === 1 ? "" : "s"}` }),
    ),
    shown.length
      ? h(
          "div",
          { class: "rows" },
          ...shown.map((j) =>
            h(
              "div",
              { class: "lrow" },
              h(
                "button",
                { class: "lrow-head", type: "button", onclick: () => openJobFromList(j.id, "tab") },
                h("strong", { text: [j.title, j.company].filter(Boolean).join(" · ") || "Job" }),
                typeof j.score === "number" ? scorePill(j.score) : h("span", { class: "lrow-go", text: "→" }),
              ),
              h("span", { class: "small muted", text: [STATUS_LABELS[j.status] || j.status, j.location].filter(Boolean).join(" · ") }),
            ),
          ),
        )
      : h("p", { class: "small muted", text: `No ${portalSite.name} jobs saved yet. Open any job post on ${portalSite.name} or search above to see live Match % scores.` }),
    list.length > shown.length
      ? h("div", { class: "row between small muted" }, h("span", { text: `Showing ${shown.length} of ${list.length}` }), h("button", { class: "link small", type: "button", onclick: () => setView("new") }, "See all jobs →"))
      : null,
  );
}

/** A broader version of this search page: drops the experience filter, skills/NOT parts and title exclusions. */
function broaderSearchUrl(u) {
  try {
    const url = new URL(u);
    if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
      const kw = url.searchParams.get("keywords") || "";
      url.searchParams.set("keywords", kw.replace(/\s+NOT\s*\(.*?\)\s*$/i, "").replace(/\s+AND\s*\(.*?\)/i, "").trim());
      url.searchParams.delete("f_E");
      url.searchParams.set("f_TPR", "r2592000");
    } else if (/indeed\./.test(url.hostname)) {
      const q = url.searchParams.get("q") || "";
      url.searchParams.set("q", q.replace(/\s-title:("[^"]*"|\S+)/g, "").replace(/\)\s+\(.*?\)/, ")").trim());
      url.searchParams.set("fromage", "14");
    } else if (/naukri\.com$/.test(url.hostname)) {
      url.searchParams.delete("experience");
      url.searchParams.delete("wfhType");
      url.searchParams.set("jobAge", "30");
    } else return "";
    return url.toString() === u ? "" : url.toString();
  } catch {
    return "";
  }
}

const SCORE_SEARCH_KEY = "applyalterScoreSearch";
let autoScoreTimer = 0;

/* The switch is on: score this search page again by itself (new page, scroll, tab switch), a moment after it draws. */
function autoScoreSearch(delay = 1500) {
  if (!state.searchTracker.active || !state.me) return;
  clearTimeout(autoScoreTimer);
  autoScoreTimer = setTimeout(() => runSearchHighlight(false, { quiet: true }), delay);
}

async function runSearchHighlight(clear = false, { quiet = false } = {}) {
  const [tab] = await ownTab();
  if (!tab?.id || !isSearchResultsUrl(tab.url)) return;
  if (!quiet) chrome.storage.local.set({ [SCORE_SEARCH_KEY]: !clear }).catch(() => {});
  if (!clear && (!state.savedJobs || !state.savedJobs.length)) {
    try {
      const jobs = await api("/api/jobs");
      state.savedJobs = Array.isArray(jobs) ? jobs : [];
    } catch {
      /* ignore */
    }
  }
  const compactJobs = (state.savedJobs || []).map((j) => ({
    url: j.url || "",
    title: j.title || "",
    company: j.company || "",
    status: j.status || "shortlisted",
  }));
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: annotateSearchCardsInTab,
      args: [
        {
          jobs: compactJobs,
          hideTracked: state.searchTracker.hideTracked,
          hideWeak: state.searchTracker.hideWeak,
          clear,
          profile: clear ? null : await loadMatchProfile(),
          seen: clear ? [] : ((await chrome.storage.local.get("applyalterSeenCards").catch(() => ({}))).applyalterSeenCards || []),
        },
      ],
    });
    const out = res?.[0]?.result || { total: 0, matched: 0 };
    state.searchTracker.active = !clear;
    state.searchTracker.scoredUrl = clear ? "" : tab.url;
    state.searchTracker.matched = out.matched || 0;
    state.searchTracker.total = out.total || 0;
    state.searchTracker.weak = out.weak || 0;
    state.searchTracker.fresh = out.fresh || 0;
    if (!clear) reportSearchResults(tab.url, out);
    // a background refresh doesn't redraw the panel while the user is busy or typing in it
    const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (!quiet || (!state.busy && !typing)) render();
  } catch {
    if (!quiet) toast("Couldn't inspect search cards on this tab");
  }
}

/* How good this search page's results were for the user (match % of its cards), for the Portals page to rank the
   sites whose searches work. Once per page and size: scrolling that loads more cards updates it. */
function reportSearchResults(url, out) {
  if (!out || !out.scored || out.scored < 3 || out.avg === null) return;
  state.reportedSearches = state.reportedSearches || new Map();
  if (state.reportedSearches.get(url) === out.scored) return;
  state.reportedSearches.set(url, out.scored);
  api("/api/portal-results", { method: "POST", body: { url: url.slice(0, 2000), cards: out.scored, avg_match: out.avg, good: out.good } }).catch(() => {});
}

function searchTrackerBanner() {
  const tabUrl = state.page?.tabUrl || "";
  if (!isSearchResultsUrl(tabUrl)) return null;
  const st = state.searchTracker;
  const siteName = /naukri/i.test(tabUrl) ? "Naukri" : /indeed/i.test(tabUrl) ? "Indeed" : /foundit/i.test(tabUrl) ? "Foundit" : "LinkedIn";
  const goodCount = Math.max(0, (st.total || 0) - (st.weak || 0));
  const hideBox = h("input", { type: "checkbox", checked: !!st.hideTracked });
  const weakBox = h("input", { type: "checkbox", checked: !!st.hideWeak });
  weakBox.addEventListener("change", () => {
    state.searchTracker.hideWeak = weakBox.checked;
    if (state.searchTracker.active) runSearchHighlight(false);
    else render();
  });
  hideBox.addEventListener("change", () => {
    state.searchTracker.hideTracked = hideBox.checked;
    if (state.searchTracker.active) runSearchHighlight(false);
    else render();
  });
  const broader = st.active && st.total < 5 ? broaderSearchUrl(tabUrl) : "";
  const sw = h("button", {
    type: "button", role: "switch", class: `switch${st.active ? " on" : ""}`, "aria-checked": st.active ? "true" : "false",
    "aria-label": `Score jobs on this ${siteName} page`, onclick: () => runSearchHighlight(st.active),
  });

  const headCard = h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "row between", style: "align-items:flex-start" },
      h(
        "div",
        null,
        h("p", { class: "big" }, `Show match % on this page `, h("span", { class: "pill pill-good", text: "Free" })),
      ),
      sw,
    ),
    h("p", { class: "muted small", text: "Puts a match % and an Applied badge on every job in the list, so you can skip weak ones at a glance." }),
    h(
      "div",
      { class: "mini-preview-wrap", style: st.active ? "" : "opacity:0.45" },
      h("span", { class: "mini-lbl", text: "What you see on the job list" }),
      h(
        "div",
        { class: "mini-listing" },
        h("div", { class: "min0" }, h("p", { style: "font-size:12px;font-weight:700", text: "Frontend Engineer · Example" }), h("p", { class: "muted", style: "font-size:12px", text: "Bengaluru · 2d ago" })),
        h("div", { style: "display:flex;flex-direction:column;align-items:flex-end;gap:3px" }, h("span", { class: "pill pill-good", text: "92% match" }), h("span", { class: "pill pill-dark", style: "font-size:12px", text: "Applied ✓" })),
      ),
    ),
  );

  if (!st.active) return headCard;

  const statsCard = h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "row between" },
      h("strong", { style: "font-size:13px", text: `On this page (${st.total || 0} jobs)` }),
      h("button", { class: "icon-btn", type: "button", title: "Score again", "aria-label": "Score again", onclick: () => runSearchHighlight(false) }, icon("refresh-cw")),
    ),
    h("p", { class: "muted small", text: "Stays on: badges update by themselves as you scroll, change pages or open another search." }),
    h(
      "div",
      { class: "scan-stats" },
      h("div", { class: "stat-tile" }, h("span", { class: "stat-num", style: "color:var(--green)", text: String(st.fresh || 0) }), h("span", { class: "stat-lbl", text: "New to you" })),
      h("div", { class: "stat-tile" }, h("span", { class: "stat-num", style: "color:var(--success)", text: String(goodCount) }), h("span", { class: "stat-lbl", text: "Good fit" })),
      h("div", { class: "stat-tile" }, h("span", { class: "stat-num", text: String(st.matched || 0) }), h("span", { class: "stat-lbl", text: "Saved / Applied" })),
      h("div", { class: "stat-tile" }, h("span", { class: "stat-num muted", text: String(st.weak || 0) }), h("span", { class: "stat-lbl", text: "Low fit" })),
    ),
    h(
      "div",
      { class: "toggle-list" },
      h("label", { class: "toggle-row" }, h("div", null, h("strong", { style: "display:block", text: "Hide low fit (<50%)" }), h("span", { class: "muted", style: "font-size:12px", text: `Dims wrong level & agency posts (${st.weak || 0})` })), weakBox),
      h("label", { class: "toggle-row" }, h("div", null, h("strong", { style: "display:block", text: "Hide Applied & Skipped" }), h("span", { class: "muted", style: "font-size:12px", text: `Keep only fresh untouched listings (${st.matched || 0})` })), hideBox),
    ),
    broader
      ? h("div", { class: "row between small muted" }, h("span", { text: st.total ? `Only ${st.total} jobs here.` : "No jobs on this search." }), h("button", { class: "link small", type: "button", onclick: () => chrome.tabs.update({ url: broader }) }, "Broaden search →"))
      : null,
  );
  return h("div", { class: "stack" }, headCard, statsCard);
}

function freshTailor() {
  return {
    view: "resume",
    mode: "resume",
    saveStatus: "saved",
    similar: undefined,
    similarJobId: null,
    prePicked: [],
    preNote: "",
    proj: { url: "", openImport: false, repos: null, draft: null, review: null },
    fix: { i: 0, finished: false, showAuto: false, off: [], ans: {}, own: {}, ownOpen: false, extra: "" },
    strong: { qs: null, collapsed: false, i: 0, open: "m", ans: {}, end: false, extra: "" },
  };
}

/* An AI action takes 10-30 s and the user may open another job meanwhile. Its result belongs to the job it ran
   for: merge it only while that job is still the one on screen (before, job A's cover letter or tailored resume
   landed on job B's screen, ready to be copied and sent to the wrong company). The server saved it either way. */
const isOpenJob = (id) => !!(state.job && state.job.id === id);
function patchJob(id, patch) {
  if (isOpenJob(id)) state.job = { ...state.job, ...patch };
  return isOpenJob(id);
}

/* The open job read again after its resume changed (score, rule check, tailored match), keeping everything else on
   screen (Apply scan, notes, people). loadJob would reset all of that; this only swaps the job record. */
async function refreshOpenJob(id) {
  const fresh = await api(`/api/jobs/${id}`);
  if (isOpenJob(id)) {
    state.job = fresh;
    state.reqs = null; // match report: read again (the server marks it stale if the resume changed)
  }
  upsertSavedJobCache(fresh);
  return fresh;
}

/* `stale` (from detect): returns true once the user has moved to another tab/page since this load started; the
   job that comes back late is then dropped instead of landing on the other page. Returns false when dropped. */
async function loadJob(id, stale = null) {
  const job = await api(`/api/jobs/${id}`);
  if (stale && stale()) return false;
  // the fill session, "did it go through?" and a form left mid-way belong to one job: a new job starts clean
  if (state.applySession && state.applySession.jobId !== id) state.applySession = null;
  if (state.askSubmit && state.askSubmit.jobId !== id) state.askSubmit = null;
  state.job = job;
  state.tab = "match";
  state.matchView = "tailored";
  state.descOpen = false;
  state.tailor = freshTailor();
  state.people = undefined;
  state.warm = undefined;
  state.ro = null;
  state.followup = undefined;
  state.reqs = null; // match report: read again (the server marks it stale if the job or resume changed)
  state.note = null;
  state.openAcc = {};
  state.apply = freshApply();
  state.lastJob = { id: state.job.id, at: Date.now() };
  keep(LAST_JOB_KEY, { ...state.lastJob, uid: state.me?.id });
  rememberTabJob(state.page && state.page.tabId, { id: state.job.id });
  return true;
}

/* The job each tab was showing, kept for this browser session (chrome.storage.session), so a tab opened from it
   (LinkedIn's "Apply" opening the company's form in a new tab) gets its own panel with the same job, not an empty
   one. A saved job keeps its id; a job not saved yet keeps what was read from the post. */
const TAB_JOBS_KEY = "applyalterTabJobs";
const TAB_JOB_TTL = 3 * 60 * 60_000;
async function rememberTabJob(tabId, entry) {
  if (!tabId || !chrome.storage.session) return;
  try {
    const all = (await chrome.storage.session.get(TAB_JOBS_KEY))[TAB_JOBS_KEY] || {};
    all[tabId] = { ...entry, at: Date.now() };
    const keep = Object.entries(all).filter(([, v]) => Date.now() - v.at < TAB_JOB_TTL).sort((a, b) => b[1].at - a[1].at).slice(0, 25);
    await chrome.storage.session.set({ [TAB_JOBS_KEY]: Object.fromEntries(keep) });
  } catch {
    /* session storage is a nice-to-have */
  }
}

/* What the tab that opened this one was showing, with that tab's site name. */
async function jobFromOpener(tabId) {
  if (!tabId || !chrome.storage.session) return null;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.openerTabId) return null;
    const all = (await chrome.storage.session.get(TAB_JOBS_KEY))[TAB_JOBS_KEY] || {};
    const hit = all[tab.openerTabId];
    if (!hit || Date.now() - hit.at > TAB_JOB_TTL) return null;
    const parent = await chrome.tabs.get(tab.openerTabId).catch(() => null);
    let from = "";
    try { from = parent && parent.url ? new URL(parent.url).hostname.replace(/^www\./, "") : ""; } catch { from = ""; }
    return { ...hit, from };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ portal profile optimizer */
/* On the user's OWN profile (LinkedIn, Naukri, Instahyre, Foundit): read it only when they press the button,
   let them correct what was read, score it free against live jobs for their role, and suggest a headline,
   summary and skills from their resume only. LinkedIn gets Copy only (no writing into LinkedIn's page);
   the others can Fill the edit box the user has opened. The user always presses Save on the portal. */
const PROFILE_PORTALS = [
  { id: "linkedin", name: "LinkedIn", rx: /^https:\/\/([a-z]{2,3}\.|www\.)?linkedin\.com\/in\/[^/?#]+(?:\/(?:edit|add-edit|details)(?:\/.*)?)?\/?(?:[?#].*)?$/i, fill: true },
  { id: "naukri", name: "Naukri", rx: /^https:\/\/(www\.)?naukri\.com\/mnjuser\/profile/i, fill: true },
  { id: "instahyre", name: "Instahyre", rx: /^https:\/\/(www\.)?instahyre\.com\/candidate\/profile/i, fill: true },
  { id: "foundit", name: "Foundit", rx: /^https:\/\/(www\.)?foundit\.in\/(seeker|rio)\/profile/i, fill: true },
];

function profilePortal(u) {
  return PROFILE_PORTALS.find((p) => p.rx.test(u || "")) || null;
}

function profileKey(u) {
  if (!u) return "";
  try {
    const parsed = new URL(u);
    const li = parsed.pathname.match(/^(\/in\/[^/]+)/i);
    if (/linkedin\.com$/i.test(parsed.hostname) && li) return `linkedin:${li[1].toLowerCase()}`;
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "").toLowerCase();
  } catch {
    return String(u).split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase();
  }
}

/* Runs inside the profile tab (injected only when the user presses "Read my profile"). */
function extractProfile(portal) {
  const clean = (t) =>
    (t || "")
      .replace(/\b\w*OneTheme\b/g, "") // Naukri's icon-font words
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const txt = (el) => clean(el ? el.innerText ?? el.textContent : "");
  const short = (el) => (el ? el.innerText ?? el.textContent ?? "" : "").trim();
  // The text that belongs to a heading: climb from the heading until the block holds more than the heading.
  function section(rx) {
    const heads = [...document.querySelectorAll("h1,h2,h3,h4,h5,span,div,label,p")].filter(
      (el) => el.children.length <= 3 && short(el).length < 40 && rx.test(short(el)),
    );
    for (const hd of heads) {
      let box = hd.parentElement;
      for (let i = 0; i < 4 && box && box !== document.body; i++, box = box.parentElement) {
        const rest = txt(box).replace(short(hd), "").trim();
        if (rest.length > 2) return rest.slice(0, 6000);
      }
    }
    return null;
  }
  const lines = (t) =>
    (t || "")
      .split(/\n|,|•|\|/)
      .map((s) => s.trim())
      .filter((s) => s && s.length <= 40 && !/^(show all|see all|edit|add|endorse|skills?|key skills|\d+ endorsements?.*)$/i.test(s));
  const noticeLine = () => {
    const l = (document.body.innerText || "").split("\n").find((x) => /notice/i.test(x) && x.length < 80);
    return l ? l.trim() : null;
  };

  if (portal === "linkedin") {
    const main = document.querySelector("main") || document.body;
    const cardScope = main.querySelector("section, [data-view-name*='top-card'], [data-view-name*='profile-card']") || main;
    const hasOtherDom = [...cardScope.querySelectorAll("button, a")].some(
      (b) =>
        /^(connect|follow|following|pending|accept|ignore|withdraw)$/i.test(short(b)) ||
        /^(invite .* to connect|connect with |follow |send .* a message|message )/i.test(b.getAttribute("aria-label") || ""),
    );
    const editPath = /^\/in\/[^/]+\/(?:edit|add-edit|details)(?:\/|$)/i.test((document.location && document.location.pathname) || "");
    const own =
      editPath ||
      !!main.querySelector('a[href*="/edit/intro"], a[href*="/add-edit/"], a[href*="/edit/forms/"], a[href*="/edit/skills"], button[aria-label*="Edit intro" i], button[aria-label*="Add profile section" i]') ||
      [...cardScope.querySelectorAll("button, a")].some((b) => /^(open to|add (profile )?section|enhance profile|create profile in another language)$/i.test(short(b))) ||
      (!hasOtherDom && !cardScope.querySelector('h1, h2, a[href*="contact-info"]'));
    const cleanSec = (raw, titleRx, titleStartRx) => {
      if (!raw) return "";
      const ls = raw
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      while (ls.length && titleRx.test(ls[0])) ls.shift();
      let joined = ls.join("\n");
      if (titleStartRx) joined = joined.replace(titleStartRx, "");
      return joined
        .replace(/(\u2026|\.\.\.)?\s*see (more|less)\s*$/i, "")
        .trim()
        .slice(0, 6000);
    };
    const sec = (id, titleRx, titleStartRx) => {
      const a = document.getElementById(id);
      const s = a && a.closest("section, [data-view-name], .artdeco-card");
      if (s && s !== main && s !== document.body) {
        const out = cleanSec(txt(s), titleRx, titleStartRx);
        if (out) return out;
      }
      const hds = [...main.querySelectorAll("h2, h3, [role='heading']")].filter((el) => titleRx.test(short(el)));
      for (const hd of hds) {
        let box = hd.parentElement;
        for (let i = 0; i < 4 && box && box !== main && box !== document.body; i++, box = box.parentElement) {
          const out = cleanSec(txt(box), titleRx, titleStartRx);
          if (out.length > 2) return out;
        }
      }
      return null;
    };

    let headline = txt(main.querySelector(".text-body-medium.break-words, [data-generated-suggestion-target] + div .text-body-medium"));
    let location = txt(main.querySelector(".text-body-small.inline.t-black--light.break-words"));
    if (!headline || !location) {
      const contact =
        main.querySelector('a[href*="contact-info"]') ||
        [...main.querySelectorAll("a, button")].find((el) => /^contact info$/i.test(short(el)));
      const anchor = contact || main.querySelector("h1") || main.querySelector("h2");
      let topCard = anchor && anchor.closest("section, [data-view-name*='top-card'], [data-view-name*='profile-card']");
      if (!topCard && anchor) {
        let cur = anchor.parentElement;
        for (let i = 0; i < 5 && cur && cur !== main && cur !== document.body; i++, cur = cur.parentElement) {
          if ((cur.querySelector("h1, h2") || (contact && cur.contains(contact))) && txt(cur).length > 20) topCard = cur;
        }
      }
      topCard = topCard || main.querySelector("section") || main;

      if (!location && contact) {
        let box = contact.parentElement;
        for (let i = 0; i < 3 && box && box !== topCard && box !== main; i++, box = box.parentElement) {
          const raw = txt(box)
            .replace(/contact\s*info/gi, "")
            .replace(/\d[\d,]*\+?\s*(connections?|followers?)/gi, "")
            .replace(/^[\s·•|,]+|[\s·•|,]+$/g, "")
            .trim();
          if (raw.length >= 2 && raw.length <= 100 && !/open to|enhance profile|add section/i.test(raw)) {
            location = raw;
            break;
          }
        }
      }
      if (!location) {
        const line = txt(topCard)
          .split("\n")
          .map((s) => s.trim())
          .find(
            (s) =>
              s.length >= 3 &&
              s.length <= 80 &&
              /,/.test(s) &&
              !/\b(connections?|followers?|contact info|open to|enhance|recruiters|year|yoe)\b/i.test(s) &&
              !/\|/.test(s) &&
              s !== headline,
          );
        if (line) location = line;
      }

      if (!headline) {
        const nameEl =
          topCard.querySelector("h1") ||
          topCard.querySelector("h2") ||
          [...topCard.querySelectorAll("p, span, div")].find(
            (el) =>
              !el.closest("button, a, ul, nav") &&
              !el.children.length &&
              short(el).length >= 2 &&
              short(el).length <= 60 &&
              !/^(he\/him|she\/her|they\/them|ze\/hir|verified|contact info|open to|1st|2nd|3rd)$/i.test(short(el)),
          );
        const skipRx = /^(he\/him|she\/her|they\/them|ze\/hir|verified|contact info|open to|add section|enhance profile|resources|1st|2nd|3rd|\d+\+?)$/i;
        const cands = [...topCard.querySelectorAll("p, div, span")].filter((el) => {
          if (el.closest("button, a, ul, nav")) return false;
          if (nameEl && (el === nameEl || el.contains(nameEl) || nameEl.contains(el))) return false;
          if (nameEl && !(nameEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
          if (contact && !(contact.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING)) return false;
          if ([...el.children].some((ch) => /^(DIV|P|UL|SECTION|BUTTON)$/i.test(ch.tagName))) return false;
          const t = txt(el);
          if (t.length < 6 || t.length > 300) return false;
          if (skipRx.test(t) || t === location || /^\d[\d,]*\+?\s*(connections?|followers?)$/i.test(t)) return false;
          if (/^(open to work|recruiters only|show details|get started|share that)/i.test(t)) return false;
          return true;
        });
        if (cands.length) headline = txt(cands[0]);
      }
    }

    const skillsShown = sec("skills", /^skills$/i, /^skills(?:\s+|(?=[A-Z]))/i);
    return {
      own,
      headline,
      summary: sec("about", /^about( me)?$/i, /^about(?:\s*me)?(?:\s+|(?=[A-Z]))/i) || "",
      skills: null, // the profile page shows only a few skills; LinkedIn searches the whole profile anyway
      experience_text: [sec("experience", /^experience$/i, /^experience(?:\s+|(?=[A-Z]))/i), skillsShown].filter(Boolean).join("\n"),
      notice_period: null,
      location: location || null,
    };
  }
  const skills = section(/^(key skills|skills)$/i);
  return {
    own: true, // these addresses are only ever the signed-in user's own profile
    headline: section(/^(resume headline|profile headline|headline)$/i) || "",
    summary: section(/^(profile summary|summary|about( me)?)$/i) || "",
    skills: skills === null ? null : lines(skills).slice(0, 100),
    experience_text: section(/^(employment|work experience|experience)$/i) || "",
    notice_period: noticeLine(),
    location: null,
  };
}

/* Runs inside the profile tab: put text into the edit box the user opened (never presses Save). */
function fillProfileField(text, what) {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const editable = (el) =>
    el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search)?$/i.test(el.getAttribute("type") || "")) || el.isContentEditable);
  const labelText = (el) => {
    const id = el.id ? CSS.escape(el.id) : "";
    const forLbl = id ? document.querySelector(`label[for="${id}"]`) : null;
    const wrap = el.closest("label, .artdeco-text-input--container, .fb-dash-form-element, .field");
    const wrapLbl = wrap ? wrap.querySelector("label, legend, span") : null;
    return [
      el.getAttribute("aria-label"),
      el.getAttribute("placeholder"),
      el.getAttribute("name"),
      el.id,
      forLbl && (forLbl.innerText || forLbl.textContent),
      wrapLbl && (wrapLbl.innerText || wrapLbl.textContent),
    ]
      .filter(Boolean)
      .join(" ");
  };
  let el = document.activeElement;
  if (!editable(el) || !vis(el)) {
    const boxes = [...document.querySelectorAll('[role="dialog"], .artdeco-modal, .modal, .lightbox, [class*="modal" i], [class*="drawer" i], [class*="layer" i]')].filter(vis);
    const scope = boxes[boxes.length - 1];
    if (!scope) return { ok: false, why: "open" };
    const fields = [...scope.querySelectorAll('textarea, input[type="text"], input:not([type]), [contenteditable="true"]')].filter(vis);
    const rx =
      what === "Headline"
        ? /\bheadline\b/i
        : what === "Summary"
          ? /\b(about|summary)\b/i
          : what === "Skills"
            ? /\bskills?\b/i
            : null;
    const byName = rx ? fields.find((f) => rx.test(labelText(f))) : null;
    const area = fields.filter((f) => f.tagName === "TEXTAREA" || f.isContentEditable);
    el = byName || (area.length === 1 ? area[0] : fields.length === 1 ? fields[0] : null);
    if (!el) return { ok: false, why: fields.length ? "many" : "open" };
  }
  el.focus();
  if (el.isContentEditable) {
    document.execCommand("selectAll");
    document.execCommand("insertText", false, text);
  } else {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return { ok: true };
}

/* Runs inside LinkedIn profile tab when the user clicks "Fill on page" before opening the pencil modal. */
function openProfileEditBox(what) {
  const click = (el) => {
    if (!el) return false;
    el.click();
    return true;
  };
  if (what === "Headline") {
    return click(
      document.querySelector('a[href*="/edit/intro"], button[aria-label*="Edit intro" i]') ||
        [...document.querySelectorAll("main button, main a")].find((el) => /edit intro/i.test(el.getAttribute("aria-label") || "")),
    );
  }
  if (what === "Summary") {
    const byHref = document.querySelector('a[href*="/edit/forms/summary"]');
    if (click(byHref)) return true;
    const aboutHd =
      document.getElementById("about") ||
      [...document.querySelectorAll("main h2, main h3, main [role='heading']")].find((h) => /^about$/i.test((h.innerText || h.textContent || "").trim()));
    const sec = aboutHd && aboutHd.closest("section, [data-view-name], .artdeco-card");
    if (sec) {
      return click(sec.querySelector('a[href*="edit"], button[aria-label*="Edit" i], button'));
    }
  }
  return false;
}

function profileState() {
  const url = (state.page && state.page.tabUrl) || "";
  const key = profileKey(url);
  if (!state.profile || state.profile.key !== key) state.profile = { key, url, fields: null, own: null, trusted: false, audit: null, rewrite: null };
  else state.profile.url = url;
  return state.profile;
}

async function readProfile(portal) {
  const tabId = await activeTabId();
  const res = await chrome.scripting.executeScript({ target: { tabId }, func: extractProfile, args: [portal.id] });
  const out = res?.[0]?.result;
  if (!out) throw new Error("Couldn't read this page. Scroll through your profile once, then try again.");
  const ps = profileState();
  ps.own = out.own;
  delete out.own;
  ps.fields = out;
  ps.audit = null;
  ps.rewrite = null;
}

async function fillOnPage(text, what) {
  const tabId = await activeTabId();
  const tryFill = async () => {
    const res = await chrome.scripting.executeScript({ target: { tabId }, func: fillProfileField, args: [text, what] });
    return res?.[0]?.result || { ok: false, why: "open" };
  };
  let r = await tryFill();
  if (!r.ok && r.why === "open" && (what === "Headline" || what === "Summary")) {
    const opened = await chrome.scripting.executeScript({ target: { tabId }, func: openProfileEditBox, args: [what] });
    if (opened?.[0]?.result) {
      for (let i = 0; i < 10 && !r.ok && r.why === "open"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        r = await tryFill();
      }
    }
  }
  if (r.ok) toast(`${what} filled in. Check it, then press Save on the page.`);
  else
    showErrorModal(
      r.why === "many"
        ? `Click inside the ${what.toLowerCase()} box on the page first, then press Fill again.`
        : `Open the ${what.toLowerCase()} edit box on the page first (the pencil icon), then press Fill.`,
      "Open the edit box first",
    );
}

function suggestionBox(title, text, portal, what, limit) {
  const canFill = portal.fill && !(portal.id === "linkedin" && what === "Skills");
  return h(
    "div",
    { class: "pa-suggest stack" },
    h("p", { class: "small muted", text: limit ? `${title} · ${text.length}/${limit} characters` : title }),
    h("p", { class: "pa-text", text }),
    h(
      "div",
      { class: "row" },
      h("button", { class: "sec-btn sm", type: "button", onclick: () => copy(text, `${what} copied`) }, "Copy"),
      canFill ? h("button", { class: "sec-btn sm", type: "button", onclick: () => fillOnPage(text, what).catch((e) => showErrorModal(userMessage(e))) }, "Update on page") : null,
    ),
  );
}

function profileFieldsForm(portal) {
  const ps = profileState();
  const f = ps.fields;
  const input = (id, label, value, attrs = {}) =>
    h("label", { class: "field" }, h("span", null, label), h("input", { id, type: "text", value: value || "", ...attrs }));
  const area = (id, label, value, rows) =>
    h("label", { class: "field" }, h("span", null, label), h("textarea", { id, rows: String(rows), maxlength: "6000" }, value || ""));
  const err = h("div");
  const btn = h("button", { class: "pri-btn full", type: "button" }, "Check my profile (free)");
  btn.onclick = () =>
    act(btn, "Checking…", async () => {
      const val = (id) => ($(id) ? $(id).value.trim() : null);
      const skillsText = val("pa-skills");
      const body = {
        portal: portal.id,
        headline: val("pa-headline") || "",
        summary: val("pa-summary") || "",
        skills: skillsText === null || (f.skills === null && !skillsText) ? null : skillsText.split(/,|\n/).map((s) => s.trim()).filter(Boolean),
        experience_text: f.experience_text || "",
        notice_period: portal.id === "linkedin" ? null : val("pa-notice"),
        location: f.location === null && !val("pa-location") ? null : val("pa-location"),
      };
      ps.fields = { ...f, ...body };
      ps.audit = await api("/api/profile/audit", { method: "POST", body });
      ps.rewrite = null;
      render();
    }, err, ["Checking headline & summary", "Comparing against live jobs", "Scoring profile skills"]);
  return h(
    "section",
    { class: "card stack" },
    h("p", { class: "big", text: "Check what was read" }),
    h("p", { class: "muted small", text: "Correct anything that's wrong or missing. Nothing is saved on the portal." }),
    input("pa-headline", "Headline", f.headline, { maxlength: "600" }),
    area("pa-summary", portal.id === "linkedin" ? "About" : "Profile summary", f.summary, 4),
    portal.id === "linkedin" ? null : area("pa-skills", "Key skills (comma separated)", (f.skills || []).join(", "), 2),
    portal.id === "linkedin" ? null : input("pa-notice", "Notice period", f.notice_period, { maxlength: "80" }),
    input("pa-location", "Current city", f.location, { maxlength: "120" }),
    btn,
    err,
  );
}

function profileAuditCard(portal) {
  const ps = profileState();
  const a = ps.audit;
  const checks = h(
    "ul",
    { class: "pa-checks" },
    ...a.checks.map((c) =>
      h(
        "li",
        { class: c.ok ? "ok" : "miss" },
        h("span", { class: "pa-mark", "aria-hidden": "true", text: c.ok ? "✓" : "✗" }),
        h("span", { class: "grow" }, h("span", { text: c.label }), c.fix ? h("span", { class: "pa-fix", text: c.fix }) : null),
        h("span", { class: "pa-pts", text: `${Math.round(c.points)}/${c.max}` }),
      ),
    ),
  );
  const missing = a.missing_skills.map((m) => m.skill);
  const err = h("div");
  const ai = h("button", { class: "pri-btn full", type: "button" }, `Write headline & summary with AI${cost("profile_rewrite")}`);
  ai.onclick = () =>
    act(ai, "Writing…", async () => {
      ps.rewrite = await api("/api/profile/rewrite", { method: "POST", body: { portal: portal.id, ...ps.fields } });
      render();
    }, err, ["Reading your resume & audit gaps", "Writing headline & summary", "Fact-checking against your resume"]);
  const rw = ps.rewrite;
  return [
    h(
      "section",
      { class: "card stack" },
      h("div", { class: "row" }, h("p", { class: "big grow", text: `${portal.name} profile` }), h("span", { class: "pa-score", text: `${a.score}` }), h("span", { class: "muted small", text: `/100 · ${a.label}` })),
      h("p", {
        class: "muted small",
        text: a.market.based_on_market
          ? `Compared with ${a.market.posts} live job posts for your role.`
          : "Not enough live jobs for your role yet, so skills are checked against your resume and settings.",
      }),
      checks,
      h("button", { class: "sec-btn sm", type: "button", onclick: () => { ps.audit = null; render(); } }, "Edit what was read"),
    ),
    missing.length
      ? h(
          "section",
          { class: "card stack" },
          h("p", { class: "big", text: "Add these skills" }),
          h("p", { class: "muted small", text: "In your resume and asked for by recruiters, but not on this profile." }),
          h("div", { class: "pa-chips" }, ...missing.map((s) => h("span", { class: "pa-chip", text: s }))),
          h("button", { class: "sec-btn sm", type: "button", onclick: () => copy(missing.join(", "), "Skills copied") }, "Copy all"),
        )
      : null,
    a.variants.length
      ? h(
          "section",
          { class: "card stack" },
          h("p", { class: "big", text: "Spellings recruiters search" }),
          h("p", { class: "muted small", text: "Exact-match searches miss other spellings. Mention each once, e.g. in your summary." }),
          h("ul", { class: "bullets small" }, ...a.variants.map((v) => h("li", { text: `${v.skill}: also "${v.also.join('", "')}"` }))),
        )
      : null,
    h(
      "section",
      { class: "card stack" },
      h("p", { class: "big", text: "Suggested from your resume" }),
      suggestionBox("Headline", a.suggested.headline, portal, "Headline", a.suggested.headline_limit),
      a.suggested.skills.length ? suggestionBox("Top skills, most asked-for first", a.suggested.skills.join(", "), portal, "Skills") : null,
      rw
        ? h(
            "div",
            { class: "stack" },
            suggestionBox("AI headline", rw.headline, portal, "Headline", a.suggested.headline_limit),
            rw.summary ? suggestionBox(portal.id === "linkedin" ? "AI About" : "AI summary", rw.summary, portal, "Summary", a.suggested.summary_limit) : null,
            rw.removed && rw.removed.length
              ? h("p", { class: "muted small", text: `Removed ${rw.removed.length} line${rw.removed.length === 1 ? "" : "s"} the AI wrote that your resume doesn't support.` })
              : null,
          )
        : ai,
      err,
      portal.id === "linkedin"
        ? h("p", { class: "muted small", text: "Press Update on page to fill Headline or About into LinkedIn's edit box, then review and press Save on LinkedIn." })
        : null,
    ),
    savedOnPortalCard(portal),
    a.learn_next.length
      ? h(
          "section",
          { class: "card stack" },
          h("p", { class: "big", text: "Asked for, not in your resume" }),
          h("p", { class: "muted small", text: `${a.learn_next.join(", ")}. Not added anywhere: learn or use them first, then add them to your resume.` }),
        )
      : null,
  ].filter(Boolean);
}

const mountAll = (...nodes) => mount(...nodes.filter(Boolean));

/* After editing on the portal: record the update, so ApplyAlter reminds them when it's due again (Get found). */
function savedOnPortalCard(portal) {
  const err = h("div");
  const btn = h("button", { class: "sec-btn full", type: "button" }, `I saved my changes on ${portal.name}`);
  btn.onclick = () =>
    act(btn, "Saving…", async () => {
      const r = await api("/api/profile/refreshed", { method: "POST", body: { portal: portal.id, via: "extension" } });
      const p = (r.portals || []).find((x) => x.portal === portal.id);
      toast(`${portal.name} marked as updated. We'll remind you in ${p ? p.stale_after : 7} days.`);
    }, err);
  return h(
    "section",
    { class: "card stack" },
    h("p", { class: "muted small", text: "Recruiters see recently updated profiles first. Pressed Save on the page? Mark it, and you'll get a reminder when it's due again." }),
    btn,
    err,
  );
}

function renderProfile(portal) {
  const ps = profileState();
  const isOwn = ps.own !== null ? ps.own : state.page && typeof state.page.ownProfile === "boolean" ? state.page.ownProfile : null;
  if (isOwn === false && !ps.trusted) {
    const portalSite = detectJobPortalSite(state.page && state.page.tabUrl) || { id: portal.id, name: portal.name };
    return mountAll(
      changedBanner(),
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "big", text: `Someone else's ${portal.name} profile` }),
        h("p", { class: "muted small", text: "ApplyAlter only audits and optimizes your own profile. Open yours (Me → View profile) to check & improve it." }),
        portal.id === "linkedin"
          ? link("https://www.linkedin.com/in/me/", "Open my LinkedIn profile ↗", "btn pri-btn full")
          : null,
        h(
          "div",
          { class: "row" },
          ps.fields ? h("button", { class: "sec-btn grow", type: "button", onclick: () => { ps.fields = null; render(); } }, "Back") : null,
          h("button", { class: "link small", type: "button", onclick: () => { ps.trusted = true; render(); } }, "It's my profile — check anyway"),
        ),
      ),
      portalJobsCard(portalSite),
      findJobsCard(portalSite),
    );
  }
  if (!ps.fields) {
    const err = h("div");
    const btn = h("button", { class: "pri-btn full", type: "button" }, "Audit & optimize my profile");
    btn.onclick = () => act(btn, "Reading…", async () => { await readProfile(portal); render(); }, err, ["Reading profile headline & about", "Checking skills & experience", "Preparing profile audit"]);
    return mountAll(
      changedBanner(),
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "big", text: `Your ${portal.name} profile` }),
        h("p", { class: "muted", text: "See how easily recruiters find you, and fix it with your own resume's facts. Free check; AI writing costs sparks." }),
        h("ul", { class: "bullets small" }, h("li", { text: "Reads only this tab, only when you press the button." }), h("li", { text: "Never saves anything on the portal: you review and press Save." })),
        btn,
        err,
      ),
    );
  }
  return mountAll(changedBanner(), ...(ps.audit ? profileAuditCard(portal) : [profileFieldsForm(portal)]));
}

let hydrationTimer = 0;
let hydrationGen = 0;
function clearHydrationRetry() {
  clearTimeout(hydrationTimer);
  hydrationGen++;
}

async function reloadFromPage() {
  if (!state.me) return;
  if (typeof Swal !== "undefined" && wouldLoseWork()) {
    const lose = true;
    const running = state.busy > 0;
    const r = await Swal.fire({
      icon: "warning",
      titleText: "Reload for this page?",
      text: running
        ? "Your current work is still running. Reloading switches ApplyAlter to this page."
        : "Unsaved answers or edits on this job will be cleared.",
      showCancelButton: true,
      confirmButtonText: "Reload page",
      cancelButtonText: "Stay here",
      reverseButtons: true,
      focusCancel: lose,
      buttonsStyling: false,
      heightAuto: false,
      customClass: { popup: "applyalter-ext-popup sw-popup", title: "applyalter-ext-title", htmlContainer: "applyalter-ext-msg", confirmButton: "pri-btn", cancelButton: "sec-btn", actions: "sw-actions" },
    });
    if (!r.isConfirmed) return;
  }
  state.view = "tab";
  state.tab = "match";
  state.tailorRun = null;
  await detect();
}

/* Each detect() takes a number; switching tabs fast starts a newer one. After every wait, an older run stops
   without touching the panel, so tab A's job (or its form scan) never lands on tab B. */
let detectGen = 0;
async function detect({ quiet = false } = {}) {
  if (!state.me) return;
  const gen = ++detectGen;
  const stale = () => gen !== detectGen;
  clearHydrationRetry();
  state.pageChanged = false;
  state.pageStale = false;
  state.formDirty = false;
  state.switchStay = null;
  if (!quiet) {
    state.tailorRun = null;
    state.tab = "match";
    renderLoading("Reading this page…");
  }
  const before = state.me.id;
  await sameAccount();
  if (stale() || !state.me) return;
  if (state.me.id !== before) return; // sameAccount() already re-read the page for the new account
  const page = await readTab();
  if (stale()) return;
  state.page = page;
  state.job = null;
  state.jobFrom = null;
  // A form was just submitted and the page changed (often to a "thank you" page): finish that first.
  const pending = state.pendingSubmit && Date.now() - state.pendingSubmit.at < 3 * 60_000 ? state.pendingSubmit : null;
  state.pendingSubmit = null;
  try {
    state.applyContext = null;
    const id = (await findSaved(state.page)) || (pending ? pending.jobId : null);
    if (stale()) return;
    // Opened from a tab that was on a job (Apply → the company's form in a new tab): that job, on the Apply tab.
    const carried = !id && !pending ? await jobFromOpener(state.page.tabId) : null;
    if (stale()) return;
    if (id) {
      if (!(await loadJob(id, stale))) return;
    } else if (carried && carried.id && !state.dismissedContexts.has(state.page.tabUrl)) {
      if (!(await loadJob(carried.id, stale))) return;
      state.applyContext = { jobId: state.job.id, url: state.page.tabUrl, from: carried.from };
      state.tab = "apply";
      const sc = await scanForm().catch(() => undefined);
      if (stale()) return;
      state.apply.scan = sc;
    } else if (carried && carried.page && !looksLikeJob(state.page) && !state.dismissedContexts.has(state.page.tabUrl)) {
      // not saved yet: show the job read on the first tab, so nothing has to be read again
      state.page = { ...carried.page, tabId: state.page.tabId, tabUrl: state.page.tabUrl, readable: true, carriedFrom: carried.from };
      rememberTabJob(state.page.tabId, { page: carried.page });
    } else if (state.lastJob && Date.now() - state.lastJob.at < 45 * 60_000 && !state.dismissedContexts.has(state.page.tabUrl)) {
      // An application form on another site (Indeed's apply pages, Workday, a careers portal) right after the
      // user looked at a saved job: offer to fill it for that job.
      const sc = await scanForm();
      if (stale()) return;
      if (sc.found) {
        if (!(await loadJob(state.lastJob.id, stale))) return;
        state.applyContext = { jobId: state.job.id, url: state.page.tabUrl };
        state.tab = "apply";
        state.apply.scan = sc;
      }
    }
    if (pending && state.job) {
      state.tab = "apply";
      const confirmed = await pageConfirmsApplied();
      if (stale()) return;
      if (confirmed) await markSubmitted(pending.jobId, pending.appId);
      else state.askSubmit = { jobId: pending.jobId, appId: pending.appId };
    } else if (state.job && state.tab !== "apply" && !state.jobFrom) {
      // On a saved job's application form: store the scan and open the Apply tab when a form is ready.
      const sc = await scanForm();
      if (stale()) return;
      state.apply.scan = sc;
      if (sc.found && (sc.resumeUpload || sc.fields >= 4)) {
        state.tab = "apply";
      }
    }
  } catch (e) {
    if (e.status === 401) return;
  }
  if (stale()) return;
  if (!state.job && state.page && state.page.tabId && looksLikeJob(state.page) && !state.page.carriedFrom) {
    const p = state.page;
    rememberTabJob(p.tabId, { page: { url: p.url || p.tabUrl, title: p.title, company: p.company, location: p.location, description: String(p.description || "").slice(0, 20000), source: p.source, site: p.site, posted: p.posted } });
  }
  render();

  // LinkedIn/Indeed search-results & SPA job views often populate the right-hand detail pane asynchronously after
  // the URL updates. Re-check briefly if the URL already names a specific job ID but the DOM wasn't ready yet.
  if (state.view === "tab" && !state.job && state.page?.readable && !looksLikeJob(state.page) && boardJobKey(state.page.tabUrl)) {
    const gen = ++hydrationGen;
    const expectedUrl = state.page.tabUrl;
    const delays = [700, 1500, 2600];
    const attempt = (idx) => {
      if (idx >= delays.length || gen !== hydrationGen) return;
      hydrationTimer = setTimeout(async () => {
        if (gen !== hydrationGen || !state.me || state.view !== "tab" || state.job || state.busy > 0) return;
        const fresh = await readTab().catch(() => null);
        if (gen !== hydrationGen || !fresh || fresh.tabUrl !== expectedUrl) return;
        if (looksLikeJob(fresh)) {
          await detect({ quiet: true });
          return;
        }
        attempt(idx + 1);
      }, delays[idx]);
    };
    attempt(0);
  }
}

/* ------------------------------------------------------------------ login */
/* "Signed in as ... · 120 coins" (admins never pay, so no balance for them). */
function showWho() {
  const me = state.me;
  const authPill = $("auth-pill");
  const chip = $("coin-chip");
  $("coinbar")?.classList.add("hidden");
  if (!me) {
    chip?.classList.add("hidden");
    authPill?.classList.remove("hidden");
    renderTabbar();
    return;
  }
  authPill?.classList.remove("dn-pill-warn", "dn-pill-off");
  authPill?.classList.add("hidden");
  // No account avatar and no sparks chip in the header (user, 2026-12-19): both live in More → Me, and the header
  // keeps its room for the open job's stage and ⋯. The chip is still filled, hidden, for code that reads it.
  if (chip) {
    const paid = typeof me.coins === "number";
    chip.classList.add("hidden");
    if (paid) {
      chip.href = `${state.baseUrl}/account#coins`;
      $("coin-n").textContent = me.coins.toLocaleString("en-IN");
      chip.classList.toggle("low", me.coins < 10);
    }
  }
  renderTabbar();
}

/* Brand colour variant (riso | slate | forest) chosen in the site's Admin, sent with /api/auth/me. Remembered so
   the next panel opens in it without a flash; "" (the site's default) keeps the one in panel.html. */
const PALETTES = ["riso", "slate", "forest"];
function applyPalette(name, remember = true) {
  const p = PALETTES.includes(name) ? name : "forest";
  document.documentElement.dataset.palette = p;
  if (!remember) return;
  if (PALETTES.includes(name)) chrome.storage.local.set({ applyalterPalette: name }).catch(() => {});
  else chrome.storage.local.remove("applyalterPalette").catch(() => {});
}

/* The balance changes after an AI action or a purchase on the site: read it again (quietly). */
async function refreshCoins() {
  if (!state.me) return;
  try {
    const res = await fetch(`${state.baseUrl}/api/auth/me`, { credentials: "include" });
    if (res.ok) {
      const before = setupSignature();
      const had = typeof state.me.coins === "number" ? state.me.coins : null;
      const owedBefore = state.me.coins_owed || 0;
      const next = await res.json();
      if (!state.me) return;
      if (next && next.id && next.id !== state.me.id) {
        // another account logged in on the site meanwhile: the switch (popup, fresh page), not a silent swap
        accountSeenAt = 0;
        sameAccount();
        return;
      }
      state.me = next;
      accountSeenAt = Date.now();
      const now = typeof state.me.coins === "number" ? state.me.coins : null;
      const owedNow = state.me.coins_owed || 0;
      // Buttons don't show prices any more, so say what the work used once it's done (after the "ready" toast).
      if (owedNow > owedBefore) {
        // The AI cost more than the whole balance: finished anyway, the rest is owed. Say what and why, once.
        const more = owedNow - owedBefore;
        setTimeout(async () => {
          const add = await confirmModal({
            kind: "info",
            title: "This used more sparks than you had",
            text: `It needed ${more} more spark${more === 1 ? "" : "s"} than you had left, so we finished it anyway. You owe ${owedNow} spark${owedNow === 1 ? "" : "s"}: it comes out of your next daily sparks until it's paid back.`,
            confirmText: "Add sparks",
            cancelText: "OK",
          });
          if (add) openSparks();
        }, 1800);
      } else if (had !== null && now !== null && now < had) {
        const used = had - now;
        setTimeout(() => toast(`${used} spark${used === 1 ? "" : "s"} used`), 1800);
      }
      applyPalette(state.me.brand_palette);
      showWho();
      maybeOpenDailyGift();
      // Back from the website with the resume added or the email confirmed: update the checklist now.
      if (setupSignature() !== before && !state.busy) {
        state.daily = null;
        render();
      }
    }
  } catch {
    /* offline: keep the old figure */
  }
}

async function checkLogin(waits = [0, 2000, 5000]) {
  // "offline": no internet or wrong site address; "busy": the site answers but the server is waking up/overloaded
  for (const wait of waits) {
    if (wait) await sleep(wait);
    let res;
    try {
      res = await fetch(`${state.baseUrl}/api/auth/me`, { credentials: "include" });
    } catch {
      if (navigator.onLine === false) break;
      continue;
    }
    if (res.status === 403) {
      // A disabled account: logging in again would only loop back here, so say what happened.
      state.me = null;
      return "disabled";
    }
    if (res.status === 401) {
      state.me = null;
      return "logged-out";
    }
    if (res.ok) {
      try {
        state.me = await res.json();
        accountSeenAt = Date.now(); // start()'s first detect() needs no second /me
        return "ok";
      } catch {
        /* not our API's answer: try again */
      }
    }
    if (wait === 5000) {
      state.me = null;
      return "busy";
    }
  }
  state.me = null;
  return navigator.onLine === false ? "offline" : "busy";
}

/* quiet: a re-check from the "can't reach" page; it stays on screen (button spins) instead of the skeleton. */
/* The user said yes to "Start auto apply" on the website: background.js left a note for this tab. Two minutes, so a
   panel opened by hand after it still starts, and one opened tomorrow doesn't. */
const START_AUTO_KEY = "applyalterStartAuto";
async function autoApplyAsked() {
  const note = (await chrome.storage.session.get(START_AUTO_KEY).catch(() => ({})))[START_AUTO_KEY];
  await ownTabReady;
  if (!note || note.tabId !== OWN_TAB) return false;
  if (Date.now() - note.at > 120_000 || note.site !== new URL(state.baseUrl).origin) return false;
  if (!state.me?.apply_ready || GATE_STEPS.includes(state.me.next_step) || !window.ApplyReady) return false;
  await chrome.storage.session.remove(START_AUTO_KEY);
  setView("ready");
  window.ApplyReady.go();
  return true;
}

async function start(opts = {}) {
  clearVerifyPhone();
  const quiet = !!(opts.quiet && state.down);
  clearTimeout(state.downTimer);
  if (!quiet) renderLoading();
  const s = await checkLogin(quiet ? [0] : undefined);
  if (s !== "ok") return renderAuth(s);
  startActivity();
  markIntroSeen();
  state.down = null;
  state.daily = null;
  state.masterText = undefined; // the Quick look reads the main resume fresh after each sign-in check
  applyPalette(state.me.brand_palette);
  showWho();
  loadTodayDue(); // quietly: the badge on Today in the sidebar
  loadJobCounts().then(renderTabbar, () => {}); // and the counts (only the numbers: a list loads its own rows)
  checkRun(); // a search started on the website shows "Searching…" here too
  await restorePage();
  if (await autoApplyAsked()) return; // the tour and the daily gift wait for the next time the panel opens
  if (state.me.apply_ready && (await window.ApplyReady?.runsHere())) return setView("ready"); // it goes on on this page
  maybeOpenOnboarding().then(() => maybeOpenDailyGift()); // the gift waits while the first tour runs
  if (state.view !== "tab") return render();
  await detect();
  // The form being filled went to its next page: ask to fill that one too.
  const f = openFillSession();
  if (f && state.apply?.scan?.found && !state.askSubmit) {
    const [tab] = await ownTab();
    if (tab) askFormStep(tab);
  }
}

/* ------------------------------------------------------------------ views */
/* Views of "This tab" (job, form, search, profile...) go through mount(): when the user is on another bottom tab
   (Today, Jobs, Me), a late async re-render of this tab must not replace what they are looking at. */
/* Cards slide in when a new screen opens. A redraw of the same screen (a chip tapped, a box ticked) must not play
   that again, or the section jumps on every tap. */
let lastScreen = "";
function markScreen() {
  const key = [state.view, state.job?.id || "", state.tab || "", state.tailor?.view || "", state.page?.tabUrl || ""].join("|");
  $("main").classList.toggle("no-anim", key === lastScreen);
  lastScreen = key;
}

/* The content scrolls inside .panel-body (between the header and the tab bar), not the window. */
function scrollMainTop() {
  document.querySelector(".panel-body")?.scrollTo(0, 0);
}

function mount(...nodes) {
  if (state.me && state.view !== "tab") return;
  const top = state.me && state.tourStep == null ? setupCard() || rateCard() : null; // nothing extra under the tour
  markScreen();
  $("main").replaceChildren(...(top ? [top] : []), ...nodes.filter(Boolean));
  updateHeader();
}

/* ---- Chrome Web Store rating: asked once the extension has really helped (RATE_AFTER successful actions over 3+
   days), only in a copy installed from the store. "Not now" waits 30 days; a click on Rate, or "No thanks", ends it. */
const RATE_KEY = "applyalter:rate";
const RATE_AFTER = 8;

function rateState() {
  try {
    return JSON.parse(localStorage.getItem(RATE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveRate(r) {
  try {
    localStorage.setItem(RATE_KEY, JSON.stringify(r));
  } catch {
    /* storage blocked */
  }
}

function noteWin() {
  const r = rateState();
  r.wins = (r.wins || 0) + 1;
  r.first = r.first || Date.now();
  saveRate(r);
}

function rateCard() {
  if (!chrome.runtime.getManifest().update_url) return null; // loaded unpacked (development): no store page
  const r = rateState();
  const day = 86_400_000;
  if (r.done || (r.wins || 0) < RATE_AFTER || Date.now() - (r.first || Date.now()) < 3 * day) return null;
  if (r.snooze && Date.now() < r.snooze) return null;
  const end = (patch) => {
    saveRate({ ...rateState(), ...patch });
    render();
  };
  const rate = h("a", {
    class: "btn pri-btn sm",
    href: `https://chromewebstore.google.com/detail/${chrome.runtime.id}/reviews`,
    target: "_blank",
    rel: "noopener",
    text: "Rate on Chrome Web Store ↗",
  });
  rate.addEventListener("click", () => setTimeout(() => end({ done: true }), 300));
  return h(
    "section",
    { class: "card stack", style: "gap:8px" },
    h("b", { text: "Is ApplyAlter helping your job search?" }),
    h("p", { class: "small muted", text: "An honest rating helps other job seekers find it. Good or bad, we read them all." }),
    h(
      "div",
      { class: "row wrap", style: "gap:6px" },
      rate,
      h("button", { class: "sec-btn sm", type: "button", onclick: () => end({ snooze: Date.now() + 30 * day }) }, "Not now"),
      h("button", { class: "link small", type: "button", onclick: () => end({ done: true }) }, "No thanks"),
    ),
  );
}

/* ---- first-run checklist: what is still missing, each with a direct link. Without it, a new user only learned
   that the resume was missing when "Save & check my fit" failed. */
const SETUP_HIDDEN_KEY = "applyalter:setup-hidden";

function setupSignature() {
  const m = state.me;
  return m ? JSON.stringify([m.next_step || "", m.setup || null, m.phone_prompt || null]) : "";
}

function setupSteps() {
  const s = state.me && state.me.setup;
  if (!s) return []; // an older server: no checklist
  const p = state.me.phone_prompt; // joined before phone checks: verify the number (skippable until the deadline)
  const by = p && p.deadline ? new Date(p.deadline).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : null;
  return [
    ...(p
      ? [{ done: false, label: "Verify your mobile number", why: by ? `By ${by}. Takes under a minute.` : "Takes under a minute.", run: () => renderVerifyPhone(true) }]
      : []),
    { done: !!s.resume, label: "Add your resume", why: "Needed to score jobs and tailor your resume.", view: "resume", must: true },
    { done: !!s.target_role, label: "Choose the roles you want", why: SEARCH_BADGES ? "For daily matches and the match % on job search pages." : "For your daily matches and match scores.", view: "settings" },
    { done: !!s.apply_profile, label: "Fill your Apply profile once", why: "So application forms fill themselves.", view: "settings" },
  ];
}

function setupCard() {
  const steps = setupSteps();
  const left = steps.filter((x) => !x.done);
  if (!left.length) return null;
  const must = left.some((x) => x.must);
  let hidden = false;
  try {
    hidden = localStorage.getItem(SETUP_HIDDEN_KEY) === "1";
  } catch {
    /* storage blocked */
  }
  if (hidden && !must) return null; // optional steps can be hidden; a missing resume can't
  const doneN = steps.length - left.length;
  const hide = () => {
    try {
      localStorage.setItem(SETUP_HIDDEN_KEY, "1");
    } catch {
      /* ignore */
    }
    render();
  };
  return h(
    "section",
    { class: "card setup-card" },
    h(
      "div",
      { class: "setup-head" },
      h("div", { class: "min0 grow" }, h("p", { class: "card-title", text: must ? "Add your resume to start" : "Finish setting up" }), h("p", { class: "muted small", text: `${doneN} of ${steps.length} done` })),
      must ? null : h("button", { class: "icon-btn", type: "button", title: "Hide for now", "aria-label": "Hide for now", onclick: hide }, icon("x")),
    ),
    h("div", { class: "meter" }, h("span", { style: `width:${Math.round((doneN / steps.length) * 100)}%` })),
    h(
      "div",
      { class: "setup-list" },
      ...steps.map((x, i) =>
        h(
          x.done ? "div" : "button",
          x.done ? { class: "setup-item done" } : { class: `setup-item${x === left[0] ? " next" : ""}`, type: "button", onclick: () => (x.run ? x.run() : setView(x.view)) },
          h("span", { class: "step-n", "aria-hidden": "true" }, x.done ? icon("check") : String(i + 1)),
          h("span", { class: "step-txt" }, h("strong", { text: x.label }), x.done ? null : h("span", { text: x.why })),
          x.done ? null : icon("chevron-right"),
        ),
      ),
    ),
    h("button", { class: "link small", type: "button", onclick: () => refreshCoins().then(render) }, "Done on the website? Refresh"),
  );
}

/* ---- the account must verify its mobile number before the app works: a 6-digit SMS code, typed here
   (backend agent/sms_otp.py). `skippable` = joined before phone checks or opened from Settings/Daily. */
let verifyPhoneTimer = 0;
function clearVerifyPhone() {
  clearInterval(verifyPhoneTimer);
  verifyPhoneTimer = 0;
  state.verifyingPhone = false;
}

function renderVerifyPhone(skippable = false) {
  clearVerifyPhone();
  state.verifyingPhone = true;
  const err = h("div");
  const box = h("div", { class: "stack-8" });
  const deadline = skippable && state.me.phone_prompt && state.me.phone_prompt.deadline;
  const parsedDeadline = deadline ? new Date(deadline) : null;
  const by = parsedDeadline && !Number.isNaN(parsedDeadline.getTime())
    ? parsedDeadline.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
    : null;

  const askNumber = (prefill = "") => {
    clearFormError(err);
    clearInterval(verifyPhoneTimer);
    verifyPhoneTimer = 0;
    const num = h("input", { type: "tel", inputmode: "numeric", autocomplete: "tel-national", maxlength: "14", placeholder: "98765 43210", value: prefill, required: true });
    const go = h("button", { class: "pri-btn full", type: "submit" }, "Send code");
    const form = h("form", { class: "stack-8" }, h("label", { class: "field" }, h("span", null, "Mobile number (+91)"), num), err, go);
    form.onsubmit = (e) => {
      e.preventDefault();
      authAct(go, "Sending…", async () => {
        const raw = num.value.trim();
        const r = await api("/api/auth/phone/send", { method: "POST", body: { phone: raw } });
        askCode(r.phone, r.resend_in || 30, raw, r.channel || state.me?.phone_otp_channel);
      }, err);
    };
    box.replaceChildren(form);
    setTimeout(() => num.focus(), 0);
  };

  const askCode = (masked, wait, raw, channel = state.me?.phone_otp_channel) => {
    const code = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", placeholder: "6-digit code", required: true });
    code.addEventListener("input", () => {
      const clean = code.value.replace(/\D/g, "").slice(0, 6);
      if (code.value !== clean) code.value = clean;
    });
    const go = h("button", { class: "pri-btn full", type: "submit" }, icon("circle-check"), "Verify");
    const again = h("button", { class: "link small", type: "button", disabled: true });
    let left = wait;
    const tick = () => {
      again.disabled = left > 0;
      again.textContent = left > 0 ? `Send again in 0:${String(left).padStart(2, "0")}` : "Send the code again";
      left--;
      if (left < -1) {
        clearInterval(verifyPhoneTimer);
        verifyPhoneTimer = 0;
      }
    };
    clearInterval(verifyPhoneTimer);
    verifyPhoneTimer = setInterval(tick, 1000);
    tick();
    again.onclick = () =>
      authAct(again, "Sending…", async () => {
        const r = await api("/api/auth/phone/send", { method: "POST", body: { phone: raw } });
        askCode(r.phone, r.resend_in || 30, raw, r.channel || channel);
      }, err);
    const viaTxt = channel === "whatsapp" ? " on WhatsApp" : "";
    const form = h(
      "form",
      { class: "stack-8" },
      h("p", { class: "muted small" }, `We sent a code${viaTxt} to `, h("b", { text: masked }), ". ", h("button", { class: "link small", type: "button", onclick: () => askNumber(raw) }, "Change number")),
      code,
      err,
      go,
      again,
    );
    form.onsubmit = (e) => {
      e.preventDefault();
      const cleaned = code.value.replace(/\D/g, "");
      if (cleaned.length !== 6) {
        showFormError(err, "Enter the 6-digit code we sent to your mobile.");
        return;
      }
      authAct(go, "Checking…", async () => {
        state.me = await api("/api/auth/phone/verify", { method: "POST", body: { code: cleaned } });
        clearVerifyPhone();
        toast("Mobile number verified.");
        await start();
      }, err);
    };
    box.replaceChildren(form);
    setTimeout(() => code.focus(), 0);
  };

  askNumber();
  const exitLabel = state.me.phone_prompt ? "Skip for now" : "Back";
  const secondaryAction = skippable
    ? h("button", { class: "link small", type: "button", onclick: () => { clearVerifyPhone(); state.phoneSkipped = true; maybeOpenOnboarding(); render(); } }, exitLabel)
    : h("button", { class: "link small", type: "button", onclick: logOut }, "Log out");
  const viaInit = state.me?.phone_otp_channel === "whatsapp" ? "on WhatsApp" : "by SMS";
  mountView(
    emptyState(
      "shield-check",
      "Verify your mobile number",
      (by ? `Please verify by ${by}. ` : "") + `We'll send a 6-digit code ${viaInit}. It keeps ApplyAlter free of fake accounts. We never share your number.`,
      box,
      secondaryAction,
    ),
  );
}

/* ---- the account must confirm its email before AI actions work */
function renderVerifyEmail() {
  const err = h("div");
  const resend = h("button", { class: "sec-btn full", type: "button" }, "Send the link again");
  resend.onclick = () =>
    act(resend, "Sending…", async () => {
      const r = await api("/api/auth/resend-verification", { method: "POST" });
      toast(r.message || "Link sent. Check your inbox and spam folder.");
    }, err);
  const done = h("button", { class: "pri-btn full", type: "button" }, icon("circle-check"), "I've confirmed it");
  done.onclick = () =>
    act(done, "Checking…", async () => {
      await refreshCoins();
      if (state.me && state.me.next_step === "verify_email") toast("Not confirmed yet. Open the link in the email first.");
      else {
        maybeOpenOnboarding();
        detect();
      }
    });
  mountView(
    emptyState(
      "mail",
      "Confirm your email to start",
      `We sent a link to ${state.me.email}. Open it (check spam too), then come back here.`,
      done,
      resend,
      h("button", { class: "link small", type: "button", onclick: logOut }, "Log out"),
      err,
    ),
  );
}

function mountView(...nodes) {
  // replaceChildren turns null into the text "null", so drop the empty slots.
  markScreen();
  $("main").replaceChildren(...nodes.filter(Boolean));
  updateHeader();
}

/* A skeleton of the job screen, so the wait shows the shape of what is coming. */
/* Loading skeleton, drawn like the website's dashboard skeleton: a soft accent hero (the match card), two stat
   tiles and a list of job rows, with the same slow shimmer. */
function renderLoading() {
  $("auth-pill")?.classList.add("hidden"); // a "Server busy" left from before must not sit over a fresh load
  const sk = (cls, style) => h("div", { class: `skel${cls ? ` ${cls}` : ""}`, style });
  const jobRow = () =>
    h("div", { class: "sk-job" }, sk("tint", "width:40px;height:40px;border-radius:12px"),
      h("div", { class: "sk-col" }, sk("", "height:13px;width:62%"), sk("", "height:10px;width:40%"),
        h("div", { class: "sk-chips" }, sk("tint", "height:18px;width:52px;border-radius:6px"), sk("tint", "height:18px;width:64px;border-radius:6px"))));
  mount(
    h("div", { class: "sk-wrap", "aria-busy": "true", "aria-label": "Loading" },
      h("section", { class: "sk-card sk-hero" },
        h("div", { class: "sk-between" }, sk("tint", "height:12px;width:96px"), sk("tint", "height:12px;width:40px")),
        sk("tint", "height:44px;width:76px;border-radius:12px;margin-top:12px"),
        sk("", "height:16px;width:70%;margin-top:14px"),
        sk("", "height:11px;width:48%;margin-top:8px"),
        h("div", { class: "sk-chips", style: "margin-top:12px" }, sk("tint", "height:22px;width:54px;border-radius:6px"), sk("tint", "height:22px;width:62px;border-radius:6px"), sk("tint", "height:22px;width:48px;border-radius:6px")),
        h("div", { class: "sk-chips", style: "margin-top:16px;gap:8px" }, sk("tint", "height:38px;flex:1;border-radius:12px"), sk("", "height:38px;width:96px;border-radius:12px"))),
      h("div", { class: "sk-tiles" },
        ...[0, 1].map(() => h("section", { class: "sk-card" }, sk("", "height:11px;width:60%"), sk("", "height:28px;width:46px;margin-top:10px;border-radius:8px"), sk("", "height:6px;width:100%;margin-top:12px;border-radius:4px")))),
      h("section", { class: "sk-card" },
        h("div", { class: "sk-between", style: "margin-bottom:4px" }, sk("", "height:13px;width:110px"), sk("", "height:24px;width:72px;border-radius:9px")),
        jobRow(), jobRow(), jobRow()),
    ),
  );
}

/* ---- Intro before the first sign-in (user, 2026-12-22): the first time the panel opens logged out after install,
   a full-panel screen says what ApplyAlter is (3 cards to swipe), then "Get started" opens sign up and "Log in" the
   login form. Shown once per install (INTRO_SEEN_KEY); anyone who has been signed in here skips it, so logging out
   goes straight to the form. Card text = what the product does today (CLAUDE.md landing copy rule). */
const INTRO_SEEN_KEY = "applyalterIntroSeen";

function markIntroSeen() {
  if (state.introSeen) return;
  state.introSeen = true;
  chrome.storage.local.set({ [INTRO_SEEN_KEY]: true }).catch(() => {});
}

const INTRO_CARDS = [
  {
    badge: () => h("div", { class: "in-badge in-ring" }, h("span", null, h("b", { text: "92%" }), "Fit")),
    title: "Your match, beside the job",
    text: "See your fit and missing skills on LinkedIn, Naukri, Indeed or Workday posts, then fill the form. You press Submit.",
    mock: () =>
      h("div", { class: "in-mock" },
        h("div", { class: "in-mrow" }, h("span", { class: "in-li", text: "in" }), h("div", { class: "grow" }, h("i", { class: "in-bar", style: "width:70%" }), h("i", { class: "in-bar", style: "width:45%" }))),
        h("i", { class: "in-bar" }), h("i", { class: "in-bar", style: "width:80%" }),
        h("div", { class: "in-float", style: "right:-8px;top:-16px" }, h("b", { text: "92%" }), "Fit · 2 skills missing")),
  },
  {
    badge: () => h("div", { class: "in-badge in-ic" }, h("span", null, icon("shield-check"), "Facts only")),
    title: "Honest tailored resumes",
    text: "Matches each job's keywords using only what's in your resume. Nothing made up.",
    mock: () =>
      h("div", { class: "in-mock" },
        h("i", { class: "in-bar", style: "width:40%" }), h("i", { class: "in-bar", style: "width:65%" }),
        h("div", { class: "in-chips" }, h("span", { text: "+ React" }), h("span", { text: "+ Next.js" })),
        h("i", { class: "in-bar", style: "width:55%" }),
        h("div", { class: "in-float", style: "right:-8px;top:-16px" }, icon("check"), "From your resume")),
  },
  {
    badge: () => h("div", { class: "in-badge in-ic" }, h("span", null, icon("calendar-clock"), "Daily")),
    title: "Your daily shortlist",
    text: "Pick an hour, and new jobs for your roles are waiting, ranked by fit. Track each one after you apply.",
    mock: () =>
      h("div", { class: "in-mock" },
        ...[["75%", "91%"], ["60%", "Saved"], ["68%", ""]].map(([w, tag]) =>
          h("div", { class: "in-jrow" }, h("span", { class: "in-sq" }), h("i", { class: "in-bar", style: `width:${w}` }), tag ? h("span", { class: "in-tag", text: tag }) : null)),
        h("div", { class: "in-float", style: "right:-8px;top:-16px" }, h("span", { class: "in-dot" }), "3 new today")),
  },
];

function openIntro() {
  if (document.getElementById("intro-screen")) return;
  const logoSrc = chrome?.runtime?.getURL ? chrome.runtime.getURL("icons/icon-48.png") : "icons/icon-48.png";
  const go = (mode) => {
    markIntroSeen();
    state.authMode = mode;
    clearInterval(auto);
    el.remove();
    document.removeEventListener("keydown", onKey);
    renderAuth("logged-out");
  };
  const cards = INTRO_CARDS.map((c, i) =>
    h("div", { class: "in-card", role: "group", "aria-roledescription": "slide", "aria-label": `${i + 1} of ${INTRO_CARDS.length}` },
      h("span", { class: "in-num", text: `${i + 1} / ${INTRO_CARDS.length}` }),
      c.badge(),
      h("h3", { text: c.title }),
      h("p", { text: c.text }),
      c.mock()));
  const track = h("div", { class: "in-track", tabindex: "0", "aria-label": "What ApplyAlter does" }, ...cards);
  const dots = INTRO_CARDS.map((_, i) => h("button", { type: "button", class: "in-dotbtn", "aria-label": `Show card ${i + 1}`, onclick: () => (stopAuto(), show(i)) }));
  let at = 0;
  const mark = (i) => {
    at = i;
    cards.forEach((c, k) => c.classList.toggle("on", k === i));
    dots.forEach((d, k) => d.setAttribute("aria-current", k === i ? "true" : "false"));
  };
  const show = (i) => {
    const c = cards[Math.max(0, Math.min(cards.length - 1, i))];
    track.scrollTo({ left: c.offsetLeft - (track.clientWidth - c.offsetWidth) / 2, behavior: "smooth" });
  };
  // Swiping, a trackpad or the dots all scroll the track; the card nearest the middle is the current one.
  track.addEventListener("scroll", () => {
    const mid = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    cards.forEach((c, k) => { if (Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid) < Math.abs(cards[best].offsetLeft + cards[best].offsetWidth / 2 - mid)) best = k; });
    if (best !== at) mark(best);
  }, { passive: true });
  // The cards move on by themselves every 4.5 s, round and round, until the user drives them (a click or swipe on the
  // cards, the wheel, the dots or the arrow keys). A mouse just resting on the panel doesn't stop it: in a side panel
  // it nearly always rests over the cards. It's a carousel, so it slides the same with Windows' animation effects
  // off (user, 2026-12-22).
  let auto = setInterval(() => { if (!document.hidden) show((at + 1) % cards.length); }, 4500);
  const stopAuto = () => { clearInterval(auto); auto = 0; };
  for (const ev of ["pointerdown", "wheel", "touchstart"]) track.addEventListener(ev, stopAuto, { passive: true });
  const onKey = (e) => {
    if (e.key === "ArrowRight") (stopAuto(), show(at + 1));
    else if (e.key === "ArrowLeft") (stopAuto(), show(at - 1));
  };
  document.addEventListener("keydown", onKey);
  const el = h("div", { id: "intro-screen", class: "intro-screen", role: "dialog", "aria-modal": "true", "aria-labelledby": "intro-heading" },
    h("div", { class: "in-glow", "aria-hidden": "true" }),
    h("div", { class: "in-top" },
      h("div", { class: "in-brand" }, h("img", { src: logoSrc, alt: "" }), h("span", { text: "ApplyAlter" })),
      h("button", { type: "button", class: "in-link", onclick: () => go("login") }, "Log in")),
    h("h2", { id: "intro-heading" }, "Don\u2019t get ", h("s", { text: "applied" }), ",", h("br"), "get shortlisted."), // the brand slogan, as on the home page
    h("p", { class: "in-sub", text: "Your AI-powered job assistant, right beside every job post." }),
    track,
    h("div", { class: "in-dots" }, ...dots),
    h("div", { class: "in-foot" },
      h("button", { type: "button", class: "in-cta", onclick: () => go("signup") }, "Get started", icon("arrow-right")),
      h("p", { class: "in-have" }, "Already have an account? ", h("button", { type: "button", class: "in-link strong", onclick: () => go("login") }, "Log in"))));
  document.body.append(el);
  mark(0);
  requestAnimationFrame(() => show(0));
}

function renderAuth(kind) {
  const b = state.baseUrl;
  showWho();
  if (kind === "disabled") {
    mount(
      emptyState(
        "ban",
        "This account is turned off",
        "An admin turned off this ApplyAlter account. Contact support if you think this is a mistake, or log in with another account.",
        link(`${b}/contact`, "Contact support ↗", "btn pri-btn full"),
        link(`${b}/login`, "Log in with another account ↗", "btn sec-btn full"),
        h("button", { class: "link small", type: "button", onclick: start }, "Check again"),
      ),
    );
    return;
  }
  const busy = kind === "busy";
  const offline = kind === "offline" || busy;
  const pill = $("auth-pill");
  if (pill) {
    pill.textContent = busy ? "Reconnecting" : offline ? "No internet" : "";
    pill.classList.toggle("hidden", !offline);
    pill.classList.toggle("dn-pill-warn", !!busy);
    pill.classList.toggle("dn-pill-off", !!(offline && !busy));
  }
  if (offline) return renderDown(busy ? "busy" : "offline");
  state.down = null;
  if (!state.introSeen) openIntro(); // first open after install: what ApplyAlter is, then sign up or log in
  // Same look as the website's login (AuthForm): a deep brand card on top, then the form on the page itself.
  mount(
    h("section", { class: "au-brand" },
      h("div", { class: "au-lock" }, h("img", { src: "icons/icon-48.png", alt: "", width: "26", height: "26" }), h("span", { text: "ApplyAlter" })),
      h("h2", null, "Don\u2019t get ", h("s", { text: "applied" }), ", get shortlisted."), // the brand slogan, as on the home page
      h("p", { text: "Check your match, tailor your resume honestly, and autofill the form right beside any job post." })),
    h("section", { class: "au-main" },
      authForm(),
      h("p", { class: "au-foot" }, "Logged in on the website already? ", h("button", { class: "link", type: "button", onclick: start }, "Check again"))),
  );
}

/* ---- Google sign-in from the panel. The provider's pages can't run inside the panel, so the sign-in
   opens in a new tab next to the one the user is on, with next=/extension/signed-in. When that tab reaches the
   page (after the provider, and the website's 2-step code if the account has one), the panel closes it, brings the
   user back to the tab they came from (their job post) and redraws signed in. Closing the tab by hand also brings
   them back and re-checks. Only the extension passes this next, so a sign-in on the website ends as before. */
const SIGNED_IN_PATH = "/extension/signed-in";

async function signInInTab(url) {
  if (!url) return;
  const [origin] = await ownTab().catch(() => []);
  let loginTab = null;
  try {
    loginTab = await chrome.tabs.create({ url, active: true, ...(origin ? { index: origin.index + 1, windowId: origin.windowId } : {}) });
  } catch {
    window.open(url, "_blank", "noopener"); // no tabs API here: "Check again" still picks the login up
    return;
  }
  let over = false;
  const done = async (closeLogin) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    chrome.tabs.onUpdated.removeListener(onUpd);
    chrome.tabs.onRemoved.removeListener(onRem);
    if (closeLogin) await chrome.tabs.remove(loginTab.id).catch(() => {});
    if (origin) {
      await chrome.tabs.update(origin.id, { active: true }).catch(() => {});
      await chrome.windows.update(origin.windowId, { focused: true }).catch(() => {});
    }
    await start();
  };
  const reached = (u) => {
    try {
      const p = new URL(u);
      return p.origin === new URL(state.baseUrl).origin && p.pathname === SIGNED_IN_PATH;
    } catch {
      return false;
    }
  };
  const onUpd = (id, info, tab) => { if (id === loginTab.id && reached(info.url || tab?.url)) done(true); };
  const onRem = (id) => { if (id === loginTab.id) done(false); };
  chrome.tabs.onUpdated.addListener(onUpd);
  chrome.tabs.onRemoved.addListener(onRem);
  const timer = setTimeout(() => { // given up on: stop watching, leave the tab as it is
    over = true;
    chrome.tabs.onUpdated.removeListener(onUpd);
    chrome.tabs.onRemoved.removeListener(onRem);
  }, 30 * 60_000);
}

/* Chrome's saved passwords don't show in an extension's own pages (they belong to the website's address), so the
   panel keeps just the last email that logged in here and fills it in on the login form. Never the password. */
const LOGIN_EMAIL_KEY = "applyalterLastEmail";
const TERMS_TICKED_KEY = "applyalterTermsTicked"; // the Terms box was ticked here before: log in keeps it ticked

function rememberLoginEmail(email) {
  if (email) chrome.storage.local.set({ [LOGIN_EMAIL_KEY]: email }).catch(() => {});
}

/* ---- log in / sign up right here. It is the website's own session (the same cookie), so the website is logged in
   too. Google sign-in opens the website; "forgot password" sends the email from here (its link opens the website). 2FA asks for the code here. */
async function authPost(path, body) {
  let res;
  try {
    res = await fetch(`${state.baseUrl}${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(navigator.onLine === false ? MSG.offline : MSG.busy, 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(proxyFailed(res) ? MSG.busy : errorText(data, res.status), res.status);
  return data;
}

/* The field a login/verification answer is about, or null (offline, "wait 30 seconds"). Same rules as `badField` in
   the website's components/FormError.tsx: keep them in step. */
function authBadField(msg) {
  if (/password/i.test(msg)) return 'input[autocomplete*="password"]';
  if (/already exists|valid email|receive mail/i.test(msg)) return 'input[type="email"]';
  if (/mobile number|this number/i.test(msg)) return 'input[type="tel"]';
  if (/^(incorrect|wrong)\b.*code|6-digit code|code has expired|no active code|too many wrong/i.test(msg)) return 'input[autocomplete="one-time-code"]';
  return null;
}

function clearFormError(spot) {
  spot.clearBad?.();
  spot.clearBad = null;
  spot.replaceChildren();
}

/* What went wrong: the same red bubble under the box it's about as for an empty field, with the cursor in that box and
   nothing typed lost (user, 2026-12-26). About no box in particular (offline, "wait 30 seconds") = a red line in the
   form. Typing takes it away. */
function showFormError(spot, msg) {
  clearFormError(spot);
  const form = spot.closest("form");
  const toForm = (mode) => (e) => {
    e.preventDefault();
    const typed = form?.querySelector('input[type="email"]')?.value.trim() || "";
    if (mode === "forgot") state.forgotEmail = typed; // the reset screen fills this in
    state.authMode = mode;
    const next = authForm(mode);
    form?.closest(".au-wrap")?.replaceWith(next);
    const email = next.querySelector('input[type="email"]');
    if (typed && email) email.value = typed;
  };
  const jump = (text, mode) => h("button", { class: "au-err-link", type: "button", onclick: toForm(mode) }, text);
  const words = /incorrect email or password/i.test(msg)
    ? [h("b", { text: "Wrong email or password" }), "Try again or ", jump("reset your password", "forgot")]
    : /account with this email already exists/i.test(msg)
      ? [h("b", { text: "You already have an account" }), jump("Log in", "login"), " with this email"]
      : [h("b", { text: msg })];
  const which = authBadField(msg);
  const input = which && form?.querySelector(which);
  let tip = null;
  if (!input) spot.replaceChildren(h("p", { class: "au-err", role: "alert" }, icon("circle-alert"), h("span", null, msg)));
  else {
    form.classList.add("ft-form");
    tip = fieldTip(form, input, words);
    input.classList.add("ft-bad");
    input.setAttribute("aria-invalid", "true");
    input.focus();
    input.select();
  }
  const onType = () => clearFormError(spot);
  form?.addEventListener("input", onType);
  spot.clearBad = () => {
    form?.removeEventListener("input", onType);
    tip?.remove();
    input?.classList.remove("ft-bad");
    input?.removeAttribute("aria-invalid");
  };
}

/* Like act() but for the logged-out forms: act() first checks who is logged in, which redraws this screen. */
async function authAct(button, busyLabel, fn, errorSpot) {
  const label = [...button.childNodes];
  button.disabled = true;
  button.replaceChildren(h("span", { class: "spinner xs", "aria-hidden": "true" }), busyLabel);
  clearFormError(errorSpot);
  try {
    await fn();
  } catch (e) {
    const msg = userMessage(e);
    const ours = !(e instanceof ApiError) || e.ours;
    // Our fault = the popup with "Report". The user's to fix = in the form (a screen without one, "Resend email",
    // has no place for the line).
    if (!ours && errorSpot.isConnected) showFormError(errorSpot, msg);
    else showErrorModal(msg, ours ? "That didn't work" : undefined, ours, ours ? "error" : "warning");
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.replaceChildren(...label);
    }
  }
}

async function signedIn(me, isNew) {
  state.me = me;
  if (isNew) {
    // how this account found us, for Admin -> "Where sign-ups come from"
    authPost("/api/auth/first-touch", { source: "chrome_extension", medium: "extension" }).catch(() => {});
  }
  toast(isNew ? "Account created. Welcome to ApplyAlter!" : `Logged in as ${me.email}`);
  await start();
}

/* Field checks with our own bubble instead of Chrome's grey one (which can't be styled). The form keeps its
   required/type/minlength rules; novalidate only turns Chrome's bubble off. On submit the first field that breaks
   a rule gets a red border and a red bubble under it (it floats over the next field, nothing moves); typing in it
   or leaving it closes the bubble. Server answers (wrong password...) look the same: showFormError. Same look as
   the website's lib/fieldTips.ts: keep the words in step. */
function fieldProblem(input) {
  const v = input.validity;
  if (v.valid) return null;
  const ac = input.getAttribute("autocomplete") || "";
  const isPass = /password/.test(ac);
  const isEmail = input.type === "email";
  if (v.valueMissing) {
    if (input.type === "checkbox") return ["Tick this box first", "To continue"];
    if (isEmail) return ["Add your email", "Like name@gmail.com"];
    if (isPass) return ["Add your password", ac === "new-password" ? "At least 8 characters" : ""];
    if (ac === "name") return ["Add your name", "Like Asha Sharma"];
    if (ac === "one-time-code") return ["Add the code", "From your authenticator app"];
    return ["Fill this in", ""];
  }
  if (v.typeMismatch && isEmail) {
    const val = input.value.trim();
    if (!val.includes("@")) return ["Email needs an @", "Like name@gmail.com"];
    if (!/@[^@]+\.[^@]+$/.test(val)) return ["Email is missing its ending", "Like name@gmail.com"];
    return ["Check this email", "Like name@gmail.com"];
  }
  if (v.tooShort) return [`At least ${input.minLength} characters`, `You've typed ${input.value.length}`];
  if (v.tooLong) return [`At most ${input.maxLength} characters`, ""];
  return [input.validationMessage || "Check this", ""];
}

/* The red bubble under `input`, put in its form. */
function fieldTip(form, input, words) {
  const ic = h("span", { class: "ft-ic", "aria-hidden": "true" });
  ic.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#fff"/><path d="M12 6.8v6.4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17" r="1.5" fill="currentColor"/></svg>';
  const el = h("div", { class: "ft-tip", role: "alert" }, ic, h("span", null, ...words));
  const fr = form.getBoundingClientRect();
  const ir = input.getBoundingClientRect();
  el.style.top = `${ir.bottom - fr.top + 10}px`;
  el.style.left = `${ir.left - fr.left + 12}px`;
  el.style.maxWidth = `${Math.max(160, fr.right - ir.left - 24)}px`;
  form.append(el);
  el.scrollIntoView({ block: "nearest" });
  return el;
}

function withFieldTips(form) {
  form.noValidate = true;
  form.classList.add("ft-form");
  let tip = null;
  const close = () => {
    if (!tip) return;
    tip.input.classList.remove("ft-bad");
    tip.input.removeAttribute("aria-invalid");
    tip.input.removeAttribute("aria-describedby");
    tip.input.removeEventListener("input", close);
    tip.input.removeEventListener("blur", close);
    tip.el.remove();
    tip = null;
  };
  // Capture: runs before the form's own onsubmit, and stops it when a field is wrong.
  form.addEventListener("submit", (e) => {
    close();
    const bad = [...form.elements].find((el) => el.matches?.("input, textarea, select") && !el.validity.valid);
    if (!bad) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const [title, hint] = fieldProblem(bad);
    const id = `ft-${Math.random().toString(36).slice(2, 8)}`;
    const el = fieldTip(form, bad, [h("b", { text: title }), hint ? h("span", { text: hint }) : null]);
    el.id = id;
    bad.classList.add("ft-bad");
    bad.setAttribute("aria-invalid", "true");
    bad.setAttribute("aria-describedby", id);
    bad.addEventListener("input", close);
    bad.addEventListener("blur", close);
    tip = { el, input: bad };
    bad.focus({ preventScroll: true });
  }, true);
  return form;
}

function authForm(mode = state.authMode || "login", mfaToken = "") {
  const b = state.baseUrl;
  const err = h("div");
  const wrap = h("div", { class: "stack-8 auth-form" });
  const swap = (m) => {
    state.authMode = m;
    wrap.replaceWith(authForm(m));
  };
  const field = (label, attrs) => {
    const input = h("input", attrs);
    return [h("label", { class: "field" }, h("span", null, label), input), input];
  };
  let form;
  // Forgot password: the usual two screens (email, then "Check your email"). The email's link opens the website's
  // reset page; after it the user logs in here as normal. The brand card hides so the screen stays on this one task.
  document.body.classList.toggle("au-forgot-on", mode === "forgot");
  if (mode === "forgot") {
    const back = h("button", { class: "au-back", type: "button", onclick: () => swap("login") }, icon("arrow-left"), "Back to log in");
    const [emailRow, email] = field("Email", { type: "email", autocomplete: "email", maxlength: "254", required: true, placeholder: "you@example.com" });
    email.value = state.forgotEmail || "";
    const go = h("button", { class: "pri-btn full lg", type: "submit" }, "Send reset link");
    const send = (button, to) => authAct(button, "Sending…", async () => {
      await authPost("/api/auth/forgot", { email: to });
      state.forgotEmail = to;
      showSent(to);
    }, err);
    form = withFieldTips(h("form", { class: "au-form" }, emailRow, err, go));
    form.onsubmit = (e) => {
      e.preventDefault();
      send(go, email.value.trim());
    };
    const head = (ic, title, text) => h("div", { class: "au-head au-fp-head" },
      h("span", { class: "au-fp-ic", "aria-hidden": "true" }, icon(ic)), h("h3", { text: title }), h("p", { text: title && text }));
    const showSent = (to) => {
      const again = h("button", { class: "link", type: "button" }, "Resend email");
      again.addEventListener("click", () => send(again, to));
      wrap.replaceChildren(back,
        head("mail-check", "Check your email", "We sent reset instructions if an account matches."),
        h("p", { class: "au-fp-box" }, "Sent to ", h("b", { text: to }), ". The link expires in 1 hour. Check spam if you don\u2019t see it."),
        h("button", { class: "pri-btn full lg", type: "button", onclick: () => swap("login") }, "Back to log in"),
        h("p", { class: "au-swap" }, "Didn\u2019t get it? ", again));
    };
    wrap.className = "au-wrap";
    wrap.replaceChildren(back, head("mail", "Reset your password", "Enter your email and we\u2019ll send you a link to set a new one."), form);
    if (!email.value) {
      chrome.storage.local.get(LOGIN_EMAIL_KEY).then((v) => {
        const last = v?.[LOGIN_EMAIL_KEY];
        if (typeof last === "string" && last && !email.value) email.value = last;
      }, () => {});
    }
    return wrap;
  }
  if (mode === "mfa") {
    const [codeRow, code] = field("Code from your authenticator app", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "20", required: true, placeholder: "123456 or a recovery code" });
    const go = h("button", { class: "pri-btn full", type: "submit" }, "Verify and log in");
    form = withFieldTips(h("form", { class: "stack-8" }, h("p", { class: "muted small", text: "Two-factor authentication is on for this account." }), codeRow, err, go));
    form.onsubmit = (e) => {
      e.preventDefault();
      authAct(go, "Checking…", async () => signedIn(await authPost("/api/auth/mfa/verify", { mfa_token: mfaToken, code: code.value.trim() }), false), err);
    };
    wrap.replaceChildren(form, h("button", { class: "link small", type: "button", onclick: () => swap("login") }, "Back"));
    setTimeout(() => code.focus(), 0);
    return wrap;
  }
  const signup = mode === "signup";
  const legalLinks = () => [link(`${b}/terms`, "Terms of Service", "au-tlink"), " and ", link(`${b}/privacy`, "Privacy Policy", "au-tlink")];
  const [nameRow, name] = field("Full name", { type: "text", autocomplete: "name", maxlength: "100", required: true, placeholder: "Asha Sharma" });
  const [emailRow, email] = field("Email", { type: "email", autocomplete: "email", maxlength: "254", required: true, placeholder: "you@example.com" });
  const pass = h("input", { type: "password", autocomplete: signup ? "new-password" : "current-password", minlength: signup ? "8" : null, maxlength: "200", required: true, placeholder: signup ? "Create a password (8+ characters)" : "Enter your password" });
  const eye = h("button", { class: "au-eye", type: "button", "aria-label": "Show password" }, icon("eye"));
  eye.addEventListener("click", () => {
    const show = pass.type === "password";
    pass.type = show ? "text" : "password";
    eye.setAttribute("aria-label", show ? "Hide password" : "Show password");
    eye.replaceChildren(icon(show ? "eye-off" : "eye"));
  });
  // "Forgot password?" sits on the label row, like the website; it opens the reset screen in the panel.
  const passRow = h("label", { class: "field au-pass" },
    h("span", { class: "au-lab" }, h("span", { text: "Password" }), signup ? null : h("button", { class: "au-forgot", type: "button", onclick: (e) => { e.preventDefault(); state.forgotEmail = email.value.trim(); swap("forgot"); } }, "Forgot password?")),
    h("div", { class: "au-pw" }, pass, eye));
  const go = h("button", { class: "pri-btn full lg", type: "submit" }, signup ? "Create account" : "Log in");
  const terms = h("input", { type: "checkbox", name: "terms", required: true });
  const termsTicked = () => chrome.storage.local.set({ [TERMS_TICKED_KEY]: true }).catch(() => {});
  if (!signup) chrome.storage.local.get(TERMS_TICKED_KEY).then((v) => { if (v?.[TERMS_TICKED_KEY]) terms.checked = true; }, () => {});
  form = withFieldTips(h(
    "form",
    { class: "au-form" },
    signup ? nameRow : null,
    emailRow,
    passRow,
    err,
    h("label", { class: "au-agree" }, terms, h("span", null, "I agree to the ", ...legalLinks())),
    go,
  ));
  form.onsubmit = (e) => {
    e.preventDefault();
    authAct(go, signup ? "Creating…" : "Logging in…", async () => {
      const typed = email.value.trim();
      if (signup) {
        const r = await authPost("/api/auth/signup", { name: name.value.trim(), email: typed, password: pass.value, terms: true }); // the box is required
        rememberLoginEmail(typed);
        termsTicked();
        return signedIn(r, true);
      }
      const r = await authPost("/api/auth/login", { email: typed, password: pass.value });
      rememberLoginEmail(typed); // the password was right: worth filling in next time, even before the 2-step code
      termsTicked();
      if (r.mfa_required) return wrap.replaceWith(authForm("mfa", r.mfa_token));
      return signedIn(r, false);
    }, err);
  };
  if (!signup) {
    chrome.storage.local.get(LOGIN_EMAIL_KEY).then((v) => {
      const last = v?.[LOGIN_EMAIL_KEY];
      if (typeof last !== "string" || !last || email.value) return; // never over what the user already typed
      email.value = last;
      if (email.isConnected && document.activeElement === email) pass.focus();
    }, () => {});
  }
  // One button per provider with its logo, then "or", like the website. They sign in on the website in a new tab
  // next to this one; signInInTab brings the user back here when it's done.
  const others = h("div", { class: "au-oauth" });
  fetch(`${b}/api/auth/oauth/providers`, { credentials: "include" })
    .then((r) => (r.ok ? r.json() : { providers: [] }))
    .then((d) => {
      const ps = d.providers || [];
      if (!ps.length) return;
      others.replaceChildren(
        ...ps.map((p) => {
          const href = safeUrl(`${b}/api/auth/oauth/${encodeURIComponent(p.id)}/start?next=${encodeURIComponent(SIGNED_IN_PATH)}`);
          return h("a", {
            class: "au-prov", href, target: "_blank", rel: "noopener noreferrer",
            onclick: (e) => { e.preventDefault(); signInInTab(href); },
          }, providerLogo(p.id), `${signup ? "Sign up" : "Continue"} with ${p.name}`);
        }),
        h("div", { class: "au-or" }, h("span"), "or", h("span")));
    })
    .catch(() => {});
  wrap.className = "au-wrap";
  wrap.replaceChildren(
    h("div", { class: "au-head" },
      h("h3", { text: signup ? "Create your account" : "Welcome back" }),
      h("p", { text: signup ? "Free to start. Sparks only for AI work." : "Log in to check your fit on this job." })),
    others,
    form,
    h("p", { class: "au-swap" },
      signup ? "Already have an account? " : "New to ApplyAlter? ",
      h("button", { class: "link", type: "button", onclick: () => swap(signup ? "login" : "signup") }, signup ? "Log in" : "Create a free account")),
    // Google makes an account without the box above, from the login screen too: this line covers it.
    h("p", { class: "au-terms" }, `${signup ? "Signing up" : "Continuing"} with Google means you agree to these too.`),
  );
  return wrap;
}

/* Brand logos for the sign-in buttons (same drawings as the website's AuthForm ProviderLogo). */
function providerLogo(id) {
  const svg = (vb, inner) => {
    const el = document.createElementNS(SVG_NS, "svg");
    el.setAttribute("viewBox", vb);
    el.setAttribute("width", "18");
    el.setAttribute("height", "18");
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = inner;
    return el;
  };
  if (id === "google") return svg("0 0 48 48", '<path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>');
  if (id === "github") return svg("0 0 24 24", '<path fill="currentColor" d="M12 .5C5.7.5.5 5.7.5 12c0 5.1 3.3 9.4 7.9 10.9.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A11.5 11.5 0 0 0 23.5 12C23.5 5.7 18.3.5 12 .5z"/>');
  if (id === "linkedin") return svg("0 0 24 24", '<path fill="#0A66C2" d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.4V9h3.4v1.6h.1c.5-.9 1.6-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5v6.2zM5.3 7.4a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.2zM7.1 20.5H3.6V9h3.5v11.5zM22.2 0H1.8C.8 0 0 .8 0 1.7v20.6c0 .9.8 1.7 1.8 1.7h20.4c1 0 1.8-.8 1.8-1.7V1.7C24 .8 23.2 0 22.2 0z"/>');
  return icon("user");
}

/* Can't reach ApplyAlter: no internet, or the server is down / waking up. Checks again by itself (sooner at
   first, then less often) while the panel is open, and right away on "Try again", without the loading skeleton. */
function renderDown(kind) {
  const off = kind === "offline";
  state.downTries = state.down === kind ? (state.downTries || 0) + 1 : 0;
  state.down = kind;
  const secs = [10, 20, 30, 60][Math.min(state.downTries, 3)];
  const count = h("span", { class: "dn-count" });
  const retry = h("button", { class: "dn-btn-pri", type: "button" }, icon("refresh-cw"), "Try again now");
  retry.addEventListener("click", () => {
    retry.disabled = true;
    retry.replaceChildren(h("span", { class: "spinner xs", "aria-hidden": "true" }), "Checking…");
    count.textContent = "";
    start({ quiet: true });
  });
  let left = secs;
  const tickDown = () => {
    if (!count.isConnected) return;
    if (document.visibilityState === "visible") left--;
    if (left <= 0) { retry.click(); return; }
    count.textContent = `Checking in ${left}s`;
    state.downTimer = setTimeout(tickDown, 1000);
  };
  count.textContent = `Checking in ${left}s`;
  clearTimeout(state.downTimer);
  state.downTimer = setTimeout(tickDown, 1000);

  const hero = h(
    "section",
    { class: `dn-hero${off ? " off" : ""}` },
    h(
      "div",
      { class: "dn-htop" },
      h("div", { class: "dn-live" }, h("span", { class: `dn-dot${off ? " off" : ""}` }), count),
      h(
        "span",
        { class: "dn-safe" },
        off ? null : icon("shield-check"),
        off ? "Auto-reconnect" : "Data safe",
      ),
    ),
    h(
      "div",
      { class: "dn-center" },
      h("div", { class: "dn-ic" }, icon(off ? "wifi-off" : "cloud-off")),
      h("h2", { class: "dn-title", text: off ? "You're offline" : "ApplyAlter isn't answering" }),
      h("p", {
        class: "dn-text",
        text: off
          ? "Check your Wi-Fi or mobile hotspot. ApplyAlter will automatically reconnect the moment you're back online."
          : "Our server is momentarily busy or waking up. Nothing is lost — your jobs, resumes & Sparks are safe.",
      }),
    ),
    h(
      "div",
      { class: "dn-acts" },
      retry,
      off ? null : h("a", { class: "dn-btn-sec", href: safeUrl(state.baseUrl), target: "_blank", rel: "noopener noreferrer" }, "Open ApplyAlter ↗"),
    ),
  );

  const supportList = off
    ? h(
        "div",
        { class: "dn-reassure" },
        icon("shield-check"),
        h("span", { text: "Your saved jobs, tailored PDFs, and Sparks balance are stored safely in your account." }),
      )
    : h(
        "section",
        { class: "dx-list" },
        h(
          "button",
          {
            type: "button",
            class: "dx-row mo-row-btn",
            onclick: () =>
              openExtSheet("Report problem", (box) => {
                const r = reportButton(MSG.busy, closeExtSheet);
                box.append(r);
                r.querySelector("button")?.click();
              }),
          },
          h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("flag")), h("div", { class: "dx-rtxt" }, h("b", { text: "Report this problem" }), h("small", { text: "Confirmed bugs earn bonus Sparks" }))),
          h("span", { class: "dx-rr" }, h("span", { class: "dn-spark-chip", text: "+Sparks" }), icon("chevron-right")),
        ),
        h(
          "a",
          { class: "dx-row mo-row-btn", href: safeUrl(`${state.baseUrl}/status`), target: "_blank", rel: "noopener noreferrer" },
          h("div", { class: "dx-rl" }, h("span", { class: "dx-ric n" }, icon("info")), h("div", { class: "dx-rtxt" }, h("b", { text: "Site status page" }), h("small", { text: "Live service & API uptime" }))),
          h("span", { class: "dx-rr" }, icon("arrow-up-right")),
        ),
      );

  mount(hero, supportList);
}

/* ---- Activity: visits, active minutes and screens opened, for Admin -> Users -> Activity (backend
   agent/activity.py). Actions (score, tailor, fill...) are seen by the API itself. Time counts only while the panel
   is visible AND the person used it (click, key, scroll, pointer) in the last minute; a visit ends after 30 minutes
   without activity. Sent to our own server only; never page text or the job's URL (screens are names like
   "job:resume"). */
const activity = { sid: "", seenAt: 0, lastInput: Date.now(), lastTick: Date.now(), activeMs: 0, pending: [], screen: "", timer: null };

function activityScreen() {
  if (!state.me) return "";
  if (state.me.next_step) return `gate:${state.me.next_step}`;
  if (state.view === "tab") return state.job ? `job:${state.tab || "match"}` : state.page ? "tab:page" : "tab";
  return String(state.view || "");
}

/* Called from render() / renderJob(): one "view" each time the screen changes. */
function noteScreen() {
  const screen = activityScreen();
  if (!screen || screen === activity.screen) return;
  activity.screen = screen;
  activity.pending.push({ event: "view", page: screen });
  activity.lastInput = Date.now();
}

function activitySid() {
  const now = Date.now();
  if (!activity.sid || now - activity.seenAt > 30 * 60_000) {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    activity.sid = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }
  activity.seenAt = now;
  return activity.sid;
}

const ACTIVITY_BEAT_MS = 60_000;
function activitySend(final = false) {
  const now = Date.now();
  // Active = visible and used in the last minute: counted from the last beat up to a minute after the last input,
  // so a longer beat doesn't count a whole idle minute for one old scroll.
  const until = Math.min(now, activity.lastInput + 60_000);
  if (document.visibilityState === "visible" && until > activity.lastTick) {
    activity.activeMs += Math.min(until - activity.lastTick, ACTIVITY_BEAT_MS);
  }
  activity.lastTick = now;
  const seconds = Math.round(activity.activeMs / 1000);
  if (!state.me || (!activity.pending.length && seconds < 1)) return;
  const events = activity.pending.splice(0, 30);
  activity.activeMs = 0;
  fetch(`${state.baseUrl}/api/events`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-ApplyAlter-Client": "extension" },
    body: JSON.stringify({ client: "extension", sid: activitySid(), active_seconds: seconds, events }),
    keepalive: final,
  }).catch(() => {});
}

/* A moment the API can't see (a popup answered "Not now"): sent at once, it often comes right before leaving. */
function noteMoment(event, detail = "") {
  activity.pending.push({ event, page: activityScreen(), detail: String(detail).slice(0, 80) });
  activitySend();
}

function startActivity() {
  if (activity.timer) return;
  const onInput = () => {
    activity.lastInput = Date.now();
  };
  for (const e of ["pointerdown", "keydown", "scroll", "mousemove", "wheel"]) window.addEventListener(e, onInput, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") activitySend(true);
    else activity.lastTick = Date.now(); // time hidden is not counted
  });
  window.addEventListener("pagehide", () => activitySend(true));
  activity.lastTick = Date.now();
  // Every 60 s (was 30 s: half the calls). One beat adds at most 60 s of active time (activitySend), under the
  // server's 90 s cap per beat (activity.BEAT_MAX_S).
  activity.timer = setInterval(() => activitySend(), ACTIVITY_BEAT_MS);
  setTimeout(() => activitySend(), 3_000); // the visit exists before the first action, not a minute later
}

function render() {
  noteScreen();
  clearVerifyPhone();
  if (!state.me) return renderAuth("logged-out");
  if (state.me.next_step === "verify_phone") {
    renderTabbar();
    return renderVerifyPhone();
  }
  if (state.me.next_step === "verify_email") {
    renderTabbar();
    return renderVerifyEmail();
  }
  renderTabbar();
  if (state.view === "me") return renderMe(); // account and log out stay reachable
  // joined before phone checks: asked once per panel session, skippable until the deadline
  if (state.me.phone_prompt && !state.phoneSkipped && state.view !== "me") return renderVerifyPhone(true);
  if (state.view === "ready") return renderReady();
  if (state.view === "daily") return renderDaily();
  if (state.view === "today") return renderToday();
  if (state.view === "jobs") return renderJobs();
  if (state.view === "new") return renderNew();
  if (state.view === "resume") return renderResume();
  if (state.view === "settings") return renderSettings();
  if (state.view === "profile") return renderProfileHub();
  if (state.job) return renderJob();
  const portal = profilePortal(state.page && state.page.tabUrl);
  if (portal) return renderProfile(portal);
  if (!looksLikeJob(state.page)) return renderNotAJob();
  return renderForm();
}

/* Auto apply lives in ready/ready.js, a module that loads after this file. */
function renderReady() {
  if (state.me.apply_ready && window.ApplyReady) return window.ApplyReady.mount();
  state.view = "tab"; // switched off meanwhile (Admin -> Settings)
  renderTabbar();
  return render();
}

/* Where the user is: an icon tile, a line saying what the panel sees on this tab, and "Read again". */
function contextBar(ic, title, sub, readable = true) {
  return h(
    "section",
    { class: "ctx-bar" },
    h("span", { class: "ctx-ic" }, icon(ic)),
    h("div", { class: "min0 grow" }, h("p", { class: "ctx-title", text: title }), sub ? h("p", { class: "ctx-sub", text: sub }) : null),
    readable ? h("button", { class: "icon-btn", type: "button", title: "Read this tab again", "aria-label": "Read this tab again", onclick: () => reloadFromPage() }, icon("refresh-cw")) : null,
  );
}

/* A centred message with an icon: empty lists, errors, sign-in. */
function emptyState(ic, title, text, ...actions) {
  return h(
    "section",
    { class: "card empty" },
    h("span", { class: "empty-ic" }, icon(ic)),
    h("p", { class: "empty-title", text: title }),
    text ? h("p", { class: "empty-text", text }) : null,
    actions.filter(Boolean).length ? h("div", { class: "empty-actions" }, ...actions.filter(Boolean)) : null,
  );
}

/* ---- the page isn't a job post: Portal hub, Careers prompt, or calm Workspace */
function renderNotAJob() {
  // A job site shows the saved jobs from it (portalJobsCard: the rows); anywhere else only the Tracker number.
  const needRows = !!detectJobPortalSite((state.page && state.page.tabUrl) || "");
  if (!state.jobsAt && (needRows || !state.jobCounts) && !state.bgJobsPending) {
    state.bgJobsPending = true;
    (needRows ? loadSavedJobs() : loadJobCounts())
      .catch(() => {})
      .finally(() => {
        state.bgJobsPending = false;
        if (state.view === "tab" && !state.job) render();
      });
  }
  const p = state.page || {};
  const tabUrl = p.tabUrl || "";
  const portalSite = detectJobPortalSite(tabUrl);
  const isCareers = !portalSite && looksLikeCareersSite(tabUrl);
  const isSearch = isSearchResultsUrl(tabUrl);
  // switch left on: a search page this panel hasn't scored yet gets its badges without a click
  const st0 = state.searchTracker;
  if (isSearch && st0.active && st0.scoredUrl !== tabUrl && st0.triedUrl !== tabUrl) {
    st0.triedUrl = tabUrl; // once per page, so a page that can't be scored isn't retried on every redraw
    autoScoreSearch(1000);
  }
  const siteName = portalSite ? portalSite.name : "";
  if (isSearch) {
    return mount(
      ...[
        changedBanner(),
        contextBar("search", `${siteName || "Job"} search results`, "Open any job on the left to check your fit, tailor and apply.", p.readable),
        searchTrackerBanner(),
        portalJobsCard(portalSite),
      ].filter(Boolean),
    );
  }
  if (portalSite) {
    return mount(...[changedBanner(), p.readable ? portalHome(siteName) : contextBar("globe", "Chrome can't read this tab", "Reload the page, then open a job post.", false)].filter(Boolean));
  }
  const addManually = link(`${state.baseUrl}/jobs`, "Add a job by hand ↗", "btn sec-btn full");
  if (isCareers) {
    return mount(
      ...[
        changedBanner(),
        contextBar("building-2", !p.readable ? "Chrome can't read this tab" : "Careers page, no job post open", !p.readable ? "Reload the page, or open the job in a normal tab." : "Open one job, or select its description and read the tab again.", p.readable),
        h(
          "section",
          { class: "card stack" },
          h("p", { class: "card-title", text: "Job not picked up?" }),
          h(
            "ol",
            { class: "how-list" },
            h("li", null, "Open the job's own page (not the list)."),
            h("li", null, "Still nothing? Select the job description text with your mouse."),
            h("li", null, "Press ", icon("refresh-cw"), " above to read the tab again."),
          ),
          addManually,
        ),
        findJobsCard(),
      ].filter(Boolean),
    );
  }
  // Any other site (Gmail, Docs, a new tab...): say what the panel needs, then the user's own jobs and job sites.
  const jobs = state.savedJobs || [];
  const jc = !state.jobsAt && state.jobCounts ? state.jobCounts.counts : null;
  const trackedCount = jc
    ? Object.entries(jc).reduce((n, [st, k]) => (st && st !== "new" && st !== "skipped" ? n + (Number(k) || 0) : n), 0)
    : jobs.filter((j) => j.status && j.status !== "new" && j.status !== "skipped").length;
  const stat = (num, label, go) => h("button", { class: "stat-btn", type: "button", onclick: go }, h("b", { text: state.jobsAt || jc ? String(num) : "–" }), h("span", { text: label }));
  return mount(
    ...[
      changedBanner(),
      emptyState(
        "scan-text",
        !p.readable ? "Chrome can't read this tab" : "Open a job post to begin",
        "ApplyAlter works beside any job on LinkedIn, Naukri, Indeed or a company careers page: fit score, tailored resume and form filling.",
        p.readable ? h("button", { class: "sec-btn", type: "button", onclick: () => reloadFromPage() }, icon("refresh-cw"), "Read this tab again") : null,
      ),
      h("div", { class: "stat-row", style: "grid-template-columns:1fr" }, stat(trackedCount, "Tracker", () => setView("jobs"))),
      findJobsCard(),
      h("p", { class: "foot-note" }, "Found a job somewhere else? ", link(`${state.baseUrl}/jobs`, "Add it by hand ↗", "link")),
    ].filter(Boolean),
  );
}

/* No "This page changed · Reload" card at the top any more (user, 2026-12-19): a page change is only ever asked
   about in the popup (askSwitch / askFormStep). Kept as a stub so the views that place it need no change. */
function changedBanner() {
  return null;
}

/* Skills the "Quick look" knows, as [shown name, pattern]. A free, rough check (no AI): which of these the job
   names, and which of those the user's main resume has. */
const QL_SKILLS = [
  ["JavaScript", "javascript|\\bjs\\b"], ["TypeScript", "typescript"], ["React", "react(\\.js|js)?(?!\\s*native)"], ["React Native", "react\\s*native"], ["Next.js", "next\\.?js"],
  ["Vue", "vue(\\.js|js)?"], ["Angular", "angular"], ["Svelte", "svelte"], ["Redux", "redux"], ["HTML", "html5?"], ["CSS", "css3?"], ["Tailwind", "tailwind"],
  ["Sass", "sass|scss"], ["Bootstrap", "bootstrap"], ["Node.js", "node(\\.js|js)?\\b"], ["Express", "express(\\.js|js)?"], ["NestJS", "nest\\.?js"],
  ["Python", "python"], ["Django", "django"], ["Flask", "flask"], ["FastAPI", "fastapi"], ["Java", "java(?!script)"], ["Spring Boot", "spring\\s*boot|\\bspring\\b"],
  ["Kotlin", "kotlin"], ["Swift", "swift"], ["Go", "golang|\\bgo\\b(?=\\s*(lang|developer|,|/))"], ["Rust", "\\brust\\b"], ["C#", "c#|\\.net|dotnet"], ["C++", "c\\+\\+"],
  ["PHP", "\\bphp\\b"], ["Laravel", "laravel"], ["Ruby", "\\bruby\\b|rails"], ["SQL", "\\bsql\\b"], ["MySQL", "mysql"], ["PostgreSQL", "postgres(ql)?"],
  ["MongoDB", "mongo(db)?"], ["Redis", "redis"], ["GraphQL", "graphql"], ["REST APIs", "rest(ful)?\\s*api"], ["Microservices", "micro-?services"],
  ["AWS", "\\baws\\b|amazon web services"], ["Azure", "azure"], ["GCP", "\\bgcp\\b|google cloud"], ["Docker", "docker"], ["Kubernetes", "kubernetes|\\bk8s\\b"],
  ["CI/CD", "ci\\s*/\\s*cd|jenkins|github actions"], ["Git", "\\bgit\\b|github|gitlab"], ["Linux", "linux"], ["Jest", "\\bjest\\b"], ["Testing", "unit test|testing|cypress|playwright|selenium"],
  ["Figma", "figma"], ["UI/UX", "ui\\s*/\\s*ux|user experience"], ["Agile", "agile|scrum"], ["Machine Learning", "machine learning|\\bml\\b"], ["AI / LLMs", "\\bllms?\\b|generative ai|openai|langchain"],
  ["Data analysis", "data analy"], ["Excel", "excel"], ["Power BI", "power\\s*bi"], ["Tableau", "tableau"], ["Pandas", "pandas"], ["TensorFlow", "tensorflow"], ["PyTorch", "pytorch"],
  ["Android", "android"], ["iOS", "\\bios\\b"], ["Flutter", "flutter"], ["Three.js", "three\\.?js"], ["WebSockets", "websocket|socket\\.io"], ["Performance", "web vitals|performance optimi"],
  ["SEO", "\\bseo\\b"], ["Salesforce", "salesforce"], ["SAP", "\\bsap\\b"], ["Communication", "communication skills"], ["Leadership", "leadership|team lead"],
];

async function fillQuickLook(box, jdText) {
  try {
    if (state.masterText === undefined) {
      const info = await api("/api/resume").catch(() => null);
      state.masterText = String(info?.text || "");
    }
  } catch { state.masterText = ""; }
  if (!box.isConnected && !document.body.contains(box)) { /* re-rendered meanwhile: still fill, harmless */ }
  const asked = QL_SKILLS.filter(([, re]) => new RegExp(re, "i").test(jdText));
  const resume = state.masterText || "";
  const names = (list) => list.map(([n]) => n).join(", ");
  if (!asked.length) {
    box.replaceChildren(qlRow("nu", "search", "Skills", "", "No named skills found in this post. Check my fit reads the whole description."));
    return;
  }
  if (!resume) {
    box.replaceChildren(qlRow("nu", "list-checks", "Skills it asks for", String(asked.length), names(asked.slice(0, 12))),
      qlRow("warn", "circle-alert", "No resume yet", "", "Add your resume to see which of these you have."));
    return;
  }
  const have = asked.filter(([, re]) => new RegExp(re, "i").test(resume));
  const miss = asked.filter((x) => !have.includes(x));
  // Verdict first (one ring, one sentence), then the gap, since the gap is what tailoring fixes.
  const ratio = have.length / asked.length;
  const tone = ratio >= 0.7 ? ["good", "Strong skill match"] : ratio >= 0.4 ? ["mid", "Partial skill match"] : ["low", "Weak skill match"];
  box.replaceChildren(
    h("div", { class: `nq-hero ${tone[0]}` },
      h("div", { class: "nq-ring", style: `--p:${Math.round(ratio * 100)}`, role: "img", "aria-label": `${have.length} of ${asked.length} skills` },
        h("b", null, String(have.length), h("span", { text: `/${asked.length}` }))),
      h("div", { class: "nq-verdict" }, h("h3", { text: tone[1] }),
        h("p", { text: `${have.length} of the ${asked.length} skills this job names ${have.length === 1 ? "is" : "are"} on your resume` }))),
    miss.length
      ? qlRow("warn", "circle-alert", "Missing", String(miss.length),
        h("span", null, h("b", { text: names(miss.slice(0, 8)) }), miss.length === 1 ? ": add it if you have really used it" : ": add the ones you have really used"))
      : null,
    have.length ? qlRow("ok", "check", "You have", String(have.length), names(have.slice(0, 12))) : null,
  );
}

/* One line of the Quick look list: status dot, label, value on the right, a muted line under it. */
function qlRow(kind, ic, label, value, sub) {
  return h("div", { class: "nq-row" },
    h("span", { class: `nq-st ${kind}`, "aria-hidden": "true" }, icon(ic)),
    h("div", { class: "nq-rt" },
      h("div", { class: "nq-rk" }, h("span", { text: label }), value ? h("em", { text: value }) : null),
      sub ? h("p", null, sub) : null));
}

/* The spark price as a small pill at the end of a button, so the label itself stays short. */
function costPill(kind) {
  return null; // no price pills on buttons (see cost())
}

/* ---- not saved yet: Preview-First Card + Expandable Edit Fallback */
function renderForm() {
  const p = state.page || {};
  const field = (id, label, value, attrs = {}) =>
    h("label", { class: "field" }, h("span", null, label), h("input", { id, type: "text", value: value || "", ...attrs }));
  const desc = h("textarea", { id: "f-description", rows: "4", maxlength: "20000", placeholder: "The job description. Tip: select it on the page, then click Re-read." });
  desc.value = p.description || "";
  const count = h("small", { class: "muted" });
  const updateCount = () => {
    const n = desc.value.trim().length;
    count.textContent = n < MIN_DESC ? `${n}/${MIN_DESC} min` : `${n.toLocaleString()} chars`;
  };
  desc.addEventListener("input", () => {
    desc.classList.remove("invalid");
    updateCount();
  });
  updateCount();

  const good = (p.description || "").trim().length >= MIN_DESC && !!(p.title || "").trim() && !!(p.company || "").trim();
  // Title and company show in the header (and change there as the user edits them), not again in this card.
  const words = (p.description || "").trim().split(/\s+/).filter(Boolean).length;
  const jdText = `${p.title || ""}\n${p.description || ""}`;
  // Location is already in the header, so the card lists only what the header doesn't say.
  const years = (jdText.match(/(\d{1,2})\s*(?:\+|-\s*\d{1,2})?\s*(?:years?|yrs)/i) || [])[0];
  const facts = [
    /\bremote\b|work from home|\bwfh\b/i.test(jdText) ? "Remote" : /\bhybrid\b/i.test(jdText) ? "Hybrid" : /\bon[- ]?site\b|in[- ]office|work from office/i.test(jdText) ? "On-site" : null,
    /\bintern(ship)?\b/i.test(jdText) ? "Internship" : /\bcontract\b/i.test(jdText) ? "Contract" : /\bfull[- ]?time\b/i.test(jdText) ? "Full-time" : null,
  ].filter(Boolean);
  const quick = h("div", { class: "nq-quick" }, h("div", { class: "nq-hero" }, h("div", { class: "skel", style: "width:64px;height:64px;border-radius:50%" }),
    h("div", { class: "grow" }, h("div", { class: "skel", style: "height:16px;width:55%" }), h("div", { class: "skel", style: "height:12px;width:85%;margin-top:8px" }))));
  fillQuickLook(quick, jdText);
  const previewBox = h(
    "div",
    { class: `nq-body${good ? "" : " hidden"}` },
    quick,
    years || facts.length ? qlRow("nu", "briefcase-business", "Experience", years ? years.replace(/\s+/g, " ").replace(/Years?/, "years").replace(/Yrs/, "yrs") : "", facts.join(" · ")) : null,
    words < 150
      ? qlRow("warn", "triangle-alert", "Short description", `${words} words`, h("span", null, "Select the full job text on the page, then ↻, for a true score. ", h("button", { class: "link small", type: "button", onclick: () => toggleEdit() }, "Edit")))
      : qlRow("ok", "check", "Description", `${words.toLocaleString()} words`, h("span", null, "Read from the page. ", h("button", { class: "link small", type: "button", onclick: () => toggleEdit() }, "Review"))),
  );
  const editFields = h(
    "div",
    { class: `stack${good ? " hidden" : ""}` },
    field("f-title", "Role", p.title, { maxlength: "200", placeholder: "e.g. Frontend Engineer" }),
    h(
      "div",
      { class: "grid-2" },
      field("f-company", "Company", p.company, { maxlength: "120", placeholder: "Company name" }),
      field("f-location", "Location", p.location, { maxlength: "120", placeholder: "City or Remote" }),
    ),
    h("label", { class: "field" }, h("span", null, "Description", count), desc),
    field("f-url", "Job link", p.url, { maxlength: "2000", placeholder: "https://…", type: "url" }),
  );
  const editToggle = h("button", { class: "sec-btn sm nq-tool", type: "button", onclick: () => toggleEdit(), title: "Edit the job details" }, good ? "✎ Edit" : "✓ Done");
  function toggleEdit(forceOpen) {
    const show = forceOpen === true ? true : editFields.classList.contains("hidden");
    editFields.classList.toggle("hidden", !show);
    previewBox.classList.toggle("hidden", show);
    if (!show) updateHeader();
    editToggle.replaceChildren(...iconize(show ? "✓ Done" : "✎ Edit"));
  }

  const errorSpot = h("div");
  const saveBtn = h("button", { class: "pri-btn full lg nq-go", type: "submit", title: "Exact match %, skill gaps and a scam check" }, icon("sparkles"), h("span", { text: "Check my fit" }), costPill("score"));
  const tailorBtn = h("button", { class: "sec-btn grow nq-tailor", type: "button", title: "Save this job and tailor your resume right away" }, icon("file-text"), h("span", { text: "Tailor resume" }), h("small", { text: cost("resume") }));
  tailorBtn.addEventListener("click", () => {
    if (!good || desc.value.trim().length < MIN_DESC) toggleEdit(true);
    tailorManualJob(tailorBtn, errorSpot);
  });
  const laterBtn = h("button", { class: "sec-btn nq-sq", type: "button", title: "Save for later (uses no AI)", "aria-label": "Save for later" }, icon("bookmark"));
  laterBtn.addEventListener("click", () => { if (desc.value.trim().length < MIN_DESC) toggleEdit(true); saveJob(laterBtn, errorSpot, false); });
  const skipBtn = h("button", { class: "sec-btn nq-sq", type: "button", title: "Not for me (stays dimmed on searches)", "aria-label": "Not for me" }, icon("thumbs-down"));
  skipBtn.addEventListener("click", () => {
    // couldn't read the title or company: open the fields so the user sees what to fill
    if (!($("f-title")?.value || "").trim() || !($("f-company")?.value || "").trim()) toggleEdit(true);
    skipUnsavedJob(skipBtn, errorSpot);
  });

  const card = h(
    "div",
    { class: "card nj-card" },
    h(
      "div",
      { class: "row between" },
      good ? h("p", { class: "nq-kicker", text: "Free quick look" }) : h("span", { class: "pill pill-warn" }, icon("circle-alert"), "Check the job details"),
      h("div", { class: "row", style: "gap:2px" }, editToggle, h("button", { class: "icon-btn", type: "button", onclick: () => reloadFromPage(), title: "Read the page again", "aria-label": "Read the page again" }, icon("refresh-cw"))),
    ),
    previewBox,
    editFields,
    errorSpot,
  );
  const actions = h(
    "section",
    { class: "nj-actions" },
    // one strong button; tailor, save and skip share the row under it (save/skip as icons with tooltips)
    saveBtn,
    h("div", { class: "nq-more" }, tailorBtn, laterBtn, skipBtn),
  );
  const form = h("form", { class: "nj-form stack", novalidate: true }, card, actions);
  form.addEventListener("input", () => { state.formDirty = true; }); // typed in the form: never auto-replace it
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!good || desc.value.trim().length < MIN_DESC) toggleEdit(true);
    saveJob(saveBtn, errorSpot);
  });
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (desc.value.trim().length < MIN_DESC) toggleEdit(true);
      saveJob(saveBtn, errorSpot);
    }
  });
  mount(...[changedBanner(), form].filter(Boolean));
  for (const id of ["f-title", "f-company"]) $(id)?.addEventListener("input", () => $(id).classList.remove("invalid"));
  // Edits show in the header as the user types.
  for (const [id, key] of [["f-title", "title"], ["f-company", "company"], ["f-location", "location"]]) {
    $(id)?.addEventListener("input", (e) => {
      if (state.page) state.page[key] = e.target.value.trim();
      updateHeader();
    });
  }
}

function readManualJobForm(errorSpot) {
  const v = (id) => ($(id).value || "").trim();
  const need = [
    ["f-title", 2, "a job title"],
    ["f-company", 1, "the company"],
    ["f-description", MIN_DESC, `at least ${MIN_DESC} characters of description`],
  ];
  const missing = need.filter(([id, min]) => v(id).length < min);
  for (const [id] of need) $(id).classList.toggle("invalid", missing.some(([m]) => m === id));
  const url = v("f-url");
  const problems = missing.map(([, , label]) => label);
  if (url && !/^https?:\/\//i.test(url)) problems.push("a link starting with https://");
  if (problems.length) {
    errorSpot.replaceChildren();
    showErrorModal(`Add ${problems.join(", ")}.`, "A few details missing", false, "warning");
    return null;
  }
  return { url, title: v("f-title"), company: v("f-company"), location: v("f-location"), description: v("f-description"), posted: "" };
}

async function saveJob(btn, errorSpot, score = true) {
  const payload = readManualJobForm(errorSpot);
  if (!payload) return;
  // Checking fit: the form makes way for the same live screen as tailoring (ring, stage, dots).
  const form = score ? btn.closest("form") : null;
  let run = null, ok = false, showBelow = () => {};
  if (form) {
    run = startTailorRun(null, ["Saving the job", "Reading requirements", "Scoring against your resume", "Your fit is ready"], {
      sub: "About 15 seconds. You get your match %, missing skills and a scam check.",
      failTitle: "Couldn't check your fit",
      failSub: "Your job details are still here.",
      onBack: () => { run.node.remove(); form.classList.remove("hidden"); showBelow(); },
    });
    form.classList.add("hidden");
    form.before(run.node);
    showBelow = hideBelow(run.node);
    errorSpot = run.errSpot;
    loadMatchProfile().then((profile) => {
      quickFitChecks(payload, profile, state.searchPlan).forEach((it, i) => run.timers.push(setTimeout(() => run.check(it), 350 * (i + 1))));
    }, () => {});
  }
  await act(btn, "Saving…", async () => {
    const res = await api("/api/jobs/manual", {
      method: "POST",
      body: { ...payload, score },
    });
    upsertSavedJobCache(res.job);
    await loadJob(res.job.id);
    ok = true;
    const unscored = score && !res.duplicate && !res.scored;
    // Not scored (short of sparks...): no ring running up to 100% as if it had checked; straight to the job + popup.
    if (run && run.node.isConnected && !unscored) await run.reveal([], res.duplicate ? "Already saved" : "Your fit is ready");
    state.tab = "match";
    // Saved but not scored: never write the reason into the card. Short of sparks = the one "Add sparks?"
    // question; anything else = a popup (ours: the calm message).
    state.scoreNote = !score && !res.duplicate && !res.scored ? "Saved for later. Score it when you're ready to apply." : null;
    if (state.searchTracker.active) runSearchHighlight(false);
    render();
    toast(res.duplicate ? "Already in ApplyAlter. Opened it." : res.scored ? "Saved and scored" : "Saved for later");
    if (unscored && res.note) {
      const why = res.note.replace(/^Saved\.\s*/, "");
      if (res.no_sparks || /\bsparks?\b.*\byou have\b/i.test(why)) needSparks(why);
      else if (/^Scoring failed/i.test(why)) showErrorModal(MSG.busy, "Saved, but couldn't check your fit", true, "error");
      else showErrorModal(why, "Saved, but not checked yet", false, "warning");
    }
  }, errorSpot, form ? null : score ? ["Saving job details", "Reading requirements", "Scoring against your resume"] : ["Saving job details"]);
  if (run && !ok && run.node.isConnected) run.fail();
}

async function tailorManualJob(btn, errorSpot) {
  const payload = readManualJobForm(errorSpot);
  if (!payload) return;
  const form = btn.closest("form");
  let showBelow = () => {};
  const run = startTailorRun(null, ["Saving the job", "Reading the job post", "Rewriting your resume", "Checking the new score"], {
    master: state.resumeStruct || null,
    failTitle: "Couldn't tailor right now",
    failSub: "Your job details are still here.",
    onBack: () => {
      if (state.tailorRun === run) state.tailorRun = null;
      run.node.remove();
      if (form && form.isConnected) {
        form.classList.remove("hidden");
        showBelow();
      } else if (state.job) {
        state.view = "tab";
        state.tab = "match";
        renderJob();
      } else {
        detect({ quiet: true });
      }
    },
  });
  if (form) {
    form.classList.add("hidden");
    form.before(run.node);
    showBelow = hideBelow(run.node);
    errorSpot = run.errSpot;
  }
  let savedId = null;
  let startedTailor = false;
  await act(btn, "Saving…", async () => {
    const res = await api("/api/jobs/manual", {
      method: "POST",
      body: { ...payload, score: false },
    });
    upsertSavedJobCache(res.job);
    await loadJob(res.job.id);
    savedId = res.job.id;
    if (state.searchTracker.active) runSearchHighlight(false);
    if (state.job?.tailored_resume) {
      if (run.node.isConnected) await run.reveal([], "Already tailored");
      state.view = "tab";
      state.tab = "resume";
      renderJob();
      toast("Already in ApplyAlter. Opened tailored resume.");
      return;
    }
    startedTailor = true;
    run.jobId = savedId;
    state.tailorRun = run;
    state.view = "tab";
    state.tab = "resume";
    startResumeTailor(state.job, { existingRun: run });
  }, errorSpot);
  if (!startedTailor && !savedId && run.node.isConnected) run.fail();
}

/* Fit check, "Quick check": what the extension can read itself from the job text and your search settings while
   the AI scores (no AI, instant, nothing leaves the panel). The AI's match % that follows is the real score. */
function quickFitChecks(job, profile, plan) {
  const norm = (x) => ` ${String(x || "").toLowerCase().replace(/[^a-z0-9+#./]+/g, " ").trim()} `;
  const has = (text, term) => !!term && norm(text).includes(norm(term));
  const title = job.title || "";
  const text = `${title}\n${job.description || ""}`;
  const out = [];
  if (profile) {
    const t = profile.titles.find((x) => has(title, x));
    out.push(t
      ? { ok: true, text: `Title fits your search: "${t}"`, where: "Job title" }
      : { ok: false, text: "The title is a different role from the ones you search for", where: "Job title" });
    const bad = [...profile.levelBad, ...profile.excludes].find((w) => has(title, w));
    if (bad) out.push({ ok: false, text: `The title says "${bad}"`, where: "Level" });
    const found = profile.skills.filter((k) => has(text, k));
    const missing = profile.skills.filter((k) => !has(text, k));
    if (profile.skills.length) {
      out.push(found.length
        ? { ok: found.length * 2 >= profile.skills.length ? true : null, text: `Asks for ${found.slice(0, 6).join(", ")}${found.length > 6 ? ` +${found.length - 6}` : ""}`, where: `Your skills · ${found.length} of ${profile.skills.length} in the job` }
        : { ok: false, text: "None of your skills are named in the job text", where: "Your skills" });
      if (found.length && missing.length) out.push({ ok: null, text: `Not mentioned: ${missing.slice(0, 5).join(", ")}`, where: "Your skills" });
    }
    const yrs = text.match(/(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*(?:\+\s*)?(?:yrs?|years?)/i) || text.match(/(\d{1,2})\s*\+?\s*(?:yrs?|years?)/i);
    if (yrs && typeof profile.years === "number") {
      const lo = Number(yrs[1]), hi = yrs[2] ? Number(yrs[2]) : lo + 3;
      const fits = profile.years >= lo - 1 && profile.years <= hi + 1;
      out.push({ ok: fits, text: `Asks ${yrs[2] ? `${lo}-${hi}` : `${lo}+`} years, you have ${profile.years}`, where: "Experience" });
    }
  }
  if (plan) {
    const loc = `${job.location || ""} ${title}`;
    const remote = /remote|work from home|wfh/i.test(`${loc} ${job.description || ""}`);
    if (plan.city && has(loc, plan.city)) out.push({ ok: true, text: `In ${plan.city}`, where: "Location" });
    else if (remote && plan.remote) out.push({ ok: true, text: "Remote, and you're open to remote", where: "Location" });
    else if (job.location) out.push({ ok: null, text: `${job.location}${plan.city ? `, not ${plan.city}` : ""}`, where: "Location" });
  }
  const scam = [
    [/(registration|training|security|joining|processing)\s*(fee|charges?|deposit)|pay\s*(?:rs\.?|₹|inr)?\s*\d+\s*(?:to|for)\s*(?:join|apply)/i, "Asks you to pay a fee"],
    [/whats\s?app\s*(only|me|your cv|resume)/i, "WhatsApp-only contact"],
    [/[\w.+-]+@(gmail|yahoo|outlook|hotmail|rediffmail)\.com/i, "HR email is a personal Gmail/Yahoo address"],
    [/earn\s*(?:rs\.?|₹|inr)?\s*\d[\d,]*\s*(?:per|\/)\s*(day|week)|daily payout/i, "Promises daily earnings"],
  ].filter(([rx]) => rx.test(text)).map(([, why]) => why);
  out.push(scam.length
    ? { ok: false, text: scam.join(" · "), where: "Scam signs" }
    : { ok: true, text: "No scam signs in the text", where: "Scam signs" });
  return out;
}

/* "Check my fit" on a job already saved: the same live screen as Save & check, with the Quick check lines while
   the AI scores. `host` (the card with the button) makes way for it and comes back on Back after a failure. */
/* While a live run screen is up, everything under it on the page (Your steps, Tailor, Apply...) hides: one thing at
   a time (user, 2026-12-22: the steps list under a running fit check was a bad layout). Gives back a restore. */
function hideBelow(node) {
  const hidden = [];
  for (let cur = node; cur && cur.id !== "main" && cur.parentElement; cur = cur.parentElement) {
    for (let sib = cur.nextElementSibling; sib; sib = sib.nextElementSibling) {
      if (!sib.classList.contains("hidden")) {
        sib.classList.add("hidden");
        hidden.push(sib);
      }
    }
  }
  return () => hidden.forEach((el) => el.classList.remove("hidden"));
}

async function scoreSavedJob(btn, host, j) {
  let showBelow = () => {};
  const run = startTailorRun(null, ["Reading requirements", "Scoring against your resume", "Your fit is ready"], {
    sub: "About 15 seconds. You get your match %, missing skills and a scam check.",
    failTitle: "Couldn't check your fit",
    failSub: "Your job is still saved. Try again in a moment.",
    onBack: () => { run.node.remove(); host.classList.remove("hidden"); showBelow(); },
  });
  host.classList.add("hidden");
  host.before(run.node);
  showBelow = hideBelow(run.node);
  loadMatchProfile().then((profile) => {
    quickFitChecks(j, profile, state.searchPlan).forEach((it, i) => run.timers.push(setTimeout(() => run.check(it), 350 * (i + 1))));
  }, () => {});
  let ok = false;
  await act(btn, "Checking your fit…", async () => {
    const scored = await api(`/api/jobs/${j.id}/score`, { method: "POST" });
    ok = true;
    if (run.node.isConnected) await run.reveal([], "Your fit is ready");
    upsertSavedJobCache(scored);
    if (!isOpenJob(j.id)) return;
    // the score route leaves out the main resume: keep it, or the Changes tab shows every line as new
    state.job = { ...scored, master_resume: scored.master_resume ?? state.job.master_resume };
    state.scoreNote = null;
    renderJob();
  }, run.errSpot);
  if (!ok && run.node.isConnected) run.fail();
}

function upsertSavedJobCache(job) {
  if (!job || !job.id) return;
  state.jobCounts = null; // a job saved or moved: the numbers are read again
  const idx = state.savedJobs.findIndex((x) => x.id === job.id);
  const prev = idx >= 0 ? state.savedJobs[idx] : {};
  const compact = {
    ...prev,
    ...job,
    id: job.id,
    url: job.url ?? prev.url ?? "",
    title: job.title ?? prev.title ?? "",
    company: job.company ?? prev.company ?? "",
    status: job.status ?? prev.status ?? "shortlisted",
  };
  if (idx >= 0) state.savedJobs[idx] = compact;
  else state.savedJobs.unshift(compact);
}

async function skipUnsavedJob(btn, errorSpot) {
  const v = (id) => ($(id).value || "").trim();
  const title = v("f-title");
  const company = v("f-company");
  const url = v("f-url");
  if (title.length < 2 || company.length < 1) {
    for (const id of ["f-title", "f-company"]) if (!v(id)) $(id)?.classList.add("invalid");
    errorSpot.replaceChildren();
    showErrorModal("We couldn't read this job's title or company. Type them in the boxes above, then press Not for me again.", "Title or company missing", false, "warning");
    return;
  }
  const rawDesc = v("f-description");
  const desc =
    rawDesc.length >= MIN_DESC
      ? rawDesc
      : `${title} at ${company}. Skipped directly from browser search results via the ApplyAlter extension.`;
  await act(btn, "Skipping…", async () => {
    const res = await api("/api/jobs/manual", {
      method: "POST",
      body: { url, title, company, location: v("f-location"), description: desc, posted: "", score: false },
    });
    const updated = await api(`/api/jobs/${res.job.id}`, { method: "PATCH", body: { status: "skipped" } });
    const merged = { ...res.job, ...updated, status: "skipped" };
    upsertSavedJobCache(merged);
    await loadJob(res.job.id);
    if (state.searchTracker.active) runSearchHighlight(false);
    render();
    toast("Skipped. It's dimmed on your searches from now on.", () =>
      api(`/api/jobs/${res.job.id}`, { method: "PATCH", body: { status: "shortlisted" } })
        .then((u) => {
          upsertSavedJobCache({ ...merged, ...u });
          if (state.job && state.job.id === res.job.id) state.job = { ...state.job, ...u };
          if (state.searchTracker.active) runSearchHighlight(false);
          render();
          toast("Moved back to Saved");
        })
        .catch((e) => showErrorModal(userMessage(e))),
    );
  }, errorSpot, ["Saving skip status"]);
}

function openExtSheet(title, buildFn) {
  const ov = $("sheet-overlay");
  if (!ov) return;
  $("sheet-title").textContent = title;
  const body = $("sheet-body");
  body.replaceChildren();
  buildFn(body);
  ov.classList.remove("hidden");
}

function closeExtSheet() {
  $("sheet-overlay")?.classList.add("hidden");
}

/* ---- saved: Job Hub + Dedicated Sub-Screens (Zero Nested Accordions) */
function renderJob() {
  noteScreen();
  const j = state.job;
  // Fit is no longer its own tab (user, 2026-12-19: Overview and Fit answered the same question). Anything that
  // still asks for it opens the full report inside Overview's fit card.
  if (state.tab === "fit") {
    state.tab = "match";
    state.fitOpen = j.id;
  }
  const score = typeof j.score === "number" ? Math.round(j.score) : null;
  const t = j.trust;
  const trustBadge =
    t && t.level === "scam" ? h("span", { class: "pill pill-bad", text: "⚠ Scam risk" }) :
    t && t.level === "ghost" ? h("span", { class: "pill pill-warn", text: "⚠ Possible ghost" }) :
    t && t.level === "caution" ? h("button", { class: "pill pill-warn", type: "button", onclick: () => { state.tab = "fit"; renderJob(); } }, "⚠ Check before applying") :
    t && t.level === "verified" ? h("span", { class: "pill pill-good", text: "✓ Verified employer" }) : null;
  const liveBadge = j.live_state === "closed" ? h("span", { class: "pill pill-bad", text: "Closed" }) : null;
  const applied = !!j.applied_at || ["applied", "interview", "offer"].includes(j.status);
  const onForm = !!(state.applyContext && state.applyContext.jobId === j.id) || !!(state.applySession && state.applySession.jobId === j.id);
  const sc = state.apply?.scan;
  const showApplyTab = !!(applied || onForm || (sc && sc.found));
  const interviewing = ["interview", "offer"].includes(j.status) || !!j.interview_prep;
  const view = state.tab || "match";
  const openTab = (tab) => () => {
    state.tab = tab;
    if (tab === "resume" && state.tailor) state.tailor.view = "resume";
    scrollMainTop();
    renderJob();
  };
  const jobSubNav = () =>
    h(
      "div",
      { class: "job-subnav", role: "tablist", "aria-label": "Job workspace" },
      ...[
        ["match", "Overview"],
        ["resume", "Resume"],
        showApplyTab ? ["apply", "Apply"] : null,
        ["outreach", "People"],
        interviewing ? ["interview", "Prep"] : null,
      ]
        .filter(Boolean)
        .map(([k, label]) =>
          h(
            "button",
            {
              type: "button",
              role: "tab",
              class: `job-subbtn${view === k ? " on" : ""}`,
              "aria-selected": view === k ? "true" : "false",
              onclick: openTab(k),
            },
            label,
          ),
        ),
    );

  if (view !== "match") {
    // A tool page: 1-tap workspace tabs + ← back and its name on top, the page, then one button to the next step at the bottom.
    const tsView = view === "resume" && state.job?.tailored_resume && state.tailor ? state.tailor.view : "resume";
    const inResumePart = view === "resume" && ["sheet", "projects"].includes(tsView);
    const titles = {
      fit: "Fit report",
      resume: { sheet: "Edit resume", projects: "Projects" }[inResumePart ? tsView : ""] || "Tailored resume",
      apply: applied ? "Application" : "Apply",
      outreach: "People",
      interview: "Interview prep",
    };
    const body =
      view === "fit" ? matchTab() :
      view === "resume" ? resumeTab() :
      view === "apply" ? applyTab() :
      view === "outreach" ? outreachTab() :
      interviewTab();
    const bodyNodes = Array.isArray(body) ? body : [body];
    const goBack = () => {
      if (inResumePart) state.tailor.view = "resume";
      else state.tab = "match";
      renderJob();
    };
    const topNav = h(
      "div",
      { class: "page-bar" },
      h("button", { class: "icon-btn", type: "button", title: inResumePart ? "Back to the resume" : "Back to the job", "aria-label": inResumePart ? "Back to the resume" : "Back to the job", onclick: goBack }, icon("arrow-left")),
      h("p", { class: "page-title", text: titles[view] }),
    );

    // The next step after this page (none inside a part of the resume tools).
    const open = openTab;
    const steps = [
      { key: "fit", ic: "target", label: "Check my fit" },
      { key: "resume", ic: "wand-sparkles", label: j.tailored_resume ? "Tailored resume" : "Tailor my resume" },
      showApplyTab ? { key: "apply", ic: "mouse-pointer-click", label: applied ? "Application" : "Apply with autofill" } : !applied && safeUrl(j.url) ? { key: "apply-site", ic: "mouse-pointer-click", label: "Apply on the job site", href: j.url } : null,
      { key: "outreach", ic: "users", label: "Message the hiring team" },
      interviewing ? { key: "interview", ic: "mic", label: "Prepare for the interview" } : null,
    ].filter(Boolean);
    const at = steps.findIndex((x) => x.key === view);
    // No "next step" on the resume page at all: it has its own actions (Tailor, or Edit / Download).
    const untailored = view === "resume";
    const next = !inResumePart && !untailored && at >= 0 ? steps[at + 1] : null;
    const nextBar = next
      ? h(
          next.href ? "a" : "button",
          next.href
            ? { class: "next-step", href: safeUrl(next.href), target: "_blank", rel: "noopener noreferrer" }
            : { class: "next-step", type: "button", onclick: open(next.key) },
          h("span", { class: "info-ic" }, icon(next.ic)),
          h("span", { class: "nav-row-txt" }, h("span", { text: "Next step" }), h("strong", { text: next.label })),
          icon(next.href ? "arrow-up-right" : "arrow-right"),
        )
      : !inResumePart && !untailored && view !== "outreach" // Reach: the tabs above already lead back, no "All steps done"
        ? h("button", { class: "next-step plain", type: "button", onclick: goBack }, h("span", { class: "info-ic" }, icon("check")), h("span", { class: "nav-row-txt" }, h("span", { text: "All steps done" }), h("strong", { text: "Back to the job" })), icon("arrow-left"))
        : null;
    // While tailoring runs the page is only the progress screen: no banners, no next step.
    const running = view === "resume" && state.tailorRun && state.tailorRun.jobId === j.id;
    mount(...(running ? [topNav, ...bodyNodes] : [changedBanner(), submitBanner(), inResumePart ? null : jobSubNav(), view === "outreach" ? null : topNav, ...bodyNodes, nextBar]).filter(Boolean));
    return;
  }

  // HUB: the job (what, where, status), how well it fits, then the steps with the next one as the only primary button.
  const hasForm = !!(onForm || (sc && sc.found));
  const problems = (j.trust?.reasons || []).filter((r) => r.kind !== "ok" && r.kind !== "info");
  // "Added by you" tells the user nothing they don't know, so only a real source (a portal) is shown.
  const heroErr = h("div");
  const fitOpen = state.fitOpen === j.id;
  const toFit = () => { state.fitOpen = fitOpen ? null : j.id; renderJob(); };
  const open = openTab;

  // Stage and the ⋯ menu are in the header (headerJobTools); Overview starts with the flags, then the fit.
  const jdWords = j.description ? j.description.trim().split(/\s+/).filter(Boolean).length : 0;
  const jdDrawer = j.description && state.descOpen
    ? h(
        "div",
        { class: "jd-inline-drawer" },
        h("div", { class: "row between" }, h("span", { class: "meta-ok" }, icon("circle-check"), `Job description · ${jdWords} words`), h("button", { class: "link small", type: "button", onclick: () => { state.descOpen = false; renderJob(); } }, "Hide")),
        h("p", { class: "jd-text", text: j.description }),
      )
    : null;

  // Salary shows here only until the fit card has its own Salary row (once scored). The source is in ⋯ ("Open on …").
  const flags = [
    j.salary && score === null ? h("span", { class: "fact" }, icon("banknote"), j.salary) : null,
    t && t.level === "scam" ? h("span", { class: "pill pill-bad" }, icon("shield-alert"), "Scam risk") : null,
    t && t.level === "ghost" ? h("span", { class: "pill pill-warn" }, icon("triangle-alert"), "Possible ghost job") : null,
    t && t.level === "caution" ? h("button", { class: "pill pill-warn", type: "button", onclick: toFit }, icon("triangle-alert"), "Check before applying") : null,
    t && t.level === "verified" ? h("span", { class: "pill pill-good" }, icon("shield-check"), "Verified employer") : null,
    liveBadge,
    problems.length && !(t && ["scam", "ghost", "caution"].includes(t.level)) ? h("button", { class: "pill pill-warn", type: "button", onclick: toFit }, icon("triangle-alert"), `${problems.length} warning${problems.length > 1 ? "s" : ""}`) : null,
  ].filter(Boolean);

  // Nothing to flag: no row at all (an empty card here was noise).
  const head = flags.length ? h("div", { class: "job-flags" }, ...flags) : null;

  // ---- fit
  const errScore = h("div");
  const fitCard = h("section", { class: "card fit-card" });
  const tm = j.tailored_resume && j.tailored_match ? j.tailored_match : null;
  const onTailoredMatch = !!tm && state.matchView !== "master";
  const shownMatch = onTailoredMatch
    ? { score: typeof tm.score === "number" ? Math.round(tm.score) : score, matching: tm.matching || [], missing: tm.missing || [], reason: tm.reason || j.reason || "" }
    : { score, matching: j.matching || [], missing: j.missing || [], reason: j.reason || "" };
  const noResume = !!(state.me && state.me.setup && !state.me.setup.resume);

  if (shownMatch.score === null) {
    fitCard.className = "card fit-studio";
    const scoreBtn = h(
      "button",
      { class: "pri-btn full nq-go fs-go", type: "button" },
      icon("sparkles"),
      h("span", { text: "Check my fit" }),
      costPill("score"),
    );
    scoreBtn.addEventListener("click", () => scoreSavedJob(scoreBtn, fitCard, j));
    const tailorBtn = !noResume && !j.tailored_resume
      ? h(
          "button",
          { class: "sec-btn full nq-tailor", type: "button" },
          icon("file-text"),
          h("span", { text: "Tailor resume directly" }),
          h("small", { text: cost("resume").replace(/^\s*·\s*/, "") }),
        )
      : null;
    if (tailorBtn) {
      tailorBtn.addEventListener("click", () => {
        state.view = "tab";
        state.tab = "resume";
        startResumeTailor(j);
      });
    }
    fitCard.append(
      h(
        "div",
        { class: "fs-badge-row" },
        h("span", { class: "fs-kicker" }, h("span", { class: "fs-dot", "aria-hidden": "true" }), "AI Fit Check"),
        h("span", { class: "fs-time", text: "~10 sec" }),
      ),
      h(
        "div",
        { class: "fs-top" },
        h(
          "div",
          { class: "fs-ring", "aria-hidden": "true" },
          h("span", { class: "fs-ring-in" }, h("span", { class: "fs-ring-q", text: "?%" })),
        ),
        h(
          "div",
          { class: "min0 grow" },
          h("p", { class: "fs-title", text: "How well do you fit?" }),
          h("p", { class: "fs-sub", text: state.scoreNote || "Score your resume against this role before you spend time applying." }),
        ),
      ),
      h(
        "div",
        { class: "fs-grid" },
        h("div", { class: "fs-tile" }, icon("circle-check"), h("strong", { text: "Match %" }), h("span", { text: "Role score" })),
        h("div", { class: "fs-tile" }, icon("list-checks"), h("strong", { text: "Skill gaps" }), h("span", { text: "Missing words" })),
        h("div", { class: "fs-tile" }, icon("shield-check"), h("strong", { text: "Safety" }), h("span", { text: "Scam check" })),
      ),
      h(
        "div",
        { class: "fs-acts" },
        noResume ? link(`${state.baseUrl}/score`, "Add your resume first ↗", "btn pri-btn full") : scoreBtn,
        tailorBtn,
      ),
      errScore,
    );
  } else {
    // Same as the platform's dark match card: resume switch + report pill, big number, Skills / Location / Salary
    // rows, the reason, then "You have" and "Missing" chips.
    const s0 = shownMatch.score;
    const clampedScore = Math.max(0, Math.min(100, s0));
    const ringLabel = fitLabel(s0);
    const totalSkills = shownMatch.matching.length + shownMatch.missing.length;
    fitCard.className = "fit-deep";
    const factRow = (label, value) => h("div", { class: "fd-row" }, h("span", { text: label }), h("strong", { text: value }));
    const chipGroup = (label, list, kind) =>
      list.length
        ? h("div", null, h("p", { class: "fd-lbl", text: label }), h("div", { class: "fd-chips" }, ...list.map((x) => h("span", { class: `fd-chip ${kind}`, text: `${kind === "have" ? "✓" : "✕"} ${x}` }))))
        : null;
    fitCard.append(
      h(
        "div",
        { class: "fd-top" },
        tm
          ? h(
              "div",
              { class: "fd-seg", role: "group", "aria-label": "Match for" },
              ...[["tailored", "Tailored resume", onTailoredMatch], ["master", "Main", !onTailoredMatch]].map(([v, label, on]) =>
                h("button", { type: "button", class: on ? "on" : "", "aria-pressed": on ? "true" : "false", onclick: () => { state.matchView = v; renderJob(); } }, label),
              ),
            )
          : h("span", { text: "Match" }),
        h("button", { type: "button", class: "fd-pill", "aria-expanded": fitOpen ? "true" : "false", onclick: toFit }, fitOpen ? "Hide report" : !onTailoredMatch && score !== null ? `Why ${score}? · Full report` : "Full report", icon(fitOpen ? "chevron-up" : "chevron-down")),
      ),
      h(
        "div",
        { class: "fd-score-row" },
        h(
          "div",
          { class: "fd-ring", style: `--p:${clampedScore}%`, role: "img", "aria-label": `${s0}% fit score` },
          h("span", { class: "fd-ring-num" }, String(s0), h("small", { text: "%" })),
        ),
        h(
          "div",
          { class: "fd-score-meta" },
          h("strong", { class: "fd-verdict", text: ringLabel }),
          // no score for the tailored version yet (free reuse, failed re-score): the number is the main resume's,
          // said so, with the way to a real one on the Resume tab
          onTailoredMatch && typeof tm.score !== "number"
            ? h("button", { type: "button", class: "fd-was link", onclick: openTab("resume") }, "Main resume's score · check the new one")
            : onTailoredMatch && score !== null && score !== s0
              ? h("span", { class: "fd-was" }, "was ", h("b", { text: `${score}%` }), " with main resume", tm.stale ? " · from before your edits" : "")
              : h("span", { class: "fd-was", text: totalSkills ? `${shownMatch.matching.length} of ${totalSkills} key skills matched` : "Fit breakdown" }),
        ),
      ),
      h(
        "div",
        { class: "fd-rows" },
        factRow("Skills", totalSkills ? `${shownMatch.matching.length} of ${totalSkills} matched` : "Not listed"),
        factRow("Location", j.location || "Flexible"),
        j.salary ? factRow("Salary", j.salary) : null,
      ),
      shownMatch.reason ? h("p", { class: "fd-reason", text: shownMatch.reason }) : null,
      shownMatch.matching.length || shownMatch.missing.length
        ? h("div", { class: "fd-skills" }, chipGroup("You have", shownMatch.matching, "have"), chipGroup("Missing", shownMatch.missing, "miss"))
        : null,
    );
  }

  // ---- steps: Tailor → Apply → Reach out (→ Prep once there's an interview). One "next", the rest are rows.
  const reached = !!(j.hr_email || j.cover_letter);
  const steps = [
    { key: "resume", ic: "wand-sparkles", title: "Tailor your resume", done: !!j.tailored_resume, sub: j.tailored_resume ? "Ready for this job" : "Rewritten for this job's keywords", onclick: open("resume") },
    {
      key: "apply", ic: "mouse-pointer-click", title: applied ? "Applied" : "Apply", done: applied,
      sub: applied ? (j.applied_at ? `Applied ${daysAgo(j.applied_at)}` : "Marked as applied") : hasForm ? "Fill the form with autofill, you press Submit" : j.url ? "Opens the job post to apply" : "Open the application form",
      onclick: applied || hasForm ? open("apply") : null,
      href: !applied && !hasForm && j.url ? j.url : null,
    },
    { key: "outreach", ic: "users", title: "Message the hiring team", done: reached, sub: reached ? "Message ready to send" : "Find the recruiter, send a short note", onclick: open("outreach") },
    interviewing ? { key: "interview", ic: "mic", title: "Prepare for the interview", done: !!j.interview_prep, sub: j.interview_prep ? "Prep pack ready" : "Likely questions and your answers", onclick: open("interview") } : null,
  ].filter(Boolean);
  const nextKey = shownMatch.score === null ? null : (steps.find((x) => !x.done) || {}).key;
  const doneCount = steps.filter((x) => x.done).length;
  const donePct = steps.length ? Math.round((doneCount / steps.length) * 100) : 0;
  const doneLabel = (x) => (x.key === "apply" ? "Applied" : "Ready");
  const stepsCard = h(
    "section",
    { class: "steps", "aria-label": "Steps for this job" },
    h(
      "div",
      { class: "steps-head" },
      h("p", { class: "group-label", text: "Your steps" }),
      h(
        "div",
        { class: "steps-meta" },
        h("span", { class: "steps-bar", "aria-hidden": "true" }, h("span", { style: `width:${donePct}%` })),
        h("span", { class: "steps-count", text: `${doneCount} of ${steps.length} ready` }),
      ),
    ),
    h(
      "div",
      { class: "steps-list" },
      ...steps.map((x, i) => {
        const isNext = x.key === nextKey;
        const props = x.href
          ? { class: `step${isNext ? " next" : ""}${x.done ? " done" : ""}`, href: safeUrl(x.href), target: "_blank", rel: "noopener noreferrer" }
          : { class: `step${isNext ? " next" : ""}${x.done ? " done" : ""}`, type: "button", onclick: x.onclick };
        return h(
          x.href ? "a" : "button",
          props,
          h("span", { class: "step-n", "aria-hidden": "true" }, x.done ? icon("check") : String(i + 1)),
          h("span", { class: "step-txt" }, h("strong", { text: x.title }), h("span", { text: x.sub })),
          isNext
            ? h("span", { class: "step-go" }, x.href ? "Open" : "Start", icon(x.href ? "arrow-up-right" : "arrow-right"))
            : x.done
              ? h("span", { class: "step-right" }, h("span", { class: "step-done-pill", text: doneLabel(x) }), icon("chevron-right"))
              : x.href
                ? h("span", { class: "step-right" }, h("span", { class: "step-open-pill", text: "Open" }), icon("arrow-up-right"))
                : icon("chevron-right"),
        );
      }),
    ),
  );

  // No "Role snapshot" card (user, 2026-12-19: it repeated the fit card and the header). The job description
  // opens from the header's ⋯ menu ("Read job description") and shows here.
  const snapCard = state.descOpen && jdDrawer ? h("section", { class: "card snap-card", "aria-label": "Job description" }, jdDrawer) : null;

  const ovFoot = h(
    "p",
    { class: "ov-foot" },
    icon("shield-check"),
    "Private · Uses only facts on your resume · You press Submit",
  );

  const fromBar = state.jobFrom
    ? h(
        "div",
        { class: "back-bar" },
        h("button", { class: "back-btn", type: "button", onclick: () => { const v = state.jobFrom; state.jobFrom = null; if (v === "tab") { state.job = null; render(); } else setView(v); } }, icon("arrow-left"), { daily: "Daily jobs", today: "Follow-ups", new: "New for you", jobs: "Tracker", resume: "Resume", tab: "This tab" }[state.jobFrom] || "Back"),
      )
    : null;

  // The full report opens right under the fit card (no Fit tab); follow-up shows here once the user has applied.
  const report = fitOpen && score !== null ? h("section", { class: "fit-report" }, matchTab({ inline: true })) : null;
  let followCard = null;
  if (j.applied_at && !["interview", "offer", "rejected"].includes(j.status)) {
    const box = h("div", { class: "stack" });
    followCard = h("section", { class: "card stack", id: "acc-followup" }, h("div", { class: "card-head" }, h("span", { class: "card-head-ic" }, icon("calendar-clock")), h("p", { class: "card-title", text: "Follow-up" })), box);
    renderFollowup(box);
  }
  // jobSubNav on Overview too: without it the tabs vanished as soon as Overview was picked.
  mount(...[fromBar, changedBanner(), submitBanner(), jobSubNav(), head, heroErr, fitCard, report, followCard, stepsCard, snapCard, ovFoot].filter(Boolean));
}

/* A ⋯ button that opens a small menu. Items: {icon, label, onclick | href}, or "-" for a divider. */
function menuButton(label, items) {
  const wrap = h("div", { class: "menu-wrap" });
  const btn = h("button", { class: "icon-btn", type: "button", title: label, "aria-label": label, "aria-haspopup": "menu", "aria-expanded": "false" }, icon("ellipsis"));
  const list = h("div", { class: "menu hidden", role: "menu" });
  const close = () => {
    list.classList.add("hidden");
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", outside, true);
    document.removeEventListener("keydown", onKey, true);
  };
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); btn.focus(); } };
  for (const it of items.filter(Boolean)) {
    if (it === "-") { list.append(h("div", { class: "menu-sep", role: "separator" })); continue; }
    const node = it.href
      ? h("a", { class: "menu-item", role: "menuitem", href: safeUrl(it.href), target: "_blank", rel: "noopener noreferrer", onclick: close }, icon(it.icon), it.label)
      : h("button", { class: "menu-item", role: "menuitem", type: "button", onclick: () => { close(); it.onclick(); } }, icon(it.icon), it.label);
    list.append(node);
  }
  btn.addEventListener("click", () => {
    const opening = list.classList.contains("hidden");
    if (!opening) return close();
    list.classList.remove("hidden");
    btn.setAttribute("aria-expanded", "true");
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", onKey, true);
    list.querySelector(".menu-item")?.focus();
  });
  wrap.append(btn, list);
  return wrap;
}

const STATUS_ICONS = { new: "circle", shortlisted: "bookmark-check", applied: "send", interview: "mic", offer: "star", rejected: "circle-x", skipped: "thumbs-down" };

/* The job's stage as a control: an icon, "Stage", the value and a chevron. A job found but not picked yet ("new")
   gets its own "Not saved" choice instead of showing as Saved. */
function statusPicker() {
  const j = state.job;
  const options = j.status === "new" || !STATUS_LABELS[j.status] ? [["new", "Not saved"], ...Object.entries(STATUS_LABELS)] : Object.entries(STATUS_LABELS);
  // A styled menu, not a native <select>: the browser's own option list ignores the panel's look.
  const cur = h("span", { class: "stage-val", text: (options.find(([k]) => k === j.status) || options[0])[1] });
  const btn = h("button", { class: `stage s-${j.status || "new"}`, type: "button", title: "Change the stage of this job", "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": "Stage of this job" },
    icon(STATUS_ICONS[j.status] || "circle"), h("span", { class: "stage-lbl", text: "Stage" }), cur, icon("chevron-down"));
  const list = h("div", { class: "menu stage-menu hidden", role: "menu" });
  const wrap = h("div", { class: "menu-wrap stage-wrap" }, btn, list);
  const sel = { value: j.status, disabled: false }; // keeps the change handler below unchanged
  const close = () => {
    list.classList.add("hidden");
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", outside, true);
    document.removeEventListener("keydown", onKey, true);
  };
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); btn.focus(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...list.querySelectorAll(".menu-item")];
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };
  for (const [key, label] of options) {
    const on = key === j.status;
    list.append(h("button", { class: `menu-item${on ? " on" : ""}`, role: "menuitemradio", "aria-checked": on ? "true" : "false", type: "button",
      onclick: () => { close(); if (key !== j.status && !sel.disabled) { sel.value = key; onPick(); } } },
      icon(STATUS_ICONS[key] || "circle"), h("span", { class: "grow", text: label }), on ? icon("check") : null));
  }
  btn.addEventListener("click", () => {
    if (sel.disabled) return;
    if (!list.classList.contains("hidden")) return close();
    list.classList.remove("hidden");
    btn.setAttribute("aria-expanded", "true");
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", onKey, true);
    (list.querySelector(".menu-item.on") || list.querySelector(".menu-item"))?.focus();
  });
  function onPick() {
    const key = sel.value;
    const label = STATUS_LABELS[key];
    const before = j.status;
    sel.disabled = true;
    btn.disabled = true;
    const change = (to) =>
      api(`/api/jobs/${j.id}`, { method: "PATCH", body: { status: to } }).then((updated) => {
        if (state.job && state.job.id === j.id) state.job = { ...state.job, ...updated };
        upsertSavedJobCache({ ...j, ...updated });
        state.followup = undefined;
        if (state.searchTracker.active) runSearchHighlight(false);
        if (state.job && state.job.id === j.id) renderJob();
      });
    change(key)
      .then(() => {
        const undo = before && before !== key
          ? () => change(before).then(() => toast(`Back to ${STATUS_LABELS[before] || before}`)).catch((e) => showErrorModal(userMessage(e)))
          : null;
        toast(key === "applied" ? "Marked as applied. ApplyAlter will remind you to follow up." : `Moved to ${label}`, undo);
      })
      .catch((e) => {
        sel.disabled = false;
        btn.disabled = false;
        sel.value = j.status;
        showErrorModal(userMessage(e));
      });
  }
  return wrap;
}

/* ---- Fit Report, Trust & Follow-up Sub-Screen */
/* ---- Fit report: the platform's match report. Every requirement of the job next to the line in the resume that
   proves it (backend agent/requirements.py). Reading a saved report is free; building one costs the score rate.
   Answers go to the Skill Bank, so each is asked once for every job. */
const REQ_SHIFT = { same: "Your resume targets this same role", adjacent: "Your resume is for a close role", different: "Your resume is written for another field" };
const reqMatched = (r) => r.state === "found" || r.state === "confirmed";

function loadRequirements(jobId) {
  const rq = (state.reqs = { jobId, view: null, loaded: false, err: null, filter: "all", answering: null });
  api(`/api/jobs/${jobId}/requirements`)
    .then((v) => { if (v && v.ready) rq.view = v; })
    .catch((e) => { showErrorModal(userMessage(e), "Couldn't load the report", false, "warning"); })
    .finally(() => {
      rq.loaded = true;
      if (state.reqs === rq && state.job?.id === jobId && state.fitOpen === jobId && state.tab === "match") renderJob();
    });
  return rq;
}

function matchTab({ inline = false } = {}) {
  const j = state.job;
  const wrap = h("div", { class: "stack fr" });
  const err = h("div");

  if (typeof j.score !== "number") {
    const b = h("button", { class: "pri-btn full", type: "button" }, icon("sparkles"), `Check my fit${cost("score")}`);
    b.addEventListener("click", () => scoreSavedJob(b, wrap, j));
    const tb = !j.tailored_resume
      ? h("button", { class: "sec-btn full", type: "button", style: "margin-top:8px" }, icon("file-text"), `Tailor my resume${cost("resume")}`)
      : null;
    if (tb) {
      tb.addEventListener("click", () => {
        state.view = "tab";
        state.tab = "resume";
        startResumeTailor(j);
      });
    }
    wrap.append(emptyState("target", "How well do you fit?", state.scoreNote || "This job hasn't been scored yet.", b, ...(tb ? [tb] : [])), err);
    return wrap;
  }

  // The report is checked against the main resume (plus Skill Bank answers), as on the platform, so the score here
  // is the main resume's too.
  const shown = Math.round(j.score);
  const verdict = VERDICT_WORDS[j.verdict] || fitLabel(shown);
  const band = scoreBand(shown);
  const tone = band === "strong" ? "good" : band === "good" ? "ok" : "low";

  const rq = state.reqs && state.reqs.jobId === j.id ? state.reqs : loadRequirements(j.id);
  const view = rq.view;

  const clampedFit = Math.max(0, Math.min(100, shown));
  if (!inline) wrap.append(
    h(
      "div",
      { class: "fr-hero" },
      h(
        "div",
        { class: "fd-ring fr-ring", style: `--p:${clampedFit}%`, role: "img", "aria-label": `${shown}% fit score` },
        h("span", { class: "fd-ring-num" }, String(shown), h("small", { text: "%" })),
      ),
      h("div", { class: "min0" }, h("p", { class: `fr-verdict ${tone}`, text: verdict }), h("p", { class: "muted small", text: view ? "with your main resume" : "quick score from your resume" })),
    ),
  );

  const toFix = () => {
    state.tab = "resume";
    if (j.tailored_resume) {
      const t = state.tailor || (state.tailor = freshTailor());
      t.view = "resume";
      t.rtab = "fix";
    }
    scrollMainTop();
    renderJob();
  };

  const build = (refresh, btn) =>
    act(btn, refresh ? "Checking again…" : "Building your report…", async () => {
      rq.view = await api(`/api/jobs/${j.id}/requirements`, { method: "POST", body: { refresh } });
      renderJob();
    }, err, ["Splitting the job into requirements", "Finding the line that proves each one", "Adding your Skill Bank answers"]);

  if (!rq.loaded) {
    wrap.append(h("div", { class: "fr-card fr-skel", "aria-busy": "true" }, h("p", { class: "muted small", text: "Loading the report…" }), h("i"), h("i"), h("i", { class: "short" })));
  } else if (!view) {
    const btn = h("button", { class: "fr-cta", type: "button" }, `Build my match report${cost("score")}`);
    btn.addEventListener("click", () => build(false, btn));
    wrap.append(
      h(
        "section",
        { class: "fr-card fr-empty" },
        h("p", { class: "fr-empty-h", text: "Check every requirement" }),
        h("p", { class: "fr-empty-d", text: "The score is a quick read. The full report checks each thing the job asks for against the exact line in your resume." }),
        h(
          "ol",
          { class: "fr-how" },
          h("li", null, h("b", { text: "1" }), "We split the job into its requirements"),
          h("li", null, h("b", { text: "2" }), "For each one we quote the line that proves it"),
          h("li", null, h("b", { text: "3" }), "Anything not shown, you answer once and it's saved for every job"),
        ),
        btn,
        err,
      ),
    );
  } else {
    const reqs = view.requirements || [];
    const skills = reqs.filter((r) => r.kind === "skill");
    const skillsHave = skills.filter(reqMatched).length;
    const mustGaps = reqs.filter((r) => r.weight === "must" && !reqMatched(r)).length;
    const nMatched = reqs.filter(reqMatched).length;
    const now = view.match?.now ?? null;
    const max = view.match?.max ?? null;

    if (view.stale) {
      const re = h("button", { class: "sec-btn sm", type: "button" }, icon("refresh-cw"), "Re-check");
      re.addEventListener("click", () => build(true, re));
      wrap.append(h("div", { class: "notice" }, h("span", { class: "min0 grow", text: "The job or your resume changed since this report." }), re));
    }

    const kpi = (label, value, sub) => h("div", { class: "fr-kpi" }, h("span", { class: "fr-kpi-l", text: label }), h("div", { class: "min0" }, h("p", { class: "fr-kpi-v", text: value }), h("p", { class: "fr-kpi-s", text: sub })));
    wrap.append(
      h(
        "div",
        { class: "fr-kpis" },
        kpi("Skills", skills.length ? `${skillsHave} of ${skills.length} matched` : "No skills listed", mustGaps ? `${mustGaps} must-have${mustGaps > 1 ? "s" : ""} to look at` : "Every must-have is covered"),
        kpi("Experience", view.required_years ? `Job asks ${view.required_years}` : "Years not stated", REQ_SHIFT[view.role_shift] || ""),
        kpi("Requirements", now !== null ? `${now}% met` : "–", max !== null && now !== null && max > now ? `Up to ${max}% once you answer the open ones` : "Resume + your Skill Bank answers"),
      ),
    );

    const filter = rq.filter;
    wrap.append(
      h(
        "div",
        { class: "fr-seg", role: "tablist", "aria-label": "Filter requirements" },
        ...[["all", "All", reqs.length], ["matched", "Matched", nMatched], ["gaps", "Needs attention", reqs.length - nMatched]].map(([k, label, n]) =>
          h("button", { type: "button", role: "tab", class: filter === k ? "on" : "", "aria-selected": filter === k ? "true" : "false", onclick: () => { rq.filter = k; renderJob(); } }, `${label} ${n}`),
        ),
      ),
    );

    const answer = (r, has) => {
      if (rq.answering) return;
      rq.answering = r.id;
      renderJob();
      api(`/api/jobs/${j.id}/requirements/answers`, { method: "POST", body: { answers: [{ id: r.id, has }] } })
        .then((v) => { rq.view = v; toast(has ? "Saved to your Skill Bank" : "Noted"); })
        .catch((e) => showErrorModal(userMessage(e)))
        .finally(() => { rq.answering = null; if (state.reqs === rq && state.fitOpen === j.id && state.tab === "match") renderJob(); });
    };
    const busy = (r) => rq.answering === r.id;
    const disabled = !!rq.answering;

    const status = (r) =>
      r.state === "found" ? ["ok", "✓ In resume"]
        : r.state === "confirmed" ? ["ok", "✓ You confirmed"]
          : r.state === "no" ? ["no", "✕ Missing"]
            : r.status === "related" ? ["q", "! Close match"]
              : ["q", "? Not shown"];
    const tier = (r) => `${r.weight === "must" ? "Required" : "Preferred"}${r.kind && r.kind !== "skill" ? ` · ${r.kind}` : ""}`;
    const proof = (r) => {
      if (r.state === "found") return [h("p", { class: "fr-proof", text: r.evidence ? `“${r.evidence}”` : "Shown in your resume." })];
      if (r.state === "confirmed") {
        const a = r.answer || {};
        const where = [a.source && `at ${a.source}`, a.place, a.level && `${a.level} level`].filter(Boolean).join(" · ");
        return [
          h("p", { class: "fr-proof", text: `You told us you have this${where ? ` (${where})` : ""}. Not on your resume yet.` }),
          h("button", { type: "button", class: "fr-link", onclick: toFix }, "Add it to the resume →"),
        ];
      }
      if (r.state === "no") {
        return [
          h("p", { class: "fr-proof gap", text: "You said you haven't done this yet." }),
          h("button", { type: "button", class: "fr-link", disabled, onclick: () => answer(r, true) }, busy(r) ? "Saving…" : "I have, actually"),
        ];
      }
      return [
        h("p", { class: "fr-proof gap", text: r.status === "related" ? `Close: your resume shows ${r.related_to || "something similar"}${r.evidence ? ` (“${r.evidence}”)` : ""}.` : r.question || "Your resume doesn't show this. Have you done it?" }),
        h(
          "div",
          { class: "fr-ans" },
          h("button", { type: "button", class: "p", disabled, onclick: () => answer(r, true) }, busy(r) ? "Saving…" : "Yes, I have"),
          h("button", { type: "button", disabled, onclick: () => answer(r, false) }, "No"),
        ),
      ];
    };

    const rows = reqs.filter((r) => filter === "all" || (filter === "matched" ? reqMatched(r) : !reqMatched(r)));
    if (!rows.length) wrap.append(h("p", { class: "muted small center", style: "padding:12px 0", text: filter === "gaps" ? "Nothing needs attention." : "Nothing here." }));
    for (const r of rows) {
      const [cls, label] = status(r);
      wrap.append(
        h(
          "div",
          { class: "fr-card fr-req" },
          h("div", { class: "fr-req-top" }, h("p", { class: "fr-req-t", text: r.text }), h("span", { class: `fr-st ${cls}`, text: label })),
          h("span", { class: "fr-tier", text: tier(r) }),
          ...proof(r),
        ),
      );
    }

    if (filter !== "matched" && reqs.some((r) => r.state === "confirmed" || r.state === "ask")) {
      wrap.append(h("button", { class: "fr-cta", type: "button", onclick: toFix }, "Cover these in my resume"));
    }
    wrap.append(err);
  }

  const problems = (j.trust?.reasons || []).filter((r) => r.kind !== "ok" && r.kind !== "info");
  wrap.append(
    h("p", { class: "fr-lab", text: "Before you apply" }),
    h(
      "div",
      { class: "fr-card fr-trust" },
      h(
        "div",
        { class: "fr-trust-row" },
        h("span", { class: `fr-trust-ic${problems.length ? " warn" : ""}` }, icon(problems.length ? "shield-alert" : "shield-check")),
        h("div", { class: "min0 grow" }, h("p", { class: "fr-req-t", text: "Is this job real?" }), h("p", { class: "muted small", text: problems.length ? "Check these before you apply" : "No scam or ghost-job signals" })),
        h("span", { class: `fr-st ${problems.length ? "q" : "ok"}`, text: problems.length ? `${problems.length} warning${problems.length > 1 ? "s" : ""}` : "Low risk" }),
      ),
      problems.length ? h("ul", { class: "bullets small" }, problems.map((r) => h("li", { text: r.text }))) : null,
    ),
  );

  if (!inline && j.applied_at && !["interview", "offer", "rejected"].includes(j.status)) {
    const box = h("div", { class: "stack" });
    wrap.append(h("section", { class: "card stack", id: "acc-followup" }, h("div", { class: "card-head" }, h("span", { class: "card-head-ic" }, icon("calendar-clock")), h("p", { class: "card-title", text: "Follow-up" })), box));
    renderFollowup(box);
  }

  return wrap;
}

async function renderFollowup(box) {
  const j = state.job;
  if (state.followup === undefined) {
    box.replaceChildren(working("Checking…"));
    try {
      const due = await api("/api/followups");
      state.followup = due.find((d) => d.job.id === j.id) || null;
    } catch {
      state.followup = null;
    }
  }
  if (!box.isConnected) return;
  const f = state.followup;
  if (!f) {
    const sent = j.followup_count ? `Follow-ups sent: ${j.followup_count}. ` : "";
    box.replaceChildren(h("p", { class: "small muted", text: `${sent}ApplyAlter suggests a follow-up when a week passes with no reply.` }));
    return;
  }
  const section = document.getElementById("acc-followup");
  if (section) {
    if ("open" in section) section.open = true;
    const sum = section.querySelector("summary");
    if (sum) {
      const meta = section.querySelector(".acc-meta") || sum.appendChild(h("span", { class: "acc-meta" }));
      meta.textContent = "Due";
    } else if (!section.querySelector(".pill-warn")) {
      section.querySelector("p.card-title, p.big")?.after(h("span", { class: "pill pill-warn", style: "align-self:flex-start", text: "Due now" }));
    }
  }
  const sentBtn = h("button", { class: "sec-btn sm", type: "button" }, "I sent it");
  sentBtn.addEventListener("click", () =>
    act(sentBtn, "Saving…", async () => {
      const updated = await api(`/api/jobs/${j.id}/followup`, { method: "POST" });
      if (!patchJob(j.id, updated)) return;
      state.followup = null;
      renderJob();
      toast("Follow-up recorded");
    }),
  );
  box.replaceChildren(
    h("p", { class: "small", text: "No reply yet. Here's a short follow-up you can send:" }),
    h("div", { class: "doc", text: followupText(f.message) }),
    h("div", { class: "row", style: "margin-top:6px" }, h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(followupText(f.message), "Message copied") }, "Copy"), sentBtn),
  );
}

/* ---- Resume */
function startResumeTailor(j, { isBundle = false, fromScratch = false, existingRun = null } = {}) {
  if (!existingRun && state.tailorRun) {
    // one tailoring at a time; before, a second click on another job did nothing at all
    if (state.tailorRun.jobId !== j.id) toast("Another resume is still being tailored. Try again once it's ready.");
    return;
  }
  const ts = state.tailor || (state.tailor = freshTailor());
  const r = j.tailored_resume;
  const steps = isBundle
    ? ["Reading the job post", "Matching your skills", "Rewriting your resume", "Writing the recruiter email"]
    : ["Reading the job post", "Matching your skills", "Rewriting your resume", "Checking the new score"];
  const run = existingRun || startTailorRun(j.id, steps, { master: j.master_resume || state.resumeStruct || null });
  state.tailorRun = run;
  scrollMainTop();
  renderJob();
  let ok = false;
  act(null, "", async () => {
    const prePicked = !r && !fromScratch ? [...(ts.prePicked || [])] : [];
    const preNote = !r && !fromScratch ? String(ts.preNote || "").trim() : "";
    const confirmations = (prePicked.length || preNote)
      ? {
          ...(prePicked.length ? { confirmed_skills: prePicked.map((skill) => ({ skill, placement: "experience", context: "Candidate confirmed they have this skill before tailoring" })) } : {}),
          ...(preNote ? { custom_notes: preNote } : {}),
        }
      : null;
    let res = null;
    const streamOpts = {
      ...(confirmations ? { body: { confirmations } } : {}),
      onEvent: (ev) => {
        if (state.tailorRun === run) run.onStream(ev, j.master_resume || state.resumeStruct || null);
      },
    };
    try {
      res = await apiStream(`/api/jobs/${j.id}/resume/stream`, streamOpts);
    } catch (streamErr) {
      if (streamErr instanceof ApiError && !streamErr.fromStream && (streamErr.status === 404 || streamErr.status === 405)) {
        res = await api(`/api/jobs/${j.id}/resume`, {
          method: "POST",
          ...(confirmations ? { body: { confirmations } } : {}),
        });
      } else if (!r && streamErr instanceof ApiError && !streamErr.fromStream && (streamErr.status === 0 || streamErr.status === 502 || streamErr.status === 504)) {
        // If the proxy dropped the stream just as the backend saved the tailored resume, recover it cleanly.
        try {
          const check = await api(`/api/jobs/${j.id}`);
          if (check?.tailored_resume) res = check;
          else throw streamErr;
        } catch {
          throw streamErr;
        }
      } else {
        throw streamErr;
      }
    }
    patchJob(j.id, { tailored_resume: res.tailored_resume, ...(res.master_resume !== undefined && { master_resume: res.master_resume }), has_tailored_resume: true });
    if (isBundle && !j.hr_email) {
      try {
        const em = await api(`/api/jobs/${j.id}/email`, { method: "POST" });
        if (em?.hr_email) patchJob(j.id, { hr_email: em.hr_email });
      } catch { /* resume already succeeded */ }
    }
    if (isOpenJob(j.id) && state.job.status === "new") state.job.status = "shortlisted";
    try {
      localStorage.removeItem(`applyalter:fix-done:${j.id}`);
      localStorage.removeItem(`applyalter:not-mine:${j.id}`);
      localStorage.removeItem(`applyalter:fixes-applied:${j.id}`);
      localStorage.removeItem(`applyalter:stronger-done:${j.id}`);
    } catch { /* ignore */ }
    if (prePicked.length) {
      markFixDone(j.id, prePicked.flatMap((s) => [`skill:${s}`, `skill:${s.toLowerCase()}`, s.toLowerCase()]));
    }
    if (isOpenJob(j.id)) state.tailor = freshTailor();
    let fresh = null;
    try {
      fresh = await refreshOpenJob(j.id); // the rule check, proof % and fit with the new resume
    } catch { /* the resume itself is saved; the extras show on the next open */ }
    const here = isOpenJob(j.id);
    const shownJob = here ? state.job : fresh;
    const items = shownJob?.tailored_resume ? tailorChangeItems(shownJob.master_resume || null, shownJob.tailored_resume) : [];
    // the re-score failed or the reload did: no number rather than the old tailor's number
    const newScore = fresh && !fresh.tailored_match?.stale ? fresh.tailored_match?.score : null;
    if (state.tailorRun === run && here) await run.finish(items, typeof newScore === "number" ? `Done · ${Math.round(newScore)}% match` : "Done");
    ok = true;
    if (state.tailorRun === run) state.tailorRun = null;
    if (here) {
      renderJob();
      toast(isBundle ? "Tailored resume + recruiter email ready" : "Tailored resume ready");
    } else {
      // the user opened another job meanwhile: stay there, say where the resume went
      toast(`Tailored resume ready for ${j.title}${j.company ? ` · ${j.company}` : ""}. It's saved in Jobs.`);
    }
  }, run.errSpot).then(() => {
    if (!ok && state.tailorRun === run) run.fail();
  });
}

function resumeTab() {
  const j = state.job;
  const r = j.tailored_resume;
  const ts = state.tailor || (state.tailor = freshTailor());
  const err = h("div");
  const isBundle = !r && ts.mode === "bundle" && !j.hr_email;
  const genLabel = r ? "↻" : isBundle ? "Tailor resume + write email" : `Tailor my resume${cost("resume")}`;
  const gen = h("button", { class: r ? "icon-btn" : "pri-btn full lg", type: "button", title: r ? `Tailor again from scratch${cost("resume")}` : genLabel, "aria-label": r ? "Tailor again from scratch" : null }, r ? icon("refresh-cw") : icon("sparkles"), r ? null : genLabel);
  gen.addEventListener("click", () => startResumeTailor(j, { isBundle, fromScratch: Boolean(r) }));

  if (state.tailorRun && state.tailorRun.jobId === j.id) return [state.tailorRun.node];

  if (!r) {
    if (ts.similarJobId !== j.id) {
      ts.similarJobId = j.id;
      ts.similar = undefined;
      api(`/api/jobs/${j.id}/resume/similar`)
        .then((res) => {
          if (state.job?.id === j.id && !state.job.tailored_resume) {
            ts.similar = Array.isArray(res?.items) ? res.items : [];
            if (state.view === "tab" && state.tab === "resume") renderJob();
          }
        })
        .catch(() => { ts.similar = []; });
    }
    // One card, no box inside it: the skills to confirm, an optional note, "also write an email", then the button.
    // The PDF style is picked when downloading (Download ▾), not here.
    const missingList = tUniq([...(j.tailored_match?.missing || []), ...(j.missing || [])]);
    const picked = ts.prePicked || (ts.prePicked = []);
    const skillsBlock = missingList.length
      ? h(
          "div",
          { class: "tl-block" },
          h("div", { class: "row between" }, h("p", { class: "fix-q", text: "Do you know any of these?" }), picked.length ? h("span", { class: "pill pill-good", text: `${picked.length} added` }) : null),
          h("p", { class: "fix-why", text: "The job asks for them and your resume doesn't show them. Tap only the ones you really have." }),
          h(
            "div",
            { class: "fix-chips" },
            ...missingList.map((skill) => {
              const on = picked.includes(skill);
              return h(
                "button",
                {
                  type: "button",
                  class: `fix-chip${on ? " on" : ""}`,
                  "aria-pressed": on ? "true" : "false",
                  onclick: () => {
                    ts.prePicked = on ? picked.filter((x) => x !== skill) : [...picked, skill];
                    renderJob();
                  },
                },
                icon(on ? "check" : "plus"),
                skill,
              );
            }),
          ),
        )
      : null;

    const noteOpen = ts.noteOpen || !!String(ts.preNote || "").trim();
    let noteBlock;
    if (noteOpen) {
      const noteIn = h("textarea", { rows: "2", maxlength: "300", placeholder: "e.g. I led the move to Next.js 14 at Dev Technosys" });
      noteIn.value = ts.preNote || "";
      noteIn.addEventListener("input", (e) => { ts.preNote = e.target.value; });
      noteBlock = h("label", { class: "field" }, h("span", null, "A true fact the AI should use (optional)"), noteIn);
    } else {
      noteBlock = h("button", { type: "button", class: "link small tl-add", onclick: () => { ts.noteOpen = true; renderJob(); } }, icon("plus"), "Add a note for the AI");
    }

    const emailBox = !j.hr_email
      ? h(
          "label",
          { class: "tl-option" },
          h("input", { type: "checkbox", checked: ts.mode === "bundle", onchange: (e) => { ts.mode = e.target.checked ? "bundle" : "resume"; renderJob(); } }),
          h("span", { class: "nav-row-txt" }, h("strong", { text: "Also write an email to the recruiter" }), h("span", { text: `Ready to copy in People${cost("email")}` })),
        )
      : null;

    const mainCard = h(
      "section",
      { class: "card tl-card" },
      h("div", { class: "card-head" }, h("span", { class: "card-head-ic" }, icon("wand-sparkles")), h("div", { class: "min0 grow" }, h("p", { class: "card-title", text: "Tailor your resume for this job" }), h("p", { class: "muted small", text: "Summary, skills and bullets rewritten around this job, using only what's true." }))),
      skillsBlock,
      noteBlock,
      emailBox,
      h("div", { class: "tl-go" }, gen, h("p", { class: "nj-note" }, icon("lock"), "About 30 seconds. Your main resume stays as it is."), err),
    );

    const sims = Array.isArray(ts.similar) ? ts.similar.slice(0, 2) : [];
    const reuseCard = sims.length
      ? h(
          "section",
          { class: "card stack" },
          h("div", { class: "card-head" }, h("span", { class: "card-head-ic" }, icon("layers")), h("div", { class: "min0 grow" }, h("p", { class: "card-title", text: "Or reuse one you made" }), h("p", { class: "muted small", text: "From a similar job, faster and cheaper." }))),
          ...sims.map((s) => {
            const simErr = h("div");
            const freeBtn = h("button", { type: "button", class: "sec-btn sm" }, "Use as-is · free");
            const adaptBtn = h("button", { type: "button", class: "pri-btn sm" }, `Adapt${cost("resume_update")}`);
            const doReuse = (adapt, btn) =>
              act(btn, adapt ? "Adapting…" : "Copying…", async () => {
                const res = await api(`/api/jobs/${j.id}/resume/reuse`, { method: "POST", body: { from_job_id: s.job_id, adapt } });
                patchJob(j.id, { tailored_resume: res.tailored_resume, has_tailored_resume: true });
                try {
                  localStorage.removeItem(`applyalter:fix-done:${j.id}`);
                  localStorage.removeItem(`applyalter:not-mine:${j.id}`);
                  localStorage.removeItem(`applyalter:fixes-applied:${j.id}`);
                  localStorage.removeItem(`applyalter:stronger-done:${j.id}`);
                } catch { /* ignore */ }
                if (isOpenJob(j.id)) state.tailor = freshTailor();
                try {
                  await refreshOpenJob(j.id);
                } catch { /* ignore */ }
                if (!isOpenJob(j.id)) return toast(`Resume ready for ${j.title}. It's saved in Jobs.`);
                renderJob();
                toast("Tailored resume ready");
              }, simErr);
            freeBtn.addEventListener("click", () => doReuse(false, freeBtn));
            adaptBtn.addEventListener("click", () => doReuse(true, adaptBtn));
            return h(
              "div",
              { class: "lrow" },
              h("strong", { text: [s.title, s.company].filter(Boolean).join(" · ") }),
              s.overlap_pct ? h("span", { class: "small muted", text: `${Math.round(s.overlap_pct)}% role overlap` }) : null,
              h("div", { class: "row", style: "gap:6px;margin-top:4px" }, adaptBtn, freeBtn),
              simErr,
            );
          }),
        )
      : null;

    return [mainCard, reuseCard].filter(Boolean);
  }

  return resumeReady(gen, err);
}

/* "Fit on 1 page" was asked but the resume is too long even at the smallest readable size: say so (the PDF keeps
   its normal size and pages). */
function warnIfNotFitted(res) {
  if (!pdfOnePage() || res.headers.get("X-Resume-Fit") !== "0") return;
  const n = res.headers.get("X-Resume-Pages") || "2";
  setTimeout(() => showErrorModal(`Your resume is too long for 1 page, even at the smallest size that's still easy to read, so it stays ${n} pages. Remove a few lines (an old job, extra bullets) to make it fit, or pick "Keep ${n} pages" in Choose a look.`, "Didn't fit on 1 page", false, "warning"), 400);
}

/* My design: parts of the user's file we couldn't rewrite stay as they wrote them (backend X-Resume-Kept): say so. */
function keptNote(res) {
  const kept = res.headers.get("X-Resume-Kept");
  if (kept) setTimeout(() => toast(`Left as in your file: ${kept}`), 600);
}

async function downloadDocx(btn) {
  const j = state.job;
  await act(btn, "Making Word file…", async () => {
    const res = await fetch(`${state.baseUrl}/api/resume/docx`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume: j.tailored_resume, template: "original" }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(errorText(body, res.status), res.status);
    }
    keptNote(res);
    const blob = await res.blob();
    const cd = res.headers.get("Content-Disposition") || "";
    const name = (cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1];
    const a = h("a", { href: URL.createObjectURL(blob), download: name ? decodeURIComponent(name) : `${(j.tailored_resume?.name || "Resume").replace(/\s+/g, "_")}.docx` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast("Word file downloaded");
  });
}

async function downloadPdf(btn, template) {
  const j = state.job;
  await act(btn, "Making PDF…", async () => {
    const res = await fetch(`${state.baseUrl}/api/resume/pdf`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume: j.tailored_resume, template, font: pdfFont(template), one_page: pdfOnePage() }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(errorText(body, res.status), res.status);
    }
    warnIfNotFitted(res);
    keptNote(res);
    const blob = await res.blob();
    const cd = res.headers.get("Content-Disposition") || "";
    const name = (cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1];
    const a = h("a", { href: URL.createObjectURL(blob), download: name ? decodeURIComponent(name) : `${(j.tailored_resume?.name || "Resume").replace(/\s+/g, "_")}_${(j.company || "job").replace(/\s+/g, "_")}.pdf` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast("PDF downloaded");
  });
}

function injectResumePdfToPage(payload) {
  const inputs = [...document.querySelectorAll('input[type="file"]')];
  if (!inputs.length) return { ok: false, count: 0 };
  const labelFor = (el) => {
    const id = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : "";
    const wrap = el.closest('[class*="upload" i],[class*="drop" i],[class*="resume" i],[class*="attach" i],[data-qa],[data-testid],[data-automation-id]');
    return [el.id, el.name, el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("accept"), id, wrap?.textContent?.slice(0, 140)].filter(Boolean).join(" ").toLowerCase();
  };
  const isCover = (txt) => /\bcover\s*letter\b/.test(txt) && !/\bresume|cv\b/.test(txt);
  const isImg = (el) => /^(image\/|\.(png|jpe?g|gif|webp))/.test((el.getAttribute("accept") || "").trim().toLowerCase());
  const candidates = inputs.filter((el) => !isImg(el) && !isCover(labelFor(el)));
  const scored = candidates
    .map((el) => {
      const txt = labelFor(el);
      const score = (/resume|cv|attachcv|curriculum/.test(txt) ? 3 : 0) + (/pdf/.test(txt) ? 2 : 0) + (/upload|attach|file|document/.test(txt) ? 1 : 0);
      return { el, score };
    })
    .sort((a, b) => b.score - a.score);
  const picked = (scored[0] && (scored[0].score > 0 || candidates.length === 1)) ? scored[0].el : null;
  if (!picked) return { ok: false, count: inputs.length };
  if (payload.probe) return { ok: true, host: location.hostname }; // only looking: the upload modal asks first
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array(payload.bytes)], payload.name, { type: "application/pdf" }));
  picked.files = dt.files;
  picked.dispatchEvent(new Event("input", { bubbles: true }));
  picked.dispatchEvent(new Event("change", { bubbles: true }));
  return { ok: true, host: location.hostname };
}

/* Upload (the ⬆ by Download): puts this tailored PDF into the job's Apply form, so the user doesn't download it,
   find it and pick it on the site. One button; then it works by itself: open the Apply form (presses the page's
   Apply / Easy Apply, never Submit), wait for the resume box (forms with steps: the user presses Next, we keep
   looking, also in a new tab the company site opens), attach the PDF. The user checks the form and submits.
   Naukri applies with the profile's resume, so there it goes to the Naukri profile. */
/* Runs in the page: the job's own Apply / Easy Apply button (never a "Submit" button). With click, presses it. */
function applyButtonOnPage(payload) {
  const rx = /^(easy apply|apply|apply now|apply for (this|the) (job|position|role)|apply to (this|the) job|apply on (the )?company('s)? (site|website)|apply externally|i'?m interested)$/i;
  const clean = (t) => String(t || "").replace(/\s+/g, " ").trim().replace(/\s+(to|at|for)\s+.{1,80}$/i, (m) => (/^ *for (this|the) /i.test(m) ? m : ""));
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  };
  const els = [...document.querySelectorAll('button, a[href], [role="button"], input[type="button"]')];
  const hit = els.find((el) => !el.disabled && shown(el) && [el.textContent, el.value, el.getAttribute("aria-label")].some((t) => rx.test(clean(t))));
  if (!hit) return { ok: false };
  const label = clean(hit.textContent || hit.value || hit.getAttribute("aria-label")).slice(0, 40);
  if (payload && payload.click) hit.click();
  return { ok: true, label };
}

async function findApplyButton(tabId) {
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: applyButtonOnPage, args: [{}] });
    const r = (results || []).find((x) => x.result && x.result.ok);
    return r ? { frameId: r.frameId, label: r.result.label } : null;
  } catch {
    return null;
  }
}

async function findResumeBox() {
  const tabId = await activeTabId();
  if (!tabId) return { tabId: null };
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: injectResumePdfToPage, args: [{ probe: true }] });
    const hit = (results || []).map((r) => r.result).find((x) => x && x.ok);
    return { tabId, host: hit ? hit.host : null };
  } catch {
    return { tabId, host: null, blocked: true };
  }
}

function openUploadSheet() {
  const j = state.job;
  const tpl = pdfTemplate();
  const fileName = `${(j.tailored_resume?.name || "Resume").replace(/\s+/g, "_")}_${(j.company || "job").replace(/\s+/g, "_")}.pdf`;
  const look = `${(PDF_TEMPLATES.find(([k]) => k === tpl) || PDF_TEMPLATES[0])[1]} · ${(PDF_FONTS.find(([k]) => k === pdfFont(tpl)) || PDF_FONTS[0])[1]}`;
  const company = j.company || "the job site";
  const tabUrl = (state.page && state.page.tabUrl) || "";
  const onNaukri = /^https?:\/\/([^/]+\.)?naukri\.com(\/|$)/i.test(tabUrl) && !/\/mnjuser\/profile/i.test(tabUrl);

  openExtSheet("Upload to the job site", (box) => {
    const file = h("div", { class: "up-file" },
      h("span", { class: "up-pdf", text: "PDF" }),
      h("div", { class: "min0 grow" }, h("strong", { text: fileName }), h("small", { text: `${look} · tailored for ${j.company || "this job"}` })));
    const body = h("div", { class: "up-body" });
    const downloadLink = () => h("button", { type: "button", class: "link small up-alt", onclick: (e) => downloadPdf(e.currentTarget, pdfTemplate()) }, "Download PDF instead");
    const closed = () => !$("sheet-overlay") || $("sheet-overlay").classList.contains("hidden");
    let runId = 0; // a new run (or Cancel / close) stops the one before
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

    // 1 · One button
    const ready = () => {
      runId++;
      const go = h("button", { type: "button", class: "pri-btn full lg", title: "Opens the Apply form and puts this PDF in its resume box. You submit." },
        icon("upload"), onNaukri ? "Upload to my Naukri profile" : `Upload to ${company}`);
      go.addEventListener("click", run);
      body.replaceChildren(
        go,
        h("p", { class: "up-how", text: onNaukri
          ? "Naukri applies with the resume on your Naukri profile. We open your profile and put this PDF there. Then come back and press Apply."
          : "We open the Apply form, find the resume box and attach this PDF. You check it and submit." }),
        downloadLink());
    };

    // 2 · It works by itself: three steps, each ticked as it happens
    const steps = [
      { t: onNaukri ? "Open your Naukri profile" : "Open the Apply form", sub: "" },
      { t: "Find the resume box", sub: "" },
      { t: "Attach your PDF", sub: "" },
    ];
    const paint = (at) => {
      const list = h("div", { class: "up-prog" }, ...steps.map((s, i) =>
        h("div", { class: `up-st ${i < at ? "ok" : i === at ? "run" : "wait"}` },
          h("span", { class: "up-d" }, i < at ? icon("check") : null),
          h("div", { class: "min0" }, s.t, i === at && s.sub ? h("small", { text: s.sub }) : null))));
      const cancel = h("button", { type: "button", class: "sec-btn full", onclick: ready }, "Cancel");
      body.replaceChildren(list, cancel);
    };

    // 3 · Done
    const done = (host, found) => {
      runId++;
      const again = h("button", {
        type: "button",
        class: "link small up-alt",
        onclick: async () => {
          try { await attach(found); } catch (e) { showErrorModal(e.message || MSG.busy, "Couldn't attach the resume", false, "warning"); }
        },
      }, "Attach again");
      body.replaceChildren(
        h("div", { class: "up-done" }, h("span", { class: "up-done-ic" }, icon("check")),
          h("strong", { text: `Resume attached on ${host.replace(/^www\./, "")}` }),
          h("small", { text: "Check the form on the page, then press Submit there." })),
        h("button", { type: "button", class: "pri-btn full lg", onclick: closeExtSheet }, "Done"),
        again);
    };

    let pdf = null; // made once per sheet
    const attach = async (found) => {
      if (!pdf) {
        const res = await fetch(`${state.baseUrl}/api/resume/pdf`, {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resume: j.tailored_resume, template: pdfTemplate(), font: pdfFont(pdfTemplate()), one_page: pdfOnePage() }),
        });
        if (!res.ok) {
          const b = await res.json().catch(() => ({}));
          throw new ApiError(errorText(b, res.status), res.status);
        }
        const cd = res.headers.get("Content-Disposition") || "";
        const cdName = (cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1];
        pdf = { name: cdName ? decodeURIComponent(cdName) : fileName, bytes: Array.from(new Uint8Array(await (await res.blob()).arrayBuffer())) };
      }
      let results;
      try {
        results = await chrome.scripting.executeScript({ target: { tabId: found.tabId, allFrames: true }, func: injectResumePdfToPage, args: [pdf] });
      } catch {
        throw new ApiError("Chrome doesn't let us reach this page any more. Try again.", 400);
      }
      const hit = (results || []).map((r) => r.result).find((x) => x && x.ok);
      if (!hit) throw new ApiError("The resume box is gone from the page (it may have changed). Try again.", 400);
      return hit.host || found.host;
    };

    // Looks on whatever tab is open now, every 1.5 s, for up to 5 minutes.
    const waitForBox = async (my) => {
      const until = Date.now() + 5 * 60_000;
      while (my === runId && !closed() && Date.now() < until) {
        const f = await findResumeBox();
        if (f.host) return f;
        await sleep(1500);
      }
      return null;
    };

    const run = async () => {
      const my = ++runId;
      steps[0].sub = ""; steps[1].sub = "";
      paint(0);
      try {
        let found = await findResumeBox();
        if (my !== runId || closed()) return;
        if (found.blocked || !found.tabId) {
          ready();
          showErrorModal("Chrome doesn't let extensions work on this tab. Open the job's Apply page, or download the PDF and attach it yourself.", "Can't upload on this tab", false, "warning");
          return;
        }
        if (!found.host) {
          if (onNaukri) {
            const [cur] = await ownTab();
            await chrome.tabs.create({ url: "https://www.naukri.com/mnjuser/profile", active: true, ...(cur ? { index: cur.index + 1, windowId: cur.windowId } : {}) });
          } else {
            const btn = await findApplyButton(found.tabId);
            if (btn) {
              await chrome.scripting.executeScript({ target: { tabId: found.tabId, frameIds: [btn.frameId] }, func: applyButtonOnPage, args: [{ click: true }] }).catch(() => {});
            } else {
              steps[0].sub = "Press Apply on the page. We keep looking.";
              paint(0);
            }
          }
          if (my !== runId || closed()) return;
          steps[1].sub = "Form has steps? Press Next on the page, we keep looking.";
          paint(1);
          found = await waitForBox(my);
          if (my !== runId || closed()) return;
          if (!found) {
            ready();
            showErrorModal("We couldn't find where the form asks for a resume. Open the Apply form and try again, or download the PDF.", "No resume box yet", false, "warning");
            return;
          }
        }
        paint(2);
        const host = await attach(found);
        if (my !== runId || closed()) return;
        done(host, found);
      } catch (e) {
        if (my !== runId || closed()) return;
        ready();
        const ours = !(e instanceof ApiError) || e.status >= 500;
        showErrorModal(ours ? MSG.busy : e.message, "Couldn't attach the resume", ours, ours ? "error" : "warning");
      }
    };

    box.append(file, body);
    ready();
  });
}

/* ---- TailorResult platform-parity helpers (Diff, Highlight, FixSteps, StrongerSteps) */
const tNorm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
const tEsc = (s) => String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tCleanLabel = (s) => String(s || "").replace(/\s*\([^)]*\)\s*/g, " ").replace(/^\s*i\s+(know|have)\s+/i, "").replace(/\s+/g, " ").trim();
const tUniq = (list) => [...new Map((list || []).map(tCleanLabel).filter(Boolean).map((s) => [s.toLowerCase(), s])).values()];
const tFlatSkills = (r) => (r?.skills || []).flatMap((g) => g.items || []).filter(Boolean);
const tHasKw = (text, kw) => {
  try {
    return new RegExp(`(^|[^a-z0-9])${tEsc(kw.toLowerCase())}([^a-z0-9]|$)`, "i").test(String(text || ""));
  } catch {
    return false;
  }
};

/* The resume page exactly as the PDF draws it (backend agent/pdf.py resume_pdf): same font (Noto Sans), sizes in
   points, colours, margins, line height, section names and order for each style (classic, modern, compact).
   Drawn at real A4 size (595pt wide, 1px = 1pt) and scaled down to fit, so the preview is the download.
   Keep in step with pdf.py when its layout changes. */
/* PDF look: template + font, the same sets as the server (agent/pdf.py FONT_SETS). Saved, so preview, download
   and upload all use the one the user picked. */
const PDF_FONTS = [
  ["newsreader", "Newsreader + DM Sans", "Executive, formal"],
  ["jakarta", "Plus Jakarta Sans", "Modern, premium"],
  ["geist", "Geist", "Swiss, clean"],
];
const PDF_TEMPLATE_FONT = { classic: "newsreader", modern: "jakarta", compact: "geist" };

/* The resume type system, the same numbers as agent/pdf.py (TYPE, SPACE, COMPACT, FIT_STEPS, MIN_BODY, the font
   size factors): change both together. The preview page gets them as CSS variables (pdfTypeVars). */
const PDF_TYPE = { name: [22, 1.15], headline: [11.5, 1.3], contact: [9, 1.4], heading: [11, 1.2], title: [10.5, 1.3], meta: [9.5, 1.3], body: [10, 1.4] };
const PDF_SPACE = { after_name: 4, after_headline: 6, before_heading: 14, under_heading: 3, after_heading: 6, between_items: 10, after_title: 2, after_meta: 4, between_bullets: 2 };
const PDF_COMPACT = { size: -0.5, lead: -0.1, space: 0.75, x: 40, y: 36 };
const PDF_MARGIN = { x: 48, y: 44 };
const PDF_FONT_FACTOR = { newsreader: 1, jakarta: 0.96, geist: 1 };
const PDF_FIT_STEPS = [[0.8, 1, 1], [0.65, 0.95, 1], [0.55, 0.92, 0.97], [0.5, 0.9, 0.94], [0.45, 0.88, 0.9]];
const PDF_MIN_BODY = 9;
function pdfTypeVars(tpl, font, step = [1, 1, 1]) {
  const [spaceK, leadK, sizeK] = step;
  const compact = tpl === "compact";
  const f = PDF_FONT_FACTOR[font] || 1;
  const v = {};
  for (const [role, [size0, lead0]] of Object.entries(PDF_TYPE)) {
    const size = (size0 + (compact ? PDF_COMPACT.size : 0)) * sizeK * f;
    const lead = Math.max(1.1, (lead0 + (compact && role !== "name" && role !== "heading" ? PDF_COMPACT.lead : 0)) * leadK);
    v[`--${role}-fs`] = `${size}px`;
    v[`--${role}-lh`] = `${size * lead}px`;
  }
  const sp = (compact ? PDF_COMPACT.space : 1) * spaceK;
  for (const [k, n] of Object.entries(PDF_SPACE)) v[`--${k.replace(/_/g, "-")}`] = `${n * sp}px`;
  v["--indent"] = `${14 * (compact ? 0.85 : 1)}px`;
  v["--mx"] = `${compact ? PDF_COMPACT.x : PDF_MARGIN.x}px`;
  v["--my"] = `${(compact ? PDF_COMPACT.y : PDF_MARGIN.y) * Math.max(0.8, spaceK)}px`;
  return v;
}
// "Fit on 1 page" (default) or "Keep every page" for a resume longer than a page; asked in the Choose a look sheet.
function pdfOnePage() {
  try { return localStorage.getItem("applyalter:pdf-one-page") !== "0"; } catch { return true; }
}
const PDF_TEMPLATES = [["classic", "Classic", "Centered"], ["modern", "Modern", "Accent line"], ["compact", "Compact", "Fits more"]];
function pdfTemplate() {
  // "original" = My design: the user's own uploaded Word / PDF resume (backend docx_fill.py / pdf_style.py)
  try { const t = localStorage.getItem("applyalter:pdf-template"); return t === "original" || PDF_TEMPLATES.some(([k]) => k === t) ? t : "classic"; } catch { return "classic"; }
}
function pdfFont(tpl = pdfTemplate()) {
  // an old pick (poppins, inter, lato, serif: removed 2026-12-20) falls back to the layout's own font
  try { const f = localStorage.getItem("applyalter:pdf-font"); if (PDF_FONTS.some(([k]) => k === f)) return f; } catch { /* ignore */ }
  return PDF_TEMPLATE_FONT[tpl] || "newsreader";
}

/* Layout + font buttons. Each pick is saved at once and onPick runs: the "Choose a look" sheet and the Look
   section under the resume preview share this. */
/* Short names for the font cards (the full pair stays in PDF_FONTS for the look line elsewhere). */
const PDF_FONT_CARD = { newsreader: ["Newsreader", "Executive"], jakarta: ["Plus Jakarta", "Modern"], geist: ["Geist", "Swiss, clean"] };

/* A small drawing of each layout for its card: lines in the shape of that PDF (centred head / left head with an
   accent rule / tighter lines). Decoration only. */
function layoutThumb(k) {
  const ln = (cls, w) => h("i", { class: cls, style: `width:${w}%` });
  const sec = (n, dense) => [ln("lt-h", 34), ...Array.from({ length: n }, (_, i) => ln(dense ? "lt-l d" : "lt-l", [92, 84, 88, 70][i % 4]))];
  const head = k === "classic"
    ? [h("div", { class: "lt-head c" }, ln("lt-name", 46), ln("lt-sub", 30))]
    : k === "modern"
      ? [h("div", { class: "lt-head" }, ln("lt-name", 50), ln("lt-sub", 34)), h("span", { class: "lt-rule" })]
      : [h("div", { class: "lt-head" }, ln("lt-name", 42), ln("lt-sub", 60))];
  const body = k === "compact" ? [...sec(4, true), ...sec(4, true), ...sec(3, true)] : [...sec(3), ...sec(3)];
  return h("span", { class: `lt lt-${k}`, "aria-hidden": "true" }, ...head, ...body);
}

function pdfLookPicker(onPick) {
  let tpl = pdfTemplate();
  let font = pdfFont(tpl);
  let lastLayout = tpl === "original" ? "classic" : tpl; // where "My design" off goes back to
  const save = () => {
    try {
      localStorage.setItem("applyalter:pdf-template", tpl);
      localStorage.setItem("applyalter:pdf-font", font);
      localStorage.setItem("applyalter:pdf-style-set", "1");
    } catch { /* ignore */ }
    if (onPick) onPick();
  };
  const tplRow = h("div", { class: "ls-cards", role: "group", "aria-label": "Layout" });
  const fontRow = h("div", { class: "ls-cards", role: "group", "aria-label": "Font" });
  const fontLbl = h("p", { class: "ls-lbl", text: "Font style" });
  // My design: a switch. Needs an uploaded Word or PDF file (/api/resume file_kind), asked once per panel.
  const mineRow = h("div");
  if (state.resumeFileKind === undefined) {
    api("/api/resume").then((i) => { state.resumeFileKind = i?.file_kind || null; draw(); }).catch(() => {});
  }
  const draw = () => {
    const kind = state.resumeFileKind;
    const on = tpl === "original";
    const sw = h("button", { type: "button", role: "switch", class: `switch${on ? " on" : ""}`, "aria-checked": on ? "true" : "false", "aria-label": "My original design" });
    const flip = () => {
      if (!on && !kind) {
        showErrorModal("Upload your resume as a Word (.docx) or PDF file first (Me → Resume). Then My design uses its look.", "No resume file yet", false, "warning");
        return;
      }
      tpl = on ? lastLayout : "original";
      font = pdfFont(tpl);
      save(); draw();
    };
    sw.addEventListener("click", (e) => { e.stopPropagation(); flip(); });
    mineRow.replaceChildren(h("div", { class: `ls-mine${on ? " on" : ""}`, onclick: flip },
      h("div", { class: "min0 grow" },
        h("b", { text: "My original design" }),
        h("small", { text: kind === "docx" ? "Your Word file: only the words change" : kind === "pdf" ? "Keep fonts & spacing from your uploaded PDF" : "The look of the resume you uploaded" })),
      sw));
    // fonts come from the user's file in My design; picking a layout turns My design off
    fontLbl.hidden = on;
    fontRow.hidden = on;
    tplRow.replaceChildren(...PDF_TEMPLATES.map(([k, label, sub]) =>
      h("button", { type: "button", class: `ls-card${tpl === k ? " on" : ""}`, "aria-pressed": tpl === k ? "true" : "false", onclick: () => { tpl = k; lastLayout = k; font = pdfFont(k); save(); draw(); } },
        layoutThumb(k), h("b", { text: label }), h("small", { text: sub }))));
    fontRow.replaceChildren(...PDF_FONTS.map(([k]) => {
      const [name, sub] = PDF_FONT_CARD[k] || [k, ""];
      return h("button", { type: "button", class: `ls-card ls-fcard pp-f-${k}${font === k ? " on" : ""}`, "aria-pressed": font === k ? "true" : "false", onclick: () => { font = k; save(); draw(); } },
        font === k ? h("span", { class: "ls-tick" }, icon("check")) : null,
        h("span", { class: "ls-aa", text: "Aa" }), h("b", { text: name }), h("small", { text: sub }));
    }));
  };
  draw();
  return [mineRow, h("p", { class: "ls-lbl", text: "Layout" }), tplRow, fontLbl, fontRow];
}

/* "Choose a look" sheet: layout, font and pages, then Preview PDF and Download PDF side by side (both always there,
   whichever opened it; `first` = the one the user came for, drawn as the main button). */
function openPdfStyleSheet(first, actions) {
  openExtSheet("Choose a look", (box) => {
    const picker = pdfLookPicker(() => { if (state.job && state.view === "tab") renderJob(); drawPages(); }); // the preview behind follows at once
    // Longer than a page (in the look picked now): 1 page or every page. Hidden for a 1-page resume.
    const pagesBox = h("div");
    function drawPages() {
      const natural = state.pdfPages && state.pdfPages[`${pdfTemplate()}|${pdfFont()}`];
      if (!natural || natural < 2 || (pdfTemplate() === "original" && state.resumeFileKind === "docx")) { pagesBox.replaceChildren(); drawWord(); return; }
      const one = pdfOnePage();
      const opt = (val, label, sub) => h("button", { type: "button", class: `ls-pg${one === val ? " on" : ""}`, "aria-pressed": one === val ? "true" : "false",
        onclick: () => { try { localStorage.setItem("applyalter:pdf-one-page", val ? "1" : "0"); } catch { /* ignore */ } if (state.job && state.view === "tab") renderJob(); drawPages(); } },
        h("b", { text: label }), h("small", { text: sub }));
      pagesBox.replaceChildren(
        h("p", { class: "ls-lbl", text: `Your resume is ${natural} pages` }),
        h("div", { class: "ls-pgs", role: "group", "aria-label": "Pages" },
          opt(true, "Fit on 1 page (recommended)", "Recruiters read 1 page faster"),
          opt(false, `Keep ${natural} pages`, "Nothing is made smaller")));
      drawWord();
    }
    // My design from a Word file: the Word file itself can be downloaded too
    const wordBox = h("div");
    function drawWord() {
      const show = pdfTemplate() === "original" && state.resumeFileKind === "docx" && state.job?.tailored_resume;
      wordBox.replaceChildren(...(show ? [h("button", { type: "button", class: "link small ls-word", onclick: (e) => downloadDocx(e.currentTarget).then(() => closeExtSheet()) }, "Download as Word (.docx) instead")] : []));
    }
    drawPages();
    const btn = (kind) => {
      const main = kind === first;
      const b = h("button", { class: `${main ? "pri-btn" : "sec-btn"} ls-act`, type: "button" }, icon(kind === "download" ? "download" : "eye"), kind === "download" ? "Download PDF" : "Preview PDF");
      b.addEventListener("click", () => {
        try { localStorage.setItem("applyalter:pdf-style-set", "1"); } catch { /* ignore */ }
        actions[kind](b);
      });
      return b;
    };
    box.append(
      h("p", { class: "ls-intro", text: "Saved for next time. Preview and download both use it." }),
      ...picker, pagesBox,
      h("div", { class: "ls-foot" }, btn("preview"), btn("download")),
      wordBox);
  });
}

function pdfPreview(r, tpl, keywords, opts = {}) {
  const t = ["classic", "modern", "compact"].includes(tpl) ? tpl : "classic";
  const compact = t === "compact";
  const S = (v) => String(v ?? "").trim();
  const L = (v) => (Array.isArray(v) ? v : []);
  const hl = (text) => hlKeywords(text, keywords);
  const c = r.contact || {};
  const short = (u) => S(u).replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
  const contact = [c.email, c.phone, c.location, ...L(c.links).map(short)].map(S).filter(Boolean);
  // parts never split: a line breaks only between them, like the PDF
  const contactLine = () => h("p", { class: "pp-contact" }, ...contact.flatMap((x, i) => [i ? h("span", { class: "pp-sep", text: "  |  " }) : null, h("span", { class: "pp-cpart", text: x })]).filter(Boolean));
  const head = (text) => h("div", { class: "pp-h" }, h("span", { text: text.toUpperCase() }));
  const para = (text, cls = "") => h("p", { class: `pp-p ${cls}` }, ...(cls.includes("muted") ? [text] : hl(text)));
  const bullet = (text, cls = "") => h("p", { class: `pp-b ${cls}` }, ...hl(text));
  const lr = (left, right) => h("div", { class: "pp-lr" }, h("b", { text: left }), right ? h("span", { text: right }) : null);
  const out = [];

  if (t === "modern") {
    out.push(h("div", { class: "pp-head" }, h("p", { class: "pp-name", text: S(r.name) || "Resume" }),
      S(r.headline) ? h("p", { class: "pp-role", text: S(r.headline) }) : null,
      contact.length ? contactLine() : null));
  } else {
    out.push(h("p", { class: "pp-name", text: S(r.name) || "Resume" }),
      S(r.headline) ? h("p", { class: "pp-role", text: S(r.headline) }) : null,
      contact.length ? contactLine() : null);
  }

  const summary = () => S(r.summary) ? [head(compact ? "Summary" : "Professional Summary"), para(S(r.summary))] : [];
  const skills = () => {
    const gs = L(r.skills).filter((g) => g && L(g.items).some(S));
    return gs.length ? [head(compact ? "Skills" : "Technical Skills"), ...gs.map((g) =>
      h("p", { class: "pp-b pp-skill" }, S(g.group) ? h("b", { text: `${S(g.group)}: ` }) : null, ...hl(L(g.items).map(S).filter(Boolean).join(", "))))] : [];
  };
  const experience = () => {
    const jobs = L(r.experience).filter((e) => e && (S(e.title) || S(e.company) || L(e.bullets).some(S)));
    if (!jobs.length) return [];
    return [head(compact ? "Experience" : "Work Experience"), ...jobs.map((e) => {
      const title = [S(e.title), S(e.company)].filter(Boolean).join(" · ");
      const dates = [S(e.start), S(e.end)].filter(Boolean).join(" – ");
      const loc = S(e.location);
      return h("div", { class: "pp-item" },
        lr(title, dates), loc ? para(loc, `pp-muted pp-sub${compact ? "" : " pp-gap"}`) : null,
        ...L(e.bullets).map(S).filter(Boolean).map((b) => bullet(b, compact ? "" : "pp-spaced")));
    })];
  };
  const projects = () => {
    const ps = L(r.projects).filter((p) => p && (S(p.name) || L(p.bullets).some(S)));
    if (!ps.length) return [];
    return [head("Projects"), ...ps.map((p) => h("div", { class: "pp-item" }, lr(S(p.name), short(p.link)),
      L(p.tech).some(S) ? para(L(p.tech).map(S).filter(Boolean).join(", "), "pp-muted pp-sub") : null,
      ...L(p.bullets).map(S).filter(Boolean).map((b) => bullet(b))))];
  };
  out.push(...(compact ? [...skills(), ...summary()] : [...summary(), ...skills()]));
  out.push(...(r.layout === "projects_first" ? [...projects(), ...experience()] : [...experience(), ...projects()]));
  const edu = L(r.education).filter((e) => e && (S(e.degree) || S(e.school) || S(e.year) || S(e.details)));
  if (edu.length) {
    out.push(head("Education"), ...edu.map((e) => h("div", { class: "pp-item pp-edu" },
      lr(S(e.degree) || S(e.school), S(e.year)),
      S(e.degree) && S(e.school) ? para(S(e.school), "pp-muted pp-sub") : null,
      S(e.details) ? para(S(e.details), "pp-muted pp-sub") : null))); // grey meta, like the PDF
  }
  if (L(r.certifications).some(S)) out.push(head("Certifications"), ...L(r.certifications).map(S).filter(Boolean).map((x) => bullet(x, "pp-b12")));
  for (const sec of L(r.other_sections)) {
    if (sec && S(sec.title) && L(sec.items).some(S)) out.push(head(S(sec.title)), ...L(sec.items).map(S).filter(Boolean).map((x) => bullet(x, "pp-b12")));
  }

  // A whole A4 page (595 x 842pt), shrunk to fit the card's height and centred, like a page on a desk.
  const font = pdfFont(t);
  const page = h("div", { class: `pp pp-${t} pp-f-${font}` }, ...out.filter(Boolean));
  const setStep = (step) => { for (const [k, v] of Object.entries(pdfTypeVars(t, font, step))) page.style.setProperty(k, v); };
  const more = h("span", { class: "pp-more hidden" });
  const box = h("div", { class: "pp-box" }, page);
  const stage = h("div", { class: "pp-stage" }, box, more);
  const fit = () => {
    const H = stage.clientHeight - 36, W = stage.clientWidth - 36;
    if (H <= 0 || W <= 0) return;
    // fitWidth: the page fills the card's width and is cut off at the bottom (tailored resume preview)
    stage.style.setProperty("--pp-s", String(opts.fitWidth ? W / 595 : Math.min(H / 842, W / 595)));
    // Longer than a page and "Fit on 1 page" picked: the same steps as the PDF (agent/pdf.py resume_pdf_info)
    setStep([1, 1, 1]);
    let pages = Math.ceil(page.scrollHeight / 842);
    (state.pdfPages ||= {})[`${t}|${font}`] = pages; // the "Your resume is N pages" question in Choose a look
    if (pages === 2 && pdfOnePage()) {
      const body = PDF_TYPE.body[0] + (t === "compact" ? PDF_COMPACT.size : 0);
      for (const step of PDF_FIT_STEPS) {
        if (body * step[2] < PDF_MIN_BODY - 1e-6) break;
        setStep(step);
        if (Math.ceil(page.scrollHeight / 842) === 1) { pages = 1; break; }
      }
      if (pages === 2) setStep([1, 1, 1]);
    }
    more.textContent = `Page 1 of ${pages}`;
    more.classList.toggle("hidden", pages < 2 || !!opts.onPages);
    stage.ppPages = pages;
    if (opts.onPages) opts.onPages(pages);
  };
  // Page n of the same sheet: the scaled page slides up inside the paper box (it clips the rest).
  stage.ppGo = (n) => { page.style.top = `calc(-842px * ${Math.max(0, n - 1)} * var(--pp-s))`; };
  new ResizeObserver(fit).observe(stage);
  requestAnimationFrame(fit);
  return stage;
}

function hlKeywords(text, keywords) {
  const src = String(text || "");
  const ks = (keywords || []).filter((k) => String(k || "").trim().length > 1).sort((a, b) => b.length - a.length);
  if (!ks.length || !src) return [src];
  const rx = new RegExp(`(${ks.map(tEsc).join("|")})`, "gi");
  return src.split(rx).map((part) => (ks.some((k) => k.toLowerCase() === part.toLowerCase()) ? h("mark", { class: "hl-kw", text: part }) : part));
}

/* Tailor changes as a flat list for the live feed and the report: each one is updated / added / removed,
   with the resume section it belongs to. Skills are split into the skills added and the skills removed. */
function tailorChangeItems(master, r) {
  const items = [];
  for (const c of computeTailorDiff(master, r)) {
    if (c.key === "skills") {
      const had = new Set(tFlatSkills(master).map(tNorm));
      const has = new Set(tFlatSkills(r).map(tNorm));
      const added = tFlatSkills(r).filter((s) => !had.has(tNorm(s)));
      const removed = tFlatSkills(master).filter((s) => !has.has(tNorm(s)));
      if (added.length) items.push({ type: "add", key: "skills-add", group: "Skills", before: "", after: added.join(", "), note: "The job asks for these, and they're already in your profile." });
      if (removed.length) items.push({ type: "rm", key: "skills-rm", group: "Skills", before: removed.join(", "), after: "", note: "Not in this job, so they make room for what is." });
      if (!added.length && !removed.length) items.push({ type: "up", key: "skills", group: "Skills", before: c.before, after: c.after, note: "Reordered: the job's must-haves come first." });
      continue;
    }
    const type = !c.before.trim() ? "add" : !c.after.trim() ? "rm" : "up";
    const name = c.section.replace(/\s*·\s*Bullet \d+$/, "");
    const group = c.sub === "Experience" ? `Experience · ${name}` : c.sub === "Project" ? `Project · ${name}` : c.section;
    items.push({ type, key: c.key, group, before: c.before, after: c.after, raw: c });
  }
  return items;
}

const TR_LABEL = { up: "Updated", add: "Added", rm: "Removed" };
const trCut = (s, n = 90) => { const t = String(s || "").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

function tailorFeedItem(it) {
  const short = it.before.length < 60 && it.after.length < 60;
  const body =
    it.type === "up" && short
      ? h("p", { class: "tr-txt" }, h("span", { class: "tr-old", text: it.before }), " → ", h("strong", { text: it.after }))
      : it.type === "rm"
        ? h("p", { class: "tr-txt" }, h("span", { class: "tr-old", text: trCut(it.before) }))
        : h("p", { class: "tr-txt" }, h("strong", { text: trCut(it.after) }));
  return h(
    "div",
    { class: "tr-it" },
    h("span", { class: `tr-sym ${it.type}`, "aria-label": TR_LABEL[it.type] }, it.type === "up" ? icon("refresh-cw") : it.type === "add" ? "+" : "−"),
    h("div", { class: "min0 grow" }, body, h("span", { class: "tr-where", text: it.group })),
  );
}

/* Live tailoring screen: reads streaming pass/line/stage events from /resume/stream as the AI writes each bullet,
   and falls back to timed simulation + reveal() for non-streaming calls like Save & check my fit. */
function startTailorRun(jobId, steps, opts = {}) {
  const pctEl = h("span", { class: "tr-pct", text: "0%" });
  const ring = h("div", { class: "tr-ring", "aria-hidden": "true" }, pctEl);
  const title = h("p", { class: "tr-title", text: steps[0] });
  const dots = h("div", { class: "tr-dots", "aria-hidden": "true" }, ...steps.map((_, i) => h("span", { class: i === 0 ? "on" : "" })));
  const sub = h("p", { class: "tr-sub", text: opts.sub || "About 30 seconds. Your main resume stays as it is." });
  const feedHead = h("p", { class: "tr-feed-head hidden" });
  const feed = h("div", { class: "tr-feed" });
  const errSpot = h("div", { class: "tr-err" });
  const node = h("section", { class: "tr-run", role: "status", "aria-live": "polite" }, h("div", { class: "tr-hero" }, ring, title, dots, sub), feedHead, feed, errSpot);
  const run = { jobId, node, errSpot, timers: [], pct: 0, stage: 0 };
  const setPct = (v) => {
    const next = Math.max(run.pct, v);
    run.pct = next;
    ring.style.setProperty("--p", `${next}%`);
    pctEl.textContent = `${Math.round(next)}%`;
  };
  const setStage = (i, customTitle) => {
    const idx = Math.max(0, Math.min(steps.length - 1, i));
    run.stage = Math.max(run.stage, idx);
    title.textContent = customTitle || steps[idx];
    [...dots.children].forEach((d, k) => d.classList.toggle("on", k <= run.stage));
  };
  const t0 = Date.now();
  let streaming = false;
  let targetPct = 0;
  const aimPct = (v) => {
    targetPct = Math.max(targetPct, Math.min(99, v));
  };
  // Smoothly glide toward targetPct so bursts of streamed lines never cause abrupt jumps (e.g. 20% -> 50%),
  // and planning keeps moving gently toward 44% instead of freezing while the AI thinks.
  const CEIL = { plan: 44, write: 78, polish: 90, score: 97 };
  let phase = null;
  let planAt = 0;
  let planHintShown = false;
  let expected = Math.max(8, ((opts.master?.experience || []).reduce((n, e) => n + (e?.bullets?.length || 0), 0)) + ((opts.master?.projects || []).reduce((n, e) => n + (e?.bullets?.length || 0), 0)) + 4);
  const tick = setInterval(() => {
    if (!phase) {
      aimPct(82 * (1 - Math.exp(-(Date.now() - t0) / 14000)));
      const st = Math.min(steps.length - 2, targetPct < 20 ? 0 : targetPct < 50 ? 1 : 2);
      if (st > run.stage) setStage(st);
    } else if (phase === "plan") {
      const pElapsed = planAt ? Date.now() - planAt : Date.now() - t0;
      aimPct(20 + (CEIL.plan - 20) * (1 - Math.exp(-pElapsed / 18000)));
      if (Date.now() - t0 > 9000 && run.stage < 1) setStage(1);
      if (!planHintShown && planAt && Date.now() - planAt > 15000) {
        planHintShown = true;
        sub.textContent = "Still planning — tailoring your resume carefully takes ~20-30s.";
      }
    } else {
      aimPct(targetPct + (CEIL[phase] - targetPct) * 0.015);
    }
    if (run.pct < targetPct) {
      const step = Math.max(0.2, Math.min(3.0, (targetPct - run.pct) * 0.22));
      setPct(Math.min(targetPct, run.pct + step));
    }
  }, 120);
  const stop = () => { clearInterval(tick); run.timers.forEach(clearTimeout); };

  const liveNodes = new Map();
  const liveSkillsAdded = [];
  const liveNames = {};
  const liveUsed = {}; // streamed role index -> master role index
  let liveCount = 0;

  const upsertLive = (it) => {
    const el = tailorFeedItem(it);
    const prev = liveNodes.get(it.key);
    if (prev && prev.isConnected) {
      prev.replaceWith(el);
    } else {
      feed.prepend(el);
      liveCount++;
    }
    liveNodes.set(it.key, el);
    feedHead.textContent = `Changes · ${liveCount}`;
    feedHead.classList.remove("hidden");
  };

  run.onStream = (ev, master) => {
    if (!ev || ev.t === "ping") return;
    if (ev.t === "pass") {
      if (ev.n === 1) {
        phase = "plan";
        planAt = Date.now();
        if (steps[0] === "Saving the job" && run.stage < 1) setStage(1);
        sub.textContent = "The AI is reading the job and planning your changes. Each change shows up here as it's written.";
      } else {
        phase = "polish";
        aimPct(78);
        setStage(Math.min(2, steps.length - 1), "Polishing wording & verifying facts");
        sub.textContent = "A second pass to tighten the wording. Lines it changes update below.";
      }
      return;
    }
    if (ev.t === "writing" && ev.n === 1) {
      phase = "write";
      aimPct(Math.max(run.pct, 36));
      setStage(Math.min(2, steps.length - 1), "Writing your new resume");
      sub.textContent = "Each change shows up here as it's written.";
      return;
    }
    if (ev.t === "stage") {
      if (ev.s === "polish") {
        phase = "polish";
        aimPct(78);
        setStage(Math.min(2, steps.length - 1), "Polishing wording & verifying facts");
      } else if (ev.s === "score") {
        phase = "score";
        aimPct(90);
        const si = steps.indexOf("Checking the new score");
        setStage(si >= 0 ? si : Math.min(2, steps.length - 1), "Calculating new match score");
        sub.textContent = "Scoring the new resume against this job.";
      }
      return;
    }
    if (ev.t === "line" && Array.isArray(ev.path) && ev.text) {
      streaming = true;
      const p = ev.path;
      const text = String(ev.text).trim();
      if (!text) return;
      let item = null;
      if (p[0] === "headline" && p.length === 1) {
        const before = master?.headline || "";
        if (tNorm(before) !== tNorm(text)) item = { type: before ? "up" : "add", key: "headline", group: "Headline", before, after: text };
      } else if (p[0] === "summary" && p.length === 1) {
        const before = master?.summary || "";
        if (tNorm(before) !== tNorm(text)) item = { type: before ? "up" : "add", key: "summary", group: "Summary", before, after: text };
      } else if ((p[0] === "experience" || p[0] === "projects") && p.length === 3 && (p[2] === "company" || p[2] === "name")) {
        liveNames[`${p[0]}-${p[1]}`] = text; // the role/project name comes before its bullets
      } else if ((p[0] === "experience" || p[0] === "projects") && p[2] === "bullets" && typeof p[1] === "number" && typeof p[3] === "number") {
        const exp = p[0] === "experience";
        const nameKey = exp ? "company" : "name";
        const name = liveNames[`${p[0]}-${p[1]}`] || "";
        const list = master?.[p[0]] || [];
        const same = (x) => !!x && !!name && tNorm(x[nameKey]) === tNorm(name);
        const used = liveUsed[p[0]] || (liveUsed[p[0]] = {});
        let si = same(list[p[1]]) ? p[1] : used[p[1]] ?? list.findIndex((x, k) => same(x) && !Object.values(used).includes(k));
        if (si < 0 || si === undefined) si = p[1];
        used[p[1]] = si;
        const src = list[si];
        const old = src?.bullets || [];
        if (!old.some((x) => tNorm(x) === tNorm(text))) { // the same line, only moved, is not a change
          const words = (v) => new Set(tNorm(v).split(/[^a-z0-9+#.]+/).filter((w) => w.length > 2));
          const tw = words(text);
          let before = "", best = 0;
          for (const x of old) {
            const xw = words(x);
            let n = 0;
            xw.forEach((w) => { if (tw.has(w)) n++; });
            const c = n / Math.max(1, Math.min(xw.size, tw.size));
            if (c > best) { best = c; before = x; }
          }
          if (best < 0.35) before = "";
          const label = name || src?.[nameKey] || (exp ? `Role ${p[1] + 1}` : `Project ${p[1] + 1}`);
          item = { type: before ? "up" : "add", key: `${exp ? "exp" : "proj"}-${p[1]}-${p[3]}`, group: `${exp ? "Experience" : "Project"} · ${label}`, before, after: text };
        }
      } else if (p[0] === "skills" && p[2] === "items") {
        const had = new Set(tFlatSkills(master).map(tNorm));
        if (!had.has(tNorm(text)) && !liveSkillsAdded.some((s) => tNorm(s) === tNorm(text))) {
          liveSkillsAdded.push(text);
          item = { type: "add", key: "skills-add", group: "Skills", before: "", after: liveSkillsAdded.join(", ") };
        }
      }
      if (item) upsertLive(item);
      if (phase === "write") { // every written line (changed or not) is real progress through the resume
        run.lines = (run.lines || 0) + 1;
        if (run.lines > expected) expected = run.lines + 4;
        const base = Math.max(36, run.pct);
        aimPct(Math.min(CEIL.write, base + (CEIL.write - base) * (run.lines / expected)));
      }
    }
  };

  run.finish = (items, doneText) => {
    if (!streaming || liveCount === 0) return run.reveal(items, doneText);
    return new Promise((resolve) => {
      clearInterval(tick);
      feed.replaceChildren(...items.map(tailorFeedItem));
      feedHead.textContent = `Changes · ${items.length}`;
      feedHead.classList.toggle("hidden", !items.length);
      sub.textContent = items.length ? "Everything updated and verified." : "";
      setStage(steps.length - 1, doneText);
      setPct(100);
      ring.classList.add("done");
      run.timers.push(setTimeout(resolve, 750));
    });
  };

  run.reveal = (items, doneText) =>
    new Promise((resolve) => {
      clearInterval(tick);
      setStage(Math.max(run.stage, steps.length - 2));
      sub.textContent = items.length ? "Here's what changed." : "";
      const show = items.slice(0, 8);
      const from = run.pct;
      const gap = 420;
      show.forEach((it, i) =>
        run.timers.push(setTimeout(() => {
          feedHead.textContent = `Changes · ${i + 1 === show.length ? items.length : i + 1}`;
          feedHead.classList.remove("hidden");
          feed.prepend(tailorFeedItem(it));
          setPct(from + ((96 - from) * (i + 1)) / show.length);
        }, gap * (i + 1))),
      );
      const end = gap * (show.length + 1);
      run.timers.push(setTimeout(() => { setStage(steps.length - 1); setPct(100); }, end));
      run.timers.push(setTimeout(() => { title.textContent = doneText; ring.classList.add("done"); }, end + 600));
      run.timers.push(setTimeout(resolve, end + 1500));
    });

  /* A "Quick check" line (fit check): ok true = ✓, false = ✗, null = worth a look. Shown top to bottom. */
  let checkCount = 0;
  run.check = (it) => {
    if (!node.isConnected) return;
    checkCount++;
    const kind = it.ok === true ? "add" : it.ok === false ? "rm" : "up";
    feed.append(h(
      "div",
      { class: "tr-it" },
      h("span", { class: `tr-sym ${kind}`, "aria-label": it.ok === true ? "Fits" : it.ok === false ? "Doesn't fit" : "Check" }, it.ok === true ? "✓" : it.ok === false ? "✗" : "!"),
      h("div", { class: "min0 grow" }, h("p", { class: "tr-txt" }, h("strong", { text: it.text })), h("span", { class: "tr-where", text: it.where })),
    ));
    feedHead.textContent = `Quick check · ${checkCount}`;
    feedHead.classList.remove("hidden");
  };

  run.fail = () => {
    stop();
    if (lastActStatus === 402) { // short of sparks: nothing failed, "Not enough sparks" was asked; back to where they were
      (opts.onBack || (() => { state.tailorRun = null; renderJob(); }))();
      return;
    }
    ring.classList.add("fail");
    title.textContent = opts.failTitle || "Couldn't tailor this time";
    sub.textContent = opts.failSub || "Your main resume is unchanged.";
    dots.classList.add("hidden");
    errSpot.append(h("button", { type: "button", class: "sec-btn full", onclick: opts.onBack || (() => { state.tailorRun = null; renderJob(); }) }, icon("arrow-left"), "Back"));
  };
  return run;
}

function computeTailorDiff(master, t) {
  const out = [];
  const add = (key, section, sub, before, after) => {
    if (tNorm(before) !== tNorm(after)) out.push({ key, section, sub, before: before || "", after: after || "" });
  };
  const m = master;
  add("headline", "Headline", "Top title", m?.headline || "", t.headline || "");
  add("summary", "Summary", "Top intro", m?.summary || "", t.summary || "");
  const used = new Set();
  (t.experience || []).forEach((e, i) => {
    let idx = (m?.experience || []).findIndex((x, k) => !used.has(k) && !!e.company && tNorm(x.company) === tNorm(e.company));
    if (idx < 0 && m?.experience?.[i] && !used.has(i)) idx = i;
    if (idx >= 0) used.add(idx);
    const before = idx >= 0 ? (m.experience[idx].bullets || []) : [];
    const cur = e.bullets || [];
    for (let b = 0; b < Math.max(before.length, cur.length); b++) {
      add(`exp-${i}-${b}`, `${e.company || e.title || "Role"} · Bullet ${b + 1}`, "Experience", before[b] || "", cur[b] || "");
    }
  });
  const usedP = new Set();
  (t.projects || []).forEach((p, i) => {
    let idx = (m?.projects || []).findIndex((x, k) => !usedP.has(k) && tNorm(x.name) === tNorm(p.name));
    if (idx < 0 && m?.projects?.[i] && !usedP.has(i)) idx = i;
    if (idx >= 0) usedP.add(idx);
    const before = idx >= 0 ? (m.projects[idx].bullets || []) : [];
    const cur = p.bullets || [];
    for (let b = 0; b < Math.max(before.length, cur.length); b++) {
      add(`proj-${i}-${b}`, `${p.name || "Project"} · Bullet ${b + 1}`, "Project", before[b] || "", cur[b] || "");
    }
  });
  if (m) add("skills", "Skills", "Skills block", tFlatSkills(m).join(", "), tFlatSkills(t).join(", "));
  return out;
}

function describeTailorChange(c, keywords) {
  const added = (keywords || []).filter((k) => tHasKw(c.after, k) && !tHasKw(c.before, k));
  if (!c.before.trim()) return { chip: "Added", note: added.length ? `Brings in ${added.join(", ")}.` : "New line from your own experience." };
  if (!c.after.trim()) return { chip: "Removed", note: "Less relevant here, so it made room for what is." };
  if (c.key === "skills" && tNorm(c.before.split(", ").sort().join()) === tNorm(c.after.split(", ").sort().join())) {
    return { chip: "Reordered", note: "The job's must-haves moved to the front." };
  }
  if (added.length) return { chip: `+${added.length} keyword${added.length > 1 ? "s" : ""}`, note: added.join(", ") };
  return { chip: "Reworded", note: "Same facts, in this job's language." };
}

function readFixStore(key) {
  try {
    const arr = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function getFixDoneSet(jobId) {
  return new Set([...readFixStore(`applyalter:fix-done:${jobId}`), ...readFixStore(`applyalter:not-mine:${jobId}`)]);
}

function isFixesApplied(jobId) {
  try {
    return localStorage.getItem(`applyalter:fixes-applied:${jobId}`) === "1";
  } catch {
    return false;
  }
}

function markFixesApplied(jobId) {
  try {
    localStorage.setItem(`applyalter:fixes-applied:${jobId}`, "1");
  } catch {
    /* ignore */
  }
}

function isStrongerDone(jobId) {
  try {
    return localStorage.getItem(`applyalter:stronger-done:${jobId}`) === "1";
  } catch {
    return false;
  }
}

function markStrongerDone(jobId) {
  try {
    localStorage.setItem(`applyalter:stronger-done:${jobId}`, "1");
  } catch {
    /* ignore */
  }
}

function markFixDone(jobId, keys) {
  if (!keys || !keys.length) return;
  const k = `applyalter:fix-done:${jobId}`;
  const merged = [...new Set([...readFixStore(k), ...keys])];
  try {
    localStorage.setItem(k, JSON.stringify(merged));
  } catch {
    /* ignore */
  }
}

function buildFixSteps(resume, issues, doneSet = new Set(), jobMissing = []) {
  const jobs = (resume.experience || []).map((e) => e.company || e.title).filter(Boolean);
  const at = (where) => where.join(", ");
  const countableRx = /\b(dashboards?|pages?|screens?|templates?|components?|modules?|features?|apis?|endpoints?|clients?|brands?|users?|students?|customers?|projects?|apps?|websites?|reports?|tests?|bugs?)\b/i;
  const steps = [];
  const isDone = (key, rawName) =>
    doneSet.has(key) ||
    (rawName ? doneSet.has(String(rawName).toLowerCase()) || doneSet.has(key.toLowerCase()) : false);

  for (const it of (issues || []).filter((x) => x.fix === "user")) {
    const name = it.items?.[0] || "this job";
    if (it.id === "role_empty" || it.id === "role_thin") {
      const key = `${it.id}:${name}`;
      if (isDone(key)) continue;
      steps.push({
        key,
        kind: "must",
        q: it.id === "role_empty" ? `What did you mainly do at ${name}?` : `One more thing you did at ${name}?`,
        why: it.id === "role_empty" ? 'It has no lines. A job with nothing under it reads as "did nothing there".' : "Every job needs at least 2 lines.",
        chips: ["Built UI screens", "Fixed bugs and UI issues", "Landing / marketing pages", "Worked on an existing product", "Built APIs / backend"],
        multi: true,
        fact: (p, own) => `At ${name} I: ${[...p, own].filter(Boolean).join("; ")}. Write 2-3 lines under ${name} from exactly this.`,
      });
    } else if (it.id === "skill_no_proof") {
      for (const sk of (it.items || []).slice(0, 4)) {
        const key = `proof:${sk}`;
        if (isDone(key)) continue;
        steps.push({
          key,
          kind: it.severity === "low" ? "opt" : "must",
          q: `Where did you use ${sk}?`,
          why: "It's in Skills, but no line says where. Interviewers ask.",
          chips: [...jobs, "Side project"],
          multi: true,
          no: "Don't know it · remove",
          fact: (p, own) => `I used ${sk} at ${at([...p, own].filter(Boolean))}. Mention it in a line there.`,
          noFact: `Remove ${sk} from Skills.`,
        });
      }
    } else if (it.id === "no_numbers") {
      const key = `num:${name}`;
      if (isDone(key)) continue;
      const role = (resume.experience || []).find((e) => (e.company || e.title) === name);
      const hit = role?.bullets?.map((b) => b.match(countableRx)?.[1]).find(Boolean);
      const noun = hit ? (hit.toLowerCase().endsWith("s") ? hit.toLowerCase() : `${hit.toLowerCase()}s`) : "";
      steps.push({
        key,
        kind: "opt",
        q: noun ? `About how many ${noun} at ${name}?` : `Something you can count at ${name}?`,
        why: "Optional. One real number makes a line far more believable. A rough number is fine.",
        chips: noun ? ["3", "5+", "10+", "20+", "50+"] : [],
        no: "Not sure",
        fact: (p, own) => (noun && p[0] ? `At ${name}: about ${p[0]} ${noun}${own ? ` (${own})` : ""}.` : `At ${name}: ${own}.`) + " Put this number in the matching line.",
      });
    }
  }

  const companyChips = jobs.map((j) => `Yes, at ${j}`);
  const fromYes = (p) => p.map((x) => x.replace(/^Yes, at /, ""));
  const askedSkills = new Set();
  for (const sk of tUniq([...(resume.notes?.not_claimed || []), ...(jobMissing || [])])) {
    const cleanLower = sk.toLowerCase();
    if (askedSkills.has(cleanLower)) continue;
    askedSkills.add(cleanLower);
    const key = `skill:${sk}`;
    if (isDone(key, sk)) continue;
    steps.push({
      key,
      kind: "job",
      q: `Have you used ${sk}?`,
      why: "The job asks for it. Only say yes if you have.",
      chips: [...companyChips, "Yes, in a side project"],
      multi: true,
      no: "No",
      fact: (p, own) => `I have used ${sk} at ${at([...fromYes(p), own].filter(Boolean))}. Add it to Skills and to a line there.`,
    });
  }
  for (const w of tUniq(resume.notes?.not_shown || [])) {
    const key = `work:${w}`;
    if (isDone(key, w)) continue;
    steps.push({
      key,
      kind: "job",
      q: `Have you done this: ${w.charAt(0).toLowerCase()}${w.slice(1)}?`,
      why: "The job asks for it. Tap where, or add a few words on what it was.",
      chips: companyChips,
      multi: true,
      no: "No",
      fact: (p, own) => `I have done "${w}" at ${at(fromYes(p))}${own ? `: ${own}` : ""}. Write it in my own terms under that job, not copied from the job post.`,
    });
  }

  const order = { must: 0, job: 1, opt: 2 };
  return steps.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 10);
}

async function refineJobResume(jobId, note, btn, errSpot, onSuccess, used = null) {
  await act(
    btn,
    "Updating…",
    async () => {
      const res = await api(`/api/jobs/${jobId}/resume/refine`, {
        method: "POST",
        body: { updates: { custom_notes: note }, save_to_master: false },
      });
      if (typeof onSuccess === "function") onSuccess();
      if (isOpenJob(jobId)) {
        const ta = state.job.tailor_audit || {};
        state.job = {
          ...state.job,
          tailored_resume: res.tailored_resume,
          ...(res.master_resume !== undefined && { master_resume: res.master_resume }),
          tailor_audit: {
            session_id: ta.session_id ?? null,
            consumed: true,
            audit: ta.audit ?? null,
            coverage: res.coverage ?? ta.coverage ?? null,
            issues: res.issues ?? ta.issues ?? [],
            refinements_left: res.refinements_left ?? 0,
          },
        };
      }
      try {
        await refreshOpenJob(jobId);
      } catch {
        /* keep inline refine result if background reload fails */
      }
      if (!isOpenJob(jobId)) return toast("Resume updated. It's saved in Jobs.");
      // Keep the open tab and the view settings. The answers that just went into the resume (`used`: "fix" or
      // "strong") start fresh: kept, they made every later page change ask "what you typed will be lost".
      // Answers not sent yet (the other tab, or both after "Fix all") stay.
      const prev = state.tailor || {};
      state.tailor = {
        ...freshTailor(), rtab: prev.rtab, repFilter: prev.repFilter,
        ...(prev.fix && used !== "fix" && { fix: prev.fix }),
        ...(prev.strong && used !== "strong" && { strong: prev.strong }),
      };
      renderJob();
      toast(res.master_updated ? "Resume updated & added to Master Resume" : "Resume updated");
    },
    errSpot,
    ["Applying verified facts", "Updating resume lines", "Recalculating proven match"],
  );
}

let tailorSaveTimer = null;
function scheduleTailorSave(jobId) {
  const ts = state.tailor || (state.tailor = freshTailor());
  ts.saveStatus = "saving";
  const saveEl = document.getElementById("tailor-save-state");
  if (saveEl) saveEl.textContent = "· Saving…";
  clearTimeout(tailorSaveTimer);
  tailorSaveTimer = setTimeout(async () => {
    if (!state.job || state.job.id !== jobId || !state.job.tailored_resume) return;
    try {
      const res = await api(`/api/jobs/${jobId}/resume`, { method: "PUT", body: state.job.tailored_resume });
      if (state.job && state.job.id === jobId) {
        if (res?.tailored_resume) state.job.tailored_resume = res.tailored_resume;
        state.job.tailor_audit = {
          ...(state.job.tailor_audit || {}),
          ...(res?.coverage !== undefined && { coverage: res.coverage }),
          ...(res?.issues !== undefined && { issues: res.issues }),
        };
        ts.saveStatus = "saved";
        if (document.activeElement?.closest?.(".tailor-sheet")) {
          const el = document.getElementById("tailor-save-state");
          if (el) el.textContent = "· Saved";
        } else {
          renderJob();
        }
      }
    } catch {
      ts.saveStatus = "error";
      const el = document.getElementById("tailor-save-state");
      if (el) el.textContent = "· Save failed";
    }
  }, 700);
}

function makeEditable(tag, className, value, label, onCommit, renderNodes) {
  const el = h(
    tag,
    { class: `${className ? `${className} ` : ""}ed-field`, role: "textbox", "aria-label": label, contentEditable: "true" },
    ...(renderNodes || [value || ""]),
  );
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      el.blur();
    }
  });
  el.addEventListener("blur", () => {
    const next = (el.innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (next !== String(value || "").trim()) onCommit(next);
  });
  return el;
}

function renderTailorSheet(r, jobId) {
  const contact = [r.contact?.location, r.contact?.email, r.contact?.phone, ...(r.contact?.links || [])].filter(Boolean).join(" · ");
  const editBullet = (listKey, idx, bIdx) => (val) => {
    const list = state.job?.tailored_resume?.[listKey]?.[idx]?.bullets;
    if (!Array.isArray(list)) return;
    if (val) list[bIdx] = val;
    else list.splice(bIdx, 1);
    scheduleTailorSave(jobId);
  };
  return h(
    "div",
    { class: "tailor-sheet" },
    h(
      "div",
      { class: "min0" },
      makeEditable("div", "tailor-sheet-h", r.name || "Resume", "Name", (v) => {
        if (state.job?.tailored_resume) { state.job.tailored_resume.name = v; scheduleTailorSave(jobId); }
      }),
      r.headline !== undefined
        ? makeEditable("div", "tailor-sheet-sub", r.headline || "", "Headline", (v) => {
            if (state.job?.tailored_resume) { state.job.tailored_resume.headline = v; scheduleTailorSave(jobId); }
          })
        : null,
    ),
    contact ? h("div", { class: "tailor-sheet-meta", text: contact }) : null,
    r.summary !== undefined
      ? h(
          "div",
          null,
          h("div", { class: "tailor-sec-h", text: "Summary" }),
          makeEditable("p", "", r.summary || "", "Summary", (v) => {
            if (state.job?.tailored_resume) { state.job.tailored_resume.summary = v; scheduleTailorSave(jobId); }
          }),
        )
      : null,
    (r.experience || []).length
      ? h(
          "div",
          null,
          h("div", { class: "tailor-sec-h", text: "Experience" }),
          ...(r.experience || []).map((e, i) =>
            h(
              "div",
              { style: "margin-top:5px" },
              h("p", { style: "margin:0;font-weight:700" }, `${e.title || ""}${e.company ? ` · ${e.company}` : ""}${e.start || e.end ? ` (${[e.start, e.end].filter(Boolean).join(" – ")})` : ""}`),
              (e.bullets || []).length
                ? h(
                    "ul",
                    null,
                    ...(e.bullets || []).map((b, bi) =>
                      h("li", null, makeEditable("span", "", b, `${e.company || "Role"} bullet ${bi + 1}`, editBullet("experience", i, bi))),
                    ),
                  )
                : null,
            ),
          ),
        )
      : null,
    (r.projects || []).length
      ? h(
          "div",
          null,
          h("div", { class: "tailor-sec-h", text: "Projects" }),
          ...(r.projects || []).map((p, i) =>
            h(
              "div",
              { style: "margin-top:5px" },
              h("p", { style: "margin:0;font-weight:700" }, `${p.name || ""}${(p.tech || []).length ? ` · ${p.tech.join(", ")}` : ""}`),
              (p.bullets || []).length
                ? h(
                    "ul",
                    null,
                    ...(p.bullets || []).map((b, bi) =>
                      h("li", null, makeEditable("span", "", b, `${p.name || "Project"} bullet ${bi + 1}`, editBullet("projects", i, bi))),
                    ),
                  )
                : null,
            ),
          ),
        )
      : null,
    (r.skills || []).length
      ? h(
          "div",
          null,
          h("div", { class: "tailor-sec-h", text: "Skills" }),
          ...(r.skills || []).map((g, gi) =>
            h(
              "div",
              { style: "margin-top:3px" },
              g.group ? h("strong", { text: `${g.group}: ` }) : null,
              makeEditable(
                "span",
                "",
                (g.items || []).join(" · "),
                `${g.group || "Skills"} list`,
                (v) => {
                  if (state.job?.tailored_resume?.skills?.[gi]) {
                    state.job.tailored_resume.skills[gi].items = v.split(/\s*[·,]\s*/).filter(Boolean);
                    scheduleTailorSave(jobId);
                  }
                },
              ),
            ),
          ),
        )
      : null,
    (r.education || []).length
      ? h("div", null, h("div", { class: "tailor-sec-h", text: "Education" }), ...(r.education || []).map((e) => h("p", { style: "margin:3px 0 0", text: [e.degree, e.school, e.year].filter(Boolean).join(" · ") })))
      : null,
  );
}

/* ---- Fix tab: the steps are built from the resume check, so they show at once. One open step at a time; answers
   are kept here and sent in one update at the end. "Fix both/all" applies the AI fixes right away. */
function renderFixTab(j, r, issues) {
  const ts = state.tailor || (state.tailor = freshTailor());
  const fx = ts.fix;
  const doneSet = getFixDoneSet(j.id);
  // Once the questions were answered and sent, they don't come back; the fixes the AI can make still show while
  // the rule check finds them (before, one round of answers hid those too, and the tab said "nothing to fix").
  const steps = isFixesApplied(j.id) ? [] : buildFixSteps(r, issues, doneSet, j.tailored_match?.missing || j.missing || []);
  const autos = (issues || []).filter((x) => x.fix === "ai" && !doneSet.has(`auto:${x.title}`) && (!x.id || !doneSet.has(`auto-id:${x.id}`)));
  if (!autos.length && !steps.length) {
    const done = emptyState("circle-check", "Nothing a recruiter would question", "Every job has its own lines, every skill has proof, and the years add up.");
    done.classList.add("empty-good");
    return [done];
  }
  const errSpot = h("div");
  const kindMeta = { must: "Must fix", job: "Job asks", opt: "Optional" };
  const touched = (s) => fx.ans[s.key] !== undefined || !!(fx.own[s.key] || "").trim();
  const answered = steps.filter((s) => (fx.ans[s.key] === "no" ? !!s.noFact : (Array.isArray(fx.ans[s.key]) && fx.ans[s.key].length > 0) || !!(fx.own[s.key] || "").trim()));
  const doneN = steps.filter(touched).length;
  if (steps.length && doneN === steps.length) fx.finished = true;
  if (fx.i >= steps.length) fx.i = Math.max(0, steps.length - 1);
  const nextOpen = () => {
    const after = steps.findIndex((x, k) => k > fx.i && !touched(x));
    const any = steps.findIndex((x) => !touched(x));
    if (after >= 0) fx.i = after;
    else if (any >= 0) fx.i = any;
    else fx.finished = true;
    renderJob();
  };
  const nodes = [];

  // Same head as the Stronger tab: where you are, how many are done, one thin bar.
  if (steps.length) {
    nodes.push(h("div", { class: "fx-head" },
      h("div", { class: "fx-head-row" },
        h("strong", { text: fx.finished ? "All questions seen" : `Question ${fx.i + 1} of ${steps.length}` }),
        h("span", { text: `${doneN} done` })),
      h("span", { class: "rt-meter", "aria-hidden": "true" }, h("i", { style: `width:${Math.round((100 * doneN) / steps.length)}%` }))));
  }

  if (autos.length) {
    const fixAllBtn = h("button", { type: "button", class: "rt-go fx-go" }, autos.length === 1 ? "Fix it" : autos.length === 2 ? "Fix both" : "Fix all");
    fixAllBtn.addEventListener("click", () => {
      const note = [
        "Fix these resume problems using ONLY facts already in the resume or master resume. Never invent a tool, number or duty, and never move a line to a different job:",
        ...autos.map((it) => `- ${it.title}. ${it.detail || ""}${it.items?.length ? ` (${it.items.slice(0, 5).join("; ")})` : ""}`),
      ].join("\n");
      refineJobResume(j.id, note, fixAllBtn, errSpot, () => markFixDone(j.id, autos.flatMap((it) => [`auto:${it.title}`, ...(it.id ? [`auto-id:${it.id}`] : [])])));
    });
    nodes.push(
      h(
        "div",
        { class: "rt-auto" },
        h("span", { class: "rt-auto-ic" }, icon("sparkles")),
        h("div", { class: "min0 grow" }, h("strong", { text: `${autos.length} ${autos.length === 1 ? "fix" : "fixes"} we can do for you` }), h("span", { text: autos.map((x) => x.title).join(" · ") })),
        fixAllBtn,
      ),
    );
  }

  const s = steps[fx.i];
  if (steps.length && fx.finished) {
    const refinementsLeft = j.tailor_audit?.refinements_left ?? 3;
    const n = answered.length + (fx.extra.trim() ? 1 : 0);
    const extraIn = h("input", { type: "text", maxlength: "600", value: fx.extra, placeholder: "Anything else to add? (optional)" });
    const updateBtn = h("button", { type: "button", class: "rt-save", disabled: !n }, n ? `Update resume · ${n} change${n > 1 ? "s" : ""} · ${refinementsLeft > 0 ? "free" : "uses sparks"}` : "Nothing to update");
    extraIn.addEventListener("input", (e) => {
      fx.extra = e.target.value;
      const m = answered.length + (fx.extra.trim() ? 1 : 0);
      updateBtn.disabled = !m;
    });
    updateBtn.addEventListener("click", () => {
      const facts = steps
        .map((st) => {
          const v = fx.ans[st.key];
          if (v === "no") return st.noFact || "";
          if (v === "skip") return "";
          const p = Array.isArray(v) ? v : [];
          const o = (fx.own[st.key] || "").trim();
          return p.length || o ? st.fact(p, o) : "";
        })
        .filter(Boolean);
      const lines = [];
      if (facts.length) lines.push("The candidate's own answers (true facts; use them exactly, under the right job):", ...facts.map((f) => `- ${f}`));
      if (fx.extra.trim()) lines.push(`Also add, from the candidate: ${fx.extra.trim()}`);
      const keys = answered.flatMap((st) => {
        const out = [st.key, st.key.toLowerCase()];
        if (st.key.startsWith("skill:") || st.key.startsWith("work:")) out.push(st.key.split(":").slice(1).join(":").toLowerCase());
        return out;
      });
      if (lines.length) refineJobResume(j.id, lines.join("\n"), updateBtn, errSpot, () => { markFixDone(j.id, keys); markFixesApplied(j.id); }, "fix");
    });
    nodes.push(
      h(
        "div",
        { class: "rt-step cur" },
        h("p", { class: "rt-q", text: "Ready to update your resume" }),
        h("p", { class: "rt-why", text: answered.length ? `${answered.length} answer${answered.length > 1 ? "s" : ""} go into your resume. You see every changed line after.` : "You skipped every question. Add something below, or go back." }),
        h("div", { class: "rt-inp" }, extraIn),
        h("div", { class: "rt-acts" }, h("button", { type: "button", class: "rt-skip", onclick: () => { fx.finished = false; fx.i = steps.length - 1; renderJob(); } }, "Back"), updateBtn),
      ),
    );
  } else if (s) {
    const a = fx.ans[s.key];
    const picked = Array.isArray(a) ? a : [];
    const ownIn = h("input", { type: "text", maxlength: "300", value: fx.own[s.key] || "", placeholder: "Add a few words (optional)" });
    const saveBtn = h("button", { type: "button", class: "rt-save", disabled: !picked.length && !(fx.own[s.key] || "").trim() }, "Save");
    ownIn.addEventListener("input", (e) => {
      fx.own[s.key] = e.target.value;
      saveBtn.disabled = !picked.length && !e.target.value.trim();
    });
    ownIn.addEventListener("keydown", (e) => { if (e.key === "Enter" && !saveBtn.disabled) nextOpen(); });
    saveBtn.addEventListener("click", nextOpen);
    const togglePick = (c) => {
      const cur = Array.isArray(fx.ans[s.key]) ? fx.ans[s.key] : [];
      const next = s.multi ? (cur.includes(c) ? cur.filter((v) => v !== c) : [...cur, c]) : [c];
      if (next.length) fx.ans[s.key] = next;
      else delete fx.ans[s.key];
      renderJob();
    };
    nodes.push(
      h(
        "div",
        { class: "rt-step cur" },
        h("span", { class: `rt-kind fx-kind ${s.kind}`, text: kindMeta[s.kind] }),
        h("p", { class: "rt-q", text: s.q }),
        h("p", { class: "rt-why", text: s.why }),
        s.chips.length
          ? h("div", { class: "rt-chips" }, ...s.chips.map((c) => h("button", { type: "button", class: picked.includes(c) ? "on" : "", "aria-pressed": picked.includes(c) ? "true" : "false", onclick: () => togglePick(c) }, c)))
          : null,
        h("div", { class: "rt-inp" }, ownIn),
        h(
          "div",
          { class: "rt-acts" },
          h("button", { type: "button", class: "rt-skip", onclick: () => { fx.ans[s.key] = s.no ? "no" : "skip"; nextOpen(); } }, s.no || "Skip"),
          saveBtn,
        ),
      ),
    );
  }

  // Up next: open ones first, only a few at a time (a list of ten questions under the one you're on is a wall).
  const allOthers = steps.map((x, k) => ({ x, k })).filter(({ k }) => fx.finished || k !== fx.i);
  const ordered = [...allOthers.filter(({ x }) => !touched(x)), ...allOthers.filter(({ x }) => touched(x))];
  const LIMIT = 3;
  const others = fx.showAll ? ordered : ordered.slice(0, LIMIT);
  if (others.length) {
    nodes.push(h("p", { class: "rt-lab", text: fx.finished ? "Your answers" : "Up next" }));
    nodes.push(
      h(
        "div",
        { class: "rt-list fx-list" },
        ...others.map(({ x, k }) => {
          const done = touched(x);
          return h(
            "button",
            { type: "button", class: `rt-mini${done ? " done" : ""}`, onclick: () => { fx.finished = false; fx.i = k; renderJob(); } },
            h("span", { class: `rt-dot${done ? " ok" : ""}` }, done ? icon("check") : null),
            h("span", { class: "rt-mini-t", text: x.q }),
            done ? null : h("span", { class: `rt-mini-k fx-k ${x.kind}`, text: kindMeta[x.kind] }),
          );
        }),
        ordered.length > LIMIT
          ? h("button", { type: "button", class: "fx-more", onclick: () => { fx.showAll = !fx.showAll; renderJob(); } },
            fx.showAll ? "Show less" : `Show all ${ordered.length}`, icon(fx.showAll ? "chevron-up" : "chevron-down"))
          : null,
      ),
    );
  }
  nodes.push(errSpot);
  return nodes;
}

/* The Stronger questions load in the background once a resume is tailored, so the tab opens ready. Once per job. */
function prefetchStronger(j, st) {
  if (isStrongerDone(j.id) || Array.isArray(st.qs) || st.loading || st.err) return;
  st.loading = true;
  const jobId = j.id;
  api(`/api/jobs/${jobId}/resume/questions`, { method: "POST" })
    .then((res) => {
      st.qs = res.questions || [];
      st.i = 0;
      if (!st.qs.length) markStrongerDone(jobId);
    })
    .catch((e) => { st.err = userMessage(e); })
    .finally(() => {
      st.loading = false;
      if (state.job?.id === jobId && state.tab === "resume" && state.tailor?.strong === st && state.tailor.rtab === "stronger") renderJob();
    });
}

/* ---- Stronger tab: one question at a time, the line it becomes shown live; all answers go in one update. */
function renderStrongerTab(j) {
  const ts = state.tailor || (state.tailor = freshTailor());
  const st = ts.strong;
  const errSpot = h("div");

  if (isStrongerDone(j.id)) {
    const done = emptyState(
      "circle-check",
      "Your real numbers are added",
      "Your own impact is written into each job.",
      h("button", { type: "button", class: "sec-btn sm", onclick: () => { try { localStorage.removeItem(`applyalter:stronger-done:${j.id}`); } catch { /* ignore */ } st.qs = null; st.ans = {}; st.i = 0; st.err = null; renderJob(); } }, "Add more"),
    );
    done.classList.add("empty-good");
    return [done];
  }
  if (st.err) {
    return [emptyState("circle-alert", "Couldn't load the questions", st.err, h("button", { type: "button", class: "sec-btn sm", onclick: () => { st.err = null; renderJob(); } }, "Try again"))];
  }
  if (!Array.isArray(st.qs)) {
    return [h("div", { class: "rt-step cur rt-skel", "aria-busy": "true" }, h("p", { class: "rt-why", text: "Getting your questions…" }), h("i"), h("i"), h("i", { class: "short" }))];
  }

  const OWN = "__own";
  const NS = "__ns";
  const qs = st.qs;
  if (st.i >= qs.length) st.i = qs.length - 1;
  const getAns = (k) => st.ans[k] || { picks: [], own: "", f: "", fOwn: "" };
  const mainDone = (a) => a.picks.length > 0 && (!a.picks.includes(OWN) || !!a.own.trim());
  const followText = (a) => (a.f === OWN ? a.fOwn.trim() : a.f === NS ? "" : a.f);
  const linesFor = (q, a) => {
    if (!mainDone(a) || a.picks.includes(NS)) return [];
    const f = followText(a);
    const out = a.picks.filter((p) => p !== OWN).map((p) => {
      const opt = (q.options || []).find((x) => x.label === p);
      const line = opt?.line || p;
      return line.includes("{f}") ? line.replace(/\s*\{f\}\s*/, f ? ` ${f} ` : " ").replace(/\s+/g, " ").trim() : line;
    });
    if (a.picks.includes(OWN) && a.own.trim()) out.push(`In your words: "${a.own.trim()}${f ? ` · ${f}` : ""}"`);
    return out;
  };
  const ready = qs.flatMap((q, k) => linesFor(q, getAns(k)).map((line) => ({ job: q.job, q: q.q, line })));
  const seen = (k) => st.ans[k] !== undefined;

  const k = st.i;
  const q = qs[k];
  const a = getAns(k);
  const setA = (patch) => { st.ans[k] = { ...a, ...patch }; };
  const toggleOpt = (v) => {
    const cur = a.picks.filter((p) => p !== NS);
    if (v === NS) setA({ picks: a.picks.includes(NS) ? [] : [NS], f: "", fOwn: "" });
    else if (q.multi || v === OWN) setA({ picks: cur.includes(v) ? cur.filter((p) => p !== v) : [...cur, v] });
    else setA({ picks: cur.includes(v) ? cur.filter((p) => p !== v) : [v], f: "", fOwn: "" });
    renderJob();
  };
  const isLast = qs.every((_, n) => n === k || seen(n));
  const goNext = () => {
    const after = qs.findIndex((_, n) => n > k && !seen(n));
    const any = qs.findIndex((_, n) => !seen(n));
    st.i = after >= 0 ? after : any >= 0 ? any : k;
    renderJob();
  };

  const ownIn = a.picks.includes(OWN) ? h("input", { type: "text", maxlength: "160", value: a.own, placeholder: "e.g. built payments flow" }) : null;
  const showFollow = !!q.follow && !q.multi && mainDone(a) && !a.picks.includes(NS) && !a.picks.includes(OWN);
  const preview = linesFor(q, a);

  const saveBtn = isLast
    ? h("button", { type: "button", class: "rt-save" }, ready.length ? `Add ${ready.length} line${ready.length > 1 ? "s" : ""} to resume` : "Done")
    : h("button", { type: "button", class: "rt-save", disabled: !mainDone(a) }, "Save");
  if (ownIn) {
    ownIn.addEventListener("input", (e) => {
      const nextA = { ...getAns(k), own: e.target.value };
      st.ans[k] = nextA;
      if (!isLast) {
        saveBtn.disabled = !mainDone(nextA);
      } else {
        const nextReady = qs.flatMap((qq, idx) => linesFor(qq, idx === k ? nextA : getAns(idx)));
        saveBtn.textContent = nextReady.length ? `Add ${nextReady.length} line${nextReady.length > 1 ? "s" : ""} to resume` : "Done";
      }
    });
  }
  saveBtn.addEventListener("click", () => {
    if (!isLast) { if (!seen(k)) st.ans[k] = a; goNext(); return; }
    if (!ready.length) { markStrongerDone(j.id); renderJob(); return; }
    const facts = ready.map((x) => (x.line.startsWith("In your words:") ? `- At ${x.job}: ${x.q} ${x.line.replace("In your words: ", "")}` : `- At ${x.job}: ${x.line}`));
    const note = "The candidate confirmed these facts about their own work. Write each in as a strong, honest bullet under that job (rewrite the wording to fit; keep their meaning; add no numbers they didn't give):\n" + facts.join("\n");
    refineJobResume(j.id, note, saveBtn, errSpot, () => markStrongerDone(j.id), "strong");
  });

  const nodes = [
    h(
      "div",
      { class: "rt-qhead" },
      h("strong", { text: `Question ${k + 1} of ${qs.length}` }),
      h("span", { class: "rt-dots", "aria-hidden": "true" }, ...qs.map((_, n) => h("i", { class: n === k ? "on" : mainDone(getAns(n)) ? "ok" : "" }))),
      h("span", { class: "rt-free", text: "Free" }),
    ),
    h(
      "div",
      { class: "rt-step cur" },
      h("p", { class: "rt-q", text: q.q }),
      q.job ? h("p", { class: "rt-line" }, h("b", { text: "Your work at" }), q.job) : null,
      h(
        "div",
        { class: "rt-chips" },
        ...(q.options || []).map((o) => h("button", { type: "button", class: a.picks.includes(o.label) ? "on" : "", "aria-pressed": a.picks.includes(o.label) ? "true" : "false", onclick: () => toggleOpt(o.label) }, o.label)),
        h("button", { type: "button", class: a.picks.includes(OWN) ? "on" : "", onclick: () => toggleOpt(OWN) }, "In my words"),
        h("button", { type: "button", class: a.picks.includes(NS) ? "on" : "", onclick: () => toggleOpt(NS) }, "Not sure"),
      ),
      ownIn ? h("div", { class: "rt-inp" }, ownIn) : null,
      showFollow
        ? h(
            "div",
            { class: "rt-follow" },
            h("p", { class: "rt-why", text: q.follow.q }),
            h("div", { class: "rt-chips" }, ...(q.follow.options || []).map((o) => h("button", { type: "button", class: a.f === o.label ? "on" : "", onclick: () => { setA({ f: a.f === o.label ? "" : o.label }); renderJob(); } }, o.label))),
          )
        : null,
      preview.length ? h("p", { class: "rt-prev" }, h("b", { text: "Becomes" }), preview.join(" ")) : null,
      h("div", { class: "rt-acts" }, h("button", { type: "button", class: "rt-skip", onclick: () => { if (!seen(k)) st.ans[k] = { picks: [NS], own: "", f: "", fOwn: "" }; if (isLast) renderJob(); else goNext(); } }, "Skip"), saveBtn),
    ),
  ];
  const others = qs.map((x, n) => ({ x, n })).filter(({ n }) => n !== k);
  if (others.length) {
    nodes.push(h("p", { class: "rt-lab", text: "Next" }));
    nodes.push(
      h(
        "div",
        { class: "rt-list" },
        ...others.map(({ x, n }) => {
          const done = mainDone(getAns(n));
          return h("button", { type: "button", class: `rt-mini${done ? " done" : ""}`, onclick: () => { st.i = n; renderJob(); } }, h("span", { class: `rt-dot${done ? " ok" : ""}` }, done ? icon("check") : null), h("span", { class: "rt-mini-t", text: x.q }));
        }),
      ),
    );
  }
  nodes.push(errSpot);
  return nodes;
}

function renderProjectsAssistCard(j, r) {
  const ts = state.tailor || (state.tailor = freshTailor());
  const st = ts.proj || (ts.proj = { url: "", openImport: false, repos: null, draft: null, review: null });
  const existing = Array.isArray(r.projects) ? r.projects.filter((p) => p && (p.name || (p.bullets && p.bullets.length))) : [];
  const errSpot = h("div");

  const saveUpdatedProjects = async (nextProjects, msg, triggerBtn) => {
    const updatedResume = { ...r, projects: nextProjects };
    await act(triggerBtn, "Saving…", async () => {
      const saved = await api(`/api/jobs/${j.id}/resume`, { method: "PUT", body: updatedResume });
      state.job = {
        ...state.job,
        tailored_resume: saved?.tailored_resume || updatedResume,
        tailor_audit: {
          ...(state.job.tailor_audit || {}),
          ...(saved?.coverage !== undefined && { coverage: saved.coverage }),
          ...(saved?.issues !== undefined && { issues: saved.issues }),
        },
      };
      st.draft = null;
      st.repos = null;
      st.url = "";
      st.openImport = false;
      st.review = null;
      renderJob();
      toast(msg);
    }, errSpot);
  };

  const fetchFromGithub = (urlVal, triggerBtn) => {
    const cleanUrl = String(urlVal || "").trim();
    if (!cleanUrl) {
      toast("Paste a GitHub repo or profile URL first.");
      return;
    }
    act(triggerBtn, "Fetching GitHub…", async () => {
      const res = await api(`/api/jobs/${j.id}/resume/projects-assist`, {
        method: "POST",
        body: { action: "import", github_url: cleanUrl },
      });
      if (res.kind === "profile") {
        st.repos = res.repos || [];
        st.draft = null;
        if (!st.repos.length) toast("No public repositories found for that GitHub user.");
      } else if (res.kind === "repo" && res.project) {
        st.draft = res.project;
        st.repos = null;
      }
      renderJob();
    }, errSpot, ["Reading GitHub repo & README", "Writing job-matched project bullets"]);
  };

  const showImporter = !existing.length || st.openImport;
  let importBlock = null;
  if (showImporter) {
    const urlIn = h("input", {
      type: "text",
      value: st.url || "",
      placeholder: "https://github.com/username/repo",
      "aria-label": "GitHub repository or profile URL",
    });
    urlIn.addEventListener("input", (e) => { st.url = e.target.value; });
    const fetchBtn = h("button", { type: "button", class: "pri-btn" }, "Read");
    fetchBtn.addEventListener("click", () => fetchFromGithub(st.url, fetchBtn));
    urlIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); fetchFromGithub(st.url, fetchBtn); } });

    const repoPicker = Array.isArray(st.repos) && st.repos.length
      ? h(
          "div",
          { class: "stack", style: "gap:5px" },
          h("p", { class: "group-label", text: "Pick a repository" }),
          h(
            "div",
            { class: "fix-chips" },
            ...st.repos.slice(0, 6).map((rp) => {
              const rb = h("button", { type: "button", class: "fix-chip" }, icon("globe"), `${rp.name}${rp.language ? ` · ${rp.language}` : ""}`);
              rb.addEventListener("click", () => {
                st.url = rp.url;
                fetchFromGithub(rp.url, rb);
              });
              return rb;
            }),
          ),
        )
      : null;

    let draftPreview = null;
    if (st.draft) {
      const d = st.draft;
      const addBtn = h("button", { type: "button", class: "pri-btn grow" }, icon("plus"), "Add to my resume");
      addBtn.addEventListener("click", () => {
        const nextList = [
          ...existing.filter((p) => (p.name || "").trim().toLowerCase() !== (d.name || "").trim().toLowerCase()),
          { name: d.name, link: d.link || "", tech: d.tech || [], bullets: d.bullets || [] },
        ];
        saveUpdatedProjects(nextList, `Added "${d.name}" to resume`, addBtn);
      });
      const discardBtn = h("button", { type: "button", class: "sec-btn", onclick: () => { st.draft = null; renderJob(); } }, "Discard");
      draftPreview = h(
        "div",
        { class: "proj-draft-box" },
        h("div", { class: "row between", style: "gap:6px;align-items:baseline" }, h("strong", { class: "fix-q", text: d.name }), d.link ? link(d.link, "Repo ↗", "link small") : null),
        d.summary ? h("p", { class: "small muted", style: "margin:0", text: d.summary }) : null,
        (d.tech || []).length ? h("div", { class: "chips" }, ...d.tech.map((t) => h("span", { class: "chip", text: t }))) : null,
        (d.bullets || []).length ? h("ul", { class: "ps-ul", style: "margin:2px 0 4px;font-size:12px;color:var(--fg)" }, ...d.bullets.map((b) => h("li", { text: b }))) : null,
        h("div", { class: "fix-nav" }, discardBtn, addBtn),
      );
    }

    importBlock = h(
      "div",
      { class: "stack", style: "gap:8px" },
      h("label", { class: "field" }, h("span", null, "GitHub repo or profile link"), h("div", { class: "row", style: "gap:6px" }, urlIn, fetchBtn)),
      h("p", { class: "fix-why", text: "A profile link lists your repos to pick from. ApplyAlter reads the README and stack, then writes bullets for this job." }),
      repoPicker,
      draftPreview,
    );
  }

  let reviewBlock = null;
  if (st.review && existing.length) {
    const revItems = (st.review.items || []).map((it) => {
      const canImprove = it.verdict === "needs_work" && Array.isArray(it.improved_bullets) && it.improved_bullets.length > 0;
      const applyImpBtn = canImprove ? h("button", { type: "button", class: "pri-btn sm" }, icon("check"), "Use these bullets") : null;
      if (applyImpBtn) {
        applyImpBtn.addEventListener("click", () => {
          const nextList = existing.map((p) =>
            (p.name || "").trim().toLowerCase() === (it.name || "").trim().toLowerCase()
              ? { ...p, ...(it.improved_tech?.length ? { tech: it.improved_tech } : {}), bullets: it.improved_bullets }
              : p,
          );
          saveUpdatedProjects(nextList, `Updated "${it.name}" bullets`, applyImpBtn);
        });
      }
      return h(
        "div",
        { class: "proj-draft-box" },
        h(
          "div",
          { class: "row between", style: "gap:6px;align-items:center" },
          h("strong", { class: "fix-q", text: it.name }),
          h("span", { class: `pill ${it.verdict === "strong" ? "pill-good" : "pill-warn"}`, text: it.verdict === "strong" ? "✓ Proves it" : "⚠ Can be better" }),
        ),
        it.feedback ? h("p", { class: "small muted", style: "margin:0", text: it.feedback }) : null,
        canImprove
          ? h("ul", { class: "ps-ul", style: "margin:2px 0 4px;font-size:12px;color:var(--fg)" }, ...it.improved_bullets.map((b) => h("li", { text: b })))
          : null,
        applyImpBtn,
      );
    });
    reviewBlock = h(
      "div",
      { class: "stack", style: "gap:8px" },
      st.review.summary ? h("p", { class: "small muted", style: "margin:0", text: st.review.summary }) : null,
      ...revItems,
    );
  }

  if (!existing.length) {
    return h(
      "section",
      { class: "card fix-card" },
      h("div", { class: "card-head" }, h("span", { class: "card-head-ic" }, icon("layers")), h("div", { class: "min0 grow" }, h("p", { class: "card-title", text: "Add a project from GitHub" }), h("p", { class: "muted small", text: "Real work that proves the skills this job asks for." }))),
      importBlock,
      errSpot,
    );
  }

  const reviewBtn = h("button", { type: "button", class: "pri-btn grow" }, icon("sparkles"), st.review ? "Check again" : "Check my projects for this job");
  reviewBtn.addEventListener("click", () =>
    act(reviewBtn, "Reviewing…", async () => {
      st.review = await api(`/api/jobs/${j.id}/resume/projects-assist`, { method: "POST", body: { action: "review" } });
      renderJob();
    }, errSpot, ["Reviewing your project bullets", "Checking match with this job"]),
  );
  const toggleImportBtn = h("button", { type: "button", class: "sec-btn", onclick: () => { st.openImport = !st.openImport; renderJob(); } }, icon(st.openImport ? "x" : "plus"), st.openImport ? "Close" : "Add from GitHub");

  return h(
    "section",
    { class: "card fix-card" },
    h("div", { class: "card-head" }, h("span", { class: "card-head-ic" }, icon("layers")), h("div", { class: "min0 grow" }, h("p", { class: "card-title", text: `Your projects · ${existing.length}` }), h("p", { class: "muted small", text: "See if each one proves this job's skills, or add another." }))),
    h("div", { class: "rows" }, ...existing.map((p) => h("div", { class: "lrow" }, h("strong", { text: p.name || "Project" }), (p.tech || []).length ? h("span", { class: "small muted", text: p.tech.slice(0, 5).join(" · ") }) : null))),
    h("div", { class: "fix-nav" }, toggleImportBtn, reviewBtn),
    reviewBlock,
    importBlock,
    errSpot,
  );
}

/* ---- Resume, once tailored: mirrors platform TailorResult (Status banner + Resume / Fix / Changes) */
function resumeReady(gen, err) {
  const j = state.job;
  const r = j.tailored_resume;
  const ta = j.tailor_audit || {};
  const issues = ta.issues || [];
  const cov = ta.coverage || {};
  const keywords = r.notes?.keywords_used || [];
  const changes = computeTailorDiff(j.master_resume || null, r);
  const fixDone = getFixDoneSet(j.id);
  const unresolvedIssues = issues.filter((x) => !fixDone.has(`auto:${x.title}`) && (!x.id || !fixDone.has(`auto-id:${x.id}`)));
  const serious = unresolvedIssues.filter((x) => x.severity !== "low").length;
  const raw = cov.proven_pct ?? cov.after_pct ?? null;
  const after = raw !== null && serious > 0 ? Math.min(raw, 95) : raw;
  const fixesApplied = isFixesApplied(j.id);
  const openAutos = unresolvedIssues.filter((x) => x.fix === "ai");
  const openSteps = buildFixSteps(r, issues, fixDone, j.tailored_match?.missing || j.missing || []);
  const toFix = openAutos.length + (fixesApplied ? 0 : openSteps.length);
  const editUrl = `${state.baseUrl}/jobs/${j.id}?tab=resume`;
  const ts = state.tailor || (state.tailor = freshTailor());
  const view = ["sheet", "projects"].includes(ts.view) ? ts.view : "resume";
  const go = (v) => () => { ts.view = v; renderJob(); };

  // Tailoring again costs sparks, so it is never a bare ↻ (looks like "reload"): it sits in the header's ⋯ menu,
  // which starts it for the job on screen itself (jobMoreMenu).

  const savedTpl = pdfTemplate();
  // Download and Preview always open the "Choose a look" sheet (layout + font, last pick already selected) and
  // run from its button (user, 2026-12-19): the look is picked at the moment it matters, not kept on the page.
  const dlMainBtn = h("button", { class: "pri-btn split-main", style: "flex:1;justify-content:center", type: "button" }, icon("download"), "Download PDF");
  dlMainBtn.addEventListener("click", () => {
    openPdfStyleSheet("download", {
      preview: (btn) => openPdfPreview(j.tailored_resume, btn).then(() => closeExtSheet()),
      download: (btn) => downloadPdf(btn, pdfTemplate()).then(() => closeExtSheet()),
    });
  });
  const dlSplit = h("div", { class: "split-btn", style: "flex:1" }, dlMainBtn);
  // Preview: the real PDF in a new tab, in the look picked in the same sheet
  const pvBtn = h("button", { class: "sec-btn", type: "button", title: "Open the PDF to check it", "aria-label": "Preview the PDF" }, icon("eye"), "Preview");
  pvBtn.addEventListener("click", () => {
    openPdfStyleSheet("preview", {
      preview: (btn) => openPdfPreview(j.tailored_resume, btn).then(() => closeExtSheet()),
      download: (btn) => downloadPdf(btn, pdfTemplate()).then(() => closeExtSheet()),
    });
  });

  const openBuilderInNewTab = () => {
    if (chrome?.tabs?.create) chrome.tabs.create({ url: editUrl });
    else window.open(editUrl, "_blank", "noopener");
  };

  if (view === "sheet") {
    return [
      h(
        "div",
        { class: "notice" },
        icon("pencil"),
        h("span", { class: "min0 grow", text: "Click any text to edit it. It saves by itself." }),
        h("span", { id: "tailor-save-state", class: "small muted", text: "✓ Saved" }),
      ),
      renderTailorSheet(r, j.id),
      h("div", { class: "row", style: "gap:8px" }, dlSplit, link(editUrl, "Open in Builder ↗", "btn sec-btn")),
      err,
    ];
  }

  if (view === "resume") {
    const contact = r.contact || {};
    const shortLinks = [];
    if (contact.linkedin || (contact.links || []).some((l) => /linkedin/i.test(l))) shortLinks.push("LinkedIn");
    if (contact.github || (contact.links || []).some((l) => /github/i.test(l))) shortLinks.push("GitHub");
    if (contact.website || contact.portfolio || (contact.links || []).some((l) => !/linkedin|github/i.test(l))) shortLinks.push("Portfolio");
    const contactParts = [contact.location, contact.email, contact.phone, ...shortLinks].filter(Boolean);
    const firstRole = (r.experience || [])[0];
    const roleHead = firstRole ? [firstRole.title, firstRole.company].filter(Boolean).join(" · ") + (firstRole.start ? ` (${firstRole.start} – ${firstRole.end || "Present"})` : "") : "";
    const firstBullets = (firstRole?.bullets || []).slice(0, 2);
    const items = tailorChangeItems(j.master_resume || null, r);
    const headChanged = items.some((x) => x.key === "headline");
    const skillLine = tFlatSkills(r).slice(0, 14).join(", ");
    const mainScore = typeof j.score === "number" ? Math.round(j.score) : null;
    const newScore = typeof j.tailored_match?.score === "number" ? Math.round(j.tailored_match.score) : null;
    const delta = mainScore !== null && newScore !== null ? newScore - mainScore : null;
    // No score yet, or one from before edits / a free reuse / a failed re-score: say so, offer a fresh one.
    const stale = !!j.tailored_match?.stale;
    const rescoreBtn = h("button", { type: "button", class: "link small", title: costTip("score") }, "Check the new score");
    rescoreBtn.addEventListener("click", () =>
      act(rescoreBtn, "Checking…", async () => {
        const fresh = await api(`/api/jobs/${j.id}/resume/rescore`, { method: "POST" });
        upsertSavedJobCache(fresh);
        if (!isOpenJob(j.id)) return;
        state.job = { ...state.job, tailored_match: fresh.tailored_match, tailor_audit: fresh.tailor_audit ?? state.job.tailor_audit };
        renderJob();
        const n = fresh.tailored_match?.score;
        toast(typeof n === "number" ? `New match score: ${Math.round(n)}%` : "Match score updated");
      }, err));

    // The page is too small to read here: a tap on it (or ⤢) opens the full view. The bar on the paper switches the
    // AI change highlights on/off and steps through the pages.
    const openSheet = () => { ts.view = "sheet"; scrollMainTop(); renderJob(); };
    const diffOn = ts.diff !== false;
    let page = 1;
    const pageBtn = h("button", { type: "button", class: "rr-pg", title: "Next page", "aria-label": "Next page", text: "1 / 1" });
    const stage = pdfPreview(r, savedTpl, keywords, {
      fitWidth: true,
      onPages: (n) => {
        if (page > n) { page = 1; stage.ppGo(1); }
        pageBtn.textContent = `${page} / ${n}`;
        pageBtn.disabled = n < 2;
      },
    });
    pageBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const n = stage.ppPages || 1;
      page = page >= n ? 1 : page + 1;
      stage.ppGo(page);
      pageBtn.textContent = `${page} / ${n}`;
    });
    const diffSw = h("button", { type: "button", class: `rr-sw${diffOn ? " on" : ""}`, role: "switch", "aria-checked": diffOn ? "true" : "false", title: "Highlight what AI changed" }, h("i"), "AI Diff");
    const previewFrame = h(
      "div",
      { class: `paper-pad-frame rr-tap${diffOn ? "" : " nohl"}`, role: "button", tabindex: "0", title: "Tap to read the full resume", "aria-label": "Read the full resume",
        onclick: openSheet, onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openSheet(); } } },
      stage,
      h(
        "div",
        { class: "rr-bar-float", onclick: (e) => e.stopPropagation() },
        diffSw,
        h("span", { class: "rr-sep" }),
        pageBtn,
        h("span", { class: "rr-sep" }),
        h("button", { type: "button", class: "rr-fl-btn", title: "Read the full resume", "aria-label": "Read the full resume", onclick: openSheet }, icon("maximize-2")),
      ),
    );
    diffSw.addEventListener("click", () => {
      ts.diff = !(ts.diff !== false);
      diffSw.classList.toggle("on", ts.diff);
      diffSw.setAttribute("aria-checked", ts.diff ? "true" : "false");
      previewFrame.classList.toggle("nohl", !ts.diff);
    });

    const portalUpBtn = h("button", { class: "icon-btn rr-up", type: "button", title: "Upload to the job site: puts this PDF in the job's Apply form for you. You submit.", "aria-label": "Upload this resume to the job site" }, icon("upload"));
    portalUpBtn.addEventListener("click", openUploadSheet);

    // Score first: the new match, how much tailoring added, against the main resume.
    const both = mainScore !== null && newScore !== null;
    const scoreBlock = h(
      "div",
      { class: "rr-score rr-card" },
      h(
        "div",
        { class: "rr-score-top" },
        newScore !== null
          ? h("p", { class: "rr-big" }, String(newScore), h("small", { text: "%" }))
          : h("p", { class: "rr-big" }, String(keywords.length), h("small", { text: " keywords" })),
        delta !== null && delta > 0 ? h("span", { class: "rr-delta" }, icon("arrow-up"), `${delta} point${delta > 1 ? "s" : ""}`) : null,
        delta !== null && delta < 0 ? h("span", { class: "rr-delta down" }, icon("arrow-down"), `${-delta} point${delta < -1 ? "s" : ""}`) : null,
      ),
      h("p", { class: "rr-sub", text: newScore !== null ? "match for this job" : "added for this job" }),
      stale
        ? h("p", { class: "rr-stale" }, h("span", { text: newScore !== null ? "From before your last changes." : "No score for this version yet." }), rescoreBtn)
        : null,
      // full width, with both ends named, so "45% → 62%" reads off the bar itself
      both
        ? h("div", { class: "rr-track" },
          h("div", { class: "rr-bar", "aria-hidden": "true" }, h("i", { style: `width:${Math.min(mainScore, newScore)}%` }),
            delta > 0 ? h("b", { style: `left:${mainScore}%;width:${delta}%` }) : delta < 0 ? h("b", { class: "down", style: `left:${newScore}%;width:${-delta}%` }) : null),
          h("div", { class: "rr-ends" }, h("span", { text: `Main resume ${mainScore}%` }), h("span", { text: `Tailored ${newScore}%` })))
        : null,
    );

    // ---- Tabs: Preview / Fix / Stronger / Changes. Score and tabs stay on top, Edit / Download at the bottom.
    const st = ts.strong || (ts.strong = { qs: null, collapsed: false, i: 0, open: "m", ans: {}, end: false, extra: "" });
    if (ts.rtab === "stronger") prefetchStronger(j, st); // an AI call: only when the user opens the tab
    const strongDone = isStrongerDone(j.id) && !(st.qs && st.qs.length);
    const rtab = ["resume", "fix", "changes", "stronger"].includes(ts.rtab) ? ts.rtab : "resume";
    const badge = (text, kind) => h("i", { class: kind || "", text });
    const tabDefs = [
      ["resume", "Preview", null],
      ["fix", "Fix", toFix > 0 ? badge(String(toFix), "warn") : badge("✓", "ok")],
      ["stronger", "Stronger", strongDone ? badge("✓", "ok") : Array.isArray(st.qs) && st.qs.length ? badge(String(st.qs.length), "ok") : null],
      ["changes", "Changes", items.length ? badge(String(items.length), "info") : null],
    ];
    const tabsEl = h(
      "div",
      { class: "rt-tabs", role: "tablist", "aria-label": "Tailored resume" },
      ...tabDefs.map(([k, label, b]) =>
        h("button", { type: "button", role: "tab", class: rtab === k ? "on" : "", "aria-selected": rtab === k ? "true" : "false", onclick: () => { ts.rtab = k; renderJob(); } }, label, b),
      ),
    );

    // The next step, said once: open fixes are the thing that still raises the score.
    const nextFix = toFix > 0 && rtab !== "fix"
      ? h("div", { class: "rr-next rr-card" },
        h("div", { class: "rr-next-head" },
          h("span", { class: "rr-next-ic" }, icon("list-checks")),
          h("span", { class: "min0 grow" }, h("strong", { text: `${toFix} fix${toFix > 1 ? "es" : ""} left` }), h("small", { text: "Fix them to raise your match" }))),
        h("button", { type: "button", class: "rr-next-go", onclick: () => { ts.rtab = "fix"; renderJob(); } }, "Fix now", icon("arrow-right")))
      : null;

    let content;
    if (rtab === "resume") {
      // Changes are always highlighted (no switch); layout and font are picked when Download / Preview is pressed.
      content = [previewFrame];
    } else if (rtab === "fix") {
      content = renderFixTab(j, r, issues);
    } else if (rtab === "stronger") {
      const projList = Array.isArray(r.projects) ? r.projects.filter((p) => p && (p.name || (p.bullets && p.bullets.length))) : [];
      content = [
        ...renderStrongerTab(j),
        h(
          "button",
          { type: "button", class: "rt-list rt-mini rt-proj", onclick: go("projects") },
          h("span", { class: "rt-dot proj" }, icon("layers")),
          h("span", { class: "rt-mini-t", text: projList.length ? `Your projects · ${projList.length}` : "Add a project from GitHub" }),
          icon("chevron-right"),
        ),
      ];
    } else {
      // Changes: every change, grouped by resume section, filter chips by type, each with a short "why".
      const filter = ["up", "add", "rm"].includes(ts.repFilter) ? ts.repFilter : "all";
      const countOf = (k) => (k === "all" ? items.length : items.filter((x) => x.type === k).length);
      const shown = items.filter((x) => filter === "all" || x.type === filter);
      const groups = new Map();
      for (const it of shown) {
        if (!groups.has(it.group)) groups.set(it.group, []);
        groups.get(it.group).push(it);
      }
      content = items.length
        ? [
            !j.master_resume ? h("p", { class: "notice", text: "Your main resume isn't saved in structured form yet, so every line shows as new." }) : null,
            h(
              "div",
              { class: "rt-fch", role: "group", "aria-label": "Show changes" },
              ...[["all", "All"], ["up", "Updated"], ["add", "Added"], ["rm", "Removed"]].map(([k, label]) =>
                h("button", { type: "button", class: filter === k ? "on" : "", "aria-pressed": filter === k ? "true" : "false", onclick: () => { ts.repFilter = k; renderJob(); } }, label, h("b", { text: String(countOf(k)) })),
              ),
            ),
            ...[...groups].map(([name, list]) =>
              h(
                "div",
                { class: "rp-group" },
                h("p", { class: "rp-sec", text: name }),
                ...list.map((it) => {
                  const why = it.note || describeTailorChange(it.raw || { key: it.key, before: it.before, after: it.after }, keywords).note;
                  return h(
                    "div",
                    { class: "rp-ch" },
                    it.before && it.type !== "add" ? h("p", { class: "rp-old", text: it.before }) : null,
                    it.after ? h("p", { class: "rp-new" }, ...hlKeywords(it.after, keywords)) : null,
                    why ? h("p", { class: "rp-why", text: why }) : null,
                  );
                }),
              ),
            ),
            !shown.length ? h("p", { class: "muted small center", style: "padding:16px 0", text: "No changes of this type." }) : null,
          ]
        : [emptyState("circle-check", "Nothing changed", "This resume reads the same as your main one.")];
    }

    const editBtn = h("a", { class: "btn sec-btn", href: editUrl, target: "_blank", rel: "noopener noreferrer" }, icon("pencil"), "Edit");
    const dock = h("div", { class: "rr-dock" }, editBtn, pvBtn, dlSplit, portalUpBtn);
    // the error sits above the dock: the dock sticks to the bottom, so anything under it would be hidden
    return [h("section", { class: "rr" },
      h("div", { class: `rr-top${nextFix ? " two" : ""}` }, scoreBlock, nextFix),
      h("div", { class: "rr-pane" }, tabsEl, h("div", { class: "rt-body" }, ...content.filter(Boolean))),
      err, dock)];
  }

  if (view === "projects") return [renderProjectsAssistCard(j, r)];
  return [];
}

/* ---- Apply: fill the application form on this page. Profile, saved answers and the resume are free; AI-written
   answers cost coins per answer. The user checks everything and submits it. */
const freshApply = () => ({ profile: undefined, scan: undefined, resume: null, cover: null, history: undefined });
const AI_BATCH = 8; // questions per AI call (backend AI_MAX_QUESTIONS)

async function activeTabId() {
  const [tab] = await ownTab();
  return tab && /^https?:/.test(tab.url || "") ? tab.id : null;
}

/* Is there an application form on the current tab (any frame)? */
async function scanForm() {
  const tabId = await activeTabId();
  if (!tabId) return { found: false, fields: 0, questions: 0, resumeUpload: false };
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: applyForm, args: ["scan", null] });
    const frames = results.map((r) => r.result).filter(Boolean);
    return {
      found: frames.some((f) => f.found),
      fields: frames.reduce((n, f) => n + (f.fields || 0), 0),
      questions: frames.reduce((n, f) => n + (f.questions || 0), 0),
      resumeUpload: frames.some((f) => f.resumeUpload),
      coverUpload: frames.some((f) => f.coverUpload),
    };
  } catch {
    return { found: false, fields: 0, questions: 0, resumeUpload: false };
  }
}

async function pageConfirmsApplied() {
  const tabId = await activeTabId();
  if (!tabId) return false;
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: pageSaysApplied });
    return results.some((r) => r.result === true);
  } catch {
    return false;
  }
}

/* Put answers into the form, frame by frame. `answers`: [{key: "frameId|ref", answer}]. Returns the keys filled. */
async function injectAnswers(tabId, answers, source) {
  const byFrame = new Map();
  for (const a of answers) {
    const [frameId, ref] = a.key.split("|");
    if (!byFrame.has(frameId)) byFrame.set(frameId, []);
    byFrame.get(frameId).push({ ref, answer: a.answer, source });
  }
  const done = new Set();
  for (const [frameId, list] of byFrame) {
    try {
      const res = await chrome.scripting.executeScript({ target: { tabId, frameIds: [Number(frameId)] }, func: applyForm, args: ["answer", { answers: list }] });
      for (const ref of res?.[0]?.result?.filled || []) done.add(`${frameId}|${ref}`);
    } catch {
      /* that frame went away (a new step loaded) */
    }
  }
  return done;
}

/* One fill pass over the current page (the first one, or a new step of a multi-step form): profile fields, resume,
   cover letter, then the other questions from saved answers. Updates the session's totals. */
async function fillPass(s) {
  try { await fillPassNow(s); } finally { keepFill(); }
}
async function fillPassNow(s) {
  const tabId = await activeTabId();
  if (!tabId) throw new Error("Open the application form in this tab first.");
  let results;
  try {
    results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: applyForm, args: ["fill", s.payload] });
  } catch {
    throw new Error("Chrome didn't let ApplyAlter fill this page. Reload the page and try again.");
  }
  const frames = results.filter((r) => r.result && r.result.url).map((r) => ({ frameId: r.frameId, ...r.result }));
  s.filled.push(...frames.flatMap((f) => f.filled || []));
  s.attached = s.attached || frames.some((f) => f.attached);
  s.resumeUpload = s.resumeUpload || frames.some((f) => f.resumeUpload);
  s.coverAttached = s.coverAttached || frames.some((f) => f.coverAttached);
  s.coverUpload = s.coverUpload || frames.some((f) => f.coverUpload);
  s.alreadyFilled = frames.reduce((n, f) => n + (f.alreadyFilled || 0), 0);
  s.sensitive = frames.reduce((n, f) => n + (f.sensitive || 0), 0);
  s.missing = [...new Set(frames.flatMap((f) => f.missing || []))];
  // This step's other questions (an earlier step's questions are gone from the page).
  const qs = frames.flatMap((f) => (f.questions || []).map((q) => ({ ...q, key: `${f.frameId}|${q.ref}` })));
  let fromMemory = new Set();
  if (qs.length) {
    try {
      const r = await api(`/api/jobs/${s.jobId}/apply/match`, {
        method: "POST",
        body: { questions: qs.slice(0, 80).map((q) => ({ ref: q.key, question: q.question, kind: q.kind, options: q.options, max_chars: q.max_chars, custom: !!q.custom })) },
      });
      fromMemory = await injectAnswers(tabId, (r.answers || []).map((a) => ({ key: a.ref, answer: a.answer })), "memory");
    } catch {
      /* no saved answers this time; the questions stay for the user or AI */
    }
  }
  s.fromMemory += fromMemory.size;
  s.questions = qs.filter((q) => !fromMemory.has(q.key));
  s.forYou = new Set([...s.forYou].filter((k) => s.questions.some((q) => q.key === k)));
  reportFill(s);
}

function reportFill(s) {
  api(`/api/jobs/${s.jobId}/applications/${s.appId}/filled`, {
    method: "POST",
    body: { fields: s.filled.length, resume_attached: s.attached, cover_letter_attached: s.coverAttached, from_memory: s.fromMemory, by_ai: s.byAi, left_empty: Math.min(500, s.questions.length + s.missing.length) },
  }).catch(() => {});
}

const openQuestion = (q) => q.kind === "text" || q.kind === "textarea";

/* Required fields still empty on the page now, frame by frame: [{key: "frameId|ref", label}]. */
async function checkRequired() {
  const tabId = await activeTabId();
  if (!tabId) throw new Error("Open the application form in this tab first.");
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: applyForm, args: ["check", null] });
  return results.flatMap((r) => (r.result?.empty || []).map((x) => ({ key: `${r.frameId}|${x.ref}`, label: x.label })));
}

async function focusField(key) {
  const tabId = await activeTabId();
  if (!tabId) return;
  const [frameId, ref] = key.split("|");
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [Number(frameId)] }, func: applyForm, args: ["focus", { ref }] }).catch(() => {});
}

/* AI answers for the open questions still empty (coins per answer written). */
async function answerWithAI(s) {
  const tabId = await activeTabId();
  if (!tabId) throw new Error("Open the application form in this tab first.");
  const batch = s.questions.filter((q) => openQuestion(q) && !s.forYou.has(q.key)).slice(0, AI_BATCH);
  if (!batch.length) return;
  const r = await api(`/api/jobs/${s.jobId}/apply/ai-answers`, {
    method: "POST",
    body: { questions: batch.map((q) => ({ ref: q.key, question: q.question, kind: q.kind, max_chars: q.max_chars })) },
  });
  const done = await injectAnswers(tabId, (r.answers || []).map((a) => ({ key: a.ref, answer: a.answer })), "ai");
  s.byAi += done.size;
  for (const k of r.left_to_you || []) s.forYou.add(k);
  s.questions = s.questions.filter((q) => !done.has(q.key));
  reportFill(s);
  toast(done.size ? `AI wrote ${done.size} answer${done.size === 1 ? "" : "s"} (outlined in purple). Read and edit them before you submit.` : "These need facts only you know: please answer them yourself.");
}

/* Answers the user gave on a submitted form: saved for next time (when they allow it). */
async function saveAnswers(appId) {
  const p = state.pendingAnswers[appId];
  delete state.pendingAnswers[appId];
  if (!p) return;
  if (p.changes && p.changes.length) {
    state.profileOffer = { jobId: p.jobId, changes: p.changes };
    if (state.job && state.job.id === p.jobId) renderJob();
  }
  if (!p.answers || !p.answers.length) return;
  try {
    const r = await api(`/api/jobs/${p.jobId}/apply/remember`, { method: "POST", body: { items: p.answers.slice(0, 80) } });
    if (r.saved) toast(`Saved ${r.saved} answer${r.saved === 1 ? "" : "s"} for your next applications`);
  } catch {
    /* not important enough to interrupt the user */
  }
}

/* The form was sent: the job becomes Applied (with an Undo), and the user's answers are saved. */
async function markSubmitted(jobId, appId) {
  const r = await api(`/api/jobs/${jobId}/applications/${appId}/submitted`, { method: "POST", body: {} });
  state.askSubmit = null;
  state.marked = r.changed ? { jobId, appId, previous: r.previous_status } : null;
  if (state.applySession && state.applySession.appId === appId) { state.applySession.submitted = true; keepFill(); }
  if (state.job && state.job.id === jobId) {
    state.job = { ...state.job, status: r.status };
    upsertSavedJobCache(state.job);
    state.followup = undefined;
    state.apply.history = undefined;
    if (state.searchTracker.active) runSearchHighlight(false);
    renderJob();
  }
  toast(r.changed ? "Marked as applied. ApplyAlter will remind you to follow up." : "Application saved in your history");
  saveAnswers(appId);
}

async function undoSubmitted() {
  const m = state.marked;
  if (!m) return;
  const r = await api(`/api/jobs/${m.jobId}/applications/${m.appId}/submitted`, { method: "POST", body: { undo: true, previous: m.previous } });
  state.marked = null;
  if (state.job && state.job.id === m.jobId) {
    state.job = { ...state.job, status: r.status };
    state.apply.history = undefined;
    renderJob();
  }
  toast("Undone");
}

/* Banners at the top of the job: "Is this the right job?", "Did it go through?", "Marked as applied · Undo". */
function submitBanner() {
  const j = state.job;
  const parts = [];
  if (state.applyContext && state.applyContext.jobId === j.id) {
    parts.push(
      h(
        "div",
        { class: "detect row between" },
        state.applyContext.from
          ? h("span", null, "Applying for ", h("b", { text: `${j.title} · ${j.company}` }), ` (from your ${state.applyContext.from} tab).`)
          : h("span", null, "This form looks like your application for ", h("b", { text: `${j.title} at ${j.company}` }), "."),
        h("button", {
          class: "sec-btn sm",
          type: "button",
          style: "flex:none",
          onclick: () => {
            state.dismissedContexts.add(state.applyContext.url);
            state.applyContext = null;
            state.job = null;
            render();
          },
        }, "Not this job"),
      ),
    );
  }
  if (state.askSubmit && state.askSubmit.jobId === j.id) {
    const ask = state.askSubmit;
    const yes = h("button", { class: "pri-btn sm", type: "button" }, icon("check"), "Yes, mark as applied");
    yes.addEventListener("click", () => act(yes, "Saving…", () => markSubmitted(ask.jobId, ask.appId)));
    parts.push(
      h(
        "div",
        { class: "status stack" },
        h("p", { class: "card-title", text: "Did your application go through?" }),
        h("div", { class: "row wrap" }, yes, h("button", { class: "sec-btn sm", type: "button", onclick: () => { state.askSubmit = null; renderJob(); } }, "Not yet")),
      ),
    );
  } else if (state.marked && state.marked.jobId === j.id) {
    const undo = h("button", { class: "sec-btn sm", type: "button" }, "Undo");
    undo.addEventListener("click", () => act(undo, "Undoing…", undoSubmitted));
    parts.push(h("div", { class: "detect row between" }, h("span", null, h("b", { text: "Marked as applied" }), " after you submitted the form."), undo));
  }
  if (state.profileOffer && state.profileOffer.jobId === j.id) parts.push(profileOfferBox(state.profileOffer));
  return parts.length ? h("div", { class: "stack" }, ...parts) : null;
}

/* "You changed these on the form: update your Apply profile too?" Nothing changes unless the user says yes. */
function profileOfferBox(offer) {
  const err = h("div");
  const yes = h("button", { class: "pri-btn sm", type: "button" }, "Update my Apply profile");
  yes.addEventListener("click", () =>
    act(yes, "Saving…", async () => {
      const r = await api("/api/apply/profile");
      const next = { ...r.profile };
      for (const c of offer.changes) next[c.key] = c.value;
      await api("/api/apply/profile", { method: "PUT", body: next });
      state.profileOffer = null;
      if (state.apply) state.apply.profile = undefined;
      renderJob();
      toast("Apply profile updated");
    }, err),
  );
  return h(
    "div",
    { class: "status stack" },
    h("p", { text: "You changed these on the form. Update your Apply profile too, for next time?" }),
    h("ul", { class: "bullets small" }, offer.changes.map((c) => h("li", null, `${c.label}: `, h("s", { class: "muted", text: c.was || "empty" }), " → ", h("b", { text: c.value })))),
    h("div", { class: "row wrap" }, yes, h("button", { class: "sec-btn sm", type: "button", onclick: () => { state.profileOffer = null; renderJob(); } }, "Keep it as it is")),
    err,
  );
}

function fmtWhen(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  } catch {
    return iso || "";
  }
}

function checkBox(s) {
  const box = h("div", { class: "stack" });
  const err = h("div");
  const btn = h("button", { class: "sec-btn full", type: "button" }, s.check ? "Check again" : "Check before you submit");
  btn.addEventListener("click", () =>
    act(btn, "Checking…", async () => {
      s.check = await checkRequired();
      renderJob();
    }, err),
  );
  box.append(btn, err);
  if (s.check) {
    box.append(
      s.check.length
        ? h(
            "div",
            { class: "status stack" },
            h("p", { text: `${s.check.length} required field${s.check.length === 1 ? " is" : "s are"} still empty:` }),
            h(
              "ul",
              { class: "bullets small" },
              s.check.slice(0, 20).map((x) => h("li", null, h("button", { class: "link", type: "button", onclick: () => focusField(x.key) }, x.label))),
            ),
          )
        : h("div", { class: "detect" }, h("b", { text: "All required fields on this step have an answer." }), " Read them once, then press Submit on the page."),
    );
  }
  return box;
}

function applyTab() {
  const j = state.job;
  const a = state.apply;
  if (!a.resume) a.resume = j.tailored_resume ? "tailored" : "master";
  if (a.cover === null) a.cover = !!j.cover_letter;
  const s = state.applySession && state.applySession.jobId === j.id ? state.applySession : null;
  const err = h("div");
  const lab = (text) => h("p", { class: "ap-lab", text });
  const toggle = (on, onChange, label) => h("button", { type: "button", class: `ap-tg${on ? " on" : ""}`, role: "switch", "aria-checked": on ? "true" : "false", "aria-label": label, onclick: onChange });

  // Load the Apply profile once (the details that go into the form).
  if (a.profile === undefined && !a.profileLoading) {
    a.profileLoading = true;
    api("/api/apply/profile")
      .then((d) => (a.profile = d))
      .catch(() => (a.profile = null))
      .finally(() => {
        a.profileLoading = false;
        if (state.apply === a && state.tab === "apply") renderJob();
      });
  }

  // ---- The fill button (same action for a first fill and a fill again)
  const fillBtn = h("button", { class: s ? "ap-btn g" : "ap-btn p", type: "button" }, s && !s.submitted ? "Fill again · free" : "Fill this form · free");
  fillBtn.addEventListener("click", () =>
    act(fillBtn, "Filling…", async () => {
      // Same form, same resume, not sent yet: fill again in the same application (no second record).
      if (s && !s.submitted && s.resume.kind === a.resume && !!s.coverLetter === !!(a.cover && j.cover_letter)) {
        await fillPass(s);
        renderJob();
        toast("Filled again. Check it, then press Submit on the page.");
        return;
      }
      const res = await api(`/api/jobs/${j.id}/apply/fill`, {
        method: "POST",
        body: { resume: a.resume, page_url: state.page?.tabUrl || "", cover_letter: !!(a.cover && j.cover_letter) },
      });
      const session = {
        appId: res.application_id,
        jobId: j.id,
        resume: res.resume,
        coverLetter: res.cover_letter,
        payload: {
          profile: res.profile,
          file: { name: res.resume.file_name, b64: res.resume.pdf_base64 },
          coverLetter: res.cover_letter ? { name: res.cover_letter.file_name, b64: res.cover_letter.pdf_base64, text: res.cover_letter.text } : null,
          history: res.history || null,
          appId: res.application_id,
          jobId: j.id,
        },
        filled: [],
        attached: false,
        resumeUpload: false,
        coverAttached: false,
        coverUpload: false,
        fromMemory: 0,
        byAi: 0,
        questions: [],
        forYou: new Set(),
        missing: [],
        alreadyFilled: 0,
        sensitive: 0,
        submitted: false,
      };
      state.applySession = session;
      await fillPass(session);
      a.history = undefined;
      renderJob();
      const n = session.filled.length + session.fromMemory;
      toast(n || session.attached ? "Form filled. Check it, then press Submit on the page." : "Nothing could be filled on this page");
    }, err),
  );

  // ---- History: which resume went where (small, at the bottom)
  const hist = h("section", { class: "ap-hist hidden" });
  const showHistory = () => {
    const rows = a.history;
    hist.classList.toggle("hidden", !rows || !rows.length);
    if (!rows || !rows.length) return hist.replaceChildren();
    hist.replaceChildren(
      lab("Forms filled for this job"),
      h(
        "div",
        { class: "ap-list" },
        ...rows.slice(0, 5).map((x) =>
          h(
            "div",
            { class: "ap-row" },
            h("span", { class: "ap-ic" }, icon("history")),
            h(
              "div",
              { class: "min0 grow" },
              h("p", { class: "ap-t", text: `${x.resume_kind === "tailored" ? "Tailored resume" : "Main resume"} · ${x.ats && x.ats !== "Unknown" ? x.ats : x.site || "this site"}` }),
              h("p", { class: "ap-s" }, `${x.submitted_at ? `Submitted ${fmtWhen(x.submitted_at)}` : `Filled ${fmtWhen(x.filled_at)} · not submitted`} · `, h("a", { href: `${state.baseUrl}/api/jobs/${j.id}/applications/${x.id}/file`, target: "_blank", rel: "noopener noreferrer", text: "PDF" }), x.has_cover_letter ? " · " : null, x.has_cover_letter ? h("a", { href: `${state.baseUrl}/api/jobs/${j.id}/applications/${x.id}/cover-letter`, target: "_blank", rel: "noopener noreferrer", text: "cover letter" }) : null),
            ),
          ),
        ),
      ),
    );
  };
  showHistory();
  if (a.history === undefined) {
    a.history = null;
    api(`/api/jobs/${j.id}/applications`)
      .then((rows) => (a.history = rows))
      .catch(() => (a.history = []))
      .finally(() => { if (state.apply === a && hist.isConnected) showHistory(); });
  }

  // ---- After filling: how much is done, what still needs the user, then Submit on the page.
  if (s) {
    const open = s.questions.filter((q) => openQuestion(q) && !s.forYou.has(q.key));
    const choice = s.questions.filter((q) => !openQuestion(q) || s.forYou.has(q.key));
    const uploadFailed = !s.attached && s.resumeUpload;
    const done = s.filled.length + s.fromMemory + s.byAi + (s.attached ? 1 : 0) + (s.coverAttached ? 1 : 0);
    const needList = [...open.map((q) => q.question), ...choice.map((q) => q.question), ...s.missing];
    const need = needList.length + (uploadFailed ? 1 : 0);
    const total = done + need;
    const pct = total ? Math.round((100 * done) / total) : 100;

    const aiErr = h("div");
    let aiBtn = null;
    if (open.length) {
      const n = Math.min(open.length, AI_BATCH);
      const coinsNeeded = (state.me?.coin_rates?.form_answer ?? 1) * n;
      aiBtn = h("button", { class: "ap-btn p", type: "button", title: coinsNeeded && rateOf("form_answer") ? `Uses ${coinsNeeded} spark${coinsNeeded === 1 ? "" : "s"}` : "" }, `Write ${n} answer${n === 1 ? "" : "s"} with AI`);
      aiBtn.addEventListener("click", () => act(aiBtn, "Writing…", async () => { await answerWithAI(s); renderJob(); }, aiErr, ["Reading the questions", "Matching your resume to the job", "Writing your answers"]));
    }

    const row = (tone, text, src, href) =>
      h(
        href ? "a" : "div",
        href ? { class: "ap-done", href, target: "_blank", rel: "noopener noreferrer" } : { class: "ap-done" },
        h("span", { class: `ap-dt ${tone}` }, tone === "ok" ? icon("check") : tone === "warn" ? "!" : "–"),
        h("span", { class: "min0 grow", text }),
        src ? h("span", { class: "ap-src", text: src }) : null,
      );
    const doneRows = [
      s.filled.length ? row("ok", `${s.filled.length} detail${s.filled.length === 1 ? "" : "s"}`, "Your details") : null,
      s.fromMemory ? row("ok", `${s.fromMemory} answer${s.fromMemory === 1 ? "" : "s"} from before`, "Saved") : null,
      s.byAi ? row("warn", `${s.byAi} written by AI · read ${s.byAi === 1 ? "it" : "them"}`, "AI") : null,
      s.alreadyFilled ? row("ok", `${s.alreadyFilled} already answered, left as is`, "On the page") : null,
      s.attached ? row("ok", "Resume attached", s.resume.kind === "tailored" ? "Tailored PDF ↗" : "Main PDF ↗", `${state.baseUrl}/api/jobs/${j.id}/applications/${s.appId}/file`) : uploadFailed ? row("warn", "Upload the resume yourself", "PDF ↗", `${state.baseUrl}/api/jobs/${j.id}/applications/${s.appId}/file`) : null,
      s.coverLetter && s.coverAttached ? row("ok", "Cover letter added", "PDF ↗", `${state.baseUrl}/api/jobs/${j.id}/applications/${s.appId}/cover-letter`) : null,
      s.sensitive ? row("", `${s.sensitive} personal question${s.sensitive === 1 ? "" : "s"}: left for you`, "Personal") : null,
    ].filter(Boolean);

    return [
      h(
        "section",
        { class: "ap-res" },
        h("div", { class: "ap-ring", style: `--p:${pct}%`, "aria-hidden": "true" }, h("span", { text: `${done}/${total}` })),
        h("div", { class: "min0" }, h("p", { class: "ap-h", text: `Filled ${done} of ${total}` }), h("p", { class: "ap-d", text: need ? `${need} need${need === 1 ? "s" : ""} you before you submit` : "Everything has an answer" })),
      ),
      need
        ? h(
            "section",
            { class: "ap-need" },
            h("p", { class: "ap-t", text: `${need} need${need === 1 ? "s" : ""} you` }),
            h("ul", null, ...needList.slice(0, 8).map((t) => h("li", { text: t })), uploadFailed ? h("li", { text: "Upload your resume PDF" }) : null),
            aiBtn,
            open.length ? h("p", { class: "ap-note", text: "Salary, visa and dates stay for you to answer." }) : null,
            aiErr,
          )
        : null,
      doneRows.length ? lab("Done for you") : null,
      doneRows.length ? h("div", { class: "ap-list" }, ...doneRows) : null,
      h("div", { class: "ap-submit" }, icon("mouse-pointer-click"), h("div", null, h("b", { text: "Read it, then press Submit on the page." }), h("span", { text: "We mark the job applied when the page confirms it. On forms with steps, each new step is filled as it opens." }))),
      h("div", { class: "ap-two" }, checkBox(s), fillBtn),
      err,
      hist,
    ].filter(Boolean);
  }

  // ---- Before filling: the form on the page (looking / found), then what goes in.
  const heroBox = h("section", { class: "ap-hero" });
  const showScan = () => {
    const sc = a.scan;
    if (sc === undefined || sc === null) {
      return heroBox.replaceChildren(h("div", { class: "ap-pulse" }, icon("search")), h("p", { class: "ap-h", text: "Looking for a form…" }), h("p", { class: "ap-d", text: "Checking this page for the application form." }));
    }
    if (!sc.found) {
      const onLinkedIn = /linkedin\.com/.test(state.page?.tabUrl || "");
      return heroBox.replaceChildren(
        h("div", { class: "ap-pulse" }, icon("search")),
        h("p", { class: "ap-h", text: onLinkedIn ? "Press Easy Apply" : "Open the application form" }),
        h("p", { class: "ap-d", text: onLinkedIn ? "We spot the form as soon as it opens." : "Go to the job's apply page. We spot the form by ourselves and keep looking while this is open." }),
        safeUrl(j.url) && !onLinkedIn ? link(j.url, "Open job post ↗", "ap-btn p") : null,
        !onLinkedIn ? h("p", { class: "ap-note", text: "On LinkedIn, press Easy Apply" }) : null,
      );
    }
    heroBox.replaceChildren(
      h("div", { class: "ap-pulse ok" }, icon("check")),
      h("p", { class: "ap-h", text: "Form found on this page" }),
      h(
        "div",
        { class: "ap-facts" },
        h("span", { text: `${sc.fields} detail${sc.fields === 1 ? "" : "s"}` }),
        sc.questions ? h("span", { text: `${sc.questions} question${sc.questions === 1 ? "" : "s"}` }) : null,
        sc.resumeUpload ? h("span", { text: "Resume upload" }) : null,
      ),
      fillBtn,
      h("p", { class: "ap-note", text: "We fill and attach. You read it and press Submit." }),
      err,
    );
  };
  showScan();
  const rescan = () => {
    a.scan = a.scan || null;
    scanForm().then((sc) => {
      if (state.apply !== a) return;
      a.scan = sc;
      if (heroBox.isConnected) showScan();
      if (!sc.found && heroBox.isConnected && state.tab === "apply") setTimeout(() => heroBox.isConnected && document.visibilityState === "visible" && rescan(), 2500);
    });
  };
  if (a.scan === undefined) rescan();
  else if (a.scan && !a.scan.found) setTimeout(() => heroBox.isConnected && rescan(), 2500);

  const goCover = () => {
    state.tab = "outreach";
    state.openAcc.outreach = "acc-cover";
    renderJob();
  };
  const setRow = (ic, title, sub, end) => h("div", { class: "ap-row" }, h("span", { class: "ap-ic" }, icon(ic)), h("div", { class: "min0 grow" }, h("p", { class: "ap-t", text: title }), sub ? h("p", { class: "ap-s", text: sub }) : null), end);
  const p = a.profile;
  const missing = p ? p.missing || [] : [];
  const labels = p ? p.fields || {} : {};
  const detailsBtn = (label, cls) =>
    EXTENSION_ONLY
      ? h("button", { type: "button", class: cls, text: label, onclick: () => setView("settings") })
      : link(`${state.baseUrl}/settings#apply`, label, cls);
  const detailsEnd =
    p === undefined ? h("span", { class: "ap-s", text: "Checking…" })
      : p === null ? h("button", { type: "button", class: "ap-act", onclick: () => { a.profile = undefined; renderJob(); } }, "Try again")
        : !p.saved ? detailsBtn(EXTENSION_ONLY ? "Set up" : "Set up ↗", "ap-act warn")
          : missing.length ? detailsBtn(EXTENSION_ONLY ? "Complete" : "Complete ↗", "ap-act warn")
            : detailsBtn("✓ Ready", "ap-act ok");
  const detailsSub =
    p === null ? "Couldn't load your details"
      : p && p.saved && missing.length ? `Missing: ${missing.map((k) => labels[k]?.label || k).join(", ")}`
        : "Phone, city, notice period, CTC, links";

  const goes = h(
    "div",
    { class: "ap-list" },
    setRow(
      "file-text",
      "Resume",
      a.resume === "tailored" ? "Tailored for this job" : j.tailored_resume ? "Your main resume" : "Your main resume · not tailored yet",
      j.tailored_resume
        ? h("button", { type: "button", class: "ap-act", onclick: () => { a.resume = a.resume === "tailored" ? "master" : "tailored"; renderJob(); } }, "Change")
        : h("button", { type: "button", class: "ap-act", onclick: () => { state.tab = "resume"; renderJob(); } }, "Tailor"),
    ),
    setRow("user-round-check", "Your details", detailsSub, detailsEnd),
    setRow(
      "mail",
      "Cover letter",
      j.cover_letter ? "Only if the form asks" : "None for this job yet",
      j.cover_letter ? toggle(!!a.cover, () => { a.cover = !a.cover; renderJob(); }, "Attach my cover letter") : h("button", { type: "button", class: "ap-act", onclick: goCover }, "Write"),
    ),
    p
      ? setRow(
          "history",
          "Remember my answers",
          "Reuse them on the next form",
          toggle(!!p.remember_answers, () => {
            p.remember_answers = !p.remember_answers;
            api("/api/apply/remember", { method: "PUT", body: { on: p.remember_answers } }).catch(() => {});
            renderJob();
          }, "Remember my answers"),
        )
      : null,
  );

  return [heroBox, lab("What goes in"), goes, hist];
}

/* ---- Outreach */
function outreachTab() {
  const j = state.job;
  const company = j.company || "the company";
  const ro = state.ro && state.ro.jobId === j.id ? state.ro : (state.ro = { jobId: j.id, mode: "note", showAll: false, notes: {}, emails: {} });
  const lab = (text) => h("p", { class: "ap-lab", text });

  // People: recruiters (people search) and people you know (alumni, ex-colleagues). Loaded once per job.
  if ((state.people === undefined || state.warm === undefined) && !ro.loading) {
    ro.loading = true;
    Promise.all([
      state.people === undefined ? api(`/api/jobs/${j.id}/people`).then((d) => (state.people = d)).catch(() => (state.people = null)) : null,
      state.warm === undefined ? api(`/api/jobs/${j.id}/warm`).then((d) => (state.warm = d)).catch(() => (state.warm = null)) : null,
    ]).finally(() => {
      ro.loading = false;
      if (state.ro === ro && state.tab === "outreach") renderJob();
    });
  }
  const pData = state.people;
  const wData = state.warm;
  const warmPeople = (wData?.groups || []).flatMap((g) => (g.people || []).map((p) => ({ ...p, tag: g.kind === "college" ? "Alumni" : "Ex-colleague", warm: true })));
  const recPeople = pData?.result ? [...(pData.result.recruiters || []), ...(pData.result.managers || [])].map((p) => ({ ...p, tag: "Recruiter", warm: false })) : [];
  const people = [...warmPeople, ...recPeople];
  const keyOf = (p) => p.url || p.name || "";
  const needPeopleSearch = !pData?.result && !!pData?.configured;
  const needWarmSearch = (wData?.groups || []).some((g) => g.people === null) && !!wData?.configured;
  const findErr = h("div");
  const findRecruiters = (btn) => act(btn, "", async () => { state.people = await api(`/api/jobs/${j.id}/people`, { method: "POST" }); renderJob(); }, findErr);
  const findWarm = (btn) => act(btn, "", async () => { state.warm = await api(`/api/jobs/${j.id}/warm`, { method: "POST" }); renderJob(); }, findErr);

  const nodes = [];
  const loading = ro.loading && (state.people === undefined || state.warm === undefined);

  if (loading) {
    nodes.push(h("section", { class: "ap-hero" }, h("div", { class: "ap-pulse" }, icon("users")), h("p", { class: "ap-h", text: "Looking for people…" }), h("p", { class: "ap-d", text: `Recruiters and people you know at ${company}.` })));
  } else if (!people.length) {
    // Nobody yet: two ways to find people, or search LinkedIn yourself.
    const recBtn = needPeopleSearch ? h("button", { type: "button", class: "ap-btn p" }, `Find recruiters${cost("people")}`) : null;
    if (recBtn) recBtn.addEventListener("click", () => findRecruiters(recBtn));
    const warmBtn = needWarmSearch ? h("button", { type: "button", class: `ap-btn ${recBtn ? "g" : "p"}` }, `Find people you know${cost("warm")}`) : null;
    if (warmBtn) warmBtn.addEventListener("click", () => findWarm(warmBtn));
    nodes.push(
      h(
        "section",
        { class: "ap-hero" },
        h("div", { class: "ap-pulse still" }, icon("users")),
        h("p", { class: "ap-h", text: "Find who to message" }),
        h("p", { class: "ap-d", text: `A short message to the recruiter or someone you know at ${company} gets you seen before the pile.` }),
        recBtn || warmBtn ? h("div", { class: "ro-find" }, recBtn, warmBtn, warmBtn ? h("p", { class: "ap-note", style: "margin-top:0", text: "People you know: alumni and ex-colleagues" }) : null) : null,
        h("div", { class: "ro-links" },
          link(linkedinSearch(company, "recruiter"), "Recruiters on LinkedIn ↗", "ro-alt"),
          link(linkedinSearch(company, teamWords(j.title)), "People in this team ↗", "ro-alt")),
        h("button", { type: "button", class: "ro-alt", onclick: () => openMessageSheet(null) }, "Or just write the message"),
        findErr,
      ),
    );
  } else {
    // One card per person, everything about them in it: who they are, their LinkedIn (Connect), their work email
    // (found on request, shown right there), and the note button, which opens the message sheet for them.
    ro.emails = ro.emails || {};
    ro.notes = ro.notes || {};
    const visible = ro.showAll ? people : people.slice(0, 4);
    const personCard = (p) => {
      const ready = !!ro.notes[keyOf(p)];
      const initials = (p.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
      const profile = safeUrl(p.url);
      const err = h("div");
      const em = p.url ? ro.emails[p.url] : null;
      let emailBtn = null;
      let emailBar = null;
      if (em && em.email) {
        emailBar = h(
          "button",
          { type: "button", class: "ro-chip ok ro-email-bar", title: "Copy email", onclick: () => copy(em.email, "Email copied") },
          icon("mail"),
          h("span", { class: "ellipsis grow", text: em.email }),
          icon("copy"),
        );
      } else if (em && em.status === "none") {
        emailBar = h("span", { class: "ro-chip off ro-email-bar", title: "No verified email found. Nothing was charged." }, icon("mail"), "No email found");
      }
      // The mail button always opens the email sheet (user, 2026-12-22): To / Subject / Message to write or edit,
      // copy, send. With the email finder set up (Hunter key) and no lookup yet for a recruiter, it looks up their
      // verified address first (charged only if found), then opens the sheet with it in To.
      const lookup = !em && !p.warm && p.url && pData?.email_finder;
      const mailTitle = lookup ? `Find email and write${costTip("email_find") ? ` · ${costTip("email_find")}, only if found` : ""}` : "Write an email";
      emailBtn = h("button", { type: "button", class: "ro-ic-act", title: mailTitle, "aria-label": mailTitle }, icon("mail"));
      emailBtn.addEventListener("click", () => {
        const openIt = () => { ro.mode = "email"; openMessageSheet(p); };
        if (!lookup) return openIt();
        act(emailBtn, "", async () => {
          const r = await api(`/api/jobs/${j.id}/people/email`, { method: "POST", body: { url: p.url } });
          ro.emails[p.url] = r;
          if (r.charged) refreshCoins();
          toast(r.email ? "Email found" : "No verified email. Type it in if you know it.");
          openIt();
          renderJob();
        }, err);
      });
      return h(
        "div",
        { class: "ro-pc" },
        h(
          "div",
          { class: "ro-pc-top" },
          h("span", { class: `ro-av${p.warm ? " w" : ""}`, text: initials }),
          h(
            "div",
            { class: "min0 grow" },
            h("p", { class: "ro-n" }, h("span", { class: "ellipsis", text: p.name || "LinkedIn member" }), h("span", { class: `ro-tag${p.warm ? " w" : ""}`, text: p.tag })),
            p.headline ? h("p", { class: "ro-hl", text: p.headline }) : null,
          ),
          h(
            "div",
            { class: "ro-pc-acts" },
            profile
              ? h("a", { class: "ro-ic-act li", href: profile, target: "_blank", rel: "noopener noreferrer", title: "Connect on LinkedIn", "aria-label": "Connect on LinkedIn" }, icon("linkedin"))
              : null,
            emailBtn,
            h(
              "button",
              {
                type: "button",
                class: `ro-ic-act${ready ? " ok" : ""}`,
                title: ready ? "Note ready: open it" : "Write a note",
                "aria-label": ready ? "Note ready: open it" : "Write a note",
                onclick: () => { ro.mode = "note"; openMessageSheet(p); },
              },
              icon(ready ? "check" : "square-pen"),
            ),
          ),
        ),
        emailBar ? h("div", { class: "ro-pc-sub" }, emailBar) : null,
        err,
      );
    };
    const more = [];
    if (people.length > 4) more.push(h("button", { type: "button", class: "ro-more", onclick: () => { ro.showAll = !ro.showAll; renderJob(); } }, ro.showAll ? "Show fewer" : `Show ${people.length - 4} more`));
    if (needWarmSearch) {
      const b = h("button", { type: "button", class: "ro-more" }, icon("users"), `Find people you know${cost("warm")}`);
      b.addEventListener("click", () => findWarm(b));
      more.push(b);
    }
    if (needPeopleSearch) {
      const b = h("button", { type: "button", class: "ro-more" }, icon("search"), `Find recruiters${cost("people")}`);
      b.addEventListener("click", () => findRecruiters(b));
      more.push(b);
    }
    nodes.push(
      h("div", { class: "ro-head" }, lab(`People at ${company}`), h("span", { class: "ro-count", text: `${people.length}` })),
      h("div", { class: "ro-people" }, ...visible.map(personCard), ...more),
      h("div", { class: "ro-links" },
        link(linkedinSearch(company, "recruiter"), "More recruiters ↗", "ro-alt"),
        link(linkedinSearch(company, teamWords(j.title)), "People in this team ↗", "ro-alt")),
      findErr,
    );
  }

  // Cover letter: it goes with the application (Apply attaches it), so it sits apart.
  const cover = j.cover_letter;
  const coverErr = h("div");
  let coverEnd;
  if (cover) {
    coverEnd = h(
      "button",
      {
        type: "button",
        class: "ro-cov-btn ok",
        onclick: () => openExtSheet("Cover letter", (b) => b.append(docCard("cover_letter"))),
      },
      icon("eye"),
      "View",
    );
  } else {
    coverEnd = h(
      "button",
      { type: "button", class: "ro-cov-btn", title: costTip("cover_letter"), "aria-label": `Write cover letter${cost("cover_letter")}` },
      icon("sparkles"),
      h("span", { text: "Write" }),
      null,
    );
    coverEnd.addEventListener("click", () =>
      act(coverEnd, "", async () => {
        const res = await api(`/api/jobs/${j.id}/cover-letter`, { method: "POST" });
        if (!patchJob(j.id, { cover_letter: res.cover_letter })) return toast(`Cover letter ready for ${j.title}. It's saved in Jobs.`);
        renderJob();
        toast("Cover letter ready");
      }, coverErr),
    );
  }
  const coverSnippet = typeof cover === "string" && cover.trim()
    ? h("p", { class: "ro-cov-prev", text: cover.replace(/\s+/g, " ").trim().slice(0, 115) + (cover.length > 115 ? "…" : "") })
    : null;
  nodes.push(
    lab("For the application"),
    h(
      "div",
      { class: `ro-cov${cover ? " ready" : ""}` },
      h(
        "div",
        { class: "ro-cov-top" },
        h("span", { class: "ro-cov-ic", "aria-hidden": "true" }, icon(cover ? "circle-check" : "file-text")),
        h(
          "div",
          { class: "min0 grow" },
          h(
            "p",
            { class: "ro-cov-t" },
            h("span", { text: "Cover letter" }),
            cover ? h("span", { class: "step-done-pill", text: "Ready" }) : null,
          ),
          h("p", { class: "ap-s", text: "Attached in Apply when the form asks" }),
        ),
        coverEnd,
      ),
      coverSnippet,
    ),
    coverErr,
  );
  return nodes;
}

/* Free "people in this team" search: the job title without level words, so "Senior React Developer (Remote)"
   finds the company's React developers, who can refer you. LinkedIn runs the search; we spend nothing. */
function teamWords(title) {
  return String(title || "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\b(senior|sr|junior|jr|lead|principal|staff|associate|intern(ship)?|trainee|fresher|ii|iii|iv|remote|hybrid|urgent|hiring|immediate|joiner)\b\.?/gi, " ")
    .split(/[-|,/–]/)[0]
    .replace(/\s+/g, " ")
    .trim() || "team";
}

/* Reach: the message for one person (or anyone at the company when person is null) in a sheet over the page
   (user, 2026-12-19): only that person and that message, nothing else beside it. LinkedIn note or email; the sheet
   redraws itself as the user writes or switches. A note written once opens again as it was (no new charge). */
const pDataFinder = () => !!state.people?.email_finder;

function openMessageSheet(person) {
  const j = state.job;
  const ro = state.ro;
  if (!j || !ro) return;
  ro.notes = ro.notes || {};
  ro.emails = ro.emails || {};
  const company = j.company || "the company";
  const pkey = person ? person.url || person.name || "" : "";
  const first = person && person.name ? person.name.split(" ")[0] : "";
  if (!ro.notes[pkey] && state.note && (state.note.person ? state.note.person.url || state.note.person.name || "" : "") === pkey) ro.notes[pkey] = state.note.text;
  openExtSheet(first ? `Message to ${first}` : `Message to someone at ${company}`, (box) => {
    const draw = () => {
      if (!box.isConnected || !state.job || state.job.id !== j.id) return;
      const mode = ro.mode === "email" ? "email" : "note";
      const err = h("div");
      const text = ro.notes[pkey] || "";
      const email = state.job.hr_email;
      const toAddr = person && person.url ? (ro.emails[person.url] && ro.emails[person.url].email) || "" : "";
      const prof = person ? safeUrl(person.url) : null;
      const parts = [];
      if (person) {
        const initials = (person.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
        parts.push(h("div", { class: "ro-who" },
          h("span", { class: `ro-av${person.warm ? " w" : ""}`, text: initials }),
          h("div", { class: "min0 grow" },
            h("p", { class: "ro-n" }, h("span", { class: "ellipsis", text: person.name || "LinkedIn member" }), h("span", { class: `ro-tag${person.warm ? " w" : ""}`, text: person.tag })),
            toAddr ? h("p", { class: "ro-addr", text: toAddr }) : person.headline ? h("p", { class: "ro-hl ellipsis", text: person.headline }) : null),
          prof ? h("a", { class: "ro-chip li", href: prof, target: "_blank", rel: "noopener noreferrer" }, icon("linkedin"), "Profile", icon("arrow-up-right")) : null));
      }
      parts.push(h("div", { class: "fr-seg ro-seg", role: "tablist", "aria-label": "Message type" },
        ...[["note", "LinkedIn note"], ["email", "Email"]].map(([k, label]) =>
          h("button", { type: "button", role: "tab", class: mode === k ? "on" : "", "aria-selected": mode === k ? "true" : "false", onclick: () => { ro.mode = k; draw(); } }, label))));

      const writeNoteNow = (btn) =>
        act(btn, "Writing…", async () => {
          const res = await api(`/api/jobs/${j.id}/linkedin-note`, { method: "POST", body: { name: person?.name || "", headline: person?.headline || "" } });
          ro.notes[pkey] = res.note;
          if (!isOpenJob(j.id)) return toast(`LinkedIn note ready for ${j.title}.`);
          state.note = { text: res.note, person };
          draw();
          if (state.tab === "outreach") renderJob(); // the card's note button turns into "Note ready"
          toast("Note ready");
        }, err, ["Picking a shared connection angle", "Writing concise LinkedIn note"]);
      const writeEmailNow = (btn) =>
        act(btn, "Writing…", async () => {
          const res = await api(`/api/jobs/${j.id}/email`, { method: "POST" });
          if (!patchJob(j.id, { hr_email: res.hr_email })) return toast(`Email ready for ${j.title}. It's saved in Jobs.`);
          draw();
          toast("Email ready");
        }, err, ["Reviewing role highlights", "Drafting subject & recruiter pitch", "Polishing message"]);

      if (mode === "note" && text) {
        // "Copy & open LinkedIn": the note goes to the clipboard and their profile opens; the user presses Connect →
        // Add a note → paste. We never send the request ourselves (LinkedIn bans automated invites).
        const re = h("button", { type: "button", class: "ro-ic-btn", title: "Write it again", "aria-label": "Write the note again" }, icon("refresh-cw"));
        re.addEventListener("click", () => writeNoteNow(re));
        parts.push(
          h("div", { class: "ro-txt", text }),
          h("div", { class: "ro-cnt" }, h("span", { class: text.length <= 300 ? "ok" : "bad", text: text.length <= 300 ? "✓ Fits a connection request" : "Too long for a connection request" }), h("span", { text: `${text.length} / 300` })),
          h("div", { class: "ro-acts" },
            prof
              ? h("a", { class: "p li", href: prof, target: "_blank", rel: "noopener noreferrer", onclick: () => copy(text, "Note copied") }, icon("linkedin"), "Copy & open LinkedIn")
              : h("button", { type: "button", class: "p", onclick: () => copy(text, "Note copied") }, icon("copy"), "Copy note"),
            prof ? h("button", { type: "button", class: "ro-ic-btn", title: "Copy only", "aria-label": "Copy the note", onclick: () => copy(text, "Note copied") }, icon("copy")) : null,
            re),
          prof ? h("p", { class: "ro-how" }, "Then on LinkedIn: ", h("b", { text: "Connect" }), " → ", h("b", { text: "Add a note" }), " → ", h("b", { text: "Ctrl+V" }), " → ", h("b", { text: "Send" })) : null,
        );
      } else if (mode === "note") {
        const w = h("button", { type: "button", class: "pri-btn full lg" }, icon("sparkles"), `Write the note${cost("linkedin_note")}`);
        w.addEventListener("click", () => writeNoteNow(w));
        parts.push(h("p", { class: "ro-d", text: "A short note for the connection request (under 300 characters), written from your resume for this job." }), w);
      } else {
        // Email: the user can write it themselves or let the AI draft it, edit everything, copy the address or the
        // message, and send with Gmail/Outlook/their app. What they type is kept per person while the job is open.
        ro.drafts = ro.drafts || {};
        const d = ro.drafts[pkey] || (ro.drafts[pkey] = {});
        if (d.to == null || (!d.to && toAddr)) d.to = toAddr;
        if (email && !d.aiSeen) { d.subject = email.subject || ""; d.body = email.body || ""; d.aiSeen = email.body; }
        if (email && d.aiSeen !== email.body) { d.subject = email.subject || ""; d.body = email.body || ""; d.aiSeen = email.body; }
        const toIn = h("input", { type: "email", class: "ro-in", placeholder: "name@company.com", value: d.to || "", autocomplete: "off", "aria-label": "To" });
        const subIn = h("input", { type: "text", class: "ro-in", placeholder: `About the ${j.title || "role"} role`, value: d.subject || "", maxlength: "200", "aria-label": "Subject" });
        const bodyIn = h("textarea", { class: "ro-in ro-body", rows: "9", placeholder: `Hi ${first || "there"},\n\n…`, "aria-label": "Message" });
        bodyIn.value = d.body || "";
        toIn.addEventListener("input", () => { d.to = toIn.value.trim(); });
        subIn.addEventListener("input", () => { d.subject = subIn.value; });
        bodyIn.addEventListener("input", () => { d.body = bodyIn.value; });
        const copyTo = h("button", { type: "button", class: "ro-ic-btn", title: "Copy email address", "aria-label": "Copy email address",
          onclick: () => (toIn.value.trim() ? copy(toIn.value.trim(), "Email address copied") : toast("Type their email first")) }, icon("copy"));
        const ai = h("button", { type: "button", class: "sec-btn sm ro-ai" }, icon("sparkles"), email ? "Write again" : "Write it for me");
        ai.title = `Drafted from your resume for this job${costTip("email") ? ` · ${costTip("email")}` : ""}`;
        ai.addEventListener("click", () => writeEmailNow(ai));
        parts.push(
          h("label", { class: "ro-f" }, h("span", { text: "To" }), h("div", { class: "ro-torow" }, toIn, copyTo)),
          !toAddr && person && !person.warm && !pDataFinder() ? h("p", { class: "ro-how", text: "Their email isn't known. Type it if you have it, or copy the message and send it on LinkedIn." }) : null,
          h("label", { class: "ro-f" }, h("span", { text: "Subject" }), subIn),
          h("label", { class: "ro-f" }, h("span", { class: "row between" }, h("span", { text: "Message" }), ai), bodyIn),
          h("div", { class: "ro-acts" },
            mailButton("p", first && d.to ? `Send to ${first} ↗` : "Send ↗", () => subIn.value, () => bodyIn.value, () => toIn.value.trim()),
            h("button", { type: "button", class: "ro-ic-btn", title: "Copy the message", "aria-label": "Copy the message",
              onclick: () => (bodyIn.value.trim() ? copy(`${subIn.value.trim() ? `Subject: ${subIn.value.trim()}\n\n` : ""}${bodyIn.value}`, "Message copied") : toast("Write the message first")) }, icon("copy"))),
        );
      }
      box.replaceChildren(h("div", { class: "ro-sheet" }, ...parts.filter(Boolean), err));
    };
    draw();
  });
}

function linkedinSearch(company, words) {
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${words} ${company}`)}`;
}

const DOCS = {
  hr_email: { title: "Email to the recruiter", path: "email", key: "hr_email", button: "Write recruiter email", busy: "Writing…", coin: "email" },
  cover_letter: { title: "Cover letter", path: "cover-letter", key: "cover_letter", button: "Write cover letter", busy: "Writing…", coin: "cover_letter" },
};

function docCard(kind) {
  const cfg = DOCS[kind];
  const j = state.job;
  const box = h("div", { class: "stack" });
  const err = h("div");
  const value = j[cfg.key];
  const gen = h("button", { class: value ? "sec-btn sm" : "sec-btn full", type: "button" }, (value ? "Rewrite" : cfg.button) + cost(cfg.coin));
  gen.addEventListener("click", () =>
    act(gen, cfg.busy, async () => {
      const res = await api(`/api/jobs/${j.id}/${cfg.path}`, { method: "POST" });
      if (!patchJob(j.id, { [cfg.key]: res[cfg.key] })) return toast(`${cfg.title} ready for ${j.title}. It's saved in Jobs.`);
      renderJob();
      toast(`${cfg.title} ready`);
    }, err, kind === "hr_email"
      ? ["Reviewing role highlights", "Drafting subject & recruiter pitch", "Polishing message"]
      : ["Selecting relevant projects", "Writing tailored cover letter", "Polishing tone"]),
  );
  if (!value) {
    box.append(h("p", { class: "small muted", text: kind === "hr_email" ? "A short email to the recruiter or hiring manager about this role, from your resume." : "A cover letter for this job, from your resume." }));
    box.append(gen, err);
    return box;
  }
  if (kind === "hr_email") {
    const text = `Subject: ${value.subject}\n\n${value.body}`;
    box.append(
      h("div", { class: "doc" }, h("b", { text: value.subject }), "\n\n", value.body),
      h(
        "div",
        { class: "row wrap" },
        h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(text, "Email copied") }, "Copy"),
        mailButton("btn sec-btn sm", "Open in email app", value.subject, value.body),
        gen,
      ),
      err,
    );
  } else {
    box.append(
      h("div", { class: "doc", text: value }),
      h("div", { class: "row wrap" }, h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(value, "Cover letter copied") }, "Copy"), link(`${state.baseUrl}/jobs/${j.id}?tab=cover`, "Edit"), gen),
      err,
    );
  }
  return box;
}

function noteCard() {
  const box = h("div", { class: "stack", id: "note-card" });
  fillNoteCard(box);
  return box;
}

function fillNoteCard(box) {
  const n = state.note;
  const err = h("div");
  const gen = h("button", { class: n ? "sec-btn sm" : "sec-btn full", type: "button" }, (n ? "Rewrite" : "Write LinkedIn connection note") + cost("linkedin_note"));
  gen.addEventListener("click", () => writeNote(gen, n?.person || null, err));
  const parts = n?.person?.name ? [h("p", { class: "small", style: "font-weight:600", text: `To ${n.person.name}` })] : [];
  if (n) {
    parts.push(
      h("div", { class: "doc", text: n.text }),
      h("p", { class: "small muted", text: `${n.text.length}/300 characters` }),
      h("div", { class: "row wrap" }, h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(n.text, "Note copied") }, "Copy"), n.person ? link(n.person.url, "Open profile") : null, gen),
    );
  } else {
    parts.push(h("p", { class: "small muted", text: "A short note (under 300 characters) for a connection request. Or tap \"Write note\" next to a recruiter to address it to them." }), gen);
  }
  parts.push(err);
  box.replaceChildren(...parts.filter(Boolean));
}

function writeNote(button, person, errorSpot) {
  const j = state.job;
  act(button, "Writing…", async () => {
    const res = await api(`/api/jobs/${j.id}/linkedin-note`, { method: "POST", body: { name: person?.name || "", headline: person?.headline || "" } });
    state.note = { text: res.note, person };
    const card = $("note-card");
    if (card) {
      fillNoteCard(card);
    } else if (state.tab === "outreach") {
      renderJob();
    }
    toast("Note ready");
  }, errorSpot, [
    "Picking a shared connection angle",
    "Writing concise LinkedIn note",
  ]);
}

/* ---- Interview */
function interviewTab() {
  const j = state.job;
  const p = j.interview_prep;
  const err = h("div");
  const gen = h("button", { class: p ? "sec-btn sm" : "pri-btn full lg", type: "button", title: p ? "Write the pack again" : null }, icon(p ? "refresh-cw" : "sparkles"), (p ? "Redo" : "Create my prep pack") + cost("interview_prep"));
  gen.addEventListener("click", () => {
    act(gen, "Preparing…", async () => {
      const res = await api(`/api/jobs/${j.id}/interview-prep`, { method: "POST" });
      if (!patchJob(j.id, { interview_prep: res.prep, has_interview_prep: true })) return toast(`Prep pack ready for ${j.title}. It's saved in Jobs.`);
      renderJob();
      toast("Prep pack ready");
    }, err, [
      "Analyzing role & required skills",
      "Mapping STAR stories from resume",
      "Drafting likely questions & weak spots",
    ]);
  });
  const mockUrl = `${state.baseUrl}/jobs/${j.id}?tab=interview`;

  if (!p) {
    const perk = (ic, title, text) => h("div", { class: "perk-row" }, h("span", { class: "perk-ic" }, icon(ic)), h("div", { class: "min0" }, h("strong", { text: title }), h("span", { text })));
    return [
      h(
        "section",
        { class: "card welcome" },
        h("div", { class: "welcome-head" }, h("h2", { class: "welcome-title", text: "Prepare for this interview" }), h("p", { class: "muted", text: `Made for ${j.title || "this role"}${j.company ? ` at ${j.company}` : ""}, from your own resume.` })),
        h(
          "div",
          { class: "perk-list" },
          perk("message-square", "Likely questions", "Why they'd ask each one and what they're testing."),
          perk("list-checks", "Answer outlines", "A STAR outline from your real experience for every question."),
          perk("target", "Your weak spots", "An honest way to answer them, and what to study."),
        ),
        h("div", { class: "stack-8" }, gen, err),
      ),
      h("p", { class: "foot-note" }, "Want to practise out loud? ", link(mockUrl, "Mock interview on the website ↗", "link")),
    ];
  }

  const qs = p.questions || [];
  const weak = p.weak_spots || [];
  const ask = p.questions_to_ask || [];
  const research = p.research_checklist || [];

  const head = h(
    "section",
    { class: "card prep-head" },
    h(
      "div",
      { class: "card-head" },
      h("span", { class: "card-head-ic" }, icon("mic")),
      h("div", { class: "min0 grow" }, h("p", { class: "card-title", text: "Your prep pack" }), h("p", { class: "muted small", text: [qs.length && `${qs.length} questions`, weak.length && `${weak.length} weak spots`, ask.length && `${ask.length} to ask`].filter(Boolean).join(" · ") })),
      gen,
    ),
    link(mockUrl, "Practise a mock interview ↗", "btn pri-btn full"),
    err,
  );

  const section = (ic, title, count, body, extra) =>
    h(
      "section",
      { class: "card prep-sec" },
      h("div", { class: "card-head" }, h("span", { class: "card-head-ic" }, icon(ic)), h("p", { class: "card-title grow", text: title }), count ? h("span", { class: "pill", text: String(count) }) : null, extra || null),
      body,
    );

  const qList = h(
    "div",
    { class: "qa-list" },
    ...qs.map((q, i) =>
      h(
        "details",
        { class: "qa", open: i === 0 },
        h("summary", null, h("span", { class: "qa-n", text: String(i + 1) }), h("span", { class: "qa-q", text: q.question }), icon("chevron-down")),
        h(
          "div",
          { class: "qa-body" },
          q.category ? h("span", { class: "pill", text: q.category }) : null,
          q.why_likely ? h("div", { class: "qa-part" }, h("p", { class: "group-label", text: "Why they'd ask" }), h("p", { text: q.why_likely })) : null,
          q.what_they_test ? h("div", { class: "qa-part" }, h("p", { class: "group-label", text: "What they test" }), h("p", { text: q.what_they_test })) : null,
          q.star_outline
            ? h(
                "div",
                { class: "qa-part" },
                h("div", { class: "row between" }, h("p", { class: "group-label", text: "Your answer outline (STAR)" }), h("button", { class: "icon-btn", type: "button", title: "Copy", "aria-label": "Copy answer outline", onclick: () => copy(q.star_outline, "Outline copied") }, icon("copy"))),
                h("div", { class: "doc", text: q.star_outline }),
              )
            : null,
        ),
      ),
    ),
  );

  const doneKey = `applyalter:research:${j.id}`;
  let doneSet;
  try {
    doneSet = new Set(JSON.parse(localStorage.getItem(doneKey) || "[]"));
  } catch {
    doneSet = new Set();
  }
  const researchList = h(
    "div",
    { class: "check-list" },
    ...research.map((item, i) => {
      const box = h("input", { type: "checkbox", checked: doneSet.has(i) });
      box.addEventListener("change", () => {
        if (box.checked) doneSet.add(i);
        else doneSet.delete(i);
        try {
          localStorage.setItem(doneKey, JSON.stringify([...doneSet]));
        } catch {
          /* storage blocked */
        }
      });
      return h("label", { class: "check-row" }, box, h("span", { text: item }));
    }),
  );

  return [
    head,
    qs.length ? section("message-square", "Likely questions", qs.length, qList) : null,
    weak.length
      ? section(
          "target",
          "Your weak spots",
          weak.length,
          h(
            "div",
            { class: "weak-list" },
            ...weak.map((w) =>
              h(
                "div",
                { class: "weak-item" },
                h("strong", { text: w.topic }),
                w.honest_angle ? h("p", { text: w.honest_angle }) : null,
                w.study_plan ? h("p", { class: "weak-study" }, icon("list-checks"), w.study_plan) : null,
              ),
            ),
          ),
        )
      : null,
    ask.length
      ? section(
          "users",
          "Questions to ask them",
          ask.length,
          h("ul", { class: "bullets" }, ...ask.map((q) => h("li", { text: q }))),
          h("button", { class: "icon-btn", type: "button", title: "Copy all", "aria-label": "Copy all questions", onclick: () => copy(ask.map((q) => `- ${q}`).join("\n"), "Questions copied") }, icon("copy")),
        )
      : null,
    research.length ? section("search", "Research before the call", research.length, researchList) : null,
  ].filter(Boolean);
}

/* ------------------------------------------------------------------ follow the browser */
/* ---- Side menu: This tab · Daily jobs · Today · Jobs · Resume · Profile check · Search & answers · Me. New jobs
   and Tracker sit under Jobs, so the item that holds the open place stays lit. On a wide enough panel the menu is a
   slim strip down the left edge (applyRail); the user can hide it, and the ☰ button then opens it over the page. */
const TAB_OF_VIEW = { tab: "tab", ready: "ready", daily: "daily", today: "today", new: "jobs", jobs: "jobs", resume: "resume", profile: "profile", settings: "settings", me: "me" };
const PRIMARY_TABS = new Set(["tab", "ready", "daily", "jobs", "resume"]);
const DAILY_SEEN_KEY = "applyalterDailySeen";

function renderTabbar() {
  updateHeader();
  const bar = $("tabbar");
  if (!bar) return;
  const on = !!(state.me && !GATE_STEPS.includes(state.me.next_step));
  bar.classList.toggle("hidden", !on);
  $("guide-btn")?.classList.toggle("hidden", !on);
  document.body.classList.toggle("has-tabbar", on);
  if (!on) return;
  // the daily list's count, fetched in the background now and then (never blocks the panel)
  if (!state.dailyLoading && (!state.daily || Date.now() - state.daily.at > DAILY_TTL)) loadDaily().then(updateDailyBadge, () => {});
  updateDailyBadge();
  bar.classList.toggle("six", !!state.me.apply_ready);
  bar.querySelector('[data-view="ready"]')?.classList.toggle("hidden", !state.me.apply_ready);
  const here = TAB_OF_VIEW[state.view === "tab" && state.jobFrom ? state.jobFrom : state.view] || "tab"; // a job opened from a list keeps that list lit
  const activeNav = PRIMARY_TABS.has(here) ? here : null;
  for (const b of bar.querySelectorAll("[data-view]")) {
    if (b.dataset.view === activeNav) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  const moreBtn = $("more-nav-btn");
  if (moreBtn) {
    if (!activeNav) moreBtn.setAttribute("aria-current", "page");
    else moreBtn.removeAttribute("aria-current");
  }
  const due = state.today ? state.today.due.length : 0;
  const setup = state.me.setup;
  const resumeDue = !!(setup && !setup.resume);
  const settingsDue = !!(setup && setup.resume && (!setup.target_role || !setup.apply_profile));
  const giftDue = !!(state.me.daily_coins && state.me.daily_coins.available);
  $("resume-dot")?.classList.toggle("hidden", !resumeDue);
  $("more-dot")?.classList.toggle("hidden", !(due || settingsDue || giftDue));
}

/* The header says where the user is: the open job, else the page or site on this tab, else the bottom tab's page. */
function headerInfo() {
  const v = state.view;
  if (!state.me) {
    if (state.down === "offline") return { ic: "wifi-off", title: "You're offline", sub: "Waiting for network" };
    if (state.down === "busy") return { ic: "cloud-off", title: "Connection paused", sub: "Checking ApplyAlter" };
    return { ic: "lock", title: "Sign in to start" };
  }
  if (state.verifyingPhone || state.me.next_step === "verify_phone") {
    return { ic: "shield-check", title: "Verify mobile number", sub: "SMS verification" };
  }
  if (state.me.next_step === "verify_email") {
    return { ic: "mail", title: "Confirm your email", sub: state.me.email || "" };
  }
  const pages = {
    ready: { ic: "zap", title: "Auto apply", sub: "We prepare and fill, you press Submit" },
    today: { ic: "clock", title: "Follow-ups", sub: "Applications waiting 7+ days" },
    daily: { ic: "calendar-clock", title: "Daily jobs", sub: "New jobs found for you every day" },
    new: { ic: "briefcase-business", title: "Tracker", sub: "New for you" },
    jobs: { ic: "briefcase-business", title: "Tracker", sub: "Saved, applied & interviews" },
    resume: { ic: "file-text", title: "Resume", sub: "Main & tailored versions" },
    profile: { ic: "user-round-check", title: "Profile audit", sub: "LinkedIn & Naukri free check" },
    settings: { ic: "settings", title: "Search & autofill", sub: "Roles, cities & form answers" },
    me: { ic: "user", title: "Account & more", sub: state.me.email || "" },
  };
  if (pages[v]) return pages[v];
  const j = state.job;
  if (j) {
    return {
      letter: (j.company || j.title || "J").trim().charAt(0).toUpperCase(),
      title: j.title || "Untitled job",
      sub: [j.company, j.location].filter(Boolean).join(" · ") || "Saved job",
    };
  }
  const p = state.page;
  const u = (p && p.tabUrl) || "";
  let host = "";
  try {
    host = new URL(u).hostname.replace(/^www\./, "");
  } catch {
    /* not a web page */
  }
  const prof = profilePortal(u);
  if (prof) return { ic: "user-round-check", title: `Your ${prof.name} profile`, sub: "Profile check" };
  const portal = detectJobPortalSite(u);
  // A job open on the page (also a job pane inside a search list) comes before "search".
  if (p && looksLikeJob(p) && (p.title || p.company)) return { letter: (p.company || p.title || "J").trim().charAt(0).toUpperCase(), title: p.title || "Job on this page", sub: [p.company, p.location].filter(Boolean).join(" · ") };
  if (isSearchResultsUrl(u)) return { ic: "search", title: `${portal ? portal.name : "Job"} search`, sub: host };
  if (portal) return { ic: "globe", title: portal.name, sub: "Open a job post" };
  if (host) return { ic: "globe", title: host, sub: "Not a job post" };
  return { ic: "scan-text", title: "This tab", sub: "" };
}

function updateHeader() {
  const t = $("header-title");
  if (!t) return;
  const info = headerInfo();
  t.textContent = info.title;
  t.title = info.title;
  const sub = $("header-sub");
  if (sub) {
    sub.textContent = info.sub || "";
    sub.classList.toggle("hidden", !info.sub);
  }
  const ic = $("top-ic");
  if (ic) {
    ic.classList.toggle("letter", !!info.letter);
    ic.replaceChildren(info.letter ? document.createTextNode(info.letter) : icon(info.ic || "scan-text"));
  }
  headerJobTools();
}

/* An open job's stage and ⋯ menu live in the header (user, 2026-12-19): seen and changed from every job page
   (Overview, Fit, Resume, Reach), instead of a card of their own on Overview. Redrawn only when what they show
   changes, so an open menu isn't closed by an unrelated header update. */
let headerJobKey = "";
function headerJobTools() {
  const slot = $("header-job");
  if (!slot) return;
  if (state.verifyingPhone || (state.me && GATE_STEPS.includes(state.me.next_step))) {
    headerJobKey = "";
    slot.replaceChildren();
    slot.classList.add("hidden");
    return;
  }
  if (state.me && ["daily", "jobs", "resume", "today", "me"].includes(state.view)) {
    const view = state.view;
    const key = `view:${view}`;
    if (headerJobKey !== key || !slot.childElementCount) {
      headerJobKey = key;
      const tip = {
        daily: "Refresh daily jobs",
        jobs: "Refresh tracked jobs",
        resume: "Refresh resume",
        today: "Refresh follow-ups",
        me: "Refresh account",
      }[view];
      const onRefresh = () => {
        if (view === "daily") renderDaily(true);
        else if (view === "jobs") renderJobs(true);
        else if (view === "resume") renderResume(true);
        else if (view === "today") renderToday(true);
        else Promise.all([refreshCoins(), loadTodayDue()]).then(() => { if (state.view === "me") renderMe(); });
      };
      slot.replaceChildren(
        h("button", { class: "icon-btn", type: "button", title: tip, "aria-label": tip, onclick: onRefresh }, icon("refresh-cw")),
      );
    }
    slot.classList.remove("hidden");
    return;
  }
  const j = state.me && state.view === "tab" ? state.job : null;
  if (!j) {
    headerJobKey = "";
    slot.replaceChildren();
    slot.classList.add("hidden");
    return;
  }
  const key = `${j.id}|${j.status}|${j.applied_at || ""}|${state.descOpen ? 1 : 0}|${j.url || ""}|${j.tailored_resume ? 1 : 0}`;
  if (key === headerJobKey && slot.childElementCount) return;
  headerJobKey = key;
  slot.replaceChildren(statusPicker(), jobMoreMenu(j));
  slot.classList.remove("hidden");
}

/* The job's ⋯ menu: read the description, open the post (named after its portal), open on the site, read again,
   save / not for me. */
function jobMoreMenu(j) {
  const applied = !!j.applied_at || ["applied", "interview", "offer"].includes(j.status);
  const src = j.source && j.source !== "manual" ? j.source.charAt(0).toUpperCase() + j.source.slice(1) : "";
  return menuButton("More actions", [
    j.description
      ? { icon: state.descOpen ? "eye-off" : "file-text", label: state.descOpen ? "Hide job description" : "Read job description", onclick: () => { state.descOpen = !state.descOpen; if (state.descOpen) state.tab = "match"; renderJob(); } }
      : null,
    j.url ? { icon: "arrow-up-right", label: src ? `Open on ${src}` : "Open job post", href: j.url } : null,
    !EXTENSION_ONLY ? { icon: "layout-dashboard", label: "Open in ApplyAlter", href: `${state.baseUrl}/jobs/${j.id}` } : null,
    { icon: "refresh-cw", label: "Read this tab again", onclick: () => reloadFromPage() }, // asks first if work would be lost
    j.tailored_resume
      ? { icon: "wand-sparkles", label: "Tailor my resume again", title: costTip("resume"), onclick: () => {
        // this job, read now: the old way clicked a button kept from the last resume screen, which could be
        // another job's (and tailor that one, using sparks)
        state.tab = "resume";
        if (state.tailor) state.tailor.view = "resume";
        startResumeTailor(state.job, { fromScratch: true });
      } }
      : null,
    "-",
    j.status === "shortlisted"
      ? { icon: "bookmark", label: "Remove from saved", onclick: () => setJobStatus(j, "new") }
      : !applied ? { icon: "bookmark", label: "Save for later", onclick: () => setJobStatus(j, "shortlisted") } : null,
    j.status !== "skipped" ? { icon: "thumbs-down", label: "Not for me", onclick: () => setJobStatus(j, "skipped") } : null,
  ]);
}

function meName() {
  const me = state.me || {};
  return me.name || (me.email ? me.email.split("@")[0] : "You");
}

function initialsOf(name) {
  return String(name || "").split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "A";
}

function initTabbar() {
  const bar = $("tabbar");
  if (!bar) return;
  $("guide-btn")?.addEventListener("click", () => {
    if (state.tourStep != null) endTabTour({ stay: true });
    openGuideSheet();
  });
  for (const b of bar.querySelectorAll("button[data-view]")) {
    b.addEventListener("click", () => {
      closeExtSheet();
      if (state.tourStep != null) {
        const idx = TOUR_STEPS.findIndex((s) => s.view === b.dataset.view);
        if (idx >= 0) {
          startTabTour(idx);
          return;
        }
        endTabTour({ stay: true });
      }
      setView(b.dataset.view);
    });
  }
  $("more-nav-btn")?.addEventListener("click", () => {
    closeExtSheet();
    if (state.tourStep != null) {
      const idx = TOUR_STEPS.findIndex((s) => s.view === "me");
      if (idx >= 0) {
        startTabTour(idx);
        return;
      }
      endTabTour({ stay: true });
    }
    setView("me");
  });
}

function setView(v) {
  clearVerifyPhone();
  if (v === "new") v = "jobs"; // "New for you" (jobs our search found) is hidden in the panel for now
  const prevView = state.view;
  if (v === "settings" && prevView !== "settings") {
    state.settingsFrom = ["daily", "jobs", "resume", "today", "me"].includes(prevView) ? prevView : "me";
  }
  // "This tab" again after looking at a job from a list: read the real browser tab.
  const reread = v === "tab" && (state.view !== "tab" || state.jobFrom) && (state.jobFrom || !state.page);
  const pageMoved = v === "tab" && state.view !== "tab" && state.pageStale && !reread;
  if (v !== state.view && v === "resume") state.resumeInfo = null;
  if (v !== state.view && v === "settings") state.settingsData = null;
  state.view = v;
  if (v === "new" || v === "jobs") state.jobsTab = v;
  if (v !== "tab") closeExtSheet();
  renderTabbar();
  scrollMainTop();
  if (reread) {
    state.jobFrom = null;
    detect();
  } else {
    render();
    if (pageMoved) {
      // the browser tab changed while Jobs / Me was open: the usual page-change rules decide (re-read, or ask
      // first when work is open on the job shown)
      state.pageStale = false;
      onPageChange("updated");
    }
  }
}

async function openJobFromList(id, from) {
  state.view = "tab";
  state.jobFrom = from;
  renderTabbar();
  scrollMainTop();
  renderLoading("Opening job…");
  try {
    await loadJob(id);
    renderJob();
  } catch (e) {
    state.jobFrom = null;
    showErrorModal(userMessage(e));
    setView(from);
  }
}

function followupText(m) {
  if (!m) return "";
  if (typeof m === "string") return m;
  return [m.subject ? `Subject: ${m.subject}` : "", m.body || ""].filter(Boolean).join("\n\n");
}

function daysAgo(iso) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return !iso || Number.isNaN(d) ? "" : d <= 0 ? "today" : d === 1 ? "yesterday" : `${d}d ago`;
}

function scorePill(score) {
  if (typeof score !== "number") return h("span", { class: "pill", text: "Not scored" });
  const s = Math.round(score);
  return h("span", { class: s >= 75 ? "pill pill-good" : s >= 50 ? "pill pill-warn" : "pill", text: String(s) });
}

/* Follow-ups due (for the Today badge); quiet on failure. */
async function loadTodayDue() {
  try {
    const due = await api("/api/followups");
    state.today = { at: Date.now(), due: Array.isArray(due) ? due : [] };
  } catch {
    /* keep the old figure */
  }
  renderTabbar();
  if (state.view === "me") renderMe();
}

async function loadSavedJobs(force) {
  if (!force && state.jobsAt && Date.now() - state.jobsAt < 60_000) return;
  const jobs = await api("/api/jobs");
  state.savedJobs = Array.isArray(jobs) ? jobs : [];
  state.jobsAt = Date.now();
  state.jobCounts = null; // the rows now say it (and stay right after a status change: upsertSavedJobCache)
}

/* How many jobs per status, for the Tracker number on "This tab": one small query instead of the 300-row list,
   which loads only where the rows are shown (Tracker, New jobs, Resume, a job site's saved jobs). An older
   server without /counts (404, or 422: "counts" taken for a job id) gets the list as before. */
async function loadJobCounts(force) {
  if (!force && state.jobsAt && Date.now() - state.jobsAt < 60_000) return;
  if (!force && state.jobCounts && Date.now() - state.jobCounts.at < 60_000) return;
  try {
    const r = await api("/api/jobs/counts");
    state.jobCounts = { counts: (r && r.counts) || {}, total: (r && r.total) || 0, at: Date.now() };
  } catch (e) {
    if (e && (e.status === 404 || e.status === 405 || e.status === 422)) return loadSavedJobs(force);
    throw e;
  }
}

/* The title row of a page: only the page's own buttons (every page is in the side menu, so no back arrow).
   New jobs and Tracker share one "Jobs" page with a switch between them. */
function viewHead(title, right) {
  const inJobs = state.view === "new" || state.view === "jobs";
  // The page's name is in the header now; this row only holds page-specific buttons.
  const head =
    right && !inJobs
      ? h(
          "div",
          { class: "view-head" },
          h("div", { class: "view-head-right" }, right),
        )
      : null;
  if (!inJobs) return head;
  const known = !!state.jobsAt;
  const fresh = known ? state.savedJobs.filter((j) => j.status === "new").length : 0;
  const tracked = known ? state.savedJobs.length - fresh : 0;
  const seg = (v, label, n) =>
    h(
      "button",
      { type: "button", role: "tab", class: `seg-btn${state.view === v ? " on" : ""}`, "aria-selected": state.view === v ? "true" : "false", onclick: () => state.view !== v && setView(v) },
      label,
      known ? h("span", { class: "seg-n", text: String(n) }) : null,
    );
  void seg; void fresh; void tracked; // the New / Tracking switch comes back with "New for you"
  return null;
}

function viewError(e, retry) {
  return h(
    "section",
    { class: "card center" },
    h("p", { class: "big", text: "Couldn't load this" }),
    h("p", { class: "muted small", text: userMessage(e) }),
    h("button", { class: "pri-btn full", type: "button", onclick: retry }, "Try again"),
  );
}

/* ---- Daily jobs: the daily job search (backend scheduler.py) in the panel. The user picks the hour their list is
   ready by; the server searches once a day and keeps the new matches. Here: set it up (missing steps, time, on/off,
   email), and the latest list; a job opens in the panel like any saved job (openJobFromList). Same /api/daily as the
   website, so a change made here shows there too. */
const DAILY_TTL = 5 * 60_000;
const DAILY_SHOW = 8;

function indiaDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}

function hourText(n) {
  return new Date(2000, 0, 1, n).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true });
}

function dayText(iso) {
  const day = String(iso || "").slice(0, 10);
  if (day === indiaDay()) return "today";
  if (day === indiaDay(new Date(Date.now() + 86_400_000))) return "tomorrow";
  if (day === indiaDay(new Date(Date.now() - 86_400_000))) return "yesterday";
  return day ? new Date(`${day}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
}

/* Status (and, after a finished run, its jobs), kept a few minutes; one request at a time. */
function loadDaily(force) {
  if (state.dailyLoading) return state.dailyLoading;
  if (!force && state.daily && Date.now() - state.daily.at < DAILY_TTL) return Promise.resolve(state.daily);
  state.dailyLoading = (async () => {
    try {
      const st = await api("/api/daily");
      const list = st.last && st.last.status === "done" ? await api("/api/daily/jobs").catch(() => ({ jobs: [] })) : { jobs: [] };
      state.daily = { at: Date.now(), st, jobs: list.jobs || [] };
      return state.daily;
    } finally {
      state.dailyLoading = null;
    }
  })();
  return state.dailyLoading;
}

/* Today's list is in and the user hasn't opened Daily jobs since. */
function dailyFresh() {
  const d = state.daily;
  const last = d && d.st.last;
  return !!(last && last.status === "done" && last.date === indiaDay() && d.jobs.length && state.dailySeen !== last.date);
}

function updateDailyBadge() {
  const b = $("daily-count");
  if (!b) return;
  const n = dailyFresh() ? state.daily.jobs.length : 0;
  b.textContent = n > 99 ? "99+" : String(n);
  b.classList.toggle("hidden", !n);
  b.setAttribute("aria-label", `${n} new job${n === 1 ? "" : "s"} today`);
}

function dailySummary(st) {
  if (!st.admin_on) return "Paused for now";
  const left = Object.values(st.steps || {}).filter((v) => !v).length;
  if (!st.ready) return `Set up: ${left} step${left === 1 ? "" : "s"} left`;
  if (!st.chosen) return "Off";
  return `On · ready by ${hourText(st.hour)} every day${st.last && st.last.status === "done" ? ` · last: ${st.last.new_jobs} new` : ""}`;
}

async function saveDaily(body) {
  try {
    const st = await api("/api/daily", { method: "PUT", body });
    state.daily = { ...(state.daily || { jobs: [] }), at: Date.now(), st };
    if (state.view === "daily") renderDaily();
    updateDailyBadge();
    toast("Saved");
  } catch (e) {
    showErrorModal(userMessage(e));
    if (state.view === "daily") renderDaily();
  }
}

function openDailyPrefsSheet(st) {
  openExtSheet("Daily preferences", (box) => {
    let hourVal = st.custom_hour ? String(st.hour) : "default";
    let dailyOn = !!st.chosen;
    let emailOn = !!st.email_digest;
    const quickHours = [6, 8, 10].filter((x) => st.hours.includes(x));
    const slotLabel = (x) => hourText(x).replace(":00 ", " ");
    const draw = () => {
      const selNum = hourVal === "default" ? st.default_hour : Number(hourVal);
      const isQuick = quickHours.includes(selNum);
      const moreSel = h(
        "select",
        {
          class: `status-select df-sh-sel${isQuick ? " hidden" : ""}`,
          "aria-label": "Choose exact India time hour",
          onchange: (e) => {
            hourVal = e.target.value;
            draw();
          },
        },
        h("option", { value: "default", text: `${hourText(st.default_hour)} (usual)` }),
        ...st.hours.filter((x) => x !== st.default_hour).map((x) => h("option", { value: String(x), text: hourText(x) })),
      );
      moreSel.value = hourVal;

      const slots = h(
        "div",
        { class: "df-sh-slots" },
        ...quickHours.map((x) =>
          h(
            "button",
            {
              type: "button",
              class: `df-sh-slot${selNum === x ? " on" : ""}`,
              onclick: () => {
                hourVal = x === st.default_hour ? "default" : String(x);
                draw();
              },
            },
            slotLabel(x),
          ),
        ),
        h(
          "button",
          {
            type: "button",
            class: `df-sh-slot${!isQuick ? " on" : ""}`,
            onclick: () => {
              moreSel.classList.toggle("hidden");
            },
          },
          !isQuick ? slotLabel(selNum) : "More ▾",
        ),
      );

      const toggleRow = (title, sub, on, disabled, onClick) =>
        h(
          "div",
          { class: "dx-row" },
          h("div", { class: "dx-rtxt" }, h("b", { text: title }), h("small", { text: sub })),
          h("button", {
            type: "button",
            class: `ap-tg${on ? " on" : ""}`,
            role: "switch",
            "aria-checked": on ? "true" : "false",
            "aria-label": title,
            disabled: !!disabled,
            onclick: onClick,
          }),
        );

      const saveBtn = h("button", { type: "button", class: "pri-btn full lg" }, "Done");
      saveBtn.addEventListener("click", () =>
        act(saveBtn, "", async () => {
          const body = {
            on: dailyOn,
            email_digest: emailOn,
            ...(hourVal === "default" ? { default_hour: true } : { hour: Number(hourVal) }),
          };
          await saveDaily(body);
          closeExtSheet();
        }),
      );

      box.replaceChildren(
        h(
          "div",
          { class: "stack", style: "gap:14px" },
          h("div", null, h("p", { class: "small", style: "font-weight:650;margin-bottom:7px", text: "Ready by (India time)" }), slots, moreSel),
          h(
            "div",
            { class: "dx-list" },
            toggleRow("Search every day", "Free background job board scan", dailyOn, false, () => {
              dailyOn = !dailyOn;
              draw();
            }),
            toggleRow("Email morning digest", "Send top matches to your inbox", emailOn, !dailyOn, () => {
              emailOn = !emailOn;
              draw();
            }),
          ),
          saveBtn,
        ),
      );
    };
    draw();
  });
}

async function renderDaily(force) {
  if (force || !state.daily) mountView(loadingCard("Getting your daily jobs…"));
  try {
    await loadDaily(force);
    if (state.searchPlan === undefined) await loadMatchProfile().catch(() => null);
  } catch (e) {
    if (state.view === "daily") mountView(viewError(e, () => renderDaily(true)));
    return;
  }
  if (state.view !== "daily") return;
  const { st, jobs } = state.daily;
  if (st.last && st.last.status === "done" && jobs.length && state.dailySeen !== st.last.date) {
    state.dailySeen = st.last.date; // seen: the strip's count goes away
    chrome.storage.local.set({ [DAILY_SEEN_KEY]: st.last.date }).catch(() => {});
  }
  renderTabbar();

  const plan = state.searchPlan;
  const roleLabel = plan ? `${plan.role}${plan.city ? ` · ${plan.city}` : ""}` : "Target role saved";
  const running = !!(state.run && state.run.running) || !!(st.last && (st.last.status === "queued" || st.last.status === "running"));
  const runErr = h("div");

  const sendVerifyEmail = (btn) =>
    act(btn, "", async () => {
      const r = await api("/api/auth/resend-verification", { method: "POST" });
      toast(r.message || "Link sent. Check your email.");
    });

  const hourSel = (compact = true) => {
    const sel = h(
      "select",
      {
        class: `status-select${compact ? " dx-sel" : ""}`,
        "aria-label": "Ready by (India time)",
        onchange: (e) => saveDaily(e.target.value === "default" ? { default_hour: true } : { hour: Number(e.target.value) }),
      },
      h("option", { value: "default", text: `${hourText(st.default_hour)} IST` }),
      ...st.hours.filter((x) => x !== st.default_hour).map((x) => h("option", { value: String(x), text: `${hourText(x)} IST` })),
    );
    sel.value = st.custom_hour ? String(st.hour) : "default";
    return sel;
  };

  // ---- PHASE 1: SETUP (Step 1: Role -> Step 2: Mobile -> Step 3: Email)
  if (!st.ready) {
    const defs = [
      {
        key: "search",
        done: !!st.steps.search,
        ic: "briefcase-business",
        title: "Choose your target role",
        sub: "Tell ApplyAlter what role and city you want. We search top portals every morning for free.",
        cta: "Set target role & city",
        shortCta: "Add role",
        doneTitle: roleLabel,
        doneSub: "Target role for daily search",
        doneTag: "Saved",
        act: () => setView("settings"),
      },
      {
        key: "verified",
        done: !!st.steps.verified,
        ic: "smartphone",
        title: "Verify your mobile number",
        sub: "A quick 10-second SMS check unlocks free automatic daily job matching every morning.",
        cta: "Verify with OTP",
        shortCta: "Verify",
        doneTitle: "Mobile number verified",
        doneSub: "Account ready for daily runs",
        doneTag: "Verified",
        act: () => renderVerifyPhone(true),
      },
      {
        key: "email",
        done: !!st.steps.email,
        ic: "mail",
        title: "Confirm your email address",
        sub: `One click on your verification link activates your daily morning digest at ${hourText(st.hour)} IST.`,
        cta: "Send confirmation link",
        shortCta: "Send link",
        doneTitle: "Email address confirmed",
        doneSub: "Morning digest destination",
        doneTag: "Confirmed",
        act: (btn) => sendVerifyEmail(btn),
      },
    ];
    const doneCount = defs.filter((d) => d.done).length;
    const focusStep = defs.find((d) => !d.done) || defs[0];
    const stepIdx = Math.min(3, doneCount + 1);

    const ctaBtn = h("button", { type: "button", class: "dx-cta" }, icon(focusStep.ic), h("span", { text: focusStep.cta }), icon("arrow-right"));
    ctaBtn.addEventListener("click", () => focusStep.act(ctaBtn));

    const hero = h(
      "section",
      { class: "dx-hero" },
      h(
        "div",
        { class: "dx-top" },
        h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Daily Shortlist"),
        h("span", { class: "dx-step-pill", text: `Step ${stepIdx} of 3` }),
      ),
      h("h2", { class: "dx-h", text: focusStep.title }),
      h("p", { class: "dx-sub", text: focusStep.sub }),
      h(
        "div",
        { class: "dx-bars", "aria-hidden": "true" },
        ...defs.map((d) => h("i", { class: d.done ? "ok" : d.key === focusStep.key ? "now" : "" })),
      ),
      ctaBtn,
    );

    const others = defs.filter((d) => d.key !== focusStep.key);
    const listCard = h(
      "section",
      { class: "dx-list" },
      ...others.map((d) => {
        const right = d.done
          ? h("span", { class: "dx-rtag", text: d.doneTag })
          : (() => {
              const b = h("button", { type: "button", class: "dx-rbtn", text: d.shortCta });
              b.addEventListener("click", () => d.act(b));
              return b;
            })();
        return h(
          "div",
          { class: "dx-row" },
          h(
            "div",
            { class: "dx-rl" },
            h("span", { class: `dx-ric${d.done ? " ok" : ""}` }, icon(d.done ? "check" : d.ic)),
            h("div", { class: "dx-rtxt" }, h("b", { text: d.done ? d.doneTitle : d.title }), h("small", { text: d.done ? d.doneSub : d.sub.split(".")[0] })),
          ),
          right,
        );
      }),
      h(
        "div",
        { class: "dx-row" },
        h(
          "div",
          { class: "dx-rl" },
          h("span", { class: "dx-ric" }, icon("clock")),
          h("div", { class: "dx-rtxt" }, h("b", { text: "Ready by (India time)" }), h("small", { text: st.chosen ? (st.email_digest ? "Auto-search & email digest on" : "Auto-search on") : "Switched off" })),
        ),
        hourSel(true),
      ),
    );

    mountView(hero, listCard);
    return;
  }

  // ---- PHASE 2A: READY, NO DAILY JOBS IN TODAY'S LIST YET
  const last = st.last;
  if (!jobs.length) {
    const statusPill = running
      ? h("span", { class: "dx-live-pill" }, h("span", { class: "dx-live-dot" }), "Searching")
      : !st.admin_on
        ? h("span", { class: "dx-live-pill warn" }, h("span", { class: "dx-live-dot" }), "Paused")
        : !st.chosen
          ? h("span", { class: "dx-live-pill off" }, h("span", { class: "dx-live-dot" }), "Off")
          : h("span", { class: "dx-live-pill" }, h("span", { class: "dx-live-dot" }), "Active");

    const heroTitle = running
      ? "Searching job boards now…"
      : !st.admin_on
        ? "Daily search paused"
        : !st.chosen
          ? "Daily auto-search is off"
          : st.soon
            ? "Starting your daily search"
            : `Scheduled for ${hourText(st.hour)} IST`;

    let heroSub = `Daily auto-search is armed for ${roleLabel}. Don't want to wait until morning?`;
    if (running) heroSub = "Scanning LinkedIn, Naukri & company career pages. New matches will appear right here.";
    else if (!st.admin_on) heroSub = "Scheduled daily runs are temporarily paused. Your settings are saved.";
    else if (!st.chosen) heroSub = "Turn on daily shortlist to get fresh matched jobs automatically every morning.";
    else if (last && last.status === "done") heroSub = `Last scan ${dayText(last.date)} found ${last.new_jobs} new job${last.new_jobs === 1 ? "" : "s"}. Run a fresh scan anytime.`;
    else if (last && last.status === "skipped") heroSub = `Last run skipped (${last.reason || "nothing new"}). You can scan manually below.`;

    const primaryBtn = running
      ? h("button", { type: "button", class: "dx-cta", disabled: true }, h("span", { class: "spinner xs" }), h("span", { text: "Checking job boards…" }))
      : !st.chosen
        ? h("button", { type: "button", class: "dx-cta", onclick: () => saveDaily({ on: true }) }, icon("calendar-clock"), h("span", { text: "Turn on daily shortlist" }))
        : h("button", { type: "button", class: "dx-cta" }, icon("search"), h("span", { text: "Run search now · Free" }));
    if (!running && st.chosen) primaryBtn.addEventListener("click", () => startRun(primaryBtn, runErr));

    const hero = h(
      "section",
      { class: "dx-hero" },
      h(
        "div",
        { class: "dx-top" },
        h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Daily Autopilot"),
        statusPill,
      ),
      h("h2", { class: "dx-h", text: heroTitle }),
      h("p", { class: "dx-sub", text: heroSub }),
      primaryBtn,
    );

    const scheduleLabel = `${hourText(st.hour)} IST · ${st.chosen ? (st.email_digest ? "Email On" : "In-app only") : "Off"}`;
    const listCard = h(
      "section",
      { class: "dx-list" },
      h(
        "div",
        { class: "dx-row" },
        h("div", { class: "dx-rl" }, h("span", { class: "dx-ric ok" }, icon("check")), h("div", { class: "dx-rtxt" }, h("b", { text: roleLabel }), h("small", { text: "Role & location filter" }))),
        h("button", { type: "button", class: "dx-rbtn", onclick: () => setView("settings") }, "Edit"),
      ),
      h(
        "div",
        { class: "dx-row" },
        h("div", { class: "dx-rl" }, h("span", { class: "dx-ric ok" }, icon("clock")), h("div", { class: "dx-rtxt" }, h("b", { text: scheduleLabel }), h("small", { text: st.next_at && st.on ? `Next scan ${dayText(st.next_at)}` : "Tap Schedule to adjust" }))),
        h("button", { type: "button", class: "dx-rbtn", onclick: () => openDailyPrefsSheet(st) }, "Schedule"),
      ),
      h(
        "div",
        { class: "dx-row" },
        h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("globe")), h("div", { class: "dx-rtxt" }, h("b", { text: "Scan LinkedIn directly" }), h("small", { text: SEARCH_BADGES ? "Instant live match % badges on results" : "Opens a LinkedIn job search" }))),
        h("button", { type: "button", class: "dx-rbtn", onclick: () => openPortalSearch(FIND_PORTALS[0]) }, "Open ↗"),
      ),
    );

    mountView(hero, runErr, listCard);
    return;
  }

  // ---- PHASE 2B: ACTIVE DAILY SHORTLIST FEED
  const shown = state.dailyAll ? jobs : jobs.slice(0, DAILY_SHOW);
  const strip = h(
    "div",
    { class: "df-strip" },
    h(
      "div",
      { class: "df-strip-l" },
      h("span", { class: "df-strip-ic" }, icon("calendar-clock")),
      h(
        "div",
        { class: "df-strip-t" },
        h("b", { text: `${jobs.length} match${jobs.length === 1 ? "" : "es"} ${dayText(last?.date) || "today"} · ${hourText(st.hour)} IST` }),
        h("span", { text: st.on ? (last?.emailed ? "Auto-search On · Emailed" : "Auto-search On · In app") : !st.chosen ? "Auto-search Off" : "Ready" }),
      ),
    ),
    h("button", { type: "button", class: "df-strip-btn", onclick: () => openDailyPrefsSheet(st) }, icon("settings"), "Edit"),
  );

  const runNowBtn = running
    ? h("span", { class: "df-run-sm", style: "cursor:default" }, h("span", { class: "spinner xs" }), "Searching…")
    : h("button", { type: "button", class: "df-run-sm" }, icon("refresh-cw"), "Run now");
  if (!running) runNowBtn.addEventListener("click", () => startRun(runNowBtn, runErr));

  const feedHead = h("div", { class: "df-fhead" }, h("strong", { text: "Picked for you" }), runNowBtn);

  const jobCards = h(
    "div",
    { class: "df-jobs" },
    ...shown.map((j) => {
      const initials = (j.company || j.title || "J").trim().charAt(0).toUpperCase();
      const s = typeof j.score === "number" ? Math.round(j.score) : null;
      const fitCls = s !== null ? (s >= 75 ? "df-fit" : s >= 50 ? "df-fit mid" : "df-fit warn") : "df-fit mid";
      const fitLabel = s !== null ? `${s}% fit` : `${j.skill_count} skill${j.skill_count === 1 ? "" : "s"}`;
      const saved = j.status === "shortlisted";
      const saveBtn = h(
        "button",
        { type: "button", class: `df-ic${saved ? " on" : ""}`, title: saved ? "Saved" : "Save job", "aria-label": saved ? "Saved" : "Save job" },
        icon(saved ? "bookmark-check" : "bookmark"),
      );
      saveBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        setJobStatus(j, saved ? "new" : "shortlisted", saveBtn);
      });
      const skipBtn = h(
        "button",
        { type: "button", class: "df-ic", title: "Not for me", "aria-label": "Not for me" },
        icon("thumbs-down"),
      );
      skipBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        setJobStatus(j, "skipped", skipBtn);
      });

      return h(
        "article",
        { class: "df-job" },
        h(
          "button",
          { type: "button", class: "df-jmain", onclick: () => openJobFromList(j.id, "daily") },
          h(
            "div",
            { class: "df-jtop" },
            h("span", { class: "df-av", text: initials }),
            h("div", { class: "df-jtxt" }, h("b", { text: j.title || "Untitled role" }), h("small", { text: [j.company, j.location || "Location flexible"].filter(Boolean).join(" · ") })),
            h("span", { class: fitCls, text: fitLabel }),
          ),
          j.skills && j.skills.length
            ? h("div", { class: "df-tags" }, ...j.skills.slice(0, 4).map((sk) => h("span", { text: sk })))
            : null,
        ),
        h(
          "div",
          { class: "df-jfoot" },
          h("button", { type: "button", class: "df-open", onclick: () => openJobFromList(j.id, "daily") }, "Check fit & tailor", icon("arrow-right")),
          h("div", { class: "df-acts" }, saveBtn, skipBtn),
        ),
      );
    }),
  );

  const moreBtn = jobs.length > DAILY_SHOW
    ? h("button", { class: "sec-btn full", type: "button", onclick: () => { state.dailyAll = !state.dailyAll; renderDaily(); } }, state.dailyAll ? "Show fewer" : `Show all ${jobs.length}`)
    : null;

  mountView(strip, runErr, feedHead, jobCards, moreBtn);
}

async function renderToday(force) {
  const stale = force || !state.today || Date.now() - state.today.at > 60_000;
  const backBtn = h("button", { type: "button", class: "sub-back", onclick: () => setView("me") }, icon("arrow-left"), "Account & more");
  if (stale) {
    mountView(backBtn, loadingCard("Checking follow-ups…"));
    try {
      const due = await api("/api/followups");
      state.today = { at: Date.now(), due: Array.isArray(due) ? due : [] };
    } catch (e) {
      if (state.view === "today") mountView(backBtn, viewError(e, () => renderToday(true)));
      return;
    }
  }
  if (state.view !== "today") return;
  renderTabbar();
  const due = state.today.due;

  const hero = h(
    "section",
    { class: "dx-hero" },
    h(
      "div",
      { class: "dx-top" },
      h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Follow-ups"),
      h("span", { class: `dx-live-pill${due.length ? "" : ""}`, text: due.length ? `${due.length} due` : "All caught up" }),
    ),
    h("h2", { class: "dx-h", text: due.length ? `${due.length} application${due.length === 1 ? "" : "s"} waiting 7+ days` : "All caught up" }),
    h("p", { class: "dx-sub", text: due.length ? "A short polite follow-up after a week keeps your application visible without spamming." : "ApplyAlter alerts you right here whenever an applied job gets no reply after 7 days." }),
  );

  if (!due.length) {
    const goTracker = h(
      "section",
      { class: "dx-list" },
      h(
        "button",
        { type: "button", class: "dx-row mo-row-btn", onclick: () => setView("jobs") },
        h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("briefcase-business")), h("div", { class: "dx-rtxt" }, h("b", { text: "Review applied jobs" }), h("small", { text: "View all stages inside Tracker" }))),
        h("span", { class: "dx-rr" }, icon("chevron-right")),
      ),
    );
    mountView(backBtn, hero, goTracker);
    return;
  }

  const cards = h(
    "div",
    { class: "df-jobs" },
    ...due.map((f) => {
      const j = f.job || {};
      const sent = h("button", { class: "fu-sec", type: "button" }, "I sent it");
      sent.addEventListener("click", () =>
        act(sent, "", async () => {
          const updated = await api(`/api/jobs/${j.id}/followup`, { method: "POST" });
          if (state.job && state.job.id === j.id) state.job = { ...state.job, ...updated };
          state.followup = undefined;
          state.today.due = state.today.due.filter((d) => d.job.id !== j.id);
          renderToday();
          toast("Follow-up recorded");
        }),
      );
      return h(
        "article",
        { class: "fu-card" },
        h(
          "button",
          { type: "button", class: "fu-top", onclick: () => openJobFromList(j.id, "today") },
          h("div", { class: "min0 grow" }, h("b", { text: [j.title, j.company].filter(Boolean).join(" · ") || "Job" }), h("small", { text: `Applied ${daysAgo(j.applied_at)} · No reply yet` })),
          icon("arrow-up-right"),
        ),
        h(
          "div",
          { class: "fu-acts" },
          h(
            "button",
            {
              class: "fu-pri",
              type: "button",
              onclick: () => {
                state.tab = "match";
                openJobFromList(j.id, "today");
              },
            },
            "Write follow-up",
          ),
          sent,
        ),
      );
    }),
  );
  mountView(backBtn, hero, cards);
}

const JOB_FILTERS = [["all", "All"], ["shortlisted", "Saved"], ["applied", "Applied"], ["interview", "Interview"], ["offer", "Offer"], ["rejected", "Rejected"], ["skipped", "Skipped"]];

async function renderJobs(force) {
  if (force || !state.jobsAt || Date.now() - state.jobsAt > 60_000) {
    if (!state.jobsAt || force) mountView(loadingCard("Loading your tracker…"));
    try {
      await loadSavedJobs(force);
      if (state.searchPlan === undefined) await loadMatchProfile().catch(() => null);
    } catch (e) {
      if (state.view === "jobs") mountView(viewError(e, () => renderJobs(true)));
      return;
    }
  } else if (state.searchPlan === undefined) {
    loadMatchProfile().then(() => state.view === "jobs" && renderJobs());
  }
  if (state.view !== "jobs") return;
  renderTabbar();

  // New jobs (found by search, not picked yet) live under Daily; Tracker keeps what the user saved/applied to.
  const all = state.savedJobs.filter((j) => j.status !== "new");
  const plan = state.searchPlan;
  const roleLabel = plan ? `${plan.role}${plan.city ? ` · ${plan.city}` : ""}` : "Set your target role";

  if (!all.length) {
    const heroBtn = plan
      ? h("button", { type: "button", class: "dx-cta", onclick: () => openPortalSearch(FIND_PORTALS[0]) }, icon("search"), h("span", { text: "Browse LinkedIn with match %" }), icon("arrow-up-right"))
      : h("button", { type: "button", class: "dx-cta", onclick: () => setView("settings") }, icon("target"), h("span", { text: "Set your target role & city" }), icon("arrow-right"));

    const hero = h(
      "section",
      { class: "dx-hero" },
      h(
        "div",
        { class: "dx-top" },
        h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Application Tracker"),
        h("span", { class: "dx-step-pill", text: "0 saved" }),
      ),
      h("h2", { class: "dx-h", text: "Track every job in one place" }),
      h("p", { class: "dx-sub", text: "Open any job on LinkedIn, Naukri or a company site and press Save to track your fit, resume & interviews." }),
      heroBtn,
    );

    const listCard = h(
      "section",
      { class: "dx-list" },
      h(
        "div",
        { class: "dx-row" },
        h("div", { class: "dx-rl" }, h("span", { class: `dx-ric${plan ? " ok" : ""}` }, icon("target")), h("div", { class: "dx-rtxt" }, h("b", { text: roleLabel }), h("small", { text: "Target role & city" }))),
        h("button", { type: "button", class: "dx-rbtn", onclick: () => setView("settings") }, plan ? "Change" : "Set role"),
      ),
      plan
        ? h(
            "div",
            { class: "dx-row" },
            h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("globe")), h("div", { class: "dx-rtxt" }, h("b", { text: "Naukri · 7 days" }), h("small", { text: SEARCH_BADGES ? "Opens with live fit badges" : "Opens the newest posts" }))),
            h("button", { type: "button", class: "dx-rbtn", onclick: () => openPortalSearch(FIND_PORTALS[2]) }, "Open ↗"),
          )
        : null,
      plan
        ? h(
            "div",
            { class: "dx-row" },
            h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("globe")), h("div", { class: "dx-rtxt" }, h("b", { text: "Indeed · Foundit" }), h("small", { text: "More portals for your role" }))),
            h(
              "div",
              { class: "row", style: "gap:5px" },
              h("button", { type: "button", class: "dx-rbtn", onclick: () => openPortalSearch(FIND_PORTALS[1]) }, "Indeed ↗"),
              h("button", { type: "button", class: "dx-rbtn", onclick: () => openPortalSearch(FIND_PORTALS[3]) }, "Foundit ↗"),
            ),
          )
        : null,
    );

    mountView(hero, listCard);
    return;
  }

  const count = (k) => (k === "all" ? all.length : all.filter((j) => j.status === k).length);
  const filterCount = (k) => (k === "interview+offer" ? count("interview") + count("offer") : count(k));
  if (state.jobsFilter !== "all" && !filterCount(state.jobsFilter)) state.jobsFilter = "all";

  const savedCnt = count("shortlisted");
  const appliedCnt = count("applied");
  const intCnt = count("interview") + count("offer");
  const intTarget = count("interview") && count("offer") ? "interview+offer" : count("offer") ? "offer" : "interview";
  const intActive = ["interview", "offer", "interview+offer"].includes(state.jobsFilter);

  const kpi = (num, label, key, active) =>
    h(
      "button",
      {
        type: "button",
        class: `tr-kpi${active ? " on" : ""}`,
        onclick: () => {
          state.jobsFilter = active ? "all" : key;
          renderJobs();
        },
      },
      h("b", { text: String(num) }),
      h("span", { text: label }),
    );

  const pipe = h(
    "section",
    { class: "tr-pipe", "aria-label": "Pipeline summary" },
    h(
      "div",
      { class: "tr-pipe-top" },
      h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Pipeline"),
      h("span", { class: "dx-step-pill", text: `${all.length} job${all.length === 1 ? "" : "s"}` }),
    ),
    h(
      "div",
      { class: "tr-kpis" },
      kpi(savedCnt, "Saved", "shortlisted", state.jobsFilter === "shortlisted"),
      kpi(appliedCnt, "Applied", "applied", state.jobsFilter === "applied"),
      kpi(intCnt, "Interview", intTarget, intActive),
    ),
  );

  const listWrap = h("div", { class: "tr-jobs" });
  const clrBtn = h("button", { type: "button", class: `tr-search-clr${state.jobsQuery ? "" : " hidden"}`, title: "Clear search", "aria-label": "Clear search" }, icon("x"));
  const searchInp = h("input", {
    type: "search",
    value: state.jobsQuery || "",
    placeholder: "Search role or company…",
    "aria-label": "Search tracked jobs",
  });

  const hint = (j) =>
    j.status === "shortlisted" ? (typeof j.score !== "number" ? "Next: check your fit" : j.has_tailored_resume ? "Next: apply with autofill" : "Next: tailor resume") :
    j.status === "applied" ? (j.applied_at ? `Applied ${daysAgo(j.applied_at)}` : "Applied") :
    j.status === "interview" ? "Prepare for interview" :
    "";

  const drawCards = () => {
    const q = (state.jobsQuery || "").trim().toLowerCase();
    const matchStage = (j) =>
      state.jobsFilter === "all" ||
      (state.jobsFilter === "interview+offer" ? j.status === "interview" || j.status === "offer" : j.status === state.jobsFilter);
    const filtered = all
      .filter(matchStage)
      .filter((j) => !q || `${j.title || ""} ${j.company || ""} ${j.location || ""}`.toLowerCase().includes(q))
      .slice()
      .sort((a, b) => String(b.status_at || "").localeCompare(String(a.status_at || "")));

    if (!filtered.length) {
      listWrap.replaceChildren(
        h(
          "div",
          { class: "card center", style: "padding:22px 16px" },
          h("p", { class: "big", text: q ? "No matching jobs" : "Nothing in this stage" }),
          h("p", { class: "small muted", text: q ? `No tracked jobs match "${q}".` : "Try another stage pill above." }),
        ),
      );
      return;
    }

    listWrap.replaceChildren(
      ...filtered.slice(0, 60).map((j) => {
        const initials = (j.company || j.title || "J").trim().charAt(0).toUpperCase();
        const s = typeof j.score === "number" ? Math.round(j.score) : null;
        const fitCls = s !== null ? (s >= 75 ? "df-fit" : s >= 50 ? "df-fit mid" : "df-fit warn") : null;
        const hText = hint(j);
        const sel = h(
          "select",
          {
            class: `status-select tr-stage-sel s-${j.status || "shortlisted"}`,
            "aria-label": `Stage of ${j.title || "this job"}`,
            onclick: (e) => e.stopPropagation(),
            onchange: (e) => setJobStatus(j, e.target.value),
          },
          ...Object.entries(STATUS_LABELS).map(([k, label]) => h("option", { value: k, selected: j.status === k }, label)),
        );

        return h(
          "article",
          { class: "tr-job" },
          h(
            "button",
            { type: "button", class: "tr-jmain", onclick: () => openJobFromList(j.id, "jobs") },
            h("span", { class: "tr-av", text: initials }),
            h("div", { class: "tr-jtxt" }, h("b", { text: j.title || "Untitled job" }), h("small", { text: [j.company, j.location].filter(Boolean).join(" · ") || "Saved job" })),
            s !== null ? h("span", { class: fitCls, text: `${s}% fit` }) : h("span", { class: "lrow-go", text: "→" }),
          ),
          h(
            "div",
            { class: "tr-jfoot" },
            h(
              "button",
              { type: "button", class: `tr-next${j.status === "applied" || !hText ? " muted" : ""}`, onclick: () => openJobFromList(j.id, "jobs") },
              hText ? h("span", { text: hText }) : h("span", { text: "Open job" }),
              j.status === "applied" ? null : icon("arrow-right"),
            ),
            sel,
          ),
        );
      }),
    );
  };

  searchInp.addEventListener("input", () => {
    state.jobsQuery = searchInp.value;
    clrBtn.classList.toggle("hidden", !state.jobsQuery);
    drawCards();
  });
  clrBtn.addEventListener("click", () => {
    state.jobsQuery = "";
    searchInp.value = "";
    clrBtn.classList.add("hidden");
    drawCards();
    searchInp.focus();
  });

  const searchBar = h("div", { class: "tr-search" }, icon("search"), searchInp, clrBtn);

  const filterRow = h(
    "div",
    { class: "tr-filters", role: "tablist", "aria-label": "Filter by stage" },
    ...JOB_FILTERS.filter(([k]) => k === "all" || count(k)).map(([k, label]) => {
      const isChipOn = state.jobsFilter === k || (state.jobsFilter === "interview+offer" && (k === "interview" || k === "offer"));
      return h(
        "button",
        {
          type: "button",
          role: "tab",
          class: `tr-chip${isChipOn ? " on" : ""}`,
          "aria-selected": isChipOn ? "true" : "false",
          onclick: () => {
            state.jobsFilter = k;
            renderJobs();
          },
        },
        `${label} ${count(k)}`,
      );
    }),
  );

  drawCards();

  const portalStrip = plan
    ? h(
        "div",
        { class: "tr-portals" },
        h("span", { text: "Browse:" }),
        h(
          "div",
          { class: "tr-pchips" },
          ...[FIND_PORTALS[0], FIND_PORTALS[2], FIND_PORTALS[1]].map((p) =>
            h("button", { type: "button", class: "tr-pchip", onclick: () => openPortalSearch(p) }, `${p.name} ↗`),
          ),
        ),
      )
    : null;

  const boardLink = !EXTENSION_ONLY
    ? h("div", { class: "row between small muted", style: "padding:0 2px" }, h("span", { text: all.length > 60 ? `Showing top 60 of ${all.length}` : "Board view, notes & reply rate" }), link(`${state.baseUrl}/tracker`, "Open board ↗", "link small"))
    : null;

  mountView(pipe, searchBar, filterRow, listWrap, portalStrip, boardLink);
}

function themePicker() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const raw = meta ? meta.getAttribute("content") : "light dark";
  const cur = raw === "light" || raw === "dark" ? raw : "system";
  return h(
    "div",
    { id: "theme-picker", class: "theme-picker", role: "radiogroup", "aria-label": "Theme" },
    ["system", "light", "dark"].map((m) =>
      h(
        "button",
        {
          type: "button",
          role: "radio",
          "data-theme": m,
          "aria-checked": m === cur ? "true" : "false",
          "aria-label": m[0].toUpperCase() + m.slice(1),
          title: m === "system" ? "Same as your computer" : m[0].toUpperCase() + m.slice(1),
          onclick: async (e) => {
            applyExtensionTheme(m, e);
            await chrome.storage.local.set({ applyalterTheme: m });
          },
        },
        icon({ system: "monitor", light: "sun", dark: "moon" }[m]),
      ),
    ),
  );
}

/* Which ApplyAlter server the panel talks to. Only for development (the local build points at localhost:3000):
   the store build is fixed to applyalter.in, so real users never see this box. */
function siteAddressBox() {
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(state.baseUrl || "")) return null;
  const input = h("input", { type: "url", placeholder: "https://applyalter.in", value: state.baseUrl, "aria-label": "Site address" });
  const save = h("button", { class: "sec-btn sm", type: "button" }, "Save");
  save.addEventListener("click", async () => {
    const next = (input.value || "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^/\s]+$/i.test(next)) {
      input.classList.add("invalid");
      return;
    }
    input.classList.remove("invalid");
    await chrome.storage.local.set({ applyalterBaseUrl: next });
    state.baseUrl = next;
    state.view = "tab";
    state.today = null;
    state.jobsAt = 0;
    state.jobCounts = null;
    start();
  });
  return h(
    "details",
    { class: "menu-adv fold" },
    h("summary", null, icon("settings"), h("span", { text: "Site address" }), h("span", { class: "fold-val", text: state.baseUrl.replace(/^https?:\/\//, "") }), icon("chevron-down")),
    h("div", { class: "row" }, input, save),
    h("p", { class: "hint", text: "Developer only: the server this panel talks to. Hidden in the store build." }),
  );
}

/* Everything about one account's work on a job: dropped on log out and when another account logs in, so the next
   person never sees (or fills a form with) the last one's resume, answers or notes. */
function clearJobWork() {
  window.ApplyReady?.reset();
  state.job = null;
  state.jobFrom = null;
  state.applySession = null;
  state.applyContext = null;
  state.askSubmit = null;
  state.pendingSubmit = null;
  state.pendingAnswers = {};
  state.marked = null;
  state.profileOffer = null;
  state.note = null;
  state.people = state.warm = state.followup = undefined;
  state.ro = null;
  state.reqs = null;
  state.tailor = freshTailor();
  state.tailorRun = null;
  state.apply = freshApply();
  state.lastJob = null;
  // Each tab's job (for "Applying for … from your <site> tab") belongs to the account that opened it: the next
  // person signing in on this Chrome must not be offered it.
  try {
    chrome.storage.session?.remove([TAB_JOBS_KEY, LAST_JOB_KEY, FILL_KEY, SENT_KEY]).catch(() => {});
  } catch {
    /* session storage is a nice-to-have */
  }
}

function clearAccountCaches() {
  clearJobWork();
  state.me = null;
  state.authMode = "login";
  state.view = "tab";
  state.job = null;
  state.jobFrom = null;
  state.today = null;
  state.daily = null;
  state.resumeInfo = null;
  state.settingsData = null;
  state.searchPlan = undefined;
  state.matchProfile = null;
  state.masterText = undefined;
  state.jobsAt = 0;
  state.jobCounts = null;
  state.savedJobs = [];
  state.settingsFrom = null;
  state.accountOpen = false;
  state.dailyGiftChecked = false;
  state.onboardingChecked = false;
  state.tourStep = null;
  endTabTour({ stay: true });
}

async function logOut() {
  const ok = await confirmModal({
    kind: "question",
    title: "Log out of ApplyAlter?",
    text: "You'll be logged out on the ApplyAlter site in this browser too.",
    confirmText: "Log out",
  });
  if (!ok) return;
  busyModal("Logging you out…");
  let res = null;
  try {
    [res] = await Promise.all([
      fetch(`${state.baseUrl}/api/auth/logout`, { method: "POST", credentials: "include", signal: AbortSignal.timeout(READ_TIMEOUT_MS) }),
      sleep(500), // long enough to be read, no flash
    ]);
  } catch {
    /* offline or no answer: told below */
  }
  if (!res || !res.ok) {
    // still logged in: say so instead of pretending
    showErrorModal(!navigator.onLine ? MSG.offline : MSG.busy, "You're still logged in", navigator.onLine);
    return;
  }
  clearAccountCaches();
  try {
    await start();
  } finally {
    Swal.close();
  }
  toast("You're logged out.");
}

/* Open a profile on the browser tab: the panel's profile check takes over there. */
async function openOnTab(url) {
  try {
    const [tab] = await ownTab();
    if (tab) await chrome.tabs.update(tab.id, { url });
    else await chrome.tabs.create({ url });
  } catch {
    window.open(url, "_blank", "noopener");
  }
  state.view = "tab";
  renderTabbar();
}

/* ------------------------------------------------------------------ New jobs: what ApplyAlter's own search found */
/* The same search as the website's "Find jobs now" (POST /api/run): free, no AI. It also runs once a day by itself. */
function loadingCard(text) {
  return h("section", { class: "card center" }, h("span", { class: "spinner" }), h("p", { class: "muted", text }));
}

async function checkRun() {
  try {
    state.run = await api("/api/run");
    if (state.run && state.run.running) pollRun();
  } catch {
    /* the button still works */
  }
}

function pollRun() {
  clearTimeout(state.runTimer);
  state.runTimer = setTimeout(async () => {
    let s;
    try {
      s = await api("/api/run");
    } catch {
      return pollRun();
    }
    state.run = s;
    if (s.running) {
      if (state.view === "new") renderNew();
      else if (state.view === "daily") renderDaily();
      return pollRun();
    }
    if (s.error) toast(s.error);
    else {
      const n = s.result && s.result.new_jobs;
      toast(n ? `Search done: ${n} new job${n === 1 ? "" : "s"}` : "Search done: no new jobs this time");
    }
    try {
      await Promise.all([loadSavedJobs(true), state.view === "daily" ? loadDaily(true).catch(() => null) : Promise.resolve()]);
    } catch {
      /* the list keeps the old jobs */
    }
    if (["new", "today", "jobs", "daily"].includes(state.view)) render();
    else renderTabbar();
  }, 3000);
}

async function startRun(btn, err) {
  await act(btn, "", async () => {
    try {
      state.run = await api("/api/run", { method: "POST", body: { use_ai: false } });
    } catch (e) {
      if (!/already in progress/i.test(e.message || "")) throw e;
      state.run = { running: true };
    }
    toast("Searching job boards for your roles…");
    pollRun();
    if (state.view === "daily") renderDaily();
    else renderNew();
  }, err);
}

function postedLabel(j) {
  const t = Date.parse(j.fetched_at || "");
  if (!Number.isNaN(t) && Date.now() - t < 86_400_000) return "Found today";
  return j.posted ? `Posted ${j.posted}` : "";
}

/* Move a job to another stage (Save, Not for me, Applied...): the panel's lists and badges follow. */
async function setJobStatus(j, to, btn) {
  const run = async () => {
    const updated = await api(`/api/jobs/${j.id}`, { method: "PATCH", body: { status: to } });
    upsertSavedJobCache({ ...j, ...updated, status: to });
    if (state.job && state.job.id === j.id) state.job = { ...state.job, ...updated, status: to };
    if (state.daily && Array.isArray(state.daily.jobs)) {
      if (to === "skipped") state.daily.jobs = state.daily.jobs.filter((x) => x.id !== j.id);
      else state.daily.jobs = state.daily.jobs.map((x) => (x.id === j.id ? { ...x, status: to } : x));
    }
    if (state.searchTracker.active) runSearchHighlight(false, { quiet: true });
    toast(to === "skipped" ? "Moved to Skipped" : `Moved to ${STATUS_LABELS[to] || to}`);
    render();
  };
  if (btn) await act(btn, "", run);
  else {
    // from a menu that has closed: no button to put a spinner on
    const slow = setTimeout(() => toast("Saving…"), 300);
    await run().catch((e) => showErrorModal(userMessage(e))).finally(() => clearTimeout(slow));
  }
}

async function renderNew(force) {
  if (force || !state.jobsAt || Date.now() - state.jobsAt > 60_000) {
    if (!state.jobsAt || force) mountView(viewHead("New jobs"), loadingCard("Loading new jobs…"));
    try {
      await loadSavedJobs(force);
    } catch (e) {
      if (state.view === "new") mountView(viewHead("New jobs"), viewError(e, () => renderNew(true)));
      return;
    }
  }
  if (state.view !== "new") return;
  if (state.searchPlan === undefined) loadMatchProfile().then(() => state.view === "new" && renderNew());
  renderTabbar();

  const rank = (j) => (typeof j.score === "number" ? 1000 + j.score : 0) + (j.skill_matches || []).length;
  const list = state.savedJobs
    .filter((j) => j.status === "new")
    .sort((a, b) => rank(b) - rank(a) || String(b.fetched_at || "").localeCompare(String(a.fetched_at || "")));
  const running = !!(state.run && state.run.running);
  const plan = state.searchPlan;
  const err = h("div");
  const runBtn = h("button", { class: running ? "sec-btn full" : "pri-btn full", type: "button", disabled: running || !plan }, running ? "Searching job boards…" : "Find new jobs now");
  if (!running && plan) runBtn.addEventListener("click", () => startRun(runBtn, err));

  const searchCard = h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "row between", style: "align-items:flex-start;gap:8px" },
      h("div", { class: "min0" }, h("p", { class: "big", text: "Jobs found for you" }), h("p", { class: "small muted", text: "ApplyAlter searches job boards and company career pages for your roles. Free, and it runs by itself every day." })),
    ),
    plan
      ? h(
          "div",
          { class: "row between small", style: "gap:8px;padding:8px 10px;border-radius:12px;background:var(--surface-2)" },
          h("span", { class: "min0" }, h("span", { class: "muted", text: "Looking for " }), h("b", { text: plan.role }), h("span", { class: "muted", text: ` · ${plan.city || "India"}${plan.remote ? " · Remote OK" : ""}` })),
          h("button", { class: "link small", type: "button", onclick: () => setView("settings") }, "Change"),
        )
      : plan === null
        ? h("div", { class: "row between small", style: "gap:8px" }, h("span", { class: "muted", text: "Tell ApplyAlter which roles you want first." }), h("button", { class: "pri-btn sm", type: "button", onclick: () => setView("settings") }, "Set roles"))
        : null,
    running ? h("div", { class: "run-note" }, h("span", { class: "spinner sm" }), h("span", { text: "Searching now. Takes a minute or two; keep browsing, the list updates by itself." })) : null,
    runBtn,
    err,
  );

  const shown = list.slice(0, 40);
  const listCard = list.length
    ? h(
        "section",
        { class: "card", style: "padding:6px 14px" },
        h(
          "div",
          { class: "rows" },
          shown.map((j) => {
            const save = h("button", { class: "pri-btn sm", type: "button" }, "Save");
            save.addEventListener("click", () => setJobStatus(j, "shortlisted", save));
            const skip = h("button", { class: "sec-btn sm", type: "button" }, "Not for me");
            skip.addEventListener("click", () => setJobStatus(j, "skipped", skip));
            const skills = (j.skill_matches || []).slice(0, 3);
            return h(
              "div",
              { class: "lrow" },
              h("button", { class: "lrow-head", type: "button", onclick: () => openJobFromList(j.id, "new") }, h("strong", { text: [j.title, j.company].filter(Boolean).join(" · ") || "Job" }), typeof j.score === "number" ? scorePill(j.score) : h("span", { class: "lrow-go", text: "→" })),
              h("span", { class: "small muted", text: [j.location, j.salary, postedLabel(j)].filter(Boolean).join(" · ") }),
              skills.length ? h("span", { class: "small", style: "color:var(--success)", text: `✓ ${skills.join(", ")}${(j.skill_matches || []).length > 3 ? ` +${j.skill_matches.length - 3}` : ""}` }) : null,
              h("div", { class: "jrow-actions" }, save, skip),
            );
          }),
        ),
      )
    : h(
        "section",
        { class: "card stack" },
        h("p", { class: "big", text: running ? "Looking for jobs…" : "No new jobs right now" }),
        h("p", { class: "small muted", text: running ? "They show up here as soon as the search ends." : "Press Find new jobs now, or save a job from any site with This tab." }),
      );

  mountView(
    viewHead("New jobs", list.length ? h("span", { class: "pill", text: `${list.length} new` }) : null),
    searchCard,
    listCard,
    list.length > shown.length ? h("div", { class: "row between small muted", style: "padding:0 2px" }, h("span", { text: `Showing ${shown.length} of ${list.length}` }), link(`${state.baseUrl}/jobs`, "See all ↗", "link small")) : null,
    findJobsCard(),
  );
}

/* ------------------------------------------------------------------ Resume: the master resume and tailored ones */
/* Editing happens in the website's resume builder (room for the full editor); the panel shows, previews and uploads. */
async function openPdfPreview(resume, btn) {
  const template = pdfTemplate();
  await act(btn, "Opening…", async () => {
    const res = await fetch(`${state.baseUrl}/api/resume/pdf`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume, template, font: pdfFont(template), one_page: pdfOnePage() }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(errorText(body, res.status), res.status);
    }
    warnIfNotFitted(res);
    const url = URL.createObjectURL(await res.blob());
    try {
      await chrome.tabs.create({ url });
    } catch {
      window.open(url, "_blank", "noopener");
    }
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  });
}

async function previewTailored(jobId, btn) {
  try {
    const job = state.job && state.job.id === jobId && state.job.tailored_resume ? state.job : await api(`/api/jobs/${jobId}`);
    if (!job.tailored_resume) throw new ApiError("This job has no tailored resume yet.", 400);
    await openPdfPreview(job.tailored_resume, btn);
  } catch (e) {
    showErrorModal(userMessage(e));
  }
}

function resThumb(onclick) {
  return h("button", { class: "res-thumb", type: "button", "aria-label": "Preview", onclick }, h("i", { class: "h" }), h("i", { class: "m" }), h("i", { class: "n" }), h("i", { class: "s" }), h("i", { class: "m" }), h("i", { class: "m" }), h("i", { class: "n" }), h("i", { class: "s" }), h("i", { class: "m" }), h("i", { class: "n" }));
}

async function uploadResume(file, btn, err) {
  await act(btn, "", async () => {
    if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) throw new ApiError("Upload a .pdf, .docx, .txt or .md file.", 400);
    if (file.size > 5 * 1024 * 1024) throw new ApiError("Resume file is larger than 5 MB.", 400);
    const form = new FormData();
    form.append("file", file, file.name);
    const res = await fetch(`${state.baseUrl}/api/resume`, { method: "POST", credentials: "include", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(errorText(data, res.status), res.status);
    state.resumeInfo = null;
    state.resumeFileKind = undefined; // My design follows the new file
    state.masterText = undefined;
    state.matchProfile = null;
    state.searchPlan = undefined;
    state.settingsData = null;
    state.daily = null;
    await refreshCoins(); // the setup checklist and the sidebar dots
    toast(data.personalized ? "Resume saved. Your roles were filled in from it." : "Resume saved");
    renderResume(true);
  }, err);
}

async function renderResume(force) {
  if (force || !state.resumeInfo) {
    mountView(loadingCard("Loading your resume…"));
    try {
      const info = await api("/api/resume");
      let check = null;
      if (info && info.characters) {
        try {
          check = await api("/api/resume/check");
        } catch {
          /* the health card is optional */
        }
      }
      try {
        await loadSavedJobs();
      } catch {
        /* tailored list stays empty */
      }
      state.resumeInfo = { info: info || {}, check };
    } catch (e) {
      if (state.view === "resume") mountView(viewError(e, () => renderResume(true)));
      return;
    }
  }
  if (state.view !== "resume") return;
  const { info, check } = state.resumeInfo;
  const b = state.baseUrl;
  const has = !!info.characters;
  const err = h("div");
  const fileIn = h("input", { type: "file", accept: ".pdf,.docx,.txt,.md", class: "hidden", "aria-label": "Resume file" });
  const upBtn = h("button", { class: has ? "rs-btn-g" : "dx-cta", type: "button", onclick: () => fileIn.click() }, icon("upload"), h("span", { text: has ? "Replace" : "Upload your resume" }));
  fileIn.addEventListener("change", () => {
    const f = fileIn.files && fileIn.files[0];
    if (f) uploadResume(f, upBtn, err);
    fileIn.value = "";
  });
  const viewUrl = `${b}/api/resume/view`;

  if (!has) {
    const hero = h(
      "section",
      { class: "dx-hero" },
      h(
        "div",
        { class: "dx-top" },
        h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Master Resume"),
        h("span", { class: "dx-step-pill", text: "0 uploaded" }),
      ),
      h("h2", { class: "dx-h", text: "Add your master resume" }),
      h("p", { class: "dx-sub", text: "Every fit check, tailored resume and form autofill uses only verified facts from your resume. PDF, DOCX, TXT or MD (max 5 MB)." }),
      upBtn,
    );

    const listCard = h(
      "section",
      { class: "dx-list" },
      h(
        "div",
        { class: "dx-row" },
        h("div", { class: "dx-rl" }, h("span", { class: "dx-ric ok" }, icon("pencil")), h("div", { class: "dx-rtxt" }, h("b", { text: "No resume file yet?" }), h("small", { text: "Create one with 3 ATS templates" }))),
        link(`${b}/score?tab=builder`, "Build one ↗", "dx-rbtn"),
      ),
      h(
        "div",
        { class: "dx-row" },
        h("div", { class: "dx-rl" }, h("span", { class: "dx-ric ok" }, icon("circle-check")), h("div", { class: "dx-rtxt" }, h("b", { text: "Auto-fills your search profile" }), h("small", { text: "Extracts target roles & experience" }))),
      ),
      h(
        "div",
        { class: "dx-row" },
        h("div", { class: "dx-rl" }, h("span", { class: "dx-ric ok" }, icon("shield-check")), h("div", { class: "dx-rtxt" }, h("b", { text: "Free ATS health check" }), h("small", { text: "Checks missing links & formatting" }))),
      ),
    );

    mountView(hero, err, listCard, fileIn);
    return;
  }

  const fails = check && Array.isArray(check.items) ? check.items.filter((x) => !x.ok) : [];
  const checkBadge = check && typeof check.total === "number"
    ? h("span", { class: `dx-live-pill${fails.length ? "" : ""}`, text: fails.length ? `${check.passed}/${check.total} checks` : `${check.passed}/${check.total} passed ✓` })
    : h("span", { class: "dx-live-pill", text: "Active" });

  const masterHero = h(
    "section",
    { class: "dx-hero" },
    h(
      "div",
      { class: "dx-top" },
      h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Master Resume"),
      checkBadge,
    ),
    h("h2", { class: "dx-h", text: info.name || "Your master resume" }),
    h("p", { class: "dx-sub", text: "Used for job fit scores, tailored versions and form autofill." }),
    h(
      "div",
      { class: "rs-acts" },
      h("a", { class: "rs-btn-w", href: safeUrl(viewUrl), target: "_blank", rel: "noopener noreferrer" }, icon("eye"), "Preview ↗"),
      upBtn,
    ),
    h(
      "div",
      { class: "rs-builder-lnk" },
      h("span", { text: "Need to edit sections?" }),
      h("a", { class: "rs-blnk", href: safeUrl(`${b}/score?tab=builder`), target: "_blank", rel: "noopener noreferrer" }, "Edit in builder ↗"),
    ),
  );

  let healthCard = null;
  if (fails.length) {
    healthCard = h(
      "section",
      { class: "rs-card" },
      h(
        "div",
        { class: "rs-chead" },
        h("strong", { text: `${fails.length} quick fix${fails.length === 1 ? "" : "es"} · Free` }),
        h("a", { href: safeUrl(`${b}/score`), target: "_blank", rel: "noopener noreferrer" }, "Full report ↗"),
      ),
      ...fails.slice(0, 4).map((x) =>
        h(
          "div",
          { class: "rs-fix" },
          h("span", { class: "rs-fdot", "aria-hidden": "true" }),
          h("div", { class: "rs-ftxt" }, h("b", { text: x.text }), x.fix ? h("small", { text: x.fix }) : null),
        ),
      ),
    );
  }

  const tailored = state.savedJobs.filter((j) => j.has_tailored_resume).sort((a, c) => String(c.status_at || "").localeCompare(String(a.status_at || "")));
  const tailoredHead = h(
    "div",
    { class: "rs-sec" },
    h("strong", { text: "Tailored resumes" }),
    h("span", { text: String(tailored.length) }),
  );

  const tailoredList = tailored.length
    ? h(
        "div",
        { class: "rs-vers" },
        ...tailored.slice(0, 20).map((j) => {
          const initials = (j.company || j.title || "J").trim().charAt(0).toUpperCase();
          const s = typeof j.score === "number" ? Math.round(j.score) : null;
          const fitCls = s !== null ? (s >= 75 ? "df-fit" : s >= 50 ? "df-fit mid" : "df-fit warn") : null;
          const pv = h("button", { class: "rs-pdf", type: "button", title: "Preview PDF", "aria-label": `Preview the resume for ${j.title || "this job"}` }, icon("eye"));
          pv.addEventListener("click", (e) => {
            e.stopPropagation();
            previewTailored(j.id, pv);
          });
          return h(
            "article",
            { class: "rs-ver" },
            h(
              "button",
              { class: "rs-ver-main", type: "button", onclick: () => openJobFromList(j.id, "resume") },
              h("span", { class: "rs-av", text: initials }),
              h("div", { class: "rs-vtxt" }, h("b", { text: j.title || "Untitled role" }), h("small", { text: [j.company, STATUS_LABELS[j.status]].filter(Boolean).join(" · ") })),
              s !== null ? h("span", { class: fitCls, text: `${s}%` }) : null,
            ),
            pv,
          );
        }),
      )
    : h(
        "div",
        { class: "rs-card", style: "padding:14px" },
        h("p", { class: "small muted", text: "Open any job and press Tailor resume. Your tailored PDFs appear here to preview anytime." }),
      );

  mountView(masterHero, err, healthCard, tailoredHead, tailoredList, fileIn);
}

/* ------------------------------------------------------------------ Settings: job search, apply profile, panel */
const splitList = (v) => [...new Set(String(v || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean))];

async function renderSettings(force) {
  const fromView = state.settingsFrom || "me";
  const fromLabel = { daily: "Daily jobs", jobs: "Tracker", resume: "Resume", today: "Follow-ups", me: "Account & more" }[fromView] || "Account & more";
  const backBtn = h("button", { type: "button", class: "sub-back", onclick: () => setView(fromView) }, icon("arrow-left"), fromLabel);
  if (force || !state.settingsData) {
    mountView(backBtn, loadingCard("Loading your settings…"));
    try {
      const [cfg, ap] = await Promise.all([api("/api/config"), api("/api/apply/profile")]);
      state.settingsData = { cfg: cfg || {}, ap: ap || {} };
    } catch (e) {
      if (state.view === "settings") mountView(backBtn, viewError(e, () => renderSettings(true)));
      return;
    }
  }
  if (state.view !== "settings") return;
  mountView(
    backBtn,
    searchSettingsCard(),
    applyProfileCard(),
    siteAddressBox(),
    !EXTENSION_ONLY ? h("div", { class: "row between small muted", style: "padding:0 2px" }, h("span", { text: "Skills, title filters & job alerts" }), link(`${state.baseUrl}/settings/search`, "More on the website ↗", "link small")) : null,
  );
}

function searchSettingsCard() {
  const cfg = state.settingsData.cfg;
  const s = cfg.search || {};
  const field = (label, input, hint) => h("label", { class: "field" }, h("span", null, label), input, hint ? h("span", { class: "field-hint", text: hint }) : null);
  const roles = h("input", { type: "text", value: (s.keywords || []).join(", "), placeholder: "e.g. React Developer, Frontend Engineer" });
  const cities = h("input", { type: "text", value: (s.locations || []).join(", "), placeholder: "e.g. Bengaluru, Pune" });
  const exp = h("input", { type: "number", min: "0", max: "60", step: "0.5", value: cfg.profile && typeof cfg.profile.experience_years === "number" ? String(cfg.profile.experience_years) : "" });
  const remote = h("input", { type: "checkbox", checked: !!s.remote_ok });
  const err = h("div");
  const save = h("button", { class: "pri-btn sm", type: "button" }, "Save");
  save.addEventListener("click", () =>
    act(save, "Saving…", async () => {
      const kw = splitList(roles.value);
      if (!kw.length) {
        roles.classList.add("invalid");
        throw new ApiError("Add at least one role you want.", 400);
      }
      roles.classList.remove("invalid");
      const next = JSON.parse(JSON.stringify(cfg));
      next.search = { ...(next.search || {}), keywords: kw, locations: splitList(cities.value), remote_ok: remote.checked };
      const years = exp.value.trim();
      if (years !== "") next.profile = { ...(next.profile || {}), experience_years: Number(years) };
      await api("/api/config", { method: "PUT", body: next });
      state.settingsData.cfg = await api("/api/config");
      state.matchProfile = null;
      state.searchPlan = undefined;
      state.daily = null;
      await refreshCoins();
      toast("Saved. New searches and Match % use these roles.");
      renderSettings();
    }, err),
  );
  return h(
    "section",
    { class: "card stack" },
    h("div", null, h("p", { class: "big", text: "Job search" }), h("p", { class: "small muted", text: "The roles and cities ApplyAlter searches for, and scores every job against." })),
    h(
      "div",
      { class: "form-grid" },
      field("Roles you want", roles, "Separate with commas. The first one is used for quick searches."),
      field("Cities", cities, "Leave empty for all of India."),
      field("Total experience (years)", exp),
      h("label", { class: "check-row" }, remote, "Remote jobs are OK"),
    ),
    err,
    h("div", { class: "save-row" }, h("span", { class: "small muted", text: "Also changes it on the website." }), save),
  );
}

function applyProfileCard() {
  const ap = state.settingsData.ap;
  const fields = ap.fields || {};
  const profile = ap.profile || {};
  const suggested = ap.suggested || {};
  const essential = (ap.essential || []).filter((k) => fields[k]);
  const rest = Object.keys(fields).filter((k) => !essential.includes(k));
  const inputs = {};
  const typeOf = { email: "email", phone: "tel", url: "url", number: "number" };
  const make = (k) => {
    const f = fields[k];
    const cur = profile[k] === null || profile[k] === undefined ? "" : String(profile[k]);
    let el;
    if (f.kind === "choice") {
      el = h("select", null, [["", "Not set"], ["yes", "Yes"], ["no", "No"]].map(([v, t]) => h("option", { value: v, selected: cur === v }, t)));
    } else {
      const sug = suggested[k] === null || suggested[k] === undefined ? "" : String(suggested[k]);
      el = h("input", { type: typeOf[f.kind] || "text", value: cur, placeholder: sug || "", inputmode: f.kind === "number" ? "decimal" : null });
    }
    inputs[k] = el;
    return h("label", { class: "field" }, h("span", null, f.label), el);
  };
  const missing = ap.missing || [];
  const fillBtn = h("button", { class: "link small", type: "button" }, "Fill empty boxes from my resume");
  fillBtn.addEventListener("click", () => {
    let n = 0;
    for (const [k, el] of Object.entries(inputs)) {
      const sug = suggested[k];
      if (el.tagName === "INPUT" && !el.value && sug !== null && sug !== undefined && String(sug) !== "") {
        el.value = String(sug);
        n += 1;
      }
    }
    toast(n ? `Filled ${n} box${n === 1 ? "" : "es"}. Check them, then Save.` : "Nothing to fill from your resume");
  });
  const err = h("div");
  const save = h("button", { class: "pri-btn sm", type: "button" }, "Save");
  save.addEventListener("click", () =>
    act(save, "Saving…", async () => {
      const body = { ...profile };
      for (const [k, el] of Object.entries(inputs)) body[k] = el.value.trim();
      const res = await api("/api/apply/profile", { method: "PUT", body });
      state.settingsData.ap = { ...ap, profile: res.profile, missing: res.missing || [], saved: true };
      if (state.apply) state.apply.profile = undefined;
      await refreshCoins();
      toast("Saved. Application forms fill with these answers.");
      renderSettings();
    }, err),
  );
  return h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "row between", style: "align-items:flex-start;gap:8px" },
      h("div", { class: "min0" }, h("p", { class: "big", text: "Apply profile" }), h("p", { class: "small muted", text: "Answered once here, filled into every application form." })),
      h("span", { class: missing.length ? "pill pill-warn" : "pill pill-good", text: missing.length ? `${missing.length} to fill` : "Ready" }),
    ),
    Object.keys(suggested).length ? fillBtn : null,
    h("div", { class: "form-grid" }, essential.map(make)),
    rest.length ? h("details", { class: "more-fields" }, h("summary", null, `More answers (${rest.length})`), h("div", { class: "form-grid" }, rest.map(make))) : null,
    err,
    h("div", { class: "save-row" }, !EXTENSION_ONLY ? link(`${state.baseUrl}/settings/apply`, "Saved answers ↗", "link small") : h("span"), save),
  );
}

/* An external row (opens the ApplyAlter site in a new tab). */
function railRow(href, title, sub) {
  return h("a", { class: "lrow", href: safeUrl(href), target: "_blank", rel: "noopener noreferrer" }, h("span", { class: "row between" }, h("strong", { text: title }), h("span", { class: "lrow-go", text: "↗" })), h("span", { class: "small muted", text: sub }));
}

/* ---- Profile audit: open the user's own profile on a job site; "This tab" then reads it when they ask. */
function renderProfileHub() {
  const here = profilePortal(state.page && state.page.tabUrl);
  const backBtn = h("button", { type: "button", class: "sub-back", onclick: () => setView("me") }, icon("arrow-left"), "Account & more");

  const ctaBtn = here
    ? h("button", { type: "button", class: "dx-cta", onclick: () => setView("tab") }, icon("user-round-check"), h("span", { text: `Check your ${here.name} profile` }), icon("arrow-right"))
    : h("button", { type: "button", class: "dx-cta", onclick: () => openOnTab("https://www.linkedin.com/in/me/") }, icon("linkedin"), h("span", { text: "Open LinkedIn profile" }), icon("arrow-up-right"));

  const hero = h(
    "section",
    { class: "dx-hero" },
    h(
      "div",
      { class: "dx-top" },
      h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Free Audit"),
      h("span", { class: "dx-step-pill", text: "0 Sparks" }),
    ),
    h("h2", { class: "dx-h", text: here ? `Your ${here.name} profile is open` : "Get found by recruiters" }),
    h("p", { class: "dx-sub", text: "Open your LinkedIn or Naukri profile. ApplyAlter scores your headline, summary & skills against live roles." }),
    ctaBtn,
  );

  const listCard = h(
    "section",
    { class: "dx-list" },
    h(
      "button",
      { type: "button", class: "dx-row mo-row-btn", onclick: () => openOnTab("https://www.naukri.com/mnjuser/profile") },
      h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("globe")), h("div", { class: "dx-rtxt" }, h("b", { text: "Naukri profile" }), h("small", { text: "Score headline, summary & skills" }))),
      h("span", { class: "dx-rr" }, icon("arrow-up-right")),
    ),
    here
      ? h(
          "button",
          { type: "button", class: "dx-row mo-row-btn", onclick: () => openOnTab("https://www.linkedin.com/in/me/") },
          h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("linkedin")), h("div", { class: "dx-rtxt" }, h("b", { text: "LinkedIn profile" }), h("small", { text: "Headline, About & keywords" }))),
          h("span", { class: "dx-rr" }, icon("arrow-up-right")),
        )
      : null,
    h(
      "div",
      { class: "dx-row" },
      h("div", { class: "dx-rl" }, h("span", { class: "dx-ric n" }, icon("shield-check")), h("div", { class: "dx-rtxt" }, h("b", { text: "Nothing edited automatically" }), h("small", { text: "You copy & save suggestions yourself (also works on Instahyre & Foundit)" }))),
    ),
  );

  mountView(backBtn, hero, listCard);
}

/* ---- Account, all in the panel (user, 2026-12-19: no need to open the website). Same APIs as the website's
   Account page; each part opens in place, and the ones that need data load it only when opened. */
const fmtDay = (v) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

function profileCompletionCard(me) {
  const pr = me.profile;
  if (!pr || pr.percent >= 100) return null;
  const left = (pr.items || []).filter((x) => !x.done);
  return h("section", { class: "card ac-progress" },
    h("div", { class: "row between" }, h("strong", { text: "Finish your account" }), h("span", { class: "muted small", text: `${pr.percent}%` })),
    h("span", { class: "rt-meter", "aria-hidden": "true" }, h("i", { style: `width:${pr.percent}%` })),
    left.length ? h("p", { class: "muted small", text: `Left: ${left.map((x) => x.label).join(", ")}` }) : null);
}

function accountSections(me) {
  let billP = null;
  const bill = () => (billP ||= api("/api/billing"));
  const field = (label, input) => h("label", { class: "field" }, h("span", null, label), input);
  const errBox = () => h("div");
  // A part whose body is built the first time it opens (so the Me tab never waits on billing or feedback).
  const part = (id, ic, title, meta, build) => {
    const body = h("div", { class: "ac-body" });
    const el = acc(h("span", { class: "ac-title" }, icon(ic), title), body, { group: "me", id, meta });
    let built = false;
    const fill = () => { if (!built && el.open) { built = true; build(body); } };
    el.addEventListener("toggle", fill);
    queueMicrotask(fill); // opened last time: build at once
    return el;
  };
  const listOrEmpty = (box, items, empty, rowFn) =>
    box.replaceChildren(items.length ? h("div", { class: "ac-list" }, ...items.map(rowFn)) : h("p", { class: "muted small", text: empty }));
  const loading = (box) => box.replaceChildren(h("div", { class: "skel", style: "height:14px;width:70%" }), h("div", { class: "skel", style: "height:14px;width:45%;margin-top:8px" }));

  const profile = part("profile", "user", "Profile", me.email_verified ? "" : "Email not confirmed", (box) => {
    const name = h("input", { type: "text", maxlength: "80", value: me.name || "" });
    const err = errBox();
    const save = h("button", { class: "pri-btn sm", type: "button" }, "Save name");
    save.addEventListener("click", () => act(save, "Saving…", async () => {
      if (!name.value.trim()) throw new ApiError("Type your name.", 400);
      state.me = await api("/api/account/profile", { method: "PATCH", body: { name: name.value.trim() } });
      toast("Name saved");
      renderMe();
    }, err));
    const resend = me.email_verified ? null : h("button", { class: "link small", type: "button" }, "Send the link again");
    if (resend) resend.addEventListener("click", () => act(resend, "Sending…", async () => {
      const r = await api("/api/auth/resend-verification", { method: "POST" });
      toast(r.message || "Link sent. Check your inbox.");
    }, err));
    box.append(
      field("Name", name),
      h("div", { class: "ac-line" }, icon("mail"), h("span", { class: "min0 grow", text: me.email || "" }),
        me.email_verified ? h("span", { class: "pill pill-good", text: "Confirmed" }) : h("span", { class: "pill pill-warn", text: "Not confirmed" })),
      resend, save, err);
  });

  const phone = part("phone", "smartphone", "Mobile number", me.phone_verified ? "" : "Not verified", (box) => {
    box.append(
      h("div", { class: "ac-line" }, icon("smartphone"), h("span", { class: "min0 grow", text: me.phone || "No number yet" }),
        me.phone_verified ? h("span", { class: "pill pill-good", text: "Verified" }) : null),
      me.phone_verified ? h("p", { class: "muted small", text: "One number per account. To change it, write to support from Report a problem." })
        : h("button", { class: "pri-btn sm", type: "button", onclick: () => renderVerifyPhone(true) }, "Verify my number"));
  });

  const password = part("password", "key-round", "Password", "", (box) => {
    const cur = h("input", { type: "password", autocomplete: "current-password" });
    const nw = h("input", { type: "password", autocomplete: "new-password", placeholder: "At least 8 characters" });
    const code = h("input", { type: "text", inputmode: "numeric", maxlength: "6", placeholder: "6-digit code" });
    const codeField = field("Code from your email", code);
    codeField.classList.add("hidden");
    const curField = field("Current password", cur);
    let useCode = false;
    const err = errBox();
    const forgot = h("button", { class: "link small", type: "button" }, "Forgot it? Email me a code");
    forgot.addEventListener("click", () => act(forgot, "Sending…", async () => {
      const r = await api("/api/account/password/code", { method: "POST", body: {} });
      useCode = true;
      curField.classList.add("hidden");
      codeField.classList.remove("hidden");
      forgot.classList.add("hidden");
      toast(`Code sent to ${r.email || "your email"}`);
    }, err));
    const save = h("button", { class: "pri-btn sm", type: "button" }, "Change password");
    save.addEventListener("click", () => act(save, "Saving…", async () => {
      if (nw.value.length < 8) throw new ApiError("The new password needs at least 8 characters.", 400);
      const body = useCode ? { code: code.value.trim(), new_password: nw.value } : { current_password: cur.value, new_password: nw.value };
      state.me = await api("/api/account/password", { method: "POST", body });
      cur.value = nw.value = code.value = "";
      toast("Password changed");
    }, err));
    box.append(curField, codeField, field("New password", nw), forgot, save, err);
  });

  const owedNow = me.coins_owed || 0;
  const history = part("sparks", "sparkles", "Sparks history", owedNow ? `You owe ${owedNow}` : "", (box) => {
    loading(box);
    // Owed sparks: say what happened and why, above the list (the rows carry the details).
    const owedNote = owedNow
      ? h("p", { class: "notice small", text: `You owe ${owedNow} spark${owedNow === 1 ? "" : "s"}. An AI action cost more than you had left, so we finished it anyway. It comes out of your next daily sparks until it's paid back.` })
      : null;
    bill().then((bl) => {
      listOrEmpty(box, (bl.history || []).slice(0, 40), "No sparks used or added yet.", (m) =>
        h("div", { class: "ac-row" },
          h("div", { class: "min0 grow" }, h("strong", { text: m.label || m.kind }),
            h("small", { text: /^owed/.test(m.kind) && m.note ? m.note : [m.job_title, m.job_company].filter(Boolean).join(" · ") || fmtDay(m.created_at) })),
          h("span", { class: `ac-delta${m.delta > 0 ? " up" : ""}`, text: m.delta === 0 ? "owed" : `${m.delta > 0 ? "+" : ""}${m.delta}` })));
      if (owedNote) box.prepend(owedNote);
    }).catch((e) => { box.replaceChildren(); showErrorModal(userMessage(e), "Couldn't load this", false, "warning"); });
  });

  const payments = part("payments", "credit-card", "Payments", "", (box) => {
    loading(box);
    bill().then((bl) => listOrEmpty(box, bl.payments || [], "No payments yet.", (pm) =>
      h("div", { class: "ac-row" },
        h("div", { class: "min0 grow" }, h("strong", { text: pm.coins ? `${pm.coins.toLocaleString("en-IN")} sparks` : (pm.item || "Payment") }), h("small", { text: fmtDay(pm.paid_at || pm.created_at) })),
        h("div", { class: "ac-right" }, h("b", { text: `₹${(pm.amount_paise / 100).toLocaleString("en-IN")}` }),
          h("span", { class: `pill ${/paid/.test(pm.status) ? "pill-good" : /refund/.test(pm.status) ? "pill-warn" : ""}`, text: pm.status.replace(/_/g, " ") })))))
      .catch((e) => { box.replaceChildren(); showErrorModal(userMessage(e), "Couldn't load this", false, "warning"); });
  });

  // Invite a friend (backend agent/referral.py): the user's link, copy + WhatsApp, and how it's going. Both get
  // sparks once the friend verifies their account. Shown only after it loads with invites turned on.
  const invite = part("invite", "users", "Invite friends", "", (box) => {
    loading(box);
    api("/api/referral").then((r) => {
      if (!r.enabled || !r.link) {
        box.replaceChildren(h("p", { class: "muted small", text: "Invites are paused right now." }));
        return;
      }
      const msg = `I use ApplyAlter for my job search: it finds matching jobs every morning and helps tailor my resume for each one (AI-powered, but I stay in control). Sign up with my link and we both get ${r.coins} free sparks: ${r.link}`;
      const copyBtn = h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(r.link, "Invite link copied") }, icon("copy"), "Copy link");
      const wa = h("button", { class: "sec-btn sm", type: "button", onclick: () => chrome.tabs.create({ url: `https://wa.me/?text=${encodeURIComponent(msg)}` }) }, "Share on WhatsApp");
      const joined = r.joined || 0;
      box.replaceChildren(
        h("p", { class: "small", text: `You and each friend get ${r.coins} sparks when they sign up with your link and verify their account.` }),
        h("div", { class: "ac-line" }, icon("link"), h("span", { class: "min0 grow", text: r.link })),
        h("div", { class: "row wrap" }, copyBtn, wa),
        h("p", { class: "muted small", text: joined ? `${joined} joined · ${r.verified || 0} verified · ${r.earned || 0} sparks earned` : "No friends have joined with your link yet." }));
    }).catch((e) => { box.replaceChildren(); showErrorModal(userMessage(e), "Couldn't load this", false, "warning"); });
  });

  const feedback = part("feedback", "message-square", "Your feedback", "", (box) => {
    const load = () => {
      loading(box);
      api("/api/feedback/mine").then((items) => listOrEmpty(box, items || [], "You haven't sent feedback yet.", (f) => {
        const del = h("button", { class: "icon-btn", type: "button", title: "Delete", "aria-label": "Delete this feedback" }, icon("trash-2"));
        del.addEventListener("click", () => act(del, "", async () => { await api(`/api/feedback/${f.id}`, { method: "DELETE" }); load(); }));
        return h("div", { class: "ac-row" }, h("div", { class: "min0 grow" }, h("strong", { text: f.body || "Feedback" }), h("small", { text: `${"★".repeat(Math.max(0, Math.min(5, f.rating || 0)))} · ${fmtDay(f.created_at)}${f.status === "approved" ? " · shown on the site" : ""}` })), del);
      })).catch((e) => { box.replaceChildren(); showErrorModal(userMessage(e), "Couldn't load this", false, "warning"); });
    };
    load();
  });

  const data = part("data", "database", "Your data", "", (box) => {
    const pw = h("input", { type: "password", autocomplete: "current-password" });
    const err = errBox();
    const del = h("button", { class: "sec-btn sm danger", type: "button" }, icon("trash-2"), "Delete my account");
    del.addEventListener("click", async () => {
      if (!pw.value) { showErrorModal("Type your password first.", "Password needed", false, "warning"); return; }
      const ok = await confirmModal({ kind: "warning", title: "Delete your account for good?", text: "Your jobs, resumes and sparks are removed. This can't be undone.", confirmText: "Delete for good", cancelText: "Keep it", danger: true, focusCancel: true });
      if (!ok) return;
      await act(del, "Deleting…", async () => {
        await api("/api/account/delete", { method: "POST", body: { password: pw.value } });
        clearAccountCaches();
        chrome.storage.local.remove(LOGIN_EMAIL_KEY).catch(() => {}); // a deleted account's email isn't filled in again
        toast("Your account is deleted");
        start();
      }, err);
    });
    box.append(
      h("p", { class: "small", text: "Download a copy of everything we keep about you (a JSON file)." }),
      h("a", { class: "btn sec-btn sm", href: `${state.baseUrl}/api/account/export`, target: "_blank", rel: "noopener noreferrer" }, icon("download"), "Download my data"),
      h("p", { class: "ac-sub", text: "Delete account" }), field("Password", pw), del, err);
  });

  return h("div", { class: "ac-wrap" }, profile, phone, password, history, payments, invite, feedback, data);
}

function renderMe() {
  const me = state.me || {};
  const name = meName();
  const b = state.baseUrl;
  const due = state.today ? state.today.due.length : 0;
  const setup = me.setup;
  const settingsDue = !!(setup && setup.resume && (!setup.target_role || !setup.apply_profile));
  const pr = me.profile;
  const pct = pr && typeof pr.percent === "number" ? pr.percent : 100;
  const leftSteps = pr && Array.isArray(pr.items) ? pr.items.filter((x) => !x.done).length : 0;

  const accountHero = h(
    "section",
    { class: "dx-hero" },
    h(
      "div",
      { class: "dx-top" },
      h("span", { class: "dx-badge" }, h("span", { class: "dx-dot", "aria-hidden": "true" }), "Your Account"),
      typeof me.coins === "number"
        ? h("button", { type: "button", class: "mo-sparks-pill", onclick: openSparks, title: "Sparks pay for AI work" }, icon("sparkles"), `${me.coins.toLocaleString("en-IN")} Sparks`)
        : null,
    ),
    h(
      "div",
      { class: "mo-who" },
      h("span", { class: "mo-av", "aria-hidden": "true", text: initialsOf(name) }),
      h("div", { class: "mo-ntxt" }, h("b", { text: name }), me.email ? h("span", { text: me.email }) : null),
    ),
    pct < 100
      ? h(
          "div",
          { class: "mo-prog" },
          h("div", { class: "mo-bar", "aria-hidden": "true" }, h("span", { style: `width:${pct}%` })),
          h("span", { text: `${pct}% · ${leftSteps} step${leftSteps === 1 ? "" : "s"} left` }),
        )
      : null,
    h(
      "div",
      { class: "mo-acts" },
      typeof me.coins === "number"
        ? h("button", { type: "button", class: "rs-btn-w", onclick: openSparks }, icon("sparkles"), "Get Sparks")
        : h("button", { type: "button", class: "rs-btn-w", onclick: () => setView("settings") }, icon("settings"), "Setup profile"),
      h("button", { type: "button", class: "rs-btn-g", onclick: () => openExtSheet("Support", (box) => box.append(reportButton("Reported from Account & more"))) }, icon("life-buoy"), "Support"),
    ),
  );

  const toolRow = (ic, title, sub, view, badge, warn) =>
    h(
      "button",
      { type: "button", class: "dx-row mo-row-btn", onclick: () => setView(view) },
      h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon(ic)), h("div", { class: "dx-rtxt" }, h("b", { text: title }), h("small", { text: sub }))),
      h(
        "span",
        { class: "dx-rr" },
        badge ? h("span", { class: `m-badge${warn ? "" : " ok"}`, text: badge }) : null,
        icon("chevron-right"),
      ),
    );

  const toolsCard = h(
    "section",
    { class: "dx-list" },
    toolRow("clock", "Follow-ups due", "Polite nudges for waiting replies", "today", due ? `${due} due` : null, true),
    toolRow("settings", "Search & autofill", "Target roles & form profile", "settings", settingsDue ? "Setup" : "Ready", settingsDue),
    toolRow("user-round-check", "Profile audit", "LinkedIn & Naukri free score", "profile", null, false),
    h(
      "button",
      { type: "button", class: "dx-row mo-row-btn", onclick: openGuideSheet },
      h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon("info")), h("div", { class: "dx-rtxt" }, h("b", { text: "Quick guide & 5-tab tour" }), h("small", { text: "See what each tab does or replay tour" }))),
      h("span", { class: "dx-rr" }, icon("chevron-right")),
    ),
  );

  const accPanel = h("div", { class: `mo-acc-panel${state.accountOpen ? "" : " hidden"}` }, accountSections(me));
  let curChev = icon(state.accountOpen ? "chevron-down" : "chevron-right");
  const accBtn = h(
    "button",
    {
      type: "button",
      class: "dx-row mo-row-btn",
      "aria-expanded": state.accountOpen ? "true" : "false",
      onclick: () => {
        state.accountOpen = !state.accountOpen;
        accPanel.classList.toggle("hidden", !state.accountOpen);
        accBtn.setAttribute("aria-expanded", state.accountOpen ? "true" : "false");
        const nextChev = icon(state.accountOpen ? "chevron-down" : "chevron-right");
        curChev.replaceWith(nextChev);
        curChev = nextChev;
      },
    },
    h("div", { class: "dx-rl" }, h("span", { class: "dx-ric n" }, icon("lock")), h("div", { class: "dx-rtxt" }, h("b", { text: "Account & mobile" }), h("small", { text: "Contacts, password, payments & data" }))),
    h("span", { class: "dx-rr" }, curChev),
  );

  const settingsCard = h(
    "section",
    { class: "dx-list" },
    accBtn,
    accPanel,
    h(
      "div",
      { class: "dx-row" },
      h("div", { class: "dx-rl" }, h("span", { class: "dx-ric n" }, icon("sun")), h("div", { class: "dx-rtxt" }, h("b", { text: "Theme" }))),
      themePicker(),
    ),
  );

  const foot = h(
    "div",
    { class: "mo-foot" },
    !EXTENSION_ONLY
      ? h("a", { class: "mo-foot-btn", href: safeUrl(`${b}/dashboard`), target: "_blank", rel: "noopener noreferrer" }, "Web dashboard", icon("arrow-up-right"))
      : h("span"),
    h("button", { type: "button", class: "mo-foot-btn danger", onclick: logOut }, icon("log-out"), "Log out"),
  );

  mountView(
    accountHero,
    dailyGiftMeCard(me.daily_coins),
    h("span", { class: "mo-sec", text: "Extension tools" }),
    toolsCard,
    h("span", { class: "mo-sec", text: "Settings & security" }),
    settingsCard,
    foot,
  );
}

/* ---- Game-style Daily Sparks Check-in Modal + Account Card ---- */
const DAILY_GIFT_SEEN_KEY = "applyalterDailyGiftSeen";

function canPromptDailyGift() {
  const me = state.me;
  if (!me || me.role === "admin") return false;
  if (GATE_STEPS.includes(me.next_step)) return false;
  if (me.phone_prompt && !state.phoneSkipped) return false;
  if (state.verifyingPhone || state.busy > 0) return false;
  if (state.tourStep != null) return false;
  const sheetOpen = !$("sheet-overlay")?.classList.contains("hidden");
  const swalOpen = !!document.querySelector(".swal2-container");
  return !sheetOpen && !swalOpen;
}

async function maybeOpenDailyGift() {
  const me = state.me;
  if (!me || state.dailyGiftChecked || me.role === "admin") return;
  if (GATE_STEPS.includes(me.next_step) || (me.phone_prompt && !state.phoneSkipped)) return;
  if (state.tourStep != null) return;
  state.dailyGiftChecked = true;
  const asked = `${me.id}:${new Date().toDateString()}`; // the panel starts again on every page: ask once a day
  if ((await kept("applyalterGiftAsked")) === asked) return;
  keep("applyalterGiftAsked", asked);
  let d = me.daily_coins;
  if (!d) {
    try {
      const bill = await api("/api/billing");
      d = bill?.coins?.daily || null;
      if (state.me && d) {
        state.me.daily_coins = d;
        renderTabbar();
        if (state.view === "me") renderMe();
      }
    } catch {
      return;
    }
  }
  if (!d || !d.available || !d.next_claim) return;
  const seenToken = `${me.id || "u"}:${d.next_claim}`;
  try {
    const saved = await chrome.storage.local.get(DAILY_GIFT_SEEN_KEY);
    if (saved && saved[DAILY_GIFT_SEEN_KEY] === seenToken) return;
  } catch {
    return;
  }
  const showWhenIdle = async (tries = 8) => {
    if (!state.me?.daily_coins?.available) return;
    if (canPromptDailyGift()) {
      try {
        const cur = await chrome.storage.local.get(DAILY_GIFT_SEEN_KEY);
        if (cur && cur[DAILY_GIFT_SEEN_KEY] === seenToken) return;
        await chrome.storage.local.set({ [DAILY_GIFT_SEEN_KEY]: seenToken });
      } catch {
        return;
      }
      openDailyGiftModal(state.me.daily_coins);
      return;
    }
    if (state.busy > 0 && tries > 0) setTimeout(() => showWhenIdle(tries - 1), 350);
  };
  setTimeout(() => void showWhenIdle(), 550);
}

function dailyGiftMeCard(d) {
  if (!d || !d.enabled) return null;
  const days = d.streak_days || 5;
  const done = Math.min(days, d.streak_progress || 0);
  const left = Math.max(0, days - done);
  const dayNum = d.available ? Math.min(days, done + 1) : done;
  const subText = d.available
    ? (d.bonus > 0 ? (left <= 1 ? `Final day! Collect +${d.coins} & +${d.bonus} bonus` : `${left} more weekday${left === 1 ? "" : "s"} for +${d.bonus} bonus`) : "Free weekday sparks ready")
    : d.weekend
      ? "Mon–Fri reward · back Monday"
      : (d.bonus > 0 && left > 0 ? `Collected today · ${left}d to +${d.bonus} bonus` : "Collected today ✓");

  return h(
    "section",
    { class: `mo-gift${d.available ? "" : " muted-state"}` },
    h(
      "div",
      { class: "mo-gift-top" },
      h(
        "div",
        { class: "mo-gift-l" },
        h("span", { class: "mo-gift-ic" }, icon("sparkles")),
        h("div", { class: "mo-gift-txt" }, h("b", { text: `Daily check-in · Day ${dayNum || 1} of ${days}` }), h("small", { text: subText })),
      ),
      h(
        "button",
        {
          type: "button",
          class: `mo-gift-btn${d.available ? "" : " sec"}`,
          onclick: () => openDailyGiftModal(d),
        },
        d.available ? `Collect +${d.coins}` : "Streak",
      ),
    ),
    h(
      "div",
      { class: "mo-gift-dots", "aria-label": `Streak: ${done} of ${days} weekdays` },
      ...Array.from({ length: days }, (_, i) =>
        h("span", { class: `mo-gift-dot${i < done ? " ok" : d.available && i === done ? " now" : ""}` }),
      ),
    ),
  );
}

function openDailyGiftModal(initialDaily = null) {
  if (typeof Swal === "undefined") return;
  const d0 = initialDaily || state.me?.daily_coins;
  if (!d0 || !d0.enabled) return;

  let curDaily = d0;
  let claimed = null;
  let busy = false;
  let errMsg = "";
  let host = null;

  const paint = () => {
    if (!host) return;
    const d = claimed?.daily || curDaily;
    const days = d.streak_days || 5;
    const done = Math.min(days, d.streak_progress || 0);
    const left = Math.max(0, days - done);
    const currentDay = d.available ? Math.min(days, done + 1) : done;
    const isCelebrate = !!claimed;
    const gained = claimed ? claimed.coins + (claimed.bonus || 0) : d.coins;
    const fitsCount = Math.max(1, Math.floor(d.coins / Math.max(1, rateOf("score") || 1)));

    const closeBtn = h(
      "button",
      { type: "button", class: "dg-close", "aria-label": "Close", onclick: () => Swal.close() },
      icon("x"),
    );

    const badgeText = isCelebrate
      ? "Reward Collected"
      : d.available
        ? `Daily Check-in · Day ${currentDay} of ${days}`
        : d.weekend
          ? "Weekend Pause"
          : `Collected Today · Day ${done} of ${days}`;

    const heroTitle = isCelebrate
      ? `${claimed.balance.toLocaleString("en-IN")} Sparks ready`
      : d.available
        ? "Your daily Sparks are here!"
        : d.weekend
          ? "Back on Monday"
          : "You're checked in today!";

    const heroSub = isCelebrate
      ? (claimed.bonus > 0
          ? `${days}-day streak complete! Unlocked +${claimed.bonus} bonus Sparks.`
          : left > 0
            ? `Day ${done} complete! ${left} more weekday${left === 1 ? "" : "s"} to unlock +${d.bonus} bonus.`
            : "Come back next weekday for your next reward.")
      : d.available
        ? "Free weekday reward ready to claim. Keep your Mon–Fri streak alive."
        : d.weekend
          ? "Daily Sparks run Monday to Friday. Your streak stays safe over the weekend."
          : left > 0 && d.bonus > 0
            ? `Come back tomorrow for +${d.coins} more. ${left} day${left === 1 ? "" : "s"} left for +${d.bonus} bonus.`
            : "Come back next weekday for your next free Sparks.";

    const dots = isCelebrate
      ? [
          h("span", { class: "dg-dot-glow", style: "width:7px;height:7px;top:34px;left:38px" }),
          h("span", { class: "dg-dot-glow em", style: "width:6px;height:6px;top:46px;right:40px" }),
          h("span", { class: "dg-dot-glow em", style: "width:7px;height:7px;top:114px;left:50px" }),
          h("span", { class: "dg-dot-glow", style: "width:5px;height:5px;top:108px;right:48px" }),
        ]
      : [
          h("span", { class: "dg-dot-glow", style: "width:6px;height:6px;top:38px;right:46px" }),
          h("span", { class: "dg-dot-glow", style: "width:5px;height:5px;top:102px;left:46px" }),
        ];

    const hero = h(
      "div",
      { class: `dg-hero${isCelebrate ? " celebrate" : ""}` },
      closeBtn,
      ...dots,
      h("span", { class: "dg-badge" }, icon(isCelebrate ? "check" : "sparkles"), badgeText),
      h(
        "div",
        { class: `dg-emblem${isCelebrate ? " gold" : ""}` },
        h("span", { class: "dg-plus", text: `+${gained}` }),
        h("span", { class: "dg-sp", text: isCelebrate ? "Added!" : "Sparks" }),
      ),
      h("h2", { class: "dg-title", text: heroTitle }),
      h("p", { class: "dg-sub", text: heroSub }),
      isCelebrate
        ? h("div", { class: "dg-bal" }, icon("sparkles"), "New balance:", h("b", { text: `${claimed.balance.toLocaleString("en-IN")} Sparks` }))
        : null,
    );

    const tileEls = Array.from({ length: days }, (_, i) => {
      const idx = i + 1;
      const isBonus = idx === days && d.bonus > 0;
      const isDone = i < done;
      const isToday = d.available && i === done;
      const cls = `dg-day${isDone ? " done" : isToday ? " today" : isBonus ? " bonus" : ""}`;
      const val = isBonus ? `+${d.coins + d.bonus}` : `+${d.coins}`;
      const icNode = isDone ? icon("check") : isToday ? icon("sparkles") : isBonus ? icon("star") : `+${d.coins}`;
      return h(
        "div",
        { class: cls },
        isToday ? h("span", { class: "dg-today-pill", text: "TODAY" }) : null,
        h("div", { class: "dg-day-lbl", text: `Day ${idx}` }),
        h("div", { class: "dg-day-ic" }, icNode),
        h("div", { class: "dg-day-val", text: val }),
      );
    });

    const collectBtn = h(
      "button",
      {
        type: "button",
        class: "dg-cta",
        disabled: busy,
        onclick: async () => {
          if (!d.available || isCelebrate) {
            Swal.close();
            return;
          }
          busy = true;
          errMsg = "";
          paint();
          try {
            const res = await api("/api/coins/daily", { method: "POST" });
            claimed = res;
            curDaily = res.daily || { ...d, available: false, claimed_today: true, streak_progress: Math.min(days, done + 1) };
            if (state.me) {
              state.me.coins = res.balance;
              state.me.daily_coins = curDaily;
              if (typeof res.owed === "number") state.me.coins_owed = res.owed;
              showWho();
              renderTabbar();
              if (state.view === "me") renderMe();
            }
          } catch (e) {
            errMsg = userMessage(e);
          } finally {
            busy = false;
            paint();
          }
        },
      },
      busy ? h("span", { class: "spinner xs", "aria-hidden": "true" }) : icon(isCelebrate ? "arrow-right" : d.available ? "sparkles" : "check"),
      busy
        ? "Collecting…"
        : isCelebrate
          ? "Awesome, keep applying"
          : d.available
            ? `Collect +${d.coins} Sparks`
            : "Got it",
    );

    const body = h(
      "div",
      { class: "dg-body" },
      h(
        "div",
        { class: "dg-head" },
        h("b", { text: `${days}-Day Weekday Streak` }),
        h("span", { text: left > 0 && d.bonus > 0 ? `${left} day${left === 1 ? "" : "s"} to +${d.bonus} Bonus` : `${done} of ${days} weekdays` }),
      ),
      h("div", { class: "dg-days" }, ...tileEls),
      !isCelebrate
        ? h(
            "div",
            { class: "dg-perks" },
            h("span", null, h("b", { text: String(fitsCount) }), " Fit Checks"),
            h("span", { text: "·" }),
            h("span", null, h("b", { text: "Valid" }), ` ${d.days_valid || 7} days`),
          )
        : null,
      claimed && claimed.repaid > 0
        ? h("p", { class: "dg-repaid", text: `${claimed.repaid} of these sparks repaid what was owed from a previous AI action.${claimed.owed ? ` ${claimed.owed} still owed.` : " All paid back!"}` })
        : null,
      errMsg ? h("p", { class: "dg-repaid", text: errMsg }) : null,
      collectBtn,
      !isCelebrate && d.available
        ? h("button", { type: "button", class: "dg-skip", onclick: () => Swal.close() }, "Maybe later (saved in More)")
        : null,
    );

    host.replaceChildren(h("div", { class: "dg-card" }, hero, body));
  };

  void Swal.fire({
    html: '<div class="dg-mount"></div>',
    showConfirmButton: false,
    showCancelButton: false,
    buttonsStyling: false,
    heightAuto: false,
    allowOutsideClick: true,
    allowEscapeKey: true,
    customClass: { popup: "dg-popup", htmlContainer: "dg-html" },
    didOpen: (popup) => {
      host = popup.querySelector(".dg-mount");
      paint();
    },
  });
}

/* ---- First-Run Welcome, Live 5-Tab Spotlight Tour & Persistent ? Guide ---- */
const ONBOARDING_SEEN_KEY = "applyalterOnboardingSeen";
const TOUR_STEPS = [
  {
    view: "tab",
    navSel: '[data-view="tab"]',
    tag: "Tab 1 of 5 · This tab",
    title: "Score & apply on the active job",
    body: "Keep any job post open in your browser. Come here to check missing skills, tailor your resume PDF, and autofill forms.",
    nextLabel: "Next: Daily",
    fallbackX: 39,
  },
  {
    view: "daily",
    navSel: '[data-view="daily"]',
    tag: "Tab 2 of 5 · Daily",
    title: "Fresh matches every morning",
    body: "Each morning we search job boards and company career pages for your target roles and rank the new posts here.",
    nextLabel: "Next: Tracker",
    fallbackX: 114,
  },
  {
    view: "jobs",
    navSel: '[data-view="jobs"]',
    tag: "Tab 3 of 5 · Tracker",
    title: "Track every application stage",
    body: "See every saved, applied, and interview job in one clean pipeline — update status, inspect fit notes, or reopen anytime.",
    nextLabel: "Next: Resume",
    fallbackX: 190,
  },
  {
    view: "resume",
    navSel: '[data-view="resume"]',
    tag: "Tab 4 of 5 · Resume",
    title: "Master profile & tailored PDFs",
    body: "Keep your core resume updated once, download ATS-clean PDFs anytime, and access every tailored version you created.",
    nextLabel: "Next: More",
    fallbackX: 266,
  },
  {
    view: "me",
    navSel: "#more-nav-btn",
    tag: "Tab 5 of 5 · More",
    title: "Daily Sparks, follow-ups & setup",
    body: "Claim your free Daily Sparks, see which follow-ups are due, check your profile, and switch Light/Dark theme here.",
    nextLabel: "Done · Start applying ✓",
    fallbackX: 341,
  },
];

function onboardingToken(me) {
  return `${(me && me.id) || "u"}:v1`;
}

async function markOnboardingSeen() {
  const token = onboardingToken(state.me);
  try { localStorage.setItem(ONBOARDING_SEEN_KEY, token); } catch {}
  try { await chrome.storage.local.set({ [ONBOARDING_SEEN_KEY]: token }); } catch {}
}

async function hasSeenOnboarding() {
  const token = onboardingToken(state.me);
  try {
    if (localStorage.getItem(ONBOARDING_SEEN_KEY) === token) return true;
  } catch {}
  try {
    const saved = await chrome.storage.local.get(ONBOARDING_SEEN_KEY);
    return !!(saved && saved[ONBOARDING_SEEN_KEY] === token);
  } catch {
    return false;
  }
}

async function maybeOpenOnboarding() {
  const me = state.me;
  if (!me || state.onboardingChecked) return;
  if (GATE_STEPS.includes(me.next_step) || (me.phone_prompt && !state.phoneSkipped) || state.verifyingPhone) return;
  state.onboardingChecked = true;
  if (await hasSeenOnboarding()) return;
  // First sign-in on this account: the 5-tab tour opens by itself (user, 2026-12-22). There used to be a welcome
  // screen before it that only asked "start the tour or skip"; "End tour" does the skipping now, and Guide ->
  // "Replay tour" brings it back. Marked seen at the start, so closing the panel mid-tour doesn't replay it.
  void markOnboardingSeen();
  startTabTour(0);
}

function positionTourArrow() {
  const coach = $("tour-coach");
  const idx = state.tourStep;
  if (!coach || idx == null || !TOUR_STEPS[idx]) return;
  const step = TOUR_STEPS[idx];
  const btn = $("tabbar")?.querySelector(step.navSel);
  let x = step.fallbackX;
  if (btn) {
    const cr = coach.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    if (br.width > 0 && cr.width > 0) x = Math.round(br.left + br.width / 2 - cr.left);
  }
  coach.style.setProperty("--tour-arrow-x", `${Math.max(20, x)}px`);
}

function startTabTour(stepIdx = 0) {
  if (!state.me || GATE_STEPS.includes(state.me.next_step)) return;
  const idx = Math.max(0, Math.min(TOUR_STEPS.length - 1, stepIdx));
  const starting = state.tourStep == null;
  state.tourStep = idx;
  document.body.classList.add("tour-active");
  const step = TOUR_STEPS[idx];
  closeExtSheet();
  if (state.view !== step.view) setView(step.view);
  else if (starting) render(); // redraw without the setup checklist, which waits for the end of the tour
  else renderTabbar();

  const bar = $("tabbar");
  if (bar) {
    for (const el of bar.querySelectorAll(".tabbar-item.tour-spot")) el.classList.remove("tour-spot");
    bar.querySelector(step.navSel)?.classList.add("tour-spot");
  }

  $("tour-scrim")?.classList.remove("hidden");
  const coach = $("tour-coach");
  if (!coach) return;
  coach.replaceChildren(
    h(
      "div",
      { class: "tc-head" },
      h("span", { class: "tc-step", text: step.tag }),
      h("button", { type: "button", class: "tc-close", onclick: () => endTabTour({ stay: true }) }, "End tour"),
    ),
    h("h3", { id: "tour-title", text: step.title }),
    h("p", { text: step.body }),
    h("div", { class: "tc-prog", "aria-hidden": "true" }, h("span", { style: `width:${((idx + 1) / TOUR_STEPS.length) * 100}%` })),
    h(
      "div",
      { class: "tc-foot" },
      h("span", { class: "tc-meta", text: `${idx + 1} of ${TOUR_STEPS.length} tabs` }),
      h(
        "div",
        { class: "tc-btns" },
        idx > 0
          ? h("button", { type: "button", class: "tc-back", "aria-label": "Previous tab", onclick: () => startTabTour(idx - 1) }, "←")
          : null,
        h(
          "button",
          {
            type: "button",
            class: "tc-next",
            onclick: () => (idx < TOUR_STEPS.length - 1 ? startTabTour(idx + 1) : endTabTour({ stay: false })),
          },
          step.nextLabel,
          idx < TOUR_STEPS.length - 1 ? icon("arrow-right") : null,
        ),
      ),
    ),
  );
  coach.classList.remove("hidden");
  requestAnimationFrame(positionTourArrow);
}

function endTabTour(opts = {}) {
  const wasActive = state.tourStep != null;
  state.tourStep = null;
  document.body.classList.remove("tour-active");
  $("tour-scrim")?.classList.add("hidden");
  const coach = $("tour-coach");
  if (coach) {
    coach.classList.add("hidden");
    coach.replaceChildren();
  }
  const bar = $("tabbar");
  if (bar) {
    for (const el of bar.querySelectorAll(".tabbar-item.tour-spot")) el.classList.remove("tour-spot");
  }
  if (!wasActive) return;
  if (!opts.stay && state.me && state.view !== "tab") setView("tab");
  else if (state.me) render(); // the setup checklist was held back during the tour
  if (state.me?.daily_coins?.available) {
    state.dailyGiftChecked = false;
    keep("applyalterGiftAsked", "").then(maybeOpenDailyGift);
  }
}

function openGuideSheet() {
  if (!state.me || GATE_STEPS.includes(state.me.next_step)) return;
  const tabRows = [
    { ic: "scan-text", title: "This tab", sub: "Score active post, tailor CV, outreach & autofill", view: "tab" },
    { ic: "calendar-clock", title: "Daily", sub: "Automated daily job shortlist for your roles", view: "daily" },
    { ic: "briefcase-business", title: "Tracker", sub: "Saved, applied & interview pipeline", view: "jobs" },
    { ic: "file-text", title: "Resume", sub: "Master resume & tailored PDF exports", view: "resume" },
    { ic: "layout-dashboard", title: "More", sub: "Daily Sparks check-in, follow-ups & audit", view: "me" },
  ];
  openExtSheet("Quick Guide", (body) => {
    body.append(
      h(
        "div",
        { class: "qg-wrap" },
        h(
          "div",
          { class: "qg-banner" },
          h("div", null, h("b", { text: "Interactive 5-tab walkthrough" }), h("small", { text: "Step through every tab in 30 seconds" })),
          h(
            "button",
            {
              type: "button",
              class: "qg-replay",
              onclick: () => {
                closeExtSheet();
                startTabTour(0);
              },
            },
            icon("rotate-ccw"),
            "Replay tour",
          ),
        ),
        h("div", { class: "qg-lbl", text: "All 5 Tabs · Tap to open" }),
        h(
          "div",
          { class: "qg-list" },
          ...tabRows.map((row) =>
            h(
              "button",
              {
                type: "button",
                class: "qg-item",
                onclick: () => {
                  closeExtSheet();
                  setView(row.view);
                },
              },
              h("span", { class: "qg-ic", "aria-hidden": "true" }, icon(row.ic)),
              h("span", { class: "qg-txt" }, h("b", { text: row.title }), h("span", { text: row.sub })),
              h("span", { class: "qg-arr", "aria-hidden": "true" }, icon("chevron-right")),
            ),
          ),
        ),
        h("div", { class: "qg-shortcut" }, h("span", { text: "Open ApplyAlter on any page" }), h("span", { class: "qg-kbd", text: "Alt + A" })),
      ),
    );
  });
}

/* The Me tab's "Daily job list" row: its second line says how the daily search stands, filled in when /api/daily
   answers so the tab never waits for it. It opens the panel's Daily jobs page. */
function dailyRow(el) {
  const sub = el.querySelector(".nav-row-txt span");
  loadDaily()
    .then((d) => {
      if (sub && d) sub.textContent = dailySummary(d.st);
    })
    .catch(() => {});
  return el;
}

/* Buying sparks: Chrome lets an extension run no outside scripts, so Razorpay's checkout can't open in the panel.
   It opens the website's /extension/pay page in a new tab next to the one the user is on (same login cookie, same
   Razorpay checkout). The panel watches that tab: when the balance goes up, or the page sets #back (paid or
   "Go back"), it closes the pay tab and brings the user back to the tab they came from. Closing the tab by hand
   also brings them back. */
async function payInWindow(item, sparks) {
  const url = `${state.baseUrl}/extension/pay?item=${encodeURIComponent(item)}${sparks ? `&sparks=${sparks}` : ""}`;
  const before = typeof state.me?.coins === "number" ? state.me.coins : null;
  const [origin] = await ownTab().catch(() => []);
  let payTab = null;
  try {
    payTab = await chrome.tabs.create({ url, active: true, ...(origin ? { index: origin.index + 1, windowId: origin.windowId } : {}) });
  } catch {
    window.open(url, "_blank", "noopener"); // no tabs API here: the balance still updates when the user comes back
    return;
  }
  closeExtSheet();
  toast("Finish the payment on ApplyAlter. We'll bring you back here.");
  let over = false;
  const goBack = async (closePay) => {
    if (over) return;
    over = true;
    clearInterval(timer);
    chrome.tabs.onUpdated.removeListener(onUpd);
    chrome.tabs.onRemoved.removeListener(onRem);
    if (closePay) await chrome.tabs.remove(payTab.id).catch(() => {});
    if (origin) {
      await chrome.tabs.update(origin.id, { active: true }).catch(() => {});
      await chrome.windows.update(origin.windowId, { focused: true }).catch(() => {});
    }
    await refreshCoins();
  };
  const paidNow = async () => {
    await refreshCoins();
    const now = state.me?.coins;
    if (before !== null && typeof now === "number" && now > before) {
      toast(`✓ ${(now - before).toLocaleString("en-IN")} sparks added.`);
      return true;
    }
    return false;
  };
  const onUpd = (id, info) => { if (id === payTab.id && info.url && /#back$/.test(info.url)) goBack(true); };
  const onRem = (id) => { if (id === payTab.id) goBack(false); };
  chrome.tabs.onUpdated.addListener(onUpd);
  chrome.tabs.onRemoved.addListener(onRem);
  const started = Date.now();
  const timer = setInterval(async () => {
    if (await paidNow()) setTimeout(() => goBack(true), 1500); // a moment to see "sparks added" on the page
    else if (Date.now() - started > 30 * 60_000) goBack(false); // given up on: stop watching, leave the tab
  }, 3000);
}

/* "Your own amount" in the Sparks sheet: type a number of sparks, see the price (the website's customPrice: the
   rate of the biggest pack it reaches, rounded up), and pay in the payment window (the server prices it again). */
function customSparksRow(bill) {
  const c = bill.custom;
  if (!c || !c.enabled) return null;
  const packs = [...bill.packs].sort((x, y) => x.coins - y.coins);
  const price = (n) => {
    let tier = packs[0];
    for (const p of packs) if (p.coins <= n) tier = p;
    return Math.ceil((n * tier.price_inr) / tier.coins);
  };
  const input = h("input", { type: "text", inputmode: "numeric", maxlength: "7", value: String(Math.max(c.min_coins, 500)), "aria-label": "Number of sparks", style: "width:90px" });
  let n = 0;
  const buy = h("button", { class: "btn pri-btn sm", type: "button", onclick: () => n && payInWindow("custom", n) });
  const note = h("span", { class: "muted small" });
  const update = () => {
    input.value = input.value.replace(/[^\d]/g, "");
    n = Number(input.value);
    const rs = n ? price(n) : 0;
    const bad = !n ? "Enter a number" : n > c.max_coins ? `Up to ${c.max_coins.toLocaleString("en-IN")}` : rs < c.min_inr ? `From ${c.min_coins.toLocaleString("en-IN")} sparks (₹${c.min_inr})` : "";
    note.textContent = bad;
    buy.textContent = bad ? "Buy" : `Buy ₹${rs.toLocaleString("en-IN")}`;
    buy.disabled = !!bad;
    if (bad) n = 0;
  };
  input.addEventListener("input", update);
  update();
  return h(
    "div",
    { class: "nav-row static" },
    h("span", { class: "nav-row-ic" }, icon("sparkles")),
    h("span", { class: "nav-row-txt" }, h("strong", { text: "Your own amount" }), h("span", {}, input, " sparks "), note),
    buy,
  );
}

/* ---- Sparks: balance and packs here; the payment opens on the website in a new tab (payInWindow). */
/* "What things cost": every price in one place, since the buttons don't show them. */
function sparkPriceList() {
  const rows = SPARK_PRICES.filter(([k]) => rateOf(k));
  if (!rows.length) return null;
  return h("details", { class: "spark-prices" },
    h("summary", null, icon("sparkles"), "What things cost"),
    h("div", { class: "spark-price-rows" }, ...rows.map(([k, label]) => h("div", { class: "row between" }, h("span", { text: label }), h("b", { text: `${rateOf(k)}` })))),
    h("p", { class: "muted small", text: "Saved results open free. If an AI action fails, its sparks come back." }));
}

/* "costs 3 sparks and you have 1" (the server's 402 text) -> 2. */
function sparkShortfall(message) {
  const m = String(message || "").match(/costs ([\d,]+) sparks? and you have ([\d,]+)/i);
  if (!m) return { need: 0, gap: 0 };
  const need = Number(m[1].replace(/,/g, "")), have = Number(m[2].replace(/,/g, ""));
  return { need, gap: Math.max(0, need - have) };
}

/* An action needed more sparks than the balance has (user, 2026-12-19): one question, then the usual sparks
   sheet (packs + own amount, nothing preset: the user chooses how many); Buy opens the website's payment page. */
async function needSparks(message) {
  const { need, gap } = sparkShortfall(message);
  const add = await confirmModal({
    kind: "info",
    title: "Not enough sparks",
    text: need ? `This needs ${need} spark${need === 1 ? "" : "s"} and you have ${need - gap}. Add more to keep going?` : "You don't have enough sparks for this. Add more to keep going?",
    confirmText: "Add sparks",
    cancelText: "Not now",
  });
  noteMoment("not_enough_sparks", add ? "add sparks" : "not now"); // Admin -> Users -> Activity
  // The user picks how many to buy (user: nobody buys just the 1 they're short), so the normal packs + own amount.
  if (add) openSparks();
}

function openSparks() {
  const b = state.baseUrl;
  openExtSheet("Get more sparks", (box) => {
    const list = h("div", { class: "stack-8" }, h("span", { class: "spinner xs", "aria-hidden": "true" }));
    const have = typeof state.me?.coins === "number" ? state.me.coins.toLocaleString("en-IN") : "?";
    box.append(
      h("p", { class: "muted small" }, "You have ", h("b", { text: `${have} sparks` }), ". Sparks pay for AI work; if an AI action fails, its sparks come back."),
      list,
      sparkPriceList(),
      h("p", { class: "muted small", text: "Payment opens in a small window (Razorpay: UPI, cards, net banking). Your balance here updates as soon as it's paid." }),
      link(`${b}/account#coins`, "Sparks history ↗", "link small"),
    );
    api("/api/billing")
      .then((bill) => {
        if (!bill.enabled || !(bill.packs || []).length) {
          list.replaceChildren(h("p", { class: "muted small", text: "Buying sparks isn't open yet. Check back soon." }));
          return;
        }
        list.replaceChildren(
          ...bill.packs.map((p) =>
            h(
              "div",
              { class: "nav-row static" },
              h("span", { class: "nav-row-ic" }, icon("sparkles")),
              h("span", { class: "nav-row-txt" }, h("strong", { text: p.name }), h("span", { text: `${p.coins.toLocaleString("en-IN")} sparks` })),
              h("button", { class: "btn pri-btn sm", type: "button", onclick: () => payInWindow(p.code) }, `Buy ₹${p.price_inr.toLocaleString("en-IN")}`),
            ),
          ),
          customSparksRow(bill),
        );
      })
      .catch((e) => { list.replaceChildren(); showErrorModal(userMessage(e), "Couldn't load the packs", false, "warning"); });
  });
}

/* The fill session of the job on screen, while its form isn't sent yet. Sessions of other jobs, or sent ones,
   are not work in progress (before, one autofill made every later page change ask "what you typed will be lost"). */
function openFillSession() {
  const s = state.applySession;
  return s && !s.submitted && state.job && s.jobId === state.job.id ? s : null;
}

/* Answers typed in the Fix / Stronger tabs and not sent yet. The Stronger questions themselves load by themselves,
   so having them is not work (before, it was: opening a tailored resume once made every switch ask). */
function typedTailorAnswers() {
  const fx = state.tailor?.fix;
  const st = state.tailor?.strong;
  if (fx && (Object.keys(fx.ans || {}).length || Object.keys(fx.own || {}).some((k) => (fx.own[k] || "").trim()) || (fx.extra || "").trim())) return true;
  return !!(st && (Object.keys(st.ans || {}).length || (st.extra || "").trim()));
}

function hasActiveExtensionWork() {
  if (state.busy > 0) return true;
  if (state.jobFrom) return true;
  if (!state.job && document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return true;
  if (state.job && state.tab && state.tab !== "match") return true;
  if (typedTailorAnswers()) return true;
  if (state.note || openFillSession()) return true;
  if (state.job && state.askSubmit && state.askSubmit.jobId === state.job.id) return true;
  if (state.pendingSubmit && Date.now() - state.pendingSubmit.at < 3 * 60_000) return true;
  if (state.profile && (state.profile.fields || state.profile.audit || state.profile.rewrite)) return true;
  return false;
}

// LinkedIn/Indeed show many jobs on one page: the job id in the URL says which one is open.
function boardJobKey(url) {
  const u = String(url || "");
  const li = u.match(/linkedin\.com\/jobs\/view\/(?:[^/?#]*?-)?(\d+)/i) || (/linkedin\.com/i.test(u) && u.match(/[?&]currentJobId=(\d+)/i));
  if (li) return `li:${li[1]}`;
  const ind = /indeed\./i.test(u) && u.match(/[?&](?:vjk|jk)=([a-z0-9]+)/i);
  if (ind) return `ind:${ind[1].toLowerCase()}`;
  return "";
}

// Clicked another job in the list while only looking (new-job card untouched, nothing running): follow it.
function canFollowJobSwitch(oldUrl, newUrl) {
  const a = boardJobKey(oldUrl), b = boardJobKey(newUrl);
  if (!a || !b || a === b) return false;
  if (state.busy > 0 || state.view !== "tab" || state.jobFrom || state.formDirty) return false;
  if (state.job) return !hasActiveExtensionWork(); // a saved job: same rule as before
  if (state.profile && (state.profile.fields || state.profile.audit || state.profile.rewrite)) return false;
  return true;
}

// Typed answers, a running AI call or an open form fill: switching now would throw that away.
function wouldLoseWork() {
  if (state.busy > 0 || state.formDirty) return true;
  if (typedTailorAnswers()) return true;
  if (state.note || openFillSession()) return true;
  if (state.profile && (state.profile.fields || state.profile.rewrite)) return true;
  return false;
}

/* A new page/job opened while something is on screen: always asked in the popup, never a card in the panel.
   "Stay here" keeps everything and that URL is not asked about again (⋯ → "Read this tab again" still reloads). */
let switchAsk = 0;
async function askSwitch(activeTab, reason) {
  const fallback = () => { state.pageChanged = false; };
  if (typeof Swal === "undefined" || state.switchStay === activeTab.url) return fallback();
  const my = ++switchAsk;
  // another popup (an error, log out) is open: ask once it closes, if this is still the newest change
  for (let i = 0; Swal.isVisible() && !state.switchOpen && i < 120; i++) await sleep(500);
  if (my !== switchAsk || (Swal.isVisible() && !state.switchOpen)) return;
  const peek = await readTab().catch(() => null);
  if (my !== switchAsk) return;
  const hasJob = Boolean(peek && peek.readable && peek.how && (peek.title || "").trim());
  const lose = wouldLoseWork();
  const running = state.busy > 0;
  let host = "";
  try {
    host = new URL(activeTab.url || "").hostname.replace(/^www\./, "");
  } catch {
    host = "";
  }
  const jobBox = hasJob
    ? h("div", { class: "sw-job" }, h("b", { text: peek.title }), (peek.company || peek.location) ? h("span", { text: [peek.company, peek.location].filter(Boolean).join(" · ") }) : null)
    : h("div", { class: "sw-job" }, h("b", { text: activeTab.title || host || "New page" }), host ? h("span", { text: host }) : null);
  const note = lose
    ? h("p", { class: "sw-note", text: running ? "Your current work is still running. It finishes and is saved to that job in Jobs." : "What you typed on this job will be lost." })
    : h("p", { class: "sw-note", text: hasJob ? "Read it and check your fit here?" : "Read this page again?" });
  state.switchOpen = true;
  const r = await Swal.fire({
    icon: lose ? "warning" : "question",
    titleText: hasJob
      ? (lose ? "Switch to the new job?" : "New job on this page")
      : (reason === "activated" ? "You switched tabs" : "This page changed"),
    html: h("div", { class: "sw-body" }, jobBox, note),
    showCancelButton: true,
    confirmButtonText: hasJob ? (lose ? "Switch job" : "Open this job") : "Reload page",
    cancelButtonText: lose ? "Keep editing" : "Stay here",
    reverseButtons: true,
    focusCancel: lose,
    buttonsStyling: false,
    heightAuto: false,
    allowOutsideClick: true,
    allowEscapeKey: true,
    customClass: { popup: "applyalter-ext-popup sw-popup", title: "applyalter-ext-title", htmlContainer: "applyalter-ext-msg", confirmButton: "pri-btn", cancelButton: "sec-btn", actions: "sw-actions" },
  });
  if (my !== switchAsk) return; // a newer switch replaced this modal
  state.switchOpen = false;
  if (r.isConfirmed) {
    state.view = "tab";
    state.tab = "match";
    state.tailorRun = null;
    detect();
  } else {
    state.switchStay = activeTab.url;
    fallback();
  }
}

/* Why a page changed (user, 2026-12-19). The page moving by itself (a redirect, a form sent, a new tab the page
   opened, like LinkedIn's Apply opening the company's form) never re-reads the panel: it asks first. What the user
   did (another job, a link, a typed address, a tab they switched to) re-reads it as before, unless work would be
   lost. A multi-step application form moving to its next step on the same site is left alone. */
const navInfo = new Map(); // tabId -> { redirect, at }: the last main-frame navigation
const childTabs = new Map(); // tabId -> { opener, at }: tabs a page opened
function trackNavigation() {
  // A page or route change on the ApplyAlter site may follow a login / logout there: the next sameAccount() asks /me.
  const onOurSite = (u) => { try { return siteOfUrl(u) === siteOfUrl(state.baseUrl); } catch { return false; } };
  chrome.webNavigation?.onHistoryStateUpdated?.addListener((d) => {
    if (d.frameId === 0 && onOurSite(d.url)) siteNavAt = Date.now();
  });
  chrome.webNavigation?.onCommitted.addListener((d) => {
    if (d.frameId !== 0) return;
    if (onOurSite(d.url)) siteNavAt = Date.now();
    const q = d.transitionQualifiers || [];
    navInfo.set(d.tabId, {
      redirect: q.includes("server_redirect") || q.includes("client_redirect") || d.transitionType === "form_submit",
      typed: d.transitionType === "typed" || q.includes("from_address_bar"), // the user went there themselves
      at: Date.now(),
    });
  });
  chrome.tabs.onCreated.addListener((t) => { if (t.id && t.openerTabId) childTabs.set(t.id, { opener: t.openerTabId, at: Date.now() }); });
  chrome.tabs.onRemoved.addListener((id) => { navInfo.delete(id); childTabs.delete(id); });
}

function movedByPage(tab, reason) {
  if (!tab) return false;
  if (reason === "activated") {
    const c = childTabs.get(tab.id);
    return !!(c && Date.now() - c.at < 2 * 60_000 && !navInfo.get(tab.id)?.typed);
  }
  const n = navInfo.get(tab.id);
  return !!(n && n.redirect && Date.now() - n.at < 15_000);
}

const hostOfUrl = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
// The site, not the exact host: Workday / Greenhouse forms hop between subdomains of one site.
const siteOfUrl = (u) => {
  const parts = hostOfUrl(u).split(".");
  const n = /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(parts.slice(-2).join(".")) ? 3 : 2;
  return parts.slice(-n).join(".");
};

async function waitTabLoaded(tabId, ms = 15_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t || t.status === "complete") break;
    await sleep(400);
  }
  await sleep(800); // forms draw their fields a moment after load
}

/* The application form went to its next page on the same site (Next on Workday, Greenhouse...). Ask, keeping the
   job, the answers and the fill session; "Fill this page" fills (or reads) the new page for the same job. */
let stepAsk = 0;
async function askFormStep(activeTab) {
  if (typeof Swal === "undefined" || (Swal.isVisible() && !state.stepOpen) || state.switchStay === activeTab.url) return;
  const live = openFillSession();
  if (live && live.stepFilledAt && Date.now() - live.stepFilledAt < 15_000) {
    // the form's own step watcher (applyalter-step) already filled this page: asking would fill it twice
    if (state.page) state.page.tabUrl = activeTab.url;
    return;
  }
  const my = ++stepAsk;
  const j = state.job;
  state.stepOpen = true;
  const r = await Swal.fire({
    icon: "question",
    titleText: "The form moved to its next page",
    text: `Fill this page too? Your job (${j.title}${j.company ? ` · ${j.company}` : ""}) and your answers stay as they are.`,
    showCancelButton: true,
    confirmButtonText: openFillSession() ? "Fill this page" : "Read this page",
    cancelButtonText: "Not now",
    reverseButtons: true,
    buttonsStyling: false,
    heightAuto: false,
    customClass: { popup: "applyalter-ext-popup sw-popup", title: "applyalter-ext-title", htmlContainer: "applyalter-ext-msg", confirmButton: "pri-btn", cancelButton: "sec-btn", actions: "sw-actions" },
  });
  if (my !== stepAsk) return;
  state.stepOpen = false;
  if (state.page) state.page.tabUrl = activeTab.url;
  if (!r.isConfirmed) { state.switchStay = activeTab.url; return; }
  await waitTabLoaded(activeTab.id);
  try {
    const s = openFillSession();
    if (s && s.jobId === j.id) {
      await fillPass(s);
      if (s.filled.length || s.fromMemory) toast("Filled this page. Check it before you continue.");
    } else {
      state.apply.scan = await scanForm();
    }
    state.tab = "apply";
    if (state.job && state.job.id === j.id) renderJob();
  } catch (e) {
    showErrorModal(userMessage(e), "Couldn't fill this page", false, "warning");
  }
}

let changeTimer;
function onPageChange(reason = "updated") {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(async () => {
    if (!state.me) return;
    // On Jobs / Daily / Me / Resume the browser tab isn't on screen: note it and read it when "This tab" opens
    // again (setView). Before, every tab switch there asked "You switched tabs, reload page?".
    if (state.view !== "tab") {
      state.pageStale = true;
      return;
    }
    let activeTab = null;
    try {
      const [tab] = await ownTab();
      activeTab = tab || null;
    } catch {
      activeTab = null;
    }
    // Stay on an active profile audit/rewrite when the user opens an edit modal (e.g. LinkedIn /edit/intro/).
    if (!state.job && state.profile && (state.profile.fields || state.profile.audit)) {
      if (activeTab && activeTab.url && profileKey(activeTab.url) === state.profile.key) {
        if (state.page) state.page.tabUrl = activeTab.url;
        state.profile.url = activeTab.url;
        if (state.pageChanged) {
          state.pageChanged = false;
          if (state.view === "tab") render();
        }
        return;
      }
    }
    // Returning to the exact same tab + URL the extension is already showing: keep all work, clear the banner
    // (unless the tab just finished reloading and the earlier read missed the job detail pane).
    if (
      activeTab &&
      state.page &&
      activeTab.url &&
      activeTab.url === state.page.tabUrl &&
      (!state.page.tabId || !activeTab.id || activeTab.id === state.page.tabId)
    ) {
      if (reason === "complete" && !state.job && !looksLikeJob(state.page) && !hasActiveExtensionWork()) {
        detect({ quiet: true });
        return;
      }
      if (state.switchOpen) {
        // came back to the job on screen: the question is moot
        switchAsk++;
        state.switchOpen = false;
        Swal.close();
      }
      if (state.pageChanged) {
        state.pageChanged = false;
        if (state.view === "tab") render();
      }
      return;
    }
    // A multi-step application form going to its next page on the same site: never re-read the panel (that would
    // drop the job and the fill); ask to fill the new page for the same job.
    // Not when the user picked another job on a job board (LinkedIn, Indeed: same site, another job id): that is a
    // job switch, handled below. Before, it asked "Fill this page too?" and filled job B's page with job A's answers.
    const otherBoardJob = !!boardJobKey(activeTab?.url) && boardJobKey(activeTab?.url) !== boardJobKey(state.page?.tabUrl);
    const onItsForm = !!(openFillSession() || (state.job && state.tab === "apply" && state.apply?.scan?.found));
    if (reason !== "activated" && onItsForm && !otherBoardJob && activeTab && state.page
      && siteOfUrl(activeTab.url) && siteOfUrl(activeTab.url) === siteOfUrl(state.page.tabUrl)) {
      return askFormStep(activeTab);
    }
    // The page moved by itself (redirect, form sent, a tab it opened): ask before re-reading, when there is
    // something on screen to lose. An empty panel just reads the new page.
    const somethingShown = !!(state.job || (state.page && looksLikeJob(state.page)) || (state.profile && (state.profile.fields || state.profile.audit)));
    if (somethingShown && movedByPage(activeTab, reason) && activeTab && /^https?:/.test(activeTab.url || "")) {
      return askSwitch(activeTab, reason);
    }
    if (reason !== "activated" && activeTab && state.page && canFollowJobSwitch(state.page.tabUrl, activeTab.url)) {
      detect();
      return;
    }
    // The user went elsewhere themselves: re-read, unless work is open (then ask; never wipe it silently).
    if (hasActiveExtensionWork()) {
      if (activeTab && /^https?:/.test(activeTab.url || "")) return askSwitch(activeTab, reason);
      return; // not a web page (chrome://, new tab page): nothing to read, keep what's open
    }
    detect();
  }, 600);
}

function resolveExtensionTheme(theme) {
  if (theme === "light" || theme === "dark") return theme;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function resolveThemeOrigin(origin) {
  if (origin && (origin.clientX > 0 || origin.clientY > 0)) {
    return { x: origin.clientX, y: origin.clientY };
  }
  if (origin && origin.currentTarget && typeof origin.currentTarget.getBoundingClientRect === "function") {
    const r = origin.currentTarget.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

function commitExtensionTheme(mode) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", mode === "system" ? "light dark" : mode);
  for (const btn of document.querySelectorAll("#theme-picker button[data-theme]")) {
    const active = btn.getAttribute("data-theme") === mode;
    btn.setAttribute("aria-checked", active ? "true" : "false");
  }
  const toggleBtn = $("toggle-theme");
  if (toggleBtn) {
    const nextLabel = resolveExtensionTheme(mode) === "dark" ? "Switch to light theme" : "Switch to dark theme";
    toggleBtn.title = nextLabel;
    toggleBtn.setAttribute("aria-label", nextLabel);
  }
}

function applyExtensionTheme(theme, origin) {
  const mode = theme === "light" || theme === "dark" ? theme : "system";
  const meta = document.querySelector('meta[name="color-scheme"]');
  const prevRaw = meta ? meta.getAttribute("content") : "light dark";
  const prevResolved = resolveExtensionTheme(prevRaw === "light" || prevRaw === "dark" ? prevRaw : "system");
  const nextResolved = resolveExtensionTheme(mode);
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!origin || reducedMotion || prevResolved === nextResolved) {
    commitExtensionTheme(mode);
    return;
  }

  if (typeof document.startViewTransition === "function") {
    const { x, y } = resolveThemeOrigin(origin);
    const maxRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const root = document.documentElement;
    root.dataset.themeTransition = "1";
    const transition = document.startViewTransition(() => commitExtensionTheme(mode));
    transition.ready
      .then(() => {
        root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxRadius}px at ${x}px ${y}px)`] },
          {
            duration: 420,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {});
    transition.finished.finally(() => {
      delete root.dataset.themeTransition;
    });
    return;
  }

  const root = document.documentElement;
  root.dataset.themeFallback = "1";
  commitExtensionTheme(mode);
  window.setTimeout(() => {
    delete root.dataset.themeFallback;
  }, 280);
}

async function init() {
  // applyalterBaseUrl is the current key; jobpilotBaseUrl is read once as a fallback so older installs keep their address.
  const saved = await chrome.storage.local.get(["applyalterBaseUrl", "jobpilotBaseUrl", "applyalterTheme", "applyalterPalette", SCORE_SEARCH_KEY, DAILY_SEEN_KEY, INTRO_SEEN_KEY]);
  hydrateIcons();
  state.introSeen = !!saved[INTRO_SEEN_KEY];
  state.dailySeen = saved[DAILY_SEEN_KEY] || null;
  // the "Score jobs on this page" switch stays as the user left it
  state.searchTracker.active = !!saved[SCORE_SEARCH_KEY];
  if (saved.applyalterPalette) applyPalette(saved.applyalterPalette, false);
  const stored = saved.applyalterBaseUrl || saved.jobpilotBaseUrl;
  state.baseUrl = (stored || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  applyExtensionTheme(saved.applyalterTheme || "light");
  await ownTabReady;
  try {
    state.windowId = (await chrome.windows.getCurrent()).id;
  } catch {
    state.windowId = null;
  }

  $("sheet-close")?.addEventListener("click", closeExtSheet);
  $("sheet-overlay")?.addEventListener("click", (e) => { if (e.target === $("sheet-overlay")) closeExtSheet(); });
  $("tour-scrim")?.addEventListener("click", () => endTabTour({ stay: true }));
  window.addEventListener("resize", () => { if (state.tourStep != null) positionTourArrow(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.tourStep != null) endTabTour({ stay: true });
    else closeExtSheet();
  });
  initTabbar();
  trackNavigation();

  chrome.storage.onChanged.addListener((ch, area) => { // the panel was already open
    if (area === "session" && ch[START_AUTO_KEY]?.newValue && state.me) autoApplyAsked();
  });
  chrome.tabs.onActivated.addListener((info) => {
    if (OWN_TAB === null ? state.windowId !== null && info.windowId !== state.windowId : info.tabId !== OWN_TAB) return;
    onPageChange("activated");
    chrome.tabs.get(info.tabId).then((t) => isSearchResultsUrl(t?.url || "") && autoScoreSearch(800)).catch(() => {});
  });
  // A scored search page loaded more cards (infinite scroll, next page drawn in place)
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg?.type !== "applyalter-cards" || !sender.tab?.active) return;
    if (OWN_TAB !== null && sender.tab.id !== OWN_TAB) return;
    autoScoreSearch(300);
  });
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (OWN_TAB === null ? !tab.active || (state.windowId !== null && tab.windowId !== state.windowId) : tabId !== OWN_TAB) return;
    if (info.url) onPageChange("updated"); // includes LinkedIn/Indeed switching jobs inside the page
    else if (info.status === "complete" && (state.pageChanged || (!state.job && !looksLikeJob(state.page)))) onPageChange("complete");
    if (info.status === "complete" && !state.autoHighlight && isSearchResultsUrl(tab.url || "")) autoScoreSearch();
    // "Find jobs for me" opened this search: show match % once its cards have drawn
    const auto = state.autoHighlight;
    if (info.status === "complete" && auto && Date.now() - auto.at < 60_000 && isSearchResultsUrl(tab.url || "")) {
      try {
        if (new URL(tab.url).hostname !== auto.host) return;
      } catch {
        return;
      }
      state.autoHighlight = null;
      setTimeout(() => runSearchHighlight(false), 2000);
    }
  });
  // The application form reports Submit (applyForm's watcher): mark Applied, or ask, or wait for the next page.
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || !/^applyalter-(submit|answers|step)$/.test(msg.type || "") || !msg.jobId || !msg.appId) return;
    if (window.ApplyReady?.owns(msg.appId)) return; // a form filled in Auto apply: handled there (ready/ready.js)
    if (OWN_TAB !== null && sender.tab?.id !== OWN_TAB) return;
    if (msg.type === "applyalter-answers" || (msg.type === "applyalter-submit" && msg.answers)) {
      const answers = Array.isArray(msg.answers) ? msg.answers : [];
      const changes = Array.isArray(msg.changes) ? msg.changes.slice(0, 15) : [];
      if (answers.length || changes.length) state.pendingAnswers[msg.appId] = { jobId: msg.jobId, answers, changes };
      if (msg.type === "applyalter-answers") return;
    }
    if (msg.type === "applyalter-step") {
      // A new step of a multi-step form opened: fill it like the first one.
      const s = state.applySession;
      if (!s || s.appId !== msg.appId || s.submitted || state.busy) return;
      s.stepFilledAt = Date.now();
      fillPass(s)
        .then(() => {
          if (state.job && state.job.id === s.jobId && state.tab === "apply") renderJob();
          if (s.filled.length || s.fromMemory) toast("Filled the next step. Check it before you continue.");
        })
        .catch(() => {});
      return;
    }
    if (msg.state === "confirmed") {
      markSubmitted(msg.jobId, msg.appId).catch(() => {
        state.askSubmit = { jobId: msg.jobId, appId: msg.appId };
        if (state.job && state.job.id === msg.jobId) renderJob();
      });
    } else if (msg.state === "left") {
      state.pendingSubmit = { jobId: msg.jobId, appId: msg.appId, at: Date.now() };
    } else if (msg.state === "unsure") {
      state.askSubmit = { jobId: msg.jobId, appId: msg.appId };
      if (state.job && state.job.id === msg.jobId) renderJob();
    }
  });
  // Coming back to the panel after logging in on the site
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (!state.me) start({ quiet: true }); // on the "can't reach" page this re-checks in place
    else refreshCoins(); // back from buying coins on the site
  });

  await start();
}

init();

/* Development only (the local build ships dev-stamp.txt): while the panel is open, a new build in the folder
   reloads the extension and the open tab. The background script does the same, but Chrome puts it to sleep. */
(async () => {
  const read = () => fetch(chrome.runtime.getURL("dev-stamp.txt"), { cache: "no-store" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  const first = await read();
  if (!first) return;
  setInterval(async () => {
    const now = await read();
    if (!now || now === first) return;
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    if (tab?.id != null && /^https?:/.test(tab.url || "")) await chrome.storage.local.set({ devReloadTab: tab.id });
    chrome.runtime.reload();
  }, 1500);
})();
