/* Auto apply (panel view "ready"): the user's found jobs in the best order, getting the opened ones ready, filling the
   form on the company's own site, proof of what was sent, the hiring team, and the next job. The user presses every
   Apply, Next and Submit, and sends the first mail.

   Loaded after panel.js, which calls window.ApplyReady: mount() draws the view, reset() forgets the account's work, and
   owns(appId) says which filled forms are ours (their Submit is handled here, not by the normal job screens). */
import { answerWithAI, fillPage, forAI, onlyThisCompany, proofAnswers, showField, startForm, stillEmpty } from "./form.js";
import { app, ar, CallError, cant, el, inTab, isLinkedIn, link, site, sparks } from "./lib.js";
import { makeQueue, step, STEP_NAMES } from "./prepare.js";
import { formUrl, MAX_TRIES, mayFollow, pageState, pickRound, ROUND, sameJob } from "./run.js";
import { jobKey, markSeen, seenJobs } from "./seen.js";
import { teamView } from "./team.js";

const AUTO_WAIT_S = 5; // time to say "don't" before a job is prepared by itself
const SHORT = 600;     // same as the server's SHORT_TEXT: under this the post was cut, so the page is read too

const root = el("div", { className: "ar" });
const fresh = () => ({
  starting: false,
  handed: null,                      // the tab that goes on with the round now (the next job's own)
  live: false,                       // going from job to job by itself: only after the user pressed Start or Continue
  round: { busy: false, tried: 0, ids: new Set(), dropped: [] }, passed: new Set(), // this round, and jobs it can't do
  next: null,                        // {left, timer}: seconds until the next job opens
  path: null,                        // how far we are to the form: {id, tries, hops, visited, stage, sure, stuck}

  session: null, setup: null, info: null, suggested: null, view: "list", tab: null, error: "",
  list: { role: "", all: [], jobs: [], removed: [], loading: false, error: "" }, seen: {}, counted: "",
  queue: { items: [], spent: { prep: 0, all: 0 } }, halt: null,
  item: null, text: "", blocked: null, checking: 0, forms: new Map(), tabItems: new Map(), teams: new Map(), ask: null, empty: null, undo: null, leaving: null,
});
let s = fresh();
let busy = 0;
let pendingSent = null; // {appId, left, answers}: read before the round is (takeSent)
const waits = new Map(); // item id -> {left, timer, text}: about to be prepared by itself

// ------------------------------------------------------------------ saying things
const say = (text) => toast(text);
const confirm = (title, text, yes) => confirmModal({ title, text, confirmText: yes });
const rates = (kind) => (s.info?.free ? "no sparks on this admin account" : sparks(s.info?.rates?.[kind] ?? 0));

async function problem(e) {
  if (!("status" in e)) return reportCrash(e, "ready"); // our own bug, not an answer from the server
  if (e.status === 401 || e.code === "account" || e.code === "verify") return; // the panel already shows what to do
  if (e.status === 402) return needSparks(e.message);
  const ours = e.status >= 500;
  showErrorModal(e.message, ours ? "That didn't work" : errorTitle(e.message), ours, ours ? "error" : "warning");
}

/* Every button that talks to a server: one at a time, errors as a popup, the job read again when it may have changed. */
async function act(fn, reload = false) {
  if (busy) return;
  busy++;
  const pressed = document.activeElement?.closest?.("button"); // the clicked one gets the spinner, the rest just wait
  if (pressed && root.contains(pressed)) pressed.classList.add("is-busy");
  for (const b of root.querySelectorAll("button")) b.disabled = true;
  const mine = s;
  try {
    const text = await fn();
    if (reload && s === mine && s.item) s.item = (await ar(`/items/${s.item.id}`)).item;
    if (typeof text === "string") say(text);
  } catch (e) {
    await problem(e);
  } finally {
    busy--;
    pressed?.classList.remove("is-busy");
    refreshCoins();
    draw();
    advance();
  }
}

// ------------------------------------------------------------------ the open tab
async function lookAtTab() {
  const [tab] = await ownTab();
  s.tab = tab && /^https?:/.test(tab.url || tab.pendingUrl || "") ? { id: tab.id, url: tab.url || tab.pendingUrl, opener: tab.openerTabId } : null;
}
const isOurs = (url) => { try { return new URL(url).origin === new URL(site()).origin; } catch { return false; } };
const canRead = (url) => !isLinkedIn(url) && !isOurs(url);

/* Kept until Chrome closes, so a panel that was closed still knows which tab is which job's. */
const TABS_KEY = () => `applyalterReadyTabs:${state.me?.id ?? 0}`;
function rememberTab(tabId, itemId) {
  s.tabItems.set(tabId, itemId);
  chrome.storage.session?.set({ [TABS_KEY()]: [...s.tabItems].slice(-60) }).catch(() => {});
}
const knownTabs = async () => (await chrome.storage.session?.get(TABS_KEY()).catch(() => null))?.[TABS_KEY()] || [];

/* A tab belongs to the job it was opened for, and so does a tab that one opened (the company's form). */
function itemOfTab(tab) {
  if (!tab) return null;
  const id = s.tabItems.get(tab.id) ?? s.tabItems.get(tab.opener);
  if (id) { if (!s.tabItems.has(tab.id)) rememberTab(tab.id, id); return id; }
  const same = s.queue.items.find((i) => [i.url, i.apply_url].some((u) => u && jobKey(u) === jobKey(tab.url)));
  return same?.id ?? null;
}

async function onTab() {
  if (!s.session) return;
  await lookAtTab();
  const id = itemOfTab(s.tab);
  if (s.live && s.queue.items.find((i) => i.id === id)?.state === "applied") return draw(); // its "thank you" page: we have moved on
  if (id && s.view === "job" && !busy && !s.checking && !s.next && id !== s.item?.id) await openItem({ id }).catch(problem);
  draw();
}

// ------------------------------------------------------------------ the list
/* The jobs ApplyAlter already found for the user, best first. */
async function loadJobs() {
  const mine = s;
  s.list = { ...fresh().list, role: s.session.role, loading: true };
  draw();
  try {
    const r = await ar("/jobs");
    if (s !== mine) return;
    s.list.all = r.jobs;
    s.list.removed = r.removed;
    s.good = r.good ?? 60;
    pickRole();
  } catch (e) {
    s.list.error = e.message;
    if (e.status === 401) return;
  }
  s.list.loading = false;
  draw();
}

/* One role at a time. A job that fits none of the user's roles by its title stands under the first one. */
function pickRole() {
  const role = s.session.role;
  const first = s.setup.roles[0].name === role;
  const names = new Set(s.setup.roles.map((r) => r.name));
  s.list.role = role;
  s.list.jobs = s.list.all.filter((j) => { const its = j.roles.filter((r) => names.has(r)); return its.length ? its.includes(role) : first; });
  countRole();
}

const isGood = (j) => j.group !== "gap";
const isSeen = (j) => !!s.seen[jobKey(j.url)];
const todo = () => s.list.jobs.filter((j) => isGood(j) && !isSeen(j) && j.url);
function countRole() {
  const good = s.list.jobs.filter(isGood);
  const body = { role: s.list.role, seen: s.list.jobs.length, good: good.length, waiting: good.filter((j) => !isSeen(j)).length };
  if (JSON.stringify(body) === s.counted) return;
  s.counted = JSON.stringify(body);
  ar("/role-count", "PUT", body).catch(() => { s.counted = ""; });
}

/* One click opens the post and the job here. The job's text is already on the server; the page is read only when that
   text was cut short by the job board. */
async function openJob(j) {
  if (s.checking) return;
  s.seen = await markSeen(jobKey(j.url));
  countRole();
  const run = beginCheck();
  const tab = await chrome.tabs.create({ url: j.url });
  s.tab = { id: tab.id, url: j.url };
  await check(run, { title: j.title, company: j.company, location: j.location, url: j.url, posted: j.posted, description: "", role: s.session.role }, tab.id, j.short);
}

// ------------------------------------------------------------------ one job
function beginCheck() {
  stay();
  Object.assign(s, { view: "job", item: null, text: "", blocked: null, ask: null, empty: null, undo: null, checking: Date.now() });
  draw();
  return s.checking;
}

async function readPage(tabId, tries = 5) {
  let page = null;
  for (let i = 0; i < tries && !(page?.title && page.description?.length > SHORT); i++) { // it may still be loading
    await new Promise((r) => setTimeout(r, i ? 1200 : 300));
    page = (await inTab(tabId, extractFromPage, [], 0))?.[0]?.result || page;
  }
  return page;
}

async function check(run, job, tabId, read) {
  const mine = s;
  const moved = () => s !== mine || s.checking !== run;
  try {
    let r = await ar("/items", "POST", job);
    if (moved()) return;
    if (r.item && read) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      const page = tab && canRead(tab.url || job.url) ? await readPage(tabId) : null;
      if (moved()) return;
      if ((page?.description || "").length > SHORT) {
        job = { ...job, description: page.description };
        r = await ar("/items", "POST", job);
        if (moved()) return;
      }
    }
    if (r.removed) { s.blocked = r.removed; return; }
    s.item = r.item;
    s.text = job.description;
    rememberTab(tabId, r.item.id);
    maybePrepare();
  } catch (e) {
    if (!moved()) s.view = "list";
    await problem(e);
  } finally {
    if (!moved()) s.checking = 0;
    draw();
  }
}

/* Any other job page the user has open. */
async function checkPage() {
  const tab = s.tab;
  if (!tab || s.checking) return;
  const run = beginCheck();
  const page = await readPage(tab.id, 3);
  if (s.checking !== run) return;
  if (!page?.title) {
    Object.assign(s, { checking: 0, blocked: { reason: "We don't see a job on this page. Open a job post, wait until it has loaded, and try again." } });
    return draw();
  }
  s.seen = await markSeen(jobKey(page.url || tab.url));
  await check(run, { title: page.title, company: page.company || "", location: page.location || "", url: page.url || tab.url, posted: "", description: page.description || "", role: s.session.role }, tab.id, false);
}

/* Automatic mode: a job that fits is prepared by itself, after a few seconds in which the user can say no. Never for a
   big gap, a job we couldn't judge, or one that may not be real. */
function maybePrepare() {
  const i = s.item;
  if (s.setup.mode !== "auto" || s.session.status !== "running" || i.state !== "open" || !["ready", "small"].includes(i.group) || i.ghost || waits.has(i.id)) return;
  const w = { left: AUTO_WAIT_S, text: s.text };
  w.timer = setInterval(() => {
    w.left--;
    if (w.left <= 0) { stopWait(i.id); prepare(i, w.text, true, false).catch(problem).finally(draw); }
    if (s.item?.id === i.id) draw();
  }, 1000);
  waits.set(i.id, w);
}
function stopWait(id) { clearInterval(waits.get(id)?.timer); waits.delete(id); }
function stop() { stay(); s.live = false; for (const id of [...waits.keys()]) stopWait(id); queue.stop(); }

async function prepare(item, text, auto, okGap) {
  const r = await ar(`/items/${item.id}/work`, "POST", { description: text, auto, ok_gap: okGap });
  if (s.item?.id === item.id) s.item = r.item;
  s.halt = null;
  if (auto) queue.run(); else await refreshQueue();
}

const queue = makeQueue({
  changed: (q) => {
    if (!s.session) return; // logged out or another account meanwhile
    const before = s.queue.items.find((i) => i.id === s.item?.id)?.state;
    s.queue = q;
    if (q.session) s.session = q.session;
    const mine = q.items.find((i) => i.id === s.item?.id);
    if (mine) s.item = { ...s.item, ...mine, mailed: s.item.mailed };
    if (before && before !== mine?.state) refreshCoins();
    draw();
    advance();
  },
  /* Scored now and it doesn't fit after all: no resume (and no sparks) for it, the next job takes its place. */
  unfit: async (i) => {
    if (!s.live || !s.round.ids.has(i.id) || i.score == null || i.score >= s.good || !i.left.includes("resume")) return false;
    await ar(`/items/${i.id}`, "PATCH", { status: "skipped" });
    s.round.ids.delete(i.id);
    s.queue = { ...s.queue, items: s.queue.items.filter((x) => x.id !== i.id) };
    s.round.dropped.push({ title: i.title, company: i.company, score: i.score });
    topUp();
    return true;
  },
  halted: (why) => {
    if (!s.session) return;
    s.halt = why.code === "login" || why.code === "verify" ? null : why;
    draw();
    if (why.code === "sparks") needSparks(why.message);
  },
});
async function refreshQueue() { s.queue = await ar("/queue"); }

async function openItem(i) {
  const it = (await ar(`/items/${i.id}`)).item;
  Object.assign(s, { item: it, view: "job", blocked: null, checking: 0, ask: null, empty: null, undo: null, text: "" });
}

// ------------------------------------------------------------------ from page to page
/* The panel sits on one page and goes away with it (box.js). So the round is written down: which tab runs it, the job
   on it, how far it got, and the filled forms. The panel on the next page, or in the next job's tab, reads it. */
const own = () => (typeof OWN_TAB === "number" ? OWN_TAB : null);
const RUN_KEY = () => `applyalterRun:${state.me?.id ?? 0}`;
const FORMS_KEY = () => `applyalterRunForms:${state.me?.id ?? 0}`;
const FORM_TTL = 3 * 60 * 60_000;
async function readKept(key) { return (await chrome.storage.session?.get(key).catch(() => null))?.[key]; }
async function saveRun(owner = own()) {
  if (own() === null || !s.live && owner === own()) return;
  const p = s.path;
  await chrome.storage.session.set({ [RUN_KEY()]: { owner, item: s.item?.id ?? null, session: s.session?.id, round: { tried: s.round.tried, ids: [...s.round.ids], dropped: s.round.dropped }, passed: [...s.passed],
    path: p && { ...p, visited: [...p.visited] }, at: Date.now() } }).catch(() => {});
}
async function saveForms() {
  if (own() === null) return;
  const now = Date.now();
  const others = ((await readKept(FORMS_KEY())) || []).filter((f) => f.tabId !== own() && now - f.at < FORM_TTL);
  // two of the other tabs' are enough: each holds a whole PDF
  await chrome.storage.session.set({ [FORMS_KEY()]: [...others.slice(-2), ...[...s.forms.values()].filter((f) => f.tabId === own()).map((f) => ({ ...f, at: now }))] }).catch(() => {});
}
/* Is this the tab the round goes on in? Also a tab that one opened: the company's form behind an Apply button. */
async function runHere() {
  if (own() === null) return null;
  const run = await readKept(RUN_KEY());
  if (!run || Date.now() - run.at > FORM_TTL) return null;
  if (run.owner === own()) return run;
  const me = await chrome.tabs.get(own()).catch(() => null);
  return me?.openerTabId === run.owner && run.item ? run : null;
}
const goLive = () => { s.live = true; s.handed = null; };

/* After load(): go on where the last page stopped. */
async function resume() {
  const run = await runHere();
  if (!run || run.session !== s.session?.id || s.session.status !== "running" || !auto()) return;
  goLive();
  Object.assign(s, { view: "job", passed: new Set(run.passed), round: { busy: false, tried: run.round.tried, ids: new Set(run.round.ids), dropped: run.round.dropped }, path: run.path && { ...run.path, tries: 0, visited: new Set(run.path.visited) } });
  await refreshQueue();
  const item = run.item && s.queue.items.find((i) => i.id === run.item);
  if (item && item.state !== "applied") {
    await openItem(item);
    rememberTab(own(), item.id);
  }
  await saveRun();
  await afterPage();
}

/* This tab's filled form, when the page under it changed: it was sent, or it went to its next step. */
async function afterPage() {
  const f = ((await readKept(FORMS_KEY())) || []).find((x) => x.tabId === own() && x.itemId === s.item?.id && Date.now() - x.at < FORM_TTL);
  if (!f) return;
  const sentMsg = pendingSent?.appId === f.appId ? pendingSent : null;
  pendingSent = null;
  if (sentMsg?.answers?.length) f.userAnswers = sentMsg.answers;
  s.forms.set(f.itemId, f);
  if (sentMsg?.left) return afterLeaving(f);
  if ((await inTab(own(), applyForm, ["scan", null]))?.some((x) => x.result.found)) await act(async () => { await fillPage(f); await finishForm(f); });
}

/* The next job goes on in its own tab, with the panel there. */
async function handTo(tabId) {
  if (own() === null || tabId === own()) return;
  queue.stop();
  await saveRun(tabId);
  s.live = false;
  s.handed = tabId;
  s.item = null;
  chrome.runtime.sendMessage({ type: "applyalter-box", do: "open-tab", tabId }).catch(() => {});
}
chrome.storage.onChanged?.addListener((ch, area) => {
  const run = area === "session" && own() !== null && state.me && ch[RUN_KEY()]?.newValue;
  if (run && s.live && run.owner !== own()) { s.live = false; s.handed = run.owner; queue.stop(); draw(); }
});

// ------------------------------------------------------------------ from job to job by itself
const auto = () => s.setup?.mode === "auto";
const fits = (i) => i.score == null || i.score >= (s.good ?? 60); // one prepared by hand can be a weak match: it isn't opened by itself
const pending = () => s.queue.items.filter((i) => ["waiting", "preparing", "ready"].includes(i.state) && fits(i));

/* One press gets the best jobs ready ahead, so the user never waits for a resume between two jobs. */
async function startRound() {
  if (s.round.busy) return;
  goLive();
  Object.assign(s, { view: "job", item: null, blocked: null, halt: null, round: { busy: false, tried: 0, ids: new Set(), dropped: [] } });
  await saveRun();
  await topUp();
}

async function topUp() {
  if (s.round.busy) { s.round.more = true; return; }
  const mine = s;
  s.round.busy = true;
  draw();
  try {
    do {
      s.round.more = false;
      while (s === mine && s.live && !s.list.loading && s.session?.status === "running" && pending().length < ROUND && s.round.tried < MAX_TRIES) {
        const j = pickRound(s.list.all, s.setup.roles.map((r) => r.name), (x) => isSeen(x) || s.passed.has(jobKey(x.url)))[0];
        if (!j) break;
        s.round.tried++;
        s.passed.add(jobKey(j.url));
        if (await takeJob(j)) { await refreshQueue(); draw(); queue.run(); }
        saveRun();
      }
    } while (s === mine && s.round.more);
  } catch (e) {
    if (s === mine) await problem(e);
  } finally {
    mine.round.busy = false;
    if (s === mine) { draw(); advance(); }
  }
}

/* True when the job went into the queue. A job we can't do by ourselves stays in the list for the user. */
async function takeJob(j) {
  const body = { title: j.title, company: j.company, location: j.location, url: j.url, posted: j.posted, description: "", role: j.roles[0] };
  const li = isLinkedIn(j.url);
  if (j.short && li) return false;
  if (j.short) {
    body.description = await readAside(j.url);
    if (body.description.length <= SHORT) return false; // a resume from three lines of a job post would be a guess
  }
  const { item } = await ar("/items", "POST", body);
  if (!item || !["open", "waiting", "ready"].includes(item.state) || !["ready", "small"].includes(item.group) || item.ghost) return false;
  if (li) {
    const { url } = await ar(`/items/${item.id}/company-page`);
    if (!url) return false;
    await ar(`/items/${item.id}`, "PATCH", { apply_url: url });
  }
  try {
    await ar(`/items/${item.id}/work`, "POST", { description: body.description, auto: true, ok_gap: false });
  } catch (e) {
    if (e.status === 409 && e.code !== "account") return false; // this job can't be prepared: take another
    throw e;
  }
  s.round.ids.add(item.id);
  s.seen = await markSeen(jobKey(j.url));
  return true;
}

/* The full text of a post the job board cut short, read in a tab behind the user's own, which is closed again. */
async function readAside(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    return (await readPage(tab.id))?.description || "";
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/* Opens the next ready job, unless one is still being worked on. */
async function advance() {
  if (!auto() || !s.live || s.session?.status !== "running" || !root.isConnected || s.view !== "job") return;
  if (busy || s.next || s.checking || s.opening || s.item || s.blocked) return;
  const i = pending().filter((x) => x.state === "ready").sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  if (!i) return;
  const mine = s;
  s.opening = true;
  try {
    await openItem(i);
    if (s === mine) await goToJob(s.item);
  } catch (e) {
    if (s === mine) { s.live = false; await problem(e); }
  } finally {
    mine.opening = false;
    draw();
  }
}

/* The job's own tab if it is still open, else a new one, on the form itself where its address is known. */
async function goToJob(i) {
  for (const [tabId, id] of [...s.tabItems].reverse()) {
    if (id !== i.id) continue;
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (t) { await handTo(tabId); await chrome.tabs.update(tabId, { active: true }); return; }
    s.tabItems.delete(tabId);
  }
  const tab = await chrome.tabs.create({ url: formUrl(i.apply_url || i.url) });
  rememberTab(tab.id, i.id);
  await handTo(tab.id);
}

function countDown() {
  stay();
  const n = { left: AUTO_WAIT_S };
  n.timer = setInterval(() => {
    if (!s.next) return;
    n.left--;
    if (n.left <= 0) nextJob(); else draw();
  }, 1000);
  s.next = n;
}
function stay() { clearInterval(s.next?.timer); s.next = null; }
function nextJob() {
  stay();
  goLive();
  Object.assign(s, { view: "job", item: null, blocked: null, undo: null, ask: null, empty: null });
  draw();
  saveRun();
  topUp().then(() => queue.run());
}
const skipJob = (i) => act(async () => {
  stopWait(i.id);
  await ar(`/items/${i.id}`, "PATCH", { status: "skipped" });
  s.forms.delete(i.id);
  await refreshQueue();
  nextJob();
});

/* Looks at the job's own tab until its form is there, then fills it. Never on another tab, never a page about another job. */
let looking = false;
async function look() {
  if (looking || busy || !root.isConnected || !auto() || s.session?.status !== "running" || s.view !== "job" || s.item?.state !== "ready" || s.forms.has(s.item.id)) return;
  const i = s.item;
  if (s.path?.id !== i.id) s.path = { id: i.id, tries: 0, hops: 0, visited: new Set(), stage: "opening", sure: false, stuck: false };
  const p = s.path;
  if (p.stuck) return;
  looking = true;
  try {
    await lookAtTab();
    const t = s.tab;
    if (!t || itemOfTab(t) !== i.id || !canRead(t.url)) return stage(p, "opening");
    const [state0, scan] = await Promise.all([inTab(t.id, pageState, [], 0), inTab(t.id, applyForm, ["scan", null])]);
    const page = state0?.[0]?.result;
    if (!page || s.path !== p || s.item !== i && s.item?.id !== i.id || busy) return;
    p.tries++;
    const ours = p.sure || sameJob(i, page, t.url);
    if (scan?.some((x) => x.result.found)) {
      if (page.password && !scan.some((x) => x.result.resumeUpload)) return stage(p, "login");
      if (!ours) return p.tries > 1 ? stage(p, "other") : undefined;
      await act(() => fillAll(i));
      saveRun();
      if (!s.forms.has(i.id)) p.stuck = true; // said why in a popup; "Fill this form" tries again
      return;
    }
    if (page.password) return stage(p, "login");
    if (page.closed) return stage(p, "closed");
    if (page.link && ours && p.tries > 1 && p.hops < 3 && !p.visited.has(page.link) && mayFollow(t.url) && mayFollow(page.link)) {
      p.hops++;
      p.tries = 0;
      p.visited.add(page.link);
      await saveRun(); // the panel goes with this page
      await chrome.tabs.update(t.id, { url: page.link });
      return stage(p, "opening");
    }
    if (p.tries > 3) stage(p, "press");
  } catch (e) {
    p.stuck = true;
    await problem(e);
  } finally {
    looking = false;
  }
}
function stage(p, name) { if (p.stage !== name) { p.stage = name; draw(); } }
const watcher = setInterval(() => look(), 1500);
watcher.unref?.(); // only in the tests: don't keep Node running

async function fillAll(i, sure = false) {
  const text = await fill(i, sure);
  await finishForm(s.forms.get(i.id));
  return text;
}

/* Auto apply writes the open answers too (its price was said at the start), then lists what is left for the user. */
async function finishForm(f) {
  s.empty = null;
  if (!auto() || !f) return;
  try {
    if (s.live && forAI(f).length) await answerWithAI(f);
  } finally {
    s.empty = await stillEmpty(f);
    saveForms();
  }
}

// ------------------------------------------------------------------ sent
async function markApplied(by) {
  const item = s.item;
  const f = s.forms.get(item.id);
  let jobId = item.job_id;
  if (!jobId) jobId = (await ar(`/items/${item.id}/work`, "POST", { description: s.text, auto: false, ok_gap: true })).item.job_id;
  stopWait(item.id);
  if (f) await app(`/jobs/${jobId}/applications/${f.appId}/submitted`, "POST", {});
  else await app(`/jobs/${jobId}`, "PATCH", { status: "applied", note: "Marked in Auto apply" });
  s.item = (await ar(`/items/${item.id}/proof`, "PUT", { application_id: f?.appId ?? null, answers: f ? proofAnswers(f) : [], confirmed_by: by, page_url: f?.url || item.url })).item;
  const keep = (f?.userAnswers || []).filter((a) => !onlyThisCompany(a.question));
  if (keep.length) app(`/jobs/${jobId}/apply/remember`, "POST", { items: keep.slice(0, 80) }).catch(() => {}); // the user can turn this off in Settings
  s.forms.delete(item.id);
  saveForms();
  Object.assign(s, { ask: null, empty: null, view: "job", undo: { itemId: item.id, jobId, appId: f?.appId } });
  s.queue = { ...s.queue, items: s.queue.items.map((x) => (x.id === item.id ? { ...x, state: "applied" } : x)) }; // before the server is asked again: it must not open twice
  if (auto() && s.live) countDown();
  refreshQueue().then(draw, () => {});
  return "Saved as applied";
}

async function undoApplied() {
  const u = s.undo;
  stay();
  if (u.appId) await app(`/jobs/${u.jobId}/applications/${u.appId}/submitted`, "POST", { undo: true, previous: "shortlisted" });
  else await app(`/jobs/${u.jobId}`, "PATCH", { status: "shortlisted" });
  s.item = (await ar(`/items/${u.itemId}/proof`, "DELETE")).item;
  s.undo = null;
  return "Not applied any more";
}

/* The filled page reports its next step, the user's own answers and Submit (applyForm's watcher). */
const formOf = (appId) => [...s.forms.values()].find((f) => f.appId === appId);
chrome.runtime.onMessage.addListener((msg, sender) => {
  const f = msg?.appId ? formOf(msg.appId) : null;
  if (!f || sender.id !== chrome.runtime.id || sender.tab?.id !== f.tabId) return;
  if (Array.isArray(msg.answers) && msg.answers.length) f.userAnswers = msg.answers.filter((a) => a?.question && a?.answer);
  if (msg.type === "applyalter-step") { if (!busy) act(async () => { await fillPage(f); await finishForm(f); return "Filled the next step. Check it."; }); return; }
  if (msg.type !== "applyalter-submit") return;
  if (msg.state === "confirmed") sent(f, "page");
  else if (msg.state === "left") s.leaving = f; // sent and moved to another page: look there for a "thank you"
  else { s.ask = f.appId; draw(); }
});
async function sent(f, by) {
  while (busy) await new Promise((r) => setTimeout(r, 200));
  if (!s.forms.has(f.itemId)) return; // already marked
  await act(async () => {
    if (s.item?.id !== f.itemId) await openItem({ id: f.itemId });
    return markApplied(by);
  });
}
async function afterLeaving(f) {
  s.leaving = null;
  const said = (await inTab(f.tabId, pageSaysApplied))?.some((r) => r.result === true);
  if (said) return sent(f, "page");
  s.ask = f.appId;
  draw();
}

// ------------------------------------------------------------------ screens
const button = (textContent, onclick, className = "") => el("button", { textContent, onclick, className });
const card = (...kids) => el("section", { className: "card stack" }, kids);
const row = (...kids) => el("div", { className: "row" }, kids);
const setupLink = (text) => link(text, `${site()}/auto-apply?tab=setup`);

const working = () => s.queue.items.filter((i) => i.state !== "applied");
function tabs() {
  const n = working().length;
  if (auto()) return el("div", { className: "seg", aria: { role: "tablist" } }, [["job", "Now"], ["list", "All jobs"]].map(([key, label]) => el("button", { className: `seg-btn${s.view === key ? " on" : ""}`, textContent: label,
    aria: { role: "tab", selected: String(s.view === key) }, onclick: () => { s.view = key; draw(); advance(); } })));
  const all = [["list", "Jobs"], ["queue", n ? `In progress (${n})` : "In progress"], ...(s.item || s.blocked || s.checking ? [["job", "This job"]] : [])];
  return el("div", { className: "seg", aria: { role: "tablist" } }, all.map(([key, label]) => el("button", { className: `seg-btn${s.view === key ? " on" : ""}`, textContent: label, aria: { role: "tab", selected: String(s.view === key) }, onclick: () => { s.view = key; draw(); } })));
}

/* What the folded box says. */
function pillWords() {
  if (!s.session) return "";
  if (s.next) return "Applied. Next job soon";
  const f = s.item && s.forms.get(s.item.id);
  if (f) return s.empty?.length ? `${s.empty.length} left for you` : "Filled. Read it, press Submit";
  return s.live ? "Auto apply is on" : "";
}

function draw() {
  if (!root.isConnected) return; // another view is open; mount() draws this one again
  const typing = document.activeElement?.matches?.("input, textarea") && root.contains(document.activeElement);
  if (typing && !busy && draw.view === s.view) return; // never take a field away from someone who is typing
  draw.view = s.view;
  if (typeof boxStatus === "function") boxStatus(pillWords());
  // redrawn while work goes on: keep what the user opened, where they are on the page, and the button they are on
  const scroller = document.querySelector(".panel-body");
  const place = scroller?.scrollTop ?? 0;
  const name = (n) => (n?.textContent || "").replace(/\d+/g, "");
  const opened = new Set([...root.querySelectorAll("details[open] > summary")].map(name));
  const focused = root.contains(document.activeElement) ? name(document.activeElement) : "";
  const kids = !s.session ? startView() : [tabs(), ...(s.view === "queue" ? queueView() : s.view === "job" ? jobView() : listView())];
  root.replaceChildren(...kids.filter(Boolean));
  if (busy) for (const b of root.querySelectorAll("button")) b.disabled = true;
  for (const x of root.querySelectorAll("details > summary")) if (opened.has(name(x))) x.parentElement.open = true;
  if (focused) [...root.querySelectorAll("button, a, summary")].find((n) => name(n) === focused)?.focus({ preventScroll: true });
  if (scroller) scroller.scrollTop = place;
}

const canStart = () => (s.setup || s.suggested).roles.length > 0 && (!!s.setup || s.suggested.skills.length > 0);

/* No session yet: one press starts it, with what the resume and the search settings already say. */
function startView() {
  if (s.error) return [card(el("h2", { textContent: "This didn't load" }), el("p", { className: "muted", textContent: s.error }), row(button("Try again", load, "main")))];
  if (!s.info) return [card(el("p", { className: "muted", textContent: "Loading…" }))];
  const roles = (s.setup || s.suggested).roles;
  if (!canStart()) return [card(el("h2", { textContent: "Tell us what you're good at" }), el("p", { className: "muted", textContent: "We need your resume, or your roles and skills, to put jobs in the right order." }), row(link("Choose roles and skills", `${site()}/auto-apply?tab=setup`, "btn pri-btn")))];
  return [
    card(el("h2", { textContent: "Apply to your best jobs, one after another" }),
      el("ol", { className: "steps" }, [`We take your best ${ROUND} jobs, tailor your resume and write a cover letter for each.`, "We open them one after another and fill the company's form.", "On the company's site we fill the form. You read it and press Submit.", "Press Next job and go on."].map((t) => el("li", { textContent: t })))),
    card(el("p", {}, el("b", { textContent: "Roles: " }), roles.map((r) => r.name).join(", "), ". ", setupLink("Change")),
      el("p", { className: "muted small", textContent: s.info.free ? "Free for admin accounts." : `Preparing a job uses up to ${sparks(s.info.per_job)}, and each form question AI answers uses ${sparks(s.info.rates?.form_answer ?? 1)}. Preparing stops at ${sparks(s.info.max_sparks)}, and you have ${s.info.balance}.` }),
      row(button("Start", () => act(async () => { await ar("/sessions", "POST", {}); await load(); if (auto()) startRound(); }), "main"))),
  ];
}

const change = (patch) => act(async () => {
  s.session = (await ar(`/sessions/${s.session.id}`, "PATCH", patch)).session;
  if (patch.status && patch.status !== "running") stop();
  if (patch.status === "done") { chrome.storage.session?.remove([RUN_KEY(), FORMS_KEY()]).catch(() => {}); chrome.tabs.create({ url: `${site()}/auto-apply` }); s = fresh(); await load(); return; }
  if (patch.role) { s.view = "list"; pickRole(); }
  if (patch.status === "running" && auto()) { goLive(); s.view = "job"; saveRun(); }
  if (patch.status === "running" || patch.max_sparks) { s.halt = null; queue.run(); }
});

function haltNote() {
  const h = s.halt;
  if (!h) return null;
  const more = Math.min(1000, s.session.max_sparks + Math.max(6, (s.info?.per_job || 6) * 5));
  return card(el("p", { textContent: h.message }), row(
    h.code === "limit" ? button(`Raise the limit to ${more}`, () => change({ max_sparks: more }), "main") : button("Go on", () => { s.halt = null; queue.run(); draw(); }, "main")));
}

function listView() {
  const roles = s.setup.roles;
  const at = Math.max(0, roles.findIndex((r) => r.name === s.session.role));
  const paused = s.session.status === "paused";
  const next = todo();
  const head = card(
    el("h2", { textContent: s.session.role }),
    el("p", { className: "muted small", textContent: `Role ${at + 1} of ${roles.length}. ${s.info?.free ? "" : `${s.queue.spent.prep} of ${s.session.max_sparks} sparks used for preparing.`}` }),
    row(
      paused ? button("Continue", () => change({ status: "running" }), "main") : next.length ? button("Open the best job", () => openJob(next[0]), "main") : null,
      !paused && at < roles.length - 1 ? button(`Next role: ${roles[at + 1].name}`, () => change({ role: roles[at + 1].name })) : null),
    row(
      at > 0 ? button("Previous role", () => change({ role: roles[at - 1].name }), "text") : null,
      paused ? null : button("Pause", () => change({ status: "paused" }), "text"),
      button("Finish for today", () => change({ status: "done" }), "text"),
      setupLink("Setup")));
  if (paused) return [head];
  const out = [head, haltNote()];
  if (s.tab && canRead(s.tab.url) && !itemOfTab(s.tab)) out.push(row(button("Check the job on this page", () => checkPage())));
  if (s.list.loading) out.push(el("p", { className: "muted", textContent: "Putting your jobs in order…" }));
  if (s.list.error) out.push(card(el("p", { textContent: s.list.error }), row(button("Try again", loadJobs))));
  const [done, gap] = [s.list.jobs.filter((j) => isGood(j) && isSeen(j)), s.list.jobs.filter((j) => !isGood(j))];
  if (next.length) out.push(el("section", { className: "stack" }, el("h3", { textContent: `Open next (${next.length})` }), jobList(next)));
  else if (s.list.jobs.length && !s.list.loading) out.push(el("p", { textContent: at < roles.length - 1 ? "You've opened every good job for this role. Go to the next role." : "You've opened every good job for this role. New ones come with your daily search." }));
  else if (!s.list.loading && !s.list.error) out.push(el("p", {}, "No jobs for this role yet. ", link("Run a search", `${site()}/jobs`), ", or open any company's job page and check it here."));
  if (done.length) out.push(el("details", {}, el("summary", { textContent: `Already opened (${done.length})` }), jobList(done)));
  if (gap.length) out.push(el("details", {}, el("summary", { textContent: `Big gap (${gap.length})` }), jobList(gap)));
  if (s.list.removed.length) out.push(el("details", {}, el("summary", { textContent: `Taken out (${s.list.removed.length})` }), el("ul", { className: "list" }, s.list.removed.map((r) => el("li", {}, el("span", { textContent: [r.title, r.company].filter(Boolean).join(", ") }), el("span", { className: "muted small", textContent: r.reason }))))));
  return out;
}

const age = (d) => (d == null ? "" : d === 0 ? "Today" : d === 1 ? "1 day" : `${d} days`);
const jobList = (jobs) => el("ol", { className: "list" }, jobs.map((j) => el("li", { className: "press" }, el("button", { className: "pick", onclick: () => openJob(j) },
  el("span", { className: "line" }, el("strong", { textContent: j.title }), el("span", { className: "muted small", textContent: age(j.age) })),
  el("span", { className: "muted small", textContent: [j.company, j.location].filter(Boolean).join(", ") }),
  j.why.length ? el("span", { className: "small", textContent: j.why.join(". ") }) : null))));

const STATE = { waiting: ["Waiting", "muted"], preparing: ["Preparing…", "muted"], ready: ["Ready to apply", "good"], failed: ["Needs a look", "warn"], applied: ["Applied", "good"], open: ["Opened", "muted"], skipped: ["Skipped", "muted"] };
const ORDER = ["failed", "ready", "preparing", "waiting", "applied"];
const queueRow = (i) => el("li", { className: "press" }, el("button", { className: "pick", onclick: () => act(async () => { stay(); await openItem(i); }) },
  el("span", { className: "line" }, el("strong", { textContent: i.title }), el("span", { className: `small ${STATE[i.state][1]}`, textContent: STATE[i.state][0] })),
  el("span", { className: "muted small", textContent: i.company }), i.error && i.state === "failed" ? el("span", { className: "small", textContent: i.error }) : null));
function queueView() {
  const items = [...s.queue.items].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  if (!items.length) return [haltNote(), card(el("h2", { textContent: "Nothing in progress" }), el("p", { className: "muted", textContent: "Open a job from the list. Once it's being prepared, it shows up here." }))];
  return [haltNote(), el("ul", { className: "list" }, items.map(queueRow))];
}

const GROUP = { ready: ["Fits you well", "good"], small: ["Good fit, small changes", "good"], unsure: ["Check it yourself", "warn"], gap: ["Big gap", "warn"] };
function nextButton(cls = "main") {
  if (auto()) return button(pending().length ? "Next job" : "Back to auto apply", nextJob, cls);
  const j = todo()[0];
  return j && s.session.status === "running" ? button("Next job", () => openJob(j), cls) : button("Back to the list", () => { Object.assign(s, { view: "list", undo: null }); draw(); }, cls);
}

function jobView() {
  if (s.blocked) return [card(s.blocked.title ? el("h2", { textContent: s.blocked.title }) : null, el("p", { textContent: s.blocked.reason }), row(nextButton()))];
  const i = s.item;
  if (!i && !s.checking && auto()) return nowView();
  if (!i) return [card(el("p", { className: "muted", textContent: "Checking this job…" }))];
  const at = auto() ? placeInRound(i) : "";
  const head = card(at ? el("p", { className: "muted small", textContent: at }) : null, el("h2", { textContent: i.title }), el("p", { className: "muted", textContent: [i.company, i.location].filter(Boolean).join(", ") }),
    s.tab && itemOfTab(s.tab) === i.id || !i.url ? null : el("p", { className: "small" }, link("Open the job post", i.url)),
    i.state === "applied" ? null : el("p", {}, el("strong", { className: GROUP[i.group][1], textContent: GROUP[i.group][0] }), i.why.length ? `. ${i.why.join(". ")}` : ""),
    i.state !== "applied" && i.notes.length ? el("p", { className: "warn small", textContent: i.notes.join(". ") }) : null);
  if (i.state === "applied") return [head, ...appliedView(i)];
  const f = s.forms.get(i.id);
  const here = s.tab && itemOfTab(s.tab) === i.id;
  // The form is in another tab: its buttons would act on a page the user can't see.
  if (f && s.tab?.id !== f.tabId) return [head, card(el("h2", { textContent: "This job's form is in another tab" }), el("p", { className: "muted", textContent: "The page you're looking at belongs to something else." }),
    row(button("Go to the form", () => act(() => goToForm(f)), "main"), auto() ? button("Skip this job", () => skipJob(i)) : null)), byHand()];
  if (f) return [head, ...formView(i, f)];
  if (auto() && i.state === "ready") return [head, onTheWay(i, here), byHand()];
  if (i.state === "open" || i.state === "skipped") return [head, openView(i), byHand()];
  return [head, haltNote(), stepsView(i), i.state === "ready" ? readyView(i) : null, byHand()];
}

/* Before a form is open: what is happening, and the one thing the user may have to do. */
function onTheWay(i, here) {
  const p = s.path?.id === i.id ? s.path : { stage: "opening" };
  const skip = button("Skip this job", () => skipJob(i));
  const find = button("Find it on the company's site", () => act(async () => {
    const { url } = await ar(`/items/${i.id}/company-page`);
    if (!url) return "Not on the company pages we know. Use the Apply button on the job post.";
    await ar(`/items/${i.id}`, "PATCH", { apply_url: url });
    rememberTab((await chrome.tabs.create({ url: formUrl(url) })).id, i.id);
  }), "main");
  const box = (title, text, ...buttons) => card(el("h2", { textContent: title }), el("p", { className: "muted", textContent: text }), row(...buttons, skip),
    el("p", { className: "small" }, link("Read the resume for this job", `${site()}/jobs/${i.job_id}/tailor`)));
  if (here && isLinkedIn(s.tab.url)) return box("Apply from LinkedIn", "We don't fill LinkedIn pages, because LinkedIn can close accounts for it. Press Apply there: if it opens the company's site, we fill that form.", find);
  if (!here) return box("Ready to apply", "Resume and cover letter are done.", button("Open the form", () => act(() => goToJob(i)), "main"));
  if (p.stuck) return box("The form isn't filled yet", "Open the application form on this page, then try again.", button("Fill this form", () => act(() => fillAll(i)), "main"));
  if (p.stage === "press") return box("Press Apply on the page", "The form is filled as soon as it opens.");
  if (p.stage === "login") return box("This site wants you to log in", "Log in or make an account there. We go on when the form opens.");
  if (p.stage === "closed") return box("This job looks closed", "The page says it no longer takes applications.");
  if (p.stage === "other") return box("Is this the right job?", `This page doesn't look like ${i.title} at ${i.company}, so we haven't filled it.`, button("Yes, fill it", () => act(() => fillAll(i, true)), "main"));
  return box("Opening the form…", "We fill it as soon as it's there.");
}

async function goToForm(f) {
  const t = await chrome.tabs.get(f.tabId).catch(() => null);
  if (t) { await chrome.tabs.update(f.tabId, { active: true }); return; }
  s.forms.delete(f.itemId); // that tab was closed
  await goToJob(s.item);
}

/* "Job 2 of 5": the jobs of this session, sent ones included. */
const roundItems = () => s.queue.items.filter((i) => i.state === "applied" || fits(i) || i.id === s.item?.id);
function placeInRound(i) {
  const all = [...roundItems()].sort((a, b) => (b.state === "applied") - (a.state === "applied"));
  if (!all.some((x) => x.id === i.id)) return "";
  const sent = all.filter((x) => x.state === "applied" && x.id !== i.id).length;
  return `Job ${sent + 1} of ${all.length}`;
}

/* No job open: getting them ready, or this round is over. */
function nowView() {
  const items = roundItems();
  const left = pending();
  const sent = items.filter((i) => i.state === "applied");
  const failed = items.filter((i) => i.state === "failed");
  const paused = s.session.status === "paused";
  const cost = s.info?.free ? "" : ` Up to ${sparks((s.info?.per_job || 6) * ROUND)}.`;
  const finish = button("Finish for today", () => change({ status: "done" }), "text");
  const out = [haltNote()];
  if (s.starting) return [card(el("p", { className: "muted", textContent: "One moment…" }))]; // a new page: the round is being read
  if (s.handed) return [card(el("h2", { textContent: "Auto apply goes on in the job's tab" }), row(button("Go there", () => act(async () => { await chrome.tabs.update(s.handed, { active: true }).catch(() => { s.handed = null; }); }), "main"),
    button("Go on here", () => { nextJob(); })))];
  if (paused) out.push(card(el("h2", { textContent: "Paused" }), row(button("Continue", () => change({ status: "running" }), "main"), finish)));
  else if (s.live && (s.round.busy || left.length)) out.push(card(el("h2", { textContent: "Getting your best jobs ready" }),
    el("p", { className: "muted", textContent: "The first form opens by itself as soon as its resume is done." }), row(button("Pause", () => change({ status: "paused" })), finish)));
  else if (left.length) out.push(card(el("h2", { textContent: `${left.length === 1 ? "1 job is" : `${left.length} jobs are`} waiting for you` }), row(button("Continue", () => { nextJob(); queue.run(); }, "main"), finish)));
  else {
    const more = !!pickRound(s.list.all, s.setup.roles.map((r) => r.name), (x) => isSeen(x) || s.passed.has(jobKey(x.url))).length;
    out.push(card(el("h2", { textContent: sent.length ? `Done. You applied to ${sent.length === 1 ? "1 job" : `${sent.length} jobs`}.` : s.list.loading ? "Loading your jobs…" : more ? "Ready when you are" : "No more jobs we can do by ourselves" }),
      el("p", { className: "muted", textContent: more ? `We get the next ${ROUND} ready.${cost}` : "The rest are under All jobs: open one there to apply." }),
      row(more ? button(sent.length ? `Next ${ROUND} jobs` : "Start", () => { startRound(); }, "main") : button("See all jobs", () => { s.view = "list"; draw(); }, "main"), finish)));
  }
  const weak = s.queue.items.filter((i) => i.state === "ready" && !fits(i)); // the user can still open these
  const show = [...left, ...failed, ...weak, ...sent];
  if (show.length) out.push(el("ul", { className: "list" }, show.map(queueRow)));
  if (sent.length) out.push(el("p", { className: "muted small", textContent: "Open a sent job to write to its hiring team." }));
  if (s.round.dropped.length) out.push(el("details", {}, el("summary", { textContent: `Left out, not a good fit (${s.round.dropped.length})` }),
    el("ul", { className: "list" }, s.round.dropped.map((d) => el("li", {}, el("div", { className: "line" }, el("span", { textContent: `${d.title}, ${d.company}` }), el("span", { className: "muted small", textContent: `${d.score}%` })))))));
  return out;
}

const byHand = () => row(button("I applied to this myself", async () => { if (await confirm("Mark as applied?", "It goes to your tracker as applied today.", "Yes, I applied")) act(() => markApplied("user")); }, "text"));

function openView(i) {
  const w = waits.get(i.id);
  const cost = s.info?.free ? "" : `Uses up to ${sparks(i.price)}${i.reuses_resume ? ", because an earlier resume fits and only needs small changes" : ""}.`;
  const skip = button("Skip", () => act(async () => { stopWait(i.id); await ar(`/items/${i.id}`, "PATCH", { status: "skipped" }); Object.assign(s, { item: null, view: "list" }); }));
  if (w) return card(el("p", { textContent: `Preparing starts in ${w.left} seconds. ${cost}` }), row(button("Don't prepare", () => { stopWait(i.id); draw(); }), skip));
  const gap = i.group === "gap";
  return card(el("p", { className: "muted small", textContent: `${gap ? "Your resume will only say what is true, so this gap stays visible. " : ""}${cost}` }), row(
    button(gap ? "Prepare anyway" : "Prepare this job", () => act(() => prepare(i, s.text, s.setup.mode === "auto", true)), gap ? "" : "main"), skip));
}

function stepsView(i) {
  const steps = ["score", "resume", ...(s.setup.cover_letter ? ["cover_letter"] : [])];
  const next = i.left[0];
  const list = el("ul", { className: "list" }, steps.map((k) => {
    const done = !i.left.includes(k);
    const now = k === next && i.state === "preparing";
    return el("li", {}, el("div", { className: "line" }, el("span", { textContent: STEP_NAMES[k] }), el("span", { className: done ? "good" : "muted", textContent: done ? (k === "score" && i.score != null ? `${i.score}%` : "Done") : now ? "Working…" : k === next && i.state === "failed" ? "Didn't work" : "Waiting" })));
  }));
  const box = el("section", { className: "stack" }, list);
  if (i.state === "failed") box.append(el("p", { textContent: `${i.error} Nothing was charged for this step.` }), row(button("Try again", () => act(async () => { s.item = (await ar(`/items/${i.id}`, "PATCH", { auto: i.auto })).item; if (i.auto) queue.run(); else await oneStep(i); }), "main")));
  else if (i.state === "waiting" && !i.auto) box.append(row(button(`Next: ${STEP_NAMES[next]}`, () => act(() => oneStep(i)), "main"), button("Do the rest for me", () => act(async () => { s.item = (await ar(`/items/${i.id}`, "PATCH", { auto: true })).item; queue.run(); }))));
  else if (i.state !== "ready" && todo().length) box.append(el("p", { className: "muted small", textContent: "This goes on while you look at the next job." }), row(nextButton("")));
  return box;
}
async function oneStep(i) {
  s.item = { ...s.item, state: "preparing" };
  draw();
  const halted = await step(i.id);
  s.item = (await ar(`/items/${i.id}`)).item;
  await refreshQueue();
  if (halted) throw new CallError(halted.message, halted.code === "sparks" ? 402 : 400, halted.code);
}

function readyView(i) {
  const t = s.tab;
  const here = t && itemOfTab(t) === i.id;
  const li = here && isLinkedIn(t.url);
  const find = (cls) => button("Find it on the company's site", () => act(async () => {
    const { url } = await ar(`/items/${i.id}/company-page`);
    if (!url) return "Not on the company pages we know. Use the Apply button on the job post.";
    await ar(`/items/${i.id}`, "PATCH", { apply_url: url });
    const tab = await chrome.tabs.create({ url });
    rememberTab(tab.id, i.id);
  }), cls);
  return card(el("h2", { textContent: "Ready. Now apply." }),
    el("p", {}, link("Read the resume first", `${site()}/jobs/${i.job_id}/tailor`), s.setup.cover_letter ? " and the cover letter there too." : "."),
    el("p", { className: "muted small", textContent: li ? "We don't read or fill LinkedIn pages, because LinkedIn can close accounts for it. Press Apply there: when it opens the company's site, we can fill that form." : "Press Apply on the job page. When the form is open, press Fill this form." }),
    row(here && !li && canRead(t.url) ? button("Fill this form", () => act(() => fill(i)), "main")
      : li ? find("main")
        : button("Open the job post", () => act(async () => { const tab = await chrome.tabs.create({ url: i.apply_url || i.url }); rememberTab(tab.id, i.id); }), "main"),
    // the form can be in a tab we didn't open (typed address, another window)
    !here && t && canRead(t.url) ? button("Fill the form on this page", () => act(() => fill(i))) : null,
    li ? null : find("text")));
}

async function fill(i, sure = false) {
  await lookAtTab();
  const tab = s.tab;
  if (!tab || !canRead(tab.url)) throw cant("Open the application form in this tab first.");
  const page = (await inTab(tab.id, pageState, [], 0))?.[0]?.result;
  if (!sure && page && !sameJob(i, page, tab.url) && !(await confirm("Is this the right job?", `This page doesn't look like ${i.title} at ${i.company}. Fill it with that job's resume anyway?`, "Yes, fill it"))) return "Not filled";
  const old = s.forms.get(i.id);
  const f = old?.tabId === tab.id ? old : await startForm(i, tab, s.setup.cover_letter);
  await fillPage(f);
  s.forms.set(i.id, f);
  saveForms();
  rememberTab(tab.id, i.id);
  s.empty = null;
  if (jobKey(tab.url) !== jobKey(i.url)) ar(`/items/${i.id}`, "PATCH", { apply_url: tab.url.slice(0, 2000) }).catch(() => {});
  return "Filled. Read every answer before you submit.";
}

const SOURCE = { profile: "Your profile", saved: "Saved answer", ai: "AI wrote it", you: "You" };
function formView(i, f) {
  const ai = forAI(f);
  const mine = f.questions.filter((q) => !ai.includes(q));
  const rows = [...f.filled.map((q) => [q, "profile"]), ...Object.entries(f.answers).map(([q, a]) => [q, a.source])];
  const out = [];
  if (s.ask === f.appId) out.push(card(el("h2", { textContent: "Did your application go through?" }), row(button("Yes, it's sent", () => act(() => markApplied("user")), "main"), button("Not yet", () => { s.ask = null; draw(); }))));
  // first what is left for the user, then what we did
  if (s.empty) out.push(s.empty.length ? el("section", { className: "stack" }, el("p", { className: "warn", textContent: s.empty.length === 1 ? "1 required field is still empty:" : `${s.empty.length} required fields are still empty:` }), el("ul", { className: "list" }, s.empty.slice(0, 20).map((x) => el("li", { className: "press" }, el("button", { className: "pick", textContent: x.label, onclick: () => showField(f, x.key) })))))
    : el("p", { className: "good", textContent: "Every required field on this page has an answer. Read them once, then press Submit on the page." }));
  out.push(el("section", { className: "stack" }, el("h3", { textContent: "In the form" }),
    el("ul", { className: "list" }, el("li", {}, el("div", { className: "line" }, el("span", { textContent: `Resume: ${f.resume}` }), el("span", { className: f.attached ? "good" : "warn", textContent: f.attached ? "Attached" : "Not attached" }))),
      f.payload.coverLetter ? el("li", {}, el("div", { className: "line" }, el("span", { textContent: "Cover letter" }), el("span", { className: "muted", textContent: f.coverAttached ? "Added" : "No place for it" }))) : null,
      rows.map(([q, src]) => el("li", {}, el("div", { className: "line" }, el("span", { textContent: q }), el("span", { className: "muted small", textContent: SOURCE[src] })))))));
  if (f.attached && !rows.length) out.push(el("p", { className: "warn", textContent: "Only your resume went in. The other fields on this page need you." }));
  if (f.missingProfile.length) out.push(el("p", { className: "small" }, "Some details are missing from your apply profile. ", link("Fill them in once", `${site()}/settings`), " and every form gets them."));
  if (ai.length) out.push(card(el("h2", { textContent: ai.length === 1 ? "1 question AI can answer" : `${ai.length} questions AI can answer` }), el("ul", { className: "plain" }, ai.map((q) => el("li", { textContent: q.question }))),
    row(button("Write answers with AI", async () => {
      const n = Math.min(8, ai.length);
      const cost = s.info?.free ? "" : `Uses up to ${sparks(n * (s.info?.rates?.form_answer ?? 1))}, only for answers it writes. `;
      if (await confirm(n === 1 ? "Write this answer with AI?" : `Write ${n} answers with AI?`, `${cost}They come from your resume. Read them before you submit.`, "Write answers")) act(async () => { const d = await answerWithAI(f); return d ? "Written. Read them in the form." : "These need facts only you know."; });
    }))));
  if (mine.length || f.personal) out.push(el("section", { className: "stack" }, el("h3", { textContent: "For you to answer" }), el("ul", { className: "list" }, mine.map((q) => el("li", { className: "press" }, el("button", { className: "pick", textContent: q.question, onclick: () => showField(f, q.key) }))),
    f.personal ? el("li", { className: "muted small", textContent: "Personal questions, like gender or date of birth. We never fill or save these." }) : null)));
  out.push(card(row(button("Check before I submit", () => act(async () => { s.empty = await stillEmpty(f); }), "main"), button("Fill again", () => act(() => (auto() ? fillAll(i) : fill(i)))), auto() ? button("Skip this job", () => skipJob(i)) : null),
    el("p", { className: "muted small", textContent: "You press Next and Submit on the page. We notice when it's sent." }),
    row(button("It's sent", () => act(() => markApplied("user")), "text"), button("Close the form", () => { s.forms.delete(i.id); draw(); }, "text"))));
  return out;
}

function appliedView(i) {
  const p = i.proof;
  const when = p?.at || i.applied_at;
  if (s.next) {
    const more = pending().length;
    return [card(el("h2", { className: "good", textContent: "Applied" }), el("p", { textContent: more ? `The next job opens in ${s.next.left === 1 ? "1 second" : `${s.next.left} seconds`}.` : "That was the last one of this round." }),
      row(button(more ? "Next job now" : "Go on", nextJob, "main"), button("Stay here", () => { stay(); s.live = false; draw(); }), s.undo?.itemId === i.id ? button("Undo", () => act(undoApplied), "text") : null))];
  }
  if (!s.teams.has(i.id)) s.teams.set(i.id, {});
  return [
    card(el("p", {}, el("strong", { className: "good", textContent: "Applied" }), when ? ` on ${new Date(when).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. ` : ". ", p ? (p.confirmed_by === "page" ? "The page confirmed it." : "You told us it was sent.") : ""),
      p?.resume ? el("p", { className: "small", textContent: `Resume sent: ${p.resume}` }) : null,
      p?.answers.length ? el("details", {}, el("summary", { textContent: `What went into the form (${p.answers.length})` }), el("ul", { className: "list" }, p.answers.map((a) => el("li", {}, el("div", { className: "line" }, el("span", { textContent: a.question }), el("span", { className: "muted small", textContent: SOURCE[a.source] })), a.answer ? el("span", { className: "small", textContent: a.answer }) : null)))) : null,
      row(nextButton(), s.undo?.itemId === i.id ? button("Undo", () => act(undoApplied), "text") : null)),
    i.job_id ? teamView(i, s.teams.get(i.id), { act, confirm, redraw: draw, rates }) : null,
  ];
}

// ------------------------------------------------------------------ start
async function load() {
  const mine = s;
  s.error = "";
  try {
    const [info, saved] = await Promise.all([ar("/session"), s.session ? null : ar("/setup")]);
    if (s !== mine) return;
    if (!info.session) {
      stop();
      s = Object.assign(fresh(), { info, setup: info.setup, suggested: saved?.suggested || (await ar("/setup")).suggested });
      return draw();
    }
    const again = s.session?.id === info.session.id;
    const setupChanged = again && JSON.stringify(s.setup) !== JSON.stringify(info.setup); // edited on the website meanwhile
    if (!again) s = fresh();
    Object.assign(s, { session: info.session, info, setup: info.setup, seen: await seenJobs() });
    if (!again) { for (const [t, id] of await knownTabs()) s.tabItems.set(t, id); if (auto()) s.view = "job"; }
    // the role this session stands on was removed from the setup: go on with the first one
    if (!info.setup.roles.some((r) => r.name === s.session.role)) s.session = (await ar(`/sessions/${s.session.id}`, "PATCH", { role: info.setup.roles[0].name })).session;
    await lookAtTab();
    if (!again && own() !== null && (await runHere())) {
      s.starting = true;
      draw();
      // the round first: the list (all jobs, put in order) takes longer and only the next jobs need it
      try { await resume(); } finally { s.starting = false; }
    }
    draw();
    if (!again || setupChanged) await loadJobs();
    if (s.live) topUp();
    if (!s.handed) queue.run();
  } catch (e) {
    if (s !== mine && !s.session) return;
    if (e.status === 401 || e.code === "verify" || e.code === "account") return;
    if (!("status" in e)) return reportCrash(e, "ready");
    if (s.session) return problem(e);
    s.error = e.message;
    draw();
  }
}

let loading = null; // the last load(), so go() can wait for it

/* "Start auto apply" on the website: the start screen was already answered there, so go on to the first job. */
async function go() {
  await loading;
  let first = null;
  await act(async () => {
    if (!s.info || s.error) return; // didn't load: the start screen says so, with "Try again"
    if (!s.session) {
      if (!canStart()) return; // the start screen asks for roles and skills
      await ar("/sessions", "POST", {});
      await load();
    } else if (s.session.status === "paused") s.session = (await ar(`/sessions/${s.session.id}`, "PATCH", { status: "running" })).session;
    if (!s.session || auto()) return;
    await refreshQueue();
    if (working().length) { s.view = "queue"; return; } // finish what is already prepared before spending on another
    first = s.list.all.find((j) => isGood(j) && !isSeen(j) && j.url) || null; // the best of all roles, as on the website
    const names = s.setup.roles.map((r) => r.name);
    const its = first?.roles.filter((r) => names.includes(r)) || [];
    if (its.length && !its.includes(s.session.role)) {
      s.session = (await ar(`/sessions/${s.session.id}`, "PATCH", { role: its[0] })).session;
      pickRole();
    }
    s.view = "list";
  });
  if (s.session && auto()) { await refreshQueue().catch(problem); return startRound(); }
  if (first) await openJob(first);
}

window.ApplyReady = {
  /* start() of the panel on a new page: does the round go on here? */
  runsHere: async () => !!(await runHere()),
  /* What this tab's last page said while leaving. True = that form is ours. */
  async takeSent(sentForm) {
    const appId = sentForm.left?.appId ?? Number(Object.keys(sentForm.answers || {})[0]);
    if (!((await readKept(FORMS_KEY())) || []).some((f) => f.appId === appId)) return false;
    pendingSent = { appId, left: !!sentForm.left, answers: (sentForm.answers?.[appId]?.answers || []).filter((a) => a?.question && a?.answer) };
    return true;
  },
  mount() {
    mountView(root);
    draw();
    loading = load();
  },
  go,
  /* Log out or another account: nothing of the last person's work may stay. */
  reset() {
    stop();
    s = fresh();
    if (root.isConnected && state.me) setTimeout(load, 0);
  },
  owns: (appId) => !!formOf(appId),
};

chrome.tabs.onActivated.addListener((a) => { if (own() !== null ? a.tabId === own() : state.windowId == null || a.windowId === state.windowId) onTab(); });
chrome.tabs.onUpdated.addListener((tabId, ch, tab) => {
  const f = s.leaving;
  if (ch.status === "complete" && f?.tabId === tabId) setTimeout(() => { if (s.leaving === f) afterLeaving(f); }, 800);
  if (own() !== null ? tabId !== own() : !tab.active || (state.windowId != null && tab.windowId !== state.windowId)) return;
  if (ch.url || ch.status === "complete") onTab();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && !busy && !s.checking && root.isConnected) load(); });
