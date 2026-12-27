const DEFAULT_SITE = "http://localhost:3000"; // the build puts the real address here, as in panel.js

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
const forget = (tabId) => change(OPEN, (all) => { delete all[tabId]; });

chrome.action.onClicked.addListener(async (tab) => {
  const said = await chrome.tabs.sendMessage(tab.id, { type: "applyalter-box-click" }, { frameId: 0 }).catch(() => "none");
  if (said === "closed") return forget(tab.id);
  if (said === "open" || (await openIn(tab.id))) return;
  await forget(tab.id);
  const { applyalterBaseUrl } = await chrome.storage.local.get("applyalterBaseUrl");
  chrome.tabs.create({ url: `${applyalterBaseUrl || DEFAULT_SITE}/dashboard` }); // no page to open on: the website instead
});

/* Job boards' and companies' job pages. Never by itself on LinkedIn: only when the user clicks our icon there. */
const JOB_PAGE = /(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|workable\.com|icims\.com|bamboohr\.com|jobvite\.com|applytojob\.com|careers-page\.com|recruitee\.com|darwinbox\.|zohorecruit\.|\/\/careers\.|\/\/jobs\.|\/careers?\/.+|\/jobs?\/.+|\/openings\/.+|[?&]gh_jid=)/i;
const wantsPill = (url) => /^https?:/.test(url) && JOB_PAGE.test(url) && !/^https?:\/\/([^/]*\.)?(linkedin\.com|applyalter\.in|localhost)[:/]/i.test(url);

chrome.webNavigation.onDOMContentLoaded.addListener(async (d) => {
  if (d.frameId !== 0 || !/^https?:/.test(d.url)) return;
  const mine = (await openTabs())[d.tabId];
  if (mine) return draw(d.tabId, boxFor(mine.folded));
  if (!wantsPill(d.url)) return;
  const off = (await chrome.storage.local.get(PILL_OFF))[PILL_OFF] || [];
  if (!off.includes(new URL(d.url).hostname)) draw(d.tabId, { pill: true });
});
chrome.tabs.onCreated.addListener(async (t) => {
  if (!t.openerTabId || /^(chrome|edge|about:newtab)/.test(t.pendingUrl || t.url || "")) return; // Ctrl+T also names an opener
  if (!(await openTabs())[t.openerTabId]) return;
  await change(OPEN, (all) => { all[t.id] = { folded: false }; });
  draw(t.id, boxFor(false)); // its page may have loaded before we got here
});
chrome.tabs.onRemoved.addListener((id) => { forget(id); change(SENT, (all) => { delete all[id]; }); });

chrome.runtime.onMessage.addListener((msg, sender, answer) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return;
  const tabId = sender.tab.id;
  if (msg?.type === "applyalter-box") {
    if (msg.do === "open") openIn(tabId);
    else if (msg.do === "open-tab" && Number.isInteger(msg.tabId)) openIn(msg.tabId); // the next job's tab (ready.js)
    else if (msg.do === "close") forget(tabId);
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
  } else if (msg?.type === "applyalter-auto-apply") {
    /* "Start auto apply" on the website (bridge.js): open here and leave a note; panel.js reads it (autoApplyAsked). */
    chrome.storage.session.set({ applyalterStartAuto: { tabId, site: new URL(sender.tab.url).origin, at: Date.now() } })
      .then(() => openIn(tabId)).then((ok) => answer({ ok }), () => answer({ ok: false }));
    return true;
  }
});

/* Just added or updated: the ApplyAlter tabs that are already open get bridge.js too, so nobody has to reload them. */
chrome.runtime.onInstalled.addListener(async () => {
  const { matches, js } = chrome.runtime.getManifest().content_scripts[0];
  for (const tab of await chrome.tabs.query({ url: matches })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js }).catch(() => {}); // an error page: nothing to do there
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
