import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";

/* Download the Chrome extension as a zip, already pointing at this site.
   The extension's source lives in frontend/extension with "http://localhost:3000" as its default address;
   here that default is swapped for the address the visitor downloaded it from, so the same build works on
   localhost and on whatever domain the site is deployed to. Once the extension is on the Chrome Web Store,
   the landing page links there instead (NEXT_PUBLIC_CHROME_STORE_URL). */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SRC = path.join(process.cwd(), "extension");
const FOLDER = "applyalter-extension";
const DEFAULT_BASE = "http://localhost:3000";
const SKIP = new Set(["README.md"]);
const SKIP_DIRS = new Set(["test"]);
// Only a plain host[:port] is ever written into the extension's code.
const HOST_RE = /^[a-z0-9.-]+(:\d{1,5})?$/i;

function siteOrigin(req: NextRequest): string {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  const proto = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")).split(",")[0].trim();
  if (!HOST_RE.test(host)) return DEFAULT_BASE;
  return `${proto === "https" ? "https" : "http"}://${host}`;
}

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...(await listFiles(path.join(dir, e.name), rel)));
    } else if (!SKIP.has(rel) && !e.name.startsWith(".")) out.push(rel);
  }
  return out.sort();
}

/* ------------------------------------------------------------------ minimal zip writer (stored, no compression) */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: { name: string; data: Buffer }[]): Buffer {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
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
    central.writeUInt16LE(20, 4); // version made by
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

export async function GET(req: NextRequest) {
  const origin = siteOrigin(req);
  const names = await listFiles(SRC);
  const files = await Promise.all(
    names.map(async (rel) => {
      let data = await readFile(path.join(SRC, rel));
      if (rel.endsWith(".js") && data.includes(DEFAULT_BASE)) {
        data = Buffer.from(data.toString("utf8").replace(`"${DEFAULT_BASE}"`, JSON.stringify(origin)), "utf8");
      }
      // Files sit at the zip's root: Windows "Extract All" (and macOS) already unzip into a folder named after
      // the zip, so an inner folder would leave manifest.json one level too deep for "Load unpacked".
      return { name: rel, data };
    }),
  );
  const body = zip(files);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${FOLDER}.zip"`,
      "Content-Length": String(body.length),
      "Cache-Control": "no-store",
    },
  });
}
