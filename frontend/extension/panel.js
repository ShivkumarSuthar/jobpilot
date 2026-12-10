const DEFAULT_BASE_URL = "http://localhost:3000";

/* ApplyAlter side panel: read the job on the current tab, save and score it, and use ApplyAlter's tools on it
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
  view: "tab", // bottom tab: "tab" (this browser tab) | "today" | "jobs" | "me"
  jobFrom: null, // "today" | "jobs": the open job was picked from that list (not read from the browser tab)
  today: null, // {at, due}: follow-ups due, for the Today tab and its badge
  jobsAt: 0, // when state.savedJobs was last read for the Jobs/Today tabs
  jobsFilter: "all",
};

/* ------------------------------------------------------------------ helpers */
const $ = (id) => document.getElementById(id);

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.setAttribute("style", v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

function safeUrl(u) {
  return /^https?:\/\//i.test(u || "") ? u : null;
}

function link(href, label, cls = "btn sec-btn sm") {
  const url = safeUrl(href);
  return url ? h("a", { class: cls, href: url, target: "_blank", rel: "noopener noreferrer" }, label) : null;
}

/* global Swal */

let toastTimer;
function toast(msg) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2600);
}

function showErrorModal(msg, title = "Something went wrong", ours = false) {
  if (typeof Swal === "undefined") return;
  void Swal.fire({
    icon: "error",
    title,
    text: msg,
    confirmButtonText: "OK",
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
    ...(ours ? { footer: reportButton(msg) } : {}),
  });
}

async function copy(text, what = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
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
  broken: "Something went wrong on our side. We've been told and are on it. Please try again in a moment.",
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

async function api(path, { method = "GET", body } = {}) {
  let res = null;
  // Reading is safe to repeat: while the server wakes up (free hosting sleeps) or is overloaded, wait and retry
  // quietly. Changes are never retried, so nothing happens twice (or costs coins twice).
  const waits = method === "GET" ? [1500, 4000] : [];
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(`${state.baseUrl}${path}`, {
        method,
        credentials: "include",
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      res = null;
    }
    if ((res && !proxyFailed(res)) || attempt >= waits.length) break;
    await sleep(waits[attempt]);
  }
  if (!res) throw new ApiError(navigator.onLine === false ? MSG.offline : MSG.busy, 0);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    state.me = null;
    render();
    throw new ApiError("Please log in to ApplyAlter.", 401);
  }
  if (!res.ok) throw new ApiError(proxyFailed(res) ? MSG.busy : errorText(data, res.status), res.status);
  return data;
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
function reportButton(message) {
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
    box.replaceChildren(note, h("div", { class: "row" }, sendBtn, h("button", { class: "link small", type: "button", onclick: show }, "Cancel")));
    note.focus();
  }
  show();
  return box;
}

/* " · 3 coins" after an AI button's label (nothing for admins, who don't pay). */
function cost(kind) {
  const n = state.me && state.me.coin_rates ? state.me.coin_rates[kind] : null;
  return typeof n === "number" && n > 0 ? ` · ${n} spark${n === 1 ? "" : "s"}` : "";
}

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
   one (and don't run the action for the wrong person). Returns true when it's the same account. */
async function sameAccount() {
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
  showWho();
  if (before && before.id !== me.id) {
    state.job = null;
    state.people = state.warm = state.followup = undefined;
    state.note = null;
    toast(`${before.email} was logged out here: ${me.email} logged in on ApplyAlter in this browser.`);
    detect();
    return false;
  }
  return true;
}

/* Run an action with a busy button and an inline error/live-progress spot. */
async function act(button, busyLabel, fn, errorSpot, progress) {
  const label = button ? button.textContent : "";
  if (button) {
    button.disabled = true;
    button.textContent = busyLabel;
  }
  const prog = errorSpot && progress ? liveProgress(progress) : null;
  if (errorSpot) errorSpot.replaceChildren(...(prog ? [prog.node] : []));
  state.busy++;
  try {
    if (!(await sameAccount())) return; // another account logged in on the site: switched, nothing run
    await fn();
    if (errorSpot && errorSpot.isConnected) errorSpot.replaceChildren();
  } catch (e) {
    if (e.status === 402) {
      // Not enough coins: say why, with a way to buy more.
      const buy = link(`${state.baseUrl}/account#coins`, "Get sparks", "btn pri-btn sm");
      if (errorSpot) errorSpot.replaceChildren(h("div", { class: "status error" }, h("p", { text: e.message }), buy));
      else showErrorModal(`${e.message} Open ApplyAlter → Account to get more sparks.`, "More sparks needed");
    } else if (e.status !== 401) {
      const msg = userMessage(e);
      const ours = !(e instanceof ApiError) || e.ours;
      if (errorSpot) {
        errorSpot.replaceChildren(h("div", { class: "status error" }, h("p", { text: msg }), ours ? reportButton(msg) : null));
      } else showErrorModal(msg, undefined, ours);
    }
  } finally {
    if (prog) prog.stop();
    refreshCoins();
    state.busy--;
    if (button && button.isConnected) {
      button.disabled = false;
      button.textContent = label;
    }
  }
}

/* A collapsible section. Sections sharing a `group` open one at a time, so the panel stays short. */
function acc(title, body, { open = false, group, meta, id } = {}) {
  const remembered = group && id ? state.openAcc[group] : undefined;
  const el = h(
    "details",
    { class: "acc", open: remembered !== undefined ? remembered === id : open, name: group, id },
    h("summary", null, h("span", { class: "acc-title", text: title }), meta ? h("span", { class: "acc-meta", text: meta }) : null),
    h("div", { class: "acc-body" }, body),
  );
  if (group && id) el.addEventListener("toggle", () => { if (el.open) state.openAcc[group] = id; else if (state.openAcc[group] === id) state.openAcc[group] = ""; });
  return el;
}

function working(text) {
  return h("div", { class: "working" }, h("span", { class: "spinner" }), text);
}

/* Live multi-step progress card for extension actions; keeps elapsed seconds & step bar moving. */
function liveProgress(progress) {
  const steps = Array.isArray(progress) ? progress : [String(progress || "Working...")];
  const stepMs = steps.length > 2 ? 2600 : 2000;
  let elapsedMs = 0;

  const textEl = h("span", { class: "working-text", text: steps[0] });
  const timerEl = h("span", { class: "working-meta", text: "0s" });
  const fillEl = h("div", { class: "working-fill", style: "width: 14%" });
  const countEl = h("span", { text: `Step 1/${steps.length}` });
  const statusEl = h("span", { text: "In progress" });

  const node = h(
    "div",
    { class: "working-card", role: "status", "aria-live": "polite" },
    h(
      "div",
      { class: "working-head" },
      h("div", { class: "working-label" }, h("span", { class: "spinner" }), textEl),
      timerEl,
    ),
    h("div", { class: "working-track" }, fillEl),
    steps.length > 1 ? h("div", { class: "working-steps" }, countEl, statusEl) : null,
  );

  const id = setInterval(() => {
    if (!node.isConnected) {
      clearInterval(id);
      return;
    }
    elapsedMs += 250;
    const idx = Math.min(Math.floor(elapsedMs / stepMs), steps.length - 1);
    const inStep = Math.min(0.92, (elapsedMs - idx * stepMs) / Math.max(stepMs * 1.5, 2200));
    const pct = Math.min(93, Math.max(14, Math.round(((idx + Math.max(0.18, inStep)) / steps.length) * 92)));
    textEl.textContent = steps[idx];
    timerEl.textContent = `${Math.floor(elapsedMs / 1000)}s`;
    fillEl.style.width = `${pct}%`;
    countEl.textContent = `Step ${idx + 1}/${steps.length}`;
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
        const res = await fetch(`/jobs-guest/jobs/api/jobPosting/${id}`, { credentials: "omit" });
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
      "#job-details", ".jobs-description__content", ".jobs-box__html-content", // LinkedIn (logged in)
      ".show-more-less-html__markup", // LinkedIn (public)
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

  return {
    url: url.slice(0, 2000),
    title: title.slice(0, 200),
    company: company.slice(0, 120),
    location: place.slice(0, 120),
    description: description.slice(0, 20000),
    source,
    how,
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

  const all = [...root.querySelectorAll("input, select, textarea")];
  const fields = all.filter((el) => {
    if (el.disabled || el.readOnly || comboSet.has(el) || inHistory(el)) return false;
    if (el.tagName === "INPUT" && !TEXTLIKE.test((el.getAttribute("type") || "").toLowerCase()) && !/^(radio|checkbox)$/.test(el.type)) return false;
    return visible(el) || (/^(radio|checkbox)$/.test(el.type) && visible(el.closest("label, fieldset, div") || el));
  });
  const files = [...root.querySelectorAll('input[type="file"]')].filter((el) => !el.disabled);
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
      if (group.some((r) => r.checked)) return false;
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
    for (const el of root.querySelectorAll("input:not([type=hidden]), select, textarea")) {
      if (el.disabled || el.readOnly) continue;
      const required = el.required || el.getAttribute("aria-required") === "true" || starred(el);
      if (!required) continue;
      if (el.type === "radio" || el.type === "checkbox") {
        const name = el.name || el.id;
        if (!name || seenGroups.has(name)) continue;
        seenGroups.add(name);
        const group = [...document.querySelectorAll(`input[name="${CSS.escape(name)}"]`)];
        if (!group.some((r) => r.checked)) out.push({ ref: refOf(group[0]), label: groupQuestion(el) });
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
    const el = document.querySelector(`[data-applyalter-ref="${CSS.escape(payload.ref)}"]`);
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
      const el = (root === document ? document : root).querySelector(`[data-applyalter-ref="${CSS.escape(a.ref)}"]`) || document.querySelector(`[data-applyalter-ref="${CSS.escape(a.ref)}"]`);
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
    if (o.group ? o.group.some((r) => r.checked) : !isEmpty(el)) continue;
    const kind = o.group ? (o.group[0].type === "checkbox" ? "checkbox" : "radio") : el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : "text";
    const options = o.group ? o.group.map(radioLabel).filter(Boolean) : el.tagName === "SELECT" ? optionText(el) : [];
    const required = o.group ? o.group.some((r) => r.required) : el.required || el.getAttribute("aria-required") === "true";
    questions.push({ ref: refOf(el), question: o.question.replace(/\s*[*✱]\s*$/, "").slice(0, 300), kind, options: options.slice(0, 60), required: !!required, max_chars: el.maxLength > 0 ? el.maxLength : 0 });
  }

  // Required fields still empty (other than the questions above), for the user.
  const todo = [];
  for (const el of root.querySelectorAll("input:not([type=hidden]), select, textarea")) {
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
  window.__applyalterApp = { appId: payload.appId, jobId: payload.jobId };
  const send = (msg) => {
    try {
      chrome.runtime.sendMessage({ ...msg, ...window.__applyalterApp });
    } catch {
      /* the panel was closed or the extension reloaded */
    }
  };
  // The fields of the steps already seen, so only a new step is reported.
  window.__applyalterSeen = window.__applyalterSeen || new WeakSet();
  for (const el of root.querySelectorAll("input, select, textarea")) window.__applyalterSeen.add(el);
  if (!window.__applyalterWatch) {
    window.__applyalterWatch = true;
    // The whole watcher ends after 30 minutes (privacy page: "until you leave it, at most 30 minutes").
    const until = Date.now() + 30 * 60_000;
    const live = () => Date.now() < until;
    const before = DONE.test(document.body?.innerText || "");
    const answers = new Map(); // question -> {answer, kind}: what the user answered, across steps
    const changes = new Map(); // profile key -> {key, label, was, value}: filled values the user changed
    const NUMBER_KEY = /^(experience_years|notice_period_days|current_ctc_lpa|expected_ctc_lpa)$/;
    const collect = () => {
      const scope = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(visible).pop() || document;
      const doneGroups = new Set();
      for (const el of scope.querySelectorAll("input, select, textarea")) {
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
          const group = [...document.querySelectorAll(`input[name="${CSS.escape(name)}"]`)];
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
        const fresh = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(
          (el) => !window.__applyalterSeen.has(el) && !el.disabled && (visible(el) || el.type === "file"),
        );
        if (!fresh.length) return;
        for (const el of fresh) window.__applyalterSeen.add(el);
        send({ type: "applyalter-step" });
      }, 700);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    const stopSteps = () => obs.disconnect();
    setTimeout(stopSteps, 30 * 60_000);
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
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url || "";
  if (!tab?.id || !/^https?:/.test(tabUrl)) return { url: "", title: "", company: "", location: "", description: "", source: "", site: "", tabUrl, readable: false };
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractFromPage });
    return { ...(results?.[0]?.result || {}), tabUrl, readable: true };
  } catch {
    return { url: tabUrl, title: "", company: "", location: "", description: "", source: "", site: "", tabUrl, readable: false };
  }
}

/* Is this page's job already in ApplyAlter? Match by link first, then by title + company. */
async function findSaved(page) {
  if (!page.url && !page.title) return null;
  const jobs = await api("/api/jobs");
  state.savedJobs = Array.isArray(jobs) ? jobs : [];
  const u = normUrl(page.url);
  const t = (page.title || "").toLowerCase().trim();
  const c = (page.company || "").toLowerCase().trim();
  const hit =
    (u && state.savedJobs.find((j) => j.url && normUrl(j.url) === u)) ||
    (t && c && state.savedJobs.find((j) => (j.title || "").toLowerCase().trim() === t && (j.company || "").toLowerCase().trim() === c));
  return hit ? hit.id : null;
}

function isSearchResultsUrl(u) {
  if (!u) return false;
  return (
    /linkedin\.com\/jobs\/search/i.test(u) ||
    /indeed\.com\/jobs/i.test(u) ||
    /naukri\.com\/.*jobs/i.test(u) ||
    /foundit\.in\/srp\/results/i.test(u)
  );
}

/* Annotates visible job cards on LinkedIn, Naukri, Indeed or Foundit with ApplyAlter tracker badges.
   Runs purely locally in the active tab; nothing from the page is uploaded. */
function annotateSearchCardsInTab({ jobs, hideTracked, clear, profile, hideWeak }) {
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
      tag.style.cssText = `display:inline-flex;align-items:center;margin:4px 6px 2px 0;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;line-height:1.4;color:${tone[0]};background:${tone[1]};border:1px solid ${tone[0]}33;z-index:2;`;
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

    if (!hit) continue;
    matched++;
    card.dataset.applyalterTracked = hit.status;

    const [text, fg, bg] = labels[hit.status] || ["Tracked", "#191a23", "#e4e4e7"];
    const badge = document.createElement("span");
    badge.setAttribute("data-applyalter-badge", "1");
    badge.textContent = `ApplyAlter: ${text}`;
    badge.style.cssText = `display:inline-flex;align-items:center;margin:4px 0 2px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;line-height:1.4;color:${fg};background:${bg};border:1px solid ${fg}33;z-index:2;`;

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
  return { total: cards.length, matched, weak, scored: scores.length, avg, good: scores.filter((s) => s >= 70).length };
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
    // what "Find jobs for me" searches: the user's first role and city from Settings
    state.searchPlan = titles.length
      ? { role: (s.keywords || [])[0] || titles[0], city: (s.locations || []).filter(Boolean)[0] || "", remote: !!s.remote_ok }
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
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.autoHighlight = { host: new URL(url).hostname, at: Date.now() };
  if (tab?.id) await chrome.tabs.update(tab.id, { url });
  else await chrome.tabs.create({ url });
}

function findJobsCard() {
  if (state.searchPlan === undefined) {
    loadMatchProfile().then(() => render());
    return null;
  }
  const plan = state.searchPlan;
  return h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "row between", style: "align-items:flex-start" },
      h(
        "div",
        null,
        h("p", { class: "big", text: "Find matching jobs" }),
        plan
          ? h("p", { class: "muted small", text: `"${plan.role}" · ${plan.city || "India"} · Last 7d` })
          : h("p", { class: "muted small", text: "Add your target role in Settings first, then search in one click." }),
      ),
      plan ? link(`${state.baseUrl}/settings`, "Edit ↗", "link small") : null,
    ),
    plan
      ? h(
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
        )
      : link(`${state.baseUrl}/settings`, "Open Settings", "btn pri-btn sm"),
    plan
      ? h("p", { class: "muted small", text: "Every search result shows live Match % inside the list automatically." })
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

async function runSearchHighlight(clear = false) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !isSearchResultsUrl(tab.url)) return;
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
        },
      ],
    });
    const out = res?.[0]?.result || { total: 0, matched: 0 };
    state.searchTracker.active = !clear;
    state.searchTracker.matched = out.matched || 0;
    state.searchTracker.total = out.total || 0;
    state.searchTracker.weak = out.weak || 0;
    if (!clear) reportSearchResults(tab.url, out);
    render();
  } catch {
    toast("Couldn't inspect search cards on this tab");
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
        h("span", { class: "eyebrow", style: "margin-bottom:4px", text: "Free · Local on tab" }),
        h("p", { class: "big", text: `Score jobs on this ${siteName} page` }),
      ),
      sw,
    ),
    h("p", { class: "muted small", text: "Adds Match % and Applied ✓ badges onto every listing on the left so you skip weak matches fast." }),
    h(
      "div",
      { class: "mini-preview-wrap", style: st.active ? "" : "opacity:0.45" },
      h("span", { class: "mini-lbl", text: "What you see on the job list" }),
      h(
        "div",
        { class: "mini-listing" },
        h("div", { class: "min0" }, h("p", { style: "font-size:12px;font-weight:700", text: "Frontend Engineer · Example" }), h("p", { class: "muted", style: "font-size:10.5px", text: "Bengaluru · 2d ago" })),
        h("div", { style: "display:flex;flex-direction:column;align-items:flex-end;gap:3px" }, h("span", { class: "pill pill-good", text: "92% match" }), h("span", { class: "pill pill-dark", style: "font-size:10px", text: "Applied ✓" })),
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
      h("button", { class: "scan-pill", type: "button", onclick: () => runSearchHighlight(false) }, "↻ Rescan"),
    ),
    h(
      "div",
      { class: "scan-stats" },
      h("div", { class: "stat-tile" }, h("span", { class: "stat-num", style: "color:var(--success)", text: String(goodCount) }), h("span", { class: "stat-lbl", text: "Good fit" })),
      h("div", { class: "stat-tile" }, h("span", { class: "stat-num", text: String(st.matched || 0) }), h("span", { class: "stat-lbl", text: "Saved / Applied" })),
      h("div", { class: "stat-tile" }, h("span", { class: "stat-num muted", text: String(st.weak || 0) }), h("span", { class: "stat-lbl", text: "Low fit" })),
    ),
    h(
      "div",
      { class: "toggle-list" },
      h("label", { class: "toggle-row" }, h("div", null, h("strong", { style: "display:block", text: "Hide low fit (<50%)" }), h("span", { class: "muted", style: "font-size:11px", text: `Dims wrong level & agency posts (${st.weak || 0})` })), weakBox),
      h("label", { class: "toggle-row" }, h("div", null, h("strong", { style: "display:block", text: "Hide Applied & Skipped" }), h("span", { class: "muted", style: "font-size:11px", text: `Keep only fresh untouched listings (${st.matched || 0})` })), hideBox),
    ),
    broader
      ? h("div", { class: "row between small muted" }, h("span", { text: st.total ? `Only ${st.total} jobs here.` : "No jobs on this search." }), h("button", { class: "link small", type: "button", onclick: () => chrome.tabs.update({ url: broader }) }, "Broaden search →"))
      : null,
  );
  return h("div", { class: "stack" }, headCard, statsCard);
}

async function loadJob(id) {
  state.job = await api(`/api/jobs/${id}`);
  state.tab = "match";
  state.people = undefined;
  state.warm = undefined;
  state.followup = undefined;
  state.note = null;
  state.openAcc = {};
  state.apply = freshApply();
  state.lastJob = { id: state.job.id, at: Date.now() };
}

/* ------------------------------------------------------------------ portal profile optimizer */
/* On the user's OWN profile (LinkedIn, Naukri, Instahyre, Foundit): read it only when they press the button,
   let them correct what was read, score it free against live jobs for their role, and suggest a headline,
   summary and skills from their resume only. LinkedIn gets Copy only (no writing into LinkedIn's page);
   the others can Fill the edit box the user has opened. The user always presses Save on the portal. */
const PROFILE_PORTALS = [
  { id: "linkedin", name: "LinkedIn", rx: /^https:\/\/([a-z]{2,3}\.|www\.)?linkedin\.com\/in\/[^/?#]+\/?([?#].*)?$/i, fill: false },
  { id: "naukri", name: "Naukri", rx: /^https:\/\/(www\.)?naukri\.com\/mnjuser\/profile/i, fill: true },
  { id: "instahyre", name: "Instahyre", rx: /^https:\/\/(www\.)?instahyre\.com\/candidate\/profile/i, fill: true },
  { id: "foundit", name: "Foundit", rx: /^https:\/\/(www\.)?foundit\.in\/(seeker|rio)\/profile/i, fill: true },
];

function profilePortal(u) {
  return PROFILE_PORTALS.find((p) => p.rx.test(u || "")) || null;
}

/* Runs inside the profile tab (injected only when the user presses "Read my profile"). */
function extractProfile(portal) {
  const clean = (t) =>
    (t || "")
      .replace(/\b\w*OneTheme\b/g, "") // Naukri's icon-font words
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const txt = (el) => clean(el ? el.innerText : "");
  const short = (el) => (el.innerText || "").trim();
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
    const own =
      !!main.querySelector('a[href*="/edit/intro"], a[href*="/add-edit/"], a[href*="/edit/forms/"]') ||
      [...main.querySelectorAll("button")].some((b) => /add (profile )?section|enhance profile|open to/i.test(b.innerText || ""));
    const sec = (id) => {
      const a = document.getElementById(id);
      const s = a && a.closest("section");
      return s ? txt(s).replace(/^\s*\S+\s*/, "").slice(0, 6000) : null; // drop the section title
    };
    const head = main.querySelector(".text-body-medium.break-words, [data-generated-suggestion-target] + div .text-body-medium");
    const loc = main.querySelector(".text-body-small.inline.t-black--light.break-words");
    const skillsShown = sec("skills");
    return {
      own,
      headline: txt(head),
      summary: sec("about") || "",
      skills: null, // the profile page shows only a few skills; LinkedIn searches the whole profile anyway
      experience_text: [sec("experience"), skillsShown].filter(Boolean).join("\n"),
      notice_period: null,
      location: loc ? txt(loc) : null,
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
function fillProfileField(text) {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const editable = (el) =>
    el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search)?$/i.test(el.getAttribute("type") || "")) || el.isContentEditable);
  let el = document.activeElement;
  if (!editable(el) || !vis(el)) {
    const boxes = [...document.querySelectorAll('[role="dialog"], .modal, .lightbox, [class*="modal" i], [class*="drawer" i], [class*="layer" i]')].filter(vis);
    const scope = boxes[boxes.length - 1];
    if (!scope) return { ok: false, why: "open" };
    const fields = [...scope.querySelectorAll('textarea, input[type="text"], input:not([type]), [contenteditable="true"]')].filter(vis);
    const area = fields.filter((f) => f.tagName === "TEXTAREA" || f.isContentEditable);
    el = area.length === 1 ? area[0] : fields.length === 1 ? fields[0] : null;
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

function profileState() {
  const url = (state.page && state.page.tabUrl) || "";
  if (!state.profile || state.profile.url !== url) state.profile = { url, fields: null, own: null, trusted: false, audit: null, rewrite: null };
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
  const res = await chrome.scripting.executeScript({ target: { tabId }, func: fillProfileField, args: [text] });
  const r = res?.[0]?.result || { ok: false, why: "open" };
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
  return h(
    "div",
    { class: "pa-suggest stack" },
    h("p", { class: "small muted", text: limit ? `${title} · ${text.length}/${limit} characters` : title }),
    h("p", { class: "pa-text", text }),
    h(
      "div",
      { class: "row" },
      h("button", { class: "sec-btn sm", type: "button", onclick: () => copy(text, `${what} copied`) }, "Copy"),
      portal.fill ? h("button", { class: "sec-btn sm", type: "button", onclick: () => fillOnPage(text, what).catch((e) => showErrorModal(userMessage(e))) }, "Fill on page") : null,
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
    }, err);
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
    }, err);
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
      portal.fill ? null : h("p", { class: "muted small", text: "On LinkedIn, copy and paste into your profile yourself: ApplyAlter doesn't type into LinkedIn." }),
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
  if (!ps.fields) {
    const err = h("div");
    const btn = h("button", { class: "pri-btn full", type: "button" }, "Audit & optimize my profile");
    btn.onclick = () => act(btn, "Reading…", async () => { await readProfile(portal); render(); }, err);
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
  if (ps.own === false && !ps.trusted) {
    return mount(
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "big", text: "This looks like someone else's profile" }),
        h("p", { class: "muted", text: "ApplyAlter only checks your own profile. Open yours (Me → View profile) and try again." }),
        h(
          "div",
          { class: "row" },
          h("button", { class: "sec-btn grow", type: "button", onclick: () => { ps.fields = null; render(); } }, "Back"),
          h("button", { class: "sec-btn grow", type: "button", onclick: () => { ps.trusted = true; render(); } }, "It's my profile"),
        ),
      ),
    );
  }
  return mountAll(changedBanner(), ...(ps.audit ? profileAuditCard(portal) : [profileFieldsForm(portal)]));
}

async function detect() {
  if (!state.me) return;
  state.pageChanged = false;
  renderLoading("Reading this page…");
  const before = state.me.id;
  await sameAccount();
  if (!state.me) return;
  if (state.me.id !== before) return; // sameAccount() already re-read the page for the new account
  state.page = await readTab();
  state.job = null;
  state.jobFrom = null;
  // A form was just submitted and the page changed (often to a "thank you" page): finish that first.
  const pending = state.pendingSubmit && Date.now() - state.pendingSubmit.at < 3 * 60_000 ? state.pendingSubmit : null;
  state.pendingSubmit = null;
  try {
    state.applyContext = null;
    const id = (await findSaved(state.page)) || (pending ? pending.jobId : null);
    if (id) await loadJob(id);
    else if (state.lastJob && Date.now() - state.lastJob.at < 45 * 60_000 && !state.dismissedContexts.has(state.page.tabUrl)) {
      // An application form on another site (Indeed's apply pages, Workday, a careers portal) right after the
      // user looked at a saved job: offer to fill it for that job.
      const sc = await scanForm();
      if (sc.found) {
        await loadJob(state.lastJob.id);
        state.applyContext = { jobId: state.job.id, url: state.page.tabUrl };
        state.tab = "apply";
        state.apply.scan = sc;
      }
    }
    if (pending && state.job) {
      state.tab = "apply";
      if (await pageConfirmsApplied()) await markSubmitted(pending.jobId, pending.appId);
      else state.askSubmit = { jobId: pending.jobId, appId: pending.appId };
    } else if (state.job && state.tab !== "apply") {
      // On a saved job's application form: open the Apply tab.
      const sc = await scanForm();
      if (sc.found && (sc.resumeUpload || sc.fields >= 4)) {
        state.tab = "apply";
        state.apply.scan = sc;
      }
    }
  } catch (e) {
    if (e.status === 401) return;
  }
  render();
}

/* ------------------------------------------------------------------ login */
/* "Signed in as ... · 120 coins" (admins never pay, so no balance for them). */
function showWho() {
  const me = state.me;
  const bar = $("coinbar");
  const authPill = $("auth-pill");
  const tools = $("top-tools");
  if (!me) {
    bar.classList.add("hidden");
    $("coin-pill")?.remove();
    tools?.classList.add("hidden");
    authPill?.classList.remove("hidden");
    renderTabbar();
    return;
  }
  authPill?.classList.add("hidden");
  tools?.classList.remove("hidden");
  renderTabbar();
  if (typeof me.coins !== "number") {
    bar.classList.add("hidden");
    $("coin-pill")?.remove();
    return;
  }
  const low = me.coin_rates && me.coins < (me.coin_rates.resume || 3) + (me.coin_rates.cover_letter || 2) + (me.coin_rates.email || 1);
  bar.classList.add("hidden");
  let pill = $("coin-pill");
  if (!pill) {
    pill = h("a", { id: "coin-pill", class: "coin-pill", target: "_blank", rel: "noopener noreferrer" });
    tools?.prepend(pill);
  }
  pill.href = `${state.baseUrl}/account#coins`;
  pill.textContent = `✦ ${me.coins.toLocaleString("en-IN")}${low ? " · Get more" : ""}`;
  pill.title = `${me.coins.toLocaleString("en-IN")} sparks · ${(me.coins_spent_today || 0).toLocaleString("en-IN")} used today. Sparks pay for AI work.`;
  pill.classList.toggle("low", !!low);
}

/* Brand colour variant (riso | slate | forest) chosen in the site's Admin, sent with /api/auth/me. Remembered so
   the next panel opens in it without a flash; "" (the site's default) keeps the one in panel.html. */
const PALETTES = ["riso", "slate", "forest"];
function applyPalette(name, remember = true) {
  const p = PALETTES.includes(name) ? name : document.documentElement.dataset.palette;
  document.documentElement.dataset.palette = p;
  if (remember && PALETTES.includes(name)) chrome.storage.local.set({ applyalterPalette: name }).catch(() => {});
}

/* The balance changes after an AI action or a purchase on the site: read it again (quietly). */
async function refreshCoins() {
  if (!state.me) return;
  try {
    const res = await fetch(`${state.baseUrl}/api/auth/me`, { credentials: "include" });
    if (res.ok) {
      state.me = await res.json();
      applyPalette(state.me.brand_palette);
      showWho();
    }
  } catch {
    /* offline: keep the old figure */
  }
}

async function checkLogin() {
  // "offline": no internet or wrong site address; "busy": the site answers but the server is waking up/overloaded
  for (const wait of [0, 2000, 5000]) {
    if (wait) await sleep(wait);
    let res;
    try {
      res = await fetch(`${state.baseUrl}/api/auth/me`, { credentials: "include" });
    } catch {
      if (navigator.onLine === false) break;
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      state.me = null;
      return "logged-out";
    }
    if (res.ok) {
      try {
        state.me = await res.json();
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

async function start() {
  renderLoading("Connecting to ApplyAlter…");
  const s = await checkLogin();
  if (s !== "ok") return renderAuth(s);
  applyPalette(state.me.brand_palette);
  showWho();
  loadTodayDue(); // quietly: the badge on the Today tab
  if (state.view !== "tab") return render();
  await detect();
}

/* ------------------------------------------------------------------ views */
/* Views of "This tab" (job, form, search, profile...) go through mount(): when the user is on another bottom tab
   (Today, Jobs, Me), a late async re-render of this tab must not replace what they are looking at. */
function mount(...nodes) {
  if (state.me && state.view !== "tab") return;
  $("main").replaceChildren(...nodes);
}

function mountView(...nodes) {
  $("main").replaceChildren(...nodes);
}

/* A skeleton of the job screen, so the wait shows the shape of what is coming. */
function renderLoading(text) {
  mount(
    h("div", { class: "row small muted", style: "gap:8px;padding:0 2px", "aria-busy": "true" }, h("span", { class: "spinner sm" }), h("span", { text })),
    h(
      "section",
      { class: "card stack", style: "gap:8px" },
      h("div", { class: "skel", style: "height:16px;width:70%" }),
      h("div", { class: "skel", style: "height:11px;width:48%" }),
      h("div", { class: "row", style: "gap:5px" }, h("div", { class: "skel", style: "height:22px;width:64px;border-radius:999px" }), h("div", { class: "skel", style: "height:22px;width:90px;border-radius:999px" })),
    ),
    h("div", { class: "skel", style: "height:140px;border-radius:20px" }),
    h("div", { class: "skel", style: "height:52px;border-radius:14px" }),
    h("div", { class: "skel", style: "height:52px;border-radius:14px" }),
  );
}

function renderAuth(kind) {
  const busy = kind === "busy";
  const offline = kind === "offline" || busy;
  showWho();
  const pill = $("auth-pill");
  if (pill) {
    pill.textContent = busy ? "Server busy" : offline ? "Offline" : "Not signed in";
    pill.classList.remove("hidden");
  }
  if (offline) {
    mount(
      h(
        "section",
        { class: "card center" },
        h("p", { class: "big", text: busy ? "ApplyAlter is waking up" : "You seem to be offline" }),
        h("p", { class: "muted small", text: busy ? MSG.busy : "Check your internet connection and retry." }),
        busy ? reportButton(MSG.busy) : null,
        h("button", { class: "pri-btn full", type: "button", onclick: start }, "Retry connection"),
        busy ? link(state.baseUrl, "Open ApplyAlter", "btn sec-btn full") : null,
        siteAddressBox(),
      ),
    );
    return;
  }
  mount(
    h(
      "section",
      { class: "card stack", style: "padding:18px 16px;gap:12px" },
      h("span", { class: "eyebrow", text: "Job Copilot" }),
      h(
        "div",
        null,
        h("h2", { class: "w-title", text: "Apply smarter, right on any job tab." }),
        h("p", { class: "muted small", style: "margin-top:4px", text: "Works on LinkedIn, Naukri, Indeed & company career pages." }),
      ),
      h(
        "div",
        { class: "perks" },
        h("div", { class: "perk" }, h("span", { class: "perk-tick", text: "✓" }), h("div", null, h("b", { text: "Instant fit score" }), h("span", { class: "muted", text: " — check skills & red flags before applying" }))),
        h("div", { class: "perk" }, h("span", { class: "perk-tick", text: "✓" }), h("div", null, h("b", { text: "Tailored ATS resume" }), h("span", { class: "muted", text: " — tuned to JD using your real proof" }))),
        h("div", { class: "perk" }, h("span", { class: "perk-tick", text: "✓" }), h("div", null, h("b", { text: "1-click form autofill" }), h("span", { class: "muted", text: " + recruiter emails & referrals" }))),
      ),
      link(`${state.baseUrl}/login`, "Log in to ApplyAlter ↗", "btn pri-btn full"),
      h(
        "p",
        { class: "small muted", style: "text-align:center" },
        "Already signed in on web? ",
        h("button", { class: "link", type: "button", onclick: start }, "Check again"),
      ),
      siteAddressBox(),
    ),
  );
}

function render() {
  if (!state.me) return renderAuth("logged-out");
  renderTabbar();
  if (state.view === "today") return renderToday();
  if (state.view === "jobs") return renderJobs();
  if (state.view === "me") return renderMe();
  if (state.job) return renderJob();
  const portal = profilePortal(state.page && state.page.tabUrl);
  if (portal) return renderProfile(portal);
  if (!looksLikeJob(state.page)) return renderNotAJob();
  return renderForm();
}

/* ---- the page isn't a job post: calm Home or Search Scanner */
function renderNotAJob() {
  const p = state.page || {};
  const isSearch = isSearchResultsUrl(p.tabUrl || "");
  mount(
    ...[
      isSearch
        ? null
        : h(
            "div",
            { class: "tab-strip" },
            h("span", { text: !p.readable ? "Chrome can't read this tab" : "No open job post on this tab" }),
            h("button", { class: "scan-pill", type: "button", onclick: detect }, "↻ Scan tab"),
          ),
      searchTrackerBanner(),
      isSearch ? null : findJobsCard(),
      isSearch
        ? h("div", { class: "tab-strip" }, h("span", { text: "Click any job on the left to tailor resume & apply." }))
        : h(
            "div",
            { class: "tab-strip", style: "flex-direction:column;align-items:flex-start;gap:4px;padding:10px 12px" },
            h("strong", { style: "color:var(--ink)", text: "Unfamiliar careers page?" }),
            h(
              "span",
              null,
              "Select the job description on the page and tap ",
              h("b", { text: "Scan tab" }),
              " above, or ",
              link(`${state.baseUrl}/jobs`, "add manually ↗", "link small"),
              ".",
            ),
          ),
    ].filter(Boolean),
  );
}

function changedBanner() {
  if (!state.pageChanged) return null;
  return h(
    "div",
    { class: "detect row between" },
    h("span", null, "You opened another page."),
    h("button", { class: "sec-btn sm", type: "button", onclick: detect }, "Read it"),
  );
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
  const prevTitle = h("p", { class: "big", style: "font-size:17px", text: p.title || "Untitled job" });
  const prevMeta = h("p", { class: "small muted", style: "margin-top:3px", text: [p.company, p.location].filter(Boolean).join(" · ") || "Add company & location" });
  const previewBox = h(
    "div",
    { class: good ? "" : "hidden" },
    prevTitle,
    prevMeta,
    h(
      "div",
      { class: "tab-strip", style: "background:var(--bg);margin-top:8px" },
      h("span", { style: "color:var(--success);font-weight:600", text: `✓ ${(p.description || "").trim().length.toLocaleString()}-char JD ready` }),
      h("button", { class: "link small", type: "button", onclick: () => toggleEdit() }, "View / Edit"),
    ),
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
  const editToggle = h("button", { class: "scan-pill", type: "button", onclick: () => toggleEdit() }, good ? "✎ Edit" : "✓ Done");
  function toggleEdit(forceOpen) {
    const show = forceOpen === true ? true : editFields.classList.contains("hidden");
    editFields.classList.toggle("hidden", !show);
    previewBox.classList.toggle("hidden", show);
    if (!show) {
      prevTitle.textContent = $("f-title")?.value.trim() || "Untitled job";
      prevMeta.textContent = [$("f-company")?.value.trim(), $("f-location")?.value.trim()].filter(Boolean).join(" · ") || "Company";
    }
    editToggle.textContent = show ? "✓ Done" : "✎ Edit";
  }

  const errorSpot = h("div");
  const saveBtn = h("button", { class: "pri-btn full", type: "submit" }, `✦ Save & check my fit${cost("score")}`);
  const laterBtn = h("button", { class: "sec-btn grow", type: "button", title: "Save now, check your fit later. Uses no AI." }, "Save for later");
  laterBtn.addEventListener("click", () => { if (desc.value.trim().length < MIN_DESC) toggleEdit(true); saveJob(laterBtn, errorSpot, false); });
  const skipBtn = h("button", { class: "sec-btn grow muted", type: "button", title: "Mark skipped so it stays dimmed on searches" }, "Not for me");
  skipBtn.addEventListener("click", () => skipUnsavedJob(skipBtn, errorSpot));

  const card = h(
    "div",
    { class: "card stack" },
    h(
      "div",
      { class: "row between" },
      h("span", { class: good ? "pill pill-good" : "pill pill-warn", text: p.site ? `✓ Read from ${p.site}` : good ? "✓ Job found" : "Check job details" }),
      h("div", { class: "row", style: "gap:5px" }, editToggle, h("button", { class: "scan-pill", type: "button", onclick: detect, title: "Read the page again" }, "↻ Re-read")),
    ),
    previewBox,
    editFields,
    errorSpot,
    h(
      "div",
      { class: "chips", style: "padding-top:4px;border-top:1px solid var(--border)" },
      h("span", { class: "pill", text: "✓ Match score" }),
      h("span", { class: "pill", text: "✓ Missing skills" }),
      h("span", { class: "pill", text: "✓ Scam check" }),
    ),
    saveBtn,
    h("div", { class: "grid-2" }, laterBtn, skipBtn),
  );
  const form = h("form", { class: "nj-form stack", novalidate: true }, card);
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
}

async function saveJob(btn, errorSpot, score = true) {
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
    errorSpot.replaceChildren(h("div", { class: "status error", text: `Add ${problems.join(", ")}.` }));
    return;
  }
  await act(btn, "Saving…", async () => {
    const res = await api("/api/jobs/manual", {
      method: "POST",
      body: { url, title: v("f-title"), company: v("f-company"), location: v("f-location"), description: v("f-description"), posted: "", score },
    });
    upsertSavedJobCache(res.job);
    await loadJob(res.job.id);
    state.tab = "match";
    state.scoreNote = !res.duplicate && !res.scored && res.note
      ? (score ? res.note.replace(/^Saved\.\s*/, "") : "Saved for later. Score it when you're ready to apply.")
      : null;
    if (state.searchTracker.active) runSearchHighlight(false);
    render();
    toast(res.duplicate ? "Already in ApplyAlter. Opened it." : res.scored ? "Saved and scored" : score ? "Saved" : "Saved for later");
  }, errorSpot, score ? ["Saving job details", "Reading requirements", "Scoring against your resume"] : ["Saving job details"]);
}

function upsertSavedJobCache(job) {
  if (!job || !job.id) return;
  const idx = state.savedJobs.findIndex((x) => x.id === job.id);
  const compact = { id: job.id, url: job.url || "", title: job.title || "", company: job.company || "", status: job.status || "shortlisted" };
  if (idx >= 0) state.savedJobs[idx] = compact;
  else state.savedJobs.unshift(compact);
}

async function skipUnsavedJob(btn, errorSpot) {
  const v = (id) => ($(id).value || "").trim();
  const title = v("f-title");
  const company = v("f-company");
  const url = v("f-url");
  if (title.length < 2 || company.length < 1) {
    errorSpot.replaceChildren(h("div", { class: "status error", text: "Add a job title and company first to skip." }));
    return;
  }
  const rawDesc = v("f-description");
  const desc =
    rawDesc.length >= MIN_DESC
      ? rawDesc
      : `${title} at ${company}. Skipped directly from browser search results via the ApplyAlter side panel.`;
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
    toast("Marked skipped — dimmed on future searches");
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
  const j = state.job;
  const score = typeof j.score === "number" ? Math.round(j.score) : null;
  const verdict = { strong: "Strong match", good: "Good match", weak: "Weak match", no: "Not a match" }[j.verdict] || (score === null ? "Not scored yet" : "");
  const t = j.trust;
  const trustBadge =
    t && t.level === "scam" ? h("span", { class: "pill pill-bad", text: "⚠ Scam risk" }) :
    t && t.level === "ghost" ? h("span", { class: "pill pill-warn", text: "⚠ Possible ghost" }) :
    t && t.level === "caution" ? h("button", { class: "pill pill-warn", type: "button", onclick: () => { state.tab = "fit"; renderJob(); } }, "⚠ Check before applying") :
    t && t.level === "verified" ? h("span", { class: "pill pill-good", text: "✓ Verified employer" }) : null;
  const liveBadge = j.live_state === "closed" ? h("span", { class: "pill pill-bad", text: "Closed" }) : null;
  const applied = !!j.applied_at || ["applied", "interview", "offer"].includes(j.status);
  const onForm = !!(state.applyContext && state.applyContext.jobId === j.id) || !!state.applySession;
  const sc = state.apply?.scan;
  const view = state.tab || "match";

  if (view !== "match") {
    const subTitles = {
      fit: [score !== null ? `Score: ${score}` : "Fit report", score !== null ? "pill pill-good" : "pill"],
      resume: [j.tailored_resume ? "Tailored ready" : "Not tailored", j.tailored_resume ? "pill pill-good" : "pill"],
      apply: [applied ? "Applied ✓" : onForm || sc?.found ? "Form ready" : "Autofill", applied ? "pill pill-good" : "pill pill-good"],
      outreach: ["Reach out", "pill"],
      interview: [j.interview_prep ? "Pack ready" : "Prep", j.interview_prep ? "pill pill-good" : "pill"],
    };
    const [badgeText, badgeCls] = subTitles[view] || ["", "pill"];
    const body =
      view === "fit" ? matchTab() :
      view === "resume" ? resumeTab() :
      view === "apply" ? applyTab() :
      view === "outreach" ? outreachTab() :
      interviewTab();
    const backBar = h(
      "div",
      { class: "sub-back" },
      h("button", { class: "back-btn", type: "button", onclick: () => { state.tab = "match"; renderJob(); } }, "← Back"),
      h("div", { class: "row", style: "gap:5px" }, badgeText ? h("span", { class: badgeCls, text: badgeText }) : null, h("button", { class: "scan-pill", type: "button", title: "Re-read active tab", onclick: detect }, "↻")),
    );
    mount(...[changedBanner(), submitBanner(), backBar, body].filter(Boolean));
    return;
  }

  // HUB VIEW: Compact Job Strip + Hero Score Card + 4 Clear Action Buttons
  const missing = j.missing || [];
  const matching = j.matching || [];
  const problems = (j.trust?.reasons || []).filter((r) => r.kind !== "ok" && r.kind !== "info");
  const head = h(
    "section",
    { class: "card", style: "padding:12px 13px;gap:8px" },
    h(
      "div",
      { class: "row between", style: "align-items:flex-start" },
      h("div", { class: "min0 grow" }, h("p", { class: "big", text: j.title || "Untitled job" }), h("p", { class: "small muted", text: [j.company, j.location].filter(Boolean).join(" · ") })),
      h("div", { class: "row", style: "gap:4px" }, link(`${state.baseUrl}/jobs/${j.id}`, "↗", "icon-btn"), h("button", { class: "icon-btn", type: "button", title: "Read tab again", onclick: detect }, "↻")),
    ),
    h(
      "div",
      { class: "row wrap", style: "gap:5px" },
      statusPicker(),
      trustBadge,
      liveBadge,
      problems.length ? h("button", { class: "pill pill-warn", type: "button", onclick: () => { state.tab = "fit"; renderJob(); } }, `⚠ ${problems.length} warning${problems.length > 1 ? "s" : ""}`) : null,
    ),
  );

  const errScore = h("div");
  const scoreCard = h("section", { class: "card card-dark", style: "gap:9px" });
  if (score === null) {
    const scoreBtn = h("button", { class: "pri-btn full", type: "button" }, `✦ Score against my resume${cost("score")}`);
    scoreBtn.addEventListener("click", () =>
      act(scoreBtn, "Scoring…", async () => {
        state.job = await api(`/api/jobs/${j.id}/score`, { method: "POST" });
        state.scoreNote = null;
        renderJob();
      }, errScore, ["Reading job requirements", "Matching against your resume", "Calculating fit score"]),
    );
    scoreCard.append(
      h("span", { class: "small", style: "color:var(--on-deep-muted)", text: "Your Fit · Not scored yet" }),
      h("p", { class: "small", style: "color:var(--on-deep-faint)", text: state.scoreNote || "Score this job against your resume before tailoring or applying." }),
      scoreBtn,
      errScore,
    );
  } else {
    scoreCard.append(
      h("div", { class: "row between" }, h("span", { class: "small", style: "color:var(--on-deep-muted)", text: `Your Fit · ${verdict}` }), h("button", { class: "why-pill", type: "button", onclick: () => { state.tab = "fit"; renderJob(); } }, `Why ${score}? →`)),
      h("div", { class: "row", style: "align-items:baseline;gap:6px" }, h("p", { class: "match-num", text: String(score) }), h("span", { class: "small", style: "color:var(--on-deep-muted)", text: "/ 100 fit" })),
      j.reason ? h("p", { class: "small", style: "color:var(--on-deep-muted)", text: j.reason }) : null,
      matching.length || missing.length
        ? h("div", { class: "chips" }, ...matching.slice(0, 6).map((s) => h("span", { class: "chip", text: `✓ ${s}` })), ...missing.slice(0, 3).map((s) => h("span", { class: "chip miss", text: `✕ ${s}` })))
        : null,
    );
  }

  const ta = j.tailor_audit || {};
  const proven = ta.coverage?.proven_pct ?? ta.coverage?.after_pct ?? null;
  const openScreen = (k) => { state.tab = k; renderJob(); };
  // Guided next steps: done ones get a tick, the next one is the single highlighted button.
  const interviewing = ["interview", "offer"].includes(j.status);
  const appliedOn = j.applied_at ? ` · ${new Date(j.applied_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "";
  const steps = [
    {
      key: "resume",
      title: "Tailor resume",
      done: !!j.tailored_resume,
      sub: j.tailored_resume ? (proven !== null ? `Ready · ${Math.round(proven)}% of the job's asks proven` : "Ready · edit, fix gaps & download PDF") : "Rewrite your resume honestly for this job",
      go: j.tailored_resume ? "Edit →" : "Make →",
    },
    {
      key: "apply",
      title: applied ? "Applied" : "Apply with autofill",
      done: applied,
      sub: applied ? `Applied${appliedOn}` : onForm || sc?.found ? "Form found on this page · press to fill" : "Fill the form, attach PDF & write AI answers",
      go: applied ? "View →" : "Fill →",
    },
    { key: "outreach", title: "Reach out", done: false, sub: "Recruiters, referrals, email & cover letter", go: j.hr_email || j.cover_letter ? "Ready →" : "Open →" },
  ];
  if (interviewing) {
    const qs = (j.interview_prep?.questions || []).length;
    steps.push({ key: "interview", title: "Prepare for the interview", done: false, sub: qs ? `${qs} likely questions ready` : "Likely questions, weak spots & mock", go: "Prep →" });
  }
  const next = interviewing ? "interview" : (onForm || sc?.found) && !applied ? "apply" : (steps.find((s) => !s.done) || {}).key;
  const actions = h(
    "div",
    { class: "hsteps" },
    h("span", { class: "mini-lbl", text: "Your next steps" }),
    ...steps.map((s, i) =>
      h(
        "button",
        { class: `hstep${s.done ? " done" : ""}${s.key === next ? " next" : ""}`, type: "button", onclick: () => openScreen(s.key) },
        h("span", { class: "hstep-n", text: s.done ? "✓" : String(i + 1) }),
        h("span", { class: "min0" }, h("span", { class: "na-title", text: s.title }), h("span", { class: "na-sub", text: s.sub })),
        h("span", { class: "hstep-go", text: s.go }),
      ),
    ),
  );
  const prepLink = interviewing
    ? null
    : h("div", { class: "row between small muted", style: "padding:0 2px" }, h("span", { text: "Got an interview call?" }), h("button", { class: "link small", type: "button", onclick: () => openScreen("interview") }, "Prep likely questions →"));
  // Opened from the Today or Jobs list: a way back to it, and to the job post itself.
  const fromBar = state.jobFrom
    ? h(
        "div",
        { class: "sub-back" },
        h("button", { class: "back-btn", type: "button", onclick: () => { const v = state.jobFrom; state.jobFrom = null; setView(v); } }, `← ${state.jobFrom === "today" ? "Today" : "Your jobs"}`),
        link(j.url, "Open job post ↗", "link small"),
      )
    : null;

  mount(...[fromBar, changedBanner(), submitBanner(), head, scoreCard, actions, prepLink].filter(Boolean));
}

function statusPicker() {
  const j = state.job;
  const sel = h("select", { class: "status-select", "aria-label": "Application status" },
    Object.entries(STATUS_LABELS).map(([key, label]) => h("option", { value: key, selected: j.status === key }, label)));
  sel.addEventListener("change", () => {
    const key = sel.value;
    const label = STATUS_LABELS[key];
    sel.disabled = true;
    api(`/api/jobs/${j.id}`, { method: "PATCH", body: { status: key } })
      .then((updated) => {
        state.job = { ...state.job, ...updated };
        upsertSavedJobCache(state.job);
        state.followup = undefined;
        if (state.searchTracker.active) runSearchHighlight(false);
        renderJob();
        toast(key === "applied" ? "Marked as applied. ApplyAlter will remind you to follow up." : `Moved to ${label}`);
      })
      .catch((e) => {
        sel.disabled = false;
        sel.value = j.status;
        showErrorModal(userMessage(e));
      });
  });
  return sel;
}

/* ---- Fit Report, Trust & Follow-up Sub-Screen */
function matchTab() {
  const j = state.job;
  const wrap = h("div", { class: "stack" });
  const err = h("div");

  if (typeof j.score !== "number") {
    const b = h("button", { class: "pri-btn full", type: "button" }, `Score against my resume${cost("score")}`);
    b.addEventListener("click", () =>
      act(b, "Scoring…", async () => {
        state.job = await api(`/api/jobs/${j.id}/score`, { method: "POST" });
        state.scoreNote = null;
        renderJob();
      }, err, ["Reading job requirements", "Matching against your resume", "Calculating fit score"]),
    );
    wrap.append(h("section", { class: "card stack" }, h("p", { class: "muted", text: state.scoreNote || "This job hasn't been scored yet." }), b, err));
  }

  const matching = j.matching || [];
  const missing = j.missing || [];
  if (j.reason || matching.length || missing.length) {
    wrap.append(
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "big", text: `Why ${typeof j.score === "number" ? Math.round(j.score) : "this fit"}?` }),
        j.reason ? h("p", { class: "small", text: j.reason }) : null,
        matching.length ? h("p", { class: "section-title", text: "You have" }) : null,
        matching.length ? h("div", { class: "chips" }, matching.map((s) => h("span", { class: "chip", text: s }))) : null,
        missing.length ? h("p", { class: "section-title", text: "Missing or unproven" }) : null,
        missing.length ? h("div", { class: "chips" }, missing.map((s) => h("span", { class: "chip miss", text: s }))) : null,
        missing.length ? h("button", { class: "pri-btn sm", type: "button", onclick: () => { state.tab = "resume"; renderJob(); } }, "Fix unproven gaps in Resume →") : null,
      ),
    );
  }

  const problems = (j.trust?.reasons || []).filter((r) => r.kind !== "ok" && r.kind !== "info");
  wrap.append(
    h(
      "section",
      { class: "card stack" },
      h("div", { class: "row between" }, h("p", { class: "big", text: "Hiring check" }), h("span", { class: problems.length ? "pill pill-warn" : "pill pill-good", text: problems.length ? `${problems.length} warning${problems.length > 1 ? "s" : ""}` : "Low risk" })),
      problems.length
        ? h("ul", { class: "bullets small" }, problems.map((r) => h("li", { text: r.text })))
        : h("p", { class: "small muted", text: "No scam or ghost job signals found on this posting." }),
    ),
  );

  if (j.applied_at && !["interview", "offer", "rejected"].includes(j.status)) {
    const box = h("div", { class: "stack" });
    wrap.append(h("section", { class: "card stack", id: "acc-followup" }, h("p", { class: "big", text: "Follow-up" }), box));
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
      section.querySelector("p.big")?.after(h("span", { class: "pill pill-warn", style: "align-self:flex-start", text: "Due now" }));
    }
  }
  const sentBtn = h("button", { class: "sec-btn sm", type: "button" }, "I sent it");
  sentBtn.addEventListener("click", () =>
    act(sentBtn, "Saving…", async () => {
      const updated = await api(`/api/jobs/${j.id}/followup`, { method: "POST" });
      state.job = { ...state.job, ...updated };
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
function resumeTab() {
  const j = state.job;
  const r = j.tailored_resume;
  const err = h("div");
  const gen = h("button", { class: r ? "sec-btn sm" : "pri-btn full", type: "button" }, (r ? "Rewrite" : "Tailor my resume for this job") + cost("resume"));
  gen.addEventListener("click", () => {
    act(gen, "Tailoring…", async () => {
      const res = await api(`/api/jobs/${j.id}/resume`, { method: "POST" });
      state.job = { ...state.job, tailored_resume: res.tailored_resume, has_tailored_resume: true };
      if (state.job.status === "new") state.job.status = "shortlisted";
      try {
        const keepTab = state.tab;
        await loadJob(j.id); // the rule check, proof % and fit with the new resume
        state.tab = keepTab;
      } catch { /* the resume itself is saved; the extras show on the next open */ }
      state.rv = null;
      renderJob();
      toast("Tailored resume ready");
    }, err, [
      "Reading job keywords",
      "Matching your experience",
      "Rewriting summary & bullets",
      "Formatting ATS resume",
    ]);
  });

  if (!r) {
    return h(
      "section",
      { class: "card stack" },
      h("p", { class: "big", text: "A resume written for this job" }),
      h("p", { class: "muted", text: "ApplyAlter rewrites your resume around this job's skills and keywords, using only facts already in your resume. Then download it as a PDF." }),
      gen,
      err,
    );
  }

  return resumeReady(gen, err);
}

/* ---- Resume, once tailored: the same tools as the website's Resume tab.
   Status (must-fix count, proof %, fit with this resume), then three views:
   Fix (questions from the rule check and the job's asks), Make it stronger (questions built from this resume),
   Changes (what was rewritten). Every answer goes in as one refine; nothing is written that the user didn't pick. */
const COUNTABLE = /\b(dashboards?|pages?|screens?|templates?|components?|modules?|features?|apis?|endpoints?|clients?|brands?|users?|students?|customers?|projects?|apps?|websites?|reports?|tests?|bugs?)\b/i;
const cleanLabel = (x) => String(x || "").replace(/\s*\([^)]*\)\s*/g, " ").replace(/^\s*i\s+(know|have)\s+/i, "").replace(/\s+/g, " ").trim();
const uniqLabels = (list) => [...new Map((list || []).map(cleanLabel).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];

function rv() {
  const j = state.job;
  if (!state.rv || state.rv.jobId !== j.id) {
    state.rv = {
      jobId: j.id,
      view: "preview",
      subFix: "fix",
      hl: true,
      fix: { i: 0, ans: {}, own: {}, off: [], end: false, extra: "", showAuto: false },
      strong: { qs: null, i: 0, open: "m", ans: {}, end: false, extra: "" },
    };
  }
  return state.rv;
}

function notMine(jobId) {
  try { return JSON.parse(localStorage.getItem(`applyalter:not-mine:${jobId}`) || "[]"); } catch { return []; }
}

function fixSteps(r, issues, dismissed) {
  const jobs = (r.experience || []).map((e) => e.company || e.title).filter(Boolean);
  const steps = [];
  for (const it of issues.filter((x) => x.fix === "user")) {
    const name = (it.items || [])[0] || "this job";
    if (it.id === "role_empty" || it.id === "role_thin") {
      steps.push({ key: `${it.id}:${name}`, kind: "must", multi: true,
        q: it.id === "role_empty" ? `What did you mainly do at ${name}?` : `One more thing you did at ${name}?`,
        why: it.id === "role_empty" ? "It has no lines. A job with nothing under it reads as “did nothing there”." : "Every job needs at least 2 lines.",
        chips: ["Built UI screens", "Fixed bugs and UI issues", "Landing / marketing pages", "Worked on an existing product", "Built APIs / backend"],
        fact: (p, own) => `At ${name} I: ${[...p, own].filter(Boolean).join("; ")}. Write 2-3 lines under ${name} from exactly this.` });
    } else if (it.id === "skill_no_proof") {
      for (const sk of (it.items || []).slice(0, 4)) {
        steps.push({ key: `proof:${sk}`, kind: it.severity === "low" ? "opt" : "must", multi: true,
          q: `Where did you use ${sk}?`, why: "It's in Skills, but no line says where. Interviewers ask.",
          chips: [...jobs, "Side project"], no: "Don't know it · remove",
          fact: (p, own) => `I used ${sk} at ${[...p, own].filter(Boolean).join(", ")}. Mention it in a line there.`, noFact: `Remove ${sk} from Skills.` });
      }
    } else if (it.id === "no_numbers") {
      const role = (r.experience || []).find((e) => (e.company || e.title) === name);
      const hit = (role?.bullets || []).map((b) => (b.match(COUNTABLE) || [])[1]).find(Boolean);
      const noun = hit ? (hit.toLowerCase().endsWith("s") ? hit.toLowerCase() : `${hit.toLowerCase()}s`) : "";
      steps.push({ key: `num:${name}`, kind: "opt",
        q: noun ? `About how many ${noun} at ${name}?` : `Something you can count at ${name}?`,
        why: "Optional. One real number makes a line far more believable. A rough number is fine.",
        chips: noun ? ["3", "5+", "10+", "20+", "50+"] : [], no: "Not sure",
        fact: (p, own) => (noun && p[0] ? `At ${name}: about ${p[0]} ${noun}${own ? ` (${own})` : ""}.` : `At ${name}: ${own}.`) + " Put this number in the matching line." });
    }
  }
  const yes = jobs.map((x) => `Yes, at ${x}`);
  const fromYes = (p) => p.map((x) => x.replace(/^Yes, at /, ""));
  for (const sk of uniqLabels(r.notes?.not_claimed)) {
    if (dismissed.includes(sk.toLowerCase())) continue;
    steps.push({ key: `skill:${sk}`, kind: "job", multi: true, q: `Have you used ${sk}?`, why: "The job asks for it. Only say yes if you have.",
      chips: [...yes, "Yes, in a side project"], no: "No",
      fact: (p, own) => `I have used ${sk} at ${[...fromYes(p), own].filter(Boolean).join(", ")}. Add it to Skills and to a line there.` });
  }
  for (const w of uniqLabels(r.notes?.not_shown)) {
    if (dismissed.includes(w.toLowerCase())) continue;
    steps.push({ key: `work:${w}`, kind: "job", multi: true, q: `Have you done this: ${w.charAt(0).toLowerCase()}${w.slice(1)}?`,
      why: "The job asks for it. Tap where, or add a few words on what it was.", chips: yes, no: "No",
      fact: (p, own) => `I have done "${w}" at ${fromYes(p).join(", ")}${own ? `: ${own}` : ""}. Write it in my own terms under that job, not copied from the job post.` });
  }
  const order = { must: 0, job: 1, opt: 2 };
  return steps.sort((x, y) => order[x.kind] - order[y.kind]).slice(0, 10);
}

/* Send one refine with the given note, then reload the job (new issues, proof %, fit score). */
async function refineWith(btn, errSpot, note, after) {
  const j = state.job;
  await act(btn, "Updating…", async () => {
    await api(`/api/jobs/${j.id}/resume/refine`, { method: "POST", body: { updates: { custom_notes: note }, save_to_master: false } });
    const keepTab = state.tab;
    await loadJob(j.id);
    state.tab = keepTab;
    state.rv = null;
    if (after) after();
    renderJob();
    toast("Resume updated");
  }, errSpot, ["Reading your answers", "Writing them into your resume", "Checking it again"]);
}

async function downloadPdf(btn, template) {
  const j = state.job;
  await act(btn, "Making PDF…", async () => {
    const res = await fetch(`${state.baseUrl}/api/resume/pdf`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume: j.tailored_resume, template }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(errorText(body, res.status), res.status);
    }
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

function renderHighlightedText(text, kws) {
  const list = (kws || []).filter((k) => String(k || "").trim().length > 1).sort((a, b) => b.length - a.length);
  if (!list.length || !text) return [text || ""];
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${list.map(escRe).join("|")})`, "gi");
  return String(text).split(re).filter((p) => p !== "").map((part) =>
    list.some((k) => k.toLowerCase() === part.toLowerCase()) ? h("span", { class: "hl", text: part }) : part,
  );
}

function renderEditablePaper(r, jobId) {
  const v = rv();
  const kws = r.notes?.keywords_used || [];
  const saveState = h("span", { class: "small muted", text: "Click any line to edit · ✓ Saved" });
  let saveTimer;
  const saveEdit = () => {
    saveState.textContent = "Saving…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const res = await api(`/api/jobs/${jobId}/resume`, { method: "PUT", body: r });
        if (state.job && state.job.id === jobId) {
          state.job.tailored_resume = res.tailored_resume || r;
          if (res.coverage && state.job.tailor_audit) state.job.tailor_audit.coverage = res.coverage;
          if (res.issues && state.job.tailor_audit) state.job.tailor_audit.issues = res.issues;
        }
        saveState.textContent = "Click any line to edit · ✓ Saved";
      } catch {
        saveState.textContent = "Couldn't save edit";
      }
    }, 850);
  };
  const ed = (tag, cls, text, onSave) => {
    const el = h(tag, { class: cls, contenteditable: "true" }, ...renderHighlightedText(text, kws));
    el.addEventListener("input", () => { onSave(el.textContent || ""); saveEdit(); });
    return el;
  };
  const paper = h(
    "div",
    { class: "resume-paper", "data-highlights": v.hl ? "on" : "off" },
    h(
      "div",
      null,
      h("strong", { style: "font-size:16px;display:block", text: r.name || "Your Name" }),
      ed("span", "block", r.headline || "", (t) => { r.headline = t.trim(); }),
      h("span", { class: "small muted block", style: "font-size:10.5px", text: [r.contact?.location, r.contact?.email, r.contact?.phone].filter(Boolean).join(" · ") }),
    ),
    r.summary ? h("div", null, h("p", { class: "rp-sec", text: "Summary" }), ed("p", "", r.summary, (t) => { r.summary = t.trim(); })) : null,
    (r.experience || []).length
      ? h(
          "div",
          null,
          h("p", { class: "rp-sec", text: "Experience" }),
          ...(r.experience || []).slice(0, 4).map((e) =>
            h(
              "div",
              { style: "margin-bottom:6px" },
              h("div", { class: "row between" }, h("strong", { text: `${e.title || ""}${e.company ? ` · ${e.company}` : ""}` }), h("span", { class: "muted", style: "font-size:10.5px", text: [e.start, e.end || "Present"].filter(Boolean).join("–") })),
              h("ul", { class: "rp-ul" }, ...(e.bullets || []).map((b, bi) => ed("li", "", b, (t) => { e.bullets[bi] = t.trim(); }))),
            ),
          ),
        )
      : null,
    (r.skills || []).length
      ? h(
          "div",
          null,
          h("p", { class: "rp-sec", text: "Skills" }),
          h("p", { class: "small", text: (r.skills || []).flatMap((g) => g.items || []).filter(Boolean).join(" · ") }),
        )
      : null,
  );
  const hlBtn = h("button", { class: "scan-pill", type: "button", onclick: () => { v.hl = !v.hl; paper.setAttribute("data-highlights", v.hl ? "on" : "off"); hlBtn.textContent = `Highlights: ${v.hl ? "ON" : "OFF"}`; } }, `Highlights: ${v.hl ? "ON" : "OFF"}`);
  return h("div", { class: "stack" }, h("div", { class: "row between" }, saveState, hlBtn), paper);
}

function resumeReady(gen, err) {
  const j = state.job;
  const r = j.tailored_resume;
  const v = rv();
  const ta = j.tailor_audit || {};
  const issues = ta.issues || [];
  const cov = ta.coverage || {};
  const serious = issues.filter((x) => x.severity === "high" || x.severity === "medium").length;
  const raw = cov.proven_pct ?? cov.after_pct ?? null;
  const after = raw !== null && serious > 0 ? Math.min(raw, 95) : raw;
  const before = cov.before_pct ?? null;
  const steps = fixSteps(r, issues, notMine(j.id));
  const autos = issues.filter((x) => x.fix === "ai");
  const toFix = steps.length + autos.length;

  gen.textContent = "↻ Re-tailor";
  gen.className = "scan-pill";
  gen.title = `Tailor again${cost("resume")}`;

  const head = h(
    "div",
    { class: "row between" },
    h("div", null, h("p", { class: "big", text: "Tailored resume" }), after !== null ? h("span", { class: "small muted", text: `Proven skills ${before !== null ? `${Math.round(before)}% → ` : ""}${Math.round(after)}%` }) : null),
    gen,
  );

  const tabs = h(
    "div",
    { class: "utabs", role: "tablist" },
    [
      ["preview", "Resume", null],
      ["fix", "Fix & Boost", toFix ? String(toFix) : null],
      ["changes", "Changes", null],
    ].map(([key, label, badge]) =>
      h(
        "button",
        { type: "button", role: "tab", class: `utab${v.view === key ? " on" : ""}`, "aria-selected": v.view === key ? "true" : "false", onclick: () => { v.view = key; renderJob(); } },
        label,
        badge ? h("span", { class: "pill pill-warn", text: badge }) : null,
      ),
    ),
  );

  let body;
  if (v.view === "preview") {
    const nudge = toFix
      ? h("button", { class: "tab-strip", type: "button", style: "background:var(--warning-soft);border-color:transparent;color:var(--ink)", onclick: () => { v.view = "fix"; renderJob(); } }, h("span", null, h("b", { text: `${toFix} quick win${toFix > 1 ? "s" : ""}` }), " can boost proven match"), h("strong", { text: "Fix →" }))
      : null;
    body = h("div", { class: "stack" }, nudge, renderEditablePaper(r, j.id));
  } else if (v.view === "fix") {
    const modeSeg = h(
      "div",
      { class: "seg2" },
      h("button", { type: "button", class: v.subFix === "fix" ? "on" : "", onclick: () => { v.subFix = "fix"; renderJob(); } }, `Fix gaps${toFix ? ` (${toFix})` : ""}`),
      h("button", { type: "button", class: v.subFix === "stronger" ? "on" : "", onclick: () => { v.subFix = "stronger"; renderJob(); } }, "Make stronger"),
    );
    const tip = r.notes?.shortlist_tip ? h("div", { class: "tab-strip", style: "flex-direction:column;align-items:flex-start;gap:3px" }, h("strong", { style: "color:var(--ink)", text: "Shortlist tip" }), h("span", { text: r.notes.shortlist_tip })) : null;
    body = h("section", { class: "card stack" }, modeSeg, v.subFix === "fix" ? fixView(r, steps, autos) : strongerView(), tip);
  } else {
    body = changesView(r);
  }

  // Sticky Bottom Dock: AI Tweak + Choose PDF Layout & Download
  const tweakBtn = h("button", { class: "sec-btn", style: "width:auto", type: "button" }, "✦ AI Tweak");
  tweakBtn.addEventListener("click", () => {
    openExtSheet("AI Tweak (Free)", (box) => {
      const sheetErr = h("div");
      const inp = h("input", { type: "text", placeholder: "e.g. Emphasize Next.js App Router SSR..." });
      const applyBtn = h("button", { class: "pri-btn sm", type: "button" }, "Apply");
      const runNote = (txt) => refineWith(applyBtn, sheetErr, txt, () => { closeExtSheet(); v.view = "preview"; });
      applyBtn.addEventListener("click", () => { const val = inp.value.trim(); if (val) runNote(val); else toast("Type a note first"); });
      box.append(
        h("p", { class: "small muted", text: "Quick presets or type your own instruction:" }),
        h("div", { class: "chips" },
          ["Make summary shorter and punchier", "Bring core backend/frontend metrics higher", "Emphasize system ownership"].map((p) =>
            h("button", { class: "chip-btn", type: "button", onclick: () => runNote(p) }, p))),
        h("div", { class: "row" }, inp, applyBtn),
        sheetErr,
      );
    });
  });

  const dlBtn = h("button", { class: "pri-btn grow", type: "button" }, "↓ Download PDF");
  dlBtn.addEventListener("click", () => {
    const tplKey = "applyalter:pdf-template";
    let cur = localStorage.getItem(tplKey) || "classic";
    openExtSheet("Choose PDF layout & download", (box) => {
      const tpls = [
        ["classic", "Classic (ATS Safe)", "Clean 1-column · Best for Workday & Greenhouse"],
        ["modern", "Modern (Warm Ink)", "Deep teal headers · Balanced visual hierarchy"],
        ["compact", "Compact (1-Page Fit)", "Tighter spacing to fit extra impact bullets"],
      ];
      const optsWrap = h("div", { class: "stack" });
      const confirmBtn = h("button", { class: "pri-btn full", type: "button" }, "↓ Download PDF");
      const renderOpts = () => {
        optsWrap.replaceChildren(
          ...tpls.map(([id, title, sub]) =>
            h(
              "button",
              { type: "button", class: `tpl-opt${cur === id ? " on" : ""}`, onclick: () => { cur = id; localStorage.setItem(tplKey, id); renderOpts(); } },
              h("div", null, h("b", { style: "display:block", text: title }), h("span", { class: "small muted", text: sub })),
              cur === id ? h("span", { class: "pill pill-good", text: "Selected" }) : null,
            ),
          ),
        );
      };
      renderOpts();
      confirmBtn.addEventListener("click", () => downloadPdf(confirmBtn, cur).then(() => closeExtSheet()));
      box.append(optsWrap, confirmBtn);
    });
  });

  const dock = h("div", { class: "res-dock" }, tweakBtn, dlBtn);
  return h("div", { class: "stack" }, head, err, tabs, body, dock);
}

function fixView(r, steps, autos) {
  const j = state.job;
  const f = rv().fix;
  const left = j.tailor_audit?.refinements_left ?? 3;
  const costText = left > 0 ? "free" : cost("resume_bullet").replace(" · ", "") || "uses sparks";
  const err = h("div");
  if (!steps.length && !autos.length) {
    return h("div", { class: "rs-empty" }, h("p", { class: "big", text: "✓ Nothing a recruiter would question" }), h("p", { class: "small muted", text: "Every job has its own lines, every skill has proof, the years add up." }));
  }
  const autoOn = autos.filter((x) => !f.off.includes(x.title));
  const answered = steps.filter((s) => (f.ans[s.key] === "no" ? !!s.noFact : (Array.isArray(f.ans[s.key]) && f.ans[s.key].length) || (f.own[s.key] || "").trim()));
  const changes = autoOn.length + answered.length + (f.extra.trim() ? 1 : 0);
  const out = h("div", { class: "stack" });

  if (autos.length) {
    out.append(h("button", { class: "rs-auto", type: "button", onclick: () => { f.showAuto = !f.showAuto; renderJob(); } }, `✓ ${autoOn.length} fixed for you · ${autos.map((x) => x.title).join(", ")} ${f.showAuto ? "▴" : "▾"}`));
    if (f.showAuto) {
      out.append(h("div", { class: "stack" }, autos.map((x) => {
        const cb = h("input", { type: "checkbox", checked: !f.off.includes(x.title) });
        cb.addEventListener("change", () => { f.off = cb.checked ? f.off.filter((t) => t !== x.title) : [...f.off, x.title]; renderJob(); });
        return h("label", { class: "rs-check" }, cb, h("span", null, x.title, h("span", { class: "small muted block", text: x.detail })));
      })));
    }
  }

  if (f.end || !steps.length) {
    const extra = h("input", { class: "rs-input", placeholder: "Anything else to add? (optional)", value: f.extra });
    extra.addEventListener("input", () => { f.extra = extra.value; });
    extra.addEventListener("change", () => renderJob());
    const apply = h("button", { class: "pri-btn", type: "button", disabled: !changes }, `Apply ${changes || ""} · ${costText}`);
    apply.addEventListener("click", () => {
      const lines = [];
      if (autoOn.length) lines.push("Fix these resume problems using ONLY facts already in the resume or master resume. Never invent a tool, number or duty, and never move a line to a different job:", ...autoOn.map((it) => `- ${it.title}. ${it.detail}${it.items?.length ? ` (${it.items.slice(0, 5).join("; ")})` : ""}`));
      const facts = steps.map((st) => {
        const a = f.ans[st.key];
        if (a === "no") return st.noFact || "";
        if (a === "skip") return "";
        const p = Array.isArray(a) ? a : [];
        const o = (f.own[st.key] || "").trim();
        return p.length || o ? st.fact(p, o) : "";
      }).filter(Boolean);
      if (facts.length) lines.push("The candidate's own answers (true facts; use them exactly, under the right job):", ...facts.map((x) => `- ${x}`));
      if (f.extra.trim()) lines.push(`Also add, from the candidate: ${f.extra.trim()}`);
      const noes = steps.filter((st) => f.ans[st.key] === "no" && /^(skill|work):/.test(st.key)).map((st) => st.key.split(":").slice(1).join(":").toLowerCase());
      if (noes.length) try { localStorage.setItem(`applyalter:not-mine:${j.id}`, JSON.stringify([...notMine(j.id), ...noes])); } catch { /* ignore */ }
      if (lines.length) refineWith(apply, err, lines.join("\n"));
    });
    out.append(
      h("p", { class: "big", text: changes ? `${changes} change${changes > 1 ? "s" : ""} ready` : "Nothing picked yet" }),
      extra,
      h("div", { class: "row" }, steps.length ? h("button", { class: "link", type: "button", onclick: () => { f.end = false; f.i = Math.max(0, steps.length - 1); renderJob(); } }, "← Back") : null, h("span", { class: "grow" }), apply),
      err,
    );
    return out;
  }

  const s = steps[Math.min(f.i, steps.length - 1)];
  const a = f.ans[s.key];
  const picked = Array.isArray(a) ? a : [];
  const canNext = a !== undefined || !!(f.own[s.key] || "").trim();
  const KIND = { must: ["Must fix", "rs-dot-r"], job: ["Job asks", "rs-dot-y"], opt: ["Optional", "rs-dot-m"] }[s.kind];
  const pick = (c) => {
    if (c === "no") f.ans[s.key] = "no";
    else {
      const cur = picked;
      const next = s.multi ? (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]) : [c];
      if (next.length) f.ans[s.key] = next; else delete f.ans[s.key];
    }
    renderJob();
  };
  const own = h("input", { class: "rs-input", placeholder: "Or in your own words", value: f.own[s.key] || "" });
  own.addEventListener("input", () => { f.own[s.key] = own.value; });
  own.addEventListener("change", () => renderJob());
  out.append(
    h("div", { class: "rs-bars", "aria-hidden": "true" }, steps.map((st, k) => h("span", { class: k === f.i ? "on" : f.ans[st.key] !== undefined || (f.own[st.key] || "").trim() ? "ok" : "" }))),
    h("p", { class: "rs-kind" }, h("span", { class: `rs-dot ${KIND[1]}` }), `${KIND[0]} · ${f.i + 1} of ${steps.length}`),
    h("p", { class: "rs-q", text: s.q }),
    h("p", { class: "small muted", text: s.why }),
    h("div", { class: "chips" },
      s.chips.map((c) => h("button", { type: "button", class: `chip-btn${picked.includes(c) ? " on" : ""}`, "aria-pressed": picked.includes(c) ? "true" : "false", onclick: () => pick(c) }, c)),
      s.no ? h("button", { type: "button", class: `chip-btn no${a === "no" ? " on" : ""}`, onclick: () => pick("no") }, s.no) : null),
    own,
    h("div", { class: "row" },
      f.i > 0 ? h("button", { class: "link", type: "button", onclick: () => { f.i--; renderJob(); } }, "← Back") : null,
      h("span", { class: "grow" }),
      h("button", { class: canNext ? "pri-btn sm" : "sec-btn sm", type: "button", onclick: () => {
        if (!canNext) f.ans[s.key] = "skip";
        if (f.i >= steps.length - 1) f.end = true; else f.i++;
        renderJob();
      } }, canNext ? (f.i < steps.length - 1 ? "Next →" : "Done →") : "Skip →")),
  );
  return out;
}

/* Make it stronger: questions built from this resume (POST /api/jobs/{id}/resume/questions, free). */
const OWN = "__own";
const NOTSURE = "__ns";
function strongerView() {
  const j = state.job;
  const st = rv().strong;
  const err = h("div");
  if (!st.qs || !st.qs.length) {
    const b = h("button", { class: "pri-btn", type: "button" }, "Start · free");
    b.addEventListener("click", () => act(b, "Reading your resume…", async () => {
      const res = await api(`/api/jobs/${j.id}/resume/questions`, { method: "POST" });
      st.qs = res.questions || [];
      if (!st.qs.length) toast("Your resume already answers what we'd ask.");
      renderJob();
    }, err));
    return h("div", { class: "stack" },
      h("p", { class: "small", text: "A few quick questions about what you really did: what you owned, how many used it, what you fixed. Tap what's true; we write the line." }),
      b, err);
  }
  const qs = st.qs;
  const E = { picks: [], own: "", f: "", fOwn: "" };
  const A = (k) => st.ans[k] || E;
  const mainDone = (q, a) => a.picks.length > 0 && (!a.picks.includes(OWN) || !!a.own.trim());
  const isDone = (q, a) => mainDone(q, a) && (a.picks.includes(NOTSURE) || q.multi || !q.follow || a.picks.includes(OWN) || (!!a.f && (a.f !== OWN || !!a.fOwn.trim())));
  const fText = (a) => (a.f === OWN ? a.fOwn.trim() : a.f === NOTSURE ? "" : a.f);
  const lines = (q, a) => {
    if (!mainDone(q, a) || a.picks.includes(NOTSURE)) return [];
    const f = fText(a);
    const out = a.picks.filter((p) => p !== OWN).map((p) => {
      const line = q.options.find((o) => o.label === p)?.line || p;
      return line.includes("{f}") ? line.replace(/\s*\{f\}\s*/, f ? ` ${f} ` : " ").replace(/\s+/g, " ").trim() : line;
    });
    if (a.picks.includes(OWN) && a.own.trim()) out.push(`In your words: “${a.own.trim()}${f ? ` · ${f}` : ""}”`);
    return out;
  };
  const ready = qs.flatMap((q, k) => lines(q, A(k)).map((line) => ({ job: q.job, q: q.q, line })));
  const bars = h("div", { class: "rs-bars", "aria-hidden": "true" }, qs.map((q, k) => h("span", { class: k === st.i && !st.end ? "on" : isDone(q, A(k)) ? "ok" : "" })));

  if (st.end) {
    const extra = h("input", { class: "rs-input", placeholder: "Anything else to add? (optional)", value: st.extra });
    extra.addEventListener("input", () => { st.extra = extra.value; });
    extra.addEventListener("change", () => renderJob());
    const add = h("button", { class: "pri-btn", type: "button", disabled: !ready.length && !st.extra.trim() }, `Add ${ready.length || ""} to resume`);
    add.addEventListener("click", () => {
      const facts = ready.map((x) => (x.line.startsWith("In your words:") ? `- At ${x.job}: ${x.q} ${x.line.replace("In your words: ", "")}` : `- At ${x.job}: ${x.line}`));
      if (st.extra.trim()) facts.push(`- ${st.extra.trim()}`);
      refineWith(add, err, "The candidate confirmed these facts about their own work. Write each in as a strong, honest bullet under that job (rewrite the wording to fit; keep their meaning; add no numbers they didn't give):\n" + facts.join("\n"));
    });
    return h("div", { class: "stack" }, bars,
      h("p", { class: "big", text: "Your stronger lines" }),
      ready.length ? h("div", { class: "stack" }, ready.map((x) => h("div", { class: "rs-write" }, h("span", { class: "rs-write-k", text: x.job.split(" ·")[0] }), x.line))) : h("p", { class: "small muted", text: "Nothing picked yet. Go back and tap what's true." }),
      extra,
      h("div", { class: "row" }, h("button", { class: "link", type: "button", onclick: () => { st.end = false; renderJob(); } }, "← Back"), h("span", { class: "grow" }), add),
      err);
  }

  const i = Math.min(st.i, qs.length - 1);
  const q = qs[i];
  const a = A(i);
  const set = (patch) => { st.ans[i] = { ...a, ...patch }; renderJob(); };
  const hasF = !!q.follow && !q.multi;
  const mDone = mainDone(q, a);
  const fOpen = hasF && mDone && !a.picks.includes(NOTSURE) && !a.picks.includes(OWN) && st.open === "f";
  const pick = (val) => {
    if (q.multi && val !== NOTSURE) {
      const cur = a.picks.filter((p) => p !== NOTSURE);
      return set({ picks: cur.includes(val) ? cur.filter((p) => p !== val) : [...cur, val] });
    }
    const same = a.picks[0] === val;
    st.open = !same && val !== NOTSURE && val !== OWN && hasF ? "f" : "m";
    set({ picks: same ? [] : [val], f: "", fOwn: "" });
  };
  const opt = (label, hint, on, onclick, extraCls = "") =>
    h("button", { type: "button", role: q.multi && !extraCls.includes("one") ? "checkbox" : "radio", "aria-checked": on ? "true" : "false", class: `rs-opt${on ? " on" : ""}${q.multi && !extraCls.includes("one") ? " sq" : ""} ${extraCls}`, onclick },
      h("i", { "aria-hidden": "true" }), h("span", null, label, hint ? h("small", { text: hint }) : null));
  const ownInput = (val, ph, onv) => {
    const el = h("input", { class: "rs-input", placeholder: ph, value: val, maxlength: "160" });
    el.addEventListener("input", () => onv(el.value));
    el.addEventListener("change", () => renderJob());
    requestAnimationFrame(() => { if (!val) el.focus(); });
    return el;
  };
  const section = (n, stt, title, value, onOpen, ...kids) =>
    h("div", { class: `rs-sec ${stt}` },
      h(onOpen ? "button" : "div", { class: "rs-sh", type: onOpen ? "button" : null, onclick: onOpen || null },
        h("span", { class: "rs-num", text: stt === "done" ? "✓" : String(n) }),
        h("span", { class: "rs-st" }, title, value ? h("span", { class: "rs-sv", text: value }) : null),
        onOpen ? h("span", { class: "rs-ch", text: "Change" }) : null),
      kids.length ? h("div", { class: "rs-sb" }, ...kids) : null);
  const mainLabel = a.picks.map((p) => (p === OWN ? a.own.trim() : p === NOTSURE ? "Not sure" : p)).filter(Boolean).join(", ");

  const stack = h("div", { class: "rs-stack" });
  if (fOpen) stack.append(section(1, "done", q.q, mainLabel, () => { st.open = "m"; renderJob(); }));
  else stack.append(section(1, "open", q.multi ? "Pick all that fit" : "Your answer", "", null,
    ...q.options.map((o) => opt(o.label, o.hint, a.picks.includes(o.label), () => pick(o.label))),
    opt("Other", "say it in your own words", a.picks.includes(OWN), () => pick(OWN)),
    a.picks.includes(OWN) ? ownInput(a.own, "e.g. the payments module", (x) => { st.ans[i] = { ...A(i), own: x }; }) : null,
    q.multi ? null : opt("Not sure", "", a.picks.includes(NOTSURE), () => pick(NOTSURE), "ns one")));
  if (hasF) {
    const fq = q.follow;
    if (fOpen) stack.append(section(2, "open", fq.q, "", null,
      ...fq.options.map((o) => opt(o.label, o.hint, a.f === o.label, () => set({ f: a.f === o.label ? "" : o.label }), "one")),
      opt("Other", "write it yourself", a.f === OWN, () => set({ f: a.f === OWN ? "" : OWN }), "one"),
      a.f === OWN ? ownInput(a.fOwn, "e.g. around 40", (x) => { st.ans[i] = { ...A(i), fOwn: x }; }) : null,
      opt("Not sure", "", a.f === NOTSURE, () => set({ f: a.f === NOTSURE ? "" : NOTSURE }), "ns one")));
    else if (mDone && !a.picks.includes(NOTSURE) && !a.picks.includes(OWN)) stack.append(section(2, a.f ? "done" : "", fq.q, a.f ? fText(a) || "Not sure" : "", () => { st.open = "f"; renderJob(); }));
    else if (!a.picks.includes(NOTSURE) && !a.picks.includes(OWN)) stack.append(section(2, "lock", fq.q, ""));
  }
  const preview = lines(q, a);
  const done = isDone(q, a);
  const go = (to) => { if (to >= qs.length) st.end = true; else { st.open = to < st.i ? "f" : "m"; st.i = to; } renderJob(); };

  return h("div", { class: "stack" },
    bars,
    h("p", { class: "rs-kind", text: `${q.job} · ${i + 1} of ${qs.length}` }),
    h("p", { class: "rs-q", text: q.q }),
    q.why || q.tip ? h("p", { class: "rs-why" }, q.why ? h("b", { text: "Why we ask: " }) : null, q.why || "", q.why && q.tip ? h("br") : null, q.tip ? h("b", { text: "How to pick: " }) : null, q.tip || "") : null,
    stack,
    preview.length ? h("div", { class: "rs-write" }, h("span", { class: "rs-write-k", text: "We'll write" }), ...preview.map((l) => h("span", { class: "block", text: l }))) : null,
    h("div", { class: "row" },
      i > 0 ? h("button", { class: "link", type: "button", onclick: () => go(i - 1) }, "← Back") : null,
      h("span", { class: "grow" }),
      h("button", { class: done ? "pri-btn sm" : "sec-btn sm", type: "button", onclick: () => go(i + 1) }, done ? (i < qs.length - 1 ? "Next →" : "See my lines") : "Skip →")),
  );
}

function changesView(r) {
  const kw = r.notes?.keywords_used || [];
  const nc = uniqLabels(r.notes?.not_claimed);
  return h("section", { class: "card stack" },
    r.notes?.changes ? h("p", { class: "small", text: r.notes.changes }) : h("p", { class: "small muted", text: "Nothing differs from your master resume yet." }),
    kw.length ? h("p", { class: "section-title", text: `Job keywords now on your resume · ${kw.length}` }) : null,
    kw.length ? h("div", { class: "chips" }, kw.map((k) => h("span", { class: "chip", style: "background:var(--success-soft);color:var(--success)", text: k }))) : null,
    nc.length ? h("p", { class: "section-title", text: "Left out: not on your resume" }) : null,
    nc.length ? h("div", { class: "chips" }, nc.map((k) => h("span", { class: "chip miss", text: k }))) : null,
    h("p", { class: "small muted", text: "Every line before → after is on the site." }),
    link(`${state.baseUrl}/jobs/${state.job.id}?tab=resume&view=changes`, "See every change ↗", "btn sec-btn sm"),
  );
}

/* ---- Apply: fill the application form on this page. Profile, saved answers and the resume are free; AI-written
   answers cost coins per answer. The user checks everything and submits it. */
const freshApply = () => ({ profile: undefined, scan: undefined, resume: null, cover: null, history: undefined });
const AI_BATCH = 8; // questions per AI call (backend AI_MAX_QUESTIONS)

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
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
  if (state.applySession && state.applySession.appId === appId) state.applySession.submitted = true;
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
        h("span", null, "This form looks like your application for ", h("b", { text: `${j.title} at ${j.company}` }), "."),
        h("button", {
          class: "sec-btn sm",
          type: "button",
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
    const yes = h("button", { class: "pri-btn sm", type: "button" }, "Yes, mark as applied");
    yes.addEventListener("click", () => act(yes, "Saving…", () => markSubmitted(ask.jobId, ask.appId)));
    parts.push(
      h(
        "div",
        { class: "status stack" },
        h("p", { text: "Did your application go through?" }),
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

function legendDot(color, text) {
  return h("span", { class: "small muted", style: "display:inline-flex;align-items:center;gap:4px;margin-right:10px" }, h("span", { style: `width:9px;height:9px;border-radius:3px;border:2px solid ${color};display:inline-block` }), text);
}

/* "Check before you submit": the required fields still empty right now; each one jumps to its field. */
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
  const wrap = h("section", { class: "card stack" });
  const err = h("div");

  wrap.append(
    h("p", { class: "big", text: "Fill the application form" }),
    h("p", { class: "muted small", text: "Open the job's application form, then press Fill. ApplyAlter fills your details, attaches your resume and answers questions you've answered before. Check everything and press Submit on the page yourself." }),
  );

  // Apply profile
  const profileBox = h("div");
  wrap.append(profileBox);
  const showProfile = () => {
    if (a.profile === undefined) return profileBox.replaceChildren(working("Loading your Apply profile…"));
    if (a.profile === null) return profileBox.replaceChildren(h("p", { class: "small muted", text: "Couldn't load your Apply profile." }));
    const miss = a.profile.missing || [];
    const labels = a.profile.fields || {};
    const editLink = link(`${state.baseUrl}/settings#apply`, miss.length || !a.profile.saved ? "Complete Apply profile" : "Edit", "btn sec-btn sm");
    profileBox.replaceChildren(
      !a.profile.saved
        ? h("div", { class: "status stack" }, h("p", { text: "Set up your Apply profile once: phone, city, experience, notice period, CTC, links. It's filled from your resume; you just check it." }), editLink)
        : miss.length
          ? h("div", { class: "status stack" }, h("p", { text: `Missing in your Apply profile: ${miss.map((k) => (labels[k]?.label || k).toLowerCase()).join(", ")}.` }), editLink)
          : h("div", { class: "detect row between" }, h("span", null, h("b", { text: "Apply profile ready" })), editLink),
    );
  };
  showProfile();
  if (a.profile === undefined) {
    api("/api/apply/profile")
      .then((d) => (a.profile = d))
      .catch(() => (a.profile = null))
      .finally(() => {
        if (state.apply === a && profileBox.isConnected) renderJob();
      });
  }

  // Which resume, and the cover letter
  const seg = h("div", { class: "seg two", role: "radiogroup", "aria-label": "Resume to attach" });
  for (const [kind, label] of [["tailored", "Tailored resume"], ["master", "Main resume"]]) {
    const off = kind === "tailored" && !j.tailored_resume;
    seg.append(
      h("button", {
        type: "button",
        role: "radio",
        "aria-checked": a.resume === kind ? "true" : "false",
        disabled: off,
        title: off ? "Tailor your resume for this job first (Resume tab)" : "",
        onclick: () => {
          a.resume = kind;
          renderJob();
        },
      }, label),
    );
  }
  wrap.append(h("p", { class: "section-title", text: "Resume to attach" }), seg);
  if (!j.tailored_resume) {
    wrap.append(
      h("p", { class: "small muted" }, "No tailored resume for this job yet. ", h("button", { class: "link", type: "button", onclick: () => { state.tab = "resume"; renderJob(); } }, "Tailor it"), ` (${cost("resume").replace(" · ", "") || "uses sparks"}) so the form gets a resume written for this job.`),
    );
  }
  const goCover = () => {
    state.tab = "outreach";
    state.openAcc.outreach = "acc-cover";
    renderJob();
  };
  wrap.append(
    j.cover_letter
      ? h(
          "label",
          { class: "row small", style: "gap:8px;align-items:center" },
          h("input", { type: "checkbox", checked: a.cover ? true : null, onchange: (e) => (a.cover = e.target.checked) }),
          "Attach my cover letter when the form asks for one",
        )
      : h("p", { class: "small muted" }, "No cover letter for this job. ", h("button", { class: "link", type: "button", onclick: goCover }, "Write one"), ` (${cost("cover_letter").replace(" · ", "") || "uses sparks"}) if the form asks for it.`),
  );
  if (a.profile && a.profile !== null) {
    wrap.append(
      h(
        "label",
        { class: "row small", style: "gap:8px;align-items:center" },
        h("input", {
          type: "checkbox",
          checked: a.profile.remember_answers ? true : null,
          onchange: (e) => {
            const on = e.target.checked;
            a.profile.remember_answers = on;
            api("/api/apply/remember", { method: "PUT", body: { on } }).catch(() => {});
          },
        }),
        "Remember my answers to other questions for next time",
      ),
    );
  }

  // Is there a form on this page? (LinkedIn's Easy Apply opens later: keep looking while this tab is open.)
  const scanBox = h("div");
  const fillBtn = h("button", { class: "pri-btn full", type: "button" }, s && !s.submitted ? "Fill again" : "Fill this form");
  const showScan = () => {
    const sc = a.scan;
    fillBtn.disabled = !sc || !sc.found;
    if (sc === undefined || sc === null) return scanBox.replaceChildren(working("Looking for an application form on this page…"));
    if (!sc.found) {
      const onLinkedIn = /linkedin\.com/.test(state.page?.tabUrl || "");
      return scanBox.replaceChildren(
        h(
          "div",
          { class: "status stack" },
          h("p", { text: onLinkedIn ? "Press Easy Apply on LinkedIn: ApplyAlter finds the form as soon as it opens." : "No application form on this page yet. Open the job's Apply page (the one with name, email and resume fields): ApplyAlter keeps looking." }),
          h(
            "div",
            { class: "row wrap" },
            safeUrl(j.url) ? link(j.url, "Open job post", "btn sec-btn sm") : null,
            h("button", { class: "sec-btn sm", type: "button", onclick: () => { a.scan = undefined; renderJob(); } }, "Check again"),
          ),
        ),
      );
    }
    scanBox.replaceChildren(
      h(
        "div",
        { class: "detect" },
        h("b", { text: "Application form found" }),
        ` · ${sc.fields} detail${sc.fields === 1 ? "" : "s"} we can fill${sc.questions ? ` · ${sc.questions} other question${sc.questions === 1 ? "" : "s"}` : ""}${sc.resumeUpload ? " · resume upload" : ""}`,
      ),
    );
  };
  showScan();
  const rescan = () => {
    a.scan = a.scan || null;
    scanForm().then((sc) => {
      if (state.apply !== a) return;
      a.scan = sc;
      if (scanBox.isConnected) showScan();
      if (!sc.found && scanBox.isConnected && state.tab === "apply") setTimeout(() => scanBox.isConnected && document.visibilityState === "visible" && rescan(), 2500);
    });
  };
  if (a.scan === undefined) rescan();
  else if (a.scan && !a.scan.found) setTimeout(() => scanBox.isConnected && rescan(), 2500);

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
  wrap.append(scanBox, fillBtn, err);

  // What was filled
  if (s) {
    const open = s.questions.filter((q) => openQuestion(q) && !s.forYou.has(q.key));
    const choice = s.questions.filter((q) => !openQuestion(q) || s.forYou.has(q.key));
    const aiErr = h("div");
    const aiBtn = open.length
      ? (() => {
          const n = Math.min(open.length, AI_BATCH);
          const coinsNeeded = (state.me?.coin_rates?.form_answer ?? 1) * n;
          const price = cost("form_answer") ? ` · up to ${coinsNeeded} spark${coinsNeeded === 1 ? "" : "s"}` : "";
          return h("button", { class: "sec-btn full", type: "button" }, `Write ${n} answer${n === 1 ? "" : "s"} with AI${price}`);
        })()
      : null;
    if (aiBtn) aiBtn.addEventListener("click", () => act(aiBtn, "Writing…", async () => { await answerWithAI(s); renderJob(); }, aiErr, ["Reading the questions", "Matching your resume to the job", "Writing your answers"]));
    wrap.append(
      h(
        "div",
        { class: "stack" },
        h("p", { class: "section-title", text: "Filled on this page" }),
        h("div", null, legendDot("#16a34a", "Profile"), legendDot("#2563eb", "Saved answers"), legendDot("#7c3aed", "AI")),
        h(
          "ul",
          { class: "bullets small" },
          h("li", { text: s.filled.length ? `${s.filled.length} detail${s.filled.length === 1 ? "" : "s"} from your Apply profile` : "No empty profile fields on this step" }),
          s.fromMemory ? h("li", { text: `${s.fromMemory} answer${s.fromMemory === 1 ? "" : "s"} you gave before` }) : null,
          s.byAi ? h("li", { text: `${s.byAi} answer${s.byAi === 1 ? "" : "s"} written by AI: read them before you submit` }) : null,
          s.alreadyFilled ? h("li", { text: `${s.alreadyFilled} already had an answer, left as they were` }) : null,
          h("li", { text: s.attached ? `Resume attached: ${s.resume.file_name}` : s.resumeUpload ? "Couldn't attach the resume here: upload it yourself" : "No resume upload on this step" }),
          s.coverLetter ? h("li", { text: s.coverAttached ? `Cover letter added: ${s.coverLetter.file_name}` : "This step has no cover letter field" }) : null,
          s.sensitive ? h("li", { text: `${s.sensitive} personal question${s.sensitive === 1 ? "" : "s"} (gender, category, birth date...) left for you` }) : null,
        ),
        h(
          "div",
          { class: "row wrap" },
          link(`${state.baseUrl}/api/jobs/${j.id}/applications/${s.appId}/file`, "View resume PDF", "btn sec-btn sm"),
          s.coverLetter ? link(`${state.baseUrl}/api/jobs/${j.id}/applications/${s.appId}/cover-letter`, "View cover letter", "btn sec-btn sm") : null,
        ),
        open.length
          ? h(
              "div",
              { class: "status stack" },
              h("p", { text: `${open.length} question${open.length === 1 ? "" : "s"} to write:` }),
              h("ul", { class: "bullets small" }, open.slice(0, 10).map((q) => h("li", { text: q.question }))),
              aiBtn,
              h("p", { class: "small muted", text: "AI writes from your resume and this job only. Questions it can't answer truthfully (salary, visa, dates) stay for you, and cost nothing." }),
              aiErr,
            )
          : null,
        choice.length || s.missing.length
          ? h(
              "div",
              { class: "status stack" },
              h("p", { text: "Answer these yourself before you submit:" }),
              h("ul", { class: "bullets small" }, [...choice.map((q) => q.question), ...s.missing].slice(0, 15).map((t) => h("li", { text: t }))),
            )
          : null,
        checkBox(s),
        h("p", { class: "small muted", text: "On forms with several steps (LinkedIn, Indeed, Workday), each new step is filled as it opens. Press Next and Submit yourself; ApplyAlter marks the job as applied when the page confirms it." }),
      ),
    );
  }

  // History: which resume went where
  const hist = h("div", { class: "stack" });
  wrap.append(hist);
  const showHistory = () => {
    const rows = a.history;
    if (!rows || !rows.length) return hist.replaceChildren();
    hist.replaceChildren(
      h("p", { class: "section-title", text: "Forms filled for this job" }),
      h(
        "ul",
        { class: "list" },
        rows.slice(0, 5).map((x) =>
          h(
            "li",
            { class: "stack", style: "gap:2px" },
            h("span", { class: "small" }, h("b", { text: x.resume_kind === "tailored" ? "Tailored resume" : "Main resume" }), ` · ${x.ats && x.ats !== "Unknown" ? x.ats : x.site || "this site"} · ${fmtWhen(x.filled_at)}`),
            h(
              "span",
              { class: "small muted" },
              x.submitted_at ? `Submitted ${fmtWhen(x.submitted_at)}` : "Not submitted",
              " · ",
              h("a", { href: `${state.baseUrl}/api/jobs/${j.id}/applications/${x.id}/file`, target: "_blank", rel: "noopener noreferrer", text: x.file_name }),
              x.has_cover_letter ? " · " : null,
              x.has_cover_letter ? h("a", { href: `${state.baseUrl}/api/jobs/${j.id}/applications/${x.id}/cover-letter`, target: "_blank", rel: "noopener noreferrer", text: "cover letter" }) : null,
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
      .finally(() => {
        if (state.apply === a && hist.isConnected) showHistory();
      });
  }
  return wrap;
}

/* ---- Outreach */
function outreachTab() {
  const j = state.job;
  const recruiters = h("div", { class: "stack" });
  const warm = h("div", { class: "stack" });
  const g = "outreach";
  const wrap = h(
    "section",
    { class: "card accs" },
    acc("Recruiters & hiring managers", recruiters, { open: true, group: g, id: "acc-people" }),
    acc("People you may know there", warm, { group: g, id: "acc-warm", meta: "Referrals" }),
    acc("Email to the recruiter", docCard("hr_email"), { group: g, id: "acc-email", meta: j.hr_email ? "Ready" : "" }),
    acc("Cover letter", docCard("cover_letter"), { group: g, id: "acc-cover", meta: j.cover_letter ? "Ready" : "" }),
    acc("LinkedIn connection note", noteCard(), { group: g, id: "acc-note", meta: state.note ? "Ready" : "" }),
  );
  renderPeople(recruiters);
  renderWarm(warm);
  return wrap;
}

function personRow(p) {
  const initials = (p.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const err = h("div");
  const noteBtn = h("button", { class: "sec-btn sm", type: "button" }, `Write note${cost("linkedin_note")}`);
  noteBtn.addEventListener("click", () => writeNote(noteBtn, p, err));
  return h(
    "li",
    { class: "person" },
    h("span", { class: "avatar", text: initials }),
    h(
      "div",
      { class: "min0 grow" },
      h("p", { class: "ellipsis", style: "font-weight:600", text: p.name || "LinkedIn member" }),
      p.headline ? h("p", { class: "small muted", text: p.headline }) : null,
      h("div", { class: "row", style: "margin-top:5px" }, link(p.url, "Profile"), noteBtn),
      err,
    ),
  );
}

function linkedinSearch(company, words) {
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${words} ${company}`)}`;
}

async function renderPeople(box) {
  const j = state.job;
  box.replaceChildren(working("Loading…"));
  if (state.people === undefined) {
    try {
      state.people = await api(`/api/jobs/${j.id}/people`);
    } catch {
      state.people = null;
    }
  }
  if (!box.isConnected) return;
  const d = state.people;
  const company = d?.company || j.company;
  const res = d?.result;
  const err = h("div");
  const parts = [];
  const people = res ? [...(res.recruiters || []), ...(res.managers || [])] : [];
  if (people.length) {
    parts.push(h("ul", { class: "list" }, people.slice(0, 8).map(personRow)));
  } else if (res) {
    parts.push(h("p", { class: "small muted", text: `No public profiles found for ${company}. Try LinkedIn search.` }));
  } else if (d?.configured) {
    const b = h("button", { class: "pri-btn full", type: "button" }, `Find recruiters at ${company}${cost("people")}`);
    b.addEventListener("click", () =>
      act(b, "Searching…", async () => {
        state.people = await api(`/api/jobs/${j.id}/people`, { method: "POST" });
        renderPeople(box);
      }, err, [
        `Looking up recruiters at ${company}`,
        "Checking hiring managers",
        "Filtering matching profiles",
      ]),
    );
    parts.push(h("p", { class: "small muted", text: "Finds the company's recruiters and hiring managers on LinkedIn (from public Google results)." }), b, err);
  }
  parts.push(
    h(
      "div",
      { class: "row wrap" },
      link(linkedinSearch(company, "recruiter"), "LinkedIn: recruiters"),
      link(linkedinSearch(company, "talent acquisition"), "Talent acquisition"),
      link(linkedinSearch(company, `${(j.title || "").split(/[,(-]/)[0]} manager`), "Hiring managers"),
    ),
  );
  box.replaceChildren(...parts);
}

async function renderWarm(box) {
  const j = state.job;
  box.replaceChildren(working("Loading…"));
  if (state.warm === undefined) {
    try {
      state.warm = await api(`/api/jobs/${j.id}/warm`);
    } catch {
      state.warm = null;
    }
  }
  if (!box.isConnected) return;
  const d = state.warm;
  const err = h("div");
  const parts = [];
  const groups = d?.groups || [];
  if (!groups.length) {
    parts.push(
      h("p", { class: "small muted", text: "Add your college and past companies in ApplyAlter settings to find alumni and ex-colleagues who can refer you." }),
      link(`${state.baseUrl}/settings`, "Open settings"),
    );
  } else {
    const searched = groups.filter((g) => g.people !== null);
    for (const g of searched) {
      parts.push(h("p", { class: "small", style: "font-weight:600", text: `${g.kind === "college" ? "Alumni of" : "Ex-colleagues from"} ${g.term}` }));
      parts.push(g.people.length ? h("ul", { class: "list" }, g.people.slice(0, 5).map(personRow)) : h("p", { class: "small muted", text: "No one found." }));
    }
    if (searched.length < groups.length && d.configured) {
      const b = h("button", { class: searched.length ? "sec-btn full" : "pri-btn full", type: "button" }, `Find alumni & ex-colleagues at ${d.company || j.company}${cost("warm")}`);
      b.addEventListener("click", () =>
        act(b, "Searching…", async () => {
          state.warm = await api(`/api/jobs/${j.id}/warm`, { method: "POST" });
          renderWarm(box);
        }, err, [
          "Checking college alumni",
          "Checking ex-colleagues",
          "Sorting warm connections",
        ]),
      );
      parts.push(b, err);
    }
    if (!d.configured) {
      for (const g of groups) parts.push(link(linkedinSearch(d.company || j.company, g.term), `LinkedIn: ${g.term}`));
    }
  }
  box.replaceChildren(...parts);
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
      state.job = { ...state.job, [cfg.key]: res[cfg.key] };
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
    const mailto = `mailto:?subject=${encodeURIComponent(value.subject)}&body=${encodeURIComponent(value.body)}`;
    box.append(
      h("div", { class: "doc" }, h("b", { text: value.subject }), "\n\n", value.body),
      h(
        "div",
        { class: "row wrap" },
        h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(text, "Email copied") }, "Copy"),
        h("a", { class: "btn sec-btn sm", href: mailto }, "Open in email app"),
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
  box.replaceChildren(...parts);
}

function writeNote(button, person, errorSpot) {
  const j = state.job;
  act(button, "Writing…", async () => {
    const res = await api(`/api/jobs/${j.id}/linkedin-note`, { method: "POST", body: { name: person?.name || "", headline: person?.headline || "" } });
    state.note = { text: res.note, person };
    const card = $("note-card");
    const section = $("acc-note");
    if (card) fillNoteCard(card);
    if (section) {
      section.open = true;
      const meta = section.querySelector(".acc-meta") || section.querySelector("summary").appendChild(h("span", { class: "acc-meta" }));
      meta.textContent = "Ready";
      section.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
  const wrap = h("section", { class: p ? "card accs" : "card stack" });
  const err = h("div");
  const gen = h("button", { class: p ? "sec-btn sm" : "pri-btn full", type: "button" }, (p ? "Regenerate" : "Create my interview prep pack") + cost("interview_prep"));
  gen.addEventListener("click", () => {
    act(gen, "Preparing…", async () => {
      const res = await api(`/api/jobs/${j.id}/interview-prep`, { method: "POST" });
      state.job = { ...state.job, interview_prep: res.prep, has_interview_prep: true };
      renderJob();
      toast("Prep pack ready");
    }, err, [
      "Analyzing role & required skills",
      "Mapping STAR stories from resume",
      "Drafting likely questions & weak spots",
    ]);
  });
  const mock = link(`${state.baseUrl}/jobs/${j.id}?tab=interview`, "Practice a mock interview", "btn sec-btn full");

  if (!p) {
    wrap.append(
      h("p", { class: "big", text: "Prepare for this interview" }),
      h("p", { class: "muted", text: "Likely questions for this exact job, why they'd ask, and a STAR answer outline from your own experience. Plus your weak spots and questions to ask them." }),
      gen,
      err,
      mock,
    );
    return wrap;
  }

  wrap.append(h("div", { class: "stack acc-lead" }, h("div", { class: "row" }, mock, gen), err));
  const qs = p.questions || [];
  if (qs.length) {
    const list = h("div");
    for (const q of qs) {
      list.append(
        h(
          "details",
          { class: "q" },
          h("summary", null, q.question),
          h(
            "div",
            { class: "small", style: "margin-top:6px" },
            q.category ? h("span", { class: "badge", text: q.category }) : null,
            q.why_likely ? h("p", { style: "margin-top:6px" }, h("b", { text: "Why they'd ask: " }), q.why_likely) : null,
            q.what_they_test ? h("p", { style: "margin-top:4px" }, h("b", { text: "What they test: " }), q.what_they_test) : null,
            q.star_outline ? h("div", { class: "doc", style: "margin-top:6px" }, q.star_outline) : null,
          ),
        ),
      );
    }
    wrap.append(acc("Likely questions", list, { open: true, group: "interview", id: "acc-q", meta: String(qs.length) }));
  }
  const weak = p.weak_spots || [];
  if (weak.length) {
    wrap.append(acc("Your weak spots", h("div", { class: "stack" }, weak.map((w) => h("div", null, h("p", { style: "font-weight:600", text: w.topic }), w.honest_angle ? h("p", { class: "small", text: w.honest_angle }) : null, w.study_plan ? h("p", { class: "small muted", text: `Study: ${w.study_plan}` }) : null))), { group: "interview", id: "acc-weak", meta: String(weak.length) }));
  }
  const ask = p.questions_to_ask || [];
  if (ask.length) wrap.append(acc("Questions to ask them", h("ul", { class: "bullets" }, ask.map((q) => h("li", { text: q }))), { group: "interview", id: "acc-ask", meta: String(ask.length) }));
  const research = p.research_checklist || [];
  if (research.length) wrap.append(acc("Research before the call", h("ul", { class: "bullets" }, research.map((q) => h("li", { text: q }))), { group: "interview", id: "acc-research", meta: String(research.length) }));
  return wrap;
}

/* ------------------------------------------------------------------ follow the browser */
/* ------------------------------------------------------------------ bottom tabs: Today · Jobs · Me */
function renderTabbar() {
  const bar = $("tabbar");
  if (!bar) return;
  const on = !!state.me;
  bar.classList.toggle("hidden", !on);
  document.body.classList.toggle("has-tabs", on);
  for (const b of bar.querySelectorAll("button[data-view]")) {
    if (b.dataset.view === state.view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  const due = state.today ? state.today.due.length : 0;
  const dot = $("today-dot");
  if (dot) {
    dot.textContent = due > 9 ? "9+" : String(due);
    dot.classList.toggle("hidden", !due);
    dot.setAttribute("aria-label", `${due} follow-up${due === 1 ? "" : "s"} due`);
  }
}

function setView(v) {
  // "This tab" again after looking at a job from a list: read the real browser tab.
  const reread = v === "tab" && (state.view !== "tab" || state.jobFrom) && (state.jobFrom || !state.page);
  state.view = v;
  if (v !== "tab") closeExtSheet();
  renderTabbar();
  window.scrollTo(0, 0);
  if (reread) {
    state.jobFrom = null;
    detect();
  } else render();
}

async function openJobFromList(id, from) {
  state.view = "tab";
  state.jobFrom = from;
  renderTabbar();
  window.scrollTo(0, 0);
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
}

async function loadSavedJobs(force) {
  if (!force && state.jobsAt && Date.now() - state.jobsAt < 60_000) return;
  const jobs = await api("/api/jobs");
  state.savedJobs = Array.isArray(jobs) ? jobs : [];
  state.jobsAt = Date.now();
}

function viewHead(title, right) {
  return h("div", { class: "sub-back" }, h("p", { class: "big view-title", text: title }), right || null);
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

async function renderToday(force) {
  const stale = force || !state.today || Date.now() - state.today.at > 60_000 || !state.jobsAt;
  if (stale) {
    mountView(viewHead("Today"), h("section", { class: "card center" }, h("span", { class: "spinner" }), h("p", { class: "muted", text: "Getting today ready…" })));
    try {
      const [due] = await Promise.all([api("/api/followups"), loadSavedJobs(force)]);
      state.today = { at: Date.now(), due: Array.isArray(due) ? due : [] };
    } catch (e) {
      if (state.view === "today") mountView(viewHead("Today"), viewError(e, () => renderToday(true)));
      return;
    }
  }
  if (state.view !== "today") return;
  renderTabbar();
  const due = state.today.due;

  const followCard = h("section", { class: "card stack" });
  followCard.append(h("div", { class: "row between" }, h("p", { class: "big", text: "Follow-ups" }), h("span", { class: due.length ? "pill pill-warn" : "pill pill-good", text: due.length ? `${due.length} due` : "All caught up" })));
  if (!due.length) {
    followCard.append(h("p", { class: "small muted", text: "Nothing due. ApplyAlter tells you here when a week passes with no reply." }));
  } else {
    const list = h("div", { class: "rows" });
    for (const f of due) {
      const j = f.job || {};
      const sent = h("button", { class: "sec-btn sm", type: "button" }, "I sent it");
      sent.addEventListener("click", () =>
        act(sent, "Saving…", async () => {
          const updated = await api(`/api/jobs/${j.id}/followup`, { method: "POST" });
          if (state.job && state.job.id === j.id) state.job = { ...state.job, ...updated };
          state.followup = undefined;
          state.today.due = state.today.due.filter((d) => d.job.id !== j.id);
          renderToday();
          toast("Follow-up recorded");
        }),
      );
      list.append(
        h(
          "div",
          { class: "lrow" },
          h("button", { class: "lrow-head", type: "button", onclick: () => openJobFromList(j.id, "today") }, h("strong", { text: [j.title, j.company].filter(Boolean).join(" · ") || "Job" }), h("span", { class: "lrow-go", text: "→" })),
          h("span", { class: "small muted", text: `Applied ${daysAgo(j.applied_at)} · no reply yet` }),
          h("div", { class: "row", style: "margin-top:5px" }, h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(followupText(f.message), "Follow-up copied") }, "Copy message"), sent),
        ),
      );
    }
    followCard.append(list);
  }

  const top = state.savedJobs
    .filter((j) => j.status === "shortlisted" && typeof j.score === "number")
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const topCard = h(
    "section",
    { class: "card stack" },
    h("div", { class: "row between" }, h("p", { class: "big", text: "Best matches to apply" }), top.length ? h("span", { class: "small muted", text: `${top.length} saved` }) : null),
    top.length
      ? h(
          "div",
          { class: "rows" },
          top.map((j) =>
            h(
              "button",
              { class: "lrow", type: "button", onclick: () => openJobFromList(j.id, "today") },
              h("span", { class: "row between" }, h("strong", { text: [j.title, j.company].filter(Boolean).join(" · ") }), scorePill(j.score)),
              h("span", { class: "small muted", text: [j.location, j.has_tailored_resume ? "Tailored resume ready" : "Next: tailor & apply"].filter(Boolean).join(" · ") }),
            ),
          ),
        )
      : h("p", { class: "small muted", text: "Save jobs from LinkedIn, Naukri or any careers page and your best matches show up here." }),
  );

  mountView(
    viewHead("Today", h("button", { class: "scan-pill", type: "button", title: "Refresh", "aria-label": "Refresh", onclick: () => renderToday(true) }, "↻")),
    followCard,
    topCard,
    top.length ? null : findJobsCard(),
    h("div", { class: "row between small muted", style: "padding:0 2px" }, h("span", { text: "Want a step-by-step plan?" }), link(`${state.baseUrl}/guide`, "Daily guide ↗", "link small")),
  );
}

const JOB_FILTERS = [["all", "All"], ["shortlisted", "Saved"], ["applied", "Applied"], ["interview", "Interview"], ["offer", "Offer"], ["rejected", "Rejected"], ["skipped", "Skipped"]];

async function renderJobs(force) {
  if (force || !state.jobsAt || Date.now() - state.jobsAt > 60_000) {
    if (!state.jobsAt || force) mountView(viewHead("Your jobs"), h("section", { class: "card center" }, h("span", { class: "spinner" }), h("p", { class: "muted", text: "Loading your jobs…" })));
    try {
      await loadSavedJobs(true);
    } catch (e) {
      if (state.view === "jobs") mountView(viewHead("Your jobs"), viewError(e, () => renderJobs(true)));
      return;
    }
  }
  if (state.view !== "jobs") return;
  const all = state.savedJobs;
  const count = (k) => (k === "all" ? all.length : all.filter((j) => j.status === k).length);
  if (state.jobsFilter !== "all" && !count(state.jobsFilter)) state.jobsFilter = "all";
  const shown = state.jobsFilter === "all" ? all : all.filter((j) => j.status === state.jobsFilter);

  const hint = (j) =>
    j.status === "shortlisted" ? (typeof j.score !== "number" ? "Next: check your fit" : j.has_tailored_resume ? "Next: apply with autofill" : "Next: tailor resume") :
    j.status === "applied" ? `Applied ${daysAgo(j.applied_at)}` :
    j.status === "interview" ? "Next: prepare for the interview" :
    STATUS_LABELS[j.status] || "";

  mountView(
    viewHead("Your jobs", h("span", { class: "pill", text: `${all.length} tracked` })),
    all.length
      ? h(
          "div",
          { class: "fchips", role: "tablist", "aria-label": "Filter by status" },
          JOB_FILTERS.filter(([k]) => k === "all" || count(k)).map(([k, label]) =>
            h("button", { type: "button", role: "tab", class: state.jobsFilter === k ? "on" : null, "aria-selected": state.jobsFilter === k ? "true" : "false", onclick: () => { state.jobsFilter = k; renderJobs(); } }, `${label} (${count(k)})`),
          ),
        )
      : null,
    all.length
      ? h(
          "section",
          { class: "card", style: "padding:6px 14px" },
          h(
            "div",
            { class: "rows" },
            shown.slice(0, 60).map((j) =>
              h(
                "button",
                { class: "lrow", type: "button", onclick: () => openJobFromList(j.id, "jobs") },
                h(
                  "span",
                  { class: "row between" },
                  h("strong", { text: [j.title, j.company].filter(Boolean).join(" · ") || "Job" }),
                  h("span", { class: ["applied", "interview", "offer"].includes(j.status) ? "pill pill-good" : "pill", text: `${STATUS_LABELS[j.status] || j.status}${typeof j.score === "number" ? ` · ${Math.round(j.score)}` : ""}` }),
                ),
                h("span", { class: "small muted", text: [j.location, hint(j)].filter(Boolean).join(" · ") }),
              ),
            ),
          ),
        )
      : h("section", { class: "card stack" }, h("p", { class: "big", text: "No saved jobs yet" }), h("p", { class: "small muted", text: "Open any job post and press Save. It shows up here with its status and next step." })),
    all.length ? null : findJobsCard(),
    all.length > 60 || all.length ? h("div", { class: "row between small muted", style: "padding:0 2px" }, h("span", { text: shown.length > 60 ? `Showing 60 of ${shown.length}` : "Board view, notes & more" }), link(`${state.baseUrl}/tracker`, "Open full tracker ↗", "link small")) : null,
  );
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
          onclick: async (e) => {
            applyExtensionTheme(m, e);
            await chrome.storage.local.set({ applyalterTheme: m });
          },
        },
        m[0].toUpperCase() + m.slice(1),
      ),
    ),
  );
}

/* Also on the login and offline screens: a wrong address is exactly what keeps a user from signing in. */
function siteAddressBox() {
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
    start();
  });
  return h(
    "details",
    { class: "menu-adv" },
    h("summary", null, "Advanced · Site address"),
    h("div", { class: "row" }, input, save),
    h("p", { class: "hint", text: "Only change this if you use ApplyAlter at a different address." }),
  );
}

async function logOut() {
  const ok = await Swal.fire({
    title: "Log out of ApplyAlter?",
    text: "You'll be logged out on the ApplyAlter site in this browser too.",
    showCancelButton: true,
    confirmButtonText: "Log out",
    cancelButtonText: "Cancel",
    reverseButtons: true,
  }).then((r) => r.isConfirmed);
  if (!ok) return;
  try {
    await fetch(`${state.baseUrl}/api/auth/logout`, { method: "POST", credentials: "include" });
  } catch {
    /* offline: the check below shows that */
  }
  state.me = null;
  state.view = "tab";
  state.job = null;
  state.jobFrom = null;
  state.today = null;
  state.jobsAt = 0;
  state.savedJobs = [];
  start();
}

/* Open a profile on the browser tab: the panel's profile check takes over there. */
async function openOnTab(url) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) await chrome.tabs.update(tab.id, { url });
    else await chrome.tabs.create({ url });
  } catch {
    window.open(url, "_blank", "noopener");
  }
  state.view = "tab";
  renderTabbar();
}

function renderMe() {
  const me = state.me || {};
  const name = me.name || (me.email ? me.email.split("@")[0] : "You");
  const initials = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "A";
  const row = (href, title, sub) =>
    h("a", { class: "lrow", href: safeUrl(href), target: "_blank", rel: "noopener noreferrer" }, h("span", { class: "row between" }, h("strong", { text: title }), h("span", { class: "lrow-go", text: "↗" })), h("span", { class: "small muted", text: sub }));
  const tabRow = (url, title, sub) =>
    h("button", { class: "lrow", type: "button", onclick: () => openOnTab(url) }, h("span", { class: "row between" }, h("strong", { text: title }), h("span", { class: "lrow-go", text: "→" })), h("span", { class: "small muted", text: sub }));
  const b = state.baseUrl;

  mountView(
    h(
      "section",
      { class: "card card-dark", style: "padding:14px" },
      h(
        "div",
        { class: "row", style: "gap:10px" },
        h("span", { class: "me-avatar", "aria-hidden": "true", text: initials }),
        h("div", { class: "min0 grow" }, h("p", { class: "big", style: "color:#ffffff", text: name }), h("p", { class: "small", style: "color:var(--on-deep-muted)", text: me.email || "" })),
        typeof me.coins === "number" ? h("a", { class: "why-pill", href: `${b}/account#coins`, target: "_blank", rel: "noopener noreferrer", title: "Sparks pay for AI work" }, `✦ ${me.coins.toLocaleString("en-IN")}`) : null,
      ),
    ),
    h(
      "section",
      { class: "card", style: "padding:6px 14px" },
      h(
        "div",
        { class: "rows" },
        row(`${b}/settings/profile`, "Master resume & profile", "The source of truth for every tailored resume"),
        row(`${b}/settings/apply`, "Autofill answers", "Phone, notice period, expected CTC, links"),
        row(`${b}/settings/search`, "What you're looking for", "Roles, cities & salary used for Match %"),
        tabRow("https://www.linkedin.com/in/me/", "Check my LinkedIn profile", "Free audit of headline, About & keywords"),
        tabRow("https://www.naukri.com/mnjuser/profile", "Check my Naukri profile", "Keep it fresh so recruiters find you"),
        row(`${b}/dashboard`, "Open ApplyAlter", "Dashboard, tracker & interview practice"),
      ),
    ),
    h(
      "section",
      { class: "card stack" },
      h("p", { class: "big", text: "Settings" }),
      h("div", { class: "row between small" }, h("span", { style: "font-weight:600", text: "Theme" }), themePicker()),
      siteAddressBox(),
    ),
    h("div", { class: "row", style: "gap:8px" }, h("button", { class: "sec-btn grow", type: "button", onclick: () => openExtSheet("Report a problem", (box) => box.append(reportButton("Reported from the extension's Me tab"))) }, "Report a problem"), h("button", { class: "sec-btn grow danger-text", type: "button", onclick: logOut }, "Log out")),
  );
}

let changeTimer;
function onPageChange() {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => {
    if (!state.me) return;
    // Don't yank the view away mid-task (generating, or typing in the form): offer to re-read instead.
    const typing = !state.job && document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (state.busy || typing) {
      state.pageChanged = true;
      render();
    } else {
      detect();
    }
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
  const saved = await chrome.storage.local.get(["applyalterBaseUrl", "jobpilotBaseUrl", "applyalterTheme", "applyalterPalette"]);
  if (saved.applyalterPalette) applyPalette(saved.applyalterPalette, false);
  const stored = saved.applyalterBaseUrl || saved.jobpilotBaseUrl;
  state.baseUrl = (stored || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  applyExtensionTheme(saved.applyalterTheme || "light");
  const persistTheme = async (next) => {
    await chrome.storage.local.set({ applyalterTheme: next });
  };
  const toggleThemeBtn = $("toggle-theme");
  if (toggleThemeBtn) {
    toggleThemeBtn.addEventListener("click", async (e) => {
      const meta = document.querySelector('meta[name="color-scheme"]');
      const curRaw = meta ? meta.getAttribute("content") : "light dark";
      const curResolved = resolveExtensionTheme(curRaw === "light" || curRaw === "dark" ? curRaw : "system");
      const sysResolved = resolveExtensionTheme("system");
      const target = curResolved === "dark" ? "light" : "dark";
      const next = target === sysResolved ? "system" : target;
      applyExtensionTheme(next, e);
      await persistTheme(next);
    });
  }
  try {
    state.windowId = (await chrome.windows.getCurrent()).id;
  } catch {
    state.windowId = null;
  }

  $("sheet-close")?.addEventListener("click", closeExtSheet);
  $("sheet-overlay")?.addEventListener("click", (e) => { if (e.target === $("sheet-overlay")) closeExtSheet(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeExtSheet(); });
  for (const b of document.querySelectorAll("#tabbar button[data-view]")) b.addEventListener("click", () => setView(b.dataset.view));

  chrome.tabs.onActivated.addListener((info) => {
    if (state.windowId === null || info.windowId === state.windowId) onPageChange();
  });
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (!tab.active || (state.windowId !== null && tab.windowId !== state.windowId)) return;
    if (info.url) onPageChange(); // includes LinkedIn/Indeed switching jobs inside the page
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
    if (state.windowId !== null && sender.tab && sender.tab.windowId !== state.windowId) return;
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
    if (!state.me) start();
    else refreshCoins(); // back from buying coins on the site
  });

  await start();
}

init();
