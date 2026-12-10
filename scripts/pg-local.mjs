// Runs the portable local PostgreSQL 17 (localhost:5433) in the foreground, in its own terminal.
//   npm run db:local        start it here; Ctrl+C in this terminal stops it
//   npm run db:local:stop   stop it, wherever it was started
// Keeping the DB in its own terminal means Ctrl+C on the api/web terminals never takes the database down.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const base = path.join(process.env.LOCALAPPDATA || "", "ApplyAlter");
const bin = path.join(base, "pgsql", "bin");
const pgData = path.join(base, "pgdata");

if (!existsSync(path.join(bin, "postgres.exe")) || !existsSync(path.join(pgData, "PG_VERSION"))) {
  console.error(`\n  Local PostgreSQL not found in ${base}\n`);
  process.exit(1);
}

if (process.argv.includes("--stop")) {
  const r = spawnSync(path.join(bin, "pg_ctl.exe"), ["-D", pgData, "stop", "-m", "fast"], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

const running = await new Promise((resolve) => {
  const sock = net.connect({ port: 5433, host: "127.0.0.1" });
  sock.setTimeout(800);
  sock.once("connect", () => (sock.destroy(), resolve(true)));
  sock.once("timeout", () => (sock.destroy(), resolve(false)));
  sock.once("error", () => resolve(false));
});
if (running) {
  console.error("\n  PostgreSQL is already running on localhost:5433 (started elsewhere).");
  console.error("  To run it in this terminal instead: npm run db:local:stop, then npm run db:local\n");
  process.exit(1);
}

console.log("  PostgreSQL 17 on localhost:5433. Press Ctrl+C here to stop it.\n");
const pg = spawn(path.join(bin, "postgres.exe"), ["-D", pgData, "-h", "localhost", "-p", "5433"], { stdio: "inherit" });
// Ctrl+C reaches postgres directly (same console) and it does a fast shutdown; just wait for it.
process.on("SIGINT", () => {});
pg.on("exit", (code) => process.exit(code ?? 0));
