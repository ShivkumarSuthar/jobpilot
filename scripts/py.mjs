// Runs the backend's virtualenv Python on any OS, from the backend/ folder.
//   node scripts/py.mjs -m uvicorn agent.api:app --port 8000                    development (the dev Postgres, npm run db)
//   node scripts/py.mjs --env=production -m uvicorn agent.api:app --port 8000   production (backend/.env.production)
// --prod is short for --env=production. The backend loads backend/.env.<env> (see backend/agent/__init__.py).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backend = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "backend");
const python =
  process.platform === "win32"
    ? path.join(backend, ".venv", "Scripts", "python.exe")
    : path.join(backend, ".venv", "bin", "python");

if (!existsSync(python)) {
  console.error("\n  Python environment not found. Run this first:\n\n    npm run setup\n");
  process.exit(1);
}

let appEnv = process.env.APPLYALTER_ENV || "development";
const args = [];
for (const a of process.argv.slice(2)) {
  if (a === "--prod") appEnv = "production";
  else if (a.startsWith("--env=")) appEnv = a.slice("--env=".length);
  else args.push(a);
}
if (!/^[a-z]+$/.test(appEnv)) {
  console.error(`\n  Unknown environment "${appEnv}". Use development or production.\n`);
  process.exit(1);
}
const envFile = path.join(backend, `.env.${appEnv}`);
if (appEnv !== "development" && !existsSync(envFile)) {
  console.error(`\n  ${path.relative(process.cwd(), envFile)} not found. Create it first (see backend/.env.example).\n`);
  process.exit(1);
}
if (appEnv === "production") {
  console.log("\n  *** PRODUCTION: this uses the LIVE database. Anything you change here, real users see. ***\n");
}

const child = spawn(python, args, { cwd: backend, stdio: "inherit", env: { ...process.env, APPLYALTER_ENV: appEnv } });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
