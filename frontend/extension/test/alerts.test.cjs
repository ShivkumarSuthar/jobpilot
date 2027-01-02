/* Job alerts (alerts.js): what the page function finds, fills, marks and sees on LinkedIn's, Naukri's, Indeed's and Gmail's pages,
   that it presses nothing that switches on, deletes or sends, and which steps the guided setup gets (share.js).
   The pages here are written from memory, not copied from the real sites. Run: node extension/test/alerts.test.cjs */
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_DIR || "jsdom");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const fn = read("alerts.js").slice(read("alerts.js").indexOf("function alertPage("));
function page(body, url) {
  const w = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only" }).window;
  w.Element.prototype.getClientRects = function () { return this.closest("[hidden]") ? [] : [1]; };
  Object.defineProperty(w.document, "readyState", { value: "complete" });
  w.pressed = [];
  const click = w.HTMLElement.prototype.click;
  w.HTMLElement.prototype.click = function () { w.pressed.push(this.id || this.textContent.trim()); click.call(this); };
  let now = 1_000_000;
  w.Date.now = () => now;
  const f = w.eval(`(${fn})`);
  const $ = (s) => w.document.querySelector(s);
  return { w, $, wait: (ms) => { now += ms; }, look: (x) => { const r = f({ key: "k", ...x }); return r && JSON.parse(JSON.stringify(r)); }, user: (s) => $(s).dispatchEvent(new w.MouseEvent("click", { bubbles: true, composed: true })), line: (s) => $(s).getAttribute("style") || "" };
}
const plan = [{ role: "UI Developer", place: "Jaipur" }, { role: "React Developer", place: "Jaipur" }, { role: "UI Developer", place: "India", remote: true }];
const card = (id, title, sub) => `<li id="${id}"><p>${title}</p><p>${sub}</p><button id="${id}e" aria-label="Edit ${title}">Edit</button><button id="${id}d" aria-label="Delete ${title}">Delete</button></li>`;
const LIST = "https://www.linkedin.com/jobs/alerts";

{ // old alerts: the wrong ones get a red line, nothing is pressed for the user
  const p = page(`<main><h1>Your job alerts</h1><ul>${card("a", "UI Developer", "Jaipur, Rajasthan, India · Daily · Email")}${card("b", "Data Entry", "India · Daily · Email")}${card("c", "Java Developer", "Pune · Weekly")}${card("d", "React Engineer", "Delhi · Daily")}</ul></main>`, LIST);
  const r = p.look({ kind: "list", plan, red: true });
  assert.equal(r.at, "list");
  assert.deepEqual(r.items.map((x) => [x.title, x.our, x.wrong]), [["UI Developer", 0, false], ["Data Entry", -1, true], ["Java Developer", -1, true], ["React Engineer", -1, false]]);
  assert.match(p.line("#b"), /outline/);
  assert.doesNotMatch(p.line("#a"), /outline/);
  p.$("#b").remove(); p.$("#c").remove();
  assert.equal(p.look({ kind: "list", plan, red: true }).items.filter((x) => x.wrong).length, 0);
  assert.deepEqual(p.w.pressed, []);
}
{ // LinkedIn opens its Jobs page instead (the user's LinkedIn, 2027-01-02): a job there is never an alert; Preferences, Job alerts, and only what stands in that window
  const p = page(`<main><aside><a id="pre" href="#">Preferences</a><a href="#">Job tracker</a></aside><section><h2>Jobs based on your preferences</h2><ul><li id="j"><a href="#">Associate Software Engineer</a><p>Magzest · Hyderabad</p><p>Get email notifications</p><button aria-label="Dismiss job">x</button></li></ul></section></main><div id="m"></div><div id="o"></div>`, "https://www.linkedin.com/jobs/");
  p.$("#pre").onclick = () => { p.$("#m").innerHTML = `<ul role="menu"><li><button id="ja">Job alerts</button></li><li><button>Resumes</button></li></ul>`; };
  const look = () => p.look({ kind: "list", plan, red: true });
  assert.deepEqual(look(), { at: "page", empty: false, opening: true, press: "", items: [] });
  p.$("#ja").onclick = () => { const row = (id, t, x) => `<div id="${id}"><div><div><span>${t}</span></div><div><span>${x}</span></div></div><div><button aria-label="Edit job alert for ${t}"><svg></svg></button></div></div>`; p.$("#o").innerHTML = `<div role="dialog"><div><h2>Job alerts</h2><button aria-label="Dismiss">x</button></div><div><div>${row("r1", "UI Developer", "Jaipur, Rajasthan, India")}${row("r2", "Data Entry", "India")}</div></div><div><button id="done">Done</button></div></div>`; };
  look();
  const r = look();
  assert.deepEqual([r.at, r.items.map((x) => [x.title, x.our, x.wrong])], ["list", [["UI Developer", 0, false], ["Data Entry", -1, true]]]);
  assert.match(p.line("#r2"), /b3261e|179, 38, 30/);
  assert.equal(p.line("#j"), "");
  assert.deepEqual(p.w.pressed, ["pre", "ja"]);
  p.$("#r1").remove(); // one alone is read too
  assert.deepEqual(look().items.map((x) => x.title), ["Data Entry"]);
}
{ // the window as the user's LinkedIn has it (2027-01-02): a pencil only, a company's alert, LinkedIn's own switch below
  const row = (id, t, x) => `<div id="${id}"><div><p>${t}</p><p>India</p>${x}<p>Frequency: Daily via email and notification</p></div><button id="${id}e" aria-label="Edit ${t}"><svg></svg></button></div>`;
  const html = (rows) => `<main><ul><li><a href="#">Java Developer</a></li></ul></main><div id="o"><div role="dialog"><div><h2>Manage job alerts</h2><button aria-label="Dismiss">x</button></div><div><div>${rows}</div><div id="t"><div><p>Top job picks for you</p><p>Get notified. <a href="#">Learn more</a></p></div><span>On</span><button role="switch" aria-checked="true" id="sw"></button></div></div><div><button id="done">Done</button></div></div></div>`;
  const three = row("r1", "senior web developer", "<p>Filters: On-site · Hybrid</p>") + row("r2", "data entry operator", "") + row("r3", "Viseven", "");
  const p = page(html(three), LIST), titles = (r) => r.items.map((x) => [x.title, x.our, x.wrong, x.weekly, x.noEmail]);
  const want = [["senior web developer", -1, false, false, false], ["data entry operator", -1, true, false, false], ["Viseven", -1, false, false, false]];
  assert.deepEqual(titles(p.look({ kind: "list", plan })), want);
  assert.equal(p.line("#r2"), "", "the setup only reads");
  p.look({ kind: "list", plan, red: true });
  assert.match(p.line("#r2"), /outline/);
  assert.equal(p.line("#t") + p.line("#r3"), "");
  p.$("#o").insertAdjacentHTML("beforeend", `<div role="dialog"><h2>Edit job alert</h2><button id="del">Delete job alert</button><button>Save</button></div>`);
  assert.equal(p.look({ kind: "list", plan, red: true }).at, "edit");
  assert.match(p.line("#del"), /outline/);
  assert.deepEqual(p.look({ kind: "list", plan: [{ role: "Senior Web Developer", place: "India" }] }).items.map((x) => x.our), [0, -1, -1]);
  assert.deepEqual(p.w.pressed, []);
  assert.deepEqual(titles(page(html(row("r1", "senior web developer", "")), LIST).look({ kind: "list", plan })), [want[0]]);
  assert.deepEqual(page(html(""), LIST).look({ kind: "list", plan }).items, []);
  const other = page(`<main><a href="#">Preferences</a></main><div role="dialog"><p>Welcome</p></div>`, LIST);
  other.look({ kind: "list", plan });
  assert.deepEqual(other.w.pressed, []);
}
{ // none yet, and a page that says nothing
  assert.equal(page("<main><p>You don't have any job alerts</p></main>", LIST).look({ kind: "list", plan }).empty, true);
  assert.deepEqual(page("<main><p>Hello</p></main>", LIST).look({ kind: "list", plan }), { at: "page", empty: false, opening: false, press: "", items: [] });
  assert.deepEqual(page("<form></form>", "https://www.linkedin.com/login").look({ kind: "list", plan }), { at: "login" });
}
{ // the last look: weekly is shown, its window is opened and Daily chosen for them, Save is theirs
  const p = page(`<main><h1>Job alerts</h1><ul>${card("a", "UI Developer", "Jaipur · Weekly · Email")}${card("b", "UI Developer", "India (Remote) · Daily · Email")}</ul></main><div id="o"></div>`, LIST);
  const r = p.look({ kind: "list", plan, fix: true });
  assert.deepEqual(r.items.map((x) => [x.our, x.weekly]), [[0, true], [2, false]]);
  assert.deepEqual(p.w.pressed, ["ae"]);
  p.$("#o").innerHTML = `<div role="dialog"><h2>Edit alert</h2><label id="ld"><input type="radio" name="f" id="daily">Daily</label><label><input type="radio" name="f" checked>Weekly</label><label id="lm"><input type="checkbox" id="mail" checked>Email</label><button id="s">Save</button></div>`;
  assert.equal(p.look({ kind: "list", plan, fix: true }).save, true);
  assert.deepEqual([p.$("#daily").checked, p.$("#mail").checked], [true, true]);
  assert.match(p.line("#s"), /outline/);
  assert.deepEqual(p.w.pressed, ["ae", "daily"]);
}
{ // no Save in that window: the choice itself is the last press, so it is the user's
  const p = page(`<main><h1>Job alerts</h1><ul>${card("a", "UI Developer", "Jaipur · Weekly · Email")}</ul></main><div role="dialog"><label id="ld"><input type="radio" id="daily">Daily</label></div>`, LIST);
  assert.equal(p.look({ kind: "list", plan, fix: true }).save, false);
  assert.match(p.line("#ld"), /outline/);
  assert.deepEqual(p.w.pressed, []);
}
{ // our own box on the page is a "dialog" too (in a closed part Chrome lets us look into): never taken for the site's window
  const p = page(`<main><h1>Job alerts</h1><ul>${card("a", "UI Developer", "Jaipur · Weekly · Email")}</ul></main><div id="o"><div role="dialog"><label id="ld"><input type="radio">Daily</label><button id="s">Save</button></div></div>`, LIST);
  const host = p.w.document.createElement("div"), root = host.attachShadow({ mode: "closed" });
  root.innerHTML = '<div role="dialog" aria-label="ApplyAlter"></div>';
  p.w.document.documentElement.append(host);
  p.w.chrome = { dom: { openOrClosedShadowRoot: (el) => (el === host ? root : null) } };
  assert.equal(p.look({ kind: "list", plan, fix: true }).at, "manage");
}
{ // the switch on a search, and not another switch
  const p = page(`<main><label><input type="checkbox" id="x">Easy Apply</label><div id="bar"><span>UI Developer in Jaipur</span><span>Set alert</span><button role="switch" aria-checked="false" id="s"></button></div></main>`, "https://www.linkedin.com/jobs/search/?keywords=x");
  assert.equal(p.look({ kind: "set" }).on, false);
  assert.match(p.line("#s"), /outline/);
  assert.deepEqual(p.w.pressed, []);
  p.$("#s").setAttribute("aria-checked", "true");
  assert.equal(p.look({ kind: "set" }).on, true);
  assert.doesNotMatch(p.line("#s"), /outline/);
  assert.deepEqual(page("<main><p>Jobs</p></main>", "https://www.linkedin.com/jobs/search/").look({ kind: "set" }), { at: "page" });
}
{ // LinkedIn's search page as the user has it (2027-01-02): the place is its own button, the switch stands far from its words
  const html = (where, words, on) => `<main><div><div><p>26 results</p><div><button id="w"><span>${where}</span></button></div></div><p><a href="#">How promoted jobs are ranked</a></p></div><ul><li><a href="#">Full Stack Developer</a><p>Jaipur</p><button aria-label="Dismiss">x</button></li></ul><div id="bar"><div><div><div><div><p>${words}</p></div></div></div></div><div><div><label><input type="checkbox" id="s" ${on ? "checked" : ""}></label></div></div></div></main><div id="toast"></div>`;
  const at = (...x) => page(html(...x), "https://www.linkedin.com/jobs/search-results/?keywords=x");
  const wrong = at("Greater Jaipur Area", "This job search alert is on", true), r = wrong.look({ kind: "set", place: "Bengaluru" });
  assert.deepEqual([r.on, r.elsewhere], [false, "Greater Jaipur Area"]);
  assert.match(wrong.line("#w"), /outline/);
  assert.equal(at("Greater Jaipur Area", "This job search alert is on", true).look({ kind: "set", place: "Jaipur" }).on, true);
  for (const [where, place] of [["Greater Bengaluru Area", "Bangalore"], ["Gurugram, Haryana, India", "Gurgaon"], ["Greater Delhi Area", "Delhi NCR"], ["India", "India"]]) assert.equal(at(where, "This job search alert is on", true).look({ kind: "set", place }).on, true, place);
  const off = at("Bengaluru, Karnataka, India", "Set alert for this job search", false);
  assert.equal(off.look({ kind: "set", place: "Bengaluru" }).on, false);
  assert.match(off.$("#s").closest("label").parentElement.getAttribute("style"), /outline/);
  off.$("#toast").innerHTML = "<div><p>Your job alert was created. <a href='#'>Manage alerts</a></p></div>"; // LinkedIn's own small window is the proof
  assert.equal(off.look({ kind: "set", place: "Bengaluru" }).on, true);
  assert.deepEqual([...wrong.w.pressed, ...off.w.pressed], []);
}
{ // the same bar as LinkedIn really builds it (recorded 2027-01-02): the words six boxes above the switch, an empty label beside it
  const p = page(`<main><div><p>26 results</p><div role="button" id="w" aria-label="Location Greater Jaipur Area"><p>Greater Jaipur Area</p></div></div><div id="bar"><h3>Get job alerts for this search</h3><div><div><div><p></p></div><div><div id="tg"><label for="s"></label><input role="switch" type="checkbox" id="s" aria-label="Tap to toggle setting"><span></span></div></div></div></div></div></main>`, "https://www.linkedin.com/jobs/search-results/?keywords=x");
  assert.equal(p.look({ kind: "set", place: "Jaipur" }).on, false);
  assert.match(p.line("#tg"), /outline/, "the switch itself, not the whole bar and not the empty label");
  p.$("#s").checked = true;
  assert.equal(p.look({ kind: "set", place: "Jaipur" }).on, true);
  assert.equal(p.look({ kind: "set", place: "Bengaluru" }).elsewhere, "Greater Jaipur Area");
  assert.deepEqual(p.w.pressed, []);
}
{ // Naukri's form: filled once, the site's own search is left alone, Create is the user's
  const p = page(`<header><input placeholder="Enter keyword"></header><form id="f"><label>Keywords<input id="k"></label><label>Location<input id="l"></label><label>Work experience<select id="e"><option value="">Select</option><option value="3">3 years</option><option value="4">4 years</option></select></label><label>Salary<input id="c"></label><label>Name your job alert<input id="n"></label><label><input type="checkbox" id="sim">Also send similar jobs</label><button type="button" id="s">Create Job Alert</button></form>`, "https://www.naukri.com/alert/custom");
  const x = { kind: "naukri", role: "UI Developer", place: "Jaipur, Pune", years: 4.5 };
  assert.equal(p.look(x).at, "form");
  assert.deepEqual(["#k", "#l", "#e", "#c", "#n"].map((s) => p.$(s).value), ["UI Developer", "Jaipur, Pune", "4", "", "UI Developer jobs"]);
  assert.equal(p.$("#sim").checked, false);
  assert.equal(p.$("header input").value, "");
  p.$("#k").value = "UI Designer"; // the user's own change stays
  p.look(x);
  assert.equal(p.$("#k").value, "UI Designer");
  assert.deepEqual(p.w.pressed, []);
  p.user("#s");
  assert.equal(p.look(x).at, "form"); // not at once: the site may refuse
  p.$("#f").outerHTML = "<p>Your alert has been created</p>";
  p.wait(1000);
  assert.equal(p.look(x).at, "saved");
}
{ // Naukri's real form (read from its public page 2027-01-02): a link with nearly the same words in the menu, the experience behind a click, required boxes; then another page
  const url = "https://www.naukri.com/free-job-alerts";
  const p = page(`<div class="menu"><a href="#" id="menu">Create Free Job Alert</a></div><form id="cjaFrm"><div class="row"><label for="k">Keywords</label><input id="k" name="keyskills" placeholder="Skills, Designations, Roles, Companies" rel="required:1022"></div><div class="row"><label for="l">Location</label><input id="l" name="location"></div>
    <div class="row"><label for="x">Work Experience</label><div class="singleDD" id="exp_dd_cja"><div class="dWrap"><input id="x" name="exp" placeholder="Select" readonly></div><div id="xl"></div></div></div><div class="row"><label for="i">Industry</label><input id="i" name="indType"></div><div class="row"><label for="r">Role</label><input id="r" name="role" placeholder="Type or Select the desired role"></div>
    <div class="row"><label for="n">Name your Job Alert</label><input id="n" name="janame" rel="required:1023"></div><div class="row"><label for="e">Email ID</label><input id="e" name="email" rel="required:1024"></div><button id="s" type="button">Create Job Alert</button></form>`, url);
  p.$("#x").onclick = () => { p.$("#xl").innerHTML = "<ul><li><a>3</a></li><li id='four'><a>4</a></li><li><a>14</a></li></ul>"; };
  p.$("#xl").onclick = () => { p.$("#x").value = "4"; p.$("#xl").innerHTML = ""; };
  const x = { kind: "naukri", role: "Full Stack Developer", place: "Bengaluru, Delhi", years: 4.2 };
  let r;
  for (let i = 0; i < 12 && !r?.filled; i++) { r = p.look(x); p.wait(500); }
  assert.deepEqual(["#k", "#l", "#x", "#i", "#r", "#n"].map((s) => p.$(s).value), ["Full Stack Developer", "Bengaluru, Delhi", "4", "", "", "Full Stack Developer jobs"]);
  assert.deepEqual([r.need, /outline/.test(p.line("#e")), p.line("#s"), p.line("#menu")], ["Email ID", true, "", ""], "what it demands first, and never the link in the menu");
  p.$("#e").value = "a@gmail.com";
  r = p.look(x);
  assert.deepEqual([r.need, /outline/.test(p.line("#s")), p.w.pressed.includes("s")], [undefined, true, false]);
  p.user("#s");
  p.$("#cjaFrm").remove(); delete p.w.applyalterAlerts; // the next page: nothing of this one is left
  assert.equal(p.look(x).at, "saved");
}
{ // five alerts already (the user's Naukri, 2027-01-02: we said it was made): not made until an old one is replaced, and ours are not offered for it
  const row = (n, id) => `<tr><td>${n}</td><td><a id="${id}" href="#">Replace Alert</a></td></tr>`;
  const p = page(`<div class="msgBar"><div class="cnt">You have already created 5 Job Alerts. To continue creating this alert, you need to replace an existing alert.</div></div><table>${row("Full Stack Developer jobs", "own")}${row("React Js Developer", "old")}</table>`, "https://www.naukri.com/alert/manage?raId=1");
  const x = { kind: "naukri", role: "MERN Stack Developer", mine: ["Full Stack Developer jobs", "MERN Stack Developer jobs"], place: "Pune", years: 4 };
  p.w.sessionStorage.setItem("aa-alert-k", "999999");
  assert.deepEqual([p.look(x).at, p.line("#own"), /outline/.test(p.line("#old")), p.w.pressed], ["full", "", true, []]);
  p.user("#old");
  p.w.document.body.innerHTML = "<h1>Jobs matching your Alert</h1>"; delete p.w.applyalterAlerts;
  assert.equal(p.look(x).at, "saved");
}
{ // Indeed
  const p = page(`<main><div id="b"><p>Get new jobs for this search by email</p><input type="email" id="m"><button id="s">Activate</button></div></main>`, "https://in.indeed.com/jobs?q=x");
  assert.equal(p.look({ kind: "indeed", email: "a@gmail.com" }).at, "form");
  assert.equal(p.$("#m").value, "a@gmail.com");
  p.user("#s");
  p.$("#b").innerHTML = "<p>Your job alert is activated</p>";
  p.wait(1000);
  assert.equal(p.look({ kind: "indeed" }).at, "saved");
  assert.deepEqual(p.w.pressed, []);
}
const US = "alerts+7f3a91@in.applyalter.in";
{ // Gmail: our address in its window, Next is the user's
  const p = page(`<div><button id="add">Add a forwarding address</button></div><div id="o"></div>`, "https://mail.google.com/mail/u/0/#settings/fwdandpop");
  p.$("#add").onclick = () => { p.$("#o").innerHTML = `<div role="dialog"><p>Please enter a new forwarding email address:</p><input id="i"><button id="n">Next</button><button>Cancel</button></div>`; };
  assert.deepEqual(p.look({ kind: "gm-add", address: US }), { at: "page", pressed: false });
  assert.equal(p.look({ kind: "gm-add", address: US }).at, "form");
  assert.equal(p.$("#i").value, US);
  assert.equal(p.w.applyalterAlerts.framed.id, "n");
  assert.deepEqual(p.w.pressed, ["add"]);
  p.user("#n");
  p.$("#o").innerHTML = "";
  assert.deepEqual(p.look({ kind: "gm-add", address: US }), { at: "page", pressed: true });
  assert.deepEqual(p.w.pressed, ["add"]);
}
{ // a Gmail without that button (the user's own, 2027-01-02): what stands there forwards every mail, so nothing is touched
  const p = page(`<table><tr><td>Forwarding:</td><td><table><tr><td><input type="radio" id="off" checked></td><td>Disable forwarding</td></tr><tr><td><input type="radio" id="on"></td><td>Forward a copy of incoming mail to <input id="i"> and <select><option>keep</option></select></td></tr></table></td></tr></table>`, "https://mail.google.com/mail/u/0/#settings/fwdandpop");
  assert.deepEqual(p.look({ kind: "gm-add", address: US }), { at: "page", pressed: false, everything: true });
  assert.deepEqual([p.$("#i").value, p.$("#on").checked, p.w.pressed], ["", false, []]);
}
for (const field of [`<input type="text" id="t">`, `<button id="a">Add forwarding address</button>`]) { // the filter's second window: a box to type in, or (the real one, 2027-01-02) no address yet
  const real = field.includes("button");
  const p = page(`<div role="dialog"><div><input type="checkbox" id="s"><label for="s">Star it</label></div><div><input type="checkbox" id="f" ${real ? "disabled" : ""}><label for="f">Forward it</label> ${field}</div><div id="c" role="button">Create filter</div></div>`, "https://mail.google.com/mail/u/0/#create-filter/from=x");
  const x = { kind: "gm-filter", from: "x", address: US };
  p.look(x);
  const r = p.look(x);
  if (!real) {
    assert.deepEqual([r.ticked, r.address, p.$("#t").value, p.$("#s").checked, p.w.pressed], [true, true, US, false, ["f"]], "Create filter is theirs");
    continue;
  }
  assert.deepEqual([r, p.w.applyalterAlerts.framed.id, p.w.pressed], [{ at: "form", add: true, covered: false }, "a", []], "the address first, the red box on that button, nothing pressed");
  p.user("#a");
  p.$("[role=dialog]").remove(); // whatever Gmail opens now is left alone
  assert.deepEqual([p.look(x).at, p.w.applyalterAlerts.frame], ["adding", null]);
  p.$("body").innerHTML = `<div role="dialog"><input id="n"><button id="next">Next</button></div>`; // its window for the address, over any page
  assert.equal(p.look({ key: "gm-add", kind: "gm-add", address: US }).at, "form");
  assert.deepEqual([p.$("#n").value, p.w.applyalterAlerts.framed.id, p.w.pressed], [US, "next", []]);
}
{ // added before: still to confirm, or done
  const at = (rest) => page(`<table><tr><td><span>${US}</span>${rest}</td></tr></table>`, "https://mail.google.com/mail/u/0/#settings/fwdandpop").look({ kind: "gm-add", address: US });
  assert.deepEqual(at("<span>Verify the address</span><button>Verify</button>"), { at: "there", pending: true });
  assert.deepEqual(at(""), { at: "there", pending: false });
}
for (const [who, want] of [[US, "form"], ["other@x.com", "page"]]) { // Google's small window: the red line on Proceed, only for our address; the press is theirs
  const p = page(`<form>Forwarding mail to <b>${who}</b><br><input type="submit" id="go" value="Proceed"><input type="button" id="no" value="Cancel"></form>`, "https://mail-settings.google.com/mail/u/0/?scd=1");
  assert.equal(p.look({ kind: "gm-proceed", address: US }).at, want);
  assert.deepEqual([/outline/.test(p.line("#go")), p.line("#no"), p.w.pressed], [want === "form", "", []]);
}
for (const takes of [true, false]) { // "A confirmation link has been sent": OK is ours; a Gmail that doesn't take it gets the red box
  const p = page(`<table><tr><td>Verify ${US} <a>Re-send email</a> <a id="rm">Remove address</a></td></tr></table><div role="dialog"><h1>Add a forwarding address</h1><p>A confirmation link has been sent to ${US} to verify permission.</p><button id="ok">OK</button></div>`, "https://mail.google.com/mail/u/0/#settings/fwdandpop");
  const x = { key: "gm-add", kind: "gm-add", address: US };
  if (takes) p.$("#ok").onclick = () => p.$("[role=dialog]").remove();
  p.look(x);
  p.wait(1500);
  if (takes) assert.deepEqual([p.look(x), p.w.pressed], [{ at: "there", pending: true }, ["ok"]], "and on to waiting for Google's email");
  else {
    p.look(x);
    p.wait(1500);
    assert.deepEqual([p.look(x).theirs, p.w.applyalterAlerts.framed.id, p.w.pressed], [true, "ok", ["ok", "ok"]]);
  }
}
for (const [to, want] of [[US, "have"], ["other@x.com", "none"]]) { // the list of filters (from memory)
  const p = page(`<table><tr><td>The following filters are applied to all incoming mail:</td></tr><tr><td><div>Matches: <b>from:(x)</b></div><div>Do this: Forward to ${to}</div></td></tr></table>`, "https://mail.google.com/mail/u/0/#settings/filters");
  assert.equal(p.look({ kind: "gm-list", address: US }).at, want);
}
{ // "Re-send email" is pressed by us, once; never "Remove address"
  const p = page(`<table><tr><td><b>Verify ${US}</b> <span role="link" id="re">Re-send email</span> <span role="link" id="rm">Remove address</span></td></tr></table>`, "https://mail.google.com/mail/u/0/#settings/fwdandpop");
  const x = { kind: "gm-add", address: US };
  assert.deepEqual([p.look(x), p.w.pressed], [{ at: "there", pending: true }, []]);
  p.look({ ...x, resend: true });
  p.look({ ...x, resend: true });
  assert.deepEqual(p.w.pressed, ["re"]);
}
{ // Google's link
  const p = page(`<p>Please confirm forwarding mail of a@gmail.com to ${US}</p><form><input type="submit" id="c" value="Confirm"></form>`, "https://mail-settings.google.com/mail/vf-x");
  p.$("form").addEventListener("submit", (e) => e.preventDefault());
  assert.equal(p.look({ kind: "gm-confirm" }).at, "form");
  p.user("#c");
  p.wait(2000);
  assert.equal(p.look({ kind: "gm-confirm" }).at, "saved");
}
{ // the filter: From filled, then "Forward it to" ticked by us, the last Create filter by the user
  const from = "jobalerts-noreply@linkedin.com OR alert@indeed.com";
  const p = page(`<div role="dialog" id="o"><label>From<input id="f"></label><label>Subject<input id="u"></label><button id="c1">Create filter</button></div>`, "https://mail.google.com/mail/u/0/#create-filter/from=x");
  const x = { kind: "gm-filter", from, address: US };
  let heard = 0;
  for (const t of ["click", "keydown"]) p.$("#c1").addEventListener(t, () => { heard++; });
  const look = () => { const r = p.look(x); p.wait(1000); return r.at; };
  assert.deepEqual([look(), heard], ["page", 0], "first the words");
  assert.deepEqual([look(), heard], ["search", 0], "then the red line at once: Gmail takes no press of ours");
  const framed = () => (p.w.applyalterAlerts.frame?.isConnected ? p.w.applyalterAlerts.framed.id : "");
  assert.deepEqual([framed(), p.line("#c1")], ["c1", ""], "a box of our own over it, Gmail's button untouched");
  { // "Search" closed it: said once, and the next one starts afresh
    const was = p.$("#o").innerHTML;
    p.$("#o").innerHTML = "";
    const got = [];
    for (let i = 0; i < 5; i++) { got.push(!!p.look(x).closed); p.wait(1000); }
    assert.deepEqual(got, [false, false, false, true, false]);
    p.$("#o").innerHTML = was;
    p.look(x);
    p.wait(1000);
    assert.deepEqual([p.look(x).at, p.$("#f").value], ["search", from]);
  }
  assert.equal(p.$("#f").value, from);
  assert.equal(p.$("#u").value, "");
  p.user("#c1");
  p.$("#o").innerHTML = `<div><label><input type="checkbox" id="skip">Skip the Inbox</label></div><div><label><input type="checkbox" id="fw">Forward it to:</label> <span>${US}</span></div><div><label><input type="checkbox" id="del">Delete it</label></div><button id="c2">Create filter</button>`;
  p.look(x);
  assert.deepEqual(p.look(x), { at: "form", ticked: true, address: true, covered: false });
  assert.equal(p.$("#del").checked || p.$("#skip").checked, false);
  assert.deepEqual(p.w.pressed, ["fw"]);
  p.user("#c2");
  p.$("#o").remove();
  assert.equal(p.look(x).at, "saved");
}

/* ---- Gmail from start to end, as the user's own went (2027-01-02): settings without the button, filter, address, Google's window, its email, Confirm, the filter again, done */
(async () => {
  const src = read("alerts.js"), from = src.indexOf("async function gmailConnect("), code = src.slice(from, src.indexOf("/* Runs in the page: another part of the Gmail", from));
  let now = 1e9, mail = "", asks = false, over = 0;
  const went = [], asked = [], u = {}, s = { site: "gmail", address: US, from: "x", email: "a@gmail.com" };
  const ctx = vm.createContext({ URL, Date: { now: () => now }, ALERT_LATE_MS: 12_000, GMAIL_WAIT_MS: 60_000, AA: { alertUrl: { gmail: () => "https://mail.google.com/g", filter: () => "https://mail.google.com/mail/#create-filter/x" } }, gmailTo: 0,
    updateKeep: async () => {}, alertMail: async () => mail, alertLater: () => { over = "later"; return false; }, googleAsks: async () => asks, inPage: async () => true, alertDone: async (_u, _s, how = "saved") => { over++; s.how = how; return false; },
    alertTo: async (_u, x, more) => { Object.assign(x, more); went.push(more.phase); return true; } });
  vm.runInContext(code, ctx);
  const tick = (r, waited = 2000) => { now += 1000; return ctx.gmailConnect(u, s, { waited, go: async (k) => { u.went = k; return true; }, see: async (x) => { if (x.resend) asked.push("resend"); return r; } }); };
  await tick({ at: "page", everything: true });
  await tick({ at: "search" });
  assert.deepEqual([u.words, u.todo], ["Press Create filter", true]);
  await tick({ at: "form", add: true });
  assert.deepEqual([u.words, u.todo], ["Press “Add forwarding address”", true]);
  await tick({ at: "adding" });
  assert.equal(u.went, "gm-add", "nothing is loaded over the window Gmail opens");
  await tick({ at: "form" });
  assert.match(u.words, /^Press Next/);
  await tick({ at: "page", pressed: true });
  assert.deepEqual([u.todo, /its own window/.test(u.words)], [false, true]);
  asks = true;
  await tick({ at: "page", pressed: true });
  assert.deepEqual([u.words, u.todo], ["Press Proceed in Google's window", true]);
  asks = false;
  await tick({ at: "sent", theirs: false });
  assert.equal(u.todo, false, "OK is ours");
  const cancelled = { ...s }; // the address taken out again: back to the filter, never "no place"
  await tick({ at: "page", everything: true }, 5000);
  assert.deepEqual([s.phase, s.direct], ["filter", true]);
  Object.assign(s, cancelled);
  went.length = 0;
  await tick({ at: "there", pending: true });
  await tick(null, 5000);
  assert.deepEqual([s.phase, u.todo], ["wait", false]);
  await tick(null, 21_000);
  await tick(null, 22_000);
  assert.deepEqual([asked, u.todo, u.late], [["resend"], false, false], "a slow mail: asked for once more by us, and nothing is red");
  assert.match(u.words, /^Your part is done/);
  assert.equal(u.wait, 60_000, "with the ring that counts down");
  await tick(null, 61_000);
  assert.equal(over, "later", "nobody is kept waiting for ever");
  over = 0;
  mail = "https://mail-settings.google.com/mail/vf-x";
  await tick(null);
  await tick({ at: "form" });
  assert.deepEqual([s.phase, u.words], ["confirm", "Press Confirm"]);
  const old = { ...s }, trail = went.length; // a link that doesn't work any more: a new one is asked for, once
  await tick({ at: "page" }, 13_000);
  assert.deepEqual([s.phase, s.bad, s.resent, u.went], ["add", mail, false, ""]);
  await tick({ at: "there", pending: true });
  assert.deepEqual([s.phase, s.had], ["wait", mail], "the dead link doesn't count again");
  for (const k of Object.keys(s)) delete s[k];
  Object.assign(s, old);
  went.length = trail;
  await tick({ at: "saved" });
  assert.deepEqual([s.phase, over], ["filter", 0], "confirmed: the filter is still to be made");
  await tick({ at: "have" });
  assert.deepEqual([over, s.how, s.end], [1, "right", "Already connected"], "a filter from before: nothing is made twice");
  over = 0;
  await tick({ at: "none" });
  assert.equal(s.listed, true);
  await tick({ at: "form", ticked: true, address: true });
  assert.equal(u.words, "Press Create filter");
  await tick({ at: "saved" });
  assert.deepEqual([over, went], [1, ["wait", "confirm", "filter", undefined]], "only now it is done");
})().catch((e) => { console.error(e); process.exit(1); });

(async () => { // only a link that wasn't there before counts; one from an earlier run does when its address still waits in Gmail (had: "")
  const src = read("alerts.js"), from = src.indexOf("async function alertMail("), ctx = vm.createContext({ Date: { now: () => (ctx.t += 5000) }, t: 1e9, api: async () => ({ gmail: { confirm: ctx.link } }), link: "old" });
  vm.runInContext(src.slice(from, src.indexOf("\n}\n", from) + 2), ctx);
  const s = {};
  assert.deepEqual([await ctx.alertMail(s), await ctx.alertMail(s)], ["", ""]);
  ctx.link = "new";
  assert.equal(await ctx.alertMail(s), "new");
  assert.equal(await ctx.alertMail({ had: "" }), "new");
})().catch((e) => { console.error(e); process.exit(1); });

/* ---- the steps, in the user's order */
(async () => {
  const store = {};
  const made = [];
  const area = { get: async (k) => ({ [k]: store[k] }), set: async (x) => Object.assign(store, x) };
  const ctx = vm.createContext({ Date, encodeURIComponent, chrome: { runtime: { sendMessage: async () => {} }, tabs: { create: async (x) => (made.push(x), { id: 9 }) }, storage: { session: area, local: area } } });
  vm.runInContext(read("share.js"), ctx);
  const A = (over = {}) => ({ address: US, from: "x", plan: { years: 4, alerts: { linkedin: plan, naukri: plan.slice(0, 2), indeed: plan.slice(0, 1) } }, sites: { linkedin: {}, naukri: {}, indeed: {} }, gmail: { state: "" }, ...over });
  const call = (a) => async (p) => (p === "/api/alerts" ? a : p.endsWith("freshness") ? { portals: [] } : {});
  const me = { id: 7, email: "a@gmail.com" };
  const steps = () => store.applyalterProfileRun.steps.map((s) => s.id);
  const run = () => store.applyalterProfileRun;
  // one site: read first, nothing is changed before the list was seen
  assert.equal(await ctx.AA.startSetup(me, call(A()), { site: "linkedin", here: { id: 3, index: 0 } }), true);
  assert.deepEqual([run().phase, [...run().queue], run().steps.length, run().then.back, run().went], ["read", ["linkedin"], 0, 3, "read-linkedin-0"]);
  assert.equal(made[0].url, "https://www.linkedin.com/in/me/");
  await ctx.AA.startSetup(me, call(A()), { site: "indeed" });
  assert.match(made[1].url, /^https:\/\/profile\.indeed\.com/);
  // its alerts: two at first, but every role counts as the user's own
  const al = await ctx.AA.alertsWhat(me, call(A()));
  assert.deepEqual([al.linkedin.length, al.all.length, al.gmail.address], [2, 3, US]);
  assert.equal(await ctx.AA.alertsWhat(me, call(A({ address: null }))), null, "no address for the emails: no promise of jobs from them");
  // one site's alerts put right again: this site only, no profile
  await ctx.AA.startSetup(me, call(A({ sites: { linkedin: { state: "on" }, naukri: {}, indeed: {} } })), { only: "linkedin" });
  assert.deepEqual([[...steps()], run().steps[0].list.length, run().phase], [["linkedinalerts"], 3, "do"]);
  assert.equal(made[2].url, "https://www.linkedin.com/jobs/alerts");
  assert.equal(run().steps[0].clean, undefined);
  await ctx.AA.startSetup(me, call(A({ sites: { linkedin: { state: "on", wrong: { out: 9, of: 10 } }, naukri: {}, indeed: {} } })), { only: "linkedin" });
  assert.equal(run().steps[0].clean, true, "old ones are only asked to go when they really send other jobs");
  await ctx.AA.startSetup(me, call(A()), { only: "gmail" });
  assert.deepEqual([...steps()], ["gmail"]);
  assert.equal(await ctx.AA.startSetup(me, call(A({ gmail: { state: "working" } })), { only: "gmail" }), false);
  // the old words back: only on the profile they were on
  assert.equal(await ctx.AA.startSetup(me, call(A()), { undo: true }), false);
  store.applyalterProfile = { 7: { slug: "aarav", old: { headline: "Old", about: "Was" } } };
  assert.equal(await ctx.AA.startSetup(me, call(A()), { undo: true }), true);
  assert.deepEqual([[...steps()], run().undo, made.at(-1).url], [["headline", "about"], true, "https://www.linkedin.com/in/aarav/edit/intro/"]);
  const url = new URL(ctx.AA.alertUrl.linkedin(plan[0], 4));
  assert.deepEqual([url.searchParams.get("keywords"), url.searchParams.get("location"), url.searchParams.get("geoId"), url.searchParams.get("f_E")], ["UI Developer", "Jaipur, India", "101716408", "3,4"]);
  assert.equal(new URL(ctx.AA.alertUrl.linkedin(plan[2], 0)).searchParams.get("f_WT"), "2");
  // the question about a wrong alert: asked the first time, then not again for a week
  const src = read("alerts.js"), from = src.indexOf("async function askAlerts(");
  const asked = [], kept = {};
  const q = vm.createContext({ state: { me }, gated: () => false, onHome: () => true, updateKept: async () => null, ALERT_ASKED: "k", SITE_NAME: { linkedin: "LinkedIn" }, AA: ctx.AA,
    chrome: { storage: { local: { get: async () => ({ ...kept }), set: async (x) => Object.assign(kept, x) } } },
    api: async () => ({ sites: { linkedin: { wrong: { out: 10, of: 12 } } } }), confirmModal: async (x) => (asked.push(x.title), false) });
  vm.runInContext(`${src.slice(from, src.indexOf("\n}\n", from) + 2)}; this.ask = askAlerts;`, q);
  await q.ask(); await q.ask();
  assert.deepEqual(asked, ["Your LinkedIn alert sends other jobs"]);
  // the setup never stops at an old alert; "Fix it" does, until "Go on"
  const from2 = src.indexOf("async function linkedInAlerts("), fns = `${src.slice(from2, src.indexOf("\n}\n", from2) + 2)}; this.run = linkedInAlerts;`;
  const old = async (s, r, oldAt) => {
    const u = {}, f = vm.createContext({ Date, AA: ctx.AA, updateKeep: async () => {}, alertTo: async (_, x, more) => (Object.assign(x, more), true) });
    vm.runInContext(fns, f);
    Object.assign(s, { site: "linkedin", list: plan.slice(0, 2), n: 0, phase: "", oldAt });
    await f.run(u, s, { waited: 0, go: async () => true, see: async () => r });
    return [s.phase, s.n, u.words || ""];
  };
  const bad = { at: "list", items: [{ title: "Data Entry", our: -1, wrong: true }, { title: "UI Developer", our: 0 }] };
  assert.deepEqual(await old({}, bad), ["set", 1, ""]);
  assert.match((await old({ clean: true }, bad))[2], /Data Entry.*pencil/);
  assert.deepEqual(await old({ clean: true, keep: true }, bad), ["set", 1, ""]);
  assert.equal((await old({ clean: true }, { at: "edit", items: [] }))[0], "");
  assert.equal((await old({}, { at: "page", items: [] }))[0], "");
  assert.deepEqual(await old({}, { at: "page", items: [] }, Date.now() - 11_000), ["set", 0, ""]);
  assert.deepEqual(await old({}, null, Date.now() - 11_000), ["set", 0, ""]);
  console.log("alerts.test: all right");
})().catch((e) => { console.error(e); process.exit(1); });
