// How long a click takes until: the address changes, the new page is there, everything is loaded. See SKILL.md.
//   node speed.cjs [site=http://localhost:3000] [lag=120]     lag = ms added to every request, as over the internet
const { chromium } = require(process.env.APPDATA + "/npm/node_modules/@playwright/cli/node_modules/playwright");
const arg = (k, d) => process.argv.find((a) => a.startsWith(k + "="))?.slice(k.length + 1) || d;
const SITE = arg("site", "http://localhost:3000"), API = "http://localhost:8001", LAG = Number(arg("lag", "120"));
const PAGES = ["/jobs", "/tracker", "/score", "/portals", "/settings", "/dashboard"];
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  const c = await b.newContext({ viewport: { width: 1440, height: 800 } });
  const login = await c.request.post(API + "/api/auth/login", { data: { email: "user@walk.test", password: "walk-Through-2027" } });
  if (!login.ok()) throw new Error("login " + login.status());
  await c.addInitScript(() => { try { localStorage.setItem("applyalter_cookie_consent", "denied"); localStorage.setItem("aa_daily_prompt", "1"); } catch {} });
  const port = new URL(SITE).port;
  let asked = [];
  await c.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.port !== port || u.pathname.startsWith("/_next/static")) return r.continue();
    asked.push((u.searchParams.has("_rsc") ? "page " : "") + u.pathname);
    await new Promise((d) => setTimeout(d, LAG));
    return (u.pathname.startsWith("/api/") ? r.continue({ url: API + u.pathname + u.search }) : r.continue()).catch(() => {});
  });
  const g = await c.newPage();
  await g.goto(SITE + "/dashboard");
  await g.waitForSelector("nav a[href='/jobs']");
  await g.waitForTimeout(3500);
  const go = async (sel, what) => {
    asked = [];
    await g.evaluate(() => { window.__u = 0; window.__t = 0; });
    const el = g.locator(sel).first();
    const r = await el.evaluate((a) => new Promise((done) => {
      const t0 = performance.now(), from = location.href, title = () => document.querySelector("main h1")?.textContent;
      const h0 = title(); let url = 0, head = 0, calm = 0, all = 0;
      const look = () => {
        const t = Math.round(performance.now() - t0);
        if (!url && location.href !== from) url = t;
        if (!head && title() && title() !== h0) head = t;
        const busy = [...document.querySelectorAll("main [aria-busy=true], main .skeleton")].some((e) => e.getBoundingClientRect().height > 0);
        if (busy || !url) { calm = 0; all = 0; } else if (!calm++) all = t;
        if ((url && calm > 30) || t > 9000) return done({ url, head, all });
        requestAnimationFrame(look);
      };
      a.click(); look();
    }));
    const n = {}; for (const a of asked.filter((x) => !/events/.test(x))) n[a] = (n[a] || 0) + 1;
    console.log(what.padEnd(26), `address ${String(r.url).padStart(5)} ms  title ${String(r.head).padStart(5)}  all there ${String(r.all).padStart(5)}  requests ${asked.length}`, Object.entries(n).filter(([, x]) => x > 1).map(([k, x]) => `${k} x${x}`).join(", "));
    await g.waitForTimeout(600);
  };
  for (const round of ["first", "again"]) for (const p of PAGES) await go(`header a[href='${p}'], nav a[href='${p}']`, `${round} ${p}`);
  await go("nav a[href='/score']", "to Resume");
  for (const t of ["Builder", "Market score", "Get found", "Overview"]) await go(`main [role=tab]:has-text("${t}")`, `Resume > ${t}`);
  await b.close();
})().catch((e) => { console.log("STOPPED", e.message.slice(0, 300)); process.exit(1); });
