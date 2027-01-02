/* "Update your profile" (user, 2026-12-30, pictures dist/redesign/profile-check-flow.png): asked at the first
   "Start" (or before the job that is open already), then once a week, never for each job (user, the same day; share.js updateDue).
   LinkedIn's own edit boxes open one after the other with our words already in them and a green line on
   Save: headline, About, skills one by one, then Naukri's key skills and notice period. Save is always the user's press, never ours.
   What is already right isn't touched, and only facts from the resume go in (server: profile_audit.plan).
   It runs in the box beside the page (state.view "update"), without the tabs at the bottom. Plain script after finish.js.
   LinkedIn's and Naukri's edit boxes are written from memory, NOT checked on the real sites yet: a box is found by what its
   field and button say, and what isn't found is opened by the user with the page's own pencil, or skipped. */
const UPDATE_LATE_MS = 12_000; // this long without an edit box: how to open it is said
const { NAUKRI_PROFILE, updateKept } = AA; // its run: {me, user, tabId, opening, on, slug, went, i, then, steps: [{id, site, title, sub, status, text, list, n, saved, parts}]}
const SITE_NAME = { linkedin: "LinkedIn", naukri: "Naukri", indeed: "Indeed", gmail: "Gmail" };
const updateKeep = (u) => {
  const { look, since, gone, unsure, late, words, aside, ending, over, ...keep } = u; // eslint-disable-line @typescript-eslint/no-unused-vars -- what only this page needs stays here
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
  for (const s of u.steps) if (s.id === "about" && !s.text) Object.assign(s, { writing: false, known: undefined }); // the page went while it was written: looked at again
  state.updating = { ...u, tabId: tab.id };
  state.view = "update";
  render();
  watchUpdate(state.updating);
  return true;
}
const updateOn = (u) => state.updating === u && state.view === "update";
const isDone = (s) => !!s.status;
/* The part of a step worked on now: LinkedIn's skills are a box each, Naukri's profile has a box for each part. */
const partOf = (s) => (s.id === "skills" ? { id: `skill${s.n}`, kind: "skill", text: s.list?.[s.n] } : s.id === "naukri" ? s.parts?.[s.n] || null : { id: s.id, kind: s.id, text: s.text });
const stepUrl = (u, s) => (s.site === "naukri" ? NAUKRI_PROFILE : `https://www.linkedin.com/in/${u.slug}/${{ headline: "edit/intro/", about: "edit/forms/summary/new/", skills: s.list ? "edit/forms/skill/new/" : "details/skills/" }[s.id]}`);
/* The page this part needs. The tab goes there and a new panel goes on from there; still here after a while = it didn't go
   (the page asked "Leave without saving?"), so this one goes on. */
async function updateGo(u, key, url) {
  if (u.went === key) return true;
  u.went = key;
  await updateKeep(u);
  await chrome.tabs.update(u.tabId, { url });
  await sleep(6000);
  return updateOn(u);
}
const inPage = (u, func, args = []) => chrome.scripting.executeScript({ target: { tabId: u.tabId }, func, args, injectImmediately: true }).then((r) => r?.[0]?.result || null, () => null);
async function lookAtEdit(u, args) {
  const all = await chrome.scripting.executeScript({ target: { tabId: u.tabId, allFrames: true }, func: profileStep, args: [args], injectImmediately: true }).catch(() => []);
  return all.find((r) => r.result && ["form", "saved"].includes(r.result.at))?.result || all.find((r) => r.frameId === 0)?.result || null;
}
const askPlan = (body) => api("/api/profile/plan", { method: "POST", body });
async function watchUpdate(u) {
  while (updateOn(u)) {
    if (document.visibilityState === "visible") {
      const was = JSON.stringify([u.words, u.late, u.unsure]);
      let more = true;
      try { more = await updateTick(u); } catch (e) { u.words = userMessage(e); u.late = true; await sleep(2500); }
      if (!updateOn(u) || more === false) return;
      if (JSON.stringify([u.words, u.late, u.unsure]) !== was) renderUpdate();
    }
    await sleep(400);
  }
}
/* One look. False = over here: another page is loading, or everything is done. */
async function updateTick(u) {
  const s = u.steps[u.i = Math.max(0, u.steps.findIndex((x) => !isDone(x)))];
  if (!s || isDone(s)) { await updateDone(u); return false; }
  u.since ??= Date.now();
  const waited = Date.now() - u.since;
  if (s.alerts) return alertTick(u, s, waited); // alerts.js
  if (s.site === "linkedin" && !u.slug) return readLinkedIn(u, waited);
  const part = partOf(s);
  const ready = s.id === "skills" ? s.list : s.id === "naukri" ? s.parts : true;
  const key = !ready ? (s.id === "skills" ? "skills" : "naukri") : s.id === "naukri" ? "naukri" : part.id;
  if (!(await updateGo(u, key, stepUrl(u, s)))) return false;
  const r = await lookAtEdit(u, { key: ready ? part.id : "look", kind: ready ? part.kind : "", text: part?.text || "", list: part?.list || [], fill: !!ready && !!(part.text || part.list) && (s.known || !["headline", "about"].includes(s.id)), open: s.site === "naukri" && !!ready });
  if (!updateOn(u) || !r) { u.words = "Opening…"; u.late = waited > UPDATE_LATE_MS; return true; }
  if (r.at === "login") { u.login = true; u.words = `Log in to ${SITE_NAME[s.site]} first`; return true; }
  if (u.login) { // logged in just now: LinkedIn may have gone to its start page
    u.login = false;
    if (r.at !== "form") { u.went = ""; return updateGo(u, key, stepUrl(u, s)); }
  }
  if (!ready) return (await readList(u, s, waited)) !== false;
  if (r.at === "form") {
    u.gone = 0; u.unsure = false; u.late = false;
    if (["headline", "about"].includes(s.id) && s.known === undefined) { // what stands there now decides, not what we saw on the profile
      const had = String(r.had || "");
      const p = await askPlan({ portal: "linkedin", [s.id === "about" ? "summary" : "headline"]: had.slice(0, 6000) });
      if (p[s.id].ok) return updateNext(u, s, "right");
      s.had = had;
      if (s.id === "headline") s.text = p.headline.text;
      else if (!s.text) s.free = p.about.free;
      s.known = true;
      if (s.id === "about" && !s.text && s.free) writeAbout(u, s);
      return true;
    }
    if (s.id === "about" && !s.text) { u.words = s.failed || (s.writing ? "Writing it from your resume…" : "We can write it with AI"); return true; }
    if (r.covered && !u.aside) { u.aside = true; chrome.tabs.sendMessage(u.tabId, { type: "applyalter-box-side", left: true }, { frameId: 0 }).catch(() => {}); } // Save must never be behind our box
    const press = r.covered && u.aside > 1 ? "Save is behind this box. Drag the box aside" : null;
    if (r.covered && u.aside) u.aside = 2;
    u.words = !r.filled ? "Filling it in…" : press || (s.id === "skills" ? `${s.n + 1} of ${s.list.length}: press Save` : s.id === "naukri" ? `${part.title}: press Save` : "Press Save");
    if (r.filled && !!r.pressed !== !!s.pressed || r.filled !== s.filled) { s.filled = r.filled; s.pressed = !!r.pressed; await updateKeep(u); }
    return true;
  }
  if (r.at === "saved" || (s.filled && s.pressed)) return partSaved(u, s);
  if (r.at === "closed" || s.filled) { // it was open and is gone, and nobody pressed Save as far as we saw
    u.gone ||= Date.now();
    if (Date.now() - u.gone > 2500) { u.unsure = true; u.words = s.filled ? "Did you save it?" : "The box was closed"; }
    return true;
  }
  u.words = waited > UPDATE_LATE_MS ? (s.id === "skills" ? "Press + beside Skills on the page" : `Press the pencil beside ${s.id === "naukri" ? part.title : s.id === "headline" ? "your name" : "About"}`) : "Opening…";
  u.late = waited > UPDATE_LATE_MS;
  return true;
}
/* The profile first: whose it is (its address), and what already stands there. */
async function readLinkedIn(u, waited) {
  const [tab] = await ownTab();
  const at = new URL(tab.url);
  const r = await lookAtEdit(u, { key: "look", kind: "" });
  if (r?.at === "login") { u.login = true; u.words = "Log in to LinkedIn first"; return true; }
  const slug = at.pathname.match(/^\/in\/([^/]+)/)?.[1];
  if (!slug || slug === "me") {
    if (u.login || waited > UPDATE_LATE_MS) { u.login = false; u.since = undefined; u.went = ""; return updateGo(u, "read", "https://www.linkedin.com/in/me/"); }
    u.words = "Opening your profile…";
    return true;
  }
  u.words = "Reading your profile…";
  const seen = await inPage(u, extractProfile, ["linkedin"]);
  if (seen && seen.own === false && waited > 4000) { u.since = undefined; u.went = ""; return updateGo(u, "read", "https://www.linkedin.com/in/me/"); } // someone else's
  if (!(seen?.headline && seen.summary) && waited < 5000) return true; // LinkedIn loads the parts one after another
  // A part that wasn't seen is not "empty": its own box tells.
  const p = await askPlan({ portal: "linkedin", ...(seen?.headline ? { headline: seen.headline.slice(0, 600) } : {}), ...(seen?.summary ? { summary: seen.summary } : {}) });
  for (const s of u.steps) {
    if (s.id === "headline") { s.text = p.headline.text; if (p.headline.ok) s.status = "right"; }
    if (s.id === "about" && p.about.ok) s.status = "right";
    if (s.id === "skills") s.sub = p.skills.want.filter((x) => !(seen?.experience_text || "").toLowerCase().includes(x.toLowerCase())).slice(0, 3).join(", ");
  }
  u.slug = slug;
  u.want = { role: p.headline.text.split(" | ")[0], skills: p.skills.want };
  u.since = undefined;
  await updateKeep(u);
  renderUpdate();
  return true;
}
/* Which skills are missing on LinkedIn's own list of them; which parts of the Naukri profile. */
async function readList(u, s, waited) {
  u.words = s.id === "naukri" ? "Opening Naukri…" : "Looking at your skills…";
  if (s.id === "skills") {
    const lines = await inPage(u, () => { const m = document.querySelector("main"); return m && document.readyState !== "loading" ? (m.innerText || m.textContent || "").split("\n").map((x) => x.trim()).filter((x) => x && x.length <= 60 && !/endorse|experience|^\d/i.test(x)) : null; });
    if (!lines || (lines.length < 4 && waited < 6000) || waited < 1500) return true;
    const p = await askPlan({ portal: "linkedin", skills: [...new Set(lines)].slice(0, 150) });
    s.list = p.skills.add;
    s.sub = s.list.slice(0, 5).join(", ");
    if (!s.list.length) return updateNext(u, s, "right");
  } else {
    const seen = await inPage(u, extractProfile, ["naukri"]);
    if (!seen?.skills?.length && waited < 8000) return true;
    const p = await askPlan({ portal: "naukri", skills: seen?.skills || null, notice_period: seen?.notice_period?.slice(0, 80) || null });
    s.parts = [...(p.skills.add.length ? [{ id: "nskills", kind: "nskills", title: "Key skills", list: p.skills.add }] : []), ...(p.notice.ok ? [] : [{ id: "notice", kind: "notice", title: "Notice period", text: p.notice.text }])];
    if (!s.parts.length) return updateNext(u, s, "right");
  }
  u.since = undefined;
  await updateKeep(u);
  return true;
}
async function writeAbout(u, s) {
  s.writing = true;
  s.failed = "";
  renderUpdate();
  try {
    const r = await api("/api/profile/rewrite", { method: "POST", body: { portal: "linkedin", headline: (u.steps.find((x) => x.id === "headline")?.text || "").slice(0, 600), summary: (s.had || "").slice(0, 6000) } });
    if (!r.summary) throw new ApiError("It couldn't be written. Try again.", 502);
    s.text = r.summary;
    if (!s.free) refreshCoins();
  } catch (e) {
    s.failed = e.status === 402 ? "Not enough Sparks" : userMessage(e);
    if (e.status === 402) needSparks(e.message);
  }
  s.writing = false;
  await updateKeep(u);
  if (updateOn(u)) renderUpdate();
}
/* Saved: the next one opens by itself a moment later, so that the site is done with this one. */
async function partSaved(u, s) {
  s.saved = (s.saved || 0) + 1;
  Object.assign(s, { filled: false, pressed: false });
  Object.assign(u, { words: "Opening…", unsure: false });
  const more = s.id === "skills" ? s.n + 1 < s.list.length : s.id === "naukri" ? s.n + 1 < s.parts.length : false;
  if (!more) s.status = "saved";
  renderUpdate();
  await sleep(1200);
  return updateOn(u) && (more ? updateMore(u, s) : updateNext(u, s, "saved"));
}
async function updateMore(u, s) {
  s.n++;
  Object.assign(u, { since: undefined, gone: 0, unsure: false, late: false, words: "Opening…" });
  await updateKeep(u);
  return true;
}
async function updateNext(u, s, status) {
  s.status = status;
  Object.assign(u, { since: undefined, gone: 0, unsure: false, late: false, words: "Opening…" });
  await updateKeep(u);
  if (updateOn(u)) renderUpdate();
  return true;
}
/* Skip = this one box: one skill, one part of Naukri. Nobody uses every site: not logged in there = the whole site. */
async function skipPart(u, s) {
  if (s.alerts && !u.login) return alertSkip(u, s);
  const more = !u.login && (s.id === "skills" ? s.n + 1 < (s.list?.length || 0) : s.id === "naukri" ? s.n + 1 < (s.parts?.length || 0) : false);
  Object.assign(s, { filled: false, pressed: false });
  if (u.login) {
    for (const x of u.steps) if (x.site === s.site && !isDone(x)) { x.status = "skip"; if (x.alerts) alertNote(x, "skip"); }
    if (s.site === "naukri") await AA.updatedChange(state.me.id, { naukri: false });
    u.login = false;
    return updateNext(u, s, "skip");
  }
  u.went = more && s.id === "naukri" ? "" : u.went; // Naukri's open box goes away with the page
  return more ? updateMore(u, s) : updateNext(u, s, s.saved ? "saved" : "skip");
}
async function openAgain(u, s) {
  Object.assign(s, { filled: false, pressed: false, known: undefined });
  Object.assign(u, { since: undefined, gone: 0, unsure: false, late: false, words: "Opening…", went: "" });
  await updateKeep(u);
  renderUpdate();
}
function renderUpdate() {
  const u = state.updating;
  if (!u || state.view !== "update") return;
  const now = u.steps.find((s) => !isDone(s));
  const row = (s) => {
    const on = s === now;
    const sub = s.status === "saved" ? s.end || (s.alerts ? "On" : "Saved") : s.status === "right" ? "Already right" : s.status === "skip" ? "Skipped" : on ? u.words || "Opening…" : s.sub || "";
    return jpRow({ at: s.status === "skip" ? "off" : s.status ? "ok" : on ? "doing" : "no", title: s.title, sub, cls: on ? "pu-now" : "", dim: !on && !s.status, end: on ? jpLink("Skip", (b) => act(b, "", () => skipPart(u, s))) : null });
  };
  const links = [];
  if (now) {
    const about = now.id === "about" && now.known && !now.text && !now.writing;
    if (u.unsure && now.filled) links.push(jpLink("Yes, saved", () => partSaved(u, now)));
    if (!now.alerts && (u.unsure || (u.late && !u.login))) links.push(jpLink("Open it again", (b) => act(b, "", () => openAgain(u, now))));
    if (about) links.push(jpLink(now.failed ? "Try again" : "Write it", () => { writeAbout(u, now); }, now.free ? "" : costTip("profile_rewrite")));
    if (now.id === "about" && now.had && now.text) links.push(h("span", { class: "pu-note", text: "It replaces what stands there now. Read it before you save" }));
  }
  if (now?.alerts) links.push(...alertLinks(u, now));
  const at = (now || u.steps[u.steps.length - 1])?.site || "linkedin", site = SITE_NAME[at];
  const sites = [...new Set(u.steps.map((s) => s.site))];
  const head = u.over ? jpH(u.over.good ? (u.setup ? "You are set up" : "Your profile is ready") : "That's all for now", u.over.next)
    : u.setup ? [h("p", { class: "pu-step", text: `${sites.indexOf(at) + 1} of ${sites.length}` }), ...jpH(`Setting up ${site}`, "We fill it in. You press the button with the green line, the next one opens by itself.")] : jpH("Updating your profile", `Press Save on ${site}. The next one opens by itself.`);
  mountView(h("div", { class: "jp pu" }, h("div", { class: "jp-bd" }, ...head,
    jpRows(...u.steps.flatMap((s) => [row(s), s === now && links.length ? h("div", { class: "jp-links wrap pu-links" }, ...links) : null])))));
}
/* All through: what comes next opens by itself, the first job of the list or the job that was open already. */
async function updateDone(u) {
  if (u.ending) return;
  u.ending = true;
  const of = (site) => u.steps.filter((s) => s.site === site && !s.alerts);
  const good = (site) => of(site).length > 0 && of(site).every((s) => ["saved", "right"].includes(s.status));
  const sites = ["linkedin", "naukri"].filter(good);
  if (!u.counted) {
    u.counted = true;
    for (const portal of sites) api("/api/profile/refreshed", { method: "POST", body: { portal, via: "extension" } }).catch(() => {});
    if (u.steps.some((s) => !s.alerts)) await AA.updatedChange(state.me.id, { done: new Date().toISOString(), day: "", later: 0, left: of("linkedin").filter((s) => s.status === "skip").map((s) => s.id), ...(u.want ? { want: u.want } : {}), ...(good("naukri") ? { naukri: true } : {}) });
    await updateKeep(u);
  }
  const list = u.then?.list ? await AA.listKept(state.me.id) : null;
  const back = u.then?.back ? await chrome.tabs.get(u.then.back).catch(() => null) : null;
  u.over = { good: sites.length > 0 || u.steps.some((s) => s.alerts && ["saved", "right"].includes(s.status)), next: list ? "Opening the first job…" : back ? (u.setup ? "Now your jobs…" : "Going back to your job…") : "" };
  renderUpdate();
  while (updateOn(u) && document.visibilityState !== "visible") await sleep(300);
  await sleep(1800); // read, and the site is done saving
  if (!updateOn(u)) return;
  u.on = false;
  await updateKeep(u);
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

/* Runs in LinkedIn's and Naukri's page and its frames, about twice a second. {at: "login" | "page" | "form" | "saved" | "closed", had,
   filled, pressed, covered}. Finds the edit box by what its field says, puts our words in once, a green line around Save, and sees
   that the user pressed it. It never presses Save. On Naukri, which has no address for its edit boxes, it opens the box with its pencil. */
function profileStep({ key, kind, text, list, fill, open }) {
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
    if (el) { el.style.outline = "3px solid #16803c"; el.style.outlineOffset = "2px"; }
  };
  if (P.key !== key) { mark(null); Object.assign(P, { key, box: null, had: undefined, filled: 0, pressed: 0, opened: 0, queue: null, typed: 0, entered: false, picked: false }); }
  if (!kind) return { at: "page" };
  const roots = [document];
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
    r.addEventListener("click", (e) => { const path = e.composedPath(); if (P.box && path.includes(P.box) && path.some((x) => x === P.save || (x instanceof Element && x !== P.box && x.matches(PRESS) && isSave(x)))) P.pressed = Date.now(); }, true);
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
  const option = (want) => all('[role="option"], [role="listbox"] li, [class*="sugg" i] li, [class*="typeahead" i] li, [class*="dropdown" i] li').find((el) => shown(el) && low(el.textContent) === low(want));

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
  if (!field) {
    if (P.box) return P.pressed ? { at: "saved" } : { at: "closed" };
    if (open && document.readyState !== "loading" && Date.now() - P.opened > 4000 && (P.tries ??= {}, (P.tries[key] ??= 0) < 2)) { // Naukri: its pencil
      const near = kind === "nskills" ? /^key skills$/ : /notice period/;
      const edit = (c) => [...c.querySelectorAll('[class*="edit" i], button, a, [role="button"]')].find((x) => shown(x) && (/edit/i.test(x.getAttribute("class") || "") || /^(edit|add)\b|editonetheme/i.test(norm(x.textContent) || x.getAttribute("aria-label") || "")));
      const heads = all("h1, h2, h3, h4, span, div, p, label, a").filter((el) => el.childElementCount < 2 && low(el.textContent).length < 60 && near.test(low(el.textContent)) && shown(el));
      for (const el of heads) {
        let pencil = null;
        for (let c = el, i = 0; !pencil && c && c !== document.body && i < (kind === "nskills" ? 4 : 8); i++, c = up(c)) pencil = edit(c);
        if (pencil) { P.opened = Date.now(); P.tries[key]++; pencil.click(); break; }
      }
    }
    return { at: "page" };
  }
  Object.assign(P, at);
  if (P.had === undefined) P.had = kind === "notice" ? "" : value(field);
  if (P.pressed && Date.now() - P.pressed > 8000) P.pressed = 0; // still open: the site refused something, the user sees it there
  if (fill && kind === "nskills") {
    P.queue ??= [...list];
    const next = P.queue[0];
    if (next) {
      if (!P.typed) {
        if (leaf(at.box, next).length) P.queue.shift(); // there already
        else { put(field, next); Object.assign(P, { typed: Date.now(), entered: false }); }
      } else if (low(value(field)) !== low(next)) { P.queue.shift(); P.typed = 0; } // the site took it
      else if (option(next)) option(next).click();
      else if (!P.entered && Date.now() - P.typed > 2000) { P.entered = true; for (const t of ["keydown", "keypress", "keyup"]) field.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })); }
      else if (Date.now() - P.typed > 4000) { put(field, ""); P.queue.shift(); P.typed = 0; } // it doesn't know this one
    }
    if (!P.queue.length) P.filled ||= Date.now();
  } else if (fill && !P.filled) {
    P.filled = Date.now();
    if (kind !== "notice") put(field, text);
    else if (field.tagName === "OPTION") { field.parentElement.value = field.value; field.parentElement.dispatchEvent(new Event("change", { bubbles: true })); }
    else field.click();
  } else if (P.filled && Date.now() - P.filled < 4000 && !["notice", "nskills"].includes(kind) && norm(value(field)) === norm(P.had) && norm(P.had) !== norm(text)) put(field, text); // the page was still loading and put its own back
  if (kind === "skill" && P.filled && !P.picked && option(text)) { P.picked = true; option(text).click(); } // LinkedIn's own name for it
  mark(P.filled ? at.save : null);
  let covered = false;
  if (P.filled && window === top) {
    const r = at.save.getBoundingClientRect(), over = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
    covered = !!over && over.parentElement === document.documentElement && over !== document.body; // our box hangs on <html>
  }
  return { at: "form", had: P.had, filled: !!P.filled, pressed: !!P.pressed, covered };
}
