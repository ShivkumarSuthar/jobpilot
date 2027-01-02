// Click on the icon = on / off. What is saved goes to catch.cjs on this computer (127.0.0.1) and nowhere else.
const SAVE = "http://127.0.0.1:8790/save";
const show = async () => {
  const { on } = await chrome.storage.local.get("on");
  await chrome.action.setBadgeText({ text: on ? "REC" : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#b3261e" });
  await chrome.action.setTitle({ title: on ? "Record pages: ON. Click to stop" : "Record pages: off. Click to start" });
};
chrome.runtime.onInstalled.addListener(async () => { await chrome.storage.local.set({ on: true }); show();
  // pages that are open already too: nobody should have to refresh them
  for (const t of await chrome.tabs.query({ url: ["https://*.linkedin.com/*", "https://*.naukri.com/*", "https://*.indeed.com/*", "https://mail.google.com/*"] })) chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ["page.js"] }).catch(() => {});
  fetch("http://127.0.0.1:8790/hello", { method: "POST", body: "{}" }).catch(() => {});
}); // loading or reloading it = on: the icon is hard to find behind Chrome's puzzle
chrome.runtime.onStartup.addListener(show); // stays on after a restart of Chrome (a whole Naukri run was lost, 2027-01-02); its switch on chrome://extensions ends it
chrome.action.onClicked.addListener(async () => { const { on } = await chrome.storage.local.get("on"); await chrome.storage.local.set({ on: !on }); show(); });
chrome.runtime.onMessage.addListener((m, from, answer) => {
  (async () => {
    let shot = "";
    if (from.tab?.active && !from.frameId && !/mail\.google/.test(m.url)) shot = await chrome.tabs.captureVisibleTab(from.tab.windowId, { format: "jpeg", quality: 60 }).catch(() => "");
    const ok = await fetch(SAVE, { method: "POST", body: JSON.stringify({ ...m, frame: from.frameId, shot }) }).then((r) => r.ok, () => false);
    chrome.action.setBadgeText({ text: ok ? "REC" : "!" }); // "!" = catch.cjs isn't running
    answer(ok);
  })();
  return true;
});
