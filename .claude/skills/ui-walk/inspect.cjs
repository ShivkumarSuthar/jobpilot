// The checks walk.cjs and public.cjs share.
/** Runs in the page once it is quiet. */
function inspect() {
  const out = [], vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const text = document.body.innerText;
  for (const w of [/\bundefined\b/, /\bNaN\b/, /\[object Object\]/, /Invalid Date/, /\bnull\b/]) if (w.test(text)) out.push(`shows the word ${w}: "${text.slice(Math.max(0, text.search(w) - 30), text.search(w) + 30).replace(/\n/g, " ")}"`);
  const main = document.querySelector("main") || document.body;
  const scroller = document.scrollingElement;
  if (scroller.scrollWidth > innerWidth + 1) out.push(`page scrolls sideways (${scroller.scrollWidth} in ${innerWidth})`);
  for (const e of main.querySelectorAll("*")) {
    const r = e.getBoundingClientRect();
    if (r.width && r.right > innerWidth + 2 && r.left < innerWidth && vis(e) && getComputedStyle(e).position !== "fixed") {
      let p = e.parentElement, cut = false;
      while (p && p !== document.body) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) { cut = true; break; } p = p.parentElement; }
      if (!cut) { out.push(`runs out of the screen: ${e.tagName.toLowerCase()} "${(e.innerText || "").slice(0, 30)}"`); break; }
    }
  }
  if ([...document.querySelectorAll("[aria-busy=true]:not(button), .skeleton, .skeleton-dark, .skeleton-mint")].some(vis)) out.push("still shows a loading skeleton after it went quiet");
  const nav = [...document.querySelectorAll("header nav[aria-label='Primary navigation'], nav[data-mobile-tabbar], aside.aa-anav")].find(vis);
  if (nav && !nav.querySelector("[aria-current=page]")) out.push("no item of the main menu is marked as open");
  const h1 = [...document.querySelectorAll("h1:not(.rd-name)")].filter(vis).length;
  if (h1 !== 1) out.push(`${h1} main headings (h1)`);
  for (const b of main.querySelectorAll("button, a[href]")) if (vis(b) && !(b.textContent.trim() || b.getAttribute("aria-label") || b.title || b.querySelector("img[alt],svg[aria-label]"))) { out.push("a button without a name: " + b.outerHTML.slice(0, 90)); break; }
  for (const i of document.images) if (vis(i) && i.complete && !i.naturalWidth) out.push("broken picture " + i.src.slice(0, 80));
  return out;
}

module.exports = { inspect };
