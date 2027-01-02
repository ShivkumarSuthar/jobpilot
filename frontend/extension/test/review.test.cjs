/* The check before Submit (applyForm "review"): it must say what is really on the page, name what is empty, and mark
   only what deserves a second look. Run: node extension/test/review.test.cjs */
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");

const harness = fs.readFileSync(path.join(__dirname, "autofill.test.cjs"), "utf8");
const { PROFILE, HISTORY } = new Function(`${harness.slice(harness.indexOf("const PROFILE"), harness.indexOf("const panel ="))}; return { PROFILE, HISTORY };`)();
const panel = fs.readFileSync(path.join(__dirname, "..", "panel.js"), "utf8").replace(/\r\n/g, "\n");
const start = panel.indexOf("async function applyForm(");
const src = panel.slice(start, panel.indexOf("\n}\n", start) + 3);

function open(html, url = "https://jobs.example/apply") {
  const w = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url }).window;
  for (const [k, n] of [["offsetWidth", 100], ["offsetHeight", 20]]) Object.defineProperty(w.HTMLElement.prototype, k, { get() { return this.closest("[hidden]") ? 0 : n; } });
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const sent = [];
  w.chrome = { runtime: { sendMessage: (m) => void sent.push(m) } };
  if (!w.CSS) w.CSS = { escape: (s) => String(s).replace(/[^\w-]/g, (c) => "\\" + c) };
  w.DataTransfer = class { constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; } };
  w.DragEvent = class extends w.Event { constructor(type, o = {}) { super(type, o); this.dataTransfer = o.dataTransfer; } };
  Object.defineProperty(w.HTMLInputElement.prototype, "files", { configurable: true, get() { return this._files || []; }, set(v) { this._files = v; } });
  w.eval(`${src}; window.__applyForm = applyForm;`);
  const payload = { profile: PROFILE, history: HISTORY, appId: 1, jobId: 1, file: { name: "r.pdf", b64: "JVBERi0xLjQ=" } };
  return { w, sent, d: w.document, fill: () => w.__applyForm("fill", payload), answer: (answers) => w.__applyForm("answer", { answers }), review: async () => JSON.parse(JSON.stringify(await w.__applyForm("review", { profile: PROFILE, history: HISTORY }))) };
}
const row = (r, label) => r.rows.find((x) => x.label === label);

const FORM = `<form>
  <label for="n">Full name *</label><input id="n" name="n" type="text" required>
  <label for="e">Email *</label><input id="e" name="e" type="email" required>
  <label for="p">Phone</label><input id="p" name="p" type="tel">
  <label for="c">Current CTC</label><input id="c" name="c" type="text">
  <label for="x">Expected CTC (in LPA)</label><input id="x" name="x" type="text">
  <label for="w">Why do you want to work here? *</label><textarea id="w" name="w" required></textarea>
  <label for="s">Which team interests you? *</label><select id="s" name="s" required><option value="">Select</option><option value="1">Platform</option></select>
  <label for="t">Your favourite book</label><input id="t" name="t" type="text">
  <label for="pw">Password</label><input id="pw" type="password" value="secret">
  <fieldset><legend>Do you like tea?</legend><label><input type="radio" name="tea" value="y">Yes</label><label><input type="radio" name="tea" value="n">No</label></fieldset>
  <input type="submit" value="Submit application">
</form>`;

(async () => {
  // ---- plain form: values, empties, reasons
  const f = open(FORM);
  await f.fill();
  let r = await f.review();
  assert.ok(r.found);
  assert.equal(row(r, "Full name").value, "Asha Verma");
  assert.equal(row(r, "Full name").how, "profile");
  assert.equal(row(r, "Full name").look, "");
  assert.equal(row(r, "Phone").look, "");
  assert.match(row(r, "Current CTC").look, /Lakhs or full rupees/);
  assert.equal(row(r, "Expected CTC (in LPA)").look, "", "the unit is asked: nothing to doubt");
  assert.deepEqual(r.empty.map((x) => x.label), ["Why do you want to work here?", "Which team interests you?"]);
  assert.deepEqual(r.optional.map((x) => x.label).sort(), ["Do you like tea?", "Your favourite book"]);
  assert.ok(!JSON.stringify(r).includes("secret") && !JSON.stringify(r).includes("Submit application"), "never a password or a button");

  // ---- what changes on the page changes in the review
  await f.answer([{ ref: r.empty[0].ref, answer: "Because I build things.", source: "ai" }]);
  f.d.getElementById("s").value = "1";
  f.d.getElementById("e").value = "other@example.com"; // the site (or a slip) changed it
  f.d.querySelector('input[name="tea"][value="n"]').checked = true;
  r = await f.review();
  assert.deepEqual(r.empty, []);
  assert.match(row(r, "Why do you want to work here?").look, /AI/);
  assert.equal(row(r, "Which team interests you?").value, "Platform");
  assert.equal(row(r, "Which team interests you?").how, "page");
  assert.equal(row(r, "Email").look, "Your profile says asha@example.com");
  assert.equal(row(r, "Do you like tea?").value, "No");
  f.d.getElementById("e").value = "not an address";
  r = await f.review();
  assert.match(row(r, "Email").look, /doesn't accept/);
  // filling again after a review still reports what is missing
  f.d.getElementById("s").value = "";
  const again = await f.fill();
  assert.ok(again.questions.some((q) => /Which team/.test(q.question)));

  // ---- answered in the panel (jobpage.js): what can be picked is known, a full box is overwritten, and it is then the user's
  const u = open(FORM);
  await u.fill();
  const ur = await u.review();
  const team = ur.empty.find((x) => /Which team/.test(x.label)), why = ur.empty.find((x) => /Why do you/.test(x.label));
  assert.deepEqual([team.kind, team.options, why.kind], ["choice", ["Platform"], "textarea"]);
  assert.equal(row(ur, "Current CTC").kind, "text", "something to look at can be corrected in the panel");
  assert.equal(row(ur, "Full name").kind, undefined);
  await u.answer([{ ref: team.ref, answer: "Platform", source: "user" }, { ref: why.ref, answer: "I like it.", source: "user" }, { ref: row(ur, "Current CTC").ref, answer: "1200000", source: "user" }]);
  assert.deepEqual(["s", "w", "c"].map((id) => u.d.getElementById(id).value), ["1", "I like it.", "1200000"]);
  await u.fill();
  assert.equal(u.d.getElementById("c").value, "1200000", "Fill again leaves the user's own answer");
  assert.equal(row(await u.review(), "Why do you want to work here?").look, "");

  // ---- a resume made after the first fill replaces ours in the box; one the user picked stays
  const g = open('<form><label>Full name<input name="n" type="text"></label><label>Email<input name="e" type="email"></label><label>Resume<input type="file" name="resume"></label></form>');
  const put = (name, b64) => g.w.__applyForm("fill", { profile: PROFILE, history: HISTORY, appId: 1, jobId: 1, file: { name, b64 } });
  const box = g.d.querySelector("input[type=file]");
  assert.equal((await put("Asha_Resume.pdf", "AAAA")).attached, true);
  assert.equal((await put("Asha_Acme.pdf", "AAAA")).attached, true);
  assert.equal(box.files[0].name, "Asha_Acme.pdf");
  await put("Asha_Acme.pdf", "AAAABBBB");
  assert.equal(box.files[0].size, 6, "same name, made anew");
  box.files = [new g.w.File(["x"], "My own.pdf")];
  assert.equal((await put("Asha_Other.pdf", "AAAA")).attached, false);
  assert.equal(box.files[0].name, "My own.pdf");
  assert.equal((await g.review()).rows.find((x) => x.file === "resume").value, "My own.pdf");

  // ---- steps in a dialog, plain and inside a web component: next step seen, Submit seen, the page behind left alone
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const name of ["dialog-steps.html", "dialog-shadow.html"]) {
    const p = open(fs.readFileSync(path.join(__dirname, "forms", name), "utf8"), "https://www.linkedin.com/jobs/view/123/");
    await p.fill();
    const inner = p.d.getElementById("outlet")?.shadowRoot || p.d;
    const form = inner.querySelector("[role=dialog] form");
    p.d.querySelector("main").insertAdjacentHTML("beforeend", '<label>City<input name="late"></label>');
    await pause(900);
    assert.equal(p.sent.filter((m) => m.type === "applyalter-step").length, 0, `${name}: a new box on the page behind is not a step`);
    form.innerHTML = '<label for="a1">Expected CTC (LPA)</label><input id="a1" type="text"><label for="a2">Why us?</label><textarea id="a2"></textarea><button type="button" id="go">Submit application</button>';
    await pause(900);
    assert.equal(p.sent.filter((m) => m.type === "applyalter-step").length, 1, `${name}: the next step`);
    await p.fill();
    assert.equal(inner.getElementById("a1").value, "16");
    assert.deepEqual((await p.review()).optional.map((x) => x.label), ["Why us?"]);
    inner.getElementById("a2").value = "Because";
    inner.getElementById("go").click();
    form.innerHTML = "<p>Your application was sent to Acme</p>";
    await pause(1200);
    assert.ok(p.sent.some((m) => m.type === "applyalter-submit" && m.state === "confirmed"), `${name}: sent`);
    assert.ok(p.sent.some((m) => m.type === "applyalter-answers" && m.answers.some((x) => x.answer === "Because")), `${name}: answer kept`);
    inner.querySelector("[role=dialog]").remove();
    const closed = await p.fill();
    assert.equal(closed.found, false);
    assert.equal(p.d.querySelector("[name=pagecity]").value + p.d.querySelector("[name=late]").value, "", `${name}: nothing written on the page itself`);
    p.w.close();
  }

  // ---- the site's job search is left alone, and nothing is filled on Naukri (its questions are a chat)
  const LOOK = '<header><input name="loc" placeholder="Enter location"></header><form class="job-search"><label>City<input name="where"></label></form>';
  const own = '<form id="ap"><label>Full name<input name="n"></label><label>Email<input type="email" name="e"></label><label>City<input name="mine"></label></form>';
  const val = (p, n) => p.d.querySelector(`[name="${n}"]`).value;
  const s1 = open(LOOK + own);
  await s1.fill();
  assert.deepEqual([val(s1, "loc"), val(s1, "where"), val(s1, "mine")], ["", "", "Pune"]);
  const s3 = open('<form id="jobs" action="/search#results"></form><table><tr id="search-results-filter"><td><input name="facility" aria-label="City"></td></tr><tr><td><label for="lo">Location</label><input id="lo" name="location" form="jobs"></td></tr></table>' + own);
  await s3.fill();
  assert.deepEqual([val(s3, "location"), val(s3, "facility"), val(s3, "mine")], ["", "", "Pune"]);
  // Taleo (labels copied from its live register page): ". Required" is not part of the name
  const tl = (id, name) => `<label for="${id}" title="The field ${name} is mandatory."><img alt="">${name}<span class="hidden-audible">.&nbsp;</span><span class="hidden-audible">Required</span></label><input id="${id}" name="${id}">`;
  const ta = open(tl("x-userName", "User Name") + tl("x-n", "Name") + tl("x-email", "Email Address") + tl("x-c", "Country/Region of Residence"));
  await ta.fill();
  assert.deepEqual([val(ta, "x-n"), val(ta, "x-email"), val(ta, "x-c")], ["Asha Verma", "asha@example.com", "India"]);
  assert.deepEqual((await ta.review()).empty.map((x) => x.label), ["User Name"]);
  const s2 = open(LOOK + own, "https://www.naukri.com/job-listings-dev-1");
  assert.equal((await s2.fill()).found, false);
  assert.equal(val(s2, "n") + val(s2, "mine"), "");

  // ---- Ashby: the empty yes/no question goes by its real name, and an answer presses its button
  const as = open(fs.readFileSync(path.join(__dirname, "forms", "ashby.html"), "utf8"), "https://jobs.ashbyhq.com/acme/1/application");
  const asked = (await as.fill()).questions.find((q) => /relatives/.test(q.question));
  assert.deepEqual([asked.required, asked.kind, [...asked.options].join()], [true, "radio", "Yes,No"]);
  assert.ok((await as.review()).empty.some((x) => x.label === "Do you have any relatives currently employed here?"));
  await as.answer([{ ref: asked.ref, answer: "No", source: "memory" }]);
  assert.equal(row(await as.review(), "Do you have any relatives currently employed here?").value, "No");

  // ---- a form that only complains afterwards (dexaminds.com, 2026-12-27): the AI answer is cut to whole sentences that fit
  const MSG = '<form><div><label for="name">Full Name *</label><input id="name" name="name" autocomplete="name"></div><div><label for="em">Email Address *</label><input id="em" name="em" type="email"></div><div><label for="message">Why are you interested in this role? *</label><textarea id="message" name="message"></textarea><p id="bad"></p></div><div><label for="b2">About you</label><textarea id="b2" name="b2"></textarea><p>0/400</p></div></form><script>message.addEventListener("input",()=>{bad.textContent=message.value.length>100?"Message is too long":""})</script>';
  const dx = open(MSG);
  const dq = (await dx.fill()).questions;
  assert.equal(dq.find((q) => q.question === "About you").max_chars, 400);
  await dx.answer([{ ref: dq.find((q) => /interested/.test(q.question)).ref, answer: "I build React apps every day. I like your product a lot. ".repeat(4).trim(), source: "ai" }]);
  assert.equal(val(dx, "message"), "I build React apps every day. I like your product a lot. I build React apps every day.");
  dx.d.getElementById("message").value = "x".repeat(200);
  dx.d.getElementById("bad").textContent = "Message is too long";
  assert.equal(row(await dx.review(), "Why are you interested in this role?").look, "Too long for this form: shorten it");
  // ---- an empty profile is named as the reason
  const none = open(MSG);
  const bare = JSON.parse(JSON.stringify(await none.w.__applyForm("review", { profile: { city: "Pune" }, history: null })));
  assert.deepEqual(bare.empty.map((x) => [x.label, !!x.lacks]), [["Full Name", true], ["Email Address", true], ["Why are you interested in this role?", false]]);

  // ---- every fixture: the review reads the page without changing it and shows every box we filled
  const dir = path.join(__dirname, "forms");
  const problems = [];
  for (const name of fs.readdirSync(dir).filter((x) => x.endsWith(".html"))) {
    const p = open(fs.readFileSync(path.join(dir, name), "utf8"));
    await p.fill();
    const values = () => [...p.d.querySelectorAll("input, select, textarea")].map((el) => (/radio|checkbox/.test(el.type) ? el.checked : el.value)).join("|");
    const before = values();
    const got = await p.review();
    if (values() !== before) problems.push(`${name}: the review changed the form`);
    const shown = got.rows.map((x) => x.value.toLowerCase()).join(" | ");
    for (const el of p.d.querySelectorAll('input[data-applyalter]:not([type=radio]):not([type=checkbox]):not([type=file]), select[data-applyalter]')) {
      const v = (el.tagName === "SELECT" ? el.selectedOptions[0]?.textContent || "" : el.value).replace(/\s+/g, " ").trim();
      if (v && !/country ?code/i.test(`${el.name} ${el.labels?.[0]?.textContent || ""}`) && !shown.includes(v.toLowerCase().slice(0, 100))) problems.push(`${name}: "${v}" is on the form, not in the review`);
    }
    for (const x of got.rows) if (x.look && !/Lakhs or full|doesn't accept/.test(x.look)) problems.push(`${name}: ${x.label} = ${x.value}: ${x.look}`);
    if (process.env.V) console.log(name, JSON.stringify(got, null, 1));
    p.w.close();
  }
  console.log(problems.length ? problems.join("\n") : "Review: all right");
  process.exit(problems.length ? 1 : 0); // the pages' watchers would keep it running
})().catch((e) => { console.error(e); process.exit(1); });
