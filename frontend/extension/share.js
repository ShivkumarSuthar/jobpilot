/* "Start" (user, 2026-12-30, pictures dist/redesign/flow-1..3): the list of jobs is gone through one by one, each on its own page with
   our box beside it, and the profile is updated once before. It is pressed on the website or in the box, so what both need is here:
   when "Update your profile" is due, its run, and the list. Loaded by background.js (importScripts) and by panel.html before panel.js;
   it uses no globals of theirs. `call` = how to ask our server: call(path, {method, body}) -> the answer, errors with .status. */
globalThis.AA = (() => {
  const UPDATE_KEY = "applyalterProfileRun"; // session storage, one at a time (profile.js)
  const UPDATED_KEY = "applyalterProfile"; // local storage, by user: {done, day, later, want, left, naukri, looked, old}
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
  const alertStep = (site, title, list, all, clean) => (list?.length ? [{ id: `${site}alerts`, site, alerts: true, title, list, ...(all?.length > list.length ? { all } : {}), ...(clean ? { clean } : {}), n: 0, phase: "", sub: [...new Set(list.map((a) => a.role))].join(", ") }] : []);
  /* Without reading anything first: one site's job alerts put right, or Gmail. */
  const alertSteps = (al) => [
    ...alertStep("linkedin", "LinkedIn job alerts", al.linkedin, al.all, al.clean),
    ...alertStep("naukri", "Naukri job alerts", al.naukri),
    ...alertStep("indeed", "Indeed job alerts", al.indeed),
    ...(al.gmail ? [{ id: "gmail", site: "gmail", alerts: true, title: "Connect Gmail", sub: "Alert emails come to your job list", phase: "", ...al.gmail }] : []),
  ].map((s) => ({ status: "", ...s }));

  /* ---- job alerts (alerts.js): where each site keeps them. Written from memory and the sites' help pages, NOT checked on the real sites. */
  const q = encodeURIComponent;
  const LI_LEVEL = (y) => (typeof y !== "number" ? "" : y < 1 ? "1,2" : y < 3 ? "2,3" : y < 10 ? "3,4" : "4,5"); // LinkedIn's own steps: internship, entry, associate, mid-senior, director
  /* LinkedIn's own number of a place: its new search page doesn't read the name and shows the jobs of the city on the user's profile
     (the user's LinkedIn, 2027-01-02: asked for Bengaluru, got "Greater Jaipur Area"). City numbers from SerpApi's public list. */
  const LI_PLACE = { india: 102713980, bengaluru: 105214831, bangalore: 105214831, mumbai: 106164952, "navi mumbai": 102956297, thane: 108393811, pune: 114806696, hyderabad: 105556991, chennai: 106888327,
    delhi: 106187582, "new delhi": 115918471, "delhi ncr": 90009626, "delhi/ncr": 90009626, ncr: 90009626, gurugram: 115884833, gurgaon: 115884833, noida: 104869687, faridabad: 100839447, ghaziabad: 100497616,
    kolkata: 111795395, jaipur: 101716408, jodhpur: 106030764, udaipur: 104261992, ahmedabad: 104990346, surat: 101866859, vadodara: 106728703, indore: 101389470, bhopal: 101174013, nagpur: 108804006,
    kochi: 100100512, cochin: 100100512, coimbatore: 101031506, trivandrum: 103742390, thiruvananthapuram: 103742390, mysuru: 101207163, mysore: 101207163, chandigarh: 104458930, lucknow: 102335936,
    bhubaneswar: 112154036, visakhapatnam: 111421590 };
  const liPlace = (a) => LI_PLACE[a.remote ? "india" : a.place.split(",")[0].trim().toLowerCase()];
  const alertUrl = {
    list: () => "https://www.linkedin.com/jobs/alerts",
    linkedin: (a, years) => `https://www.linkedin.com/jobs/search/?keywords=${q(a.role)}&location=${q(a.remote || /india/i.test(a.place) ? "India" : `${a.place}, India`)}${liPlace(a) ? `&geoId=${liPlace(a)}` : ""}${a.remote ? "&f_WT=2" : ""}${LI_LEVEL(years) ? `&f_E=${q(LI_LEVEL(years))}` : ""}`,
    naukri: () => "https://www.naukri.com/free-job-alerts",
    indeed: (a) => `https://in.indeed.com/jobs?q=${q(a.role)}&l=${q(a.remote ? "Remote" : a.place)}&sort=date`,
    gmail: (email) => `https://mail.google.com/mail/${email ? `?authuser=${q(email)}` : ""}#settings/fwdandpop`,
    filter: (email, from) => `https://mail.google.com/mail/${email ? `?authuser=${q(email)}` : ""}#create-filter/from=${q(from)}`,
  };
  const READ_FIRST = { linkedin: "https://www.linkedin.com/in/me/", naukri: NAUKRI_PROFILE, indeed: "https://profile.indeed.com/" };
  /* {key, url} of the run's first page; the keys are the ones updateGo works with. */
  const firstPage = (u) => {
    if (u.phase === "read") return { key: `read-${u.queue[0]}-0`, url: READ_FIRST[u.queue[0]] };
    const s = u.steps[0];
    if (!s.alerts) return { key: s.id, url: `https://www.linkedin.com/in/${u.slug}/${s.id === "headline" ? "edit/intro/" : "edit/forms/summary/new/"}` }; // the old words
    if (s.site === "linkedin") return { key: "li-old", url: alertUrl.list() };
    if (s.site === "gmail") return { key: "gm-add", url: alertUrl.gmail(s.email) };
    return s.site === "naukri" ? { key: "na-0", url: alertUrl.naukri() } : { key: "in-0", url: alertUrl.indeed(s.list[0]) };
  };
  /* The job alerts of the setup, from the server's plan (agent/alerts.py: the details the user typed). Null = this website takes in no
     alert emails yet. `only` = one site again, with all its alerts; else two a site: few presses (user, 2027-01-02). */
  async function alertsWhat(me, call, only = "") {
    const a = await call("/api/alerts");
    if (!a.address || me.linkedin_tools === false) return null;
    const full = (site) => (only ? only === site : a.sites?.[site]?.state !== "on") ? (a.plan?.alerts?.[site] || []).map((x) => ({ ...x, years: a.plan.years })) : [];
    const list = (site) => (only ? full(site) : full(site).slice(0, 2));
    const gmail = !["on", "working"].includes(a.gmail?.state) && (!only || only === "gmail") ? { address: a.address, from: a.from, email: /@(gmail|googlemail)\.com$/i.test(me.email || "") ? me.email : "" } : null;
    return { linkedin: list("linkedin"), naukri: list("naukri"), indeed: list("indeed"), all: full("linkedin"), on: only ? [] : ["linkedin", "naukri", "indeed"].filter((x) => a.sites?.[x]?.state === "on"), clean: only === "linkedin" && !!a.sites?.linkedin?.wrong, gmail };
  }
  /* The old words back on LinkedIn: what stood there before we changed it is kept on this computer only. */
  async function oldWords(uid) {
    const old = (await updatedAll())[uid]?.old || {};
    return [
      ...(old.headline ? [{ id: "headline", title: "Headline", text: old.headline, fields: [{ k: "headline", kind: "text", v: old.headline, must: true }] }] : []),
      ...(old.about ? [{ id: "about", title: "About", text: old.about, known: true }] : []),
    ].map((s) => ({ ...s, site: "linkedin", status: "", sub: s.text, undo: true }));
  }
  /* The setup, always on the user's press: `site` = everything on that site (read, listed, changed, looked at again), `only` = its job alerts
     (or Gmail) again, `undo` = the old words back. False = nothing to do. */
  async function startSetup(me, call, { site = "", only = "", undo = false, here = null } = {}) {
    const then = here ? { back: here.id } : null;
    if (site) {
      if (me.linkedin_tools === false) return false;
      await updateAnswered(me.id, true);
      await start({ me: me.id, user: me, setup: true, phase: "read", queue: [site], steps: [], then }, here);
      return true;
    }
    const al = undo ? null : await alertsWhat(me, call, only);
    const slug = undo ? (await updatedAll())[me.id]?.slug || "" : ""; // the profile they were on, whoever is logged in now
    if (undo && !slug) return false;
    const steps = undo ? await oldWords(me.id) : al ? alertSteps(al) : [];
    if (!steps.length) return false;
    await start({ me: me.id, user: me, setup: !undo, undo, slug, phase: "do", queue: [], steps, then }, here);
    return true;
  }
  /* What came of a thing, in a word or two for the account on the website: never the words of the profile. */
  const resultOf = (s) => s.end || (s.status !== "saved" ? "" : s.alerts ? (s.site === "gmail" ? "Connected" : "On") : { liopen: s.sub, libroadcast: "Off", invisible: "On", nahide: "Hidden" }[s.id] || (s.undo ? "Your old text" : s.id === "skills" ? `${s.saved || 1} added` : s.id === "nskills" ? `${s.list?.length || 0} added` : s.how === "add" ? "Added" : "Changed"));
  /* Our box in a tab; background.js puts its own way here, the box asks it. */
  const io = { box: (tabId) => chrome.runtime.sendMessage({ type: "applyalter-box", do: "open", tabId }).catch(() => {}) };
  const beside = (here) => (here ? { openerTabId: here.id, index: here.index + 1 } : {});
  async function start(more, here) {
    const u = { tabId: null, opening: Date.now(), on: true, slug: "", i: 0, seen: {}, readAt: 0, ...more };
    const first = firstPage(u);
    u.went = first.key;
    await updateKeep(u);
    const t = await chrome.tabs.create({ url: first.url, active: true, ...beside(here) });
    await updateKeep({ ...u, tabId: t.id, opening: 0 });
    io.box(t.id);
  }
  /* "Update your profile" (once a week). `then` = what comes after it: {list: true} the first job of the list, {back: tabId} the job that was open already. */
  const startUpdate = (me, what, { here = null, then = null } = {}) => start({ me: me.id, user: me, setup: false, phase: "read", queue: ["linkedin", "naukri"].filter((s) => what[s]), steps: [], then }, here);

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
  return { UPDATE_KEY, UPDATED_KEY, NAUKRI_PROFILE, today, daysSince, updateKept, updateKeep, updatedAll, updatedChange, updateDue, updateAnswered, startUpdate, alertUrl, alertsWhat, alertStep, READ_FIRST, startSetup, resultOf, listKept, listKeep, newList, nextInList, openInList, canStart, io };
})();
