const DEFAULT_BASE_URL = "http://localhost:3000";

/* ApplyAlter side panel: read the job on the current tab, save and score it, and use ApplyAlter's tools on it
   (tailored resume, recruiters and referrals, messages, interview prep, status and follow-ups) without leaving
   the job page. Talks to the ApplyAlter site's own API with the user's login cookie. */

const MIN_DESC = 80;
const STATUS_LABELS = { shortlisted: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Rejected", skipped: "Skipped" };
const TABS = [
  ["match", "Match"],
  ["resume", "Resume"],
  ["outreach", "Outreach"],
  ["interview", "Interview"],
];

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
  if (status === 402) return "You don't have enough coins for this.";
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
      h("span", { class: "muted small", text: " · get bonus coins for a confirmed problem" }),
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
            ? `Thanks! We've added ${coins} bonus coins to your account, and our team is fixing it.`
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
  return typeof n === "number" && n > 0 ? ` · ${n} coin${n === 1 ? "" : "s"}` : "";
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
      const buy = link(`${state.baseUrl}/account#coins`, "Get coins", "btn pri-btn sm");
      if (errorSpot) errorSpot.replaceChildren(h("div", { class: "status error" }, h("p", { text: e.message }), buy));
      else showErrorModal(`${e.message} Open ApplyAlter → Account to get more coins.`, "More coins needed");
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
          if (title && description) (source = "linkedin"), (how = "linkedin");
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
          if (title && description) (source = "page"), (how = "jsonld");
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
  const u = normUrl(page.url);
  const t = (page.title || "").toLowerCase().trim();
  const c = (page.company || "").toLowerCase().trim();
  const hit =
    (u && jobs.find((j) => j.url && normUrl(j.url) === u)) ||
    (t && c && jobs.find((j) => (j.title || "").toLowerCase().trim() === t && (j.company || "").toLowerCase().trim() === c));
  return hit ? hit.id : null;
}

async function loadJob(id) {
  state.job = await api(`/api/jobs/${id}`);
  state.people = undefined;
  state.warm = undefined;
  state.followup = undefined;
  state.note = null;
  state.openAcc = {};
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
  try {
    const id = await findSaved(state.page);
    if (id) await loadJob(id);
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
  if (!me) {
    bar.classList.add("hidden");
    return;
  }
  $("who").textContent = me.email ? `Signed in as ${me.email}` : "Signed in";
  if (typeof me.coins !== "number") {
    bar.classList.add("hidden"); // admin mode: AI is free
    return;
  }
  const low = me.coin_rates && me.coins < (me.coin_rates.resume || 3) + (me.coin_rates.cover_letter || 2) + (me.coin_rates.email || 1);
  bar.replaceChildren(
    h("span", null, h("b", { text: me.coins.toLocaleString("en-IN") }), " coins"),
    h("span", { class: "muted", text: `${(me.coins_spent_today || 0).toLocaleString("en-IN")} used today` }),
    link(`${state.baseUrl}/account#coins`, low ? "Get coins" : "History", low ? "btn pri-btn sm" : "link small"),
  );
  bar.classList.toggle("low", !!low);
  bar.classList.remove("hidden");
}

/* The balance changes after an AI action or a purchase on the site: read it again (quietly). */
async function refreshCoins() {
  if (!state.me) return;
  try {
    const res = await fetch(`${state.baseUrl}/api/auth/me`, { credentials: "include" });
    if (res.ok) {
      state.me = await res.json();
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
  $("open-app").href = `${state.baseUrl}/dashboard`; // the site sends admins on to their Admin page
  const s = await checkLogin();
  if (s !== "ok") return renderAuth(s);
  showWho();
  await detect();
}

/* ------------------------------------------------------------------ views */
function mount(...nodes) {
  $("main").replaceChildren(...nodes);
}

function renderLoading(text) {
  mount(h("section", { class: "card center" }, h("span", { class: "spinner" }), h("p", { class: "muted", text })));
}

function renderAuth(kind) {
  const busy = kind === "busy";
  const offline = kind === "offline" || busy;
  $("who").textContent = offline ? "Not connected" : "Not logged in";
  mount(
    h(
      "section",
      { class: "card center" },
      h("p", { class: "big", text: busy ? "ApplyAlter is busy" : offline ? "You seem to be offline" : "Log in to ApplyAlter" }),
      h("p", {
        class: "muted",
        text: busy
          ? MSG.busy
          : offline
            ? "Check your internet connection and try again."
            : "Log in once in this browser. Then save jobs, tailor your resume and find recruiters from any job page.",
      }),
      busy ? reportButton(MSG.busy) : null,
      link(offline ? state.baseUrl : `${state.baseUrl}/login`, offline ? "Open ApplyAlter" : "Log in to ApplyAlter", "btn pri-btn full"),
      h("button", { class: "link", type: "button", onclick: start }, "I've logged in, try again"),
    ),
  );
}

function render() {
  if (!state.me) return renderAuth("logged-out");
  if (state.job) return renderJob();
  if (!looksLikeJob(state.page)) return renderNotAJob();
  return renderForm();
}

/* ---- the page isn't a job post: nothing to save here */
function renderNotAJob() {
  const p = state.page || {};
  const why = !p.readable
    ? "Chrome doesn't let extensions read this page."
    : "This page doesn't look like a job post, so there's nothing to save.";
  mount(
    ...[
      changedBanner(),
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "big", text: "Open a job post" }),
        h("p", { class: "muted", text: why }),
        h(
          "ul",
          { class: "bullets small" },
          h("li", { text: "Open a job on LinkedIn, Naukri, Indeed or a company's careers page, and the panel reads it." }),
          h("li", { text: "If a job page isn't recognised, select the whole job description on the page, then press Re-read." }),
        ),
        h(
          "div",
          { class: "row" },
          h("button", { class: "sec-btn grow", type: "button", onclick: detect }, "Re-read"),
          link(`${state.baseUrl}/jobs`, "Add a job in ApplyAlter", "btn sec-btn grow"),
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

/* ---- not saved yet: the form */
function renderForm() {
  const p = state.page || {};
  const field = (id, label, value, attrs = {}) =>
    h("label", { class: "field" }, h("span", null, label), h("input", { id, type: "text", value: value || "", ...attrs }));
  const desc = h("textarea", { id: "f-description", rows: "5", maxlength: "20000", placeholder: "The job description. Tip: select it on the page, then click Re-read." });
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

  let note;
  if (!p.readable && p.tabUrl !== undefined) {
    note = "This page can't be read by extensions. Open a job post on a website, or paste the details below.";
  } else if (p.source && p.title && (p.description || "").length >= MIN_DESC) {
    note = [h("span", null, "Found "), h("b", { text: p.title }), h("span", null, p.site ? ` on ${p.site}. Check the details and save.` : ". Check the details and save.")];
  } else if ((p.description || "").length >= MIN_DESC) {
    note = "Found the description. Fill in anything missing.";
  } else {
    note = "No job found on this page. Open a job post, or select its description text and click Re-read.";
  }

  const errorSpot = h("div");
  const saveBtn = h("button", { class: "pri-btn grow", type: "submit" }, `Save & score${cost("score")}`);
  const laterBtn = h("button", { class: "sec-btn grow", type: "button", title: "Save now, score it when you come back. Uses no AI." }, "Save for later");
  laterBtn.addEventListener("click", () => saveJob(laterBtn, errorSpot, false));
  const form = h(
    "form",
    { class: "card stack", novalidate: true },
    h("div", { class: "detect" }, note),
    field("f-title", "Job title", p.title, { maxlength: "200", placeholder: "e.g. Frontend Engineer" }),
    h(
      "div",
      { class: "grid-2" },
      field("f-company", "Company", p.company, { maxlength: "120", placeholder: "Company name" }),
      field("f-location", "Location", p.location, { maxlength: "120", placeholder: "City or Remote" }),
    ),
    h("label", { class: "field" }, h("span", null, "Description", count), desc),
    field("f-url", "Job link", p.url, { maxlength: "2000", placeholder: "https://…", type: "url" }),
    errorSpot,
    h("div", { class: "row" }, laterBtn, saveBtn),
    h(
      "div",
      { class: "row between" },
      h("p", { class: "small muted", text: "Save for later: no AI used. Save & score: see your match, then tailor your resume and reach recruiters." }),
      h("button", { class: "link small", type: "button", onclick: detect, title: "Read the page again" }, "Re-read"),
    ),
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    saveJob(saveBtn, errorSpot);
  });
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      saveJob(saveBtn, errorSpot);
    }
  });
  mount(...[changedBanner(), form].filter(Boolean));
  for (const id of ["f-title", "f-company"]) $(id).addEventListener("input", () => $(id).classList.remove("invalid"));
  const firstEmpty = ["f-title", "f-company", "f-description"].find((id) => !$(id).value.trim());
  $(firstEmpty || "f-title").focus();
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
    await loadJob(res.job.id);
    state.tab = "match";
    state.scoreNote = !res.duplicate && !res.scored && res.note
      ? (score ? res.note.replace(/^Saved\.\s*/, "") : "Saved for later. Score it when you're ready to apply.")
      : null;
    render();
    toast(res.duplicate ? "Already in ApplyAlter. Opened it." : res.scored ? "Saved and scored" : score ? "Saved" : "Saved for later");
  }, errorSpot, score ? ["Saving job details", "Reading requirements", "Scoring against your resume"] : ["Saving job details"]);
}

/* ---- saved: the job */
function renderJob() {
  const j = state.job;
  const score = typeof j.score === "number" ? Math.round(j.score) : null;
  const ring = h("div", { class: `score${score === null ? " none" : ""}`, style: `--p:${score ?? 0}` }, h("span", { text: score === null ? "—" : String(score) }));
  const verdict = { strong: "Strong match", good: "Good match", weak: "Weak match", no: "Not a match" }[j.verdict] || (score === null ? "Not scored yet" : "");
  const t = j.trust;
  const trustBadge =
    t && t.level === "scam" ? h("span", { class: "badge solid", text: "Scam risk" }) :
    t && t.level === "ghost" ? h("span", { class: "badge dash", text: "Possible ghost job" }) :
    t && t.level === "caution" ? h("span", { class: "badge strong", text: "Check before applying" }) :
    t && t.level === "verified" ? h("span", { class: "badge", text: "Verified employer" }) : null;
  const liveBadge = j.live_state === "closed" ? h("span", { class: "badge solid", text: "Closed" }) : null;

  const head = h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "job-head" },
      ring,
      h(
        "div",
        { class: "min0 grow" },
        h("p", { class: "title", text: j.title }),
        h("p", { class: "muted small", text: [j.company, j.location].filter(Boolean).join(" · ") }),
        h("div", { class: "row wrap", style: "margin-top:6px" }, verdict ? h("span", { class: "badge strong", text: verdict }) : null, trustBadge, liveBadge),
      ),
    ),
    statusPicker(),
    h(
      "div",
      { class: "row" },
      link(`${state.baseUrl}/jobs/${j.id}`, "Open in ApplyAlter", "btn sec-btn sm grow"),
      safeUrl(j.url) ? link(j.url, "Job post", "btn sec-btn sm grow") : null,
      h("button", { class: "sec-btn sm", type: "button", title: "Read the current page again", onclick: detect }, "Re-read"),
    ),
  );

  const tabs = h(
    "nav",
    { class: "tabs", role: "tablist" },
    TABS.map(([key, label]) =>
      h("button", {
        type: "button",
        role: "tab",
        class: state.tab === key ? "on" : "",
        "aria-selected": state.tab === key ? "true" : "false",
        onclick: () => {
          state.tab = key;
          renderJob();
        },
      }, label),
    ),
  );

  const body = { match: matchTab, resume: resumeTab, outreach: outreachTab, interview: interviewTab }[state.tab]();
  mount(...[changedBanner(), head, tabs, body].filter(Boolean));
}

function statusPicker() {
  const j = state.job;
  const box = h("div", { class: "statuses", role: "group", "aria-label": "Application status" });
  for (const [key, label] of Object.entries(STATUS_LABELS)) {
    const b = h("button", { type: "button", class: j.status === key ? "on" : "" }, label);
    b.addEventListener("click", () => {
      if (j.status === key) return;
      act(b, label, async () => {
        const updated = await api(`/api/jobs/${j.id}`, { method: "PATCH", body: { status: key } });
        state.job = { ...state.job, ...updated };
        state.followup = undefined;
        renderJob();
        toast(key === "applied" ? "Marked as applied. ApplyAlter will remind you to follow up." : `Moved to ${label}`);
      });
    });
    box.append(b);
  }
  return box;
}

/* ---- Match */
function matchTab() {
  const j = state.job;
  const wrap = h("section", { class: "card accs" });
  const err = h("div");

  if (typeof j.score !== "number") {
    const b = h("button", { class: "pri-btn full", type: "button" }, `Score against my resume${cost("score")}`);
    b.addEventListener("click", () =>
      act(b, "Scoring…", async () => {
        state.job = await api(`/api/jobs/${j.id}/score`, { method: "POST" });
        state.scoreNote = null;
        renderJob();
      }, err, [
        "Reading job requirements",
        "Matching against your resume",
        "Calculating fit score",
      ]),
    );
    wrap.append(h("div", { class: "stack acc-lead" }, h("p", { class: "muted", text: state.scoreNote || "This job hasn't been scored yet." }), b, err));
  }

  const matching = j.matching || [];
  const missing = j.missing || [];
  if (j.reason || matching.length || missing.length) {
    wrap.append(
      acc(
        "Why this score",
        h(
          "div",
          { class: "stack" },
          j.reason ? h("p", { text: j.reason }) : null,
          matching.length ? h("p", { class: "section-title", text: "You have" }) : null,
          matching.length ? h("div", { class: "chips" }, matching.map((s) => h("span", { class: "chip", text: s }))) : null,
          missing.length ? h("p", { class: "section-title", text: "Missing or not shown on your resume" }) : null,
          missing.length ? h("div", { class: "chips" }, missing.map((s) => h("span", { class: "chip miss", text: s }))) : null,
          missing.length ? h("p", { class: "small muted", text: "If you do have these, the tailored resume brings them forward. It never adds skills you don't have." }) : null,
        ),
        { open: true, group: "match", meta: missing.length ? `${missing.length} missing` : matching.length ? `${matching.length} skills` : "" },
      ),
    );
  }

  const problems = (j.trust?.reasons || []).filter((r) => r.kind !== "ok" && r.kind !== "info");
  if (problems.length) {
    wrap.append(acc("Before you apply", h("ul", { class: "bullets" }, problems.map((r) => h("li", { text: r.text }))), { group: "match", meta: `${problems.length} warning${problems.length > 1 ? "s" : ""}` }));
  }

  // Follow-up: applied with no answer yet
  if (j.applied_at && !["interview", "offer", "rejected"].includes(j.status)) {
    const box = h("div");
    wrap.append(acc("Follow-up", box, { group: "match", id: "acc-followup" }));
    renderFollowup(box);
  }

  wrap.append(
    acc(
      "Next steps",
      h(
        "div",
        { class: "stack" },
        nextStep("1", "Tailor your resume to this job", "resume"),
        nextStep("2", "Message a recruiter or get a referral", "outreach"),
        nextStep("3", "Prepare for the interview", "interview"),
      ),
      { group: "match", open: !matching.length && !missing.length && !j.reason },
    ),
  );
  return wrap;
}

function nextStep(n, text, tab) {
  return h(
    "button",
    { class: "sec-btn full", type: "button", style: "justify-content:flex-start", onclick: () => { state.tab = tab; renderJob(); } },
    h("span", { class: "badge", text: n }),
    text,
  );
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
  // Due now: open it and flag it in the header
  const section = document.getElementById("acc-followup");
  if (section) {
    section.open = true;
    const meta = section.querySelector(".acc-meta") || section.querySelector("summary").appendChild(h("span", { class: "acc-meta" }));
    meta.textContent = "Due";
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
    h("div", { class: "doc", text: f.message }),
    h("div", { class: "row", style: "margin-top:6px" }, h("button", { class: "pri-btn sm", type: "button", onclick: () => copy(f.message, "Message copied") }, "Copy"), sentBtn),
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

  const wrap = h(
    "section",
    { class: "card accs" },
    h(
      "div",
      { class: "stack acc-lead" },
      h(
        "div",
        { class: "row wrap" },
        link(`${state.baseUrl}/print/resume/${j.id}`, "Download PDF", "btn pri-btn grow"),
        link(`${state.baseUrl}/jobs/${j.id}?tab=resume`, "Edit", "btn sec-btn"),
        gen,
      ),
      err,
    ),
  );
  if (r.headline || r.summary) {
    wrap.append(acc("Summary", h("div", { class: "stack" }, r.headline ? h("p", { class: "big", text: r.headline }) : null, r.summary ? h("p", { text: r.summary }) : null), { open: true, group: "resume" }));
  }
  const kw = r.notes?.keywords_used || [];
  const nc = r.notes?.not_claimed || [];
  if (kw.length || nc.length) {
    wrap.append(
      acc(
        "Job keywords",
        h(
          "div",
          { class: "stack" },
          kw.length ? h("p", { class: "section-title", text: "Now on your resume" }) : null,
          kw.length ? h("div", { class: "chips" }, kw.map((k) => h("span", { class: "chip", text: k }))) : null,
          nc.length ? h("p", { class: "section-title", text: "Not claimed (not in your resume)" }) : null,
          nc.length ? h("div", { class: "chips" }, nc.map((k) => h("span", { class: "chip miss", text: k }))) : null,
        ),
        { group: "resume", meta: `${kw.length} added` },
      ),
    );
  }
  if (r.notes?.changes) wrap.append(acc("What changed", h("p", { class: "small", text: r.notes.changes }), { group: "resume" }));
  const exp = (r.experience || [])[0];
  if (exp && (exp.bullets || []).length) {
    wrap.append(
      acc(
        "Top role",
        h("div", null, h("p", { class: "small muted", text: [exp.title, exp.company].filter(Boolean).join(", ") }), h("ul", { class: "bullets" }, exp.bullets.slice(0, 4).map((b) => h("li", { text: b })))),
        { group: "resume" },
      ),
    );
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

function applyExtensionTheme(theme) {
  const mode = theme === "light" || theme === "dark" ? theme : "system";
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", mode === "system" ? "light dark" : mode);
  for (const btn of document.querySelectorAll("#theme-picker button[data-theme]")) {
    const active = btn.getAttribute("data-theme") === mode;
    btn.setAttribute("aria-checked", active ? "true" : "false");
  }
}

async function init() {
  // applyalterBaseUrl is the current key; jobpilotBaseUrl is read once as a fallback so older installs keep their address.
  const saved = await chrome.storage.local.get(["applyalterBaseUrl", "jobpilotBaseUrl", "applyalterTheme"]);
  const stored = saved.applyalterBaseUrl || saved.jobpilotBaseUrl;
  state.baseUrl = (stored || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  $("base-url").value = state.baseUrl;
  applyExtensionTheme(saved.applyalterTheme || "system");
  for (const btn of document.querySelectorAll("#theme-picker button[data-theme]")) {
    btn.addEventListener("click", async () => {
      const next = btn.getAttribute("data-theme") || "system";
      applyExtensionTheme(next);
      if (next === "system") await chrome.storage.local.remove("applyalterTheme");
      else await chrome.storage.local.set({ applyalterTheme: next });
    });
  }
  try {
    state.windowId = (await chrome.windows.getCurrent()).id;
  } catch {
    state.windowId = null;
  }

  $("toggle-settings").addEventListener("click", () => {
    $("settings-box").classList.toggle("hidden");
    if (!$("settings-box").classList.contains("hidden")) $("base-url").focus();
  });
  $("save-url").addEventListener("click", async () => {
    const next = ($("base-url").value || "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^/\s]+$/i.test(next)) {
      $("base-url").classList.add("invalid");
      return;
    }
    $("base-url").classList.remove("invalid");
    await chrome.storage.local.set({ applyalterBaseUrl: next });
    state.baseUrl = next;
    $("settings-box").classList.add("hidden");
    start();
  });

  chrome.tabs.onActivated.addListener((info) => {
    if (state.windowId === null || info.windowId === state.windowId) onPageChange();
  });
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (!tab.active || (state.windowId !== null && tab.windowId !== state.windowId)) return;
    if (info.url) onPageChange(); // includes LinkedIn/Indeed switching jobs inside the page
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
