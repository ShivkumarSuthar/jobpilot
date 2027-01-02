/* "Update your profile" (profile.js): what the page function finds, fills, marks and sees on LinkedIn's and Naukri's edit boxes, that
   it never presses Save, and when the popup comes. The pages here are written from memory, not copied from the real sites.
     node extension/test/profile.test.cjs */
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_DIR || "jsdom");

const src = fs.readFileSync(path.join(__dirname, "..", "profile.js"), "utf8").replace(/\r\n/g, "\n");
const share = fs.readFileSync(path.join(__dirname, "..", "share.js"), "utf8");
const step = src.slice(src.indexOf("function profileStep("));
const LI = "https://www.linkedin.com/in/aarav/edit/intro/";
const dialog = (title, inner) => `<main><h1>Aarav Sharma</h1><button>Save</button></main><div role="dialog"><h2>${title}</h2>${inner}<footer><button id="x">Cancel</button><button id="s"><span>Save</span></button></footer></div>`;
function page(body, url = LI) {
  const w = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only" }).window;
  w.Element.prototype.getClientRects = function () { return this.closest("[hidden]") ? [] : [1]; };
  w.pressed = [];
  const click = w.HTMLElement.prototype.click;
  w.HTMLElement.prototype.click = function () { w.pressed.push(this.id || this.textContent.trim()); click.call(this); };
  Object.defineProperty(w.document, "readyState", { value: "complete" });
  let now = Date.now();
  w.Date.now = () => now;
  const f = w.eval(`(${step})`);
  const $ = (s) => w.document.querySelector(s);
  return { w, $, wait: (ms) => { now += ms; }, press: (el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, composed: true })),
    look: (x) => { const r = f({ key: "k", kind: "", text: "", list: [], fill: false, open: false, ...x }); assert.ok(!w.pressed.includes("s"), "Save is never pressed by us"); return r && JSON.parse(JSON.stringify(r)); } };
}
const intro = dialog("Edit intro", `<label for="f">First name*</label><input id="f" value="Aarav"><label for="h">Headline*</label><input id="h" value="Engineer at Technosys">`);

{ // the headline: read first, filled once, the user's own changes stay, Save is seen
  const p = page(intro), x = { kind: "headline", text: "Frontend Developer | React | 3 years" };
  assert.deepEqual(p.look(x), { at: "form", had: "Engineer at Technosys", filled: false, pressed: false, covered: false });
  assert.equal(p.$("#s").style.outline, "", "no green line before it is filled");
  assert.equal(p.look({ ...x, fill: true }).filled, true);
  assert.deepEqual([p.$("#h").value, p.$("#f").value], [x.text, "Aarav"]);
  assert.match(p.$("#s").getAttribute("style"), /outline/);
  assert.equal(p.$("main button").getAttribute("style"), null, "another Save on the page isn't it");
  p.$("#h").value = "My own words";
  p.look({ ...x, fill: true });
  assert.equal(p.$("#h").value, "My own words");
  p.press(p.$("#s span"));
  assert.equal(p.look({ ...x, fill: true }).pressed, true);
  p.wait(9000);
  assert.equal(p.look({ ...x, fill: true }).pressed, false, "still open: LinkedIn refused something");
  p.press(p.$("#s span"));
  p.$("[role=dialog]").remove();
  assert.deepEqual(p.look({ ...x, fill: true }), { at: "saved" });
}
{ // the page puts its own text back while it is still loading
  const p = page(intro), x = { kind: "headline", text: "New", fill: true };
  p.look(x);
  p.$("#h").value = "Engineer at Technosys";
  p.wait(400); p.look(x);
  assert.equal(p.$("#h").value, "New");
}
{ // closed with Cancel, or somebody else's Save: not saved
  const p = page(intro), x = { kind: "headline", text: "New", fill: true };
  p.look(x);
  p.press(p.$("main button"));
  p.press(p.$("#x"));
  p.$("[role=dialog]").remove();
  assert.deepEqual(p.look(x), { at: "closed" });
}
{ // About: a big field without a name, an editor, and in a web component
  const x = { kind: "about", text: "I build shops.\n\nOpen to roles.", fill: true };
  const p = page(dialog("Edit about", `<p>You can write about your years of experience.</p><textarea id="a"></textarea>`));
  assert.equal(p.look(x).filled, true);
  assert.equal(p.$("#a").value, x.text);
  const e = page(dialog("About", `<div id="a" contenteditable="true" role="textbox" aria-label="About"></div>`));
  e.look(x);
  assert.equal(e.$("#a").textContent, x.text);
  const s = page(`<div id="host"></div>`);
  const root = s.$("#host").attachShadow({ mode: "open" });
  root.innerHTML = dialog("Edit about", `<textarea id="a"></textarea>`);
  assert.equal(s.look(x).filled, true);
  s.press(root.querySelector("#s"));
  root.innerHTML = "";
  assert.deepEqual(s.look(x), { at: "saved" });
}
{ // a skill: LinkedIn's own name is picked from its list; the next skill starts anew on the same page
  const p = page(dialog("Add skill", `<label for="k">Skill*</label><input id="k" placeholder="Skill (ex: Project Management)"><ul role="listbox" hidden><li role="option">TypeScript</li><li role="option">Type</li></ul>`));
  p.look({ key: "skill0", kind: "skill", text: "TypeScript", fill: true });
  p.$("ul").hidden = false;
  p.look({ key: "skill0", kind: "skill", text: "TypeScript", fill: true });
  p.look({ key: "skill0", kind: "skill", text: "TypeScript", fill: true });
  assert.deepEqual([p.$("#k").value, p.w.pressed], ["TypeScript", ["TypeScript"]]);
  p.press(p.$("#s"));
  assert.equal(p.look({ key: "skill1", kind: "skill", text: "Next.js", fill: true }).pressed, false);
  assert.equal(p.$("#k").value, "Next.js");
}
{ // Naukri: its pencil opens the box; skills go in one by one, one it doesn't know is left out
  const p = page(`<div class="card"><div class="head"><span>Key skills</span><span class="edit icon" id="pen">editOneTheme</span></div><span>React</span></div><div id="o"></div>`, "https://www.naukri.com/mnjuser/profile");
  p.$("#pen").addEventListener("click", () => {
    p.$("#o").innerHTML = `<div class="lightbox"><h2>Key skills</h2><div id="chips"><span>React</span></div><input id="i" placeholder="Add skills"><ul class="sugg" hidden></ul><button id="s">Save</button></div>`;
    const i = p.$("#i"), ul = p.$(".sugg");
    i.addEventListener("input", () => { ul.hidden = i.value !== "TypeScript"; ul.innerHTML = i.value ? `<li>${i.value}</li>` : ""; });
    ul.addEventListener("click", (e) => { p.$("#chips").insertAdjacentHTML("beforeend", `<span>${e.target.textContent}</span>`); i.value = ""; ul.hidden = true; });
    i.addEventListener("keydown", (e) => { if (e.key === "Enter" && i.value === "Next.js") { p.$("#chips").insertAdjacentHTML("beforeend", "<span>Next.js</span>"); i.value = ""; } });
  });
  const x = { key: "nskills", kind: "nskills", list: ["React", "TypeScript", "Next.js", "Zzz"], fill: true, open: true };
  assert.deepEqual(p.look(x), { at: "page" });
  let r;
  for (let n = 0; n < 60 && !r?.filled; n++) { p.wait(400); r = p.look(x); }
  assert.equal(r.filled, true);
  assert.deepEqual([...p.$("#chips").children].map((c) => c.textContent), ["React", "TypeScript", "Next.js"]);
  assert.equal(p.$("#i").value, "");
  assert.match(p.$("#s").getAttribute("style"), /outline/);
}
{ // the notice period is a choice; "More than 3 Months" is not "3 Months"
  const p = page(`<div id="o" class="lightbox"><h2>Basic details</h2><p>Notice period</p><span class="chip">1 Month</span><span class="chip">More than 3 Months</span><span class="chip" id="three">3 Months</span><button id="s">Save</button></div>`, "https://www.naukri.com/mnjuser/profile");
  assert.equal(p.look({ kind: "notice", text: "3 Months", fill: true }).filled, true);
  assert.deepEqual(p.w.pressed, ["three"]);
}
{ // log-in pages, and a page without a box
  assert.deepEqual(page("<form></form>", "https://www.linkedin.com/login").look({ kind: "headline" }), { at: "login" });
  assert.deepEqual(page("<form></form>", "https://www.naukri.com/nlogin/login?URL=x").look({ kind: "nskills" }), { at: "login" });
  assert.deepEqual(page("<main>Hi</main>").look({ kind: "headline", fill: true }), { at: "page" });
}

/* ---- when it asks */
async function due(rec, { today = "2026-12-30", days = null, wants = { role: "Dev", skills: ["React"] } } = {}) {
  const store = { applyalterProfile: { 7: rec } };
  const D = class extends Date { constructor(...a) { super(...(a.length ? a : [`${today}T10:00:00`])); } static now() { return new D().getTime(); } };
  const ctx = vm.createContext({ Date: D, chrome: { tabs: {}, storage: { session: { get: async () => ({}) }, local: { get: async () => store, set: async (x) => Object.assign(store, x) } } } });
  vm.runInContext(share, ctx);
  const r = await ctx.AA.updateDue({ id: 7 }, async (p) => (p.endsWith("freshness") ? { portals: [{ portal: "linkedin", days }] } : { headline: { text: `${wants.role} | x` }, skills: { want: wants.skills } }));
  return r && JSON.parse(JSON.stringify(r));
}
(async () => {
  const both = { linkedin: true, naukri: true }, want = { role: "Dev", skills: ["React", "SQL"] };
  assert.deepEqual(await due(undefined), both, "never asked");
  assert.equal(await due(undefined, { days: 3 }), null, "done in another browser this week");
  assert.equal(await due({ day: "2026-12-30", later: 1 }), null, "skipped today: never for each job");
  assert.equal(await due({ day: "2026-12-24", later: 1 }), null, "skipped six days ago");
  assert.deepEqual(await due({ day: "2026-12-23", later: 1 }), both, "skipped a week ago");
  assert.equal(await due({ day: "2026-12-30", later: 0 }), null, "begun today and not finished");
  assert.deepEqual(await due({ day: "2026-12-29", later: 0 }), both, "begun yesterday and not finished");
  const old = { done: "2026-12-23T09:00:00", day: "", want };
  assert.equal(await due({ ...old, done: "2026-12-24T09:00:00" }), null, "six days ago");
  assert.deepEqual(await due(old), { linkedin: false, naukri: true }, "nothing new on the resume: Naukri only");
  assert.deepEqual(await due(old, { wants: { role: "Dev", skills: ["Go"] } }), both, "a new skill");
  assert.deepEqual(await due({ ...old, left: ["about"] }), both, "something was skipped");
  assert.equal(await due({ ...old, naukri: false }), null, "nothing to do: no popup");
  console.log("profile.test: all right");
})().catch((e) => { console.error(e); process.exit(1); });
