/* How the setup of the job sites looks in the box (user, 2027-01-02, picture dist/redesign/setup-naya-3.png): a dark head that says the ONE thing to do now,
   the sites as a line of progress, and under it a light sheet with every thing by its name and, in plain words, what it is. What happens is decided in profile.js,
   setup.js and alerts.js; here it is only drawn. Plain script, loaded after setup.js. */
const SITE_TILE = { linkedin: ["in", "#0a66c2"], naukri: ["n", "#3b6ef0"], indeed: ["i", "#1d4ed8"], gmail: ["M", "#d93025"] }; // the sites' own colours, the same in every palette
/* [whose id, its name when the server's isn't plain enough, what it is, icon] */
const WHAT_IS = [
  [/^(headline)$/, "", "the line under your name", "user"], [/^nahead$/, "", "the line recruiters see first", "user"],
  [/^(about|nasummary)$/, "", "your introduction", "file-text"],
  [/job\d+$/, "", "your job there", "briefcase-business"], [/edu\d+$/, "", "your college and degree", "layers"],
  [/^n?skills$/, "", "what recruiters search for", "star"],
  [/^libroadcast$/, "Keep it quiet", "", "eye-off"], [/^nahide$/, "", "", "eye-off"],
  [/^liopen$/, "", "shows that you look for a job", "search"], [/^nastatus$/, "", "", "search"], [/^invisible$/, "", "", "search"],
  [/^nacareer$/, "", "the work you want", "map-pin"], [/^notice$/, "", "how soon you can join", "clock"], [/resume$/, "", "the file recruiters open", "file-text"],
  [/^intitles$/, "Job titles you want", "", "briefcase-business"], [/^inremote$/, "", "", "map-pin"], [/^inpay$/, "Lowest salary", "", "layers"],
  [/alerts$/, "Job alerts", "new jobs by email", "bell"], [/^gmail$/, "", "", "mail"],
];
const whatIs = (s) => WHAT_IS.find(([id]) => id.test(s.id)) || [null, "", "", "layers"];
const psName = (s) => whatIs(s)[1] || s.title.replace(/^Job at /, "");
const psWhat = (s) => { const t = whatIs(s)[2]; return t && t[0].toUpperCase() + t.slice(1); };
const psSub = (s) => (s.id === "libroadcast" ? "LinkedIn doesn’t post about your changes" : s.sub || psWhat(s));

/* Which sites this person goes through and which are done: asked once a run. Not known (offline) = only the site's name stands there. */
let psAsked = null;
async function psSites(u) {
  if (u.sites || psAsked === u || !u.setup || u.undo) return;
  psAsked = u;
  const a = await api("/api/setup", { timeoutMs: 10_000 }).catch(() => null);
  if (!a?.sites) return;
  const at = psSite(u), mine = ["linkedin", "naukri", "indeed"].filter((s) => s === at || !a.answers || a.answers.accounts.includes(s));
  u.sites = [...mine.map((s) => ({ s, done: !!a.sites[s]?.state })), ...(a.gmail_left || at === "gmail" ? [{ s: "gmail", done: false }] : [])];
  if (updateOn(u)) { await updateKeep(u); renderUpdate(); }
}
const psSite = (u) => u.over?.site || (u.phase === "do" && u.steps.find((s) => !isDone(s))?.site) || u.queue?.[0] || u.steps[u.steps.length - 1]?.site || "linkedin";
/* `far` = how much of this site is done, 0 to 1. */
function psHead(u, far, ...inside) {
  void psSites(u);
  const at = psSite(u), [letter, colour] = SITE_TILE[at];
  const list = u.sites?.length > 1 ? u.sites : null;
  return h("div", { class: "ps-hd" },
    h("div", { class: "ps-site" }, h("span", { class: "ps-logo", "aria-hidden": "true", style: `background:${colour}`, text: letter }), h("b", { text: u.setup ? SITE_NAME[at] : `Your ${SITE_NAME[at]} profile` })),
    list ? h("ol", { class: "ps-far" }, ...list.map(({ s, done }) => {
      const here = s === at, ok = !here && done;
      return h("li", { class: here ? "here" : ok ? "done" : "", "aria-current": here ? "step" : null, style: here ? `--w:${Math.round(Math.max(0.04, Math.min(1, far)) * 100)}%` : null }, h("i"), ok ? icon("check") : null, h("span", { text: SITE_NAME[s] }));
    })) : null,
    ...inside);
}
/* title, one line, what stands at its right (a ring, a mark) and a link. */
const psTop = (title, sub, right = null, ...links) => h("div", { class: "ps-top" }, h("div", { class: "min0 grow" }, h("h2", { class: `ps-h${title.length > 34 ? " long" : ""}`, text: title }), sub ? h("p", { text: sub }) : null, links.some(Boolean) ? h("div", { class: "ps-ln" }, ...links) : null), right);
const psRing = (n, of, text, label, cls = "") => h("div", { class: `ps-ring ${cls}`, role: "img", "aria-label": label, style: `--part:${of ? (n / of) * 360 : 0}deg` }, h("b", { text }));
const psMark = (kind, name) => h("span", { class: `ps-round ${kind}`, "aria-hidden": "true" }, name === "!" ? "!" : name ? icon(name) : h("span", { class: "jp-mk doing" }));
const psPage = (head, body, dock = null) => h("div", { class: "jp pu ps" }, head, h("div", { class: "jp-bd ps-sh" }, ...body), dock);
/* One thing of the list: mark, name, what it is, and what came of it. `now` = a second line for the one we are at. */
const psLi = ({ at, name, sub = "", word = "", good = false, now = null, line = true }) => h("div", { class: `ps-li${line ? " line" : ""}${at === "no" ? " dim" : at === "ok" || at === "off" ? " past" : ""}` }, jpMark(at),
  h("span", { class: "cl-tx" }, h("b", { text: name }), sub ? h("span", { title: sub, text: sub }) : null, now), word ? h("em", { class: good ? "good" : at === "bad" ? "bad" : "", text: word }) : null);

/* ---- while a site is read */
function renderRead(u, site, links) {
  const name = SITE_NAME[site], rows = readRows(u, site), done = rows.filter((r) => r.at === "ok").length;
  const head = u.login ? psTop(`Log in to ${name}`, "On the page beside this box. We go on by ourselves after that.", psMark("", "lock"), ...links)
    : psTop(`Reading your ${name}`, u.offline || u.late || /other account/.test(u.words || "") ? u.words : "We only look. Nothing is changed yet.", u.offline ? psMark("red", "!") : psRing(done, rows.length, `${done}/${rows.length}`, `${done} of ${rows.length} read`), ...links);
  return psPage(psHead(u, 0.25 * (done / rows.length), head), [
    u.login ? h("p", { class: "ps-nexth", text: "What we look at" }) : null,
    ...rows.map((r) => psLi({ at: u.login ? "no" : r.at, name: r.title, sub: r.sub, word: u.login ? "" : r.word })),
    u.login ? null : h("p", { class: "ps-nexth", text: "What happens next" }),
    u.login ? null : h("ol", { class: "ps-next" }, ...["We show you what we would change", "You untick what you don’t want", site === "indeed" ? "We type it in and save it" : "We type it in, you press Save"].map((t) => h("li", { text: t })))]);
}

/* ---- the look afterwards, and the end of a site */
function psResults(u, seen = () => true) {
  const rows = endRows(u), right = rows.filter((r) => r.s.status === "right" && seen(r));
  const rest = rows.filter((r) => !right.includes(r));
  const row = (r) => {
    const ok = seen(r), quiet = r.s.id === "libroadcast" && r.word === "Off";
    return psLi({ at: ok ? MARK_OF[r.s.status] : "doing", line: false, name: r.s.alerts ? r.title : psName(r.s), sub: r.s.alerts ? (r.s.site === "gmail" ? "Jobs from your alert emails come to your list" : "New jobs by email") : psSub(r.s), word: !ok ? "" : quiet ? "Done" : r.word, good: r.s.status === "saved" });
  };
  return [...rest.map(row), ...(right.length > 1 ? [psLi({ at: "ok", line: false, name: right.map((r) => (r.s.alerts ? r.title : psName(r.s))).join(", "), sub: "Nothing to change", word: "Already right" })] : right.map(row))];
}
function renderCheck(u) {
  const name = SITE_NAME[u.queue[0]], rows = endRows(u), seen = (r) => lookedAt(u, r.s), done = rows.filter(seen).length;
  return psPage(psHead(u, 0.95, u.login ? psTop(`Log in to ${name}`, "On the page beside this box. We go on by ourselves after that.", psMark("", "lock"))
    : psTop(`Checking ${name}`, u.offline ? u.words : "We look if everything is there. Nothing to press.", u.offline ? psMark("red", "!") : psRing(done, rows.length, `${done}/${rows.length}`, `${done} of ${rows.length} checked`))), psResults(u, seen));
}
function renderEnd(u) {
  const { site, next } = u.over, name = SITE_NAME[site], rows = endRows(u), of = (x) => rows.filter((r) => r.s.status === x).length;
  const saved = of("saved"), right = of("right"), unseen = of("unseen"), skipped = of("skip"), ok = saved + right > 0, later = u.steps.some((s) => s.later);
  const title = later ? "Gmail is nearly connected" : !ok ? "Nothing was changed" : site === "gmail" || u.steps.every((s) => s.alerts) ? setupSaid(u, site) : unseen ? `${name} is nearly done` : `${name} is done`;
  const said = later ? "Our address is in your Gmail. Only Google's email to us is still missing. Press Connect Gmail in ApplyAlter later, it goes on from here." : [saved && site !== "gmail" ? `${saved} ${saved === 1 ? "change" : "changes"} saved` : "", right ? `${right} ${right === 1 ? "was" : "were"} already right` : "", unseen ? `${unseen} to check` : "", skipped ? `${skipped} skipped` : ""].filter(Boolean).join(", ");
  const label = next ? `Next: ${next.name}` : "Back to ApplyAlter", go = jpBtn(label, (b) => endGo(u, next, b));
  /* By itself, unless there is something for them to look at here, or they said "Stay here". */
  const auto = !unseen && !u.stay;
  if (auto) countDown(go, label, () => state.updating === u && !u.stay, () => void endGo(u, next, go));
  const under = auto ? jpLink("Stay here", () => { u.stay = true; renderUpdate(); }) : next ? jpLink("Back to ApplyAlter", (b) => endGo(u, null, b)) : "";
  return psPage(psHead(u, 1, psTop(title, said, psMark(!ok || later ? "" : unseen ? "red" : "ok", !ok ? "minus" : later ? "clock" : unseen ? "!" : "check"))), psResults(u), jpDock(go, under));
}

/* ---- "5 changes for your LinkedIn" */
function renderList(u) {
  const site = u.queue[0], own = u.steps.filter((s) => s.site === site);
  const todo = own.filter((s) => !s.status), fine = own.filter((s) => s.status);
  const on = todo.filter((s) => !s.off);
  const low = (x) => String(x || "").toLowerCase().match(/[\p{L}]{2,}/gu) || [];
  const stranger = u.seen.who && u.name && !low(u.seen.who).some((w) => low(u.name).includes(w));
  const row = (s) => {
    const open = u.open === s.id, what = whatIs(s);
    const tick = h("button", { type: "button", class: `ps-cb${s.off ? "" : " on"}`, role: "checkbox", "aria-checked": s.off ? "false" : "true", "aria-label": psName(s), onclick: () => { s.off = !s.off; updateKeep(u); renderUpdate(); } }, s.off ? null : icon("check"));
    const head = h("button", { type: "button", class: "ps-head", "aria-expanded": open ? "true" : "false", onclick: () => { u.open = open ? "" : s.id; u.edit = ""; renderUpdate(); } },
      h("span", { class: "cl-tx" }, h("span", { class: "ps-nm" }, h("b", { text: psName(s) }), what[2] ? h("small", { text: ` · ${what[2]}` }) : null), open ? null : h("span", { text: s.writing ? "Writing it from your resume…" : psSub(s) })));
    return h("div", { class: `ps-row${s.off ? " off" : ""}${open ? " open" : ""}` }, h("span", { class: "ps-ic", "aria-hidden": "true" }, icon(what[3])), h("div", { class: "ps-body" }, head, open ? detail(s) : null), tick);
  };
  /* A new job or school, as it will stand there: the resume is read by us, so a wrong name must be seen before it is saved. */
  const entry = (s) => { const v = (k) => s.fields.find((f) => f.k === k)?.v || "", when = (side) => [v(`${side}_month`), v(`${side}_year`)].filter(Boolean).join(" "); return [[v("title") || v("degree"), v("company") || v("school")].filter(Boolean).join(", "), [when("start"), v("current") ? "now" : when("end")].filter(Boolean).join(" to "), v("location"), s.text].filter(Boolean).join("\n"); };
  const detail = (s) => {
    const text = s.how === "add" || (/job\d$/.test(s.id) && s.fields?.some((f) => ["title", "start_year"].includes(f.k))) ? entry(s) : s.text || (s.list || []).map((x) => (x.role ? `${x.role}, ${x.remote ? "Remote" : x.place}` : x)).join(s.alerts ? "\n" : ", ") || psSub(s);
    if (u.edit === s.id) {
      const box = h("textarea", { class: "jp-in ps-edit", "aria-label": psName(s) });
      box.value = s.text;
      return h("div", {}, box, h("div", { class: "jp-links" }, jpLink("Done", () => { s.text = box.value.trim() || s.text; if (s.id !== "about" && !s.write) s.sub = s.text; u.edit = ""; updateKeep(u); renderUpdate(); })));
    }
    return h("div", { class: "ps-more" }, s.old ? h("small", { text: "Now" }) : null, s.old ? h("p", { class: /^(Empty|Off|No |None|Not |We |\d+ of)/.test(s.old) ? "" : "was", text: s.old }) : null, s.old ? h("small", { text: "New" }) : null,
      wantsWords(s) ? h("p", { text: s.writing ? "Writing it from your resume…" : s.failed || "We write it from your resume with AI" }) : h("p", { class: "new", text }),
      s.later ? h("p", { text: `${s.later} more next week` }) : null,
      wantsWords(s) && !s.writing ? h("div", { class: "jp-links" }, jpLink(s.failed ? "Try again" : "Write it", () => void writeWords(u, s), s.free ? "" : costTip("profile_rewrite"))) : null,
      s.text && (s.id === "about" || s.fields?.some((f) => ["headline", "summary", "description"].includes(f.k))) ? h("div", { class: "jp-links" }, jpLink("Edit", () => { u.edit = s.id; renderUpdate(); })) : null);
  };
  const who = u.seen.who || (site === "linkedin" ? u.slug : "");
  const n = on.length, changes = (x) => `${x} ${x === 1 ? "change" : "changes"}`;
  const start = jpBtn(n ? `Start with ${changes(n)}` : "Change nothing", (b) => { u.listStop = true; return act(b, "", () => listDone(u, site)); });
  /* By itself after ten seconds (user, 2027-01-02). Whoever touches the list is reading it: then it waits. Never for a profile that looks like somebody else's, nor
     when Sparks would go. */
  const costs = on.some((s) => wantsWords(s) && !s.free && !s.writing && s.known !== false); // an About we couldn't see is looked at first; should it need writing, it asks then (`byTimer`)
  const auto = n > 0 && !stranger && !costs && !u.listStop && !on.some((s) => s.writing);
  const label = start.textContent, stop = () => { if (u.listStop) return; u.listStop = true; start.classList.remove("ps-count"); start.querySelector("span").textContent = label; hintNow.replaceChildren(said); };
  const said = n ? `${site === "indeed" ? "We type each one in and save it." : "We type each one in, you press Save."}${site === "linkedin" && on.some((s) => ["headline", "about"].includes(s.id)) ? " We keep a copy of your old headline and About." : ""}` : "", hintNow = h("span", {}, said);
  if (auto) {
    countDown(start, "Start", () => state.updating === u && u.phase === "list" && !u.listStop, () => { u.byTimer = true; start.click(); }, (u.listAt ||= Date.now()), 10);
    hintNow.replaceChildren("Starts by itself. Touch the list and it waits. ", jpLink("Stop", stop));
  }
  const page = psPage(psHead(u, 0.3, psTop(`${changes(n || todo.length)} for your ${SITE_NAME[site]}`, "From your resume and your details. Untick what you don’t want."),
    who ? h("div", { class: "ps-of" }, stranger ? jpMark("bad") : null, h("span", { class: "min0 grow" }, "Profile of ", h("b", { text: who }), stranger ? h("span", { class: "ps-not", text: `Your resume says ${u.name}` }) : null), jpLink("Not me", (b) => act(b, "", () => notMe(u, site)))) : null), [
    u.extra?.length ? h("p", { class: "pu-note ps-newer", text: `Also on ${SITE_NAME[site]}, but not in your resume: ${u.extra.join("; ")}. Old or wrong? Delete it there yourself. We never delete anything.` }) : null,
    u.newer ? h("p", { class: "pu-note ps-newer", text: `${SITE_NAME[site]} says you work at ${u.newer} now, your resume doesn't. We leave it there. If it's right, add it to your resume.` }) : null,
    h("div", { class: "ps-rows" }, ...todo.map(row)),
    fine.length ? psLi({ at: "ok", line: false, name: "Already right", sub: fine.map(psName).join(", ") }) : null], jpDock(start, hintNow));
  const sheet = page.querySelector(".ps-sh");
  for (const e of ["pointerdown", "wheel", "keydown"]) sheet.addEventListener(e, stop, { passive: true });
  return page;
}

/* ---- the work itself: one thing at a time */
/* "Fill in X on the page, then press Save": the first words are the title, the rest stands under it. */
function psSay(u) {
  const all = (u.words || "Opening…").trim(), cut = all.match(/^(.+?)(?:\. |, then |: (?=[a-z]))(.+)$/i);
  let title = cut ? cut[1] : all, rest = cut ? cut[2] : "";
  if (cut && /^.+?, then /i.test(all.slice(title.length - 1, title.length + 7))) rest = `Then ${rest}`;
  if (cut && all[title.length] === ":") [title, rest] = [rest, title]; // "Full Stack Developer: press Create Job Alert"
  title = title.replace(/ on the page$/i, "").replace(/ with the red line$/i, "");
  title = title[0].toUpperCase() + title.slice(1);
  if (u.todo && !u.late && /^(press|tick|choose|fill|add|switch|select|type)\b/i.test(title) && !/window|red line/i.test(all)) rest = [rest && rest.replace(/\.?$/, "."), "It has a red line on the page."].filter(Boolean).join(" ");
  return [title, rest && rest.replace(/[^.!?…]$/, "$&.")];
}
function renderWait(u, s) {
  const mail = s.phase === "wait";
  return psPage(psHead(u, 0.7, psTop(mail ? "Waiting for Google" : "One last look", String(u.words || "").replace(/[^.!?…]$/, "$&."), psRing(1, 1, "", "Seconds left", "pu-clock"), ...alertLinks(u, s))), mail ? [
    psLi({ at: "ok", name: "Our address is in your Gmail", sub: "So Gmail can send us job alerts", word: "Done" }),
    psLi({ at: "doing", name: "Google’s email to us", sub: "With a link that says the address is ours", word: "Coming" }),
    psLi({ at: "no", name: "Filter for job alerts", sub: "Only emails from LinkedIn, Naukri and Indeed", word: "Next" }), psPrivate()] : [psPrivate()]);
}
const psPrivate = () => h("div", { class: "ps-box" }, icon("mail"), h("span", {}, h("b", { text: "Your other emails stay private" }), h("span", { text: "The filter sends us job alerts and nothing else." })));
/* What stands in the list for the thing we are at. */
function psDo(u, now, stuck, links, dock) {
  const own = u.steps.filter((s) => (u.over || s.site === psSite(u)) && !(s.off && s.status === "skip" && s.id === "libroadcast"));
  const work = own.filter((s) => s.status !== "right"), i = work.indexOf(now), right = own.filter((s) => s.status === "right");
  const alert = now?.alerts && now.list ? now.list[now.n] : null;
  const small = !now || u.login ? "" : alert ? `Job alert ${Math.min(now.n + 1, now.list.length)} of ${now.list.length}: ${alert.role}` : now.site === "gmail" ? "Connect Gmail" : work.length > 1 ? `${u.undo ? "Text" : "Change"} ${i + 1} of ${work.length}: ${psName(now)}` : psName(now);
  const mine = now?.site === "indeed", skip = now ? jpLink("Skip", () => void askSkip(u, now)) : null;
  const [title, rest] = u.over ? [u.over.title, u.over.next] : u.login ? [`Log in to ${SITE_NAME[psSite(u)]}`, "On the page beside this box. We go on by ourselves after that."]
    : stuck ? psSay(u) : !now ? [`Setting up ${SITE_NAME[psSite(u)]}`, ""] : [now.site === "gmail" ? "Connecting Gmail" : alert ? `Job alert for ${alert.remote ? "remote jobs" : alert.place}` : psName(now), mine ? "We type it in and save it. “Stop” leaves it to you." : now.how === "file" ? "We put your resume in." : now.alerts ? "We open it. You press the last button." : "We type it in. Then you press Save."];
  const mark = u.over ? psMark("ok", "check") : u.login ? psMark("", "lock") : stuck ? psMark("red", "!") : psMark("", "");
  const top = h("div", { class: "ps-turn" }, mark, h("div", { class: "min0 grow" }, h("div", { class: "ps-of1" }, h("small", { text: small }), skip), h("h2", { class: `ps-h${title.length > 34 ? " long" : ""}`, text: title }), rest ? h("p", { text: rest }) : null));
  const word = (s) => (s.status === "saved" ? s.end || (s.alerts ? "On" : s.undo ? "Your old words are back" : "Saved") : s.status === "unseen" ? s.end || "Not seen on the site" : s.status === "skip" ? "Skipped" : "");
  const row = (s) => {
    const here = s === now, w = word(s), long = w.length > 16;
    const at = here && alert ? `${alert.role}, ${alert.remote ? "Remote" : alert.place}` : psSub(s);
    const line = here && (stuck || u.words !== at) ? h("span", { class: stuck ? "pu-now pu-todo" : "pu-now", text: stuck ? (u.offline ? "Waiting for your internet" : u.login ? "Waiting for your login" : "Waiting for you") : u.words || "Opening…" }) : null;
    return psLi({ at: here ? (stuck ? "bad" : wantsWords(s) && !s.writing ? "no" : "doing") : s.status === "skip" ? "off" : s.status === "unseen" ? "part" : s.status ? "ok" : "no", name: psName(s), sub: long ? w : at, word: long ? "" : w, good: s.status === "saved", now: line });
  };
  const rows = own.filter((s) => s.status !== "right").flatMap((s) => [row(s), s === now && links.length ? h("div", { class: "jp-links wrap pu-links" }, ...links) : null]);
  const far = work.length ? 0.3 + 0.6 * (Math.max(0, i) / work.length) : 1;
  return psPage(psHead(u, u.over ? 1 : far, top), [...rows,
    now?.site === "gmail" && ["filter", "after"].includes(now.phase) ? psLi({ at: "no", name: "Jobs come to your list", sub: "New jobs from those emails" }) : null,
    now?.site === "gmail" ? psPrivate() : null,
    right.length ? h("div", { class: "ps-right" }, psLi({ at: "ok", line: false, name: "Already right", sub: right.map(psName).join(", ") })) : null], dock);
}
