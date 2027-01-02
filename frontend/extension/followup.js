/* Follow-ups on LinkedIn (user, 2026-12-29): the people the user asked to connect, who accepted or wrote back, and the answer
   to each. We ask once a day ("Follow up with 5 people?"); one yes goes through all jobs, one person after another, and ends
   with what was done. On a yes we open the user's connections and messages on LinkedIn, two pages instead of every profile,
   read who is there, write the answer and put it with the resume in the open chat. Send is always the user's own press.
   Never looked at in the background, and what a recruiter wrote never goes to our server (only for "Write again", on a press).
   Everything also works by hand: a press on a person says what happened. Plain script after connect.js.
   The LinkedIn pages here are written from memory, not checked on the real site yet: a page we can't read is said so. */
const FOLLOW_KEY = "applyalterFollow"; // session storage: the round going on, {me, user, tabId, on, at, queue, i, said, words, sent, checked, blind}
const FOLLOW_ASKED = "applyalterFollowAsked"; // local storage: "<user>:<day>" of the last question
const PEOPLE_PAGE = "https://www.linkedin.com/mynetwork/invite-connect/connections/";
const CHATS_PAGE = "https://www.linkedin.com/messaging/";
const linkedInOn = () => state.me?.linkedin_tools !== false;

/* ---- what the server knows */
let fuLoading = null; // the start and the open job both ask: one call
const loadFu = () => (fuLoading ??= (async () => {
  if (!state.me || !linkedInOn()) return;
  try { state.fu = await api("/api/outreach"); } catch { /* keep the old one; an older server has none */ }
})().finally(() => { fuLoading = null; }));
const fuPeople = () => (state.fu?.jobs || []).flatMap((j) => j.people.map((p) => ({ ...p, job: j })));
const fuFind = (url) => fuPeople().find((p) => p.url === url) || null;
const fuNeeds = () => fuPeople().filter((p) => p.needs);
const fuTodo = () => fuPeople().filter((p) => p.needs || p.due);
const fuPost = async (path, body) => { state.fu = await api(path, { method: "POST", body }); };
/* A request or message went out (connect.js). Quiet: the user is on LinkedIn, and the list there already shows its tick. */
function fuRecord(jobId, p, message) {
  fuPost("/api/outreach", { job_id: jobId, people: [{ url: p.url.slice(0, 300), name: p.name.slice(0, 120), headline: (p.headline || "").slice(0, 200), tag: p.tag || "", message, with_note: !message && !!p.noted }] })
    .catch(() => {});
}
/* What is known about the people of one job, for its own list. */
const fuOf = (jobId) => new Map((state.fu?.jobs || []).filter((j) => j.id === jobId).flatMap((j) => j.people.map((p) => [p.url, p])));

/* ---- what they wrote */
const ASKS = [
  ["filled", /\b(position|role|job|vacancy|opening)?\s*(is|has been|was|already|been|are)\s+(now\s+)?(filled|closed|on hold)\b|not hiring|no (open|current|suitable)?\s*(position|vacanc|opening)|moved (forward|ahead) with|not (looking|a fit)|unfortunately/],
  ["portal", /\b(apply|register)\b.{0,40}\b(on|at|through|via|using|here|link|portal|website|careers?)\b|careers? (page|portal|site)/],
  ["resume", /\b(resume|cv|curriculum)\b|share your profile|updated profile/],
  ["notice", /notice period|how soon can you (join|start)|when can you (join|start)|joining (date|time)|immediate joiner/],
  ["ctc", /\bctc\b|salary|compensation|\blpa\b|package|current pay|expected pay/],
  ["experience", /(years|total|relevant|how much).{0,25}experience/],
  ["location", /current(ly)? (location|based)|where are you (based|located)|location\?|relocat|which city/],
  ["phone", /(phone|mobile|contact|whats ?app) (no|number|details)|your number|number to (call|reach)/],
  ["email", /e-?mail (id|address)|your e-?mail/],
  ["call", /\b(call|interview|discuss|chat|speak|talk|connect|available|availability|slot|schedule)\b/],
];
const asksOf = (text) => {
  const t = String(text || "").toLowerCase().replace(/\s+/g, " ");
  const hits = ASKS.filter(([, re]) => re.test(t)).map(([k]) => k);
  return hits.some((k) => k === "filled" || k === "portal") ? hits.slice(0, 1) : hits.length > 1 ? hits.filter((k) => k !== "call") : hits;
};
const ASK_WORDS = { resume: "Asked for your resume", notice: "Asked your notice period", ctc: "Asked about your salary", location: "Asked where you are based", experience: "Asked about your experience", phone: "Asked for your number", email: "Asked for your email", portal: "Asked you to apply on their site", call: "Wants to talk", filled: "Said the job is filled" };

/* ---- the answer: only what is true. What we don't know stands in brackets, and it can't be sent until the user fills it in. */
const BLANK = /\[[^\]\n]{2,60}\]/;
function fuFact(k, a) {
  const v = (key, blank) => (a[key] || a[key] === 0 ? String(a[key]) : `[${blank}]`);
  if (k === "notice") return String(a.notice_period_days) === "0" ? "I can join immediately." : `My notice period is ${v("notice_period_days", "your notice period in days")} days.`;
  if (k === "ctc") return `My current CTC is ${v("current_ctc_lpa", "your current CTC")} LPA and I expect ${v("expected_ctc_lpa", "your expected CTC")} LPA.`;
  if (k === "location") return `I'm based in ${v("city", "your city")}${a.relocate === "yes" ? " and open to relocating" : ""}.`;
  if (k === "experience") return `I have ${v("experience_years", "your years")} years of experience.`;
  if (k === "phone") return `You can reach me at ${v("phone", "your number")}.`;
  if (k === "email") return `My email is ${v("email", "your email")}.`;
  return "";
}
/* {text, file: the resume goes with it, facts: some of it comes from the Apply profile, why: a line for the user} */
function fuAnswer(p, said, a = {}) {
  const j = p.job;
  const hi = `Hi ${firstName(p)},`;
  const role = `the ${plainTitle(j.title)} role${j.company ? ` at ${j.company}` : ""}`;
  const file = !!j.resume && !p.messaged;
  const mine = file ? " My resume is attached." : "";
  if (p.nudge && !p.needs) return { text: `${hi} just checking in about ${role}. Is it still open? I'm happy to share anything else you need.`, file: false };
  if (p.status !== "replied") {
    if (["interview", "offer"].includes(j.status)) return { text: `${hi} thanks for connecting. I'm already in the process for ${role}. Glad to be in touch.`, file: false };
    if (j.closed) return { text: `${hi} thanks for connecting. ${j.applied ? "I had applied" : "I was interested in"}${j.applied ? " for" : ""} ${role}, which looks closed now. Is there any other opening that fits my profile?${mine}`, file, why: "This job is closed now, so we ask about other openings." };
    const skills = (j.skills || []).filter((x) => x.length <= 18 && !NOT_A_SKILL.test(x)).slice(0, 2);
    const ask = p.tag === "Recruiter" ? "Could you take a quick look?" : /alumni|colleague/i.test(p.tag) ? "Could you refer me, or point me to the right person?" : "Would you have a few minutes to talk about it?";
    return { text: `${hi} thanks for connecting. ${j.applied ? "I applied for" : "I'm interested in"} ${role}.${skills.length ? ` I work with ${skills.join(" and ")}.` : ""}${mine} ${ask}`, file };
  }
  const kinds = said ? asksOf(said) : [p.asked].filter(Boolean);
  const k = kinds[0] || "";
  if (k === "filled") return { text: `${hi} thanks for letting me know. Please keep me in mind if something similar opens up.`, file: false };
  if (k === "portal") return { text: `${hi} thank you. I'll apply there and let you know once it's done.`, file: false };
  if (k === "call") return { text: `${hi} thank you, I'd be happy to talk. What time works for you?`, file: false, call: true };
  const facts = kinds.map((x) => fuFact(x, a)).filter(Boolean);
  const resume = kinds.includes("resume");
  if (!facts.length && !resume) return { text: `${hi} thank you for your reply. [your answer]`, file: false };
  const with_ = !!j.resume && (resume || file);
  return { text: [hi, "thank you for your reply.", ...facts, with_ ? "My resume is attached." : resume ? "Here is my resume." : "", "Happy to talk whenever it suits you."].filter(Boolean).join(" "), file: with_, facts: facts.length > 0,
    why: resume && !j.resume ? "There is no resume for this job yet: add your file in the chat yourself." : "" };
}

/* ---- the round */
const keepFollow = (r) => chrome.storage.session.set({ [FOLLOW_KEY]: { ...r, file: undefined, ends: undefined } }).catch(() => {});
const runPerson = (r) => fuFind(r.queue[r.i]);
const followOn = (r) => state.follow === r && r.on && state.view === "follow";
/* Yes: LinkedIn opens beside this tab, on the connections first. `queue` = straight to these people, nothing is read before. */
async function startFollow(queue = null, said = {}) {
  followAsked(); // already at it: no question later today
  const r = state.follow = { me: state.me.id, user: state.me, tabId: null, on: true, at: queue ? "read" : "people", queue: queue || [], i: 0, said, words: {}, sent: [], checked: 0, blind: [], found: {} };
  state.view = "follow";
  if (queue) return renderFollow();
  const t = await followTab(r, PEOPLE_PAGE);
  renderFollow();
  await sleep(700);
  await chrome.tabs.update(t, { active: true }).catch(() => {});
  if (state.follow === r) { state.follow = null; renderFollow(); } // it goes on there; here is the plain list
}
/* The round's LinkedIn tab goes to this page; the first time it is opened, with our box. */
async function followTab(r, url) {
  const [here] = await ownTab();
  if (r.tabId && !(await chrome.tabs.get(r.tabId).catch(() => null))) r.tabId = null;
  if (r.tabId) { await keepFollow(r); await chrome.tabs.update(r.tabId, { url }); return r.tabId; }
  const t = await chrome.tabs.create({ url, active: false, ...(here ? { openerTabId: here.id, index: here.index + 1 } : {}) });
  r.tabId = t.id;
  await keepFollow(r);
  chrome.runtime.sendMessage({ type: "applyalter-box", do: "open", tabId: t.id }).catch(() => {});
  return t.id;
}
/* Every LinkedIn page is a new panel: it goes on with the round of its tab. Early, before the login check, as in connect.js. */
async function followHere(early = false) {
  if (early && state.me) return false;
  const [tab] = await ownTab();
  if (!/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(tab?.url || "") || /^https:\/\/[^/]+\/jobs(\/|$)/.test(tab.url)) return false;
  const r = (await chrome.storage.session.get(FOLLOW_KEY).catch(() => ({})))[FOLLOW_KEY];
  if (!r?.on || r.tabId !== tab.id || (!early && r.me !== state.me.id)) return false;
  if (early) state.me = r.user;
  state.follow = { ...r, since: 0 };
  state.view = "follow";
  await loadFu();
  if (!state.me || !state.follow) return false;
  render();
  watchFollow(state.follow);
  return true;
}
async function watchFollow(r) {
  const from = Date.now();
  let same = 0, last = "";
  while (followOn(r)) {
    if (document.visibilityState === "visible") {
      const waited = Date.now() - from;
      if (r.at === "people" || r.at === "messages") {
        const all = await chrome.scripting.executeScript({ target: { tabId: r.tabId, allFrames: true }, func: readLinkedInList, args: [{ chats: r.at === "messages", names: followNames(r) }], injectImmediately: true }).catch(() => []);
        if (!followOn(r)) return;
        const seen = all.map((x) => x.result).filter(Boolean);
        const got = seen.filter((x) => x.at === "list").sort((a, b) => b.count - a.count)[0];
        if (seen.some((x) => x.at === "login")) { if (r.wait !== "login") { r.wait = "login"; renderFollow(); } }
        else {
          if (r.wait) { r.wait = ""; renderFollow(); }
          const now = got ? JSON.stringify([got.count, got.people]) : "";
          same = now && now === last ? same + 1 : 0;
          last = now;
          if (got?.count && same >= 4 || waited > 12_000) return void (await followRead(r, got?.count ? got.people : null));
        }
      } else if (r.at === "chat") {
        const p = runPerson(r);
        if (!p) return followNext(r);
        const ans = r.words[p.url] || {};
        const look = (more) => lookAtPage(r.tabId, { name: p.name, plain: false, note: "", message: ans.text, after: "", ...more });
        const x = await look({});
        if (!followOn(r) || r.at !== "chat") return;
        if (x) {
          if (x.at === "chat" && r.step !== "chat") chrome.tabs.sendMessage(r.tabId, { type: "applyalter-box-side", left: true }, { frameId: 0 }).catch(() => {});
          const was = r.step;
          r.step = x.at;
          if (x.at === "sent") return void (await followSent(r, p));
          // Not connected after all (the name was somebody else's): only when the page keeps saying so.
          r.not = ["connect", "pending", "more", "none"].includes(x.at) ? r.not || Date.now() : 0;
          if (r.not && Date.now() - r.not > 4000) return void (await followWrong(r, p));
          if (was !== x.at) renderFollow();
          if (x.wantsFile && ans.file && !r.file) await followFile(r, p, look);
        }
        if (!r.late && waited > LATE_MS) { r.late = true; renderFollow(); }
      } else return;
    }
    await sleep(350);
  }
}
/* Whom to look for: on the connections those who didn't accept yet, in the messages everybody. */
const followNames = (r) => fuPeople().filter((p) => p.status !== "closed" && (r.at === "messages" || p.status === "sent")).map((p) => ({ url: p.url, name: p.name, slug: slugOf(p.url) }));
/* One page was read. `people` = the ones found there, null = we couldn't read it. */
async function followRead(r, people) {
  if (!people) r.blind.push(r.at);
  for (const x of people || []) r.found[x.url] = { ...r.found[x.url], ...x };
  if (r.at === "people") {
    r.at = "messages";
    renderFollow();
    return void (await followTab(r, CHATS_PAGE));
  }
  const items = [];
  for (const [url, x] of Object.entries(r.found)) {
    const p = fuFind(url);
    if (!p) continue;
    if (x.chat && !x.ours) { r.said[url] = x.text; items.push({ url, status: "replied", asked: asksOf(x.text)[0] || "" }); }
    else if (p.status === "sent") items.push({ url, status: "accepted" });
  }
  // Only a page we could read counts as looked at: otherwise tomorrow's reminder must come.
  const looked = fuPeople().filter((p) => p.status !== "closed" && (r.found[p.url] || !(p.status === "sent" ? r.blind.length : r.blind.includes("messages"))));
  r.checked = looked.length;
  try { await fuPost("/api/outreach/status", { items, checked: looked.map((p) => p.url) }); }
  catch (e) { showErrorModal(userMessage(e)); return void stopFollow(r); }
  r.queue = [...fuNeeds(), ...fuPeople().filter((p) => p.nudge && !p.needs)].map((p) => p.url);
  r.i = 0;
  r.at = r.queue.length ? "read" : "done";
  if (r.at === "done") r.on = false;
  await keepFollow(r);
  renderFollow();
}
async function followSent(r, p) {
  const nudge = !!p.nudge && !p.needs;
  r.sent.push(p.url);
  r.step = "sent";
  renderFollow();
  await fuPost("/api/outreach/status", { items: [{ url: p.url, status: p.status === "replied" ? "answered" : "messaged", nudge }] }).catch((e) => showErrorModal(userMessage(e)));
  await sleep(GO_ON_MS);
  if (followOn(r)) followNext(r);
}
async function followWrong(r, p) {
  await fuPost("/api/outreach/status", { items: [{ url: p.url, status: "sent", wrong: true }] }).catch(() => {});
  toast(`${firstName(p)} hasn't accepted yet`);
  if (followOn(r)) followNext(r);
}
/* The next person, or what was done. No page is opened yet: their answer is read first. */
async function followNext(r) {
  Object.assign(r, { i: r.i + 1, step: "", file: "", late: false, not: 0 });
  r.at = r.i < r.queue.length ? "read" : "done";
  if (r.at === "done") r.on = false;
  await keepFollow(r);
  scrollMainTop();
  renderFollow();
}
async function followFile(r, p, look) {
  r.file = "making";
  try {
    const pdf = await tailoredPdf(await api(`/api/jobs/${p.job.id}`));
    await look({ file: pdf });
    for (let i = 0; i < 12 && r.file !== "in"; i++) { await sleep(700); if ((await look({ fileName: pdf.name }))?.fileThere) r.file = "in"; }
    if (r.file !== "in") { saveFile(pdf); r.file = "saved"; }
  } catch { r.file = "none"; }
  if (followOn(r)) renderFollow();
}
async function stopFollow(r) {
  r.on = false;
  await keepFollow(r);
  if (state.follow === r) state.follow = null;
  state.fuPerson = null;
  setView("jobs");
}

/* Opened from the morning email or the bell: the site's Tracker with ?followup=1 (background.js opens the box there). */
async function fromFollowMail() {
  const [tab] = await ownTab();
  if (!tab?.url?.startsWith(`${state.baseUrl}/tracker?`) || !/[?&]followup=1/.test(tab.url) || !linkedInOn()) return false;
  await loadFu();
  if (!state.fu?.on) return false;
  state.view = "follow";
  render();
  return true;
}
/* Someone from the list is open on LinkedIn and the user pressed our icon there: LinkedIn told them "accepted" or "new message".
   Their answer is ready at once, whatever day it is. */
async function followMeet() {
  const [tab] = await ownTab();
  const at = /^https:\/\/(?:[a-z]+\.)?linkedin\.com\/(in|messaging)(\/|$)/i.exec(tab?.url || "")?.[1];
  if (!at || !linkedInOn()) return false;
  await loadFu();
  const all = fuPeople().filter((p) => p.status !== "closed");
  if (!all.length) return false;
  if (at === "in") {
    const p = all.find((x) => slugOf(x.url) === slugOf(tab.url));
    if (!p) return false;
    if (p.status === "sent") {
      let r = null;
      for (let i = 0; i < 8 && !r?.first; i++) { r = await lookAtPage(tab.id, { name: p.name, note: "", message: "", after: "" }); if (r && !["loading"].includes(r.at)) break; await sleep(350); }
      if (!r?.first) return false;
      await fuPost("/api/outreach/status", { items: [{ url: p.url, status: "accepted" }] }).catch(() => {});
    }
    const now = fuFind(p.url);
    if (!now?.needs && !now?.nudge) return false;
    await startFollow([p.url]);
  } else {
    const [x] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readLinkedInList, args: [{ chats: true, names: all.map((p) => ({ url: p.url, name: p.name, slug: slugOf(p.url) })) }] }).catch(() => []);
    const wrote = (x?.result?.people || []).filter((c) => !c.ours);
    if (!wrote.length) return false;
    await fuPost("/api/outreach/status", { items: wrote.map((c) => ({ url: c.url, status: "replied", asked: asksOf(c.text)[0] || "" })) }).catch(() => {});
    await startFollow(wrote.map((c) => c.url), Object.fromEntries(wrote.map((c) => [c.url, c.text])));
  }
  state.follow.tabId = tab.id;
  await keepFollow(state.follow);
  return true;
}

/* ---- the question, once a day: on Home, in the Tracker, or on a job with people to look at. Never over other work. */
async function askFollow() {
  if (!state.me || gated(state.me) || !linkedInOn() || !state.fu?.on || state.tourStep != null) return;
  const mine = state.view === "tab" && state.job ? fuTodo().filter((p) => p.job.id === state.job.id) : [];
  const popup = () => !!document.querySelector(".swal2-container") || $("sheet-overlay")?.classList.contains("hidden") === false;
  const calm = () => (state.view === "jobs" || onHome() || mine.length) && !state.busy && !state.follow && !readyAsking && !openFillSession() && !popup();
  if (!fuTodo().length || state.fuAsking) return;
  state.fuAsking = true; // after the daily Sparks popup, not under it and not lost because of it
  for (let i = 0; i < 240 && popup(); i++) await sleep(500);
  state.fuAsking = false;
  if (!calm()) return;
  if ((await chrome.storage.local.get(FOLLOW_ASKED).catch(() => ({})))[FOLLOW_ASKED] === askedDay()) return;
  await sleep(500);
  if (!calm()) return;
  const todo = fuTodo();
  if (!todo.length) return;
  await followAsked();
  const jobs = [...new Set(todo.map((p) => p.job))];
  const li = (j, i) => h("li", { class: i ? "" : "now" }, h("span", { class: "rd-n", "aria-hidden": "true" }, String(i + 1)), h("span", { class: "rd-tx" }, h("b", { text: j.title }), h("span", { text: [j.company, peopleWords(todo.filter((p) => p.job === j).length)].filter(Boolean).join(", ") })));
  const yes = await confirmModal({ title: `Follow up with ${peopleWords(todo.length)}?`, confirmText: "Yes, start", cancelText: "Not now",
    body: h("div", { class: "rd" }, h("ol", { class: "rd-list" }, ...jobs.slice(0, 4).map(li)), jobs.length > 4 ? h("p", { class: "rd-foot", text: `And ${jobs.length - 4} more job${jobs.length > 5 ? "s" : ""}.` }) : null,
      h("p", { class: "rd-foot", text: "We look on LinkedIn who answered and write your answer. You press Send." })) });
  if (yes) startFollow();
}
const askedDay = () => `${state.me.id}:${thisDay()}`;
const followAsked = () => chrome.storage.local.set({ [FOLLOW_ASKED]: askedDay() }).catch(() => {});
const thisDay = () => new Date().toLocaleDateString("en-CA");
const peopleWords = (n) => `${n} ${n === 1 ? "person" : "people"}`;
const daysWords = (n) => `${n} day${n === 1 ? "" : "s"}`;

/* ---- the pages */
function fuSub(p) {
  if (p.status === "replied") return ASK_WORDS[p.asked] || "Wrote back";
  if (p.status === "accepted") return p.job.resume ? "Accepted: send your resume" : "Accepted: say hello";
  if (p.nudge) return `No answer for ${daysWords(p.days)}: ask once more`;
  if (p.status === "messaged") return `Message sent${p.days ? `, ${daysWords(p.days)} ago` : ""}`;
  if (p.status === "answered") return `Answered${p.days ? `, ${daysWords(p.days)} ago` : ""}`;
  if (p.status === "closed") return "Done";
  return p.old ? "No answer" : p.days ? `Waiting, ${daysWords(p.days)}` : `Request sent${p.with_note ? " with a note" : ""}`;
}
/* `now` = the words of the one worked on; `open` = what a press does. */
function fuRow(p, { now = null, open = null, end = null } = {}) {
  const good = p.needs || p.nudge;
  const mark = now !== null ? "doing" : ["messaged", "answered"].includes(p.status) && !p.nudge ? "ok" : "no";
  const main = [h("span", { class: "cl-av", "aria-hidden": "true", text: initialsOf(p.name) }), h("span", { class: "cl-tx" }, h("b", { text: p.name }), h("span", { class: good && now === null ? "fu-good" : "", text: now ?? fuSub(p) }))];
  return h("div", { class: `cl-row cn-row fu-row ${mark}` }, open ? h("button", { type: "button", class: "cl-main", onclick: open }, ...main) : h("div", { class: "cl-main" }, ...main),
    end || h("span", { class: `jp-mk ${mark}`, "aria-hidden": "true" }, mark === "ok" ? icon("check") : null));
}
const fuHead = (j, n) => h("div", { class: "fu-job" }, h("h2", { text: j.title }), h("p", { class: "jp-co", text: [j.company, peopleWords(n)].filter(Boolean).join(" · ") }));
const fuJobs = (row) => h("div", { class: "cl" }, ...(state.fu?.jobs || []).flatMap((j) => [fuHead(j, j.people.length), ...j.people.map((p) => row({ ...p, job: j }))].flat().filter(Boolean)));
const putFollow = (body, dock) => mountView(h("div", { class: "jp" }, h("div", { class: "jp-bd" }, ...body.flat().filter(Boolean)), dock));
const fuNextDay = () => (state.fu?.next ? new Date(`${state.fu.next}T12:00`).toLocaleDateString("en-IN", { weekday: "long", ...(new Date(state.fu.next) - Date.now() > 6 * 864e5 ? { day: "numeric", month: "short" } : {}) }) : "");

function renderFollow() {
  if (state.view !== "follow") return;
  renderTabbar();
  if (state.fuPerson) return renderFuPerson();
  const r = state.follow;
  if (!r) return renderFuList();
  if (r.at === "read") return renderFuAnswer(r);
  if (r.at === "done") return renderFuDone(r);
  const p = r.at === "chat" ? runPerson(r) : null;
  const say = !p ? "" : ({ message: "Press Message", chat: "Your answer is in. Press Send", sent: "Sent", login: "Log in to LinkedIn first", elsewhere: `This isn't ${firstName(p)}'s profile` })[r.step] || "Opening the chat…";
  const hint = r.step === "chat" ? ({ in: "Your resume is attached", saved: "Add your resume: it's in your Downloads", making: "Adding your resume…", none: "Your resume couldn't be added" })[r.file] || "Read it once before it goes" : r.step === "message" ? "It has a green line on the page" : "";
  const looking = r.wait === "login" ? "Log in to LinkedIn first" : r.at === "people" ? "Looking who accepted…" : "Looking who wrote back…";
  const share = p ? (r.i + (r.step === "sent" ? 1 : 0)) / Math.max(1, r.queue.length) : r.at === "people" ? 0.2 : 0.6;
  const bar = h("div", { class: "fx-head" }, h("div", { class: "fx-head-row" }, h("strong", { text: p ? `Answer ${r.i + 1} of ${r.queue.length}` : looking }), h("span", { text: p ? `${r.sent.length} sent` : "" })), h("span", { class: "rt-meter", "aria-hidden": "true" }, h("i", { style: `width:${Math.round(100 * share)}%` })));
  const sentIt = p && r.late && r.step !== "sent" ? h("div", { class: "jp-links wrap fu-late" }, jpLink("I sent it", () => followSent(r, p))) : null;
  const stop = jpBtn("Stop", () => stopFollow(r), { cls: "sec" });
  putFollow([bar, fuJobs((x) => { const on = p && x.url === p.url; return [fuRow(x, on && r.step !== "sent" ? { now: say } : {}), on ? sentIt : null]; })],
    p ? h("div", { class: "jp-dock" }, h("div", { class: "jp-two fu-two" }, stop, jpBtn("Skip", () => followNext(r), { cls: "sec" })), hint ? h("p", { class: "jp-hint", text: hint }) : null) : jpDock(stop, "Two LinkedIn pages open, nothing is sent"));
  if (p) document.querySelector(".fu-row.doing")?.scrollIntoView({ block: "nearest" });
}
function renderFuList() {
  if (!state.fu) { putFollow([h("p", { class: "jp-co", text: "Loading…" })], null); return void loadFu().then(() => state.view === "follow" && (state.fu ? renderFollow() : setView("jobs"))); }
  const all = fuPeople(), needs = fuNeeds(), due = all.filter((p) => p.due && !p.needs), waiting = all.filter((p) => ["sent", "messaged", "answered"].includes(p.status));
  if (!all.length) return putFollow(jpH("Nobody to follow up with yet", "People you ask to connect on LinkedIn show up here."), jpDock(jpBtn("Back to Tracker", () => setView("jobs"))));
  const title = needs.length ? `${needs.length} need${needs.length === 1 ? "s" : ""} an answer` : due.length ? `${peopleWords(due.length)} to check` : "Nothing to do today";
  const sub = needs.length ? (waiting.length ? `${waiting.length} still waiting.` : "") : due.length ? "See who accepted or wrote back." : fuNextDay() ? `We remind you on ${fuNextDay()}.` : "";
  const check = (cls) => jpBtn("Check on LinkedIn", () => startFollow(), { cls });
  const answer = needs.length ? jpBtn(`Answer ${firstName(needs[0])}`, () => startFollow(needs.map((p) => p.url))) : null;
  putFollow([...jpH(title, sub), fuJobs((p) => fuRow(p, { open: () => { state.fuPerson = p.url; scrollMainTop(); renderFollow(); }, end: p.needs || p.nudge ? jpLink(p.nudge && !p.needs ? "Ask again" : "Answer", () => startFollow([p.url])) : null }))],
    answer && !due.length ? jpDock(answer, needs.length > 1 ? `Then ${firstName(needs[1])}, one by one` : "") : jpDock(check(due.length ? "" : "sec"), "Opens your connections and messages"));
}
/* One person, by hand: works also when LinkedIn's page can't be read. */
function renderFuPerson() {
  const p = fuFind(state.fuPerson);
  if (!p) { state.fuPerson = null; return renderFollow(); }
  const set = (status, asked = "") => fuPost("/api/outreach/status", { items: [{ url: p.url, status, asked }] });
  const back = () => { state.fuPerson = null; state.fuWrote = false; renderFollow(); };
  const wrote = h("textarea", { class: "jp-in", rows: "4", maxlength: "1500", placeholder: "Paste or type their message", "aria-label": "What they wrote" });
  const answer = async (said) => { state.fuPerson = null; state.fuWrote = false; await startFollow([p.url], said ? { [p.url]: said } : {}); };
  putFollow([fuTop(p, fuSub(p)),
    jpAsk(`What did ${firstName(p)} do?`, "", jpChips(
      ["sent"].includes(p.status) ? jpChip("Accepted", (b) => act(b, "Saving…", async () => { await set("accepted"); await answer(); })) : null,
      jpChip("Wrote back", () => { state.fuWrote = true; renderFollow(); }, state.fuWrote ? true : null),
      p.status !== "closed" ? jpChip("Not interested", (b) => act(b, "Saving…", async () => { await set("closed"); back(); })) : null)),
    state.fuWrote ? jpAsk("What did they write?", "Used only to write your answer. We don't keep it.", wrote) : null,
    h("div", { class: "jp-links wrap fu-late" }, h("a", { class: "cl-link", href: safeUrl(p.url), target: "_blank", rel: "noopener noreferrer" }, "Open profile"),
      jpLink("Remove from the list", async (b) => { if (await confirmModal({ title: `Remove ${p.name}?`, text: "We stop reminding you about them.", confirmText: "Remove", danger: true })) act(b, "Removing…", async () => { await fuPost("/api/outreach/remove", { url: p.url }); back(); }); }))],
  state.fuWrote ? jpDock(jpBtn("Write my answer", (b) => act(b, "Saving…", async () => { const said = wrote.value.trim(); await set("replied", asksOf(said)[0] || ""); await answer(said); }))) : jpDock(jpBtn("Back to the list", back, { cls: "sec" })));
}
const fuTop = (p, sub) => h("div", { class: "cl-row fu-top" }, h("div", { class: "cl-main" }, h("span", { class: "cl-av", "aria-hidden": "true", text: initialsOf(p.name) }), h("span", { class: "cl-tx" }, h("b", { text: p.name }), h("span", { text: [`${p.job.title}${p.job.company ? ` at ${p.job.company}` : ""}`, sub].filter(Boolean).join(" · ") }))));
/* Their answer, to read and change before the chat opens. */
function renderFuAnswer(r) {
  const p = runPerson(r);
  if (!p) return void followNext(r);
  const said = r.said[p.url] || "";
  if (p.status === "replied" && state.fuProfile === undefined) {
    putFollow([fuTop(p, "")], null);
    return void api("/api/apply/profile").then((x) => (state.fuProfile = x?.profile || {}), () => (state.fuProfile = {})).then(renderFollow);
  }
  const ans = (r.words[p.url] ??= fuAnswer(p, said, { email: state.me.email, ...Object.fromEntries(Object.entries(state.fuProfile || {}).filter(([, v]) => v || v === 0)) }));
  const when = p.status === "replied" ? "wrote back" : p.nudge ? `no answer for ${daysWords(p.days)}` : p.waited > 1 ? `accepted after ${daysWords(p.waited)}` : "accepted";
  const text = h("textarea", { class: "jp-in fu-text", rows: "7", maxlength: "1500", "aria-label": "Your answer" });
  text.value = ans.text;
  const open = jpBtn("Open the chat", (b) => act(b, "Opening…", async () => {
    await copyWords({}, ans.text);
    Object.assign(r, { at: "chat", step: "", file: "", late: false, not: 0 });
    const first = !r.tabId;
    const t = await followTab(r, p.url);
    if (first) { await sleep(700); await chrome.tabs.update(t, { active: true }).catch(() => {}); state.follow = null; }
    renderFollow();
  }));
  const hint = h("p", { class: "jp-hint" });
  const check = () => { const gap = !ans.text.trim() || BLANK.test(ans.text); open.disabled = gap; hint.textContent = gap ? "Fill in the part in brackets first" : "It goes in the box there. You press Send"; };
  text.addEventListener("input", () => { ans.text = text.value; check(); });
  text.addEventListener("change", () => keepFollow(r));
  check();
  const again = (b) => act(b, "Writing…", async () => {
    const x = await api(`/api/jobs/${p.job.id}/linkedin-answer`, { method: "POST", body: { name: p.name.slice(0, 100), said: said.slice(0, 1500), draft: ans.text.slice(0, 1500) } });
    if (x.message) ans.text = x.message;
    refreshCoins();
    keepFollow(r);
    renderFollow();
  });
  const talk = ans.call && p.job.status !== "interview" ? jpLink("Move the job to Interview", (b) => act(b, "Saving…", async () => { await api(`/api/jobs/${p.job.id}`, { method: "PATCH", body: { status: "interview" } }); state.jobsAt = 0; await loadFu(); toast("Moved to Interview"); renderFollow(); })) : null;
  putFollow([fuTop(p, when), said ? h("div", { class: "fu-said" }, h("p", { text: `${firstName(p)} wrote` }), h("p", { text: said })) : null, ans.why ? h("p", { class: "jp-qs fu-why", text: ans.why }) : null,
    h("p", { class: "fu-label", text: "Your answer" }), text,
    h("div", { class: "jp-links wrap" }, jpLink("Write again", again, costTip("linkedin_note")), talk, ans.file ? h("span", { class: "cn-copied" }, icon("check"), "With your resume") : null),
    ans.facts ? h("p", { class: "jp-qs fu-why", text: "The details are from your Apply profile." }) : null],
  h("div", { class: "jp-dock" }, h("div", { class: "jp-two" }, jpBtn("Skip", () => followNext(r), { cls: "sec" }), open), hint));
}
function renderFuDone(r) {
  const sent = r.sent.map(fuFind).filter(Boolean), waiting = fuPeople().filter((p) => ["sent", "messaged", "answered"].includes(p.status) && !r.sent.includes(p.url) && !p.old);
  const left = fuNeeds();
  const where = (p, words) => h("div", { class: "cl-row cn-row fu-row" }, h("div", { class: "cl-main" }, h("span", { class: "cl-av", "aria-hidden": "true", text: initialsOf(p.name) }), h("span", { class: "cl-tx" }, h("b", { text: p.name }), h("span", { text: [p.job.title, words].filter(Boolean).join(": ") }))), h("span", { class: `jp-mk ${words ? "ok" : "no"}`, "aria-hidden": "true" }, words ? icon("check") : null));
  const blind = r.blind.length ? h("p", { class: "jp-qs fu-why", text: `We couldn't read your LinkedIn ${r.blind.length > 1 ? "pages" : r.blind[0] === "people" ? "connections" : "messages"}. Press a person in the list to say what happened.` }) : null;
  putFollow([...jpH(r.blind.length && !r.checked ? "Couldn't check" : "Done for today", [r.checked ? `${peopleWords(r.checked)} checked` : "", `${sent.length} answered`].filter(Boolean).join(", ") + "."), blind,
    h("div", { class: "cl cn-two" }, ...(sent.length ? [plainHead("Answered"), ...sent.map((p) => where(p, r.words[p.url]?.file ? "message and resume sent" : "message sent"))] : []),
      ...(left.length ? [plainHead("Still to answer", h("span", { class: "cl-n", text: String(left.length) })), ...left.map((p) => where(p, ""))] : []),
      ...(waiting.length ? [plainHead("Still waiting", h("span", { class: "cl-n", text: String(waiting.length) })), ...waiting.map((p) => where(p, ""))] : []))],
  jpDock(jpBtn(r.blind.length ? "Open the list" : "Back to Tracker", () => { state.follow = null; setView(r.blind.length ? "follow" : "jobs"); }), fuNextDay() ? `We remind you again on ${fuNextDay()}` : ""));
}
/* The arrow on top. */
function followBack() {
  if (state.fuPerson) { state.fuPerson = null; state.fuWrote = false; return renderFollow(); }
  if (state.follow?.on) return stopFollow(state.follow);
  state.follow = null;
  setView("jobs");
}
/* The Tracker's line in "Do today". */
function followLine() {
  const todo = linkedInOn() && state.fu?.on ? fuTodo() : [];
  if (!todo.length) return null;
  const jobs = [...new Set(todo.map((p) => p.job))];
  return plainRow({ name: "Follow up", title: `Follow up with ${peopleWords(todo.length)}`, sub: `${jobs[0].title}${jobs.length > 1 ? ` and ${jobs.length - 1} more job${jobs.length > 2 ? "s" : ""}` : ""}`, subCls: "todo", onclick: () => { followAsked(); setView("follow"); } });
}
// The round goes on in the LinkedIn tab: the list in the other tabs shows it.
chrome.storage.onChanged?.addListener((c, area) => {
  if (area !== "session" || !c[FOLLOW_KEY] || !state.me || state.follow || !["follow", "jobs"].includes(state.view)) return;
  loadFu().then(() => { if (state.view === "follow" && !state.follow) renderFollow(); else if (state.view === "jobs") renderJobs(); });
});

/* Runs in the LinkedIn page: which of these people are on it. On the connections by their profile link (or their exact name), in
   the messages by name, with the last line and whose it is. Reads only what the user has open; scrolls, presses and keeps nothing. */
function readLinkedInList({ chats, names }) {
  if (!document.body || location.protocol === "chrome-extension:") return null;
  if (/^\/(login|authwall|checkpoint|uas|signup)/.test(location.pathname)) return { at: "login" };
  const norm = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  const low = (x) => norm(x).toLowerCase();
  const roots = [document];
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll("*")) {
    const r = el.shadowRoot || (globalThis.chrome?.dom?.openOrClosedShadowRoot && el instanceof HTMLElement && (el.parentElement !== document.documentElement || el === document.body) ? chrome.dom.openOrClosedShadowRoot(el) : null);
    if (r) roots.push(r);
  }
  const all = (sel) => roots.flatMap((r) => [...r.querySelectorAll(sel)]);
  const same = (text, name) => { const t = low(text), n = low(name); return t === n || (t.startsWith(`${n} `) && t.length <= n.length + 25 && !/^[a-z]+$/.test(t.slice(n.length + 1).split(" ")[0])); };
  const slug = (a) => { try { return decodeURIComponent(new URL(a.href).pathname.split("/")[2] || "").toLowerCase(); } catch { return ""; } };
  if (!chats) {
    const links = all('main a[href*="/in/"], a[href*="/in/"]').map((a) => ({ slug: slug(a), text: a.textContent })).filter((a) => a.slug);
    const people = names.filter((n) => links.some((a) => a.slug === n.slug || same(a.text, n.name))).map((n) => ({ url: n.url }));
    return { at: "list", count: new Set(links.map((a) => a.slug)).size > 1 ? links.length : 0, people }; // one link alone is the user's own
  }
  const lines = (el) => {
    if (el.innerText !== undefined) return el.innerText.split("\n").map(norm).filter(Boolean);
    return [...el.querySelectorAll("*")].filter((x) => !x.childElementCount).map((x) => norm(x.textContent)).filter(Boolean);
  };
  const rows = [...new Set(all('main li, li, [role="listitem"], [role="option"], [role="row"], a[href*="/messaging/thread/"]'))].filter((el) => { const n = lines(el).length; return n > 1 && n < 14; });
  const people = [];
  for (const n of names) {
    const row = rows.find((el) => lines(el).slice(0, 4).some((t) => same(t, n.name)));
    if (!row) continue;
    const first = low(n.name).split(" ")[0];
    const rest = lines(row).filter((t) => !same(t, n.name) && !/^(status is|you have|\d+ (new|unread)|mark as|open the options|active|now$|today$|yesterday$)/i.test(t) && !/^\d{1,2}[:.]\d{2}\s*([ap]m)?$/i.test(t) && !/^([a-z]{3,9} \d{1,2}|\d{1,2} [a-z]{3,9}|[a-z]{3,9}day|[a-z]{3})(, \d{4})?$/i.test(t) && !/^\W*$/.test(t));
    const text = rest.sort((a, b) => b.length - a.length)[0] || "";
    // ours: "You: ...", or a message that greets this person by name
    const ours = !text || rest.some((t) => /^you ?:/i.test(t)) || new RegExp(`^(you: ?)?(hi|hello|hey|dear) ${first.replace(/[^\p{L}\p{N}]/gu, "\\$&")}\\b`, "i").test(low(text));
    people.push({ url: n.url, chat: true, ours, text: text.replace(new RegExp(`^${first.replace(/[^\p{L}\p{N}]/gu, "\\$&")}[^:]{0,30}: ?`, "i"), "").slice(0, 1000) });
  }
  return { at: "list", count: rows.length || (/no messages|start a conversation/i.test(document.body.textContent) ? 1 : 0), people };
}
