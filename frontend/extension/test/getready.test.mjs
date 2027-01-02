/* "Get this job ready" (getready.js) and the open job's page (jobpage.js) with a pretend server: node --test extension/test/getready.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const panel = read("panel.js").replace(/\r\n/g, "\n");
const fromPanel = (name) => panel.match(new RegExp(`^function ${name}\\([\\s\\S]*?^}`, "m"))[0];
const src = `${read("share.js")}\n${fromPanel("buildFixSteps")}\n${read("jobpage.js")}\n${read("getready.js")}\n${read("connect.js")}\n${read("followup.js")}\n${read("gmail.js")}\n${read("finish.js")}\n${read("startlist.js")}`;
const person = { name: "Priya Sharma", url: "https://www.linkedin.com/in/priya", headline: "Recruiter" };

function setup({ look = null, job = {}, page = null, people = { email_finder: true, result: { recruiters: [person], managers: [] } }, fail = {}, yes = true, store = {}, builder = null, scan = null, bank = [], match = 70, found = () => ({ email: "priya@acme.com", charged: true }), starts = [], byId = {}, due = { said: "", what: null } } = {}) {
  const calls = [], mails = [], popups = [], toasts = [], fills = [], saved = [], sent = [], tabs = [];
  const w = {
    console, setTimeout, Date, Promise, Set, Object, Math,
    state: { me: { id: 1, setup: { resume: true }, coin_rates: { score: 1, resume: 3, cover_letter: 2, people: 3, email: 1, linkedin_note: 1, email_find: 1 } }, view: "tab", tab: "match", busy: 0, page, job: { id: 7, title: "Dev", description: "short", ...job } },
    activeTabId: async () => 1,
    chrome: { runtime: { sendMessage: async () => {} }, tabs: { get: async (id) => ({ id }), update: async (id, x) => void tabs.push([id, x.url]), create: async (x) => (tabs.push(["new", x.url]), { id: 9 }) }, scripting: { executeScript: async () => [{ result: look }] }, storage: { local: { get: async () => structuredClone(store), set: async (x) => void Object.assign(store, structuredClone(x)) }, session: { get: async () => structuredClone(store), set: async (x) => void Object.assign(store, structuredClone(x)) } } },
    askProfile: async () => (w.asked = (w.asked || 0) + 1, due), updateFirst: async (x) => void (w.updated = x), showErrorModal: (m) => popups.push(`error: ${m}`), onHome: () => false, renderHome() {}, pollRun() {},
    ownTab: async () => [{ id: 1, index: 0 }],
    sleep: () => new Promise((r) => setTimeout(r, 0)),
    isOpenJob: (id) => w.state.job?.id === id,
    patchJob: (id, x) => (w.isOpenJob(id) ? !!Object.assign(w.state.job, x) : false),
    refreshOpenJob: async () => w.patchJob(7, { tailored_resume: { a: 1 } }),
    tUniq: (l) => [...new Set(l)], openExtSheet: (t, fn) => { w.sheet = { title: t }; fn({ replaceChildren: (n) => (w.sheet.node = n) }); }, closeExtSheet: () => { const f = w.state.onSheetClose; w.state.onSheetClose = null; f?.(); },
    freshRo: (id) => ({ jobId: id, mode: "", notes: {}, emails: {} }), peopleOf: (p) => p?.result ? [...p.result.recruiters, ...p.result.managers] : [], mailButton: (_, t) => w.h("button", { text: t }), tailoredPdf() {}, linkedinSearch: () => "", initialsOf: () => "PS",
    lookupUrl: (u) => u.split("?")[0], looksLikeJob: () => true, sameAccount: async () => true, render() {}, refreshCoins() {}, noteScreen() {}, renderTabbar() {}, scrollMainTop() {}, needsSetup: () => false, setView() {}, userMessage: (e) => e.message,
    scanForm: async () => scan, document: { querySelector: () => null, visibilityState: "visible" }, act: (_, __, fn) => fn(),
    fillThisForm: async () => { w.state.applySession = { jobId: 7 }; fills.push({ resume: !!w.state.job.tailored_resume, letter: w.state.job.cover_letter }); },
    mountView: (n) => (w.page = n), costTip: () => "", fitLabel: () => "Good match", daysAgo: () => "2d ago", tailorChangeItems: () => [1, 2], QL_SKILLS: [], onLinkedIn: () => false, onJobPage: () => true,
    applyChoice: (j) => ({ resume: j.tailored_resume ? "tailored" : "master", cover: !!j.cover_letter }), openDetails() {}, plainHead: (t) => w.h("h2", { text: t }),
    // elements as plain objects: enough to read the words and press the buttons
    h: (tag, props, ...kids) => ({ tag, dataset: {}, ...props, kids: kids.flat().filter(Boolean), addEventListener(_, f) { this.onclick = f; }, querySelector: () => null }),
    icon: (n) => ({ icon: n, kids: [] }), safeUrl: (u) => u,
    rateOf: (k) => w.state.me.coin_rates[k], toast: (t) => toasts.push(t), needSparks: (m) => popups.push(`sparks: ${m}`),
    confirmModal: async (o) => { popups.push(o.text || words(o.body)); const box = o.check && all(o.body).find((n) => n.tag === "input"); if (box) { box.value = w.types || ""; if (yes && !o.check()) return false; } return yes; }, fieldTip: () => w.h("i"), upsertSavedJobCache() {},
    api: async (path, { method = "GET", body } = {}) => {
      const what = path.replace("/api/jobs/7", "");
      if (path === "/api/skill-bank") { if (method === "PUT") saved.push(body); return { items: bank }; }
      if (path === "/api/resume/builder") return { resume: builder };
      if (path === "/api/jobs/start-list") return { jobs: starts };
      const other = path.match(/^\/api\/jobs\/(\d+)$/);
      if (other && +other[1] !== 7) { if (!byId[other[1]]) throw Object.assign(new Error("gone"), { status: 404 }); return byId[other[1]]; }
      if (method !== "GET") { calls.push(what); sent.push([what, body]); }
      if (method !== "GET" && fail[what]) throw Object.assign(new Error("no"), { status: fail[what] });
      if (what === "/people") return method === "GET" ? { configured: true, email_finder: true, result: null } : people;
      return { "/score": { ...w.state.job, score: match, missing: [] }, "/resume": {}, "/cover-letter": { cover_letter: "Dear team" }, "/email": { hr_email: { subject: "s", body: "b" } }, "/people/email": found(body), "/linkedin-note": { note: "Hi Priya" }, "/api/followups": [], "/description": body }[what];
    },
  };
  w.globalThis = w;
  vm.createContext(w);
  vm.runInContext(`${src}; renderJob = () => {}; Object.assign(globalThis, { startReady, jobMain, emptyPage, loadReady, askReady, readyAsked, askSkills, beginReady, readyFill, readySure, findWho, messagePage, postMail, connectPage, mailAfterConnect, connectKey, jobDone });`, w);
  w.state.apply = { scan };
  w.startMail = async (j, p, to) => void mails.push([p?.name || "", to]);
  return { w, calls, mails, popups, toasts, store, fills, saved, sent, tabs };
}

const all = (n) => (n && typeof n === "object" ? [n, ...(n.kids || []).flatMap(all)] : []); // every element in it
const mailAsked = (s) => s.popups.filter((p) => /Opens in Gmail/.test(p)).length;
const words = (n) => (typeof n === "string" ? n : [n.text, ...n.kids.map(words)].filter(Boolean).join(" "));
const said = ([body, dock]) => words({ kids: [...body.flat().filter(Boolean), dock].filter(Boolean) });

test("one yes writes the resume and nothing else; the recruiter is asked about after it", async () => {
  const { w, calls, popups } = setup({ yes: false });
  await w.loadReady(w.state.job);
  await w.startReady();
  assert.deepEqual(calls, ["/resume"], "no letter, no search, no mail: nobody asked for them");
  assert.equal(popups.length, 1);
  assert.match(popups[0], /Match the job.*Resume Ready.*3 Find the recruiter.*4 Mail the recruiter.*Up to 4 sparks, less if no email is found/);
  await w.startReady();
  assert.deepEqual([calls.length, popups.length], [1, 1], "nothing is made, paid for or asked twice");
});

test("yes to the recruiter: person and checked email, still no mail; then the page offers to write it", async () => {
  const { w, calls } = setup();
  await w.loadReady(w.state.job);
  await w.startReady();
  assert.deepEqual(calls, ["/resume", "/people", "/people/email"]);
  assert.equal(w.state.tab, "match", "the job's page stays; its line shows the search");
  assert.equal(w.state.ready.person.email, "priya@acme.com");
  const [body, dock] = w.messagePage();
  assert.match(said([body, dock]), /Priya Sharma.*priya@acme\.com.*with your resume for it attached.*Open in Gmail/);
  await all({ kids: body.flat().filter(Boolean) }).find((n) => n.tag === "button" && /Write it here/.test(words(n))).onclick();
  assert.equal(calls.at(-1), "/email");
  assert.match(said(w.messagePage()), /Resume for this job.*Goes with the mail.*Other app Open in Gmail/);
});

test("Start connecting shows the list and works on the first; the line's arrow only opens the list", async () => {
  const { w } = setup({ job: { tailored_resume: { a: 1 }, score: 70 } });
  const opened = [], went = [];
  let open;
  Object.assign(w, { ownTab: async () => [{ id: 1, index: 0 }], act: (_, __, fn) => fn() });
  Object.assign(w.chrome, { runtime: { sendMessage: async () => {} }, tabs: { get: async (id) => ({ id, status: "complete" }), update: async (id, x) => went.push([id, x]), create: (x) => { opened.push(x.url); return new Promise((r) => { open = () => r({ id: 5 }); }); } } });
  w.state.people = { configured: true, email_finder: true, result: { recruiters: [person, { name: "Rahul Jain", url: "https://www.linkedin.com/in/rahul" }], managers: [] } };
  w.state.connects = {};
  await w.loadReady(w.state.job);
  const row = () => all({ kids: w.jobMain()[0].flat().filter(Boolean) }).find((n) => n.class === "jp-row" && /Find the recruiter/.test(words(n)));
  const link = () => all({ kids: w.jobMain()[0].flat().filter(Boolean) }).find((n) => n.class === "cl-link" && /connecting|Go on/.test(words(n)));
  row().onclick();
  assert.deepEqual([w.state.tab, opened], ["connect", []]);
  w.state.tab = "match";
  assert.match(words(link()), /Start connecting with 2 people/);
  const started = link().onclick();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(w.state.tab, "connect");
  assert.match(said(w.connectPage()), /Priya Sharma Opening the profile….*Rahul Jain(?!.*Opening the).*Opening LinkedIn…/);
  assert.match(words(row()), /Working on it.*Opening LinkedIn…/);
  open();
  await started;
  assert.deepEqual([opened, w.state.tab, went.splice(0).map(([id, x]) => [id, x.active])], [[person.url], "connect", [[5, true]]], "LinkedIn comes to the front once it has loaded");
  Object.assign(Object.values(w.state.connects)[0], { at: "send" });
  assert.match(said(w.connectPage()), /0 of 2 done.*Priya Sharma Your note is in\. Press Send.*Go to LinkedIn/);
  w.state.tab = "match";
  assert.match(words(row()), /Connecting: 0 of 2 done/);
  await link().onclick();
  assert.deepEqual([opened.length, went.length, went[0][0], went[0][1].url], [1, 1, 5, undefined], "in the middle of someone: the same tab, not loaded again");
});

test("everybody asked to connect: the mail is asked about by itself, once, then written and shown", async () => {
  const done = (w) => (w.state.connects = { [w.connectKey(7)]: { jobId: 7, on: false, finished: true, people: [{ ...person, status: "request" }] } });
  const found = { email_finder: true, result: { recruiters: [{ ...person, email: "priya@acme.com" }], managers: [] } };
  const open = async (people, yes = true, types = "") => { const s = setup({ yes, people, job: { tailored_resume: { a: 1 }, score: 70 } }); s.w.state.people = people; s.w.types = types; s.w.state.connects = {}; await s.w.loadReady(s.w.state.job); assert.equal(s.popups.length, 0, "not before the last request"); done(s.w); s.w.state.tab = "connect"; await s.w.mailAfterConnect(); return s; };
  const a = await open(found);
  assert.match(a.popups[0], /Find the recruiter Priya Sharma.*4 Mail the recruiter.*1 spark for the mail/);
  assert.deepEqual([a.calls, a.mails, a.w.state.tab], [[], [["Priya Sharma", "priya@acme.com"]], "match"], "Gmail opens at once, the job's page stays");
  a.w.state.ready.sentMail = { to: "Priya Sharma" };
  assert.match(said(a.w.jobMain()), /Done Mail the recruiter Sent to Priya Sharma/);
  await a.w.mailAfterConnect();
  assert.equal(a.popups.length, 1);
  const no = await open(found, false);
  assert.deepEqual([no.calls, no.w.state.tab], [[], "match"]);
  // the address isn't known yet: looked up on the same yes
  const look = await open({ email_finder: true, result: { recruiters: [person], managers: [] } });
  assert.match(look.popups[0], /First we look for the email\. Up to 2 sparks/);
  assert.deepEqual([look.calls, look.mails.length, look.popups.length], [["/people/email"], 1, 1]);
  // none, and no way to look: it is asked for in the popup; without one nothing is paid and the job's page stays
  const bare = { email_finder: false, result: { recruiters: [person], managers: [] } };
  const typed = await open(bare, true, "priya@acme.com");
  assert.match(typed.popups[0], /Do you have Priya's email\?/);
  assert.deepEqual([typed.calls, typed.mails], [[], [["Priya Sharma", "priya@acme.com"]]]);
  assert.match(said(typed.w.jobMain()), /with the email you gave.*Not written yet.*Mail Priya/);
  const none = await open(bare, false);
  assert.deepEqual([none.calls, none.popups.length, none.w.state.tab], [[], 1, "match"]);
  assert.match(said(none.w.jobMain()), /Mail the recruiter Skipped, no email for Priya/);
  assert.match(said(none.w.messagePage()), /Do you have their email\?.*Go on to the form/);
  assert.match(said(none.w.jobMain()), /Priya Sharma, no email found.*Skipped, no email for Priya/);
});

test("a job opened again goes on with the step that is next: skipped and asked people are remembered", async () => {
  const two = { email_finder: true, result: { recruiters: [{ ...person, email: "priya@acme.com" }, { name: "Rahul Jain", url: "https://www.linkedin.com/in/rahul" }], managers: [] } };
  const open = async (skipped, x = {}) => { const s = setup({ people: two, yes: false, job: { tailored_resume: { a: 1 }, score: 70, ...x.job }, store: { applyalterReady: { "1:7": { skipped } } } }); s.w.state.people = two; s.w.state.jobFrom = x.from || null; s.w.state.fu = { on: true, jobs: [{ id: 7, people: [{ url: person.url, status: "sent" }] }] }; await s.w.loadReady(s.w.state.job); await new Promise((r) => setTimeout(r, 20)); return s; };
  const a = await open({ "https://www.linkedin.com/in/rahul": 1 });
  assert.match(a.popups[0], /4 Mail the recruiter/);
  assert.ok(a.store.applyalterReady["1:7"].skipped, "kept when the job's page writes its own part");
  assert.equal(mailAsked(await open({})), 1, "one left on the list doesn't hold the mail back");
  assert.match(said(a.w.jobMain()), /1 asked, 1 skipped.*Nothing to do now Mail the recruiter Skipped for now.*Apply Press Apply on the page/);
  assert.ok(a.store.applyalterReady["1:7"].skipMail);
  assert.equal((await open({ "https://www.linkedin.com/in/rahul": 1 }, { from: "jobs" })).popups.length, 0, "looked at from a list: no question");
  assert.equal((await open({ "https://www.linkedin.com/in/rahul": 1 }, { job: { hr_email: { body: "b" } } })).popups.length > 0, true, "written, not sent: go on with it or not?");
  const line = (s) => all({ kids: s.w.jobMain()[0].flat().filter(Boolean) }).find((n) => /^jp-row/.test(n.class) && /^(\S+ ){0,5}Form /.test(words(n)));
  a.w.state.ready.skipMail = false; // the mail is still to come
  assert.deepEqual([line(a).tag, line(a).class, !!line(a).onclick], ["div", "jp-row dim", false], "no form: grey, nothing to press");
  a.w.state.apply.scan = { found: true };
  assert.equal(line(a).tag, "button");
});

test("everything done: only applying is left; applied: the next job", async () => {
  const people = { email_finder: true, result: { recruiters: [{ ...person, email: "priya@acme.com" }], managers: [] } };
  const open = async (x = {}) => { const s = setup({ people, yes: false, page: { readable: true, tabUrl: "https://acme.com/job" }, look: { word: "Apply", closed: false }, ...x, job: { tailored_resume: { a: 1 }, score: 70, ...x.job }, store: { applyalterReady: { "1:7": { askedWho: true, ...x.kept } }, ...x.store } }); s.w.state.people = people; s.w.state.connects = x.alone ? {} : { [s.w.connectKey(7)]: { jobId: 7, on: false, people: [{ ...person, status: "request" }] } }; s.w.state.fu = {}; await s.w.loadReady(s.w.state.job); await new Promise((r) => setTimeout(r, 900)); return s; };
  const left = await open({ kept: { sentMail: { to: "Priya Sharma" } } });
  assert.match(left.popups[0], /Mail the recruiter Sent to Priya Sharma.*5 Apply/);
  assert.match(said(left.w.jobMain()), /Only Apply is left Everything else for this job is done.*Sent to Priya Sharma.*Apply Press Apply on the page.*Show me Apply/);
  assert.match(said((await open({ alone: true, kept: { sentMail: { to: "x" } } })).w.jobMain()), /Only Apply is left The other steps are done or skipped/, "nobody was asked to connect");
  const open2 = await open({ alone: true });
  assert.equal(open2.popups.length, 0, "the mail is still to come");
  assert.doesNotMatch(said(open2.w.jobMain()), /Only Apply/);
  const over = await open({ kept: { sentMail: { to: "x" } }, look: { word: "", closed: true } });
  await new Promise((r) => setTimeout(r, 20));
  assert.doesNotMatch(said(over.w.jobMain()), /Only Apply/, "it takes no applications");

  // the best one of the start list that fits; nothing that fits = "Find more jobs?"
  const skills = { id: 11, title: "Skills", skill_count: 6, url: "https://b.com/11" }, weak = { id: 10, title: "Weak", score: 30, url: "https://b.com/10" }, react = { id: 12, title: "React Dev", company: "Zeta", score: 81, url: "https://b.com/12" };
  for (const [starts, want] of [[[react, skills, weak], 12], [[skills, weak], 11], [[weak], null]]) {
    const s = await open({ yes: true, starts, kept: { sentMail: { to: "Priya Sharma" }, saidApply: true } });
    s.w.state.job.status = "applied";
    await s.w.jobDone(s.w.state.job, { undo: () => {} });
    await new Promise((r) => setTimeout(r, 20));
    if (!want) {
      assert.match(s.popups[0], /^We look for the best jobs for your roles/);
      assert.deepEqual([s.tabs, s.calls.at(-1)], [[], "/api/run"]);
      continue;
    }
    assert.match(s.popups[0], /Nothing left to do here\. We remind you to follow up.*Your best next job/);
    assert.deepEqual(s.tabs, [["new", `https://b.com/${want}`]]);
    s.w.state.next = null;
    s.w.jobMain();
    await new Promise((r) => setTimeout(r, 10));
    if (want === 12) assert.match(said(s.w.jobMain()), /Go to next job React Dev at Zeta, 81% match/);
  }
  // inside a list: its next open job, in the list's own tab; a closed and a deleted one are passed over
  const list = { uid: 1, ids: [7, 13, 14, 15], i: 0, title: "Dev", tabId: 1, opening: 0 };
  const mid = await open({ yes: true, starts: [react], store: { applyalterList: list }, byId: { 13: { id: 13, title: "Shut", live_state: "closed", url: "https://b.com/13" }, 15: { id: 15, title: "Vue Dev", url: "https://b.com/15" } }, kept: { sentMail: { to: "Priya Sharma" }, saidApply: true } });
  mid.w.state.job.status = "applied";
  await mid.w.jobDone(mid.w.state.job);
  await new Promise((r) => setTimeout(r, 20));
  assert.match(mid.popups[0], /Your best next job.*Vue Dev/);
  assert.deepEqual([mid.tabs, mid.store.applyalterList.i, mid.store.applyalterList.title], [[[1, "https://b.com/15"]], 3, "Vue Dev"]);
  // the list is over: a better one from outside it, never one that was passed over
  const end = await open({ yes: false, starts: [react, skills], store: { applyalterList: { ...list, ids: [12, 7], i: 1 } }, kept: { sentMail: { to: "Priya Sharma" }, saidApply: true } });
  end.w.state.job.status = "applied";
  await end.w.jobDone(end.w.state.job);
  assert.match(end.popups[0], /Your best next job.*Skills/);
  const close = await open({ alone: true, starts: [react] });
  close.w.state.job.status = "applied";
  await close.w.jobDone(close.w.state.job, { more: " 2 answers saved for next time." });
  assert.match(close.popups.at(-1), /You can still write to Priya/);
  assert.deepEqual(close.toasts, ["Marked as applied. 2 answers saved for next time."]);
});

test("the page says the job is over: the form's line and the button say it too", async () => {
  const s = setup({ look: { word: "", closed: true }, page: { readable: true, tabUrl: "https://acme.com/job" }, job: { tailored_resume: { a: 1 }, score: 70 }, store: { applyalterReady: { "1:7": { noPerson: true, askedWho: true } } } });
  await s.w.loadReady(s.w.state.job);
  s.w.jobMain();
  await new Promise((r) => setTimeout(r, 10));
  assert.match(said(s.w.jobMain()), /Form This job takes no applications now.*Applications are closed/);
});

test("the first has no checked email: the next ones are tried, at most three; none = no mail is offered", async () => {
  const many = { email_finder: true, result: { recruiters: [1, 2, 3, 4].map((n) => ({ name: `R${n} X`, url: `u${n}` })), managers: [] } };
  const a = setup({ people: many, found: (b) => (b.url === "u2" ? { email: "r2@acme.com" } : { email: null }) });
  await a.w.loadReady(a.w.state.job);
  await a.w.startReady();
  assert.equal(a.calls.filter((c) => c === "/people/email").length, 2);
  assert.equal(a.w.state.ready.person.name, "R2 X");
  const b = setup({ people: many, found: () => ({ email: null }) });
  await b.w.loadReady(b.w.state.job);
  await b.w.startReady();
  assert.equal(b.calls.filter((c) => c === "/people/email").length, 3);
  const text = said(b.w.messagePage());
  assert.match(text, /No checked email for R1.*so we don't write it.*Do you have their email\?.*Write a LinkedIn note/);
  assert.doesNotMatch(text, /Write the email/);
  assert.match(said(b.w.jobMain()), /R1 X, no email found/);
});

test("an address in the post is used, free; other addresses in it are not", async () => {
  const { w, calls, popups } = setup({ job: { description: "Interested? Share your CV at HR@acme.co.in." } });
  await w.loadReady(w.state.job);
  await w.startReady();
  assert.deepEqual([calls, popups], [["/resume"], []]);
  assert.match(said(w.messagePage()), /In the job post.*hr@acme\.co\.in.*Open in Gmail/);
  assert.equal(w.postMail({ description: "For disability accommodations contact help@acme.com" }), "");
  assert.equal(w.postMail({ description: "Report fraud: write to safe@acme.com" }), "");
});

test("a typed email and a paid note survive a page change", async () => {
  const store = { applyalterReady: { "1:7": { person, noEmail: true, notes: { [person.url]: "Hi Priya" }, own: { [person.url]: "p@acme.com" } } } };
  const { w } = setup({ store, job: { tailored_resume: { a: 1 } } });
  await w.loadReady(w.state.job);
  assert.match(said(w.messagePage()), /p@acme\.com.*Open in Gmail/);
  assert.equal(w.state.ro.notes[person.url], "Hi Priya");
});

test("short of sparks: one question, and nothing after it", async () => {
  const { w, popups, calls } = setup({ fail: { "/resume": 402 } });
  await w.loadReady(w.state.job);
  await w.startReady();
  assert.deepEqual([popups.length, calls], [1, ["/resume"]]);
});

test("the mail's question comes until it is answered, and on a press on its line", async () => {
  const bare = { email_finder: false, result: { recruiters: [person], managers: [] } };
  const store = { applyalterReady: { "1:7": { person, askedMail: true } } }; // an older build wrote askedMail before the answer
  const open = async (x = {}) => { const s = setup({ store, people: bare, job: { tailored_resume: { a: 1 }, score: 70 }, ...x }); s.w.state.people = bare; s.w.state.connects = { [s.w.connectKey(7)]: { jobId: 7, on: false, finished: true, people: [{ ...person, status: "request" }] } }; s.w.state.fu = {}; await s.w.loadReady(s.w.state.job); await new Promise((r) => setTimeout(r, 900)); return s; };
  const a = await open({ yes: false });
  assert.equal(mailAsked(a), 1, "asked when the job is opened again");
  assert.match(a.popups[1], /Match the job 70% match.*Find the recruiter Priya Sharma, 1 person asked.*Mail the recruiter Skipped.*5 Apply Press Apply on the page\. We fill the form, you press Submit/, "no to the mail: only applying is left");
  assert.match(said(a.w.jobMain()), /Mail the recruiter Skipped, no email for Priya/);
  const b = await open({ yes: true });
  assert.equal(b.popups.length, 0, "no is an answer, and the last popup comes once per job");
  b.w.types = "priya@acme.com";
  const row = () => all({ kids: b.w.jobMain()[0].flat().filter(Boolean) }).find((n) => n.class === "jp-row" && /Mail the recruiter/.test(words(n)));
  await row().onclick();
  assert.deepEqual([b.popups.length, b.mails, b.w.state.tab || "match"], [1, [["Priya Sharma", "priya@acme.com"]], "match"], "pressed: asked again, no page in between");
  await row().onclick();
  assert.equal(b.w.state.tab, "outreach", "with an address its page has the words");
});

test("the search fails: the line says it, the person can be looked for again", async () => {
  const { w } = setup({ fail: { "/people": 502 } });
  await w.loadReady(w.state.job);
  await w.startReady();
  assert.ok(w.state.job.tailored_resume);
  assert.match(said(w.messagePage()), /Find who to write to.* no .*I have their email.*Find the recruiter/);
});

test("the open page's full text replaces a cut-off post, first", async () => {
  const { w, calls } = setup({ page: { readable: true, description: "word ".repeat(300) } });
  await w.loadReady(w.state.job);
  await w.startReady();
  assert.equal(calls[0], "/description");
});

const FORM = { found: true, resumeUpload: true, fields: 8 };
test("the job's page: its lines in the popup's order and always one next button", async () => {
  const see = (w, x = {}) => { Object.assign(w.state.job, x); return said(w.jobMain()); };
  const { w } = setup({ store: { applyalterReady: { asked: ["j7"] } }, page: { readable: true, tabUrl: "https://www.naukri.com/job-1" }, job: { score: 82 } });
  await w.loadReady(w.state.job);
  assert.match(see(w), /82%.*Resume Written for this job.*Find the recruiter And an email.*Mail the recruiter With your resume.*Form We fill it when it opens(?!.*Cover letter).*Get this job ready/);
  await w.startReady();
  assert.match(see(w), /Priya Sharma, email found.*Mail the recruiter Not written yet.*Mail Priya/);
  assert.match(see(w, { hr_email: { body: "b" } }), /Written, not sent yet.*Mail Priya Opens in Gmail/);
  w.state.ready.mailed = { x: true };
  assert.match(see(w), /Written, to Priya Sharma.*Put this resume on Naukri/);
  w.state.job.hr_email = null;
  w.state.apply.scan = FORM;
  assert.match(see(w), /Open on this page.*Fill the form/, "no letter is needed for the form");
  assert.match(see(w, { hr_email: { body: "b" } }), /Written, to Priya Sharma/);
  assert.match(see(w, { status: "applied", applied_at: "x" }), /Sent 2 days ago.*Write to Priya/);
  assert.match(see(w, { status: "shortlisted", applied_at: null, trust: { level: "scam" } }), /looks like a scam.*Not for me/);
});

test("the popup comes once per job and names the price", async () => {
  const { w, popups } = setup({ yes: false });
  let ran = 0;
  await w.askReady(() => ran++);
  await w.askReady(() => ran++);
  assert.equal(popups.length, 1);
  assert.match(popups[0], /^1 Match the job.*2 Resume.*3 Find the recruiter.*4 Mail the recruiter.*You press Send.*4 sparks for 1 and 2\. We ask before the rest/);
  assert.equal(ran, 0);
  assert.equal(w.asked, 1, "the profile is asked about before it, once");
});
test("a job that was open already: yes to the profile goes there first, then this job's popup comes", async () => {
  for (const [said, went] of [["update", { linkedin: true }], ["skip", undefined]]) {
    const { w, popups } = setup({ due: { said, what: { linkedin: true } } });
    let ran = 0;
    await w.askReady(() => ran++);
    assert.deepEqual([w.updated, popups.length, ran], [went, 1, 1]);
  }
});

test("the one yes fills the open form too: once, as soon as the resume is there", async () => {
  const { w, fills } = setup({ scan: FORM });
  await w.loadReady(w.state.job);
  await w.readyFill();
  assert.equal(fills.length, 0, "nobody said yes yet");
  await w.startReady();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(JSON.parse(JSON.stringify(fills)), [{ resume: true }]);
  assert.equal(w.state.tab, "apply");
  await w.readyFill();
  assert.equal(fills.length, 1);
});
test("on LinkedIn the open form is asked about first, once; no = nothing is filled", async () => {
  const done = { tailored_resume: { a: 1 }, cover_letter: "x", hr_email: {} };
  for (const yes of [true, false]) {
    const { w, fills, popups } = setup({ scan: FORM, job: done, yes, store: { applyalterReady: { "1:7": { yes: true } } }, page: { readable: true, title: "Dev", tabUrl: "https://www.linkedin.com/jobs/view/1" } });
    await w.loadReady(w.state.job);
    await w.readyFill();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(popups.length, 1);
    assert.match(popups[0], /^Dev\. We fill it.*You check it and press Submit/);
    assert.equal(fills.length, yes ? 1 : 0);
  }
});
test("the form in a new tab: the yes from the job's tab counts there", async () => {
  const store = {}, done = { tailored_resume: { a: 1 }, cover_letter: "x", hr_email: {} };
  const a = setup({ store });
  await a.w.loadReady(a.w.state.job);
  await a.w.startReady();
  const b = setup({ store, scan: FORM, job: done });
  b.w.state.applyContext = { jobId: 7, from: "linkedin.com" };
  await b.w.loadReady(b.w.state.job);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(b.fills.length, 1);
});
test("not filled by itself: a guessed job, another post, a sign-in page, a failed resume, an applied job", async () => {
  const done = { tailored_resume: { a: 1 }, cover_letter: "x", hr_email: {} };
  const tries = {
    guess: [{}, { applyContext: { jobId: 7 } }],
    "another post": [{ page: { readable: true, title: "Accounts Manager" } }, { applyContext: { jobId: 7, from: "x.com" } }],
    "sign-in": [{ scan: { ...FORM, login: true } }, {}],
    applied: [{ job: { ...done, status: "applied" } }, {}],
    "failed resume": [{ job: { ...done, tailored_resume: null }, fail: { "/resume": 500 } }, {}],
  };
  for (const [name, [opts, state]] of Object.entries(tries)) {
    const { w, fills } = setup({ scan: FORM, job: done, ...opts });
    Object.assign(w.state, state);
    await w.loadReady(w.state.job);
    await w.startReady();
    await w.readyFill();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fills.length, 0, name);
  }
});
test("the form's page offers a resume first, not once it exists", async () => {
  const { w } = setup({ yes: false });
  Object.assign(w.state.apply, { profile: { profile: { email: "a@b.in" }, missing: [], fields: {} }, history: [], filesFor: 7, files: [] });
  await w.loadReady(w.state.job);
  const a = w.state.apply;
  a.scan = FORM;
  assert.match(said(w.emptyPage(w.state.job, a)), /Form found on this page.*Make a resume for this job first\?.*Main resume.*Fill the form/);
  const done = Object.assign(w.state.job, { tailored_resume: {} });
  const text = said(w.emptyPage(done, a));
  assert.match(text, /Resume for this job.*Fill the form/);
  assert.doesNotMatch(text, /for this job first/);
});

test("asked once per job: saving it gives it a number, not a second popup", async () => {
  const page = { url: "https://acme.com/jobs/1?utm=a", tabUrl: "https://acme.com/jobs/1?utm=a", title: "Dev", company: "Acme" };
  const { w, popups, store } = setup({ page, yes: false });
  const saved = { ...w.state.job, company: "Acme", url: "https://acme.com/jobs/1" };
  w.state.job = null;
  await w.askReady(() => {});
  w.state.job = saved;
  await w.askReady(() => {});
  assert.equal(popups.length, 1);
  assert.ok(store.applyalterReady.asked.includes("j7"));
  w.state.job = { ...saved, id: 8, title: "Other", url: "https://acme.com/jobs/2" };
  await w.askReady(() => {});
  assert.equal(popups.length, 2, "another job is asked about");
});

test("started by its button: no popup after that, and what the run kept stays", async () => {
  const { w, popups, store } = setup();
  await w.loadReady(w.state.job);
  await w.startReady();
  const before = popups.length; // the recruiter question
  w.state.view = "tab";
  w.state.job = { ...w.state.job, tailored_resume: null };
  await w.askReady(() => {});
  assert.equal(popups.length, before);
  assert.equal(store.applyalterReady["1:7"].person.email, "priya@acme.com");
});

/* the questions sheet, by its words */
const wordsOf = (n) => (typeof n === "string" ? n : [n.text, ...(n.kids || []).map(wordsOf)].filter(Boolean).join(" "));
const tap = (w, words) => { const b = all(w.sheet.node).find((n) => n.tag === "button" && wordsOf(n).trim() === words); assert.ok(b, `no button "${words}"`); return b.onclick(); };
const job = { score: 70, missing: ["Vue", "Jaipur location", "5+ years experience", "GraphQL", "Docker"], master_resume: { experience: [{ company: "Acme" }] } };
const waitFor = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise((r) => setTimeout(r, 2)); };

test("the companies are asked for when the job doesn't bring them: a new job never has only one choice", async () => {
  const { w } = setup({ job: { score: 70, missing: ["Basic Python"] }, builder: { experience: [{ company: "Acme" }, { company: "Acme" }, { title: "Experience", company: "" }, { company: "Zeta" }] } });
  w.askSkills(w.state.job);
  await new Promise((r) => setTimeout(r, 20));
  assert.match(words(w.sheet.node), /Have you used Python\?.*Yes, at Acme Yes, at Zeta Yes, in a side project Yes, in a course or college/);
});

test("the job's missing skills are asked before anything is written; the answers are kept, then the work starts", async () => {
  const { w, calls, saved, sent } = setup({ job, bank: [{ label: "docker" }] });
  await w.loadReady(w.state.job);
  const run = w.beginReady();
  await waitFor(() => w.sheet);
  assert.match(wordsOf(w.sheet.node), /Question 1 of 2/, "a place, years and what was answered before are not asked");
  assert.deepEqual(calls, []);
  tap(w, "Yes, at Acme"); tap(w, "Yes, in a side project"); tap(w, "Save");
  assert.match(wordsOf(w.sheet.node), /Have you used GraphQL/);
  tap(w, "No");
  all(w.sheet.node).find((n) => n.tag === "input").value = "";
  tap(w, "Write it now");
  await run;
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [
    { label: "Vue", kind: "skill", has: true, source: "work", place: "Acme", detail: "also in a side project" },
    { label: "GraphQL", kind: "skill", has: false, source: "", place: "", detail: "" }]);
  assert.deepEqual(JSON.parse(JSON.stringify(sent.find(([p]) => p === "/resume")[1])), {});
});

test("closing the questions makes nothing; skipping them makes it with what was answered", async () => {
  const a = setup({ job });
  await a.w.loadReady(a.w.state.job);
  const run = a.w.beginReady();
  await waitFor(() => a.w.sheet);
  a.w.closeExtSheet();
  await run;
  assert.deepEqual([a.calls, a.saved], [[], []]);
  a.w.sheet = null;
  const again = a.w.beginReady(); // the button still works
  await waitFor(() => a.w.sheet);
  tap(a.w, "Skip, just write it");
  await again;
  assert.ok(a.calls.includes("/resume") && !a.saved.length);
});

test("nothing missing, or a resume already there: no questions", async () => {
  for (const x of [{ score: 90, missing: [] }, { ...job, tailored_resume: { a: 1 } }]) {
    const { w } = setup({ job: x });
    await w.loadReady(w.state.job);
    await w.beginReady();
    assert.equal(w.sheet, undefined);
  }
});

test("the match comes first: a weak one is asked about before the resume is paid for", async () => {
  for (const [match, yes, want] of [[70, false, ["/score", "/resume"]], [30, false, ["/score"]], [30, true, ["/score", "/resume", "/people", "/people/email"]]]) {
    const { w, calls } = setup({ match, yes });
    await w.loadReady(w.state.job);
    await w.beginReady();
    assert.deepEqual(calls, want, `${match}% ${yes}`);
  }
  const short = setup({ fail: { "/score": 402 } });
  await short.w.loadReady(short.w.state.job);
  await short.w.beginReady();
  assert.deepEqual(short.calls, ["/score"]);
});

/* ---- the resume in Gmail's open mail: the function that runs in the page, with a pretend page */
test("Gmail: the file goes in the mail's box once, and only counts when Gmail shows it", () => {
  const run = (docs, host = "mail.google.com") => {
    const w = { location: { hostname: host }, document: docs, File: class { constructor(b, name) { this.name = name; } }, Uint8Array, Event: class { constructor(t) { this.type = t; } },
      DataTransfer: class { files = []; items = { add: (f) => this.files.push(f) }; } };
    w.window = w;
    return vm.runInContext(`(${fromPanel("gmailFile")})`, vm.createContext(w));
  };
  const box = { accept: "", dispatchEvent(e) { this.said = e.type; } };
  let shown = [];
  const doc = { querySelector: () => box, querySelectorAll: () => shown };
  const f = run(doc);
  shown = [{ getAttribute: () => "", textContent: "Asha_Acme", childElementCount: 0 }];
  assert.equal(f({ name: "Asha_Acme.pdf" }), "box", "words like it on the page don't count before we put it there");
  assert.equal(f({ name: "Asha_Acme.pdf", bytes: [1] }), "put");
  assert.deepEqual([box.files[0].name, box.said], ["Asha_Acme.pdf", "change"]);
  assert.equal(f({ name: "Asha_Acme.pdf" }), "there");
  assert.equal(run(doc, "accounts.google.com")({ name: "a.pdf", bytes: [1] }), "", "never on a sign-in page");
});
