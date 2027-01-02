const DEFAULT_SITE = "http://localhost:3000"; // the build puts the real address here, as in panel.js
importScripts("share.js"); // AA: the list "Start" goes through, and the profile's update

/* ApplyAlter opens on the page itself, in a box (box.js) that holds panel.html (user, 2026-12-27; before, it was
   Chrome's side panel). A page takes its box with it when it goes, so for each tab we remember that it is open and put
   it back on the next page; a tab opened from there (Apply opening the company's form) gets it too. */
const OPEN = "applyalterOpenTabs"; // tabId -> {folded}
const SENT = "applyalterSentForms"; // tabId -> {left, answers}: what a form said just before its page went away
const PILL_OFF = "applyalterPillOff"; // sites where the user doesn't want the button
let line = Promise.resolve(); // one change at a time: two tabs loading together must not lose each other's
function change(key, fn) {
  line = line.then(async () => {
    const all = (await chrome.storage.session.get(key))[key] || {};
    fn(all);
    await chrome.storage.session.set({ [key]: all });
  }).catch(() => {});
  return line;
}
const openTabs = async () => { await line; return (await chrome.storage.session.get(OPEN))[OPEN] || {}; };

/* False = Chrome lets nobody into this page (its own pages, the Web Store). */
async function draw(tabId, cfg) {
  try {
    if (cfg.url) cfg.place = (await chrome.storage.local.get("applyalterBoxPlace")).applyalterBoxPlace; // where the user put it (box.js)
    await chrome.scripting.executeScript({ target: { tabId }, files: ["box.js"], injectImmediately: true });
    await chrome.scripting.executeScript({ target: { tabId }, func: (c) => window.__applyalterBox(c), args: [cfg], injectImmediately: true });
    return true;
  } catch {
    return false;
  }
}
const boxFor = (folded) => ({ url: chrome.runtime.getURL("panel.html"), folded: !!folded });
async function openIn(tabId) {
  await change(OPEN, (all) => { all[tabId] = { folded: false }; });
  return draw(tabId, boxFor(false));
}
AA.io.box = openIn;
const forget = (tabId) => change(OPEN, (all) => { delete all[tabId]; });
/* The box (or its tab) closed by the user ends "Update your profile" there (profile.js); it asks again the next day. */
const stopUpdate = (tabId) => change("applyalterProfileRun", (run) => { if (run.tabId === tabId) run.on = false; });

chrome.action.onClicked.addListener(async (tab) => {
  const said = await chrome.tabs.sendMessage(tab.id, { type: "applyalter-box-click" }, { frameId: 0 }).catch(() => "none");
  if (said === "closed") { stopUpdate(tab.id); return forget(tab.id); }
  if (said === "open" || (await openIn(tab.id))) return;
  await forget(tab.id);
  const { applyalterBaseUrl } = await chrome.storage.local.get("applyalterBaseUrl");
  chrome.tabs.create({ url: `${applyalterBaseUrl || DEFAULT_SITE}/dashboard` }); // no page to open on: the website instead
});

/* Job boards' and companies' job pages. Never by itself on LinkedIn: only when the user clicks our icon there. */
const JOB_PAGE = /(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|workable\.com|icims\.com|bamboohr\.com|jobvite\.com|applytojob\.com|careers-page\.com|recruitee\.com|darwinbox\.|zohorecruit\.|\/\/careers\.|\/\/jobs\.|\/careers?\/.+|\/jobs?\/.+|\/openings\/.+|[?&]gh_jid=)/i;
const wantsPill = (url) => /^https?:/.test(url) && JOB_PAGE.test(url) && !/^https?:\/\/([^/]*\.)?(linkedin\.com|applyalter\.in|localhost)[:/]/i.test(url);

/* Our own website: "Start" on its job list is passed on to us by site.js. */
function isOurs(url) {
  try {
    const u = new URL(url), own = new URL(DEFAULT_SITE);
    return u.protocol === own.protocol && (u.host === own.host || u.host.endsWith(`.${own.host}`));
  } catch {
    return false;
  }
}
const meetSite = (tabId) => chrome.scripting.executeScript({ target: { tabId }, files: ["site.js"] }).catch(() => {});
/* Added (or updated) while the website is open: it hears it at once, so "Start" goes on by itself after "Add to Chrome". */
chrome.runtime.onInstalled.addListener(async () => { for (const t of await chrome.tabs.query({})) if (isOurs(t.url)) meetSite(t.id); });
async function fromSite(msg, tab) {
  if (msg.do === "hello") return { ok: true };
  if (msg.do === "front") { // back to the list from the store's page
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    return { ok: true };
  }
  if (msg.do === "run" || msg.do === "show") { // the setup this tab started: how far it is, or its tab to the front
    const u = await AA.updateKept();
    if (!u || u.then?.back !== tab.id) return { ok: false };
    if (msg.do === "run") return { ok: true, run: { on: !!u.on, over: !!u.over, steps: u.steps.map((s) => ({ site: s.site, status: s.status || "" })) } };
    const t = u.on && u.tabId ? await chrome.tabs.update(u.tabId, { active: true }).catch(() => null) : null;
    if (t) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
    return { ok: !!t };
  }
  const site = new URL(tab.url).origin;
  const call = async (path, { method = "GET", body } = {}) => {
    const r = await fetch(site + path, { method, credentials: "include", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
    if (!r.ok) throw Object.assign(new Error("no answer"), { status: r.status });
    return r.json();
  };
  const me = await call("/api/auth/me");
  if (msg.do === "due") return { ok: true, what: await AA.updateDue(me, call) };
  if (msg.do === "setup") {
    const only = ["linkedin", "naukri", "indeed", "gmail"].includes(msg.what?.only) ? msg.what.only : "";
    const ok = await AA.startSetup(me, call, { only, profiles: msg.what?.profiles === true, here: tab });
    return { ok, none: !ok }; // none = nothing left to do, which isn't the same as "it broke"
  }
  const ids = (Array.isArray(msg.jobs) ? msg.jobs : []).filter((x) => Number.isInteger(x) && x > 0);
  if (!ids.length) return { ok: false };
  const list = await AA.newList(me.id, ids);
  const first = await AA.nextInList(list, call, 0);
  if (!first) return { ok: false, none: true };
  if (["update", "skip"].includes(msg.answer)) await AA.updateAnswered(me.id, msg.answer === "update");
  const what = { linkedin: !!msg.what?.linkedin, naukri: !!msg.what?.naukri };
  if (msg.answer === "update" && (what.linkedin || what.naukri)) {
    await AA.listKeep({ ...list, i: first.i });
    await AA.startUpdate(me, what, { here: tab, then: { list: true } });
  } else await AA.openInList(list, first, { here: tab });
  return { ok: true };
}

chrome.webNavigation.onDOMContentLoaded.addListener(async (d) => {
  if (d.frameId !== 0 || !/^https?:/.test(d.url)) return;
  if (isOurs(d.url)) meetSite(d.tabId);
  const mine = (await openTabs())[d.tabId];
  if (mine) return draw(d.tabId, boxFor(mine.folded));
  // "See who answered" in our email or bell: the list is in our box (followup.js)
  if (/^https?:\/\/([^/]*\.)?(applyalter\.in|localhost:3000)\/tracker\?(.*&)?followup=1/.test(d.url)) return void openIn(d.tabId);
  if (!wantsPill(d.url)) return;
  const off = (await chrome.storage.local.get(PILL_OFF))[PILL_OFF] || [];
  if (!off.includes(new URL(d.url).hostname)) draw(d.tabId, { pill: true });
});
chrome.tabs.onCreated.addListener(async (t) => {
  if (!t.openerTabId || /^(chrome|edge|about:newtab)/.test(t.pendingUrl || t.url || "")) return; // Ctrl+T also names an opener
  if (!(await openTabs())[t.openerTabId]) return;
  const run = await AA.updateKept();
  if (run?.on && run.tabId === t.openerTabId) return; // Google's small "Proceed" window: our box in it would only hide the button
  await change(OPEN, (all) => { all[t.id] = { folded: false }; });
  draw(t.id, boxFor(false)); // its page may have loaded before we got here
});
chrome.tabs.onRemoved.addListener((id) => { forget(id); stopUpdate(id); change(SENT, (all) => { delete all[id]; }); });

chrome.runtime.onMessage.addListener((msg, sender, answer) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return;
  if (msg?.type === "applyalter-site") {
    if (sender.frameId !== 0 || !isOurs(sender.url)) return;
    fromSite(msg, sender.tab).then(answer, () => answer({ ok: false }));
    return true; // the answer comes later
  }
  const tabId = sender.tab.id;
  if (msg?.type === "applyalter-box") {
    if (msg.do === "open") openIn(msg.tabId || tabId);
    else if (msg.do === "close") { forget(tabId); stopUpdate(tabId); }
    else if (msg.do === "fold") change(OPEN, (all) => { if (all[tabId]) all[tabId].folded = !!msg.yes; });
    else if (msg.do === "pill-off") {
      const site = new URL(sender.tab.url).hostname;
      chrome.storage.local.get(PILL_OFF).then((r) => chrome.storage.local.set({ [PILL_OFF]: [...new Set([...(r[PILL_OFF] || []), site])].slice(-200) }));
    }
  } else if (msg?.type === "applyalter-submit" && msg.state === "left" || msg?.type === "applyalter-answers") {
    // The page is going away and the panel on it too: kept for the panel on the next page (panel.js, takeSentForm).
    change(SENT, (all) => {
      const mine = (all[tabId] ??= {});
      if (msg.state === "left") mine.left = { jobId: msg.jobId, appId: msg.appId, at: Date.now() };
      if (msg.answers?.length || msg.changes?.length) (mine.answers ??= {})[msg.appId] = { jobId: msg.jobId, answers: msg.answers || [], changes: (msg.changes || []).slice(0, 15) };
    });
  }
});

/* Development only: the local build ships dev-stamp.txt. An unpacked extension reads its files straight from the
   folder, so when a new build lands there the stamp changes, and the extension reloads itself and the open tab.
   The store build has no stamp file: the first check fails and nothing more runs. */
(async () => {
  const read = () => fetch(chrome.runtime.getURL("dev-stamp.txt"), { cache: "no-store" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  const first = await read();
  if (!first) return;
  const { devReloadTab } = await chrome.storage.local.get("devReloadTab");
  if (devReloadTab) { // the tab that was open when the last build landed: reload it so its page script is fresh
    chrome.storage.local.remove("devReloadTab");
    chrome.tabs.reload(devReloadTab).catch(() => {});
  }
  setInterval(async () => {
    const now = await read();
    if (!now || now === first) return;
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    if (tab?.id != null && /^https?:/.test(tab.url || "")) await chrome.storage.local.set({ devReloadTab: tab.id });
    chrome.runtime.reload();
  }, 1500);
})();
