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
  return { w, $, wait: (ms) => { now += ms; }, press: (el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, composed: true })), green: (el) => /outline: 3px/.test(el.getAttribute("style") || ""),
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
{ // a skill: LinkedIn's own name is picked from its list, Save gets the green line; the next skill starts anew on the same page
  const p = page(dialog("Add skill", `<label for="k">Skill*</label><input id="k" placeholder="Skill (ex: Project Management)"><ul role="listbox" hidden><li role="option">TypeScript</li><li role="option">Type</li></ul>`));
  p.look({ key: "skill0", kind: "skill", text: "TypeScript", fill: true });
  p.$("ul").hidden = false;
  const x = { key: "skill0", kind: "skill", text: "TypeScript", fill: true };
  for (let n = 0; n < 4; n++) assert.equal(p.look(x).pick, undefined);
  assert.deepEqual([p.$("#k").value, p.w.pressed, p.green(p.$("#s"))], ["TypeScript", ["TypeScript"], true]);
  for (let n = 0; n < 4; n++) { p.wait(2500); p.look(x); }
  assert.equal(p.w.pressed.length, 2, "the list doesn't answer to us: twice, then the user's turn");
  assert.deepEqual([p.look(x).pick, p.green(p.$("li")), p.green(p.$("#s"))], ["TypeScript", true, false]);
  p.$("ul").hidden = true;
  assert.equal(p.look({ key: "skill0", kind: "skill", text: "TypeScript", fill: true }).pick, undefined);
  assert.deepEqual([p.green(p.$("li")), p.green(p.$("#s"))], [false, true]);
  p.press(p.$("#s"));
  assert.equal(p.look({ key: "skill1", kind: "skill", text: "Next.js", fill: true }).pressed, false);
  assert.equal(p.$("#k").value, "Next.js");
}
{ // a skill that stands there already is never added again, also when LinkedIn's list comes late; its "no" is no "saved" (real site, 2027-01-02)
  const x = { key: "skill0", kind: "skill", text: "React.js", fill: true, open: true }, url = "https://www.linkedin.com/in/aarav/details/skills/";
  const list = `<main><h2>Skills</h2><button id="p" aria-label="Add a skill"></button><div id="l"></div></main><div id="o"></div><div id="t"></div>`;
  const box = dialog("Add skill", `<label for="k">Skill*</label><input id="k"><button>Git +</button>`);
  const p = page(list, url);
  assert.deepEqual([p.look(x).at, p.w.pressed.length], ["page", 0], "the page is still coming: no + yet");
  p.$("#l").innerHTML = "<p><span>React</span></p><p>Node.js</p>";
  assert.equal(p.look(x).at, "there");
  assert.equal(p.w.pressed.length, 0);
  const q = page(list, url), g = { ...x, text: "Git" };
  q.look(g); q.wait(5000); q.look(g);
  assert.deepEqual(q.w.pressed, ["p"]);
  q.$("#o").innerHTML = box;
  assert.equal(q.look(g).filled, true);
  q.press(q.$("#s"));
  q.$("#k").disabled = true;
  assert.deepEqual([q.look(g).at, q.look(g).pressed], ["form", true], "being sent is not saved");
  q.$("#k").disabled = false;
  q.$("#t").innerHTML = "<p>This skill is already on your profile</p>";
  assert.equal(q.look(g).at, "there");
  const h = { ...g, key: "skill1", text: "Redux" }; // the old "no" is still on the screen: it isn't about the next one
  q.look(h);
  q.press(q.$("#s"));
  assert.equal(q.look(h).at, "form");
  q.$("#o").innerHTML = "";
  assert.equal(q.look(h).at, "form", "closed: it has to appear first");
  q.$("#l").innerHTML = "<p>Redux</p>";
  assert.deepEqual(q.look(h), { at: "saved", sure: true });
}
{ // "Your skill has been added": saved, on to the next with "Add more skills"; closed after the last one. Its button may be the old Save button (real site, 2027-01-02)
  const x = { key: "skill0", kind: "skill", text: "Git", fill: true, open: true }, url = "https://www.linkedin.com/in/aarav/details/skills/";
  const p = page(`<main><h2>Skills</h2><p>React</p></main><div id="o">${dialog("Add skill", `<label for="k">Skill*</label><input id="k">`)}</div>`, url);
  const thanks = () => { const b = p.$("#s"); b.id = "more"; b.textContent = "Add more skills"; p.$("#k").parentElement.insertAdjacentHTML("beforeend", `<h2>Your skill has been added</h2><button id="no">No thanks</button>`); p.$("#k").remove(); };
  p.look(x);
  p.press(p.$("#s"));
  thanks();
  assert.deepEqual(p.look(x), { at: "saved", sure: true });
  assert.ok(!p.w.pressed.includes("no"));
  const y = { ...x, key: "skill1", text: "Redux", last: true };
  assert.equal(p.look(y).at, "page");
  assert.deepEqual(p.w.pressed, ["more"], "the next one, without waiting");
  p.$("#o").innerHTML = dialog("Add skill", `<label for="k">Skill*</label><input id="k">`);
  p.look(y);
  p.press(p.$("#s"));
  thanks();
  assert.deepEqual(p.look(y), { at: "saved", sure: true });
  assert.deepEqual(p.w.pressed, ["more", "no"]);
}
{ // LinkedIn's list of skills: the + is pressed for them, twice at most, then it gets the green line; found by its name, its link or its icon; an address that doesn't exist is said
  const at = (b) => { const p = page(`<header><a href="/in/me/details/skills/edit/forms/new/">x</a></header><main>${b}</main>`, "https://www.linkedin.com/in/aarav/details/skills/"); p.$("main").addEventListener("click", (e) => e.preventDefault()); const x = { key: "skill0", kind: "skill", text: "Go", fill: true, open: true }; const first = p.look(x).press; for (let n = 0; n < 4; n++) { p.wait(6000); p.look(x); } return [first, p.w.pressed.length, p.look(x).press, p.$("#p") && p.green(p.$("#p"))]; };
  assert.deepEqual(at(`<h2>Skills</h2><button aria-label="Add a skill" id="p"></button>`), [undefined, 2, true, true]);
  assert.deepEqual(at(`<h2>Skills</h2><a id="p" href="/in/aarav/details/skills/edit/forms/new/?x=1"></a>`), [undefined, 2, true, true]);
  assert.deepEqual(at(`<div><div><h2>Skills</h2></div><div><button aria-label="Back"></button><button id="p"><svg id="add-medium"></svg></button></div></div>`), [undefined, 2, true, true]);
  assert.deepEqual(at(`<h2>Skills</h2><button>Endorse</button>`), [undefined, 0, undefined, null]);
  assert.deepEqual(page("<h1>This page doesn\u2019t exist</h1>").look({ kind: "skill", open: true }), { at: "missing" });
  const p = page(`<main><h1>Aarav</h1><button id="p" aria-label="Edit intro"></button></main>`);
  assert.equal(p.look({ kind: "headline", text: "x", fill: true, open: true }).at, "page");
  assert.deepEqual(p.w.pressed, ["p"]);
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
  assert.deepEqual(p.w.pressed, ["pen"]);
  let r;
  for (let n = 0; n < 60 && !r?.filled; n++) {
    p.wait(400); r = p.look(x);
  }
  assert.equal(r.filled, true);
  assert.deepEqual([...p.$("#chips").children].map((c) => c.textContent), ["React", "TypeScript", "Next.js"]);
  assert.equal(p.$("#i").value, "");
  assert.match(p.$("#s").getAttribute("style"), /outline/);
}
{ // the key skills as they stand in the user's Naukri (2027-01-02): chips with their × inside, its own suggestions with a +, a list that opens on a key
  const p = page(`<div id="o" class="lightbox profileEditDrawer keySkillsEdit"><h2>Key skills</h2><p>Skills</p><div id="chips"><span class="chip">React Js<i>crossOneTheme</i></span><span class="chip">MongoDB<i>crossOneTheme</i></span></div><input id="i" placeholder="Add skills"><ul id="l" class="suggesstedValues"></ul><p>Or you can select from the suggested set of skills</p><div id="more"><span class="chip" id="gq">GraphQL <i>+</i></span><span class="chip" id="koa">Koa <i>+</i></span></div><button>Cancel</button><button id="s">Save</button></div>`, "https://www.naukri.com/mnjuser/profile");
  const i = p.$("#i"), add = (t) => p.$("#chips").insertAdjacentHTML("beforeend", `<span class="chip">${t}<i>crossOneTheme</i></span>`);
  p.$("#gq").addEventListener("click", () => { add("GraphQL"); p.$("#gq").remove(); });
  i.addEventListener("keyup", (e) => { if (e.key !== "Enter") p.$("#l").innerHTML = "TypeScript".startsWith(i.value) && i.value ? "<li>TypeScript</li>" : ""; });
  i.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.keyCode === 13 && i.value) { add(i.value); i.value = ""; p.$("#l").innerHTML = ""; } });
  p.$("#l").addEventListener("click", (e) => { add(e.target.textContent); i.value = ""; p.$("#l").innerHTML = ""; });
  let r, n = 0;
  for (; n < 80 && !r?.filled; n++) { p.wait(250); r = p.look({ key: "nskills", kind: "nskills", list: ["MongoDB", "TypeScript", "GraphQL", "REST APIs"], fill: true, open: true }); }
  assert.deepEqual([...p.$("#chips").children].map((c) => c.firstChild.data), ["React Js", "MongoDB", "TypeScript", "GraphQL", "REST APIs"]);
  assert.ok(n * 250 < 6000, `four skills took ${n * 250} ms`);
  assert.ok(!p.w.pressed.includes("koa") && !p.w.pressed.includes("s"));
}
{ // the notice period is a choice; "More than 3 Months" is not "3 Months"
  const p = page(`<div id="o" class="lightbox"><h2>Basic details</h2><p>Notice period</p><span class="chip">1 Month</span><span class="chip">More than 3 Months</span><span class="chip" id="three">3 Months</span><button id="s">Save</button></div>`, "https://www.naukri.com/mnjuser/profile");
  const x = { kind: "notice", text: "3 Months", fill: true };
  assert.equal(p.look(x).filled, true);
  assert.deepEqual(p.w.pressed, ["three"]);
  assert.deepEqual([p.green(p.$("#three")), p.green(p.$("#s"))], [false, true]);
}
{ // log-in pages, and a page without a box
  assert.deepEqual(page("<form></form>", "https://www.linkedin.com/login").look({ kind: "headline" }), { at: "login" });
  assert.deepEqual(page("<form></form>", "https://www.naukri.com/nlogin/login?URL=x").look({ kind: "nskills" }), { at: "login" });
  assert.deepEqual(page("<main>Hi</main>").look({ kind: "headline", fill: true }), { at: "page" });
}

{ // Naukri's advert after a Save (the user's page, 2027-01-02): its × is pressed, "Explore now" never; a window to fill in is left alone
  const f = src.slice(src.indexOf("function closeAd("), src.indexOf("\n}\n", src.indexOf("function closeAd(")) + 2);
  const run = (html, click = true) => {
    const w = new JSDOM(`<body>${html}</body>`, { url: "https://www.naukri.com/mnjuser/profile", runScripts: "outside-only", pretendToBeVisual: true }).window, pressed = [];
    w.Element.prototype.getClientRects = () => [1];
    w.Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, right: 500, bottom: 500, width: 200, height: 200 });
    w.document.addEventListener("click", (e) => { pressed.push(e.target.id); if (click && e.target.id === "x") w.document.querySelector("#ad").remove(); });
    let t = 1e6; w.Date.now = () => (t += 1000);
    const ad = w.eval(`(${f})`);
    return { said: [ad(), ad(), ad(), ad(), ad()], pressed };
  };
  const AD = (x) => `<div id="ad" class="lightbox"><p>Profile updated successfully</p>${x}<h2>Power up your profile with Pro</h2><p>Get hired faster with Pro</p><button id="go">Explore now</button></div>`;
  assert.deepEqual(run(`<main>Key skills</main>${AD('<span id="x" class="crossIcon"></span>')}`), { said: ["closing", "", "", "", ""], pressed: ["x"] });
  const no = run(AD(""));
  assert.deepEqual([no.said.at(-1), no.pressed], ["stuck", []]);
  assert.deepEqual(run(AD('<span id="x" class="crossIcon"></span><input>')).pressed, []);
  assert.deepEqual(run("<main><button>Explore now</button></main>"), { said: ["", "", "", "", ""], pressed: [] });
}

{ // only looking at the About: nothing is put in, and words that come after the box are seen
  const p = page(`<div role="dialog"><h2>Edit about</h2><label for="t">About</label><textarea id="t"></textarea><button id="s">Save</button></div>`, "https://www.linkedin.com/in/aarav/edit/forms/summary/new/");
  const x = { key: "about-look", kind: "about", text: "", list: [], fill: false };
  assert.equal(p.look(x).had, "");
  p.$("#t").value = "I build web apps.";
  const r = p.look(x);
  assert.deepEqual([r.at, r.had, r.filled, p.$("#t").value], ["form", "I build web apps.", false, "I build web apps."]);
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
