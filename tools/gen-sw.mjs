// Regenerate the service worker's asset list + cache version.
//
// The Light-Bringer maintained sw.js's ASSETS list and CACHE string by hand and
// bumped them on every art change — easy to forget, and a stale forget serves
// users old files forever. This template automates it: scan what's actually on
// disk, write the list, and hash the bytes into the cache version so it bumps
// itself whenever any shipped file changes.
//
// Usage:  node tools/gen-sw.mjs
//
// It rewrites only the region between the /* GEN:START */ and /* GEN:END */
// markers in sw.js; the caching strategy below them is left untouched.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const NAME = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).name || "game";

// Core shell files that always ship (the page + compiled modules + manifest).
const CORE = ["index.html", "engine.js", "game.js", "manifest.webmanifest"];

// Walk a directory tree and collect file paths relative to ROOT.
function walk(dir) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  const out = [];
  for (const name of readdirSync(abs)) {
    if (name.startsWith(".")) continue;
    const rel = join(dir, name);
    const st = statSync(join(ROOT, rel));
    if (st.isDirectory()) out.push(...walk(rel));
    else out.push(rel);
  }
  return out;
}

// Everything cacheable: core shell + all art + all icons.
const assets = [
  "./",
  ...CORE.map((f) => `./${f}`),
  ...walk("art").map((f) => `./${f.split("\\").join("/")}`),
  ...walk("icons").map((f) => `./${f.split("\\").join("/")}`),
];
// De-dupe (manifest/index may already be present) and keep "./" first.
const seen = new Set();
const list = assets.filter((a) => (seen.has(a) ? false : (seen.add(a), true)));

// Content hash over every asset that exists on disk -> self-bumping cache name.
const hash = createHash("sha1");
for (const a of list) {
  const rel = a === "./" ? "index.html" : a.slice(2);
  const abs = join(ROOT, rel);
  if (existsSync(abs)) {
    hash.update(rel);
    hash.update(readFileSync(abs));
  }
}
const cache = `${NAME}-${hash.digest("hex").slice(0, 10)}`;

const block = [
  "/* GEN:START — do not edit by hand; run `node tools/gen-sw.mjs` */",
  `const CACHE = ${JSON.stringify(cache)};`,
  "const ASSETS = [",
  ...list.map((a) => `  ${JSON.stringify(a)},`),
  "];",
  "/* GEN:END */",
].join("\n");

const swPath = join(ROOT, "sw.js");
const sw = readFileSync(swPath, "utf8");
const re = /\/\* GEN:START[\s\S]*?\/\* GEN:END \*\//;
if (!re.test(sw)) {
  console.error("sw.js is missing the GEN:START / GEN:END markers — aborting.");
  process.exit(1);
}
writeFileSync(swPath, sw.replace(re, block));
console.log(`sw.js updated: ${list.length} assets, CACHE=${cache}`);
console.log(`  (${relative(process.cwd(), swPath)})`);
