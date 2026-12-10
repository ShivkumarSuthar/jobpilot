/* Rebuild every PNG/ICO logo file from ONE source, the fixed 3-theme Concept 3 mark (src/lib/palette.ts BRAND):
   transparent background with Riso (#b9482f), Forest (#1f7a4d), and Slate (#4f46e5) chevrons.
   The logo never follows the theme variant, so these files are the same whatever the admin picks.
   Run after changing the mark:  node scripts/make-icons.mjs  (from frontend/) */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const svg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <polygon points="32,6 4,58 19,58 32,31" fill="#b9482f"/>
  <polygon points="32,6 45,58 60,58 32,31" fill="#1f7a4d"/>
  <polygon points="32,24 19,58 28.5,58 32,46 35.5,58 45,58" fill="#4f46e5"/>
</svg>`;

const png = (size) => sharp(Buffer.from(svg())).resize(size, size).png().toBuffer();

const targets = [
  ["public/icon-96.png", 96],
  ["public/icon-192.png", 192],
  ["public/icon-512.png", 512],
  ["extension/icons/icon-16.png", 16],
  ["extension/icons/icon-48.png", 48],
  ["extension/icons/icon-128.png", 128],
];
for (const [file, size] of targets) {
  await writeFile(path.join(root, file), await png(size));
  console.log("wrote", file);
}

/* favicon.ico with 16, 32 and 48 px PNGs inside (ICO allows PNG entries) */
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(png));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  header.writeUInt8(s, e);
  header.writeUInt8(s, e + 1);
  header.writeUInt16LE(1, e + 4); // colour planes
  header.writeUInt16LE(32, e + 6); // bits per pixel
  header.writeUInt32LE(images[i].length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
await writeFile(path.join(root, "src/app/favicon.ico"), Buffer.concat([header, ...images]));
console.log("wrote src/app/favicon.ico");
