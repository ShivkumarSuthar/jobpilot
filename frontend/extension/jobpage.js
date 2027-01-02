/* The open job (user, 2026-12-28, the design they picked: "exactly like this, nothing else"): one job is one page, the job,
   how well it fits, four lines (Resume, Find the recruiter, Mail the recruiter, Form) and ONE button at the bottom that is always the next
   thing to do. A line opens its own page, the arrow in the header goes back. No tabs ("na koi faltu tabs"), nothing said twice.
   Plain script loaded after panel.js and before getready.js, using their globals.
   Every page here gives [what is on it, the bottom button or null]. */
const jobApplied = (j) => !!j.applied_at || ["applied", "interview", "offer", "rejected"].includes(j.status);
const jobTalking = (j) => ["interview", "offer"].includes(j.status) || !!j.interview_prep;
const agoWords = (iso) => daysAgo(iso).replace(/^(\d+)d ago$/, (_, n) => `${n} days ago`);
const goJob = (tab) => () => {
  state.tab = tab;
  if (tab === "resume" && state.tailor) state.tailor.view = "resume";
  scrollMainTop();
  renderJob();
};

/* ---- the parts */
const jpH = (text, sub = "") => [h("h2", { class: "jp-h", text }), sub ? h("p", { class: "jp-co", text: sub }) : null];
const jpCompany = (j) => h("p", { class: "jp-co" }, j.company ? h("b", { text: j.company }) : null, [j.location, j.salary].filter(Boolean).map((x) => ` · ${x}`).join("").slice(j.company ? 0 : 3));
const jpHead = (j) => [j.trust?.level === "verified" ? h("p", { class: "jp-ver" }, icon("shield-check"), "Verified employer") : null];
/* A text link; with a promise behind it, it shows that it works. */
function jpLink(label, fn, title = "") {
  const b = h("button", { type: "button", class: "cl-link", title: title || null }, label);
  b.addEventListener("click", () => fn(b));
  return b;
}
const jpMark = (at) => h("span", { class: `jp-mk ${at}`, "aria-hidden": "true" }, at === "ok" ? icon("check") : at === "bad" ? "!" : at === "off" ? h("i") : null);
/* One line: how far it is, its name, one short text. It opens its page; the arrow says there is something to see. */
function jpRow({ at = "no", title, sub = "", cls = "", open = null, end = null, dim = false }) {
  const mark = jpMark(at);
  const text = h("span", { class: "cl-tx" }, h("b", { text: title }), sub ? h("span", { class: cls, title: sub, text: sub }) : null);
  const words = { ok: "Done", doing: "Working on it", bad: "Didn't work", off: "Nothing to do now" }[at];
  return h(open ? "button" : "div", { class: `jp-row${dim ? " dim" : ""}`, ...(open ? { type: "button", onclick: open } : {}) }, mark, words ? h("span", { class: "sr-only", text: words }) : null, text, end || (open && ["ok", "part"].includes(at) ? icon("chevron-right") : null));
}
const jpRows = (...rows) => h("div", { class: "jp-rows" }, ...rows.filter(Boolean));
/* The bottom: one button (sometimes a quiet one beside it) and one small line under it. */
function jpDock(main, hint = "", side = null) {
  return h("div", { class: "jp-dock" }, side ? h("div", { class: "jp-two" }, side, main) : main, hint ? h("p", { class: "jp-hint" }, hint) : null);
}
function jpBtn(label, fn, { cls = "", ic = "", title = "", off = false } = {}) {
  const b = h("button", { type: "button", class: `jp-btn ${cls}`, title: title || null, disabled: off }, ic ? icon(ic) : null, h("span", { text: label }));
  if (fn) b.addEventListener("click", () => fn(b));
  return b;
}
const jpA = (label, href) => h("a", { class: "jp-btn", href: safeUrl(href), target: "_blank", rel: "noopener noreferrer" }, h("span", { text: label }));
/* A question with its answers under it. */
const jpAsk = (q, sub, ...inside) => h("div", { class: "jp-q" }, h("b", { text: q }), sub ? h("p", { class: "jp-qs", text: sub }) : null, ...inside);
const jpChips = (...list) => h("div", { class: "cl-chips" }, ...list.filter(Boolean));
function jpChip(label, fn, on = null) {
  const b = h("button", { type: "button", class: `cl-chip${on ? " on" : ""}`, "aria-pressed": on === null ? null : on ? "true" : "false" }, label);
  b.addEventListener("click", () => fn(b));
  return b;
}
const jpSwitch = (label, on, fn) => h("button", { type: "button", class: `jp-sw${on ? " on" : ""}`, role: "switch", "aria-checked": on ? "true" : "false", "aria-label": label, onclick: fn }, h("i"));

function mountJob(body, dock) {
  if (!state.me || state.view !== "tab" || needsSetup()) return;
  renderTabbar(); // none on a job: its page has one button of its own
  mountView(h("div", { class: "jp" }, h("div", { class: "jp-bd" }, ...body.flat().filter(Boolean)), dock));
}

const JOB_PAGES = { match: () => jobMain(), fit: () => whyPage(), jd: () => textPage(), resume: () => resumePage(), cover: () => coverPage(), apply: () => formPage(), outreach: () => messagePage(), connect: () => connectPage(), interview: () => [[interviewTab()], null] };
function renderJob() {
  noteScreen();
  if (!state.job) return;
  mountJob(...(JOB_PAGES[state.tab] || JOB_PAGES.match)());
}
/* What the header says on a part of the job ("" = the job itself, or the page after applying: the stage is there instead). */
function jobPart() {
  const t = state.tab || "match";
  if (t === "resume") return { sheet: "Edit resume", changes: "What changed", words: "Skills", stronger: "Your numbers", projects: "Projects" }[state.job.tailored_resume && state.tailor?.view] || "Resume";
  if (t === "connect") return "Connect";
  if (t === "outreach") return jobApplied(state.job) ? "" : READY_ROWS[readyFor(state.job.id)?.person || state.job.hr_email ? 2 : 1][0];
  if (t === "fit") return "Your match";
  return { jd: "Job description", cover: "Cover letter", apply: "Form", interview: "Interview prep" }[t] || "";
}
/* The arrow inside a job: a part of the resume -> the resume -> the job. False = already on the job's own page. */
function jobBack() {
  if (!state.job) {
    if (!state.jobEdit) return false;
    state.jobEdit = false;
    render();
    return true;
  }
  if ((state.tab || "match") === "match") return false;
  if (state.tab === "resume" && state.job.tailored_resume && state.tailor && state.tailor.view !== "resume") state.tailor.view = "resume";
  else state.tab = "match";
  scrollMainTop();
  renderJob();
  return true;
}

/* ---- how well it fits: small on the job's page (user, 2026-12-28, saw both and picked this one): the number, a word, a bar,
   one line. The card with the ring, the Main | Tailored switch and all skills is the top of its "Why?" page. */
const ringTone = (pct) => (pct >= 65 ? "" : pct >= 40 ? " mid" : " low");
function jpRing(pct, big, small, label) {
  return h("div", { class: `fd-ring${ringTone(pct)}`, style: `--p:${Math.max(0, Math.min(100, pct))}%`, role: "img", "aria-label": label }, h("span", { class: "fd-ring-num" }, big, h("small", { text: small })));
}
function jpMatch({ big, word, pct, line, link }) {
  const tone = ringTone(pct);
  return [
    h("div", { class: `jp-ma${tone}` }, h("strong", { text: big }), h("b", { text: word }), link),
    h("div", { class: `jp-bar${tone}`, "aria-hidden": "true" }, h("i", { style: `width:${Math.max(0, Math.min(100, pct))}%` })),
    line ? h("p", { class: "jp-sk" }, ...[line].flat()) : null,
  ];
}

/* The skills a post names, by whether the main resume has them. */
function skillNames(jd) {
  const asked = QL_SKILLS.filter(([, re]) => new RegExp(re, "i").test(jd)).map(([n, re]) => [n, new RegExp(re, "i").test(state.masterText)]);
  return { asked, have: asked.filter(([, on]) => on).map(([n]) => n), miss: asked.filter(([, on]) => !on).map(([n]) => n) };
}

/* Before the real score: which of the skills this post names are on the resume. Free, no AI. */
function skillLook(jd, more) {
  if (state.masterText === undefined) {
    if (!state.masterLoading) {
      state.masterLoading = true;
      api("/api/resume").then((r) => (state.masterText = String(r?.text || "")), () => (state.masterText = ""))
        .finally(() => { state.masterLoading = false; if (onJobPage() && (state.tab || "match") === "match" && !state.formDirty) render(); });
    }
    return [h("div", { class: "jp-load", "aria-busy": "true", "aria-label": "Loading" }, h("i", { class: "skel" }), h("i", { class: "skel" }), h("i", { class: "skel" }))];
  }
  const { asked, have, miss } = skillNames(jd);
  if (!asked.length || !state.masterText) return [h("div", { class: "jp-ma" }, h("b", { text: "Does it fit you?" }), more)];
  return jpMatch({ big: `${have.length} of ${asked.length}`, word: "skills match", pct: Math.round((100 * have.length) / asked.length),
    line: miss.length ? ["Missing: ", h("b", { text: miss.slice(0, 6).join(", ") })] : "You have all of them", link: more });
}

/* The new resume's score is out of date (edited, or never scored): asked for only by the user, it costs sparks. */
const rescoreJob = (j) => (b) => act(b, "Checking…", async () => {
  const fresh = await api(`/api/jobs/${j.id}/resume/rescore`, { method: "POST" });
  upsertSavedJobCache(fresh);
  if (!patchJob(j.id, { tailored_match: fresh.tailored_match, tailor_audit: fresh.tailor_audit ?? state.job.tailor_audit })) return;
  renderJob();
  if (typeof fresh.tailored_match?.score === "number") toast(`New match score: ${Math.round(fresh.tailored_match.score)}%`);
});

/* Which score is shown: the new resume's or the main one's (the switch on the "Why?" page), and what goes with it. */
function scoreShown(j) {
  const tm = j.tailored_resume && typeof j.tailored_match?.score === "number" ? j.tailored_match : null;
  const was = typeof j.score === "number" ? Math.round(j.score) : null;
  const onNew = !!tm && (was === null || state.matchView !== "master");
  const m = onNew ? tm : j;
  const have = m.matching || [];
  const miss = m.missing || [];
  const n = onNew ? Math.round(tm.score) : was;
  const old = j.tailored_resume && !readyFor(j.id)?.doing?.size && (!tm || (onNew && tm.stale));
  const line = old ? [tm ? "From before your edits. " : "Your main resume's score. ", jpLink("Check the new score", rescoreJob(j), costTip("score"))]
    : onNew && was !== null && n !== was ? `Was ${was}% before your new resume`
    : have.length + miss.length ? `${have.length} of ${have.length + miss.length} key skills matched` : onNew ? "With your new resume" : "With your main resume";
  return { tm, onNew, n, have, miss, line };
}
/* The match of the main resume. False when another job was opened meanwhile. */
async function scoreJob(j) {
  const scored = await api(`/api/jobs/${j.id}/score`, { method: "POST" });
  upsertSavedJobCache(scored);
  if (!isOpenJob(j.id)) return false;
  // the score route leaves out the main resume: keep it, or every line of the new one shows as changed
  state.job = { ...scored, master_resume: scored.master_resume ?? state.job.master_resume };
  return true;
}
/* A resume made before the job was scored still has a score of its own. */
const hasScore = (j) => typeof j.score === "number" || !!j.tailored_resume && typeof j.tailored_match?.score === "number";
function savedMatch(j) {
  if (!hasScore(j)) {
    return skillLook(`${j.title}\n${j.description || ""}`, readyFor(j.id)?.doing.has("match") ? null : jpLink("Get my match %", (b) => act(b, "Checking…", async () => { if (await scoreJob(j)) renderJob(); }), costTip("score")));
  }
  state.matchView = "tailored"; // the job's page always shows the resume that will be sent
  const { n, line } = scoreShown(j);
  return jpMatch({ big: `${n}%`, word: fitLabel(n), pct: n, line, link: jpLink("Why?", goJob("fit")) });
}
/* The top of "Why?": the ring, main resume or the new one, and every skill behind it. */
function matchCard(j) {
  const { tm, onNew, n, have, miss, line } = scoreShown(j);
  const chip = (x, kind) => h("span", { class: `sk-chip ${kind}`, title: kind === "have" ? "On your resume" : "Not on your resume" }, icon(kind === "have" ? "check" : "plus"), x);
  const seg = tm && typeof j.score === "number" ? h("div", { class: "seg", role: "group", "aria-label": "Match for" }, ...[["master", "Main", !onNew], ["tailored", "Tailored", onNew]].map(([v, label, on]) =>
    h("button", { type: "button", class: on ? "on" : "", "aria-pressed": on ? "true" : "false", onclick: () => { state.matchView = v; renderJob(); } }, label))) : null;
  return h("section", { class: "jp-fit" },
    h("div", { class: "fc-top" }, h("p", { text: "Match score" }), seg),
    h("div", { class: "fc-row" }, jpRing(n, String(n), "%", `${n}% match`), h("div", { class: "min0 grow" }, h("p", { class: "fc-verdict", text: fitLabel(n) }), h("p", { class: "fc-sub" }, ...[line].flat()))),
    have.length + miss.length ? h("div", { class: "sk-chips" }, ...have.map((x) => chip(x, "have")), ...miss.map((x) => chip(x, "miss"))) : null);
}

/* One line above everything, only when something is wrong with the job itself. */
function jobWarning(j) {
  const t = j.trust?.level;
  const text = t === "scam" ? "This looks like a scam. Don't apply." : j.live_state === "closed" ? "This job looks closed." : t === "ghost" ? "This may not be a real opening." : t === "caution" ? "Check this job before you apply." : "";
  return text ? h("button", { type: "button", class: `jp-warn${t === "scam" ? " bad" : ""}`, onclick: goJob("fit") }, icon("triangle-alert"), h("span", { text }), h("em", { text: "Why?" })) : null;
}

/* ---- the job's own page */
/* In the order of the popup's steps (user, 2026-12-29): the match is above them, then these. */
const READY_ROWS = [["Resume", "Written for this job"], ["Find the recruiter", "And an email that was checked"], ["Mail the recruiter", "With your resume. You press Send"], ["Form", "We fill it when it opens"]];
const aboutSparks = (n) => (n ? `About a minute · ${n} Spark${n === 1 ? "" : "s"}` : "About a minute");

function jobMain() {
  const j = state.job;
  const applied = jobApplied(j);
  const scam = j.trust?.level === "scam";
  let run = readyFor(j.id);
  if (!run) { loadReady(j); run = readyFor(j.id); }
  const working = run.on || run.waiting;
  const writing = working || run.doing.has("resume") || state.tailorRun?.jobId === j.id;
  const sc = state.apply?.scan;
  const hasForm = !!sc?.found;
  const filled = state.applySession?.jobId === j.id && !state.applySession.submitted;
  const line = (title, busy, failed, done, made, later) => {
    const at = busy ? "doing" : failed ? "bad" : done ? "ok" : "no";
    return { at, title, sub: at === "ok" ? made() : busy || failed || later, cls: at === "bad" ? "bad" : "" };
  };
  const changed = () => (j.master_resume ? tailorChangeItems(j.master_resume, j.tailored_resume).length : 0);
  const resume = line("Resume", writing ? "Writing…" : "", run.failed.resume, j.tailored_resume, () => (changed() ? `Written for this job, ${changed()} line${changed() === 1 ? "" : "s"} changed` : "Written for this job"), READY_ROWS[0][1]);
  // the mail is the letter (user, 2026-12-29): one of its own only when a form asks for it, or when there already is one
  const cover = j.cover_letter || sc?.coverUpload ? line("Cover letter", "", "", j.cover_letter, () => "Ready to read", "This form has a place for one") : null;
  const who = run.person;
  const inPost = postMail(j);
  const typed = who && !who.email && run.own?.[who.url || who.name]; // an address the user gave
  const to = who?.email || typed ? who.name : inPost;
  const recruiter = line(READY_ROWS[1][0], run.doing.has("people") ? "Finding them…" : "", run.failed.people, to, () => (who?.email ? `${who.name}, email found` : typed ? `${who.name}, with the email you gave` : `The job gives ${inPost}`),
    who ? `${who.name}${run.noEmail || !state.people?.email_finder ? ", no email found" : ", email not checked yet"}` : run.noPerson ? "Nobody found by name" : READY_ROWS[1][1]);
  if (who && recruiter.at === "no") recruiter.at = "part";
  const list = connectPeople(j).length > 0;
  if (recruiter.at === "part" && list && !meant(connectList(j)).some((p) => !p.status)) recruiter.at = "ok"; // found, and everybody was asked
  const going = list && connectBusy(j);
  if (going) Object.assign(recruiter, { at: "doing", sub: going, cls: "", end: icon("chevron-right") });
  const message = line(READY_ROWS[2][0], "", "", j.hr_email || run.sentMail, () => (run.sentMail ? `Sent to ${run.sentMail.to}` : to ? `Written, to ${to}` : "Written. Choose who gets it"), to ? "Not written yet" : run.noEmail || run.noPerson || (who && !state.people?.email_finder) ? "Needs an email first" : READY_ROWS[2][1]);
  // A tick would say it is done: only when it went, or was opened in another mail app, which we can't see.
  if (message.at === "ok" && !run.sentMail && !(to && Object.keys(run.mailed || {}).length)) Object.assign(message, { at: "part", sub: to ? "Written, not sent yet" : message.sub });
  if (["no", "part"].includes(message.at) && run.skipMail) Object.assign(message, { at: "off", sub: to ? "Skipped for now" : who ? `Skipped, no email for ${who.name.split(" ")[0]}` : "Skipped" });
  const late = j.status === "applied" && state.followup;
  if (late) Object.assign(message, { at: "no", sub: "No reply yet: follow up", cls: "todo" });
  const form = applied ? { at: "ok", sub: j.applied_at ? `Sent ${agoWords(j.applied_at)}` : "Sent" }
    : filled ? { at: "part", sub: "Filled, not sent yet", cls: "todo" }
    : hasForm || !j.tailored_resume ? { at: "no", sub: hasForm ? "Open on this page" : READY_ROWS[3][1] }
    : { at: "off", sub: noFormWords() };
  const left = applyLeft(j, run);
  const how = left && !hasForm && applyHow(j);
  if (how) Object.assign(form, { at: "no", title: "Apply", sub: how.line, cls: "todo", open: how.fn });
  if (j.applied_at && state.followup === undefined && !state.followLoading) loadFollowup(j);

  if (!run.loading && !j.tailored_resume && !applied && !writing && !scam && !run.doing.has("match")) askReady(() => beginReady());
  return [[
    listLine(j), jobWarning(j), ...jpHead(j), ...savedMatch(j),
    left, jpRows(jpRow({ ...resume, open: goJob("resume") }), jpRow({ ...recruiter, open: goJob(list ? "connect" : "outreach") }), connectLink(j), jpRow({ ...message, open: openMail(j, run) }), jpRow({ title: "Form", ...form, dim: form.at === "off", open: form.at === "off" ? null : form.open || goJob("apply") }), cover && jpRow({ ...cover, open: goJob("cover") }),
      jobTalking(j) ? jpRow({ at: j.interview_prep ? "ok" : "no", title: "Interview", sub: j.interview_prep ? "Your prep is ready" : "Likely questions and your answers", open: goJob("interview") }) : null),
  ], mainDock(j, { run, writing, applied, scam, hasForm, filled, late })];
}

/* The mail's line: without an address its page has nothing to do on it, so the same question comes right here. */
const openMail = (j, run) => async () => {
  if (mailTo(j) || !(await askMail(run, true))) goJob("outreach")();
};

/* The one button: always the next thing to do. */
function mainDock(j, { run, writing, applied, scam, hasForm, filled, late }) {
  if (scam && !applied) return jpDock(jpBtn("Not for me", (b) => act(b, "Skipping…", () => setJobStatus(j, "skipped")), { cls: "sec" }));
  if (run.loading) return jpDock(jpBtn("Loading…", null, { off: true }));
  if (run.doing.has("match")) return jpDock(jpBtn("Checking your match…", null, { off: true }), "Then your resume");
  if (writing) return jpDock(jpBtn("Writing your resume…", null, { off: true }), "You can keep reading the job");
  if (j.status === "rejected" || j.status === "skipped") return null;
  if (applied) {
    if (jobTalking(j)) return jpDock(jpBtn("Prepare for the interview", goJob("interview")));
    if (late) return jpDock(jpBtn("Follow up", goJob("outreach")), "We wrote it. You press Send");
    const next = (!run.person || stepsDone(j, run).mail) && nextFor(j); // written to, or nobody to write to: on to the next (finish.js)
    if (next) return jpDock(jpBtn("Go to next job", (b) => act(b, "", () => goNext(next))), nextWords(next));
    return jpDock(jpBtn(run.person ? `Write to ${run.person.name.split(" ")[0]}` : "Write to the recruiter", goJob("outreach")), "You press Send");
  }
  if (!readyCan()) return jpDock(jpBtn("Add your resume", () => setView("resume")));
  if (filled) return jpDock(jpBtn("Check the form", goJob("apply")), "Then press Submit on the page");
  if (!j.tailored_resume) return jpDock(jpBtn("Get this job ready", () => beginReady()), aboutSparks(readySparks()));
  if (hasForm) return fillDock();
  if (run.doing.has("people")) return null; // its line shows it
  // the same order as the lines: the recruiter (unless the popup got a "Not now"), the mail, then the form
  const inPost = postMail(j);
  const next = whoLeft(j, run) && !run.askedWho ? jpDock(jpBtn("Find the recruiter", () => findWho()), whoSparks() ? `Up to ${whoSparks()} sparks, less if no email is found` : "")
    : mailTo(j) && !run.sentMail && !run.skipMail && !Object.keys(run.mailed || {}).length ? jpDock(jpBtn(mailTo(j).person ? `Mail ${mailTo(j).person.name.split(" ")[0]}` : "Mail the recruiter", (b) => act(b, "Opening Gmail…", () => mailNow(j)), { title: j.hr_email ? "" : costTip("email") }), "Opens in Gmail. You press Send") : null;
  if (!next) return openFormDock(j);
  return !state.jobFrom && looksLikeJob(state.page) ? watchForForm(next, j) : next; // Apply pressed meanwhile: the form is seen here too
}

const fillDock = () => jpDock(jpBtn("Fill the form", () => { goJob("apply")(); if (state.apply?.scan?.found) act(null, "", fillThisForm); }), "You check it and press Submit");

const onNaukri = () => /^https?:\/\/([^/]+\.)?naukri\.com\//i.test(state.page?.tabUrl || "");
const onItsPage = () => !state.jobFrom && looksLikeJob(state.page);
/* No form = a grey line that can't be pressed (user, 2026-12-29). Why there is nothing to fill now, so the line doesn't look forgotten (user, 2026-12-29). */
const noFormWords = () => (!onItsPage() ? "Opens on the job's own page" : applyClosed() ? "This job takes no applications now" : onNaukri() ? "Naukri has no form, it sends your profile" : "No form on this page yet");

/* LinkedIn has two buttons: "Easy Apply" opens its form here, "Apply" goes to the company's site. The page is read once;
   until then, and when the button isn't found, it is simply "Apply". The same look sees "No longer accepting applications". */
const applyClosed = () => { applyWord(); return !!state.applyWord?.closed; };
function applyWord() {
  const at = state.page?.tabUrl || "";
  if (state.applyWord?.at !== at) {
    const mine = (state.applyWord = { at, word: "Apply", closed: false });
    activeTabId().then((tabId) => chrome.scripting.executeScript({ target: { tabId }, func: linkedInApply })).then((r) => {
      const got = r?.[0]?.result;
      if (state.applyWord !== mine || !got) return;
      if (onLinkedIn() && got.word) mine.word = got.word;
      mine.closed = !got.word && got.closed;
      if ((mine.word !== "Apply" || mine.closed) && state.job && state.view === "tab" && ["match", "apply"].includes(state.tab || "match") && !state.busy) renderJob();
    }).catch(() => {});
  }
  return state.applyWord.word;
}
/* Runs in the page. The search's own "Easy Apply" filter is not the job's button. */
function linkedInApply(show = false) {
  const say = (el) => `${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`.replace(/\s+/g, " ").trim();
  const all = [...document.querySelectorAll("button, a[href]")].filter((el) => el.getClientRects().length && /\bapply\b/i.test(say(el)) && say(el).length < 160
    && !el.hasAttribute("aria-checked") && !el.hasAttribute("aria-pressed") && !el.closest("[role='toolbar'], [role='radiogroup'], [class*='filter'], [class*='job-card'], [class*='scaffold-layout__list']"));
  const hit = all.find((el) => el.matches("[class*='jobs-apply-button']")) || all.find((el) => /^(easy )?apply\b/i.test((el.textContent || "").trim()));
  // The page's own words that it is over; not those of another job in a list beside it. With an Apply button they don't count.
  const over = /no longer (accepting applications|available)|applications? (are|is) (now )?closed|(job|position|posting|role|vacancy) (has (now )?(expired|closed|been (filled|closed))|is (now )?(closed|filled|expired))/i;
  const closed = !hit && [...document.querySelectorAll("p, span, div, h1, h2, h3, strong, li")].some((el) => el.childElementCount < 2 && el.textContent.length < 160 && over.test(el.textContent) && el.getClientRects().length
    && !el.closest("aside, nav, footer, [class*='job-card'], [class*='scaffold-layout__list'], [class*='similar']"));
  let covered = false;
  if (hit && show) { // "Show me Apply": brought into view with a red line, until it is pressed
    hit.scrollIntoView({ block: "center" });
    Object.assign(hit.style, { outline: "3px solid #ff3b30", outlineOffset: "2px" });
    hit.addEventListener("click", () => { hit.style.outline = hit.style.outlineOffset = ""; }, { once: true });
    const r = hit.getBoundingClientRect(), top = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
    covered = !!top && top.parentElement === document.documentElement && top !== document.body; // our box hangs on <html>
  }
  return { ...(show ? { covered } : {}), word: hit ? (/easy apply/i.test(say(hit)) ? "Easy Apply" : "Apply") : "", closed };
}

/* No form open yet: how to get to it. */
function openFormDock(j) {
  if (onItsPage() && applyClosed()) return jpDock(jpBtn("Applications are closed", null, { off: true }), "A message to the recruiter can still help");
  if (onNaukri()) return jpDock(jpBtn("Put this resume on Naukri", () => openUploadSheet()), "Naukri sends the resume on your profile. Then press Apply there");
  if (onItsPage()) {
    const dock = jpDock(jpBtn("Show me Apply", showApply), onLinkedIn() && applyWord() === "Apply" ? "It opens the company's site, and we fill the form there" : readyFormWords());
    return watchForForm(dock, j);
  }
  return safeUrl(j.url) ? jpDock(jpA("Open the job to apply", j.url), "Press Apply there, and we fill the form") : null;
}

function loadFollowup(j) {
  state.followLoading = true;
  api("/api/followups").then((due) => { if (isOpenJob(j.id)) state.followup = due.find((d) => d.job.id === j.id) || null; }, () => { if (isOpenJob(j.id)) state.followup = null; })
    .finally(() => { state.followLoading = false; if (isOpenJob(j.id) && state.followup && ["match", "outreach"].includes(state.tab)) renderJob(); });
}

const whyPage = () => [[hasScore(state.job) ? matchCard(state.job) : null, matchTab()], null];
const textPage = () => [[h("p", { class: "jp-text", text: state.job.description || "We don't have the text of this post." })], safeUrl(state.job.url) ? jpDock(jpA("Open the job post", state.job.url)) : null];

/* ---- a job on this page that isn't saved yet: the same page, made from what we read. The boxes behind it hold what goes
   to the server; they show only when something is missing, or to correct it. */
function renderForm() {
  const p = state.page || {};
  const jd = `${p.title || ""}\n${p.description || ""}`;
  const good = (p.description || "").trim().length >= MIN_DESC && !!(p.title || "").trim() && !!(p.company || "").trim();
  const edit = !good || !!state.jobEdit;
  const box = (id, label, key, attrs = {}) => {
    const el = h("input", { id, type: "text", value: p[key] || "", ...attrs });
    el.addEventListener("input", () => { state.formDirty = true; el.classList.remove("invalid"); p[key] = el.value.trim(); });
    return h("label", { class: "field" }, h("span", { text: label }), el);
  };
  const desc = h("textarea", { id: "f-description", rows: "9", maxlength: "20000", placeholder: "Copy the whole job post here" });
  desc.value = p.description || "";
  desc.addEventListener("input", () => { state.formDirty = true; desc.classList.remove("invalid"); p.description = desc.value; });
  const fields = h("div", { class: `jp-fields${edit ? "" : " hidden"}` },
    box("f-title", "Role", "title", { maxlength: "200", placeholder: "Frontend Engineer" }), box("f-company", "Company", "company", { maxlength: "120" }),
    box("f-location", "City", "location", { maxlength: "120", placeholder: "City or Remote" }), h("label", { class: "field" }, h("span", { text: "Job description" }), desc),
    h("div", { class: "hidden" }, box("f-url", "Job link", "url", { maxlength: "2000", type: "url" })));
  const words = (p.description || "").trim().split(/\s+/).filter(Boolean).length;
  const score = jpLink("Get my match %", (b) => saveJob(b, h("div")), costTip("score"));
  const main = jpBtn("Get this job ready", (b) => saveAndReady(b));
  const body = edit
    ? [...jpH(good ? "Edit the job" : "Check the job details", good ? "" : "We couldn't read all of it on this page."), fields, good ? null : h("div", { class: "jp-links" }, jpLink("Read the page again", () => reloadFromPage()))]
    : [words < 100 ? h("button", { type: "button", class: "jp-warn", onclick: () => { state.jobEdit = true; render(); } }, icon("triangle-alert"), h("span", { text: "Only a part of this post was read." }), h("em", { text: "Add it" })) : null,
      ...jpHead(p), ...skillLook(jd, score), jpRows(...READY_ROWS.map(([title, sub]) => jpRow({ title, sub }))), fields];
  mountJob(body, !readyCan() ? jpDock(jpBtn("Add your resume", () => setView("resume"))) : jpDock(main, aboutSparks(readySparks())));
  if (good && !p.carriedFrom && !edit) askReady(() => saveAndReady(main));
}
/* What else can be done with it, in the header's menu. */
function newJobMenu(busy) {
  const go = (fn) => () => fn(busy(), h("div"));
  return menuButton("More actions", [
    { icon: "file-text", label: "Only make my resume", title: costTip("resume"), onclick: go((b, e) => tailorManualJob(b, e)) },
    { icon: "pencil", label: "Edit the job details", onclick: () => { state.jobEdit = true; render(); } },
    { icon: "refresh-cw", label: "Read this page again", onclick: () => reloadFromPage() },
    "-",
    { icon: "thumbs-down", label: "Not for me", onclick: go((b, e) => skipUnsavedJob(b, e)) },
  ]);
}

/* ---- Resume: the page itself, what changed, one question at a time. */
function resumePage() {
  const j = state.job;
  const ts = state.tailor || (state.tailor = freshTailor());
  if (state.tailorRun && state.tailorRun.jobId === j.id) return [[state.tailorRun.node], null];
  if (!j.tailored_resume) return newResumePage(j, ts);
  return (RESUME_VIEWS[ts.view] || resumeSeen)(j, ts);
}
const pdfActions = () => ({
  preview: (btn) => openPdfPreview(state.job.tailored_resume, btn).then(() => closeExtSheet()),
  download: (btn) => downloadPdf(btn, pdfTemplate()).then(() => closeExtSheet()),
});
const pdfSide = () => jpBtn("PDF", () => openPdfStyleSheet("download", pdfActions()), { cls: "sec", ic: "download", title: "Choose the look and download" });
const resumeView = (v) => () => { state.tailor.view = v; scrollMainTop(); renderJob(); };

/* The skills behind this resume's match: on it, and asked for but not shown (without the ones the user said no to). */
function resumeWords(j) {
  const done = getFixDoneSet(j.id);
  const m = j.tailored_match || j;
  const have = tUniq([...(m.matching || []), ...(j.tailored_resume?.notes?.keywords_used || [])]);
  return [have, tUniq(m.missing || []).filter((x) => !have.includes(x) && !done.has(x.toLowerCase()) && !done.has(`skill:${x}`))];
}
/* One line: the main resume's score -> this one's, and a fresh score (asked first when nothing changed since). */
function resumeScore(j) {
  const was = typeof j.score === "number" ? Math.round(j.score) : null;
  const now = typeof j.tailored_match?.score === "number" ? Math.round(j.tailored_match.score) : null;
  const old = now === null || !!j.tailored_match?.stale;
  if (now === null && readyFor(j.id)?.doing?.size) return null;
  const up = was !== null && now !== null ? now - was : 0;
  const again = jpLink(old ? "Check the new score" : "Score again", async (b) => {
    const n = rateOf("score");
    if (!old && !(await confirmModal({ title: "Score it again?", confirmText: "Score again", cancelText: "Not now", text: `You haven't changed this resume since its last score, so it will be about the same.${n ? ` Uses ${n} spark${n === 1 ? "" : "s"}.` : ""}` }))) return;
    await rescoreJob(j)(b);
  }, costTip("score"));
  return h("div", { class: "jp-score" },
    up ? [h("span", { class: "rs-was", title: "Your main resume", text: `${was}%` }), icon("arrow-right")] : null,
    now !== null ? h("strong", { class: "rs-now", title: "This resume", text: `${now}%` }) : h("span", { text: "No score yet" }),
    up ? h("span", { class: `rs-lift${up < 0 ? " down" : ""}`, text: `${up > 0 ? "+" : "−"}${Math.abs(up)} point${Math.abs(up) === 1 ? "" : "s"}` }) : now !== null ? h("span", { text: "match" }) : null,
    again);
}

function resumeSeen(j, ts) {
  const r = j.tailored_resume;
  const on = ts.diff !== false;
  // a resume longer than a page: its other pages are one press away
  let page = 1;
  const pages = h("button", { type: "button", class: "cl-link hidden", title: "Next page", text: "" });
  const pageWords = (n) => { pages.textContent = `Page ${page} of ${n}`; pages.classList.toggle("hidden", n < 2); };
  const sheet = pdfPreview(r, pdfTemplate(), r.notes?.keywords_used || [], { fitWidth: true, onPages: (n) => { if (page > n) { page = 1; sheet.ppGo(1); } pageWords(n); } });
  pages.addEventListener("click", () => { const n = sheet.ppPages || 1; page = page >= n ? 1 : page + 1; sheet.ppGo(page); pageWords(n); });
  const paper = h("div", { class: `jp-paper paper-pad-frame${on ? "" : " nohl"}`, role: "button", tabindex: "0", title: "Read and edit it", "aria-label": "Read and edit the resume", onclick: resumeView("sheet"),
    onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); resumeView("sheet")(); } } }, sheet);
  const { node, ready, send } = resumeQuestion(j, ts);
  const show = jpSwitch("Show changes", on, () => { ts.diff = !on; renderJob(); });
  const changed = tailorChangeItems(j.master_resume || null, r).length;
  const [have, miss] = resumeWords(j);
  return [[resumeScore(j), h("div", { class: "rr" }, paper), h("div", { class: "jp-swrow" }, show, h("span", { text: "Show changes" }), pages, jpLink("Edit", resumeView("sheet"))), node,
    jpRows(jpRow({ at: "none", title: "What changed", sub: changed ? `${changed} line${changed === 1 ? "" : "s"}, each with the reason` : "Reads the same as your main resume", open: resumeView("changes"), end: icon("chevron-right") }),
      jpRow({ at: "none", title: "Skills this job asks for", sub: miss.length ? `${have.length} on your resume, ${miss.length} not` : `${have.length} on your resume`, open: resumeView("words"), end: icon("chevron-right") }),
      jpRow({ at: "none", title: "Make it stronger", sub: isStrongerDone(j.id) ? "Your numbers are in" : "A few questions about your real numbers", open: resumeView("stronger"), end: icon("chevron-right") }),
      jpRow({ at: "none", title: "Projects", sub: (r.projects || []).length ? `${r.projects.length} on this resume` : "Add one, also from GitHub", open: resumeView("projects"), end: icon("chevron-right") }))],
    ready ? jpDock(jpBtn("Update my resume", send), `${ready} answer${ready === 1 ? "" : "s"} · ${(j.tailor_audit?.refinements_left ?? 3) > 0 ? "free" : "uses Sparks"}`, pdfSide())
      : jpDock(jpBtn("Looks good", goJob("match")), "", pdfSide())];
}

/* What would make this resume better, one question at a time: small fixes we can do, skills the job asks for, lines with no
   proof. Only what the user says goes in. All answers go in one update. */
function resumeQuestion(j, ts) {
  const fx = ts.fix;
  const err = h("div");
  const done = getFixDoneSet(j.id);
  const issues = j.tailor_audit?.issues || [];
  const autos = fx.off.length ? [] : issues.filter((x) => x.fix === "ai" && !done.has(`auto:${x.title}`) && (!x.id || !done.has(`auto-id:${x.id}`)));
  const steps = isFixesApplied(j.id) ? [] : buildFixSteps(j.tailored_resume, issues, done, j.tailored_match?.missing || j.missing || []);
  const picks = (s) => (Array.isArray(fx.ans[s.key]) ? fx.ans[s.key] : []);
  const own = (s) => (fx.own[s.key] || "").trim();
  const says = (s) => (fx.ans[s.key] === "no" ? s.noFact || "" : fx.ans[s.key] === "skip" ? "" : picks(s).length || own(s) ? s.fact(picks(s), own(s)) : "");
  const seen = fx.seen || (fx.seen = {});
  const answered = steps.filter((s) => seen[s.key] && says(s));
  const wanted = fx.want && steps.find((x) => x.key === `skill:${fx.want}` && !seen[x.key]);
  const s = wanted || steps.find((x) => !seen[x.key]);
  const next = () => { seen[s.key] = true; renderJob(); };
  const send = (btn) => refineJobResume(j.id, ["The candidate's own answers (true facts; use them exactly, under the right job):", ...answered.map((x) => `- ${says(x)}`)].join("\n"), btn, err, () => {
    markFixDone(j.id, steps.filter((x) => seen[x.key]).flatMap((x) => [x.key, x.key.toLowerCase(), ...(/^(skill|work):/.test(x.key) ? [x.key.split(":").slice(1).join(":").toLowerCase()] : [])]));
    fx.ans = {}; fx.own = {}; fx.seen = {};
  }, "fix");
  let node = null;
  if (autos.length && !answered.length && !wanted) {
    node = jpAsk(autos.length === 1 ? "One small thing we can fix" : `${autos.length} small things we can fix`, autos.map((x) => x.title).join(". "), jpChips(
      jpChip(autos.length === 1 ? "Fix it" : "Fix them", (b) => refineJobResume(j.id, ["Fix these resume problems using ONLY facts already in the resume or master resume. Never invent a tool, number or duty, and never move a line to a different job:",
        ...autos.map((it) => `- ${it.title}. ${it.detail || ""}${it.items?.length ? ` (${it.items.slice(0, 5).join("; ")})` : ""}`)].join("\n"), b, err, () => markFixDone(j.id, autos.flatMap((it) => [`auto:${it.title}`, ...(it.id ? [`auto-id:${it.id}`] : [])])))),
      jpChip("Leave it", () => { fx.off = ["all"]; renderJob(); })));
  } else if (s) {
    const has = picks(s).length > 0 || !s.chips.length;
    const words = h("input", { type: "text", class: "jp-in", maxlength: "300", value: fx.own[s.key] || "", placeholder: s.chips.length ? "Add a few words, if you like" : "Type it here" });
    words.addEventListener("input", () => { fx.own[s.key] = words.value; });
    words.addEventListener("keydown", (e) => { if (e.key === "Enter") next(); });
    node = jpAsk(s.q, s.why, s.chips.length ? jpChips(...s.chips.map((c) => jpChip(c, () => {
      const now = picks(s);
      const then = s.multi ? (now.includes(c) ? now.filter((v) => v !== c) : [...now, c]) : [c];
      if (then.length) fx.ans[s.key] = then; else delete fx.ans[s.key];
      renderJob();
    }, picks(s).includes(c))), jpChip(s.no || "Skip", () => { fx.ans[s.key] = s.no ? "no" : "skip"; next(); })) : null,
    has ? words : null, has ? h("div", { class: "jp-links" }, s.chips.length ? null : jpLink(s.no || "Skip", () => { fx.ans[s.key] = "skip"; next(); }), jpLink("Next", next)) : null);
  } else if (!answered.length && !isStrongerDone(j.id)) {
    node = jpAsk("Do you have real numbers to add?", "How many users, pages, percent faster. Recruiters believe numbers.", jpChips(jpChip("Yes, ask me", resumeView("stronger"))));
  }
  return { node: h("div", null, node, err), ready: answered.length, send };
}

/* Why a line of the resume is different. */
function changeWhy(it, words) {
  const has = (t, k) => String(t || "").toLowerCase().includes(String(k).toLowerCase());
  if (it.type === "add") return "From your own experience, and it fits this job.";
  if (it.type === "rm") return "Matters less here, so it made room.";
  const added = words.filter((k) => has(it.after, k) && !has(it.before, k));
  return added.length ? `Now says ${added.slice(0, 4).join(", ")}.` : "Same facts, in this job's words.";
}

const RESUME_VIEWS = {
  sheet: (j) => [[
    h("p", { class: "jp-note" }, "Click any text to change it. ", h("span", { id: "tailor-save-state", text: "✓ Saved" })), renderTailorSheet(j.tailored_resume, j.id),
    jpRows(jpRow({ at: "none", title: "Put it on the job site", sub: "For sites that keep your resume", open: () => openUploadSheet() }),
      jpRow({ at: "none", title: "Open in the resume builder", sub: "On the ApplyAlter website", open: () => chrome.tabs.create({ url: `${state.baseUrl}/jobs/${j.id}?tab=resume` }) })),
  ], jpDock(jpBtn("Done", resumeView("resume")), "", pdfSide())],
  changes: (j) => {
    const r = j.tailored_resume;
    const words = r.notes?.keywords_used || [];
    const items = tailorChangeItems(j.master_resume || null, r);
    const kind = state.tailor.repFilter || "all";
    const of = (k) => items.filter((x) => k === "all" || x.type === k);
    const groups = new Map();
    for (const it of of(kind)) groups.set(it.group, [...(groups.get(it.group) || []), it]);
    return [[items.length ? jpChips(...[["all", "All"], ["up", "Updated"], ["add", "Added"], ["rm", "Removed"]].filter(([k]) => of(k).length).map(([k, label]) => jpChip(`${label} ${of(k).length}`, () => { state.tailor.repFilter = k; renderJob(); }, kind === k)))
      : h("p", { class: "jp-note", text: "Nothing changed. It reads the same as your main resume." }),
      ...[...groups].map(([name, list]) => h("div", null, plainHead(name), ...list.map((it) => h("div", { class: "rp-ch" }, it.before && it.type !== "add" ? h("p", { class: "rp-old", text: it.before }) : null, it.after ? h("p", { class: "rp-new" }, ...hlKeywords(it.after, words)) : null, h("p", { class: "rp-why", text: it.note || changeWhy(it, words) })))))], null];
  },
  words: (j) => {
    const [have, miss] = resumeWords(j);
    const ask = (x) => () => { const fx = state.tailor.fix; fx.want = x; if (fx.seen) delete fx.seen[`skill:${x}`]; resumeView("resume")(); setTimeout(() => document.querySelector(".jp-q")?.scrollIntoView({ block: "center" }), 0); };
    return [[plainHead(`On your resume (${have.length})`), have.length ? h("div", { class: "sk-chips" }, ...have.map((x) => h("span", { class: "sk-chip have" }, icon("check"), x))) : h("p", { class: "jp-note", text: "None found yet." }),
      plainHead(`Asked for, not on it (${miss.length})`), miss.length ? h("div", { class: "sk-chips" }, ...miss.map((x) => h("button", { type: "button", class: "sk-chip pick", title: "Say where you used it", onclick: ask(x) }, icon("plus"), x))) : h("p", { class: "jp-note", text: "Nothing is missing." }),
      miss.length ? h("p", { class: "jp-note", text: "Press one you have really used, and tell us where." }) : null], jpDock(jpBtn("Done", resumeView("resume")))];
  },
  stronger: (j, ts) => {
    const st = ts.strong || (ts.strong = { qs: null, collapsed: false, i: 0, open: "m", ans: {}, end: false, extra: "" });
    prefetchStronger(j, st);
    return [renderStrongerTab(j), null];
  },
  projects: (j) => [[renderProjectsAssistCard(j, j.tailored_resume)], null],
};

/* No resume for this job yet: what the user can say first, or one they made for a similar job. */
function newResumePage(j, ts) {
  const making = readyFor(j.id)?.doing.has("resume") || readyFor(j.id)?.waiting;
  if (making) return [[...jpH("Writing your resume…", "About 30 seconds. It opens here by itself."), h("div", { class: "jp-wait" }, h("span", { class: "spinner" }))], null];
  if (ts.similarJobId !== j.id) {
    ts.similarJobId = j.id;
    ts.similar = undefined;
    api(`/api/jobs/${j.id}/resume/similar`).then((res) => { ts.similar = Array.isArray(res?.items) ? res.items : []; if (isOpenJob(j.id) && !state.job.tailored_resume && ts.similar.length && state.view === "tab" && state.tab === "resume") renderJob(); }).catch(() => { ts.similar = []; });
  }
  const note = h("textarea", { class: "jp-in", rows: "2", maxlength: "300", placeholder: "For example: I led the move to Next.js 14", "aria-label": "Something true we should use" });
  note.value = ts.preNote || "";
  note.addEventListener("input", () => { ts.preNote = note.value; });
  const reuse = (s, adapt) => (b) => act(b, adapt ? "Adapting…" : "Copying…", async () => {
    const res = await api(`/api/jobs/${j.id}/resume/reuse`, { method: "POST", body: { from_job_id: s.job_id, adapt } });
    patchJob(j.id, { tailored_resume: res.tailored_resume, has_tailored_resume: true });
    for (const k of ["fix-done", "not-mine", "fixes-applied", "stronger-done"]) try { localStorage.removeItem(`applyalter:${k}:${j.id}`); } catch { /* storage blocked */ }
    if (isOpenJob(j.id)) state.tailor = freshTailor();
    await refreshOpenJob(j.id).catch(() => {});
    if (!isOpenJob(j.id)) return toast(`Resume ready for ${j.title}. It's saved in your Tracker.`);
    renderJob();
  });
  const sims = (ts.similar || []).slice(0, 2);
  return [[
    ...jpH("A resume for this job", "Summary, skills and lines rewritten around it. Only what is true."),
    jpAsk("Anything true we should use?", "", note),
    sims.length ? plainHead("Or use one you made") : null,
    ...sims.map((s) => h("div", { class: "jp-q" }, h("b", { text: [s.title, s.company].filter(Boolean).join(" · ") }), jpChips(jpChip("Use it as it is", reuse(s, false)), jpChip("Adapt it", reuse(s, true))))),
  ], jpDock(jpBtn("Write my resume", async () => {
      if (!(await askSkills(j, ts.preNote || "")) || !isOpenJob(j.id)) return;
      ts.preNote = state.readyNote?.text || "";
      startResumeTailor(j);
    }), ["About 30 seconds", costTip("resume")].filter(Boolean).join(" · "))];
}

/* ---- Cover letter */
function coverPage() {
  const j = state.job;
  const write = (b) => act(b, "Writing…", async () => {
    const res = await api(`/api/jobs/${j.id}/cover-letter`, { method: "POST" });
    if (patchJob(j.id, { cover_letter: res.cover_letter })) renderJob();
    else toast(`Cover letter ready for ${j.title}. It's saved in your Tracker.`);
  });
  if (!j.cover_letter) {
    return [jpH("A cover letter for this job", "Short, from your own resume. It goes in when a form asks for one."), jpDock(jpBtn("Write the cover letter", write), costTip("cover_letter"))];
  }
  return [[h("div", { class: "jp-letter", text: j.cover_letter }), h("div", { class: "jp-links" }, jpLink("Write again", write, costTip("cover_letter")), h("a", { class: "cl-link", href: safeUrl(`${state.baseUrl}/jobs/${j.id}?tab=cover`), target: "_blank", rel: "noopener noreferrer", text: "Edit" }))],
    jpDock(jpBtn("Looks good", goJob("match")), "", jpBtn("Copy", () => copy(j.cover_letter, "Cover letter copied"), { cls: "sec", ic: "copy" }))];
}

/* ---- Form: before it is filled what goes in, after it only what still needs the user. */
function formPage() {
  const j = state.job;
  const a = state.apply;
  const s = state.applySession?.jobId === j.id ? state.applySession : null;
  loadFormFacts(j, a);
  if (state.askSubmit?.jobId === j.id) {
    const ask = state.askSubmit;
    return [[...jpH("Did it go through?", "The page changed after you pressed Submit."), jobLine(j)],
      jpDock(jpBtn("Yes, I applied", (b) => act(b, "Saving…", () => markSubmitted(ask.jobId, ask.appId))), "", jpBtn("Not yet", () => { state.askSubmit = null; renderJob(); }, { cls: "sec" }))];
  }
  if (jobApplied(j) && !(s && !s.submitted)) return sentPage(j, a);
  return s ? filledPage(j, a, s) : emptyPage(j, a);
}

/* Which job this form is for, when it is on another site than the job. */
const jobLine = (j) => (state.applyContext?.jobId === j.id
  ? h("p", { class: "jp-note" }, "For ", h("b", { text: [j.title, j.company].filter(Boolean).join(" at ") }), ". ", jpLink("Not this job", () => { state.dismissedContexts.add(state.applyContext.url); state.applyContext = null; state.job = null; render(); })) : null);

function loadFormFacts(j, a) {
  const again = () => { if (state.apply === a && isOpenJob(j.id) && state.tab === "apply" && !document.querySelector(".jp-form")) renderJob(); };
  if (a.profile === undefined && !a.profileLoading) {
    a.profileLoading = true;
    api("/api/apply/profile").then((d) => (a.profile = d), () => (a.profile = null)).finally(() => { a.profileLoading = false; again(); });
  }
  if (a.history === undefined) {
    a.history = null;
    api(`/api/jobs/${j.id}/applications`).then((rows) => (a.history = rows), () => (a.history = [])).finally(again);
  }
}

/* The resumes sent for this job. */
function sentBefore(j, a) {
  if (!a.history?.length) return [];
  const file = (x, what) => `${state.baseUrl}/api/jobs/${j.id}/applications/${x.id}/${what}`;
  const pdf = (x, what, text) => h("a", { class: "cl-link", href: file(x, what), target: "_blank", rel: "noopener noreferrer", text });
  return [plainHead("Forms filled for this job"), ...a.history.slice(0, 5).map((x) => h("div", { class: "jp-row" },
    h("span", { class: "cl-tx" }, h("b", { text: `${x.resume_kind === "tailored" ? "Resume for this job" : "Main resume"}, ${x.ats && x.ats !== "Unknown" ? x.ats : x.site || "this site"}` }), h("span", { text: x.submitted_at ? `Sent ${fmtWhen(x.submitted_at)}` : `Filled ${fmtWhen(x.filled_at)}, not sent` })),
    pdf(x, "file", "PDF"), x.has_cover_letter ? pdf(x, "cover-letter", "Letter") : null))];
}

function sentPage(j, a) {
  watchScan(a);
  return [[...jpH("You applied", [j.applied_at ? `Sent ${agoWords(j.applied_at)}` : "", j.company].filter(Boolean).join(" · ")),
    a.scan?.found ? jpAsk("A form is open on this page", "", jpChips(jpChip("Fill it", (b) => act(b, "Filling…", fillThisForm)))) : null, ...sentBefore(j, a)], null];
}

/* Look for the form while this page is open. */
function watchScan(a) {
  const look = async () => {
    if (state.apply !== a || state.tab !== "apply" || state.view !== "tab") return void (a.looking = false);
    if (document.visibilityState === "visible" && !state.busy) {
      const sc = await scanForm();
      if (state.apply !== a || state.tab !== "apply" || state.view !== "tab") return void (a.looking = false);
      const news = JSON.stringify(sc) !== JSON.stringify(a.scan || null);
      a.scan = sc;
      if (news) renderJob();
      if (sc.found) { a.looking = false; return void readyFill(); }
    }
    setTimeout(look, 2500);
  };
  if (a.looking || a.scan?.found) return;
  a.looking = true;
  setTimeout(look, a.scan === undefined ? 0 : 2500);
}

function emptyPage(j, a) {
  watchScan(a);
  setTimeout(readyFill, 0); // the form was found while the user was on another page of the job
  const sc = a.scan;
  if (state.readyFilling || state.formFilling) return [[...jpH("Filling the form…", `With the resume${j.cover_letter ? " and letter" : ""} made for this job.`), h("div", { class: "jp-wait" }, h("span", { class: "spinner" }))], null];
  if (!sc) return [[...jpH("Looking for the form…"), h("div", { class: "jp-wait" }, h("span", { class: "spinner" }))], null];
  const making = readyMaking(j);
  if (!sc.found) {
    const naukri = /^https?:\/\/([^/]+\.)?naukri\.com\//i.test(state.page?.tabUrl || "");
    return [[...jpH(naukri ? "Press Apply on Naukri" : onLinkedIn() ? `Press ${applyWord()}` : "Open the application form",
      naukri ? "Naukri sends the resume on your Naukri profile. If its chat asks questions, answer them there." : "We see the form as soon as it opens."), jobLine(j), ...sentBefore(j, a)], openFormDock(j)];
  }
  const pick = applyChoice(j, a);
  const p = a.profile;
  const lacks = p ? [...(p.missing || []), ...["expected_ctc_lpa", "work_authorized"].filter((k) => p.profile?.[k] === "" && !(p.missing || []).includes(k))] : [];
  const name = (k) => (p.fields?.[k]?.label || k).replace(/ \(.*/, "").toLowerCase();
  const mail = p ? p.profile?.email || p.suggested?.email || "" : "";
  const fill = (label = "Fill the form", cls = "") => jpBtn(label, (b) => act(b, "Filling…", fillThisForm), { cls });
  return [[
    ...jpH("Form found on this page", [`${sc.fields} detail${sc.fields === 1 ? "" : "s"}`, sc.questions ? `${sc.questions} question${sc.questions === 1 ? "" : "s"}` : "", sc.resumeUpload ? "resume upload" : ""].filter(Boolean).join(", ")), jobLine(j),
    !making && !j.tailored_resume && readyCan() ? jpAsk("Make a resume for this job first?", "Or the form gets your main resume.", jpChips(jpChip("Yes, make it", () => beginReady()))) : null,
    plainHead("What goes in"),
    h("div", { class: "jp-row" }, h("span", { class: "cl-tx" }, h("b", { text: pick.resume === "tailored" ? "Resume for this job" : "Main resume" }), h("span", { text: pick.resume === "tailored" && typeof j.tailored_match?.score === "number" ? `${Math.round(j.tailored_match.score)}% match` : "PDF" })),
      j.tailored_resume ? jpLink("Change", () => { a.resume = pick.resume === "tailored" ? "master" : "tailored"; renderJob(); }) : null),
    h("div", { class: "jp-row" }, h("span", { class: "cl-tx" }, h("b", { text: "Your details" }), h("span", { class: lacks.length ? "todo" : "", title: mail, text: p === undefined || p === null && a.profileLoading ? "Loading…" : p === null ? "Couldn't load them" : lacks.length ? `Missing: ${lacks.map(name).join(", ")}` : mail })),
      p === null ? jpLink("Try again", () => { a.profile = undefined; renderJob(); }) : jpLink(lacks.length ? "Add" : "Edit", openDetails)),
    h("div", { class: "jp-row" }, h("span", { class: "cl-tx" }, h("b", { text: "Cover letter" }), h("span", { text: j.cover_letter ? "Only if the form asks" : sc.coverUpload ? "This form has a place for one" : "None yet" })),
      j.cover_letter ? jpSwitch("Add my cover letter", pick.cover, () => { a.cover = !pick.cover; renderJob(); }) : jpLink("Write", goJob("cover"))),
    p ? h("div", { class: "jp-row" }, h("span", { class: "cl-tx" }, h("b", { text: "Remember my answers" }), h("span", { text: "For the next form" })),
      jpSwitch("Remember my answers", !!p.remember_answers, () => { p.remember_answers = !p.remember_answers; api("/api/apply/remember", { method: "PUT", body: { on: p.remember_answers } }).catch(() => {}); renderJob(); })) : null,
    ...sentBefore(j, a),
  ], making ? jpDock(fill("Fill now with my main resume", "sec"), readySure(j) && !onLinkedIn() ? "Or wait: it fills by itself when your resume is ready" : "Or wait for your new resume")
    : jpDock(fill(), "You check it and press Submit")];
}

/* After filling. What is on the form is read from the page itself every 3 seconds. Only what needs the user is a question,
   answered right here; the rest is one folded line. */
function filledPage(j, a, s) {
  s.drafts = s.drafts || {};
  s.okLook = s.okLook || new Set();
  const box = h("div", { class: "jp-form" });
  const dock = h("div", { class: "jp-dock" });
  const draw = () => {
    if (!s.review) { box.replaceChildren(...jpH("Reading the form…"), h("div", { class: "jp-wait" }, h("span", { class: "spinner" }))); return dock.classList.add("hidden"); }
    dock.classList.remove("hidden");
    if (!s.review.found) {
      box.replaceChildren(...jpH("The form isn't open now", "Open it again and we check it here."), h("div", { class: "jp-links" }, jpLink("Read it again", (b) => act(b, "", fillThisForm))));
      return dock.replaceChildren(jpBtn("Waiting for the form…", null, { off: true }));
    }
    box.replaceChildren(...formState(j, a, s, draw, dock).flat().filter(Boolean));
  };
  const read = async () => {
    if (!box.isConnected) return; // another page took over
    const typing = box.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (document.visibilityState === "visible" && !s.submitted && !typing && !document.querySelector('.jp [aria-busy="true"]')) {
      const now = await reviewForm(s).catch(() => null); // the page is between two steps: the next round reads it
      if (!box.isConnected) return;
      if (now && JSON.stringify(now) !== JSON.stringify(s.review)) { s.review = now; draw(); }
    }
    setTimeout(read, 3000);
  };
  draw();
  setTimeout(read, 0);
  return [[jobLine(j), box], dock];
}

const FILLED_BY = { profile: "Your details", memory: "Saved answer", ai: "AI", page: "On the page" };
/* Which of the empty boxes can be answered here, and which only on the page (a file, a captcha, a list we can't read). */
const canAsk = (x) => !!x.kind && !/captcha/i.test(x.label);

/* How far the form is, above its questions. */
function formTop({ need, good, all }) {
  return h("div", { class: "fc-row jp-far" }, jpRing(all ? Math.round((100 * good) / all) : 100, String(good), `/${all}`, `${good} of ${all} boxes are fine`),
    h("div", { class: "min0 grow" }, h("p", { class: "fc-verdict", text: need ? (need <= 2 ? "Almost ready" : "Not ready yet") : "Ready to submit" }), h("p", { class: "fc-sub", text: need ? `${need} answer${need === 1 ? "" : "s"} needed, the rest is filled` : "Read it once on the page, then press Submit" })));
}
function formState(j, a, s, draw, dock) {
  const r = s.review;
  const file = (what) => `${state.baseUrl}/api/jobs/${j.id}/applications/${s.appId}/${what}`;
  // A file the user picked by hand is shown as theirs, never as ours.
  const theirs = (what, ours) => r.rows.find((x) => x.file === what && x.value !== ours);
  const ownResume = theirs("resume", s.resume.file_name);
  const ownLetter = theirs("cover", s.coverLetter?.file_name);
  const rows = r.rows.filter((x) => !x.file || x === ownResume || x === ownLetter);
  const gaveResume = s.attached && !ownResume;
  const gaveLetter = !!s.coverLetter && s.coverAttached && !ownLetter;
  const old = !!s.oldResume && !gaveResume && !ownResume;
  const upload = !old && !gaveResume && !ownResume && s.resumeUpload;
  const empty = upload ? r.empty.filter((x) => !/resume|\bcv\b/i.test(x.label)) : r.empty;
  const look = rows.filter((x) => x.look && !s.okLook.has(`${x.key}:${x.value}`));
  const need = empty.length + look.length + (upload || old ? 1 : 0);
  for (const k of Object.keys(s.drafts)) if (![...empty, ...look].some((x) => x.key === k)) delete s.drafts[k]; // answered on the page meanwhile
  const pick = applyChoice(j, a);
  const newer = s.resume.kind === "master" && pick.resume === "tailored" ? "resume" : !s.coverLetter && pick.cover && s.coverUpload ? "cover letter" : "";

  const show = (x) => jpLink("Show it on the page", () => focusField(x.key));
  const set = (x, v) => { if (String(v).trim()) s.drafts[x.key] = v; else delete s.drafts[x.key]; bottomDraw(); };
  const answer = (x) => {
    const now = s.drafts[x.key];
    if (x.kind === "choice" && x.options.length <= 8) return [jpChips(...x.options.map((o) => jpChip(o, () => { if (now === o) delete s.drafts[x.key]; else s.drafts[x.key] = o; draw(); }, now === o)))];
    if (x.kind === "choice") {
      const sel = h("select", { class: "jp-in", "aria-label": x.label }, h("option", { value: "", text: "Choose" }), ...x.options.map((o) => h("option", { value: o, selected: now === o }, o)));
      sel.addEventListener("change", () => set(x, sel.value));
      return [sel];
    }
    const long = x.kind === "textarea";
    const el = h(long ? "textarea" : "input", { class: "jp-in", ...(long ? { rows: "3" } : { type: "text" }), placeholder: "Type your answer", "aria-label": x.label, maxlength: x.max || null });
    el.value = now || "";
    el.addEventListener("input", () => set(x, el.value));
    if (!long && !/\bwhy\b|describe|tell us|explain/i.test(x.label)) return [el];
    return [el, h("div", { class: "jp-links" }, jpLink(now ? "Write again" : "Write it for me", (b) => act(b, "Writing…", async () => {
      const res = await api(`/api/jobs/${s.jobId}/apply/ai-answers`, { method: "POST", body: { questions: [{ ref: x.key, question: x.label, kind: x.kind, max_chars: x.max || undefined }] } });
      const got = (res.answers || [])[0]?.answer;
      if (!got) return toast("This needs a fact only you know. Please answer it yourself.");
      s.byAi += 1;
      s.drafts[x.key] = got;
      if (el.isConnected) { el.value = got; bottomDraw(); el.style.height = `${Math.min(260, el.scrollHeight + 4)}px`; }
    }), costTip("form_answer")))];
  };
  const asks = [
    newer ? jpAsk(`Your new ${newer} is ready`, newer === "resume" ? "The form has your main one." : "The form was filled before it was written.", jpChips(jpChip("Put it in the form", (b) => act(b, "Filling…", fillThisForm)))) : null,
    ...empty.map((x) => jpAsk(x.label, "", ...(canAsk(x) ? answer(x) : [h("div", { class: "jp-links" }, show(x))]))),
    empty.some((x) => x.lacks) ? h("p", { class: "jp-note" }, "Asked often? ", jpLink("Add it to your details", openDetails), " and every form gets it.") : null,
    upload ? jpAsk("Upload the resume yourself", "This site didn't let us.", h("div", { class: "jp-links" }, h("a", { class: "cl-link", href: file("file"), target: "_blank", rel: "noopener noreferrer", text: "Get the PDF" }))) : null,
    old ? jpAsk("The form still has the earlier resume", "Remove it on the page, then press Fill again below.") : null,
    ...look.map((x) => {
      const short = x.value.length <= 30;
      const changing = s.changing === x.key;
      return jpAsk(short ? `${x.label}: is ${x.value} right?` : x.label, x.look, short ? null : h("p", { class: "jp-val", text: x.value }), changing ? null : jpChips(jpChip("Yes", () => { s.okLook.add(`${x.key}:${x.value}`); draw(); }),
        jpChip("Change", () => { if (!canAsk(x)) return focusField(x.key); s.changing = x.key; s.drafts[x.key] = x.value; draw(); })), ...(changing ? answer(x) : []));
    }),
  ].filter(Boolean);

  const files = [gaveResume ? ["Resume", s.resume.kind === "tailored" ? "Made for this job" : "Your main resume", "file"] : null, gaveLetter ? ["Cover letter", "Added", "cover-letter"] : null].filter(Boolean);
  const fold = (name, title, small, list) => {
    const d = h("details", { class: "jp-fold" }, h("summary", null, h("b", { text: title }), h("small", { text: small }), icon("chevron-down")), ...list);
    d.open = !!s.reviewOpen?.[name];
    d.addEventListener("toggle", () => (s.reviewOpen = { ...s.reviewOpen, [name]: d.open }));
    return d;
  };
  const line = (x, value, by) => h("button", { type: "button", class: "rv-row", title: "Show it on the page", onclick: () => focusField(x.key) }, h("span", { class: "rv-l", text: x.label }), value ? h("span", { class: "rv-v", text: value }) : null, h("span", { class: "rv-s", text: by }));
  const n = rows.length + files.length;
  const names = [...rows.slice(0, 2).map((x) => x.label), files.length ? "resume" : rows[2]?.label].filter(Boolean).join(", ");
  const filled = n ? fold("all", `${n} box${n === 1 ? "" : "es"} filled`, `${names.charAt(0).toUpperCase()}${names.slice(1).toLowerCase()}${n > 3 ? "…" : ""}`, [
    ...files.map(([l, v, what]) => h("a", { class: "rv-row", href: file(what), target: "_blank", rel: "noopener noreferrer" }, h("span", { class: "rv-l", text: l }), h("span", { class: "rv-v", text: v }), h("span", { class: "rv-s", text: "PDF" }))),
    ...rows.map((x) => line(x, x.value, FILLED_BY[x.how] || ""))]) : null;
  const left = r.optional.length ? fold("optional", `${r.optional.length} left empty`, s.sensitive ? "Not required, some personal" : "Not required", r.optional.map((x) => line(x, "", "Show"))) : null;

  function bottomDraw() {
    const can = empty.some(canAsk) || Object.keys(s.drafts).length > 0;
    const first = [...empty, ...look][0];
    const put = jpBtn("Put these in the form", (b) => act(b, "Filling…", async () => {
      const list = Object.entries(s.drafts).map(([key, v]) => ({ key, answer: v }));
      const done = await injectAnswers(await activeTabId(), list, "user");
      for (const { key, answer: v } of list) if (done.has(key)) { delete s.drafts[key]; s.okLook.add(`${key}:${String(v).trim()}`); }
      s.changing = "";
      s.questions = s.questions.filter((q) => !done.has(q.key));
      s.review = (await reviewForm(s).catch(() => null)) || s.review;
      reportFill(s);
      if (done.size < list.length) showErrorModal("The page didn't take one of the answers. Please type it on the page itself.", "One answer didn't go in", false, "warning");
      setTimeout(draw, 0); // after the button has its own words back
    }), { off: !Object.keys(s.drafts).length });
    const now = can ? jpDock(put, "Then press Submit on the page") : need && first ? jpDock(jpBtn("Show me on the page", () => focusField(first.key)), "Then press Submit on the page") : jpDock(jpBtn("Now press Submit on the page", null, { off: true }), "We mark it applied by ourselves");
    dock.replaceChildren(...now.childNodes);
  }
  // how far the form is: the ring, one word, what it still needs
  const all = n + empty.length + (upload || old ? 1 : 0);
  const good = Math.max(0, all - need);
  const body = [formTop({ need, good, all }), ...asks, filled, left,
    h("div", { class: "jp-links" }, jpLink("Fill again", (b) => act(b, "Filling…", fillThisForm)), s.follow ? jpLink("Stop filling the next pages", () => { s.follow = false; keepFill(); renderJob(); }) : null)];
  bottomDraw();
  return body;
}

/* ---- Message: one person, one message. Email or LinkedIn note, always sent by the user. An address comes first: a mail
   is only written when there is somewhere to send it (user, 2026-12-29). */
function messagePage() {
  const j = state.job;
  const company = j.company || "the company";
  const run = readyFor(j.id);
  if (!run) loadReady(j);
  const ro = state.ro && state.ro.jobId === j.id ? state.ro : (state.ro = freshRo(j.id));
  Object.assign(ro, { emails: ro.emails || {}, notes: ro.notes || {}, drafts: ro.drafts || {}, own: ro.own || {} });
  if (run?.doing.has("people")) return [[...jpH("Finding the recruiter…", `Who hires at ${company}, and an email that was checked.`), h("div", { class: "jp-wait" }, h("span", { class: "spinner" }))], null];
  if ((state.people === undefined || state.warm === undefined) && !ro.loading) {
    ro.loading = true;
    const get = (what, key) => (state[key] === undefined ? api(`/api/jobs/${j.id}/${what}`).then((d) => (state[key] = d), () => (state[key] = null)) : null);
    Promise.all([get("people", "people"), get("warm", "warm")]).finally(() => { ro.loading = false; if (state.ro === ro && state.tab === "outreach") renderJob(); });
  }
  if (jobApplied(j) && j.applied_at && state.followup === undefined && !state.followLoading) loadFollowup(j);
  const loading = !run || run.loading || (ro.loading && state.people === undefined);
  if (loading) return [[...jpH("Looking for people…", `At ${company}`), h("div", { class: "jp-wait" }, h("span", { class: "spinner" }))], null];
  const people = peopleOf(state.people, state.warm);
  for (const p of people) if (p.url && p.email && !ro.emails[p.url]) ro.emails[p.url] = { email: p.email };
  const inPost = postMail(j);
  if (ro.person === undefined) ro.person = (inPost && !run?.person?.email ? { name: "", url: "", email: inPost, tag: "In the job post" } : run?.person) || people.find((p) => !p.warm) || people[0] || null;
  const person = ro.person;
  const canFind = !state.people?.result && !!state.people?.configured;
  if (!person && canFind && !ro.anyone) {
    return [[...jpH("Find who to write to", `We look for the recruiter at ${company} and a checked email. The mail is written only when there is one.`), run?.failed.people ? h("p", { class: "jp-note todo", text: run.failed.people }) : null, h("div", { class: "jp-links" }, jpLink("I have their email", () => { ro.anyone = true; renderJob(); }), jpLink("Search on LinkedIn", () => chrome.tabs.create({ url: linkedinSearch(company, "recruiter") })))],
      jpDock(jpBtn("Find the recruiter", () => findWho()), whoSparks() ? `Up to ${whoSparks()} sparks, less if no email is found` : "")];
  }
  const late = j.status === "applied" && state.followup;
  const first = person?.name ? person.name.split(" ")[0] : "";
  const head = late ? jpH("No reply yet. Follow up")
    : jobApplied(j) ? jpH(`Applied. Now write to ${first || "the recruiter"}`) : [];
  const mail = ro.own[person?.url || person?.name || ""] || person?.email || (person?.url && ro.emails[person.url]?.email) || "";
  const who = h("div", { class: `jp-who${head.length ? "" : " first"}` }, h("span", { class: "cl-av", "aria-hidden": "true", text: first ? initialsOf(person.name) : "?" }),
    h("span", { class: "cl-tx" }, h("b", { text: person?.name || (person?.email ? person.tag : `Someone at ${company}`) }), h("span", { title: mail || person?.headline || "", text: mail || (person ? [person.tag, company].filter(Boolean).join(" at ") : "We found no one by name") })),
    jpLink(people.length > 1 ? `All ${people.length} people` : person ? "Someone else" : "Find someone", openPeopleSheet));
  if (late) {
    const m = state.followup.message;
    const text = typeof m === "string" ? m : m?.body || "";
    const subject = m?.subject || `Re: ${j.title}`;
    const sent = jpBtn("I sent it", (b) => act(b, "Saving…", async () => { const up = await api(`/api/jobs/${j.id}/followup`, { method: "POST" }); if (!patchJob(j.id, up)) return; state.followup = null; state.today = null; state.tab = "match"; renderJob(); toast("Saved. We tell you when it's time again."); }), { cls: "sec" });
    return [[...head, who, h("div", { class: "jp-letter", text }), h("div", { class: "jp-links end" }, jpLink("Copy", () => copy(text, "Message copied")))],
      jpDock(mailButton("jp-btn", "Open in email", subject, text, mail), "You press Send", sent)];
  }
  const mode = ro.mode || (person?.warm ? "note" : "email");
  const pkey = person ? person.url || person.name || "" : "";
  const seg = h("div", { class: "jp-seg", role: "tablist", "aria-label": "Message type" }, ...[["email", "Email"], ["note", "LinkedIn note"]].map(([k, label]) =>
    h("button", { type: "button", role: "tab", class: mode === k ? "on" : "", "aria-selected": mode === k ? "true" : "false", onclick: () => { ro.mode = k; renderJob(); } }, label)));
  const [parts, dock] = mode === "email" ? emailPart(j, ro, person, pkey, first, mail) : notePart(j, ro, person, pkey);
  return [[...head, who, seg, ...parts], dock];
}

function emailPart(j, ro, person, pkey, first, mail) {
  const d = ro.drafts[pkey] || (ro.drafts[pkey] = {});
  const made = j.hr_email;
  if (made && d.seen !== made.body) Object.assign(d, { subject: made.subject || "", body: made.body || "", seen: made.body });
  const write = (b) => act(b, "Writing…", async () => {
    const res = await api(`/api/jobs/${j.id}/email`, { method: "POST" });
    if (patchJob(j.id, { hr_email: res.hr_email })) { d.seen = null; renderJob(); }
    else toast(`Email ready for ${j.title}. It's saved in your Tracker.`);
  });
  if (!made && !d.own) {
    if (!mail) return noMail(j, ro, person, pkey, first);
    return [[h("p", { class: "jp-note", text: j.tailored_resume ? "A short email about this job, with your resume for it attached." : "A short email about this job, from your own resume." }), h("div", { class: "jp-links" }, jpLink("Write it here", write, costTip("email")), jpLink("I'll write it myself", () => { d.own = true; renderJob(); }))],
      jpDock(jpBtn("Open in Gmail", (b) => act(b, "Opening Gmail…", () => startMail(j, person?.name ? person : null, mail)), { title: costTip("email") }), "We write it there. You press Send")];
  }
  const subject = h("input", { type: "text", value: d.subject || "", maxlength: "200", placeholder: `About the ${j.title || "role"} role`, "aria-label": "Subject" });
  const body = h("textarea", { rows: "11", placeholder: `Hi ${first || "there"},`, "aria-label": "Message" });
  body.value = d.body || "";
  subject.addEventListener("input", () => { d.subject = subject.value; });
  body.addEventListener("input", () => { d.body = body.value; });
  const find = canLook(ro, person, mail) ? jpLink("Find their email", (b) => lookUp(b, j, ro, person), costTip("email_find") ? `${costTip("email_find")}, only if found` : "") : null;
  const goes = h("div", { class: "jp-row jp-file" }, icon("file-text"), h("span", { class: "cl-tx" }, h("b", { text: j.tailored_resume ? "Resume for this job" : "No resume for this job yet" }), h("span", { text: j.tailored_resume ? "Goes with the mail" : "Make it, and it goes with the mail" })),
    jpLink(j.tailored_resume ? "See it" : "Make it", j.tailored_resume ? goJob("resume") : () => beginReady()));
  return [[h("div", { class: "jp-mail" }, subject, body), goes, h("div", { class: "jp-links" }, jpLink(made ? "Write again" : "Write it for me", write, costTip("email")), find,
    jpLink("Copy", () => (body.value.trim() ? copy(`${subject.value.trim() ? `Subject: ${subject.value.trim()}\n\n` : ""}${body.value}`, "Message copied") : toast("Write the message first"))))],
  mail ? jpDock(jpBtn("Open in Gmail", (b) => act(b, "Opening Gmail…", () => startMail(j, person?.name ? person : null, mail, { subject: subject.value.trim(), body: body.value }))), "Your resume goes in by itself. You press Send",
    mailButton("jp-btn sec", "Other app", () => subject.value, () => body.value, () => mail, j.tailored_resume ? () => tailoredPdf(j) : null, () => { if (pkey) keepMine(j, { mailed: { ...readyFor(j.id)?.mailed, [pkey]: true } }); }))
  : jpDock(mailButton("jp-btn", "Open in email", () => subject.value, () => body.value, () => mail, j.tailored_resume ? () => tailoredPdf(j) : null, () => { if (pkey) keepMine(j, { mailed: { ...readyFor(j.id)?.mailed, [pkey]: true } }); }), "You press Send")];
}

/* Paid for or typed in: it must outlive the page, which takes the panel's memory with it. */
const keepMine = (j, what) => { const run = readyFor(j.id); if (run) { Object.assign(run, what); readyKeep(run); } };
/* An address is looked up for one person at a time; only a checked one that is found is charged. */
const canLook = (ro, person, mail) => !mail && !!person?.url && !person.warm && person.email_status !== "none" && !ro.emails[person.url] && !!state.people?.email_finder;
const lookUp = (b, j, ro, person) => act(b, "Looking…", async () => {
  const r = await api(`/api/jobs/${j.id}/people/email`, { method: "POST", body: { url: person.url } });
  ro.emails[person.url] = r;
  if (r.charged) refreshCoins();
  if (isOpenJob(j.id) && state.tab === "outreach") renderJob();
});
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
/* No address: nothing is written, so nothing is spent. The next step is looking for it, or the LinkedIn note. */
function noMail(j, ro, person, pkey, first) {
  if (canLook(ro, person, "")) return [[h("p", { class: "jp-note", text: `First ${first ? `${first}'s` : "their"} email, then the mail.` })], jpDock(jpBtn("Find their email", (b) => lookUp(b, j, ro, person)), costTip("email_find") ? `${costTip("email_find")}, only if found` : "")];
  const mine = h("input", { type: "email", class: "jp-in", maxlength: "120", placeholder: "name@company.com", "aria-label": "Their email" });
  const use = () => { const v = mine.value.trim(); if (!isEmail(v)) { mine.parentElement.classList.add("ft-form"); mine.parentElement.querySelector(".ft-tip")?.remove(); return void fieldTip(mine.parentElement, mine, [h("b", { text: "Enter a full email" }), " Like name@company.com"]); } ro.own[pkey] = v; keepMine(j, { own: ro.own }); renderJob(); };
  mine.addEventListener("keydown", (e) => { if (e.key === "Enter") use(); });
  return [[h("p", { class: "jp-note", text: person ? `No checked email for ${first || "them"}. Without one there is nowhere to send a mail, so we don't write it.` : "We write the mail once there is an address to send it to." }),
    jpAsk("Do you have their email?", "", mine, jpChips(jpChip("Use it", use)))],
  // already asked to connect: the note went with that, so on to the form
  person?.url && connectList(j).some((p) => p.url === person.url && p.status) ? jpDock(jpBtn("Go on to the form", goJob("match")), "Or type their email above")
    : person?.url ? jpDock(jpBtn("Write a LinkedIn note", () => { ro.mode = "note"; renderJob(); }), "It reaches them without an email") : null];
}

function notePart(j, ro, person, pkey) {
  const text = ro.notes[pkey] || "";
  const link = person ? safeUrl(person.url) : "";
  const write = (b) => act(b, "Writing…", async () => {
    const res = await api(`/api/jobs/${j.id}/linkedin-note`, { method: "POST", body: { name: (person?.name || "").slice(0, 100), headline: (person?.headline || "").slice(0, 200) } });
    ro.notes[pkey] = res.note;
    keepMine(j, { notes: ro.notes });
    if (isOpenJob(j.id) && state.tab === "outreach") renderJob();
    else toast(`LinkedIn note ready for ${j.title}.`);
  });
  if (!text) return [[h("p", { class: "jp-note", text: "Up to 200 letters, so it fits in a connection request." })], jpDock(jpBtn("Write the note", write), costTip("linkedin_note"))];
  // We never send it ourselves: LinkedIn bans accounts whose invites are sent by software.
  return [[h("div", { class: "jp-letter", text }), text.length > 200 ? h("p", { class: "jp-note todo", text: `${text.length} letters. LinkedIn takes 200.` }) : null, h("div", { class: "jp-links" }, jpLink("Write again", write, costTip("linkedin_note")), jpLink("Copy", () => copy(text, "Note copied")))],
    link ? jpDock(h("a", { class: "jp-btn", href: link, target: "_blank", rel: "noopener noreferrer", onclick: () => copy(text, "Note copied") }, h("span", { text: "Copy and open LinkedIn" })), "Press Connect, then Add a note, and paste")
      : jpDock(jpBtn("Copy the note", () => copy(text, "Note copied")), "Paste it in your connection request")];
}

/* Everyone we know there, and the ways to find more. */
function openPeopleSheet() {
  const j = state.job;
  const company = j.company || "the company";
  openExtSheet("Who to write to", (box) => {
    const draw = () => {
      const list = peopleOf(state.people, state.warm);
      const find = (label, what, key) => jpLink(label, (b) => act(b, "Looking…", async () => { const d = await api(`/api/jobs/${j.id}/${what}`, { method: "POST" }); if (isOpenJob(j.id)) { state[key] = d; draw(); } }), costTip(what));
      box.replaceChildren(h("div", { class: "cl" }, ...list.map((p) => plainRow({ name: p.name, title: p.name || "LinkedIn member", sub: [p.tag, p.headline].filter(Boolean).join(" · "), onclick: () => { state.ro.person = p; closeExtSheet(); renderJob(); }, end: null })),
        list.length ? null : h("p", { class: "jp-note", text: `No one found at ${company} yet.` }),
        h("div", { class: "jp-links wrap" },
          !state.people?.result && state.people?.configured ? find("Find recruiters", "people", "people") : null,
          (state.warm?.groups || []).some((g) => g.people === null) && state.warm?.configured ? find("Find people you know", "warm", "warm") : null,
          jpLink("More on LinkedIn", () => chrome.tabs.create({ url: linkedinSearch(company, "recruiter") })), jpLink("People in this team", () => chrome.tabs.create({ url: linkedinSearch(company, teamWords(j.title)) })))));
    };
    draw();
  });
}
