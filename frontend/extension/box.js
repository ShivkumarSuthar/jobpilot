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
    .bar { cursor: move; user-select: none; touch-action: none; }
    .edge { position: absolute; z-index: 1; touch-action: none; }
    .edge.n, .edge.s { left: 12px; right: 12px; height: 5px; cursor: ns-resize; }
    .edge.w, .edge.e { top: 12px; bottom: 12px; width: 5px; cursor: ew-resize; }
    .edge.n { top: 0; } .edge.s { bottom: 0; } .edge.w { left: 0; } .edge.e { right: 0; }
    .edge.nw, .edge.ne, .edge.sw, .edge.se { width: 18px; height: 18px; }
    .edge.nw { top: 0; left: 0; cursor: nwse-resize; } .edge.se { bottom: 0; right: 0; cursor: nwse-resize; }
    .edge.ne { width: 10px; height: 10px; top: 0; right: 0; cursor: nesw-resize; } .edge.sw { bottom: 0; left: 0; cursor: nesw-resize; }
    .moving iframe { pointer-events: none; }
    img { width: 20px; height: 20px; display: block; }
    iframe { flex: 1; width: 100%; border: 0; background: #f6f8f6; }
    button { all: unset; box-sizing: border-box; cursor: pointer; }
    .ic { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 8px; color: #102018; }
    svg { display: block; pointer-events: none; }
    .ic:hover, .pill .no:hover { background: #e3eae5; }
    button:focus-visible { outline: 2px solid #167a4b; outline-offset: -2px; }
    .pill { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; display: flex; align-items: center; background: #fff; color: #102018; border: 1px solid #dce4de; border-radius: 99px;
      box-shadow: 0 6px 18px -4px rgba(16, 24, 40, .28); font-size: 13px; font-weight: 600; color-scheme: light; }
    .pill .go { display: flex; align-items: center; gap: 8px; height: 42px; padding: 0 14px 0 12px; border-radius: 99px; max-width: 300px; white-space: nowrap; }
    .pill .no { width: 30px; height: 30px; margin-right: 7px; display: grid; place-items: center; color: #102018; border-radius: 99px; }
    @media print { .box, .pill { display: none; } }`;
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const logo = () => el("img", { src: chrome.runtime.getURL("icons/icon-48.png"), alt: "" });
  /* Lucide's "minus" and "x", drawn here: a typed – or × comes out small and off-centre. */
  const icon = (d, size) => {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path");
    for (const [k, v] of Object.entries({ width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.25, "stroke-linecap": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
  };
  const MINUS = "M5 12h14", CROSS = "M18 6 6 18M6 6l12 12";
  const tell = (what, more = {}) => { try { chrome.runtime.sendMessage({ type: "applyalter-box", do: what, ...more }).catch(() => {}); } catch { remove(); } }; // updated meanwhile: this copy is dead

  function mount() {
    if (host?.isConnected) return;
    for (const x of [...document.documentElement.children]) { // a dead box of before the extension was updated
      if (x.tagName === "DIV" && x.attributes.length === 0 && chrome.dom?.openOrClosedShadowRoot?.(x)?.querySelector(".box, .pill")) x.remove();
    }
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
    if (canDismiss) pill.append(el("button", { className: "no", title: "Don't show this on this site", ariaLabel: "Don't show this on this site", onclick: () => { tell("pill-off"); remove(); } }, icon(CROSS, 16)));
    root.append(pill);
  }
  /* Folded away it keeps running (a resume being written, the form's Submit), it just isn't in the way. */
  function fold(yes) {
    box.hidden = yes;
    if (yes) drawPill(false); else { pill?.remove(); pill = null; }
    tell("fold", { yes });
  }

  /* Moved by its top bar, resized by any edge or corner (user, 2026-12-27); a double click on the bar puts it back.
     Kept for every site, measured from the right edge so it stays on its side in a narrower window. A smaller window
     only shows it smaller: what the user chose is not overwritten. */
  const PLACE = "applyalterBoxPlace", MIN_W = 320, MIN_H = 320;
  let place = null; // {w, h, right, top}; null = the normal place
  let aside = false; // on the left for now: what the user needs next opens on the right (LinkedIn's chat). Never saved
  const within = (n, low, high) => Math.max(low, Math.min(n, Math.max(low, high)));
  function fit(p) {
    const w = within(p.w, Math.min(MIN_W, innerWidth), innerWidth), h = within(p.h, Math.min(MIN_H, innerHeight), innerHeight);
    return { w, h, right: within(p.right, 0, innerWidth - w), top: within(p.top, 0, innerHeight - h) };
  }
  function putBox() {
    if (!box) return;
    const p = place && fit(place);
    Object.assign(box.style, p ? { width: `${p.w}px`, height: `${p.h}px`, right: `${p.right}px`, top: `${p.top}px` } : { width: "", height: "", right: "", top: "" });
    if (aside) box.style.right = `${Math.max(0, innerWidth - box.getBoundingClientRect().width - 12)}px`;
  }
  const savePlace = () => { try { (place ? chrome.storage.local.set({ [PLACE]: place }) : chrome.storage.local.remove(PLACE)).catch(() => {}); } catch { /* updated meanwhile */ } };
  function drag(handle, dir) { // dir: "" = move, else the edges that follow the mouse (n, s, e, w)
    handle.addEventListener("pointerdown", (e) => {
      if (e.button || e.target.closest("button")) return;
      e.preventDefault();
      const r = box.getBoundingClientRect(), a = { w: r.width, h: r.height, right: innerWidth - r.right, top: r.top };
      let moved = false;
      handle.setPointerCapture(e.pointerId);
      box.classList.add("moving"); // the frame would swallow the mouse
      const move = (m) => {
        const x = m.clientX - e.clientX, y = m.clientY - e.clientY;
        if (!moved && Math.abs(x) + Math.abs(y) < 4) return;
        moved = true;
        aside = false;
        if (!dir) place = fit({ ...a, right: a.right - x, top: a.top + y });
        else {
          const p = { ...a }; // the opposite edge stays where it is
          if (dir.includes("w")) p.w = within(a.w - x, MIN_W, innerWidth - a.right);
          if (dir.includes("e")) { p.w = within(a.w + x, MIN_W, a.w + a.right); p.right = a.right + a.w - p.w; }
          if (dir.includes("s")) p.h = within(a.h + y, MIN_H, innerHeight - a.top);
          if (dir.includes("n")) { p.h = within(a.h - y, MIN_H, a.h + a.top); p.top = a.top + a.h - p.h; }
          place = fit(p);
        }
        putBox();
      };
      const done = () => {
        handle.removeEventListener("pointermove", move);
        box?.classList.remove("moving");
        if (moved) savePlace();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("lostpointercapture", done, { once: true });
    });
  }
  window.addEventListener("resize", putBox);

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
      el("div", { className: "bar", title: "Drag to move, double-click to put it back" }, logo(), el("span", { textContent: "ApplyAlter" }),
        el("button", { className: "ic", title: "Minimise", ariaLabel: "Minimise", onclick: () => fold(true) }, icon(MINUS, 20)),
        el("button", { className: "ic", title: "Close", ariaLabel: "Close", onclick: () => { tell("close"); remove(); } }, icon(CROSS, 20))),
      el("iframe", { src: cfg.url, title: "ApplyAlter", allow: "clipboard-write" }));
    drag(box.firstChild, "");
    box.firstChild.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) { place = null; putBox(); savePlace(); } });
    for (const d of ["n", "s", "w", "e", "nw", "ne", "sw", "se"]) { const n = el("div", { className: `edge ${d}` }); drag(n, d); box.append(n); }
    place = cfg.place || null;
    putBox();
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
    } else if (msg?.type === "applyalter-box-side") {
      aside = !!msg.left;
      putBox();
    } else if (msg?.type === "applyalter-box-status") {
      status = msg.text || "";
      if (pill && box) pillText.textContent = status || "ApplyAlter";
    }
  });
})();
