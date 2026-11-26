// Runs the backend's virtualenv Python on any OS, from the backend/ folder.
//   node scripts/py.mjs -m uvicorn agent.api:app --port 8000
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

const child = spawn(python, process.argv.slice(2), { cwd: backend, stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
