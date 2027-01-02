/* Job alerts (user, 2026-12-31, pictures dist/redesign/alert-*.png): a part of the run in profile.js. On each site, right after
   its profile, the alerts are made that will email the user their jobs: LinkedIn (what is there is only read; one switched on for each role
   and place, daily and by email, then LinkedIn's own list is read to see that they are there), Naukri, Indeed. Last, once: Gmail
   sends only these emails on to us (a filter on the alert senders), so the jobs come to the list by themselves.
   The roles, cities and years are the ones the user typed in the setup, never the resume's (agent/alerts.py plan).
   Every switch, Delete, Create and Confirm is the user's press; we open, fill and put the red line. In Gmail only the settings
   and the filter window are looked at, never the inbox. Plain script after profile.js.
   These pages are written from memory and from the sites' help pages, NOT checked on the real sites: what isn't found can be done by
   hand ("It's done"), and nothing is called working before the first email really came (server: setup_status). */
const ALERT_LATE_MS = 12_000, GMAIL_WAIT_MS = 60_000;
const alertWords = (a) => `${a.role}, ${a.remote ? "Remote" : a.place}`;
const alertNote = (s, how) => api("/api/alerts/setup", { method: "POST", body: { part: s.site, state: how } }).catch(() => {});
async function alertLook(u, args) {
  const all = await chrome.scripting.executeScript({ target: { tabId: u.tabId, allFrames: true }, func: alertPage, args: [args], injectImmediately: true }).catch(() => []);
  const top = all.find((r) => r.frameId === 0)?.result || null;
  return top?.at === "login" ? top : all.find((r) => r.result && !["page", "login"].includes(r.result.at))?.result || top;
}
/* The next thing within this step: {phase, n}. A new page starts a new panel, so it is kept first. */
async function alertTo(u, s, more) {
  Object.assign(s, more);
  Object.assign(u, { since: undefined, late: false, words: "Opening…" });
  await updateKeep(u);
  if (updateOn(u)) renderUpdate();
  return true;
}
async function alertDone(u, s, status = "saved") {
  if (isDone(s)) return updateOn(u);
  await Promise.race([alertNote(s, ["skip", "later"].includes(status) ? status : "on"), sleep(1200)]); // it is sent; a slow server doesn't hold the next one back
  return updateNext(u, s, status === "later" ? "skip" : status);
}
/* One look. As updateTick: false = another page is loading. */
async function alertTick(u, s, waited) {
  u.late = waited > ALERT_LATE_MS;
  const go = (key, url) => updateGo(u, key, url);
  const see = async (args) => {
    const r = await alertLook(u, { key: u.went, ...args });
    if (r?.at === "login") { u.login = true; u.words = `Log in to ${SITE_NAME[s.site]} first`; return null; }
    if (u.login && r) { u.login = false; u.went = ""; return null; } // logged in just now: back to where we were
    if (!r || (r.at === "page" && !r.add && !r.pressed && !r.empty)) u.lost = "button"; // said in a popup when it takes too long (askStuck)
    if (r?.covered && !u.aside) { u.aside = true; chrome.tabs.sendMessage(u.tabId, { type: "applyalter-box-side", left: true }, { frameId: 0 }).catch(() => {}); }
    return r;
  };
  return { linkedin: linkedInAlerts, naukri: naukriAlerts, indeed: indeedAlerts, gmail: gmailConnect }[s.site](u, s, { waited, go, see });
}

/* ---- LinkedIn: old (read what is there; only "Fix it" asks for wrong ones to be deleted, `s.clean`: in the setup nobody understood it, user 2027-01-02) -> set (switch each on) -> check (daily, email, all there) */
async function linkedInAlerts(u, s, { waited, go, see }) {
  const a = s.list[s.n];
  if (!s.phase || s.phase === "old") {
    if (!s.oldAt) { s.oldAt = Date.now(); await updateKeep(u); } // over page changes: opening the list may be one
    const gone = Date.now() - s.oldAt;
    if (!(await go("li-old", AA.alertUrl.list()))) return false;
    const r = await see({ kind: "list", plan: s.all || s.list, red: !!s.clean && !s.keep }); // all the roles: a good alert of the third one is not "wrong"
    if (u.login) return true;
    const wrong = (r?.items || []).filter((x) => x.wrong);
    if (s.clean && !s.keep && (wrong.length || r?.at === "edit")) {
      s.wrong = wrong.length || s.wrong || 1;
      s.oldAt = Date.now(); // the list closes after one: time to open it for the next
      u.late = false;
      u.words = r.at === "edit" ? "Press Delete. Or go on without it" : `Old alert “${wrong[0].title}” is for other jobs. Press its pencil, then Delete. Or go on`;
      return true;
    }
    u.lost = ""; // not found is no trouble here: the new alerts can be made without it
    if (!r?.items?.length && !r?.empty && gone < (r?.at === "list" ? 4000 : 10_000)) { u.words = r?.press ? `Press “${r.press}” on the page` : "Looking at the alerts you have…"; return true; }
    const have = (r?.items || []).map((x) => x.our).filter((i) => i >= 0 && i < s.list.length);
    s.have = [...new Set(have)];
    const n = s.list.findIndex((_, i) => !s.have.includes(i));
    return alertTo(u, s, n < 0 ? { phase: "check", wrong: 0 } : { phase: "set", n, wrong: 0 });
  }
  if (s.phase === "set") {
    if (!(await go(`li-set-${s.n}`, AA.alertUrl.linkedin(a, a.years)))) return false;
    const r = await see({ kind: "set", place: a.remote ? "India" : a.place });
    if (u.login) return true;
    if (r?.elsewhere) { // an alert for the wrong city is worse than none
      u.late = waited > 30_000;
      u.words = `LinkedIn shows ${r.elsewhere}. Press it and choose ${a.remote ? "India" : a.place}`;
      return true;
    }
    u.words = `${alertWords(a)}: ${r?.at === "set" ? "switch on the alert" : waited > ALERT_LATE_MS ? "switch on “Set alert” on the page" : "opening…"}`;
    if (!r?.on) return true;
    u.words = "Alert is on";
    renderUpdate();
    await sleep(900); // LinkedIn saves it
    return updateOn(u) && alertNext(u, s);
  }
  if (!(await go(`li-check-${s.tries || 0}`, AA.alertUrl.list()))) return false;
  const r = await see({ kind: "list", plan: s.list, fix: true });
  if (u.login) return true;
  if (r?.at === "manage") { u.late = false; u.words = r.save ? "Press Save" : "Choose Daily and Email"; return true; }
  const ours = (r?.items || []).filter((x) => x.our >= 0);
  if (!ours.length) {
    if (waited < ALERT_LATE_MS) { u.words = r?.press ? `Press “${r.press}” on the page` : "Checking LinkedIn's own list…"; return true; }
    s.end = "Not checked on LinkedIn's list"; // it can't be read: no false "all right"
    return alertDone(u, s);
  }
  const bad = ours.filter((x) => x.weekly || x.noEmail);
  if (bad.length && !s.asIs) { u.late = waited > 30_000; u.words = `${bad[0].title}: opening it. Then press Save`; return true; }
  const there = new Set(ours.map((x) => x.our));
  const missing = s.list.findIndex((_, i) => !there.has(i) && !(s.skipped || []).includes(i));
  if (missing >= 0 && !s.tries) return alertTo(u, s, { phase: "set", n: missing, tries: 1, have: [...there] });
  s.ready = there.size;
  u.words = there.size === 1 ? "It is right" : `All ${there.size} are right`;
  renderUpdate();
  await sleep(600);
  return updateOn(u) && alertDone(u, s);
}
/* The next alert of this site, or on to what comes after the last. */
function alertNext(u, s, skipped = false) {
  if (skipped) s.skipped = [...(s.skipped || []), s.n];
  else s.made = (s.made || 0) + 1;
  const left = s.list.findIndex((_, i) => i > s.n && !(s.have || []).includes(i));
  if (left >= 0) return alertTo(u, s, { n: left });
  if (s.site === "linkedin" && (s.made || s.have?.length)) return alertTo(u, s, { phase: "check" });
  return alertDone(u, s, s.made || s.have?.length ? "saved" : "skip");
}

/* ---- Naukri: its own form, one alert for each role with all the cities in it */
async function naukriAlerts(u, s, { waited, go, see }) {
  const a = s.list[s.n];
  if (!(await go(`na-${s.n}`, AA.alertUrl.naukri()))) return false;
  const r = await see({ kind: "naukri", mine: s.list.map((x) => `${x.role} jobs`), role: a.role, place: a.place, years: a.years, email: gmailOf(state.me.email) });
  if (u.login) return true;
  if (r?.at === "saved") return alertNext(u, s);
  if (r?.at === "full") { u.late = false; u.words = "Naukri allows 5 alerts and you have 5. Press “Replace Alert” beside an old one"; return true; }
  u.words = `${a.role}: ${r?.at === "form" ? (r.need ? `fill in ${r.need} on the page` : r.filled ? "press Create Job Alert" : "filling it in…") : waited > ALERT_LATE_MS ? "open “Create job alert” on the page" : "opening…"}`;
  if (r?.at === "form") u.late = waited > 30_000;
  return true;
}
/* ---- Indeed: the alert hangs on a search */
async function indeedAlerts(u, s, { waited, go, see }) {
  const a = s.list[s.n];
  if (!(await go(`in-${s.n}`, AA.alertUrl.indeed(a)))) return false;
  const r = await see({ kind: "indeed", auto: savesItself(u, s), email: gmailOf(state.me.email) });
  if (u.login) return true;
  if (r?.at === "saved") return alertNext(u, s);
  const own = ownSave(u, s, r?.at === "form" && !!r.filled, r?.touched, "Turn it on");
  u.todo = r?.at === "form" && !own;
  u.words = own ? (u.savePressed ? "Turning it on…" : alertWords(a)) : `${alertWords(a)}: ${r?.at === "form" ? "press the button with the red line" : waited > ALERT_LATE_MS ? "find “Get new jobs by email” on the page" : "opening…"}`;
  if (r?.at === "form") u.late = waited > 30_000;
  return true;
}

/* ---- Gmail: add (our address) -> wait (Google's email to us) -> confirm -> filter */
async function gmailConnect(u, s, { waited, go, see }) {
  const wanted = (link) => /^https:\/\/mail(-settings)?\.google\.com\/mail\//.test(link || "");
  if (!s.phase || s.phase === "add") {
    if (s.had === undefined) void alertMail(s);
    if (!(await go("gm-add", AA.alertUrl.gmail(s.email)))) return false;
    const r = await see({ kind: "gm-add", address: s.address });
    if (u.login) return true;
    if (r?.at === "there") return alertTo(u, s, { phase: r.pending ? "wait" : "filter", direct: false, ...(s.asked ? {} : { had: s.bad || "" }) }); // not asked in this run = from an earlier time, its link may be here already
    /* Our address was taken out again (or Google's window was cancelled): there is a place for it, so once more through the filter. Never "no place" (the real one, 2027-01-02). */
    if (s.inside && s.asked && r?.everything && waited > 1500) return alertTo(u, s, { phase: "filter", direct: true, inside: false, asked: 0 });
    if (s.inside && r?.everything && waited > 4000) { // also that way leads only to "Forward a copy of incoming mail": no way in this Gmail
      Object.assign(u, { words: "This Gmail has no place for our address. Change nothing on this page and press Skip", late: false, lost: "", todo: true });
      return true;
    }
    if (!s.asked && (r?.pressed || r?.at === "sent")) { s.asked = Date.now(); await updateKeep(u); }
    if (r?.at === "sent") { Object.assign(u, { todo: r.theirs, words: r.theirs ? "Press OK" : "Google sent us a link. Going on…", late: false }); return true; }
    if (!s.inside && r?.everything && waited > 1500) return alertTo(u, s, { phase: "filter", direct: true, asked: 0 }); // the address is typed in the filter itself
    /* Google's own small window after "Verify it's you" (the real one, 2027-01-02): another tab, so looked for by its address. The red line on Proceed, only when it names our address. */
    const asks = s.asked ? await googleAsks(s) : false;
    u.todo = asks || r?.at === "form" || !!r?.add;
    u.words = asks ? "Press Proceed in Google's window" : r?.at === "form" ? "Press Next. Google checks that it is you, then press Proceed" : s.asked ? (Date.now() - s.asked > 90_000 ? "Google's window is closed? Press “Add a forwarding address” again" : "Google checks that it is you, in its own window") : r?.add ? "Press “Add a forwarding address”" : waited > ALERT_LATE_MS ? "Press the button “Add a forwarding address”, if it is there. Choose nothing else on this page" : "Opening Gmail's settings…";
    if (s.asked) { // Google's email to us says that the user went through with it
      const g = await alertMail(s);
      if (g) return alertTo(u, s, { phase: "wait" });
      u.late = Date.now() - s.asked > 90_000; // a passkey or a code on the phone takes its time: no popup over Google's window
    }
    return true;
  }
  if (s.phase === "wait") {
    const g = await alertMail(s);
    /* A slow mail is nobody's fault here: never red, never an order (user, 2027-01-02). We ask Gmail for it once more ourselves, and after a minute it is left for later. */
    if (!g) {
      if (waited > (s.bad ? 1500 : 20_000) && !s.resent) {
        s.resent = true;
        await updateKeep(u);
        await see({ kind: "gm-add", address: s.address, resend: true });
      }
      if (waited > GMAIL_WAIT_MS) return alertLater(u, s);
      Object.assign(u, { late: false, lost: "", todo: false, wait: GMAIL_WAIT_MS, words: "Your part is done. It goes on by itself when the email is here. If it is late: back to ApplyAlter, and you finish it later" });
      return true;
    }
    u.todo = false;
    if (!wanted(g)) { s.code = g; return alertTo(u, s, { phase: "code" }); }
    return alertTo(u, s, { phase: "confirm", link: g });
  }
  if (s.phase === "code") {
    u.words = `Type this code in Gmail and press Verify: ${s.code}`;
    const r = await see({ kind: "gm-add", address: s.address });
    u.late = waited > ALERT_LATE_MS;
    return r?.at === "there" && !r.pending ? alertTo(u, s, { phase: "filter" }) : true;
  }
  if (s.phase === "confirm") {
    if (!(await go("gm-confirm", s.link))) return false;
    const r = await see({ kind: "gm-confirm" });
    if (u.login) return true;
    if (r?.at === "saved") return s.direct ? alertDone(u, s) : alertTo(u, s, { phase: "filter" });
    if (r?.at === "page" && waited > ALERT_LATE_MS && !s.bad) { u.went = ""; return alertTo(u, s, { phase: "add", asked: 0, bad: s.link, resent: false }); } // an old link: a new one is asked for
    u.words = r?.at === "form" ? "Press Confirm" : waited > ALERT_LATE_MS ? "Press Confirm on the page" : "Opening Google's link…";
    return true;
  }
  if (s.phase === "after") { // the filter is made; Google may still ask whether the address is ours
    const g = await alertMail(s);
    if (wanted(g)) return alertTo(u, s, { phase: "confirm", link: g });
    if (g) { s.code = g; return alertTo(u, s, { phase: "code" }); }
    u.words = "We look if Google asks anything more. Nothing to do for you";
    u.wait = 20_000;
    u.late = false;
    return waited > 20_000 ? alertDone(u, s) : true;
  }
  /* The address is confirmed: is the filter there too, from an earlier time? Then nothing is made twice, and it says so (user, 2027-01-02). Its list is from memory, NOT checked on the
     real Gmail: not understood within 6 seconds = on to the filter as before. */
  if (!s.direct && !s.listed) {
    const list = "https://mail.google.com/mail/#settings/filters";
    if (u.went !== "gm-list") {
      if (await inPage(u, gmailTo, [new URL(list).hash])) { u.went = "gm-list"; await updateKeep(u); }
      else if (!(await go("gm-list", list))) return false;
    }
    const r = await see({ kind: "gm-list", address: s.address });
    if (u.login) return true;
    if (r?.at === "have") { s.end = "Already connected"; return alertDone(u, s, "right"); }
    Object.assign(u, { words: "Looking if it is connected already…", late: false, lost: "", todo: false });
    if (r?.at === "none" || waited > 6000) return alertTo(u, s, { listed: true });
    return true;
  }
  if (u.went !== "gm-filter") { // inside Gmail only the part after # changes: a whole load made Chrome ask "Leave site?" (the real one, 2027-01-02)
    const to = AA.alertUrl.filter(s.email, s.from);
    if (await inPage(u, gmailTo, [new URL(to).hash])) { u.went = "gm-filter"; await updateKeep(u); }
    else if (!(await go("gm-filter", to))) return false;
  }
  const r = await see({ kind: "gm-filter", from: s.from, address: s.address });
  if (u.login) return true;
  if (r?.at === "saved") {
    s.end = "Jobs come with the next alert email";
    return s.direct ? alertTo(u, s, { phase: "after" }) : alertDone(u, s);
  }
  if (r?.at === "adding") { u.went = "gm-add"; return alertTo(u, s, { phase: "add", inside: true, direct: false, asked: 0 }); } // what it opened is looked at where it is, nothing is loaded
  if (r?.add && r.at === "form") { Object.assign(u, { words: "Press “Add forwarding address”", late: false, lost: "", todo: true }); return true; }
  if (r?.closed && (s.again || 0) < 2) { // "Search" or a click beside it closes Gmail's window
    s.again = (s.again || 0) + 1;
    u.went = "";
    await updateKeep(u);
    return true;
  }
  u.todo = ["search", "form"].includes(r?.at);
  u.words = r?.at === "search" ? "Press Create filter" : r?.at === "form" ? (r.ticked ? (r.address ? "Press Create filter" : "Choose our address beside “Forward it to”, then Create filter") : "Tick “Forward it to”, then Create filter") : "Opening the filter…";
  if (["search", "form"].includes(r?.at)) u.late = waited > 45_000;
  return true;
}
/* Runs in the page: another part of the Gmail that is open. */
function gmailTo(hash) {
  if (location.hostname !== "mail.google.com" || !/^\/mail\/u\/\d+\/?$/.test(location.pathname) || !document.querySelector('[role="main"], [role="navigation"]')) return false;
  if (location.hash === hash) { location.hash = "#settings/filters"; setTimeout(() => { location.hash = hash; }, 400); } // the same address again opens nothing
  else location.hash = hash;
  return true;
}
/* Is Google's window "Forwarding mail to <our address>, Proceed, Cancel" open? Then the red line goes on Proceed. */
async function googleAsks(s) {
  const tabs = await chrome.tabs.query({ url: "https://mail-settings.google.com/*" }).catch(() => []);
  for (const t of tabs) {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: alertPage, args: [{ key: "gm-proceed", kind: "gm-proceed", address: s.address }], injectImmediately: true }).catch(() => []);
    if (r?.result?.at === "form") return true;
  }
  return false;
}
/* Google's question about our address, once it reached our server: a link, or a code. Asked every 3 seconds. Only one that wasn't there before counts (`had`): the link of an address
   that was taken out again leads nowhere. By the link itself, never by the clock: this computer's and ours may differ. */
async function alertMail(s) {
  if (Date.now() - (s.looked || 0) < 3000) return "";
  s.looked = Date.now();
  const g = (await api("/api/alerts").catch(() => null))?.gmail;
  if (!g) return "";
  s.had ??= g.confirm || "";
  return g.confirm && g.confirm !== s.had ? g.confirm : "";
}
/* Everything here is done but Google's email: back to ApplyAlter, where "Connect Gmail" goes on from there. */
function alertLater(u, s) {
  s.later = true;
  s.end = "Finish later";
  return alertDone(u, s, "later");
}

/* ---- the links under the line that is worked on */
function alertLinks(u, s) {
  const out = [];
  const link = (label, fn) => out.push(jpLink(label, () => runPress(fn)));
  if (!u.login && s.list && s.n + 1 < s.list.length && s.phase !== "check" && s.phase !== "old" && (s.phase || s.site !== "linkedin")) link("Skip only this alert", () => alertNext(u, s, true));
  if (s.site === "linkedin" && s.wrong && !s.keep) link("Go on", () => { s.keep = true; return updateKeep(u); });
  if (s.site === "linkedin" && s.phase === "check" && u.late && !s.asIs) link("Leave it so", () => { s.asIs = true; return updateKeep(u); });
  if (s.site === "gmail" && !s.phase && u.late) link("Copy our address", async () => { await writeClipboard(s.address); toast("Copied"); });
  if (s.site === "gmail" && s.phase === "wait") link("Finish later", () => alertLater(u, s));
  if (u.login || !u.late) return out;
  link("Open it again", async () => { u.went = ""; s.oldAt = 0; await alertTo(u, s, {}); });
  if (s.list && s.phase !== "check" && (s.site !== "linkedin" || s.phase === "set")) link("It's done", () => alertNext(u, s));
  if (s.site === "gmail" && s.phase !== "wait") link("It's done", () => (s.phase === "filter" ? alertDone(u, s) : alertTo(u, s, { phase: !s.phase || s.phase === "add" ? "wait" : "filter", asked: s.asked || Date.now() })));
  return out;
}
const alertSkip = (u, s) => {
  if (s.site === "gmail" && ["wait", "code", "confirm"].includes(s.phase)) return alertLater(u, s); // our address is in there: it only waits
  if (s.list && s.phase !== "check") s.skipped = [...new Set([...(s.skipped || []), ...s.list.map((_, i) => i).filter((i) => i >= s.n && !(s.have || []).includes(i))])];
  return alertDone(u, s, s.made || s.have?.length ? "saved" : "skip"); // the whole line, as everywhere
};

/* ---- "Your job sites": how far each one is. The setup itself starts on the website, where its questions are (SetupSites). */
async function renderPortals(again) {
  const me = state.me;
  if (!again) mountView(h("div", { class: "jp pu" }, h("div", { class: "jp-bd" }, h("span", { class: "spinner", "aria-hidden": "true" }))));
  let a, done;
  try {
    [a, done] = await Promise.all([api("/api/alerts"), api("/api/setup")]);
  } catch (e) {
    return state.view === "portals" ? mountView(viewError(e, () => renderPortals())) : null;
  }
  if (state.view !== "portals" || state.me !== me) return;
  const sites = ["linkedin", "naukri", "indeed"].filter((s) => !done.answers || done.answers.accounts.includes(s));
  const one = (site) => {
    const x = a.sites?.[site] || {}, d = done.sites[site], bad = x.wrong || x.quiet, left = d.steps.filter((s) => !["saved", "right"].includes(s.status)).length;
    const sub = x.wrong ? `${x.wrong.out} of its last ${x.wrong.of} jobs were for other roles or cities` : x.quiet ? "No email for 7 days" : x.last ? `${x.week} ${x.week === 1 ? "job" : "jobs"} this week` : d.state === "done" ? "Set up" : d.state === "left" ? `${left} ${left === 1 ? "thing" : "things"} left` : "Not set up yet";
    return jpRow({ at: bad ? "bad" : d.state === "done" ? "ok" : "no", title: SITE_NAME[site], sub, end: bad ? jpLink("Fix it", (b) => act(b, "", async () => { const [here] = await ownTab(); await AA.startSetup(me, api, { only: site, here }); })) : null });
  };
  const g = a.gmail?.state, all = sites.every((s) => done.sites[s].state === "done");
  mountView(h("div", { class: "jp pu" }, h("div", { class: "jp-bd" }, ...jpH("Your job sites", "Your profile and job alerts on each site."),
    jpRows(...sites.map(one), a.address ? jpRow({ at: g === "working" || g === "on" ? "ok" : "no", title: "Gmail", sub: { working: "Connected", on: "Waiting for the first alert email", off: "Stopped" }[g] || "Sends only job-alert emails to your list" }) : null),
    a.address && ["working", "on"].includes(g) ? h("div", { class: "jp-links wrap" }, jpLink("Stop these emails", (b) => stopAlerts(b))) : null),
  jpDock(all ? jpBtn("Done", leavePortals) : jpBtn("Go on with the setup", async () => { await chrome.tabs.create({ url: `${state.baseUrl}/dashboard?setup=1` }); leavePortals(); }), "", all ? null : jpBtn("Later", leavePortals, { cls: "sec" }))));
}
/* Back to where it was opened from: the job's page, Home or Account. */
const leavePortals = () => setView(state.portalsFrom || "daily");
/* Stopping works at once on our side; the filter itself can only be deleted in Gmail. */
async function stopAlerts(btn) {
  if (!(await confirmModal({ title: "Stop these emails?", text: "We throw away what still comes. To end it in Gmail too: Settings, Filters, delete the one that forwards to ApplyAlter.", confirmText: "Stop", cancelText: "Keep" }))) return;
  await act(btn, "", () => api("/api/alerts/setup", { method: "POST", body: { part: "gmail", state: "off" } }));
  renderPortals(true);
}
/* Something is missing or wrong: asked on Home, one site at a time, at most once a week for each. */
const ALERT_ASKED = "applyalterAlertAsked"; // local storage: {"<user> <site>": day}
async function askAlerts() {
  const me = state.me;
  if (!me || gated(me) || !onHome() || globalThis.Swal?.isVisible() || (await updateKept())?.on) return;
  const a = await api("/api/alerts").catch(() => null);
  const asked = (await chrome.storage.local.get(ALERT_ASKED).catch(() => ({})))[ALERT_ASKED] || {};
  const site = ["linkedin", "naukri", "indeed"].find((s) => (a?.sites?.[s]?.wrong || a?.sites?.[s]?.quiet) && !((AA.daysSince(asked[`${me.id} ${s}`]) ?? 7) < 7)); // null = never asked
  if (!site || state.me !== me || !onHome()) return;
  const x = a.sites[site], name = SITE_NAME[site];
  await chrome.storage.local.set({ [ALERT_ASKED]: { ...asked, [`${me.id} ${site}`]: new Date().toISOString() } }).catch(() => {});
  const yes = await confirmModal(x.wrong
    ? { title: `Your ${name} alert sends other jobs`, text: `${x.wrong.out} of its last ${x.wrong.of} jobs were left out: another role, city or level. Fix it?`, confirmText: "Fix it", cancelText: "Not now" }
    : { title: `Nothing from ${name} for 7 days`, text: "Its alert may be off. Look at it?", confirmText: "Check it", cancelText: "Not now" });
  if (!yes) return;
  const [here] = await ownTab();
  await AA.startSetup(me, api, { only: site, here }).catch((e) => showErrorModal(userMessage(e)));
}

/* Runs in the sites' pages and their frames, about twice a second. {at: "login" | "page" | ...}; puts the red line, fills
   our words in once, and sees what the user pressed. The last press is always the user's: a switch, Delete, Save, Create, Activate, Next, Confirm.
   Only what comes before it, and changes nothing yet, is pressed here (`step`, as in profileStep). */
function alertPage({ resend, kind, key, auto, mine = [], plan = [], red, fix, role, place, years, email, address, from }) {
  if (!document.body || location.protocol === "chrome-extension:") return null;
  const norm = (x) => String(x || "").replace(/\s+/g, " ").trim();
  const low = (x) => norm(x).toLowerCase();
  /* Its words with a space between its parts: textContent alone makes "WeeklyEdit" of two of them. */
  const parts = (el) => { const out = [], w = document.createTreeWalker(el, 4); while (w.nextNode()) out.push(w.currentNode.data); return norm(out.join(" ")); };
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const host = location.hostname, path = location.pathname;
  if (window === top && ((/linkedin|naukri/.test(host) && (/^\/(login|authwall|checkpoint|uas|signup|nlogin)/i.test(path) || document.querySelector('form input[name="session_password"]'))) || /^secure\.indeed\./.test(host) || (host === "accounts.google.com" && /signin|identifier|challenge|ServiceLogin/i.test(path)))) return { at: "login" };
  const roots = [document];
  // never our own box: it hangs on <html>, is a "dialog" too and would be taken for the site's window
  const inside = (el) => el.shadowRoot || (globalThis.chrome?.dom?.openOrClosedShadowRoot && el instanceof HTMLElement && (el.parentElement !== document.documentElement || el === document.body) ? chrome.dom.openOrClosedShadowRoot(el) : null);
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll("*")) { const r = inside(el); if (r) roots.push(r); }
  const all = (sel, scope) => (scope ? [...scope.querySelectorAll(sel)] : roots.flatMap((r) => [...r.querySelectorAll(sel)])).filter((el) => el.tagName === "INPUT" && /checkbox|radio/.test(el.type) ? shown(el) || (el.parentElement && shown(el.parentElement)) : shown(el));
  const P = (window.applyalterAlerts ??= { lines: new Map() });
  if (P.key !== key) { P.frame?.remove(); for (const el of P.lines.keys()) el.style.outline = el.style.outlineOffset = ""; Object.assign(P, { key, lines: new Map(), pressed: 0, filled: 0, touched: false, btn: null, moved: false, ours: new Map() }); }
  const step = (name, el, wait = 3500) => {
    const o = P.ours.get(name) || { n: 0, at: 0 };
    if (o.n && Date.now() - o.at < wait) return "wait";
    if (o.n >= 2) return "green";
    P.ours.set(name, { n: o.n + 1, at: Date.now() });
    el.click();
    return "wait";
  };
  const LINE = "#ff3b30", RED = "#b3261e"; // one colour for "press here" on every site (user, 2027-01-02: red, not green)
  /* On Gmail a box of our own over the button, not a line on the button itself: Gmail wipes that (user, 2027-01-02). It lets every press through and goes by itself
     when nobody looks after it any more. */
  const frame = (el, color) => {
    let b = P.frame;
    if (!el) { b?.remove(); P.frame = null; clearInterval(P.follow); return; }
    if (!b?.isConnected) { b = P.frame = document.createElement("div"); b.setAttribute("aria-hidden", "true"); document.documentElement.append(b); }
    P.framed = el;
    P.seen = Date.now();
    const place = () => {
      const r = P.framed.getBoundingClientRect();
      if (Date.now() - P.seen > 3000 || !P.framed.isConnected) return frame(null);
      b.style.cssText = `all:initial;position:fixed;box-sizing:border-box;left:${r.left - 5}px;top:${r.top - 5}px;width:${r.width + 10}px;height:${r.height + 10}px;border:3px solid ${color};border-radius:999px;pointer-events:none;z-index:2147483000;display:${r.width ? "block" : "none"}`;
    };
    place();
    clearInterval(P.follow);
    if (P.frame) P.follow = setInterval(place, 100);
  };
  const line = (...pairs) => {
    if (host === "mail.google.com") { const [el, color] = pairs.find(([x]) => x) || []; if (el && !P.moved) { P.moved = true; el.scrollIntoView?.({ block: "center" }); } return frame(el, color); }
    const want = new Map(pairs.filter(([el]) => el));
    for (const el of P.lines.keys()) if (!want.has(el)) el.style.outline = el.style.outlineOffset = "";
    for (const [el, color] of want) if (P.lines.get(el) !== color || getComputedStyle(el).outlineStyle !== "solid") { el.style.setProperty("outline", `3px solid ${color}`, "important"); el.style.setProperty("outline-offset", "2px", "important"); } // Gmail hides or wipes a plain one
    P.lines = want;
    const first = pairs.find(([el]) => el)?.[0];
    if (first && !P.moved) { P.moved = true; first.scrollIntoView?.({ block: "center" }); }
  };
  P.hit = () => { P.pressed = Date.now(); try { sessionStorage.setItem(`aa-alert-${P.key}`, P.pressed); } catch { /* storage blocked */ } }; // kept in the tab: the site may answer with another page
  for (const r of roots) { // the user's own press
    if ((P.docs ??= new WeakSet()).has(r)) continue;
    P.docs.add(r);
    r.addEventListener("click", (e) => { if (P.btn && e.composedPath().includes(P.btn)) P.hit(); }, true);
    r.addEventListener("submit", (e) => { if (P.btn && e.target?.contains?.(P.btn)) P.hit(); }, true);
  }
  const PRESS = 'button, [role="button"], a, input[type="submit"], input[type="button"]';
  const says = (el) => low(el.textContent) || low(el.value) || low(el.getAttribute("aria-label"));
  const button = (rx, scope) => all(PRESS, scope).find((el) => rx.test(says(el)) || rx.test(low(el.getAttribute("aria-label"))));
  const words = (el) => {
    const by = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)?.textContent);
    const near = el.labels?.[0]?.textContent || el.closest("label")?.textContent || el.parentElement?.querySelector("label, legend")?.textContent || el.parentElement?.parentElement?.querySelector("label, legend")?.textContent;
    return low([el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), el.id, near, ...by].filter(Boolean).join(" "));
  };
  const put = (el, v) => {
    el.focus();
    Object.getOwnPropertyDescriptor(el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value").set.call(el, v);
    for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
  };
  const text = () => all("h1, h2, h3, p, span, div, li, td, label").filter((el) => !el.childElementCount);
  const spoken = (rx) => text().some((el) => rx.test(low(el.textContent)));
  const covered = (el) => {
    if (!el || window !== top) return false;
    const r = el.getBoundingClientRect(), over = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
    return !!over && over.parentElement === document.documentElement && over !== document.body; // our box hangs on <html>
  };
  const loading = document.readyState === "loading";

  if (kind === "list") { // LinkedIn's own list of job alerts
    /* Only what stands under the title "Job alerts" is an alert. LinkedIn opens its Jobs page for this address (the user's LinkedIn, 2027-01-02): a job
       there was taken for an old alert, "Delete the one with the red line". The list is behind Preferences, Job alerts (its help, a1420165). */
    const dialog = all('[role="dialog"], dialog').pop();
    const TITLE = /^(manage )?(your )?job alerts( \(?\d+\)?)?$/;
    const titled = (el) => TITLE.test(low(el.getAttribute("aria-label"))) || [...el.querySelectorAll("*")].some((x) => TITLE.test(low(x.textContent)) && !x.closest('a, button, [role="button"], [role="menuitem"]') && shown(x));
    const main = document.querySelector("main") || document.body;
    const scope = all('[role="dialog"], dialog').filter(titled).pop() || (all("h1, h2").some((h) => TITLE.test(low(h.textContent)) && main.contains(h) && !h.closest("section, article, aside")) ? main : null);
    const none = !loading && spoken(/\b(no|any) ((saved|active|job) )*alerts?|haven.t (set|created)/);
    const del = red && dialog && dialog !== scope && button(/^delete\b/, dialog); // the window behind the pencil, and its "Are you sure?"
    if (del) { line([del, RED]); return { at: "edit", items: [] }; }
    if (!scope && !(fix && dialog)) {
      if (dialog) { line(); return { at: "page", empty: false, opening: true, press: "", items: [] }; } // another window is open: nothing is pressed behind it
      if (none || loading) { line(); return { at: "page", empty: none, items: [] }; }
      const way = (rx) => all(`${PRESS}, [role="menuitem"], summary`).find((el) => rx.test(low(parts(el))) || rx.test(low(el.getAttribute("aria-label"))));
      const item = way(/^(manage )?(your )?job alerts\b.{0,60}$/), menu = item || way(/^(job )?preferences$/);
      const turn = menu ? step(item ? "alerts" : "menu", menu, 2500) : "";
      line([turn === "green" ? menu : null, LINE]);
      return { at: "page", empty: false, opening: !!menu, press: turn === "green" ? (item ? "Job alerts" : "Preferences") : "", items: [] };
    }
    if (fix && dialog) {
      const pick = (rx) => all('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], [role="switch"]', dialog).find((el) => rx.test(words(el)) || rx.test(says(el)));
      const daily = pick(/\bdaily\b/), mail = pick(/\bemail\b/);
      const on = (el) => !el || el.checked === true || el.getAttribute("aria-checked") === "true";
      const save = button(/^(save|done|apply)\b/, dialog);
      const box = (el) => el && (el.labels?.[0] || el.closest("label") || el);
      if (daily || (mail && dialog !== scope)) { // in the list itself a switch is an alert, never a choice to make
        if (save) for (const [n, el] of [["daily", daily], ["mail", mail]]) if (!on(el)) step(n, el); // without a Save the choice itself is the last press
        line([on(daily) ? null : box(daily), LINE], [on(mail) ? null : box(mail), LINE], [save, LINE]);
        return { at: "manage", save: !!save, covered: covered(save) };
      }
    }
    /* A row = the biggest box around its words and its buttons that is still about one alert. LinkedIn's class names say nothing. */
    const CONTROL = `${PRESS}, [role="switch"], input`, OWN = /^(edit|delete|manage|remove|more|on|off|daily|weekly|done|close|dismiss|back|cancel|save)\b/i;
    const meaty = (el) => { const t = parts(el); return t.length > 4 && !OWN.test(t) && (el.matches(CONTROL) || !!el.querySelector(CONTROL)); };
    const cards = new Set();
    for (const c of scope ? all(CONTROL, scope) : []) {
      if (/^(done|close|dismiss|back|cancel|save|learn more|create|see|show)\b/.test(says(c)) || /^(done|close|dismiss|back)\b/.test(low(c.getAttribute("aria-label")))) continue;
      let el = c;
      while (el.parentElement && el.parentElement !== scope && scope.contains(el.parentElement) && !titled(el.parentElement) && [...el.parentElement.children].filter(meaty).length < 2) el = el.parentElement;
      const t = parts(el);
      if (meaty(el) && t.length < 400 && !el.closest("nav, header, footer")) cards.add(el);
    }
    const about = (el) => /\b(daily|weekly)\b|\b(email|notification)s?\b|alert (is )?(on|off)/.test(low(parts(el))) || all(PRESS, el).some((b) => /\b(edit|delete|remove)\b/.test(`${says(b)} ${low(b.getAttribute("aria-label"))}`));
    const items = [...cards].filter((el) => about(el) && ![...cards].some((x) => x !== el && el.contains(x))).map((el) => {
      const title = [...el.querySelectorAll("*")].filter((x) => !x.childElementCount).map((x) => norm(x.textContent)).find((x) => x.length > 2 && !OWN.test(x)) || "";
      return { el, title, all: low(parts(el)) };
    }).filter((x) => x.title && !/^top job picks/i.test(x.title)); // LinkedIn's own switch under the list, not an alert
    const FILLER = /^(developer|engineer|manager|executive|specialist|associate|senior|junior|sr|jr|lead|jobs?|in|and|the|for|of|near|india|remote)$/;
    const tokens = (t) => low(t).match(/[a-z0-9+#.]{2,}/g) || [];
    const telling = (t) => { const w = tokens(t), own = w.filter((x) => !FILLER.test(x)); return own.length ? own : w; };
    /* Wrong = a job title that has nothing to do with the roles. A company's name ("Viseven") is never wrong, and "web" or "software" alone isn't for a developer. */
    const JOB = /\b(developer|engineer|manager|executive|specialist|associate|analyst|designer|operator|intern|consultant|architect|accountant|nurse|teacher|administrator|assistant|officer|tester|writer|recruiter|driver|clerk|entry|sales|marketing)s?\b/i;
    const BROAD = /^(web|software|full|stack|fullstack|front|back|end|frontend|backend|front-end|back-end|it|application|app)$/, coder = plan.some((a) => /\b(developer|engineer|programmer)\b/i.test(a.role));
    for (const x of items) {
      const has = new Set(tokens(x.title));
      x.our = plan.findIndex((a) => tokens(a.role).every((w) => has.has(w)) && (a.remote ? /\bremote\b/.test(x.all) : !/\bremote\b/.test(x.all) && x.all.includes(low(a.place).split(",")[0])));
      x.wrong = x.our < 0 && plan.length > 0 && JOB.test(x.title) && !(coder && telling(x.title).every((w) => BROAD.test(w))) && !plan.some((a) => telling(a.role).some((w) => has.has(w)));
      x.weekly = /\bweekly\b/.test(x.all) && !/\bdaily\b/.test(x.all);
      x.noEmail = /\bnotifications?\b/.test(x.all) && !/\bemail\b/.test(x.all);
    }
    const repair = fix && items.find((x) => x.our >= 0 && (x.weekly || x.noEmail));
    const edit = repair && all(PRESS, repair.el).find((b) => /^(edit|manage|more|options?)\b/.test(says(b)) || /\b(edit|manage|more|options?)\b/.test(low(b.getAttribute("aria-label"))));
    const turn = edit && !/delete|remove/.test(`${says(edit)} ${low(edit.getAttribute("aria-label"))}`) ? step(`edit-${repair.title}`, edit, 5000) : "green";
    line(...(red ? items.filter((x) => x.wrong).map((x) => [x.el, RED]) : []), ...(repair && turn === "green" ? [[edit || repair.el, LINE]] : []));
    return { at: scope ? "list" : "page", empty: !items.length && none, items: items.map(({ title, our, wrong, weekly, noEmail }) => ({ title, our, wrong, weekly, noEmail })) };
  }

  if (kind === "set") { // the switch on a LinkedIn search
    const SWITCH = '[role="switch"], input[type="checkbox"], button[aria-pressed], button[aria-checked]'; // another one in the same box = those words aren't about this one
    const near = (el) => { let c = el; for (let i = 0; i < 4 && c.parentElement; i++) { if (c.querySelectorAll(SWITCH).length > 1) return ""; const t = parts(c); if (/alert/i.test(t) && t.length < 160) return low(t); c = c.parentElement; } return ""; };
    const on = (el) => el.checked === true || ["aria-checked", "aria-pressed"].some((a) => el.getAttribute(a) === "true") || /alert (is )?(on|set|created)\b/.test(low(el.getAttribute("aria-label")));
    /* The place LinkedIn really searches stands beside "26 results" as a button. */
    const SAME = [["bengaluru", "bangalore"], ["gurugram", "gurgaon"], ["delhi", "ncr"], ["mysuru", "mysore"], ["kochi", "cochin"], ["thiruvananthapuram", "trivandrum"], ["mumbai", "thane"]];
    const count = text().find((el) => /^[\d,.]+\+? results?$/.test(low(el.textContent)));
    let there = null;
    for (let c = count?.parentElement, i = 0; c && i < 4 && !there; c = c.parentElement, i++) there = all(PRESS, c).find((b) => { const t = parts(b); return t.length > 2 && t.length < 60 && !/alert|promoted|help|learn|filter|result|sort|job/i.test(t); });
    const want = low(place).split(",")[0], names = [want, ...SAME.filter((g) => g.some((w) => want.includes(w))).flat()];
    if (want && there && !names.some((w) => low(parts(there)).includes(w))) { P.btn = null; line([there, LINE]); return { at: "set", on: false, elsewhere: parts(there), covered: covered(there) }; }
    /* Its words first ("This job search alert is on"), then the switch beside them, however deep LinkedIn put it. */
    const TOGGLE = `${SWITCH}, [role="checkbox"], [aria-checked]`, STATE = /\balert (is )?(on|off)\b|^(set|get|create|turn on)\b.{0,40}\balerts?\b/;
    const label = text().find((el) => STATE.test(low(el.textContent)) && !el.closest(PRESS) && !el.closest('[role="dialog"]'));
    let beside = null;
    for (let c = label, i = 0; c && i < 8 && !beside; c = c.parentElement, i++) { const t = c.querySelectorAll(TOGGLE); if (t.length > 1) break; beside = t[0] || null; }
    const made = label && /\balert (is )?on\b/.test(low(label.textContent));
    const told = all("p, span, div").some((el) => { const t = parts(el); return t.length < 90 && /job alert (was |has been |is )?(created|set)\b/i.test(t); });
    if (made || told) { P.btn = null; line(); return { at: "set", on: true, covered: false }; }
    const found = beside || all(SWITCH).find((el) => !el.closest('[role="dialog"]') && (/alert/.test(words(el)) || /alert/.test(near(el)))) || button(/^(set|create|turn on)( a| this)?( job)? alert/);
    if (!found && label) { line([label.parentElement, LINE]); return { at: "set", on: false, covered: covered(label) }; }
    if (!found) return spoken(/job alert (was |is )?(created|on|set)/) ? { at: "set", on: true } : { at: "page" };
    P.btn = found;
    const yes = on(found) || (P.pressed && spoken(/job alert (was |is )?(created|on|set)/));
    /* The line goes around the switch itself (user, 2027-01-02). Not its label: LinkedIn's is empty and has no size; the box it stands in has. */
    const named = found.labels?.[0], box = found.tagName === "INPUT" ? (named && low(named.textContent) ? named : found.parentElement === named ? named.parentElement : found.parentElement) : found;
    line([yes ? null : box, LINE]);
    return { at: "set", on: !!yes, covered: !yes && covered(box) };
  }

  if (kind === "naukri") {
    const fields = all('input, textarea, select').filter((el) => !el.disabled && !/hidden|checkbox|radio|submit|button|password/.test(el.type || "") && !el.closest('header, nav, [role="search"]'));
    const at = (rx, not) => fields.find((el) => rx.test(words(el)) && !(not && not.test(words(el))));
    const keys = at(/keyword|skill|designation|role/), locs = at(/location|city/), exp = at(/experience/), name = at(/name (of|your|this)|alert name|name.*alert/), mail = at(/e-?mail/);
    const form = keys?.closest("form"); // the site's menu has a link "Create Free Job Alert" too: only the button of this form (the real page, 2027-01-02)
    const save = button(/^(create|save|submit|set)( (my|a|this))?( free)?( custom)?( job)?( alert)?s?$/, form) || button(/create (job )?alert/, form);
    /* Five alerts are all it gives (the real page, 2027-01-02): the new one only exists once an old one is replaced. Which one is theirs to say. */
    if (!keys && spoken(/already created \d+ job alerts?|need to replace an existing alert/)) {
      const rows = all("a, button").filter((el) => /^replace( alert)?$/.test(says(el))), ours = (el) => mine.some((x) => low(el.closest("tr, li")?.textContent).startsWith(low(x)));
      line(...rows.filter((el) => !ours(el)).map((el) => [el, LINE]));
      for (const el of rows) if (!el.dataset.aaSeen) { el.dataset.aaSeen = "1"; el.addEventListener("click", () => P.hit(), true); }
      return { at: "full" };
    }
    let sent = 0;
    try { sent = +sessionStorage.getItem(`aa-alert-${key}`) || 0; } catch { /* storage blocked */ }
    if (!keys && !loading && sent && Date.now() - sent < 600_000) return { at: "saved" };
    if (P.pressed && Date.now() - P.pressed > 700 && (!keys || spoken(/(alert|agent).{0,40}(created|saved|success)|success/))) return { at: "saved" };
    if (!P.pressed && P.filled && spoken(/alert (has been |was )?(successfully )?(created|saved)/)) return { at: "saved" };
    if (!keys || !save) return { at: "page" };
    if (!P.filled) {
      P.filled = Date.now();
      put(keys, role);
      if (locs) put(locs, place);
      if (name) put(name, `${role} jobs`.slice(0, 50));
      if (mail && !mail.value && email) put(mail, email);
      if (exp && typeof years === "number") {
        const y = Math.floor(years);
        P.want = y;
        if (exp.tagName === "SELECT") { const o = [...exp.options].find((x) => new RegExp(`^\\s*${y}(\\D|$)`).test(x.textContent)); if (o) put(exp, o.value); } else if (!exp.readOnly) put(exp, String(y));
      }
    }
    /* Work experience opens a list on a click; it can't be typed in. */
    if (exp?.readOnly && P.want !== undefined && !exp.value.trim() && Date.now() - P.filled < 15_000) {
      const list = exp.closest('.singleDD, .ddwn, [id*="exp" i]:not(input)') || exp.parentElement.parentElement;
      const hit = [...list.querySelectorAll("li, a, option")].find((x) => !x.querySelector("li, a") && new RegExp(`^${P.want}( ?years?| ?yrs?)?$`, "i").test(norm(x.textContent)));
      // its lines come with the page's own script, seconds after the form; once there they can be chosen also while the list is closed
      if (hit) step("exp-pick", hit, 900); else if (Date.now() - P.filled > 2000) step("exp-open", exp, 4000);
      line();
      return { at: "form", filled: false };
    }
    /* What the form demands and is still empty comes before its button. */
    const need = fields.find((el) => form?.contains(el) && !el.value.trim() && (el.required || /^required/.test(el.getAttribute("rel") || "")));
    P.btn = save;
    line([need || save, LINE]);
    return { at: "form", filled: true, ...(need ? { need: norm(need.labels?.[0]?.textContent || need.placeholder) } : {}), covered: covered(need || save) };
  }

  if (kind === "indeed") {
    const mail = all('input[type="email"], input[name*="email" i], input[id*="email" i]')[0];
    const save = button(/^activate( job alert)?$|^(get|create|set)( an| a)?( new)?( email| job)* (alerts?|updates?)$|get new jobs|be the first to see/);
    if ((P.pressed && Date.now() - P.pressed > 700 && (!save || spoken(/alert.{0,40}(created|activated|active|on)|check your (email|inbox)|you.ll (get|receive)/))) || (!save && spoken(/job alert (is )?(created|activated|active)/))) return { at: "saved" };
    if (!save) return { at: "page" };
    if (mail && !mail.value && email && !P.filled) { P.filled = Date.now(); put(mail, email); }
    P.btn = save;
    if (mail && !P.hears) { P.hears = true; mail.addEventListener("input", (e) => { if (e.isTrusted) P.touched = true; }); }
    const filled = /^activate( job alert)?$/i.test(norm(save.textContent)) && (!mail || /@/.test(mail.value));
    if (auto && filled && !P.touched) { line(); if (!P.moved) { P.moved = true; save.scrollIntoView?.({ block: "center" }); } } else line([save, LINE]);
    return { at: "form", filled, ...(P.touched ? { touched: true } : {}), covered: covered(save) };
  }

  if (kind === "gm-add") {
    const dialog = all('[role="dialog"], [role="alertdialog"]').pop();
    const field = dialog && all("input", dialog).find((el) => /^(text|email|)$/.test(el.getAttribute("type") || ""));
    if (field) {
      if (!P.filled) { P.filled = Date.now(); put(field, address); }
      P.btn = button(/^next$/, dialog) || null;
      line([P.btn, LINE]);
      return { at: "form", pressed: !!P.pressed, covered: covered(P.btn) };
    }
    /* "A confirmation link has been sent to ...", OK (the real one, 2027-01-02): only closes the message, so pressed by us (user); not taken = the red box. */
    const ok = dialog && low(dialog.textContent).includes(low(address)) && /\bsent\b/.test(low(dialog.textContent)) && button(/^ok$/, dialog);
    if (ok) {
      P.sent = true;
      P.btn = null;
      const theirs = step("ok", ok, 1200) === "green";
      line([theirs ? ok : null, LINE]);
      return { at: "sent", theirs, covered: theirs && covered(ok) };
    }
    if (!/#settings\/fwdandpop/.test(location.hash)) return { at: "page", pressed: !!P.pressed };
    const has = (el) => low(el.textContent).includes(low(address));
    const mine = all("td, div, span, p, b, strong, label, option").filter((el) => has(el) && ![...el.children].some(has)); // the smallest part with it: Gmail writes "Verify <address> Re-send email" in one line
    if (mine.length && (!P.pressed || P.sent)) { // it was added before; Gmail shows a box for the code while it isn't confirmed
      const wait = !!button(/^verify$/) || mine.some((el) => /verify|pending|not verified/.test(low(el.closest("tr, td, div")?.textContent)));
      const more = resend && wait && all("button, a, span, [role='link'], [role='button']").find((el) => /^re-?send( the)? email$/.test(low(el.textContent)));
      if (more) step("resend", more, 999_999);
      line();
      return { at: "there", pending: wait };
    }
    const add = button(/^add a forwarding address$/);
    const mineToo = add && !P.pressed && step("add", add, 5000) === "green"; // only opens the window the address goes in
    if (mineToo) line([add, LINE]);
    /* Some Gmails (the real one, 2027-01-02) have no such button, only "Forward a copy of incoming mail to" with an empty box. That one forwards EVERY mail: never
       filled in, never chosen, never advised. */
    const everything = !add && !P.pressed && all('input[type="radio"]').some((el) => { let c = el.parentElement; for (let i = 0; c && i < 4; i++, c = c.parentElement) if (/forward a copy of incoming mail to/.test(low(c.textContent))) return true; return false; });
    return { at: "page", pressed: !!P.pressed, ...(everything ? { everything: true } : {}), ...(mineToo ? { add: true, covered: covered(add) } : {}) };
  }

  if (kind === "gm-list") { // Gmail's list of filters: "Matches: from:(...) Do this: Forward to ..."
    line();
    if (!/#settings\/filters/.test(location.hash) || !spoken(/^(create a new filter|the following filters are applied)/)) return { at: "page" };
    const has = (el) => low(el.textContent).includes(`forward to ${low(address)}`);
    return { at: all("td, div, span, li").some(has) ? "have" : "none" };
  }

  if (kind === "gm-proceed") {
    const go = low(document.body?.textContent).includes(low(address)) ? button(/^proceed$/) : null;
    P.btn = go || null;
    line([go, LINE]);
    return { at: go ? "form" : "page" };
  }

  if (kind === "gm-confirm") {
    if (spoken(/has been (confirmed|verified)|may now forward|confirmation success|is (now )?(confirmed|verified)/) || (P.pressed && Date.now() - P.pressed > 1500)) return { at: "saved" };
    P.btn = button(/^confirm$/) || null;
    line([P.btn, LINE]);
    return { at: P.btn ? "form" : "page", covered: covered(P.btn) };
  }

  if (kind === "gm-filter") {
    /* Gmail can keep an old window of this in the page, unseen: the one that really stands on the screen counts (the red line was missing on the real one, 2027-01-02). */
    const makes = all(PRESS).filter((el) => /^create filter$/.test(says(el)) || /^create filter$/.test(low(el.getAttribute("aria-label"))));
    const onTop = (el) => { const r = el.getBoundingClientRect(), o = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2); return !!o && (el.contains(o) || o.contains(el)) && o !== document.body && o !== document.documentElement; };
    const create = makes.find(onTop) || makes.at(-1);
    const ticks = all('input[type="checkbox"], [role="checkbox"]');
    const forward = ticks.find((el) => /forward it/.test(words(el)) || /forward it/.test(low(el.closest("div, tr")?.textContent).slice(0, 80)));
    if (P.final && P.pressed && !create && !forward) return { at: "saved" };
    if (forward) {
      const on = () => forward.checked === true || forward.getAttribute("aria-checked") === "true";
      if (P.btn !== create) { P.btn = create || null; P.pressed = 0; }
      const row = forward.closest("tr, div");
      let place = row, typed = null; // some Gmails have a list of known addresses here, others a box to type one in (2027-01-02)
      for (let i = 0; place && !typed && i < 3 && place.querySelectorAll('input[type="checkbox"]').length < 2; i++, place = place.parentElement) typed = place.querySelector('input[type="text"], input[type="email"], input:not([type])');
      /* No address known yet (the real window, 2027-01-02): "Forward it" is greyed out and "Add forwarding address" stands beside it. That one first. */
      const adding = !typed && button(/^add (a )?forwarding address$/);
      if (adding) {
        if (P.btn !== adding) { P.btn = adding; P.pressed = 0; }
        line([adding, LINE]);
        return P.pressed ? { at: "adding" } : { at: "form", add: true, covered: covered(adding) };
      }
      if (!on()) step("forward", forward, 2000); // a tick in a window nothing is saved from yet
      if (typed && on() && !P.typed) { P.typed = Date.now(); put(typed, address); }
      const chosen = typed ? low(typed.value) === low(address) : low(row?.parentElement?.textContent || row?.textContent).includes(low(address));
      P.final = on();
      line(on() ? [create, LINE] : [forward.labels?.[0] || forward.parentElement, LINE]); // one after the other
      return { at: "form", ticked: on(), address: chosen, covered: covered(create) };
    }
    if (P.pressed && P.btn && /^add (a )?forwarding address$/.test(says(P.btn))) { line(); return { at: "adding" }; } // Gmail goes on with the address, wherever that is
    if (!create) { // it was open and is gone, with nothing after it: opened again
      if (!P.filled) return { at: "page" };
      P.gone ||= Date.now();
      if (Date.now() - P.gone < 3000) return { at: "page" };
      Object.assign(P, { filled: 0, gone: 0, btn: null, pressed: 0 });
      return { at: "page", closed: true };
    }
    P.gone = 0;
    const box = create.closest('[role="dialog"], form') || document;
    const field = all("input", box).find((el) => /\bfrom\b/.test(words(el)));
    if (field && !P.filled) { P.filled = Date.now(); if (low(field.value) !== low(from)) put(field, from); }
    /* Theirs, at once: the real Gmail takes no press of ours here (mouse, click: 2027-01-02), trying only cost three seconds. */
    if (Date.now() - P.filled < 200) return { at: "page", add: true };
    P.btn = create;
    line([create, LINE]);
    return { at: "search", covered: covered(create) };
  }
  return { at: "page" };
}
