// Pictures + numbers for the ten questions in SKILL.md.   node measure.cjs [/a,/b] [desktop|phone] out=folder [who=user]
const { chromium } = require(process.env.APPDATA + "/npm/node_modules/@playwright/cli/node_modules/playwright");
const SITE = "http://localhost:3000", API = "http://localhost:8001";
const args = process.argv.slice(2), val = (n, d) => args.find((a) => a.startsWith(n + "="))?.slice(n.length + 1) ?? d;
const pages = (args.find((a) => a.startsWith("/")) || "/dashboard,/jobs,/jobs/1,/tracker,/score,/portals,/settings,/settings/apply,/settings/search,/account,/account#coins,/account#more").split(",");
const phone = args.includes("phone"), out = val("out", "."), who = val("who", "user");
function numbers() {
  const main = document.querySelector("main"), W = innerWidth, H = innerHeight;
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && +s.opacity > 0.05 && !e.closest("[hidden],[aria-hidden=true]"); };
  const all = [...main.querySelectorAll("*")].filter(vis);
  const texts = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
  const ink = [...texts, ...all.filter((e) => /^(BUTTON|INPUT|SELECT|TEXTAREA|IMG|SVG|CANVAS)$/i.test(e.tagName))];
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top + scrollY, b: r.bottom + scrollY }; };
  const first = (e) => box(e).t < H;
  const count = (list) => list.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
  const sizes = [...count(texts.filter(first).map((e) => Math.round(parseFloat(getComputedStyle(e).fontSize)))).entries()].sort((a, b) => b[0] - a[0]);
  const edges = [...count(texts.filter(first).filter((e) => getComputedStyle(e).textAlign !== "center").map((e) => Math.round(box(e).l / 6) * 6)).entries()].filter(([, n]) => n >= 2).length;
  const B0 = Math.max(...ink.map((e) => box(e).b));
  // filled buttons: a strong background on a button or link that looks like one
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m || (m[3] !== undefined && +m[3] < 0.6)) return null; return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
  const page = lum(getComputedStyle(document.body).backgroundColor) ?? 1;
  const filled = all.filter((e) => /^(A|BUTTON)$/.test(e.tagName) && first(e)).filter((e) => { const l = lum(getComputedStyle(e).backgroundColor); const r = e.getBoundingClientRect(); return l !== null && Math.abs(l - page) > 0.45 && r.height >= 30 && r.width > 50; }).map((e) => e.innerText.trim().split("\n")[0]);
  // holes: biggest empty rectangle in the content area of the first screen and a half
  const L = Math.min(...ink.map((e) => box(e).l)), R = Math.max(...ink.map((e) => box(e).r)), T = Math.min(...ink.map((e) => box(e).t)), B = Math.min(H * 1.5, Math.max(...ink.map((e) => box(e).b)));
  const C = 20, nx = Math.floor((R - L) / C), ny = Math.floor((B - T) / C), g = Array.from({ length: ny }, () => new Uint8Array(nx));
  for (const e of ink) { const q = box(e); for (let y = Math.max(0, Math.floor((q.t - T) / C)); y <= Math.min(ny - 1, Math.floor((q.b - T - 1) / C)); y++) for (let x = Math.max(0, Math.floor((q.l - L) / C)); x <= Math.min(nx - 1, Math.floor((q.r - L - 1) / C)); x++) g[y][x] = 1; }
  let hole = { a: 0 }; const up = new Int32Array(nx);
  for (let y = 0; y < ny; y++) { for (let x = 0; x < nx; x++) up[x] = g[y][x] ? 0 : up[x] + 1; for (let x = 0; x < nx; x++) { let h = 1e9; for (let k = x; k < nx && up[k]; k++) { h = Math.min(h, up[k]); const w = k - x + 1; if (h >= 4 && w >= 8 && w * h > hole.a) hole = { a: w * h, x: L + x * C, y: T + (y - h + 1) * C, w: w * C, h: h * C }; } } }
  // far pairs: a button whose nearest text on the left in the same line is far away
  const far = [];
  for (const b of all.filter((e) => /^(A|BUTTON)$/.test(e.tagName))) { const q = box(b), mid = (q.t + q.b) / 2; let near = -1e9, name = ""; for (const t of ink) { if (b.contains(t) || t.contains(b)) continue; const p = box(t); if (p.t <= mid && p.b >= mid && p.r <= q.l && p.r > near) { near = p.r; name = (t.innerText || t.value || "").trim().split("\n")[0]; } } if (near > 0 && q.l - near > 320) far.push(`"${name.slice(0, 24)}" ${Math.round(q.l - near)}px "${b.innerText.trim().split("\n")[0].slice(0, 20)}"`); }
  const said = [...count(texts.filter((e) => !e.closest("li,tr,option")).map((e) => e.textContent.trim().toLowerCase()).filter((t) => t.length > 12)).entries()].filter(([, n]) => n > 1).map(([t, n]) => `${n}x "${t.slice(0, 40)}"`);
  const long = texts.filter((e) => { const r = e.getBoundingClientRect(), f = parseFloat(getComputedStyle(e).fontSize); return e.textContent.trim().length > 90 && r.width / (f * 0.5) > 90; }).length;
  // cards in one row whose content ends much earlier than the card
  const slack = all.filter((e) => { const s = getComputedStyle(e); return parseFloat(s.borderTopLeftRadius) >= 12 && e.getBoundingClientRect().height > 140; }).map((e) => { const q = box(e), end = Math.max(...ink.filter((i) => e.contains(i) && i !== e).map((i) => box(i).b), q.t); return [Math.round(q.b - end), (e.innerText || "").split("\n")[0].slice(0, 28)]; }).filter(([n]) => n > 64).slice(0, 5);
  const h1 = main.querySelector("h1"), firstThing = [...main.querySelectorAll("li, tr, article, input:not([type=search]), textarea, [role=row]")].filter(vis).map((e) => box(e).t).sort((a, b) => a - b)[0];
  return { screens: +(Math.max(document.documentElement.scrollHeight, B0) / H).toFixed(1), "title ends at": h1 ? Math.round(box(h1).b) : null, "first item or field at": firstThing ? `${Math.round(firstThing)}px (${Math.round((firstThing / H) * 100)}%)` : null, "filled buttons in view": filled, "text sizes in view": sizes.map(([s, n]) => `${s}x${n}`).join(" "), "left edges": edges, "biggest hole": hole.a ? `${Math.round((hole.a / (nx * ny)) * 100)}% ${hole.w}x${hole.h} at ${Math.round(hole.x)},${Math.round(hole.y)}` : "none", "far pairs": far.slice(0, 5), "said twice": said.slice(0, 6), "lines too long": long, "empty end of card": slack };
}
const inside = () => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll("main, main *, body > *")].map((e) => (/auto|scroll/.test(getComputedStyle(e).overflowY) ? e.scrollHeight : 0)));
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  const c = await b.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1440, height: 800 } });
  const login = await c.request.post(API + "/api/auth/login", { data: { email: `${who}@walk.test`, password: "walk-Through-2027" } });
  if (!login.ok()) throw new Error("login " + login.status());
  await c.addInitScript(() => { try { localStorage.setItem("applyalter_cookie_consent", "denied"); localStorage.setItem("aa_daily_prompt", "1"); } catch {} });
  await c.route("**/api/**", (r) => { const u = new URL(r.request().url()); return u.port === "3000" ? r.continue({ url: API + u.pathname + u.search }).catch(() => {}) : r.continue(); });
  const g = await c.newPage();
  for (const p of pages) {
    await g.goto("about:blank"); await g.goto(SITE + p, { waitUntil: "load", timeout: 90000 });
    await g.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    await g.waitForFunction(() => document.querySelector("main h1") && ![...document.querySelectorAll(".skeleton")].some((e) => e.getBoundingClientRect().height > 0), null, { timeout: 15000 }).catch(() => {});
    await g.waitForTimeout(700); await g.keyboard.press("Escape"); await g.waitForTimeout(300);
    const f = `${out}/${phone ? "phone" : "desk"}${p.replace(/[/#?=&]/g, "_")}`;
    console.log("\n" + p); for (const [k, v] of Object.entries(await g.evaluate(numbers))) console.log("  " + k + ": " + (Array.isArray(v) ? (v.length ? v.map((x) => (Array.isArray(x) ? x.join("px ") : x)).join(" | ") : "none") : v));
    const size = g.viewportSize(), squint = await g.addStyleTag({ content: "html{filter:blur(7px)}" });
    await g.screenshot({ path: f + "-squint.jpg", type: "jpeg", quality: 60 }); await squint.evaluate((e) => e.remove());
    // the app scrolls inside its own box: a window as tall as the page shows all of it
    await g.setViewportSize({ width: size.width, height: Math.min(4200, await g.evaluate(inside) + 120) }); await g.waitForTimeout(350);
    await g.screenshot({ path: f + ".jpg", type: "jpeg", quality: 80 }); await g.setViewportSize(size);
  }
  await b.close();
})().catch((e) => { console.log("STOPPED: " + e); process.exit(1); });
