/* Connecting on LinkedIn (connect.js): what the page function sees at each step, that it never presses anything, and the
   words. The pages here are written from memory, not copied from LinkedIn.
     node extension/test/connect.test.cjs */
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_DIR || "jsdom");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const src = read("connect.js");
const stepCode = src.slice(src.indexOf("function linkedInStep("));
const NOTE = "Hi Neha, I'm interested in the UI Developer role at Acme. Happy to connect.";

function page(body, url = "https://www.linkedin.com/in/neha-verma/") {
  const w = new JSDOM(`<!doctype html><title>Neha Verma | LinkedIn</title><body>${body}</body>`, { url, runScripts: "outside-only" }).window;
  w.Element.prototype.getClientRects = function () { return this.closest("[hidden]") ? [] : [1]; };
  w.pressed = [];
  w.HTMLElement.prototype.click = function () { w.pressed.push(this.textContent); };
  w.document.addEventListener("click", (e) => w.pressed.push(e.target.textContent));
  const f = w.eval(`(${stepCode})`);
  return { w, $: (s) => w.document.querySelector(s), look: (x = {}) => ({ ...f({ name: "Neha Verma", note: NOTE, message: "", ...x }) }), green: () => [...w.document.querySelectorAll("[style*=outline]")].filter((e) => e.style.outline).map((e) => (e.getAttribute("aria-label") || e.textContent).trim()) };
}
const others = `<aside><section><h2>People also viewed</h2><button aria-label="Invite Rahul Jain to connect">Connect</button><button>Message</button></section></aside>`;
const profile = (buttons, degree = "2nd") => `<main><section><h1>Neha Verma</h1><span>· ${degree}</span>${buttons}</section>${others}</main>`;

{ // LinkedIn keeps the invite's window in a frame of its own: found, filled at once after the press, never sent
  const p = page(profile(`<button id="c" aria-label="Invite Neha Verma to connect">Connect</button>`) + `<iframe></iframe>`);
  p.look();
  const d = p.$("iframe").contentDocument;
  d.defaultView.Element.prototype.getClientRects = () => [1];
  d.body.innerHTML = `<div role="dialog"><h2>Add a note to your invitation?</h2><button>Add a note</button></div>`;
  assert.deepEqual(p.look(), { at: "addnote" });
  assert.match(d.querySelector("button").getAttribute("style"), /outline/);
  d.body.innerHTML = `<div role="dialog"><textarea></textarea><button>Send</button></div>`;
  assert.deepEqual([p.look(), d.querySelector("textarea").value, p.w.pressed], [{ at: "send" }, NOTE, []]);
}
{ // the window as the user saw it on the real site (2026-12-29), with none of the marks of a window, in three shapes
  const words = (tag) => `<div><div><h2>Add a note to your invitation?</h2></div><p>Personalize your invitation to <b>Neha Verma</b> by adding a note. LinkedIn members are more likely to accept invitations that include a note.</p><div><${tag} id="a"><span>Add a note</span></${tag}><${tag} id="s"><span>Send without a note</span></${tag}></div></div>`;
  for (const tag of ["button", "a", 'div role="button"']) {
    const p = page(profile(`<button aria-label="More actions">More</button>`) + `<div id="w">${words(tag).replaceAll(`</${tag}>`, `</${tag.split(" ")[0]}>`)}</div>`);
    assert.deepEqual([p.look(), p.green()], [{ at: "addnote" }, ["Add a note"]], tag);
    p.$("#w").innerHTML = `<div><h2>Add a note to your invitation?</h2><textarea></textarea><div><button>Cancel</button><button>Send</button></div></div>`;
    assert.deepEqual([p.look(), p.green(), p.$("textarea").value, p.w.pressed], [{ at: "send" }, ["Send"], NOTE, []], tag);
  }
  // a comment box or an open chat on the page is not the invite
  const q = page(profile(`<button aria-label="Invite Neha Verma to connect">Connect</button>`) + `<div class="msg-form"><textarea></textarea><button>Send</button></div><div><textarea></textarea><button>Send</button></div>`);
  assert.deepEqual([q.look().at, q.w.document.querySelector("textarea").value], ["connect", ""]);
}
{ // someone who gets no note: "Send without a note" has the line, and nothing is typed or copied
  const p = page(profile(`<button aria-label="Invite Neha Verma to connect">Connect</button>`) + `<div id="w"></div>`);
  const look = () => p.look({ note: "", plain: true });
  assert.equal(look().at, "connect");
  p.$("#w").innerHTML = `<h2>Add a note to your invitation?</h2><button>Add a note</button><button>Send without a note</button>`;
  assert.deepEqual([look(), p.green(), p.w.applyalterConnect.words, p.w.pressed], [{ at: "plain" }, ["Send without a note"], "", []]);
  p.$("#w").innerHTML = `<div role="dialog"><textarea></textarea><button>Send</button></div>`;
  assert.deepEqual([look().at, p.$("textarea").value], ["send", ""]);
  p.$("#w").innerHTML = `<div role="dialog"><h2>You've reached the weekly invitation limit</h2><button>Got it</button></div>`;
  assert.equal(look().at, "full");
  p.$("#w").innerHTML = `<div role="dialog"><h2>Messaging</h2><p>Try Premium. You have 2 new notifications.</p></div>`;
  assert.equal(look().at, "connect", "not the window about notes");
}
{ // who comes first, and who gets the one note
  const ready = read("getready.js");
  const w = { chrome: { storage: { session: {}, local: { set: async () => {} } } }, state: { me: { id: 1 } } };
  vm.createContext(w);
  vm.runInContext(`${ready.slice(ready.indexOf("const TOP_ROLE"), ready.indexOf("const readyPerson"))}\n${src}; Object.assign(globalThis, { personLevel, foundPeople, noteTo, getsNote, thisMonth, withAdvice });`, w);
  const rec = (headline, x = {}) => ({ url: headline, headline, tag: "Recruiter", ...x });
  const levels = { "HR Executive at Acme": 1, "Technical Recruiter - Acme": 1, "Talent Acquisition Specialist": 1, "HR at Head Digital Works": 1, "Senior Recruiter": 2, "HR Manager | Acme": 2, "Talent Acquisition Lead": 2, "Software Engineer": 2, "": 2, "Head of HR": 4, "Director, Talent Acquisition": 4, "Vice President HR": 4, "CHRO": 4, "Founder & CEO": 4 };
  for (const [h, n] of Object.entries(levels)) assert.equal(w.personLevel(rec(h)), n, h);
  assert.deepEqual([w.personLevel({ tag: "Hiring manager", headline: "Engineering Manager" }), w.personLevel({ tag: "Hiring manager", headline: "CTO at Acme" }), w.personLevel({ tag: "Alumni", warm: true, headline: "HR" })], [3, 4, 3]);
  const list = w.foundPeople({ result: { recruiters: [rec("Head of HR"), rec("Senior Recruiter"), rec("Recruiter"), rec("HR Executive")], managers: [{ url: "m", headline: "Frontend Lead" }] } });
  assert.deepEqual([...list].map((p) => p.url), ["Recruiter", "HR Executive", "Senior Recruiter", "m", "Head of HR"]);
  const advice = (l, x) => [...w.withAdvice(l, x)].map((p) => [p.url, p.no]);
  assert.deepEqual(advice([rec("Head of HR"), rec("Software Engineer"), rec("Recruiter")]), [["Recruiter", ""], ["Head of HR", "too senior, may not reply"], ["Software Engineer", "may not be in hiring"]]);
  assert.deepEqual(advice([rec("Founder & CEO")]), [["Founder & CEO", ""]], "nobody else there");
  assert.deepEqual(advice([rec("Head of HR"), rec("Recruiter")], true).map((x) => x[1]), ["", ""], "the user wants to send anyway");
  const seven = advice([1, 2, 3, 4, 5, 6, 7].map((n) => rec("Recruiter", { url: `u${n}` })));
  assert.deepEqual([seven.filter((x) => !x[1]).length, seven[6][1]], [5, "enough people for this job"]);
  assert.equal(w.noteTo([rec("Head of HR", { no: "x" }), rec("Recruiter")])?.url, "Recruiter");
  const to = (mailed = []) => w.noteTo(list, mailed)?.url;
  assert.deepEqual([to(), to(["Recruiter"])], ["Recruiter", "HR Executive"], "the mailed one needs no note");
  list[0].status = "skip";
  assert.equal(to(), "HR Executive");
  Object.assign(list[1], { status: "request", noted: true });
  assert.deepEqual([to(), list.filter((p) => w.getsNote(p, list, [])).length], ["HR Executive", 1], "one note a job");
  list[2].wants = true;
  assert.equal(w.getsNote(list[2], list, []), true, "unless the user asks for one");
  w.state.noNotes = { me: 1, month: w.thisMonth() };
  assert.equal(to(), undefined, "LinkedIn has none left this month");
  w.state.noNotes = { me: 1, month: "2020-01" };
  assert.equal(to(), "HR Executive");
}
{ // a small editor instead of a plain box; what the user typed there stays
  const p = page(profile("") + `<div role="dialog"><h2>Personalize your invitation</h2><div contenteditable="true"></div><button>Send</button></div>`);
  assert.deepEqual([p.look(), p.$("[contenteditable]").textContent], [{ at: "send" }, NOTE]);
  p.$("[contenteditable]").textContent = "mine";
  p.look();
  assert.equal(p.$("[contenteditable]").textContent, "mine");
}
{ // the user's press on Connect copies the note; a press anywhere else copies nothing
  const p = page(profile(`<button id="c" aria-label="Invite Neha Verma to connect">Connect</button><button id="x">More</button>`));
  const got = [];
  Object.defineProperty(p.w.navigator, "clipboard", { value: { writeText: (t) => { got.push(t); return { then: (ok) => ok() }; } } });
  p.look();
  const press = (s) => p.$(s).dispatchEvent(new p.w.MouseEvent("click", { bubbles: true, composed: true }));
  press("#x");
  assert.deepEqual(got, []);
  press("#c");
  assert.deepEqual([got, p.look().copied], [[NOTE], NOTE]);
  p.w.document.body.insertAdjacentHTML("beforeend", `<div role="dialog"><textarea></textarea><button id="s">Send</button></div>`);
  p.look({ after: "Hi Rahul" });
  press("#s");
  assert.deepEqual(got.at(-1), "Hi Rahul", "the press on Send copies the next person's note");
}
{ // Connect -> Add a note -> our words -> Send -> Pending
  const p = page(profile(`<button id="c" aria-label="Invite Neha Verma to connect">Connect</button><button>More</button>`));
  assert.deepEqual(p.look(), { at: "connect" });
  assert.deepEqual(p.green(), ["Invite Neha Verma to connect"], "never the button of someone else on the page");
  const d = p.w.document.createElement("div");
  d.setAttribute("role", "dialog");
  d.innerHTML = `<h2>Add a note to your invitation?</h2><button>Add a note</button><button>Send without a note</button>`;
  p.w.document.body.append(d);
  assert.deepEqual([p.look(), p.green()], [{ at: "addnote" }, ["Add a note"]]);
  d.innerHTML = `<textarea name="message" maxlength="200"></textarea><button>Cancel</button><button aria-label="Send invitation">Send</button>`;
  assert.deepEqual([p.look(), p.green(), p.$("textarea").value], [{ at: "send" }, ["Send invitation"], NOTE]);
  p.look({ note: "Hi Neha, edited in the panel." });
  assert.equal(p.$("textarea").value, "Hi Neha, edited in the panel.");
  p.$("textarea").value = "typed by the user";
  p.look();
  assert.equal(p.$("textarea").value, "typed by the user", "what they wrote on the page is theirs");
  d.innerHTML = `<h2>You're out of free personalized invitations</h2><p>Try Premium to add a note</p><button>Got it</button>`;
  assert.equal(p.look().at, "limit");
  d.remove();
  p.$("#c").setAttribute("aria-label", "Pending, click to withdraw invitation sent to Neha Verma");
  p.$("#c").textContent = "Pending";
  assert.deepEqual([p.look(), p.green(), p.w.pressed], [{ at: "pending" }, [], []], "nothing was pressed by us");
}
{ // Connect hidden in More; the menu is drawn outside the card
  const p = page(profile(`<button>Follow</button><button aria-label="More actions">More</button>`));
  assert.deepEqual([p.look(), p.green()], [{ at: "more" }, ["More actions"]]);
  p.w.document.body.insertAdjacentHTML("beforeend", `<div><div role="button" aria-label="Invite Neha Verma to connect">Connect</div></div>`);
  assert.equal(p.look().at, "connect");
  assert.equal(page(profile(`<button>Follow</button>`)).look().at, "none");
}
{ // somebody else's profile, the feed, the log-in page, a page still loading
  assert.equal(page(`<main><section><h1>Asha Rao</h1></section></main>`.replace("", "")).look({ name: "Neha Verma" }).at, "loading");
  const other = page(`<main><section><h1>Asha Rao</h1><button>Connect</button></section></main>`);
  other.w.document.title = "Asha Rao | LinkedIn";
  Object.defineProperty(other.w.document, "readyState", { value: "complete" });
  assert.equal(other.look().at, "elsewhere");
  assert.equal(page("<main></main>", "https://www.linkedin.com/feed/").look().at, "elsewhere");
  assert.equal(page("<main></main>", "https://www.linkedin.com/login").look().at, "login");
  assert.equal(page("<main></main>").look().at, "loading");
}
{ // already connected: only the chat with this person
  const chat = (who) => `<div class="msg-overlay-conversation-bubble"><h2>${who}</h2><div class="log"></div><div class="msg-form__contenteditable" contenteditable="true" role="textbox"><p><br></p></div><input type="file" accept="image/*"><input type="file" id="f"><button>Send</button></div>`;
  const p = page(profile(`<button aria-label="Message Neha">Message</button>`, "1st") + chat("Rahul Jain"));
  const M = "Hi Neha, hope you're doing well.\n\nThank you!";
  assert.deepEqual([p.look({ message: M }), p.green()], [{ at: "message", first: true }, ["Message Neha"]]);
  assert.equal(p.$(".msg-form__contenteditable").textContent, "", "nothing in Rahul's chat");
  p.$(".msg-overlay-conversation-bubble").outerHTML = chat("Neha Verma");
  assert.deepEqual(p.look({ message: M }), { at: "chat", first: true, wantsFile: true, fileThere: false });
  assert.deepEqual([p.$('[role="textbox"]').querySelectorAll("p").length, p.green()], [3, ["Send"]]);
  p.w.DataTransfer = class { files = []; items = { add: (f) => this.files.push(f) }; };
  Object.defineProperty(p.$("#f"), "files", { set(v) { this.got = v; }, get() { return this.got; } });
  p.look({ message: M, file: { name: "Asha_Acme.pdf", bytes: [1] } });
  assert.equal(p.$("#f").got[0].name, "Asha_Acme.pdf");
  p.$(".log").textContent = "Asha_Acme.pdf";
  assert.equal(p.look({ message: M, fileName: "Asha_Acme.pdf" }).fileThere, true);
  p.$(".log").textContent = "Hi Neha, hope you're doing well. Thank you!";
  p.$('[role="textbox"]').replaceChildren();
  assert.deepEqual([p.look({ message: M }).at, p.w.pressed], ["sent", []]);
}
{ // the words: true things only, and never longer than LinkedIn takes
  const w = { chrome: { storage: { session: {} } }, state: {} };
  vm.createContext(w);
  vm.runInContext(`${src}; Object.assign(globalThis, { connectNote, connectMessage, plainTitle });`, w);
  const f = { title: "UI Developer", company: "FirstFiling", applied: false, mailed: ["u1"], skills: ["React", "TypeScript"], resume: true };
  const neha = { name: "Neha Verma", url: "u1", tag: "Recruiter" };
  assert.equal(w.connectNote(neha, f), "Hi Neha, I'm interested in the UI Developer role at FirstFiling and emailed you my resume. I work with React and TypeScript. Happy to connect.");
  assert.equal(w.connectNote({ ...neha, url: "u2" }, { ...f, applied: true, skills: [] }), "Hi Neha, I applied for the UI Developer role at FirstFiling. Happy to connect.");
  assert.match(w.connectNote({ name: "Rahul Jain", tag: "Hiring manager" }, f), /hear about the team/);
  assert.match(w.connectNote({ name: "Karan Shah", tag: "Alumni", warm: true }, f), /same college.*value your advice/);
  assert.match(w.connectMessage(neha, f), /My resume for it is attached/);
  assert.doesNotMatch(w.connectMessage(neha, { ...f, resume: false }), /attached/);
  for (const tag of ["Recruiter", "Hiring manager", "Alumni"]) {
    const long = w.connectNote({ name: "Venkatanarasimharajuvaripeta X", url: "u1", tag, warm: tag === "Alumni" }, { ...f, title: "Senior Principal Frontend Platform Engineer and Team Lead", company: "International Business Solutions" });
    assert.ok(long.length <= 200 && /(connect|resume)\.$/.test(long), `${tag}: ${long.length} ${long}`);
  }
  assert.equal(w.plainTitle("Senior React Developer (Remote) - Immediate joiner"), "Senior React Developer");
}
console.log("Connecting on LinkedIn: all right");
