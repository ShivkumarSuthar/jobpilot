/* Every open form in the recordings: which of its boxes stand empty by the page itself, and which ones our code gives the red line. A difference = a fault.
   node forms.cjs [in=<folder>]. Run after every change to setupPage. */
const fs = require("fs"), path = require("path");
const { chromium } = require(`${process.env.APPDATA}/npm/node_modules/@playwright/cli/node_modules/playwright`);
const ROOT = path.join(__dirname, "../../.."), ALL = path.join(ROOT, "dist/real-pages"), code = fs.readFileSync(path.join(ROOT, "frontend/extension/setup.js"), "utf8");
const given = process.argv.find((a) => a.startsWith("in="))?.slice(3), at = code.search(/^function setupPage\(/m), src = `(${code.slice(at, code.indexOf("\n}\n", at) + 2)})`;
const pages = (given ? [given] : fs.readdirSync(ALL).map((d) => path.join(ALL, d))).flatMap((d) => (fs.existsSync(path.join(d, "index.jsonl")) ? fs.readFileSync(path.join(d, "index.jsonl"), "utf8").trim().split("\n").map((l) => ({ d, ...JSON.parse(l) })) : []))
  .filter((p) => !/frame/.test(p.name)).map((p) => ({ ...p, html: fs.readFileSync(path.join(p.d, `${p.name}.html`), "utf8") }))
  .filter((p) => (/linkedin/.test(p.url) ? /edit\/(forms|intro)/.test(p.url) : /class="lightbox[^"]*profileEditDrawer[^"]*(model_open|flipOpen)/.test(p.html)));
(async () => {
  const kill = setTimeout(() => { console.log("TOO LONG"); process.exit(1); }, 100_000);
  const b = await chromium.launch({ channel: "msedge", args: ["--host-resolver-rules=MAP * 127.0.0.1:1"] }), c = await b.newContext({ serviceWorkers: "block" });
  let now = null, bad = 0;
  const seen = new Set();
  await c.route("**/*", (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>${now.html}` }) : r.abort()));
  const page = await c.newPage();
  for (now of pages) {
    await page.goto("about:blank");
    await page.goto(now.url, { waitUntil: "domcontentloaded" });
    const r = await page.evaluate((src) => {
      const ours = (0, eval)(src)({ key: "k", site: /naukri/.test(location.host) ? "naukri" : "linkedin", how: "edit", find: ["x"], box: {}, fields: ["title", "company", "school", "headline", "summary", "places", "skills"].map((k) => ({ k, kind: "none", v: "x", must: true })) });
      const drawn = (e) => e.getClientRects().length > 0, d = [...document.querySelectorAll('dialog, [role="dialog"], .lightbox')].filter((x) => drawn(x) && [...x.querySelectorAll("button")].some((y) => drawn(y) && y.textContent.trim() === "Save")).pop();
      const empty = d ? [...d.querySelectorAll('input, select, textarea, [contenteditable="true"]')].filter((e) => drawn(e) && !/checkbox|radio|hidden|file/.test(e.type || "") && (e.tagName === "SELECT" ? !e.value || /^(select|choose|please)\b/i.test(e.selectedOptions[0]?.textContent.trim() || "") : !(e.value ?? e.textContent).trim()) && !((/skill/i.test(e.getAttribute("aria-label") || "") ? e.closest(".row, form") : e.closest(".suggest, .sugComp"))?.querySelector(".chip")) /* a box that has its chips */).map((e) => (e.labels?.[0]?.textContent || document.getElementById(e.getAttribute("aria-labelledby"))?.textContent || e.getAttribute("aria-label") || e.placeholder || "?").trim().slice(0, 40)) : null;
      return { title: d?.querySelector("h1, h2, .widgetTitle")?.textContent.trim(), at: ours?.at, todo: ours?.todo || [], empty };
    }, src).catch((e) => ({ error: e.message }));
    if (!r.empty || r.at !== "form") continue; // no form of ours: Key skills and About have their own step (profileStep)
    const say = `${now.url.includes("naukri") ? "Naukri" : "LinkedIn"} ${r.title}: empty [${r.empty}] -> red line [${r.todo}]`;
    if (seen.has(say)) continue;
    seen.add(say);
    const off = r.empty.length !== r.todo.length;
    if (off) bad++;
    console.log(off ? "?? " : "ok ", now.name, say, r.error || "", r.at === "form" ? "" : `(${r.at})`);
  }
  clearTimeout(kill); await b.close(); console.log(`${pages.length} pages with a form, ${seen.size} different, ${bad} to look at`);
})();
