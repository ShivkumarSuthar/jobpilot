/* "Mail the recruiter" (user, 2026-12-29: open Gmail directly, then start). One yes opens Gmail in a new tab with the recruiter's
   address; there, beside it, the mail is written, put in the open mail with the resume, and Gmail's Send gets a green line. Send is
   the user's. Once it went, the job's line says "Sent to ..." and the job's tab comes back. We look only at the mail we opened,
   never at the inbox. When Gmail can't be read: its address carries the words, the resume is downloaded, "I sent it" says the rest.
   Plain script after followup.js. Seen working on the user's real Gmail (2026-12-29). */
const MAIL_KEY = "applyalterMailing"; // session storage, by job: {me, user, jobId, jobTab, tabId, opening, on, to, key, name, title, company, resume, mail, asked, full, wasFilled, finished}
const MAIL_LATE_MS = 25_000; // this long without seeing it go: "I sent it" is offered
const MAIL_UNDO_MS = 35_000; // Gmail offers Undo for at most 30 seconds
const mailsKept = async () => (await chrome.storage.session.get(MAIL_KEY).catch(() => ({})))[MAIL_KEY] || {};
let mailLine = Promise.resolve(); // one change at a time, as in getready.js
const mailKeep = (m) => (mailLine = mailLine.then(async () => {
  const { look, since, late, failed, unsure, file, ...keep } = m; // eslint-disable-line @typescript-eslint/no-unused-vars -- what only this page needs stays here; the file too: a mail opened anew has none yet
  await chrome.storage.session.set({ [MAIL_KEY]: { ...(await mailsKept()), [m.jobId]: keep } });
}).catch(() => {}));
const gmailOf = (...all) => all.map((x) => String(x || "").trim()).find((x) => /@(gmail|googlemail)\.com$/i.test(x)) || "";
/* The account whose address stands on the resume, when it is a Gmail one: the mail must not go out from another. */
function gmailUrl(m) {
  const q = encodeURIComponent;
  return `https://mail.google.com/mail/?${m.from ? `authuser=${q(m.from)}&` : ""}view=cm&fs=1&to=${q(m.to)}${m.full && m.mail ? `&su=${q(m.mail.subject)}&body=${q(m.mail.body)}` : ""}`;
}
/* "Hi Hiring Team," when we know who reads it. Nothing else of the mail is changed. */
const greet = (body, name) => (name ? String(body || "").replace(/^(hi|hello|dear)(\s+(there|hiring (team|manager)|recruiter|recruitment team|hr( team| manager)?|team))?\s*,/i, `Hi ${firstName({ name })},`) : String(body || ""));

/* From the popup and from the job's button. `mail` = words the user already read and changed. */
async function startMail(j, person, to, mail = null) {
  const [here] = await ownTab();
  const old = (await mailsKept())[j.id];
  if (old?.on && old.tabId && (await chrome.tabs.update(old.tabId, { active: true }).catch(() => null))) return; // its mail is open already
  const m = { me: state.me.id, user: state.me, jobId: j.id, jobTab: here?.id ?? null, tabId: null, opening: Date.now(), on: true, to, key: person?.url || person?.name || "post", name: person?.name || "",
    title: j.title || "", company: j.company || "", resume: !!j.tailored_resume, mail: mail || j.hr_email || null, from: gmailOf(j.tailored_resume?.contact?.email, state.me.email) };
  await mailKeep(m);
  const t = await chrome.tabs.create({ url: gmailUrl(m), active: true, ...(here ? { openerTabId: here.id, index: here.index + 1 } : {}) });
  await mailKeep({ ...m, tabId: t.id, opening: 0 });
  chrome.runtime.sendMessage({ type: "applyalter-box", do: "open", tabId: t.id }).catch(() => {});
}
/* This tab is the one with the mail: also Google's sign-in on the way there. Early = before our own login check, as in connect.js. */
async function mailHere(early = false) {
  if (early && state.me) return false;
  const [tab] = await ownTab();
  if (!/^https:\/\/(mail|accounts)\.google\.com\//i.test(tab?.url || "")) return false;
  const m = Object.values(await mailsKept()).find((x) => x.on && (x.tabId ? x.tabId === tab.id : Date.now() - x.opening < 60_000));
  if (!m || (!early && m.me !== state.me.id)) return false;
  if (early) state.me = m.user;
  if (state.mailing) return true;
  state.mailing = { ...m, tabId: tab.id, look: null };
  state.view = "mail";
  render();
  watchMail(state.mailing);
  if (!state.mailing.mail) writeMail(state.mailing);
  return true;
}
/* The words. A page that loads again in the middle must not pay twice: the server is finishing the first one. */
async function writeMail(m) {
  m.failed = "";
  renderMail();
  try {
    if (m.asked && Date.now() - m.asked < 90_000) {
      while (!m.mail && Date.now() - m.asked < 90_000) {
        const j = await api(`/api/jobs/${m.jobId}`);
        if (j.hr_email) m.mail = j.hr_email; else await sleep(3000);
      }
    }
    if (!m.mail) {
      m.asked = Date.now();
      await mailKeep(m);
      m.mail = (await api(`/api/jobs/${m.jobId}/email`, { method: "POST" })).hr_email;
      refreshCoins();
    }
    m.mail = { subject: m.mail.subject || "", body: greet(m.mail.body, m.name) };
    await mailKeep(m);
  } catch (e) {
    m.asked = 0;
    await mailKeep(m);
    m.failed = e.status === 402 ? "Not enough Sparks" : userMessage(e);
    if (e.status === 402) needSparks(e.message);
  }
  renderMail();
}
const mailReady = (m) => !!m.look?.filled && (!m.resume || (!!m.file && m.file !== "making"));
async function watchMail(m) {
  const on = () => state.mailing === m && state.view === "mail";
  const see = (args) => chrome.scripting.executeScript({ target: { tabId: m.tabId }, func: gmailStep, args: [args], injectImmediately: true }).then((r) => r?.[0]?.result || null, () => null);
  let from = 0, gone = 0;
  while (on()) {
    if (document.visibilityState === "visible") {
      const r = await see({ mail: m.mail, was: !!m.wasFilled, go: mailReady(m) });
      if (!on()) return;
      const was = JSON.stringify(m.look);
      m.look = r || m.look;
      if (r?.at === "sent") return void (await mailSent(m));
      if (r?.filled && !m.wasFilled) { m.wasFilled = true; await mailKeep(m); }
      if (r?.at === "open" && r.filled && m.resume && !m.file) mailFile(m);
      // It was ready and is gone, and Gmail doesn't say it went: asked. Never opened again by itself, that could send it twice.
      gone = m.wasFilled && !r?.filled ? gone || Date.now() : 0;
      if (gone && !m.unsure && Date.now() - gone > 5000) { m.unsure = true; renderMail(); }
      if (r?.filled && m.unsure) { m.unsure = false; renderMail(); }
      if (m.mail && !m.wasFilled && !m.failed) {
        from ||= Date.now();
        // The open mail didn't take the words, or never came: Gmail's own address can carry them. Once.
        if (Date.now() - from > 15_000 && !m.full && r?.at !== "login") { m.full = true; await mailKeep(m); return void chrome.tabs.update(m.tabId, { url: gmailUrl(m) }); }
      }
      if (m.mail && !m.late && Date.now() - (m.since ??= Date.now()) > MAIL_LATE_MS) { m.late = true; renderMail(); }
      if (JSON.stringify(m.look) !== was) renderMail();
    }
    await sleep(400);
  }
}
/* The resume goes with it, once; when Gmail doesn't show it, it is in the Downloads. */
async function mailFile(m) {
  m.file = "making";
  renderMail();
  try {
    const pdf = await tailoredPdf(await api(`/api/jobs/${m.jobId}`));
    if (await putInGmail(m.tabId, pdf)) m.file = "in";
    else if (state.mailing === m) { saveFile(pdf); m.file = "saved"; }
  } catch { m.file = "none"; }
  if (state.mailing !== m) return;
  await mailKeep(m);
  renderMail();
}
async function mailSent(m) {
  if (m.finished) return;
  m.finished = "sent";
  m.on = false;
  chrome.scripting.executeScript({ target: { tabId: m.tabId }, func: gmailAway, args: [{ name: m.name ? firstName(m) : "", wait: MAIL_UNDO_MS }] }).catch(() => {});
  await readyChange((all) => { const k = readyKey(m.jobId); const x = (all[k] ??= {}); x.sentMail = { to: m.name || m.to, at: new Date().toISOString() }; x.mailed = { ...x.mailed, [m.key]: true }; x.skipMail = false; });
  await mailKeep(m);
  renderMail();
  do await sleep(2000); while (state.mailing === m && document.visibilityState !== "visible");
  if (state.mailing === m) mailHome(m);
}
/* Back to the job: its own tab, or here when that one was closed. */
async function mailHome(m) {
  state.mailing = null;
  if (m.jobTab && (await chrome.tabs.update(m.jobTab, { active: true }).catch(() => null))) return; // this page keeps saying what went
  openJobFromList(m.jobId, "jobs");
}
async function leaveMail(skip) {
  const m = state.mailing;
  if (!m) return setView("daily");
  if (!m.finished) {
    m.on = false;
    m.finished = "left";
    if (skip) await readyChange((all) => { const k = readyKey(m.jobId); Object.assign((all[k] ??= {}), { skipMail: true }); });
    await mailKeep(m);
  }
  mailHome(m);
}
function renderMail() {
  const m = state.mailing;
  if (!m || state.view !== "mail") return;
  const at = m.look?.at || "", filled = !!m.look?.filled, sent = m.finished === "sent";
  const file = { making: ["doing", "Adding it…"], in: ["ok", "Attached"], saved: ["bad", "Add it yourself: it's in your Downloads"], none: ["bad", "It couldn't be made. Add it yourself"] }[m.file] || ["no", "The one for this job"];
  const ready = mailReady(m);
  const wait = at === "login" ? "Log in to Gmail first, then it goes on by itself" : "Opening Gmail…";
  const again = (b) => act(b, "", () => writeMail(m));
  const rows = jpRows(
    jpRow({ at: m.mail ? "ok" : m.failed ? "bad" : "doing", title: "Write the mail", sub: m.mail ? m.mail.subject : m.failed || "Writing…", cls: m.failed && !m.mail ? "bad" : "" }),
    jpRow({ at: filled || sent ? "ok" : m.mail ? "doing" : "no", title: "Put it in Gmail", sub: filled || sent ? `To ${m.to}` : m.mail ? wait : at === "login" ? wait : `To ${m.to}` }),
    m.resume ? jpRow({ at: sent && m.file === "making" ? "no" : file[0], title: "Add your resume", sub: file[1] }) : null,
    jpRow({ at: sent ? "ok" : ready ? "part" : "no", title: "Press Send in Gmail", sub: sent ? "Sent" : ready ? "It has a green line. Read the mail once first" : "You press it, never we" }));
  const links = h("div", { class: "jp-links wrap" }, m.failed && !m.mail ? jpLink("Try again", again) : null,
    m.late && !sent ? jpLink("I sent it", () => mailSent(m)) : null,
    m.late && !filled && !sent && m.mail ? jpLink("Copy the mail", () => copy(`Subject: ${m.mail.subject}\n\n${m.mail.body}`, "Mail copied")) : null,
    m.from && at === "login" ? jpLink("Use another Gmail", async () => { m.from = ""; await mailKeep(m); chrome.tabs.update(m.tabId, { url: gmailUrl(m) }); }) : null);
  const name = m.name ? firstName(m) : "the recruiter";
  if (m.unsure && !sent) {
    return mountView(h("div", { class: "jp" }, h("div", { class: "jp-bd" }, ...jpH(`Did the mail to ${name} go?`, "We can't see it in Gmail any more.")),
      jpDock(jpBtn("Yes, I sent it", () => mailSent(m)), "", jpBtn("Open it again", () => { Object.assign(m, { wasFilled: false, unsure: false, full: true, file: "", since: undefined, late: false }); mailKeep(m).then(() => chrome.tabs.update(m.tabId, { url: gmailUrl(m) })); }, { cls: "sec" }))));
  }
  mountView(h("div", { class: "jp" }, h("div", { class: "jp-bd" }, ...jpH(sent ? `Sent to ${name}` : `Mail to ${name}`, [m.title, m.company].filter(Boolean).join(" at ")), rows, links.childNodes.length ? links : null),
    sent ? jpDock(jpBtn("Back to the job", () => mailHome(m)), "Opens by itself") : jpDock(jpBtn("Skip the mail", () => leaveMail(true), { cls: "sec" }), ready ? "Your job comes back once it is sent" : "")));
}
// The mail's tab was closed without sending: nothing is going on any more; the job's button opens it again.
chrome.tabs?.onRemoved?.addListener(async (id) => {
  const m = Object.values(await mailsKept()).find((x) => x.on && x.tabId === id);
  if (m && state.mailing?.tabId !== id) mailKeep({ ...m, on: false, finished: "left" });
});
// The job's tab hears from the Gmail tab how it went.
chrome.storage.onChanged?.addListener(async (c, area) => {
  const j = state.job;
  const m = area === "session" && j && c[MAIL_KEY]?.newValue?.[j.id];
  if (!m || state.mailing || m.me !== state.me?.id) return;
  if (m.mail && !j.hr_email) patchJob(j.id, { hr_email: m.mail });
  const run = readyFor(j.id);
  const kept = (await readyKept())[readyKey(j.id)];
  if (run && kept) Object.assign(run, { sentMail: kept.sentMail, mailed: kept.mailed, skipMail: kept.skipMail });
  run && readyDraw(run);
  if (run && m.finished === "sent") askApply(run); // waits until this tab is in front
});

/* Runs in Gmail once the mail went. Gmail leaves it standing there as if it were never sent (user, 2026-12-29: "bad"), so it is
   hidden at once; the bar with Undo stays, and Undo brings it back. When Undo is over this tab opens the Sent folder. The page
   isn't left before that: we can't know that Gmail has really let the mail go. */
function gmailAway({ name, wait }) {
  const seen = (el) => el.getClientRects().length > 0;
  const bar = document.getElementById("link_vsm") || [...document.querySelectorAll("td, span, div")].find((el) => !el.childElementCount && /^\s*message (has been )?sent\W*$/i.test(el.textContent) && !el.closest('[contenteditable="true"]') && seen(el));
  const parts = ['input[name="subjectbox"]', '[contenteditable="true"][role="textbox"], [g_editable="true"]'].map((s) => [...document.querySelectorAll(s)].find(seen));
  if (!bar || parts.some((x) => !x)) return false; // Gmail took it away itself, or this isn't the page we know: left alone
  const hidden = new Set(parts.map((el) => { while (el.parentElement && el.parentElement !== document.body && !el.parentElement.contains(bar)) el = el.parentElement; return el; }));
  for (const el of hidden) el.style.visibility = "hidden";
  const line = document.createElement("div");
  line.textContent = name ? `Sent to ${name}` : "Sent";
  line.style.cssText = "position:fixed;top:38%;left:0;right:0;text-align:center;font:500 22px Arial,sans-serif;color:#16803c;pointer-events:none";
  document.body.append(line);
  const at = location.href;
  const go = setTimeout(() => { if (location.href === at) location.assign(`${location.origin}${location.pathname}#sent`); }, wait);
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.('#link_undo, [role="link"], [role="button"], span, a');
    if (!t || !(t.id === "link_undo" || /^\s*undo\s*$/i.test(t.textContent))) return;
    clearTimeout(go);
    line.remove();
    for (const el of hidden) el.style.visibility = "";
  }, true);
  return true;
}

/* Runs in Gmail, about twice a second while our mail is open. {at: "login" | "loading" | "open" | "sent", filled}. Puts the subject and
   the words in the open mail when they are empty, a green line around Send, and sees that it went. It presses nothing and
   reads only the mail that was opened for this. */
function gmailStep({ mail, was, go }) {
  if (location.hostname === "accounts.google.com") return { at: "login" };
  if (location.hostname !== "mail.google.com" || !document.body) return { at: "loading" };
  const kept = (window.applyalterMail ??= {});
  const seen = (el) => el.getClientRects().length > 0;
  const body = [...document.querySelectorAll('[contenteditable="true"][role="textbox"], [g_editable="true"]')].find(seen);
  const subject = [...document.querySelectorAll('input[name="subjectbox"]')].find(seen);
  // "Message sent" shows while the mail still stands on the page (seen on the real Gmail, 2026-12-29), so it is looked for first.
  // link_vsm = the "View message" beside it, in any language. The mail's own words don't count.
  if (kept.filled || was) {
    const vsm = document.getElementById("link_vsm");
    const says = (vsm && seen(vsm)) || [...document.querySelectorAll("[role=alert], [aria-live], .vh, td, span, div")].some((el) => el.childElementCount < 4 && el.textContent.length < 90 && /\bmessage (has been )?sent(?![a-z])/i.test(el.textContent.replace(/undo|view message/gi, " ")) && !body?.contains(el) && !el.closest('[contenteditable="true"]') && seen(el));
    if (says) return { at: "sent", filled: true };
  }
  if (!body || !subject) return kept.pressed && Date.now() - kept.pressed < 60_000 ? { at: "sent", filled: true } : { at: "loading" }; // pressed and the mail is gone
  // its Send: Gmail names the keys on it (Ctrl-Enter) in every language
  const near = subject.closest('[role="dialog"], form, table, body') || document;
  const isSend = (el) => /(ctrl|⌘|cmd)\W{0,3}enter/i.test(`${el.getAttribute("data-tooltip") || ""} ${el.getAttribute("aria-label") || ""}`) || /^send\b/i.test(el.getAttribute("aria-label") || el.textContent.trim());
  const buttons = (root) => [...root.querySelectorAll('[role="button"], button')].filter((el) => seen(el) && isSend(el) && !/schedule|more|option/i.test(el.getAttribute("aria-label") || ""));
  const send = buttons(near)[0] || buttons(document)[0];
  if (!kept.listens) {
    kept.listens = true;
    document.addEventListener("click", (e) => { if (kept.send && e.isTrusted !== false && kept.send.contains(e.target)) kept.pressed = Date.now(); }, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) kept.pressed = Date.now(); }, true);
  }
  kept.send = send || null;
  if (mail && !kept.filled) {
    // compared without any space: Gmail keeps each line in its own box, so a line end is no character there
    const bare = (s) => s.replace(/\s+/g, "");
    const has = () => bare(body.textContent).includes(bare(mail.body).slice(0, 30));
    if (!subject.value.trim()) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(subject, mail.subject);
      for (const t of ["input", "change"]) subject.dispatchEvent(new Event(t, { bubbles: true }));
    }
    if (!has() && !kept.put) {
      kept.put = true; // once: whatever Gmail makes of the words, they never go in twice
      // line by line before what is there (a signature), as Gmail writes them itself
      const first = body.firstChild;
      for (const line of `${mail.body.trim()}\n`.split("\n")) {
        const d = document.createElement("div");
        if (line.trim()) d.textContent = line; else d.append(document.createElement("br"));
        body.insertBefore(d, first);
      }
      body.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    }
    kept.filled = (has() || kept.put) && (!mail.subject || !!subject.value.trim());
  }
  if (kept.filled && go && send && !send.style.outline) { send.style.outline = "3px solid #16803c"; send.style.outlineOffset = "2px"; }
  return { at: "open", filled: !!kept.filled };
}
