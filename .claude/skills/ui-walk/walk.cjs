// Clicks every menu and tab of the signed-in app and reports what a person would notice. See SKILL.md.
//   node walk.cjs [user|admin|new] [desktop|tablet|phone] [light|dark] [only=/settings]
const { chromium } = require(process.env.APPDATA + "/npm/node_modules/@playwright/cli/node_modules/playwright");
const { inspect } = require("./inspect.cjs");
const SITE = "http://localhost:3000", API = "http://localhost:8001";
const [who = "user", screen = "desktop", scheme = "light", ...rest] = process.argv.slice(2);
const only = rest.find((a) => a.startsWith("only="))?.slice(5).replace(/^.*Git\//, "/"); // Git Bash turns /x into a Windows path
const shots = rest.find((a) => a.startsWith("shots="))?.slice(6);
const SIZE = { desktop: [1440, 800], tablet: [820, 1100], phone: [390, 800] }[screen];
const USER = ["/dashboard", "/jobs", "/jobs/1", "/tracker", "/score", "/portals", "/settings", "/account"];
const ADMIN = ["/admin", "/admin/inbox", "/admin/users", "/admin/jobs", "/admin/revenue", "/admin/comms", "/admin/cms", "/admin/ops", "/admin/settings", "/account"];
const PAGES = (who === "admin" ? ADMIN : who === "new" ? ["/onboarding", "/account"] : USER).filter((p) => !only || p === only);
if (!PAGES.length) { console.log("STOPPED: no such page: " + only); process.exit(1); }
const CONTROLS = "main nav a, main nav button, main aside a, main aside button:not([aria-expanded]), main [role=tab], main [aria-pressed]";
const found = new Map();
const say = (where, what) => { const k = `${where} :: ${what}`; if (!found.has(k)) { found.set(k, 1); console.log("!", k); } };

/** Runs in the page, each frame, while a click does its work: does the menu that was clicked stay where it is? */
function watch(el) {
  const box = el?.closest("nav, aside, [role=tablist]");
  const head = document.querySelector("header");
  const r0 = box?.getBoundingClientRect();
  const w = (window.__w = { gone: false, moved: 0, head: false, t: performance.now(), on: true });
  const look = () => {
    if (!w.on) return;
    if (head && !head.isConnected) w.head = true;
    if (box && !box.isConnected) w.gone = true;
    else if (box) { const r = box.getBoundingClientRect(); w.moved = Math.max(w.moved, Math.abs(r.left - r0.left), box.closest("[class*=sticky]") ? 0 : Math.abs(r.top - r0.top)); }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  const c = await b.newContext({ viewport: { width: SIZE[0], height: SIZE[1] }, colorScheme: scheme, hasTouch: screen === "phone" });
  const login = await c.request.post(API + "/api/auth/login", { data: { email: `${who}@walk.test`, password: "walk-Through-2027" } });
  if (!login.ok()) throw new Error("login " + login.status() + (await login.text()).slice(0, 200));
  await c.addInitScript(() => { try { localStorage.setItem("applyalter_cookie_consent", "denied"); localStorage.setItem("aa_daily_prompt", "1"); } catch {} });
  // the website stays as it is; only its data comes from the example backend, a little slowly so loading can be seen
  await c.route("**/api/**", async (r) => { const u = new URL(r.request().url()); if (u.port !== "3000") return r.continue(); await new Promise((d) => setTimeout(d, 350)); return r.continue({ url: API + u.pathname + u.search }).catch(() => {}); });
  const g = await c.newPage();
  let at = "", clicks = 0;
  g.on("pageerror", (e) => say(at, "crash: " + String(e).slice(0, 160)));
  g.on("console", (m) => m.type() === "error" && !/Failed to load resource|favicon/.test(m.text()) && say(at, "console: " + m.text().replace(/\s+/g, " ").slice(0, 220)));
  g.on("response", (r) => { const u = new URL(r.url()); if (/search-titles\/ai/.test(u.pathname)) return; // no AI key here
    if (r.status() >= 400 && /^\/(api|_next)/.test(u.pathname)) say(at, `${r.request().method()} ${u.pathname} answered ${r.status()}`); });
  // quiet = no request on its way and no skeleton on screen (given up after 9 s: then it is a finding)
  let flying = 0;
  const ours = (r) => /\/api\//.test(r.url()) && !/events|heartbeat/.test(r.url());
  g.on("request", (r) => ours(r) && flying++);
  for (const e of ["requestfinished", "requestfailed"]) g.on(e, (r) => ours(r) && flying--);
  const quiet = async () => {
    let calm = 0;
    for (let i = 0; i < 90 && calm < 5; i++) {
      await g.waitForTimeout(100);
      const busy = flying > 0 || (await g.evaluate(() => [...document.querySelectorAll("[aria-busy=true], .skeleton, .skeleton-dark, .skeleton-mint")].some((e) => e.getBoundingClientRect().height > 0)).catch(() => true));
      calm = busy ? 0 : calm + 1;
    }
  };
  const open = async (p) => { await g.goto(SITE + p, { waitUntil: "load", timeout: 60000 }); await quiet(); await g.getByText("Decline Optional").click({ timeout: 300 }).catch(() => {}); await g.keyboard.press("Escape"); };
  const check = async (where) => { for (const x of await g.evaluate(inspect)) say(where, x); };
  const press = async (loc, where) => {
    at = where;
    await g.evaluate(() => { window.__same = 1; });
    await g.keyboard.press("Escape"); // a popup the click before this one opened
    await loc.scrollIntoViewIfNeeded({ timeout: 2500 });
    await loc.evaluate(watch);
    const from = new URL(g.url()).pathname;
    await loc.click({ timeout: 2500 });
    clicks++;
    await quiet();
    const w = await g.evaluate(() => { const w = window.__w || null; if (w) w.on = false; return { ...w, same: window.__same === 1 }; });
    if (!w.same) say(where, "the whole website was loaded again");
    else { if (w.gone) say(where, "the menu that was clicked went away (drawn again or replaced by a skeleton)"); if (w.head) say(where, "the top bar was drawn again"); if (w.moved > 3) say(where, `the menu that was clicked moved by ${Math.round(w.moved)}px`); }
    return from !== new URL(g.url()).pathname;
  };

  /** The same control again: by its place, else by its name (the list may have changed since). */
  const find = async (i, name) => {
    const now = await g.locator(CONTROLS).evaluateAll((a) => a.map((e) => (e.getBoundingClientRect().width > 0 ? (e.innerText || e.getAttribute("aria-label") || "").split("\n")[0].trim() : "")));
    const at = now[i] === name ? i : now.indexOf(name);
    return at < 0 ? null : g.locator(CONTROLS).nth(at);
  };

  // 1. the main menu, from each page to the next, then back
  if (!only && who !== "new") {
    await open(PAGES[0]);
    const menu = screen === "phone" ? "nav[data-mobile-tabbar] a" : who === "admin" ? "aside.aa-anav a" : "header nav[aria-label='Primary navigation'] a";
    for (let i = 0; i < (await g.locator(menu).count()); i++) {
      const l = g.locator(menu).nth(i), name = (await l.innerText()).split("\n")[0];
      await press(l, `menu > ${name}`).catch((e) => say(`menu > ${name}`, "can't be pressed: " + String(e).slice(0, 120)));
      await check(`menu > ${name}`);
    }
    at = "back"; await g.goBack(); await quiet(); await check("back"); await g.goForward(); await quiet();
  }
  // 2. every page, each of its own menus and tabs
  for (const p of PAGES) {
    at = p; await open(p); if (!new URL(g.url()).pathname.startsWith(p)) { say(p, "opens another page: " + new URL(g.url()).pathname); continue; } await check(p);
    if (shots) await g.screenshot({ path: `${shots}/${who}-${screen}-${scheme}${p.replace(/\//g, "_")}.jpg`, type: "jpeg", quality: 80 });
    const names = await g.locator(CONTROLS).evaluateAll((a) => a.map((e, i) => [i, (e.innerText || e.getAttribute("aria-label") || "").split("\n")[0].trim(), e.getBoundingClientRect().width > 0 && !e.closest("aside.aa-anav") && !e.disabled && !/^(previous|next|\d+)$/i.test(e.innerText.trim())])); // a pager goes to the top of its list on purpose
    for (const [i, name, seen] of names) {
      if (!seen || !name || /collapse|expand/i.test(name)) continue;
      const where = `${p} > ${name}`;
      try {
        let l = await find(i, name);
        if (!l) { await open(p); l = await find(i, name); }
        if (!l) continue; // it was part of something a click before this one changed
        await press(l, where);
        await check(where);
        if (new URL(g.url()).pathname.split("/")[1] !== p.split("/")[1]) await open(p);
      } catch (e) { say(where, "can't be pressed: " + String(e).replace(/\s+/g, " ").slice(0, 140)); await open(p); }
    }
  }
  console.log(`done: ${who} ${screen} ${scheme}, ${PAGES.length} pages, ${clicks} clicks, ${found.size} findings`);
  await b.close();
})().catch((e) => { console.log("STOPPED", String(e).slice(0, 500)); process.exit(1); });
