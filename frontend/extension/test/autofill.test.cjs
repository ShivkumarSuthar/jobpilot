/* Autofill accuracy on sample application forms.
   Each form in forms/*.html marks the fields with data-expect: what a correct fill puts there ("" = leave empty).
   Runs the extension's own applyForm() (from panel.js) in jsdom with a sample Apply profile and reports, per
   form and in total, how many fields came out right. Exit code 1 when any field is wrong.

     npm run test:autofill            (from frontend/)

   The forms are modelled on real Greenhouse, Lever, LinkedIn Easy Apply, Workday and Indian career-page markup,
   not saved copies: when a real form fills wrong, save the part that went wrong here as a new form. */
const fs = require("fs");
const path = require("path");
let JSDOM;
try {
  ({ JSDOM } = require("jsdom"));
} catch {
  ({ JSDOM } = require(process.env.JSDOM_DIR || "jsdom"));
}

const PROFILE = {
  first_name: "Asha", last_name: "Verma", email: "asha@example.com", phone: "+91 98765 43210",
  city: "Pune", state: "Maharashtra", postal_code: "411038", address_line: "Flat 12, MG Road", country: "India",
  linkedin: "https://linkedin.com/in/asha", github: "https://github.com/asha", portfolio: "https://asha.dev",
  current_company: "Acme", current_title: "Frontend Developer", experience_years: 4.5, notice_period_days: 30,
  current_ctc_lpa: 12, expected_ctc_lpa: 16, relocate: "yes", degree: "B.Tech", college: "Pune University",
  graduation_year: 2020, graduation_month: 6, work_authorized: "yes", needs_sponsorship: "no", office_ok: "yes", shifts_ok: "no",
  has_laptop: "yes", bond_ok: "no",
  skill_years: [{ skill: "React", years: 4 }, { skill: "TypeScript", years: 3 }, { skill: "Node.js", years: 2 }],
};

// The resume's jobs and education, as /api/jobs/{id}/apply/fill sends them (apply.work_history)
const HISTORY = {
  experience: [
    { title: "Frontend Developer", company: "Acme", location: "Pune", start_year: 2021, start_month: 1, end_year: null, end_month: null, current: true, description: "Built React apps\nLed the move to Next.js" },
    { title: "Web Developer", company: "Globex", location: "Mumbai", start_year: 2019, start_month: 6, end_year: 2020, end_month: 12, current: false, description: "Built jQuery pages" },
  ],
  education: [{ school: "Pune University", degree: "B.Tech in Computer Science", level: "Bachelor", field: "Computer Science", start_year: 2016, end_year: 2020 }],
};

const panel = fs.readFileSync(path.join(__dirname, "..", "panel.js"), "utf8").replace(/\r\n/g, "\n");
const start = panel.indexOf("async function applyForm(");
const end = panel.indexOf("\n}\n", start) + 3;
const applyFormSrc = panel.slice(start, end);

const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
const EMPTY = /^(select( one| an option)?|choose( one)?|please select|--+|)$/i;

function actual(el) {
  if (el.hasAttribute("data-dropzone")) return el.getAttribute("data-applyalter") ? "dropped" : "";
  if (el.type === "file") return el.files?.[0]?.name || "";
  if (el.type === "checkbox" && el.hasAttribute("data-expect-checked")) return String(el.checked);
  if (el.tagName === "SELECT") return el.selectedIndex > 0 || (el.selectedIndex === 0 && el.options[0].value) ? clean(el.options[el.selectedIndex].textContent) : "";
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return clean(el.value);
  const pressed = [...el.querySelectorAll("button[aria-pressed]")];
  if (pressed.length) return pressed.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => clean(b.textContent)).join(", ");
  const radios = [...el.querySelectorAll("input[type=radio], input[type=checkbox]")];
  if (radios.length) return radios.filter((r) => r.checked).map((r) => clean(r.closest("label")?.textContent || r.labels?.[0]?.textContent || r.value)).join(", ");
  const t = clean(el.textContent);
  return EMPTY.test(t) ? "" : t;
}

async function run(file, more) {
  const html = more ? file : fs.readFileSync(file, "utf8");
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true });
  const w = dom.window;
  // jsdom has no layout: everything not hidden counts as visible
  Object.defineProperty(w.HTMLElement.prototype, "offsetWidth", { get() { return this.closest("[hidden]") ? 0 : 100; } });
  Object.defineProperty(w.HTMLElement.prototype, "offsetHeight", { get() { return this.closest("[hidden]") ? 0 : 20; } });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.chrome = { runtime: { sendMessage() {} } };
  if (!w.CSS) w.CSS = { escape: (s) => String(s).replace(/[^\w-]/g, (c) => "\\" + c) }; // jsdom has no CSS.escape
  // jsdom can't put a file in a file box or drop one: small stand-ins, enough to see where the resume goes
  w.DataTransfer = class { constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; } };
  w.DragEvent = class extends w.Event { constructor(type, o = {}) { super(type, o); this.dataTransfer = o.dataTransfer; } };
  Object.defineProperty(w.HTMLInputElement.prototype, "files", { configurable: true, get() { return this._files || []; }, set(v) { this._files = v; } });
  w.eval(`${applyFormSrc}; window.__applyForm = applyForm;`);
  const res = await w.__applyForm("fill", { profile: PROFILE, appId: 1, jobId: 1, file: { name: "Asha_Verma_Resume.pdf", b64: "JVBERi0xLjQ=" }, history: HISTORY });
  if (more) return more(w, (changes) => w.__applyForm("fill", { profile: { ...PROFILE, ...changes }, appId: 1, jobId: 1 })).finally(() => w.close());
  // data-expect-count="selector=n": how many of something there should be (blocks added, for example)
  const counts = [...w.document.querySelectorAll("[data-expect-count]")].map((el) => {
    const raw = el.getAttribute("data-expect-count");
    const sel = raw.slice(0, raw.lastIndexOf("="));
    const n = raw.slice(raw.lastIndexOf("=") + 1);
    const got = String(w.document.querySelectorAll(sel).length);
    return { name: `count of ${sel}`, want: n, got, ok: got === n };
  });
  const rows = [w.document, ...[...w.document.querySelectorAll("*")].map((x) => x.shadowRoot).filter(Boolean)].flatMap((d) => [...d.querySelectorAll("[data-expect], [data-expect-checked]")]).map((el) => {
    // "{join:dd/mm/yyyy}": the joining date (today + notice period) in that format
    const want = (el.getAttribute("data-expect") ?? el.getAttribute("data-expect-checked")).replace(/\{join:([^}]+)\}/, (_, f) => {
      const d = new Date();
      d.setDate(d.getDate() + PROFILE.notice_period_days);
      const [y, m, dd] = d.toISOString().slice(0, 10).split("-");
      return f.replace("yyyy", y).replace("mm", m).replace("dd", dd);
    });
    const got = actual(el);
    return { name: el.getAttribute("data-name") || el.getAttribute("name") || el.id || el.tagName, want, got, ok: got === want };
  });
  w.close();
  return { file: path.basename(file), rows: [...counts, ...rows], found: res.found };
}

(async () => {
  const dir = path.join(__dirname, "forms");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".html")).sort();
  let ok = 0, all = 0;
  for (const f of files) {
    const r = await run(path.join(dir, f));
    const good = r.rows.filter((x) => x.ok).length;
    ok += good;
    all += r.rows.length;
    console.log(`${r.found ? "" : "[form not found] "}${r.file.padEnd(28)} ${good}/${r.rows.length}  ${Math.round((100 * good) / (r.rows.length || 1))}%`);
    for (const x of r.rows.filter((y) => !y.ok)) console.log(`    ✗ ${x.name}: wanted "${x.want}", got "${x.got}"`);
  }
  // "Fill again" after the details were corrected: our own old answer changes, what the user typed stays.
  const again = await run('<form><label>First name<input name="fn"></label><label>Email<input type="email" name="em"></label><label>Phone<input type="tel" name="ph"></label><button>Submit application</button></form>', async (w, fill) => {
    const box = (n) => w.document.querySelector(`[name=${n}]`);
    const first = box("em").value;
    box("ph").value = "11111 22222";
    await fill({ email: "right@example.com", phone: "99999 88888" });
    return [first === PROFILE.email, box("em").value === "right@example.com", box("ph").value === "11111 22222"];
  });
  all += again.length;
  ok += again.filter(Boolean).length;
  console.log(`Fill again after a correction: ${again.every(Boolean) ? "right" : `wrong ${again}`}`);
  console.log(`\nAll forms: ${ok}/${all} fields right (${Math.round((100 * ok) / (all || 1))}%)`);
  process.exitCode = ok === all ? 0 : 1;
})();
