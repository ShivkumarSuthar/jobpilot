/* The mail to the recruiter in Gmail (gmail.js): what the page function fills, marks and sees, and that it never presses anything.
   The page here is written from what is known of Gmail, not copied from a real account.
     node extension/test/gmail.test.cjs */
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_DIR || "jsdom");

const src = fs.readFileSync(path.join(__dirname, "..", "gmail.js"), "utf8").replace(/\r\n/g, "\n");
const step = src.slice(src.indexOf("function gmailStep("));
const away = src.slice(src.indexOf("function gmailAway("), src.indexOf("/* Runs in Gmail, about twice"));
const mail = { subject: "UI Developer role - 4 yrs React", body: "Hi Neha,\n\nI applied for the UI Developer role.\n\nThanks,\nAarav" };
const compose = (sig = "") => `<table role="presentation"><tr><td><input name="to" value="n@acme.com"><input name="subjectbox"><div role="textbox" contenteditable="true" aria-label="Message Body">${sig}</div>
  <div role="button" id="s" data-tooltip="Senden ‪(Ctrl-Enter)‬" aria-label="Senden">Senden</div><div role="button" aria-label="More send options">v</div></td></tr></table>`;
function page(body, url = "https://mail.google.com/mail/?view=cm&fs=1&to=n@acme.com") {
  const w = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only" }).window;
  w.Element.prototype.getClientRects = function () { return this.closest("[hidden]") ? [] : [1]; };
  w.pressed = 0;
  w.HTMLElement.prototype.click = () => { w.pressed++; };
  const f = w.eval(`(${step})`);
  const $ = (s) => w.document.querySelector(s);
  return { w, $, look: (x = {}) => { const r = JSON.parse(JSON.stringify(f({ mail, was: false, go: false, ...x }))); assert.equal(w.pressed, 0, "nothing is pressed by us"); return r; } };
}
{ // filled once, over the user's signature; what they change afterwards stays
  const p = page(compose("<div>-- <br>Aarav</div>"));
  assert.deepEqual(p.look({ mail: null }), { at: "open", filled: false }, "still being written");
  assert.equal(p.$("[name=subjectbox]").value, "");
  assert.deepEqual(p.look(), { at: "open", filled: true });
  assert.equal(p.$("[name=subjectbox]").value, mail.subject);
  assert.deepEqual([...p.$("[role=textbox]").children].map((d) => d.textContent), ["Hi Neha,", "", "I applied for the UI Developer role.", "", "Thanks,", "Aarav", "", "-- Aarav"]);
  assert.equal(p.$("#s").style.outline, "", "not before the resume is in");
  p.$("[role=textbox]").textContent = "My own words";
  p.look({ go: true });
  assert.equal(p.$("[role=textbox]").textContent, "My own words");
  assert.match(p.$("#s").getAttribute("style"), /outline/);
  assert.equal(p.$("[aria-label^=More]").style.outline, "");
  // the user presses Send and the mail closes: sent, in any language
  p.$("#s").dispatchEvent(new p.w.MouseEvent("click", { bubbles: true }));
  assert.equal(p.look().at, "open", "pressed, but Gmail still asks something");
  p.w.document.body.innerHTML = "<div>Nachricht gesendet</div>";
}
{ // Gmail says it went
  const p = page(compose());
  p.look();
  p.w.document.body.innerHTML = `<div role="alert"><span>Message sent</span></div>`;
  assert.deepEqual(p.look(), { at: "sent", filled: true });
}
{ // the real Gmail (2026-12-29): the mail stays on the page beside "Message sent"; the same words inside the mail are nothing
  const p = page(compose());
  const x = { mail: { ...mail, body: "Hi Neha,\n\nMessage sent\n\nThanks" } };
  assert.deepEqual([p.look(x).at, p.look(x).at], ["open", "open"]);
  p.w.document.body.insertAdjacentHTML("beforeend", `<div class="toast"><span>Message sent</span><span>Undo</span><span>View message</span></div>`);
  assert.deepEqual(p.look(x), { at: "sent", filled: true });
  const de = page(compose());
  de.look();
  de.w.document.body.insertAdjacentHTML("beforeend", `<div><span>Nachricht gesendet</span><span id="link_vsm">Nachricht ansehen</span></div>`);
  assert.equal(de.look().at, "sent");
}
{ // sent: the mail is hidden, the bar with Undo stays, Undo brings it back
  const p = page(`<div id="app"><div id="mail">${compose()}</div></div>`);
  const f = p.w.eval(`(${away})`), hid = () => p.$("#app").style.visibility;
  assert.deepEqual([f({ name: "Neha", wait: 1e6 }), hid()], [false, ""], "not before Gmail says so");
  p.w.document.body.insertAdjacentHTML("beforeend", `<div id="bar"><span>Message sent</span><span id="link_undo">Undo</span></div>`);
  assert.deepEqual([f({ name: "Neha", wait: 1e6 }), hid(), p.$("#bar").style.visibility], [true, "hidden", ""]);
  assert.match(p.w.document.body.textContent, /Sent to Neha/);
  assert.equal(p.w.pressed, 0);
  p.$("#link_undo").dispatchEvent(new p.w.MouseEvent("click", { bubbles: true }));
  assert.equal(hid(), "");
  assert.doesNotMatch(p.w.document.body.textContent, /Sent to Neha/);
  p.w.close();
}
{ // the words came with the address: not put in twice
  const p = page(compose(`<div>Hi Neha,</div><div><br></div><div>I applied for the UI Developer role.</div>`));
  p.$("[name=subjectbox]").value = mail.subject;
  assert.deepEqual([p.look(), p.$("[role=textbox]").textContent.match(/Hi Neha/g).length], [{ at: "open", filled: true }, 1]);
}
{ // closed without sending, the inbox, the sign-in
  const p = page(compose());
  p.look();
  p.w.document.body.innerHTML = "<table><tr><td>Inbox</td></tr></table>";
  assert.deepEqual(p.look({ was: true }), { at: "loading" });
  assert.deepEqual(page("<form></form>", "https://accounts.google.com/v3/signin").look(), { at: "login" });
}
{ // who it is written to, and from which account
  const ctx = vm.createContext({ firstName: (p) => p.name.split(" ")[0], chrome: { tabs: {}, storage: {} } });
  vm.runInContext(`${src.slice(src.indexOf("const gmailOf"), src.indexOf("/* From the popup"))}; this.t = { greet, gmailUrl, gmailOf };`, ctx);
  const { greet, gmailUrl, gmailOf } = ctx.t;
  assert.equal(greet("Hi,\n\nI saw", "Neha Verma"), "Hi Neha,\n\nI saw");
  assert.equal(greet("Hi Hiring Team,\nI", "Neha Verma"), "Hi Neha,\nI");
  assert.equal(greet("Hi Ravi,\nI", "Neha Verma"), "Hi Ravi,\nI");
  assert.equal(greet("Hi,\nI", ""), "Hi,\nI");
  assert.equal(gmailOf("a@work.com", "me@gmail.com"), "me@gmail.com");
  assert.equal(gmailUrl({ from: "me@gmail.com", to: "n@acme.com" }), "https://mail.google.com/mail/?authuser=me%40gmail.com&view=cm&fs=1&to=n%40acme.com");
  assert.match(gmailUrl({ from: "", to: "n@acme.com", full: true, mail }), /\?view=cm&fs=1&to=n%40acme\.com&su=UI%20Dev.*&body=Hi%20Neha/);
}
console.log("Mail in Gmail: all right");
