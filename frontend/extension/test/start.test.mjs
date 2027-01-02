/* "Start" on the job list (share.js, site.js, background.js fromSite, startlist.js listedHere), with a pretend browser and server:
   node --test extension/test/start.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const plain = (x) => JSON.parse(JSON.stringify(x)); // made inside the pretend browser: another Object than ours
const job = (id, more) => ({ id, title: `Job ${id}`, status: "new", url: `https://b.com/${id}`, ...more });

function browser({ jobs = [], me = { id: 1 }, freshness = null, tabs = { 1: { id: 1, index: 0, url: "http://localhost:3000/dashboard", windowId: 3 } } } = {}) {
  const session = {}, local = {}, did = [], boxes = [], hears = {};
  let nextTab = 50;
  const on = (name) => ({ addListener: (f) => { const was = hears[name]; hears[name] = was ? async (...a) => { await was(...a); return f(...a); } : f; } }); // one after the other, as Chrome does
  const area = (o) => ({ get: async (k) => Object.fromEntries([k].flat().filter((x) => o[x] !== undefined).map((x) => [x, structuredClone(o[x])])), set: async (x) => void Object.assign(o, structuredClone(plain(x))), remove: async (k) => void delete o[k] });
  const w = {
    console, setTimeout, clearTimeout, setInterval: () => 0, Date, Promise, Set, Object, Math, URL, structuredClone,
    chrome: {
      storage: { session: area(session), local: area(local), onChanged: on("stored") },
      tabs: {
        get: async (id) => { if (!tabs[id]) throw new Error("no tab"); return tabs[id]; }, query: async () => Object.values(tabs), sendMessage: async () => "none",
        update: async (id, x) => { did.push(["go", id, x.url || (x.active ? "front" : "")]); return Object.assign(tabs[id], x); },
        create: async (x) => { const id = nextTab++; tabs[id] = { id, ...x }; did.push(["new", id, x.url]); return tabs[id]; }, onCreated: on("created"), onRemoved: on("removed"),
      },
      windows: { update: async () => {} }, action: { onClicked: on("clicked") }, webNavigation: { onDOMContentLoaded: on("loaded") },
      scripting: { executeScript: async (x) => { if (x.files?.[0] === "box.js") boxes.push(x.target.tabId); else if (x.files) did.push([x.files[0], x.target.tabId]); return []; } },
      runtime: { id: "me", getURL: (u) => u, onInstalled: on("installed"), onStartup: on("startup"), onMessage: on("message"), sendMessage: async () => {} },
    },
    fetch: async (url) => {
      const path = url.replace(/^https?:\/\/[^/]+/, "");
      const id = +(path.match(/^\/api\/jobs\/(\d+)$/)?.[1] || 0);
      const body = path === "/api/auth/me" ? me : path === "/api/profile/freshness" ? { portals: freshness === null ? [] : [{ portal: "linkedin", days: freshness }] } : jobs.find((j) => j.id === id);
      return { ok: !!body, status: body ? 200 : 404, json: async () => structuredClone(body) };
    },
  };
  w.globalThis = w;
  w.importScripts = (f) => vm.runInContext(read(f), w);
  vm.createContext(w);
  vm.runInContext(read("background.js"), w);
  const ask = (msg, sender = {}) => new Promise((r) => { if (hears.message({ type: "applyalter-site", ...msg }, { id: "me", frameId: 0, url: "http://localhost:3000/dashboard", tab: { ...tabs[1] }, ...sender }, (x) => r(x && plain(x))) !== true) r("ignored"); });
  return { w, session, local, did, boxes, hears, tabs, ask };
}

test("the website's Start: the first job that is still open, in a new tab with our box; the profile first when asked", async () => {
  const jobs = [job(4, { live_state: "closed" }), job(5, { status: "applied" }), job(6, { trust: { level: "scam" } }), job(7), job(8)];
  const a = browser({ jobs });
  assert.deepEqual(await a.ask({ do: "due" }), { ok: true, what: { linkedin: true, naukri: true } });
  assert.deepEqual(await a.ask({ do: "start", jobs: [4, 5, 99, 6, 7, 8], what: null, answer: "skip" }), { ok: true });
  await new Promise((r) => setTimeout(r, 10)); // the box is drawn right after the answer
  assert.deepEqual([a.did, a.boxes], [[["new", 50, "https://b.com/7"]], [50]]);
  assert.deepEqual([a.session.applyalterList.i, a.session.applyalterList.tabId, a.session.applyalterList.title], [4, 50, "Job 7"]);
  assert.deepEqual(await a.ask({ do: "due" }), { ok: true, what: null }, "skipped: not again this week");

  const b = browser({ jobs });
  assert.deepEqual(await b.ask({ do: "start", jobs: [7, 8], what: { linkedin: true, naukri: false }, answer: "update" }), { ok: true });
  assert.deepEqual(b.did, [["new", 50, "https://www.linkedin.com/in/me/"]]);
  assert.deepEqual([b.session.applyalterProfileRun.tabId, b.session.applyalterProfileRun.then, b.session.applyalterList.ids], [50, { list: true }, [7, 8]]);
  b.hears.removed(50);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(b.session.applyalterProfileRun.on, false, "its tab closed: it is over, nothing waits for it");

  assert.deepEqual(await browser({ jobs: jobs.slice(0, 3) }).ask({ do: "start", jobs: [4, 5, 6] }), { ok: false, none: true });
  assert.deepEqual(await browser({ freshness: 2 }).ask({ do: "due" }), { ok: true, what: null }, "updated two days ago in another browser");
});

test("the setup's popup on the website hears how far its own run is, and can bring its tab to the front", async () => {
  const b = browser();
  assert.deepEqual(await b.ask({ do: "run" }), { ok: false }, "nothing going on");
  const run = { on: true, tabId: 1, then: { back: 1 }, user: { email: "x@y.in" }, steps: [{ id: "about", site: "linkedin", status: "saved", text: "private" }, { id: "naukri", site: "naukri" }] };
  b.session.applyalterProfileRun = run;
  assert.deepEqual(await b.ask({ do: "run" }), { ok: true, run: { on: true, over: false, undo: false, part: "linkedin", steps: [{ id: "about", site: "linkedin", status: "saved", text: "Changed", off: false }, { id: "naukri", site: "naukri", status: "", text: "", off: false }] } }, "the sites only, no words of the profile");
  assert.deepEqual([await b.ask({ do: "show" }), b.did], [{ ok: true }, [["go", 1, "front"]]]);
  b.session.applyalterProfileRun = { ...run, on: false, over: { good: true } };
  assert.equal((await b.ask({ do: "run" })).run.over, true);
  b.session.applyalterProfileRun = { ...run, then: { back: 9 } };
  assert.deepEqual(await b.ask({ do: "run" }), { ok: false }, "another tab's run");
});

test("only our own website is listened to, and only numbers are taken", async () => {
  const b = browser({ jobs: [job(7)] });
  assert.equal(await b.ask({ do: "start", jobs: [7] }, { url: "https://evil.com/" }), "ignored");
  assert.equal(await b.ask({ do: "start", jobs: [7] }, { url: "http://localhost:3000.evil.com/" }), "ignored");
  assert.equal(await b.ask({ do: "start", jobs: [7] }, { frameId: 4 }), "ignored");
  assert.deepEqual(await b.ask({ do: "start", jobs: ["../auth/logout", -1, 1.5, null] }), { ok: false });
  assert.deepEqual(await b.ask({ do: "start", jobs: "7" }), { ok: false });
  assert.deepEqual(b.did, []);
  await b.hears.installed({ reason: "install" });
  assert.deepEqual(b.did, [["site.js", 1]], "just added: the open website hears it");
});

test("the next job opens in the list's own tab; a closed tab = a new one", async () => {
  const b = browser({ jobs: [job(7), job(8)] });
  const { AA } = b.w, call = async (p) => (await b.w.fetch(`http://x${p}`)).json();
  let l = await AA.newList(1, [7, 8, 8]);
  await AA.openInList(l, await AA.nextInList(l, call, 0));
  l = await AA.listKept(1);
  await AA.openInList(l, await AA.nextInList(l, call, 1));
  assert.deepEqual(b.did, [["new", 50, "https://b.com/7"], ["go", 50, "https://b.com/8"]]);
  assert.equal(await AA.nextInList(l, call, 2), null);
  delete b.tabs[50];
  l = await AA.listKept(1);
  await AA.openInList(l, { i: 0, job: job(7) }, { here: { id: 1, index: 0 } });
  assert.deepEqual(b.did.at(-1), ["new", 51, "https://b.com/7"]);
  assert.equal(await AA.listKept(2), null, "another account's list");
});

test("the list's job is known on its page, also after a board sent on to the company; never on another job's page", async () => {
  const b = browser();
  b.w.state = { me: { id: 1 } };
  b.w.looksLikeJob = () => true;
  vm.runInContext(`${read("startlist.js")}; globalThis.listedHere = listedHere;`, b.w);
  await b.w.AA.listKeep({ uid: 1, ids: [7, 8], i: 1, title: "React Developer (Pune)", tabId: 50, opening: 0 });
  const on = (title, tabId = 50) => b.w.listedHere({ tabId, title, tabUrl: "https://careers.acme.com/x" });
  assert.equal(await on("Senior React Engineer"), 8);
  assert.equal(await on("Accounts Executive"), null);
  assert.equal(await on("React Developer", 51), null, "another tab");
});

test("site.js passes on only what the website says to us, and says at once that it is here", async () => {
  const said = [], sent = [], hears = [];
  const win = { postMessage: (m) => said.push(plain(m)), addEventListener: (_, f) => hears.push(f), removeEventListener: (_, f) => hears.splice(hears.indexOf(f), 1) };
  const ctx = vm.createContext({ window: win, location: { origin: "http://localhost:3000" }, chrome: { runtime: { sendMessage: async (m) => { sent.push(plain(m)); return { ok: true }; } } } });
  vm.runInContext(read("site.js"), ctx);
  vm.runInContext(read("site.js"), ctx);
  assert.equal(hears.length, 1, "put there twice: one copy listens");
  assert.deepEqual(said[0], { from: "applyalter-extension", here: true });
  const good = { source: win, origin: "http://localhost:3000", data: { to: "applyalter-extension", re: 4, do: "start", jobs: [7] } };
  for (const bad of [{ source: {} }, { origin: "https://evil.com" }, { data: { ...good.data, do: "delete" } }, { data: { ...good.data, to: "x" } }, { data: null }]) hears[0]({ ...good, ...bad });
  assert.equal(sent.length, 0);
  hears[0](good);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual([sent[0].type, sent[0].do, said.at(-1)], ["applyalter-site", "start", { from: "applyalter-extension", re: 4, ok: true }]);
});

test("an update of the extension in the middle of the setup: the box and the run are put back (user, 2027-01-02)", async () => {
  const a = browser();
  a.session.applyalterOpenTabs = { 1: { folded: false }, 77: { folded: false } }; // 77 was closed meanwhile
  a.session.applyalterProfileRun = { on: true, tabId: 1, phase: "do" };
  a.session.applyalterSentForms = { 1: { answers: ["private"] } };
  a.hears.stored({ applyalterProfileRun: {} }, "session");
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(Object.keys(a.local.applyalterSpare.all).sort(), ["applyalterOpenTabs", "applyalterProfileRun"], "never what was typed into a form");
  for (const k of Object.keys(a.session)) delete a.session[k]; // what Chrome does
  await a.hears.installed({ reason: "update" });
  assert.deepEqual([plain(a.session.applyalterOpenTabs), a.session.applyalterProfileRun.phase, a.boxes], [{ 1: { folded: false } }, "do", [1]]);
  await a.hears.startup();
  assert.equal(a.local.applyalterSpare, undefined, "a new start of the browser throws it away");
});
