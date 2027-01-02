/* Following up on LinkedIn (followup.js): what a recruiter's words ask for, the answer to them (only true things), and what the
   page function reads on the connections and in the messages. The pages here are written from memory, not copied from LinkedIn.
     node extension/test/followup.test.cjs */
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_DIR || "jsdom");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const src = read("followup.js"), all = ["panel.js", "getready.js", "connect.js"].map(read).join("\n");
const line = (name) => { const m = all.match(new RegExp(`^(const ${name} = .*|function ${name}\\(.*)$`, "m")); assert.ok(m, `${name} is there`); return m[0]; };
const part = (from, to) => src.slice(src.indexOf(from), src.indexOf(to));
const ctx = vm.createContext({});
vm.runInContext(`${["firstName", "plainTitle", "NOT_A_SKILL"].map(line).join("\n")}\n${part("const ASKS = [", "/* ---- the round */")}\nthis.asksOf = asksOf; this.fuAnswer = fuAnswer; this.BLANK = BLANK;`, ctx);
const { asksOf, fuAnswer, BLANK } = ctx;
const asks = (t) => [...asksOf(t)];

for (const [said, want] of [
  ["Hi Shiv, please share your updated resume and notice period.", ["resume", "notice"]],
  ["What is your current CTC and expected CTC?", ["ctc"]],
  ["Can you share your CV? We can then schedule a call.", ["resume"]],
  ["Are you available for a call tomorrow at 4 pm?", ["call"]],
  ["Sorry, this position has been filled.", ["filled"]],
  ["Please apply on our careers page.", ["portal"]],
  ["Where are you based?", ["location"]],
  ["Share your phone number please", ["phone"]],
  ["How many years of experience do you have in React?", ["experience"]],
  ["Thanks for reaching out!", []],
  ["", []],
]) assert.deepEqual(asks(said), want, said);

const job = { title: "UI Developer", company: "Acme", applied: true, status: "applied", closed: false, resume: true, skills: ["React", "CSS"] };
const p = (x = {}, j = {}) => ({ name: "Pooja Mehta", tag: "Recruiter", status: "accepted", needs: true, messaged: false, nudge: false, asked: "", ...x, job: { ...job, ...j } });
{ // who accepted: the job, true skills, the resume only when there is one
  const a = fuAnswer(p());
  assert.match(a.text, /^Hi Pooja, thanks for connecting\. I applied for the UI Developer role at Acme\. I work with React and CSS\. My resume is attached\./);
  assert.equal(a.file, true);
  const none = fuAnswer(p({}, { resume: false, applied: false, skills: [] }));
  assert.equal(none.file, false);
  assert.doesNotMatch(none.text, /resume|applied|I work with/);
}
{ // weeks later the job may be closed, or already at the interview: never "I applied, please look"
  assert.match(fuAnswer(p({}, { closed: true })).text, /looks closed now\. Is there any other opening/);
  assert.match(fuAnswer(p({}, { closed: true, applied: false })).text, /I was interested in the UI Developer role/);
  const i = fuAnswer(p({}, { status: "interview" }));
  assert.match(i.text, /already in the process/);
  assert.equal(i.file, false);
}
{ // one nudge, without the file again
  const n = fuAnswer(p({ status: "messaged", needs: false, nudge: true, messaged: true }));
  assert.match(n.text, /just checking in/);
  assert.equal(n.file, false);
}
{ // their question: facts from the profile, what is missing stands in brackets (and can't be sent)
  const said = "Please share your resume, notice period and current location";
  const full = fuAnswer(p({ status: "replied" }), said, { notice_period_days: 30, city: "Pune" });
  assert.match(full.text, /My notice period is 30 days\..*I'm based in Pune\..*My resume is attached\./);
  assert.doesNotMatch(full.text, BLANK);
  assert.match(fuAnswer(p({ status: "replied" }), said, { city: "Pune" }).text, BLANK);
  assert.match(fuAnswer(p({ status: "replied" }), "Notice period?", { notice_period_days: "0" }).text, /I can join immediately/);
  assert.match(fuAnswer(p({ status: "replied" }), "Thanks for reaching out!").text, /\[your answer\]/);
  // the words are gone on another day, the kind of question is kept
  assert.match(fuAnswer(p({ status: "replied", asked: "ctc" }), "", { current_ctc_lpa: 8, expected_ctc_lpa: 12 }).text, /current CTC is 8 LPA and I expect 12 LPA/);
  assert.equal(fuAnswer(p({ status: "replied" }), "The role is filled now").file, false);
}

const reader = src.slice(src.indexOf("function readLinkedInList("));
function page(body, url) {
  const w = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only" }).window;
  w.pressed = 0;
  w.HTMLElement.prototype.click = () => { w.pressed++; };
  const f = w.eval(`(${reader})`);
  return (chats, names) => { const r = JSON.parse(JSON.stringify(f({ chats, names }))); assert.equal(w.pressed, 0); return r; };
}
const who = (name, slug) => ({ url: `https://www.linkedin.com/in/${slug}`, name, slug });
const pooja = who("Pooja Mehta", "pooja-mehta"), amit = who("Amit Rao", "amit-rao-1"), neha = who("Neha", "neha-9");
{ // the connections: by the profile's address; a longer name that only starts the same is somebody else
  const card = (n, s) => `<li><a href="https://www.linkedin.com/in/${s}/"><span>${n}</span></a><p>HR</p><button>Message</button></li>`;
  const look = page(`<main><ul>${card("Pooja M.", "pooja-mehta")}${card("Neha Sharma", "neha-sharma")}${card("Ravi Jain", "ravi")}</ul></main>`, "https://www.linkedin.com/mynetwork/invite-connect/connections/");
  assert.deepEqual(look(false, [pooja, amit, neha]).people, [{ url: pooja.url }]);
  assert.equal(page(`<a href="https://www.linkedin.com/in/me/">Me</a>`, "https://www.linkedin.com/mynetwork/")(false, [pooja]).count, 0, "only the user's own link: the list isn't there yet");
}
{ // the messages: theirs, ours, a greeting of ours
  const row = (n, t, d = "Dec 28") => `<li><h3>${n}</h3><time>${d}</time><p>${t}</p></li>`;
  const look = page(`<main><ul>${row("Pooja Mehta", "Pooja: Please share your updated resume", "10:42 AM")}${row("Amit Rao", "You: Hi Amit, thanks for connecting.")}${row("Someone Else", "Hello there friend")}</ul></main>`, "https://www.linkedin.com/messaging/");
  const r = look(true, [pooja, amit, neha]);
  assert.equal(r.count, 3);
  assert.deepEqual(r.people, [{ url: pooja.url, chat: true, ours: false, text: "Please share your updated resume" }, { url: amit.url, chat: true, ours: true, text: "You: Hi Amit, thanks for connecting." }]);
}
assert.deepEqual(page("<form></form>", "https://www.linkedin.com/login")(true, [pooja]), { at: "login" });
assert.deepEqual(page("<main><p>Something new</p></main>", "https://www.linkedin.com/messaging/")(true, [pooja]), { at: "list", count: 0, people: [] });
console.log("Following up on LinkedIn: all right");
