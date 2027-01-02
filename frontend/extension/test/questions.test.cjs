/* One question at a time, as real employers word them: what the fill puts in, or "" when it must stay empty.
   questions.json was collected in December 2026 from 480 public application forms (Greenhouse, Lever) for jobs in
   India; every expected answer was read by hand. "" matters most: a confident wrong answer ("Yes" to "authorized to
   work in the United States?") costs the user the job. When a real form gets a wrong answer, add its question.

     node extension/test/questions.test.cjs   (from frontend/; part of npm run test:autofill) */
const fs = require("fs");
const path = require("path");
let JSDOM;
try {
  ({ JSDOM } = require("jsdom"));
} catch {
  ({ JSDOM } = require(process.env.JSDOM_DIR || "jsdom"));
}
const forms = fs.readFileSync(path.join(__dirname, "autofill.test.cjs"), "utf8").replace(/\r\n/g, "\n");
const PROFILE = new Function(`${forms.slice(forms.indexOf("const PROFILE"), forms.indexOf("// The resume's jobs"))}; return PROFILE;`)();
const panel = fs.readFileSync(path.join(__dirname, "..", "panel.js"), "utf8").replace(/\r\n/g, "\n");
const start = panel.indexOf("async function applyForm(");
const src = panel.slice(start, panel.indexOf("\n}\n", start) + 3);
const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

const w = new JSDOM("<body></body>", { url: "https://job-boards.greenhouse.io/x", runScripts: "outside-only", pretendToBeVisual: true }).window;
for (const [k, v] of [["offsetWidth", 100], ["offsetHeight", 20]]) Object.defineProperty(w.HTMLElement.prototype, k, { get: () => v });
w.HTMLElement.prototype.scrollIntoView = () => {};
w.chrome = { runtime: { sendMessage() {} } };
if (!w.CSS) w.CSS = { escape: (s) => String(s).replace(/[^\w-]/g, (c) => "\\" + c) };
w.eval(`${src}; window.__applyForm = applyForm;`);

async function ask({ q, options, box }, extra = {}, profile = {}) {
  const field = options ? `<select id="f"><option value="">Select...</option>${options.map((o, i) => `<option value="${i + 1}">${esc(o)}</option>`).join("")}</select>` : box ? `<textarea id="f"></textarea>` : `<input type="text" id="f">`;
  w.document.body.innerHTML = `<form><div><label for="f">${esc(q)}</label>${field}</div></form>`;
  await w.__applyForm("fill", { profile: { ...PROFILE, ...profile }, appId: 1, jobId: 1, ...extra });
  const el = w.document.getElementById("f");
  return options ? (el.value ? clean(el.options[el.selectedIndex].textContent) : "") : clean(el.value);
}

(async () => {
  const YN = ["Yes", "No"];
  const here = "Are you authorized to work in the country where this job is located?";
  const cases = [
    ...JSON.parse(fs.readFileSync(path.join(__dirname, "questions.json"), "utf8")).map((c) => [c]),
    // the same question for a job abroad is the user's to answer
    [{ q: here, options: YN, want: "Yes" }, { jobLocation: "Bengaluru, Karnataka" }],
    [{ q: here, options: YN, want: "Yes" }, { jobLocation: "Remote" }],
    [{ q: here, options: YN, want: "" }, { jobLocation: "San Francisco, CA" }],
    [{ q: here, options: YN, want: "" }, { jobLocation: "London, United Kingdom" }],
    // someone who won't move
    [{ q: "Are you open to a hybrid role based in Bangalore?", options: YN, want: "" }, {}, { relocate: "no" }],
    [{ q: "Are you currently in Pune or willing to relocate to Pune?", options: YN, want: "Yes" }, {}, { relocate: "no" }],
    [{ q: "Are you based in Bangalore?", options: YN, want: "Yes" }, {}, { city: "Bengaluru" }],
    [{ q: here, options: ["Yes, but I need sponsorship", "Yes, as a citizen", "No"], want: "" }],
  ];
  const parts = { relevant_experience_years: 3, current_fixed_lpa: 10 };
  for (const [q, want, options] of [
    ["What is your current fixed CTC?", "10 LPA"],
    ["What is your current fixed annual CTC (in INR)?", "1000000"],
    ["Current CTC (Fixed + Variable)", "12 LPA"],
    ["Current CTC (Fixed)?", "10 LPA"],
    ["Relevant experience (in years)", "3"],
    ["How many years of relevant work experience do you have?", "3-4 years", ["1-2 years", "3-4 years", "5-6 years"]],
    ["Relevant Experience in EDC?", ""],
    ["Total years of experience", "4.5"],
  ]) cases.push([{ q, want, options }, {}, parts]);
  let ok = 0;
  for (const [c, extra, profile] of cases) {
    // an answer that depends on today's date is only checked for being a date
    const got = await ask(c, extra, profile);
    const good = /^\d\d\/\d\d\/\d{4}$/.test(c.want) ? /^\d\d\/\d\d\/\d{4}$/.test(got) : got === c.want;
    if (good) ok++;
    else console.log(`    ✗ ${c.q.slice(0, 140)}: wanted "${c.want}", got "${got}"`);
  }
  console.log(`Real questions: ${ok}/${cases.length} right`);
  process.exit(ok === cases.length ? 0 : 1);
})();
