/* The complete setup of a job site (user, 2027-01-02, pictures dist/redesign/setup-*.png; they picked "A" of all three): LinkedIn, Naukri
   and Indeed, one at a time, each started on the website after its questions (SetupSites). For one site:
     read   its own pages are opened and read, nothing is changed
     list   whose profile it is and what will change, each thing can be taken out (server: agent/profile_setup.py)
     do     profile.js goes through the things; the boxes only this setup knows are filled by setupPage below
     check  the site is read again: only what stands there counts as saved, the rest says so
   Three ways for each thing, so nobody is ever stuck: we fill it in and the user saves; the page is open and our words are there to copy;
   skip, and it is shown as left. The last press is always the user's: Save, a switch, a choice that saves itself, "Put my resume in".
   Where the boxes are is written from memory and from the sites' help pages, NOT checked on the real sites yet.
   Plain script after alerts.js. */
const LI_PAGES = ["", "details/experience/", "details/education/", "details/skills/"]; // what is read on LinkedIn, after the profile itself
const BOXES = { // by the part's id without its number. url: page; head: the section it stands in; pen/menu: what opens its box; say: where a person finds it
  libroadcast: { url: "https://www.linkedin.com/mypreferences/d/settings/notify-network-for-updates", row: "^share (your |key )*(profile updates|job changes).*", want: "off", hint: ["Switch this off", "Else LinkedIn can tell your network about the changes, people at your company too."], say: "“Share profile updates with your network”" },
  liopen: { page: "", pen: "^open to$", menu: "^(finding|find) (a )?(new )?job", edit: "edit.{0,30}(open to work|job (seeking )?preferences)", say: "“Open to”, then “Finding a new job”" },
  headline: { page: "edit/intro/", pen: "^edit (profile )?intro", leads: "/edit/intro", say: "the pencil beside your name" },
  lijob: { page: "details/experience/", head: "^experience$", pen: "^add (an? |new )?(position|experience)", menu: "^add (an? |new )?position$", leads: "(position|experience)/(edit/forms/)?new|forms/position/new", say: "the + beside Experience" },
  liedu: { page: "details/education/", head: "^education$", pen: "^add (an? |new )?education", menu: "^add (an? |new )?education$", leads: "education/(edit/forms/)?new|forms/education/new", say: "the + beside Education" },
  nahide: { url: "https://www.naukri.com/mnjuser/settings", pen: "block compan(y|ies)", say: "Settings, then “Block companies”" },
  naresume: { say: "“Update resume”" },
  nahead: { head: "^resume headline$", say: "the pencil beside Resume headline" },
  najob: { head: "^employment$", pen: "^add employment", say: "“Add employment”" },
  naedu: { head: "^education$", pen: "^add education", say: "“Add education”" },
  nacareer: { head: "^career profile", say: "the pencil beside Career profile" },
  nasummary: { head: "^profile summary$", say: "the pencil beside Profile summary" },
  nastatus: {},
  invisible: { row: "employers can.{0,8}find you|^resume (privacy|visibility).*", yes: "^(your resume is )?(visible|searchable)|^employers can find you", say: "“Employers can find you” on your Indeed profile" },
  inresume: { say: "⋮ beside your resume, then Replace," },
  intitles: { url: "https://profile.indeed.com/preferences", sec: "^job titles$", tab: "^preferences$", pen: "^job preferences", menu: "^(add|edit) (desired )?job titles?|^job titles?$", say: "Job preferences, then “Job titles”" },
  inremote: { url: "https://profile.indeed.com/preferences", sec: "^remote$", tab: "^preferences$", pen: "^job preferences", menu: "^(add|edit) remote|^remote( work)?$", say: "Job preferences, then “Remote”" },
  inpay: { url: "https://profile.indeed.com/preferences", sec: "^minimum base pay$", tab: "^preferences$", pen: "^job preferences", menu: "^(add|edit) (minimum |desired )?(base )?pay|^pay$|^minimum (base )?pay", say: "Job preferences, then “Pay”" },
};
const boxOfPart = (s) => BOXES[s.id] || BOXES[s.id.replace(/\d+$/, "")] || null;
const WORDS_OF = { emp_type: "Employment type", exp_years: "Total experience (years)", exp_months: "Total experience (months)", ctc: "Current salary", breakdown: "Salary breakdown", notice: "Notice period", title: "Title", company: "Company", current: "“I work here now”", start_month: "Start month", start_year: "Start year", end_month: "End month", end_year: "End year", location: "Place", description: "What you did",
  skills: "Skills", school: "School", degree: "Degree", field: "Field of study", headline: "Headline", city: "City", titles: "Job titles", places: "Cities", remote: "Remote", who: "Who sees it", block: "Company", role: "Role", pay: "Salary", summary: "Summary" };
const WEEKLY = /^(headline|about|skills|nskills|notice|nahead|nasummary|(li|na)(job|edu)\d)$/; // the rest belongs to the setup only
const SKILLS_NOW = 5; // each is a Save of its own; the next ones come a week later

/* The words of a part as they go in: the user may have changed them in the list. */
const fieldsOf = (s) => (s.fields || []).map((f) => (["headline", "summary", "description"].includes(f.k) && s.text ? { ...f, v: s.text } : f));
const wantsWords = (s) => (s.id === "about" || s.write) && !s.text;
function setupUrl(u, s) {
  const b = boxOfPart(s);
  return b?.url || (s.site === "linkedin" ? `https://www.linkedin.com/in/${u.slug}/${s.byPencil ? "" : b?.page || ""}` : AA.READ_FIRST[s.site]);
}
/* Indeed's Save and Activate go by themselves, five seconds after all is filled in (user, 2027-01-02: "no risk there: do it yourself, or a timer"). Not on LinkedIn
   (it bans accounts for it), not with something empty or refused, and not once the user touched the form or pressed "Stop": then it is their press. */
const saveKey = (s) => `${s.id}-${s.n || 0}`;
const savesItself = (u, s) => s.site === "indeed" && !s.how && !(u.saveKey === saveKey(s) && u.saveStay);
function ownSave(u, s, ready, touched, label) {
  if (s.site !== "indeed") { u.save = ""; return false; }
  if (u.saveKey !== saveKey(s)) Object.assign(u, { saveKey: saveKey(s), saveAt: 0, saveStay: false, savePressed: 0 });
  if (touched || (u.savePressed && ready && Date.now() - u.savePressed > 5000)) u.saveStay = true; // the same form still stands there: our press did nothing
  u.save = ready && !u.saveStay && !u.savePressed ? label : "";
  return !u.saveStay && (!!u.save || !!u.savePressed);
}
function saveDock(u, s) {
  const a = s.alerts && s.list[s.n], key = saveKey(s);
  const go = jpBtn(u.save, async () => {
    if (u.savePressed || isDone(s) || saveKey(s) !== key) return;
    Object.assign(u, { savePressed: Date.now(), save: "", words: a ? "Turning it on…" : "Saving…" });
    await updateKeep(u); // Indeed may answer with another page
    if (!(await inPage(u, pressOwn, [!!a]))) u.saveStay = true;
    if (updateOn(u)) renderUpdate();
  });
  countDown(go, a ? "Turning it on" : "Saving", () => state.updating === u && !isDone(s) && !!u.save && !u.saveStay && saveKey(s) === key, () => go.click(), (u.saveAt ||= Date.now()));
  return jpDock(go, h("span", {}, a ? `Indeed will email you new ${a.role} jobs (${a.remote ? "Remote" : a.place}). You agree to its terms for job alerts. ` : "Look at it on the page. ", jpLink("Stop", () => { u.saveStay = true; u.save = ""; renderUpdate(); })));
}
/* Runs in Indeed's page: presses the one button we found before, and only when it is Save or Activate. */
function pressOwn(alert) {
  if (!/(^|\.)indeed\.com$/.test(location.hostname)) return false;
  const el = alert ? window.applyalterAlerts?.btn : window.applyalterSetup?.save;
  if (!el?.isConnected || el.disabled || !/^(save|activate)( job alert)?$/i.test(el.textContent.trim())) return false;
  el.click();
  return true;
}
async function lookAtPart(u, s) {
  const b = boxOfPart(s);
  const args = { key: s.id, auto: savesItself(u, s), site: s.site, how: s.how || "", find: s.find || [], fields: fieldsOf(s), box: { ...b, leads: s.how === "edit" ? "" : b.leads, pen: s.how === "edit" ? b.edit || "" : b.pen, menu: s.how === "edit" ? "" : b.menu } };
  const all = await chrome.scripting.executeScript({ target: { tabId: u.tabId, allFrames: true }, func: setupPage, args: [args], injectImmediately: true }).catch(() => []);
  const top = all.find((r) => r.frameId === 0)?.result || null;
  return ["login", "missing"].includes(top?.at) ? top : all.find((r) => r.result && ["form", "saved", "switch", "right"].includes(r.result.at))?.result || top;
}

/* ---- read, list, check */
async function sitePhase(u) {
  u.since ??= Date.now();
  if (u.phase === "list") return true; // the user's turn
  const site = u.queue[0];
  if (!site) { await updateDone(u); return false; }
  if (u.phase !== "check") return readSite(u, site, Date.now() - u.since);
  /* The look afterwards never holds anybody up (user, 2027-01-02: it turned for minutes): no answer, no login or no page in time = said so, and on. */
  if (u.offline === false && u.backAt !== u.checkAt) u.backAt = u.checkAt = Date.now(); // the time without internet doesn't count
  const limit = 15_000 + 8_000 * (readPages(u, site).length - 1), late = Date.now() - (u.checkAt ||= Date.now()) > limit;
  if (!late) try { return await readSite(u, site, Date.now() - u.since); } catch { await sleep(2000); return updateOn(u); }
  for (const s of u.steps) if (s.site === site && s.status === "saved" && !s.alerts && !isSure(s)) s.end = "Saved. We couldn’t check it";
  return siteNext(u, site);
}
/* Afterwards only the pages something was saved on, and not what was seen to arrive already (`sure`: in LinkedIn's own list): each page is 5 to 12
   seconds of waiting (recorded 2027-01-02: 20 s to look at five skills that were known to be there). */
const isSure = (s) => !!s.sure && s.sure === s.saved;
const readPages = (u, site) => (site === "indeed" ? [] : site === "naukri" ? [""] : u.phase === "check" ? LI_PAGES.filter((p, i) => u.steps.some((s) => s.site === site && s.status === "saved" && !isSure(s) && [/^(headline|about)$/, /^lijob/, /^liedu/, /^skills$/][i].test(s.id))) : LI_PAGES);
/* Its page doesn't come, or there is no login (or no account) there: never a spinner without a way on. */
async function readAgain(u) {
  Object.assign(u, { since: undefined, went: "", late: false });
  await updateKeep(u);
  renderUpdate();
}
async function skipSite(u, site) {
  const name = SITE_NAME[site], at = u.phase;
  const r = await confirmModal({ kind: "warning", raw: true, title: `Skip ${name}?`, text: `Recruiters on ${name} keep seeing your old profile. ${u.login ? "Log in on this page and we go on." : "You can also open it again."}`, confirmText: "Go on with it", cancelText: "Skip anyway" });
  if (r?.dismiss !== "cancel" || !updateOn(u) || u.phase !== at || u.queue[0] !== site) return;
  u.login = false;
  u.steps.push({ id: "login", site, title: `Your ${name} profile`, status: "skip" });
  if (site === "naukri") await AA.updatedChange(state.me.id, { naukri: false });
  await siteNext(u, site);
}
async function readSite(u, site, waited) {
  u.late = waited > 20_000; // a list that is only slow has come by then
  const pages = readPages(u, site), n = u.readAt;
  if (n >= pages.length) return sitePlan(u, site);
  const first = site === "linkedin" && pages[n] === "";
  const url = site === "naukri" ? NAUKRI_PROFILE : first ? (u.phase === "check" && u.slug ? `https://www.linkedin.com/in/${u.slug}/` : "https://www.linkedin.com/in/me/") : `https://www.linkedin.com/in/${u.slug}/${pages[n]}`;
  u.words = u.phase === "check" ? "Looking if everything is there…" : first || site === "naukri" ? "Opening your profile…" : `Reading ${{ 1: "your jobs", 2: "your education", 3: "your skills" }[LI_PAGES.indexOf(pages[n])]}…`;
  if (!(await updateGo(u, `${u.phase}-${site}-${n}`, url))) return false;
  const r = await inPage(u, readSetupPage, [site]);
  if (!updateOn(u) || !r || u.queue[0] !== site) { u.late = waited > UPDATE_LATE_MS; return true; }
  if (r.at === "login") { u.login = true; u.words = `Log in to ${SITE_NAME[site]} first`; return true; }
  if (u.login) { u.login = false; u.went = ""; u.since = undefined; return true; }
  if (first) {
    const [tab] = await ownTab();
    const slug = new URL(tab.url).pathname.match(/^\/in\/([^/]+)/)?.[1];
    if (!slug || slug === "me") { if (waited > UPDATE_LATE_MS) { u.since = undefined; u.went = ""; } return true; }
    if (slug === u.notMe) { u.words = "This is still the other account. Change it on LinkedIn: your photo at the top, Sign out"; if (waited > 15_000) { u.since = undefined; u.went = ""; } return true; }
    u.slug = slug;
  }
  // The sites load their parts one after another: read once nothing more comes.
  if (site === "naukri") { const had = JSON.stringify(u.parts || {}); u.parts = { ...u.parts, ...Object.fromEntries(Object.entries(r.parts).filter(([, v]) => v !== null)) }; if (JSON.stringify(u.parts) !== had && u.phase === "read") renderUpdate(); }
  const grown = r.text.length !== u.seenSize;
  u.seenSize = r.text.length;
  if (grown) u.seenAt = Date.now();
  const still = Date.now() - (u.seenAt || 0) > (first || site !== "linkedin" ? 0 : 1500); // a LinkedIn list comes a moment after its page (real site, 2027-01-02: read as "no skills")
  const k = first || site !== "linkedin" ? "" : { 1: "experience", 2: "education", 3: "skills" }[LI_PAGES.indexOf(pages[n])];
  const bare = !!k && new RegExp(`(^|\\n)${k}\\s*(\\n|$)`, "i").test(r.text) && r.text.length < 250; // only its title: empty, or its list is still coming. Taken for empty too early, a job would be added twice
  const ok = r.at !== "missing" && (r.text.length > 40 || bare);
  if (r.at !== "missing" && (waited < (bare || k === "skills" ? 5000 : 2000) || grown || !still || (!ok && waited < 9000))) return true;
  const seen = u.seen;
  if (site === "naukri" || first) {
    if (site === "naukri" && waited < 9000 && ["skills", "employment", "education", "career"].some((x) => r.parts[x] === null)) return true; // Naukri loads its lower parts while one scrolls: read too early, every job was "not read" (user, 2027-01-02)
    const top = (await inPage(u, extractProfile, [site])) || {};
    if (first && !top.headline && waited < 9000) return true;
    if (first && !top.summary && waited < 9000 && (u.phase !== "check" || u.steps.some((s) => s.id === "about" && s.status === "saved"))) return true; // LinkedIn sends the About late, even after the parts below it (recorded 2027-01-02). Not seen = not known, never "empty": its own box is looked at first (aboutLook)
    Object.assign(seen, { page: r.text.slice(0, 20000), who: r.who || seen.who || "", headline: top.headline || null, about: top.summary || (first ? null : ""), location: top.location || null, open_to_work: r.open || null });
    if (site === "naukri") Object.assign(seen, { headline: r.parts.headline, about: r.parts.summary, experience: r.parts.employment, education: r.parts.education, career: r.parts.career, skills: r.parts.skills === null ? null : r.parts.skills.split("\n").filter((x) => x.length <= 60).slice(0, 200), notice_period: top.notice_period?.slice(0, 80) || null });
  } else {
    seen[k] = !ok ? null : k === "skills" ? [...new Set(r.text.split("\n").map((x) => x.trim()).filter((x) => x && x.length <= 60 && !/endorse|^\d/i.test(x)))].slice(0, 200) : r.text.slice(0, k === "experience" ? 20000 : 8000);
  }
  Object.assign(u, { readAt: n + 1, since: undefined, late: false });
  await updateKeep(u);
  return true;
}
/* What stands there is known: the list, or after the work what really arrived. */
async function sitePlan(u, site) {
  const cut = (x, n) => (typeof x === "string" ? x.slice(0, n) : null);
  const x = u.seen;
  const p = await api("/api/setup/plan", { method: "POST", ...(u.phase === "check" ? { timeoutMs: 10_000 } : {}), body: { site, headline: cut(x.headline, 600), about: cut(x.about, 6000), location: cut(x.location, 200), open_to_work: x.open_to_work || null, experience: cut(x.experience, 20000), education: cut(x.education, 8000), skills: x.skills || null, notice_period: cut(x.notice_period, 80), career: cut(x.career, 4000) } });
  if (!updateOn(u)) return false;
  if (u.phase === "check") return siteChecked(u, site, p);
  const steps = p.parts.filter((s) => u.setup || WEEKLY.test(s.id)).map(({ ok, unread, ...s }) => ({ ...s, n: 0, status: ok ? "right" : unread ? "unseen" : "", ...(unread ? { end: s.sub } : {}) }));
  const hung = new Set(steps.filter((s) => /job\d$/.test(s.id) && !s.status).flatMap((s) => s.fields.find((f) => f.k === "skills")?.v || []));
  for (const s of steps) {
    if (s.id === "skills" && !s.status) { // five a job go in with the jobs; of the others the ones asked for most
      const left = s.list.filter((k) => !hung.has(k));
      s.list = left.slice(0, SKILLS_NOW);
      s.later = left.length - s.list.length;
      s.sub = s.list.join(", ");
      if (!s.list.length) Object.assign(s, { status: "right", end: hung.size ? "They go in with your jobs" : "" });
    }
    if (s.id === "libroadcast") s.off = true; // not ticked by itself (user, 2027-01-02); each box of a job has its own "Notify network", and that one we always switch off
    if (s.id === "about" && !s.status) Object.assign(s, { had: x.about || "", known: x.about !== null || site !== "linkedin" });
  }
  if (u.setup) {
    const al = await AA.alertsWhat(state.me, api).catch(() => null);
    steps.push(...AA.alertStep(site, `${SITE_NAME[site]} job alerts`, al?.[site], site === "linkedin" ? al?.all : null).map((s) => ({ ...s, status: "" })));
    if (al?.on?.includes(site)) steps.push({ id: `${site}alerts`, site, alerts: true, title: `${SITE_NAME[site]} job alerts`, sub: "", status: "right", end: "Already on" });
  }
  Object.assign(u, { steps: [...u.steps.filter((s) => s.site !== site), ...steps], newer: p.newer || "", extra: p.extra || [], name: p.name || "", want: site === "linkedin" ? p.want : u.want, since: undefined });
  if (!steps.some((s) => !s.status)) return siteNext(u, site); // nothing to change
  u.phase = "list";
  await updateKeep(u);
  renderUpdate();
  for (const s of steps) if (!s.status && wantsWords(s) && s.free && s.known !== false) { await writeWords(u, s); break; } // the first one is free: read it before saying yes
  return true;
}
async function siteChecked(u, site, p) {
  const now = new Map(p.parts.map((x) => [x.id, x]));
  const plain = (x) => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const stands = plain([u.seen.page, u.seen.headline, u.seen.about, u.seen.experience].join(" ")); // the user may have changed our words: what was saved counts
  const missing = (s, x) => s.list.filter((k) => (x.list || []).includes(k)).length; // one skipped, or one the site doesn't know, is no failure
  for (const s of u.steps) {
    const x = now.get(s.id);
    if (s.site !== site || s.alerts || s.status !== "saved" || !x || x.ok || ["switch", "file", "hand"].includes(s.how) || isSure(s) || /^(li|na)?open$|^nahide$|^nacareer$|^in/.test(s.id)) continue;
    const there = x.unread || (s.id === "headline" && u.seen.headline === null) || (s.text && stands.includes(plain(s.text).slice(0, 60).trim())) || (s.list ? missing(s, x) <= (s.id === "skills" && s.saved ? s.list.length - s.saved : s.list.length - 1) : s.how === "add" ? x.how !== "add" : s.id === "about" && !u.seen.about && u.seen.about !== "");
    if (!there) Object.assign(s, { status: "unseen", end: "Not on your profile yet. Please look at it" });
  }
  return siteNext(u, site);
}
/* Every thing was done or skipped: look again, unless there is nothing to look at. */
async function siteOver(u) {
  const site = u.queue[0];
  if (!site) { await updateDone(u); return false; }
  const look = site !== "indeed" && u.steps.some((s) => s.site === site && s.status === "saved" && !s.alerts);
  if (!look || (site === "linkedin" && !readPages({ ...u, phase: "check" }, site).length)) return siteNext(u, site);
  Object.assign(u, { phase: "check", checkAt: Date.now(), readAt: 0, seen: {}, seenSize: 0, since: undefined });
  await updateKeep(u);
  renderUpdate();
  return true;
}
async function siteNext(u, site) {
  const own = u.steps.filter((s) => s.site === site);
  if (u.setup) await api("/api/setup/site", { method: "POST", timeoutMs: 10_000, body: { site, steps: own.map((s) => ({ id: s.id, title: s.title.slice(0, 120), status: s.status || "skip" })) } }).catch(() => {});
  Object.assign(u, { queue: u.queue.slice(1), phase: "read", readAt: 0, seen: {}, seenSize: 0, since: undefined, went: "" });
  await updateKeep(u);
  if (!u.queue.length) { await updateDone(u); return false; }
  return true;
}

/* ---- the look afterwards and the end of a site (user, 2027-01-02, picture dist/redesign/linkedin-done-a.png): every thing with what came of it on one
   line, what was changed first; then the next site opens by itself after five seconds. */
function endRows(u) {
  const word = (s) => (s.status === "unseen" ? (/read/.test(s.end || "") ? "Not read" : "Please check") : s.later ? "Finish later" : s.status === "skip" ? "Skipped" : s.status === "right" ? (s.alerts ? "Already on" : s.id === "libroadcast" ? "Off" : "Already right") : /check/i.test(s.end || "") ? "Saved, please check" : AA.resultOf({ ...s, end: "" }) || "Saved");
  const place = { unseen: 0, saved: 1, right: 2, skip: 3 };
  return u.steps.filter((s) => s.status && !s.off).sort((a, b) => place[a.status] - place[b.status]).flatMap((s) => (s.alerts && s.list && s.status === "saved"
    ? s.list.flatMap((a, i) => ((s.skipped || []).includes(i) ? [] : [{ s, title: `${a.role} alert`, word: "On" }]))
    : [{ s, title: s.alerts && s.site !== "gmail" ? "Job alerts" : s.title.replace(/^Job at /, ""), word: word(s) }]));
}
/* Was its page looked at again? Alerts were seen switched on before. */
function lookedAt(u, s) {
  if (s.alerts || s.status !== "saved") return true;
  const page = s.site !== "linkedin" ? "" : LI_PAGES[/^lijob/.test(s.id) ? 1 : /^liedu/.test(s.id) ? 2 : s.id === "skills" ? 3 : 0];
  return readPages(u, s.site).indexOf(page) < u.readAt;
}
/* A button that presses itself after five seconds, where the person said yes before (user, 2027-01-02). `on` = still wanted; `from` = when it began, so that
   a redrawn button goes on counting and doesn't begin again. */
function countDown(btn, label, on, go, from = Date.now(), secs = 5) {
  const left = () => secs - Math.floor((Date.now() - from) / 1000), say = () => { btn.querySelector("span").textContent = `${label} in ${Math.max(1, left())}`; };
  btn.classList.add("ps-count");
  btn.style.setProperty("--secs", `${secs}s`);
  btn.style.setProperty("--since", `${from - Date.now()}ms`);
  say();
  const timer = setInterval(() => {
    if (state.view !== "update" || !on() || btn.disabled || !btn.isConnected || navigator.onLine === false) return clearInterval(timer);
    if (left() > 0 || document.visibilityState !== "visible") return say();
    clearInterval(timer);
    go();
  }, 250);
}
/* While a site is read (user, 2027-01-02, picture dist/redesign/reading-a.png: "it looks so empty"): what is read, what was found, and what comes next. */
const DATES = /\b(19|20)\d\d\s*(to|-|–|—)\s*([a-z]{3,9}\.?\s+)?((19|20)\d\d|present|till date|now)/gi;
function readRows(u, site) {
  const n = (x) => (x ? `${x} found` : "Read"), jobs = (t) => n((t || "").match(DATES)?.length);
  if (site === "linkedin") { // headline and About stand on one page, but nobody knows them as one thing (user, 2027-01-02)
    const x = u.seen || {}, at = u.readAt;
    const rows = [[0, "Headline", "The line under your name", x.headline ? "Found" : "Read"], [0, "About", "Your introduction", x.about ? "Found" : "Read"], [1, "Jobs", "Where you work and worked", jobs(x.experience)], [2, "Education", "Your college and degree", "Read"], [3, "Skills", "What recruiters search for", n(x.skills?.length)]];
    const next = rows.findIndex(([page]) => page >= at);
    return rows.map(([page, title, sub, word], i) => ({ title, sub, word: page < at ? word : "", at: page < at ? "ok" : i === next ? "doing" : "no" }));
  }
  if (site !== "naukri") return [{ title: "Your profile", sub: "What stands there today", word: "", at: "doing" }];
  const p = u.parts || {}; // one page; its parts come while one scrolls
  return [["headline", "Resume headline", "The line recruiters see first", () => "Found"], ["skills", "Key skills", "What recruiters search for", (t) => n(t.split("\n").filter(Boolean).length)], ["employment", "Jobs", "Where you work and worked", jobs], ["education", "Education", "Your college and degree", () => "Found"], ["career", "Role and cities", "The work you want", () => "Found"]]
    .map(([k, title, sub, word]) => (typeof p[k] === "string" ? { title, sub, word: p[k] ? word(p[k]) : "Empty", at: "ok" } : { title, sub, word: "", at: "no" }))
    .map((r, i, all) => (r.at === "no" && all.findIndex((x) => x.at === "no") === i ? { ...r, at: "doing" } : r));
}
const MARK_OF = { saved: "ok", right: "ok", unseen: "bad", skip: "off" };
/* What nobody has gone through yet, as on the website (partsLeft in SetupSites.tsx): the sites, their alerts alone, Gmail last. */
function partAfter(a, was) {
  for (const s of ["linkedin", "naukri", "indeed"]) {
    if (s === was || (a.answers && !a.answers.accounts.includes(s))) continue;
    if (!a.sites[s].state) return { name: SITE_NAME[s], what: { site: s } };
    if (a.alerts_left?.includes(s)) return { name: `${SITE_NAME[s]} job alerts`, what: { only: s } };
  }
  return a.gmail_left && was !== "gmail" ? { name: "Connect Gmail", what: { only: "gmail" } } : null;
}
/* The next site in its own tab, or back to the website; this tab is ours and everything in it is saved. */
async function endGo(u, next, btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const back = await chrome.tabs.get(u.then.back).catch(() => null);
    if (!next || !(await AA.startSetup(state.me, api, { ...next.what, here: back }))) {
      if (back) await chrome.tabs.update(back.id, { active: true });
      else await chrome.tabs.create({ url: `${state.baseUrl}/dashboard?setup=1` });
    }
    await chrome.tabs.remove(u.tabId);
  } catch (e) { btn.disabled = false; showErrorModal(userMessage(e)); }
}

async function listDone(u, site) {
  if (!u.steps.some((s) => s.site === site && !s.status)) return;
  u.steps = u.steps.filter((s) => !(s.id === "libroadcast" && s.off)); // never chosen: nothing that was left out
  for (const s of u.steps) if (s.site === site && s.off) s.status = "skip";
  const old = {};
  for (const s of u.steps) if (s.site === "linkedin" && !s.status) { if (s.id === "headline" && u.seen.headline && s.text) old.headline = u.seen.headline; if (s.id === "about" && u.seen.about) old.about = u.seen.about; }
  await keepOld(u, old);
  Object.assign(u, { phase: "do", since: undefined, went: "", open: "", edit: "" });
  await updateKeep(u);
  renderUpdate();
}
/* The words that stood there before us, on this computer only. The first ones are the user's own, later ones may be ours. */
async function keepOld(u, old) {
  if (Object.keys(old).length) await AA.updatedChange(state.me.id, { slug: u.slug, old: { ...old, ...((await AA.updatedAll())[state.me.id]?.old || {}) } });
}
/* Another person's login in this browser: nothing was changed there. */
async function notMe(u, site) {
  Object.assign(u, { phase: "read", readAt: 0, seen: {}, seenSize: 0, steps: u.steps.filter((s) => s.site !== site), notMe: site === "linkedin" ? u.slug : "", slug: "", since: undefined, went: "" });
  await updateKeep(u);
  renderUpdate();
  await confirmModal({ title: `Log in with your own ${SITE_NAME[site]}`, text: `Nothing was changed. Sign out on ${SITE_NAME[site]} and log in with your account, we go on from there.`, confirmText: "OK", cancelText: "" });
}
async function writeWords(u, s) {
  if (s.writing) return;
  Object.assign(s, { writing: true, failed: "" });
  renderUpdate();
  try {
    const r = await api("/api/profile/rewrite", { method: "POST", body: { portal: s.site, headline: (u.steps.find((x) => ["headline", "nahead"].includes(x.id) && x.site === s.site)?.text || "").slice(0, 600), summary: String(s.had || "").slice(0, 6000) } });
    if (!r.summary) throw new ApiError("It couldn't be written. Try again.", 502);
    s.text = r.summary;
    for (const x of u.steps) x.free = false;
    refreshCoins();
  } catch (e) {
    s.failed = e.status === 402 ? "Not enough Sparks" : userMessage(e);
    if (e.status === 402) needSparks(e.message);
  }
  s.writing = false;
  await updateKeep(u);
  if (updateOn(u)) renderUpdate();
}

/* ---- the resume file: pressing our button is the user's "Upload" */
async function fileTick(u, s, waited) {
  if (!(await updateGo(u, s.site === "naukri" ? "naukri" : s.id, setupUrl(u, s)))) return false;
  if (s.asked && !s.put) {
    const at = await chrome.scripting.executeScript({ target: { tabId: u.tabId }, world: "MAIN", func: () => window.applyalterResume?.at || "" }).then((x) => x?.[0]?.result, () => "");
    if (at === "put") { Object.assign(s, { put: Date.now(), asked: false }); u.todo = false; await updateKeep(u); return true; }
    if (at === "ask" || at === "pressed") { u.todo = at === "ask"; u.late = false; u.ready = false; u.words = at === "ask" ? "Press “Replace resume” on the page" : "Uploading…"; return true; }
    Object.assign(s, { asked: false, tried: true }); // Cancel, a reload, or nothing came: the button again
    u.todo = false;
  }
  let r = await inPage(u, putResume, [null]);
  if (s.site === "indeed" && r?.at === "page") { // a resume is there already: no place for a file on the page, it is replaced in that file's own menu
    r = await inPage(u, resumeMenu);
    u.old = r?.old || "";
  }
  if (r?.at === "login") { u.login = true; u.words = `Log in to ${SITE_NAME[s.site]} first`; return true; }
  if (u.login) { u.login = false; u.went = ""; return true; }
  if (s.put && s.site === "indeed") { // then a page "Review your resume": without its "Save resume" nothing is changed (the real page, 2027-01-02)
    const at = await inPage(u, saveReview);
    if (at) {
      Object.assign(u, { ready: false, late: false, todo: at === "ask", words: at === "ask" ? "Press “Save resume” on the page" : "Saving your resume…" });
      Object.assign(s, { put: Date.now(), reviewed: true });
      return true;
    }
    u.todo = false;
  }
  if (s.put) {
    // "Uploaded" only when its name stands on the page; else the user is asked to look
    const same = !s.reviewed && String(u.oldWas || "").toLowerCase().includes(String(s.file || "").toLowerCase()); // the old file has the same name: its name proves nothing before the review page
    const there = !same && Date.now() - s.put > 2500 && (await inPage(u, (name) => (document.body?.innerText || "").toLowerCase().includes(name), [String(s.file || "").toLowerCase()]));
    if (!there && Date.now() - s.put < 45_000) { u.words = "Uploading…"; return true; }
    s.end = there ? "Uploaded" : "Sent. Please check that it is there";
    return partSaved(u, s);
  }
  u.ready = r?.at === "ready";
  u.words = u.ready ? "Your resume is ready to go in" : waited > UPDATE_LATE_MS ? `Use ${boxOfPart(s).say} on the page` : "Opening…";
  u.late = !u.ready && waited > UPDATE_LATE_MS;
  return true;
}
async function giveResume(u, s) {
  if (s.put) return;
  const online = () => { if (navigator.onLine === false) throw new ApiError(MSG.offline, 0); };
  online();
  let res = null;
  for (let i = 0; i < 3 && !(res && res.status < 500); i++) { // our server just starting again is no reason to stop here
    if (i) await sleep(2000);
    res = await fetch(`${state.baseUrl}/api/resume/view`, { credentials: "include", headers: accountHeaders() }).catch(() => null);
  }
  if (!res) throw new ApiError("We couldn't reach ApplyAlter. Check your internet and press it again.", 0);
  if (!res.ok) throw new ApiError("Your resume couldn't be opened. Try again.", res.status);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "Resume.pdf";
  const bytes = new Uint8Array(await res.arrayBuffer());
  let b64 = "";
  for (let i = 0; i < bytes.length; i += 32768) b64 += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const file = { name, mime: res.headers.get("Content-Type") || "application/pdf", b64: btoa(b64) };
  const r = s.site === "indeed" && u.old
    ? await chrome.scripting.executeScript({ target: { tabId: u.tabId }, world: "MAIN", func: replaceResume, args: [file] }).then((x) => x?.[0]?.result, () => null)
    : await inPage(u, putResume, [file]);
  if (r?.at === "ask") { // Indeed's own question: fileTick goes on once they pressed
    Object.assign(s, { asked: true, file: name });
    u.oldWas = u.old;
    return updateKeep(u);
  }
  if (r?.at !== "put") online();
  if (r?.at !== "put") throw new ApiError(`${s.site === "indeed" && u.old ? "Indeed’s menu didn’t open as we know it. Press ⋮ beside your resume there, then Replace" : `The page didn't take it. Use ${boxOfPart(s).say} there`}.`, 409);
  Object.assign(s, { put: Date.now(), file: name });
  await updateKeep(u);
}
/* Our words to copy, when the page isn't understood. */
function copyRows(s, lacks = null) {
  const all = s.id === "about" ? [["About", s.text]] : s.list ? [["Skills", (s.id === "skills" ? [s.list[s.n]] : s.list).join(", ")]] : s.fields ? fieldsOf(s).filter((f) => f.kind !== "check" && f.k !== "who").filter((f) => !lacks?.length || lacks.includes(f.k)).map((f) => [WORDS_OF[f.k] || f.k, [f.v].flat().join(", ")]) : [];
  return all.filter(([, v]) => v).map(([k, v]) => h("div", { class: "ps-copy" }, h("span", {}, h("small", { text: k }), h("span", { text: v })), jpLink("Copy", async () => { await writeClipboard(v); toast("Copied"); })));
}

/* Runs in the page while it is read: {at, text, who, open, parts}. Changes nothing; it only scrolls, or the sites don't load the rest. */
function readSetupPage(site) {
  if (!document.body) return null;
  const norm = (x) => String(x || "").replace(/\b\w*OneTheme\b/g, "").replace(/[ \t\u00a0]+/g, " ").trim();
  const shown = (el) => el.getClientRects().length > 0;
  if (/^\/(login|authwall|checkpoint|uas|signup|nlogin|account\/login)/i.test(location.pathname) || /^secure\.indeed\./.test(location.hostname) || document.querySelector('form input[name="session_password"]')) return { at: "login", text: "" };
  const main = document.querySelector("main") || document.body;
  const text = norm(main.innerText ?? main.textContent).replace(/\n\s*\n+/g, "\n");
  if ([...main.querySelectorAll("h1, h2, h3, p, span, div")].some((x) => !x.childElementCount && shown(x) && /^(this page doesn.{1,3}t exist|page not found)\.?$/i.test(norm(x.textContent)))) return { at: "missing", text: "" };
  for (const el of [document.scrollingElement, main, main.parentElement]) if (el && el.scrollHeight > el.clientHeight + 50) el.scrollTop += Math.max(400, el.clientHeight);
  const out = { at: "page", text, who: "", open: "", parts: {} };
  if (site === "linkedin") {
    out.who = norm((main.querySelector("h1") || main.querySelector("h2"))?.textContent).slice(0, 80);
    /* Its own line says who sees it: "Open to work · Recruiters only" (real page, 2027-01-02). The frame on a photo counts on the person's own photo only:
       others in the feed below have one too. */
    const line = [...main.querySelectorAll("h2, h3, p, span, div, strong, a")].filter((el) => !el.childElementCount && shown(el)).map((el) => norm(el.textContent)).find((t) => /^open to work( ?[·•|-] ?.{2,40})?$/i.test(t)) || "";
    const first = out.who.split(" ")[0].toLowerCase();
    const all = [...main.querySelectorAll("img[alt]")].some((i) => /#?open_?\s?to_?\s?work/i.test(i.alt) && !!first && i.alt.toLowerCase().includes(first));
    out.open = /recruiters/i.test(line) ? "recruiters" : all || /all|everyone|public|anyone/i.test(line.replace(/^open to work/i, "")) ? "everyone" : line ? "recruiters" : "";
  }
  if (site === "naukri") {
    /* Its parts are boxes called "lazy…" (lazyKeySkills, lazyResumeHead), empty until they come into view. */
    const empty = [...document.querySelectorAll('[id^="lazy"]')].find((el) => !norm(el.textContent) && shown(el));
    empty?.scrollIntoView?.({ block: "center" });
    /* A section = its title outside the "Quick links", and the smallest box that holds more than the title and its pencil. */
    const OTHER = /^(resume|resume headline|key skills|employment|education|it skills|projects|profile summary|accomplishments|(your )?career profile|personal details|basic details|languages)$/i;
    const lines = (box, drawn = false) => { // each piece of text by itself: "Resume headline" and the pencil's "editOneTheme" stand glued together
      const w = document.createTreeWalker(box, 4), out = [];
      while (w.nextNode()) if (!w.currentNode.parentElement?.closest("script, style") && (!drawn || shown(w.currentNode.parentElement))) { const x = norm(w.currentNode.data); if (x) out.push(x); }
      return out;
    };
    const section = (rx) => {
      for (const hd of main.querySelectorAll("h1, h2, h3, h4, span, div, label, p")) {
        if (hd.children.length > 3 || hd.closest('a, li, nav, [class*="quick" i]') || !rx.test(norm(hd.textContent)) || !shown(hd)) continue;
        /* Its own box on the real site (recorded 2027-01-02): all of it, and nothing that isn't drawn. Not by what stands next: a job can have a line "Projects"
           in it, and the whole Employment was taken for empty. */
        const own = hd.closest('[id^="lazy"]');
        if (own) return lines(own, true).filter((x) => x !== norm(hd.textContent) && !/^(edit|add( \S+)*|update|delete)$/i.test(x)).join("\n").slice(0, 8000);
        for (let box = hd.parentElement, i = 0; i < 5 && box && box !== main && box !== document.body; i++, box = box.parentElement) {
          if (lines(box).some((x) => x !== norm(hd.textContent) && OTHER.test(x))) return ""; // the next section is in it: this one is empty
          const rest = lines(box).filter((x) => x !== norm(hd.textContent) && !/^(edit|add( \w+)*|update|delete)$/i.test(x)).join("\n");
          if (rest.length > 2) return rest.slice(0, 8000);
        }
        return "";
      }
      return null;
    };
    out.parts = { skills: section(/^key skills$/i), headline: section(/^resume headline$/i), summary: section(/^profile summary$/i), employment: section(/^employment$/i), education: section(/^education$/i), career: section(/^(your )?career profile$/i) };
    out.who = norm(main.querySelector('[class*="fullname" i], [class*="userName" i], h1')?.textContent).slice(0, 80);
  }
  return out;
}
/* Runs in Indeed's page after the file went in: "" = not its review page, "wait", "ask" = our press did nothing, the red line is on "Save resume". It is the same file
   the ten seconds were about, so it is pressed by us. */
function saveReview() {
  if (!/^\/document\//.test(location.pathname)) return "";
  const b = [...document.querySelectorAll("button, [role=button]")].find((x) => x.getClientRects().length && /^save resume$/i.test((x.getAttribute("aria-label") || x.textContent).trim()));
  if (!b || b.disabled || b.getAttribute("aria-disabled") === "true") return "wait";
  const P = (window.applyalterReview ??= { n: 0, at: 0 });
  if (Date.now() - P.at < 5000) return P.n > 2 ? "ask" : "wait";
  P.at = Date.now();
  if (++P.n > 2) {
    b.style.outline = "3px solid #ff3b30";
    b.style.outlineOffset = "3px";
    return "ask";
  }
  for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) b.dispatchEvent(new (t.startsWith("pointer") ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window, button: 0, pointerType: "mouse", isPrimary: true, detail: 1 }));
  return "wait";
}
/* Runs in Indeed's page (its profile recorded 2027-01-02): {at: "ready", old: the file that stands there}. Presses nothing. */
function resumeMenu() {
  if (/^secure\.indeed\./.test(location.hostname)) return { at: "login" };
  const shown = (el) => el.getClientRects().length > 0;
  for (const b of document.querySelectorAll('button[aria-label*="resume options" i]')) {
    if (!shown(b)) continue;
    for (let c = b.parentElement, i = 0; c && i < 7; c = c.parentElement, i++) {
      if (c.querySelectorAll('button[aria-label*="resume options" i]').length > 1) break;
      const old = [...c.querySelectorAll("*")].find((x) => !x.childElementCount && /\.(pdf|docx?|rtf|txt)$/i.test(x.textContent.trim()));
      if (old) return { at: "ready", old: old.textContent.trim().slice(0, 120) };
    }
  }
  return { at: "page" };
}
/* Runs in Indeed's page, in its own world: opens the menu of that file, presses "Replace" and hands the page our file where it would open the computer's file
   window. The names are from Indeed's help ("Upload to replace resume", "Replace file"); the page really says "Replace file" (recorded 2027-01-02). Nothing else is ever pressed there. */
async function replaceResume(file) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), shown = (el) => el.getClientRects().length > 0, words = (el) => (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim();
  const bytes = Uint8Array.from(atob(file.b64), (c) => c.charCodeAt(0));
  let done = false, keep = false;
  const give = (el) => {
    const t = new DataTransfer();
    t.items.add(new File([bytes], file.name, { type: file.mime }));
    el.files = t.files;
    done = true;
    for (const e of ["input", "change"]) el.dispatchEvent(new Event(e, { bubbles: true }));
  };
  const P = HTMLInputElement.prototype, was = { click: P.click, showPicker: P.showPicker };
  P.click = function () { return this.type === "file" ? give(this) : was.click.call(this); };
  if (was.showPicker) P.showPicker = function () { return this.type === "file" ? give(this) : was.showPicker.call(this); };
  const back = () => { P.click = was.click; if (was.showPicker) P.showPicker = was.showPicker; };
  try {
    const box = (b) => { let c = b; for (let i = 0; i < 7 && c.parentElement && c.parentElement.querySelectorAll('button[aria-label*="resume options" i]').length < 2; i++) c = c.parentElement; return c; };
    const dots = [...document.querySelectorAll('button[aria-label*="resume options" i]')].find((b) => shown(b) && [...box(b).querySelectorAll("*")].some((x) => !x.childElementCount && /\.(pdf|docx?|rtf|txt)$/i.test(x.textContent.trim()))); // the name by itself: as one text it is "resume.pdfJust now"
    if (!dots) return { at: "page" };
    const before = new Set(document.querySelectorAll("*"));
    /* As a mouse does it: some parts of this page listen to the press and not to the click. */
    const press = (el) => { for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) el.dispatchEvent(new (t.startsWith("pointer") ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window, button: 0, pointerType: "mouse", isPrimary: true, detail: 1 })); };
    /* The menu stands in the page all the time, hidden; the button names its own (aria-controls). Only that one: the other resume has a menu too. */
    const own = () => document.getElementById(dots.getAttribute("aria-controls") || "") || null;
    const lines = () => [...(own() || document).querySelectorAll('[role="option"], [role="menuitem"]')].filter((x) => words(x).length < 60);
    const ask = () => [...document.querySelectorAll('[role="dialog"]')].filter(shown).flatMap((d) => [...d.querySelectorAll("button, [role=button]")]).find((x) => shown(x) && /^replace( resume| file)?$|^(continue|yes)\b/i.test(words(x)));
    const open = !!ask(); // it stands there from the last try
    if (!open) press(dots);
    let seen = [];
    for (let i = 0; i < 40 && !done && !open; i++) {
      await wait(150);
      seen = lines();
      const hit = seen.find((x) => /^(upload to replace|replace)\b/i.test(words(x)) && (shown(x) || (own() && i > 12)));
      if (hit) { press(hit); break; }
    }
    /* Then Indeed asks "Replace your resume? This will delete your current resume" (the real page, 2027-01-02). We press that too (user, 2027-01-02): the ten seconds
       before it said that the old file goes for good. Should our press do nothing, the red line: then theirs, and our file waits for it. */
    for (let i = 0; i < 40 && !done; i++) {
      await wait(150);
      const el = [...document.querySelectorAll('input[type="file"]')].find((x) => !before.has(x) && !/^image/i.test(x.accept || ""));
      if (el && !done) give(el);
      const b = !done && ask();
      if (b) {
        keep = true;
        const state = (window.applyalterResume = { at: "ask" }), until = Date.now() + 180_000;
        let pressed = 0, byUs = true;
        b.addEventListener("click", () => { pressed = Date.now(); state.at = "pressed"; }, true);
        const timer = setInterval(() => {
          const box = pressed && [...document.querySelectorAll('input[type="file"]')].find((x) => !before.has(x) && !/^image/i.test(x.accept || ""));
          if (box && !done) give(box);
          if (done) state.at = "put";
          else if (byUs && pressed && b.isConnected && Date.now() - pressed > 3000) { byUs = false; pressed = 0; state.at = "ask"; b.style.outline = "3px solid #ff3b30"; b.style.outlineOffset = "3px"; }
          else if (!pressed && !b.isConnected) state.at = "closed"; // Cancel
          else if (Date.now() > until || (pressed && Date.now() - pressed > 15_000)) state.at = "nofile";
          if (!["ask", "pressed"].includes(state.at)) { clearInterval(timer); back(); }
        }, 200);
        press(b);
        return { at: "ask" };
      }
    }
    return done ? { at: "put" } : { at: "nomenu", seen: seen.map(words).slice(0, 8) };
  } finally {
    if (!keep) back();
  }
}
/* Runs in the page: is there a place for a resume file ("ready"), and with a file: put it there. */
function putResume(file) {
  if (/^\/(login|nlogin|account\/login)/i.test(location.pathname) || /^secure\.indeed\./.test(location.hostname)) return { at: "login" };
  const all = [...document.querySelectorAll('input[type="file"]')].filter((el) => !el.disabled && !/^image/i.test(el.accept || ""));
  const el = all.find((x) => /pdf|doc/i.test(x.accept || "") || /resume|cv/i.test(`${x.id} ${x.name}`)) || (all.length === 1 ? all[0] : null);
  if (!el) return { at: "page" };
  if (!file) return { at: "ready" };
  const bytes = Uint8Array.from(atob(file.b64), (c) => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], file.name, { type: file.mime }));
  el.files = dt.files;
  for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
  return { at: "put" };
}

/* Runs in the page and its frames, about twice a second: opens the part's box, puts the words in once, a red line on Save. {at: "login" |
   "missing" | "page" | "form" | "switch" | "right" | "saved" | "closed", filled, pressed, covered, pick, lacks: [what it couldn't fill in]}.
   As in profileStep: Save and everything that saves itself is NEVER pressed here, what comes before it is, twice at most. */
function setupPage({ key, site, auto, how, find, fields, box }) {
  if (!document.body || location.protocol === "chrome-extension:") return null;
  const norm = (x) => String(x || "").replace(/\b\w*OneTheme\b/g, "").replace(/\s+/g, " ").trim();
  const low = (x) => norm(x).toLowerCase();
  const rx = (x) => (x ? new RegExp(x, "i") : null);
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  if (window === top && (/^\/(login|authwall|checkpoint|uas|signup|nlogin|account\/login)/i.test(location.pathname) || /^secure\.indeed\./.test(location.hostname) || document.querySelector('form input[name="session_password"]'))) return { at: "login" };
  if (window === top && [...document.querySelectorAll("h1, h2, h3, p, span, div")].some((x) => !x.childElementCount && shown(x) && /^(this page doesn.{1,3}t exist|page not found)\.?$/.test(low(x.textContent)))) return { at: "missing" };
  const P = (window.applyalterSetup ??= {});
  /* The red line on what to press now; `ask` = a box only they can fill in gets one too, and is what comes into view. */
  const mark = (el) => {
    if (P.green === el) return;
    if (P.green) P.green.style.outline = P.green.style.outlineOffset = "";
    P.green = el || null;
    if (el) { el.style.outline = "3px solid #ff3b30"; el.style.outlineOffset = "2px"; el.scrollIntoView?.({ block: "center" }); }
    if (!el) hint(null);
  };
  /* A small dark note under a box only they can fill in. Nobody can press it, it goes while they are in the box, and nothing here reads it. */
  function hint(el, title = "", sub = "") {
    let n = document.getElementById("applyalter-hint");
    if (!el || !shown(el) || el.getAttribute("aria-expanded") === "true" || (el.getRootNode().activeElement === el && el.tagName !== "INPUT")) return void n?.remove();
    const home = el.closest('dialog, [role="dialog"], .lightbox') || document.body;
    if (!n || n.parentElement !== home) {
      n?.remove();
      n = document.createElement("div");
      n.id = "applyalter-hint";
      n.setAttribute("aria-hidden", "true");
      n.style.cssText = "position:fixed;left:0;top:0;z-index:2147483646;width:330px;max-width:80vw;padding:13px 16px;border-radius:12px;background:#13241b;color:#fff;box-shadow:0 8px 26px rgba(0,0,0,.32);font:400 13px/1.45 system-ui,sans-serif;text-align:left;pointer-events:none;box-sizing:border-box";
      n.append(document.createElement("i"), document.createElement("b"), document.createElement("span"));
      n.children[0].style.cssText = "position:absolute;left:26px;width:14px;height:14px;background:#13241b;transform:rotate(45deg)";
      n.children[1].style.cssText = "display:block;font-size:14px;font-weight:600;color:#fff";
      n.children[2].style.cssText = "color:#fff;opacity:.82";
      home.append(n);
    }
    if (n.children[1].textContent !== title) n.children[1].textContent = title;
    if (n.children[2].textContent !== sub) n.children[2].textContent = sub;
    const r = el.getBoundingClientRect(), me = n.getBoundingClientRect(), up = r.bottom + me.height + 30 > innerHeight;
    n.style.left = `${(parseFloat(n.style.left) || 0) + r.left - me.left}px`; // from where it stands now: a window that is moved by CSS moves "fixed" too
    n.style.top = `${(parseFloat(n.style.top) || 0) + (up ? r.top - me.height - 16 : r.bottom + 16) - me.top}px`;
    n.children[0].style.top = up ? "auto" : "-6px";
    n.children[0].style.bottom = up ? "-6px" : "auto";
  }
  if (P.key !== key) { mark(null); Object.assign(P, { key, box: null, save: null, st: {}, ours: new Map(), pressed: 0, was: false, touched: false }); }
  const covered = () => {
    if (!P.green || window !== top) return false;
    const r = P.green.getBoundingClientRect(), over = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
    return !!over && over.parentElement === document.documentElement && over !== document.body; // our box hangs on <html>
  };
  const roots = [document];
  const inside = (el) => el.shadowRoot || (globalThis.chrome?.dom?.openOrClosedShadowRoot && el instanceof HTMLElement && (el.parentElement !== document.documentElement || el === document.body) ? chrome.dom.openOrClosedShadowRoot(el) : null);
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll("*")) { const r = inside(el); if (r) roots.push(r); }
  const all = (sel, scope) => (scope ? [...scope.querySelectorAll(sel)] : roots.flatMap((r) => [...r.querySelectorAll(sel)])).filter((el) => !el.closest("#applyalter-hint"));
  const up = (el) => el.parentElement || (el.getRootNode() !== document ? el.getRootNode().host : null);
  const PRESS = 'button, [role="button"], a, input[type="submit"], input[type="button"]';
  const says = (el) => low(el.textContent) || low(el.value) || low(el.getAttribute("aria-label"));
  const called = (el, r) => r.test(low(el.textContent)) || r.test(low(el.getAttribute("aria-label")));
  const isSave = (el) => /^(save|save changes|add to profile|save and (close|exit)|block( compan(y|ies))?)$/.test(says(el)) || /^save$/.test(low(el.getAttribute("aria-label")));
  const step = (name, el, wait = 3500, opens = false) => {
    const o = P.ours.get(name) || { n: 0, at: 0 };
    if (o.n && Date.now() - o.at < wait) return "wait";
    if (o.n >= 2 || (isSave(el) && !opens)) return "green";
    P.ours.set(name, { n: o.n + 1, at: Date.now() });
    el.click();
    return "wait";
  };
  if (!P.hears) { // the user changes something in the form: nothing is saved by itself any more
    P.hears = true;
    for (const t of ["input", "pointerdown", "keydown"]) document.addEventListener(t, (e) => { if (e.isTrusted && P.box && e.composedPath().includes(P.box)) P.touched = true; }, true);
  }
  for (const r of roots) { // the user's own press, also in a web component
    if ((P.docs ??= new WeakSet()).has(r)) continue;
    P.docs.add(r);
    r.addEventListener("click", (e) => { const path = e.composedPath(); if (P.box && path.includes(P.box) && path.some((x) => x === P.save || (x instanceof Element && x !== P.box && x.matches(PRESS) && isSave(x)))) P.pressed = Date.now(); }, true);
    r.addEventListener("submit", (e) => { if (P.box && e.composedPath().some((x) => x === P.box || (x instanceof Element && P.box.contains(x)))) P.pressed = Date.now(); }, true);
  }
  const leaves = (scope) => all("h1, h2, h3, h4, h5, p, span, div, label, legend, li, a, button, strong, b", scope).filter((el) => !el.childElementCount && shown(el) && low(el.textContent));
  const words = (el) => {
    const by = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)?.textContent);
    const near = el.labels?.[0]?.textContent || el.closest("label")?.textContent || el.parentElement?.querySelector("label, legend")?.textContent || el.parentElement?.parentElement?.querySelector("label, legend")?.textContent;
    return low([el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), el.id, near, ...by].filter(Boolean).join(" "));
  };
  const value = (el) => (el.matches("input, textarea, select") ? el.value : el.innerText ?? el.textContent);
  const put = (el, v) => {
    el.focus();
    if (!el.matches("input, textarea, select")) {
      getSelection()?.selectAllChildren?.(el);
      if (!document.execCommand?.("insertText", false, v)) { el.textContent = v; el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: v })); }
      return;
    }
    const T = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] || HTMLInputElement;
    Object.getOwnPropertyDescriptor(T.prototype, "value").set.call(el, v);
    for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
  };
  const SWITCH = '[role="switch"], input[type="checkbox"], [role="checkbox"]';
  const isOn = (el) => el.checked === true || el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-pressed") === "true";
  const seen = (el) => shown(el) || (el.tagName === "INPUT" && !!el.parentElement && shown(el.parentElement)); // drawn by its label
  const face = (el) => (shown(el) ? el : el.labels?.[0] || el.parentElement);

  const sameTitle = (a, b) => { const t = (x) => low(x).replace(/[^\p{L}\p{N}+#]+/gu, "").replace(/js(?=developer|engineer|$)/, ""); return t(a) === t(b); }; // "ReactJS Developer" is "React Developer"

  /* ---- a switch, or a choice, somewhere on a settings page */
  if (how === "switch") {
    const at = leaves().find((el) => rx(box.row).test(low(el.textContent)) && !el.closest("nav, header, footer"));
    const choice = box.yes && all('input[type="radio"], [role="radio"]').find((el) => seen(el) && (rx(box.yes).test(words(el)) || rx(box.yes).test(says(el))));
    let ctl = choice || null;
    for (let c = at, i = 0; !ctl && c && c !== document.body && i < 5; i++, c = up(c)) { const s = all(SWITCH, c).filter(seen); if (s.length === 1) ctl = s[0]; else if (s.length > 1) break; }
    if (!ctl) { // the row opens it
      const row = at?.closest(PRESS);
      const turn = row ? step("row", row, 5000) : "";
      mark(turn === "green" ? row : null);
      return { at: "page", press: turn === "green", covered: covered() };
    }
    const good = box.want === "off" ? !isOn(ctl) : isOn(ctl);
    if (good && !P.ours.get("choice") && !P.pressed) { mark(null); return { at: P.was ? "saved" : "right" }; }
    P.was = true;
    let save = null;
    for (let c = up(ctl), i = 0; choice && !save && c && c !== document.body && i < 8; i++, c = up(c)) { save = [...c.querySelectorAll(PRESS)].find((x) => shown(x) && isSave(x)); if (save) Object.assign(P, { box: c, save }); }
    if (!save && P.pressed) return { at: "saved" };
    if (save && !good) step("choice", ctl, 2000); // a Save comes after it
    mark(save && good ? save : face(ctl));
    if (!save && box.hint) hint(face(ctl), box.hint[0], box.hint[1]);
    return save && good ? { at: "form", filled: true, pressed: !!P.pressed, covered: covered() } : { at: "switch", turn: choice ? "" : box.want === "off" ? "off" : "on", covered: covered() };
  }

  /* ---- a box with fields and a Save */
  const LABEL = { title: /\btitle\b|designation/, company: /compan(y|ies)|organi[sz]ation|employer/, current: /currently (work|employ)|current (employment|company|role)|i work here/, location: /location|\bcity\b/, description: /description|highlights|job profile|responsibilit|summary/, skills: /skill/,
    school: /school|university|institute|college/, degree: /degree|\bcourse\b/, field: /field of study|speciali[sz]ation/, emp_type: /employment type/, exp_years: /experience years/, exp_months: /experience months/, ctc: /current salary/, breakdown: /salary breakdown/, notice: /notice period/, start_year: /\byear\b/, end_year: /\byear\b/, start_month: /\bmonth\b/, end_month: /\bmonth\b/, headline: /headline/, summary: /summary|\babout\b/, city: /\bcity\b|\blocation\b/, titles: /title/, places: /location|cit(y|ies)/, remote: /remote|work from home/,
    who: fields.some((f) => f.k === "who" && f.v === "everyone") ? /^(all linkedin members|everyone|public)/ : /^recruiters only|^only recruiters/, block: /compan(y|ies)/, role: /preferred.{0,8}(role|designation)/, pay: /salary|\bpay\b|ctc/ };
  const ADD = { skills: /^\+? ?add (a )?skills?$/, titles: /^\+? ?add (an? )?(job )?titles?$/, places: /^\+? ?add (an? )?(new )?(location|city|cities)s?$/, block: /^\+? ?(add|block) (an? )?(new )?compan(y|ies)$/ };
  const controls = (scope) => all('textarea, input, select, [contenteditable="true"], [role="textbox"], [role="combobox"]', scope).filter((el) => shown(el) && !el.disabled && !/^(hidden|submit|button|file|password|checkbox|radio)$/i.test(el.type || "") && !el.closest('header, nav, [role="search"], [role="banner"]'));
  const typed = (el) => !el.readOnly && el.tagName !== "SELECT";
  const boxOf = (el) => {
    for (let c = up(el); c && c !== document.body && c !== document.documentElement; c = up(c)) {
      const buttons = all(PRESS, c).filter(shown);
      const save = buttons.find(isSave) || (c.matches('[role="dialog"], dialog') && buttons.filter((b) => b.matches('.artdeco-button--primary, button[type="submit"]')).pop());
      if (save) return { box: c, save };
    }
    return null;
  };
  const radioOf = (f, scope) => all('input[type="radio"], [role="radio"]', scope).find((x) => seen(x) && [x.labels?.[0]?.textContent, x.getAttribute("aria-label"), x.closest("label")?.textContent, says(x)].some((t) => LABEL[f.k].test(low(t))));
  const first = fields.filter((f) => f.must).concat(fields);
  let at = null;
  for (const d of all('[role="dialog"], dialog').filter(shown).reverse()) {
    const save = all(PRESS, d).filter(shown).find(isSave);
    if (save && first.some((f) => controls(d).some((el) => LABEL[f.k]?.test(words(el))) || (ADD[f.k] && all(PRESS, d).some((x) => shown(x) && called(x, ADD[f.k]))) || (f.kind === "radio" && radioOf(f, d)) || (f.kind === "check" && all(SWITCH, d).some((x) => seen(x) && LABEL[f.k].test(words(x)))))) { at = { box: d, save }; break; }
  }
  if (!at) for (const f of first.slice(0, 2)) { const el = controls().find((x) => LABEL[f.k]?.test(words(x)) && boxOf(x)); if (el) { at = boxOf(el); break; } }
  if (!at && ["headline", "summary", "description"].includes(first[0]?.k)) { // one big field that has no name of its own, in a box that has
    const big = controls().filter((el) => typed(el) && el.tagName !== "INPUT" && boxOf(el) && all("h1, h2, h3, h4, [role='heading'], span, div", boxOf(el).box).some((x) => !x.childElementCount && LABEL[first[0].k].test(low(x.textContent))));
    if (big.length === 1) at = boxOf(big[0]);
  }
  if (!at) {
    if (P.pressed && P.save?.isConnected && shown(P.save) && isSave(P.save)) return { at: "form", filled: true, pressed: true, lacks: [], save: norm(P.save.textContent) || "Save" }; // being sent: its fields are locked, it is still open
    if (P.box) return P.pressed ? { at: "saved" } : { at: "closed" };
    if (document.readyState === "loading") return { at: "page" };
    const has = (k) => { const v = fields.find((f) => f.k === k)?.v; return !v || leaves(document.querySelector("main") || document.body).some((x) => low(x.textContent).startsWith(low(v))); };
    if (how === "add" && site === "linkedin" && !P.ours.size && has("title") && has("company") && has("school")) return { at: "right" }; // it stands there after all: never a second one
    const free = (x) => shown(x) && !x.closest('header, nav, footer, [class*="quick" i]');
    const tab = box.tab && all('[role="tab"]').find((x) => shown(x) && (rx(box.tab).test(low(x.getAttribute("aria-label"))) || rx(box.tab).test(low(x.textContent)))); // it stands behind a tab of the page
    if (tab && tab.getAttribute("aria-selected") === "false") {
      const t = step("tab", tab, 3000, true);
      mark(t === "green" ? tab : null);
      return { at: "page", press: t === "green", covered: covered() };
    }
    if (/indeed/.test(location.hostname)) {
      const back = all('[data-testid="modal-back-button"]').find(shown); // the box of the step before (skipped) still lies over the page
      if (back && (P.ours.has("menu") || P.ours.has("pen"))) { mark(null); return { at: "page" }; } // the box we just opened: its fields come a second or two later (closed again by us, 2027-01-02)
      if (back) { const t = step("back", back, 3000); mark(t === "green" ? back : null); return { at: "page", press: t === "green", covered: covered() }; }
      const head = box.sec && all("h2").find((x) => shown(x) && rx(box.sec).test(low(x.textContent))); // what stands under this title already
      let sec = head;
      while (sec && up(sec) && up(sec) !== document.body && all("h2", up(sec)).length < 2) sec = up(sec);
      const there = sec ? leaves(sec).filter((x) => x !== head && !head.contains(x)).map((x) => norm(x.textContent)) : [], f = fields[0], money = there.map((t) => /^₹\s?([\d,]+(?:\.\d+)?) (?:per|a|an) (month|year)$/i.exec(t)).find(Boolean);
      if (!P.ours.get("menu") && f && ((f.k === "titles" && f.v.every((v) => there.some((t) => sameTitle(t, v)))) || (f.k === "remote" && there.some((t) => low(t) === "remote")) || (f.k === "pay" && money && Math.abs(+money[1].replace(/,/g, "") * (low(money[2]) === "month" ? 12 : 1) - f.v) < 12))) { mark(null); return { at: "right" }; }
    }
    const press = all(PRESS).filter(free);
    let name = "menu", pen = box.menu && press.concat(all('[role="menuitem"], li').filter((x) => free(x) && !x.querySelector(PRESS))).find((x) => called(x, rx(box.menu)));
    if (!pen) { name = "pen"; pen = (box.pen && press.find((x) => called(x, rx(box.pen)))) || (box.leads && press.find((x) => rx(box.leads).test(x.getAttribute("href") || ""))); }
    const isEdit = (x) => /^edit\b/.test(low(x.getAttribute("aria-label"))) || /^edit$/.test(low(x.textContent)) || /\bedit\b/i.test(x.getAttribute("class") || "") || /\/edit\//.test(x.getAttribute("href") || "") || !!x.querySelector('svg[id^="edit" i], use[href*="edit" i], [data-test-icon^="edit" i]');
    const apart = (el) => { const w = document.createTreeWalker(el, 4), out = []; while (w.nextNode()) out.push(w.currentNode.data); return out.join(" "); }; // textContent glues "Developer" and "FinPay" together
    const plain = (x) => ` ${low(x).replace(/[^a-z0-9+#]+/g, " ").trim()} `;
    if (!pen && how === "edit" && find.length) { // the pencil of this one job: the part of the page that is only its own
      const edits = all(`${PRESS}, [class*="edit" i]`).filter((x) => free(x) && isEdit(x));
      const own = edits.map((x) => { let c = x; while (up(c) && up(c) !== document.body && !edits.some((o) => o !== x && !x.contains(o) && !o.contains(x) && up(c).contains(o))) c = up(c); return [x, plain(`${apart(c)} ${x.getAttribute("aria-label") || ""}`)]; });
      pen = (own.find(([, t]) => find.every((f) => t.includes(plain(f)))) || own.find(([, t]) => t.includes(plain(find[0]))))?.[0];
    } else if (!pen && box.head) { // the pencil or + beside the section's title
      const title = leaves().find((el) => rx(box.head).test(low(el.textContent)) && !el.closest('a, li, nav, header, footer, aside, [class*="quick" i]'));
      const plus = (x) => /^(\+|add)\b/.test(says(x)) || /\badd\b/i.test(x.getAttribute("class") || "") || !!x.querySelector('svg[id^="add" i], use[href*="add" i], [data-test-icon^="add" i], [data-icon*="add" i]');
      for (let c = title, i = 0; !pen && c && c !== document.body && i < 5; i++, c = up(c)) pen = all(`${PRESS}, [class*="edit" i]`, c).find((x) => free(x) && (how === "add" ? plus(x) : isEdit(x) || plus(x)));
    }
    /* Naukri's parts are empty boxes until they come into view (recorded 2027-01-02: "Add employment" wasn't in the page at all): the one this step needs is
       brought there, else the next empty one. */
    if (!pen && /naukri/.test(location.hostname)) {
      const empty = [...document.querySelectorAll('[id^="lazy"]')].filter((el) => !el.textContent.trim() && shown(el));
      const own = [/employment/i, /education/i, /summary/i, /headline/i, /skill/i, /career/i].map((w, i) => [w, [/employ/i, /educ/i, /summary/i, /resumehead/i, /keyskill/i, /desired/i][i]]).find(([w]) => w.test(`${box.head || ""} ${box.pen || ""}`))?.[1];
      (empty.find((el) => own?.test(el.id)) || empty[0])?.scrollIntoView?.({ block: "center" });
    }
    let turn = "", was = 0; // a pencil that is a link loads a new page, which would press again: counted in the tab, not in the page
    try { was = +sessionStorage.getItem(`aa-pen-${key}`) || 0; } catch { /* storage blocked */ }
    if (pen) {
      const n = P.ours.get(name)?.n || 0;
      turn = was >= 5 && pen.closest("a[href]") ? "green" : step(name, pen, 4000, /^block/.test(says(pen)) && !controls(up(up(pen) || pen) || pen).length); // "Block companies" opens the box; beside a field it would block
      if ((P.ours.get(name)?.n || 0) > n) try { sessionStorage.setItem(`aa-pen-${key}`, was + 1); } catch { /* as above */ }
    }
    mark(turn === "green" ? pen : null);
    return { at: "page", press: turn === "green", covered: covered() };
  }
  Object.assign(P, at);
  if (P.pressed && Date.now() - P.pressed > 8000) P.pressed = 0; // still open: the site refused something, the user sees it there
  const scope = at.box;
  const quiet = all(SWITCH, scope).find((el) => seen(el) && /notify.{0,12}network|share with (your )?network/.test(words(el)) && isOn(el));
  if (quiet) step("quiet", quiet, 2000); // nobody is told about it
  const options = () => all('[role="option"], [role="listbox"] li, [class*="sugg" i] li, [class*="typeahead" i] li, [class*="dropdown" i] li, [class*="drop" i] li').filter((el) => shown(el) && !el.querySelector("li"));
  const bare = (t) => low(t).replace(/[^\p{L}\p{N}+#]+/gu, ""); // "Delhi / NCR" on Naukri is our "Delhi NCR"
  const chipWords = (el) => { const w = document.createTreeWalker(el, 4); let out = ""; while (w.nextNode()) if (!/^\s*(\w*OneTheme|[×✕✖])\s*$/.test(w.currentNode.data) && !w.currentNode.parentElement?.matches('[class*="icon" i], [class*="close" i], [class*="cross" i]')) out += ` ${w.currentNode.data}`; return norm(out); };
  const chipText = (x) => (x.textContent.length > 80 ? "" : bare(chipWords(x))); // a chip has its × inside, often as an icon's name
  const option = (v, loose) => {
    const list = options();
    return list.find((el) => low(el.textContent) === low(v)) || list.find((el) => bare(el.textContent) === bare(v)) || list.find((el) => norm(el.textContent).split("/").some((t) => bare(t) === bare(v))) || all("li", scope).find((el) => shown(el) && !el.querySelector("li") && bare(el.textContent) === bare(v)) || (loose === "skill" ? list.find((el) => bare(el.textContent) === `${bare(v)}js`) : null) || // "React" is "React.js" in Naukri's list
       (loose ? list.find((el) => new RegExp(`^${low(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[,(·-]`).test(low(el.textContent))) : null);
  };
  const named = (f, more = () => true) => controls(scope).find((el) => LABEL[f.k]?.test(words(el)) && more(el));
  const field = (f) => named(f, typed) || (["headline", "summary", "description"].includes(f.k) ? ((b) => (b.length === 1 ? b[0] : null))(controls(scope).filter((el) => typed(el) && el.tagName !== "INPUT")) : null);
  /* "Start date: month, year" and "End date: ..." look alike: by the words that stand before them. */
  const date = (f) => {
    const [side, part] = f.k.split("_");
    const heads = leaves(scope).filter((x) => low(x.textContent).length < 50);
    const before = (el) => heads.filter((x) => x.compareDocumentPosition(el) & 4 || x.contains(el)).reverse().map((x) => low(x.textContent)).find((t) => /^(start|joining|from|end|worked till|till|to|passing|expected)\b/.test(t)) || "";
    const isEnd = (t) => /^(end|worked till|till|to|passing|expected)\b/.test(t);
    const kinds = { month: (el) => (el.tagName === "SELECT" ? [...el.options].some((o) => /^jan/i.test(norm(o.textContent))) : /month/.test(words(el))), year: (el) => (el.tagName === "SELECT" ? [...el.options].some((o) => /^(19|20)\d\d$/.test(norm(o.textContent))) : /year/.test(words(el))) };
    const list = controls(scope).filter(kinds[part]);
    return list.find((el) => { const own = words(el).match(/\b(start|end)\b/)?.[1], t = before(el); return own ? own === side : t ? isEnd(t) === (side === "end") : false; }) || (list.length === 2 ? list[side === "end" ? 1 : 0] : null);
  };
  const same = (a, b) => low(a) === low(b) || (/^[a-z]{3,9}$/.test(low(b)) && low(a).slice(0, 3) === low(b).slice(0, 3) && /^[a-z]{3,9}$/.test(low(a)) && ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].includes(low(b).slice(0, 3)));
  const enter = (el) => { for (const t of ["keydown", "keypress", "keyup"]) el.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })); };
  let pick = null;
  /* Each: true = it is in, "lacks" = not possible here, else it goes on at the next look. */
  const TRY = {
    text(f, st, past) {
      const el = field(f);
      if (!el) return past > 3000 && "lacks";
      if (f.k === "pay" && site === "indeed") { // a month or a year: 8 lakh a month would be ten times too much. Not sure = theirs to type
        const sel = all("select", scope).find((x) => shown(x) && [...x.options].some((o) => /year|annum/i.test(o.textContent)));
        const yearly = sel && [...sel.options].find((o) => /year|annum/i.test(o.textContent));
        if (sel && sel.value !== yearly.value) { if ((st.unit = (st.unit || 0) + 1) > 3) return "lacks"; put(sel, yearly.value); return false; }
        const unit = sel ? "year" : all('[role="combobox"], [aria-haspopup="listbox"], [data-testid="select-button"], input[readonly]', scope).filter(shown).map((x) => /\b(hour|day|week|month|year|annum)\b/i.exec(`${value(x)} ${x.textContent}`)?.[1].toLowerCase()).find(Boolean);
        if (!["month", "year", "annum"].includes(unit)) return past > 3000 && "lacks";
        f = { ...f, v: String(unit === "month" ? Math.round(f.v / 12) : f.v) };
      }
      const same = () => norm(value(el)) === norm(f.v) || (/^\d+$/.test(f.v) && value(el).replace(/\D/g, "") === f.v); // "4,50,000" is our 450000
      if (same()) return true;
      if ((st.n = (st.n || 0) + 1) > 3) return "lacks"; // the page puts its own back
      st.had ??= value(el);
      put(el, f.v);
      el.dispatchEvent(new Event("blur")); // some count it in only then
      return same();
    },
    pick(f, st, past) {
      const el = field(f) || named(f);
      if (!el) return past > 3000 && "lacks";
      if (!typed(el)) return TRY.choice(f, st, past);
      if (!st.put) { if (low(value(el)) === low(f.v)) return true; st.put = Date.now(); put(el, f.v); return false; }
      const hit = option(f.v, true);
      if (hit && !st.took) { if (step(`pick-${f.k}`, hit, 1500) === "green") pick = hit; st.took = P.ours.get(`pick-${f.k}`)?.n > 0; return false; }
      if (st.took || Date.now() - st.put > (options().length ? 1800 : 2800)) { el.blur(); return low(value(el)).includes(low(f.v).split(",")[0]) || (value(el) ? true : "lacks"); } // the site's own name, or our words as they are
      return false;
    },
    choice(f, st, past) {
      const el = /^(start|end)_/.test(f.k) ? date(f) : named(f);
      if (!el) return past > 3000 && "lacks";
      if (el.tagName === "SELECT") {
        const o = [...el.options].find((x) => same(x.textContent, f.v));
        if (!o) return past > 2000 && "lacks";
        if (el.value !== o.value) put(el, o.value);
        return el.value === o.value;
      }
      if (same(value(el), f.v)) return true;
      /* Its own list (aria-controls) and no other: on Naukri every list of the form stands in the page, closed (recorded 2027-01-02). It doesn't always open on a
         click of ours, its line can be chosen all the same. */
      const own = el.getAttribute("aria-controls") && el.getRootNode().getElementById?.(el.getAttribute("aria-controls"));
      const line = own && [...own.querySelectorAll('[role="option"], li')].find((x) => same(x.textContent, f.v));
      if (own && (line || past > 1500)) {
        if (!line) return past > 5000 && "lacks";
        if (!st.open) { st.open = Date.now(); el.focus(); el.click(); return false; }
        if (Date.now() - st.open > 250) step(`opt-${f.k}`, line.querySelector("a") || line, 900);
        return past > 5000 && "lacks";
      }
      const hit = all('[role="option"], li, [class*="option" i]').find((x) => shown(x) && !x.querySelector("li") && same(x.textContent, f.v) && !scope.querySelector("nav")?.contains(x));
      step(`${hit ? "opt" : "open"}-${f.k}`, hit || el, 1500);
      return past > 8000 && "lacks";
    },
    check(f, st, past) {
      const el = all(SWITCH, scope).find((x) => seen(x) && LABEL[f.k].test(words(x)));
      if (el) { if (isOn(el) === f.v) return true; return step(`check-${f.k}`, el, 1500) === "green" && "lacks"; }
      const q = leaves(scope).find((x) => LABEL[f.k].test(low(x.textContent))); // "Is this your current employment? Yes / No"
      for (let c = q, i = 0; c && i < 4; i++, c = c === scope ? null : up(c)) {
        const hits = all('input[type="radio"], [role="radio"]', c).filter((x) => seen(x) && new RegExp(f.v ? "^yes$" : "^no$").test(low(x.labels?.[0]?.textContent || x.closest("label")?.textContent || says(x)))), b = hits.length === 1 && hits[0];
        if (b) return isOn(b) || (step(`check-${f.k}`, b, 1500) === "green" && "lacks");
      }
      return past > 2500 && (f.v ? "lacks" : true);
    },
    radio(f, st, past) {
      const el = radioOf(f, scope);
      if (!el) return past > 4000 && "lacks";
      return isOn(el) || (step(`radio-${f.k}`, el, 1500) === "green" && "lacks");
    },
    /* Indeed: each job title has a line of its own, "Add another" makes the next one (recorded 2027-01-02). What the user has there is never written over. */
    rows(f, st, past) {
      const rows = controls(scope).filter((x) => typed(x) && LABEL[f.k].test(words(x))), next = (st.queue ??= [...f.v])[0];
      if (!next) return st.no?.length ? "lacks" : true;
      const on = () => { st.queue.shift(); st.typed = 0; st.add = 0; st.at = Date.now(); return false; };
      if (st.typed) {
        const long = Date.now() - st.typed, el = st.el, hit = option(next);
        if (hit && low(value(el)) === low(next) && long < 600) step(`row-${next}`, hit, 5000);
        if (long < 600) return false;
        if (el.isConnected && sameTitle(value(el), next)) { el.blur(); return on(); }
        if (el.isConnected && value(el)) put(el, ""); // not ours and not theirs
        st.no = [...(st.no || []), next];
        return on();
      }
      if (rows.some((x) => sameTitle(value(x), next))) return on();
      const empty = rows.find((x) => !norm(value(x)));
      if (!empty) {
        if (rows.length >= 10) return true; // no more than ten there
        const add = all(PRESS, scope).find((x) => shown(x) && called(x, /^\+? ?add (another|job titles?)$/));
        if (!add || (st.add || 0) > 2) return past > 5000 && "lacks";
        if (!st.addAt || Date.now() - st.addAt > 1500) { st.add = (st.add || 0) + 1; st.addAt = Date.now(); add.click(); }
        return false;
      }
      put(empty, next);
      Object.assign(st, { typed: Date.now(), el: empty, addAt: 0 });
      return false;
    },
    chips(f, st, past) {
      if (site === "indeed") return TRY.rows(f, st, past);
      st.queue ??= [...f.v];
      const next = st.queue[0];
      if (!next) return st.in && !st.no?.length ? true : "lacks"; // one the site didn't take: said, never a silent "done"
      const el = field(f);
      if (!st.typed) {
        if (all("span, div, li, button, p, a", scope).some((x) => shown(x) && (chipText(x) === bare(next) || (x.textContent.length < 80 && chipWords(x).split("/").some((t) => bare(t) === bare(next)))) && !x.closest('[role="listbox"], [role="option"], [class*="sugg" i], [class*="dropdown" i]'))) { st.queue.shift(); st.in = true; st.add = 0; return false; }
        const add = ADD[f.k] && all(PRESS, scope).find((x) => shown(x) && called(x, ADD[f.k]));
        if (!el || (value(el) && add)) { if (add && (st.add || 0) < 4) { if (!st.addAt || Date.now() - st.addAt > 2500) { st.add = (st.add || 0) + 1; st.addAt = Date.now(); add.click(); } return false; } if (!el) return past > 5000 && "lacks"; }
        put(el, next);
        el.dispatchEvent(new KeyboardEvent("keyup", { key: next.slice(-1), bubbles: true })); // some lists open on the key, not on the text
        Object.assign(st, { typed: Date.now(), entered: 0 });
        return false;
      }
      const long = Date.now() - st.typed, hit = option(next, f.k === "skills" ? "skill" : true);
      if (!el || low(value(el)) !== low(next)) { Object.assign(st, { typed: 0, in: true, add: 0, addAt: 0 }); st.queue.shift(); return false; } // the site took it
      if (hit && step(`chip-${f.k}-${next}`, hit, 1500) === "green") pick = hit;
      if (!hit && long > 1200 + 900 * (st.entered || 0) && (st.entered || 0) < 3) { st.entered = (st.entered || 0) + 1; el.focus(); enter(el); }
      if (long > 5500) { // it doesn't know this one. Only a box that got a field of its own (LinkedIn's "Add location") keeps our words; anywhere else they would stand there and count for nothing (Naukri, 2027-01-02)
        st.queue.shift(); st.typed = 0;
        if (st.add > 0 && !hit) st.in = true; else { put(el, ""); st.no = [...(st.no || []), next]; }
      }
      return false;
    },
  };
  const lacks = [];
  let busy = false;
  for (const f of fields) {
    const st = (P.st[f.k] ??= {});
    if (f.ask && !f.v) st.done = "ask"; // nobody knows but them: shown, not filled
    if (!st.done && !busy) {
      st.at ??= Date.now();
      const r = TRY[f.kind]?.(f, st, Date.now() - st.at) ?? "lacks";
      st.done = r === true ? "in" : r || (Date.now() - st.at > 25_000 ? "lacks" : "");
    }
    if (!st.done) busy = true;
    if (st.done === "lacks" && !f.opt) lacks.push(f.k);
  }
  const filled = !busy && fields.some((f) => P.st[f.k].done === "in");
  /* Every box of the form that stands empty gets the red line, one after the other, before Save does (user, 2027-01-02: "not only the field I name"). No list of
     names here: whatever the site's form has. One that isn't demanded can be passed: they were in it and left it empty. */
  const labelOf = (el) => {
    const by = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)?.textContent).join(" ");
    let t = norm(el.labels?.[0]?.textContent) || norm(by), must = el.required || el.getAttribute("aria-required") === "true" || /^required/.test(el.getAttribute("rel") || "");
    for (let c = up(el), i = 0; c && c !== scope && i < 7; c = up(c), i++) {
      const l = all('label, legend, .lbl, [class*="required" i], [class*="text-heading" i]', c).find((x) => shown(x) && low(x.textContent) && low(x.textContent).length < 60);
      if (l) { t ||= controls(c).length > 1 ? norm(el.getAttribute("aria-label") || el.placeholder) || norm(l.textContent) : norm(l.textContent); must ||= /required/i.test(l.getAttribute("class") || ""); break; }
    }
    return { name: (t || norm(el.getAttribute("aria-label") || el.placeholder)).replace(/\s*\*$/, "").slice(0, 60), must: must || /\*$/.test(t) };
  };
  const isEmpty = (el) => (el.tagName === "SELECT" ? !el.value || /^(select|choose|please)\b/i.test(norm(el.selectedOptions[0]?.textContent)) : !norm(value(el)));
  const isSearch = (el) => el.type === "search" || /^search\b/i.test(el.placeholder || el.getAttribute("aria-label") || "");
  /* A box that makes chips is done once one stands beside it. */
  const hasChips = (el) => { for (let c = up(el), i = 0; c && i < 7; c = c === scope ? null : up(c), i++) { if (controls(c).length > 1) return false; if ([...c.querySelectorAll('[class*="chip" i], [class*="pill" i], [class*="tag" i]')].some((x) => !x.contains(el) && shown(x) && norm(x.textContent) && !/\+$/.test(norm(x.textContent)) && !x.matches("button, label"))) return true; } return false; };
  const empty = busy ? [] : controls(scope).filter((el) => isEmpty(el) && !isSearch(el) && !hasChips(el)).map((el) => ({ el, ...labelOf(el) })).filter((x) => x.name);
  P.passed ??= new WeakSet();
  const inIt = (roots.map((r) => r.activeElement).filter((x) => empty.some((e) => e.el === x))[0]) || null;
  if (!busy && P.inIt && P.inIt !== inIt && !empty.find((e) => e.el === P.inIt)?.must) P.passed.add(P.inIt);
  P.inIt = inIt;
  const left = empty.filter((x) => !P.passed.has(x.el)), todo = left.map((x) => x.name), now = left[0];
  const wrong = P.pressed ? norm(all('[class*="erLbl"], [class*="error" i], [role="alert"]', scope).find((x) => shown(x) && !x.childElementCount && norm(x.textContent).length > 3)?.textContent).slice(0, 90) : "";
  const byUs = auto && !P.touched && !now && !pick && !wrong && !lacks.length && filled;
  mark(pick || (busy || byUs ? null : now?.el || at.save));
  const verb = now && (now.el.tagName === "SELECT" || now.el.getAttribute("role") === "combobox") ? "Choose" : "Fill in";
  hint(now && !pick ? now.el : null, now ? `${verb}: ${now.name}` : "", now?.must ? "It is needed here." : "You can leave it empty: press Save, or go to the next one.");
  return { at: "form", had: P.st.headline?.had || "", filled, none: !busy && !filled, pressed: !!P.pressed, covered: covered(), lacks, ...(todo.length ? { todo, verb } : {}), ...(wrong ? { wrong } : {}), save: norm(at.save.textContent) || "Save", ...(P.touched ? { touched: true } : {}), ...(pick ? { pick: norm(pick.textContent) } : {}) };
}
