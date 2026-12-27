/* Auto apply in the panel (ready/*.js), against a pretend server and a pretend Chrome.
     node --test extension/test/ready.test.mjs   (from frontend/) */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { JSDOM } = createRequire(path.join(here, "x.js"))("jsdom");
// The extension has no package.json, so Node would read ready/*.js as CommonJS: run a copy that says "module".
const dir = mkdtempSync(path.join(os.tmpdir(), "aa-ready-"));
cpSync(path.join(here, "..", "ready"), dir, { recursive: true });
writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
const load = (f) => import(pathToFileURL(path.join(dir, f)).href);

const dom = new JSDOM('<body><div class="panel-body"><main id="main"></main></div></body>');
const said = { toast: [], modal: [], sparks: [], crash: [] };
const on = { message: [], activated: [], updated: [] };
const tabs = new Map([[1, { id: 1, url: "https://example.com/", active: true, windowId: 1 }]]);
let active = 1;
const store = {};
let pageForm = null; // what applyForm reports on the open page
Object.assign(globalThis, {
  document: dom.window.document, window: dom.window,
  state: { baseUrl: "https://site.test", me: { id: 7 }, windowId: 1 },
  toast: (m) => said.toast.push(m), confirmModal: async () => true, showErrorModal: (m) => said.modal.push(m), errorTitle: () => "", needSparks: (m) => said.sparks.push(m),
  reportCrash: (e) => said.crash.push(e), refreshCoins() {}, noteAccount() {}, render() {},
  mountView: (n) => document.getElementById("main").replaceChildren(n),
  extractFromPage: "read", applyForm: "form", pageSaysApplied: "said",
  chrome: {
    runtime: { id: "ext", onMessage: { addListener: (f) => on.message.push(f) } },
    storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) } },
    scripting: { executeScript: async ({ target, func, args }) => [{ frameId: 0, result: func === "form" ? pageForm(args[0], target) : func === "said" ? false : { title: "", description: "" } }] },
    tabs: {
      query: async () => [tabs.get(active)], get: async (id) => tabs.get(id),
      create: async ({ url }) => { active = tabs.size + 1; tabs.set(active, { id: active, url, active: true, windowId: 1 }); return tabs.get(active); },
      onActivated: { addListener: (f) => on.activated.push(f) }, onUpdated: { addListener: (f) => on.updated.push(f) },
    },
  },
});
const calls = [];
let answer = () => [200, {}];
globalThis.fetch = async (url, o) => {
  const call = `${o.method} ${new URL(url).pathname.replace("/api/ar", "ar:").replace("/api", "app:")}`;
  calls.push(call);
  const [status, body, headers = {}] = answer(call, o.body ? JSON.parse(o.body) : null);
  if (status === "lost") throw new TypeError("network");
  return new Response(JSON.stringify(body), { status, headers });
};
const { makeQueue } = await load("prepare.js");
const { onlyThisCompany, proofAnswers } = await load("form.js");
const { jobKey, prune } = await load("seen.js");
const Q = (st) => ({ session: { status: "running" }, items: [{ id: 1, auto: true, state: st }] });

test("a failed step is given back with its reason and the queue goes on", async () => {
  let failed = false;
  calls.length = 0;
  answer = (c) => {
    if (c === "GET ar:/queue") return [200, Q(failed ? "failed" : "waiting")];
    if (c.endsWith("/claim")) return [200, { step: "score", job_id: 7 }];
    if (c === "POST app:/jobs/7/score") return [400, { detail: "Scoring failed" }];
    failed = true;
    return [200, {}];
  };
  const halts = [];
  await makeQueue({ changed() {}, halted: (h) => halts.push(h) }).run();
  assert.deepEqual(calls, ["GET ar:/queue", "POST ar:/items/1/claim", "POST app:/jobs/7/score", "POST ar:/items/1/release", "GET ar:/queue"]);
  assert.deepEqual(halts, []);
});

test("no sparks left: stops and asks, doesn't mark the job as failed", async () => {
  answer = (c) => (c === "GET ar:/queue" ? [200, Q("waiting")] : c.endsWith("/claim") ? [200, { step: "resume", job_id: 7 }] : c.endsWith("/resume") ? [402, { detail: "You need 3 sparks" }] : [200, {}]);
  const halts = [];
  await makeQueue({ changed() {}, halted: (h) => halts.push(h) }).run();
  assert.equal(halts[0].code, "sparks");
});

test("proof: an answer the user changed is theirs, an untouched one keeps its source", () => {
  const f = { filled: ["Email"], answers: { "Why us?": { answer: "I like maps.", source: "ai" }, "Notice period": { answer: "30 days", source: "saved" } },
    userAnswers: [{ question: "Why us? *", answer: "I love maps." }, { question: "Notice period", answer: "30 days" }, { question: "Shifts?", answer: "No" }] };
  assert.deepEqual(proofAnswers(f).map((a) => [a.question, a.source]), [["Email", "profile"], ["Why us?", "you"], ["Notice period", "saved"], ["Shifts?", "you"]]);
  assert.ok(onlyThisCompany("Why do you want to work here?") && !onlyThisCompany("Notice period"));
});

test("one key per job, and opened jobs are forgotten after 90 days", () => {
  assert.equal(jobKey("https://in.linkedin.com/jobs/view/react-dev-at-x-4012345678"), "li:4012345678");
  assert.equal(jobKey("https://Acme.com/jobs/1/#apply"), "https://acme.com/jobs/1");
  const now = Date.UTC(2026, 11, 25);
  assert.deepEqual(Object.keys(prune({ old: now - 91 * 86400_000, fresh: now - 5 }, now)), ["fresh"]);
});

// ------------------------------------------------------------------ the whole way, once
const text = () => document.getElementById("main").textContent;
const press = (label) => {
  const b = [...document.querySelectorAll("#main button")].find((x) => x.textContent.startsWith(label));
  assert.ok(b, `no "${label}" button in: ${text()}`);
  assert.ok(!b.disabled, `"${label}" is disabled`);
  b.click();
};
async function until(ok, what) {
  for (let i = 0; i < 100; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail(`${what}: ${text()} ${JSON.stringify(said)}`);
}

test("start, open the best job, prepare, fill, submit, next job", async () => {
  const setup = { mode: "manual", cover_letter: true, roles: [{ name: "React Developer", aliases: [] }], skills: [] };
  const job = (n, more) => ({ title: `React Developer ${n}`, company: `Acme ${n}`, location: "Pune", url: `https://boards.test/${n}`, posted: "", group: "ready", age: 1, why: ["React match"], notes: [], roles: ["React Developer"], short: false, ...more });
  let session = null;
  let item = null;
  let left = ["score", "resume", "cover_letter"];
  const view = () => ({ ...item, left, state: item.applied ? "applied" : item.job_id ? (left.length ? "waiting" : "ready") : "open", auto: item.auto ?? false, score: 82 });
  answer = (c, body) => {
    if (c === "GET ar:/session") return [200, { session, setup, per_job: 6, max_sparks: 90, balance: 50, free: false, rates: {} }];
    if (c === "GET ar:/setup") return [200, { setup, suggested: setup }];
    if (c === "POST ar:/sessions") { session = { id: 3, status: "running", role: "React Developer", max_sparks: 90 }; return [200, { session, setup }]; }
    if (c === "GET ar:/jobs") return [200, { jobs: [job(1), job(2), job(3, { group: "gap" })], removed: [], duplicates: 0 }];
    if (c === "POST ar:/items") { item = { id: body.url.endsWith("1") ? 11 : 12, job_id: null, url: body.url, apply_url: "", title: body.title, company: body.company, location: "Pune", group: "ready", why: [], notes: [], price: 6 }; return [200, { item: view(), removed: null }]; }
    if (c === "POST ar:/items/11/work") { item.job_id = 70; item.auto = body.auto; return [200, { item: view() }]; }
    if (c === "GET ar:/queue") return [200, { session, items: item?.job_id ? [view()] : [], spent: { prep: 0, all: 0 } }];
    if (c === "POST ar:/items/11/claim") return [200, { step: left[0], job_id: 70, from_job_id: null }];
    if (/^POST app:\/jobs\/70\/(score|resume|cover-letter)$/.test(c)) { left = left.slice(1); return [200, {}]; }
    if (c === "PATCH ar:/items/11") { item.auto = body.auto ?? item.auto; return [200, { item: view() }]; }
    if (c === "GET ar:/items/11") return [200, { item: view() }];
    if (c === "POST app:/jobs/70/apply/fill") return [200, { application_id: 900, resume: { file_name: "Asha.pdf", pdf_base64: "" }, profile: {}, cover_letter: null, missing: [] }];
    if (c === "PUT ar:/items/11/proof") { item.applied = true; item.proof = { answers: body.answers, confirmed_by: body.confirmed_by, at: "2026-12-26T10:00:00", resume: "Asha.pdf" }; return [200, { item: { ...view(), proof: item.proof } }]; }
    if (c === "GET app:/jobs/70/people") return [200, { result: null, configured: false }];
    return [200, {}];
  };
  pageForm = (mode) => (mode === "fill" ? { found: true, filled: ["Email"], attached: true, questions: [], sensitive: 1 } : { empty: [] });

  window.ApplyReady ?? (await load("ready.js"));
  window.ApplyReady.mount();
  await until(() => text().includes("Roles: React Developer"), "start screen");
  press("Start");
  await until(() => text().includes("Open next (2)") && text().includes("Big gap (1)"), "ordered list");
  press("Open the best job");
  await until(() => text().includes("Prepare this job"), "job screen");
  assert.equal(tabs.get(active).url, "https://boards.test/1");
  press("Prepare this job");
  await until(() => text().includes("Next: Match score"), "first step");
  press("Do the rest for me");

  await until(() => text().includes("Ready. Now apply."), "prepared");

  // the post opens the company's form in a tab of its own: still the same job
  tabs.set(50, { id: 50, url: "https://acme.test/form", openerTabId: active, active: true, windowId: 1 });
  active = 50;
  on.activated.forEach((f) => f({ tabId: 50, windowId: 1 }));
  await until(() => text().includes("Fill this form"), "form tab");
  press("Fill this form");
  await until(() => text().includes("Check before I submit") && text().includes("Attached"), "filled form");
  assert.equal(window.ApplyReady.owns(900), true);

  on.message.forEach((f) => f({ type: "applyalter-submit", state: "confirmed", appId: 900, jobId: 70 }, { id: "ext", tab: { id: 50 } }));
  await until(() => text().includes("The page confirmed it."), "saved as applied");
  assert.ok(calls.includes("POST app:/jobs/70/applications/900/submitted"));
  assert.equal(window.ApplyReady.owns(900), false);
  press("Next job");
  await until(() => tabs.get(active).url === "https://boards.test/2" && text().includes("React Developer 2") && text().includes("Prepare this job"), "next job");
  assert.deepEqual([said.modal, said.crash], [[], []]);

  // LinkedIn pages are never read or filled
  tabs.set(60, { id: 60, url: "https://www.linkedin.com/jobs/view/4012345678/", active: true, windowId: 1 });
  active = 60;
  on.activated.forEach((f) => f({ tabId: 60, windowId: 1 }));
  await new Promise((r) => setTimeout(r, 50));
  press("Jobs");
  assert.ok(!text().includes("Check the job on this page"));

  session = null; // the next person has none
  window.ApplyReady.reset();
  await until(() => !text().includes("Acme 1"), "forgotten on another account");

  // "Start auto apply" on the website: no start screen, straight to the best job not opened yet
  for (const k of Object.keys(store)) delete store[k];
  item = null;
  left = ["score", "resume", "cover_letter"];
  active = 1;
  window.ApplyReady.mount();
  await window.ApplyReady.go();
  assert.equal(tabs.get(active).url, "https://boards.test/1");
  assert.ok(text().includes("Prepare this job"), text());
  assert.deepEqual([said.modal, said.crash], [[], []]);
});
