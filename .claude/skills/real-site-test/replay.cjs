/* Our page functions, as they are in frontend/extension now, on the saved real pages in a real browser (Edge), with no network at all.
   node replay.cjs                      what each page is read as (newest recording)
   node replay.cjs 012 alertPage '{"kind":"set","place":"Bengaluru"}'     one page, one function, its arguments; + picture with our lines
   in=<folder> another recording. Presses are only noted ("pressed"), never done. */
const fs = require("fs"), path = require("path");
const { chromium } = require(`${process.env.APPDATA}/npm/node_modules/@playwright/cli/node_modules/playwright`);
const ROOT = path.join(__dirname, "../../.."), EXT = path.join(ROOT, "frontend/extension"), ALL = path.join(ROOT, "dist/real-pages");
const args = process.argv.slice(2), given = args.find((a) => a.startsWith("in="))?.slice(3), [only, fn, json] = args.filter((a) => !a.startsWith("in="));
const dir = given || (fs.existsSync(ALL) && fs.readdirSync(ALL).sort().reverse().map((d) => path.join(ALL, d)).find((d) => fs.existsSync(path.join(d, "index.jsonl"))));
if (!dir) { console.log("Nothing recorded yet: see SKILL.md"); process.exit(1); }
const code = ["profile.js", "setup.js", "alerts.js", "panel.js"].map((f) => fs.readFileSync(path.join(EXT, f), "utf8")).join("\n");
const source = (name) => { const at = code.search(new RegExp(`^(async )?function ${name}\\(`, "m")); if (at < 0) throw new Error(`no function ${name}`); return code.slice(at, code.indexOf("\n}\n", at) + 2); };
const PLAN = [{ role: "MERN Stack Developer", place: "Bengaluru" }, { role: "Full Stack Developer", place: "Bengaluru" }];
const usual = (u) => {
  const p = u.pathname, site = u.hostname.match(/linkedin|naukri|indeed/)[0];
  if (site === "linkedin" && /^\/jobs\/search/.test(p)) return ["alertPage", { kind: "set", place: u.searchParams.get("location")?.split(",")[0] || "" }];
  if (site === "linkedin" && /^\/jobs/.test(p)) return ["alertPage", { kind: "list", plan: PLAN }];
  if (site === "naukri" && /alert/.test(p)) return ["alertPage", { kind: "naukri", role: PLAN[0].role, place: "Bengaluru", years: 4, email: "a@example.com" }];
  if (site === "indeed" && /^\/(jobs|q-)/.test(p)) return ["alertPage", { kind: "indeed", email: "a@example.com" }];
  return ["readSetupPage", site];
};
(async () => {
  const kill = setTimeout(() => { console.log("TOO LONG"); process.exit(1); }, 170_000);
  const pages = fs.readFileSync(path.join(dir, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((p) => !only || p.name.startsWith(only));
  const b = await chromium.launch({ channel: "msedge", args: ["--host-resolver-rules=MAP * 127.0.0.1:1"] });
  const c = await b.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: "block" });
  let now = null;
  await c.route("**/*", (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><title></title><style>body{font:14px Arial}</style>${fs.readFileSync(path.join(dir, `${now.name}.html`), "utf8")}` }) : r.abort()));
  const page = await c.newPage(), out = [];
  for (now of pages) {
    const [f, a] = fn ? [fn, json ? JSON.parse(json) : undefined] : usual(new URL(now.url));
    await page.goto("about:blank");
    await page.goto(now.url, { waitUntil: "domcontentloaded" });
    const got = await page.evaluate(async ({ src, name, a }) => {
      const pressed = []; HTMLElement.prototype.click = function () { pressed.push((this.getAttribute("aria-label") || this.textContent || this.tagName).trim().replace(/\s+/g, " ").slice(0, 60)); };
      try {
        const run = (0, eval)(`(${src})`), r = await run(typeof a === "string" ? a : { key: "k", ...a });
        const lines = [...document.querySelectorAll("*")].filter((e) => e.style.outline).map((e) => `<${e.tagName.toLowerCase()}> ${(e.getAttribute("aria-label") || e.textContent).trim().replace(/\s+/g, " ").slice(0, 60)}`);
        return { r, pressed, lines };
      } catch (e) { return { error: String(e.stack || e) }; }
    }, { src: source(f), name: f, a }).catch((e) => ({ error: e.message }));
    out.push({ ...now, f, ...got });
    console.log(`\n${now.name}  ${now.url.split("?")[0]}  ${f}(${fn ? json || "" : a.kind || a})\n  ${got.error ? `ERROR ${got.error}` : JSON.stringify(got.r)?.slice(0, only ? 6000 : 700)}${got.pressed?.length ? `\n  would press: ${got.pressed.join(" | ")}` : ""}${got.lines?.length ? `\n  red line: ${got.lines.join(" | ")}` : ""}`);
    if (only) await page.screenshot({ path: path.join(dir, `${now.name}-replay.png`) });
  }
  fs.writeFileSync(path.join(dir, "replay.json"), JSON.stringify(out, null, 1));
  clearTimeout(kill); await b.close();
})();
