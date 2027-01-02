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
  keep(FILL_KEY, f.submitted ? null : { tabId: OWN_TAB, uid: state.me?.id, session: { ...f, review: undefined, forYou: [...f.forYou] } });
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
  if (sent) {
    state.pendingAnswers = { ...sent.answers };
    if (sent.left) state.pendingSubmit = sent.left;
  }
  const f = await kept(FILL_KEY);
  if (f && f.uid === state.me.id && f.tabId === OWN_TAB && !state.applySession) state.applySession = { ...f.session, forYou: new Set(f.session.forYou) };
}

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
/* The details every company form asks for. Same rule as the website's /onboarding (backend api._setup). An older server
   doesn't send `details`: then only the old "something is saved" is known. */
const profileDone = (s) => !!(s.details ?? s.apply_profile);
/* Resume, role or details still missing: the panel opens on the setup screen, like the website (user, 2026-12-27). */
const needsSetup = (me = state.me) => !!(me && me.role !== "admin" && me.setup && me.setup.details !== undefined && !(me.setup.resume && me.setup.target_role && me.setup.details));
const gated = (me) => GATE_STEPS.includes(me.next_step) || needsSetup(me);

function link(href, label, cls = "btn sec-btn sm") {
  const url = safeUrl(href);
  return url ? h("a", { class: cls, href: url, target: "_blank", rel: "noopener noreferrer" }, label) : null;
}

/* "Send" for an email draft: a small sheet to pick where to write it. Gmail and Outlook open their compose page
   in a new tab with the draft filled in, which works on any computer. "Email app" uses mailto:, which Chrome
   blocks inside a side panel, so it goes through the active tab; it needs a default email app on the computer. */
function mailButton(cls, label, subjectArg, bodyArg, toArg = "", file = null, opened = null) {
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
  const open = async (id, url, btn) => {
    try { localStorage.setItem("applyalter:mail-way", id); } catch { /* ignore */ }
    let pdf = null; // made before the mail opens; if it can't be, the user hears it here and the mail doesn't go without it
    if (file && !(await act(btn, "Adding your resume…", async () => { pdf = await file(); }), pdf)) return;
    closeExtSheet();
    opened?.();
    if (pdf && id === "gmail" && chrome?.tabs?.create) {
      const tab = await chrome.tabs.create({ url });
      if (await putInGmail(tab.id, pdf)) return toast("Your resume is attached. Check the mail and press Send.");
      saveFile(pdf);
      return toast("Add your resume to the mail: it's in your Downloads");
    }
    if (pdf) { saveFile(pdf); toast("Your resume is in your Downloads. Add it to the mail."); } // only Gmail's page can be given a file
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
        h("button", { type: "button", class: `tpl-opt${last === id ? " on" : ""}`, onclick: (e) => open(id, url, e.currentTarget) },
          h("div", null, h("b", { style: "display:block", text: title }), h("span", { class: "small muted", text: file ? (id === "gmail" ? "Opens Gmail with the email and your resume" : `${sub}. The resume is downloaded for you to add`) : sub })),
          last === id ? h("span", { class: "pill pill-good", text: "Last used" }) : null),
      )));
    }),
  }, ...(iconize(label) || [label]));
}

/* The resume made for this job as a PDF, in the look the user picked. */
async function tailoredPdf(j) {
  const res = await fetch(`${state.baseUrl}/api/resume/pdf`, {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resume: j.tailored_resume, template: pdfTemplate(), font: pdfFont(pdfTemplate()), one_page: pdfOnePage() }),
  });
  if (!res.ok) throw new ApiError(errorText(await res.json().catch(() => ({})), res.status), res.status);
  const name = ((res.headers.get("Content-Disposition") || "").match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1];
  return { name: name ? decodeURIComponent(name) : `${(j.tailored_resume?.name || "Resume").replace(/\s+/g, "_")}_${(j.company || "job").replace(/\s+/g, "_")}.pdf`, bytes: Array.from(new Uint8Array(await res.arrayBuffer())) };
}
function saveFile(pdf) {
  const a = h("a", { href: URL.createObjectURL(new Blob([new Uint8Array(pdf.bytes)], { type: "application/pdf" })), download: pdf.name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
/* Gmail's address can carry the words but not a file, so the file is put in the open mail itself. True only when Gmail
   shows it there; the user may have to sign in first, so it looks for a minute. We never press Send. */
async function putInGmail(tabId, pdf) {
  const run = (args) => chrome.scripting.executeScript({ target: { tabId }, func: gmailFile, args: [args] }).then((r) => r?.[0]?.result || "", () => "");
  let put = 0;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    if (!(await chrome.tabs.get(tabId).catch(() => null))) return false; // closed
    const at = await run({ name: pdf.name });
    if (at === "there") return true;
    if (at === "box" && !put) { await run(pdf); put = i; }
    if (put && i - put > 15) return false;
  }
  return false;
}
/* Runs in Gmail: "there" = the file shows on the mail, "box" = it can take one. With bytes, gives it the file. */
function gmailFile({ name, bytes }) {
  if (location.hostname !== "mail.google.com") return "";
  const stem = name.replace(/\.pdf$/i, "");
  if (window.applyalterFile && [...document.querySelectorAll("a, div[aria-label], span[aria-label], input[name='attach']")].some((el) => `${el.getAttribute("aria-label") || ""} ${el.childElementCount > 6 ? "" : el.textContent}`.includes(stem))) return "there";
  const box = document.querySelector('input[type="file"][name="Filedata"]') || [...document.querySelectorAll('input[type="file"]')].find((el) => !/image/i.test(el.accept || ""));
  if (!box) return "";
  if (!bytes) return "box";
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
  window.applyalterFile = true;
  box.files = dt.files;
  box.dispatchEvent(new Event("change", { bubbles: true }));
  return "put";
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
function confirmModal({ kind = "question", title, text, body = null, confirmText = "OK", cancelText = "Cancel", danger = false, focusCancel = false, check = null, done = false, cls = "", raw = false }) {
  if (typeof Swal === "undefined") return Promise.resolve(false);
  return Swal.fire({
    ...(body ? { html: body, ...(done ? { icon: "success", iconHtml: icon("check").outerHTML } : {}) } : { icon: kind, text }), // a node of our own (the numbered steps) stands without the ring
    titleText: title, // plain text: SweetAlert2 renders `title` as HTML
    showCancelButton: !!cancelText,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    reverseButtons: true,
    focusCancel,
    ...(check ? { preConfirm: check } : {}), // false = something is missing, it stays open
    buttonsStyling: false,
    heightAuto: false,
    customClass: {
      popup: `applyalter-ext-popup sw-popup ${cls}`,
      title: "applyalter-ext-title",
      ...(done ? { icon: "dn-ic" } : {}),
      htmlContainer: "applyalter-ext-msg",
      confirmButton: danger ? "pri-btn sw-danger" : "pri-btn",
      cancelButton: "sec-btn",
      actions: "sw-actions",
    },
  }).then((r) => (raw ? r : r.isConfirmed)); // raw: "Cancel" pressed and just closed are not the same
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
            for (let i = 0; cur && cur !== document.body && i < 12; i++) {
              if (liListRoot && cur.contains(liListRoot)) break;
              // the header stands before the text; the "About the company" box after it has a company link too, and
              // reading that gave "Acme91 followers" as the company and no city
              if ([...cur.querySelectorAll("h1, a[href*='/company/']")].some((el) => el.compareDocumentPosition(aboutBox) & Node.DOCUMENT_POSITION_FOLLOWING)) return cur;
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
        ], scope) || company || pick(["a[href*='/company/']"], scope);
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
  company = company.replace(/\s*\d(\.\d)?\s*out of 5 stars.*$/i, "").replace(/\s*\(opens in a new tab\)$/i, "")
    .replace(/\s*\d{1,3}(,\d{2,3})*(\.\d+)?[KM]?\+?\s+followers?\b.*$/i, "").trim(); // LinkedIn puts "91 followers" right behind the name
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
  const SENSITIVE = /\b(gender|sex|race|ethnic\w*|veteran|disab\w*|caste|(?<!(job|role|position|product|skill|functional) )category|religio\w*|birth|dob|age|marital|pronoun\w*|sexual\w*|nationality|passport|aadhaa?r|pan (card|number)|ssn|social security|password|signature|i (hereby )?(certify|confirm|agree|declare|consent|acknowledge)|by typing|terms|privacy policy|criminal|convict\w*|medical|health condition|captcha|salutation|transgender|communit(y|ies) do you (belong|identify))\b/i;
  const RULES = [
    ["both_ctc", /\b(current|present|existing)\b.*\band\b.*\b(expected|desired)\b.*\b(ctc|salary|compensation)\b|\b(current|present)\b.*\b(ctc|salary|compensation)\b.*\b(expected|desired)\b.*\b(ctc|salary|compensation)\b/i],
    ["expected_ctc_lpa", /\b(ctc|salary|compensation|package|pay)\b[^?]{0,40}\b(seeking|looking for)\b|\b(expected|desired|target|minimum expected)\b[^?]{0,45}\b(ctc|salary|compensation|remuneration|pay|package)\b|\b(salary|compensation|ctc|pay|package|remuneration)\b[^?]{0,12}\bexpectations?\b|expected\s*annual|\be-?ctc\b|\bsalary (you )?(desired?|expect(ed)?)\b/i],
    ["current_ctc_lpa", /\b(current|present|existing)\b[^?]{0,45}\b(ctc|salary|compensation|remuneration)\b|current\s*(annual|fixed)|\bcc?tc\b/i],
    ["notice_period_days", /notice\s*period|available (to|for) join\w*\b.{0,12}\bdays\b|how soon (are|can|could|would|will|you) (you )?(can )?((be )?(able|available) to )?(join|start)|when can you join|joining (time|period)|days to join|earliest start/i],
    ["experience_years", /total\s*(work(ing)?\s*|professional\s*|it\s*)?experience|years of ((total|work|professional|overall|relevant) )*experience|^\s*experience\s*\(?(in )?(years|yrs)|^\s*(how many years|years of experience)\s*[*✱?]?\s*$|^\s*(work|total|overall|relevant|professional)?\s*experience\s*(\(?\s*(in )?(years|yrs)\s*\)?)?\s*[*✱]?\s*$/i],
    ["first_name", /first[\s_-]?name|given[\s_-]?name|\bfname\b|forename/i],
    ["last_name", /last[\s_-]?name|surname|family[\s_-]?name|\blname\b/i],
    ["email", /e-?mail/i],
    ["phone_country", /country\s*(phone\s*)?code|phone\s*(country\s*)?code|dial(l)?ing code|calling code|country.*phone.*code/i],
    ["phone_type", /phone\s*(device\s*)?type|type of phone/i],
    ["phone", /\bphone\b|mobile\s*(no|number|phone)|^\s*mobile\s*[*✱]?\s*$|contact\s*(number|no)|whatsapp/i],
    ["linkedin", /linked\s?in/i],
    ["github", /git\s?hub/i],
    ["portfolio", /portfolio|personal\s*(web)?site|\bwebsite\b|\bblog\b|other (link|url|website)/i],
    ["current_company", /current\s*(company|employer|organi[sz]ation|firm)|(company|employer|firm|organi[sz]ation) (do|are) you (currently|presently) (work|employ)|present\s*(company|employer)|(latest|most recent)\s*(company|employer)/i],
    ["current_title", /current\s*(job\s*)?(title|role|designation|position)|present designation|(latest|most recent)\s*(job\s*)?(title|role|designation|position)/i],
    ["graduation_month", /(graduation|passing|completion)\s*month|month of (graduation|passing|completion)/i],
    ["graduation_year", /graduation\s*(year|date)|year of (graduation|passing)|passing year/i],
    ["college", /\bcollege\b|\buniversity\b|(?<!high |secondary )\bschool\b|\binstitute\b/i],
    ["degree", /\bdegree\b|highest (academic |educational? )?(diploma\s*\/\s*)?qualification|education level|level of education|\bqualification\b/i],
    ["relocate", /relocat/i],
    ["postal_code", /postal|pin\s*code|\bpin\b|\bzip\b/i],
    ["address_line", /address\s*(line)?\s*1\b|\bstreet\b|^\s*address\s*[*✱]?\s*$|residential address|(current|residence|home|mailing) address|^address line/i],
    ["city_state", /\bcity\b.*\b(state|province)\b/i],
    ["country", /^\W*country\s*(\/|or|and)\s*region\b/i],
    ["state", /\bstate\b|province|\bregion\b/i],
    ["country", /\bcountry\b(?!.*\bcity\b).*\bresiden/i],
    ["city", /current\s*(city|location)|^(?!.*\b(preferred|desired|willing|open to|comfortable|job|work|office)\b).*(\bcity\b|\blocation\b)|where are you (based|located)|residen/i],
    ["country", /\bcountry\b/i],
    ["full_name", /full[\s_-]?name|^\s*name\s*\*?\s*$|^your name|candidate name|legal name/i],
  ];
  // "How many years of experience do you have with React?" is about one skill, not total experience.
  const SKILL_YEARS = /years?\b.*\bexperience\b.*\b(with|in|using|on|working with)\b\s*\S|experience (with|in|using) .+ years?|years of (?!(total|work|working|professional|overall|relevant|it)\b)\S+ experience|\b(?!(total|work|working|professional|overall|relevant|it)\b)\w+ experience\s*\(?(in )?(years|yrs)/i;
  // What a label asks for, or null when it isn't plainly the user's own detail. A wrong answer costs the user the
  // job, an empty box costs a few seconds: every doubt here means null. The cases come from the questions of 283
  // real forms for jobs in India (Dec 2026), kept in test/questions.json.
  const FOLLOW_UP = /^\W*(if (so|yes|no|other|not|any|applicable|referr\w+|you (answered|selected|chose|choose|replied|said|indicated|were|have|heard|know|are a (former|current|previous))|the (answer|country|state|city))\b|please (specify|explain|elaborate))/i;
  const ASKS_YES_NO = /^\W*(\d+[.)]\s*)?(are|do|does|did|is|was|were|will|would|can|could|have|has|should)\b/i;
  const FACT = /^(first_name|last_name|full_name|address_line|city|city_state|state|country|postal_code|college|degree|portfolio|current_company|current_title|current_ctc_lpa|expected_ctc_lpa|both_ctc|notice_period_days|graduation_year|graduation_month)$/;
  // Experience in, with, as or doing something particular is not the user's total experience.
  const TOTAL_ONLY = (q) => {
    const t = q.replace(/\([^)]*\)/g, " ").replace(/\bin (total|years|yrs|all)\b/gi, " ");
    return !/\brelevant\b|post-?\s?qualification/i.test(t) && !/experienced?\b.*\b(with|in|using|on|as|within|at|leading|managing|supporting|building|working|handling|developing|designing|doing)\b/i.test(t);
  };
  const FIXED_ONLY = /\b(fixed|base|basic)\b/i;
  const PAY_PARTS = /variable|\bplus\b|\+|\btotal\b|benefits|bonus|break\s?-?up|\bsplit\b|in[\s-]?hand|take[\s-]?home|\bcurrency\b/i;
  const known2 = (k) => (!payload?.profile || (payload.profile[k] ?? "") !== "" ? k : null);
  // Pay asked in another currency: the profile's lakhs of rupees would be a wrong number there.
  const OTHER_MONEY = (q) => /\b(USD|EUR|GBP|SGD|AED|CAD|AUD|dollars?|euros?|pounds?)\b|[$€£]/i.test(q) && !/\binr\b|rupee|₹|\blpa\b/i.test(q);
  const RULED_OUT = {
    experience_years: (q) => !TOTAL_ONLY(q),
    // One part of the pay (fixed only, bonus, in hand) or a split of it: the profile knows only the yearly total.
    current_ctc_lpa: (q) => OTHER_MONEY(q) || /\btotal (and|&) fixed\b|\bfixed (and|&) total\b/i.test(q) || /break\s?-?up|\bsplit\b|in[\s-]?hand|take[\s-]?home|\bcurrency\s*[*✱]?\s*$/i.test(q) && !/local currency/i.test(q)
      || (/\b(variable|bonus|incentive|stocks?|esops?)\b/i.test(q) && !/\b(fixed|includ\w*|ctc|total)\b/i.test(q))
      || (/\bvariable\s*\/\s*bonus\b/i.test(q))
      || (/\b(fixed|base|basic)\b/i.test(q) && !/variable|\bplus\b|\+|\btotal\b|benefits/i.test(q)),
    both_ctc: (q) => OTHER_MONEY(q),
    expected_ctc_lpa: (q) => OTHER_MONEY(q) || /break\s?-?up|\bsplit\b|in[\s-]?hand|\bcurrency\s*[*✱]?\s*$/i.test(q) && !/local currency/i.test(q),
    notice_period_days: (q) => (/negotiab|buy\s?-?out/i.test(q) && !/\b(what|how)\b/i.test(q) && /^\W*is\b/i.test(q)) || (/last working (day|date)/i.test(q) && !/\b(what('?s| is)|how (long|many))\b.*notice/i.test(q)) || /non-?compete/i.test(q),
    address_line: (q) => /(line|address)\s*[23]\b/i.test(q),
    degree: (q) => /\b(month|year|when)\b/i.test(q) || /\b(second|2nd|other|third|field of study)\b/i.test(q),
    college: (q) => /\bevent\b|\bc?gpa\b|percentage|\bmarks\b/i.test(q),
    current_title: (q) => /\b(describe|how|why|tell us|responsibilit\w+)\b/i.test(q),
    phone_country: (q) => /\bnumber\b/i.test(q),
    relocate: (q) => /\b(where|which)\b|specif/i.test(q),
    email: (q) => /\b(former|previous|work) (employee|e-?mail)\b/i.test(q),
    country: (q) => /\bwork location\b|\bright to work\b|\bvisa\b|spons[eo]r|authori[sz]/i.test(q),
    state: (q) => /\bstate (your|the|any|if|why|how|whether|a)\b|\bvisa\b|spons[eo]r|authori[sz]/i.test(q),
    portfolio: (q) => /portfolio compan/i.test(q),
    phone: (q) => /^\W*((phone|telephone|mobile) )?ext(ension|n)?\b/i.test(q),
    first_name: (q) => /\blocal\b/i.test(q), // Workday's "Local Given Name(s)": the name in the local script
    last_name: (q) => /\blocal\b/i.test(q),
    city: (q) => /\b(applying|apply for|work location|time ?zone|willing|in-?office)\b/i.test(q),
  };
  // "What tools have you used for state management?" is one to write about, whatever word is in it.
  const TO_WRITE = /\b(tools?|approach(es)?|describe|explain|tell us|walk us|examples?|how (do|did|have|would))\b/i;
  const keyFromLabel = (label) => {
    if (/^\W*((your|legal|full|candidate'?s?|applicant'?s?) )*(name\W+)?first( name)?\s*(and|&|,|\/|\+)\s*(last|sur|family)\s?-?(name)?\W*$/i.test(label)) return "full_name";
    if (/\blast( name)?\s*(and|&|,|\/|\+)\s*first( name)?\b/i.test(label)) return null; // the other way round: the user's
    if (SKILL_YEARS.test(label) || FOLLOW_UP.test(label)) return null;
    let key = (RULES.find(([, re]) => re.test(label)) || [])[0];
    if (key === "phone_country" && /\bphone number\b/i.test(label)) key = "phone"; // "phone number, including the country code"
    // The fixed part of the pay and relevant experience have their own boxes in the profile. Not filled in yet: a question.
    if (key === "current_ctc_lpa" && FIXED_ONLY.test(label) && !PAY_PARTS.test(label)) return !ASKS_YES_NO.test(label) && known2("current_fixed_lpa");
    if (key === "experience_years" && /\brelevant\b/i.test(label) && !/\btotal\b/i.test(label) && TOTAL_ONLY(label.replace(/\brelevant\b/gi, ""))) return known2("relevant_experience_years");
    if (!key || RULED_OUT[key]?.(label)) return null;
    if (/^(city|city_state|state|country|college|degree|portfolio|current_company|current_title)$/.test(key) && (TO_WRITE.test(label) || /\bstate (management|machines?|of)\b/i.test(label))) return null;
    if (FACT.test(key) && ASKS_YES_NO.test(label)) return null; // "Do you have ... university work?" wants a yes or no
    return key;
  };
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
  // An open dialog with form fields (LinkedIn / Indeed Easy Apply) is the form; the page behind it is not.
  const DIALOG = '[role="dialog"], [aria-modal="true"], dialog[open]';
  const dialogs = deepAll(document, DIALOG).filter(
    (d) => visible(d) && d.querySelector("input:not([type=hidden]), select, textarea"),
  );
  const root = dialogs.length ? dialogs[dialogs.length - 1] : document;
  // LinkedIn's application is always a dialog. With none open, the page holds only its search boxes and chat: not a form.
  // Naukri asks its questions one by one in a chat where the old ones stay on screen, so an answer could go to the wrong
  // question: nothing is filled there until that has been built from a real one.
  const noForm = (!dialogs.length && /(^|\.)linkedin\.com$/.test(location.hostname) && !/\/apply\b/.test(location.pathname)) || /(^|\.)naukri\.com$/.test(location.hostname);
  // The site's own job search ("Enter location") is not a question about the user.
  const SEARCH_AREA = 'header, nav, [role="search"], [role="navigation"], form[action*="search" i], form[id*="search" i], form[class*="search" i], [id*="search-results" i], [id*="searchresults" i]';
  // A form inside a table doesn't hold its boxes in the page's tree (SuccessFactors job lists): the box still knows its form.
  const inSearch = (el) => { const area = el.closest(SEARCH_AREA) || (el.form?.matches(SEARCH_AREA) ? el.form : null); return !!area && ![...area.querySelectorAll('input[type="file"], input[type="email"], textarea'), ...(area.elements || [])].some((x) => /^(file|email|textarea)$/.test(x.type)); };
  // Where a field's own neighbours are looked up: a web component has its own ids and names.
  const home = (el) => el.getRootNode();
  const sameName = (name, el) => [...home(el).querySelectorAll(`input[name="${CSS.escape(name)}"]`)];
  // Ashby: every question is a box of its own with the question as its title, not tied to lists and choices. A yes/no
  // question is two buttons (the checkbox beside them is a hidden copy), and each tick box has its own name.
  const ashbyBox = (el) => { const b = el.closest("[data-field-path]"); return b?.querySelector('[class*="question-title"]') ? b : null; };
  const ashbyTitle = (el) => clean(ashbyBox(el)?.querySelector('[class*="question-title"]').textContent);
  const ashbyChoice = (el) => (ashbyBox(el) ? el.closest('[class*="input-radio-group"]:not([class*="group-option"]), [class*="input-checkbox-group"]:not([class*="group-option"]), [class*="input-yesno"]:not(button)') : null);
  // The choices of the question `el` belongs to, and whether one is chosen.
  const matesOf = (el) => {
    const box = ashbyChoice(el);
    const buttons = box ? [...box.querySelectorAll("button[aria-pressed]")] : [];
    if (box) return buttons.length ? buttons : [...box.querySelectorAll("input[type=radio], input[type=checkbox]")];
    return el.name ? sameName(el.name, el) : [el];
  };
  const isOn = (x) => x.checked || (x.tagName === "BUTTON" && x.getAttribute("aria-pressed") === "true");
  const oneOf = (x) => x.type === "radio" || x.tagName === "BUTTON"; // one choice only
  const groupName = (el) => (ashbyChoice(el) ? ashbyBox(el).getAttribute("data-field-path") : el.name || el.id);
  const ashbyMust = (el) => (ashbyChoice(el) || !/^(radio|checkbox)$/.test(el.type)) && !!ashbyBox(el)?.querySelector('[class*="question-title"][class*="_required"]');
  const deepOne = (scope, sel) => scope.querySelector(sel) || deepAll(scope, sel)[0] || null;

  // Keka: the currency of a salary box is a box of its own ("currentSalary.currency" beside "currentSalary.amount").
  const moneyOf = (el) => {
    const m = (el.name || "").match(/^(\w*salary)\.amount$/i);
    const cur = m && (document.getElementsByName(`${m[1]}.currency`)[0]?.value || "");
    const per = m && document.getElementsByName(`${m[1]}.salaryPeriod`)[0];
    return m ? ` ${/^inr$/i.test(cur) ? "₹" : cur} ${/month/i.test(per?.selectedOptions?.[0]?.textContent || per?.value || "") ? "per month" : ""}` : "";
  };
  // Taleo writes ". Required" into the label for screen readers and shows a star picture.
  const SAID_REQUIRED = /\s*\.\s*Required\s*$/;
  const labelOf = (el) => clean(plainLabel(el).replace(SAID_REQUIRED, "") + moneyOf(el)).slice(0, 300);
  // Zoho: "Salary currency" can be a question of its own. With a currency picked, the amount is in full, not in lakhs.
  const currencyPicked = () => {
    const box = [...document.querySelectorAll("[cx-prop-label]")].find((x) => /currency/i.test(x.getAttribute("cx-prop-label")));
    const code = (box?.querySelector('[role="combobox"]')?.textContent || "").match(/\b[A-Z]{3}\b/)?.[0] || "";
    return code === "INR" ? "₹" : code;
  };
  function plainLabel(el) {
    const parts = [];
    // Zoho Recruit writes the question on the component around the box; its <label> isn't tied to the box at all.
    const zoho = el.closest("[cx-prop-label]");
    if (zoho) {
      const money = (zoho.closest(".crc-form-row") || zoho).textContent.match(/[₹$€£]|(?<![A-Z])INR(?![A-Za-z])/)?.[0].replace("INR", "₹") || currencyPicked(); // "Expected Salary ₹" wants rupees, not lakhs
      const code = zoho.matches("crux-phone-component") && el.tagName !== "INPUT";
      return clean(code ? "Phone country code" : `${zoho.getAttribute("cx-prop-label")} ${/salary|ctc/i.test(zoho.getAttribute("cx-prop-label")) ? money : ""}`).slice(0, 300);
    }
    if (!/^(radio|checkbox)$/.test(el.type) && el.tagName !== "BUTTON" && ashbyTitle(el)) return ashbyTitle(el).slice(0, 300);
    if (el.labels) for (const l of el.labels) parts.push(l.textContent);
    const by = el.getAttribute("aria-labelledby");
    if (by) for (const id of by.split(/\s+/)) parts.push(home(el).getElementById?.(id)?.textContent || "");
    if (!parts.join("").trim()) {
      // Workday's questionnaire: the question is the legend of its "formField" box, far above the button.
      const own = el.closest('[data-automation-id^="formField-"]');
      const q = own?.querySelector("legend") || own?.querySelector('label, [data-automation-id="richText"]');
      if (q && !q.contains(el)) parts.push(q.textContent);
    }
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
    if (ashbyChoice(el)) return ashbyTitle(el).slice(0, 300);
    const set = el.closest("fieldset, [role=radiogroup], [role=group]");
    const legend = set?.querySelector("legend, [role=heading]")?.textContent || set?.getAttribute("aria-label");
    if (legend || set) return clean(legend || labelOf(set) || labelOf(el)).slice(0, 300);
    // No fieldset (Lever): the closest box holding the whole group and nothing else; its text minus the options.
    const name = el.name || el.id;
    const mates = name ? sameName(name, el) : [el];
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
  const OTHER_PERSON = /\b(reference|referee|referrer|referred by|manager'?s?|supervisor|emergency|alternate|alternative|secondary|friend|family member|colleague|father|mother|spouse|guardian|parent)\b/i;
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
    if (/countryCode$/i.test(el.name || "")) return "phone_country"; // Keka: no label of its own
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).pop();
    if (AUTOCOMPLETE[ac]) return AUTOCOMPLETE[ac];
    if (el.type === "email") return "email";
    if (el.type === "tel" && !RULED_OUT.phone(labelOf(el))) return "phone";
    const label = labelOf(el) || desc;
    return keyFromLabel(label);
  }
  // Yes / no questions answered once in the Apply profile. Sponsorship before "authorized": "authorized to work
  // without sponsorship?" asks about authorization, "will you require sponsorship?" about sponsorship.
  const YES_NO = [
    ["work_authorized", /(authori[sz]ed|eligible|permitted|right) to work\b.*\bwithout\b.*\bspons[eo]r/i],
    ["needs_sponsorship", /\b(require|need)s?\b.*\bspons[eo]r|\bspons[eo]rship\b/i],
    ["work_authorized", /(legally )?(authori[sz]ed|eligible|permitted|right) to work|work (authori[sz]ation|permit)\b/i],
    ["relocate", /relocat/i],
    ["office_ok", /work(ing)? from (the |our )?office|\bwfo\b|\bhybrid\b|on-?site|in[- ]office|(come|commute|report) to (the |our )?office|\bdays?\b[^?.]{0,60}\boffice\b|\b(from|in|into) (our|the) (\w+ ){0,2}office\b/i],
    ["shifts_ok", /\b(night|rotational|rotating|us|uk) shifts?\b|\bshifts?\b.*\b(ok|okay|comfortable|willing|fine)\b|\b(ok|okay|comfortable|willing|fine)\b.*\bshifts?\b/i],
    ["has_laptop", /\blaptop\b|own (computer|system|pc|device)/i],
    ["bond_ok", /\bbond\b|service agreement|employment agreement of/i],
  ];
  const prof = payload?.profile || null;
  // The same city under its old and new name.
  const CITIES = ["bengaluru|bangalore", "gurugram|gurgaon", "mumbai|bombay", "chennai|madras", "kolkata|calcutta", "pune", "hyderabad", "noida", "delhi", "ahmedabad", "jaipur", "kochi|cochin", "indore", "chandigarh", "coimbatore", "thiruvananthapuram|trivandrum", "mysuru|mysore", "vadodara|baroda", "nagpur", "lucknow", "bhubaneswar", "visakhapatnam|vizag"];
  const cityNames = (c) => (CITIES.find((x) => x.split("|").includes(String(c).toLowerCase().trim())) || String(c).toLowerCase().trim()).split("|");
  const cityIn = (c, text) => c.split("|").flatMap(cityNames).some((n) => n && ` ${text.toLowerCase().replace(/[^a-z]+/g, " ")} `.includes(` ${n} `));
  const PLACES = [["united states", /\bUnited States\b|\bU\.S\.?(A\.?)?|\bUSA?\b/], ["united kingdom", /\bUnited Kingdom\b|\bU\.?K\b/], ["canada", /\bCanada\b/], ["australia", /\bAustralia\b/], ["singapore", /\bSingapore\b/], ["germany", /\bGermany\b/], ["ireland", /\bIreland\b/], ["netherlands", /\bNetherlands\b/], ["united arab emirates", /\bUAE\b|\bUnited Arab Emirates\b|\bDubai\b/], ["european union", /\bEU\b|\bEurope(an Union)?\b/], ["india", /\bIndia\b/]];
  const abroad = (q) => {
    const named = PLACES.filter(([, re]) => re.test(q)).map(([n]) => n);
    if (!named.length) { // "in the country of this job": from the job's place. One we don't know is left to the user.
      const at = clean(payload?.jobLocation || "");
      if (!at || /\bindia\b|\banywhere\b|worldwide|^\W*(remote|work from home|hybrid)\W*$/i.test(at)) return false;
      return ![...CITIES, prof?.city, prof?.state, prof?.country].some((c) => c && cityIn(c, at));
    }
    return named.length > 0 && !named.includes(String(prof?.country || "India").toLowerCase());
  };
  const haveAnswer = (k) => !prof || prof[k] === "yes" || prof[k] === "no"; // scan: count it as known
  const yesNoKey = (q) => {
    if (!/\?|^\s*(are|do|does|is|will|would|can|have|has)\b/i.test(q) && !/\b(yes|no)\b/i.test(q)) return null;
    if (FOLLOW_UP.test(q)) return null;
    // "Do you need a work permit?" is the opposite of "are you authorized?"; "we don't sponsor, do you accept?" asks neither.
    if (/\b(acknowledge|accept|understand)\b/i.test(q)) return null;
    const needsPermit = /\b(require|need)s?\b[^?.]{0,60}\b(visa|work permit|government authori[sz]ation)\b/i.test(q) && !/\bwithout\b/i.test(q);
    if (/\bright to work\b[^?]{0,60}\b(based|depend\w*|conditional)\b.*\b(visa|permit)\b/i.test(q) && !/\bwithout\b/i.test(q)) return null;
    const hours = /\bshifts?\b|\btimings?\b|\bhours\b|\d\s*(am|pm)\b/i.test(q); // "in the office, 9:30pm-5:30am": about the hours, not the office
    const hit = needsPermit ? "needs_sponsorship" : YES_NO.find(([k, re]) => re.test(q) && !(hours && k === "office_ok"))?.[0];
    // The profile knows about night and rotational shifts. "1 PM to 10 PM" is neither.
    if (hit === "shifts_ok" && !/night|rotat|split|weekend|\b(us|uk|eu|emea|est|pst|et)\b|(to|-|–)\s*\d{1,2}([:.]\d\d)?\s*am\b/i.test(q) && /\d\s*(am|pm)\b/i.test(q)) return null;
    if (!hit) return null;
    // The profile's answers are about the user's own country, and about what they'd accept now, not what they did.
    if (/^(needs_sponsorship|work_authorized)$/.test(hit) && abroad(q)) return null;
    if (hit === "work_authorized" && /\bwithout\b.*\bsponsor/i.test(q) && prof?.needs_sponsorship === "yes") return null;
    if (/^(office_ok|shifts_ok|relocate)$/.test(hit) && /^\W*have you\b|\b(before|previously)\b/i.test(q)) return null;
    // "Work from our Bengaluru office?" when the user lives elsewhere and won't move: theirs to answer.
    if (hit === "office_ok" && prof?.relocate !== "yes" && prof?.city && CITIES.some((c) => cityIn(c, q)) && !cityIn(prof.city, q)) return null;
    return haveAnswer(hit) ? hit : null;
  };
  // "Are you based in Pune?": from the profile's city, state and country. Null when the place isn't one we know.
  const basedIn = (q) => {
    const place = (q.match(/^\W*(?:are|do) you (?:currently |presently )?(?:based|located|living|residing|reside|live) (?:in|at) ([^?*✱]{2,40})[?*✱\s]*$/i) || [])[1];
    if (!place || !prof?.city || /\b(or|and|willing|open|able|near)\b/i.test(place)) return null;
    if (cityIn(prof.city, place)) return "yes";
    if (CITIES.some((c) => cityIn(c, place))) return "no";
    return prof.country && clean(place).toLowerCase() === prof.country.toLowerCase() ? "yes" : null;
  };
  const bare = (t) => clean(t).replace(/^[\s\-–•.*]+(?=[a-z])/i, ""); // "- Yes" is "Yes"
  const yesNoOptions = (opts) => opts.some((o) => /^yes\b/i.test(bare(o))) && opts.some((o) => /^no\b/i.test(bare(o)));
  // "How many years of React experience?": the skill named in the question, from the Apply profile's list.
  const normSkill = (s) => ` ${(s || "").toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim()} `;
  const skillYearsFor = (q) => {
    // "Angular and TypeScript": every one of them must be in the profile, and the least counts.
    const tail = q.replace(/\([^)]*\)/g, " ").split("?")[0];
    const parts = tail.split(/,|&|\band\b/i).map((x) => x.trim()).filter(Boolean);
    const years = parts.map(oneSkillYears);
    return years.some((y) => y === null) ? null : String(Math.min(...years.map(Number)));
  };
  const oneSkillYears = (q) => {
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
  const radioLabel = (r) => clean(r.tagName === "BUTTON" ? r.textContent : r.labels?.[0]?.textContent || r.closest("label")?.textContent || r.value);

  // Custom dropdowns: a button that opens a list (Workday "Select One"), or a search box with suggestions.
  const EMPTY_TEXT = /^(select( one| an option| one or more)?|choose( one| an option)?|please select|--+|-none-|none selected|search|month|year|)$/i;
  // Workday's search boxes: they search only when Enter is pressed, and show what was chosen as a "pill" beside them.
  const PROMPT = 'input[data-automation-id="searchBox"], [data-automation-id="multiSelectContainer"] input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])';
  const isWorkday = /\.myworkday(jobs|site)\.com$/.test(location.hostname) || !!document.querySelector('[data-automation-id="applyFlowPage"]');
  // Boxes put there to catch bots: a person never sees them, and a filled one marks the user as a bot.
  const TRAP = /beecatcher|honey ?pot|_gotcha|\brobots? only\b|\bif you('re| are) (a )?(human|(ro)?bot)\b|^\W*leave this (field |box )?(blank|empty)/i;
  const isTrap = (el) => TRAP.test(describe(el)) || el.offsetWidth === 1 || el.offsetHeight === 1;
  const comboInputs = deepAll(root, `input[role="combobox"], ${PROMPT}, input[aria-autocomplete="list"]`).filter(
    (el) => visible(el) && !el.disabled && !el.readOnly && !inSearch(el),
  );
  const comboSet = new Set(comboInputs);
  // (repeat-section fields are taken out of comboInputs / listButtons below, once the sections are known)
  const listButtons = deepAll(root, 'button[aria-haspopup="listbox"], [role="button"][aria-haspopup="listbox"], [role="combobox"]:not(input)').filter(
    (el) => visible(el) && !el.disabled && !inSearch(el) && el.getAttribute("aria-disabled") !== "true" && !el.querySelector("input") && !el.closest(".select2-container"), // select2 only draws a real <select>, which is filled itself
  );
  // Experience asked in two boxes, years and months (Keka): the months go in with the years.
  const monthsOf = (el) => (/\.years$/.test(el.name || "") ? document.getElementsByName(el.name.replace(/\.years$/, ".months"))[0] : null) || null;
  const isCustom = (el) => comboSet.has(el) || listButtons.includes(el);
  const pills = (el) => el.closest('[data-automation-id="multiselectInputContainer"], [data-uxi-widget-type="multiselect"], [data-automation-id="multiSelectContainer"]')?.querySelectorAll('[data-automation-id="selectedItem"], [data-automation-id="selectedItemList"] li');
  const selectBox = (el) => el.closest('[class*="select__control"], [class*="-control"]');
  const customValue = (el) => {
    if (comboSet.has(el)) {
      const chosen = pills(el);
      // react-select (Greenhouse) shows the choice beside its search box, which stays empty
      const shown = selectBox(el)?.querySelectorAll('[class*="single-value" i], [class*="singleValue"], [class*="multi-value__label" i], [class*="multiValueLabel"]');
      return chosen?.length || shown?.length ? [...(chosen?.length ? chosen : shown)].map((c) => clean(c.textContent)).join(", ") : clean(el.value);
    }
    const t = clean(el.textContent);
    return EMPTY_TEXT.test(t) ? "" : t;
  };

  // ---- Work history / education sections that repeat a block per job ("Add" / "Add another", as on Workday).
  // Their fields are filled from the resume's jobs (fillHistory), never as the user's own current details.
  const HIST_ID = /^((workExperience|education)-\d+)--/i;
  const ADD_BTN = /^\s*(\+\s*)?add( another| more| new)?\s*(work experience|experience|employment|education|job|degree)?( details)?\s*$/i;
  const addButtonIn = (box) => [...box.querySelectorAll('button, [role="button"], a.kh-link')].find((b) => visible(b) && (ADD_BTN.test(clean(b.textContent)) || /^add\b/i.test(b.getAttribute("aria-label") || "")));
  const HEADS = {
    work: /^((work experience|employment|experience) details|work experience|employment( history)?|experience|work history|professional experience)\s*[*✱]?$/i,
    edu: /^(education|education(al)? (details|qualifications?)|academics?)\s*[*✱]?$/i,
  };
  const HEADING = 'h2, h3, h4, h5, legend, [role="heading"], [data-automation-id*="sectionHeader" i]';
  // Zoho puts "Clear" and "Collapse" inside the heading itself: they aren't part of its name.
  const headText = (h) => clean([...h.querySelectorAll("button, a")].reduce((s, b) => s.replace(b.textContent, " "), h.textContent));
  // Keka's tables of past jobs and education: one row each, filled as below.
  const kekaTable = (kind) => (document.getElementById("jobApplicationForm") && document.getElementById(kind === "work" ? "experienceDetails" : "educationDetails")) || null;
  const sectionFor = (kind) => {
    if (kekaTable(kind)) return kekaTable(kind).parentElement;
    for (const h of root.querySelectorAll(HEADING)) {
      if (!HEADS[kind].test(headText(h))) continue;
      let box = h.parentElement;
      for (let i = 0; box && i < 4; i++, box = box.parentElement) {
        // never a box that also holds another section, or the user's own contact fields
        const otherHead = [...box.querySelectorAll(HEADING)].some((x) => x !== h && !h.contains(x) && (HEADS.work.test(headText(x)) || HEADS.edu.test(headText(x))));
        const contact = [...box.querySelectorAll("input")].some((x) => x.type === "email" || /e-?mail|first[\s_-]?name|given[\s_-]?name/i.test(`${x.id} ${x.name} ${x.getAttribute("autocomplete") || ""}`));
        if (otherHead || contact) break;
        if (addButtonIn(box)) return box;
      }
    }
    return null;
  };
  const histSections = { work: sectionFor("work"), edu: sectionFor("edu") };
  const inHistory = (el) => HIST_ID.test(el.id || "") || Object.values(histSections).some((s) => s && s.contains(el));

  // Workday's dates are a Month, a Day and a Year box: one question, filled together (see dateFields).
  const isDatePart = (el) => /dateSection(Month|Day|Year)/i.test(`${el.getAttribute("data-automation-id") || ""} ${el.id || ""}`);
  const all = deepAll(root, "input, select, textarea");
  const fields = all.filter((el) => {
    if (el.disabled || el.readOnly || comboSet.has(el) || inSearch(el) || inHistory(el) || el.closest('[role="option"]') || isDatePart(el)) return false;
    if (/\.months$/.test(el.name || "") && document.getElementsByName(el.name.replace(/\.months$/, ".years")).length) return false;
    if (el.tagName !== "SELECT" && !/^(radio|checkbox)$/.test(el.type) && isTrap(el)) return false;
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
  // Ashby's "Autofill from resume" at the top reads a file and writes its guesses over the form. It is not the resume box.
  const onlyReads = (f) => !!f.closest('[class*="autofill-pane"], [class*="autofill-input"]');
  const resumeInput =
    files.find((f) => f.closest('[cx-prop-label="Resume"]') && takesPdf(f)) || // Zoho: the box at the top only reads details out of a file
    files.find((f) => /resume|\bcv\b|curriculum|bio ?data/i.test(fileDesc(f)) && !isCoverInput(f) && takesPdf(f) && !onlyReads(f)) ||
    files.find((f) => !onlyReads(f) && !isCoverInput(f) && !OTHER_DOC.test(fileDesc(f)) && takesPdf(f)) || null;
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
      const name = groupName(el);
      if (!name) continue;
      if (ashbyChoice(el)) groups.set(name, matesOf(el));
      else groups.set(name, [...(groups.get(name) || []), el]);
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
    if (el.tagName !== "TEXTAREA" && basedIn(label) && (el.tagName !== "SELECT" || yesNoOptions(optionText(el)))) {
      known.push({ el, key: "based_in", value: basedIn(label) === "yes" ? "Yes" : "No" });
      continue;
    }
    // A yes/no question first: "authorized to work in the country ...?" is not asking for a country.
    const yn = el.tagName === "SELECT" ? (yesNoOptions(optionText(el)) ? yesNoKey(label) : null) : el.type === "text" && label.length <= 160 && ASKS_YES_NO.test(label) ? yesNoKey(label) : null;
    if (yn) {
      known.push({ el, key: yn });
      continue;
    }
    let key = el.tagName === "SELECT" && yesNoOptions(optionText(el)) ? null : keyFor(el, desc);
    // Lever asks "Expected CTC" or "Notice period" in a big box too; a long question there is one to write about.
    if (el.tagName === "TEXTAREA" && !(label.length <= 60 && /^(expected_ctc_lpa|current_ctc_lpa|current_fixed_lpa|notice_period_days|experience_years|relevant_experience_years|both_ctc|degree|address_line|current_company|current_title|linkedin|github|portfolio)$/.test(key))) key = null;
    if (key) known.push({ el, key });
    else if (el.type === "date" || el.type === "month") continue;
    else if (el.tagName !== "TEXTAREA" && SKILL_YEARS.test(label) && (!prof || skillYearsFor(label))) known.push({ el, key: "skill_years", value: prof ? skillYearsFor(label) : "" });
    else if (label) others.push({ el, question: label });
  }
  for (const [name, els] of groups) {
    const q = groupQuestion(els[0]);
    if (!q) continue;
    if (SENSITIVE.test(q) || /pronoun|gender|ethnic|veteran|disabilit|consent/i.test(name)) { // Lever's "He/him" boxes: only the name says it
      sensitive++;
      continue;
    }
    const home = oneOf(els[0]) && yesNoOptions(els.map(radioLabel)) ? basedIn(q) : null;
    if (home) {
      known.push({ el: els[0], key: "based_in", group: els, label: q, value: home === "yes" ? "Yes" : "No" });
      continue;
    }
    const yn = oneOf(els[0]) ? yesNoKey(q) : null;
    // "Notice period: 15 days or less / 30 days / 60 days": the option our number falls in.
    const amount = oneOf(els[0]) && !yesNoOptions(els.map(radioLabel)) ? (SKILL_YEARS.test(q) ? (!prof || skillYearsFor(q) ? "skill_years" : null) : keyFromLabel(q)) : null;
    if (yn && yesNoOptions(els.map(radioLabel))) known.push({ el: els[0], key: yn, group: els, label: q });
    else if (/^(notice_period_days|experience_years|relevant_experience_years|skill_years|current_ctc_lpa|expected_ctc_lpa|city)$/.test(amount || "")) known.push({ el: els[0], key: amount, group: els, label: q, value: amount === "skill_years" && prof ? skillYearsFor(q) : "" });
    else others.push({ el: els[0], question: q, group: els, name });
  }
  // The skills of the resume that goes in, else those with years in the Apply profile.
  const skillNames = () => (payload?.history?.skills?.length ? payload.history.skills : (prof?.skill_years || []).map((x) => x.skill)).slice(0, 15);
  const dateFields = new Map();
  for (const el of all) {
    if (!isDatePart(el) || inHistory(el) || !visible(el)) continue;
    const box = el.closest('[data-automation-id="dateInputWrapper"], [data-automation-id^="formField-"]') || el;
    dateFields.set(box, [...(dateFields.get(box) || []), el]);
  }
  // Skills one at a time: Zoho's box takes a suggestion, Keka's takes any word and has a tick to add it.
  const zohoSkills = root.querySelector("skills-tag input.skillset-input");
  const kekaSkills = document.getElementById("skillCheck") && root.querySelector("#skills-container input#skills");
  const skillBox = [zohoSkills, kekaSkills].find((el) => el && visible(el));
  if (skillBox) {
    const i = others.findIndex((o) => o.el === skillBox);
    if ((!payload || skillNames().length) && i >= 0) {
      others.splice(i, 1);
      known.push({ el: skillBox, key: "skills", label: "Skills" });
    }
  }
  const addSkill = async (el, skill) => {
    const set = (t) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, t);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent("keyup", { key: t.slice(-1), bubbles: true }));
    };
    el.focus({ preventScroll: true });
    set(skill);
    if (el === kekaSkills) {
      document.getElementById("skillCheck").click();
      await sleep(30);
      if (!el.value) return true;
      set("");
      return false;
    }
    const tags = () => root.querySelectorAll(".skl-selected-skill-li").length;
    const had = tags();
    for (let end = Date.now() + 3500, listed = false; Date.now() < end; ) {
      await sleep(120);
      const rows = [...document.querySelectorAll(".skl-suggested-skill li")].filter(visible);
      const hit = rows.find((x) => clean(x.textContent).toLowerCase() === skill.toLowerCase());
      if (rows.length && !listed) { // answered: what isn't there a moment later isn't in their list
        listed = true;
        end = Math.min(end, Date.now() + 1200);
      }
      if (!hit) continue;
      hit.click();
      for (let i = 0; i < 8 && tags() === had; i++) await sleep(60);
      break;
    }
    if (el.value) set("");
    return tags() > had;
  };
  for (const parts of dateFields.values()) {
    const label = labelOf(parts[0]);
    const key = JOIN_DATE.test(label) ? "join_date" : GRAD_DATE.test(label) ? "graduation_date" : null; // any other date: the user's
    if (key) known.push({ el: parts[0], key, parts, label });
  }
  for (const el of [...listButtons, ...comboInputs]) {
    if (inHistory(el)) continue;
    const label = clean(labelOf(el) || el.getAttribute("aria-label") || "").replace(/\b(select one|required)\b/gi, "").trim();
    if (!label) continue;
    if (SENSITIVE.test(label)) {
      sensitive++;
      continue;
    }
    if (el.matches(PROMPT) && /^\W*(type to add )?((your|key|relevant|technical) )?skills\W*$/i.test(label)) {
      if (!payload || skillNames().length) known.push({ el, key: "skills", custom: true, label });
      continue;
    }
    const yn = ASKS_YES_NO.test(label) ? yesNoKey(label) : null;
    const key = yn ? null : keyFromLabel(label);
    if (basedIn(label)) known.push({ el, key: "based_in", custom: true, label, value: basedIn(label) === "yes" ? "Yes" : "No" });
    else if (!key && !yn && SKILL_YEARS.test(label) && (!prof || skillYearsFor(label))) known.push({ el, key: "skill_years", custom: true, label, value: prof ? skillYearsFor(label) : "" });
    else if (yn || (!key && yesNoKey(label))) known.push({ el, key: yn || yesNoKey(label), custom: true, label });
    else if (key) known.push({ el, key, custom: true, label });
    else others.push({ el, question: label, custom: true });
  }
  const historyCount = (histSections.work ? 1 : 0) + (histSections.edu ? 1 : 0);
  const hasForm = !noForm && (known.length + historyCount >= 2 || ((!!resumeInput || !!dropZone) && known.length + historyCount >= 1) || (dialogs.length > 0 && (known.length + others.length > 0 || !!resumeInput)));

  if (noForm && (mode === "fill" || mode === "review")) return { found: false, filled: [], questions: [], missing: [], rows: [], empty: [], optional: [], url: location.href };
  if (mode === "scan") {
    return { login: fields.length < 12 && [...document.querySelectorAll('input[type="password"]')].some(visible), found: hasForm, fields: known.length + historyCount, questions: others.length, resumeUpload: !!resumeInput || !!dropZone, coverUpload: !!coverInput || !!coverBox, url: location.href };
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
  // The option whose range holds a number: "3-5 years", "15 days or less", "1 month", "10+ years", "12 - 15 LPA".
  const pickNumber = (opts, low, key, value) => {
    const days = key === "notice_period_days";
    const pay = /_lpa$/.test(key);
    const n = pay && value >= 1000 ? value / 100000 : value; // rupees and lakhs compared as lakhs
    const rows = opts.map((o) => {
      const t = low(o).replace(/(\d),(?=\d)/g, "$1");
      if (days && /immediate|serving|already|available now/.test(t) && !/\d/.test(t)) return { o, a: 0, b: 0 };
      const unit = (x) => (days && /month/.test(t) ? x * 30 : days && /week/.test(t) ? x * 7 : pay && x >= 1000 ? x / 100000 : x);
      const [a, b] = nums(t).map(unit);
      if (a === undefined) return null;
      if (b !== undefined && b >= a) return { o, a, b };
      if (/\+|more|above|over|greater|after|later|>|≥/.test(t)) return { o, a, up: true };
      if (/less|under|below|within|upto|up to|before|earlier|<|≤/.test(t)) return { o, b: a, down: true };
      return { o, a, b: a };
    }).filter(Boolean);
    if (pay && opts.some((o) => /[$€£]|\b(usd|eur|gbp)\b/.test(low(o)))) return null;
    const between = rows.filter((r) => !r.up && !r.down);
    return (
      between.find((r) => r.a === n && r.b === n) ||
      // a border number: 30 days' notice belongs to "15-30 days", 4 years to "4-6 years"
      between.find((r) => (days ? n > r.a && n <= r.b : n >= r.a && n < r.b)) ||
      between.find((r) => n >= r.a && n <= r.b) ||
      between.find((r) => /experience_years$/.test(key) && r.a === r.b && n >= r.a && n < r.a + 1) ||
      rows.filter((r) => r.down && n <= r.b).sort((x, y) => x.b - y.b)[0] ||
      rows.filter((r) => r.up && n >= r.a).sort((x, y) => y.a - x.a)[0] ||
      null
    )?.o || null;
  };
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
    const low = (o) => bare(textOf(o)).toLowerCase();
    let hit = opts.find((o) => low(o) === want);
    if (!hit && /^(yes|no)$/.test(want)) {
      // "Yes, ..." once is the yes; two different ones ("Yes, but I need sponsorship") are the user's to choose
      const starts = opts.filter((o) => startsWord(low(o), want));
      return starts.length === 1 ? starts[0] : null;
    }
    if (!hit && /^(experience_years|relevant_experience_years|notice_period_days|expected_ctc_lpa|current_ctc_lpa|current_fixed_lpa|graduation_year)$/.test(key) && !isNaN(Number(v))) {
      hit = pickNumber(opts, low, key, Number(v)) || (/experience_years$/.test(key) ? pickNumber(opts, low, key, Math.floor(Number(v))) : null);
      if (hit || key !== "graduation_year") return hit;
    }
    if (!hit) hit = opts.find((o) => startsWord(low(o), want));
    if (!hit && key === "degree") { // "B.Tech" is "BTech"
      const flat = (t) => t.toLowerCase().replace(/[^a-z]/g, "");
      hit = opts.find((o) => flat(low(o)) === flat(want));
      // "Highest level of education": the level of that degree, when only one choice says it
      const LEVELS = [[/^(b\.?\s?(tech|e|sc|com|a|arch|ba|ca|pharm)|bachelor)\b/i, /\bbachelor|\bundergraduate degree/], [/^(m\.?\s?(tech|e|sc|com|a|ba|ca|pharm)|master|pgdm)\b/i, /\bmaster/], [/^(ph\.?\s?d|doctor)/i, /\bdoctor|\bph\.?d/], [/^(diploma|polytechnic)\b/i, /\bdiploma\b(?!.*(high|secondary))(?<!(high school|secondary) diploma)/]];
      const level = LEVELS.find(([re]) => re.test(want))?.[1];
      const same = !hit && level ? opts.filter((o) => level.test(low(o))) : [];
      if (same.length === 1) hit = same[0];
    }
    if (!hit && key === "city") {
      const names = cityNames(want);
      hit = opts.find((o) => names.some((n) => startsWord(low(o), n)));
      const land = String(payload?.profile?.country || "").toLowerCase();
      if (!hit && land && opts.length > 60) hit = opts.find((o) => low(o) === land); // "Location": a list of countries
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
    const mine = id && (home(el).getElementById?.(id) || document.getElementById(id));
    // No list named: any open one, but not another field's (Greenhouse's phone country list is always on the page).
    const others = mine ? [] : [...home(el).querySelectorAll("[aria-controls], [aria-owns]")].filter((x) => x !== el).map((x) => home(el).getElementById?.(x.getAttribute("aria-controls") || x.getAttribute("aria-owns"))).filter(Boolean);
    const ROW = '[role="option"], [data-automation-id="promptOption"], [data-automation-id="menuItem"]';
    // The innermost row only: on Workday the row around "promptOption" ignores clicks. Chosen pills aren't choices.
    return [...(mine || home(el)).querySelectorAll(ROW), ...(!mine && home(el) !== document ? document.querySelectorAll(ROW) : [])].filter(
      (o) => visible(o) && o.getAttribute("aria-disabled") !== "true" && !o.querySelector(ROW) && !o.closest('[data-automation-id="selectedItemList"]') && !/^no (items|results|matches)\b/i.test(clean(o.textContent)) && !others.some((l) => l.getAttribute("role") === "listbox" && l.contains(o)),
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
  // Workday draws only the rows in view of a long list (countries): read it all by scrolling, choose, go back to it.
  // Choosing from the first rows would take "British Indian Ocean Territory" for India.
  const pickFromLong = async (el, key, v) => {
    await sleep(150); // the first rows come a moment before the rest
    const rows = () => optionsFor(el);
    let box = rows()[0]?.parentElement;
    while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 4) box = box.parentElement;
    if (!box || box === document.body) return pickFrom(rows(), choiceText, key, v);
    const scrollThrough = async (see) => {
      box.scrollTop = 0;
      for (let i = 0, last = -1; i < 80 && box.scrollTop !== last; i++) {
        await sleep(40);
        const done = see();
        if (done) return done;
        last = box.scrollTop;
        box.scrollTop = last + Math.max(40, box.clientHeight * 0.8);
      }
      return see();
    };
    const texts = new Set();
    await scrollThrough(() => void rows().forEach((o) => texts.add(choiceText(o))));
    const want = pickFrom([...texts], (t) => t, key, v);
    return want === null ? null : scrollThrough(() => rows().find((o) => choiceText(o) === want));
  };
  // Workday's search box: type, press Enter, take the row that is the answer. Never "the first one".
  const choosePrompt = async (el, v, more = false) => {
    if (!more && customValue(el)) return false;
    const put = (t) => { // no blur in between: leaving the box closes its list
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, t);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const same = (t) => clean(t).toLowerCase().replace(/^the /, "");
    const want = same(String(v));
    const had = pills(el)?.length || 0;
    const gotIt = () => (pills(el)?.length || 0) > had;
    el.focus({ preventScroll: true });
    el.click();
    put(String(v));
    for (const t of ["keydown", "keyup"]) el.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    let hit = null;
    for (const end = Date.now() + 3000; Date.now() < end && !gotIt(); ) {
      await sleep(100);
      const opts = optionsFor(el);
      hit = opts.find((o) => same(choiceText(o)) === want) || null;
      if (hit) break;
      // "Pune University" is "Savitribai Phule Pune University" when no other row has it. Skills must be exact.
      const has = more ? [] : opts.filter((o) => ` ${same(choiceText(o)).replace(/[^a-z0-9+#.]+/g, " ")} `.includes(` ${want.replace(/[^a-z0-9+#.]+/g, " ")} `));
      if (has.length === 1) {
        hit = has[0];
        break;
      }
      if (opts.length && Date.now() > end - 1800) break; // the answer to the search is there and we aren't in it
    }
    if (hit && !gotIt()) press(hit);
    for (let i = 0; i < 12 && !gotIt(); i++) await sleep(80);
    if (!gotIt()) put("");
    escape(el);
    await sleep(80);
    return gotIt();
  };
  // A Workday date: every part typed into its own box, left only at the end (left halfway, it empties the others).
  const putDateParts = async (parts, y, m, d) => {
    const partOf = (el) => (`${el.getAttribute("data-automation-id") || ""} ${el.id || ""}`.match(/dateSection(Month|Day|Year)/i) || [])[1]?.toLowerCase();
    const val = { year: y, month: m, day: d };
    const two = (el) => (partOf(el) === "year" ? String(val.year) : String(val[partOf(el)]).padStart(2, "0"));
    if (!parts.length || parts.some((el) => !val[partOf(el)] || !isEmpty(el))) return false; // half a date is refused: the user's
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const wrong = () => parts.filter((el) => Number(el.value) !== Number(two(el)));
    for (let round = 0; round < 2 && wrong().length; round++) {
      let last = null;
      for (const el of wrong()) {
        el.focus({ preventScroll: true });
        set.call(el, "");
        for (const c of two(el)) {
          el.dispatchEvent(new KeyboardEvent("keydown", { key: c, bubbles: true, cancelable: true }));
          if (el.value.length < two(el).length && !(Number(el.value) === Number(two(el)) && el.value)) set.call(el, el.value + c);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new KeyboardEvent("keyup", { key: c, bubbles: true }));
        }
        last = el;
      }
      last?.blur();
      await sleep(60);
    }
    if (wrong().length) return false;
    parts.forEach((el) => mark(el));
    return true;
  };
  const chooseCustom = async (el, key, v) => {
    if (customValue(el)) return false;
    if (el.matches(PROMPT)) return choosePrompt(el, v);
    let opts;
    if (comboSet.has(el)) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
      const box = selectBox(el);
      if (box) { // react-select opens on a press; typing alone leaves it shut
        box.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window, button: 0 }));
        opts = await waitOptions(el, 600);
      }
      if (!opts || !pickFrom(opts, choiceText, key, v)) {
        setValue(el, String(v));
        el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        opts = await waitOptions(el, box ? 1200 : 2500);
      }
    } else {
      el.click();
      opts = await waitOptions(el, isWorkday ? 2500 : 700);
      if (!opts.length) {
        press(el);
        opts = await waitOptions(el, 1500);
      }
    }
    const hit = isWorkday && opts.length && !comboSet.has(el) ? await pickFromLong(el, key, v) : pickFrom(opts, choiceText, key, v);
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
    const target = ashbyChoice(el) || (/^(radio|checkbox)$/.test(el.type) ? el.closest("fieldset, [role=radiogroup], label") || el : el);
    target.style.outline = `2px solid ${COLORS[how] || COLORS.profile}`;
    target.style.outlineOffset = "1px";
    target.setAttribute("data-applyalter", how);
  };
  const putAnswer = (el, group, answer, how, over = false) => { // over: the user changed it in the panel
    const v = String(answer);
    if (group) {
      if (!group.length || (group.some(isOn) && !over)) return false;
      if (group[0].type === "checkbox" && group.length === 1) {
        if (!/^(yes|true|checked|1)$/i.test(v)) return false;
        group[0].click();
        mark(group[0], how);
        return true;
      }
      const want = v.toLowerCase();
      const text = (r) => bare(radioLabel(r)).toLowerCase();
      const starts = group.filter((r) => startsWord(text(r), want));
      const hit = group.find((r) => text(r) === want) || (starts.length === 1 || !/^(yes|no)$/.test(want) ? starts[0] : null);
      if (!hit) return false;
      hit.click();
      mark(hit, how);
      return true;
    }
    if (!isEmpty(el) && !over) return false;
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
    if (zone?.hasAttribute("data-applyalter") && f?.b64) return zone.getAttribute("data-applyalter-file") === fileMark(f); // dropped before: this one, or an older one
    if (!zone || !f || !f.b64) return false;
    try {
      const dt = new DataTransfer();
      dt.items.add(pdfFile(f));
      for (const type of ["dragenter", "dragover", "drop"]) zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      zone.setAttribute("data-applyalter-file", fileMark(f));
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
      input.setAttribute("data-applyalter-file", fileMark(f));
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
  const sig = (el) => `${el.id || ""} ${el.getAttribute("data-automation-id") || ""} ${el.name || ""} ${labelOf(el) || el.getAttribute("aria-label") || ""}`.toLowerCase();
  // Keka's end date is switched off until the start date is in.
  const KEKA_DATE = /^(experienceDateOfJoining|educationDateOfJoining|dateOfRelieving|dateOfCompletion)_\d+$/;
  const blockFields = (box) => [...box.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea, button[aria-haspopup="listbox"], [role="combobox"]:not(input)')].filter((el) => !el.disabled || KEKA_DATE.test(el.id));
  const TABLE_ROW = ".tabular-main-div, #experienceDetails > div, #educationDetails > div"; // Zoho, Keka
  const blocksIn = (sec) => {
    const rows = [...sec.querySelectorAll(TABLE_ROW)];
    if (rows.length) return rows.map(blockFields);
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
  // A question as a person reads it: some sites write it twice (one for screen readers) or mix a list's messages in.
  const tidy = (label, max = 120) => {
    let l = clean(label).replace(/\s*[*✱]\s*₹?\s*$/, "").replace(/\s*[*✱]\s*/g, " ").replace(/\bno (location|results?|options?|matches) found\b.*$/i, "").replace(/\b(select one|required)\b/gi, "").trim();
    const half = l.slice(0, Math.floor(l.length / 2)).trim();
    if (half.length > 2 && l === `${half} ${half}`) l = half;
    return l.length > max ? `${l.slice(0, max - 1).trim()}…` : l;
  };
  // Required boxes with nothing in them.
  const emptyRequired = () => {
    const out = [];
    const seenGroups = new Set();
    const zohoStar = (el) => !!el.closest("[cx-prop-label]") && !!el.closest(".crc-form-row, .crc-form-tabularrow")?.querySelector(".crc-form-mandatory");
    const starred = (el) => zohoStar(el) || ashbyMust(el) || SAID_REQUIRED.test(plainLabel(el)) || /[*✱]\s*$/.test(labelOf(el)) || / required\b/i.test(el.getAttribute("aria-label") || "");
    for (const el of deepAll(root, "input:not([type=hidden]), select, textarea")) {
      if (el.disabled || el.readOnly || el.getAttribute("aria-hidden") === "true" || el.closest('[role="option"]') || (el.tagName === "INPUT" && !comboSet.has(el) && !/^(radio|checkbox|file)$/.test(el.type) && isTrap(el))) continue; // react-select's own hidden copy
      const required = el.required || el.getAttribute("aria-required") === "true" || starred(el);
      if (!required || (el === skillBox && root.querySelector(".skl-selected-skill-li, #skills-container [id^='skill-']"))) continue;
      if (el.type === "radio" || el.type === "checkbox") {
        const name = groupName(el);
        if (!name || seenGroups.has(name)) continue;
        seenGroups.add(name);
        const group = matesOf(el);
        if (group.length && !group.some(isOn)) out.push({ ref: refOf(group[0]), label: groupQuestion(el) });
        continue;
      }
      if (el.type === "file") {
        // many sites empty the box once they have the file: ours is marked
        if (!el.files?.length && !el.closest("[data-applyalter]")) out.push({ ref: refOf(el), label: labelOf(el) || "A file upload" });
        continue;
      }
      if (comboSet.has(el) ? !customValue(el) : visible(el) && isEmpty(el)) out.push({ ref: refOf(el), label: labelOf(el) || el.name || "A required field" });
    }
    for (const el of listButtons) {
      if ([...(el.closest("[cx-prop-label]")?.querySelectorAll("input") || [])].some((x) => !isEmpty(x))) continue; // Zoho: a list beside a filled box
      if ((el.getAttribute("aria-required") === "true" || starred(el)) && !customValue(el)) out.push({ ref: refOf(el), label: labelOf(el) || "A choice" });
    }
    // Keka wants the month a course (or job) began; a resume often has only the year, so it is the user's to pick.
    for (const [kind, name] of [["work", "Work experience"], ["edu", "Education"]]) {
      if (!/true/i.test(kekaTable(kind)?.dataset.content || "")) continue;
      [...kekaTable(kind).children].forEach((row, i) => {
        const at = row.querySelector('[id*="DateOfJoining_"]');
        if (at && !at.value && [...row.querySelectorAll('input[type="text"]')].some((x) => x.value)) out.push({ ref: refOf(at), label: `${name} ${i + 1}: start date` });
      });
    }
    const label = (l) => (/^\W*captcha\W*$/i.test(l) ? "The code in the picture (captcha)" : tidy(l));
    return out.map((x) => ({ ...x, label: label(x.label) })).filter((x, i, a) => a.findIndex((y) => y.label === x.label) === i);
  };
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

  // The words around one box, without what is typed in it: the form's own hint or complaint ("Message is too long").
  const wordsNear = (el) => {
    let box = el.parentElement;
    for (let i = 0; i < 2 && box?.parentElement && box.parentElement.querySelectorAll("input:not([type=hidden]),select,textarea").length === 1; i++) box = box.parentElement;
    return clean([...(box?.childNodes || [])].map((n) => (n === el ? "" : n.contains?.(el) ? [...n.childNodes].filter((x) => x !== el).map((x) => x.textContent).join(" ") : n.textContent)).join(" "));
  };
  const TOO_LONG = /\btoo long\b|\bexceed(s|ed|ing)?\b|\blonger than\b|\b(at most|no more than|less than|fewer than|maximum( of)?|max\.?|up to)\s*[\d,]+\s*(char|word|letter)/i;
  if (mode === "answer") {
    const filled = [];
    // Many forms only say an answer is too long after it is in. Then its last sentences go, one by one, until it fits.
    const makeItFit = async (el, before) => {
      const over = () => { const now = wordsNear(el); return now !== before && TOO_LONG.test(now.replace(before, " ")); };
      const settle = async () => { el.blur(); await sleep(150); };
      await settle();
      const parts = el.value.match(/[^.!?]+[.!?]*\s*/g) || [];
      while (parts.length > 1 && over()) {
        parts.pop();
        setValue(el, parts.join("").trim());
        await settle();
      }
    };
    for (const a of payload.answers || []) {
      const el = deepOne(root, `[data-applyalter-ref="${CSS.escape(a.ref)}"]`) || deepOne(document, `[data-applyalter-ref="${CSS.escape(a.ref)}"]`);
      if (!el) continue;
      const how = { ai: "ai", user: "page" }[a.source] || "memory";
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
      const group = /^(radio|checkbox)$/.test(el.type) || ashbyChoice(el) ? matesOf(el) : null;
      const before = group ? "" : wordsNear(el);
      if (!putAnswer(el, group, a.answer, how, a.source === "user")) continue;
      filled.push(a.ref);
      if (a.source === "user") el.removeAttribute("data-applyalter-put"); // theirs now: "Fill again" leaves it
      if (how !== "memory" && !group && el.tagName !== "SELECT") await makeItFit(el, before);
    }
    return { filled, url: location.href };
  }

  // ---- fill
  const p = payload.profile || {};
  // A separate country-code field means the phone field wants the number without "+91".
  const hasPhoneCode = known.some((k) => k.key === "phone_country");
  const valueFor = (key, label = "") => {
    if (key === "full_name") return [p.first_name, p.last_name].filter(Boolean).join(" ");
    if (key === "city_state") return p.city;
    if (key === "both_ctc") return p.current_ctc_lpa && p.expected_ctc_lpa ? `Current: ${p.current_ctc_lpa} LPA, expected: ${p.expected_ctc_lpa} LPA` : "";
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
    if (key === "relocate" && p.relocate === "no" && label && p.city && cityIn(p.city, label)) return "Yes"; // "in Pune, or willing to move?" and lives there
    if (YES_NO.some(([k]) => k === key)) return p[key] === "yes" ? "Yes" : p[key] === "no" ? "No" : "";
    const v = p[key];
    return v === undefined || v === null ? "" : String(v);
  };
  // The profile keeps CTC in lakhs per year. A box that asks for rupees ("in INR", "per annum") or a monthly figure
  // gets it in that unit, so "6" never goes into a rupee field.
  const fitValue = (el, key, v) => {
    if (!v) return v;
    const label = `${labelOf(el)} ${el.placeholder || ""}`.toLowerCase();
    if (key === "city_state" && el.tagName !== "SELECT") return [p.city, p.state, /country/.test(label) ? p.country : ""].filter(Boolean).join(", ");
    if (key === "address_line" && el.tagName === "TEXTAREA") return [v, p.city, p.state, p.postal_code].filter(Boolean).join(", ");
    if (key === "both_ctc" && (el.type === "number" || el.tagName === "SELECT")) return "";
    // Boards whose text boxes take words: "16" alone means nothing to a company abroad.
    const words = el.tagName === "TEXTAREA" || (el.type === "text" && !/numeric|decimal/.test(el.inputMode || "") && !el.pattern && !/numeric/i.test(el.getAttribute("data-automation-id") || "") && /(greenhouse\.io|lever\.co|ashbyhq\.com|\.myworkday(jobs|site)\.com|\.keka\.com|\.zohorecruit\.\w+)$/.test(location.hostname) && !el.closest("crux-number-component") && !/number|numeric|digit/.test(label));
    if (words && !isNaN(Number(v)) && !/inr|₹|lpa|lakh|days/.test(label) && (/_lpa$/.test(key) ? !/#,##/.test(label) && (/annual|yearly/.test(label) || !/month/.test(label)) : !/month/.test(label))) { // no unit asked: say which one it is
      if (/_lpa$/.test(key)) return `${v} LPA`;
      if (key === "notice_period_days") return `${v} days`;
    }
    if (/_lpa$/.test(key) && !isNaN(Number(v))) {
      const lakhs = Number(v);
      const monthly = /per month|monthly|\/\s*month|p\.?m\b/.test(label) && !/annual|yearly|per annum/.test(label);
      const rupees = /\binr\b|rupee|₹|\brs\.?\b|in numbers|absolute|amount|#,##/.test(label) && !/lakh|lac|\blpa\b/.test(label);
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
    if (/^(experience_years|relevant_experience_years|skill_years)$/.test(key) && /\bmonths?\b/.test(label) && !/\byears?\b/.test(label) && !isNaN(Number(v))) return String(Math.round(Number(v) * 12));
    if (key === "notice_period_days" && /month/.test(label) && !isNaN(Number(v))) return String(Math.round((Number(v) / 30) * 10) / 10);
    return v;
  };
  // A file box holds ours (the resume may have been made anew since: then it is replaced), or one the user picked, which stays.
  const fileMark = (f) => `${f.name}:${f.b64?.length || 0}`;
  const isOurs = (input) => !!input.files?.length && (input.getAttribute("data-applyalter-file") || "").startsWith(`${input.files[0].name}:`);
  const wantsFile = (input, f) => !!f && (!input.files?.length || (isOurs(input) && input.getAttribute("data-applyalter-file") !== fileMark(f)));
  // What is on the form right now, read from the page itself (never from what we think we wrote): every answered box,
  // what deserves a second look and why, and what is empty. Changes nothing.
  if (mode === "review") {
    const byEl = new Map(known.map((k) => [k.el, k]));
    const howOf = (el) => el.closest("[data-applyalter]")?.getAttribute("data-applyalter") || "page";
    const numberIn = (s) => { const m = String(s).replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : NaN; };
    const SAME = {
      email: (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase(),
      phone: (a, b) => a.replace(/\D/g, "").slice(-10) === b.replace(/\D/g, "").slice(-10),
      first_name: (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase(),
    };
    SAME.last_name = SAME.full_name = SAME.first_name;
    SAME.current_ctc_lpa = SAME.expected_ctc_lpa = SAME.notice_period_days = (a, b) => numberIn(a) === numberIn(b);
    const lookAt = (el, how, label, value) => {
      const v = el.validity;
      if (el.getAttribute("aria-invalid") === "true" || (v && !v.valid && !v.valueMissing)) return "The form doesn't accept this";
      if (/\btoo long\b/i.test(wordsNear(el))) return "Too long for this form: shorten it";
      if (how === "ai") return "Written by AI: read it";
      if (el.tagName === "TEXTAREA" && how === "memory") return "Your answer from an earlier form: does it fit this job?";
      if (el.maxLength > 20 && value.length >= el.maxLength) return "Cut off: the form takes no more";
      const k = byEl.get(el);
      if (!k || k.custom || k.group || k.parts || el.tagName === "SELECT") return "";
      const mine = SAME[k.key] && fitValue(el, k.key, k.value || valueFor(k.key, labelOf(el)));
      if (mine && !SAME[k.key](value, mine)) return `Your profile says ${mine}`;
      if (/_lpa$/.test(k.key) && /^\s*\d+(\.\d+)?\s*$/.test(value) && numberIn(value) < 1000 && !/lpa|lakh|lac|month/i.test(`${label} ${el.placeholder || ""}`)) return "Lakhs or full rupees? The form doesn't say";
      return "";
    };
    const rows = [];
    const add = (el, label, value, how = howOf(el), look = lookAt(el, how, label, value)) => {
      const l = tidy(label);
      if (value && !/^\+\d{1,4}$/.test(value) && (l || how !== "page")) rows.push({ el, label: l || "An answer", value: clean(value).slice(0, 400), how, look });
    };
    const seenGroups = new Set();
    const seenDates = new Set();
    const boxes = [...deepAll(root, "input:not([type=hidden]), select, textarea"), ...listButtons];
    for (const el of boxes) {
      if (el.disabled || inSearch(el) || inHistory(el) || el === skillBox || el.closest('[role="option"]')) continue;
      if (/^(radio|checkbox)$/.test(el.type)) {
        const name = groupName(el);
        if (!name || seenGroups.has(name)) continue;
        seenGroups.add(name);
        const group = matesOf(el);
        const on = group.filter(isOn);
        if (!on.length || !group.some((x) => visible(x.closest("label, fieldset, div") || x))) continue;
        add(on[0], groupQuestion(el) || radioLabel(el), el.type === "checkbox" && group.length === 1 ? "Yes" : on.map(radioLabel).join(", "));
        continue;
      }
      if (el.type === "file") {
        const file = el === resumeInput ? "resume" : el === coverInput ? "cover" : "";
        if (!el.files?.length) continue;
        if (file) rows.push({ el, file, label: file === "resume" ? "Resume" : "Cover letter", value: el.files[0].name, how: "page", look: "" });
        else add(el, labelOf(el) || "File", el.files[0].name);
        continue;
      }
      if (!visible(el)) continue;
      if (isDatePart(el)) {
        const parts = [...dateFields.values()].find((x) => x.includes(el));
        if (!parts || seenDates.has(parts)) continue;
        seenDates.add(parts);
        if (parts.every((x) => !isEmpty(x))) add(parts[0], labelOf(parts[0]), parts.map((x) => x.value).join("/"));
        continue;
      }
      if (isCustom(el)) {
        const label = labelOf(el) || el.getAttribute("aria-label") || "";
        if (/country code/i.test(label)) continue;
        add(el, label, customValue(el));
        continue;
      }
      if (el.readOnly || isTrap(el) || isEmpty(el) || /\.(countryCode|currency|salaryPeriod|months)$/.test(el.name || "")) continue;
      if (el.tagName === "INPUT" && !TEXTLIKE.test((el.getAttribute("type") || "").toLowerCase())) continue;
      const months = monthsOf(el);
      if (/^(country code|phone country code)$/i.test(labelOf(el))) continue;
      const text = el.tagName === "SELECT" ? clean(el.selectedOptions[0]?.textContent) : el.value;
      add(el, labelOf(el) || el.placeholder || "", months && !isEmpty(months) ? `${text} years ${clean(months.selectedOptions?.[0]?.textContent || months.value)} months` : text);
    }
    if (skillBox) add(skillBox, "Skills", [...root.querySelectorAll(".skl-selected-skill-li, #skills-container [id^='skill-']")].map((x) => clean(x.textContent)).filter(Boolean).join(", "), howOf(skillBox), "");
    for (const [kind, name] of [["work", "Work experience"], ["edu", "Education"]]) {
      if (!histSections[kind]) continue;
      blocksIn(histSections[kind]).forEach((els, i) => {
        const parts = [];
        let last = null; // a date's parts read as one: "Jan 2021", "01/2021"
        for (const el of els) {
          if (el.tagName === "TEXTAREA" || !visible(el)) continue;
          if (el.type === "checkbox" || el.type === "radio") { if (el.checked) parts.push(/current|present|still/i.test(sig(el)) ? "current" : radioLabel(el)); last = null; continue; }
          const v = /^(INPUT|SELECT)$/.test(el.tagName) && !isCustom(el) ? (isEmpty(el) ? "" : el.tagName === "SELECT" ? clean(el.selectedOptions[0]?.textContent) : clean(el.value)) : customValue(el);
          const date = (isDatePart(el) && el.closest('[data-automation-id="dateInputWrapper"]')) || (el.getAttribute("aria-controls") || "").match(/^(.*_(from|to))_(month|year)$/)?.[1] || null;
          if (v && date && date === last) parts[parts.length - 1] += `${isDatePart(el) ? "/" : " "}${v}`;
          else if (v) parts.push(v);
          last = v ? date : null;
        }
        const from = els.find((el) => el.closest("[data-applyalter]")) || els[0];
        if (parts.length) add(from, `${name} ${i + 1}`, parts.join(" · "), howOf(from), "");
      });
    }
    rows.sort((a, b) => { const x = a.el.compareDocumentPosition(b.el); return x & 1 ? 0 : x & 4 ? -1 : x & 2 ? 1 : 0; });
    // Empty because the Apply profile has nothing for it: the panel says so, and where to add it.
    const lacks = new Set(known.filter((k) => k.el !== skillBox && !k.parts && !(k.value || valueFor(k.key, k.label || labelOf(k.el)))).map((k) => refOf(k.el)));
    const empty = emptyRequired().map((x) => (lacks.has(x.ref) ? { ...x, lacks: true } : x));
    const must = new Set(empty.map((x) => x.ref));
    const blank = (k) => (k.parts ? k.parts.every(isEmpty) : k.group ? !k.group.some(isOn) : isCustom(k.el) ? !customValue(k.el) : isEmpty(k.el));
    const optional = [...known, ...others]
      .filter((k) => k.el !== skillBox && k.key !== "phone_country" && blank(k))
      .map((k) => ({ ref: refOf(k.el), label: tidy(k.question || k.label || labelOf(k.el)) }))
      .filter((x) => x.label && !must.has(x.ref) && !empty.some((e) => e.label === x.label));
    // How it can be answered from the panel: words, a list to pick from, or (nothing said) only on the page itself.
    const askOf = (el) => {
      if (!el || el.type === "file" || isCustom(el) || listButtons.includes(el) || isDatePart(el) || inHistory(el) || el === skillBox) return {};
      if (el.type === "checkbox" && !ashbyChoice(el)) return {};
      if (el.type === "radio" || ashbyChoice(el)) {
        const options = matesOf(el).map((x) => clean(radioLabel(x))).filter(Boolean);
        return options.length > 1 && new Set(options).size === options.length ? { kind: "choice", options } : {};
      }
      if (el.tagName === "SELECT") {
        const options = [...el.options].filter((o) => o.value && !o.disabled).map((o) => clean(o.textContent)).filter(Boolean);
        return !el.multiple && options.length && options.length <= 60 ? { kind: "choice", options } : {};
      }
      const max = el.maxLength > 0 ? el.maxLength : 0;
      if (el.tagName === "TEXTAREA") return { kind: "textarea", max };
      return el.tagName === "INPUT" && !el.readOnly && /^(text|email|tel|url|number|)$/.test((el.getAttribute("type") || "").toLowerCase()) ? { kind: "text", max } : {};
    };
    const byRef = (ref) => deepOne(document, `[data-applyalter-ref="${CSS.escape(ref)}"]`);
    return { found: hasForm || !!deepOne(document, "[data-applyalter]"), rows: rows.map(({ el, ...x }) => ({ ...x, ...(x.look ? askOf(el) : {}), ref: refOf(el) })), empty: empty.map((x) => ({ ...x, ...askOf(byRef(x.ref)) })), optional, url: location.href };
  }

  const kekaRows = { work: [], edu: [] }; // rows the user had filled before the resume went in
  let kekaRead = false;
  const LEARN = /^(city|state|address_line|postal_code|current_company|current_title|relevant_experience_years|current_fixed_lpa|experience_years|notice_period_days|current_ctc_lpa|expected_ctc_lpa|linkedin|github|portfolio)$/;
  // Keka reads the resume it is given and writes what it understood over the form, so there the resume goes in first and
  // the user's own details after it. Only boxes that were empty before are taken back from its guesses.
  if (resumeInput && wantsFile(resumeInput, payload.file) && document.getElementById("jobApplicationForm") && document.getElementsByName("resume.location").length) {
    const empty = known.filter((k) => !k.group && !k.custom && !k.parts && k.el !== skillBox && isEmpty(k.el));
    const at = document.getElementsByName("resume.location")[0];
    // What the user already typed is kept safe: Keka writes over it, and makes its two tables again from nothing.
    const typed = known.filter((k) => !k.group && !k.custom && !k.parts && k.el !== skillBox && !isEmpty(k.el)).map((k) => [k.el, k.el.value]);
    const rowValues = (kind) => [...(kekaTable(kind)?.children || [])].map((row) => [...row.querySelectorAll('input:not([type="hidden"])')].map((x) => [x.id.replace(/_\d+$/, ""), x.type === "checkbox" ? x.checked : x.value])).filter((row) => row.some(([, v]) => v));
    for (const kind of ["work", "edu"]) kekaRows[kind] = rowValues(kind);
    const failed = document.getElementById("resume-parse-error");
    if (attachFile(resumeInput, payload.file)) {
      for (const end = Date.now() + 15000; Date.now() < end && !at.value && !(failed && visible(failed)); ) await sleep(150);
      await sleep(200);
      for (const k of empty) if (!isEmpty(k.el) && fitValue(k.el, k.key, k.value || valueFor(k.key, labelOf(k.el)))) k.el.value = "";
      for (const [el, v] of typed) if (el.value !== v) setValue(el, v);
      kekaRead = true;
    }
  }
  const filled = [];
  const zohoTyped = [];
  const numbers = []; // boxes a number went into, checked again at the end
  let alreadyFilled = 0;
  const seen = new Set();
  for (const { el, key, group, custom, label, value, parts } of known) {
    const valueOf = () => (key === "skill_years" || key === "based_in" ? value || "" : valueFor(key, label || labelOf(el)));
    const rangeKey = key === "skill_years" ? "experience_years" : key;
    if (parts) {
      const [y, m, d] = String(valueOf()).split("-").map(Number);
      if (parts.some((x) => !isEmpty(x))) alreadyFilled++;
      else if (y && (await putDateParts(parts, y, m, d))) filled.push(label || key);
      continue;
    }
    if (key === "skills") {
      if (el === skillBox ? root.querySelector(".skl-selected-skill-li, #skills-container [id^='skill-']") : customValue(el)) {
        alreadyFilled++;
        continue;
      }
      let n = 0;
      const by = Date.now() + 25000; // never keeps the user waiting for a slow list
      const missed = [];
      const one = (skill) => (el === skillBox ? addSkill(el, skill) : choosePrompt(el, skill, true));
      for (const skill of skillNames()) if (Date.now() < by) (await one(skill)) ? n++ : missed.push(skill);
      if (n && missed[0] === skillNames()[0] && Date.now() < by && (await one(missed[0]))) n++; // the first search can answer too late
      if (n) {
        mark(el);
        filled.push(`${n} skill${n === 1 ? "" : "s"}`);
      }
      continue;
    }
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
      if (group.some(isOn)) {
        alreadyFilled++;
        continue;
      }
      let v = valueOf();
      if (v && key === "city") { const at = group.filter((x) => cityIn(v, radioLabel(x))); v = at.length === 1 ? bare(radioLabel(at[0])) : ""; } // "Current location: Pune / Bengaluru"
      if (v && /_lpa$|_days$|_years$/.test(key)) { const o = pickFrom(group, radioLabel, rangeKey, v); v = o ? bare(radioLabel(o)) : ""; }
      if (v && putAnswer(el, group, v, "profile")) filled.push(label || key);
      continue;
    }
    // Full already: left alone. Only what we wrote ourselves, untouched since, is written again when the profile has
    // changed meanwhile (the wrong email corrected, then "Fill again").
    const ours = el.tagName !== "SELECT" && el.hasAttribute("data-applyalter-put") && el.getAttribute("data-applyalter-put") === el.value;
    if (!isEmpty(el) && !(ours && ![el.getAttribute("data-applyalter-raw"), ""].includes(fitValue(el, key, valueOf())))) {
      alreadyFilled++;
      continue;
    }
    if ((key === "first_name" || key === "last_name") && seen.has("full_name") && !el.required) continue;
    const v = fitValue(el, key, valueOf());
    if (!v) continue;
    if (el.tagName === "SELECT") {
      const opt = pickOption(el, rangeKey, v);
      if (!opt) continue;
      setValue(el, opt.value);
    } else {
      const months = key === "experience_years" && monthsOf(el);
      setValue(el, months ? String(Math.floor(Number(v))) : v);
      if (months) {
        const n = String(Math.round((Number(v) % 1) * 12));
        if (months.tagName === "SELECT") {
          const opt = [...months.options].find((o) => o.value === n || clean(o.textContent) === n);
          if (opt) setValue(months, opt.value);
        } else setValue(months, n);
      } else if (!isNaN(Number(v)) && String(v).trim()) numbers.push({ el, key, v: Number(v) });
      if (el.closest("[cx-prop-label]")) zohoTyped.push(el);
    }
    seen.add(key);
    mark(el);
    if (el.tagName !== "SELECT") {
      el.setAttribute("data-applyalter-raw", v);
      el.setAttribute("data-applyalter-put", el.value);
    }
    // What went in, so a change the user makes can be offered for the Apply profile (only values put in as is).
    if (el.tagName !== "SELECT" && LEARN.test(key) && v === valueOf()) {
      el.setAttribute("data-applyalter-key", key);
      el.setAttribute("data-applyalter-val", v);
    }
    filled.push(labelOf(el) || key);
  }

  // ---- work history and education blocks
  const H = payload.history || {};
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
  // Keka's dates are "January 2021", from a calendar: written without opening it. No month known = left for the user.
  const putKekaDate = (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    if (v) mark(el);
    return !!v;
  };
  const fillBlock = async (els, kind, e) => {
    let n = 0;
    const dated = new Set();
    const fieldApart = els.some((el) => /major|branch|speciali[sz]|field ?of ?study/.test(sig(el)));
    const degree = fieldApart && e.degree && e.field && e.degree.toLowerCase().endsWith(` in ${e.field.toLowerCase()}`) ? e.degree.slice(0, -e.field.length - 4) : e.degree;
    for (const el of els) {
      if (el.disabled) continue;
      const s = sig(el);
      if (KEKA_DATE.test(el.id)) {
        const end = /^dateOf/.test(el.id);
        const [y, m] = end ? [e.end_year, e.end_month] : [e.start_year, e.start_month];
        if (!el.value && y && m && !(end && e.current) && putKekaDate(el, `${MONTH_NAMES[m - 1]} ${y}`)) n++;
        continue;
      }
      // Zoho's "Duration": a month list and a year list, from and to
      const part = (el.getAttribute("aria-controls") || "").match(/_(from|to)_(month|year)$/);
      if (part) {
        const [y, m] = part[1] === "to" ? [e.end_year, e.end_month] : [e.start_year, e.start_month];
        const v = part[2] === "year" ? y : m && MONTH_NAMES[m - 1];
        if (v && !(part[1] === "to" && e.current) && (await putChoice(el, [String(v)]))) n++;
        continue;
      }
      const dateBox = isDatePart(el) && el.closest('[data-automation-id="dateInputWrapper"]');
      if (dateBox) {
        if (dated.has(dateBox)) continue;
        dated.add(dateBox);
        const end = /enddate|lastyear|\bto\b/.test(s);
        if (end && kind === "work" && e.current) continue;
        const parts = [...dateBox.querySelectorAll("input")].filter((x) => isDatePart(x) && !x.disabled);
        if (await putDateParts(parts, end ? e.end_year : e.start_year, end ? e.end_month : e.start_month)) n++;
        continue;
      }
      const custom = el.tagName !== "INPUT" && el.tagName !== "SELECT" && el.tagName !== "TEXTAREA" || el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete") === "list" || el.matches(PROMPT);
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
        else if (/degree|qualification|course|education level/.test(s)) ok = custom || el.tagName === "SELECT" ? (custom ? await putChoice(el, [e.degree, e.level]) : putText(el, e.degree) || putText(el, e.level)) : putText(el, degree);
        else if (/school|universit|institut|college/.test(s)) ok = custom ? await putChoice(el, [e.school]) : putText(el, e.school);
        else if (/first ?year|from|start/.test(s) && /date|year|attended/.test(s)) ok = putDate(el, s, e.start_year, null);
        else if (/last ?year|\bto\b|end|graduat|passing|completion/.test(s) && /date|year|attended|graduat|passing/.test(s)) ok = putDate(el, s, e.end_year, null);
      }
      if (ok) n++;
    }
    return n;
  };
  // The company (or school) a block already names, and whether anything is in it at all
  const nameIn = (els, kind) => els.filter((el) => (kind === "work" ? /company|employer|organi[sz]ation/ : /school|universit|institut|college/).test(sig(el))).map((el) => (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? (isEmpty(el) ? "" : el.tagName === "SELECT" ? clean(el.selectedOptions[0]?.textContent) : el.value) : customValue(el))).find(Boolean) || "";
  const flatName = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const sameOrg = (a, b) => { const [x, y] = [flatName(a), flatName(b)]; return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x)); };
  const orgOf = (e, kind) => (kind === "work" ? e.company : e.school);
  const untouched = (els) => els.every((el) => (el.type === "checkbox" ? !el.checked : /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? isEmpty(el) : !customValue(el)));
  // Keka has read the resume: its rows come one request at a time. The user's own rows go back in; its guesses make
  // room for what the user's resume here says (a date stays when only its month is unknown to us and the year agrees).
  const settleKeka = async (kind, sec, list, cap) => {
    const rows = () => [...kekaTable(kind).children];
    for (let same = 0, last = -1, i = 0; same < 6 && i < 50; i++) {
      same = rows().length === last ? same + 1 : 0;
      last = rows().length;
      await sleep(100);
    }
    const mine = kekaRows[kind];
    const dropRow = (row) => row.querySelector('[id$="Details_remove"]')?.click();
    const put = (el, v) => {
      if (el.type === "checkbox") { if (el.checked !== !!v && !el.disabled) el.click(); }
      else if (KEKA_DATE.test(el.id)) putKekaDate(el, v || "");
      else setValue(el, v || "");
    };
    if (mine.length) {
      while (rows().length < mine.length) {
        const n = rows().length;
        press(addButtonIn(sec));
        if (!(await waitFor(() => rows().length > n, 5000))) return;
      }
      rows().slice(mine.length).forEach(dropRow);
      mine.forEach((vals, i) => vals.forEach(([id, v]) => { const el = rows()[i].querySelector(`[id^="${id}_"]`); if (el) put(el, v); }));
      return;
    }
    rows().forEach((row, i) => {
      const els = blockFields(row);
      const e = list[i];
      if (!e) { // more rows than the resume has jobs: misread, unless ours is a list cut short
        if (list.length < cap || list.some((x) => sameOrg(nameIn(els, kind), orgOf(x, kind)))) dropRow(row);
        return;
      }
      for (const el of els) {
        if (KEKA_DATE.test(el.id)) {
          const end = /^dateOf/.test(el.id);
          const [y, m] = end ? [e.end_year, e.end_month] : [e.start_year, e.start_month];
          if (el.value && (m || (end && e.current) || !y || !el.value.endsWith(String(y)))) putKekaDate(el, "");
        } else if (el.type !== "checkbox" && !(/location/i.test(el.id) && sameOrg(el.value, e.location))) el.value = "";
      }
    });
  };
  const historyFilled = [];
  for (const [kind, list, cap] of [["work", H.experience || [], 5], ["edu", H.education || [], 3]]) {
    const sec = histSections[kind];
    if (!sec || !list.length) continue;
    const table = !!sec.querySelector(TABLE_ROW) || !!kekaTable(kind) || !!sec.querySelector(".tabular-group-add");
    if (kekaRead && kekaTable(kind)) await settleKeka(kind, sec, list, cap);
    let blocks = blocksIn(sec);
    // Only an empty section gets new blocks: when the site already made some (from the resume it read), those are filled.
    // A table that opens with one empty row (Keka) is still an empty one.
    if (!blocks.length || (table && (kekaRead ? !kekaRows[kind].length : blocks.every(untouched)))) {
      for (let i = blocks.length; i < Math.min(list.length, cap); i++) {
        const add = addButtonIn(sec);
        if (!add) break;
        const before = blocksIn(sec).length;
        press(add);
        if (!(await waitFor(() => blocksIn(sec).length > before, table ? 5000 : 2500))) break;
      }
      blocks = blocksIn(sec);
    }
    for (let i = 0; i < blocks.length; i++) {
      // A block that already names a company gets that job's details, never those of the job at the same place in our list.
      const named = nameIn(blocks[i], kind);
      const e = named ? list.find((x) => sameOrg(named, orgOf(x, kind))) : list[i];
      if (e && (await fillBlock(blocks[i], kind, e))) historyFilled.push(kind === "work" ? `Work experience ${i + 1}` : `Education ${i + 1}`);
    }
  }
  filled.push(...historyFilled);
  // Zoho opens a list of places under City, State and Pin code a moment after typing: shut, or it covers the form.
  if (zohoTyped.length) {
    await sleep(700);
    zohoTyped.forEach(escape);
  }
  // A box that takes only whole numbers turns "4.5" into 45. The nearest true answer goes in, or none.
  for (const { el, key, v } of numbers) {
    const now = () => Number(String(el.value).replace(/[,\s]/g, ""));
    if ((now() === v && !el.validity?.stepMismatch) || key === "phone" || key === "postal_code") continue;
    if (/experience_years$/.test(key) || key === "skill_years") setValue(el, String(Math.floor(v)));
    if (now() !== Math.floor(v)) setValue(el, "");
  }

  const attached = resumeInput
    ? wantsFile(resumeInput, payload.file) ? attachFile(resumeInput, payload.file) : isOurs(resumeInput)
    : dropFile(dropZone, payload.file);
  let coverAttached = false;
  if (payload.coverLetter) {
    if (coverInput) coverAttached = wantsFile(coverInput, payload.coverLetter) ? attachFile(coverInput, payload.coverLetter) : isOurs(coverInput);
    else if (coverBox && isEmpty(coverBox) && payload.coverLetter.text) {
      setValue(coverBox, coverBox.maxLength > 0 ? payload.coverLetter.text.slice(0, coverBox.maxLength) : payload.coverLetter.text);
      mark(coverBox);
      coverAttached = true;
    }
  }

  // "Max 500 characters" written beside the box, where the box itself doesn't say.
  const saidLimit = (el) => {
    if (!/^(TEXTAREA|INPUT)$/.test(el.tagName) || /^(radio|checkbox)$/.test(el.type)) return 0;
    const m = wordsNear(el).match(/\b(max(imum)?\.?( of)?|up to|at most|no more than|less than|under|limit( of)?:?)\s*([\d,]{2,6})\s*char|\b0\s*\/\s*([\d,]{2,6})\b/i);
    const n = m ? Number((m[5] || m[6]).replace(/,/g, "")) : 0;
    return n >= 50 && n <= 10000 ? n : 0;
  };
  // The other questions, still empty: the panel answers them from saved answers, or offers AI for open ones.
  const questions = [];
  for (const k of known) {
    if (k.custom) {
      if (!customValue(k.el)) others.push({ el: k.el, question: k.label, custom: true });
      continue;
    }
    if (!(k.group || k.el.tagName === "SELECT") || (k.group ? k.group.some(isOn) : !isEmpty(k.el))) continue;
    others.push({ el: k.el, question: k.label || labelOf(k.el) || k.key, group: k.group }); // no option fits what we know
  }
  for (const o of others) {
    const el = o.el;
    if (o.custom) {
      if (customValue(el)) continue;
      const required = ashbyMust(el) || el.getAttribute("aria-required") === "true" || / required\b|[*✱]/i.test(el.getAttribute("aria-label") || "");
      questions.push({ ref: refOf(el), question: o.question.replace(/\s*[*✱]\s*$/, "").slice(0, 300), kind: "select", options: [], custom: true, required, max_chars: 0 });
      continue;
    }
    if (o.group ? (!o.group.length || o.group.some(isOn)) : !isEmpty(el)) continue;
    const kind = o.group && o.group.length ? (o.group[0].type === "checkbox" ? "checkbox" : "radio") : el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : "text";
    const options = o.group ? o.group.map(radioLabel).filter(Boolean) : el.tagName === "SELECT" ? optionText(el) : [];
    const required = ashbyMust(el) || (o.group ? o.group.some((r) => r.required) : el.required || el.getAttribute("aria-required") === "true");
    questions.push({ ref: refOf(el), question: o.question.replace(/\s*[*✱]\s*$/, "").slice(0, 300), kind, options: options.slice(0, 60), required: !!required, max_chars: el.maxLength > 0 ? el.maxLength : saidLimit(el) });
  }

  // Required fields still empty (other than the questions above), for the user.
  const todo = [];
  for (const el of deepAll(root, "input:not([type=hidden]), select, textarea")) {
    if (el.disabled || !(el.required || el.getAttribute("aria-required") === "true")) continue;
    if (questions.some((q) => q.ref === el.getAttribute("data-applyalter-ref"))) continue;
    if (el.type === "file") {
      if (!el.files?.length && el !== resumeInput && el !== coverInput) todo.push(labelOf(el) || "A file upload");
      continue;
    }
    if (el.type === "radio" || el.type === "checkbox") {
      if (el.name && !matesOf(el).some(isOn)) todo.push(groupQuestion(el));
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
  window.__applyalterDialog = dialogs.length > 0;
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
    const pageText = () => [document.body?.innerText || "", ...deepAll(document, DIALOG).filter((d) => home(d) !== document).map((d) => d.innerText || d.textContent)].join("\n");
    let before = DONE.test(pageText());
    const answers = new Map(); // question -> {answer, kind}: what the user answered, across steps
    const changes = new Map(); // profile key -> {key, label, was, value}: filled values the user changed
    const NUMBER_KEY = /^(relevant_experience_years|current_fixed_lpa|experience_years|notice_period_days|current_ctc_lpa|expected_ctc_lpa)$/;
    const collect = () => {
      const scope = deepAll(document, DIALOG).filter(visible).pop() || document;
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
          const name = groupName(el);
          if (!name || doneGroups.has(name)) continue;
          doneGroups.add(name);
          const group = matesOf(el);
          const checked = group.filter(isOn);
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
      // Workday's search boxes: the one pill chosen ("How did you hear about us?").
      for (const el of scope.querySelectorAll(PROMPT)) {
        const chosen = [...(el.closest('[data-automation-id="multiSelectContainer"]')?.querySelectorAll('[data-automation-id="selectedItem"]') || [])];
        const q = clean(labelOf(el)).replace(/\s*[*✱]\s*$/, "");
        if (chosen.length !== 1 || !q || inHistory(el) || el.getAttribute("data-applyalter") === "profile" || SENSITIVE.test(q) || /\bskills\b/i.test(q) || keyFromLabel(q)) continue;
        answers.set(q, { question: q, answer: clean(chosen[0].textContent).slice(0, 5000), kind: "select" });
      }
      // Custom dropdowns (Workday...): the chosen option is the button's text.
      for (const el of scope.querySelectorAll('button[aria-haspopup="listbox"], [role="button"][aria-haspopup="listbox"], [role="combobox"]:not(input)')) {
        if (el.getAttribute("data-applyalter") === "profile" || inHistory(el)) continue;
        const a = clean(el.textContent);
        const q = clean(labelOf(el) || el.getAttribute("aria-label") || "").replace(/\b(select one|required)\b/gi, "").replace(/\s*[*✱]\s*$/, "").trim();
        if (!q || !a || EMPTY_TEXT.test(a) || SENSITIVE.test(q) || keyFromLabel(q)) continue;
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
        if (!before && DONE.test(pageText())) {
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
        const b = (e.composedPath?.()[0] || e.target)?.closest?.('button, input[type="submit"], [role="button"]');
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
        watchInside();
        if (!fresh.length) return;
        // The form was in a dialog and that is closed: what is new belongs to the page, not to the form.
        if (window.__applyalterDialog && !deepAll(document, DIALOG).some((d) => visible(d) && fresh.some((el) => d.contains(el)))) return;
        for (const el of fresh) window.__applyalterSeen.add(el);
        send({ type: "applyalter-step" });
      }, 700);
    });
    let inside = new WeakSet();
    // Changes inside a web component aren't seen from outside it: each is watched on its own.
    const watchInside = () => {
      for (const x of [document.body, ...deepAll(document, "*").map((el) => el.shadowRoot).filter(Boolean)]) {
        if (inside.has(x)) continue;
        inside.add(x);
        obs.observe(x, { childList: true, subtree: true });
      }
    };
    watchInside();
    const stopSteps = () => obs.disconnect();
    let stopTimer = setTimeout(stopSteps, 30 * 60_000);
    // Another fill: 30 more minutes from now, and the step watcher back on if it had stopped.
    window.__applyalterExtendWatch = () => {
      until = Date.now() + 30 * 60_000;
      clearTimeout(stopTimer);
      stopTimer = setTimeout(stopSteps, 30 * 60_000);
      obs.disconnect();
      inside = new WeakSet();
      watchInside();
    };
    // A different job is filled in this tab: forget the last one's answers, and only a "thank you" that appears
    // from now on counts as this one going through.
    window.__applyalterResetWatch = () => {
      answers.clear();
      changes.clear();
      watching = false;
      before = DONE.test(pageText());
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

function freshTailor() {
  return {
    view: "resume",
    mode: "resume",
    saveStatus: "saved",
    similar: undefined,
    similarJobId: null,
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
      (el) => el.children.length <= 3 && short(el).length < 40 && rx.test(short(el)) && !el.closest('a, li, nav, [class*="quick" i]'), // Naukri lists its sections under "Quick links" first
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
    return mountAll(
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
    );
  }
  if (!ps.fields) {
    const err = h("div");
    const btn = h("button", { class: "pri-btn full", type: "button" }, "Audit & optimize my profile");
    btn.onclick = () => act(btn, "Reading…", async () => { await readProfile(portal); render(); }, err, ["Reading profile headline & about", "Checking skills & experience", "Preparing profile audit"]);
    return mountAll(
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
  return mountAll(...(ps.audit ? profileAuditCard(portal) : [profileFieldsForm(portal)]));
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
  if (needsSetup()) return render();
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
  state.jobEdit = false;
  state.jobFrom = null;
  // A form was just submitted and the page changed (often to a "thank you" page): finish that first.
  const pending = state.pendingSubmit && Date.now() - state.pendingSubmit.at < 3 * 60_000 ? state.pendingSubmit : null;
  state.pendingSubmit = null;
  try {
    state.applyContext = null;
    const listed = await listedHere(state.page); // the job "Start" opened in this tab (startlist.js)
    const id = (await findSaved(state.page)) || (pending ? pending.jobId : null) || listed;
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
  readyFill();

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
        state.daily = state.starts = null;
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
async function start(opts = {}) {
  clearVerifyPhone();
  const quiet = !!(opts.quiet && state.down);
  clearTimeout(state.downTimer);
  if (!quiet && !(await connectEarly()) && !(await followHere(true)) && !(await mailHere(true)) && !(await updateHere(true))) renderLoading();
  const s = await checkLogin(quiet ? [0] : undefined);
  // The guide was shown before the login was checked (connectEarly): logged out, or somebody else now, ends it.
  if (state.guide && (s !== "ok" || state.guide.flow.me !== state.me?.id)) { state.guide = null; state.view = "tab"; }
  if (state.mailing && (s !== "ok" || state.mailing.me !== state.me?.id)) { state.mailing = null; state.view = "tab"; }
  if (state.follow && (s !== "ok" || state.follow.me !== state.me?.id)) { state.follow = null; state.view = "tab"; }
  if (state.updating && (s !== "ok" || state.updating.me !== state.me?.id)) { state.updating = null; state.view = "tab"; }
  if (s !== "ok") return renderAuth(s);
  startActivity();
  markIntroSeen();
  state.down = null;
  state.daily = state.starts = null;
  state.masterText = undefined; // the Quick look reads the main resume fresh after each sign-in check
  applyPalette(state.me.brand_palette);
  showWho();
  loadTodayDue(); // quietly: the badge on Today in the sidebar
  loadJobCounts().then(renderTabbar, () => {}); // and the counts (only the numbers: a list loads its own rows)
  checkRun(); // a search started on the website shows "Searching…" here too
  await restorePage();
  const updating = state.view === "update" || (!needsSetup() && (await updateHere()));
  if (needsSetup() || !["tab", "follow", "mail", "update"].includes(state.view)) return render();
  if (updating) return;
  if (state.view === "follow" || state.view === "mail") return; // shown before the login check, and still going (followup.js)
  if (await mailHere()) return; // the tab with the mail to the recruiter (gmail.js)
  if (await connectHere()) return; // a tab opened to connect with someone (connect.js)
  if ((await followHere()) || (await followMeet())) return; // following up, or someone from that list is open here
  if (await fromFollowMail()) return;
  await detect();
  // On a job its own popups come first. On Home: the first search starts by itself (startlist.js), the tour shows the tabs meanwhile
  // (only right after log-in), then the gift, then "Follow up with 5 people?", once a day.
  homeFirst();
  loadFu().then(askFollow);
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
  if (state.me && (state.view !== "tab" || needsSetup())) return;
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
    { done: profileDone(s), label: "Fill your Apply profile once", why: "So application forms fill themselves.", view: "settings" },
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

/* ---- Setup, before anything else (user, 2026-12-27: the same as the website's /onboarding; look = design B, one
   question a screen). Resume first; what it gave is not asked again, only shown on the last screen to check. No way
   around it but Log out: a half-empty profile fills company forms wrong. What is typed is kept until saved, because
   every page change starts the panel again. */
const SETUP_DRAFT = "applyalterSetupDraft";
const SETUP_CITIES = ["Bengaluru", "Hyderabad", "Pune", "Mumbai", "Delhi", "Chennai", "Gurugram", "Noida", "Kolkata"];
const phoneOk = (v) => String(v || "").replace(/\D/g, "").length >= 10;
const fresher = (v) => v.experience_years !== "" && Number(v.experience_years) === 0;
const yearsText = (n) => `${n} year${Number(n) === 1 ? "" : "s"}`;
const JOIN_IN = [["Right away", "0"], ["15 days", "15"], ["30 days", "30"], ["60 days", "60"], ["90 days", "90"], ["Other", null]];
const SETUP_YES_NO = [["work_authorized", "Allowed to work in India"], ["needs_sponsorship", "Need visa sponsorship"], ["relocate", "Ready to move to another city"], ["office_ok", "OK with office or hybrid"], ["shifts_ok", "OK with night or rotating shifts"], ["bond_ok", "OK with a service bond"], ["has_laptop", "Have your own laptop"]];
const SETUP_LINKS = [["linkedin", "LinkedIn"], ["github", "GitHub"], ["portfolio", "Portfolio"]];
/* The same details as the website's setup (user, 2026-12-28: asking only five left the notice period, CTC and email
   of every form to luck). `opt` = the website lets it stay empty too: a form that needs it then asks the user.
   `skip` = makes no sense for this person. */
const SETUP_STEPS = [
  { key: "roles", title: "What job do you want?", sub: "We look for these jobs and score every post against them.", label: "Looking for", known: (v) => splitList(v.roles).length > 0 },
  { key: "where", opt: true, title: "Where do you want to work?", sub: "Pick as many as you like.", label: "Work in", known: (v) => v.remote || splitList(v.where).length > 0, show: (v) => [v.where, v.remote ? "Remote" : ""].filter(Boolean).join(", ") },
  { key: "name", title: "What's your name?", sub: "As it should go on application forms.", label: "Name", known: (v) => !!v.first_name, show: (v) => [v.first_name, v.last_name].filter(Boolean).join(" ") },
  { key: "email", title: "Which email should companies write to?", sub: "This one goes on every form. Your login stays the same.", label: "Email on forms", known: (v) => !!v.email },
  { key: "phone", title: "Your mobile number?", sub: "Companies call you on this one.", label: "Mobile", known: (v) => phoneOk(v.phone) },
  { key: "city", title: "Which city do you live in?", sub: "Nearly every form asks for it.", label: "Lives in", known: (v) => !!v.city },
  { key: "address", opt: true, title: "What's your address?", sub: "Some forms ask for the state and PIN code too.", label: "Address", known: (v) => !!(v.state && v.postal_code), show: (v) => [v.address_line, v.state, v.postal_code, /^(india)?$/i.test(v.country) ? "" : v.country].filter(Boolean).join(", ") },
  { key: "experience_years", title: "How long have you worked?", sub: "Total years, all jobs together.", label: "Experience", known: (v) => v.experience_years !== "", show: (v) => (fresher(v) ? "Fresher" : yearsText(v.experience_years)) },
  { key: "job", opt: true, skip: fresher, title: "Where do you work now?", sub: "Or your last job, if you are between jobs.", label: "Current job", known: (v) => !!(v.current_title || v.current_company), show: (v) => [v.current_title, v.current_company].filter(Boolean).join(" at ") },
  { key: "notice_period_days", opt: true, title: "How soon can you join?", sub: "Your notice period. Most Indian forms ask for it.", label: "Notice period", known: (v) => v.notice_period_days !== "", show: (v) => (v.notice_period_days === "" ? "" : Number(v.notice_period_days) === 0 ? "Can join right away" : `${v.notice_period_days} days`) },
  { key: "ctc", opt: true, title: "What about salary?", sub: "Only for forms that ask. In lakh a year.", label: "Salary", known: (v) => v.expected_ctc_lpa !== "" && (fresher(v) || v.current_ctc_lpa !== ""), show: (v) => [v.current_ctc_lpa !== "" && `Now ${v.current_ctc_lpa} LPA`, v.expected_ctc_lpa !== "" && `Expected ${v.expected_ctc_lpa} LPA`].filter(Boolean).join(" \u00b7 ") },
  { key: "skills", opt: true, title: "How long with each skill?", sub: "Forms ask \u201cHow many years of React?\u201d", label: "Years per skill", known: (v) => v.skill_years.some((s) => s.years !== ""), show: (v) => { const own = v.skill_years.filter((s) => s.years !== ""); return own.slice(0, 4).map((s) => `${s.skill} ${s.years}`).join(", ") + (own.length > 4 ? ` +${own.length - 4}` : ""); } },
  { key: "education", opt: true, title: "Your highest degree?", sub: "As on your certificate.", label: "Education", known: (v) => !!(v.degree && v.graduation_year !== ""), show: (v) => [v.degree, v.college, v.graduation_year].filter(Boolean).join(", ") },
  { key: "links", opt: true, title: "Your profile links?", sub: "Many forms ask for LinkedIn.", label: "Links", known: (v) => !!v.linkedin, show: (v) => SETUP_LINKS.filter(([k]) => v[k]).map(([, name]) => name).join(", ") },
  { key: "yesno", opt: true, title: "A few yes or no questions", sub: "Answer once, and forms fill them for you.", label: "Yes / no answers", known: (v) => !!(v.work_authorized && v.relocate), show: (v) => { const n = SETUP_YES_NO.filter(([k]) => v[k]).length; return n ? `${n} of ${SETUP_YES_NO.length} answered` : ""; } },
];
/* Few screens (user, 2026-12-28: "too many steps"): what no form goes out without on one, notice period and salary on
   another, each only when the resume didn't say. Everything else is a line on the last screen, never a question. */
const SETUP_SCREENS = [
  { title: "Just what your resume didn\u2019t say", sub: "Every application form asks for this.", steps: ["roles", "name", "email", "phone", "city", "experience_years"] },
  { title: "Notice period and salary", sub: "Most Indian forms ask. Can stay empty.", steps: ["notice_period_days", "ctc"] },
];
const SETUP_ASK = { roles: "Job you want", email: "Email companies should write to", phone: "Mobile number", city: "City you live in", experience_years: "Total experience in years (0 = fresher)", notice_period_days: "How soon can you join?" };
const SETUP_TEXTS = ["first_name", "last_name", "email", "phone", "city", "experience_years", "current_company", "current_title", "relevant_experience_years", "notice_period_days", "current_ctc_lpa", "current_fixed_lpa", "expected_ctc_lpa", "degree", "college", "graduation_year", "graduation_month", "address_line", "state", "postal_code", "country", "linkedin", "github", "portfolio", ...SETUP_YES_NO.map(([k]) => k)];

/* The same questions later, for someone already set up: only what is still empty, then the list to check and change.
   Opened from the Apply tab, and goes back there. */
function openDetails() {
  state.detailsFrom = state.view === "details" ? state.detailsFrom : state.view;
  state.view = "details";
  $("main").replaceChildren();
  renderTabbar();
  render();
}
function closeDetails() {
  state.settingUp = false;
  state.view = state.detailsFrom || "tab";
  renderTabbar();
  scrollMainTop();
  render();
}

function setupScreen(...nodes) {
  if (state.view === "details" && !needsSetup()) return h("section", { class: "su su-edit" }, h("div", { class: "su-bar" }, h("button", { type: "button", class: "sub-back", onclick: closeDetails }, icon("arrow-left"), "Close")), ...nodes);
  return h("section", { class: "su" },
    h("div", { class: "su-bar" },
      h("span", { class: "su-brand" }, h("img", { src: chrome.runtime.getURL("icons/icon-48.png"), alt: "" }), h("span", { text: "ApplyAlter" }))),
    ...nodes);
}
/* Under the first and the last screen, never in the header (user, 2026-12-27): the way out for a wrong account. */
const setupOut = () => h("button", { class: "su-out", type: "button", onclick: logOut }, "Log out");
const setupHead = (at, total, title, sub) => [
  h("div", { class: "su-seg", role: "img", "aria-label": `Step ${at} of ${total}` }, ...Array.from({ length: total }, (_, i) => h("i", { class: i < at ? "on" : "" }))),
  h("div", { class: "su-head" }, h("h2", { text: title }), h("p", { text: sub })),
];

async function renderSetup(force) {
  const edit = !needsSetup(); // openDetails(): already set up, back for the rest
  const wanted = () => (edit ? state.view === "details" : needsSetup());
  const has = edit || !!state.me.setup.resume;
  const drawn = `${state.me.id}:${edit ? "edit" : has}`;
  if (!force && state.settingUp === drawn && $("main").querySelector(".su")) return; // never over what is being typed
  state.settingUp = drawn;
  const after = () => (needsSetup() ? renderSetup(true) : render());
  const err = h("div");
  const fileIn = h("input", { type: "file", accept: ".pdf,.docx,.txt,.md", class: "hidden", "aria-label": "Resume file" });
  const send = (f, btn) => f && uploadResume(f, btn, err, async () => { await keep(SETUP_DRAFT, null); after(); }); // a new resume fills everything afresh

  if (!has) {
    const up = h("button", { class: "pri-btn full su-go", type: "button", onclick: () => fileIn.click() }, icon("upload"), "Upload resume");
    fileIn.addEventListener("change", () => { send(fileIn.files?.[0], up); fileIn.value = ""; });
    const drop = h("button", { class: "su-drop", type: "button", onclick: () => fileIn.click() },
      h("span", { class: "su-drop-ic" }, icon("file-text")),
      h("span", null, h("b", { text: "Choose or drop a file" }), h("small", { text: "PDF, Word or text, up to 5 MB" })));
    const screen = setupScreen(...setupHead(1, 4, "First, your resume", "It answers most of the next questions for you."), drop, fileIn, err, h("div", { class: "su-foot" }, up), setupOut());
    screen.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    screen.addEventListener("dragleave", () => drop.classList.remove("over"));
    screen.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); send(e.dataTransfer?.files?.[0], up); });
    mountView(screen);
    return;
  }

  const wait = setupScreen(h("div", { class: "su-wait" }, h("span", { class: "spinner", "aria-hidden": "true" }), h("p", { class: "muted", text: "Reading your details…" })));
  mountView(wait);
  let cfg, ap, draft;
  try {
    [cfg, ap, draft] = await Promise.all([api("/api/config"), api("/api/apply/profile"), edit ? null : kept(SETUP_DRAFT)]);
  } catch (e) {
    if (wanted() && state.settingUp === drawn) mountView(viewError(e, () => renderSetup(true)));
    return;
  }
  if (!wanted() || state.settingUp !== drawn || !wait.isConnected) return;

  const profile = ap.profile || {};
  const blank = (v) => v === "" || v === null || v === undefined || (Array.isArray(v) && !v.length);
  const known = { ...(ap.suggested || {}) };
  for (const [k, v] of Object.entries(profile)) if (!blank(v) || !(k in known)) known[k] = v;
  if (profile.first_name || profile.last_name) Object.assign(known, { first_name: profile.first_name, last_name: profile.last_name }); // never half of two names
  const mine = draft && draft.uid === state.me.id && Array.isArray(draft.screens) ? draft : null;
  const search = cfg.search || {};
  const v = { roles: (search.keywords || []).join(", "), where: (search.locations || []).filter((c) => !/^remote$/i.test(c)).join(", "), remote: !!search.remote_ok };
  for (const k of SETUP_TEXTS) v[k] = blank(known[k]) ? "" : String(known[k]);
  v.skill_years = (known.skill_years || []).map((s) => ({ skill: s.skill, years: String(s.years) }));
  for (const s of search.skills || []) if (v.skill_years.length < 8 && !v.skill_years.some((x) => x.skill.toLowerCase() === s.toLowerCase())) v.skill_years.push({ skill: s, years: "" });
  // Two addresses (the login's and the resume's): only the user knows which one companies should get. Someone who
  // has been through this and only came to look sees it in the list instead.
  const mails = [...new Set([ap.suggested?.email, state.me.email].filter(Boolean).map((m) => m.toLowerCase()))];
  const unsure = mails.length > 1 && (!profile.email || profile.email.toLowerCase() === state.me.email.toLowerCase());
  // Fixed at the start, so Back always finds the same screens.
  const stepOf = (key) => SETUP_STEPS.find((s) => s.key === key);
  const open = (key) => !stepOf(key).known(v);
  const some = SETUP_SCREENS.some((x) => x.steps.some(open));
  const screens = mine ? mine.screens : SETUP_SCREENS.map((x) => x.steps.filter((k) => open(k) || (k === "email" && unsure && (!edit || some))));
  if (mine) Object.assign(v, mine.values);
  const fits = (s) => !s.skip?.(v);
  const todo = () => screens.map((keys, i) => ({ ...SETUP_SCREENS[i], keys: keys.filter((k) => fits(stepOf(k))) })).filter((x) => x.keys.length);
  const total = () => todo().length + (edit ? 1 : 2); // the resume before them, the check after
  const save = (at) => (edit ? null : keep(SETUP_DRAFT, { uid: state.me?.id, values: v, screens, at }));

  const input = (k, attrs) => {
    const el = h("input", { type: "text", name: k, value: v[k], required: true, ...attrs });
    return el;
  };
  /* The boxes of one question. `next` = go on by itself after a tap on a ready answer. */
  /* `next` missing = one of several questions on the screen: plain boxes with their own label, no big tiles. */
  const boxesOf = (key, next) => {
    const box = (label, el, hint) => h("label", { class: "field" }, h("span", null, label), el, hint ? h("span", { class: "su-hint", text: hint }) : null);
    const free = { required: false };
    if (key === "name") {
      return [h("label", { class: "field" }, h("span", null, "First name"), input("first_name", { autocomplete: "given-name" })),
        h("label", { class: "field" }, h("span", null, "Last name"), input("last_name", { autocomplete: "family-name", required: false }))];
    }
    if (!next && key === "city") return [box(SETUP_ASK.city, input("city", { autocomplete: "address-level2", placeholder: "e.g. Pune" }))];
    if (!next && key === "experience_years") return [box(SETUP_ASK.experience_years, input("experience_years", { type: "number", min: "0", max: "60", step: "0.1", inputmode: "decimal", placeholder: "e.g. 3" }))];
    if (!next && SETUP_ASK[key] && key !== "email") return [h("p", { class: "su-q", text: SETUP_ASK[key] }), ...boxesOf(key, () => {})];
    if (key === "phone") return [input("phone", { type: "tel", autocomplete: "tel", pattern: "(\\D*\\d){10,}\\D*", placeholder: "98765 43210", "aria-label": "Mobile number" })];
    if (key === "job") {
      return [box("Job title", input("current_title", { ...free, placeholder: "e.g. Frontend Developer" })), box("Company", input("current_company", { ...free, autocomplete: "organization", placeholder: "Company name" })),
        box("Years in this kind of work", input("relevant_experience_years", { ...free, type: "number", min: "0", max: v.experience_years || "60", step: "0.1", inputmode: "decimal", "data-over": `Not more than your total|You said ${yearsText(v.experience_years)} in all`, placeholder: "e.g. 3" }), "Forms call it relevant experience.")];
    }
    if (key === "address") {
      return [box("House, street, area", input("address_line", { ...free, autocomplete: "street-address", maxlength: "200", placeholder: "e.g. Flat 12, MG Road" })),
        h("div", { class: "su-two" }, box("State", input("state", { ...free, autocomplete: "address-level1", maxlength: "60", placeholder: "e.g. Maharashtra" })),
          box("PIN code", input("postal_code", { ...free, autocomplete: "postal-code", pattern: "\\s*[A-Za-z0-9][A-Za-z0-9 \\-]{2,10}\\s*", "data-bad": "This isn't a PIN code|Like 411038", placeholder: "e.g. 411038" }))),
        box("Country", input("country", { ...free, autocomplete: "country-name", maxlength: "60", placeholder: "e.g. India" }))];
    }
    if (key === "ctc") {
      const lakh = { ...free, type: "number", min: "0", max: "1000", step: "0.01", inputmode: "decimal", "data-over": "Type it in lakh|\u20b912,00,000 a year = 12" };
      // The fixed part only on its own page (`next`): one box less in the first setup.
      const fixed = next && !fresher(v) && input("current_fixed_lpa", { ...lakh, max: v.current_ctc_lpa || "1000", "data-over": "Not more than your current CTC|It is a part of it", placeholder: "e.g. 10" });
      const now = !fresher(v) && input("current_ctc_lpa", { ...lakh, placeholder: "e.g. 12", oninput: (e) => { if (fixed) fixed.max = e.target.value || "1000"; } });
      return [h("div", { class: "su-two" }, now ? box("Current CTC (LPA)", now) : null, fixed ? box("Fixed part of it (LPA)", fixed) : null, box("Expected CTC (LPA)", input("expected_ctc_lpa", { ...lakh, placeholder: "e.g. 18" }))), h("p", { class: "su-hint", text: "In lakh: \u20b912,00,000 a year = 12" })];
    }
    if (key === "education") {
      return [box("Degree", input("degree", { ...free, placeholder: "e.g. B.Tech Computer Science" })), box("College or university", input("college", { ...free, placeholder: "College name" })),
        h("div", { class: "su-two" }, box("Year you passed", input("graduation_year", { ...free, type: "number", min: "1950", max: "2100", step: "1", inputmode: "numeric", placeholder: "e.g. 2021" })),
          box("Month", h("select", { name: "graduation_month" }, ...["", ...Array.from({ length: 12 }, (_, i) => String(i + 1))].map((m) => h("option", { value: m, selected: v.graduation_month === m }, m ? new Date(2000, m - 1).toLocaleString("en", { month: "long" }) : "Not sure")))))];
    }
    if (key === "links") return SETUP_LINKS.map(([k, name]) => box(name, input(k, { ...free, inputmode: "url", pattern: "\\s*\\S+\\.\\S+\\s*", "data-bad": "This isn't a link|Like linkedin.com/in/yourname", placeholder: k === "portfolio" ? "yoursite.com" : `${k}.com/${k === "linkedin" ? "in/" : ""}yourname` })));
    if (key === "yesno") {
      return [h("div", { class: "su-yn" }, ...SETUP_YES_NO.map(([k, text]) => h("div", { class: "su-yn-row" }, h("span", { text }),
        h("span", { class: "seg", role: "group", "aria-label": text }, ...["yes", "no"].map((x) => h("button", { type: "button", class: v[k] === x ? "on" : "", "aria-pressed": String(v[k] === x), onclick: (e) => {
          v[k] = v[k] === x ? "" : x;
          for (const b of e.currentTarget.parentElement.children) {
            const on = b.textContent.toLowerCase() === v[k];
            b.classList.toggle("on", on);
            b.setAttribute("aria-pressed", String(on));
          }
          saveHere();
        } }, x === "yes" ? "Yes" : "No"))))))];
    }
    if (key === "skills") {
      const rows = h("div", { class: "su-sk" });
      const row = (s) => h("label", { class: "su-sk-row" }, h("span", { text: s.skill }), h("input", { type: "number", min: "0", max: "40", step: "0.5", inputmode: "decimal", value: s.years, placeholder: "\u2013", "aria-label": `Years of ${s.skill}`, oninput: (e) => { s.years = e.target.value.trim(); saveHere(); } }), h("small", { text: "years" }));
      rows.append(...v.skill_years.slice(0, 30).map(row));
      const more = h("input", { type: "text", maxlength: "40", placeholder: "Add a skill and press Enter", "aria-label": "Add a skill" });
      const add = () => {
        const skill = more.value.replace(/,/g, " ").trim();
        more.value = "";
        if (!skill || v.skill_years.length >= 30 || v.skill_years.some((s) => s.skill.toLowerCase() === skill.toLowerCase())) return;
        const s = { skill, years: "" };
        v.skill_years.push(s);
        rows.append(row(s));
        rows.lastElementChild.querySelector("input").focus();
        saveHere();
      };
      more.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
      more.addEventListener("change", add);
      return [rows, more];
    }
    if (key === "where") {
      const el = input("where", { ...free, placeholder: "Other cities, with commas", "aria-label": "Cities to work in" });
      const has = (c) => splitList(el.value).some((x) => x.toLowerCase() === c.toLowerCase());
      const tile = (text, on, press) => h("button", { type: "button", class: `su-tile${on() ? " on" : ""}`, onclick: (e) => { press(); e.currentTarget.classList.toggle("on", on()); saveHere(); } }, text);
      const list = h("div", { class: "su-tiles" }, tile("Remote", () => v.remote, () => { v.remote = !v.remote; }), ...SETUP_CITIES.slice(0, 8).map((c) => tile(c, () => has(c), () => {
        v.where = el.value = (has(c) ? splitList(el.value).filter((x) => x.toLowerCase() !== c.toLowerCase()) : [...splitList(el.value), c]).join(", ");
      })));
      el.addEventListener("input", (e) => { // typing a city lights its tile, instead of clearing them all
        e.stopPropagation();
        v.where = el.value;
        for (const b of [...list.children].slice(1)) b.classList.toggle("on", has(b.textContent));
        saveHere();
      });
      return [list, el];
    }
    if (key === "roles") return [input("roles", { placeholder: "e.g. React Developer", "aria-label": "Jobs you want" }), h("p", { class: "su-hint", text: "More than one? Separate them with commas." })];
    const tiles = (list, el, box, cls = "") => h("div", { class: `su-tiles${cls}` }, ...list.map(([text, value]) =>
      h("button", { type: "button", class: `su-tile${value !== null && v[key] === value ? " on" : ""}`, onclick: (e) => {
        if (value === null) { box.classList.remove("hidden"); el.value = ""; v[key] = ""; }
        else { el.value = value; v[key] = value; }
        for (const b of e.currentTarget.parentElement.children) b.classList.toggle("on", b === e.currentTarget);
        if (value === null) el.focus();
        else setTimeout(next, 180); // long enough to see the choice
      } }, text)));
    if (key === "email") {
      const el = input("email", { type: "email", autocomplete: "email", maxlength: "120", "aria-label": "Email for applications" });
      if (!next) { // the resume's address is in the box; the login's is one tap away
        const other = mails.find((m) => m !== v.email.toLowerCase());
        const swap = other && h("button", { type: "button", class: "link small su-swap", onclick: () => { el.value = v.email = other; swap.remove(); saveHere(); } }, `Use ${other} instead`);
        return [box(SETUP_ASK.email, el), swap].filter(Boolean);
      }
      if (mails.length < 2) return [el];
      el.classList.toggle("hidden", mails.includes(v.email.toLowerCase()));
      return [tiles([...mails.map((m) => [m, m]), ["Another email", null]], el, el, " one"), el];
    }
    if (key === "notice_period_days") {
      const el = input("notice_period_days", { ...free, type: "number", min: "0", max: "365", step: "1", inputmode: "numeric", placeholder: "Days, e.g. 45", "aria-label": "Notice period in days" });
      el.classList.toggle("hidden", !v.notice_period_days || JOIN_IN.some(([, n]) => n === v.notice_period_days));
      return [tiles(JOIN_IN, el, el), el];
    }
    if (key === "city") {
      const el = input("city", { autocomplete: "address-level2", placeholder: "Type your city", "aria-label": "City" });
      return [el, tiles(SETUP_CITIES.map((c) => [c, c]), el, el)];
    }
    const years = [["Fresher", "0"], ["1 year", "1"], ...["2", "3", "4", "5", "6", "7"].map((n) => [`${n} years`, n]), ["Other", null]];
    const el = input("experience_years", { type: "number", min: "0", max: "60", step: "0.1", inputmode: "decimal", placeholder: "e.g. 8.5", "aria-label": "Total years of experience" });
    el.classList.toggle("hidden", !v.experience_years || years.some(([, n]) => n === v.experience_years));
    return [tiles(years, el, el), el];
  };

  let saveHere = () => {};
  let livesIn = v.city;
  const show = (at, back = null) => { // back = the check screen opened this one to change an answer
    const end = todo().length;
    saveHere = () => save(back === null ? at : end);
    saveHere();
    err.replaceChildren();
    if (at >= end && back === null) return showCheck();
    const page = back ? null : todo()[at];
    const keys = back ? [back] : page.keys;
    const steps = keys.map(stepOf);
    const step = steps.length === 1 ? steps[0] : { ...page, opt: true, known: () => true }; // several: the screen's own title
    const go = h("button", { class: "pri-btn su-go", type: "submit" }, ...(back ? ["Done"] : ["Next", icon("arrow-right")]));
    const prev = back || at > 0 ? h("button", { class: "su-back", type: "button", "aria-label": "Back", onclick: () => show(back ? end : at - 1) }, icon("arrow-left")) : null;
    const form = withFieldTips(h("form", { class: "su-form" },
      ...setupHead(back ? total() : at + (edit ? 1 : 2), total(), step.title, step.sub),
      h("div", { class: "su-boxes" }, ...steps.map((s) => h("div", { class: "su-part" }, ...boxesOf(s.key, steps.length > 1 ? null : () => form.isConnected && form.requestSubmit()))),
        step.opt && !step.known(v) ? h("p", { class: "su-hint", text: step.key === "where" ? "Leave it empty for all of India." : "Can stay empty. We ask when a form needs it." }) : null),
      h("div", { class: "su-foot" }, prev, go)));
    form.addEventListener("input", (e) => {
      if (e.target.name in v) v[e.target.name] = e.target.value;
      for (const b of e.target.closest(".su-part").querySelectorAll(".su-tile.on")) b.classList.remove("on");
      saveHere();
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      for (const el of form.querySelectorAll("input[name]")) { v[el.name] = el.value.trim(); if (el.required && steps.length === 1) el.classList.remove("hidden"); }
      // Another city: the old one's state and PIN code would go on forms next to it.
      if (keys.includes("city") && v.city.toLowerCase() !== livesIn.toLowerCase()) {
        if (livesIn) v.address_line = v.state = v.postal_code = "";
        livesIn = v.city;
      }
      const bad = steps.findIndex((s) => !s.opt && !s.known(v));
      if (bad >= 0) { // only spaces or commas typed: the browser's own check lets that through
        const el = form.querySelectorAll(".su-part")[bad].querySelector("input[name]");
        el.classList.remove("hidden");
        el.value = "";
        return void setTimeout(() => form.requestSubmit(), 0); // inside its own submit event the browser ignores it
      }
      show(back ? todo().length : at + 1);
    };
    // A required box that is hidden (no year picked yet) can't show its message: open it when Next is pressed.
    go.addEventListener("click", () => { for (const el of form.querySelectorAll("input.hidden")) if (el.required && !el.value) el.classList.remove("hidden"); });
    mountView(setupScreen(form));
    scrollMainTop();
    if (!form.querySelector(".su-tile")) form.querySelector("input[name]")?.focus({ preventScroll: true });
  };

  const showCheck = () => {
    const end = todo().length;
    const left = SETUP_STEPS.find((s) => !s.opt && !s.known(v)); // a draft from before, or an answer emptied since
    if (left) return show(end, left.key);
    const go = h("button", { class: "pri-btn su-go", type: "button" }, icon("circle-check"), edit ? "Save" : "Yes, start");
    const replace = h("button", { class: "link small", type: "button", onclick: () => fileIn.click() }, "Use another resume");
    fileIn.addEventListener("change", () => { send(fileIn.files?.[0], replace); fileIn.value = ""; }, { once: true });
    go.addEventListener("click", () => act(go, "Saving…", async () => {
      const { roles, where, remote, skill_years, ...own } = v;
      const next = JSON.parse(JSON.stringify(cfg));
      const had = (next.search?.skills || []).map((s) => s.toLowerCase());
      next.search = { ...(next.search || {}), keywords: splitList(roles), locations: splitList(where), remote_ok: remote,
        skills: [...(next.search?.skills || []), ...skill_years.filter((s) => s.years !== "" && !had.includes(s.skill.toLowerCase())).map((s) => s.skill)] };
      next.profile = { ...(next.profile || {}), experience_years: Number(own.experience_years), name: [own.first_name, own.last_name].filter(Boolean).join(" ") };
      if (own.expected_ctc_lpa !== "") next.profile.min_salary_lpa = Number(own.expected_ctc_lpa); // as the website does
      if (!next.profile.past_companies?.length) next.profile.past_companies = (ap.suggested_past_companies || []).slice(0, 5);
      const filled = skill_years.filter((s) => s.years !== "").map((s) => ({ skill: s.skill, years: Number(s.years) }));
      const res = await api("/api/apply/profile", { method: "PUT", body: { ...known, ...own, skill_years: filled } }); // first: it is the one that can be refused
      await api("/api/config", { method: "PUT", body: next });
      const open = state.applySession?.payload; // "Fill again" on the form that is open uses the new answers
      if (open?.profile) for (const [k, x] of Object.entries(res.profile || {})) if (x !== "" && x !== null) open.profile[k] = x;
      await keep(SETUP_DRAFT, null);
      state.settingsData = null;
      state.matchProfile = null;
      state.searchPlan = undefined;
      if (state.apply) state.apply.profile = undefined;
      state.me = await api("/api/auth/me");
      toast(edit ? (open && !state.applySession.submitted ? "Saved. Press Fill again to update the form." : "Saved. Forms fill with these details.") : "All set. Your forms fill with these details.");
      if (edit) closeDetails();
      else if (gated(state.me)) after();
      else { // the sites right after the details (alerts.js; user, 2026-12-31), the first search runs meanwhile
        state.settingUp = false;
        state.portalsFrom = state.view === "tab" ? "tab" : "daily";
        setView("portals");
        firstSearch();
      }
    }, err));
    mountView(setupScreen(
      ...setupHead(total(), total(), "Is this right?", "Company forms are filled with exactly this. Tap a line to change it."),
      h("div", { class: "su-list" }, ...SETUP_STEPS.filter(fits).map((s) => {
        const text = s.show ? s.show(v) : v[s.key];
        return h("button", { class: "su-row", type: "button", onclick: () => show(end, s.key) },
          h("span", { class: "min0 grow" }, h("small", { text: s.label }), text ? h("b", { text }) : h("b", { class: "none", text: "Not added" })), icon(text ? "pencil" : "plus"));
      })),
      edit ? null : h("div", { class: "su-under" }, replace), fileIn, err,
      h("div", { class: "su-foot stay" }, end ? h("button", { class: "su-back", type: "button", "aria-label": "Back", onclick: () => show(end - 1) }, icon("arrow-left")) : null, go), edit ? null : setupOut()));
    scrollMainTop();
  };
  show(mine ? Math.min(mine.at, todo().length) : 0);
}

/* ---- the account must verify its mobile number before the app works: a 6-digit SMS code, typed here
   (backend agent/sms_otp.py). `skippable` = joined before phone checks or opened from Settings/Daily. */
function clearVerifyPhone() {
  state.verifyingPhone = false;
}

function renderVerifyPhone(skippable = false) {
  clearVerifyPhone();
  state.verifyingPhone = true;
  const err = h("div");
  const box = h("div");
  const deadline = skippable && state.me.phone_prompt && state.me.phone_prompt.deadline;
  const parsedDeadline = deadline ? new Date(deadline) : null;
  const by = parsedDeadline && !Number.isNaN(parsedDeadline.getTime())
    ? parsedDeadline.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
    : null;

  const askNumber = (prefill = "") => {
    clearFormError(err);
    const num = h("input", { type: "tel", inputmode: "numeric", autocomplete: "tel-national", maxlength: "14", placeholder: "98765 43210", value: prefill, required: true });
    const go = h("button", { class: "pri-btn full lg", type: "submit" }, "Continue");
    const form = h("form", { class: "au-form" }, h("label", { class: "field" }, h("span", null, "Mobile number (+91)"), num), err, go);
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
    const num = h("input", { type: "tel", inputmode: "numeric", autocomplete: "tel-national", maxlength: "14", value: raw, required: true });
    const field = codeField(wait, (again) => authAct(again, "Sending\u2026", async () => {
      const r = await api("/api/auth/phone/send", { method: "POST", body: { phone: raw } });
      askCode(r.phone, r.resend_in || 30, raw, r.channel || channel);
    }, err));
    const more = h("div", { class: "au-more" }, field.row);
    const go = h("button", { class: "pri-btn full lg", type: "submit" }, "Continue");
    num.addEventListener("input", () => { more.classList.toggle("hidden", num.value.trim() !== raw); }); // another number: its own code first
    const viaTxt = channel === "whatsapp" ? " on WhatsApp" : "";
    const form = h("form", { class: "au-form" }, h("label", { class: "field" }, h("span", null, "Mobile number (+91)"), num), more, err, go,
      h("p", { class: "au-terms" }, `We sent the code${viaTxt} to `, h("b", { text: masked }), "."));
    form.onsubmit = (e) => {
      e.preventDefault();
      const now = num.value.trim();
      if (now !== raw) {
        return authAct(go, "Sending\u2026", async () => {
          const r = await api("/api/auth/phone/send", { method: "POST", body: { phone: now } });
          askCode(r.phone, r.resend_in || 30, now, r.channel || channel);
        }, err);
      }
      const cleaned = field.digits();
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
    clearFormError(err);
    setTimeout(() => field.code.focus(), 0);
  };

  askNumber();
  const exitLabel = state.me.phone_prompt ? "Skip for now" : "Back";
  const secondaryAction = skippable
    ? h("button", { class: "link", type: "button", onclick: () => { clearVerifyPhone(); state.phoneSkipped = true; maybeOpenOnboarding(); render(); } }, exitLabel)
    : h("button", { class: "link", type: "button", onclick: logOut }, "Log out");
  const viaInit = state.me?.phone_otp_channel === "whatsapp" ? "on WhatsApp" : "by SMS";
  mountView(authBrand(), h("section", { class: "au-main" },
    authHead("Verify your mobile number", (by ? `Please verify by ${by}. ` : "") + `We\u2019ll send a 6-digit code ${viaInit}. We never share your number.`),
    box, h("p", { class: "au-foot" }, secondaryAction)));
}

/* The look of every logged-out and code screen (user picked "A", 2026-12-28): a dark top like the intro's, with a small
   example job and the slogan, and the form on a light sheet that runs to the bottom. The example makes way when the
   password box opens or the window is short (ui.css), so nothing needs scrolling. */
function authBrand() {
  return h("section", { class: "au-brand" }, authRibbon(),
    h("h2", null, "Don\u2019t get ", h("s", { class: "au-word", text: "applied" }), ",", h("br"), "get ", h("span", { class: "au-word", text: "shortlisted." })), // the brand slogan, as on the home page
    h("div", { class: "au-show", "aria-hidden": "true" },
      h("div", { class: "au-show-top" }, h("span", { text: "Best match today" }), h("span", { text: "Example" })),
      h("div", { class: "au-job" }, h("span", { class: "au-word au-num", text: "92" }),
        h("span", { class: "au-job-t" }, h("b", { text: "Senior Frontend Engineer" }), h("small", { text: "Northwind Labs \u00b7 Bengaluru" }))),
      h("div", { class: "au-done" }, h("span", null, icon("check"), "Resume ready"), h("span", null, icon("check"), "Form filled"))));
}
/* The two lines of light behind it, the same as on the website's Join page (AuthForm.tsx Ribbon). */
function authRibbon() {
  const el = (tag, attrs, ...kids) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
  const lines = ["M0 134 C 70 134 110 178 180 188 S 270 170 312 104 S 356 56 380 50", "M0 182 C 60 168 110 174 170 190 S 270 190 318 126 S 364 96 380 92"];
  return el("svg", { class: "au-ribbon", viewBox: "0 0 380 336", preserveAspectRatio: "none", "aria-hidden": "true" },
    el("defs", {}, el("linearGradient", { id: "au-line", x1: "0", x2: "1" }, ...[["0", "a", ".6"], [".5", "a", "1"], ["1", "b", "1"]].map(([offset, c, o]) => el("stop", { offset, class: `au-stop-${c}`, "stop-opacity": o }))),
      el("filter", { id: "au-soft", x: "-10%", y: "-40%", width: "120%", height: "180%" }, el("feGaussianBlur", { stdDeviation: "6" }))),
    ...lines.flatMap((d) => [el("path", { d, "stroke-width": "7", opacity: ".45", filter: "url(#au-soft)" }), el("path", { d, "stroke-width": "1.4", opacity: ".85", "vector-effect": "non-scaling-stroke" })]));
}
const authHead = (title, text) => h("div", { class: "au-head" }, h("h3", { text: title }), text ? h("p", { text }) : null);

/* The code box, and "Send again" at the right of its label, where the password box has "Forgot password?". */
function codeField(wait, onAgain) {
  const code = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "7", placeholder: "Enter the code" });
  const again = h("button", { class: "au-forgot", type: "button" });
  let left = wait;
  const tick = () => {
    again.disabled = left > 0;
    again.textContent = left > 0 ? `Send again in 0:${String(left).padStart(2, "0")}` : "Send again";
    if (--left < 0) clearInterval(timer);
  };
  const timer = setInterval(() => (again.isConnected ? tick() : clearInterval(timer)), 1000);
  tick();
  again.onclick = (e) => { e.preventDefault(); onAgain(again); };
  const row = h("label", { class: "field au-pass" }, h("span", { class: "au-lab" }, h("span", { text: "6-digit code" }), again), code);
  return { row, code, digits: () => code.value.replace(/\D/g, "") };
}

/* ---- the account must confirm its email before the app works: the 6-digit code from the email, typed here (backend
   agent/email_otp.py). Still the "Join ApplyAlter" screen: the code box opens where the password box was, and the
   address is locked once a code went to it. "Change" swaps the two: only the email box, no code box, until a new code is
   sent (same account) or the user goes back (user, 2026-12-28). */
function renderVerifyEmail(force) {
  if (!force && $("main").querySelector(".ve-box")) return; // never over a code being typed
  const err = h("div");
  const email = h("input", { type: "email", autocomplete: "email", maxlength: "254", required: true, value: state.me.email });
  const more = h("div", { class: "au-more" });
  const note = h("p", { class: "au-terms" });
  const go = h("button", { class: "pri-btn full lg", type: "submit" }, "Continue");
  const address = h("b", { text: state.me.email, title: state.me.email });
  const sent = h("div", { class: "ve-sent" }, icon("mail"),
    h("span", null, h("small", { text: "Code sent to" }), address),
    h("button", { type: "button", onclick: () => edit(true) }, "Change"));
  const change = h("label", { class: "field hidden" },
    h("span", { class: "au-lab" }, h("span", { text: "New email" }), h("button", { class: "au-forgot", type: "button", onclick: (e) => { e.preventDefault(); edit(false); } }, "Cancel")), email);
  const form = withFieldTips(h("form", { class: "au-form ve-box" }, sent, change, more, err, go));
  let editing = false;
  const edit = (on) => {
    editing = on;
    clearFormError(err);
    for (const el of [sent, more, note]) el.classList.toggle("hidden", on);
    change.classList.toggle("hidden", !on);
    go.textContent = on ? "Send code" : "Continue";
    email.value = state.me.email;
    if (on) email.select();
    else field?.code.focus();
  };
  const typed = () => email.value.trim();
  let field = null;
  let asked = ""; // the address we asked "did you mean" about: sent again, it counts as right
  const watch = async (mine) => { // the email came back: say so instead of letting them wait
    for (let i = 0; i < 20; i++) {
      await sleep(6000);
      if (!form.isConnected || field !== mine) return;
      const s = document.hidden ? null : await api("/api/auth/email-otp/status").catch(() => null);
      if (field !== mine) return;
      if (s?.state === "bounced") return void note.replaceChildren("This address didn\u2019t work, so the code came back. Press Change to correct it.");
      if (s?.state === "failed") return void note.replaceChildren("We couldn\u2019t send your code. Please try again in a minute.");
    }
  };
  const openCode = (wait) => {
    clearFormError(err);
    field = codeField(wait, (again) => authAct(again, "Sending\u2026", async () => {
      const r = await api("/api/auth/email-otp/send", { method: "POST", body: {} });
      if (r.already_verified) return void start();
      openCode(r.resend_in || 30);
    }, err));
    field.code.addEventListener("input", () => { if (field.digits().length === 6 && !go.disabled) check(); });
    note.textContent = "No code after a minute? Look in your spam folder.";
    more.replaceChildren(field.row);
    watch(field);
    const { code } = field;
    setTimeout(() => code.focus(), 0);
  };
  const check = () => authAct(go, "Checking\u2026", async () => {
    const r = await api("/api/auth/email-otp/verify", { method: "POST", body: { code: field.digits() } });
    state.me = r.user;
    form.remove();
    toast("Email confirmed.");
    await start();
  }, err);
  form.onsubmit = (e) => {
    e.preventDefault();
    const to = typed();
    if (editing && to === state.me.email) return edit(false); // nothing changed: its code still works
    if (!editing) return field.digits().length === 6 ? check() : showFormError(err, "Enter the 6-digit code we sent to your email.");
    authAct(go, "Sending\u2026", async () => {
      try {
        const r = await api("/api/auth/email-otp/change", { method: "POST", body: { email: to, email_sure: asked === to } });
        state.me.email = r.email;
        address.textContent = address.title = r.email;
        rememberLoginEmail(r.email);
        edit(false);
        openCode(r.resend_in || 30);
      } catch (x) {
        if (/did you mean/i.test(x.message)) asked = to;
        throw x;
      }
    }, err).then(() => { go.textContent = editing ? "Send code" : "Continue"; }); // authAct puts the old words back
  };
  openCode(30);
  // Opened again later: a code that still works stays, an old one is replaced.
  api("/api/auth/email-otp/send", { method: "POST", body: { keep: true } }).then((r) => { if (r.already_verified) start(); }, () => {});
  mountView(authBrand(), h("section", { class: "au-main" },
    authHead("Join ApplyAlter"), form, note,
    h("p", { class: "au-foot" }, "Not you? ", h("button", { class: "link", type: "button", onclick: logOut }, "Log out"))));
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
   a full-panel screen says what ApplyAlter is (3 cards to swipe), then "Get started" opens the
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
  const go = () => {
    markIntroSeen();
    state.authMode = "login";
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
      h("div", { class: "in-brand" }, h("img", { src: logoSrc, alt: "" }), h("span", { text: "ApplyAlter" }))),
    h("h2", { id: "intro-heading" }, "Don\u2019t get ", h("s", { text: "applied" }), ",", h("br"), "get shortlisted."), // the brand slogan, as on the home page
    h("p", { class: "in-sub", text: "Your AI-powered job assistant, right beside every job post." }),
    track,
    h("div", { class: "in-dots" }, ...dots),
    h("div", { class: "in-foot" },
      h("button", { type: "button", class: "in-cta", onclick: go }, "Get started", icon("arrow-right"))));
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
    authBrand(),
    h("section", { class: "au-main" },
      authForm()), // logged in on the website instead? Coming back to this tab checks by itself (visibilitychange)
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
    if (closeLogin) await Promise.all([tourDue(), chrome.tabs.remove(loginTab.id).catch(() => {})]);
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
  if (/already exists|valid email|receive mail|did you mean/i.test(msg)) return 'input[type="email"]';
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
  const meant = msg.match(/did you mean (\S+@\S+?)\?/i)?.[1];
  const words = /incorrect email or password/i.test(msg)
    ? [h("b", { text: "Wrong password" }), "Try again or ", jump("reset your password", "forgot")]
    : /account with this email already exists/i.test(msg)
      ? [h("b", { text: "You already have an account" }), jump("Log in", "login"), " with this email"]
      : meant
        ? [h("b", { text: /receive mail/i.test(msg) ? "This email address doesn’t work" : "Check your email" }), "Did you mean ",
          h("button", { class: "au-err-link", type: "button", onclick: () => { form.querySelector('input[type="email"]').value = meant; clearFormError(spot); } }, meant), "?",
          /receive mail/i.test(msg) ? null : " If yours is right, press the button again."]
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
  await tourDue();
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
  if ((v.rangeOverflow && input.dataset.over) || (v.patternMismatch && input.dataset.bad)) return (v.rangeOverflow ? input.dataset.over : input.dataset.bad).split("|");
  if (v.patternMismatch && input.type === "tel") return ["Add the full number", "All 10 digits"];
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
    const back = h("button", { class: "au-back", type: "button", onclick: () => swap("login") }, icon("arrow-left"), "Back");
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
        h("button", { class: "pri-btn full lg", type: "button", onclick: () => swap("login") }, "Back"),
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
    const go = h("button", { class: "pri-btn full lg", type: "submit" }, "Continue");
    form = withFieldTips(h("form", { class: "au-form" }, codeRow, err, go));
    form.onsubmit = (e) => {
      e.preventDefault();
      authAct(go, "Checking…", async () => signedIn(await authPost("/api/auth/mfa/verify", { mfa_token: mfaToken, code: code.value.trim() }), false), err);
    };
    wrap.className = "au-wrap";
    wrap.replaceChildren(authHead("One more step", "Your account asks for a code too."), form,
      h("p", { class: "au-swap" }, h("button", { class: "link", type: "button", onclick: () => swap("login") }, "Back")));
    setTimeout(() => code.focus(), 0);
    return wrap;
  }
  // One screen for everybody (user, 2026-12-28), same as the website: it never turns into a "log in" or a "create account"
  // screen. After the email the password box opens under it and everything else stays where it is.
  const legalLinks = () => [link(`${b}/terms`, "Terms of Service", "au-tlink"), " and ", link(`${b}/privacy`, "Privacy Policy", "au-tlink")];
  const terms = h("input", { type: "checkbox", name: "terms", required: true });
  const termsRow = h("label", { class: "au-agree" }, terms, h("span", null, "I agree to the ", ...legalLinks()));
  const termsTicked = () => chrome.storage.local.set({ [TERMS_TICKED_KEY]: true }).catch(() => {});
  // One button per provider with its logo. They sign in on the website in a new tab next to this one; signInInTab
  // brings the user back here when it's done.
  const under = h("p", { class: "au-terms hidden" }, "Continuing with Google means you agree to these too."); // Google makes an account without the box above: this line covers it
  const providers = () => {
    const box = h("div", { class: "au-oauth" });
    fetch(`${b}/api/auth/oauth/providers`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { providers: [] }))
      .then((d) => {
        const ps = d.providers || [];
        if (!ps.length) return;
        box.replaceChildren(
          ...ps.map((p) => {
            const href = safeUrl(`${b}/api/auth/oauth/${encodeURIComponent(p.id)}/start?next=${encodeURIComponent(SIGNED_IN_PATH)}`);
            return h("a", {
              class: "au-prov", "data-oauth": p.id, href, target: "_blank", rel: "noopener noreferrer",
              onclick: (e) => { e.preventDefault(); signInInTab(href); },
            }, providerLogo(p.id), `Continue with ${p.name}`);
          }),
          h("div", { class: "au-or" }, h("span"), "or continue with email", h("span")));
        under.classList.remove("hidden");
      })
      .catch(() => {});
    return box;
  };
  const email = h("input", { type: "email", autocomplete: "email", maxlength: "254", required: true, placeholder: "you@example.com", value: state.forgotEmail || null });
  const more = h("div", { class: "au-more" }); // what this address needs: a password box, or "use Google"
  let account = null; // null = the address isn't checked yet
  let pass = null;
  let fresh = false; // ticked now, not kept from an earlier log-in
  let asked = ""; // the address we asked "did you mean" about: sent again, it counts as right
  terms.addEventListener("change", () => { fresh = terms.checked; });
  chrome.storage.local.get([TERMS_TICKED_KEY, LOGIN_EMAIL_KEY]).then((v) => {
    if (v?.[TERMS_TICKED_KEY] && !account) terms.checked = true;
    const last = v?.[LOGIN_EMAIL_KEY];
    if (typeof last === "string" && last && !email.value) email.value = last; // never over what the user already typed
  }, () => {});
  const need = (kind) => {
    account = kind;
    pass = null;
    if (!kind) return more.replaceChildren();
    const toForgot = (e) => { e.preventDefault(); state.forgotEmail = email.value.trim(); swap("forgot"); };
    if (kind === "google") {
      return more.replaceChildren(h("p", { class: "au-note", role: "status" }, "This email signs in with Google, no password needed. ",
        h("button", { class: "link", type: "button", onclick: toForgot }, "Set a password")));
    }
    const isNew = kind === "new";
    pass = h("input", { type: "password", autocomplete: isNew ? "new-password" : "current-password", minlength: isNew ? "8" : null, maxlength: "200", required: true, placeholder: isNew ? "8 or more characters" : "Enter your password" });
    const eye = h("button", { class: "au-eye", type: "button", "aria-label": "Show password" }, icon("eye"));
    eye.addEventListener("click", () => {
      const show = pass.type === "password";
      pass.type = show ? "text" : "password";
      eye.setAttribute("aria-label", show ? "Hide password" : "Show password");
      eye.replaceChildren(icon(show ? "eye-off" : "eye"));
    });
    more.replaceChildren(h("label", { class: "field au-pass" },
      h("span", { class: "au-lab" }, h("span", { text: isNew ? "Choose a password" : "Password" }), isNew ? null : h("button", { class: "au-forgot", type: "button", onclick: toForgot }, "Forgot password?")),
      h("div", { class: "au-pw" }, pass, eye)));
    // A new account needs its own yes: a tick kept from an earlier log-in in this browser isn't one.
    if (isNew && !fresh) terms.checked = false;
    pass.focus();
  };
  email.addEventListener("input", () => { if (account) need(null); }); // another address: what it needs is asked again
  const go = h("button", { class: "pri-btn full lg", type: "submit" }, "Continue", icon("arrow-right"));
  form = withFieldTips(h("form", { class: "au-form" }, h("label", { class: "field" }, h("span", null, "Email"), email), more, err, termsRow, go));
  form.onsubmit = (e) => {
    e.preventDefault();
    const to = email.value.trim();
    if (account === "google") return wrap.querySelector('[data-oauth="google"]')?.click();
    email.readOnly = true; // the answer is about this address
    authAct(go, "One moment…", async () => {
      try {
        if (!account) return need((await authPost("/api/auth/email-check", { email: to, email_sure: asked === to })).account);
        if (account === "new") {
          const r = await authPost("/api/auth/signup", { email: to, password: pass.value, terms: true, email_sure: true }); // asked before
          rememberLoginEmail(to);
          termsTicked();
          return await signedIn(r, true);
        }
        const r = await authPost("/api/auth/login", { email: to, password: pass.value });
        rememberLoginEmail(to); // the password was right: worth filling in next time, even before the 2-step code
        termsTicked();
        if (r.mfa_required) return wrap.replaceWith(authForm("mfa", r.mfa_token));
        return await signedIn(r, false);
      } catch (x) {
        if (x instanceof ApiError && !x.ours) {
          if (/did you mean/i.test(x.message)) asked = to;
          if (authBadField(x.message) === 'input[type="email"]') need(null); // about the address: ask again after it's corrected
        }
        throw x;
      } finally {
        email.readOnly = false;
      }
    }, err);
  };
  wrap.className = "au-wrap";
  wrap.replaceChildren(authHead("Join ApplyAlter", "Create an account or sign in to get started"), providers(), form, under); // as on the website: Google first (user, 2026-12-31)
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
  const retry = h("button", { class: "jp-btn", type: "button" }, "Try again");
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

  const more = off ? null : h("div", { class: "msg-links" },
    h("button", {
      type: "button",
      class: "cl-link",
      onclick: () =>
        openExtSheet("Report problem", (box) => {
          const r = reportButton(MSG.busy, closeExtSheet);
          box.append(r);
          r.querySelector("button")?.click();
        }),
    }, "Report this"),
    h("a", { class: "cl-link", href: safeUrl(`${state.baseUrl}/status`), target: "_blank", rel: "noopener noreferrer" }, "Is it down for everyone?"));
  mount(bigMessage(off ? "wifi-off" : "cloud-off", off ? "You're offline" : "ApplyAlter isn't answering",
    off ? "Check your internet. Your jobs and resumes are safe in your account." : "Our server is busy. Nothing is lost, your jobs and resumes are safe.",
    retry, count, more));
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
  if (needsSetup()) return state.me.phone_prompt && !state.phoneSkipped ? renderVerifyPhone(true) : renderSetup();
  if (state.view === "details") return renderSetup();
  if (state.settingUp) { // just finished, here or on the website: open the panel properly
    state.settingUp = false;
    state.view = "tab";
    return void start();
  }
  if (state.view === "me") return renderMe(); // account and log out stay reachable
  // joined before phone checks: asked once per panel session, skippable until the deadline
  if (state.me.phone_prompt && !state.phoneSkipped && state.view !== "me") return renderVerifyPhone(true);
  if (state.view === "connect") return renderConnect();
  if (state.view === "follow") return renderFollow();
  if (state.view === "mail") return renderMail();
  if (state.view === "update") return renderUpdate();
  if (state.view === "portals") return renderPortals();
  if (state.view === "daily") return renderHome();
  if (state.view === "jobs") return renderJobs();
  if (state.view === "resume") return renderResume();
  if (state.view === "settings") return renderSettings();
  if (state.view === "profile") return renderProfileHub();
  if (state.job) return renderJob();
  const portal = profilePortal(state.page && state.page.tabUrl);
  if (portal) return renderProfile(portal);
  if (!looksLikeJob(state.page)) return renderHome();
  return renderForm();
}

/* A centred message with an icon: empty lists, errors, sign-in. */
function emptyState(ic, title, text, ...actions) {
  return h("section", { class: "card empty" }, ...messageParts(ic, title, text, actions));
}
/* A whole view that couldn't open: what happened, one line, one button. No box around it. */
function bigMessage(ic, title, text, ...actions) {
  return h("section", { class: "empty msg" }, ...messageParts(ic, title, text, actions));
}
function messageParts(ic, title, text, actions) {
  const list = actions.filter(Boolean);
  return [
    h("span", { class: "empty-ic" }, icon(ic)),
    h("h2", { class: "empty-title", text: title }),
    text ? h("p", { class: "empty-text", text }) : null,
    list.length ? h("div", { class: "empty-actions" }, ...list) : null,
  ];
}

/* Skills the "Quick look" knows, as [shown name, pattern]. A free, rough check (no AI): which of these the job
   names, and which of those the user's main resume has. */
const QL_SKILLS = [
  ["JavaScript", "javascript|(?<![.\\w])js\\b"], ["TypeScript", "typescript"], ["React", "react(\\.js|js)?(?!\\s*native)"], ["React Native", "react\\s*native"], ["Next.js", "next\\.?js"],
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
  await act(btn, "Saving…", async () => {
    const res = await api("/api/jobs/manual", {
      method: "POST",
      body: { ...payload, score },
    });
    upsertSavedJobCache(res.job);
    await loadJob(res.job.id);
    const unscored = score && !res.duplicate && !res.scored;
    state.tab = "match";
    if (state.searchTracker.active) runSearchHighlight(false);
    render();
    toast(res.duplicate ? "Already in ApplyAlter. Opened it." : res.scored ? "Saved and scored" : "Saved for later");
    if (unscored && res.note) {
      const why = res.note.replace(/^Saved\.\s*/, "");
      if (res.no_sparks || /\bsparks?\b.*\byou have\b/i.test(why)) needSparks(why);
      else if (/^Scoring failed/i.test(why)) showErrorModal(MSG.busy, "Saved, but couldn't check your fit", true, "error");
      else showErrorModal(why, "Saved, but not checked yet", false, "warning");
    }
  }, errorSpot);
}

async function tailorManualJob(btn, errorSpot) {
  const payload = readManualJobForm(errorSpot);
  if (!payload) return;
  let made = null;
  await act(btn, "Saving…", async () => {
    const res = await api("/api/jobs/manual", { method: "POST", body: { ...payload, score: false } });
    upsertSavedJobCache(res.job);
    await loadJob(res.job.id);
    if (state.searchTracker.active) runSearchHighlight(false);
    state.view = "tab";
    state.tab = "resume";
    made = state.job;
  }, errorSpot);
  if (!made) return;
  renderJob();
  if (!made.tailored_resume) startResumeTailor(made);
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
  sheetClosed(); // another sheet takes the place of the one that waited for an answer
  $("sheet-title").textContent = title;
  const body = $("sheet-body");
  body.replaceChildren();
  buildFn(body);
  ov.classList.remove("hidden");
}

function closeExtSheet() {
  $("sheet-overlay")?.classList.add("hidden");
  sheetClosed();
}
/* A sheet that asks something hears once that it was closed (state.onSheetClose, set after it opened). */
function sheetClosed() {
  const tell = state.onSheetClose;
  state.onSheetClose = null;
  tell?.();
}

/* A ⋯ button that opens a small menu. Items: {icon, label, onclick | href}, or "-" for a divider. */
function menuButton(label, items, face = null) {
  const wrap = h("div", { class: "menu-wrap" });
  const btn = h("button", { class: face ? "sec-btn" : "icon-btn", type: "button", title: label, "aria-label": label, "aria-haspopup": "menu", "aria-expanded": "false" }, ...(face || [icon("ellipsis")]));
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
        if (key === "applied" && isOpenJob(j.id)) return void jobDone(state.job, { undo }); // finish.js: this one is done, the next one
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
      if (state.reqs === rq && state.job?.id === jobId && state.tab === "fit") renderJob();
    });
  return rq;
}

function matchTab() {
  const j = state.job;
  const wrap = h("div", { class: "stack fr" });
  const err = h("div");

  // The report is checked against the main resume (plus Skill Bank answers), as on the platform, so the score here
  // is the main resume's too.

  const rq = state.reqs && state.reqs.jobId === j.id ? state.reqs : loadRequirements(j.id);
  const view = rq.view;

  if (j.reason) wrap.append(h("p", { class: "fr-say", text: j.reason }));

  const toFix = () => {
    state.tab = "resume";
    if (j.tailored_resume) {
      const t = state.tailor || (state.tailor = freshTailor());
      t.view = "resume";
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
        .finally(() => { rq.answering = null; if (state.reqs === rq && state.tab === "fit") renderJob(); });
    };
    const busy = (r) => rq.answering === r.id;
    const disabled = !!rq.answering;

    const status = (r) =>
      r.state === "found" ? ["ok", "In resume"]
        : r.state === "confirmed" ? ["ok", "You confirmed"]
          : r.state === "no" ? ["no", "Missing"]
            : r.status === "related" ? ["q", "Close match"]
              : ["q", "Not shown"];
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


  return wrap;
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
    const preNote = !r && !fromScratch ? String(ts.preNote || "").trim() : "";
    const confirmations = preNote ? { custom_notes: preNote } : null; // the skills they said yes to are in their skill bank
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
        pdf = await tailoredPdf(j);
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
      if (state.job?.id === jobId && state.tab === "resume" && state.tailor?.strong === st && state.tailor.view === "stronger") renderJob();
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

/* ---- Apply: fill the application form on this page. Profile, saved answers and the resume are free; AI-written
   answers cost coins per answer. The user checks everything and submits it. */
const freshApply = () => ({ profile: undefined, scan: undefined, resume: null, cover: null, history: undefined });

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
      login: frames.some((f) => f.login), // a sign-in page between the form's pages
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


/* What the form holds right now, all frames together (applyForm's "review"). Nothing of it leaves the browser. */
async function reviewForm(s) {
  const tabId = await activeTabId();
  if (!tabId) return null;
  const { profile, history, jobLocation } = s.payload;
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: applyForm, args: ["review", { profile, history, jobLocation }] });
  const all = (what) => results.flatMap((r) => (r.result?.found ? r.result[what].map(({ ref, ...x }) => ({ ...x, key: `${r.frameId}|${ref}` })) : []));
  return { found: results.some((r) => r.result?.found), rows: all("rows"), empty: all("empty"), optional: all("optional") };
}

async function focusField(key) {
  const tabId = await activeTabId();
  if (!tabId) return;
  const [frameId, ref] = key.split("|");
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [Number(frameId)] }, func: applyForm, args: ["focus", { ref }] }).catch(() => {});
}

/* "You changed these on the form: update your details too?" Nothing changes unless the user says yes. */
async function offerProfile(changes) {
  while (globalThis.Swal?.isVisible()) await sleep(300); // after "This job is done"
  const yes = await confirmModal({ title: "Update your details too?", confirmText: "Yes, update", cancelText: "No",
    text: `You changed these on the form: ${changes.map((c) => `${c.label} is now ${c.value}`).join(", ")}. Next time every form gets them.` });
  if (!yes) return;
  await act(null, "", async () => {
    const r = await api("/api/apply/profile");
    const next = { ...r.profile };
    for (const c of changes) next[c.key] = c.value;
    await api("/api/apply/profile", { method: "PUT", body: next });
    if (state.apply) state.apply.profile = undefined;
    toast("Your details are updated");
  });
}

/* Answers the user gave on a submitted form: saved for next time (when they allow it). Gives how many. */
async function saveAnswers(appId) {
  const p = state.pendingAnswers[appId];
  delete state.pendingAnswers[appId];
  if (!p) return 0;
  if (p.changes && p.changes.length) {
    setTimeout(() => offerProfile(p.changes), 1200); // after the "Marked as applied" message
  }
  if (!p.answers || !p.answers.length) return 0;
  try {
    const r = await api(`/api/jobs/${p.jobId}/apply/remember`, { method: "POST", body: { items: p.answers.slice(0, 80) } });
    return r.saved || 0;
  } catch {
    return 0; // not important enough to interrupt the user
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
    if (r.changed && state.view === "tab") { state.tab = "match"; scrollMainTop(); }
    renderJob();
  }
  // One message, gone by itself: a bar on the page stayed there for nothing (user, 2026-12-28).
  const saved = await saveAnswers(appId);
  const more = saved ? ` ${saved} answer${saved === 1 ? "" : "s"} saved for next time.` : "";
  const undo = () => undoSubmitted().catch((e) => showErrorModal(userMessage(e)));
  if (r.changed && state.view === "tab" && isOpenJob(jobId)) return void jobDone(state.job, { more, undo });
  toast(`${r.changed ? "Marked as applied." : "Application saved in your history."}${more}`, r.changed ? undo : null);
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

function fmtWhen(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  } catch {
    return iso || "";
  }
}

/* The check before Submit: what is empty, what deserves a second look, and every answer as it stands on the page. It
   reads the form again by itself while it is open, so a box the user fills leaves the list. A press shows the box. */
/* What goes into the form: the resume and letter made for this job as soon as they exist, unless the user chose otherwise. */
const applyChoice = (j, a) => ({ resume: a.resume === "master" || !j.tailored_resume ? "master" : "tailored", cover: a.cover !== false && !!j.cover_letter });
const sameFile = (a, b) => !!a && !!b && a.name === b.name && a.b64.length === b.b64.length;

/* Fill the form on this page: the first time, again, or with a resume made since. */
async function fillThisForm() {
  const j = state.job;
  const a = state.apply;
  const s = state.applySession && state.applySession.jobId === j.id ? state.applySession : null;
  const pick = applyChoice(j, a);
  // Same form, same resume, not sent yet: fill again in the same application (no second record).
  if (s && !s.submitted && s.resume.kind === pick.resume && !!s.coverLetter === pick.cover) {
    await fillPass(s);
    renderJob();
    toast("Filled again. Check it, then press Submit on the page.");
    return;
  }
  const res = await api(`/api/jobs/${j.id}/apply/fill`, { method: "POST", body: { resume: pick.resume, page_url: state.page?.tabUrl || "", cover_letter: pick.cover } });
  if (!isOpenJob(j.id)) return; // the user went to another job meanwhile: its form gets nothing of this one
  const file = { name: res.resume.file_name, b64: res.resume.pdf_base64 };
  const before = s && !s.submitted ? s : null;
  const session = {
    appId: res.application_id,
    jobId: j.id,
    resume: res.resume,
    coverLetter: res.cover_letter,
    payload: {
      profile: res.profile,
      file,
      coverLetter: res.cover_letter ? { name: res.cover_letter.file_name, b64: res.cover_letter.pdf_base64, text: res.cover_letter.text } : null,
      history: res.history || null,
      jobLocation: res.location || "",
      appId: res.application_id,
      jobId: j.id,
    },
    filled: [],
    // Many forms take the file box away once they have the file: then the first resume is still the one in there.
    attached: !!before?.attached && sameFile(before.payload.file, file),
    oldResume: before?.attached && !sameFile(before.payload.file, file) ? before.resume.kind : before?.oldResume || "",
    resumeUpload: false,
    coverAttached: !!before?.coverAttached && !!res.cover_letter,
    coverUpload: false,
    follow: before?.follow,
    pageUrl: before?.pageUrl,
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
}

/* ---- Outreach */
const freshRo = (jobId) => ({ jobId, mode: "", notes: {}, emails: {} });
/* Everyone we know at this company: people the user knows first, then recruiters and managers, the likeliest to answer first (getready.js). */
function peopleOf(people, warm) {
  const res = people?.result;
  const tagged = (list, tag) => (list || []).map((p) => ({ ...p, tag, warm: false }));
  return [
    ...(warm?.groups || []).flatMap((g) => (g.people || []).map((p) => ({ ...p, tag: g.kind === "college" ? "Alumni" : "Ex-colleague", warm: true }))),
    ...(res ? [...tagged(res.recruiters, "Recruiter"), ...tagged(res.managers, "Manager")].sort(byLevel) : []),
  ];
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

function linkedinSearch(company, words) {
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${words} ${company}`)}`;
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
/* ---- The four tabs at the bottom: Home | Tracker | Resume | Account (user, 2026-12-28). An open job has none: its page
   is one task with one button, and the arrow on top leads back. */
const TAB_OF_VIEW = { tab: "daily", daily: "daily", jobs: "jobs", resume: "resume" };
const DAILY_SEEN_KEY = "applyalterDailySeen";

function renderTabbar() {
  updateHeader();
  const bar = $("tabbar");
  if (!bar) return;
  const on = !!(state.me && !gated(state.me) && (!(onJobPage() || ["connect", "follow", "mail", "update", "portals"].includes(state.view)) || state.tourStep != null));
  bar.classList.toggle("hidden", !on);
  document.body.classList.toggle("has-tabbar", on);
  const here = TAB_OF_VIEW[state.view] || "me";
  for (const b of bar.querySelectorAll("[data-view]")) {
    if (b.dataset.view === here) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
}

/* A company's letter tile: always the same soft colour for the same name (redesign, user 2026-12-28). */
function letterTile(name, cls = "") {
  const s = String(name || "J").trim() || "J";
  const tone = [...s].reduce((n, c) => n + c.codePointAt(0), 0) % 5;
  return h("span", { class: `lt lt-${tone}${cls ? ` ${cls}` : ""}`, "aria-hidden": "true", text: s.charAt(0).toUpperCase() });
}

/* The balance as a small chip; a press opens the Sparks sheet. */
function sparksChip(words = true) {
  const n = state.me?.coins;
  if (typeof n !== "number") return null;
  return h("button", { type: "button", class: "sp-chip", title: "Your Sparks. They pay for AI work", onclick: openSparks }, icon("sparkles"), `${n.toLocaleString("en-IN")}${words ? " Sparks" : ""}`);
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
  if (needsSetup()) return { ic: "list-checks", title: "Finish setting up", sub: "Once, for every application" };
  const pages = {
    daily: { title: "Home" },
    jobs: { title: "Tracker" },
    resume: { title: "Resume" },
    profile: { title: "Profile check" },
    settings: { title: "Search and autofill" },
    me: { title: "Account" },
  };
  if (v === "connect") return { title: "Connect", back: true };
  if (v === "follow") return { title: "Follow up", back: true };
  if (v === "mail") return { title: "Mail the recruiter", back: true };
  if (v === "update") return { title: "Update your profile" };
  if (v === "portals") return { title: "Your job sites" };
  if (pages[v]) return { ...pages[v], page: true };
  const j = state.job;
  if (j) return { title: jobPart(), name: j.title || "Untitled job", back: true, job: j };
  const p = state.page;
  const prof = p && profilePortal(p.tabUrl);
  if (prof) return { title: `Your ${prof.name} profile`, back: true };
  if (p && looksLikeJob(p)) return { title: "", name: p.title || "Job on this page", back: true, job: p };
  return { ...pages.daily, page: true };
}

function updateHeader() {
  const t = $("header-title");
  if (!t) return;
  const info = headerInfo();
  t.textContent = info.title || info.name || "";
  const job = !info.title && info.job; // an open job: its name and company sit between the arrow and its stage (user, 2026-12-29: that bar was empty)
  t.title = job ? t.textContent : "";
  t.classList.toggle("big", !!info.page);
  const sub = $("header-sub");
  if (sub) {
    sub.replaceChildren(...(job ? jpCompany(job).childNodes : [info.sub || ""]));
    sub.classList.toggle("hidden", !sub.textContent);
  }
  const ic = $("top-ic");
  if (ic) {
    ic.classList.toggle("hidden", !info.ic);
    ic.replaceChildren(...(info.ic ? [icon(info.ic)] : []));
  }
  $("head-back")?.classList.toggle("hidden", !info.back || !state.me || gated(state.me));
  document.body.classList.toggle("plain", !!state.me && !gated(state.me) && !state.verifyingPhone && (onHome() || ["connect", "follow", "mail", "update", "portals"].includes(state.view) || state.view === "jobs" || (onJobPage() && !(!state.job && profilePortal(state.page?.tabUrl)))));
  document.body.classList.toggle("home", !!state.me && !gated(state.me) && !state.verifyingPhone && state.view !== "connect" && (onHome() || ["update", "portals"].includes(state.view))); // Home has no bar of its own (user, 2026-12-29)
  headerJobTools();
  document.body.classList.toggle("jobtop", !!job);
  headerHeight();
}
/* The bar grows with a job's name; the page under it starts where it ends. */
function headerHeight() {
  const top = document.querySelector(".top");
  if (document.body.classList.contains("jobtop")) document.body.style.setProperty("--top-h", `${top.offsetHeight}px`);
  else document.body.style.removeProperty("--top-h");
}
new ResizeObserver(headerHeight).observe(document.querySelector(".top"));

/* The arrow on an open job (or profile): a part of the job goes back to the job, the job to where it was opened. */
function headBack() {
  if (state.view === "tab" && jobBack()) return;
  if (state.view === "connect") return void leaveConnect(false);
  if (state.view === "follow") return void followBack();
  if (state.view === "mail") return void leaveMail(false);
  const v = state.jobFrom;
  setView(v && v !== "tab" ? v : "daily");
}

/* An open job's stage and ⋯ menu live in the header (user, 2026-12-19): seen and changed from every job page
   (Overview, Fit, Resume, Reach), instead of a card of their own on Overview. Redrawn only when what they show
   changes, so an open menu isn't closed by an unrelated header update. */
let headerJobKey = "";
function headerJobTools() {
  const slot = $("header-job");
  if (!slot) return;
  if (state.verifyingPhone || (state.me && gated(state.me))) {
    headerJobKey = "";
    slot.replaceChildren();
    slot.classList.add("hidden");
    return;
  }
  if (state.me && state.view === "jobs") {
    if (headerJobKey !== "jobs" || !slot.childElementCount) {
      headerJobKey = "jobs";
      const find = h("button", { class: "icon-btn", type: "button", title: "Search your jobs", "aria-label": "Search your jobs" }, icon("search"));
      find.addEventListener("click", () => {
        state.trackSearch = !state.trackSearch;
        if (!state.trackSearch) state.jobsQuery = "";
        renderJobs().then(() => document.querySelector(".cl-search")?.focus());
      });
      slot.replaceChildren(find, h("a", { class: "icon-btn", href: safeUrl(`${state.baseUrl}/tracker`), target: "_blank", rel: "noopener noreferrer", title: "Add an application by hand, on the website", "aria-label": "Add an application by hand" }, icon("plus")));
    }
    slot.classList.remove("hidden");
    return;
  }
  const j = state.me && state.view === "tab" ? state.job : null;
  if (!j) {
    const page = state.me && state.view === "tab" && onJobPage() && !profilePortal(state.page?.tabUrl) ? state.page : null;
    headerJobKey = "";
    if (page) {
      if (state.jobEdit) slot.replaceChildren();
      else {
        const save = h("button", { type: "button", class: "stage s-new", title: "Save it for later, no AI" }, icon("bookmark"), h("span", { class: "stage-val", text: "Save" }));
        save.addEventListener("click", () => saveJob(save, h("div"), false));
        slot.replaceChildren(save, newJobMenu(() => save));
      }
      slot.classList.toggle("hidden", !!state.jobEdit);
      return;
    }
    const chip = state.me && (state.view === "tab" || state.view === "daily") ? sparksChip(false) : null;
    slot.replaceChildren(...(chip ? [chip] : []));
    slot.classList.toggle("hidden", !chip);
    return;
  }
  if (jobPart()) { // a part of the job: only its name and the way back
    headerJobKey = "";
    slot.replaceChildren();
    slot.classList.add("hidden");
    return;
  }
  const key = `${j.id}|${j.status}|${j.applied_at || ""}|${j.url || ""}|${j.tailored_resume ? 1 : 0}|${j.cover_letter ? 1 : 0}`;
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
      ? { icon: "file-text", label: "Read job description", onclick: goJob("jd") }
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
    "-",
    { icon: "info", label: "Quick guide", onclick: openGuideSheet }, // an open job's header has no room for the "?"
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
  $("head-back")?.addEventListener("click", headBack);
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

}

function setView(v) {
  clearVerifyPhone();
  if (v === "new" || v === "today") v = "jobs"; // follow-ups are on top of the Tracker
  const prevView = state.view;
  if (v === "settings" && prevView !== "settings") {
    state.settingsFrom = prevView === "tab" ? "daily" : ["daily", "jobs", "resume", "me"].includes(prevView) ? prevView : "me";
  }
  // "This tab" again after looking at a job from a list: read the real browser tab.
  const reread = v === "tab" && (state.view !== "tab" || state.jobFrom) && (state.jobFrom || !state.page);
  const pageMoved = v === "tab" && state.view !== "tab" && state.pageStale && !reread;
  if (v !== state.view && v === "resume") state.resumeInfo = null;
  if (v !== state.view && v === "settings") state.settingsData = null;
  state.view = v;
  if (v !== "tab") closeExtSheet();
  renderTabbar();
  scrollMainTop();
  if (reread) {
    state.jobFrom = null;
    detect();
  } else {
    render();
    if (v === "daily") homeFirst();
    if (["daily", "jobs"].includes(v)) askFollow();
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
    askFollow();
  } catch (e) {
    state.jobFrom = null;
    showErrorModal(userMessage(e));
    setView(from);
  }
}

function daysAgo(iso) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return !iso || Number.isNaN(d) ? "" : d <= 0 ? "today" : d === 1 ? "yesterday" : `${d}d ago`;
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

function viewError(e, retry) {
  return bigMessage("cloud-off", "This didn't open", userMessage(e), h("button", { class: "jp-btn", type: "button", onclick: retry }, "Try again"));
}

/* ---- Daily jobs: the daily job search (backend scheduler.py) in the panel. The user picks the hour their list is
   ready by; the server searches once a day and keeps the new matches. Here: set it up (missing steps, time, on/off,
   email), and the latest list; a job opens in the panel like any saved job (openJobFromList). Same /api/daily as the
   website, so a change made here shows there too. */
const DAILY_TTL = 5 * 60_000;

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

async function saveDaily(body) {
  try {
    const st = await api("/api/daily", { method: "PUT", body });
    state.daily = { ...(state.daily || { jobs: [] }), at: Date.now(), st };
    if (onHome()) renderHome();
    toast("Saved");
  } catch (e) {
    showErrorModal(userMessage(e));
    if (onHome()) renderHome();
  }
}

function openDailyPrefsSheet(st) {
  openExtSheet("Search settings", (box) => {
    let hourVal = st.custom_hour ? String(st.hour) : "default";
    let dailyOn = !!st.chosen;
    let emailOn = !!st.email_digest;
    const quickHours = [6, 8, 9, 10].filter((x) => st.hours.includes(x));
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

      const chip = (label, on, onclick) => h("button", { type: "button", class: `cl-chip${on ? " on" : ""}`, "aria-pressed": on ? "true" : "false", onclick }, label);
      const slots = h("div", { class: "cl-chips" },
        ...quickHours.map((x) => chip(slotLabel(x), selNum === x, () => { hourVal = x === st.default_hour ? "default" : String(x); draw(); })),
        chip(isQuick ? "Other" : slotLabel(selNum), !isQuick, () => moreSel.classList.toggle("hidden")));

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

      const saveBtn = h("button", { type: "button", class: "jp-btn" }, "Done");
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

      const nowBtn = h("button", { type: "button", class: "jp-btn sec" }, "Search now");
      nowBtn.addEventListener("click", () => startRun(nowBtn).then(closeExtSheet));
      box.replaceChildren(
        h(
          "div",
          { class: "stack", style: "gap:14px" },
          h("div", { class: "dx-list" }, h("div", { class: "dx-row" },
            h("div", { class: "dx-rtxt" }, h("b", { text: state.searchPlan?.role || "No role yet" }), h("small", { text: state.searchPlan ? state.searchPlan.city || "All of India" : "Add the job you want" })),
            h("button", { type: "button", class: "cl-link", onclick: () => { closeExtSheet(); setView("settings"); } }, state.searchPlan ? "Change" : "Add"))),
          h("div", null, h("p", { class: "df-sh-lab", text: "Ready by (India time)" }), slots, moreSel),
          h(
            "div",
            { class: "dx-list" },
            toggleRow("Search every day", "Job boards and company career pages, free", dailyOn, false, () => {
              dailyOn = !dailyOn;
              draw();
            }),
            toggleRow("Email me the list", "When it is ready", emailOn, !dailyOn, () => {
              emailOn = !emailOn;
              draw();
            }),
          ),
          saveBtn,
          st.ready && state.searchPlan && !homeRunning() ? nowBtn : null,
        ),
      );
    };
    draw();
  });
}

/* ---- Home (user, 2026-12-28, their picked picture: "exactly like this, nothing else"): what is on this browser tab,
   today's jobs, the job sites. The same page whether no job is open ("tab") or the user came back from one ("daily"). */
const HOME_SHOW = 4;
const onJobPage = () => state.view === "tab" && !!(state.job || state.jobFrom || (state.page && (profilePortal(state.page.tabUrl) || looksLikeJob(state.page))));
const onHome = () => state.view === "daily" || (state.view === "tab" && !onJobPage());

/* One plain line of a list: letter, two lines of text, something at the end. */
function plainRow({ name, title, sub, subCls = "", end = null, onclick }) {
  return h("div", { class: "cl-row" },
    h("button", { type: "button", class: "cl-main", onclick },
      h("span", { class: "cl-av", "aria-hidden": "true", text: (String(name || "J").trim()[0] || "J").toUpperCase() }),
      h("span", { class: "cl-tx" }, h("b", { text: title }), sub ? h("span", { class: subCls, title: sub, text: sub }) : null)),
    end);
}
const plainHead = (title, end = null) => h("div", { class: "cl-head" }, h("h2", { text: title }), end);

/* The strip on top: the job on this page, or that there is none. */
function onThisPage() {
  const p = state.page;
  const own = state.job && !state.jobFrom ? state.job : p && looksLikeJob(p) ? p : null;
  const prof = !own && p ? profilePortal(p.tabUrl) : null;
  if (own || prof) {
    return h("button", { type: "button", class: "cl-now", onclick: () => setView("tab") },
      h("span", { class: "cl-tx" }, h("span", { text: "On this page" }),
        h("b", { text: own ? own.title || "Job" : `Your ${prof.name} profile` }),
        h("span", { text: own ? [own.company, own.location].filter(Boolean).join(" · ") : "See how recruiters find you" })),
      icon("arrow-right"));
  }
  const [title, sub] = p && !p.readable ? ["Chrome can't read this page", "Reload it, then open a job post"]
    : looksLikeCareersSite(p?.tabUrl) && !detectJobPortalSite(p.tabUrl) ? ["No job on this page", "Open one job, or select its text and read again"]
    : ["No job on this page", "Open any job post and it shows here"];
  return h("div", { class: "cl-now none" }, h("span", { class: "cl-tx" }, h("b", { text: title }), h("span", { text: sub })),
    h("button", { type: "button", class: "icon-btn", title: "Read this page again", "aria-label": "Read this page again", onclick: () => reloadFromPage() }, icon("refresh-cw")));
}

/* Instead of today's list: what is missing, or when it comes. One line of text and one button. */
function homeNote() {
  const { st } = state.daily;
  const runErr = h("div");
  const go = (label, fn) => jpBtn(label, fn);
  const note = (text, btn = null) => h("div", { class: "cl-note" }, h("p", { text }), btn, runErr);
  if (!st.steps.search) return note("Tell us the job and city you want. We search every day, free.", go("Add your role", () => setView("settings")));
  if (!st.steps.verified) return note("Verify your mobile number and we search every day, free.", go("Verify now", () => renderVerifyPhone(true)));
  if (!st.steps.email) {
    return note("Confirm your email and we search every day, free.", go("Send the link", (b) => act(b, "", async () => {
      const r = await api("/api/auth/resend-verification", { method: "POST" });
      toast(r.message || "Link sent. Check your email.");
    })));
  }
  if (homeRunning()) return note("Searching job boards and company career pages. New jobs show up here.");
  if (!st.chosen) return note("The daily search is off.", go("Turn it on", (b) => act(b, "", () => saveDaily({ on: true }))));
  const again = go("Search now", (b) => startRun(b, runErr));
  if (!st.admin_on) return note("The daily search is paused for now.", again);
  return note(st.last?.status === "done" ? `Nothing new ${dayText(st.last.date)}. The next list is ready by ${hourText(st.hour)}.` : `Your list is ready by ${hourText(st.hour)}.`, again);
}
/* Home the first time in this panel: the tour of the tabs, only right after log-in, then the gift. Never over an open job. */
const homeFirst = () => { if (!onHome() || gated(state.me)) return; firstSearch().then(() => maybeOpenOnboarding()).then(() => maybeOpenDailyGift()).then(() => askAlerts()); };
const homeRunning = () => !!state.run?.running || ["queued", "running"].includes(state.daily?.st.last?.status);

function drawHome() {
  if (searchShown()) return drawSearch(); // startlist.js
  const d = state.daily;
  const jobs = state.starts?.jobs || [];
  const ready = d && state.starts;
  const last = d?.st.last;
  if (last?.status === "done" && d.jobs.length && state.dailySeen !== last.date) {
    state.dailySeen = last.date;
    chrome.storage.local.set({ [DAILY_SEEN_KEY]: last.date }).catch(() => {});
  }
  const fresh = dayText(last?.date) === "today" ? d.jobs.filter((x) => jobs.some((j) => j.id === x.id)).length : 0;
  const shown = state.dailyAll ? jobs : jobs.slice(0, HOME_SHOW);
  const row = (j) => {
    const s = typeof j.score === "number" ? Math.round(j.score) : null;
    return plainRow({ name: j.company || j.title, title: j.title || "Untitled role", sub: [j.company, j.location, j.from ? `from ${j.from}` : ""].filter(Boolean).join(" · "), onclick: () => openJobFromList(j.id, "daily"),
      end: h("em", { class: `cl-pct${s === null || s < 65 ? " low" : ""}`, title: s !== null ? "Your match" : j.from ? "We read it when you open it" : "Skills you share", text: s === null && j.from ? "Not checked yet" : s === null ? `${j.skill_count || 0} skill${j.skill_count === 1 ? "" : "s"}` : `${s}%` }) });
  };
  const settings = d ? h("button", { type: "button", class: "cl-link", onclick: () => openDailyPrefsSheet(d.st) }, "Search settings") : null;
  const n = jobs.length;
  const list = !ready
    ? [plainHead("Jobs for you"), state.homeErr
      ? h("div", { class: "cl-note" }, h("p", { text: state.homeErr }), jpBtn("Try again", () => renderHome(true)))
      : h("div", { "aria-busy": "true", "aria-label": "Loading" }, ...[0, 1, 2, 3].map(() => h("div", { class: "cl-row" }, h("div", { class: "skel cl-av" }), h("div", { class: "cl-tx" }, h("div", { class: "skel", style: "height:13px;width:62%" }), h("div", { class: "skel", style: "height:11px;width:42%;margin-top:7px" })))))]
    : n ? [plainHead(`${n} job${n === 1 ? "" : "s"} for you`, settings), h("p", { class: "cl-sub", text: `Best match first${fresh ? `, ${fresh} new today` : ""}` }), h("div", null, ...shown.map(row)),
      n > HOME_SHOW ? h("button", { type: "button", class: "cl-link cl-all", onclick: () => { state.dailyAll = !state.dailyAll; drawHome(); } }, state.dailyAll ? "Show fewer" : `Show all ${n}`) : null]
      : [plainHead("Jobs for you", settings), homeNote()];
  const sites = [plainHead("Search more"), h("div", { class: "cl-chips" }, ...["linkedin", "naukri", "indeed", "foundit"].map((id) => FIND_PORTALS.find((p) => p.id === id)).map((p) =>
    h("button", { type: "button", class: "cl-chip", title: `Search ${p.name} for your role`, onclick: () => (state.searchPlan ? openPortalSearch(p) : setView("settings")) }, p.name)))];
  const page = [h("div", { class: "jp" }, h("div", { class: "cl" }, onThisPage(), ...[...list, ...sites].filter(Boolean)), ready && n ? jpDock(jpBtn("Start", (b) => pressStart(jobs, b)), "Opens the first job") : null)];
  if (state.view === "tab") mount(...page); // with the setup or rating card on top, when one is due
  else mountView(...page);
}

async function renderHome(force) {
  renderTabbar();
  state.homeErr = "";
  if (force) state.daily = state.starts = null;
  drawHome();
  const again = () => { if (state.me && onHome() && !gated(state.me)) drawHome(); };
  if (state.searchPlan === undefined) loadMatchProfile().then(again, () => {});
  if (force || !state.daily || !state.starts || Date.now() - state.daily.at > DAILY_TTL || Date.now() - state.starts.at > STARTS_TTL) {
    try {
      await Promise.all([loadDaily(force), loadStarts(force)]);
    } catch (e) {
      state.homeErr = userMessage(e);
    }
    again();
  }
}

/* ---- Tracker (user, 2026-12-28, same picture as Home): on top what needs the user today, then one group per stage. */
const TRACK_GROUPS = [["interview", "Interview"], ["offer", "Offer"], ["applied", "Applied"], ["shortlisted", "Saved"], ["rejected", "Rejected"], ["skipped", "Skipped"]];
const TRACK_SHOW = 10;

async function renderJobs(force) {
  if (force || !state.jobsAt || Date.now() - state.jobsAt > 60_000) {
    if (!state.jobsAt || force) mountView(loadingCard("Loading your tracker…"));
    try {
      await Promise.all([loadSavedJobs(force), state.today ? null : loadTodayDue(), state.fu ? null : loadFu()]);
    } catch (e) {
      if (state.view === "jobs") mountView(viewError(e, () => renderJobs(true)));
      return;
    }
  }
  if (state.view !== "jobs") return;
  renderTabbar();
  const all = state.savedJobs.filter((j) => j.status !== "new").sort((a, b) => String(b.status_at || "").localeCompare(String(a.status_at || "")));
  if (!all.length) {
    return mountView(bigMessage("briefcase-business", "No applications yet", "Pick a job and get it ready. It stays here from the first step to the interview.", jpBtn("See jobs for you", () => setView("daily"))));
  }
  const due = new Map((state.today?.due || []).map((d) => [d.job?.id, d]));
  const stage = (j) => {
    const sel = h("select", { class: "cl-stage", "aria-label": `Stage of ${j.title || "this job"}`, onchange: (e) => setJobStatus(j, e.target.value) },
      ...Object.entries(STATUS_LABELS).map(([k, label]) => h("option", { value: k, selected: j.status === k }, label)));
    return sel;
  };
  const row = (j, todo = "") => plainRow({ name: j.company || j.title, title: j.title || "Untitled job",
    sub: todo || [j.company, j.status === "applied" && j.applied_at ? daysAgo(j.applied_at).replace(/^(\d+)d ago$/, (_, n) => `${n} days ago`) : j.location].filter(Boolean).join(" · "),
    subCls: todo ? "todo" : "", onclick: () => openJobFromList(j.id, "jobs"), end: stage(j) });
  const waited = (j) => Math.floor((Date.now() - new Date(j.applied_at).getTime()) / 86_400_000);
  const todoOf = (j) => (j.status === "interview" && !j.has_interview_prep ? "Prepare for the interview" : due.has(j.id) ? (waited(j) > 0 ? `No reply for ${waited(j)} days: follow up` : "No reply yet: follow up") : "");
  const body = h("div", { class: "cl" });
  const open = state.trackOpen || (state.trackOpen = {});
  const draw = () => {
    const q = (state.jobsQuery || "").trim().toLowerCase();
    const list = all.filter((j) => !q || `${j.title || ""} ${j.company || ""} ${j.location || ""}`.toLowerCase().includes(q));
    const todo = list.filter(todoOf);
    const follow = q ? null : followLine();
    const group = ([key, label]) => {
      const rows = list.filter((j) => j.status === key && !todoOf(j));
      if (!rows.length) return [];
      const quiet = ["rejected", "skipped"].includes(key) && !q; // closed ones stay folded
      const n = open[key] ? rows.length : quiet ? 0 : TRACK_SHOW;
      return [plainHead(label, h("span", { class: "cl-n", text: String(rows.length) })), h("div", null, ...rows.slice(0, n).map((j) => row(j))),
        rows.length > n || open[key] ? h("button", { type: "button", class: "cl-link cl-all", onclick: () => { open[key] = !open[key]; draw(); } }, open[key] ? "Show fewer" : quiet ? "Show" : `Show all ${rows.length}`) : null];
    };
    body.replaceChildren(...[
      ...(todo.length || follow ? [plainHead("Do today"), h("div", null, follow, ...todo.map((j) => row(j, todoOf(j))))] : []),
      ...TRACK_GROUPS.flatMap(group),
      list.length ? null : h("div", { class: "cl-note" }, h("p", { text: `No job matches "${q}".` })),
    ].filter(Boolean));
  };
  draw();
  let search = null;
  if (state.trackSearch) {
    search = h("input", { type: "search", class: "cl-search", value: state.jobsQuery || "", placeholder: "Search role or company", "aria-label": "Search your jobs" });
    search.addEventListener("input", () => { state.jobsQuery = search.value; draw(); });
  }
  mountView(search, body);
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
  state.job = null;
  state.jobFrom = null;
  state.applySession = null;
  state.applyContext = null;
  state.askSubmit = null;
  state.pendingSubmit = null;
  state.pendingAnswers = {};
  state.marked = null;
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
  state.daily = state.starts = null;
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
      if (onHome()) renderHome();
      return pollRun();
    }
    if (s.error) toast(s.error);
    else {
      const n = s.result && s.result.new_jobs;
      if (s.result?.scored) refreshCoins(); // the first search also scored the best ones
      // On Home the list itself says it; the message would only cover "Start".
      if (!n || !onHome()) toast(n ? `Search done: ${n} new job${n === 1 ? "" : "s"}` : "Search done: no new jobs this time");
    }
    try {
      state.starts = null;
      await Promise.all([loadSavedJobs(true), ...(onHome() ? [loadDaily(true).catch(() => null), loadStarts(true).catch(() => null)] : [])]);
    } catch {
      /* the list keeps the old jobs */
    }
    if (onHome() || state.view === "jobs") render();
    else renderTabbar();
  }, 3000);
}

async function startRun(btn, err) {
  await act(btn, "", async () => {
    await beginSearch(); // startlist.js
    toast("Searching job boards for your roles…");
  }, err);
}

/* Move a job to another stage (Save, Not for me, Applied...): the panel's lists and badges follow. */
async function setJobStatus(j, to, btn) {
  const run = async () => {
    const updated = await api(`/api/jobs/${j.id}`, { method: "PATCH", body: { status: to } });
    upsertSavedJobCache({ ...j, ...updated, status: to });
    if (state.job && state.job.id === j.id) state.job = { ...state.job, ...updated, status: to };
    if (state.starts && !["new", "shortlisted"].includes(to)) state.starts.jobs = state.starts.jobs.filter((x) => x.id !== j.id);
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

async function uploadResume(file, btn, err, done = () => renderResume(true)) {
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
    state.daily = state.starts = null;
    await refreshCoins(); // the setup checklist and the sidebar dots
    toast(data.personalized ? "Resume saved. Your roles were filled in from it." : "Resume saved");
    done();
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
        { class: "list-card" },
        ...tailored.slice(0, 20).map((j) => {
          const s = typeof j.score === "number" ? Math.round(j.score) : null;
          const pv = h("button", { class: "dl-act", type: "button", title: "Preview PDF", "aria-label": `Preview the resume for ${j.title || "this job"}` }, icon("eye"));
          pv.addEventListener("click", (e) => {
            e.stopPropagation();
            previewTailored(j.id, pv);
          });
          return h("article", { class: "dl-row" },
            h("button", { class: "dl-main", type: "button", onclick: () => openJobFromList(j.id, "resume") },
              letterTile(j.company || j.title),
              h("span", { class: "dl-txt" }, h("b", { text: j.title || "Untitled role" }), h("small", { text: [j.company, STATUS_LABELS[j.status]].filter(Boolean).join(" · ") }))),
            s !== null ? h("span", { class: `fit-pill${s < 65 ? " low" : ""}`, text: `${s}%` }) : null,
            pv);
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
  const fromLabel = { daily: "Home", jobs: "Tracker", resume: "Resume" }[fromView] || "Account";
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
      state.daily = state.starts = null;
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
      const open = state.applySession?.payload; // "Fill again" on the form that is open uses the new answers
      if (open?.profile) for (const [k, v] of Object.entries(res.profile)) if (v !== "" && v !== null) open.profile[k] = v;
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
  const settingsDue = !!(setup && setup.resume && (!setup.target_role || !profileDone(setup)));
  const pr = me.profile;
  const pct = pr && typeof pr.percent === "number" ? pr.percent : 100;
  const leftSteps = pr && Array.isArray(pr.items) ? pr.items.filter((x) => !x.done).length : 0;

  const accountHero = h("section", { class: "card me-card" },
    h("div", { class: "me-who" },
      h("span", { class: "me-av", "aria-hidden": "true", text: initialsOf(name) }),
      h("div", { class: "min0 grow" }, h("p", { class: "card-title ellipsis", text: name }), me.email ? h("p", { class: "muted small ellipsis", title: me.email, text: me.email }) : null),
      sparksChip(false)),
    pct < 100
      ? h("div", { class: "me-prog" }, h("span", { class: "gr-bar", "aria-hidden": "true" }, h("i", { style: `width:${pct}%` })), h("span", { text: `${pct}% · ${leftSteps} step${leftSteps === 1 ? "" : "s"} left` }))
      : null,
    h("div", { class: "me-acts" },
      typeof me.coins === "number"
        ? h("button", { type: "button", class: "pri-btn", onclick: openSparks }, icon("sparkles"), "Get Sparks")
        : h("button", { type: "button", class: "pri-btn", onclick: () => setView("settings") }, icon("settings"), "Set up profile"),
      EXTENSION_ONLY ? null : h("a", { class: "btn sec-btn", href: safeUrl(`${b}/dashboard`), target: "_blank", rel: "noopener noreferrer" }, "Open dashboard", icon("arrow-up-right"))));

  const rowBtn = (ic, title, sub, onclick, badge, warn) =>
    h("button", { type: "button", class: "dx-row mo-row-btn", onclick },
      h("div", { class: "dx-rl" }, h("span", { class: "dx-ric" }, icon(ic)), h("div", { class: "dx-rtxt" }, h("b", { text: title }), h("small", { text: sub }))),
      h("span", { class: "dx-rr" }, badge ? h("span", { class: `m-badge${warn ? "" : " ok"}`, text: badge }) : null, icon("chevron-right")));
  const toolRow = (ic, title, sub, view, badge, warn) => rowBtn(ic, title, sub, () => setView(view), badge, warn);

  const toolsCard = h(
    "section",
    { class: "dx-list" },
    toolRow("clock", "Follow-ups due", "Polite nudges for waiting replies", "jobs", due ? `${due} due` : null, true),
    toolRow("settings", "Search & autofill", "Target roles & form profile", "settings", settingsDue ? "Setup" : "Ready", settingsDue),
    rowBtn("mail", "Job sites and alerts", "LinkedIn, Naukri, Indeed and Gmail", () => { state.portalsFrom = "me"; setView("portals"); }),
    toolRow("user-round-check", "Profile audit", "LinkedIn & Naukri free score", "profile", null, false),
    rowBtn("info", "Quick guide & tour", "See what each tab does", openGuideSheet),
    rowBtn("life-buoy", "Help & support", "Tell us what went wrong", () => openExtSheet("Support", (box) => box.append(reportButton("Reported from Account & more")))),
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
      h("div", { class: "dx-rl" }, h("span", { class: "dx-ric n" }, icon("sun")), h("div", { class: "dx-rtxt" }, h("b", { text: "Appearance" }), h("small", { text: "Same as your computer, light or dark" }))),
      themePicker(),
    ),
  );

  const foot = h("button", { type: "button", class: "me-out", onclick: logOut }, "Log out");

  mountView(accountHero, dailyGiftMeCard(me.daily_coins), toolsCard, settingsCard, foot);
}

/* ---- Game-style Daily Sparks Check-in Modal + Account Card ---- */
const DAILY_GIFT_SEEN_KEY = "applyalterDailyGiftSeen";

function canPromptDailyGift() {
  const me = state.me;
  if (!me || me.role === "admin") return false;
  if (gated(me)) return false;
  if (me.phone_prompt && !state.phoneSkipped) return false;
  if (state.verifyingPhone || state.busy > 0) return false;
  if (["connect", "follow", "mail", "update", "portals"].includes(state.view)) return false; // in the middle of something on LinkedIn or Gmail
  if (state.tourStep != null) return false;
  const sheetOpen = !$("sheet-overlay")?.classList.contains("hidden");
  const swalOpen = !!document.querySelector(".swal2-container");
  return !sheetOpen && !swalOpen;
}

async function maybeOpenDailyGift() {
  const me = state.me;
  if (!me || state.dailyGiftChecked || me.role === "admin") return;
  if (gated(me) || (me.phone_prompt && !state.phoneSkipped)) return;
  if (state.tourStep != null || !onHome() || state.run?.running) return; // never over a job or a search: next time Home opens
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

/* ---- First-Run Welcome, the four-tab tour & Persistent ? Guide ---- */
const ONBOARDING_SEEN_KEY = "applyalterOnboardingSeen";
const TOUR_DUE_KEY = "applyalterTourDue"; // set by a sign-in here; kept because setup or the code check can come before the tour
const tourDue = () => chrome.storage.local.set({ [TOUR_DUE_KEY]: true }).catch(() => {});
const TOUR_STEPS = [
  {
    view: "daily",
    navSel: '[data-view="daily"]',
    tag: "1 of 4 · Home",
    title: "New jobs every morning",
    body: "Each morning we search job boards and company career pages for your roles. Open any job post and it shows on top here.",
    nextLabel: "Next: Tracker",
    fallbackX: 50,
  },
  {
    view: "jobs",
    navSel: '[data-view="jobs"]',
    tag: "2 of 4 · Tracker",
    title: "What to do today",
    body: "Every job you saved or applied to. The ones that need you, like a follow-up, are on top.",
    nextLabel: "Next: Resume",
    fallbackX: 140,
  },
  {
    view: "resume",
    navSel: '[data-view="resume"]',
    tag: "3 of 4 · Resume",
    title: "Your resume",
    body: "Keep your main resume here. Every version made for a job is here too.",
    nextLabel: "Next: Account",
    fallbackX: 240,
  },
  {
    view: "me",
    navSel: '[data-view="me"]',
    tag: "4 of 4 · Account",
    title: "Sparks and settings",
    body: "Your free daily Sparks, your details for forms, and light or dark.",
    nextLabel: "Start",
    fallbackX: 330,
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
  if (gated(me) || (me.phone_prompt && !state.phoneSkipped) || state.verifyingPhone) return;
  state.onboardingChecked = true;
  // Only right after logging in or signing up here (user, 2026-12-29): "seen" is forgotten when the extension is added
  // again, and the tour came back for someone who had ended it.
  if (!(await chrome.storage.local.get(TOUR_DUE_KEY).catch(() => ({})))[TOUR_DUE_KEY]) return;
  chrome.storage.local.remove(TOUR_DUE_KEY).catch(() => {});
  if (await hasSeenOnboarding()) return;
  // First sign-in on this account: the tab tour opens by itself (user, 2026-12-22). There used to be a welcome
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
  if (!state.me || gated(state.me)) return;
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
  if (!state.me || gated(state.me)) return;
  const tabRows = [
    { ic: "house", title: "Home", sub: "The job on this page, and today's new jobs", view: "daily" },
    { ic: "briefcase-business", title: "Tracker", sub: "Saved and applied jobs, what to do today", view: "jobs" },
    { ic: "file-text", title: "Resume", sub: "Your main resume and the tailored ones", view: "resume" },
    { ic: "user", title: "Account", sub: "Sparks, details for forms, settings", view: "me" },
  ];
  openExtSheet("Quick Guide", (body) => {
    body.append(
      h(
        "div",
        { class: "qg-wrap" },
        h(
          "div",
          { class: "qg-banner" },
          h("div", null, h("b", { text: "See the four tabs" }), h("small", { text: "Takes 30 seconds" })),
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
        h("div", { class: "qg-lbl", text: "Tap to open" }),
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

/* Two links that name different jobs (a long number or id in each, none shared): never the same application. */
function otherJobLink(a, b) {
  const ids = (u) => String(u || "").split("#")[0].toLowerCase().match(/[0-9a-f]{8}-[0-9a-f-]{27}|\d{5,}/g) || [];
  const x = ids(a);
  const y = ids(b);
  return x.length > 0 && y.length > 0 && !x.some((i) => y.includes(i));
}

/* The next page of a form the user already said yes to. A page without a form, or a sign-in page, is left alone. */
async function fillNextPage(activeTab, s, current) {
  if (state.page) state.page.tabUrl = activeTab.url;
  await waitTabLoaded(activeTab.id);
  const scan = await scanForm();
  if (!current() || !s.follow || s.submitted || !scan.found || scan.login) return;
  if (scan.resumeUpload && s.attached) return "ask"; // asks for a resume again: maybe another job's form
  try {
    const before = s.filled.length + s.fromMemory;
    s.pageUrl = activeTab.url;
    await fillPass(s);
    state.tab = "apply";
    if (state.job && state.job.id === s.jobId) renderJob();
    if (s.filled.length + s.fromMemory > before) toast("Filled this page. Check it before you continue.");
  } catch (e) {
    showErrorModal(userMessage(e), "Couldn't fill this page", false, "warning");
  }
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
  // One yes covers the rest of this form: every next page is filled as it opens (Submit stays the user's).
  if (live?.follow && live.jobId === j?.id && !otherJobLink(live.pageUrl, activeTab.url)) {
    if ((await fillNextPage(activeTab, live, () => my === stepAsk)) !== "ask") return;
  }
  state.stepOpen = true;
  const r = await Swal.fire({
    icon: "question",
    titleText: "The form moved to its next page",
    text: `Fill this page too? Your job (${j.title}${j.company ? ` · ${j.company}` : ""}) and your answers stay as they are.${live ? " The pages after it fill by themselves too. You press Submit." : ""}`,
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
      s.follow = true;
      s.pageUrl = activeTab.url;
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
    if (!state.me || needsSetup()) return;
    // On Jobs / Daily / Me / Resume the browser tab isn't on screen: note it and read it when "This tab" opens
    // again (setView). Before, every tab switch there asked "You switched tabs, reload page?".
    if (state.view === "daily" && !hasActiveExtensionWork()) { // Home shows what is on the page: follow it
      setView("tab");
      return detect({ quiet: true });
    }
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
      if (!s || s.appId !== msg.appId || s.submitted || state.busy > (state.ready?.on ? 1 : 0)) return; // the mail and note being made don't hold up the form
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

// after jobpage.js and getready.js, which start-up already uses
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init(), { once: true });
else init();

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
