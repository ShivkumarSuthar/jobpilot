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
const MIN = [3, 10];

const run = (cmd, args) => spawnSync(cmd, args, { cwd: backend, stdio: "inherit" }).status === 0;
const quiet = (cmd, args) => spawnSync(cmd, args, { cwd: backend, stdio: "ignore" }).status === 0;
const fail = (msg) => {
  console.error(`\n  ${msg}\n`);
  process.exit(1);
};

/** [major, minor] of a Python command, or null if it doesn't run (missing, or the Windows Store stub). */
function version(cmd, pre = []) {
  const r = spawnSync(cmd, [...pre, "-c", "import sys; print(sys.version_info[0], sys.version_info[1])"], {
    cwd: backend,
    encoding: "utf8",
  });
  if (r.status !== 0 || !r.stdout) return null;
  const [maj, min] = r.stdout.trim().split(/\s+/).map(Number);
  return Number.isFinite(maj) && Number.isFinite(min) ? [maj, min] : null;
}
const newEnough = (v) => !!v && (v[0] > MIN[0] || (v[0] === MIN[0] && v[1] >= MIN[1]));

// The system Python: the first candidate that is 3.10 or newer. On Windows, `python` may be the Store stub,
// so the `py` launcher is tried too.
const candidates = win
  ? [["py", ["-3"]], ["python", []], ["python3", []]]
  : [["python3", []], ["python", []], ["python3.13", []], ["python3.12", []], ["python3.11", []], ["python3.10", []]];
let sys = null;
let found = null;
for (const [cmd, pre] of candidates) {
  const v = version(cmd, pre);
  if (newEnough(v)) {
    sys = { cmd, pre };
    break;
  }
  if (v && !found) found = `${cmd} is Python ${v.join(".")}`;
}
if (!sys) fail(found ? `${found}; ApplyAlter needs Python ${MIN.join(".")}+. Install a newer one first.` : `Python not found. Install Python ${MIN.join(".")}+ first.`);
const py = (args) => [sys.cmd, [...sys.pre, ...args]];

// A .venv left from an older or removed Python (its python no longer runs, or is too old) is rebuilt.
if (existsSync(venv) && !newEnough(version(venvPy))) {
  console.log("backend/.venv is broken or uses an old Python. Rebuilding it ...");
  rmSync(venv, { recursive: true, force: true });
}

if (!existsSync(venvPy)) {
  console.log("Creating Python environment in backend/.venv ...");
  if (!quiet(...py(["-m", "venv", ".venv"]))) {
    rmSync(venv, { recursive: true, force: true });
    if (!run(...py(["-m", "venv", "--without-pip", ".venv"]))) fail("Could not create backend/.venv");
  }
}

const requirements = ["install", "-q", "-r", "requirements.txt"];
let ok;
if (quiet(venvPy, ["-m", "pip", "--version"])) {
  ok = run(venvPy, ["-m", "pip", ...requirements]);
} else if (quiet(...py(["-m", "pip", "--version"]))) {
  ok = run(...py(["-m", "pip", "--python", venvPy, ...requirements])); // venv made without pip (needs pip 22.3+)
} else {
  fail(
    "pip is missing. Install it, then run `npm run setup:api` again:\n" +
      "    Ubuntu/Debian: sudo apt install python3-venv python3-pip\n" +
      "    Other systems: python3 -m ensurepip --upgrade",
  );
}
if (!ok) fail("Installing Python packages failed (see the error above).");
console.log("Python packages installed.");
