/* "Start" in the box (user, 2026-12-30, pictures dist/redesign/flow-2 and flow-3): Home shows the jobs, best match first, and one
   press goes through them one by one, each on its own page. The first search starts by itself. The same list as on the website
   (GET /api/jobs/start-list); going from job to job is share.js. Plain script after profile.js. */

const STARTS_TTL = 60_000; // a job scored or skipped meanwhile changes its place
/* An older server without the list gives today's jobs instead. */
async function loadStarts(force) {
  if (!force && state.starts && Date.now() - state.starts.at < STARTS_TTL) return state.starts;
  const got = await api("/api/jobs/start-list").catch(async (e) => {
    if (![404, 422].includes(e.status)) throw e;
    return { jobs: (await loadDaily()).jobs };
  });
  return (state.starts = { at: Date.now(), jobs: got.jobs || [] });
}

/* Start: the profile first when it is due, then the first job opens beside this tab. */
function pressStart(jobs, btn) {
  return act(btn, "", async () => {
    const list = await AA.newList(state.me.id, jobs.map((j) => j.id));
    const first = await AA.nextInList(list, api, 0);
    if (!first) {
      renderHome(true);
      throw new ApiError("Find new jobs first: these are closed or already done.", 409);
    }
    const { said, what } = await askProfile();
    const [here] = await ownTab();
    if (said !== "update") return AA.openInList(list, first, { here });
    await AA.listKeep({ ...list, i: first.i });
    await AA.startUpdate(state.me, what, { here, then: { list: true } });
  });
}

/* ---- on a job's page */
const LIST_FILLER = /^(developer|engineer|manager|executive|specialist|associate|senior|junior|sr|jr|lead|staff|intern|trainee|and|the|for|of|in)$/;
const listWords = (t) => { const w = String(t || "").toLowerCase().match(/[a-z0-9+#.]{2,}/g) || [], own = w.filter((x) => !LIST_FILLER.test(x)); return own.length ? own : w; };
/* The job "Start" opened in this tab, also when its address turned out to be another one (a job board sends on to the company's
   page) or its form opened here. Not when the page is plainly another job. */
async function listedHere(page) {
  const l = (state.list = await AA.listKept(state.me.id));
  if (!l || !page?.tabId || !(l.tabId ? l.tabId === page.tabId : Date.now() - l.opening < 10_000)) return null;
  if (looksLikeJob(page) && page.title && !listWords(page.title).some((w) => listWords(l.title).includes(w))) return null;
  return l.ids[l.i] || null;
}
/* "Job 3 of 24" above it, and the way past a job that isn't wanted or that closed. */
function listLine(j) {
  const l = state.list;
  if (!l || l.ids[l.i] !== j.id || l.ids.length < 2) return null;
  return h("div", { class: "sl-line" }, h("span", { text: `Job ${l.i + 1} of ${l.ids.length}` }), jobApplied(j) ? null : jpLink("Next job", (b) => act(b, "", async () => {
    const next = await AA.nextInList(l, api, l.i + 1);
    if (!next) return void askMore("That was the last job. Find more?");
    const [here] = await ownTab();
    await AA.openInList(l, next, { here });
  })));
}
/* Nothing left to go on with. True = they look for more. */
async function askMore(title) {
  const yes = await confirmModal({ title, text: "We look for the best jobs for your roles and show them here.", confirmText: "Find my jobs", cancelText: "Not now" });
  if (yes) await findMore();
  return yes;
}
async function findMore() {
  state.searchScreen = true;
  setView("daily");
  await beginSearch().catch((e) => { state.searchScreen = false; showErrorModal(userMessage(e)); if (onHome()) renderHome(); });
}

/* ---- the search */
async function beginSearch() {
  try {
    // `first` is a question: the server scores the ten best only when it really is this account's first search.
    state.run = await api("/api/run", { method: "POST", body: { use_ai: false, first: true } });
  } catch (e) {
    if (!/already in progress/i.test(e.message || "")) throw e;
    state.run = { running: true };
  }
  pollRun();
  if (onHome()) renderHome();
}
/* Home without a single job and no search in the last day: it starts by itself, nobody has to find a button. */
let firstSearching = false;
async function firstSearch() {
  const me = state.me;
  if (firstSearching) return;
  firstSearching = true;
  try {
    const [run] = await Promise.all([api("/api/run"), loadDaily(), loadStarts()]);
    if (state.me !== me || !(onHome() || state.view === "portals") || run.running || state.run?.running || state.starts?.jobs.length) return;
    const { search, verified } = state.daily.st.steps;
    if (!search || !verified || (run.finished_at && Date.now() - Date.parse(run.finished_at) < 864e5)) return;
    await beginSearch();
  } catch { /* the button on Home still works */ } finally {
    firstSearching = false;
  }
}
/* The search has Home to itself while there is no list yet, or when it was asked for on a finished job. */
const searchShown = () => {
  if (!state.run?.running) state.searchScreen = state.searchScreen && !state.run?.finished_at;
  return !!state.run?.running && (!!state.searchScreen || (!!state.starts && !state.starts.jobs.length));
};
/* As on the website (RunPanel.tsx searchPercent): the search is most of the wait, then the scores. */
function searchPercent(live, first) {
  const share = first ? 60 : 90;
  if (live.phase === "done") return 100;
  if (live.phase === "score") return 68 + Math.round((30 * (live.scored || 0)) / Math.max(1, live.to_score || 1));
  if (live.phase === "filter") return share + 5;
  return Math.max(2, Math.round(share * (0.55 * ((live.searched || 0) / Math.max(1, live.searches || 1)) + 0.45 * (1 - Math.exp(-(live.elapsed || 0) / 60)))));
}
function drawSearch() {
  const live = state.run.live || {};
  const done = searchPercent(live, state.run.trigger === "first");
  const found = live.fit ?? live.fits ?? 0;
  const roles = (state.searchPlan?.role || "").trim();
  const rows = [...(live.ranked || []), ...(live.now ? [live.now] : []), ...(live.waiting || [])].slice(0, 6);
  const page = h("div", { class: "cl" }, h("h2", { class: "sl-t", text: "Finding your best jobs" }), h("p", { class: "cl-sub", text: roles ? `For ${roles}` : "On job boards and company pages" }),
    h("div", { class: "sl-bar", role: "progressbar", "aria-label": "Search", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(done) }, h("i", { style: `width:${done}%` })),
    h("p", { class: "cl-sub", text: `${done}% done${found ? `, ${found} job${found === 1 ? "" : "s"} so far` : ". This takes 2 to 4 minutes"}` }),
    rows.length ? h("div", { class: "sl-rows" }, ...rows.map((j) => h("div", { class: "cl-row" }, h("span", { class: "cl-tx" }, h("b", { text: j.title || "Untitled role" }), h("span", { text: [j.company, j.location].filter(Boolean).join(" · ") })),
      typeof j.score === "number" ? h("em", { class: `cl-pct${j.score < 65 ? " low" : ""}`, text: `${Math.round(j.score)}%` }) : null))) : null);
  if (state.view === "tab") mount(page);
  else mountView(page);
}
