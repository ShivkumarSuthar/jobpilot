// Runs before `npm run dev`. If a port is already taken (usually an old dev server still
// running), print a clear fix instead of letting the server crash with "exit code 1".
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const PORTS = [
  { port: 8000, name: "backend (FastAPI)" },
  { port: 3000, name: "frontend (Next.js)" },
];

// Something already answering on localhost? (uvicorn binds only 127.0.0.1, which a plain
// listen() test can miss on Windows.)
function answers(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    sock.setTimeout(800);
    sock.once("connect", () => (sock.destroy(), resolve(true)));
    sock.once("timeout", () => (sock.destroy(), resolve(false)));
    sock.once("error", () => resolve(false));
  });
}

function canListen(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port);
  });
}

async function isFree(port) {
  return !(await answers(port)) && (await canListen(port));
}

const busy = [];
for (const p of PORTS) {
  if (!(await isFree(p.port))) busy.push(p);
}

if (busy.length) {
  console.error("\n  Cannot start: these ports are already in use:\n");
  for (const p of busy) console.error(`    - ${p.port}  ${p.name}`);
  console.error(`
  Most likely ApplyAlter is already running in another terminal.
  Either use that one (open http://localhost:3000), or stop it with Ctrl+C there.

  To find and stop whatever holds a port:
${
    process.platform === "win32"
      ? `    (PowerShell) Get-NetTCPConnection -LocalPort ${busy.map((p) => p.port).join(",")} -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`
      : `    lsof -ti tcp:${busy.map((p) => p.port).join(",")} | xargs kill`
  }
`);
  process.exit(1);
}

/** Auto-start the portable local PostgreSQL 17 instance on 5433 when dev uses it and it isn't running yet. */
async function ensureLocalPostgres() {
  if (process.platform !== "win32" || process.env.APPLYALTER_ENV === "production") return;
  const envFile = path.join(process.cwd(), "backend", ".env.development");
  if (existsSync(envFile)) {
    const m = readFileSync(envFile, "utf8").match(/^[ \t]*DATABASE_URL[ \t]*=[ \t]*([^\r\n]*)$/m);
    const val = m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
    if (val && !/@(localhost|127\.0\.0\.1):5433\b/.test(val)) return;
  }
  if ((await answers(5433, "127.0.0.1")) || (await answers(5433, "::1"))) return;

  const base = path.join(process.env.LOCALAPPDATA || "", "ApplyAlter");
  const pgCtl = path.join(base, "pgsql", "bin", "pg_ctl.exe");
  const pgData = path.join(base, "pgdata");
  if (!existsSync(pgCtl) || !existsSync(path.join(pgData, "PG_VERSION"))) return;

  console.log("  Starting local PostgreSQL 17 on localhost:5433 ...");
  spawnSync(pgCtl, ["-D", pgData, "-l", path.join(base, "pg.log"), "-o", "-h localhost -p 5433", "start"], {
    stdio: "inherit",
  });
}

await ensureLocalPostgres();
