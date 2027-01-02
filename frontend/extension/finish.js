/* The end of a job (user, 2026-12-29: "everything is done, only applying is left: say so, and when that is done too, send them to
   the next job"). Once the resume, the recruiter and the mail are done or skipped: one popup, "Only Apply is left", and the same
   words on the job's page from then on. "Show me Apply" puts a green line around the page's own button; the user presses it.
   After the form went: "Applied. This job is done", with the best job they haven't applied to yet.
   Plain script after gmail.js. */

const asked = (j) => connectList(j).filter((p) => p.status && p.status !== "skip"); // who got a request or a message
/* What became of the steps before the form: "ok", "off" (skipped) or "" (still to do). */
function stepsDone(j, run) {
  const people = run.person || postMail(j) || asked(j).length;
  const who = people ? "ok" : run.noPerson || run.askedWho || !whoLeft(j, run) ? "off" : "";
  const mail = run.sentMail || Object.keys(run.mailed || {}).length ? "ok" : run.skipMail || (!mailTo(j) && !run.person && who === "off") ? "off" : "";
  return { who, mail, more: connectPeople(j).length ? meant(connectList(j)).filter((p) => !p.status).length : 0 }; // more = people nobody wrote to yet
}
/* Only the form is left: nothing is being made, nothing is waiting for an answer, and the job still takes applications. */
function onlyApply(j, run) {
  if (!run || run.loading || run.on || run.waiting || run.doing.size || !j.tailored_resume || jobApplied(j) || ["rejected", "skipped"].includes(j.status)) return false;
  if (j.trust?.level === "scam" || state.applySession || connectBusy(j) || (onItsPage() && applyClosed())) return false;
  const { who, mail } = stepsDone(j, run);
  return !!who && !!mail;
}
/* How to get to the form from here: {words for the line, words for the popup, button, fn or url}. */
function applyHow(j) {
  if (onNaukri()) return { line: "Put this resume on Naukri, then press Apply there", text: "Naukri sends the resume on your profile: put this one there, then press Apply", button: "Put resume on Naukri", fn: () => openUploadSheet() };
  if (onItsPage()) {
    const word = applyWord(), out = onLinkedIn() && word === "Apply";
    return { line: `Press ${word} on the page`, text: `Press ${word} on the page. ${out ? "It opens the company's site, and we fill the form there" : "We fill the form, you press Submit"}`, button: "Show me Apply", fn: showApply };
  }
  return safeUrl(j.url) ? { line: "Open the job and press Apply", text: "Open the job and press Apply. We fill the form, you press Submit", button: "Open the job", fn: () => openJobTab(safeUrl(j.url)) } : null;
}
async function openJobTab(url) {
  const [here] = await ownTab();
  const t = await chrome.tabs.create({ url, active: true, ...(here ? { openerTabId: here.id, index: here.index + 1 } : {}) });
  chrome.runtime.sendMessage({ type: "applyalter-box", do: "open", tabId: t.id }).catch(() => {});
}
/* The green line around the page's own button; it goes away with the press. We never press it. */
async function showApply() {
  const tabId = await activeTabId();
  const r = await chrome.scripting.executeScript({ target: { tabId }, func: linkedInApply, args: [true] }).then((x) => x?.[0]?.result, () => null);
  toast(!r?.word ? "We can't see the Apply button. Look for it on the page" : r.covered ? "It's behind this box. Drag the box aside" : `${r.word} has a green line now. Press it`);
}
/* Above the job's lines. */
function applyLeft(j, run) {
  if (!onlyApply(j, run)) return null;
  const { who, mail, more } = stepsDone(j, run);
  return h("div", { class: "jp-left" }, h("b", { text: "Only Apply is left" }), h("span", { text: who === "ok" && mail === "ok" && !more ? "Everything else for this job is done" : "The other steps are done or skipped" }));
}
/* The popup: once per job, after the mail went or was skipped, or when the job is opened again on its own page. */
async function askApply(run) {
  const j = state.job;
  if (state.ready !== run || !j || run.saidApply) return;
  const calm = () => state.ready === run && isOpenJob(run.jobId) && state.view === "tab" && state.tourStep == null && (state.tab || "match") === "match" && !readyFormOpen(state.apply?.scan) && onlyApply(state.job, run);
  while (calm() && (document.visibilityState !== "visible" || readyAsking || globalThis.Swal?.isVisible())) await sleep(300);
  if (!calm() || run.saidApply) return;
  readyAsking = true;
  let yes = false, how = null;
  try {
    if (onItsPage() && !onNaukri()) { applyWord(); await sleep(800); } // which button the page has is read once
    how = calm() && applyHow(j);
    if (!how) return;
    run.saidApply = true;
    readyKeep(run);
    const { who, mail } = stepsDone(j, run);
    const n = j.tailored_match?.score ?? j.score;
    const people = asked(j).length;
    const li = (at, title, sub, i) => h("li", { class: at }, h("span", { class: "rd-n", "aria-hidden": "true" }, at === "ok" ? icon("check") : at === "off" ? h("i") : String(i)), h("span", { class: "rd-tx" }, h("b", { text: title }), h("span", { text: sub })));
    yes = await confirmModal({ title: "Only Apply is left", confirmText: how.button, cancelText: "Later", body: h("div", { class: "rd" }, h("ol", { class: "rd-list" },
      li(typeof n === "number" ? "ok" : "off", "Match the job", typeof n === "number" ? `${Math.round(n)}% match` : "Not checked"),
      li("ok", "Resume", "Written for this job"),
      li(who, "Find the recruiter", who === "off" ? "Skipped" : [run.person?.name || (postMail(j) && "In the job post"), people ? `${people} ${people === 1 ? "person" : "people"} asked` : ""].filter(Boolean).join(", ") || "Done"),
      li(mail, "Mail the recruiter", mail === "off" ? "Skipped" : run.sentMail ? `Sent to ${run.sentMail.to}` : "Done"),
      li("now", "Apply", how.text, 5))) });
  } finally {
    readyAsking = false;
  }
  readyDraw(run);
  if (yes && isOpenJob(j.id)) await how.fn();
}

/* ---- Applied: this job is done, on to the next. */
/* The job to go on with: the next one of the list "Start" goes through, else the best one of all (share.js, startlist.js); never
   one applied to, closed or a scam, nor one that was passed over just now. A match under 40% isn't offered. */
async function findNext(id) {
  const l = await AA.listKept(state.me.id);
  const at = l ? l.ids.indexOf(id) : -1;
  const hit = at >= 0 ? await AA.nextInList(l, api, at + 1) : null;
  if (hit) return hit.job;
  const passed = at >= 0 ? l.ids : [];
  return (await loadStarts(true)).jobs.find((x) => x.id !== id && !passed.includes(x.id) && (typeof x.score === "number" ? x.score >= 40 : x.skill_count > 0)) || null;
}
/* For the button on an applied job; looked for once per open job. */
function nextFor(j) {
  if (state.next?.of !== j.id) {
    const mine = (state.next = { of: j.id, job: undefined });
    findNext(j.id).then((x) => x, () => null).then((x) => { mine.job = x; if (state.next === mine && isOpenJob(j.id) && state.view === "tab" && (state.tab || "match") === "match") renderJob(); });
  }
  return state.next.job;
}
async function goNext(x) {
  state.next = null;
  if (!x) return findMore();
  const old = await AA.listKept(state.me.id);
  let l = old, i = l ? l.ids.indexOf(x.id) : -1;
  if (i < 0) { // not on it: a new list that begins with this one
    l = { ...(await AA.newList(state.me.id, [x.id, ...(state.starts?.jobs || []).map((j) => j.id)])), tabId: old?.tabId || null };
    i = 0;
  }
  const [here] = await ownTab();
  await AA.openInList(l, { i, job: x }, { here });
}
const nextWords = (x) => [x.title || "Untitled job", x.company ? `at ${x.company}` : ""].filter(Boolean).join(" ") + (typeof x.score === "number" ? `, ${Math.round(x.score)}% match` : "");
/* `more` = said after "Close" too (answers saved); `undo` = when it wasn't sent after all. */
async function jobDone(j, { undo = null, more = "" } = {}) {
  const run = readyFor(j.id);
  const next = await Promise.race([findNext(j.id).catch(() => null), sleep(4000).then(() => null)]);
  while (globalThis.Swal?.isVisible() && isOpenJob(j.id)) await sleep(300);
  const said = () => toast(`Marked as applied.${more}`, undo);
  if (!isOpenJob(j.id) || state.view !== "tab") return said();
  state.next = { of: j.id, job: next };
  renderJob();
  const { mail, more: left } = run && !run.loading ? stepsDone(j, run) : {};
  const still = run?.person && mail !== "ok" ? `You can still write to ${firstName(run.person)}.` : mail === "" ? "You can still write to the recruiter." : left ? `You can still connect with ${left === 1 ? "one person" : `${left} people`} there.` : "Nothing left to do here.";
  const row = next && h("div", { class: "dn-next" }, h("small", { text: "Your best next job" }), h("div", null, h("span", { class: "rd-tx" }, h("b", { text: next.title || "Untitled job" }), h("span", { text: [next.company, next.location].filter(Boolean).join(", ") })),
    typeof next.score === "number" ? h("em", { text: `${Math.round(next.score)}%` }) : null));
  if (!next) return (await askMore("Applied. Find more jobs?")) || said();
  const yes = await confirmModal({ title: "Applied. This job is done", confirmText: "Go to next job", cancelText: "Close", body: h("div", { class: "rd dn" }, h("b", { text: [j.title, j.company].filter(Boolean).join(" at ") }),
    h("p", { text: `${still} We remind you to follow up` }), row), done: true });
  if (yes) goNext(next);
  else said();
}
