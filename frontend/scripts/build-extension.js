#!/usr/bin/env node
// Replaced by scripts/build-extension.mjs at the repo root (`npm run build:extension` runs that one); unused, kept for reference.
/* eslint-disable @typescript-eslint/no-require-imports */

/**
 * Builds and packages the Chrome Extension for Chrome Web Store submission.
 * Creates:
 *  - dist/extension/ (unpacked extension folder)
 *  - dist/applyalter-extension.zip (ready to upload to Chrome Web Store)
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const EXT_SRC = path.join(ROOT, "extension");
const DIST_DIR = path.join(ROOT, "dist");
const DIST_EXT = path.join(DIST_DIR, "extension");
const DIST_ZIP = path.join(DIST_DIR, "applyalter-extension.zip");

// Production default target URL for Chrome Web Store package
const PROD_BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://applyalter.in";

const SKIP_FILES = new Set(["README.md", ".DS_Store", "Thumbs.db"]);
const SKIP_DIRS = new Set(["test"]); // autofill tests and their sample forms stay out of the store package

// Minimal ZIP writer using standard Node Buffer and CRC32 (zero external dependencies)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function createZip(files) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const f of files) {
    const name = Buffer.from(f.name.replace(/\\/g, "/"), "utf8");
    const crc = crc32(f.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, f.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.data.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += 30 + name.length + f.data.length;
  }

  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, ...centrals, end]);
}

function collectFiles(dir, prefix = "") {
  const result = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) result.push(...collectFiles(full, rel));
    } else if (!SKIP_FILES.has(entry.name) && !entry.name.startsWith(".")) {
      let data = fs.readFileSync(full);

      // In production extension package, replace localhost default with production site base URL
      if (entry.name === "panel.js") {
        let content = data.toString("utf8");
        content = content.replace(
          'const DEFAULT_BASE_URL = "http://localhost:3000";',
          `const DEFAULT_BASE_URL = "${PROD_BASE_URL}";`
        );
        data = Buffer.from(content, "utf8");
      }

      // In production manifest, ensure host_permissions are clean without localhost/127.0.0.1
      if (entry.name === "manifest.json") {
        const manifestObj = JSON.parse(data.toString("utf8"));
        if (Array.isArray(manifestObj.host_permissions)) {
          manifestObj.host_permissions = manifestObj.host_permissions.filter(
            (p) => !p.includes("localhost") && !p.includes("127.0.0.1")
          );
        }
        data = Buffer.from(JSON.stringify(manifestObj, null, 2), "utf8");
      }

      result.push({ name: rel, data, full });
    }
  }

  return result;
}

function build() {
  console.log("Packaging Chrome Extension for Chrome Web Store...");

  if (!fs.existsSync(EXT_SRC)) {
    console.error(`Error: Extension source folder not found at ${EXT_SRC}`);
    process.exit(1);
  }

  // Ensure dist directories
  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.rmSync(DIST_EXT, { recursive: true, force: true });
  fs.mkdirSync(DIST_EXT, { recursive: true });

  const files = collectFiles(EXT_SRC);

  // 1. Copy files to dist/extension/
  for (const file of files) {
    const dest = path.join(DIST_EXT, file.name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, file.data);
  }
  console.log(`✓ Unpacked extension copied to: ${DIST_EXT}`);

  // 2. Write Chrome Web Store ZIP archive
  const zipBuffer = createZip(files);
  fs.writeFileSync(DIST_ZIP, zipBuffer);
  console.log(`✓ Web Store ZIP package created: ${DIST_ZIP} (${(zipBuffer.length / 1024).toFixed(1)} KB)`);
  console.log(`  Base API target set to: ${PROD_BASE_URL}`);
  console.log(`  Included files: ${files.map((f) => f.name).join(", ")}`);
}

build();
