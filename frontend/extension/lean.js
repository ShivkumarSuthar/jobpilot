/* What stands around a job (user, 2027-01-02): log in, a setup that isn't finished and Home. The big lists, settings, the resume
   builder, Sparks and the account are on the website; the header's menu opens them there. No tabs at the bottom.
   An open job, and everything that is done for it (its popups, resume, people, mail, form), is NOT here: that is jobpage.js,
   getready.js, connect.js, gmail.js and finish.js as they were (the user wanted those screens back the same day).
   Plain script, loaded last: what it names again (render, drawHome, updateHeader ...) takes the place of the older one. */

/* ---- to the website and back */
const SITE_JOIN = "/extension/continue"; // login, setup, the code: whatever is missing; then the tab closes and this job is back
const SITE_MENU = [["briefcase-business", "All jobs", "/jobs"], ["list-checks", "Tracker", "/tracker"], ["file-text", "Resume", "/score"], ["settings", "Settings", "/settings/search"], "-",
  ["sparkles", "Get Sparks", "/account#billing"], ["life-buoy", "Help", "/contact"]];
async function openSite(path) {
  const [here] = await ownTab().catch(() => []);
  state.siteAway = true;
  await chrome.tabs.create({ url: `${state.baseUrl}${path}`, active: true, ...(here ? { index: here.index + 1, windowId: here.windowId } : {}) });
}
const siteLink = (label, path) => h("button", { type: "button", class: "cl-link ln-site", title: "Opens ApplyAlter in a new tab", onclick: () => openSite(path) }, label, icon("arrow-up-right"));
/* Back from the website: what may have changed there is read again. */
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !state.me || !state.siteAway || gated(state.me)) return;
  state.siteAway = false;
  const j = state.job;
  if (j && state.view === "tab" && !state.busy) {
    if (state.apply && !state.applySession) state.apply.profile = undefined;
    if (await refreshOpenJob(j.id).then(() => true, () => false) && isOpenJob(j.id) && state.view === "tab" && !state.busy && !document.querySelector(".jp-form")) renderJob();
  } else if (onHome()) renderHome(true);
});
/* A job and its work: the older screens, with their own bar on top. Everything else has the look of this file (`body.lean`). */
const lnJobView = () => !!state.me && !gated(state.me) && !state.verifyingPhone && (["connect", "mail", "follow", "details"].includes(state.view) || (state.view === "tab" && !!(state.job || looksLikeJob(state.page))));

/* ---- the bar on top: where you are, and one thing at its right end */
const lnMenu = () => menuButton("Menu", [...SITE_MENU.map((x) => (x === "-" ? x : { icon: x[0], label: x[1], site: true, onclick: () => openSite(x[2]) })), "-", { icon: "log-out", label: "Log out", onclick: logOut }]);
function lnSparks() {
  const d = state.me?.daily_coins, n = state.me?.coins;
  if (d?.enabled && d.available) {
    const b = h("button", { type: "button", class: "ln-sparks get", title: "Your free Sparks for today" }, icon("sparkles"), `Collect ${d.coins}`);
    b.addEventListener("click", () => act(b, "", async () => {
      const r = await api("/api/coins/daily", { method: "POST" });
      Object.assign(state.me, { coins: r.balance, daily_coins: r.daily || { ...d, available: false }, ...(typeof r.owed === "number" ? { coins_owed: r.owed } : {}) });
      toast(`${r.coins + (r.bonus || 0)} Sparks added`);
      setTimeout(updateHeader, 0);
    }));
    return b;
  }
  return typeof n === "number" ? h("button", { type: "button", class: "ln-sparks", title: "Your Sparks. They pay for AI work", onclick: () => openSite("/account#billing") }, icon("sparkles"), n.toLocaleString("en-IN")) : null;
}
/* {title, logo, back, end, key}: `key` = what the right end shows, so an open menu isn't closed by a redraw of the same thing. */
function lnBar() {
  const me = state.me, v = state.view;
  const home = { logo: true, title: "ApplyAlter" };
  if (!me || gated(me) || state.verifyingPhone) return home;
  if (v === "update") return { title: "Your profile" };
  if (v === "portals") return { title: "Your job sites" };
  return { title: "Home", key: `home|${me.coins}|${me.daily_coins?.available}`, end: () => [lnSparks(), lnMenu()] };
}
const lnJobHeader = updateHeader;
updateHeader = () => {
  const t = $("header-title");
  if (!t) return;
  const job = lnJobView();
  document.body.classList.toggle("lean", !job);
  document.body.classList.toggle("ps-on", !job && state.view === "update" && !!document.querySelector(".jp.ps")); // the setup has its own head (setuplook.js)
  if (job) {
    document.body.classList.remove("ln-join", "has-tabbar");
    $("tabbar")?.classList.add("hidden");
    if ($("header-job")) $("header-job").dataset.key = "job"; // what stands there isn't Home's any more
    return lnJobHeader();
  }
  headerJobKey = ""; // the job's own buttons are drawn new after this
  const b = lnBar(), slot = $("header-job"), ic = $("top-ic");
  const open = !!state.me && !gated(state.me) && !state.verifyingPhone;
  t.textContent = b.title;
  t.title = "";
  t.classList.remove("big");
  $("header-sub")?.classList.add("hidden");
  ic?.classList.toggle("hidden", !b.logo);
  if (b.logo && ic && !ic.querySelector("img")) ic.replaceChildren(h("img", { src: "icons/icon-48.png", alt: "" }));
  $("head-back")?.classList.toggle("hidden", !b.back);
  const key = b.end ? b.key : "";
  if (slot && (slot.dataset.key !== key || !key)) {
    slot.dataset.key = key;
    slot.replaceChildren(...(b.end ? b.end().filter(Boolean) : []));
  }
  slot?.classList.toggle("hidden", !slot.childElementCount);
  document.body.classList.toggle("plain", open);
  document.body.classList.toggle("ln-join", !open && !state.down && !!document.querySelector(".ln-login"));
  document.body.classList.remove("home", "jobtop", "has-tabbar");
  $("tabbar")?.classList.add("hidden");
  headerHeight();
};
renderTabbar = () => updateHeader();
document.body.classList.add("lean");

/* ---- where a press leads. A list or a setting = the website; "jobs" and "me" from older code = Home. */
const lnSetView = setView;
setView = (v) => {
  const site = { resume: "/score", settings: "/settings/search", profile: "/score?tab=found" }[v];
  if (site) return void openSite(site);
  lnSetView(["jobs", "me", "new", "today"].includes(v) ? "daily" : v);
};
/* On Home its own lines say it: no popup over them. At a job everything asks as it always did. */
const lnFollow = askFollow;
askFollow = async () => { if (lnJobView()) return lnFollow(); };
askAlerts = maybeOpenOnboarding = maybeOpenDailyGift = async () => {};
setupCard = () => null;

render = () => {
  noteScreen();
  clearVerifyPhone();
  const me = state.me;
  if (!me) return renderAuth("logged-out");
  if (needsSetup()) { updateHeader(); return mountView(lnLogin(true)); }
  updateHeader();
  if (me.next_step === "verify_phone") return renderVerifyPhone();
  if (me.next_step === "verify_email") return renderVerifyEmail();
  if (state.settingUp) {
    state.settingUp = false;
    state.view = "tab";
    return void start();
  }
  if (me.phone_prompt && !state.phoneSkipped) return renderVerifyPhone(true);
  const page = { connect: () => renderConnect(), follow: () => renderFollow(), mail: () => renderMail(), update: () => renderUpdate(), portals: () => renderPortals(), details: () => renderSetup() }[state.view];
  if (page) return page();
  if (state.view !== "tab") return renderHome();
  if (state.job) return renderJob();
  return looksLikeJob(state.page) ? renderForm() : renderHome();
};
renderLoading = () => {
  $("auth-pill")?.classList.add("hidden");
  const sk = (w, t) => h("i", { class: "skel", style: `width:${w};height:${t}px` });
  mountView(h("div", { class: "jp" }, h("div", { class: "jp-bd ln-load", "aria-busy": "true", "aria-label": "Loading" }, sk("78%", 24), sk("48%", 14), sk("38%", 50), sk("100%", 6), sk("100%", 54), sk("100%", 54), sk("100%", 54))));
};

/* ---- 1. Login: one button, for a new account, an old one and a setup that isn't finished. */
const lnAuth = renderAuth;
renderAuth = (kind) => {
  if (kind !== "logged-out") return lnAuth(kind);
  state.down = null;
  state.introSeen = true;
  showWho();
  $("auth-pill")?.classList.add("hidden");
  mountView(lnLogin(false));
};
function lnLogin(half) {
  const brand = h("div", { class: "ln-logo" }, h("img", { src: "icons/icon-48.png", alt: "" }), "ApplyAlter");
  const slogan = h("h1", null, "Don\u2019t get ", h("s", { text: "applied" }), ",", h("br"), "get ", h("span", { text: "shortlisted." }));
  const page = (label, hint, ...body) => h("div", { class: "jp ln-login ln-join1" }, brand, h("div", { class: "jp-bd" }, ...body),
    jpDock(jpBtn(label, (b) => act0(b, () => signInInTab(`${state.baseUrl}${SITE_JOIN}`))), hint));
  if (half) {
    const has = state.me?.setup || {}, next = has.resume ? 1 : 0;
    const step = (i, name, sub) => h("div", { class: `ln-step ${i < next ? "ok" : i === next ? "now" : ""}` }, h("i", { "aria-hidden": "true" }, i < next ? icon("check") : String(i + 2)), h("span", null, h("b", { text: name }), h("small", { text: i < next ? "Done" : sub })));
    return page(next ? "Add my details" : "Add my resume", h("span", null, "Opens ApplyAlter, then brings you back here. ", h("button", { type: "button", class: "cl-link", onclick: logOut }, "Log out")),
      h("h1", { class: "half" }, "Almost there.", h("br"), h("span", { text: next ? "A few details are next." : "Your resume is next." })),
      h("div", { class: "ln-glass steps" }, h("div", { class: "ln-step ok" }, h("i", { "aria-hidden": "true" }, icon("check")), h("span", null, h("b", { text: "Account" }), h("small", { text: "Done" }))), step(0, "Resume", "Upload it once"), step(1, "A few details", "Notice period, salary, cities")));
  }
  const card = h("div", { class: "ln-glass" }, h("small", { text: "Example" }), h("div", { class: "ln-eg" }, h("span", null, h("b", { class: "tt", text: "React Developer" }), h("small", { text: "Pune \u00b7 \u20b918 LPA" })), h("strong", { text: "86%" })), h("div", { class: "ln-egbar", "aria-hidden": "true" }));
  const say = h("p", { class: "ln-say", text: "Open any job and see how well it fits you, before you spend an hour on it." });
  const all = page("Get started", "New here or not, the same button", slogan, card, say);
  // On a job's page it talks about that job. Read here only: nothing of it is sent before the login.
  readTab().then((p) => {
    if (!card.isConnected || !looksLikeJob(p)) return;
    const gets = (t) => h("div", { class: "ln-get" }, icon("check"), t);
    card.replaceChildren(h("small", { text: "On this page" }), h("b", { class: "tt", text: p.title || "This job" }), h("small", { text: [p.company, p.location].filter(Boolean).join(" \u00b7 ") }), h("hr"), gets("Your match with it"), gets("A resume written for it"), gets("The form filled, you press Submit"));
    say.remove();
    all.querySelector(".jp-btn span").textContent = "Check this job";
    all.querySelector(".jp-hint").textContent = "Opens ApplyAlter, then brings you back to this job";
  }, () => {});
  return all;
}
/* A press before the login: act() would ask for the account first. */
async function act0(b, fn) {
  b.disabled = true;
  try { await fn(); } finally { setTimeout(() => { b.disabled = false; }, 1200); }
}

/* ---- 2. Home: the next job, and who waits for an answer. */
const lnFits = (x) => (x.matching?.length && x.missing?.length ? `${x.matching.slice(0, 3).join(", ")} fit. ${x.missing[0]} is missing.` : x.skills?.length ? `You have ${x.skills.join(", ")}.` : x.from ? `Came with your ${x.from} alert. We read it when you open it.` : "");
function lnCard(x, label, press) {
  const n = typeof x.score === "number" ? Math.round(x.score) : null;
  const start = jpBtn("Start", press, { cls: "ln-white" });
  return h("section", { class: "ln-card" }, h("small", { text: label }), h("h2", { text: x.title || "Untitled job" }), h("p", { text: [x.company, x.location].filter(Boolean).join(" \u00b7 ") }),
    n === null ? null : h("div", { class: "ln-pct" }, h("strong", { text: `${n}%` }), h("b", { text: fitLabel(n) })), lnFits(x) ? h("p", { class: "ln-fits", text: lnFits(x) }) : null, start);
}
function lnPill(label, fn) {
  const b = h("button", { type: "button", class: "ln-pill" }, label);
  b.addEventListener("click", () => fn(b));
  return b;
}
const lnRow = (name, title, sub, end, cls = "") => h("div", { class: "ln-row" }, h("span", { class: "cl-av", "aria-hidden": "true", text: name ? initialsOf(name) : "@" }), h("span", { class: "cl-tx" }, h("b", { text: title }), sub ? h("span", { class: cls, title: sub, text: sub }) : null), end);
function lnWaiting() {
  if (!linkedInOn() || !state.fu?.on) return [];
  const needs = fuNeeds(), due = fuPeople().filter((p) => p.due && !p.needs);
  if (!needs.length && !due.length) return [];
  const all = needs.length > 3 ? jpLink(`All ${needs.length}`, () => setView("follow")) : null;
  return [plainHead("Waiting for you", all), ...needs.slice(0, 3).map((p) => lnRow(p.name, p.name, fuSub(p), lnPill("Answer", () => startFollow([p.url])))),
    due.length ? h("div", { class: "ln-row" }, h("span", { class: "cl-tx" }, h("b", { text: `${peopleWords(due.length)} to check` }), h("span", { text: "See who accepted or wrote back" })), lnPill("Check", () => startFollow())) : null];
}
drawHome = () => {
  if (searchShown()) return drawSearch(); // startlist.js
  const ready = state.daily && state.starts;
  const own = state.view === "daily" && (state.job && !state.jobFrom ? state.job : looksLikeJob(state.page) ? state.page : null);
  const jobs = (state.starts?.jobs || []).filter((x) => !own?.id || x.id !== own.id); // the job of this page has its own line, never twice
  const first = !ready ? (state.homeErr ? h("div", { class: "cl-note" }, h("p", { text: state.homeErr }), jpBtn("Try again", () => renderHome(true))) : h("div", { class: "skel ln-card-sk", "aria-busy": "true", "aria-label": "Loading" }))
    : jobs.length ? lnCard(jobs[0], "Your next job", (b) => pressStart(jobs, b)) : h("div", { class: "ln-none" }, h("h2", { class: "jp-h", text: "No jobs waiting" }), homeNote());
  const more = ready ? h("div", { class: "ln-more" }, h("span", { text: jobs.length > 1 ? `${jobs.length - 1} more after this` : "" }), siteLink("See all jobs", "/jobs")) : null;
  mountView(h("div", { class: "jp" }, h("div", { class: "jp-bd" }, own ? h("button", { type: "button", class: "ln-here", onclick: () => setView("tab") }, h("span", { class: "cl-tx" }, h("span", { text: "On this page" }), h("b", { text: own.title || "This job" })), icon("arrow-right")) : null,
    first, more, ...lnWaiting(), rateCard())));
  if (!state.fu && !state.fuTried && linkedInOn()) { state.fuTried = true; loadFu().then(() => onHome() && state.me && !gated(state.me) && drawHome(), () => {}); }
};
/* Start: the first job opens beside this tab, nothing is asked before it. */
pressStart = (jobs, btn) => act(btn, "", async () => {
  const list = await AA.newList(state.me.id, jobs.map((j) => j.id));
  const first = await AA.nextInList(list, api, 0);
  if (!first) {
    renderHome(true);
    throw new ApiError("Find new jobs first: these are closed or already done.", 409);
  }
  const [here] = await ownTab();
  await AA.openInList(list, first, { here });
});
