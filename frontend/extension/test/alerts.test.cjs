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
const LIST = "https://www.linkedin.com/jobs/jam/";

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
{ // none yet, and a page that says nothing
  assert.equal(page("<main><p>You don't have any job alerts</p></main>", LIST).look({ kind: "list", plan }).empty, true);
  assert.deepEqual(page("<main><p>Hello</p></main>", LIST).look({ kind: "list", plan }), { at: "page", empty: false, items: [] });
  assert.deepEqual(page("<form></form>", "https://www.linkedin.com/login").look({ kind: "list", plan }), { at: "login" });
}
{ // the last look: weekly is shown, its window gets lines on Daily, Email and Save
  const p = page(`<main><ul>${card("a", "UI Developer", "Jaipur · Weekly · Email")}${card("b", "UI Developer", "India (Remote) · Daily · Email")}</ul></main><div id="o"></div>`, LIST);
  const r = p.look({ kind: "list", plan, fix: true });
  assert.deepEqual(r.items.map((x) => [x.our, x.weekly]), [[0, true], [2, false]]);
  assert.match(p.line("#ae"), /outline/);
  p.$("#o").innerHTML = `<div role="dialog"><h2>Edit alert</h2><label id="ld"><input type="radio" name="f" id="daily">Daily</label><label><input type="radio" name="f" checked>Weekly</label><label id="lm"><input type="checkbox" id="mail" checked>Email</label><button id="s">Save</button></div>`;
  assert.equal(p.look({ kind: "list", plan, fix: true }).at, "manage");
  assert.match(p.line("#ld"), /outline/);
  assert.doesNotMatch(p.line("#lm"), /outline/);
  assert.match(p.line("#s"), /outline/);
  assert.deepEqual(p.w.pressed, []);
}
{ // our own box on the page is a "dialog" too (in a closed part Chrome lets us look into): never taken for the site's window
  const p = page(`<main><ul>${card("a", "UI Developer", "Jaipur · Weekly · Email")}</ul></main><div id="o"><div role="dialog"><label id="ld"><input type="radio">Daily</label><button id="s">Save</button></div></div>`, LIST);
  const host = p.w.document.createElement("div"), root = host.attachShadow({ mode: "closed" });
  root.innerHTML = '<div role="dialog" aria-label="ApplyAlter"></div>';
  p.w.document.documentElement.append(host);
  p.w.chrome = { dom: { openOrClosedShadowRoot: (el) => (el === host ? root : null) } };
  assert.equal(p.look({ kind: "list", plan, fix: true }).at, "manage");
}
{ // the switch on a search, and not another switch
  const p = page(`<main><label><input type="checkbox" id="x">Easy Apply</label><div><span>UI Developer in Jaipur</span><span>Set alert</span><button role="switch" aria-checked="false" id="s"></button></div></main>`, "https://www.linkedin.com/jobs/search/?keywords=x");
  assert.equal(p.look({ kind: "set" }).on, false);
  assert.match(p.line("#s"), /outline/);
  assert.deepEqual(p.w.pressed, []);
  p.$("#s").setAttribute("aria-checked", "true");
  assert.equal(p.look({ kind: "set" }).on, true);
  assert.doesNotMatch(p.line("#s"), /outline/);
  assert.deepEqual(page("<main><p>Jobs</p></main>", "https://www.linkedin.com/jobs/search/").look({ kind: "set" }), { at: "page" });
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
  assert.equal(p.look({ kind: "gm-add", address: US }).at, "page");
  assert.equal(p.look({ kind: "gm-add", address: US }).at, "form");
  assert.equal(p.$("#i").value, US);
  assert.match(p.line("#n"), /outline/);
  assert.deepEqual(p.w.pressed, ["add"]);
  p.user("#n");
  p.$("#o").innerHTML = "";
  assert.deepEqual(p.look({ kind: "gm-add", address: US }), { at: "page", pressed: true });
}
{ // added before: still to confirm, or done
  const at = (rest) => page(`<table><tr><td><span>${US}</span>${rest}</td></tr></table>`, "https://mail.google.com/mail/u/0/#settings/fwdandpop").look({ kind: "gm-add", address: US });
  assert.deepEqual(at("<span>Verify the address</span><button>Verify</button>"), { at: "there", pending: true });
  assert.deepEqual(at(""), { at: "there", pending: false });
}
{ // Google's link
  const p = page(`<p>Please confirm forwarding mail of a@gmail.com to ${US}</p><form><input type="submit" id="c" value="Confirm"></form>`, "https://mail-settings.google.com/mail/vf-x");
  p.$("form").addEventListener("submit", (e) => e.preventDefault());
  assert.equal(p.look({ kind: "gm-confirm" }).at, "form");
  p.user("#c");
  p.wait(2000);
  assert.equal(p.look({ kind: "gm-confirm" }).at, "saved");
}
{ // the filter: From filled, then "Forward it to" ticked by us, Create filter twice by the user
  const from = "jobalerts-noreply@linkedin.com OR alert@indeed.com";
  const p = page(`<div role="dialog" id="o"><label>From<input id="f"></label><label>Subject<input id="u"></label><button id="c1">Create filter</button></div>`, "https://mail.google.com/mail/u/0/#create-filter/from=x");
  const x = { kind: "gm-filter", from, address: US };
  assert.equal(p.look(x).at, "search");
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
  assert.equal(await ctx.AA.startSetup(me, call(A()), { here: { id: 3, index: 0 } }), true);
  assert.deepEqual([...steps()], ["headline", "about", "skills", "linkedinalerts", "naukri", "naukrialerts", "indeedalerts", "gmail"]);
  assert.equal(made[0].url, "https://www.linkedin.com/in/me/");
  assert.equal(store.applyalterProfileRun.then.back, 3);
  store.applyalterProfileRun = null;
  await ctx.AA.startSetup(me, call(A({ gmail: { state: "working" }, sites: { linkedin: { state: "on" }, naukri: {}, indeed: {} } })), { only: "linkedin" });
  assert.deepEqual([...steps()], ["linkedinalerts"]); // put right again: this site only, no profile
  assert.equal(made[1].url, "https://www.linkedin.com/jobs/jam/");
  store.applyalterProfileRun = null; store.applyalterProfile = {};
  await ctx.AA.startSetup(me, call(A({ address: null })));
  assert.deepEqual([...steps()], ["headline", "about", "skills", "naukri"]); // no address for the emails: no promise of jobs from them
  store.applyalterProfileRun = null;
  store.applyalterProfile = { 7: { day: new Date().toISOString(), later: 1 } };
  assert.equal(await ctx.AA.startSetup(me, call(A({ gmail: { state: "working" }, sites: { linkedin: { state: "on" }, naukri: { state: "on" }, indeed: { state: "on" } } }))), false);
  // "Start with LinkedIn" was pressed: both profiles open, also when they were done this week
  store.applyalterProfile = { 7: { done: new Date().toISOString(), looked: new Date().toLocaleDateString("en-CA") } };
  assert.equal(await ctx.AA.startSetup(me, call(A({ address: null }))), false);
  assert.equal(await ctx.AA.startSetup(me, call(A({ address: null })), { profiles: true }), true);
  assert.deepEqual([...steps()], ["headline", "about", "skills", "naukri"]);
  const url = new URL(ctx.AA.alertUrl.linkedin(plan[0], 4));
  assert.deepEqual([url.searchParams.get("keywords"), url.searchParams.get("location"), url.searchParams.get("f_E")], ["UI Developer", "Jaipur, India", "3,4"]);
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
  console.log("alerts.test: all right");
})().catch((e) => { console.error(e); process.exit(1); });
