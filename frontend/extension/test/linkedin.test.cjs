/* The company and city of a LinkedIn job, read from the page itself (its public record didn't answer).
   Older pages name things with classes; newer ones don't, and there the "About the company" box below the text
   also has a company link, with the follower count right behind the name (2026-12-28: "Acme91 followers").
     node extension/test/linkedin.test.cjs */
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_DIR || "jsdom");

const panel = fs.readFileSync(path.join(__dirname, "..", "panel.js"), "utf8").replace(/\r\n/g, "\n");
const from = panel.indexOf("async function extractFromPage(");
const code = panel.slice(from, panel.indexOf("\n}\n", from) + 3);
const text = "We build learning tools for working people and need someone to own the web app from start to end. ".repeat(3);

async function read(body, title) {
  const dom = new JSDOM(`<!doctype html><title>${title}</title><body>${body}</body>`, { url: "https://www.linkedin.com/jobs/view/4431916893/", runScripts: "outside-only" });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  w.fetch = async () => { throw new Error("no public record"); };
  return w.eval(`(${code.replace(/;\s*$/, "")})`)();
}
const about = `<div><div><h2>About the job</h2><p>${text}</p></div></div>`;
const company = `<section><h2>About the company</h2><a href="https://www.linkedin.com/company/acme/"><p>Learn With Machine</p><p>91 followers</p></a></section>`;
const header = `<div><a href="https://www.linkedin.com/company/acme/">Learn With Machine</a><p>Full Stack Developer</p><p>Pune, Maharashtra, India · 2 days ago · 40 applicants</p></div>`;

(async () => {
  let r = await read(`<main><div>${header}<div><div>${about}</div>${company}</div></div></main>`, "Full Stack Developer | Learn With Machine | LinkedIn");
  assert.deepEqual([r.title, r.company, r.location], ["Full Stack Developer", "Learn With Machine", "Pune, Maharashtra, India"]);
  // no company link in the header: the box below gives the name, without the count
  r = await read(`<main><div><h1>Full Stack Developer</h1><div>${about}</div>${company}</div></main>`, "LinkedIn");
  assert.equal(r.company, "Learn With Machine");
  // a number that belongs to the name stays
  r = await read(`<main><div>${about}</div>${company.replace("Learn With Machine", "Studio 54").replace(">91 ", ">1,20,300 ")}</main>`, "Developer | Studio 54 | LinkedIn");
  assert.equal(r.company, "Studio 54");
  // the Apply button, and a job that is over
  const jobpage = fs.readFileSync(path.join(__dirname, "..", "jobpage.js"), "utf8").replace(/\r\n/g, "\n");
  const at = jobpage.indexOf("function linkedInApply(");
  const fn = jobpage.slice(at, jobpage.indexOf("\n}\n", at) + 3);
  const look = (body) => { const w = new JSDOM(`<!doctype html><body>${body}</body>`, { runScripts: "outside-only" }).window; w.Element.prototype.getClientRects = () => [1]; return JSON.parse(JSON.stringify(w.eval(`(${fn})`)())); };
  assert.deepEqual(look(`<main><button>Easy Apply</button><p>No longer accepting applications</p></main>`), { word: "Easy Apply", closed: false });
  assert.deepEqual(look(`<main><h1>Dev</h1><span>No longer accepting applications</span></main>`), { word: "", closed: true });
  assert.deepEqual(look(`<main><h1>Dev</h1><p>We work with React.</p></main><aside><p>No longer accepting applications</p></aside>`), { word: "", closed: false });
  { // "Show me Apply": a green line around the job's own button until it is pressed, and never a press of ours
    const w = new JSDOM(`<!doctype html><body><nav role="toolbar"><button>Easy Apply</button></nav><main><button id="a">Easy Apply</button></main></body>`, { runScripts: "outside-only" }).window;
    w.Element.prototype.getClientRects = () => [1];
    w.Element.prototype.scrollIntoView = () => {};
    let pressed = 0;
    const a = w.document.querySelector("#a");
    a.addEventListener("click", () => pressed++);
    assert.equal(w.eval(`(${fn})`)(true).word, "Easy Apply");
    assert.deepEqual([w.document.querySelectorAll("[style*=outline]").length, pressed], [1, 0]);
    assert.match(a.style.outline, /3px solid/);
    a.click();
    assert.equal(a.style.outline, "");
  }
  console.log("LinkedIn page: all right");
})().catch((e) => { console.error(e.message); process.exit(1); });
