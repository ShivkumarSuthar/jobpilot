/* One side panel for the whole window (user, 2026-12-19): once opened with the toolbar icon it stays open on every
   tab of that window (new tabs, redirects, the company's Apply form) until the user closes it, and it is the same
   panel page throughout, so nothing on it is lost. Before, it was enabled per tab only, and Chrome closed it the
   moment a new tab opened. Whether a page change re-reads the panel is decided in panel.js (onPageChange). */
function panelEverywhere() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.sidePanel.setOptions({ path: "panel.html", enabled: true }).catch(() => {});
}

panelEverywhere();
chrome.runtime.onInstalled.addListener(panelEverywhere);
chrome.runtime.onStartup.addListener(panelEverywhere);

/* Just added or updated: the ApplyAlter tabs that are already open get bridge.js too, so nobody has to reload them. */
chrome.runtime.onInstalled.addListener(async () => {
  const { matches, js } = chrome.runtime.getManifest().content_scripts[0];
  for (const tab of await chrome.tabs.query({ url: matches })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js }).catch(() => {}); // an error page: nothing to do there
  }
});

/* "Start auto apply" on the website (bridge.js): open the panel and leave it a note; panel.js reads the note
   (autoApplyAsked), also when Chrome didn't let us open it and the user clicks the icon. */
chrome.runtime.onMessage.addListener((msg, sender, answer) => {
  if (msg?.type !== "applyalter-auto-apply" || sender.id !== chrome.runtime.id || !sender.tab) return;
  const windowId = sender.tab.windowId;
  const opened = chrome.sidePanel.open({ windowId }).then(() => true, () => false); // first: the click counts only for a moment
  chrome.storage.session.set({ applyalterStartAuto: { windowId, site: new URL(sender.tab.url).origin, at: Date.now() } })
    .then(() => opened)
    .then((ok) => answer({ ok }), () => answer({ ok: false }));
  return true;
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
