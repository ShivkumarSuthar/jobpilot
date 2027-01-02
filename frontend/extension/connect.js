/* "Start connecting" (user, 2026-12-29): the people found at the job's company, one after another on LinkedIn. We open the
   profile, say which button to press, put the note (or, for someone already connected, the message and the resume) in the
   box, see when it went, and open the next one. Connect, Add a note and Send are always the user's own press: LinkedIn bans accounts
   whose invites are sent by software, and it is their account.
   It runs in the box on the LinkedIn tab (state.view "connect"); the job's own tab shows the list. Plain script after
   getready.js. The notes are made from the job without AI, so they cost nothing. */
const CONNECT_KEY = "applyalterConnect"; // session storage: "<user>:<job>" -> {tabId, jobTab, on, i, people: [{..., status, note, message}], facts}
const CONNECT_MAX = 10; // people a job: more in a row looks like spam to LinkedIn
const NOTE_MAX = 200; // a free account's limit
const connectAll = async () => (await chrome.storage.session.get(CONNECT_KEY).catch(() => ({})))[CONNECT_KEY] || {};
let connectLine = Promise.resolve(); // one change at a time, as in getready.js
const connectChange = (fn) => (connectLine = connectLine.then(async () => {
  const all = await connectAll();
  fn(all);
  state.connects = all;
  await chrome.storage.session.set({ [CONNECT_KEY]: all }).catch(() => {});
}).catch(() => {}));
const firstName = (p) => String(p.name || "").trim().split(/\s+/)[0] || "them";

/* ---- the words: by who they are, and only what is true */
const plainTitle = (t) => String(t || "").replace(/\(.*?\)|\[.*?\]/g, " ").split(/\s[-–|]\s/)[0].replace(/\s+/g, " ").trim().slice(0, 60);
function connectFacts(j) {
  const run = readyFor(j.id);
  const skills = (j.tailored_match?.matching || j.matching || []).filter((x) => x.length <= 18 && !NOT_A_SKILL.test(x)).slice(0, 2);
  return { title: plainTitle(j.title), company: (state.people?.company || j.company || "").trim(), applied: jobApplied(j), mailed: Object.keys(run?.mailed || {}), skills, resume: !!j.tailored_resume };
}
/* Whole sentences only: what doesn't fit in a note goes, the ones between first, then the last. */
function fitNote([first, ...middle], last) {
  const parts = [first, ...middle, last];
  while (parts.length > 1 && parts.join(" ").length > NOTE_MAX) parts.splice(parts.length > 2 ? -2 : -1, 1);
  return parts.join(" ").slice(0, NOTE_MAX);
}
function connectNote(p, f) {
  const role = `the ${f.title} role${f.company ? ` at ${f.company}` : ""}`;
  const about = `${f.applied ? "I applied for" : "I'm interested in"} ${role}${f.mailed.includes(p.url) ? " and emailed you my resume" : ""}.`;
  const work = f.skills.length ? [`I work with ${f.skills.join(" and ")}.`] : [];
  if (p.warm) return fitNote([`Hi ${firstName(p)}, ${about}`, p.tag === "Alumni" ? "I see we went to the same college." : "I see we worked at the same company."], "I'd value your advice. Happy to connect.");
  if (p.tag === "Recruiter") return fitNote([`Hi ${firstName(p)}, ${about}`, ...work], "Happy to connect.");
  return fitNote([`Hi ${firstName(p)}, ${about}`, ...work, "I'd love to hear about the team."], "Happy to connect.");
}
function connectMessage(p, f) {
  const role = `the ${f.title} role${f.company ? ` at ${f.company}` : ""}`;
  const start = `Hi ${firstName(p)}, hope you're doing well. ${f.applied ? "I applied for" : "I'm interested in"} ${role}.${f.resume ? " My resume for it is attached." : ""}`;
  return `${start}\n\n${p.tag === "Recruiter" ? "Could you take a quick look?" : p.warm ? "Could you refer me, or point me to the right person?" : "Would you have a few minutes to talk about it?"} Thank you!`;
}

/* ---- the list, on the job's own page */
function connectPeople(j) {
  if (!linkedInOn()) return []; // switched off by the admin
  const warm = (state.warm?.groups || []).flatMap((g) => (g.people || []).map((p) => ({ ...p, tag: g.kind === "college" ? "Alumni" : "Ex-colleague", warm: true })));
  const seen = new Set();
  return [...foundPeople(state.people), ...warm].filter((p) => /linkedin\.com\/in\//i.test(p.url || "") && !seen.has(p.url) && seen.add(p.url))
    .sort(byLevel).slice(0, CONNECT_MAX);
}
/* A free account gets 3 notes a month (LinkedIn's help, 2026-12-29), so one person a job gets one: the first on the list who
   wasn't mailed. The others get the request alone. Once LinkedIn says there are none left, nobody is offered one that month. */
const NO_NOTES_KEY = "applyalterNotesOver"; // local storage: {me, month}
const thisMonth = () => new Date().toLocaleDateString("en-CA").slice(0, 7);
const notesOver = () => state.noNotes?.me === state.me?.id && state.noNotes?.month === thisMonth();
Promise.resolve(chrome.storage.local?.get?.(NO_NOTES_KEY)).then((r) => (state.noNotes = r?.[NO_NOTES_KEY]), () => {});
function noteTo(list, mailed = []) {
  if (notesOver()) return null;
  return list.find((p) => p.noted) || list.find((p) => isOpen(p) && !mailed.includes(p.url)) || list.find(isOpen) || null;
}
/* Requests are limited too, so not everybody found gets one (user, 2026-12-29): `no` = why it's better not to send to them. They
   stay at the bottom of the list with that reason and the guide never opens them, unless the user says "Send anyway". */
const CONNECT_GOOD = 5; // people a job
const isOpen = (p) => !p.status && !p.no;
const meant = (list) => list.filter((p) => !p.no);
function whyNot(p) {
  if (p.warm) return "";
  if (personLevel(p) === 4) return "too senior, may not reply";
  return p.tag === "Recruiter" && roleOf(p) && !HIRES.test(roleOf(p)) ? "may not be in hiring" : "";
}
function withAdvice(list, anyway = false) {
  let good = 0;
  const out = list.map((p) => {
    const no = p.status || p.anyway || anyway ? "" : whyNot(p) || (good >= CONNECT_GOOD ? "enough people for this job" : "");
    if (!no) good++;
    return { ...p, no };
  });
  if (out.length && !good) out[0].no = ""; // a small company with only its founder: then it is the founder
  return [...meant(out), ...out.filter((p) => p.no)];
}
/* `wants` = the user chose it for this person themselves. */
const getsNote = (p, list, mailed) => p.wants ?? p.url === noteTo(list, mailed)?.url;
/* The words are on the clipboard before LinkedIn's window opens: that window greys out everything, our box too, and a click on
   the box closes it (user, 2026-12-29). Copied on the press that leads there (Start, Next, Skip); the page copies them once
   more on the user's press on Connect. `copied` = the words that really went, so "Copied" is only shown for those. */
async function copyWords(p, words) {
  try { await writeClipboard(words); p.copied = words; } catch { /* the press on Connect copies them */ }
}
const connectKey = (id) => `${state.me?.id}:${id}`;
/* The people with what already went to them. */
function connectList(j) {
  const kept = state.connects?.[connectKey(j.id)]?.people || [];
  const told = fuOf(j.id); // what went out on another day, from the server
  const skipped = readyFor(j.id)?.skipped || {};
  const list = withAdvice(connectPeople(j).map((p) => { const t = told.get(p.url); return { ...p, ...(kept.find((k) => k.url === p.url) || {}), ...(t ? { status: { sent: "request", messaged: "message", answered: "message", closed: "skip" }[t.status] || t.status, noted: t.with_note } : skipped[p.url] ? { status: "skip" } : {}) }; }), !!state.anyway?.[j.id]);
  const best = noteTo(list, connectFacts(j).mailed);
  return best ? [best, ...list.filter((p) => p !== best)] : list;
}
/* Skipped stays skipped, also after the browser was closed: else the job never counts as done with its people. */
const keepSkip = (jobId, url) => readyChange((all) => { const k = readyKey(jobId); (all[k] ??= {}).skipped = { ...all[k].skipped, [url]: 1 }; });
const SENT_WORDS = { accepted: "Accepted", replied: "Wrote back", request: "Request sent", message: "Message sent", skip: "Skipped" };
const personSub = (p) => [p.tag, p.headline].filter(Boolean).join(", ");
/* One person on the list: what went to them with a tick, a loader while they are the one worked on (`now` = its words), else who
   they are. The same list on the job's page and beside LinkedIn (user, 2026-12-29). */
function personRow(p, now = null, who = personSub(p)) {
  const sent = p.status && p.status !== "skip";
  const sub = SENT_WORDS[p.status] || now || who;
  const mark = sent ? "ok" : now !== null && !p.status ? "doing" : "no";
  return h("div", { class: `cl-row cn-row ${mark}${p.status === "skip" ? " skip" : ""}${p.no ? " not" : ""}` }, h("div", { class: "cl-main" }, h("span", { class: "cl-av", "aria-hidden": "true", text: initialsOf(p.name) }), h("span", { class: "cl-tx" }, h("b", { text: p.name }), h("span", { title: personSub(p), text: sub }))),
    h("span", { class: `jp-mk ${mark}`, "aria-hidden": "true" }, sent ? icon("check") : null));
}
/* The list in parts: who gets the note, the others, and who is better left out (user, 2026-12-29, picked "A" of two pictures).
   The same on the job's page and beside LinkedIn. */
function connectRows(all, mailed, row, anyway) {
  const list = meant(all), skip = all.filter((p) => p.no);
  const best = list.some((p) => !p.status) ? noteTo(list, mailed) : null;
  const rows = best ? noteRows(list, best, mailed, row) : list.map((p) => row(p));
  if (skip.length) rows.push(plainHead("Better to skip", jpLink("Send anyway", anyway)), ...skip.map((p) => row(p, `Not recommended: ${p.no}`)));
  return h("div", { class: `cl${best || skip.length ? " cn-two" : ""}` }, ...rows.flat().filter(Boolean));
}
function noteRows(list, best, mailed, row) {
  const why = personLevel(best) === 1 && roleOf(best) ? `${roleOf(best)}: likely to read it` : personSub(best);
  const rest = list.filter((p) => p !== best);
  return [plainHead("With a note"), row(best, why),
    ...(rest.length ? [plainHead("Without a note"), ...rest.map((p) => row(p, mailed.includes(p.url) ? `${p.tag}: you mailed them already` : undefined))] : [])];
}
/* What the one worked on is waiting for, in the guide's words. */
function connectNow(j) {
  if (state.connecting === j.id) return "Opening the profile…";
  const f = state.connects?.[connectKey(j.id)];
  return f?.on ? (GUIDE_WORDS[f.at] || GUIDE_WORDS.loading)(firstName(f.people[f.i] || {}), f, "", f.people[f.i] && !getsNote(f.people[f.i], f.people, f.facts.mailed))[0] : null;
}

/* While LinkedIn opens and until the user leaves the guide, the line itself shows it, like the resume while it is written. */
function connectBusy(j) {
  if (state.connecting === j.id) return "Opening LinkedIn…";
  if (!state.connects?.[connectKey(j.id)]?.on) return "";
  const list = meant(connectList(j)), done = list.filter((p) => p.status).length;
  return done < list.length ? `Connecting: ${done} of ${list.length} done` : "";
}
/* Under "Find the recruiter" on the job's page. This opens the list and starts with the first; the line's arrow only opens the list (user, 2026-12-29). */
function connectLink(j) {
  if (!state.connects) { connectAll().then((all) => { state.connects = all; if (isOpenJob(j.id) && state.view === "tab" && ["match", "connect"].includes(state.tab)) renderJob(); }); return null; }
  const list = meant(connectList(j));
  if (!list.length || state.connecting === j.id) return null;
  const done = list.filter((p) => p.status).length;
  const passed = list.filter((p) => p.status === "skip").length;
  if (done === list.length) return h("div", { class: "jp-sub" }, jpLink(passed ? [done - passed && `${done - passed} asked`, `${passed} skipped`].filter(Boolean).join(", ") : `All ${done} done`, goJob("connect")));
  const left = list.find((p) => !p.status);
  const go = jpLink(!done && !connectBusy(j) ? `Start connecting with ${list.length === 1 ? firstName(left) : `${list.length} people`}` : `Go on with ${firstName(left)}`, (b) => act(b, "Opening LinkedIn…", () => startConnect(j)));
  return h("div", { class: "jp-sub" }, go);
}
function connectPage() {
  const j = state.job;
  const all = connectList(j), list = meant(all);
  const anyway = async () => { (state.anyway ??= {})[j.id] = true; await connectChange((c) => { for (const p of c[connectKey(j.id)]?.people || []) Object.assign(p, { no: "", anyway: true }); }); renderJob(); };
  const next = list.findIndex((p) => !p.status);
  const done = list.filter((p) => p.status).length;
  const now = next < 0 ? null : connectNow(j);
  const kept = state.connects?.[connectKey(j.id)];
  const at = now !== null && kept?.on ? list.findIndex((p) => p.url === kept.people[kept.i]?.url && !p.status) : next;
  return [[...jpH(next < 0 ? "All done" : `Connect with ${list.length === 1 ? firstName(list[0]) : `${list.length} people`}`, next < 0 ? "Answers come on LinkedIn." : now !== null ? `${done} of ${list.length} done` : notesOver() ? "LinkedIn takes no more notes this month. A request works without one too." : "LinkedIn gives a free account only a few notes a month."),
    connectRows(all, connectFacts(j).mailed, (p, who) => personRow(p, p === list[at] ? now : null, who), anyway)],
  next < 0 ? jpDock(jpBtn("Back to the job", goJob("match"))) : state.connecting === j.id ? jpDock(jpBtn("Opening LinkedIn…", null, { off: true }), "You press Connect and Send on LinkedIn")
    : now !== null ? jpDock(jpBtn("Go to LinkedIn", () => startConnect(j)), "You press Connect and Send there") : jpDock(jpBtn(`${done ? "Go on" : "Start"} with ${firstName(list[next])}`, (b) => act(b, "Opening LinkedIn…", () => startConnect(j))), "You press Connect and Send on LinkedIn")];
}
/* `url` = the person the user picked from the list, else the next one. */
async function startConnect(j, url = "") {
  if (state.connecting === j.id) return;
  if (state.view === "tab" && state.tab !== "connect") scrollMainTop();
  if (!state.connects?.[connectKey(j.id)]?.on) state.connecting = j.id;
  state.tab = "connect";
  const draw = () => isOpenJob(j.id) && state.view === "tab" && ["match", "connect"].includes(state.tab || "match") && renderJob();
  draw();
  try { await openConnect(j, url); } finally { state.connecting = null; draw(); }
}
async function openConnect(j, url = "") {
  const key = connectKey(j.id);
  const people = connectList(j);
  const i = people.findIndex((p) => (url ? p.url === url && !p.status : isOpen(p)));
  if (i < 0) return;
  if (people[i].no) Object.assign(people[i], { no: "", anyway: true }); // not suggested, but asked for
  const [here] = await ownTab();
  let tabId = (await connectAll())[key]?.tabId || null;
  if (tabId && !(await chrome.tabs.get(tabId).catch(() => null))) tabId = null;
  const facts = connectFacts(j);
  if (getsNote(people[i], people, facts.mailed)) await copyWords(people[i], people[i].note ?? connectNote(people[i], facts));
  if (tabId && state.connects?.[key]?.on) return void (await chrome.tabs.update(tabId, { active: true })); // in the middle of someone: a note half written there stays
  await connectChange((all) => { all[key] = { jobId: j.id, me: state.me.id, tabId, opening: tabId ? 0 : Date.now(), jobTab: here?.id ?? null, on: true, i, people, facts, user: state.me }; });
  // Opened behind this page: the list is seen first, for a moment. Not until LinkedIn has loaded, that takes many seconds.
  if (tabId) await chrome.tabs.update(tabId, { url: people[i].url });
  else {
    const t = await chrome.tabs.create({ url: people[i].url, active: false, ...(here ? { openerTabId: here.id, index: here.index + 1 } : {}) });
    tabId = t.id;
    await connectChange((all) => { if (all[key]) Object.assign(all[key], { tabId, opening: 0 }); });
  }
  // Asked for by name: a tab an extension opens doesn't say which tab it came from, and in an old one the box may be closed.
  chrome.runtime.sendMessage({ type: "applyalter-box", do: "open", tabId }).catch(() => {});
  await sleep(700);
  await chrome.tabs.update(tabId, { active: true }).catch(() => {});
}

/* ---- the guide, on the LinkedIn tab */
const slugOf = (u) => { try { return decodeURIComponent(new URL(u).pathname.split("/")[2] || "").toLowerCase(); } catch { return ""; } };
/* Each profile is a new page, with a new panel in it. In the middle of a list it shows the guide at once, with the account the
   list was started with; start() checks the login meanwhile and takes the guide away if that is over. */
async function connectEarly() {
  if (state.me) return false;
  const [tab] = await ownTab();
  const f = Object.values(await connectAll()).find((x) => x.on && x.user && x.tabId === tab?.id);
  if (!f) return false;
  state.me = f.user;
  if (await connectHere()) return true;
  state.me = null;
  return false;
}
/* This tab was opened for a list: the guide instead of the usual look at the page. */
async function connectHere() {
  const [tab] = await ownTab();
  let u;
  try { u = new URL(tab?.url || ""); } catch { return false; }
  if (!/(^|\.)linkedin\.com$/i.test(u.hostname) || /^\/jobs(\/|$)/.test(u.pathname)) return false; // they went on to look at jobs
  state.connects = await connectAll();
  const hit = Object.entries(state.connects).find(([, f]) => f.on && f.me === state.me.id && (f.tabId === tab.id || (!f.tabId && Date.now() - f.opening < 60_000 && slugOf(f.people[f.i]?.url) === slugOf(tab.url))));
  if (!hit) return false;
  state.guide = { key: hit[0], flow: hit[1], at: "loading", tabId: tab.id };
  state.view = "connect";
  render();
  watchConnect(state.guide);
  return true;
}
const guidePerson = (g) => g.flow.people[g.flow.i];
const guideNext = (g) => g.flow.people.findIndex(isOpen);
/* The one who comes after this one, and their note. */
const noteFor = (g) => g.flow.people.findIndex((p, i) => i !== g.flow.i && isOpen(p));
function noteAfter(g) {
  const p = g.flow.people[noteFor(g)];
  return p && getsNote(p, g.flow.people.map((x, i) => (i === g.flow.i && !x.status ? { ...x, status: "request", noted: !plainFor(g) } : x)), g.flow.facts.mailed) ? p.note ?? connectNote(p, g.flow.facts) : "";
}
/* The request to this one goes without a note. */
const plainFor = (g) => !getsNote(guidePerson(g), g.flow.people, g.flow.facts.mailed);
const keepGuide = (g) => connectChange((all) => { if (all[g.key]) Object.assign(all[g.key], { i: g.flow.i, at: g.at, people: g.flow.people, on: g.flow.on, finished: !!g.flow.finished, tabId: g.tabId, opening: 0 }); });
function guideText(g) {
  const p = guidePerson(g);
  const kind = g.first ? "message" : "note";
  if (p[kind] === undefined) p[kind] = g.first ? connectMessage(p, g.flow.facts) : connectNote(p, g.flow.facts);
  return p[kind];
}
/* The page and its frames: a window LinkedIn opens in a frame counts before what the page behind it says. */
async function lookAtPage(tabId, args) {
  const all = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: linkedInStep, args: [args], injectImmediately: true }).catch(() => []);
  const top = all.find((r) => r.frameId === 0)?.result || null;
  return all.find((r) => r.frameId !== 0 && r.result)?.result || top;
}
const LATE_MS = 20_000; // this long on one person: maybe it went and we didn't see it, so "I sent it" is offered
async function watchConnect(g) {
  const on = () => state.guide === g && state.view === "connect";
  while (on()) {
    const p = guidePerson(g);
    if (document.visibilityState === "visible" && p && !p.status) {
      const ask = { name: p.name, plain: plainFor(g), note: g.first || plainFor(g) ? "" : guideText(g), message: g.first ? guideText(g) : "", after: noteAfter(g) };
      const look = (more) => lookAtPage(g.tabId, { ...ask, ...more });
      const r = await look({});
      if (!on()) return;
      if (r && guidePerson(g) === p && !p.status) guideSaw(g, p, r);
      if (!g.late && !p.status && Date.now() - (g.since ??= Date.now()) > LATE_MS) { g.late = true; if (!g.editing) renderConnect(); }
      if (r?.wantsFile && g.flow.facts.resume && !g.file) await guideFile(g, look);
    }
    await sleep(350);
  }
}
/* The resume for someone already connected: put in the open chat, once. When LinkedIn doesn't show it, it is downloaded. */
async function guideFile(g, look) {
  g.file = "making";
  try {
    const pdf = await tailoredPdf(await api(`/api/jobs/${g.flow.jobId}`));
    await look({ file: pdf });
    for (let i = 0; i < 12; i++) {
      await sleep(700);
      if ((await look({ fileName: pdf.name }))?.fileThere) { g.file = "in"; break; }
    }
    if (g.file !== "in") { saveFile(pdf); g.file = "saved"; }
  } catch {
    g.file = "none"; // the message still goes; its words are the user's to check
  }
  if (state.guide === g && state.view === "connect") renderConnect();
}
function guideSaw(g, p, r) {
  const was = `${g.at}|${g.first}`;
  g.first = !!r.first;
  if (r.at === "chat" && g.at !== "chat") chrome.tabs.sendMessage(g.tabId, { type: "applyalter-box-side", left: true }, { frameId: 0 }).catch(() => {}); // LinkedIn's chat opens where our box is
  if (r.at === "limit" && g.at !== "limit") { // out of notes: this one and the others go without
    state.noNotes = { me: state.me.id, month: thisMonth() };
    chrome.storage.local.set({ [NO_NOTES_KEY]: state.noNotes }).catch(() => {});
    delete p.wants;
  }
  g.at = r.at;
  const copied = r.copied && r.copied === guideText(g) && p.copied !== r.copied;
  if (copied) { p.copied = r.copied; keepGuide(g); }
  if (r.at === "pending" || r.at === "sent") {
    const after = noteAfter(g);
    if (after && r.copied === after) g.flow.people[noteFor(g)].copied = after; // copied by the press on Send
    p.noted = !r.first && !plainFor(g);
    p.status = r.first ? "message" : "request";
    fuRecord(g.flow.jobId, p, !!r.first);
    keepGuide(g);
  }
  else if (was !== `${g.at}|${g.first}`) keepGuide(g); // the list on the job's page says the same
  if (was !== `${g.at}|${g.first}` || p.status || copied) renderConnect();
}
const GUIDE_WORDS = {
  loading: () => ["Opening the profile…", ""],
  login: () => ["Log in to LinkedIn first", "Then we go on from here"],
  elsewhere: (n) => [`This isn't ${n}'s profile`, ""],
  connect: (n, f, file, plain) => ["Press Connect", plain ? "Then press Send without a note" : "It has a red line on the page. The note goes in by itself"],
  plain: () => ["Press Send without a note", "It has a red line on the page"],
  more: () => ["Press More, then Connect", "More has a red line on the page"],
  none: () => ["Press More, then Connect", "No Connect there? Skip this person"],
  addnote: () => ["Press Add a note", "The note goes in by itself. If not, press Ctrl+V"],
  send: (n, f, file, plain) => (plain ? ["Press Send", ""] : ["Your note is in. Press Send", "Read it once before it goes"]),
  limit: () => ["No notes left this month", "Close LinkedIn's window and press Connect again"],
  full: () => ["No more requests this week", "That is LinkedIn's limit. Go on in a week"],
  message: (n, f) => ["You're connected. Press Message", f.facts.resume ? "Your message and resume go in by themselves" : "Your message goes in by itself"],
  chat: (n, f, file) => ["Your message is in. Press Send", { in: "Your resume is attached", saved: "Add your resume: it's in your Downloads", making: "Adding your resume…", none: "Your resume couldn't be added" }[file] || ""],
};
function renderConnect() {
  const g = state.guide;
  if (!g) return setView("daily");
  const { flow } = g;
  const p = guidePerson(g);
  const next = guideNext(g);
  const total = meant(flow.people).length;
  const anyway = () => { for (const x of flow.people) if (x.no) Object.assign(x, { no: "", anyway: true }); keepGuide(g); if (g.closed) { g.closed = false; return nextPerson(g); } renderConnect(); };
  const done = flow.people.filter((x) => x.status).length;
  const put = (body, dock) => mountView(h("div", { class: "jp" }, h("div", { class: "jp-bd" }, ...body.flat().filter(Boolean)), dock));
  if (next < 0 && g.closed) {
    goHome(g);
    return put([...jpH("All done", "Answers come on LinkedIn."), connectRows(flow.people, flow.facts.mailed, (x, who) => personRow(x, null, who), anyway)], jpDock(jpBtn("Back to the job", () => leaveConnect(true)), "Opens by itself"));
  }
  const n = firstName(p);
  const plain = !g.first && !p.status && plainFor(g);
  const go = (status) => { if (status === "request") p.noted = !plain; p.status = status; if (status !== "skip") fuRecord(flow.jobId, p, status === "message"); else keepSkip(flow.jobId, p.url); keepGuide(g); if (status === "skip") return nextPerson(g); renderConnect(); };
  const [say, sub] = (GUIDE_WORDS[g.at] || GUIDE_WORDS.loading)(n, flow, g.file, plain);
  const text = h("textarea", { class: "jp-in cn-text", rows: g.first ? "7" : "5", maxlength: g.first ? "1500" : String(NOTE_MAX), "aria-label": g.first ? "Message" : "Connection note" });
  const words = g.first ? "message" : "note";
  text.value = guideText(g);
  text.addEventListener("input", () => { p[words] = text.value; isCopied(); clearTimeout(typed); typed = setTimeout(copyIt, 500); }); // the next look puts it in the page's box too
  text.addEventListener("change", () => keepGuide(g));
  const mark = h("span", { class: "cn-copied", role: "status" }, icon("check"), "Copied");
  const isCopied = () => mark.classList.toggle("hidden", p.copied !== text.value);
  let typed = null;
  const copyIt = async () => { await copyWords(p, text.value); isCopied(); keepGuide(g); };
  isCopied();
  const ai = (b) => act(b, "Writing…", async () => {
    const r = await api(`/api/jobs/${flow.jobId}/linkedin-note`, { method: "POST", body: { name: p.name.slice(0, 100), headline: (p.headline || "").slice(0, 200) } });
    p.note = String(r.note || "").slice(0, NOTE_MAX);
    g.editing = false;
    await copyWords(p, p.note);
    refreshCoins();
    keepGuide(g);
    renderConnect();
  });
  const bar = h("div", { class: "fx-head" }, h("div", { class: "fx-head-row" }, h("strong", { text: `Person ${Math.min(total, done + (p.status ? 0 : 1))} of ${total}` }), h("span", { text: `${done} done` })),
    h("span", { class: "rt-meter", "aria-hidden": "true" }, h("i", { style: `width:${Math.round((100 * done) / total)}%` })));
  // Two lines of the note are enough: LinkedIn shows all of it before Send (user, 2026-12-29, picked "B" of three pictures).
  const edit = jpLink(g.editing ? "Done" : `Edit ${words}`, async () => { if (g.editing) await copyIt(); g.editing = !g.editing; renderConnect(); if (g.editing) document.querySelector(".cn-text")?.focus(); });
  const late = () => (g.late ? jpLink("I sent it", () => go(g.first ? "message" : "request")) : null);
  const withNote = async () => { p.wants = true; await copyWords(p, guideText(g)); keepGuide(g); renderConnect(); };
  const open = () => plain ? h("div", { class: "cn-open cn-slim" }, h("div", { class: "jp-links wrap" }, jpLink("Send a note too", withNote), late())) : h("div", { class: "cn-open" }, g.editing ? text : h("p", { class: "cn-see", title: text.value, text: text.value }),
    h("div", { class: "jp-links wrap" }, edit, g.first ? null : jpLink("Write again", ai, costTip("linkedin_note")), late(), mark));
  const after = next >= 0 ? flow.people[next] : null;
  const dock = p.status ? jpDock(after ? jpBtn(`Next: ${firstName(after)}`, () => nextPerson(g)) : jpBtn("Finish", () => nextPerson(g)), after ? "Opens by itself" : "")
    : g.at === "elsewhere" ? jpDock(jpBtn(`Open ${n}'s profile`, () => chrome.tabs.update(g.tabId, { url: p.url })), "", jpBtn("Skip", () => go("skip"), { cls: "sec" }))
    : jpDock(jpBtn("Skip", () => go("skip"), { cls: "sec" }), sub);
  // the same list, with the one worked on open in its place; once it went, its tick says so and nothing else does (user, 2026-12-29)
  put([bar, connectRows(flow.people, flow.facts.mailed, (x, who) => (x === p ? [personRow(x, say, who), p.status ? null : open()] : personRow(x, null, who)), anyway)], dock);
  if (!g.seen && flow.i) document.querySelector(".cn-row:has(+ .cn-open)")?.scrollIntoView({ block: "start" }); // those before are done
  g.seen = true;
  if (p.status) goOn(g);
}
/* The next one opens by itself right after the user sent this one (user, 2026-12-29: pressing Next each time felt odd, and
   four seconds were too long). A moment, so that LinkedIn is done with it. Not while they look at another tab. */
const GO_ON_MS = 1200;
async function goOn(g) {
  if (g.going) return;
  g.going = true;
  do await sleep(GO_ON_MS); while (state.guide === g && document.visibilityState !== "visible");
  if (state.guide === g && state.view === "connect") nextPerson(g, true);
}
/* Everybody was asked: the job's tab comes back by itself, and the mail is next there (user, 2026-12-29). */
const GO_HOME_MS = 2500;
async function goHome(g) {
  if (g.home) return;
  g.home = true;
  do await sleep(GO_HOME_MS); while (state.guide === g && document.visibilityState !== "visible");
  g.home = false;
  if (state.guide === g && g.closed && state.view === "connect") leaveConnect(true); // not when "Send anyway" was pressed
}
/* The next one on the list, in this same tab. `alone` = no press now, so nothing can be copied: the press on Send did. */
async function nextPerson(g, alone = false) {
  if (g.leaving) return;
  const next = guideNext(g);
  if (next < 0) { g.closed = true; return renderConnect(); }
  g.leaving = true;
  g.flow.i = next;
  g.at = "loading";
  const p = guidePerson(g);
  if (!alone && !plainFor(g)) await copyWords(p, p.note ?? connectNote(p, g.flow.facts));
  await keepGuide(g);
  chrome.tabs.update(g.tabId, { url: p.url });
}
/* Out of the guide: the job's tab again when it is still open. */
async function leaveConnect(toJob) {
  const g = state.guide;
  state.guide = null;
  if (g) { g.flow.on = false; g.flow.finished = guideNext(g) < 0; await keepGuide(g); }
  if (toJob && g?.flow.jobTab && await chrome.tabs.update(g.flow.jobTab, { active: true }).catch(() => null)) return;
  if (toJob && g) return void openJobFromList(g.flow.jobId, "jobs"); // that tab was closed: the job opens here
  setView("daily");
}
// The LinkedIn tab was closed by hand: nothing is going on any more.
chrome.tabs?.onRemoved?.addListener((id) => {
  if (Object.values(state.connects || {}).some((f) => f.tabId === id)) connectChange((all) => { for (const f of Object.values(all)) if (f.tabId === id) Object.assign(f, { on: false, tabId: null }); });
});
// The job's tab shows what went out from the LinkedIn tab.
chrome.storage.onChanged?.addListener((c, area) => {
  if (area === "local" && c[NO_NOTES_KEY]) state.noNotes = c[NO_NOTES_KEY].newValue;
  if (area !== "session" || !c[CONNECT_KEY]) return;
  state.connects = c[CONNECT_KEY].newValue || {};
  if (state.view === "tab" && state.job && ["match", "connect"].includes(state.tab || "match") && !state.busy) renderJob();
  mailAfterConnect();
});

/* Runs in the LinkedIn page, about once a second while the guide is open. Reads which step the user is at, puts a red line
   around the button to press, and our words into the box they opened. It never presses anything. Found by what buttons say,
   as LinkedIn's class names change; "People also viewed" has Connect buttons too, so only this person's count. */
function linkedInStep({ name, plain, note, message, after, file, fileName }) {
  if (!document.body || location.protocol === "chrome-extension:") return null; // too early, or our own box
  const norm = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  const low = (x) => norm(x).toLowerCase();
  const first = low(name).split(" ")[0];
  const kept = (window.applyalterConnect ??= {});
  const green = (el) => {
    if (kept.el === el) return;
    if (kept.el) { kept.el.style.outline = kept.was || ""; kept.el.style.outlineOffset = ""; }
    kept.el = el || null;
    if (!el) return;
    kept.was = el.style.outline;
    el.style.outline = "3px solid #ff3b30";
    el.style.outlineOffset = "2px";
  };
  // The user's own press on Connect, More, Add a note or Message also copies our words: with them on the clipboard nobody has to
  // come back to the box, which LinkedIn's window would close for.
  // What opens after the press is filled within a moment, not at the next look.
  const listen = (doc) => {
    if ((kept.docs ??= new WeakSet()).has(doc)) return;
    kept.docs.add(doc);
    doc.addEventListener("click", (e) => {
      for (const t of [120, 300, 600, 1200, 2000]) setTimeout(() => kept.look(), t);
      const words = kept.words;
      if (!words || !kept.el || !e.composedPath().includes(kept.el)) return;
      kept.el.ownerDocument.defaultView.navigator.clipboard?.writeText(words).then(() => (kept.copied = words), () => {});
    }, true);
  };
  listen(document);
  const look = kept.look = () => {
  if (window === top && (/^\/(login|authwall|checkpoint|uas|signup)/.test(location.pathname) || document.querySelector('form input[name="session_password"]'))) return { at: "login" };
  const roots = [document];
  const inside = (el) => { // parts of the page kept apart: a web component (also a closed one), or a frame of LinkedIn's own
    if (el.tagName === "IFRAME" || el.tagName === "FRAME") { try { const d = el.contentDocument; if (d) listen(d); return d; } catch { return null; } }
    return el.shadowRoot || (globalThis.chrome?.dom?.openOrClosedShadowRoot && el instanceof HTMLElement && (el.parentElement !== document.documentElement || el === document.body) ? chrome.dom.openOrClosedShadowRoot(el) : null);
  };
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll("*")) { const r = inside(el); if (r) roots.push(r); }
  const all = (sel) => roots.flatMap((r) => [...r.querySelectorAll(sel)]);
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const label = (el) => low(el.getAttribute("aria-label"));
  const text = (el) => low(el.textContent);
  const PRESS = 'button, a, [role="button"], [role="menuitem"]';
  const word = new RegExp(`(^|[^a-z])${first.replace(/[^\p{L}\p{N}]/gu, "\\$&")}([^a-z]|$)`);

  // 1. A window of the page is open: the invite. By its marks, or else (LinkedIn's own had none we know, seen 2026-12-29) by
  // what is in it: the smallest part of the page that holds the button "Add a note", or a box to write in and a Send.
  const ADD = /^(add a note ?)+$/, SEND = /^send/, PLAIN = /^send without/;
  const press = (d, re) => [...d.querySelectorAll(PRESS)].find((b) => shown(b) && (re.test(label(b)) || re.test(text(b))));
  const around = (el, test) => {
    for (let c = el.parentElement; c && c !== document.body; c = c.parentElement) { if (c.querySelector("main, h1")) return null; if (test(c)) return c; }
    const root = el.getRootNode();
    return root !== document && test(root) ? root : null;
  };
  const dialogs = all('[role="dialog"], dialog[open], .artdeco-modal').filter(shown);
  if (!dialogs.some((d) => press(d, ADD) || d.querySelector("textarea"))) {
    const add = all(PRESS).find((b) => shown(b) && (ADD.test(label(b)) || ADD.test(text(b))));
    const box = !add && all('textarea, [contenteditable="true"]').find((el) => shown(el) && !el.closest('[class*="msg-"]'));
    const win = add ? around(add, () => true) : box ? around(box, (c) => press(c, SEND) && /invit|note/.test(text(c))) : null;
    if (win) dialogs.unshift(win);
  }
  for (const d of dialogs) {
    const said = text(d);
    const box = [...d.querySelectorAll("textarea")].find(shown);
    if (box && !d.querySelector('[contenteditable="true"]')) {
      if (note && (!box.value.trim() || box.value === kept.put) && box.value !== note) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, note);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        box.dispatchEvent(new Event("change", { bubbles: true }));
        kept.put = note;
      }
      green(press(d, SEND));
      return { at: "send" };
    }
    // the note's box as a small editor instead of a plain one
    const editor = !box && /invit|add a note/.test(said) && [...d.querySelectorAll('[contenteditable="true"]')].find(shown);
    if (editor) {
      const now = norm(editor.innerText ?? editor.textContent);
      if (note && !now) {
        editor.focus();
        if (!editor.ownerDocument.execCommand?.("insertText", false, note)) { editor.textContent = note; editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: note })); }
      }
      green(press(d, SEND));
      return { at: "send" };
    }
    if (/weekly invitation limit|invit.{0,60}(this|next|per) week|week.{0,60}invit/.test(said) && !press(d, ADD)) { green(null); return { at: "full" }; }
    // only the window about notes itself: a chat or a notice that happens to say "Premium" is not one
    if (/(out of|no more|used (all|up)|reached|limit)[^.]{0,60}(personali[sz]ed invit|custom invit|personali[sz]ed note|\bnotes?\b)|(personali[sz]ed|custom) invit[^.]{0,60}(limit|premium|left)|premium[^.]{0,60}add (a|more) notes?/.test(said) && !press(d, ADD)) { green(null); return { at: "limit" }; }
    const alone = plain && press(d, PLAIN);
    if (alone) { green(alone); return { at: "plain" }; }
    const add = press(d, ADD);
    if (add) { green(add); return { at: "addnote" }; }
  }

  if (window !== top) return null; // a frame has only windows

  // 2. Whose profile is it?
  const heads = all("main h1, main h2, h1").filter(shown).slice(0, 6).map(text);
  const card = all("main section").find((s) => shown(s) && [...s.querySelectorAll("h1, h2")].some((x) => word.test(text(x)))) || null;
  if (!/^\/(in|preload)\//.test(location.pathname)) { green(null); return { at: "elsewhere" }; }
  if (!card) { green(null); return { at: heads.length && document.readyState === "complete" && !word.test(low(document.title)) ? "elsewhere" : "loading" }; }
  const mine = [...card.querySelectorAll(PRESS)].filter(shown);
  const says = (el, w) => text(el) === w || label(el) === w;
  const firstDegree = [...card.querySelectorAll("span, div, p")].some((el) => el.childElementCount < 3 && /^(· )?1st( degree connection)?$/.test(text(el)));

  // 3. Already connected: the chat with this person, and nobody else's.
  if (firstDegree) {
    const mineChat = (el) => { const b = el.closest(".msg-overlay-conversation-bubble, [role=\"dialog\"]"); let c = b || el; for (let i = 0; !b && i < 8 && c.parentElement && c.parentElement !== document.body && c.parentElement.tagName !== "MAIN"; i++) c = c.parentElement; return word.test(text(c)) ? c : null; };
    const box = all('[contenteditable="true"][role="textbox"], .msg-form__contenteditable[contenteditable="true"]').find((el) => shown(el) && mineChat(el));
    if (!box) { green(mine.find((el) => says(el, "message") || /^message /.test(label(el)))); return { at: "message", first: true }; }
    const chat = mineChat(box);
    const start = low(message).slice(0, 40);
    const now = low(box.innerText ?? box.textContent);
    if (kept.chat && !now && text(chat).includes(start)) { green(null); return { at: "sent", first: true }; }
    if (message && (!now || now === kept.chat) && now !== low(message)) {
      box.focus();
      box.replaceChildren(...message.split("\n").map((l) => { const p = document.createElement("p"); if (l) p.textContent = l; else p.append(document.createElement("br")); return p; }));
      box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
      kept.chat = low(box.innerText ?? box.textContent);
    }
    const inputs = [...chat.querySelectorAll('input[type="file"]')].filter((el) => !/^image/i.test((el.accept || "").trim()));
    if (file && inputs[0]) {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: "application/pdf" }));
      inputs[0].files = dt.files;
      inputs[0].dispatchEvent(new Event("change", { bubbles: true }));
    }
    green([...chat.querySelectorAll("button")].find((b) => shown(b) && (text(b) === "send" || label(b) === "send")));
    return { at: "chat", first: true, wantsFile: !!inputs[0], fileThere: !!fileName && text(chat).includes(low(fileName).replace(/\.pdf$/, "")) };
  }

  // 4. Not connected.
  if (mine.some((el) => says(el, "pending") || /^pending/.test(label(el)))) { green(null); return { at: "pending" }; }
  if (all('[role="alert"], .artdeco-toast-item').some((el) => shown(el) && /invitation (was |has been )?(sent|on its way)|invitation to .+ (was )?sent/.test(text(el)))) { green(null); return { at: "pending" }; }
  const connect = mine.find((el) => says(el, "connect") || /^invite .+ to connect/.test(label(el))) || all(PRESS).find((el) => shown(el) && /^invite .+ to connect/.test(label(el)) && word.test(label(el)));
  if (connect) { green(connect); return { at: "connect" }; }
  const more = mine.find((el) => /^more( actions)?$/.test(label(el)) || text(el) === "more");
  green(more || null);
  return { at: more ? "more" : "none" };
  };
  const r = look();
  // on Send: the note of whoever comes next, as their profile opens without another press
  if (r) kept.words = ["connect", "more", "addnote", "message"].includes(r.at) ? (r.first ? message : note) || "" : ["send", "chat"].includes(r.at) ? after || "" : "";
  if (!r) return null;
  return kept.copied ? { ...r, copied: kept.copied } : r;
}
