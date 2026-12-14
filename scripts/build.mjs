#!/usr/bin/env node
// Scans RuneLite screenshot folders, writes docs/data/manifest.json and
// resized WebP copies into docs/media/{thumb,full}. Incremental: an image is
// only re-encoded when its source is newer than the existing output.
//
//   node scripts/build.mjs            # incremental
//   node scripts/build.mjs --force    # re-encode everything
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { parsePath, idFor } from "../docs/assets/parse.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const FORCE = process.argv.includes("--force");
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, "gallery.config.json"), "utf8"));
const expand = (p) => p.replace(/^~(?=$|\/)/, os.homedir());

const SRC = expand(cfg.sourceRoot);
const OUT = path.resolve(ROOT, cfg.outDir);
const THUMB_DIR = path.join(OUT, "media", "thumb");
const FULL_DIR = path.join(OUT, "media", "full");
const exclude = new Set(cfg.excludeCategories ?? []);
async function* walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile() && e.name.toLowerCase().endsWith(".png")) yield p;
  }
}

async function newer(src, out) {
  if (FORCE) return true;
  try {
    const [a, b] = await Promise.all([fs.stat(src), fs.stat(out)]);
    return a.mtimeMs > b.mtimeMs;
  } catch { return true; }
}

async function encode(src, out, { width, quality }) {
  await sharp(src).resize({ width, withoutEnlargement: true }).webp({ quality, effort: 5 }).toFile(out);
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}

await fs.mkdir(THUMB_DIR, { recursive: true });
await fs.mkdir(FULL_DIR, { recursive: true });
await fs.mkdir(path.join(OUT, "data"), { recursive: true });

const jobs = [];
const skipped = [];
for (const account of cfg.accounts) {
  const base = path.join(SRC, account);
  for await (const file of walk(base)) {
    const rel = path.relative(base, file);
    const parsed = parsePath([account, ...rel.split(path.sep)]);
    if (!parsed) { skipped.push(rel); continue; }
    if (exclude.has(parsed.category)) continue;
    const id = idFor(`${account}/${rel}`);
    jobs.push({ file, id, ...parsed });
  }
}

let encoded = 0, done = 0;
const items = [];
await pool(jobs, Math.max(2, os.cpus().length - 1), async (j) => {
  const thumb = path.join(THUMB_DIR, `${j.id}.webp`);
  const full = path.join(FULL_DIR, `${j.id}.webp`);
  if (await newer(j.file, full)) { await encode(j.file, full, cfg.full); encoded++; }
  if (await newer(j.file, thumb)) await encode(j.file, thumb, cfg.thumb);
  const { width: w, height: h } = await sharp(full).metadata();
  const { file, ...rest } = j;
  items.push({ ...rest, w, h });
  if (++done % 25 === 0) process.stdout.write(`  ${done}/${jobs.length}\r`);
});

// Remove media for screenshots that are no longer included.
const keep = new Set(items.map((i) => `${i.id}.webp`));
let removed = 0;
for (const dir of [THUMB_DIR, FULL_DIR]) {
  for (const f of await fs.readdir(dir)) {
    if (f.endsWith(".webp") && !keep.has(f)) { await fs.unlink(path.join(dir, f)); removed++; }
  }
}

items.sort((a, b) => b.ts.localeCompare(a.ts) || a.id.localeCompare(b.id));
const manifest = { generatedAt: new Date().toISOString(), accounts: cfg.accounts, count: items.length, items };
await fs.writeFile(path.join(OUT, "data", "manifest.json"), JSON.stringify(manifest));

console.log(`${items.length} screenshots · ${encoded} encoded · ${removed} stale files removed`);
if (skipped.length) console.log(`Skipped (no timestamp in name):\n  ${skipped.join("\n  ")}`);
