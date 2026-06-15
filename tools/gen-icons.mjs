// Dependency-free PNG icon generator.
//
// Renders a warm glow on deep night — the "spark" the game is about — straight
// to icons/*.png with zero dependencies (hand-rolled PNG encoder). Re-run after
// changing the palette so the installed-app icons match the game's accent.
//
// The bootstrap skill rewrites the palette constants below from your chosen
// mood (keep them in sync with :root in index.html and PALETTE in game.ts).
//
// Usage:  node tools/gen-icons.mjs
import zlib from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

// ---- Palette (sync with index.html / game.ts) ----
const NIGHT = [0x08, 0x0a, 0x14];
const NIGHT2 = [0x11, 0x14, 0x2a];
const ACCENT = [0xe8, 0xb3, 0x4b];
const ACCENT_BRIGHT = [0xff, 0xd8, 0x7a];
const CORE = [0xff, 0xf2, 0xcf];

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// `pad` is the safe-zone inset fraction for the maskable variant.
function renderIcon(size, pad = 0) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size * 0.54;
  const R = (size / 2) * (1 - pad);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      let col = mix(NIGHT2, NIGHT, y / size);
      const dx = (x - cx) / R;
      const dy = (y - cy) / R;
      // Squash horizontally + pull the tip upward -> a flame-like teardrop.
      const taper = 1 + 0.4 / (1 + Math.exp(dy * 7));
      const fd = Math.sqrt((dx * taper) ** 2 / 0.42 + (dy * 1.05) ** 2);
      col = mix(col, ACCENT, smooth(1.05, 0.0, fd) ** 1.4 * 0.92);
      col = mix(col, ACCENT_BRIGHT, smooth(0.62, 0.0, fd) * 0.95);
      col = mix(col, CORE, smooth(0.26, 0.0, fd));
      buf[i] = clamp(col[0]);
      buf[i + 1] = clamp(col[1]);
      buf[i + 2] = clamp(col[2]);
      buf[i + 3] = 255;
    }
  }
  return buf;
}

function encodePNG(size, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0, 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

mkdirSync(new URL("../icons/", import.meta.url), { recursive: true });
const out = (name) => new URL("../icons/" + name, import.meta.url);
writeFileSync(out("icon-192.png"), encodePNG(192, renderIcon(192)));
writeFileSync(out("icon-512.png"), encodePNG(512, renderIcon(512)));
writeFileSync(out("maskable-512.png"), encodePNG(512, renderIcon(512, 0.18)));
writeFileSync(out("icon-180.png"), encodePNG(180, renderIcon(180))); // apple-touch
console.log("icons written to icons/");
