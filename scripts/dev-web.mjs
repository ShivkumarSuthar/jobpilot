// Runs the website for development, and opens the app's pages once in the background as soon as it is up: otherwise each
// page is built at its first click, which took seconds and looked as if the app were slow (the address changed late).
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "frontend");
const next = spawn(process.execPath, [path.join(web, "node_modules", "next", "dist", "bin", "next"), "dev", "--turbopack", ...process.argv.slice(2)], { cwd: web, stdio: "inherit" });
next.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => next.kill(s));

const PAGES = ["/login", "/dashboard", "/jobs", "/tracker", "/score", "/portals", "/settings", "/account", "/onboarding", "/jobs/0"];
const open = (p) => fetch(`http://localhost:3000${p}`, { headers: p === "/login" ? {} : { cookie: "session=warm-up" }, signal: AbortSignal.timeout(60_000) });
(async () => {
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await open("/login").then(() => true, () => false)) break;
  }
  for (const p of PAGES) await open(p).catch(() => {}); // one at a time: a laptop is busy enough at the start
})();
