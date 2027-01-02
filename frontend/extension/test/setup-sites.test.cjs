/* The complete setup of a job site (setup.js): what the page functions find, fill and mark on LinkedIn's, Naukri's and Indeed's boxes, that
   they never press what changes something by itself, and how one site goes from reading to the list to looking again.
   The pages here are written from memory, not copied from the real sites.     node extension/test/setup-sites.test.cjs */
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_DIR || "jsdom");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const src = read("setup.js");
const cut = (name) => { const from = src.indexOf(`function ${name}(`); return src.slice(from, src.indexOf("\n}\n", from) + 2); };
const plain = (x) => JSON.parse(JSON.stringify(x));
const BOXES = vm.runInNewContext(`${src.slice(src.indexOf("const BOXES ="), src.indexOf("const WORDS_OF"))}; BOXES`);
const LI = "https://www.linkedin.com/in/aarav/details/experience/", NA = "https://www.naukri.com/mnjuser/profile";

function page(body, url = LI, fn = "setupPage") {
  const w = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only" }).window;
  w.Element.prototype.getClientRects = function () { return this.closest("[hidden]") ? [] : [1]; };
  w.pressed = [];
  const click = w.HTMLElement.prototype.click;
  w.HTMLElement.prototype.click = function () { w.pressed.push(this.id || this.textContent.trim()); click.call(this); };
  Object.defineProperty(w.document, "readyState", { value: "complete" });
  let now = Date.now();
  w.Date.now = () => now;
  const f = w.eval(`(${cut(fn)})`);
  const $ = (s) => w.document.querySelector(s);
  const p = { w, $, wait: (ms) => { now += ms; }, press: (s) => $(s).dispatchEvent(new w.MouseEvent("click", { bubbles: true, composed: true })), green: () => [...w.document.querySelectorAll("*")].filter((el) => /outline: 3px/.test(el.getAttribute("style") || "")).map((el) => el.id || el.textContent.trim()),
    raw: (x) => { const r = f(x); return r && plain(r); },
    look: (s) => { const b = BOXES[s.id] || BOXES[s.id.replace(/\d+$/, "")]; const r = p.raw({ key: s.id, how: s.how || "", find: s.find || [], fields: s.fields || [], box: { ...b, leads: s.how === "edit" ? "" : b.leads, pen: s.how === "edit" ? b.edit || "" : b.pen, menu: s.how === "edit" ? "" : b.menu } }); assert.ok(!w.pressed.includes("s"), "Save is never pressed by us"); return r; },
    till: (s, ok, n = 80) => { let r; for (let i = 0; i < n; i++) { r = p.look(s); if (ok(r)) return r; p.wait(450); } return r; } };
  return p;
}
const dialog = (title, inner) => `<div role="dialog" id="d"><h2>${title}</h2>${inner}<button id="x">Cancel</button><button id="s">Save</button></div>`;
const opts = (list) => `<option></option>${list.map((x) => `<option>${x}</option>`).join("")}`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], YEARS = ["2018", "2019", "2020", "2021", "2022", "2023", "2024"];
const filled = (r) => r.filled;

{ // a job that isn't there: its + is ours, the form is filled, the network isn't told, Save is the user's
  const p = page(`<main><h2>Experience</h2><button id="plus" aria-label="Add a position or career break"></button><p>Engineer</p></main><div id="o"></div>`);
  p.$("#plus").addEventListener("click", () => {
    p.$("#o").innerHTML = dialog("Add experience", `<label><input type="checkbox" role="switch" id="net" checked> Notify network</label>
      <label for="t">Title*</label><input id="t"><label for="c">Company or organization*</label><input id="c" role="combobox"><ul role="listbox" id="l" hidden></ul>
      <label><input type="checkbox" id="cur"> I am currently working in this role</label>
      <fieldset><legend>Start date</legend><select id="sm">${opts(MONTHS)}</select><select id="sy">${opts(YEARS)}</select></fieldset>
      <fieldset><legend>End date</legend><select id="em">${opts(MONTHS)}</select><select id="ey">${opts(YEARS)}</select></fieldset>
      <label for="loc">Location</label><input id="loc"><label for="de">Description</label><textarea id="de"></textarea>
      <div id="sk"></div><button id="as">Add skill</button>`);
    p.$("#c").addEventListener("input", () => { const l = p.$("#l"); l.hidden = !p.$("#c").value; l.innerHTML = `<li role="option">FinPay Labs Foundation</li><li role="option">FinPay Labs · Company</li>`; for (const li of l.children) li.addEventListener("click", () => { p.$("#c").value = "FinPay Labs"; l.hidden = true; }); });
    p.$("#as").addEventListener("click", (e) => { e.preventDefault(); if (p.$("#si")) return; p.$("#sk").insertAdjacentHTML("beforeend", `<input id="si" aria-label="Skill"><ul role="listbox" id="sl"></ul>`); p.$("#si").addEventListener("input", () => { const v = p.$("#si").value; p.$("#sl").innerHTML = v ? `<li role="option">${v}</li>` : ""; p.$("#sl li")?.addEventListener("click", () => { p.$("#si").remove(); p.$("#sl").remove(); p.$("#sk").insertAdjacentHTML("beforeend", `<span class="chip">${v}</span>`); }); }); });
  });
  const s = { id: "lijob0", how: "add", fields: [{ k: "title", kind: "pick", v: "Frontend Developer", must: true }, { k: "company", kind: "pick", v: "FinPay Labs", must: true }, { k: "current", kind: "check", v: false }, { k: "start_month", kind: "choice", v: "June" }, { k: "start_year", kind: "choice", v: "2021" }, { k: "end_month", kind: "choice", v: "March" }, { k: "end_year", kind: "choice", v: "2024" }, { k: "location", kind: "pick", v: "Jaipur" }, { k: "description", kind: "text", v: "Built the checkout." }, { k: "skills", kind: "chips", v: ["React", "TypeScript"] }] };
  assert.deepEqual(p.look(s), { at: "page", press: false, covered: false });
  const r = p.till(s, filled);
  assert.deepEqual([r.filled, r.lacks, r.save], [true, [], "Save"]);
  assert.deepEqual(["t", "c", "sm", "sy", "em", "ey", "loc", "de"].map((x) => p.$(`#${x}`).value), ["Frontend Developer", "FinPay Labs", "June", "2021", "March", "2024", "Jaipur", "Built the checkout."]);
  assert.deepEqual([...p.w.document.querySelectorAll(".chip")].map((x) => x.textContent), ["React", "TypeScript"]);
  assert.equal(p.$("#net").checked, false, "nobody is told");
  assert.equal(p.$("#cur").checked, false);
  assert.deepEqual(p.green(), ["s"]);
  p.press("#s");
  assert.equal(p.look(s).pressed, true);
  p.$("#o").innerHTML = "";
  assert.equal(p.look(s).at, "saved");
}
{ // a box it can't fill in whole says what is missing; closed without Save = closed
  const p = page(dialog("Add education", `<label for="sc">School*</label><input id="sc">`), LI);
  const s = { id: "liedu0", how: "add", fields: [{ k: "school", kind: "pick", v: "MNIT Jaipur", must: true }, { k: "end_year", kind: "choice", v: "2019" }] };
  const r = p.till(s, filled);
  assert.deepEqual([r.filled, r.lacks, p.$("#sc").value], [true, ["end_year"], "MNIT Jaipur"]);
  p.$("#d").remove();
  assert.equal(p.look(s).at, "closed");
}
{ // the text of a job that is there: the pencil of this job, not of the one above it
  const job = (t, c, id) => `<li><div><p>${t}</p><p>${c} · Full-time</p></div><a id="${id}" href="#" aria-label="Edit ${t}"></a></li>`;
  const p = page(`<main><h2>Experience</h2><button id="plus" aria-label="Add a position"></button><ul>${job("Developer", "Kiran Soft", "one")}${job("Developer", "FinPay Labs Pvt Ltd", "two")}</ul></main>`);
  const s = { id: "lijob0", how: "edit", find: ["finpay labs", "Developer"], fields: [{ k: "description", kind: "text", v: "Built it.", must: true }] };
  p.look(s);
  assert.deepEqual(p.w.pressed, ["two"]);
}
{ // open to work: the menu, then the form; who sees it is the user's answer
  const p = page(`<main><h1>Aarav</h1><button id="o">Open to</button><ul id="m" hidden><li><button id="f">Finding a new job</button></li><li><button>Hiring</button></li></ul></main><div id="w"></div>`, "https://www.linkedin.com/in/aarav/");
  p.$("#o").addEventListener("click", () => { p.$("#m").hidden = false; });
  p.$("#f").addEventListener("click", () => { p.$("#w").innerHTML = dialog("Add job preferences", `<p>Job titles*</p><div id="c"></div><button id="at">Add title</button><fieldset><legend>Choose who sees you’re open</legend><label><input type="radio" name="w" id="all" checked> All LinkedIn members</label><label><input type="radio" name="w" id="rec"> Recruiters only</label></fieldset>`); });
  const s = { id: "liopen", how: "open", fields: [{ k: "who", kind: "radio", v: "recruiters", must: true }] };
  const r = p.till(s, filled);
  assert.deepEqual([r.filled, p.$("#rec").checked, p.green()], [true, true, ["s"]]);
  assert.ok(!p.w.pressed.includes("all"));
  // the choice isn't on the page: said, and never saved as if it were right
  const q = page(dialog("Job preferences", `<label for="t">Job titles</label><input id="t">`), "https://www.linkedin.com/in/aarav/");
  const n = q.till({ id: "liopen", fields: [{ k: "titles", kind: "chips", v: ["Developer"] }, { k: "who", kind: "radio", v: "recruiters", must: true }] }, (x) => x.filled || x.none);
  assert.ok(n.lacks.includes("who"));
}
{ // Naukri asks "Is this your current employment?": our press on Yes or No; a field it doesn't have and doesn't need is not a complaint
  const p = page(`<div class="lightbox"><h3>Employment</h3><p>Is this your current employment?</p><label><input type="radio" name="q" id="y"> Yes</label><label><input type="radio" name="q" id="n"> No</label><label for="co">Current company name*</label><input id="co"><label for="t">Current job title*</label><input id="t"><button id="s">Save</button></div>`, NA);
  const r = p.till({ id: "najob0", how: "add", fields: [{ k: "title", kind: "pick", v: "Developer", must: true }, { k: "company", kind: "pick", v: "FinPay", must: true }, { k: "current", kind: "check", v: true }, { k: "skills", kind: "chips", v: ["React"], opt: true }] }, filled);
  assert.deepEqual([p.$("#t").value, p.$("#co").value, p.$("#y").checked, r.lacks], ["Developer", "FinPay", true, []]);
}
{ // a switch: never pressed by us; off already = right; switched by the user = saved
  const at = (on) => page(`<main><div><p>Share profile updates with your network</p><input type="checkbox" role="switch" id="w" ${on ? "checked" : ""}></div></main>`, "https://www.linkedin.com/mypreferences/d/categories/profile-visibility");
  const s = { id: "libroadcast", how: "switch" };
  assert.equal(at(false).look(s).at, "right");
  const p = at(true);
  for (let i = 0; i < 6; i++) { assert.deepEqual(p.look(s), { at: "switch", turn: "off", covered: false }); p.wait(3000); }
  assert.deepEqual([p.w.pressed, p.green()], [[], ["w"]]);
  p.$("#w").checked = false;
  assert.equal(p.look(s).at, "saved");
}
{ // Naukri: the title in "Quick links" is not the section; its pencil opens the box
  const p = page(`<div class="quickLink"><ul><li><span>Resume headline</span><a id="no">Update</a></li></ul></div><div><div><span>Resume headline</span><span class="edit icon" id="pen">editOneTheme</span></div><p>old</p></div><div id="o"></div>`, NA);
  p.$("#pen").addEventListener("click", () => { p.$("#o").innerHTML = `<div class="lightbox"><h3>Resume headline</h3><textarea id="h">old</textarea><button id="s">Save</button></div>`; });
  const s = { id: "nahead", fields: [{ k: "headline", kind: "text", v: "Frontend Developer, 4 years", must: true }] };
  const r = p.till(s, filled);
  assert.deepEqual([r.filled, p.$("#h").value, p.w.pressed, p.green()], [true, "Frontend Developer, 4 years", ["pen"], ["s"]]);
}
{ // Naukri: hide from a company; "Block" is the last press, not ours
  const p = page(`<main><button id="b">Block companies</button></main><div id="o"></div>`, "https://www.naukri.com/mnjuser/settings");
  p.$("#b").addEventListener("click", () => { p.$("#o").innerHTML = `<div role="dialog"><h3>Block companies</h3><input id="i" placeholder="Type company name"><ul role="listbox" id="l"></ul><button id="s">Block</button></div>`; p.$("#i").addEventListener("input", () => { p.$("#l").innerHTML = p.$("#i").value ? `<li>FinPay Labs</li>` : ""; p.$("#l li")?.addEventListener("click", () => { p.$("#l").innerHTML = ""; p.$("#i").value = ""; p.$("#i").insertAdjacentHTML("beforebegin", `<span class="chip">FinPay Labs</span>`); }); }); });
  const r = p.till({ id: "nahide", how: "open", fields: [{ k: "block", kind: "chips", v: ["FinPay Labs"], must: true }] }, filled);
  assert.deepEqual([r.filled, r.save, p.$(".chip").textContent, p.green()], [true, "Block", "FinPay Labs", ["s"]]);
}
{ // log-in pages and pages that don't exist
  assert.equal(page("", "https://www.linkedin.com/login").look({ id: "headline" }).at, "login");
  assert.equal(page("<h1>This page doesn’t exist</h1>").look({ id: "headline" }).at, "missing");
  assert.equal(page("", "https://secure.indeed.com/auth", "readSetupPage").raw("indeed").at, "login");
}
{ // reading: whose profile, open to work, and Naukri's parts without the quick links
  const l = page(`<main><h1>Aarav Sharma</h1><p>Engineer</p><div>Open to work</div></main>`, "https://www.linkedin.com/in/aarav/", "readSetupPage").raw("linkedin");
  assert.deepEqual([l.who, l.open], ["Aarav Sharma", "recruiters"]);
  const e = page(`<main><h1>Aarav Sharma</h1><img alt="Aarav Sharma, #OPEN_TO_WORK"></main>`, "https://www.linkedin.com/in/aarav/", "readSetupPage").raw("linkedin");
  assert.equal(e.open, "everyone");
  const n = page(`<main><h1>Aarav Sharma</h1><div class="quickLink"><ul><li><span>Employment</span><a>Add</a></li></ul></div><div><div><span>Resume headline</span><span class="edit">editOneTheme</span></div><div>Developer at FinPay</div></div><div><div><span>Employment</span><span>Add employment</span></div><div>Developer FinPay Labs 2021 - Present</div></div><div><span>Profile summary</span></div></main>`, NA, "readSetupPage").raw("naukri");
  assert.match(n.parts.employment, /FinPay Labs/);
  assert.match(n.parts.headline, /Developer at FinPay/);
  assert.equal(n.parts.summary, "", "an empty part never borrows the words of its neighbours");
  assert.equal(n.parts.career, null, "not on the page = not known, never 'empty'");
}
{ // the resume file: the user's press on our button puts it in; a photo's box is not it
  const p = page(`<input type="file" id="ph" accept="image/*"><input type="file" id="cv" accept=".pdf,.doc">`, NA, "putResume");
  let got = null;
  Object.defineProperty(p.$("#cv"), "files", { set: (v) => { got = v; }, get: () => got });
  p.w.DataTransfer = class { constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; } };
  p.$("#cv").addEventListener("change", () => { p.w.changed = true; });
  assert.deepEqual(p.raw(null), { at: "ready" });
  assert.equal(got, null);
  assert.deepEqual(p.raw({ name: "Resume.pdf", mime: "application/pdf", b64: "UERG" }), { at: "put" });
  assert.deepEqual([got[0].name, p.w.changed], ["Resume.pdf", true]);
  assert.deepEqual(page("<input type=file accept='image/*'>", NA, "putResume").raw(null), { at: "page" });
}

{ // Naukri's Career profile as it stands in the user's browser (screenshot 2027-01-02): "Job role" is their job of today and stays; only what is preferred goes in, as chips
  const chips = (id, label, have) => `<div><label>${label}</label><div><input id="${id}" placeholder="x"><ul id="${id}s" class="sugg"></ul></div><div id="${id}c">${have.map((x) => `<span class="chip">${x}<i>crossOneTheme</i></span>`).join("")}</div></div>`;
  const p = page(`<main><div><span>Career profile</span><span class="edit" id="pen">editOneTheme</span></div></main><div id="o"></div>`, "https://www.naukri.com/mnjuser/profile");
  const KNOWS = ["Jaipur", "Delhi / NCR", "New Delhi", "Bangalore/Bengaluru", "Full Stack Developer"];
  p.$("#pen").addEventListener("click", () => {
    p.$("#o").innerHTML = `<div class="lightbox"><h2>Career profile</h2><div><label>Role category*</label><input id="cat" value="Software Development"></div><div><label>Job role*</label><input id="now" value="Front End Developer"></div>
      ${chips("r", "Preferred job role (Max 3)", ["Front End Developer"])}${chips("l", "Preferred work location (Max 10)", ["New Delhi", "Jaipur"])}
      <div><label>Preferred annual salary</label><input id="pay"></div><button id="c">Cancel</button><button id="s">Save</button></div>`;
    for (const id of ["r", "l"]) {
      const i = p.$(`#${id}`), list = p.$(`#${id}s`);
      i.addEventListener("input", () => { list.innerHTML = KNOWS.filter((k) => i.value && k.toLowerCase().split("/").some((t) => t.startsWith(i.value.toLowerCase().slice(0, 4)))).map((k) => `<li>${k}</li>`).join(""); });
      list.addEventListener("click", (e) => { p.$(`#${id}c`).insertAdjacentHTML("beforeend", `<span class="chip">${e.target.textContent}<i>crossOneTheme</i></span>`); i.value = ""; list.innerHTML = ""; });
    }
  });
  const s = { id: "nacareer", fields: [{ k: "role", kind: "chips", v: ["Full Stack Developer"] }, { k: "places", kind: "chips", v: ["Jaipur", "Delhi NCR", "Bengaluru", "Zzzpur"] }, { k: "pay", kind: "text", v: "800000" }] };
  const r = p.till(s, filled, 120), has = (id) => [...p.$(`#${id}c`).children].map((x) => x.firstChild.data);
  assert.deepEqual([p.$("#cat").value, p.$("#now").value], ["Software Development", "Front End Developer"]);
  assert.deepEqual([has("r"), has("l")], [["Front End Developer", "Full Stack Developer"], ["New Delhi", "Jaipur", "Delhi / NCR", "Bangalore/Bengaluru"]]);
  const again = p.$("#lc").children.length;
  p.till({ ...s, id: "nacareer" }, filled, 40);
  assert.equal(p.$("#lc").children.length, again, "its own way of writing a city counts as there");
  assert.deepEqual([p.$("#l").value, p.$("#pay").value, r.filled, r.lacks], ["", "800000", true, ["places"]], "a city it doesn't know is said, and its words don't stay in the box");
  assert.ok(!p.w.pressed.includes("s"));
}

{ // Employment as Naukri really builds it (recorded 2027-01-02, other names): "Projects" inside a job is not the next part; what isn't drawn isn't read
  const job = (t, c, more = "") => `<div class="row emp-list"><div class="item title"><span class="emp-desg">${t}</span><span class="edit icon" role="button" aria-label="Edit employment: ${t}">editOneTheme</span></div><div class="item"><span class="emp-org">${c} </span></div><div class="item"><span>Full-time</span><span>Jan 2024 to May 2024 (5 months)</span></div>${more}</div>`;
  const p = page(`<main><div class="lazyload" id="lazyEmployment"><div class="card"><div class="widgetHead"><span class="widgetTitle" role="heading">Employment</span><span class="add" role="button" id="add-employment">Add employment</span></div><div class="widgetCont">${job("Front End Developer", "FinPay")}${job("Fresher", "Kora", '<div class="item projects"><label>Projects</label><span class="chip">Car Rental</span></div>')}</div></div><div class="lightbox" hidden><span class="icon">CrossLayer</span></div></div>
    <div class="lazyload" id="lazyEducation"></div></main>`, NA, "readSetupPage");
  const r = p.raw("naukri");
  assert.ok(r.parts.employment.includes("FinPay") && r.parts.employment.includes("Kora") && !/CrossLayer|Add employment|OneTheme/.test(r.parts.employment), r.parts.employment);
  assert.equal(r.parts.education, null, "not loaded yet = not known");
}

{ // Naukri's Employment box as recorded 2027-01-02: every list stands closed in the page, and here none opens on our click; what it demands and we don't know gets the line, Save only after it
  const drop = (id, aria, list, ph) => `<div class="ddwn" id="${id}"><div class="DDsearch"><i class="icon">DownArrow</i><input type="text" class="srchTxt" id="${id}For" placeholder="${ph}" aria-label="${aria}" role="combobox" aria-controls="listbox_${id}" value=""></div><div class="drop" hidden><ul id="listbox_${id}" role="listbox">${list.map((x) => `<li role="option" class="pickVal"><a href="#"> ${x} <i class="icon"></i> </a></li>`).join("")}</ul></div></div>`;
  const row = (label, inner) => `<div class="row"><div class="input-field"><span class="lbl required-field">${label}</span></div><div>${inner}</div></div>`;
  const p = page(`<main><div class="lightbox employmentLayer"><form id="employmentForm"><span class="widgetTitle">Employment</span><fieldset><legend>Is this your current employment?</legend><span class="lbl">Is this your current employment?</span><input type="radio" name="c" id="yes" checked><label for="yes">Yes</label><input type="radio" name="c" id="no"><label for="no">No</label></fieldset>
    ${row("Total experience", drop("exp-years", "Experience years", ["3 Years", "4 Years"], "Years") + drop("exp-months", "Experience months", ["1 Month", "2 Months"], "Months"))}${row("Current company name", '<input id="co" placeholder="Type your organization" aria-label="Company name">')}${row("Current job title", '<input id="ti" placeholder="Type your designation" aria-label="Job title">')}
    ${row("Joining date", drop("startedYear", "Joining year", ["2024", "2023", "2022"], "Select Year") + drop("startedMonth", "Joining month", ["Jan", "May"], "Select Month"))}<div class="row"><div class="salary-field-container"><div class="text-heading required-field">Current salary</div><input id="ctc" aria-label="Current salary" placeholder="Eg. 4,50,000"></div></div>
    <div class="keyskillSection row"><div><label class="required-field">Skills used</label><div class="chipsContainer"></div><div class="inpWrap"><input id="sk" aria-label="Add skills" placeholder="Add skills"></div><div class="sugCont"><ul class="Sdrop" id="sl" role="listbox"></ul></div></div></div>
    <div class="row"><div class="input-field"><span class="lbl">Job profile</span></div><textarea id="jd" aria-label="Job profile"></textarea></div>${row("Notice period", drop("noticePeriod", "Notice period", ["1 Month", "2 Months"], "Select notice period"))}<a class="cancel-btn">Cancel</a><button type="button" id="s">Save</button></form></div></main>`, NA);
  for (const a of p.w.document.querySelectorAll(".drop a")) a.addEventListener("click", (e) => { e.preventDefault(); a.closest(".ddwn").querySelector("input").value = a.textContent.trim(); });
  p.$("#ctc").addEventListener("input", () => { p.$("#ctc").value = p.$("#ctc").value.replace(/\D/g, "").replace(/^(\d)(\d\d)(\d{3})$/, "$1,$2,$3"); });
  p.$("#sk").addEventListener("input", () => { p.$("#sl").innerHTML = p.$("#sk").value === "React" ? '<li role="option"><div>React<strong>.js</strong></div></li><li role="option"><div>React<strong> Native</strong></div></li>' : ""; });
  p.$("#sl").addEventListener("click", (e) => { p.$(".chipsContainer").insertAdjacentHTML("beforeend", `<div class="chip"><span>${e.target.closest("li").textContent}</span><a class="material-icons close">Cross</a></div>`); p.$("#sk").value = ""; p.$("#sl").innerHTML = ""; });
  const fields = [["title", "pick", "MERN Stack Developer", true], ["company", "pick", "FinPay Labs", true], ["current", "check", true], ["start_month", "choice", "May"], ["start_year", "choice", "2024"], ["description", "text", "Built it."], ["skills", "chips", ["React"]], ["exp_years", "choice", "4 Years"], ["exp_months", "choice", "2 Months"], ["ctc", "text", "450000"]].map(([k, kind, v, must]) => ({ k, kind, v, must }));
  let r = p.till({ id: "najob0", how: "add", fields }, filled, 150);
  assert.deepEqual(["#co", "#ti", "#startedYearFor", "#startedMonthFor", "#exp-yearsFor", "#exp-monthsFor", "#ctc", "#jd"].map((x) => p.$(x).value), ["FinPay Labs", "MERN Stack Developer", "2024", "May", "4 Years", "2 Months", "4,50,000", "Built it."]);
  assert.equal(p.$(".chip span").textContent, "React.js", "Naukri's own name for it");
  assert.deepEqual([r.lacks, r.todo, p.green()], [[], ["Notice period"], ["noticePeriodFor"]], "the line is on what is empty, not on Save");
  p.$("#noticePeriodFor").value = "1 Month"; // the user's choice
  r = p.look({ id: "najob0", how: "add", fields });
  assert.deepEqual([r.todo, p.green()], [undefined, ["s"]]);
}

{ // LinkedIn's "Employment type": with their answer it goes in; without one it is shown beside Save, never guessed and never passed over
  const box = dialog("Edit role", `<label for="t">Job title*</label><input id="t" value="Javascript Developer"><label for="e">Employment type</label><select id="e">${opts(["Full-time", "Contract"]).replace("<option></option>", '<option value="">Select employment type</option>')}</select>`);
  const step = (v) => ({ id: "lijob0", how: "edit", find: ["finpay"], fields: [{ k: "title", kind: "pick", v: "React Developer", must: true }, { k: "emp_type", kind: "choice", v, opt: true, ask: true }] });
  const a = page(box), r = a.till(step("Full-time"), filled);
  assert.deepEqual([a.$("#t").value, a.$("#e").value, r.todo, a.green()], ["React Developer", "Full-time", undefined, ["s"]]);
  const b = page(box), q = b.till(step(""), filled);
  assert.deepEqual([b.$("#e").value, q.todo, b.green().sort(), q.lacks], ["", ["Employment type"], ["e"], []]);
  assert.match(b.$("#applyalter-hint").textContent, /Choose: Employment type/);
  b.$("#e").value = "Contract";
  assert.deepEqual([b.look(step("")).todo, b.green()], [undefined, ["s"]]);
  assert.equal(b.$("#applyalter-hint"), null, "gone once it is chosen");
}

{ // LinkedIn's own page for it (recorded 2027-01-02): off already = nobody presses anything; on = the line and a note on the switch, the press is theirs
  const html = (on) => `<div id="app-boot-bg-skeleton"><main><section><nav><header><a href="/x">Back</a><h1>Share profile updates</h1></header></nav><div><ul><li><p>Should we notify your network of key profile changes?</p><div><div id="autoNetworkUpdatesPrefs"><p>Share key profile updates</p></div><div><span>${on ? "On" : "Off"}</span><input aria-labelledby="autoNetworkUpdatesPrefs" role="switch" type="checkbox" id="w" ${on ? "checked" : ""}></div></div></li></ul></div></section></main></div>`;
  const s = { id: "libroadcast", how: "switch", fields: [] }, url = "https://www.linkedin.com/mypreferences/d/settings/notify-network-for-updates";
  assert.equal(page(html(false), url).look(s).at, "right");
  const p = page(html(true), url);
  assert.deepEqual([p.look(s).at, p.green(), p.w.pressed], ["switch", ["w"], []]);
  assert.match(p.$("#applyalter-hint").textContent, /Switch this off/);
  p.$("#w").checked = false;
  assert.deepEqual([p.look(s).at, p.$("#applyalter-hint")], ["saved", null]);
}

{ // every empty box of the form, also ones we have no name for, one after the other; one that isn't demanded can be passed
  const p = page(dialog("Edit role", `<label for="t">Job title*</label><input id="t" value="Developer"><label for="lt">Location type</label><select id="lt"><option value="">Select location type</option><option>On-site</option></select><label for="zz">Something LinkedIn adds next year</label><input id="zz"><label for="y">Start year*</label><select id="y" required><option value="">Year</option><option>2024</option></select>`));
  const s = { id: "lijob0", how: "edit", find: ["finpay"], fields: [{ k: "title", kind: "pick", v: "React Developer", must: true }] };
  assert.deepEqual([p.till(s, filled).todo, p.green()], [["Location type", "Something LinkedIn adds next year", "Start year"], ["lt"]]);
  p.$("#lt").value = "On-site";
  p.look(s);
  assert.deepEqual(p.green(), ["zz"]);
  p.$("#zz").focus(); p.look(s); p.$("#zz").blur();
  assert.deepEqual([p.look(s).todo, p.green()], [["Start year"], ["y"]], "looked at and left empty: on to the next");
  p.$("#y").focus(); p.look(s); p.$("#y").blur(); p.look(s);
  assert.deepEqual(p.green(), ["y"], "a demanded one can't be passed");
  p.$("#y").value = "2024"; p.look(s);
  assert.deepEqual(p.green(), ["s"]);
}

/* ---- from reading to looking again */
(async () => {
  const posts = [], kept = {};
  const ctx = vm.createContext({ Date, URL, console, state: { me: { id: 7 }, view: "update", baseUrl: "" }, sleep: async () => {}, SITE_NAME: { linkedin: "LinkedIn", naukri: "Naukri", indeed: "Indeed" }, NAUKRI_PROFILE: NA, UPDATE_LATE_MS: 12000,
    AA: { alertsWhat: async () => null, alertStep: () => [], resultOf: () => "Changed", updatedAll: async () => kept, updatedChange: async (id, x) => { kept[id] = { ...kept[id], ...x }; }, READ_FIRST: {} },
    updateKeep: async () => {}, updateOn: () => true, renderUpdate: () => {}, updateDone: async (u) => { u.finished = true; },
    api: async (p, o) => { posts.push([p, plain(o.body)]); return ctx.answer; } });
  vm.runInContext(`${src.slice(src.indexOf("const LI_PAGES"), src.indexOf("async function lookAtPart"))}\n${["sitePlan", "siteChecked", "siteOver", "siteNext", "listDone", "keepOld", "sitePhase"].map((f) => `async ${cut(f)}`).join("\n")}\n${["endRows", "lookedAt", "partAfter"].map(cut).join("\n")}\n${src.match(/^const isSure = .*$/m)[0]}\n${src.match(/^const readPages = .*$/m)[0]}\nfunction writeWords() {}\nObject.assign(globalThis, { readPages, sitePhase, endRows, lookedAt, partAfter, sitePlan, siteOver, listDone, fieldsOf });`, ctx);
  const part = (id, more = {}) => ({ id, site: "linkedin", title: id, sub: id, ok: false, ...more });
  const u = { setup: true, phase: "read", queue: ["linkedin"], steps: [], slug: "aarav", seen: { headline: "Old words", about: "", experience: "x" }, readAt: 4 };
  ctx.answer = { name: "Aarav Sharma", newer: "", want: {}, parts: [part("headline", { text: "New words", fields: [{ k: "headline", kind: "text", v: "New words", must: true }] }), part("lijob0", { how: "add", text: "", fields: [{ k: "skills", kind: "chips", v: ["React"] }] }), part("lijob1", { unread: true, sub: "not read" }), part("liedu0", { ok: true }), part("skills", { list: ["React", "A", "B", "C", "D", "E", "F"] }), part("about", {})] };
  await ctx.sitePlan(u, "linkedin");
  assert.equal(u.phase, "list", "nothing is changed before the user said yes");
  const by = (id) => u.steps.find((s) => s.id === id);
  assert.deepEqual([by("lijob1").status, by("liedu0").status, by("headline").status], ["unseen", "right", ""]);
  assert.deepEqual([plain(by("skills").list), by("skills").later], [["A", "B", "C", "D", "E"], 1], "the job's own skill goes in with the job");
  by("about").off = true;
  by("headline").text = "My edit";
  assert.equal(ctx.fieldsOf(by("headline"))[0].v, "My edit");
  await ctx.listDone(u, "linkedin");
  assert.deepEqual([u.phase, by("about").status, plain(kept[7].old), kept[7].slug], ["do", "skip", { headline: "Old words" }, "aarav"]);
  for (const s of u.steps) if (!s.status) Object.assign(s, { status: "saved", ...(s.id === "skills" ? { saved: 4 } : {}) }); // one of five skipped
  await ctx.siteOver(u);
  assert.equal(u.phase, "check");
  u.seen = { headline: "My edit", about: "", experience: "nothing new", skills: ["A"] };
  ctx.answer = { parts: [part("headline", { text: "New words" }), part("lijob0", { how: "add" }), part("skills", { list: ["B"] }), part("about")] };
  await ctx.sitePlan(u, "linkedin");
  assert.deepEqual([by("headline").status, by("lijob0").status, by("skills").status], ["saved", "unseen", "saved"], "only what stands there counts as saved");
  const end = posts.at(-1);
  assert.equal(end[0], "/api/setup/site");
  assert.ok(u.finished && end[1].steps.every((s) => ["saved", "right", "skip", "unseen"].includes(s.status)));
  // the look afterwards never holds anybody up: no answer in time = said so, and on
  const w = { setup: true, phase: "check", checkAt: Date.now() - 60_000, queue: ["linkedin"], seen: {}, readAt: 0, steps: [{ id: "about", site: "linkedin", title: "About", status: "saved" }, { id: "liedu0", site: "linkedin", title: "School", status: "saved" }, { id: "headline", site: "linkedin", title: "Headline", status: "right" },
    { id: "linkedinalerts", site: "linkedin", alerts: true, title: "LinkedIn job alerts", status: "saved", skipped: [1], list: [{ role: "UI Developer", place: "Jaipur" }, { role: "Tester", place: "Jaipur" }] }] };
  assert.deepEqual(plain(ctx.endRows(w).map((r) => [r.title, ctx.lookedAt(w, r.s)])), [["About", false], ["School", false], ["UI Developer alert", true], ["Headline", true]]);
  await ctx.sitePhase(w);
  assert.deepEqual([w.finished, w.steps[0].status, w.steps[0].end], [true, "saved", "Saved. We couldn’t check it"]);
  // five skills LinkedIn showed in its list: no page is opened again for them
  const quick = { phase: "do", queue: ["linkedin"], steps: [{ id: "skills", site: "linkedin", status: "saved", list: ["A"], saved: 5, sure: 5 }, { id: "headline", site: "linkedin", status: "right" }] };
  await ctx.siteOver(quick);
  assert.equal(quick.finished, true);
  const pages = (steps) => plain(ctx.readPages({ phase: "check", steps: steps.map((s) => ({ site: "linkedin", status: "saved", ...s })) }, "linkedin"));
  assert.deepEqual([pages([{ id: "about" }]), pages([{ id: "skills", saved: 2, sure: 1 }]), pages([{ id: "lijob0" }])], [[""], ["details/skills/"], ["details/experience/"]], "only the page it was saved on");
  const sites = { linkedin: { state: "done" }, naukri: { state: "" }, indeed: { state: "" } };
  const after = (a, was) => ctx.partAfter({ answers: { accounts: ["linkedin", "naukri"] }, sites, ...a }, was)?.name || "";
  assert.deepEqual([after({}, "linkedin"), after({ gmail_left: true }, "naukri"), after({}, "naukri"), after({ alerts_left: ["linkedin"] }, "naukri")], ["Naukri", "Connect Gmail", "", "LinkedIn job alerts"]);
  // Indeed's page takes 25 seconds: never loaded again for the next step, whatever it looks like; only "Open it again" does
  const prof = read("profile.js"), from = prof.indexOf("async function updateGo("), inp = prof.indexOf("const inPage = ");
  for (const [at, url, empty, fresh, loads] of [["https://profile.indeed.com/preferences", "https://profile.indeed.com/preferences", false, false, 0], ["https://profile.indeed.com/preferences", "https://profile.indeed.com/preferences", true, false, 0], ["https://profile.indeed.com/", "https://profile.indeed.com/preferences", false, false, 0],
    ["https://profile.indeed.com/preferences", "https://profile.indeed.com/preferences", false, true, 1], ["https://profile.indeed.com/preferences", "https://profile.indeed.com/", false, false, 1], ["https://in.indeed.com/", "https://profile.indeed.com/preferences", false, false, 1], ["https://profile.indeed.com/", "https://profile.indeed.com/preferences", null, false, 1]]) {
    let n = 0;
    const c = vm.createContext({ updateOn: () => true, updateKeep: async () => {}, sleep: async () => {}, isDone: () => false, pageEmpty: 0, chrome: { tabs: { get: async () => ({ url: at }), update: async () => { n++; } }, scripting: { executeScript: async () => [{ result: empty }] } } });
    vm.runInContext(`${prof.slice(from, prof.indexOf("\n}\n", from) + 2)}\n${prof.slice(inp, prof.indexOf("\n", inp))}`, c);
    await c.updateGo({ steps: [], i: 0, tabId: 1, went: "x", fresh }, "inremote", url);
    assert.equal(n, loads, `${at} -> ${url}, empty ${empty}, fresh ${fresh}`);
  }
  // Indeed's own Save: by itself once all is in; stopped by the user's typing or when our press did nothing; never on another site
  const sv = vm.createContext({ Date });
  vm.runInContext(`${src.slice(src.indexOf("const saveKey = "), src.indexOf("function saveDock("))}; Object.assign(globalThis, { savesItself })`, sv);
  const st = { id: "inpay", site: "indeed" }, run = {};
  assert.deepEqual([sv.ownSave(run, st, false, false, "Save"), run.save, sv.ownSave(run, st, true, false, "Save"), run.save, sv.savesItself(run, st)], [false, "", true, "Save", true]);
  run.savePressed = Date.now();
  assert.deepEqual([sv.ownSave(run, st, true, false, "Save"), run.save], [true, ""], "pressed: no second press");
  run.savePressed -= 6000;
  assert.deepEqual([sv.ownSave(run, st, true, false, "Save"), sv.savesItself(run, st)], [false, false], "it did nothing: theirs");
  const next = { ...st, id: "indeedalerts", n: 1 };
  assert.deepEqual([sv.savesItself(run, next), sv.ownSave(run, next, true, false, "Turn it on"), sv.ownSave(run, next, true, true, "Turn it on")], [true, true, false], "the next one counts again, typing stops it");
  assert.deepEqual([sv.savesItself({}, { id: "about", site: "linkedin" }), sv.ownSave({}, { id: "about", site: "linkedin" }, true, false, "Save")], [false, false]);
  console.log("setup-sites.test: all right");
})().catch((e) => { console.error(e); process.exit(1); });
