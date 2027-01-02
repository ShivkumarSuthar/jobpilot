// Opens every public page (signed out) at three sizes, follows the links between them, and reports what a visitor would notice.
//   node public.cjs [part=1/2] [shots=folder]      Only reads: it never sends a form.
const { chromium } = require(process.env.APPDATA + "/npm/node_modules/@playwright/cli/node_modules/playwright");
const { inspect } = require("./inspect.cjs");
const SITE = "http://localhost:3000";
const arg = (n) => process.argv.find((a) => a.startsWith(n + "="))?.slice(n.length + 1);
const [part, parts] = (arg("part") || "1/1").split("/").map(Number), shots = arg("shots");
const START = ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/verify-email", "/unsubscribe", "/email-reply", "/extension/signed-in", "/extension/pay", "/no-such-page", "/talent", "/jobs-in", "/compare", "/resume-keywords", "/status"];
const SIZES = { phone: [390, 800], tablet: [820, 1100], desktop: [1440, 800] };
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  const c = await b.newContext({ viewport: { width: 1440, height: 800 } });
  await c.addInitScript(() => { try { localStorage.setItem("applyalter_cookie_consent", "denied"); } catch {} });
  const g = await c.newPage(), found = new Set();
  let at = "";
  const say = (w, x) => { const k = `${w} :: ${x}`; if (!found.has(k)) { found.add(k); console.log("!", k); } };
  g.on("pageerror", (e) => say(at, "crash: " + String(e).slice(0, 200)));
  g.on("console", (m) => m.type() === "error" && !/Failed to load resource|favicon/.test(m.text()) && say(at, "console: " + m.text().replace(/\s+/g, " ").slice(0, 260)));
  const links = new Map(START.map((p) => [p, "start list"]));
  const collect = async (from) => { for (const h of await g.locator("a[href^='/']").evaluateAll((a) => a.map((e) => e.getAttribute("href").split(/[?#]/)[0] || "/"))) if (!links.has(h) && !/^\/(api|_next)|\.(xml|txt|png|zip)$/.test(h)) links.set(h, from); };
  for (const p of ["/", "/blog", "/compare", "/resume-keywords", "/jobs-in"]) { await g.goto(SITE + p, { waitUntil: "domcontentloaded", timeout: 90000 }); await collect(p); }
  // one page of a kind is enough for the long lists made from data
  const kind = {}, pages = [...links.keys()].sort().filter((p) => { const k = /^\/(blog|jobs-in|resume-keywords|compare|guides|authors)\//.exec(p)?.[1]; return !k || (kind[k] = (kind[k] || 0) + 1) <= 2; });
  const mine = pages.filter((_, i) => i % parts === part - 1);
  let n = 0;
  for (const p of mine) {
    at = p;
    const r = await g.goto(SITE + p, { waitUntil: "load", timeout: 90000 }).catch((e) => (say(p, "didn't open: " + String(e).slice(0, 100)), null));
    if (!r) continue;
    n++;
    if (r.status() >= 400 && p !== "/no-such-page") { say(p, `answered ${r.status()} (linked from ${links.get(p)})`); continue; }
    await g.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    for (const [name, [width, height]] of Object.entries(SIZES)) {
      await g.setViewportSize({ width, height });
      await g.waitForTimeout(250);
      for (const x of await g.evaluate(inspect)) say(`${p} (${name})`, x);
      if (shots) await g.screenshot({ path: `${shots}/pub-${name}${p.replace(/\//g, "_")}.jpg`, type: "jpeg", quality: 70 });
    }
  }
  console.log(`${n} of ${pages.length} public pages opened at 3 sizes, ${found.size} findings`);
  await b.close();
})().catch((e) => { console.log("STOPPED: " + e); process.exit(1); });
