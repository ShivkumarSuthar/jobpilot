/* Job alerts (user, 2026-12-31, pictures dist/redesign/alert-*.png): a part of the run in profile.js. On each site, right after
   its profile, the alerts are made that will email the user their jobs: LinkedIn (old wrong ones out, one switched on for each role
   and place, daily and by email, then LinkedIn's own list is read to see that they are there), Naukri, Indeed. Last, once: Gmail
   sends only these emails on to us (a filter on the alert senders), so the jobs come to the list by themselves.
   The roles, cities and years are the ones the user typed in the setup, never the resume's (agent/alerts.py plan).
   Every switch, Delete, Create and Confirm is the user's press; we open, fill and put the green line. In Gmail only the settings
   and the filter window are looked at, never the inbox. Plain script after profile.js.
   These pages are written from memory and from the sites' help pages, NOT checked on the real sites: what isn't found can be done by
   hand ("It's done"), and nothing is called working before the first email really came (server: setup_status). */
const ALERT_LATE_MS = 12_000;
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
  await alertNote(s, status === "skip" ? "skip" : "on");
  return updateNext(u, s, status);
}
/* One look. As updateTick: false = another page is loading. */
async function alertTick(u, s, waited) {
  u.late = waited > ALERT_LATE_MS;
  const go = (key, url) => updateGo(u, key, url);
  const see = async (args) => {
    const r = await alertLook(u, { key: u.went, ...args });
    if (r?.at === "login") { u.login = true; u.words = `Log in to ${SITE_NAME[s.site]} first`; return null; }
    if (u.login && r) { u.login = false; u.went = ""; return null; } // logged in just now: back to where we were
    if (r?.covered && !u.aside) { u.aside = true; chrome.tabs.sendMessage(u.tabId, { type: "applyalter-box-side", left: true }, { frameId: 0 }).catch(() => {}); }
    return r;
  };
  return { linkedin: linkedInAlerts, naukri: naukriAlerts, indeed: indeedAlerts, gmail: gmailConnect }[s.site](u, s, { waited, go, see });
}

/* ---- LinkedIn: old (wrong ones out) -> set (switch each on) -> check (daily, email, all there) */
async function linkedInAlerts(u, s, { waited, go, see }) {
  const a = s.list[s.n];
  if (!s.phase || s.phase === "old") {
    if (!(await go("li-old", AA.alertUrl.list()))) return false;
    const r = await see({ kind: "list", plan: s.list, red: !s.keep });
    if (u.login) return true;
    const wrong = (r?.items || []).filter((x) => x.wrong).length;
    if (wrong && !s.keep) {
      s.wrong = wrong;
      u.late = false;
      u.words = `Delete the ${wrong === 1 ? "one" : wrong} with the red line`;
      return true;
    }
    if (!r?.items?.length && !r?.empty && !s.wrong && waited < 8000) { u.words = "Looking at your old alerts…"; return true; }
    const have = (r?.items || []).map((x) => x.our).filter((i) => i >= 0);
    s.have = [...new Set(have)];
    const n = s.list.findIndex((_, i) => !s.have.includes(i));
    return alertTo(u, s, n < 0 ? { phase: "check", wrong: 0 } : { phase: "set", n, wrong: 0 });
  }
  if (s.phase === "set") {
    if (!(await go(`li-set-${s.n}`, AA.alertUrl.linkedin(a, a.years)))) return false;
    const r = await see({ kind: "set" });
    if (u.login) return true;
    u.words = `${alertWords(a)}: ${r?.at === "set" ? "switch on the alert" : waited > ALERT_LATE_MS ? "switch on “Set alert” on the page" : "opening…"}`;
    if (!r?.on) return true;
    u.words = "Alert is on";
    renderUpdate();
    await sleep(1500); // LinkedIn saves it
    return updateOn(u) && alertNext(u, s);
  }
  if (!(await go(`li-check-${s.tries || 0}`, AA.alertUrl.list()))) return false;
  const r = await see({ kind: "list", plan: s.list, fix: true });
  if (u.login) return true;
  if (r?.at === "manage") { u.late = false; u.words = "Choose Daily and Email, then Save"; return true; }
  const ours = (r?.items || []).filter((x) => x.our >= 0);
  if (!ours.length) {
    if (waited < ALERT_LATE_MS) { u.words = "Checking LinkedIn's own list…"; return true; }
    s.end = "Not checked on LinkedIn's list"; // it can't be read: no false "all right"
    return alertDone(u, s);
  }
  const bad = ours.filter((x) => x.weekly || x.noEmail);
  if (bad.length && !s.asIs) { u.late = waited > 30_000; u.words = `${bad[0].title}: press the green line, then Daily and Email`; return true; }
  const there = new Set(ours.map((x) => x.our));
  const missing = s.list.findIndex((_, i) => !there.has(i) && !(s.skipped || []).includes(i));
  if (missing >= 0 && !s.tries) return alertTo(u, s, { phase: "set", n: missing, tries: 1, have: [...there] });
  s.ready = there.size;
  u.words = there.size === 1 ? "It is right" : `All ${there.size} are right`;
  renderUpdate();
  await sleep(1200);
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
  const r = await see({ kind: "naukri", role: a.role, place: a.place, years: a.years, email: gmailOf(state.me.email) });
  if (u.login) return true;
  if (r?.at === "saved") return alertNext(u, s);
  u.words = `${a.role}: ${r?.at === "form" ? (r.filled ? "press the green button" : "filling it in…") : waited > ALERT_LATE_MS ? "open “Create job alert” on the page" : "opening…"}`;
  if (r?.at === "form") u.late = waited > 30_000;
  return true;
}
/* ---- Indeed: the alert hangs on a search */
async function indeedAlerts(u, s, { waited, go, see }) {
  const a = s.list[s.n];
  if (!(await go(`in-${s.n}`, AA.alertUrl.indeed(a)))) return false;
  const r = await see({ kind: "indeed", email: gmailOf(state.me.email) });
  if (u.login) return true;
  if (r?.at === "saved") return alertNext(u, s);
  u.words = `${alertWords(a)}: ${r?.at === "form" ? "press the green button" : waited > ALERT_LATE_MS ? "find “Get new jobs by email” on the page" : "opening…"}`;
  if (r?.at === "form") u.late = waited > 30_000;
  return true;
}

/* ---- Gmail: add (our address) -> wait (Google's email to us) -> confirm -> filter */
async function gmailConnect(u, s, { waited, go, see }) {
  const wanted = (link) => /^https:\/\/mail(-settings)?\.google\.com\/mail\//.test(link || "");
  if (!s.phase || s.phase === "add") {
    if (!(await go("gm-add", AA.alertUrl.gmail(s.email)))) return false;
    const r = await see({ kind: "gm-add", address: s.address });
    if (u.login) return true;
    if (r?.at === "there") return alertTo(u, s, { phase: r.pending ? "wait" : "filter", asked: Date.now() });
    if (r?.pressed) s.asked ||= Date.now();
    u.words = r?.at === "form" ? "Press Next, then Proceed in Google's window" : s.asked ? "Press Proceed in Google's window" : waited > ALERT_LATE_MS ? "Press “Add a forwarding address” and paste ours" : "Opening Gmail's settings…";
    if (s.asked) { // Google's email to us says that the user went through with it
      const g = await alertMail(s);
      if (g) return alertTo(u, s, { phase: "wait" });
      u.late = Date.now() - s.asked > ALERT_LATE_MS;
    }
    return true;
  }
  if (s.phase === "wait") {
    const g = await alertMail(s);
    if (!g) { u.words = "Waiting for Google's email. It comes to us, usually within a minute"; u.late = waited > 60_000; return true; }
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
    if (r?.at === "saved") return alertTo(u, s, { phase: "filter" });
    u.words = r?.at === "form" ? "Press Confirm" : waited > ALERT_LATE_MS ? "Press Confirm on the page" : "Opening Google's link…";
    return true;
  }
  if (!(await go("gm-filter", AA.alertUrl.filter(s.email, s.from)))) return false;
  const r = await see({ kind: "gm-filter", from: s.from, address: s.address });
  if (u.login) return true;
  if (r?.at === "saved") {
    s.end = "Jobs come with the next alert email";
    return alertDone(u, s);
  }
  u.words = r?.at === "search" ? "Press Create filter" : r?.at === "form" ? (r.ticked ? (r.address ? "Press Create filter" : "Choose our address beside “Forward it to”, then Create filter") : "Tick “Forward it to”, then Create filter") : "Opening the filter…";
  if (["search", "form"].includes(r?.at)) u.late = waited > 45_000;
  return true;
}
/* Google's question about our address, once it reached our server: a link, or a code. Asked every 3 seconds. */
async function alertMail(s) {
  if (Date.now() - (s.looked || 0) < 3000) return "";
  s.looked = Date.now();
  const g = (await api("/api/alerts").catch(() => null))?.gmail;
  return g?.confirm && Date.parse(g.asked_at) > s.asked - 30 * 60_000 ? g.confirm : "";
}

/* ---- the links under the line that is worked on */
function alertLinks(u, s) {
  const out = [];
  const link = (label, fn) => out.push(jpLink(label, (b) => act(b, "", fn)));
  if (s.site === "linkedin" && s.wrong && !s.keep) link("Keep them", () => { s.keep = true; return updateKeep(u); });
  if (s.site === "linkedin" && s.phase === "check" && u.late && !s.asIs) link("Leave it so", () => { s.asIs = true; return updateKeep(u); });
  if (s.site === "gmail" && !s.phase && u.late) link("Copy our address", async () => { await writeClipboard(s.address); toast("Copied"); });
  if (u.login || !u.late) return out;
  link("Open it again", async () => { u.went = ""; await alertTo(u, s, {}); });
  if (s.list && s.phase !== "check") link("It's done", () => alertNext(u, s));
  if (s.site === "gmail" && s.phase !== "wait") link("It's done", () => (s.phase === "filter" ? alertDone(u, s) : alertTo(u, s, { phase: !s.phase || s.phase === "add" ? "wait" : "filter", asked: s.asked || Date.now() })));
  return out;
}
const alertSkip = (u, s) => (s.list && !["check", "old", ""].includes(s.phase || (s.site === "linkedin" ? "" : "set")) ? alertNext(u, s, true) : alertDone(u, s, s.made || s.have?.length ? "saved" : "skip"));

/* ---- the screen before it: what will be set up, one press. After the setup's details, and from Account. */
async function renderPortals(again) {
  const me = state.me;
  if (!again) mountView(h("div", { class: "jp pu" }, h("div", { class: "jp-bd" }, h("span", { class: "spinner", "aria-hidden": "true" }))));
  let a, what;
  try {
    [a, what] = await Promise.all([api("/api/alerts"), AA.setupWhat(me, api)]);
  } catch (e) {
    return state.view === "portals" ? mountView(viewError(e, () => renderPortals())) : null;
  }
  if (state.view !== "portals" || state.me !== me) return;
  if (!AA.setupAny(what) && !Object.values(a.sites || {}).some((x) => x.state === "on")) return leavePortals();
  const of = (site) => a.sites?.[site] || {};
  const why = (site) => { const x = of(site); return x.wrong ? `${x.wrong.out} of its last ${x.wrong.of} jobs were for other roles or cities` : x.quiet ? "No email for 7 days" : x.last ? `${x.week} ${x.week === 1 ? "job" : "jobs"} this week` : x.state === "on" ? "Alerts are on" : x.state === "skip" ? "Skipped" : ""; };
  const one = (site, parts) => {
    const on = of(site).state === "on", bad = of(site).wrong || of(site).quiet;
    const todo = what.alerts?.[site]?.length;
    if (!parts && !todo && !on) return null;
    return jpRow({ at: on && !bad && !parts ? "ok" : bad ? "bad" : "no", title: SITE_NAME[site], sub: [parts, on || bad ? why(site) : todo ? `${todo} job ${todo === 1 ? "alert" : "alerts"}` : ""].filter(Boolean).join(", "),
      end: on || bad ? jpLink(bad ? "Fix it" : "Check", (b) => act(b, "", async () => { const [here] = await ownTab(); await AA.startSetup(me, api, { only: site, here }); })) : null });
  };
  const g = a.gmail?.state;
  const roles = a.plan?.roles || [];
  const where = [...(a.plan?.places || []), a.plan?.remote ? "Remote" : ""].filter(Boolean).join(", ") || "India";
  const start = AA.setupAny(what);
  mountView(h("div", { class: "jp pu" }, h("div", { class: "jp-bd" },
    ...jpH(start ? "Set up your job sites" : "Your job alerts", start ? "About 10 minutes, once. We open and fill everything, you press the button with the green line." : "New jobs come to your list from these emails."),
    jpRows(one("linkedin", what.linkedin ? "Profile" : ""), one("naukri", what.naukri ? "Profile" : ""), one("indeed", ""),
      a.address ? jpRow({ at: g === "working" || g === "on" ? "ok" : "no", title: "Gmail", sub: { working: "Connected", on: "Waiting for the first alert email", off: "Stopped" }[g] || "Sends only job-alert emails to your list" }) : null),
    a.address && roles.length ? h("p", { class: "pu-for" }, `Alerts for ${roles.join(", ")} in ${where}. `, jpLink("Edit", () => openDetails())) : null,
    a.address && ["working", "on"].includes(g) ? h("div", { class: "jp-links wrap" }, jpLink("Stop these emails", (b) => stopAlerts(b))) : null),
  jpDock(start ? jpBtn("Start setup", (b) => act(b, "", async () => { const [here] = await ownTab(); await AA.startSetup(me, api, { here }); setView("daily"); })) : jpBtn("Done", leavePortals), "",
    start ? jpBtn("Do it later", async () => { if (what.linkedin || what.naukri) await AA.updateAnswered(me.id, false); leavePortals(); }, { cls: "sec" }) : null)));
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

/* Runs in the sites' pages and their frames, about twice a second. {at: "login" | "page" | ...}; puts the green (or red) line, fills
   our words in once, and sees what the user pressed. It switches nothing on, deletes nothing and sends nothing by itself. */
function alertPage({ kind, key, plan = [], red, fix, role, place, years, email, address, from }) {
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
  if (P.key !== key) { for (const el of P.lines.keys()) el.style.outline = el.style.outlineOffset = ""; Object.assign(P, { key, lines: new Map(), pressed: 0, filled: 0, btn: null, moved: false, opened: 0 }); }
  const GREEN = "#16803c", RED = "#b3261e";
  const line = (...pairs) => {
    const want = new Map(pairs.filter(([el]) => el));
    for (const el of P.lines.keys()) if (!want.has(el)) el.style.outline = el.style.outlineOffset = "";
    for (const [el, color] of want) if (P.lines.get(el) !== color) { el.style.outline = `3px solid ${color}`; el.style.outlineOffset = "2px"; }
    P.lines = want;
    const first = pairs.find(([el]) => el)?.[0];
    if (first && !P.moved) { P.moved = true; first.scrollIntoView?.({ block: "center" }); }
  };
  for (const r of roots) { // the user's own press
    if ((P.docs ??= new WeakSet()).has(r)) continue;
    P.docs.add(r);
    r.addEventListener("click", (e) => { if (P.btn && e.composedPath().includes(P.btn)) P.pressed = Date.now(); }, true);
    r.addEventListener("submit", (e) => { if (P.btn && e.target?.contains?.(P.btn)) P.pressed = Date.now(); }, true);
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
    const dialog = all('[role="dialog"], dialog').pop();
    if (fix && dialog) {
      const pick = (rx) => all('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], [role="switch"]', dialog).find((el) => rx.test(words(el)) || rx.test(says(el)));
      const daily = pick(/\bdaily\b/), mail = pick(/\bemail\b/);
      const on = (el) => !el || el.checked === true || el.getAttribute("aria-checked") === "true";
      const save = button(/^(save|done|apply)\b/, dialog);
      const box = (el) => el && (el.labels?.[0] || el.closest("label") || el);
      if (daily || mail) { line([on(daily) ? null : box(daily), GREEN], [on(mail) ? null : box(mail), GREEN], [save, GREEN]); return { at: "manage", covered: covered(save) }; }
    }
    const CARD = 'li, article, [class*="card" i], [class*="alert" i], [data-view-name*="alert" i]';
    const about = (el) => /\b(daily|weekly)\b|\b(email|notification)s?\b|alert (is )?(on|off)/.test(low(parts(el)));
    const cards = all(CARD).filter((el) => { const n = norm(el.textContent).length; return n > 4 && n < 400 && about(el) && el.querySelector(`${PRESS}, [role="switch"], input`) && !el.closest('nav, header, footer, [role="dialog"]'); });
    const items = cards.filter((el) => !cards.some((x) => x !== el && el.contains(x))).map((el) => {
      const title = [...el.querySelectorAll("*")].filter((x) => !x.childElementCount).map((x) => norm(x.textContent)).find((x) => x.length > 2 && !/^(edit|delete|manage|remove|more|on|off|daily|weekly)\b/i.test(x)) || "";
      return { el, title, all: low(parts(el)) };
    }).filter((x) => x.title);
    const FILLER = /^(developer|engineer|manager|executive|specialist|associate|senior|junior|sr|jr|lead|jobs?|in|and|the|for|of|near|india|remote)$/;
    const tokens = (t) => low(t).match(/[a-z0-9+#.]{2,}/g) || [];
    const telling = (t) => { const w = tokens(t), own = w.filter((x) => !FILLER.test(x)); return own.length ? own : w; };
    for (const x of items) {
      const has = new Set(tokens(x.title));
      x.our = plan.findIndex((a) => tokens(a.role).every((w) => has.has(w)) && (a.remote ? /\bremote\b/.test(x.all) : !/\bremote\b/.test(x.all) && x.all.includes(low(a.place).split(",")[0])));
      x.wrong = x.our < 0 && plan.length > 0 && !plan.some((a) => telling(a.role).some((w) => has.has(w)));
      x.weekly = /\bweekly\b/.test(x.all) && !/\bdaily\b/.test(x.all);
      x.noEmail = /\bnotifications?\b/.test(x.all) && !/\bemail\b/.test(x.all);
    }
    const repair = fix && items.find((x) => x.our >= 0 && (x.weekly || x.noEmail));
    line(...(red ? items.filter((x) => x.wrong).map((x) => [x.el, RED]) : []), ...(repair ? [[all(PRESS, repair.el).find((b) => /edit|manage|more|option/.test(`${says(b)} ${low(b.getAttribute("aria-label"))}`)) || repair.el, GREEN]] : []));
    return { at: items.length ? "list" : "page", empty: !loading && !items.length && spoken(/\b(no|any) ((saved|active|job) )*alerts?|haven.t (set|created)/), items: items.map(({ title, our, wrong, weekly, noEmail }) => ({ title, our, wrong, weekly, noEmail })) };
  }

  if (kind === "set") { // the switch on a LinkedIn search
    const SWITCH = '[role="switch"], input[type="checkbox"], button[aria-pressed], button[aria-checked]'; // another one in the same box = those words aren't about this one
    const near = (el) => { let c = el; for (let i = 0; i < 4 && c.parentElement; i++) { if (c.querySelectorAll(SWITCH).length > 1) return ""; const t = parts(c); if (/alert/i.test(t) && t.length < 160) return low(t); c = c.parentElement; } return ""; };
    const on = (el) => el.checked === true || ["aria-checked", "aria-pressed"].some((a) => el.getAttribute(a) === "true") || /alert (is )?(on|set|created)\b/.test(low(el.getAttribute("aria-label")));
    const found = all(SWITCH).find((el) => !el.closest('[role="dialog"]') && (/alert/.test(words(el)) || /alert/.test(near(el)))) || button(/^(set|create|turn on)( a| this)?( job)? alert/);
    if (!found) return spoken(/job alert (was |is )?(created|on|set)/) ? { at: "set", on: true } : { at: "page" };
    P.btn = found;
    const yes = on(found) || (P.pressed && spoken(/job alert (was |is )?(created|on|set)/));
    const box = found.tagName === "INPUT" ? found.labels?.[0] || found.parentElement : found;
    line([yes ? null : box, GREEN]);
    return { at: "set", on: !!yes, covered: !yes && covered(box) };
  }

  if (kind === "naukri") {
    const fields = all('input, textarea, select').filter((el) => !el.disabled && !/hidden|checkbox|radio|submit|button|password/.test(el.type || "") && !el.closest('header, nav, [role="search"]'));
    const at = (rx, not) => fields.find((el) => rx.test(words(el)) && !(not && not.test(words(el))));
    const keys = at(/keyword|skill|designation|role/), locs = at(/location|city/), exp = at(/experience/), name = at(/name (of|your|this)|alert name|name.*alert/), mail = at(/e-?mail/);
    const save = button(/^(create|save|submit|set)( (my|a|this))?( free)?( custom)?( job)?( alert)?s?$/) || button(/create (job )?alert/);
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
        if (exp.tagName === "SELECT") { const o = [...exp.options].find((x) => new RegExp(`^\\s*${y}(\\D|$)`).test(x.textContent)); if (o) put(exp, o.value); } else if (!exp.readOnly) put(exp, String(y));
      }
    }
    P.btn = save;
    line([save, GREEN]);
    return { at: "form", filled: true, covered: covered(save) };
  }

  if (kind === "indeed") {
    const mail = all('input[type="email"], input[name*="email" i], input[id*="email" i]')[0];
    const save = button(/^activate( job alert)?$|^(get|create|set)( an| a)?( new)?( email| job)* (alerts?|updates?)$|get new jobs|be the first to see/);
    if ((P.pressed && Date.now() - P.pressed > 700 && (!save || spoken(/alert.{0,40}(created|activated|active|on)|check your (email|inbox)|you.ll (get|receive)/))) || (!save && spoken(/job alert (is )?(created|activated|active)/))) return { at: "saved" };
    if (!save) return { at: "page" };
    if (mail && !mail.value && email && !P.filled) { P.filled = Date.now(); put(mail, email); }
    P.btn = save;
    line([save, GREEN]);
    return { at: "form", covered: covered(save) };
  }

  if (kind === "gm-add") {
    const dialog = all('[role="dialog"], [role="alertdialog"]').pop();
    const field = dialog && all("input", dialog).find((el) => /^(text|email|)$/.test(el.getAttribute("type") || ""));
    if (field) {
      if (!P.filled) { P.filled = Date.now(); put(field, address); }
      P.btn = button(/^next$/, dialog) || null;
      line([P.btn, GREEN]);
      return { at: "form", pressed: !!P.pressed, covered: covered(P.btn) };
    }
    if (!/#settings\/fwdandpop/.test(location.hash)) return { at: "page", pressed: !!P.pressed };
    const mine = [...text(), ...all("option")].filter((el) => low(el.textContent).includes(low(address)));
    if (mine.length && !P.pressed) { // it was added before; Gmail shows a box for the code while it isn't confirmed
      const wait = !!button(/^verify$/) || mine.some((el) => /verify|pending|not verified/.test(low(el.closest("tr, td, div")?.textContent)));
      line();
      return { at: "there", pending: wait };
    }
    const add = button(/^add a forwarding address$/);
    if (add && !P.pressed && Date.now() - P.opened > 5000) { P.opened = Date.now(); add.click(); } // only opens the window the address goes in
    return { at: "page", pressed: !!P.pressed };
  }

  if (kind === "gm-confirm") {
    if (spoken(/has been (confirmed|verified)|may now forward|confirmation success|is (now )?(confirmed|verified)/) || (P.pressed && Date.now() - P.pressed > 1500)) return { at: "saved" };
    P.btn = button(/^confirm$/) || null;
    line([P.btn, GREEN]);
    return { at: P.btn ? "form" : "page", covered: covered(P.btn) };
  }

  if (kind === "gm-filter") {
    const create = button(/^create filter$/);
    const ticks = all('input[type="checkbox"], [role="checkbox"]');
    const forward = ticks.find((el) => /forward it/.test(words(el)) || /forward it/.test(low(el.closest("div, tr")?.textContent).slice(0, 80)));
    if (P.final && P.pressed && !create && !forward) return { at: "saved" };
    if (forward) {
      const on = () => forward.checked === true || forward.getAttribute("aria-checked") === "true";
      if (P.btn !== create) { P.btn = create || null; P.pressed = 0; }
      if (!on() && !P.ticked) { P.ticked = true; forward.click(); } // a tick in a window nothing is saved from yet
      const row = forward.closest("tr, div");
      const chosen = low(row?.parentElement?.textContent || row?.textContent).includes(low(address));
      P.final = on();
      line([on() ? null : forward.labels?.[0] || forward.parentElement, GREEN], [create, GREEN]);
      return { at: "form", ticked: on(), address: chosen, covered: covered(create) };
    }
    if (!create) return { at: "page" };
    const box = create.closest('[role="dialog"], form') || document;
    const field = all("input", box).find((el) => /\bfrom\b/.test(words(el)));
    if (field && !P.filled) { P.filled = Date.now(); if (low(field.value) !== low(from)) put(field, from); }
    P.btn = create;
    line([create, GREEN]);
    return { at: "search", covered: covered(create) };
  }
  return { at: "page" };
}
