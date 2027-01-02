/* Who has to finish setting up before the panel opens: the website's rule (backend api._setup). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = fs.readFileSync(new URL("../panel.js", import.meta.url), "utf8");
const from = src.indexOf("const GATE_STEPS"), to = src.indexOf("\n", src.indexOf("const gated ="));
const w = vm.createContext({ state: { me: null } });
vm.runInContext(`${src.slice(from, to)}; Object.assign(globalThis, { needsSetup, gated, profileDone });`, w);
const me = (setup, more = {}) => ({ role: "user", next_step: null, setup, ...more });
const all = { resume: true, target_role: true, apply_profile: true, details: true };

test("anything missing keeps the setup screen; a half-filled profile is not done", () => {
  assert.equal(w.needsSetup(me(all)), false);
  for (const k of ["resume", "target_role", "details"]) assert.equal(w.gated(me({ ...all, [k]: false })), true, k);
  assert.equal(w.profileDone({ ...all, details: false }), false);
});

test("admins and older servers are never stopped", () => {
  assert.equal(w.needsSetup(me({ ...all, details: false }, { role: "admin" })), false);
  assert.equal(w.needsSetup(me({ resume: false, target_role: false, apply_profile: false })), false);
  assert.equal(w.needsSetup(null), false);
});
