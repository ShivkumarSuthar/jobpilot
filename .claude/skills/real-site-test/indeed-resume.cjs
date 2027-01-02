/* Replacing the resume on Indeed, on its real profile page and its real menu (recorded; hidden until ⋮ is pressed). What the page does after "Replace file" is made up in
   three ways: the computer's file window must never open, Delete never be pressed, and the other resume's menu left alone. */
const fs = require("fs"), path = require("path");
const { chromium } = require(`${process.env.APPDATA}/npm/node_modules/@playwright/cli/node_modules/playwright`);
const ROOT = path.join(__dirname, "../../.."), ALL = path.join(ROOT, "dist/real-pages"), code = fs.readFileSync(path.join(ROOT, "frontend/extension/setup.js"), "utf8");
const source = (n) => { const at = code.search(new RegExp(`^(async )?function ${n}\\(`, "m")); return `(${code.slice(at, code.indexOf("\n}\n", at) + 2)})`; };
const hit = fs.readdirSync(ALL).flatMap((d) => (fs.existsSync(path.join(ALL, d, "index.jsonl")) ? fs.readFileSync(path.join(ALL, d, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((p) => /^https:\/\/profile\.indeed\.com\/?$/.test(p.url)).map((p) => fs.readFileSync(path.join(ALL, d, `${p.name}.html`), "utf8")) : [])).filter((h) => /Preview resume [^"]*\.pdf/.test(h) && h.includes(">Replace file<") && !h.includes("Replace your resume?")).pop();
if (!hit) { console.log("no recorded Indeed profile with a resume"); process.exit(1); }
const WAYS = { "an input that is never in the page": "const i=document.createElement('input');i.type='file';i.onchange=()=>got(i.files[0]);i.click()", "an input inside the menu": "const i=document.createElement('input');i.type='file';i.accept='.pdf,.docx';i.hidden=true;i.onchange=()=>got(i.files[0]);document.body.append(i);i.click()", "a window with its own file box": "setTimeout(()=>{const d=document.createElement('div');d.setAttribute('role','dialog');d.innerHTML='<input type=file accept=.pdf>';d.firstChild.onchange=()=>got(d.firstChild.files[0]);document.body.append(d)},600)", "Indeed's own question, then a file": "//ask\nconst i=document.createElement('input');i.type='file';i.onchange=()=>got(i.files[0]);i.click()", "Indeed's own question, deaf to us": "//ask deaf\nconst i=document.createElement('input');i.type='file';i.onchange=()=>got(i.files[0]);i.click()", "Indeed's own question, deaf to us, Cancel": "//ask deaf no", "a menu we don't know": "" };
(async () => {
  const b = await chromium.launch({ channel: "msedge", args: ["--host-resolver-rules=MAP * 127.0.0.1:1"] }), p = await b.newPage();
  let bad = 0, chooser = 0;
  p.on("filechooser", () => chooser++);
  await p.route("**/*", (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>${hit}` }) : r.abort()));
  for (const [name, js] of Object.entries(WAYS)) {
    await p.goto("about:blank"); await p.goto("https://profile.indeed.com/");
    await p.evaluate((js) => {
      window.log = []; window.got = (f) => { window.sent = [f.name, f.size, f.type]; };
      const dots = [...document.querySelectorAll('button[aria-label="Open resume options"]')];
      if (!js) for (const x of document.querySelectorAll('[role="option"]')) if (/^Replace/.test(x.textContent)) x.remove();
      dots.forEach((d, n) => {
        const list = document.getElementById(d.getAttribute("aria-controls"));
        d.addEventListener("click", () => { log.push(`dots${n}`); setTimeout(() => { if (list) for (const x of [list, ...list.querySelectorAll("*")]) x.style.display = ""; }, 250); });
        for (const x of list?.querySelectorAll('[role="option"]') || []) x.addEventListener("click", () => { log.push(x.textContent); if (!/^Replace/.test(x.textContent)) return;
          if (!js.startsWith("//ask")) return (0, eval)(js);
          const w = document.createElement("div"); // the box Indeed really shows (recorded 2027-01-02)
          w.innerHTML = '<div role="dialog" aria-modal="true"><h4>Replace your resume?</h4><div>This will delete your current resume. Past job applications will not be affected.</div><button type="button" id="yes"><div>Replace resume</div></button><button type="button" id="no"><div>Cancel</div></button></div>';
          document.body.append(w);
          w.querySelector("#yes").onclick = (e) => { log.push(`yes ${e.isTrusted}`); if (js.startsWith("//ask deaf") && !e.isTrusted) return; w.remove(); (0, eval)(js); };
          w.querySelector("#no").onclick = () => w.remove(); });
      });
      window.lists = dots.map((d) => !!document.getElementById(d.getAttribute("aria-controls")));
    }, js);
    const see = await p.evaluate(({ s }) => (0, eval)(s)(), { s: source("resumeMenu") });
    const r = await p.evaluate(({ s, f }) => (0, eval)(s)(f), { s: source("replaceResume"), f: { name: "New resume.pdf", mime: "application/pdf", b64: Buffer.from("%PDF-1.4 x").toString("base64") } });
    let after = "";
    if (js.startsWith("//ask")) {
      await p.waitForTimeout(js.startsWith("//ask deaf") ? 3600 : 300);
      const red = await p.evaluate(() => !!document.querySelector("#yes")?.style.outline.includes("solid"));
      if (js.startsWith("//ask deaf")) await p.click(js === "//ask deaf no" ? "#no" : "#yes");
      await p.waitForTimeout(700);
      after = `${r.at} ${red} ${await p.evaluate(() => window.applyalterResume.at)}`;
    }
    const end = await p.evaluate(() => ({ lists, sent: window.sent, log, native: HTMLInputElement.prototype.click.toString().includes("native code") }));
    const ok = see.at === "ready" && /\.pdf$/.test(see.old) && end.native && !end.log.includes("Delete") && (js === "//ask deaf no" ? after === "ask true closed" && !end.sent : js.startsWith("//ask") ? after === `ask ${js.startsWith("//ask deaf")} put` && end.sent?.[0] === "New resume.pdf" && end.log.includes(`yes ${js.startsWith("//ask deaf")}`) : js ? r.at === "put" && end.sent?.[0] === "New resume.pdf" && end.sent[1] === 10 : r.at === "nomenu" && !end.sent);
    if (!ok) bad++;
    console.log(ok ? "ok  " : "BAD ", name, "|", see.at, "|", JSON.stringify(r), after, "|", JSON.stringify(end));
  }
  // the page after it, "Review your resume" (recorded): "Save resume" is pressed by us, never "Choose a different resume"; the red line when that did nothing
  const rev = fs.readdirSync(ALL).flatMap((d) => (fs.existsSync(path.join(ALL, d, "index.jsonl")) ? fs.readFileSync(path.join(ALL, d, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((p) => /indeed\.com\/document\/review/.test(p.url)).map((p) => fs.readFileSync(path.join(ALL, d, `${p.name}.html`), "utf8")) : [])).filter((h) => h.includes("Save resume")).pop();
  if (!rev) console.log("no review page recorded");
  else {
    await p.unroute("**/*");
    await p.route("**/*", (r) => (r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>${rev}` }) : r.abort()));
    await p.goto("about:blank"); await p.goto("https://profile.indeed.com/document/review");
    await p.evaluate(() => { window.log = []; document.addEventListener("click", (e) => { const b = e.target.closest("button, a, [role=button]"); if (b) { log.push(b.textContent.trim()); e.preventDefault(); } }, true); });
    const said = [];
    for (let i = 0; i < 3; i++) { said.push(await p.evaluate((s) => (0, eval)(s)(), source("saveReview"))); await p.waitForTimeout(5100); }
    const end = await p.evaluate(() => ({ log, red: [...document.querySelectorAll("button")].filter((x) => x.style.outline).map((x) => x.textContent.trim()) }));
    const ok = said.join() === "wait,wait,ask" && end.log.join() === "Save resume,Save resume" && end.red.join() === "Save resume";
    if (!ok) bad++;
    console.log(ok ? "ok  " : "BAD ", "the review page |", said.join(), JSON.stringify(end));
  }
  console.log(chooser ? `${chooser} file windows opened: BAD` : "no file window was opened", bad ? `${bad} BAD` : "all right");
  await b.close(); process.exit(bad || chooser ? 1 : 0);
})();
