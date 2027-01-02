/* The red box of ours on Gmail's "Create filter": seen in a real browser on the window the user recorded, also when it moves. No network. Run: node .claude/skills/real-site-test/gmail-box.cjs [out.png] */
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "../../..");
const { chromium } = require(`${process.env.APPDATA}/npm/node_modules/@playwright/cli/node_modules/playwright`);
const src = fs.readFileSync(path.join(root, "frontend/extension/alerts.js"), "utf8"), fn = src.slice(src.indexOf("function alertPage("));
const dir = path.join(root, "dist/real-pages/2027-01-02-16-32"), html = fs.readFileSync(path.join(dir, "042-gmail.html"), "utf8");
(async () => {
  const b = await chromium.launch({ channel: "msedge", args: ["--host-resolver-rules=MAP * 127.0.0.1:9"] });
  const p = await b.newPage({ viewport: { width: 900, height: 600 } });
  await p.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body><div id="old" style="position:absolute;left:-5000px">${html}</div><div id="w" style="margin:40px">${html}</div>` }));
  await p.goto("https://mail.google.com/mail/u/0/#create-filter/x");
  const look = () => p.evaluate(`(${fn})({ key: "k", kind: "gm-filter", from: "a@b.c", address: "x@y.z" })`);
  const off = () => p.evaluate(() => { const r = [...document.querySelectorAll('#w button[aria-label="Create filter"]')].pop().getBoundingClientRect(), f = window.applyalterAlerts?.frame?.getBoundingClientRect(); return f ? [Math.round(f.left - r.left), Math.round(f.top - r.top), Math.round(f.width - r.width)] : null; });
  const t = Date.now();
  let r; do { r = await look(); await p.waitForTimeout(50); } while (r.at !== "search" && Date.now() - t < 8000);
  console.log(r.at, `after ${Date.now() - t} ms; box against the button (should be -5 -5 10):`, await off());
  if (process.argv[2]) await p.screenshot({ path: process.argv[2] });
  await p.evaluate(() => { document.getElementById("w").style.marginTop = "120px"; });
  await p.waitForTimeout(250);
  console.log("moved with it:", await off());
  await p.waitForTimeout(3300);
  console.log("gone when nobody looks any more:", await off());
  await b.close();
})();
