// Presses every button inside each signed-in page (menus, popups, drawers, filters), one at a time, and looks at what opened.
//   node buttons.cjs [user|admin] [desktop|phone] [light|dark] [only=/jobs] [shots=folder]
// Only for the example backend (server.py): buttons really do their work there.
const { chromium } = require(process.env.APPDATA + "/npm/node_modules/@playwright/cli/node_modules/playwright");
const { inspect } = require("./inspect.cjs");
const SITE = "http://localhost:3000", API = "http://localhost:8001";
const [who = "user", screen = "desktop", scheme = "light", ...rest] = process.argv.slice(2);
const only = rest.find((a) => a.startsWith("only="))?.slice(5), shots = rest.find((a) => a.startsWith("shots="))?.slice(6);
const SIZE = { desktop: [1440, 800], phone: [390, 800] }[screen];
const PAGES = (who === "admin"
  ? ["/admin", "/admin/inbox", "/admin/users", "/admin/jobs", "/admin/revenue", "/admin/comms", "/admin/cms", "/admin/ops", "/admin/settings"]
  : ["/dashboard", "/jobs", "/jobs/1", "/tracker", "/score", "/portals", "/settings", "/settings/apply", "/account", "/account#coins", "/account#data"]).filter((p) => !only || p === only);
const LEAVE = /log ?out|delete (my )?account|restart|^send$|send now|run now|announce/i;
const DIALOG = "[role=dialog], [role=alertdialog], .swal2-popup, [role=menu], [role=listbox]";
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  const c = await b.newContext({ viewport: { width: SIZE[0], height: SIZE[1] }, colorScheme: scheme, hasTouch: screen === "phone" });
  const login = await c.request.post(API + "/api/auth/login", { data: { email: `${who}@walk.test`, password: "walk-Through-2027" } });
  if (!login.ok()) throw new Error("login " + login.status());
  await c.addInitScript(() => { try { localStorage.setItem("applyalter_cookie_consent", "denied"); localStorage.setItem("aa_daily_prompt", "1"); } catch {} });
  await c.route("**/api/**", (r) => { const u = new URL(r.request().url()); return u.port === "3000" ? r.continue({ url: API + u.pathname + u.search }).catch(() => {}) : r.continue(); });
  const g = await c.newPage(), found = new Set();
  let at = "", clicks = 0, opened = 0;
  const say = (w, x) => { const k = `${w} :: ${x}`; if (!found.has(k)) { found.add(k); console.log("!", k); } };
  g.on("pageerror", (e) => say(at, "crash: " + String(e).slice(0, 200)));
  g.on("console", (m) => m.type() === "error" && !/Failed to load resource|favicon/.test(m.text()) && say(at, "console: " + m.text().replace(/\s+/g, " ").slice(0, 240)));
  g.on("response", (r) => { const u = new URL(r.url()); if (r.status() >= 400 && r.status() !== 402 && /^\/(api|_next)/.test(u.pathname)) say(at, `${r.request().method()} ${u.pathname} answered ${r.status()}`); });
  const quiet = async () => { await g.waitForTimeout(250); await g.waitForFunction(() => ![...document.querySelectorAll("[aria-busy=true]:not(button), .skeleton")].some((e) => e.getBoundingClientRect().height > 0), null, { timeout: 7000 }).catch(() => {}); };
  const open = async (p) => { await g.goto("about:blank"); await g.goto(SITE + p, { waitUntil: "load", timeout: 90000 }); await g.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); await quiet(); await g.keyboard.press("Escape"); };
  const names = () => g.locator("main button, main summary, main [role=button]").evaluateAll((a) => a.map((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.disabled ? (e.getAttribute("aria-label") || e.innerText || e.title || "").split("\n")[0].trim().slice(0, 40) : ""; }));
  const dialogs = () => g.locator(DIALOG).evaluateAll((a) => a.filter((e) => e.getBoundingClientRect().height > 0).length);
  for (const p of PAGES) {
    at = p; await open(p);
    const seen = new Set();
    for (const name of await names()) { // rows repeat the same buttons: one of each name
      const key = name.replace(/\d+/g, "#");
      if (!name || seen.has(key) || LEAVE.test(name)) continue;
      seen.add(key); at = `${p} > ${name}`;
      let i = (await names()).indexOf(name);
      if (i < 0) { await open(p); i = (await names()).indexOf(name); if (i < 0) continue; }
      const url = g.url(), before = await dialogs();
      try { await g.locator("main button, main summary, main [role=button]").nth(i).click({ timeout: 2500 }); } catch (e) { say(at, "can't be pressed: " + (/<[^>]{0,90}[^]{0,60}intercepts/.exec(String(e))?.[0] || String(e).split("\n")[0]).slice(0, 160)); await open(p); continue; }
      clicks++; await quiet();
      for (const x of await g.evaluate(inspect)) say(at, x);
      if ((await dialogs()) > before) {
        opened++;
        for (const x of await g.evaluate((q) => { const out = []; for (const e of document.querySelectorAll(q)) { const r = e.getBoundingClientRect(); if (!r.height) continue; if (r.left < -1 || r.right > innerWidth + 1) out.push("what opened runs out of the screen sideways"); if (r.bottom > innerHeight + 1 && !/auto|scroll/.test(getComputedStyle(e).overflowY) && getComputedStyle(e).position === "fixed") out.push("what opened runs out of the screen at the bottom"); if (/dialog/.test(e.getAttribute("role") || "") && !e.getAttribute("aria-label") && !e.getAttribute("aria-labelledby")) out.push("a window without a name"); } return out; }, DIALOG)) say(at, x);
        if (shots) await g.screenshot({ path: `${shots}/b-${who}-${screen}${at.replace(/[^a-z0-9]+/gi, "_").slice(0, 60)}.jpg`, type: "jpeg", quality: 70 });
        await g.keyboard.press("Escape"); await g.waitForTimeout(450);
        if ((await dialogs()) > before) { say(at, "Escape doesn't close what opened"); await open(p); }
      }
      if (g.url() !== url) await open(p);
    }
  }
  console.log(`${PAGES.length} pages, ${clicks} buttons pressed, ${opened} things opened, ${found.size} findings`);
  await b.close();
})().catch((e) => { console.log("STOPPED: " + e); process.exit(1); });
