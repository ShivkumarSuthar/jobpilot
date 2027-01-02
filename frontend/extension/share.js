/* "Start" (user, 2026-12-30, pictures dist/redesign/flow-1..3): the list of jobs is gone through one by one, each on its own page with
   our box beside it, and the profile is updated once before. It is pressed on the website or in the box, so what both need is here:
   when "Update your profile" is due, its run, and the list. Loaded by background.js (importScripts) and by panel.html before panel.js;
   it uses no globals of theirs. `call` = how to ask our server: call(path, {method, body}) -> the answer, errors with .status. */
globalThis.AA = (() => {
  const UPDATE_KEY = "applyalterProfileRun"; // session storage, one at a time (profile.js)
  const UPDATED_KEY = "applyalterProfile"; // local storage, by user: {done, day, later, want, left, naukri, looked}
  const LIST_KEY = "applyalterList"; // session storage: {uid, ids, i, title, tabId, opening}
  const NAUKRI_PROFILE = "https://www.naukri.com/mnjuser/profile";
  const LIST_MAX = 100;
  const today = () => new Date().toLocaleDateString("en-CA");
  const daysSince = (iso) => (iso ? Math.floor((Date.parse(today()) - Date.parse(new Date(iso).toLocaleDateString("en-CA"))) / 864e5) : null);
  const kept = async (area, key) => (await chrome.storage[area].get(key).catch(() => ({})))[key] || null;

  /* ---- "Update your profile": once before the first job, then once a week, never for each job. */
  const updateKept = () => kept("session", UPDATE_KEY);
  const updateKeep = (u) => chrome.storage.session.set({ [UPDATE_KEY]: u }).catch(() => {});
  const updatedAll = async () => (await kept("local", UPDATED_KEY)) || {};
  async function updatedChange(uid, more) {
    const all = await updatedAll();
    all[uid] = { ...all[uid], ...more };
    await chrome.storage.local.set({ [UPDATED_KEY]: all }).catch(() => {});
  }
  /* What to do now: {linkedin, naukri}, or null for nothing (then nothing is asked). */
  async function updateDue(me, call) {
    if (!me || me.linkedin_tools === false) return null;
    if ((await updateKept())?.on) return null; // going on in another tab
    const rec = (await updatedAll())[me.id] || {};
    if (rec.day && daysSince(rec.day) < (rec.later ? 7 : 1)) return null; // skipped = a week; begun and not finished = the next day
    if (!rec.done) {
      if (rec.day) return { linkedin: true, naukri: true };
      const days = (await call("/api/profile/freshness")).portals.find((p) => p.portal === "linkedin")?.days; // another browser may have done it this week
      if (typeof days !== "number" || days >= 7) return { linkedin: true, naukri: true };
      await updatedChange(me.id, { done: new Date(Date.now() - days * 864e5).toISOString() });
      return null;
    }
    if (daysSince(rec.done) < 7 || rec.looked === today()) return null;
    // LinkedIn only when something is left or the resume has something new; Naukri every week, it shows recruiters who was active lately.
    const plan = await call("/api/profile/plan", { method: "POST", body: { portal: "linkedin" } });
    const now = { role: plan.headline.text.split(" | ")[0], skills: plan.skills.want }; // another order of the same skills is nothing new
    const fresh = !rec.want || rec.want.role !== now.role || now.skills.some((s) => !rec.want.skills.includes(s));
    const what = { linkedin: !!rec.left?.length || fresh, naukri: rec.naukri !== false };
    if (what.linkedin || what.naukri) return what;
    await updatedChange(me.id, { looked: today() });
    return null;
  }
  const updateAnswered = (uid, yes) => updatedChange(uid, { day: today(), later: yes ? 0 : 1 });
  const alertStep = (site, title, list) => (list?.length ? [{ id: `${site}alerts`, site, alerts: true, title, list, n: 0, phase: "", sub: [...new Set(list.map((a) => a.role))].join(", ") }] : []);
  /* Site by site (user, 2026-12-31): its profile, then its job alerts, then the next site; Gmail once at the end. */
  const updateSteps = (what) => [
    ...(what.linkedin ? [{ id: "headline", title: "Headline" }, { id: "about", title: "About" }, { id: "skills", title: "Skills", n: 0 }].map((s) => ({ ...s, site: "linkedin" })) : []),
    ...alertStep("linkedin", "LinkedIn job alerts", what.alerts?.linkedin),
    ...(what.naukri ? [{ id: "naukri", site: "naukri", title: what.alerts ? "Naukri profile" : "Naukri", sub: "Key skills, notice period", n: 0 }] : []),
    ...alertStep("naukri", "Naukri job alerts", what.alerts?.naukri),
    ...alertStep("indeed", "Indeed job alerts", what.alerts?.indeed),
    ...(what.alerts?.gmail ? [{ id: "gmail", site: "gmail", alerts: true, title: "Connect Gmail", sub: "Alert emails come to your job list", phase: "", ...what.alerts.gmail }] : []),
  ].map((s) => ({ status: "", ...s }));

  /* ---- job alerts (alerts.js): where each site keeps them. Written from memory and the sites' help pages, NOT checked on the real sites. */
  const q = encodeURIComponent;
  const LI_LEVEL = (y) => (typeof y !== "number" ? "" : y < 1 ? "1,2" : y < 3 ? "2,3" : y < 10 ? "3,4" : "4,5"); // LinkedIn's own steps: internship, entry, associate, mid-senior, director
  const alertUrl = {
    list: () => "https://www.linkedin.com/jobs/jam/",
    linkedin: (a, years) => `https://www.linkedin.com/jobs/search/?keywords=${q(a.role)}&location=${q(a.remote || /india/i.test(a.place) ? "India" : `${a.place}, India`)}${a.remote ? "&f_WT=2" : ""}${LI_LEVEL(years) ? `&f_E=${q(LI_LEVEL(years))}` : ""}`,
    naukri: () => "https://www.naukri.com/alert/custom",
    indeed: (a) => `https://in.indeed.com/jobs?q=${q(a.role)}&l=${q(a.remote ? "Remote" : a.place)}&sort=date`,
    gmail: (email) => `https://mail.google.com/mail/${email ? `?authuser=${q(email)}` : ""}#settings/fwdandpop`,
    filter: (email, from) => `https://mail.google.com/mail/${email ? `?authuser=${q(email)}` : ""}#create-filter/from=${q(from)}`,
  };
  /* {key, url} of the run's first page; the keys are the ones updateGo works with. */
  const firstPage = (u) => {
    const s = u.steps[0];
    if (!s?.alerts) return s?.site === "naukri" ? { key: "naukri", url: NAUKRI_PROFILE } : { key: "read", url: "https://www.linkedin.com/in/me/" };
    if (s.site === "linkedin") return { key: "li-old", url: alertUrl.list() };
    if (s.site === "gmail") return { key: "gm-add", url: alertUrl.gmail(s.email) };
    return s.site === "naukri" ? { key: "na-0", url: alertUrl.naukri() } : { key: "in-0", url: alertUrl.indeed(s.list[0]) };
  };
  /* The guided setup: every site's profile and alerts, or only one site's alerts (`only`: put right again). The alerts are the
     server's (agent/alerts.py plan: the details the user typed). Without an address for them there are only the profiles.
     `profiles` = the user pressed a button that promises both profiles, so "once a week" (a rule for what we ask unasked) doesn't count. */
  async function setupWhat(me, call, only = "", profiles = false) {
    const a = await call("/api/alerts");
    const state = (site) => a.sites?.[site]?.state;
    const list = (site) => (only ? only === site : state(site) !== "on") ? (a.plan?.alerts?.[site] || []).map((x) => ({ ...x, years: a.plan.years })) : [];
    const gmail = a.address && !["on", "working"].includes(a.gmail?.state) && (!only || only === "gmail") ? { address: a.address, from: a.from, email: /@(gmail|googlemail)\.com$/i.test(me.email || "") ? me.email : "" } : null;
    const alerts = a.address && me.linkedin_tools !== false ? { linkedin: list("linkedin"), naukri: list("naukri"), indeed: list("indeed"), gmail } : null;
    const due = only || me.linkedin_tools === false ? {} : profiles ? { linkedin: true, naukri: true } : (await updateDue(me, call).catch(() => null)) || {};
    return { linkedin: !!due.linkedin, naukri: !!due.naukri, alerts };
  }
  const setupAny = (w) => !!(w && (w.linkedin || w.naukri || w.alerts?.gmail || ["linkedin", "naukri", "indeed"].some((s) => w.alerts?.[s]?.length)));
  async function startSetup(me, call, { only = "", profiles = false, here = null } = {}) {
    const what = await setupWhat(me, call, only, profiles);
    if (!setupAny(what)) return false;
    if (what.linkedin || what.naukri) await updateAnswered(me.id, true);
    await startUpdate(me, what, { here, then: here ? { back: here.id } : null });
    return true;
  }
  /* Our box in a tab; background.js puts its own way here, the box asks it. */
  const io = { box: (tabId) => chrome.runtime.sendMessage({ type: "applyalter-box", do: "open", tabId }).catch(() => {}) };
  const beside = (here) => (here ? { openerTabId: here.id, index: here.index + 1 } : {});
  /* `then` = what comes after it: {list: true} the first job of the list, {back: tabId} the job that was open already. */
  async function startUpdate(me, what, { here = null, then = null } = {}) {
    const u = { me: me.id, user: me, tabId: null, opening: Date.now(), on: true, slug: "", went: "", i: 0, steps: updateSteps(what), then, setup: !!what.alerts };
    const first = firstPage(u);
    u.went = first.key;
    await updateKeep(u);
    const t = await chrome.tabs.create({ url: first.url, active: true, ...beside(here) });
    await updateKeep({ ...u, tabId: t.id, opening: 0 });
    io.box(t.id);
  }

  /* ---- the list */
  const listKept = async (uid) => { const l = await kept("session", LIST_KEY); return l && l.uid === uid ? l : null; };
  const listKeep = (l) => chrome.storage.session.set({ [LIST_KEY]: l }).catch(() => {});
  const newList = async (uid, ids) => { const l = { uid, ids: [...new Set(ids)].slice(0, LIST_MAX), i: 0, title: "", tabId: null, opening: 0 }; await listKeep(l); return l; };
  const canStart = (j) => ["new", "shortlisted"].includes(j.status || "new") && !j.applied_at && j.live_state !== "closed" && j.trust?.level !== "scam" && /^https?:\/\//i.test(j.url || "");
  /* The first job from place `from` on that can still be applied to: {i, job}, or null when none is left. */
  async function nextInList(l, call, from) {
    for (let i = from; i < l.ids.length; i++) {
      const job = await call(`/api/jobs/${l.ids[i]}`).catch((e) => { if (e.status === 404) return null; throw e; });
      if (job && canStart(job)) return { i, job };
    }
    return null;
  }
  const alive = (tabId) => (tabId ? chrome.tabs.get(tabId).catch(() => null) : null);
  /* Its page, in the list's own tab when there is one: never over a page the user opened. */
  async function openInList(l, { i, job }, { tabId = null, here = null } = {}) {
    const own = (await alive(tabId)) || (await alive(l.tabId));
    const now = { ...l, i, title: job.title || "", tabId: own?.id || null, opening: Date.now() };
    await listKeep(now);
    if (own) return void (await chrome.tabs.update(own.id, { url: job.url, active: true }), io.box(own.id));
    const t = await chrome.tabs.create({ url: job.url, active: true, ...beside(here) });
    await listKeep({ ...now, tabId: t.id });
    io.box(t.id);
  }
  return { UPDATE_KEY, UPDATED_KEY, NAUKRI_PROFILE, today, daysSince, updateKept, updateKeep, updatedAll, updatedChange, updateDue, updateAnswered, startUpdate, alertUrl, setupWhat, setupAny, startSetup, listKept, listKeep, newList, nextInList, openInList, canStart, io };
})();
