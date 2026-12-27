/* ApplyAlter on the page (user, 2026-12-27: no Chrome side panel any more). Draws the box that holds panel.html, and
   the small button shown on job pages until the user opens it. background.js puts this file into a page and says what
   to show. It reads nothing from the page except whether an application form is there, for the button's words.
   Everything sits in a closed shadow root: the site's styles don't reach it and the site can't look inside. */
(() => {
  if (window.__applyalterBox) return;
  let host = null, root = null, box = null, pill = null, pillText = null, status = "";
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; font-family: "Golos Text", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
    [hidden] { display: none !important; }
    .box { position: fixed; top: 12px; right: 12px; width: min(400px, calc(100vw - 24px)); height: min(780px, calc(100vh - 24px)); z-index: 2147483647;
      display: flex; flex-direction: column; overflow: hidden; background: #fff; color: #102018; border: 1px solid #dce4de; border-radius: 16px;
      box-shadow: 0 12px 32px -8px rgba(16, 24, 40, .28), 0 2px 6px rgba(16, 24, 40, .08); color-scheme: light; }
    .bar { flex: none; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 6px 0 12px; border-bottom: 1px solid #dce4de; font-size: 13px; font-weight: 600; }
    .bar span { flex: 1; }
    img { width: 20px; height: 20px; display: block; }
    iframe { flex: 1; width: 100%; border: 0; background: #f6f8f6; }
    button { all: unset; box-sizing: border-box; cursor: pointer; }
    .ic { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 8px; color: #55665c; }
    .ic:hover { background: #edf2ee; }
    button:focus-visible { outline: 2px solid #167a4b; outline-offset: -2px; }
    .pill { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; display: flex; align-items: center; background: #fff; color: #102018; border: 1px solid #dce4de; border-radius: 99px;
      box-shadow: 0 6px 18px -4px rgba(16, 24, 40, .28); font-size: 13px; font-weight: 600; color-scheme: light; }
    .pill .go { display: flex; align-items: center; gap: 8px; height: 42px; padding: 0 14px 0 12px; border-radius: 99px; max-width: 300px; white-space: nowrap; }
    .pill .no { height: 42px; padding: 0 14px 0 4px; color: #55665c; font-size: 16px; border-radius: 99px; }
    @media print { .box, .pill { display: none; } }`;
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const logo = () => el("img", { src: chrome.runtime.getURL("icons/icon-48.png"), alt: "" });
  const tell = (what, more = {}) => { try { chrome.runtime.sendMessage({ type: "applyalter-box", do: what, ...more }).catch(() => {}); } catch { remove(); } }; // updated meanwhile: this copy is dead

  function mount() {
    if (host?.isConnected) return;
    host = el("div");
    root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet(); // not a <style>: a strict site's rules would block that
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    box = pill = null;
    document.documentElement.append(host);
  }
  function remove() { host?.remove(); host = box = pill = null; }

  const hasForm = () => !!document.querySelector('input[type="file"]') || !!(document.querySelector('input[type="email"]') && document.querySelectorAll('input[type="text"], input[type="tel"], textarea').length > 2);
  function drawPill(canDismiss) {
    pill?.remove();
    pillText = el("span", { textContent: box ? status || "ApplyAlter" : hasForm() ? "Fill with ApplyAlter" : "Open ApplyAlter" });
    pill = el("div", { className: "pill" }, el("button", { className: "go", title: "Open ApplyAlter", onclick: () => (box ? fold(false) : tell("open")) }, logo(), pillText));
    if (canDismiss) pill.append(el("button", { className: "no", title: "Don't show this on this site", ariaLabel: "Don't show this on this site", textContent: "×", onclick: () => { tell("pill-off"); remove(); } }));
    root.append(pill);
  }
  /* Folded away it keeps running (a resume being written, the form's Submit), it just isn't in the way. */
  function fold(yes) {
    box.hidden = yes;
    if (yes) drawPill(false); else { pill?.remove(); pill = null; }
    tell("fold", { yes });
  }

  window.__applyalterBox = (cfg) => {
    if (cfg.pill) {
      if (host?.isConnected) return;
      mount();
      return drawPill(true);
    }
    if (box && host?.isConnected) return;
    remove();
    mount();
    box = el("div", { className: "box", role: "dialog", ariaLabel: "ApplyAlter" },
      el("div", { className: "bar" }, logo(), el("span", { textContent: "ApplyAlter" }),
        el("button", { className: "ic", title: "Fold away", ariaLabel: "Fold away", textContent: "–", onclick: () => fold(true) }),
        el("button", { className: "ic", title: "Close", ariaLabel: "Close", textContent: "×", onclick: () => { tell("close"); remove(); } })),
      el("iframe", { src: cfg.url, title: "ApplyAlter", allow: "clipboard-write" }));
    root.append(box);
    if (cfg.folded) { box.hidden = true; drawPill(false); }
  };

  chrome.runtime.onMessage.addListener((msg, sender, answer) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg?.type === "applyalter-box-click") { // the toolbar icon: open what is folded, close what is open
      if (!box || !host?.isConnected) return answer("none");
      if (box.hidden) { fold(false); return answer("open"); }
      remove();
      answer("closed");
    } else if (msg?.type === "applyalter-box-status") {
      status = msg.text || "";
      if (pill && box) pillText.textContent = status || "ApplyAlter";
    }
  });
})();
