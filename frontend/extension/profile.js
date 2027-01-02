/* The run through a person's job sites: "Update your profile" (user, 2026-12-30: asked at the first "Start" or before the job that is open
   already, then once a week, never for each job; share.js updateDue) and the complete setup (2027-01-02). Each site is read, the user sees
   what will change, then its own edit boxes open one after the other with our words already in them and a red line on Save, and it is
   read again (setup.js). Save is always the user's press, never ours. Only facts from the resume go in (server: profile_setup.parts).
   It runs in the box beside the page (state.view "update"), without the tabs at the bottom. Plain script after finish.js.
   The sites' edit boxes are written from memory, NOT checked on the real sites yet: a box is found by what its field and button say, and
   what isn't found is opened by the user, with our words there to copy, or skipped. */
const UPDATE_LATE_MS = 12_000; // this long without an edit box: how to open it is said
const { NAUKRI_PROFILE, updateKept } = AA; // its run: {me, user, tabId, opening, on, setup, queue: [site], phase, readAt, seen, slug, went, i, then, steps: [{id, site, title, sub, status, text, list, n, fields, how, saved}]}
const SITE_NAME = { linkedin: "LinkedIn", naukri: "Naukri", indeed: "Indeed", gmail: "Gmail" };
const updateKeep = (u) => {
  const { look, since, gone, unsure, late, lost, lacks, ready, parts, todo, old, offline, slow, stuck, words, aside, ending, over, save, saveAt, ...keep } = u; // eslint-disable-line @typescript-eslint/no-unused-vars -- what only this page needs stays here
  return AA.updateKeep(keep);
};

/* ---- the popup, only when it is due. "update" | "skip" | "" (nothing to ask); `what` = what there is to do now. */
async function askProfile() {
  if (!state.me || gated(state.me)) return { said: "" };
  const me = state.me;
  const what = await AA.updateDue(me, api).catch(() => null); // a server that doesn't answer never holds a job back
  if (!what || state.me !== me) return { said: "" };
  for (let i = 0; i < 240 && globalThis.Swal?.isVisible(); i++) await sleep(500); // one popup at a time
  const line = (a, b) => h("div", {}, h("span", { text: a }), h("b", { text: b }));
  const yes = await confirmModal({ title: "Before you apply, update your profile", confirmText: "Update first", cancelText: "Skip, start applying", cls: "pu-pop", body: h("div", { class: "rd pu" },
    h("p", { class: "rd-foot", text: "Recruiters look at it. We fill it in from your resume, you press Save." }),
    h("div", { class: "pu-two" }, what.linkedin ? line("LinkedIn", "Headline, About, skills") : null, what.naukri ? line("Naukri", "Key skills, notice period") : null)) });
  await AA.updateAnswered(me.id, yes);
  return { said: yes ? "update" : "skip", what };
}

/* ---- going through it */
/* The job that was open already waits here until the update in the other tab is over and the user is back on it. */
async function updateFirst(what) {
  const [here] = await ownTab();
  await AA.startUpdate(state.me, what, { here, then: { back: here?.id } });
  do await sleep(700); while ((await updateKept())?.on || document.visibilityState !== "visible");
}
/* This tab is the one. Early = before our own login check, as in connect.js: each edit box is a new page with a new panel. */
async function updateHere(early = false) {
  if (early && state.me) return false;
  if (state.updating) return true;
  const u = await updateKept();
  if (!u?.on) return false;
  const [tab] = await ownTab();
  if (!/^https:\/\/([^/]*\.)?(linkedin|naukri|indeed|google)\.com\//i.test(tab?.url || "") || !(u.tabId ? u.tabId === tab.id : Date.now() - u.opening < 60_000)) return false;
  if (!early && u.me !== state.me.id) return false;
  if (early) state.me = u.user;
  for (const s of u.steps) if (s.writing) s.writing = false; // the page went while it was written
  state.updating = { ...u, tabId: tab.id };
  state.view = "update";
  render();
  watchUpdate(state.updating);
  return true;
}
const updateOn = (u) => state.updating === u && state.view === "update";
const isDone = (s) => !!s.status;
/* What profileStep fills in now: LinkedIn's skills are a box each, the rest is one. */
const partOf = (s) => (s.id === "skills" ? { id: `skill${s.n}`, kind: "skill", text: s.list?.[s.n] } : { id: s.id, kind: s.id, text: s.text, list: s.list });
/* Skills have no address of their own for a new one ("This page doesn't exist", the user's LinkedIn, 2027-01-02): the list of skills opens and its
   + gets the red line. `byPencil` = the address of an edit box didn't exist either: the profile, and its pencil. */
const stepUrl = (u, s) => (s.fields || s.how ? setupUrl(u, s) : s.site === "naukri" ? NAUKRI_PROFILE : `https://www.linkedin.com/in/${u.slug}/${s.byPencil ? "" : { about: "edit/forms/summary/new/", skills: "details/skills/" }[s.id]}`);
/* The page this part needs. The tab goes there and a new panel goes on from there; still here after a while = it didn't go
   (the page asked "Leave without saving?"), so this one goes on. */
async function updateGo(u, key, url) {
  if (u.went === key) return true;
  const fresh = u.fresh; // "Open it again" means it
  u.fresh = false;
  if (!fresh && /^https:\/\/profile\.indeed\.com\/(preferences)?$/.test(url)) { // all of Indeed's steps stand on this one page, and it took 40 seconds to load (2027-01-02): never opened twice, also not while it still loads
    const at = (await chrome.tabs.get(u.tabId).catch(() => null))?.url || "";
    if ((/^https:\/\/profile\.indeed\.com\/?([?#].*)?$/.test(at) || (/preferences$/.test(url) && /^https:\/\/profile\.indeed\.com\/preferences\/?([?#].*)?$/.test(at))) && (await inPage(u, pageEmpty)) !== null) {
      u.went = key;
      await updateKeep(u);
      return updateOn(u);
    }
  }
  u.went = key;
  await updateKeep(u);
  const s = u.steps[u.i], was = !!s && isDone(s);
  await chrome.tabs.update(u.tabId, { url });
  for (let i = 0; i < 24 && updateOn(u) && (!s || isDone(s) === was); i++) await sleep(250); // skipped meanwhile: the next one at once
  return updateOn(u);
}
const inPage = (u, func, args = []) => chrome.scripting.executeScript({ target: { tabId: u.tabId }, func, args, injectImmediately: true }).then((r) => r?.[0]?.result ?? null, () => null); // `??`: a "no" is an answer. Taken for "no page", it loaded Indeed again after every step, 25 seconds each (2027-01-02)
async function lookAtEdit(u, args) {
  const all = await chrome.scripting.executeScript({ target: { tabId: u.tabId, allFrames: true }, func: profileStep, args: [args], injectImmediately: true }).catch(() => []);
  return all.find((r) => r.result && ["form", "saved"].includes(r.result.at))?.result || all.find((r) => r.frameId === 0)?.result || null;
}
async function watchUpdate(u) {
  const open = u.asking && u.phase === "do" ? u.steps.find((s) => !isDone(s)) : null;
  if (open && open.id === u.asking) void askSkip(u, open);
  else u.asking = "";
  while (updateOn(u)) {
    if (document.visibilityState === "visible") {
      const now = () => JSON.stringify([u.words, u.save, u.todo, u.late, u.unsure, u.phase, u.ready, u.lacks, u.wait]), was = now();
      let more = true;
      if (navigator.onLine === false) { // nothing of the site can be right or wrong now: said as what it is, no popup about a button (user, 2027-01-02)
        u.offline = true;
        Object.assign(u, { words: "You are offline. It goes on by itself when the internet is back", late: false, lost: "" });
        if (now() !== was) renderUpdate();
        askStuck(u);
        await sleep(1000);
        continue;
      }
      if (u.offline) { // back: a page that failed meanwhile is opened again, one that stands there (maybe half filled in) is left
        const there = await inPage(u, () => !!document.body?.textContent.trim());
        Object.assign(u, { offline: false, since: undefined, fileAt: 0, words: "Opening…", ...(there ? {} : { went: "" }) });
      }
      try { more = await updateTick(u); } catch (e) { u.words = userMessage(e); u.late = true; await sleep(2500); }
      if (!updateOn(u) || more === false) return;
      if (u.late && !u.login && !u.unsure && !u.todo) await siteSlow(u);
      if (now() !== was) renderUpdate();
      askStuck(u);
    }
    await sleep(u.words === "Filling it in…" ? 120 : 250);
  }
}
/* Too long, but the site's page isn't there yet (grey bars, nothing to read): that is said, not "We can't find the button" (user, 2027-01-02, Indeed on a slow
   line). Any site, by what stands on the page: hardly a word and no field. After a minute the way out is offered. */
async function siteSlow(u) {
  const empty = await inPage(u, pageEmpty);
  if (!updateOn(u) || empty === false) { u.slow = 0; return; } // null = not even a page
  const name = SITE_NAME[u.phase === "do" ? u.steps[u.i]?.site : u.queue[0]] || "The site";
  u.slow ||= Date.now();
  u.lost = "";
  if (Date.now() - u.slow < 60_000) Object.assign(u, { late: false, words: `${name} is still loading…` });
  else u.words = `${name} doesn’t load. Your internet may be slow`;
}
/* Runs in the page. */
function pageEmpty() {
  if (!document.body || document.readyState === "loading") return true;
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden", out = 'nav, header, footer, script, style, noscript, template, [role="navigation"], [role="banner"], [role="contentinfo"]';
  if ([...document.querySelectorAll('input, textarea, select, [contenteditable="true"], [role="dialog"], dialog')].some((el) => shown(el) && !el.closest(out))) return false;
  const w = document.createTreeWalker(document.body, 4);
  let n = 0;
  while (n < 60 && w.nextNode()) { const t = w.currentNode.data.trim(), p = w.currentNode.parentElement; if (t && p && !p.closest(out) && shown(p)) n += t.length; }
  return n < 60;
}
/* A page that didn't open, or a button we can't find: said in a popup with what to do (user, 2027-01-02: it only said "Opening…"; picture
   dist/redesign/skills-nahi-khula-2-popup.png). Our own other way was tried before. Once per thing; the line in the list goes on saying what to
   press, and the popup goes away by itself when the user did it on the page. */
function askStuck(u) {
  const s = u.phase === "do" ? u.steps[u.i] : null, lost = s && u.late && !u.login && !u.unsure ? u.lost : "";
  if (!lost) { if (u.stuck) { u.stuck = false; globalThis.Swal?.close(); } return; }
  const key = [s.id, s.n, s.phase, s.byPencil, lost].join("|");
  if (u.stuck || u.told === key || globalThis.Swal?.isVisible()) return;
  const site = SITE_NAME[s.site], own = !!(s.fields || s.how);
  const name = s.alerts ? "" : ["skills", "nskills"].includes(s.id) ? "skills" : s.id === "about" ? "About" : s.title;
  const again = !s.alerts && s.site === "linkedin" && !s.byPencil && (lost === "page" || !own || s.id === "headline");
  const where = s.alerts ? "" : own ? boxOfPart(s)?.say : s.id === "skills" ? "+ beside Skills" : `the pencil beside ${s.id === "about" ? "About" : s.title}`;
  Object.assign(u, { told: key, stuck: true });
  void confirmModal({ kind: "warning", raw: true, cancelText: name ? `Skip ${name}` : "Skip",
    title: lost === "page" ? `${site} didn't open ${own ? "this" : `your ${name}`} page` : `We can't find the button on ${site}`,
    text: again ? `Open your profile and press ${where}. We go on from there.` : s.alerts ? `${u.words}. We go on from there.` : `Use ${where} on the page. Our words are here to copy.`,
    confirmText: again ? "Open my profile" : "OK" }).then((r) => {
    if (!u.stuck) return; // closed by us: done on the page meanwhile
    u.stuck = false;
    if (!updateOn(u) || u.steps[u.i] !== s) return;
    if (r.dismiss === "cancel") {
      if (s.id === "skills" && s.list) s.list = s.list.slice(0, s.n + 1); // the page is the trouble, not this one skill
      return skipPart(u, s);
    }
    if (r.isConfirmed && again) { s.byPencil = true; return openAgain(u, s); }
  });
}
/* Whoever waits sees time move (user, 2027-01-02: "a proper timer"). `u.wait` = we know when it ends: its own screen with the ring counting down (`renderWait`). A page that opens or AI
   that writes has no end we could know: from the third second on it says how long it takes already. Written in place, nothing is drawn anew for it. */
function waitClock(u) {
  clearInterval(waitClock.timer);
  const ring = document.querySelector(".pu-clock"), sub = document.querySelector(".pu-now:not(.pu-todo)"), words = u.words || "Opening…";
  if (u.clock?.words !== words) u.clock = { words, at: Date.now() };
  if ((!ring && !sub) || document.querySelector(".ps-count")) return; // a button that counts says it already
  const draw = () => {
    if (!(ring || sub).isConnected) return clearInterval(waitClock.timer);
    if (ring) {
      const left = Math.max(0, u.wait - (Date.now() - (u.since || Date.now())));
      ring.style.setProperty("--part", `${(left / u.wait) * 360}deg`);
      ring.querySelector("b").textContent = Math.ceil(left / 1000);
    } else {
      const secs = Math.floor((Date.now() - u.clock.at) / 1000);
      sub.textContent = secs < 3 ? words : `${words.replace(/…$/, "")} · ${secs} sec`;
    }
  };
  draw();
  waitClock.timer = setInterval(draw, 250);
}
/* One look. False = over here: another page is loading, or everything is done. */
async function updateTick(u) {
  if (u.phase !== "do") return sitePhase(u); // setup.js
  const s = u.steps[u.i = Math.max(0, u.steps.findIndex((x) => !isDone(x)))];
  if (!s || isDone(s)) return siteOver(u);
  u.since ??= Date.now();
  Object.assign(u, { lost: "", lacks: "", wait: 0 });
  const waited = Date.now() - u.since;
  if (s.alerts) return alertTick(u, s, waited); // alerts.js
  if (s.how === "hand") { u.words = s.say; return true; }
  if (s.how === "file") return fileTick(u, s, waited);
  if (wantsWords(s) && s.id === "about" && s.site === "linkedin" && s.known === false) return aboutLook(u, s, waited);
  if (wantsWords(s)) { // never an empty box: its words first. On the profile itself: a box LinkedIn left open would lie over ours
    if (s.site === "linkedin" && u.slug && !s.writing && !(await updateGo(u, "profile", `https://www.linkedin.com/in/${u.slug}/`))) return false;
    if (!s.writing && !s.failed && (s.free || !u.byTimer)) void writeWords(u, s); // they said yes to it in the list: no second button (user, 2027-01-02). Not enough Sparks = asked there
    u.words = s.failed || (s.writing ? "Writing it from your resume…" : s.had ? "Yours is short or doesn’t name your work" : "Yours is empty");
    return true;
  }
  if (s.site === "naukri") { // after a Save Naukri lays its "Pro" advert over the page: what comes next stands behind it (user, 2027-01-02)
    const ad = await inPage(u, closeAd);
    if (!updateOn(u) || isDone(s)) return updateOn(u);
    if (ad) { u.since = undefined; u.late = false; u.words = ad === "stuck" ? "Close Naukri’s advert (×), we go on by ourselves" : "Closing Naukri’s advert…"; return true; }
  }
  const own = !!(s.fields || s.how), part = partOf(s);
  const key = s.byPencil ? `${s.id}-pencil` : s.site === "naukri" && !boxOfPart(s)?.url ? "naukri" : s.id;
  if (!(await updateGo(u, key, stepUrl(u, s)))) return false;
  const r = own ? await lookAtPart(u, s) : await lookAtEdit(u, { key: part.id, kind: part.kind, text: part.text || "", list: part.list || [], fill: true, last: !s.list || s.n + 1 >= s.list.length, open: s.site === "naukri" || s.id === "skills" || !!s.byPencil });
  if (isDone(s)) return updateOn(u); // skipped while we looked
  if (!updateOn(u) || !r) { u.words = "Opening…"; u.late = waited > UPDATE_LATE_MS; return true; }
  if (r.at === "login") { u.login = true; u.words = `Log in to ${SITE_NAME[s.site]} first`; return true; }
  if (u.login) { // logged in just now: the site may have gone to its start page
    u.login = false;
    if (r.at !== "form") { u.went = ""; return updateGo(u, key, stepUrl(u, s)); }
  }
  if (r.at === "missing") { // the site has no such page (any more)
    if (s.site === "linkedin" && !s.byPencil && !boxOfPart(s)?.url) { s.byPencil = true; u.since = undefined; await updateKeep(u); return true; }
    u.words = `${SITE_NAME[s.site]} didn't open this page`;
    u.late = true;
    u.lost = "page";
    return true;
  }
  if (r.at === "there") return skillThere(u, s);
  if (r.at === "right") { // said before the page moves on: it looked as if we had pressed something (user, 2027-01-02)
    u.words = "Already right, nothing to save";
    renderUpdate();
    await sleep(500);
    return updateOn(u) && updateNext(u, s, "right");
  }
  if (r.covered && !u.aside) { u.aside = true; chrome.tabs.sendMessage(u.tabId, { type: "applyalter-box-side", left: true }, { frameId: 0 }).catch(() => {}); } // what to press must never be behind our box
  const hidden = r.covered && u.aside > 1 ? "The red line is behind this box. Drag the box aside" : "";
  if (r.covered && u.aside) u.aside = 2;
  if (r.at === "switch") {
    Object.assign(u, { late: false, words: hidden || (r.turn ? `Switch it ${r.turn}` : "Choose the one with the red line") });
    return true;
  }
  if (r.at === "form") {
    u.gone = 0; u.unsure = false; u.late = false;
    if (s.site === "linkedin" && !u.undo && !s.kept && ["headline", "about"].includes(s.id) && r.had?.trim() && r.had.trim() !== s.text) { s.kept = true; await keepOld(u, { [s.id]: r.had.trim() }); } // read in the box itself: the page may not have shown it
    const lacks = (r.lacks || []).map((k) => (k === "who" ? `“${s.sub}”` : WORDS_OF[k] || k));
    u.lacking = r.lacks || [];
    u.lacks = lacks.join(", ");
    s.lacks = s.list ? "" : u.lacks;
    u.words = hidden || (r.pick ? `Press “${r.pick}” on the page` : r.enter ? `Press Enter to add “${r.enter}”` : r.wrong ? `${SITE_NAME[s.site]} says: ${r.wrong}` : r.filled && r.todo ? `${r.verb} ${r.todo[0]} on the page` : r.none ? `Fill in ${u.lacks}, then press Save` : !r.filled ? "Filling it in…" : lacks.length ? `Look at ${u.lacks}, then press ${r.save}` : (s.id === "skills" ? `${s.n + 1} of ${s.list.length}: press Save` : `Press ${r.save || "Save"}`));
    const own = ownSave(u, s, !!r.filled && !r.todo && !r.wrong && !r.pick && !lacks.length, r.touched, "Save");
    if (own) u.words = u.savePressed ? "Saving…" : "All filled in";
    u.todo = !!r.filled && !own && !r.pressed; // theirs to press = red
    const filled = r.filled || !!r.none;
    if (filled && !!r.pressed !== !!s.pressed || filled !== s.filled) { s.filled = filled; s.pressed = !!r.pressed; await updateKeep(u); }
    return true;
  }
  if (r.sure) s.sure = (s.sure || 0) + 1; // seen in LinkedIn's own list
  if (r.at === "saved" || (s.filled && s.pressed)) return partSaved(u, s);
  if (r.at === "closed" || s.filled) { // it was open and is gone, and nobody pressed Save as far as we saw
    u.gone ||= Date.now();
    if (Date.now() - u.gone > 2500) { u.unsure = true; u.words = s.filled ? "Did you save it?" : "The box was closed"; }
    return true;
  }
  u.todo = !!r.press; // theirs to press = red
  if (r.press) { u.late = false; u.words = hidden || `Press the ${s.id === "skills" ? "+" : own ? "button" : "pencil"} with the red line${s.id === "skills" && s.list.length > 1 ? ` (${s.n + 1} of ${s.list.length})` : ""}`; return true; }
  u.words = waited > UPDATE_LATE_MS ? (own ? `Use ${boxOfPart(s).say} on the page` : s.id === "skills" ? "Press + beside Skills on the page" : `Press the pencil beside ${s.id === "about" ? "About" : s.title}`) : "Opening…";
  u.late = waited > UPDATE_LATE_MS;
  u.lost = "button";
  return true;
}
/* The About didn't stand on the page: its edit box says for certain what is there. A good one stays as it is. */
async function aboutLook(u, s, waited) {
  if (!(await updateGo(u, "about-look", `https://www.linkedin.com/in/${u.slug}/edit/forms/summary/new/`))) return false;
  const r = await lookAtEdit(u, { key: "about-look", kind: "about", text: "", list: [], fill: false });
  if (!updateOn(u) || isDone(s)) return updateOn(u);
  u.words = "Looking at yours…";
  if (r?.at === "login") { u.login = true; u.words = "Log in to LinkedIn first"; return true; }
  u.login = false;
  if (r?.at !== "form") {
    if (waited < UPDATE_LATE_MS) return true;
    Object.assign(s, { status: "unseen", end: "We couldn’t read it, so nothing is changed" });
    return updateNext(u, s, "unseen");
  }
  const had = String(r.had || "").trim();
  if (!had && (s.blank = (s.blank || 0) + 1) < 8) return true; // the box opens before its words are in
  const p = had ? await api("/api/setup/plan", { method: "POST", body: { site: "linkedin", about: had.slice(0, 6000) } }) : null;
  if (!updateOn(u) || isDone(s)) return updateOn(u);
  Object.assign(s, { known: true, had });
  if (p?.parts.find((x) => x.id === "about")?.ok) return updateNext(u, s, "right");
  await updateKeep(u);
  return true;
}
/* Saved: the next one opens by itself a moment later, so that the site is done with this one. */
async function partSaved(u, s) {
  s.saved = (s.saved || 0) + 1;
  if (s.byHand && s.site === "naukri") u.went = ""; // its box may still be open
  Object.assign(s, { filled: false, pressed: false });
  Object.assign(u, { words: "Opening…", unsure: false, todo: false });
  const more = s.id === "skills" && s.n + 1 < s.list.length;
  if (!more) s.status = "saved";
  if (!more && s.lacks && !s.byHand) s.end = `Saved. Check ${s.lacks}`; // we couldn't fill that box: a plain "Saved" would say it is in
  renderUpdate();
  await sleep(450); // seen as saved already: only long enough to read the tick
  return updateOn(u) && (more ? updateMore(u, s) : updateNext(u, s, "saved"));
}
/* LinkedIn has this skill already: not added, and not counted as saved. */
async function skillThere(u, s) {
  s.there = (s.there || 0) + 1;
  Object.assign(s, { filled: false, pressed: false });
  u.words = `${s.list[s.n]} is already on your profile`;
  renderUpdate();
  await sleep(500);
  if (!updateOn(u)) return false;
  return s.n + 1 < s.list.length ? updateMore(u, s) : updateNext(u, s, s.saved ? "saved" : "right");
}
async function updateMore(u, s) {
  if (isDone(s)) return updateOn(u); // skipped in the same moment: that counts
  s.n++;
  Object.assign(u, { since: undefined, gone: 0, unsure: false, late: false, words: "Opening…" });
  await updateKeep(u);
  return true;
}
async function updateNext(u, s, status) {
  if (isDone(s)) return updateOn(u);
  if (u.asking) { u.asking = ""; globalThis.Swal?.close(); } // done on the page while we asked
  s.status = status;
  if (s.id === "skills" && s.there && s.saved) s.end = `${s.saved} added, ${s.there} ${s.there === 1 ? "was" : "were"} there already`;
  Object.assign(u, { since: undefined, gone: 0, unsure: false, late: false, todo: false, words: "Opening…" });
  await updateKeep(u);
  if (updateOn(u)) renderUpdate();
  return true;
}
/* What skipping costs, before it is skipped (user, 2027-01-02: "tell them the benefit, so that they don't skip it"). Only what is true of these
   sites, no numbers. By the step's id, its first match. */
const SKIP_COSTS = [
  [/^libroadcast$/, "Your network, and people at your company, could get a post about your changes."],
  [/^liopen$/, "Recruiters can filter for people who are open to work. Without it you are not in that list."],
  [/^(headline|nahead)$/, "It stands next to your name in every search. Recruiters decide by it if they open your profile."],
  [/job\d$/, "Recruiters search by job title and company. What isn't on your profile can't be found."],
  [/edu\d$/, "Many companies filter by degree. Without it you can be left out."],
  [/^n?skills$/, "Recruiters search by skills. A skill that isn't on your profile can't be found."],
  [/^(about|nasummary)$/, "Here recruiters read what you can do, in your own words. Without it they only see job titles."],
  [/^nahide$/, "Your company could find your profile and see that you are looking."],
  [/resume$/, "Recruiters open your resume before they call. They would see an old one, or none."],
  [/^notice$/, "Recruiters filter by notice period. Without it you can be left out."],
  [/^nacareer$/, "Naukri picks jobs for you by role and city. Without them you get the wrong ones."],
  [/^nastatus$/, "Recruiters look for people who are searching now."],
  [/^invisible$/, "Employers can't find you on Indeed until this is on."],
  [/^in(titles|remote|pay)$/, "Indeed picks jobs for you by this. Without it you get more that don't fit."],
  [/alerts$/, "New jobs for your roles and cities come to you by email. Without it you find them later than others."],
  [/^gmail$/, "Without it the jobs from your alert emails don't come into your list."],
];
/* Asked once per press. A new page in the middle brings a new panel: it asks again there (`u.asking`). Done on the page meanwhile = it closes by itself. */
async function askSkip(u, s) {
  if (isDone(s) || (u.asking && globalThis.Swal?.isVisible())) return;
  if (u.undo) return skipPart(u, s);
  u.asking = s.id;
  void updateKeep(u);
  const site = SITE_NAME[s.site];
  const r = await confirmModal({ kind: "warning", raw: true, title: u.login ? `Skip ${site}?` : `Skip “${s.title}”?`,
    text: u.login ? `Recruiters on ${site} keep seeing your old profile. Log in on this page and we go on.` : SKIP_COSTS.find(([id]) => id.test(s.id))?.[1] || "It helps recruiters find you, and takes a few seconds.",
    confirmText: "Do it now", cancelText: "Skip anyway" });
  if (!updateOn(u)) return;
  u.asking = "";
  if (!isDone(s) && r?.dismiss === "cancel") return skipPart(u, s);
  return updateKeep(u);
}
/* Skip = this whole line; `one` = only this skill, the next one comes. Nobody uses every site: not logged in there = the whole site.
   Never through act(): that asks the server first, each step is a new page with a new panel, and a press still waiting for the answer
   was lost with the old one (user, 2027-01-02: "Skip doesn't work"). */
async function runPress(fn) {
  try { await fn(); } catch (e) { const msg = userMessage(e), ours = !(e instanceof ApiError) || e.ours; showErrorModal(msg, ours ? "That didn't work" : errorTitle(msg), ours, ours ? "error" : "warning"); }
}
async function skipPart(u, s, one = false) {
  if (isDone(s)) return;
  if (s.alerts && !u.login) return alertSkip(u, s);
  const more = one && !u.login && s.id === "skills" && s.n + 1 < (s.list?.length || 0);
  Object.assign(s, { filled: false, pressed: false });
  if (u.login) {
    for (const x of u.steps) if (x.site === s.site && !isDone(x)) { x.status = "skip"; if (x.alerts) alertNote(x, "skip"); }
    if (s.site === "naukri") await AA.updatedChange(state.me.id, { naukri: false });
    u.login = false;
    return updateNext(u, s, "skip");
  }
  if (s.site === "naukri") u.went = ""; // its open box goes away with the page
  return more ? updateMore(u, s) : updateNext(u, s, s.saved ? "saved" : "skip");
}
async function openAgain(u, s) {
  Object.assign(s, { filled: false, pressed: false });
  Object.assign(u, { since: undefined, gone: 0, unsure: false, late: false, words: "Opening…", went: "", fresh: true });
  await updateKeep(u);
  renderUpdate();
}
/* The list is drawn again whenever a word changes. Not between pressing and letting go: the button would be gone and the press with it. */
let updatePress = false, updateDraw = false;
addEventListener("pointerdown", () => { updatePress = true; }, true);
for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => setTimeout(() => { updatePress = false; if (updateDraw) renderUpdate(); }, 0), true);
function renderUpdate() {
  const u = state.updating;
  updateDraw = false;
  if (!u || state.view !== "update") return;
  if (updatePress) { updateDraw = true; return; }
  const site0 = u.queue?.[0];
  if (u.over?.site) return mountView(renderEnd(u));
  if (u.phase === "list") return mountView(renderList(u));
  if (u.phase === "check" && site0 && !u.over) return mountView(renderCheck(u));
  if (u.phase === "read" && site0 && !u.over) return mountView(renderRead(u, site0, u.login || u.late ? [u.login ? null : jpLink("Open it again", () => runPress(() => readAgain(u))), jpLink(u.login ? `I don’t use ${SITE_NAME[site0]}` : `Skip ${SITE_NAME[site0]}`, () => runPress(() => skipSite(u, site0)))] : []));
  const now = u.phase !== "do" ? null : u.steps.find((s) => !isDone(s));
  /* Whatever holds it up or is theirs to do stands in red, only what goes on by itself in green (user, 2027-01-02). */
  const stuck = now && (u.todo || u.offline || u.late || u.unsure || u.login || u.lost === "page" || now.failed);
  if (now && u.wait && !stuck) { mountView(renderWait(u, now)); return waitClock(u); }
  const links = [];
  const byHand = () => { now.byHand = true; return partSaved(u, now); };
  if (now && !now.alerts) {
    if (u.unsure && now.filled) links.push(jpLink("Yes, saved", () => partSaved(u, now)));
    if (now.id === "skills" && !u.login && now.n + 1 < (now.list?.length || 0)) links.push(jpLink("Skip only this skill", () => void skipPart(u, now, true)));
    if (u.late && !u.login) links.push(jpLink("It's done", byHand));
    if (u.unsure || (u.late && !u.login)) links.push(jpLink("Open it again", () => runPress(() => openAgain(u, now))));
    if (!u.login && (u.late || u.lacks)) links.push(...copyRows(now, u.late ? null : u.lacking));
  }
  if (now?.alerts) links.push(...alertLinks(u, now));
  const site = SITE_NAME[now?.site || site0 || u.steps[u.steps.length - 1]?.site || "linkedin"];
  mountView(psDo(u, now, stuck, links,
    now && wantsWords(now) && !now.writing && !u.login ? jpDock(jpBtn(now.failed ? "Try again" : `Write my ${now.id === "about" ? "About" : "summary"}`, () => void writeWords(u, now), { title: now.free ? "" : costTip("profile_rewrite") }), "AI writes it from your resume. You read it before you save.") : now?.how === "file" && u.ready && !now.put ? fileDock(u, now, site) : now && u.save && u.saveKey === saveKey(now) ? saveDock(u, now) : now?.how === "hand" ? jpDock(jpBtn("It's done", byHand)) : null));
  if (now) document.querySelector("#main .jp-mk.doing")?.scrollIntoView?.({ block: "nearest" });
  waitClock(u);
}
/* Their resume goes in by itself after five seconds: they ticked it in the list (user, 2027-01-02). "Stop" leaves the button to them. */
function fileDock(u, s, site) {
  const put = jpBtn("Put my resume in", async (b) => { s.tried = true; await act(b, "Uploading…", () => giveResume(u, s)); if (updateOn(u)) renderUpdate(); }); // failed: the plain button again, not a count that stands still
  const what = u.old ? `“${u.old}” is replaced. ${site} keeps no copy of it. ` : `Your file goes to ${site}. `;
  if (s.stay || s.tried || u.offline) return jpDock(put, what);
  countDown(put, "Uploading", () => state.updating === u && !isDone(s) && !s.put && !s.stay, () => put.click(), (u.fileAt ||= Date.now()), u.old ? 10 : 5); // an old file that is gone for good: time to read it
  return jpDock(put, h("span", {}, what, jpLink("Stop", () => { s.stay = true; renderUpdate(); })));
}
/* Only what really happened: the profile and the job alerts are two things, and nothing may have needed a change. */
function setupSaid(u, site) {
  const done = (s) => ["saved", "right"].includes(s.status), name = SITE_NAME[site];
  const own = u.steps.filter((s) => !s.alerts);
  if (site === "gmail") return "Gmail is connected";
  if (!own.some(done)) return `Your ${name} job alerts are on`;
  return own.some((s) => s.status === "saved") ? `Your ${name} profile is updated` : `Your ${name} profile was right already`;
}
/* All through: what comes next opens by itself, the first job of the list or the job that was open already. */
async function updateDone(u) {
  if (u.ending) return;
  u.ending = true;
  const of = (site) => u.steps.filter((s) => s.site === site && !s.alerts);
  const good = (site) => of(site).length > 0 && of(site).every((s) => ["saved", "right"].includes(s.status) || (s.status === "skip" && s.off));
  const sites = ["linkedin", "naukri"].filter(good);
  if (!u.counted) {
    u.counted = true;
    for (const portal of sites) api("/api/profile/refreshed", { method: "POST", body: { portal, via: "extension" } }).catch(() => {});
    if (!u.undo && of("linkedin").concat(of("naukri")).length) await AA.updatedChange(state.me.id, { done: new Date().toISOString(), day: "", later: 0, left: of("linkedin").filter((s) => WEEKLY.test(s.id) && ((s.status === "skip" && !s.off) || s.status === "unseen" || s.later)).map((s) => s.id), ...(u.want ? { want: u.want } : {}), ...(good("naukri") ? { naukri: true } : {}) });
    if (u.undo && of("linkedin").every((s) => s.status === "saved" || s.status === "right")) await AA.updatedChange(state.me.id, { old: null });
    await updateKeep(u);
  }
  const list = u.then?.list ? await AA.listKept(state.me.id) : null;
  const back = u.then?.back ? await chrome.tabs.get(u.then.back).catch(() => null) : null;
  if (u.setup && u.then?.back && u.steps.length) { // the end stays until they press; the website knows at once that it is over
    const site = u.steps[0].site, a = await api("/api/setup").catch(() => null);
    u.over = { site, next: a && partAfter(a, site) };
    u.on = false;
    await AA.updateKeep({ ...u, ending: undefined });
    return renderUpdate();
  }
  const fine = u.steps.some((s) => ["saved", "right"].includes(s.status)), names = [...new Set(u.steps.map((s) => s.site))];
  u.over = { title: !fine ? "That's all for now" : u.undo ? "Your old words are back" : u.setup ? setupSaid(u, names[0]) : names.length === 1 ? `Your ${SITE_NAME[names[0]]} profile is updated` : "Your profiles are updated", next: list ? "Opening the first job…" : back ? (u.setup || u.undo ? "Going back to ApplyAlter…" : "Going back to your job…") : "" };
  await AA.updateKeep({ ...u, over: u.over, on: true }); // the website reads how it ended
  renderUpdate();
  while (updateOn(u) && document.visibilityState !== "visible") await sleep(300);
  await sleep(1800); // read, and the site is done saving
  if (!updateOn(u)) return;
  u.on = false;
  await AA.updateKeep({ ...u, ending: undefined });
  if (back) {
    await chrome.tabs.update(back.id, { active: true });
    return void chrome.tabs.remove(u.tabId); // we opened it; everything in it is saved
  }
  const first = list && (await AA.nextInList(list, api, list.i).catch(() => null));
  state.updating = null;
  if (first) return void AA.openInList(list, first, { tabId: u.tabId });
  setView("daily");
}
// Its tab was closed: nothing is going on any more. It asks again the next day.
chrome.tabs?.onRemoved?.addListener(async (id) => {
  const u = await updateKept();
  if (u?.on && u.tabId === id) updateKeep({ ...u, on: false });
});

/* Runs in Naukri's page: an advert over it is closed by its ×, never anything else in it pressed. "" = none, "closing", "stuck" = the user's turn.
   Only a window that speaks of Pro or says "Profile updated successfully", and never one with a box to fill in. */
function closeAd() {
  const A = (window.applyalterAd ??= { n: 0, at: 0 });
  const shown = (el) => { const r = el.getBoundingClientRect(); return el.getClientRects().length > 0 && r.width > 0 && getComputedStyle(el).visibility !== "hidden"; };
  const says = (el) => String(el.textContent || "").replace(/\s+/g, " ").trim();
  const AD = /power up your|with pro\b|get hired faster|naukri ?(pro|360)|auto-apply on naukri/i;
  const title = [...document.querySelectorAll("h1, h2, h3, h4, p, span, div, button, a")].find((el) => says(el).length < 60 && /^(power up your.*|get hired faster.*|explore now)$/i.test(says(el)) && shown(el) && !el.closest("header, nav"));
  let box = null;
  for (let el = title; el && el !== document.body; el = el.parentElement) { const s = getComputedStyle(el); if (s.position === "fixed" || el.matches('[role="dialog"], dialog, [class*="lightbox" i], [class*="modal" i], [class*="popup" i], [class*="layer" i], [class*="drawer" i]')) { box = el; if (AD.test(says(el))) break; } }
  if (!box || !AD.test(says(box)) || [...box.querySelectorAll("input, textarea, select")].some(shown)) { A.n = 0; return ""; }
  if (Date.now() - A.at < 700) return A.n > 3 ? "stuck" : "closing";
  A.at = Date.now();
  const cross = [...box.querySelectorAll("*")].filter((el) => shown(el) && says(el).length < 12 && (/\b(close|cross|dismiss)/i.test(`${el.getAttribute("aria-label") || ""} ${el.getAttribute("class") || ""} ${el.getAttribute("title") || ""} ${el.getAttribute("alt") || ""}`) || /^(×|✕|✖|x|cross(onetheme)?|close)$/i.test(says(el))));
  const b = box.getBoundingClientRect();
  const corner = [...box.querySelectorAll("svg, img, i, span, button, a, div")].filter((el) => { const r = el.getBoundingClientRect(); return shown(el) && !says(el) && r.width > 8 && r.width < 60 && r.height < 60 && r.right > b.right - 130 && r.top < b.top + 110; });
  const el = [...new Set([...cross, ...corner])][A.n++];
  if (A.n > 3 || !el) { A.n = 4; document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true })); return "stuck"; }
  (el.closest("button, a, [role=button]") && box.contains(el.closest("button, a, [role=button]")) ? el.closest("button, a, [role=button]") : el).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  return "closing";
}
/* Runs in LinkedIn's and Naukri's page and its frames, about twice a second. {at: "login" | "page" | "form" | "saved" | "closed", had,
   filled, pressed, covered}. Finds the edit box by what its field says, puts our words in once, a red line around Save, and sees
   that the user pressed it. Only the last press is the user's (user, 2027-01-02): Save is NEVER pressed here. What comes before it, and changes
   nothing yet, is pressed for them: the pencil or +, the site's own name in a list, a choice. What doesn't answer to that gets the red line. */
function profileStep({ key, kind, text, list, fill, open, last }) {
  if (!document.body || location.protocol === "chrome-extension:") return null;
  const norm = (x) => String(x || "").replace(/\s+/g, " ").trim();
  const low = (x) => norm(x).toLowerCase();
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  if (window === top && (/^\/(login|authwall|checkpoint|uas|signup|nlogin)/i.test(location.pathname) || document.querySelector('form input[name="session_password"]'))) return { at: "login" };
  const P = (window.applyalterProfile ??= {});
  const mark = (el) => {
    if (P.green === el) return;
    if (P.green) P.green.style.outline = P.green.style.outlineOffset = "";
    P.green = el || null;
    if (el) { el.style.outline = "3px solid #ff3b30"; el.style.outlineOffset = "2px"; }
  };
  const green = (el) => { mark(el); if (el && P.seen !== el) { P.seen = el; el.scrollIntoView?.({ block: "center" }); } };
  const covered = () => {
    if (!P.green || window !== top) return false;
    const r = P.green.getBoundingClientRect(), over = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
    return !!over && over.parentElement === document.documentElement && over !== document.body; // our box hangs on <html>
  };
  if (P.key !== key) { mark(null); Object.assign(P, { key, box: null, had: undefined, filled: 0, pressed: 0, queue: null, typed: 0, entered: false, choice: null, chosen: false, gone: 0, ours: new Map() }); }
  if (window === top && [...document.querySelectorAll("h1, h2, h3, p, span, div")].some((x) => !x.childElementCount && shown(x) && /^(this page doesn.{1,3}t exist|page not found)\.?$/.test(low(x.textContent)))) return { at: "missing" };
  if (!kind) return { at: "page" };
  const roots = [document];
  /* Our press on a step before Save, twice at most; "green" = it didn't help, the user's turn. */
  const step = (name, el, wait = 3500) => {
    const o = P.ours.get(name) || { n: 0, at: 0 };
    if (o.n && Date.now() - o.at < wait) return "wait";
    if (o.n >= 2 || isSave(el)) return "green";
    P.ours.set(name, { n: o.n + 1, at: Date.now() });
    el.click();
    return "wait";
  };
  const inside = (el) => el.shadowRoot || (globalThis.chrome?.dom?.openOrClosedShadowRoot && el instanceof HTMLElement && (el.parentElement !== document.documentElement || el === document.body) ? chrome.dom.openOrClosedShadowRoot(el) : null);
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll("*")) { const r = inside(el); if (r) roots.push(r); }
  const all = (sel) => roots.flatMap((r) => [...r.querySelectorAll(sel)]);
  const says = (el) => low(el.textContent) || low(el.value) || low(el.getAttribute("aria-label"));
  const isSave = (el) => /^(save|save changes)$/.test(says(el)) || /^save$/.test(low(el.getAttribute("aria-label")));
  const PRESS = 'button, [role="button"], a, input[type="submit"], input[type="button"]';
  // the user's own press, also in a web component
  for (const r of roots) {
    if ((P.docs ??= new WeakSet()).has(r)) continue;
    P.docs.add(r);
    r.addEventListener("click", (e) => { const path = e.composedPath(); if (P.choice && path.includes(P.choice)) P.chosen = true; if (P.box && path.includes(P.box) && path.some((x) => x === P.save || (x instanceof Element && x !== P.box && x.matches(PRESS) && isSave(x)))) P.pressed = Date.now(); }, true);
    r.addEventListener("submit", (e) => { if (P.box && e.composedPath().some((x) => x === P.box || (x instanceof Element && P.box.contains(x)))) P.pressed = Date.now(); }, true);
  }
  const up = (el) => el.parentElement || (el.getRootNode() !== document ? el.getRootNode().host : null);
  /* The smallest part of the page with the field and a Save in it. */
  const boxOf = (el) => {
    for (let c = up(el); c && c !== document.body && c !== document.documentElement; c = up(c)) {
      const buttons = [...c.querySelectorAll(PRESS)].filter(shown);
      const save = buttons.find(isSave) || (c.matches('[role="dialog"], dialog') && buttons.filter((b) => b.matches('.artdeco-button--primary, button[type="submit"]')).pop());
      if (save) return { box: c, save };
    }
    return null;
  };
  const words = (el) => {
    const by = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)?.textContent);
    const own = el.labels?.[0]?.textContent;
    const near = own || el.closest("label")?.textContent || el.parentElement?.querySelector("label, legend")?.textContent || el.parentElement?.parentElement?.querySelector("label, legend")?.textContent;
    return low([el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), el.id, near, ...by].filter(Boolean).join(" "));
  };
  const value = (el) => (el.matches("input, textarea") ? el.value : el.innerText ?? el.textContent);
  const put = (el, v) => {
    el.focus();
    if (el.matches("input, textarea")) {
      Object.getOwnPropertyDescriptor(el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set.call(el, v);
      for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
      return;
    }
    getSelection()?.selectAllChildren?.(el);
    if (!document.execCommand?.("insertText", false, v)) { el.textContent = v; el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: v })); }
  };
  const leaf = (root, want) => [...root.querySelectorAll("*")].filter((el) => !el.childElementCount && low(el.textContent) === low(want) && shown(el));
  /* A chip has its × inside, often as an icon's name ("crossOneTheme"). */
  const chipWords = (el) => { const w = document.createTreeWalker(el, 4); let out = ""; while (w.nextNode()) if (!/^\s*(\w*OneTheme|[×✕✖])\s*$/.test(w.currentNode.data) && !w.currentNode.parentElement?.matches('[class*="icon" i], [class*="close" i], [class*="cross" i]')) out += ` ${w.currentNode.data}`; return norm(out); };
  const chipThere = (want) => [...at.box.querySelectorAll("span, div, li, button, a, p")].some((el) => el.textContent.length < 80 && shown(el) && low(chipWords(el)) === low(want) && !el.closest('[role="listbox"], [role="option"], [class*="sugg" i], [class*="dropdown" i]'));
  const option = (want) => all('[role="option"], [role="listbox"] li, [class*="sugg" i] li, [class*="typeahead" i] li, [class*="dropdown" i] li').find((el, _, l) => shown(el) && (low(el.textContent) === low(want) || (/skill/.test(kind) && low(el.textContent).replace(/[. ]/g, "") === `${low(want)}js` && !l.some((x) => low(x.textContent) === low(want))))) || (at?.box ? [...at.box.querySelectorAll("li")].find((el) => shown(el) && !el.querySelector("li") && low(el.textContent) === low(want)) : undefined);

  let field = null, at = null;
  if (kind === "notice") {
    for (const el of all("label, span, div, li, button, a, option")) {
      if (el.childElementCount || low(el.textContent) !== low(text)) continue;
      const hit = (el.tagName === "OPTION" ? el.parentElement && shown(el.parentElement) : shown(el)) && boxOf(el);
      if (hit && /notice/i.test(hit.box.textContent)) { field = el; at = hit; break; }
    }
  } else {
    const rx = { headline: /headline/, about: /\babout\b|summary/, skill: /\bskills?\b/, nskills: /skill/ }[kind];
    const fields = all('textarea, input, [contenteditable="true"], [role="textbox"]').filter((el) => shown(el) && !el.disabled && !el.readOnly && (el.tagName !== "INPUT" || /^(text|search|)$/i.test(el.getAttribute("type") || "")) && !el.closest('header, nav, [role="search"], [role="banner"]'));
    field = fields.find((el) => rx.test(words(el)) && (at = boxOf(el)));
    if (!field && kind === "about") { // a box called "About" with one big field that has no name of its own
      const big = fields.filter((el) => el.tagName !== "INPUT" && (at = boxOf(el)) && [...at.box.querySelectorAll("h1, h2, h3, [role='heading']")].some((x) => rx.test(low(x.textContent))));
      field = big.length === 1 ? big[0] : null;
      at = field && boxOf(field);
    }
  }
  /* LinkedIn refuses a skill that stands there already, and its list comes later than the page (real site, 2027-01-02): looked at again
     here, before the + and in the open box. "React" and "React.js" are one skill for us. */
  const same = (x) => low(x).replace(/[\s.\-]+/g, "").replace(/js$/, "");
  const calm = () => { P.first ??= Date.now(); const n = (document.querySelector("main") || document.body).textContent.length; if (n !== P.size) Object.assign(P, { size: n, calm: Date.now() }); return Date.now() - P.calm > 1200 && Date.now() - P.first > 4500; }; // first = this page: waited for once, not for each skill
  const refused = () => all("p, span, div").filter((el) => !el.childElementCount && shown(el) && /\balready (on your|in your|added|exists)/.test(low(el.textContent)));
  /* "Your skill has been added. Next, add another skill: No thanks | Add more skills" (real site, 2027-01-02): saved. The next skill goes on with
     "Add more skills"; after the last one it is closed, so that it lies over nothing. */
  const added = kind === "skill" && !field && all("h1, h2, h3, p, span, div").some((el) => !el.childElementCount && shown(el) && /\bskills? (has|have) been added/.test(low(el.textContent)));
  if (added && P.pressed) {
    if (last) all(PRESS).find((x) => shown(x) && /^no,? thanks$/.test(says(x)))?.click();
    mark(null);
    return { at: "saved", sure: true };
  }
  if (kind === "skill" && open) {
    const stands = all("p, span, div, a, h3").some((el) => !P.box?.contains(el) && !el.childElementCount && same(el.textContent) === same(text) && shown(el) && !el.closest('header, nav, footer, aside, button, label, [role="dialog"], dialog, [role="listbox"], [role="option"]'));
    if (stands && !P.pressed) { mark(null); return { at: "there" }; }
    P.said ??= new WeakSet();
    for (const el of refused()) { if (P.pressed && !P.said.has(el)) { P.said.add(el); mark(null); return { at: "there" }; } P.said.add(el); }
    if (!field && !P.box && !added && !calm()) return { at: "page" };
    if (!field && P.pressed && !stands && Date.now() - (P.gone ||= Date.now()) < 3000) return { at: "form", had: P.had, filled: true, pressed: true }; // closed: now it has to appear in the list, or LinkedIn says no
    if (!field && P.pressed && stands) return { at: "saved", sure: true };
  }
  if (!field) {
    if (P.pressed && P.save?.isConnected && shown(P.save) && isSave(P.save)) return { at: "form", had: P.had, filled: true, pressed: true }; // being sent: its field is locked, the box is still open
    if (P.box) return P.pressed ? { at: "saved" } : { at: "closed" };
    let pen = null;
    if (open && /^(headline|about|skill)$/.test(kind)) { // LinkedIn: by what the button says or where it leads
      const [said, leads] = { headline: [/^edit (profile )?intro/, /\/edit\/intro/], about: [/^(edit|add) (an? )?(about|summary)/, /\/edit\/forms\/summary/], skill: [/^add (a |an |another |new |more )*skills?\b/, /skills?\/(edit\/forms\/)?new|details\/skills\/edit\/forms\/new/] }[kind];
      const hits = all(PRESS).filter((x) => shown(x) && (x.closest('[role="dialog"], dialog') || !x.closest("header, nav, footer")) && ([low(x.getAttribute("aria-label")), low(x.textContent)].some((t) => said.test(t)) || leads.test(x.getAttribute("href") || "")));
      pen = hits.find((x) => x.closest('[role="dialog"], dialog')) || hits[0];
      if (!pen && kind === "skill") { // a + without words: beside the page's title "Skills"
        const title = all("h1, h2, h3, p, span, div").find((el) => !el.childElementCount && low(el.textContent) === "skills" && shown(el) && !el.closest("header, nav, footer, aside"));
        for (let c = title, i = 0; !pen && c && c !== document.body && i < 5; i++, c = up(c)) pen = [...c.querySelectorAll(PRESS)].find((x) => shown(x) && x.querySelector('svg[id^="add" i], use[href*="add" i], [data-test-icon^="add" i], [data-icon*="add" i], [class*="add" i]'));
      }
    } else if (open && document.readyState !== "loading") { // Naukri: its pencil
      const near = kind === "nskills" ? /^key skills$/ : /notice period/;
      const edit = (c) => [...c.querySelectorAll('[class*="edit" i], button, a, [role="button"]')].find((x) => shown(x) && (/edit/i.test(x.getAttribute("class") || "") || /^(edit|add)\b|editonetheme/i.test(norm(x.textContent) || x.getAttribute("aria-label") || "")));
      const heads = all("h1, h2, h3, h4, span, div, p, label, a").filter((el) => el.childElementCount < 2 && low(el.textContent).length < 60 && near.test(low(el.textContent)) && shown(el) && !el.closest('li, nav, [class*="quick" i]'));
      for (const el of heads) {
        let pencil = null;
        for (let c = el, i = 0; !pencil && c && c !== document.body && i < (kind === "nskills" ? 4 : 8); i++, c = up(c)) pencil = edit(c);
        if (pencil) { pen = pencil; break; }
      }
    }
    /* Naukri's parts are empty boxes until they come into view (recorded 2027-01-02: "Add employment" wasn't in the page at all): the one this step needs is
       brought there, else the next empty one. */
    if (!pen && /naukri/.test(location.hostname)) {
      const empty = [...document.querySelectorAll('[id^="lazy"]')].filter((el) => !el.textContent.trim() && shown(el));
      const own = { nskills: /keyskill/i, headline: /resumehead/i, about: /summary/i }[kind];
      (empty.find((el) => own?.test(el.id)) || empty[0])?.scrollIntoView?.({ block: "center" });
    }
    let turn = "wait", was = 0; // a pencil that is a link loads a new page, which would press again: counted in the tab, not in the page
    try { was = +sessionStorage.getItem(`aa-pen-${key}`) || 0; } catch { /* storage blocked */ }
    if (pen && document.readyState !== "loading") {
      const n = P.ours.get("pen")?.n || 0;
      turn = was >= 4 ? "green" : step("pen", pen, 5000);
      if ((P.ours.get("pen")?.n || 0) > n) try { sessionStorage.setItem(`aa-pen-${key}`, was + 1); } catch { /* as above */ }
    }
    green(turn === "green" ? pen : null);
    return turn === "green" ? { at: "page", press: true, covered: covered() } : { at: "page" };
  }
  Object.assign(P, at);
  let pick = null, enter = "";
  if (P.had === undefined || !fill) P.had = kind === "notice" ? "" : value(field); // only looking: its words may come after the box
  if (P.pressed && Date.now() - P.pressed > 8000) P.pressed = 0; // still open: the site refused something, the user sees it there
  if (fill && kind === "nskills") {
    P.queue ??= [...list];
    const next = P.queue[0];
    if (next) {
      if (!P.typed) {
        const plus = [...at.box.querySelectorAll("span, div, li, button, a")].find((el) => shown(el) && low(chipWords(el)).replace(/\s*\+$/, "+") === `${low(next)}+`); // Naukri's own suggestion "GraphQL +"
        if (chipThere(next)) P.queue.shift(); // there already
        else if (plus && !P.ours.get(`plus-${next}`)) step(`plus-${next}`, plus, 1500);
        else { put(field, next); field.dispatchEvent(new KeyboardEvent("keyup", { key: next.slice(-1), bubbles: true })); P.typed = Date.now(); P.entered = 0; } // some lists open on the key, not on the text
      } else if (low(value(field)) !== low(next)) { P.queue.shift(); P.typed = 0; } // the site took it
      else if (option(next)) { if (step(`n-${next}`, option(next), 2000) === "green") pick = option(next); P.typed = Date.now(); }
      else if (Date.now() - P.typed < 12000) {
        if (Date.now() - P.typed > 600 + 700 * P.entered && P.entered < 3) { // Enter, and again: its list may still have been loading
          P.entered++;
          field.focus();
          for (const t of ["keydown", "keypress", "keyup"]) field.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, charCode: t === "keypress" ? 13 : 0, bubbles: true, cancelable: true, composed: true }));
        }
        enter = Date.now() - P.typed > 3000 ? next : "";
      }
      else { put(field, ""); P.queue.shift(); P.typed = 0; } // it doesn't know this one
    }
    if (!P.queue.length) P.filled ||= Date.now();
  } else if (fill && kind === "notice" && field.tagName !== "OPTION") { // a choice, then Save. Our own press is seen by the listener above too
    P.choice = field;
    if (!P.chosen && step("notice", field) === "green") pick = field;
    if (P.chosen) P.filled ||= Date.now();
  } else if (fill && !P.filled) {
    P.filled = Date.now();
    if (kind !== "notice") put(field, text);
    else { field.parentElement.value = field.value; field.parentElement.dispatchEvent(new Event("change", { bubbles: true })); }
  } else if (P.filled && Date.now() - P.filled < 4000 && !["notice", "nskills"].includes(kind) && norm(value(field)) === norm(P.had) && norm(P.had) !== norm(text)) put(field, text); // the page was still loading and put its own back
  if (kind === "skill" && P.filled && option(text) && step("skill", option(text), 2000) === "green") pick = option(text); // LinkedIn's own name for it, while its list is open
  green(pick || (P.filled ? at.save : null));
  return { at: "form", had: P.had, filled: !!P.filled, pressed: !!P.pressed, covered: covered(), ...(pick ? { pick: norm(pick.textContent) } : {}), ...(enter ? { enter } : {}) };
}
