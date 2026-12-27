/* Runs on the ApplyAlter website only: lets its "Start auto apply" question open the panel (website side:
   src/lib/extensionBridge.ts). It reads nothing from the page and passes on one thing: "open Auto apply". */
window.addEventListener("message", async (e) => {
  const msg = e.data;
  if (!chrome.runtime?.id) return; // left over from before an update: background.js put a new copy on this page
  if (e.source !== window || e.origin !== location.origin || msg?.to !== "applyalter-extension") return;
  const answer = (ok) => window.postMessage({ from: "applyalter-extension", id: msg.id, ok }, location.origin);
  if (msg.type === "hello") return answer(true);
  // Only right after a real click: a script on the page can't start it alone, and Chrome wants a click to open a panel.
  if (msg.type !== "auto-apply" || !navigator.userActivation.isActive) return;
  try {
    answer(!!(await chrome.runtime.sendMessage({ type: "applyalter-auto-apply" }))?.ok);
  } catch {
    answer(false); // the extension was updated while this page was open
  }
});
