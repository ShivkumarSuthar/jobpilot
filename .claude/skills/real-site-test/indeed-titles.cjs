/* Job titles on Indeed: its real box (recorded 2027-01-02), made alive the way it behaved there: a line for each title, "Add another" goes while a line is empty.
   The user's own titles must stay, nothing is removed or deleted, Save is theirs. Also what counts as "already right" on the Preferences page. */
const fs = require("fs"), path = require("path");
const { chromium } = require(`${process.env.APPDATA}/npm/node_modules/@playwright/cli/node_modules/playwright`);
const ROOT = path.join(__dirname, "../../.."), ALL = path.join(ROOT, "dist/real-pages"), code = fs.readFileSync(path.join(ROOT, "frontend/extension/setup.js"), "utf8");
const fn = (n) => { const at = code.search(new RegExp(`^function ${n}\\(`, "m")); return `(${code.slice(at, code.indexOf("\n}\n", at) + 2)})`; };
const i = code.indexOf("const BOXES = {") + 14, BOXES = (0, eval)(`(${code.slice(i, code.indexOf("\n};\n", i) + 2)})`);
const html = fs.readdirSync(ALL).flatMap((d) => (fs.existsSync(path.join(ALL, d, "index.jsonl")) ? fs.readFileSync(path.join(ALL, d, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((p) => p.title === "Edit job titles").map((p) => fs.readFileSync(path.join(ALL, d, `${p.name}.html`), "utf8")) : []))[0];
if (!html) { console.log("no recorded box"); process.exit(1); }
const ROLES = ["Full Stack Developer", "MERN Stack Developer", "React Developer", "Node.js Developer", "Frontend Developer"];
(async () => {
  const kill = setTimeout(() => { console.log("TOO LONG"); process.exit(1); }, 70_000);
  const b = await chromium.launch({ channel: "msedge", args: ["--host-resolver-rules=MAP * 127.0.0.1:1"] }), p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  let body = html, bad = 0;
  const ok = (t, x, more = "") => { console.log(x ? "ok  " : "BAD ", t, more); if (!x) bad++; };
  await p.route("**/*", (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>${body}` }) : r.abort()));
  const look = (key, f) => p.evaluate(({ s, a }) => (0, eval)(s)(a), { s: fn("setupPage"), a: { key, site: "indeed", how: "", find: [], box: BOXES[key], fields: [f] } });
  await p.goto("https://profile.indeed.com/preferences");
  await p.evaluate(() => {
    window.log = [];
    const q = (s) => [...document.querySelectorAll(s)], rows = () => q('[data-testid$="-input-autocomplete-input"]'), add = q('[data-testid="preferred-job-titles-add-another"]')[0];
    const set = (e, v) => { e.setAttribute("value", v); e.value = v; };
    set(rows()[0], "ReactJS Developer");
    const fresh = () => (add.style.display = rows().some((x) => !x.value) ? "none" : "");
    document.addEventListener("input", fresh);
    add.addEventListener("click", () => { const r = q('[data-testid="preferred-job-titles-row-1-input"]')[0], c = r.cloneNode(true); set(c.querySelector("input"), ""); add.before(c); fresh(); });
    document.addEventListener("click", (e) => { const x = e.target.closest("button"); if (x) log.push(x.getAttribute("aria-label") || x.textContent); }, true);
  });
  let r, t0 = Date.now();
  for (; Date.now() - t0 < 30_000;) { r = await look("intitles", { k: "titles", kind: "chips", v: ROLES, must: true }); if (r?.filled) break; await p.waitForTimeout(350); }
  const end = await p.evaluate(() => ({ v: [...document.querySelectorAll('[data-testid$="-input-autocomplete-input"]')].map((x) => x.value), log, red: [...document.querySelectorAll("*")].filter((x) => x.style.outline).map((x) => x.getAttribute("aria-label") || x.textContent) }));
  ok("their titles stay, ours come after them, none twice", end.v.join() === "ReactJS Developer,front-end developer,Full Stack Developer,MERN Stack Developer,Node.js Developer", `${Date.now() - t0} ms ${JSON.stringify(end.v)}`);
  ok("only “Add another” was pressed", end.log.length === 3 && end.log.every((x) => x === "Add another"), JSON.stringify(end.log));
  ok("then the red line is on Save", r?.filled && !r.lacks.length && end.red.join() === "Save this desired job titles", JSON.stringify({ r, red: end.red }));
  await p.screenshot({ path: path.join(ALL, "indeed-titles.png") });
  // the page itself: the same recording without the box
  const page = async (key, f) => { await p.goto("about:blank"); await p.goto("https://profile.indeed.com/preferences"); await p.evaluate(() => { let c = document.querySelector('[data-testid="modal-back-button"]'); while (!c.parentElement.querySelector('[role="tablist"]')) c = c.parentElement; c.remove(); for (const x of document.querySelectorAll("*")) if (x.style.display === "none") x.style.display = ""; window.log = []; document.addEventListener("click", (e) => { const x = e.target.closest("button"); if (x) log.push(x.getAttribute("aria-label")); }, true); }); const r = await look(key, f); return `${r.at} ${await p.evaluate(() => log.join())}`; };
  for (const [name, key, f, want] of [["titles all there", "intitles", { k: "titles", kind: "chips", v: ["React Developer", "Frontend Developer"] }, "right "], ["a title missing", "intitles", { k: "titles", kind: "chips", v: ROLES }, "page Edit job titles"], ["remote there", "inremote", { k: "remote", kind: "check", v: true }, "right "], ["the same pay", "inpay", { k: "pay", kind: "text", v: "840000" }, "right "], ["another pay", "inpay", { k: "pay", kind: "text", v: "800000" }, "page Edit minimum base pay"]]) { const got = await page(key, f); ok(name, got === want, got); }
  // the box opens empty and its fields come two seconds later: it must not be closed or opened again; one left open by a skipped step is closed first
  const late = async (left) => {
    await p.goto("about:blank"); await p.goto("https://profile.indeed.com/preferences");
    await p.evaluate((left) => {
      window.log = [];
      const one = (s) => document.querySelector(s), bk = one('[data-testid="modal-back-button"]'), pen = one('[aria-label="Edit job titles"]');
      let m = bk; while (!m.parentElement.querySelector('[role="tablist"]')) m = m.parentElement;
      const home = m.parentElement, form = [...m.querySelectorAll("*")].find((x) => x.querySelector("h3, input") && !x.contains(bk) && x.querySelector("input")), at = form.parentElement;
      for (const x of document.querySelectorAll("*")) if (!m.contains(x) && x.style.display === "none") x.style.display = "";
      form.remove(); if (!left) m.remove();
      pen.onclick = () => { log.push("pencil"); home.append(m); setTimeout(() => at.append(form), 2200); };
      bk.onclick = () => { log.push("back"); m.remove(); };
    }, left);
    let r; const t0 = Date.now();
    for (; Date.now() - t0 < 9000;) { r = await look("intitles", { k: "titles", kind: "chips", v: ["React Developer", "Frontend Developer", "Full Stack Developer"] }); if (r?.at === "form") break; await p.waitForTimeout(350); }
    return `${r.at} ${await p.evaluate(() => log.join())}`;
  };
  for (const [left, want] of [[false, "form pencil"], [true, "form back,pencil"]]) { const got = await late(left); ok(left ? "a box left open" : "a box that loads slowly", got === want, got); }
  // the pay box (recorded): "Per month" stands there, so a year's pay goes in as a month's
  const pays = fs.readdirSync(ALL).flatMap((d) => (fs.existsSync(path.join(ALL, d, "index.jsonl")) ? fs.readFileSync(path.join(ALL, d, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((x) => x.title === "Edit minimum base pay").map((x) => fs.readFileSync(path.join(ALL, d, `${x.name}.html`), "utf8")) : []))[0];
  if (pays) for (const [unit, want] of [["Per month", "66667"], ["Per year", "800000"], ["Per hour", "70,000"]]) {
    body = pays.replaceAll("Per month", unit);
    await p.goto("about:blank"); await p.goto("https://profile.indeed.com/preferences");
    for (let n = 0; n < 14; n++) { r = await look("inpay", { k: "pay", kind: "text", v: "800000", must: true }); if (r.filled || r.none) break; await p.waitForTimeout(350); }
    const got = await p.evaluate(() => ({ v: document.querySelector('[data-testid="minimum-base-pay-amount-input"]').value, red: [...document.querySelectorAll("*")].filter((x) => x.style.outline).map((x) => x.getAttribute("aria-label") || x.textContent).join() }));
    ok(`pay, ${unit}`, got.v === want && (unit === "Per hour" ? r.lacks.join() === "pay" : got.red === "Save this pay preference"), JSON.stringify({ ...got, r }));
  }
  clearTimeout(kill); await b.close(); console.log(bad ? `${bad} BAD` : "all right"); process.exit(bad ? 1 : 0);
})();
