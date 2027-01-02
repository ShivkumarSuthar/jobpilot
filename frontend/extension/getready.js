/* "Get this job ready" (user, 2026-12-27): the user opens a job, says yes once, and it goes in four steps, in this order (user,
   2026-12-29): 1 match the job, 2 resume, 3 find the recruiter, 4 mail them. The yes is for 1 and 2; the open form gets the resume. Everything else is asked for first (user, 2026-12-29: sparks must not go on things nobody needs yet):
   the recruiter and a checked email are looked for on a yes of its own, and the mail is written only once there is an
   address to send it to. Submit, Send and Connect stay the user's (LinkedIn bans accounts whose invites are sent by software).
   Plain script loaded after panel.js, using its globals. Nothing is made twice: what is saved with the job counts as done. */
const READY_KEY = "applyalterReady"; // local storage, so it outlives the browser: job -> {person, noPerson, noEmail, notes, own, mailed, askedWho, skipMail, sentMail, saidApply, skipped, at, yes}, asked: jobs the popup was shown for
const READY_WAIT = 120_000; // a run whose page went away is still finishing on the server for about this long
const READY_JOBS = 150; // the newest jobs are kept
const READY_ASKED = 600; // up to three names a job
const readyFor = (id) => (state.ready && state.ready.jobId === id ? state.ready : null);
const readyKey = (id) => `${state.me?.id}:${id}`;

async function readyKept() { return (await chrome.storage.local.get(READY_KEY).catch(() => ({})))[READY_KEY] || {}; }
/* One change after another: two at once each wrote back what they had read, and one of them was lost. */
let readyLine = Promise.resolve();
const readyChange = (fn) => (readyLine = readyLine.then(async () => {
  const all = await readyKept();
  fn(all);
  for (const k of Object.keys(all).filter((x) => x !== "asked").slice(0, -READY_JOBS)) delete all[k];
  await chrome.storage.local.set({ [READY_KEY]: all }).catch(() => {});
}).catch(() => {}));
const readyKeep = (run) => readyChange((all) => {
  const k = readyKey(run.jobId), { skipped, sentMail, mailed } = all[k] || {}; // written by the LinkedIn tab (connect.js) and the Gmail tab (gmail.js)
  delete all[k]; // the newest last
  all[k] = { skipped, sentMail, person: run.person, noPerson: run.noPerson, noEmail: run.noEmail, notes: run.notes, own: run.own, mailed: { ...mailed, ...run.mailed }, askedWho: run.askedWho, skipMail: run.skipMail, saidApply: run.saidApply, at: run.at, yes: run.yes };
});

/* The first look at a job: what an earlier page (or an earlier day) already made. */
async function loadReady(j) {
  const run = (state.ready = { jobId: j.id, doing: new Set(), failed: {}, loading: true });
  const [all, people] = await Promise.all([readyKept(), state.people ? state.people : api(`/api/jobs/${j.id}/people`).catch(() => null)]);
  if (state.ready !== run || !isOpenJob(j.id)) return;
  Object.assign(run, all[readyKey(j.id)] || {}, { loading: false, askedMail: false });
  if (people && !state.people) state.people = people;
  if (!run.person) run.person = readyPerson(people);
  readyMessages(run);
  readyDraw(run);
  // The page changed while it was being made: the server is finishing it, so wait instead of paying for it again.
  if (run.at && Date.now() - run.at < READY_WAIT && !j.tailored_resume) {
    run.waiting = true;
    readyDraw(run);
    while (isOpenJob(j.id) && state.ready === run && Date.now() - run.at < READY_WAIT && !state.job.tailored_resume) {
      await sleep(5000);
      const fresh = await api(`/api/jobs/${j.id}`).catch(() => null);
      if (fresh && patchJob(j.id, { tailored_resume: fresh.tailored_resume, tailored_match: fresh.tailored_match })) readyDraw(run);
    }
    run.waiting = false;
    readyDraw(run);
  }
  readyNext(run);
}

/* Everyone found at the company, recruiters first, and the best one of them: the one whose checked email is known. */
/* Who is likely to read a message (user, 2026-12-29): the ones who look at candidates every day come first (1), then senior
   recruiters and HR managers (2), then team leads and people the user knows (3). Heads, directors and founders get too many and
   come last (4); in a small company with nobody else they are first all the same. A role that isn't clear counts as 2. */
const TOP_ROLE = /\b(head|director|president|vice president|[sae]?vp|chief|c[eotpif]o|chro|founder|co-?founder|owner)\b/i;
const HIRES = /recruit|talent|\bhr\b|human resource|people (partner|team|operations)|sourc|staffing|hiring|\bta\b/i;
const roleOf = (p) => String(p.headline || "").split(/\s+at\s+|\s*[@|·•]\s*/i)[0].trim();
function personLevel(p) {
  const role = roleOf(p);
  if (TOP_ROLE.test(role)) return 4;
  if (p.warm || /manager/i.test(p.tag || "")) return 3;
  if (/\b(sr|senior|lead|leader|manager|mgr|principal|business partner|hrbp)\b/i.test(role)) return 2;
  return HIRES.test(role) ? 1 : 2;
}
const byLevel = (a, b) => personLevel(a) - personLevel(b);
const foundPeople = (people) => [...(people?.result?.recruiters || []).map((p) => ({ ...p, tag: "Recruiter" })), ...(people?.result?.managers || []).map((p) => ({ ...p, tag: "Hiring manager" }))].sort(byLevel);
const readyPerson = (people) => { const all = foundPeople(people); return all.find((p) => p.email) || all[0] || null; };
/* An address the post itself gives for applying ("share your CV at hr@acme.com") is the surest one, and free. Only when
   the words around it are about applying: others are for accommodation requests, privacy or fraud warnings. */
function postMail(j) {
  const text = String(j?.description || "");
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi)) {
    const near = text.slice(Math.max(0, m.index - 120), m.index + m[0].length + 60);
    if (/accommodat|disabilit|privacy|fraud|scam|unsubscribe|grievance|no-?reply/i.test(near)) continue;
    if (/\b(cv|resumes?|apply|applications?|applying|share|send|drop|mail|e-?mail|write|contact|reach|interested)\b/i.test(near.replace(m[0], " "))) return m[0].toLowerCase();
  }
  return "";
}
/* The Message page (jobpage.js messagePage) reads these: the address, the notes already paid for, the emails typed in. */
function readyMessages(run) {
  const ro = state.ro && state.ro.jobId === run.jobId ? state.ro : (state.ro = freshRo(run.jobId));
  ro.notes = { ...run.notes, ...ro.notes };
  ro.own = { ...run.own, ...ro.own };
  if (run.person?.email && run.person.url) ro.emails[run.person.url] = { email: run.person.email };
}

const readyDraw = (run) => {
  if (state.ready !== run || !isOpenJob(run.jobId) || state.view !== "tab") return;
  const waits = (state.tab === "resume" && !state.job.tailored_resume) || (state.tab === "outreach" && !!document.querySelector("#main .jp-wait"));
  if (state.tab === "match" || waits || (state.tab === "apply" && !state.readyFilling && !state.applySession && !document.querySelector('#main [aria-busy="true"]'))) renderJob();
  readyFill();
};

/* ---- The form. The one yes covers filling it too: when the resume is made and the job's form is open, it is
   filled with it, once. Only when it is certain whose form it is; else the Fill button on the Apply tab asks. */
const readyMaking = (j) => { const run = readyFor(j.id); return !!run && (run.on || run.waiting) && !run.stop && !run.failed.resume && !j.tailored_resume; };
const readyWords = (t) => String(t || "").toLowerCase().match(/[a-z]{3,}/g) || [];
function readySure(j) {
  const ctx = state.applyContext;
  if (state.jobFrom || (ctx && !ctx.from)) return false; // only a guess: the last job looked at
  const p = state.page;
  // Opened from the job, but it names a post of its own: it has to be this one.
  return !(ctx && p?.title && looksLikeJob(p)) || readyWords(p.title).some((x) => readyWords(j.title).includes(x));
}
const readyFormOpen = (sc) => !!sc?.found && !sc.login && (sc.resumeUpload || sc.fields >= (onLinkedIn() ? 2 : 4));
/* LinkedIn is strict about anything that acts by itself, so there the open form is asked about first (user, 2026-12-27). */
const onLinkedIn = () => /^https?:\/\/([^/]+\.)?linkedin\.com\//i.test(state.page?.tabUrl || "");
const readyFormWords = () => (onLinkedIn() ? "When the form opens, we ask you, then fill it." : "When the form opens, we fill it.");
async function readyFill() {
  const j = state.job;
  const run = j && readyFor(j.id);
  if (!run?.yes || run.loading || state.readyFilling || state.view !== "tab" || !["match", "apply"].includes(state.tab)) return;
  if (!j.tailored_resume || !readyFormOpen(state.apply?.scan) || !readySure(j)) return;
  if (state.applySession || state.askSubmit || state.marked || j.applied_at || ["applied", "interview", "offer", "rejected"].includes(j.status)) return;
  const page = state.page?.tabUrl || "";
  if (run.tried === page) return; // it failed here once: the button is there
  if (onLinkedIn()) {
    if (readyAsking || globalThis.Swal?.isVisible()) return; // another question is open: the next look asks
    run.tried = page;
    readyAsking = true;
    let yes = false;
    try {
      yes = await confirmModal({ title: "Fill this form?", confirmText: "Yes, fill it", cancelText: "Not now",
        text: `${j.title}${j.company ? ` · ${j.company}` : ""}. We fill it with the resume${j.cover_letter ? " and letter" : ""} made for this job, and its next steps as you open them. You check it and press Submit.` });
    } finally {
      readyAsking = false;
    }
    if (!yes || !isOpenJob(j.id) || state.readyFilling || state.applySession) return; // the Fill button is still there
    const now = await scanForm(); // closed while the question was open?
    if (!isOpenJob(j.id) || !state.apply) return;
    state.apply.scan = now;
    if (!readyFormOpen(now)) return void (run.tried = "");
  }
  run.tried = page;
  state.readyFilling = true;
  state.tab = "apply";
  try {
    renderJob();
    await act(null, "", fillThisForm);
  } finally {
    state.readyFilling = false;
    if (isOpenJob(j.id) && state.view === "tab" && state.tab === "apply") renderJob();
  }
}
/* "Now press Apply on this page": watch for the form while that line is on screen. */
function watchForForm(node, j) {
  const look = async () => {
    if (!node.isConnected || !isOpenJob(j.id)) return;
    if (document.visibilityState === "visible" && !state.busy) {
      const sc = await scanForm();
      if (!node.isConnected || !isOpenJob(j.id)) return;
      if (readyFormOpen(sc)) {
        state.apply.scan = sc;
        state.tab = "apply";
        renderJob();
        return readyFill();
      }
    }
    setTimeout(look, 2500);
  };
  setTimeout(look, 1000);
  return node;
}

/* A saved job from a job board often holds only the first lines. The open page has the whole post: use that. */
async function readyFullPost(j) {
  const p = state.page;
  if (state.applyContext || state.jobFrom || !p?.readable || !looksLikeJob(p)) return;
  const text = (p.description || "").trim();
  if (text.length < 700 || text.length < 1.5 * (j.description || "").length) return;
  const res = await api(`/api/jobs/${j.id}/description`, { method: "PUT", body: { description: text.slice(0, 20000) } }).catch(() => null);
  if (res) patchJob(j.id, { description: text });
}

/* One piece of work: its line on the job's page shows it, and what goes wrong is said there. */
async function readyDo(run, key, fn) {
  run.doing.add(key);
  delete run.failed[key];
  state.busy++;
  readyDraw(run);
  try {
    await fn();
    return true;
  } catch (e) {
    if (e.status === 402) needSparks(e.message);
    else if (![401, 403, 409].includes(e.status)) run.failed[key] = userMessage(e); // log in / verify first: the panel shows that itself
    return false;
  } finally {
    run.doing.delete(key);
    state.busy--;
    await readyKeep(run);
    refreshCoins();
  }
}
const readyRun = (j) => readyFor(j.id) || (state.ready = { jobId: j.id, doing: new Set(), failed: {} });

/* The resume, and nothing else. */
async function startReady() {
  const j = state.job;
  const run = readyRun(j);
  if (run.on || run.waiting || j.tailored_resume) return;
  Object.assign(run, { on: true, at: Date.now(), yes: true });
  readyKeep(run);
  readyAsked(readyNames());
  let ok = false;
  try {
    ok = await readyDo(run, "resume", async () => {
      if (!(await sameAccount())) return;
      await readyFullPost(j);
      await api(`/api/jobs/${j.id}/resume`, { method: "POST", body: state.readyNote?.jobId === j.id ? { confirmations: { custom_notes: state.readyNote.text } } : {} });
      await refreshOpenJob(j.id);
    });
  } finally {
    run.on = false;
    run.at = 0; // finished here: the next page has nothing to wait for
    await readyKeep(run);
  }
  if (ok) toast(isOpenJob(j.id) ? "Your resume is ready" : `Your resume is ready for ${j.title}`);
  readyDraw(run);
  if (ok) await askWho(run);
}

/* The four steps, as both popups show them: what is done has a tick, the one asked about now stands out. */
function readySteps(at, foot) {
  const j = state.job || {};
  const n = typeof j.score === "number" ? j.score : j.tailored_match?.score;
  const list = [["Match the job", typeof n === "number" ? `${Math.round(n)}% match` : "What fits, and what is missing"], ["Resume", at > 2 ? "Ready" : "Written for this job"],
    ["Find the recruiter", (at > 3 && readyFor(j.id)?.person?.name) || "And an email that was checked"], ["Mail the recruiter", at > 3 ? "Opens in Gmail with your resume. You press Send" : "With your resume. You press Send"]];
  return h("div", { class: "rd" }, h("ol", { class: "rd-list" }, ...list.map(([title, sub], i) => {
    const done = i + 1 < at || (i === 0 && typeof n === "number");
    return h("li", { class: done ? "ok" : i + 1 === at ? "now" : "" }, h("span", { class: "rd-n", "aria-hidden": "true" }, done ? icon("check") : String(i + 1)), h("span", { class: "rd-tx" }, h("b", { text: title }), h("span", { text: sub })));
  })), ...foot.filter(Boolean).map((t) => (typeof t === "string" ? h("p", { class: "rd-foot", text: t }) : t)));
}

/* ---- The recruiter: looked for after the resume, on a yes of its own. */
const FIND_TRIES = 3; // people whose address is looked up, one after another, until one is found; only a found one is charged
const whoSparks = () => (state.me?.role === "admin" ? 0 : (state.people?.result ? 0 : rateOf("people")) + (state.people?.email_finder === false ? 0 : rateOf("email_find")));
const whoLeft = (j, run) => !run.person?.email && !run.noPerson && !run.noEmail && !j.hr_email && !postMail(j) && (state.people?.result ? !!state.people.email_finder && foundPeople(state.people).some((p) => p.url && p.email_status !== "none") : !!state.people?.configured);
async function askWho(run) {
  const j = state.job;
  if (state.ready !== run || !isOpenJob(run.jobId) || !j.tailored_resume || state.view !== "tab" || run.askedWho || readyAsking || !whoLeft(j, run)) return;
  if (readyFormOpen(state.apply?.scan) || state.applySession || globalThis.Swal?.isVisible()) return; // the form comes first
  readyAsking = true;
  run.askedWho = true;
  let yes = false;
  try {
    readyKeep(run);
    const n = whoSparks();
    yes = await confirmModal({ title: "Find the recruiter?", confirmText: "Yes, find them", cancelText: "Not now",
      body: readySteps(3, [n ? `Up to ${n} spark${n === 1 ? "" : "s"}, less if no email is found` : "We ask before the mail"]) });
  } finally {
    readyAsking = false;
  }
  if (yes && isOpenJob(j.id)) await findWho();
}
/* Who hires there, then an address that was checked. Without one no mail is written: it would have nowhere to go. */
async function findWho() {
  const j = state.job;
  const run = readyRun(j);
  if (run.doing.has("people")) return;
  if (state.tab !== "outreach") state.tab = "match"; // its line there shows it working, like the resume (user, 2026-12-29)
  const post = (path, body) => api(`/api/jobs/${j.id}/${path}`, { method: "POST", body });
  const work = readyDo(run, "people", async () => {
    const people = state.people?.result ? state.people : await post("people");
    if (isOpenJob(j.id)) state.people = people;
    run.person = readyPerson(people);
    run.noPerson = !run.person;
    if (!run.person || run.person.email) return;
    if (!people.email_finder) return void (run.noEmail = true);
    for (const p of foundPeople(people).filter((x) => x.url && x.email_status !== "none").slice(0, FIND_TRIES)) {
      const r = await post("people/email", { url: p.url });
      if (isOpenJob(j.id)) { const ro = state.ro?.jobId === j.id ? state.ro : (state.ro = freshRo(j.id)); ro.emails[p.url] = r; }
      if (r?.email) return void (run.person = { ...p, email: r.email });
    }
    run.noEmail = true;
  });
  renderJob();
  await work;
  if (!isOpenJob(j.id)) return void (run.person?.email && toast(`Recruiter's email found for ${j.title}`));
  readyMessages(run);
  if (state.ro?.jobId === j.id) { state.ro.person = undefined; state.ro.mode = ""; }
  if (state.view === "tab" && ["match", "outreach"].includes(state.tab)) renderJob();
  // Nobody to connect with (any more): the mail is next. Else it is asked about after the last request went out.
  state.connects ??= await connectAll();
  if (run.person && isOpenJob(j.id) && !meant(connectList(j)).some((p) => !p.status)) await askMail(run);
}

/* ---- The mail: the last step starts by itself once the recruiter is found and everybody was asked to connect (user,
   2026-12-29). Asked first, because it costs; without an address nothing is written and its page asks for one. */
/* Somebody was asked and the user isn't at it any more: the mail is next, also when one is left on the list (user,
   2026-12-29: one leftover held the mail back). Their line still says "Go on with ...". */
const askedSome = (j) => meant(connectList(j)).some((p) => p.status);
/* A job is opened again: what is done is known (this computer and the server), so it goes on with the step that is next. */
async function readyNext(run) {
  const j = state.job;
  if (state.ready !== run || !isOpenJob(run.jobId) || !j.tailored_resume || jobApplied(j)) return;
  state.connects ??= await connectAll();
  if (!state.fu) await loadFu(); // requests sent on another day
  if (state.ready !== run || !isOpenJob(run.jobId)) return;
  if (state.fu?.jobs?.some((x) => x.id === j.id)) readyDraw(run);
  if (askedSome(j)) await mailAfterConnect();
  else if (!state.jobFrom && !j.hr_email && !run.person && !run.noPerson) await askWho(run);
  if (!state.jobFrom) askApply(run); // finish.js: says nothing while another step is open
}
async function mailAfterConnect() {
  const j = state.job;
  const run = j && readyFor(j.id);
  if (!run || run.loading || run.askedMail || state.connects?.[connectKey(j.id)]?.on) return;
  if (!state.connects?.[connectKey(j.id)]?.finished && (state.jobFrom || !askedSome(j))) return;
  if (run.mailWaits) return;
  run.mailWaits = true; // until this tab is in front, and no other popup is open on it
  while (state.ready === run && (document.visibilityState !== "visible" || readyAsking || globalThis.Swal?.isVisible())) await sleep(300);
  run.mailWaits = false;
  // The job's page with its ticks first, then the question.
  if (state.view === "tab" && state.tab === "connect" && isOpenJob(j.id)) { state.tab = "match"; renderJob(); }
  await sleep(700);
  await askMail(run);
}
/* The mail or the next step? Asked each time the job is opened until there is an answer: a popup that went away with its page
   was never answered (user, 2026-12-29: the line just stood there with "Needs an email first"). `pressed` = the user pressed
   the line: asked again, also after a "No". False = there is nothing to ask. */
async function askMail(run, pressed = false) {
  const j = state.job;
  if (state.ready !== run || !isOpenJob(run.jobId) || !j.tailored_resume || jobApplied(j) || run.sentMail || Object.keys(run.mailed || {}).length) return false;
  if (!pressed && (run.askedMail || run.skipMail || !["match", "outreach"].includes(state.tab || "match") || readyFormOpen(state.apply?.scan) || state.applySession)) return false;
  if (state.view !== "tab" || readyAsking || globalThis.Swal?.isVisible()) return true;
  const has = () => !!(run.person?.email || postMail(j) || Object.values(run.own || {}).some(Boolean));
  const look = !has() && whoLeft(j, run);
  const person = run.person || readyPerson(state.people);
  if (!has() && !look && !person) return false;
  run.askedMail = true;
  // No address and no way to look for one: it is asked for right here, never a page of its own (user, 2026-12-29).
  const name = firstName(person || {});
  const mine = has() || look ? null : h("input", { type: "email", class: "jp-in", maxlength: "120", placeholder: "name@company.com", "aria-label": `${name}'s email` });
  const box = mine && h("div", { class: "rd-ask ft-form" }, h("b", { text: `Do you have ${name}'s email?` }), h("span", { text: "We found none. Without it there is nowhere to send the mail." }), mine);
  mine?.addEventListener("input", () => box.querySelector(".ft-tip")?.remove());
  const check = mine && (() => {
    if (isEmail(mine.value.trim())) return true;
    box.querySelector(".ft-tip")?.remove();
    fieldTip(box, mine, [h("b", { text: "Enter a full email" }), " Like name@company.com"]);
    return false;
  });
  readyAsking = true;
  let yes = false;
  try {
    const n = state.me?.role === "admin" || j.hr_email ? 0 : rateOf("email") + (look ? rateOf("email_find") : 0);
    yes = await confirmModal({ title: "Mail the recruiter?", confirmText: "Yes, open Gmail", cancelText: "No, next step", check,
      body: readySteps(4, [box, `${look ? "First we look for the email. " : ""}${n ? `${look ? "Up to " : ""}${n} spark${n === 1 ? "" : "s"}${look ? ", less if there is none" : " for the mail"}` : ""}`.trim()]) });
  } finally {
    readyAsking = false;
  }
  if (!yes) { // its line says so: it doesn't look like something left to do (user, 2026-12-29)
    run.skipMail = true;
    await readyKeep(run);
    readyDraw(run);
    askApply(run);
    return true;
  }
  if (!isOpenJob(j.id)) return true;
  if (run.skipMail) { run.skipMail = false; await readyKeep(run); }
  if (mine) {
    const ro = state.ro?.jobId === j.id ? state.ro : (state.ro = freshRo(j.id));
    ro.own = { ...run.own, ...ro.own, [person.url || person.name]: mine.value.trim() };
    ro.person = undefined;
    Object.assign(run, { person, own: ro.own });
    await readyKeep(run);
  }
  if (look) await findWho();
  if (!isOpenJob(j.id) || run.failed.people) return true;
  if (!has()) return whoLeft(j, run) || askMail(run, true); // looked for and not found: do they have it?
  await mailNow(j);
  return true;
}
/* Gmail opens at once and everything goes on there (gmail.js; user, 2026-12-29: no page in between). */
function mailTo(j) {
  const run = readyFor(j.id), p = run?.person;
  const to = p?.email || run?.own?.[p?.url || p?.name] || postMail(j);
  return to ? { person: p && to !== postMail(j) ? p : null, to } : null;
}
async function mailNow(j) {
  const t = mailTo(j);
  if (t && (await sameAccount())) await startMail(j, t.person, t.to);
}

/* From the form of a job that isn't saved yet: save it (no AI), then the same. */
async function saveAndReady(btn) {
  const payload = readManualJobForm(h("div"));
  if (!payload) return;
  let ok = false;
  await act(btn, "Saving…", async () => {
    const res = await api("/api/jobs/manual", { method: "POST", body: { ...payload, score: false } });
    upsertSavedJobCache(res.job);
    await readyAsked([...readyNames(), `j${res.job.id}`]); // the yes is given: never ask again once it has its number
    await loadJob(res.job.id);
    ok = true;
  });
  if (!ok) return;
  await loadReady(state.job);
  render();
  beginReady();
}

const readySparks = () => (state.me?.role === "admin" ? 0 : rateOf("resume") + (typeof state.job?.score === "number" ? 0 : rateOf("score")));
const readyCan = () => !!state.me?.setup?.resume;

/* The question itself: once per job, only on the job's own page, never over the tour or another popup. */
let readyAsking = false;
/* ---- "Have you used Vue?": what the job asks for and the resume doesn't show is asked before anything is written (user,
   2026-12-29: "ye toh puchha hi nahi"), one question at a time, in the look of the live Fix tab. Each answer goes to the
   skill bank, so the server puts it in the resume, and later in the letter and mail, and no other job asks it again. */
const ASK_SKILLS = 5;
const NOT_A_SKILL = /\b(locations?|on-?site|relocat\w*|experience|years?|yrs|degree|bachelor\w*|notice|salary|focus|background|domain|immediate|joiner|seniority|shifts?|communication)\b/i;
const HOW_WELL = /^(basics? (of|in) |basic |good |strong |hands-on |(working |basic |good )?(knowledge|understanding) of |familiarity with )/i; // "Basic Python" is Python
const skillKey = (x) => String(x).toLowerCase().replace(/[^a-z0-9+#]/g, "");
async function skillsToAsk(j) {
  let list = (j.missing || []).filter((x) => x.length <= 40 && !NOT_A_SKILL.test(x)).map((x) => x.replace(HOW_WELL, "").trim()).filter(Boolean);
  if (typeof j.score !== "number") { // not scored yet: the free look at the post
    if (state.masterText === undefined) state.masterText = await api("/api/resume").then((r) => String(r?.text || ""), () => "");
    list = state.masterText ? skillNames(`${j.title}\n${j.description || ""}`).miss : [];
  }
  const said = await api("/api/skill-bank").then((r) => new Set((r?.items || []).map((x) => skillKey(x.label))), () => new Set());
  return tUniq(list).filter((x) => !said.has(skillKey(x))).slice(0, ASK_SKILLS);
}
/* Where they worked, for the choices. A job brings the resume along only once it has a new one, and these questions come
   before that: without asking for it, "in a side project" was the only choice (user, 2026-12-29). */
const COURSE = "Yes, in a course or college";
async function workPlaces(j) {
  const r = j.master_resume || (await api("/api/resume/builder").then((x) => x?.resume, () => null));
  return tUniq((r?.experience || []).map((e) => String(e.company || "").trim()).filter(Boolean)).slice(0, 4).map((company) => ({ company }));
}
/* True = go on, false = the user closed it. `note` = what they already typed for the AI; it comes back in state.readyNote. */
async function askSkills(j, note = "") {
  state.readyNote = note ? { jobId: j.id, text: note } : null;
  if (j.tailored_resume) return true;
  const list = await skillsToAsk(j);
  const experience = list.length ? await workPlaces(j) : [];
  if (!isOpenJob(j.id)) return false;
  if (!list.length) return true;
  const steps = buildFixSteps({ experience }, [], new Set(), list).map((s) => ({ ...s, chips: [...s.chips, COURSE] }));
  const ans = {}, own = {};
  let i = 0, end = false, extra = note, go = false;
  const picks = (s) => (Array.isArray(ans[s.key]) ? ans[s.key] : []);
  const words = (s) => (own[s.key] || "").trim();
  const yes = (s) => ans[s.key] !== "no" && (picks(s).length > 0 || !!words(s));
  const touched = (s) => ans[s.key] === "no" || yes(s);
  const send = (b) => act(b, "Saving…", async () => {
    await Promise.all(steps.filter(touched).map((s) => {
      const at = picks(s).filter((x) => /^Yes, at /.test(x)).map((x) => x.replace(/^Yes, at /, ""));
      const side = picks(s).some((x) => /side project/.test(x)), course = picks(s).includes(COURSE);
      return api("/api/skill-bank", { method: "PUT", body: { label: s.key.slice(6), kind: "skill", has: yes(s), source: at.length ? "work" : side ? "project" : course ? "course" : "", place: at.join(", ").slice(0, 120),
        detail: [words(s), at.length && side ? "also in a side project" : "", course && (at.length || side) ? "also in a course or college" : ""].filter(Boolean).join("; ") } });
    }));
    if (extra.trim()) state.readyNote = { jobId: j.id, text: extra.trim() };
    go = true;
    closeExtSheet();
  });
  return new Promise((done) => {
    openExtSheet("Before we write it", (box) => {
      const draw = () => box.replaceChildren(skillStep({ steps, i, end, ans, extra, own, picks, words, touched, yes,
        to: (k) => { end = false; i = k; draw(); },
        next: () => { const k = [...steps.keys()].find((n) => n > i && !touched(steps[n])) ?? steps.findIndex((x) => !touched(x)); if (k >= 0) i = k; else end = true; draw(); },
        redraw: draw, setExtra: (v) => { extra = v; }, send }));
      draw();
    });
    state.onSheetClose = () => done(go);
  });
}
function skillStep({ steps, i, end, ans, extra, own, picks, words, touched, yes, to, next, redraw, setExtra, send }) {
  const n = steps.filter(touched).length;
  const s = steps[i];
  const others = steps.map((x, k) => ({ x, k })).filter(({ k }) => end || k !== i).sort((a, b) => (end ? 0 : touched(a.x) - touched(b.x))); // open ones first
  const head = h("div", { class: "fx-head" },
    h("div", { class: "fx-head-row" }, h("strong", { text: end ? "All questions seen" : `Question ${i + 1} of ${steps.length}` }), h("span", { text: `${n} done` })),
    h("span", { class: "rt-meter", "aria-hidden": "true" }, h("i", { style: `width:${Math.round((100 * n) / steps.length)}%` })));
  let card;
  if (end) {
    const known = steps.filter(yes).length;
    const more = h("input", { type: "text", maxlength: "300", value: extra, placeholder: "Anything else to add? (optional)", "aria-label": "Anything else to add?" });
    more.addEventListener("input", () => setExtra(more.value));
    const goBtn = h("button", { type: "button", class: "rt-save" }, "Write it now");
    goBtn.addEventListener("click", () => send(goBtn));
    card = h("div", { class: "rt-step cur" }, h("p", { class: "rt-q", text: "Ready to write your resume" }),
      h("p", { class: "rt-why", text: known ? `${known} of these go${known === 1 ? "es" : ""} into it. What you said no to stays out.` : "None of these go into it." }),
      h("div", { class: "rt-inp" }, more), h("div", { class: "rt-acts" }, h("button", { type: "button", class: "rt-skip", onclick: () => to(steps.length - 1) }, "Back"), goBtn));
  } else {
    const save = h("button", { type: "button", class: "rt-save", disabled: !yes(s), onclick: next }, "Save");
    const mine = h("input", { type: "text", maxlength: "300", value: own[s.key] || "", placeholder: "Add a few words (optional)", "aria-label": "Add a few words" });
    mine.addEventListener("input", () => { own[s.key] = mine.value; if (ans[s.key] === "no") delete ans[s.key]; save.disabled = !yes(s); });
    mine.addEventListener("keydown", (e) => { if (e.key === "Enter" && yes(s)) next(); });
    card = h("div", { class: "rt-step cur" }, h("span", { class: "rt-kind fx-kind job", text: "Job asks" }), h("p", { class: "rt-q", text: s.q }), h("p", { class: "rt-why", text: s.why }),
      h("div", { class: "rt-chips" }, ...s.chips.map((c) => h("button", { type: "button", class: picks(s).includes(c) ? "on" : "", "aria-pressed": picks(s).includes(c) ? "true" : "false",
        onclick: () => { const now = picks(s), then = now.includes(c) ? now.filter((v) => v !== c) : [...now, c]; if (then.length) ans[s.key] = then; else delete ans[s.key]; redraw(); } }, c))),
      h("div", { class: "rt-inp" }, mine),
      h("div", { class: "rt-acts" }, h("button", { type: "button", class: "rt-skip", onclick: () => { ans[s.key] = "no"; own[s.key] = ""; next(); } }, "No"), save));
  }
  const skip = jpLink("Skip, just write it", send);
  return h("div", { class: "sk-ask" }, head, card, others.length ? h("p", { class: "rt-lab", text: end ? "Your answers" : "Up next" }) : null,
    others.length ? h("div", { class: "rt-list fx-list" }, ...others.map(({ x, k }) => h("button", { type: "button", class: `rt-mini${touched(x) ? " done" : ""}`, onclick: () => to(k) },
      h("span", { class: `rt-dot${yes(x) ? " ok" : ""}` }, yes(x) ? icon("check") : null), h("span", { class: "rt-mini-t", text: x.q }), touched(x) ? h("span", { class: "rt-mini-k", text: yes(x) ? "Yes" : "No" }) : null))) : null,
    end ? null : h("div", { class: "jp-links end" }, skip));
}
/* Step 1: how well it fits, before anything is paid for the resume. False = stop here. */
async function matchFirst(j) {
  if (typeof j.score === "number" || j.tailored_resume) return true;
  const run = readyRun(j);
  const ok = await readyDo(run, "match", async () => {
    await readyFullPost(j);
    await scoreJob(j);
  });
  if (!isOpenJob(j.id)) return false;
  readyDraw(run);
  if (!ok) return !!run.failed.match; // short of sparks or logged out stops it; a score that didn't work doesn't
  const n = Math.round(state.job.score);
  return !(n < 40) || confirmModal({ kind: "warning", title: `Only ${n}% match`, confirmText: "Write it anyway", cancelText: "Stop here", text: "This job asks for much that your resume doesn't have. A new resume can't add what you haven't done." });
}
/* The one way in, from the popup and from every button: the match, the questions, then the resume. */
let readyAskingSkills = false;
async function beginReady() {
  const j = state.job;
  if (!j || readyAskingSkills) return;
  readyAskingSkills = true;
  let go = false;
  try { go = (await matchFirst(j)) && (await askSkills(state.job)); } finally { readyAskingSkills = false; }
  if (go && isOpenJob(j.id)) return startReady();
}

/* The names one job is remembered by: its number once saved, its address, its title and company. Saving gives a job a
   number, and with only one name the popup came a second time right after "Yes" (user, 2026-12-28). */
function readyNames() {
  const j = state.job || state.page || {};
  const at = lookupUrl(j.url || "") || (state.job ? "" : state.page?.tabUrl || "");
  const words = [j.title, j.company].map((x) => String(x || "").trim().toLowerCase());
  return [state.job ? `j${state.job.id}` : "", at && `p${at}`, words.every(Boolean) ? `t${words.join("|")}` : ""].filter(Boolean);
}
const readyAsked = (names) => readyChange((all) => { all.asked = [...new Set([...(all.asked || []), ...names])].slice(-READY_ASKED); });
async function askReady(yes) {
  if (readyAsking || !readyCan() || state.view !== "tab" || state.jobFrom || state.tourStep != null || state.busy) return;
  readyAsking = true;
  try {
    const names = readyNames();
    const before = async () => ((await readyKept()).asked || []).some((x) => names.includes(x));
    if (await before()) return void (await readyAsked(names));
    await sleep(500); // the page behind it is drawn first
    const off = async () => readyNames()[0] !== names[0] || state.busy || (await before()) || state.tourStep != null || globalThis.Swal?.isVisible();
    if (await off()) return;
    // A job that was open already: once, before its work starts, the look at the profile (after "Start" it was asked there).
    const { said, what } = await askProfile();
    if (said === "update") await updateFirst(what);
    if (said && (await sleep(300), await off())) return;
    await readyAsked(names);
    const n = readySparks();
    if (await confirmModal({ title: "Get this job ready?", confirmText: "Yes, start", cancelText: "Not now",
      body: readySteps(1, [`${n ? `${n} spark${n === 1 ? "" : "s"} for ` : "Starts with "}${typeof state.job?.score === "number" ? "the resume" : "1 and 2"}. We ask before the rest.`, onLinkedIn() ? "" : "If the form is open, we fill it. You press Submit."]) })) yes();
  } finally {
    readyAsking = false;
  }
}
