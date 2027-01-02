// Things a person does that the walker's plain clicks don't cover. Run after walk.cjs; same backend (server.py).
const { chromium } = require(process.env.APPDATA + "/npm/node_modules/@playwright/cli/node_modules/playwright");
const SITE = "http://localhost:3000", API = "http://localhost:8001";
let bad = 0;
const is = (what, ok, more = "") => { if (!ok) bad++; console.log(ok ? "ok  " : "BAD ", what, ok ? "" : more); };
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  const c = await b.newContext({ viewport: { width: 1440, height: 800 } });
  await c.request.post(API + "/api/auth/login", { data: { email: "user@walk.test", password: "walk-Through-2027" } });
  await c.addInitScript(() => { try { localStorage.setItem("applyalter_cookie_consent", "denied"); } catch {} });
  await c.route("**/api/**", async (r) => { const u = new URL(r.request().url()); if (u.port !== "3000") return r.continue(); await new Promise((d) => setTimeout(d, 300)); return r.continue({ url: API + u.pathname + u.search }).catch(() => {}); });
  const g = await c.newPage();
  g.setDefaultTimeout(8000);
  const side = g.locator("nav[aria-label='Settings sections']"), open = () => side.locator("[aria-current=page]").innerText(), top = () => g.locator("header nav [aria-current=page]").innerText();
  const until = async (f, want) => { let v; for (let i = 0; i < 60; i++) { v = await f().catch(() => null); if (v === want) return v; await g.waitForTimeout(100); } return v; };
  const go = async (p) => { await g.goto(SITE + p, { waitUntil: "load", timeout: 40000 }); await g.locator("h1").first().waitFor(); await g.getByText("Decline Optional").click({ timeout: 400 }).catch(() => {}); };
  const menu = async (name) => { await g.locator("header [aria-haspopup=menu]").filter({ hasText: "Aarav" }).click(); await g.locator("[role=menu]").getByText(name).click(); };

  await go("/dashboard");
  await menu("Account");
  is("menu > Account opens in the Settings frame", (await until(open, "Account")) === "Account", await open().catch(String));
  is("...and Settings is marked in the top bar", (await until(top, "Settings")) === "Settings");
  await g.waitForURL("**/account"); await g.locator("#profile").waitFor();
  await menu("Add Sparks");
  is("menu > Add Sparks on that page", (await until(open, "Sparks & billing")) === "Sparks & billing", await open().catch(String));
  await menu("Invite a friend");
  is("menu > Invite a friend on that page", (await until(open, "Invite & your data")) === "Invite & your data");
  await g.goBack();
  is("back goes to Sparks & billing", (await until(open, "Sparks & billing")) === "Sparks & billing", await open().catch(String));

  // the frame is the same element through all of it
  await side.evaluate((e) => (e.__kept = true));
  for (const n of ["Job search", "Account", "Apply profile", "Sparks & billing", "Profile"]) { await side.getByText(n, { exact: true }).click(); await until(open, n); await g.waitForTimeout(700); is(`side menu > ${n}: open, menu never redrawn`, (await open()) === n && (await side.evaluate((e) => e.__kept === true).catch(() => false)), await open().catch(String)); }

  await go("/settings/profile");
  const note = g.getByPlaceholder("e.g. open to relocation");
  await note.fill("typed but not saved");
  await side.getByText("Job search").click(); await g.waitForTimeout(400); await side.getByText("Profile", { exact: true }).click(); await g.waitForTimeout(400);
  is("typed text is still there after changing tabs", (await note.inputValue()) === "typed but not saved");
  await g.locator("header nav").getByText("Jobs", { exact: true }).click();
  const ask = g.getByText("Leave without saving?");
  await ask.waitFor().catch(() => {});
  is("leaving with unsaved changes asks", await ask.isVisible());
  await g.getByRole("button", { name: "Stay here" }).click(); await g.waitForTimeout(500);
  is("...Stay here stays, text kept", g.url().includes("/settings") && (await note.inputValue()) === "typed but not saved");
  await g.locator("header nav").getByText("Jobs", { exact: true }).click(); await g.getByRole("button", { name: "Leave", exact: true }).click();
  is("...Leave goes on", (await until(top, "Jobs")) === "Jobs");

  await go("/settings/apply"); await until(open, "Apply profile"); is("refresh on Apply profile: exactly one item looks open", (await side.evaluate((n) => { const bg = (e) => getComputedStyle(e).backgroundColor; const a = [...n.querySelectorAll("a")]; return a.filter((e) => bg(e) !== "rgba(0, 0, 0, 0)").map((e) => e.innerText.trim()).join(); })) === "Apply profile");
  await go("/settings#daily"); is("/settings#daily opens Job search", (await until(open, "Job search")) === "Job search", await open().catch(String));
  await go("/account?buy=1"); is("/account?buy opens Sparks & billing", (await until(open, "Sparks & billing")) === "Sparks & billing", await open().catch(String));
  await go("/account#password"); is("/account#password opens that card", await g.locator("#pw-current").isVisible().catch(() => false) || (await g.locator("#pw-current").waitFor().then(() => true, () => false)));
  console.log(bad ? `${bad} BAD` : "all ok");
  await b.close();
})().catch((e) => { console.log("STOPPED", String(e).slice(0, 400)); process.exit(1); });
