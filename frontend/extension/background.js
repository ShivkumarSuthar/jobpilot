/* Keep ApplyAlter side panel disabled globally by default so it ONLY opens on the exact tab where
   the user clicked the ApplyAlter toolbar icon, and automatically hides when opening or switching tabs. */
const STORAGE_KEY = "enabledPanelTabs";
const enabledTabs = new Set();

function applyGlobalOff() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  chrome.sidePanel.setOptions({ enabled: false }).catch(() => {});
}

async function syncTabsFromSession() {
  try {
    const res = await chrome.storage.session?.get(STORAGE_KEY);
    if (Array.isArray(res?.[STORAGE_KEY])) {
      for (const id of res[STORAGE_KEY]) enabledTabs.add(id);
    }
  } catch {
    /* ignore */
  }
}

function saveEnabledTabs() {
  chrome.storage.session?.set({ [STORAGE_KEY]: [...enabledTabs] }).catch(() => {});
}

async function disableUnopenedTabs(resetSession = false) {
  if (resetSession) {
    enabledTabs.clear();
    chrome.storage.session?.remove(STORAGE_KEY).catch(() => {});
  } else {
    await syncTabsFromSession();
  }
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id && !enabledTabs.has(tab.id)) {
        chrome.sidePanel.setOptions({ tabId: tab.id, enabled: false }).catch(() => {});
      }
    }
  } catch {
    /* ignore */
  }
}

applyGlobalOff();

chrome.runtime.onInstalled.addListener(() => {
  applyGlobalOff();
  disableUnopenedTabs(true);
});

chrome.runtime.onStartup.addListener(() => {
  applyGlobalOff();
  disableUnopenedTabs(false);
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab?.id && !enabledTabs.has(tab.id)) {
    chrome.sidePanel.setOptions({ tabId: tab.id, enabled: false }).catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  if (!tabId) return;
  syncTabsFromSession().then(() => {
    if (!enabledTabs.has(tabId)) {
      chrome.sidePanel.setOptions({ tabId, enabled: false }).catch(() => {});
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (enabledTabs.delete(tabId)) saveEnabledTabs();
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  enabledTabs.add(tab.id);
  chrome.sidePanel.setOptions({ tabId: tab.id, path: "panel.html", enabled: true }).catch(() => {});
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  saveEnabledTabs();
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
