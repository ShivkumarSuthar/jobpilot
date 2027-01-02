/* Save and Activate pressed by us on Indeed (after five seconds in the panel), on its real boxes: that one button and nothing else, and not once the user typed. */
const fs = require("fs"), path = require("path");
const { chromium } = require(`${process.env.APPDATA}/npm/node_modules/@playwright/cli/node_modules/playwright`);
const ROOT = path.join(__dirname, "../../.."), ALL = path.join(ROOT, "dist/real-pages"), code = fs.readFileSync(path.join(ROOT, "frontend/extension/setup.js"), "utf8");
const fn = (n) => { const at = code.search(new RegExp(`^function ${n}\\(`, "m")); return `(${code.slice(at, code.indexOf("\n}\n", at) + 2)})`; };
const i = code.indexOf("const BOXES = {") + 14, BOXES = (0, eval)(`(${code.slice(i, code.indexOf("\n};\n", i) + 2)})`);
(async () => {
  const kill = setTimeout(() => { console.log("TOO LONG"); process.exit(1); }, 70_000);
  const b = await chromium.launch({ channel: "msedge", args: ["--host-resolver-rules=MAP * 127.0.0.1:1"] }), p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  let r, body = "", bad = 0;
  const ok = (t, x, more = "") => { console.log(x ? "ok  " : "BAD ", t, more); if (!x) bad++; };
  await p.route("**/*", (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>${body}` }) : r.abort()));
  const pays = fs.readdirSync(ALL).flatMap((d) => (fs.existsSync(path.join(ALL, d, "index.jsonl")) ? fs.readFileSync(path.join(ALL, d, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((x) => x.title === "Edit minimum base pay").map((x) => fs.readFileSync(path.join(ALL, d, `${x.name}.html`), "utf8")) : []))[0];
  // Save and Activate by us: no red line while it counts; only that one button; the user's typing stops it
  const own = (alert) => p.evaluate(({ s, a }) => (0, eval)(s)(a), { s: fn("pressOwn"), a: alert });
  const hear = () => p.evaluate(() => { window.log = []; document.addEventListener("click", (e) => { const x = e.target.closest("button"); if (x) { log.push(x.getAttribute("aria-label") || x.textContent); e.preventDefault(); } }, true); });
  const reds = () => p.evaluate(() => [...document.querySelectorAll("*")].filter((x) => x.style.outline).length);
  if (pays) for (const typed of [false, true]) {
    body = pays; await p.goto("about:blank"); await p.goto("https://profile.indeed.com/preferences"); await hear();
    const see = () => p.evaluate(({ s, a }) => (0, eval)(s)(a), { s: fn("setupPage"), a: { key: "inpay", auto: true, site: "indeed", how: "", find: [], box: BOXES.inpay, fields: [{ k: "pay", kind: "text", v: "800000", must: true }] } });
    for (let n = 0; n < 8; n++) { r = await see(); if (r.filled) break; await p.waitForTimeout(300); }
    if (typed) { await p.click('[data-testid="minimum-base-pay-amount-input"]'); await p.keyboard.type("1"); r = await see(); ok("they type: the red line is on Save, it is theirs", r.touched === true && (await reds()) === 1, JSON.stringify(r)); continue; }
    const red = await reds(), did = await own(false); r = await see();
    ok("Save pressed by us", !red && did && r.pressed && (await p.evaluate(() => log.join())) === "Save this pay preference", JSON.stringify({ red, did, r }));
  }
  const ac = fs.readFileSync(path.join(ROOT, "frontend/extension/alerts.js"), "utf8"), at = ac.search(/^function alertPage\(/m), alertSrc = `(${ac.slice(at, ac.indexOf("\n}\n", at) + 2)})`;
  const list = fs.readdirSync(ALL).flatMap((d) => (fs.existsSync(path.join(ALL, d, "index.jsonl")) ? fs.readFileSync(path.join(ALL, d, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((x) => /^https:\/\/in\.indeed\.com\/jobs/.test(x.url)).map((x) => fs.readFileSync(path.join(ALL, d, `${x.name}.html`), "utf8")) : [])).filter((h) => />\s*Activate\s*</.test(h)).pop();
  if (!list) console.log("no recorded search page with Activate");
  else {
    body = list; await p.goto("about:blank"); await p.goto("https://in.indeed.com/jobs?q=x"); await hear();
    const see = () => p.evaluate(({ s, a }) => (0, eval)(s)(a), { s: alertSrc, a: { kind: "indeed", key: "in-0", auto: true, email: "a@example.com" } });
    r = await see(); r = await see();
    const red = await reds(), did = await own(true);
    ok("Activate pressed by us, nothing else", r.at === "form" && r.filled && !red && did && (await p.evaluate(() => log.join())) === "Activate", JSON.stringify({ r, red, did, log: await p.evaluate(() => log) }));
  }
  clearTimeout(kill); await b.close(); console.log(bad ? `${bad} BAD` : "all right"); process.exit(bad ? 1 : 0);
})();
