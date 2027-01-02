/* On ApplyAlter's own website only (background.js puts it there): tells the page that the extension is here, and passes on what
   "Start" on its job list asks for. The page talks to us with window messages, so it needs no extension number. It hands over
   nothing but the words below; what they do is background.js's (fromSite), which looks again at where they come from. */
(() => {
  const say = (more) => window.postMessage({ from: "applyalter-extension", ...more }, location.origin);
  window.__applyalterSite?.();
  const listen = (e) => {
    const m = e.data;
    if (e.source !== window || e.origin !== location.origin || m?.to !== "applyalter-extension" || !["hello", "due", "start", "front", "setup", "run", "show", "old"].includes(m.do)) return;
    const answer = (r) => say({ re: m.re, ...(r || { ok: false }) });
    try {
      chrome.runtime.sendMessage({ type: "applyalter-site", do: m.do, jobs: m.jobs, what: m.what, answer: m.answer }).then(answer, () => answer(null));
    } catch { /* updated meanwhile: the new copy answers */ }
  };
  window.addEventListener("message", listen);
  window.__applyalterSite = () => window.removeEventListener("message", listen);
  say({ here: true });
})();
