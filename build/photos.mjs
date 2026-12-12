// Netlify build step: turns the photos in trip-photos/ into phone-sized copies in site/photos/.
// Each copy is turned upright, shrunk to 1600 px on its long side, saved as JPEG, and has all
// metadata (location, camera, times) removed. site/photos/index.json lists them in the order taken.
// Optional captions: trip-photos/captions.txt, one "file name: caption" per line.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const src = path.resolve(process.env.PHOTOS_SRC || path.join(root, "trip-photos"));
const out = path.resolve(process.env.PHOTOS_OUT || path.join(root, "site", "photos"));
const OK = /\.(jpe?g|png|webp|avif|tiff?)$/i;

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const names = fs.existsSync(src) ? fs.readdirSync(src).filter(n => !n.startsWith(".")).sort() : [];
const captions = {};
const capFile = names.find(n => n.toLowerCase() === "captions.txt");
if (capFile) {
  for (const line of fs.readFileSync(path.join(src, capFile), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([^#:][^:]*?)\s*:\s*(.+?)\s*$/);
    if (m) captions[m[1].toLowerCase()] = m[2].slice(0, 300);
  }
}

// The time the photo was taken, from its EXIF block, as local wall time ("2026-12-07T12:34:56").
function takenAt(exif) {
  if (!exif) return null;
  const all = [...exif.toString("latin1").matchAll(/(20\d\d):([01]\d):([0-3]\d) ([0-2]\d):([0-5]\d):([0-5]\d)/g)];
  if (!all.length) return null;
  const m = all.length > 1 ? all[1] : all[0];   // DateTimeOriginal follows DateTime when both are there
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
}

const photos = [], skipped = [];
for (const name of names) {
  if (name === capFile || /\.(md|txt)$/i.test(name)) continue;
  if (!OK.test(name)) { skipped.push(name); continue; }
  try {
    const input = fs.readFileSync(path.join(src, name));
    const meta = await sharp(input).metadata();
    const { data, info } = await sharp(input, { failOn: "none" })
      .rotate()                                        // upright, using the camera's orientation
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 78, mozjpeg: true })            // no withMetadata(): everything is stripped
      .toBuffer({ resolveWithObject: true });
    photos.push({ name, data, w: info.width, h: info.height, t: takenAt(meta.exif), c: captions[name.toLowerCase()] || "" });
  } catch (e) {
    skipped.push(name + " (" + e.message.split("\n")[0] + ")");
  }
}
photos.sort((a, b) => (a.t || "9999").localeCompare(b.t || "9999") || a.name.localeCompare(b.name));
const list = photos.map((p, i) => {
  const f = String(i + 1).padStart(3, "0") + ".jpg";
  fs.writeFileSync(path.join(out, f), p.data);
  return { f, w: p.w, h: p.h, t: p.t, c: p.c };
});
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify({ photos: list }));
const kb = Math.round(photos.reduce((s, p) => s + p.data.length, 0) / 1024);
console.log(`photos: ${list.length} ready (${kb} KB in all) from ${path.relative(root, src) || src}`);
if (skipped.length) console.log("photos skipped (use JPG, PNG or WebP):\n  " + skipped.join("\n  "));
