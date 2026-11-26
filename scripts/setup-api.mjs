// Creates backend/.venv and installs the Python packages, on Windows, macOS and Linux.
// Works even where the OS Python lacks `ensurepip` (e.g. Ubuntu without python3-venv).
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backend = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "backend");
const win = process.platform === "win32";
const venv = path.join(backend, ".venv");
const venvPy = win ? path.join(venv, "Scripts", "python.exe") : path.join(venv, "bin", "python");
const sysPy = win ? "python" : "python3";

const run = (cmd, args) => spawnSync(cmd, args, { cwd: backend, stdio: "inherit" }).status === 0;
const quiet = (cmd, args) => spawnSync(cmd, args, { cwd: backend, stdio: "ignore" }).status === 0;
const fail = (msg) => {
  console.error(`\n  ${msg}\n`);
  process.exit(1);
};

if (!quiet(sysPy, ["--version"])) fail(`${sysPy} not found. Install Python 3.10+ first.`);

if (!existsSync(venvPy)) {
  console.log("Creating Python environment in backend/.venv ...");
  if (!quiet(sysPy, ["-m", "venv", ".venv"])) {
    rmSync(venv, { recursive: true, force: true });
    if (!run(sysPy, ["-m", "venv", "--without-pip", ".venv"])) fail("Could not create backend/.venv");
  }
}

const requirements = ["install", "-q", "-r", "requirements.txt"];
const ok = quiet(venvPy, ["-m", "pip", "--version"])
  ? run(venvPy, ["-m", "pip", ...requirements])
  : run(sysPy, ["-m", "pip", "--python", venvPy, ...requirements]); // venv made without pip
if (!ok) fail("Installing Python packages failed (see the error above).");
console.log("Python packages installed.");
