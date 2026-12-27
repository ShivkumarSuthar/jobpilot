#!/usr/bin/env node
/* Build the Chrome Web Store zip of the extension.

   frontend/extension keeps "http://localhost:3000" as its default address: local development loads that folder
   directly, and the site's /extension/download route swaps the address per download. A Web Store upload can't be
   rewritten per visitor, so this script writes the production address into panel.js and zips the result.

   Usage:  npm run build:extension                       -> dist/applyalter-extension-<version>.zip
           npm run build:extension -- --local            -> dist/applyalter-extension-<version>-local.zip (http://localhost:3000)
           npm run build:extension -- https://example.com (or EXTENSION_SITE_URL=...) for another address */

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "frontend", "extension");
const OUT_DIR = path.join(ROOT, "dist");
const DEV_BASE = "http://localhost:3000";
const SKIP = new Set(["README.md"]);
const SKIP_DIRS = new Set(["test"]);

const isLocal = process.argv.includes("--local") || process.env.npm_config_local === "true";
const argSite = process.argv.slice(2).find((a) => !a.startsWith("-"));
const site = isLocal
  ? DEV_BASE
  : (argSite || process.env.EXTENSION_SITE_URL || "https://applyalter.in").trim().replace(/\/+$/, "");
const localUrl = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(site);
if (!localUrl && !/^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(site)) {
  console.error(`Site address must look like https://example.com (got "${site}").`);
  process.exit(1);
}

async function listFiles(dir, prefix = "") {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...(await listFiles(path.join(dir, e.name), rel)));
    } else if (!SKIP.has(rel) && !e.name.startsWith(".")) out.push(rel);
  }
  return out.sort();
}

/* ------------------------------------------------------------------ minimal zip writer (deflate) */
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

function zip(files) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const packed = deflateRawSync(f.data, { level: 9 });
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + packed.length;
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

const manifest = JSON.parse(await readFile(path.join(SRC, "manifest.json"), "utf8"));
let replaced = false;
const files = await Promise.all(
  (await listFiles(SRC)).map(async (rel) => {
    let data = await readFile(path.join(SRC, rel));
    if (rel === "manifest.json" && !localUrl) {
      // localhost / 127.0.0.1 are for local development only; Web Store reviewers ask why a store build needs them.
      const m = JSON.parse(data.toString("utf8"));
      m.host_permissions = (m.host_permissions || []).filter((p) => !/^http:\/\/(localhost|127\.0\.0\.1)\//.test(p));
      const own = `${site.replace(/:\d+$/, "")}/*`; // bridge.js runs on the website this build talks to
      for (const c of m.content_scripts || []) {
        c.matches = c.matches.filter((p) => !/^http:\/\/(localhost|127\.0\.0\.1)\//.test(p));
        if (!/^https:\/\/([a-z0-9-]+\.)?applyalter\.in\//.test(own)) c.matches.push(own);
      }
      data = Buffer.from(JSON.stringify(m, null, 2) + "\n", "utf8");
    }
    if (rel === "panel.js") {
      const text = data.toString("utf8");
      const target = `const DEFAULT_BASE_URL = "${DEV_BASE}";`;
      const next = text.replace(target, `const DEFAULT_BASE_URL = ${JSON.stringify(site)};`);
      replaced = text.includes(target);
      data = Buffer.from(next, "utf8");
    }
    if (rel === "background.js") {
      data = Buffer.from(data.toString("utf8").replace(`const DEFAULT_SITE = "${DEV_BASE}";`, `const DEFAULT_SITE = ${JSON.stringify(site)};`), "utf8");
    }
    return { name: rel, data }; // manifest.json at the zip root, as the Web Store expects
  }),
);
// Local build only: a build stamp the background script watches, so the unpacked extension reloads itself.
if (isLocal) files.push({ name: "dev-stamp.txt", data: Buffer.from(String(Date.now()), "utf8") });
if (!replaced) {
  console.error(`Could not find DEFAULT_BASE_URL = "${DEV_BASE}" in panel.js; nothing written.`);
  process.exit(1);
}

await mkdir(OUT_DIR, { recursive: true });
const suffix = isLocal ? "-local" : "";
const out = path.join(OUT_DIR, `applyalter-extension-${manifest.version}${suffix}.zip`);
await writeFile(out, zip(files));
console.log(`Built ${path.relative(ROOT, out)} (${files.length} files, site ${site}).`);
