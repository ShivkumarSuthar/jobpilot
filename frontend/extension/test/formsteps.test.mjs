/* Filling the next pages by itself must never carry one job's answers into another job's form. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../panel.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const at = src.indexOf("function otherJobLink(");
const otherJobLink = new Function(`${src.slice(at, src.indexOf("\n}\n", at) + 3)}; return otherJobLink;`)();

function follow(scan, s = {}) {
  const i = src.indexOf("async function fillNextPage(");
  const calls = [];
  const deps = { state: { page: {}, job: { id: 1 } }, waitTabLoaded: async () => {}, scanForm: async () => scan, fillPass: async () => calls.push("fill"), renderJob() {}, toast() {}, showErrorModal() {}, userMessage: String };
  const run = new Function(...Object.keys(deps), `${src.slice(i, src.indexOf("\n}\n", i) + 3)}; return fillNextPage;`)(...Object.values(deps));
  return run({ id: 1, url: "https://x.test/2" }, { jobId: 1, follow: true, filled: [], fromMemory: 0, ...s }, () => true).then((r) => ({ r, calls }));
}

test("another job's link is another job", () => {
  assert.equal(otherJobLink("https://job-boards.greenhouse.io/a/jobs/4012345", "https://job-boards.greenhouse.io/a/jobs/4099999"), true);
  assert.equal(otherJobLink("https://x.wd3.myworkdayjobs.com/apply/R-123456?step=1", "https://x.wd3.myworkdayjobs.com/apply/R-123456?step=2"), false);
  assert.equal(otherJobLink("https://x.test/apply/1", "https://x.test/apply/2"), false);
});
test("the next page is filled", async () => assert.deepEqual((await follow({ found: true })).calls, ["fill"]));
test("a sign-in page, a page without a form and a stopped session are left alone", async () => {
  assert.deepEqual((await follow({ found: true, login: true })).calls, []);
  assert.deepEqual((await follow({ found: false })).calls, []);
  assert.deepEqual((await follow({ found: true }, { follow: false })).calls, []);
});
test("a page that wants a resume again asks first", async () => {
  const x = await follow({ found: true, resumeUpload: true }, { attached: true });
  assert.equal(x.r, "ask");
  assert.deepEqual(x.calls, []);
});
