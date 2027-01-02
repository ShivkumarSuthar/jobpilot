/* Keeps the page as it is drawn now: every element with its attributes, inside web components too, which ones are not visible, what is ticked.
   Left out: scripts, pictures, passwords, messages, and ApplyAlter's own box. */
(() => {
  const NEVER = /^\/(messaging|notifications|login|nlogin|checkpoint|uas|authwall|mynetwork)/; // private, and no part of the setup
  const DROP = new Set(["SCRIPT", "STYLE", "LINK", "NOSCRIPT", "CODE", "TEMPLATE", "META", "VIDEO", "CANVAS", "BASE"]);
  const VOID = new Set(["INPUT", "IMG", "BR", "HR", "WBR", "SOURCE", "AREA", "COL", "EMBED", "TRACK", "PARAM"]);
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const rootOf = (el) => { try { return el.shadowRoot || (el instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(el) : null); } catch { return null; } };
  /* -> [html, something in it is drawn] */
  function keep(el) {
    if (DROP.has(el.tagName) || /\bmsg-(overlay|convo|conversation|thread)/.test(el.getAttribute("class") || "")) return ["", false];
    const tag = el.tagName.toLowerCase(), css = getComputedStyle(el), drawn = el.getClientRects().length > 0;
    let inner = "", any = drawn;
    if (tag !== "svg" && !VOID.has(el.tagName)) {
      if (el.tagName === "TEXTAREA") inner = esc(el.value);
      else {
        const into = (list) => { let out = ""; for (const n of list) { if (n.nodeType === 3) out += esc(n.data); else if (n.nodeType === 1) { const [h, d] = keep(n); out += h; any ||= d; } } return out; };
        const root = rootOf(el);
        inner = (root ? `<template shadowrootmode="open">${into(root.childNodes)}</template>` : "") + into(el.childNodes);
      }
    }
    let at = "";
    for (const a of el.attributes) if (!/^(style|src|srcset|nonce|integrity|d|checked|selected|value|on.*)$/.test(a.name) && /^[a-z_][\w:.-]*$/i.test(a.name)) at += ` ${a.name}="${esc(a.value.slice(0, 400)).replace(/"/g, "&quot;")}"`;
    if (el.tagName === "INPUT") { if (el.type !== "password" && el.type !== "file" && el.type !== "hidden") at += ` value="${esc(el.value).replace(/"/g, "&quot;")}"`; if (el.checked) at += " checked"; }
    else if (el.tagName === "OPTION") at += ` value="${esc(el.value).replace(/"/g, "&quot;")}"${el.selected ? " selected" : ""}`;
    else if (el.hasAttribute("value")) at += ` value="${esc(el.getAttribute("value")).replace(/"/g, "&quot;")}"`;
    const style = !drawn ? (any ? "display:contents" : "display:none") : css.visibility !== "visible" ? "visibility:hidden" : "";
    if (el !== document.body && !["option", "optgroup"].includes(tag) && style) at += ` style="${style}"`;
    return [`<${tag}${at}>${VOID.has(el.tagName) ? "" : `${inner}</${tag}>`}`, any];
  }
  /* Gmail: only the part "Forwarding" of its settings and the window "Create filter", never the inbox, a mail or a picture. null = nothing to save here. */
  const GMAIL = location.hostname === "mail.google.com";
  const part = () => {
    if (!GMAIL) return document.body;
    if (window !== top) return null;
    const all = [...document.querySelectorAll("td, th, span, div, label, button")].filter((x) => x.getClientRects().length && !x.childElementCount);
    if (/^#settings\/fwdandpop/.test(location.hash)) {
      const dialog = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter((x) => x.getClientRects().length && /forward/i.test(x.textContent)).pop();
      if (dialog) return dialog;
      // the smallest part with both choices in it, then its whole row
      let c = [...document.querySelectorAll('input[type="radio"]')].find((x) => x.getClientRects().length && /disable forwarding|forward a copy/i.test(x.closest("tr")?.textContent || x.parentElement?.parentElement?.textContent || "")) || all.find((x) => /^(forwarding:?|add a forwarding address)$/i.test(x.textContent.trim()));
      for (let i = 0; c && i < 14 && !/forwarding:/i.test(c.textContent); i++) c = c.parentElement;
      if (c && c.textContent.length < 6000 && !c.querySelector("tr.zA")) return c;
      const none = document.createElement("p"); // nothing known there: only the words about forwarding, to see why
      none.textContent = `NOT FOUND: ${all.map((x) => x.textContent.trim()).filter((t) => /forward/i.test(t) && t.length < 120).slice(0, 20).join(" | ")}`;
      return none;
    }
    const make = [...document.querySelectorAll('[role="button"], button')].find((x) => x.getClientRects().length && /^create filter$/i.test(x.textContent.trim()));
    let c = make;
    for (let i = 0; c && i < 12 && !/from/i.test(c.textContent) && !/forward it/i.test(c.textContent); i++) c = c.parentElement;
    return c && !c.querySelector('[role="main"], [role="navigation"], tr.zA') ? c : null;
  };
  let last = "", busy = false;
  const sign = () => {
    const q = (s) => document.querySelectorAll(s).length;
    return [location.href, q('[role="dialog"], dialog'), q("input, textarea, select"), q("input:checked, [aria-checked=true]"), q('[role="option"], [role="menuitem"]'), q("li"), document.activeElement?.value?.length || 0, Math.round((document.body?.textContent.length || 0) / 600)].join("|");
  };
  setInterval(async () => {
    if (busy || !document.body || document.hidden || NEVER.test(location.pathname)) return;
    let on; try { ({ on } = await chrome.storage.local.get("on")); } catch { return; }
    if (!on) { last = ""; return; }
    const what = part();
    if (!what) return;
    const now = GMAIL ? `${(location.hash.startsWith("#settings/") ? location.hash.slice(0, 24) : location.hash.split("/")[0])}|${keep(what)[0].length}` : sign();
    if (now === last || (window !== top && document.body.textContent.trim().length < 200)) return;
    busy = true;
    const ok = await chrome.runtime.sendMessage({ url: GMAIL ? `https://mail.google.com/${(location.hash.startsWith("#settings/") ? location.hash.slice(0, 24) : location.hash.split("/")[0])}` : location.href, title: GMAIL ? "Gmail settings" : document.title, sign: now, scripts: [...document.querySelectorAll("script[src]")].map((s) => s.src.slice(0, 300)).slice(0, 80), html: keep(what)[0] }).catch(() => false);
    if (ok) last = now; // else tried again
    busy = false;
  }, 1000);
})();
