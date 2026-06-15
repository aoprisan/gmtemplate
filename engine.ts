// =============================================================================
// engine.ts — the generic, game-agnostic core.
//
// Extracted from The Light-Bringer (../lightbringer/app.ts). This module knows
// only about *nodes*, *edges*, *sprites*, *camera*, *save slots*, *UI panels*,
// and *loops* — never about your game's mechanic. A game (game.ts) imports
// these, supplies the rules, and stays thin.
//
// Nothing here touches the DOM at import time, so a headless test harness can
// `import` the compiled engine.js without a browser. DOM-touching functions
// (el, the viewport, the UI panels) only reach for `document` when *called*.
//
// This is a real ES module (it has `export`s). game.ts imports it with an
// explicit `.js` extension (`import { ... } from "./engine.js"`) so the emitted
// JS loads identically in the browser and under Node's ESM loader.
// =============================================================================

// ---------- DOM / SVG ----------

export const svgNS = "http://www.w3.org/2000/svg";

/** Create an SVG element and set string/number attributes in one call. */
export function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Touch GPUs choke on full-screen gaussian bloom at redraw rates — let the
 *  game cheapen its filters when this is true. Guarded so it is safe headless. */
export const LOW_FX =
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** `byId` with a clear error instead of a silent null deref. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing #${id} in the page`);
  return e as T;
}

// ---------- Math ----------

export const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Squared distance — cheaper than hypot when you only compare or threshold. */
export const dist2 = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number => (ax - bx) ** 2 + (ay - by) ** 2;

/** A small, fast, seedable PRNG (mulberry32). Pass a seed for deterministic
 *  generation (handy in tests and for shareable maps); omit it for Math.random. */
export function rng(seed?: number): () => number {
  if (seed === undefined) return Math.random;
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Geometry (line segments / barriers) ----------

/** The closest point to (px,py) on segment (x1,y1)-(x2,y2), and the distance. */
export function closestOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { x: number; y: number; d: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let len2 = dx * dx + dy * dy;
  if (len2 === 0) len2 = 1;
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = clamp(t, 0, 1);
  const x = x1 + dx * t;
  const y = y1 + dy * t;
  return { x, y, d: Math.hypot(px - x, py - y) };
}

/** Do segments A-B and C-D cross? Orientation test (collinear overlap ignored). */
export function segIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const o = (
    px: number,
    py: number,
    qx: number,
    qy: number,
    rx: number,
    ry: number,
  ) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return (
    o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) &&
    o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by)
  );
}

/** A line-segment barrier in world space. `solid` ones block bodies and damp
 *  edges hard; non-solid ones only damp (think canal vs. wall). */
export interface Barrier {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  solid?: boolean;
}

/** Does a *solid* barrier stand between the two points? Live geometry; cheap. */
export function blockedBetween(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  barriers: Barrier[],
): boolean {
  for (const bar of barriers) {
    if (!bar.solid) continue;
    if (segIntersect(ax, ay, bx, by, bar.x1, bar.y1, bar.x2, bar.y2)) return true;
  }
  return false;
}

/** Push a body of radius `r` out of any solid barrier it overlaps (capsule =
 *  segment + half-width), then clamp into [margin, W/H-margin]. */
export function pushOutOfBarriers(
  x: number,
  y: number,
  r: number,
  barriers: Barrier[],
  worldW: number,
  worldH: number,
  half = 6,
  margin = 12,
): { x: number; y: number } {
  for (const bar of barriers) {
    if (!bar.solid) continue;
    const c = closestOnSegment(x, y, bar.x1, bar.y1, bar.x2, bar.y2);
    const rr = r + half;
    if (c.d < rr) {
      let nx = x - c.x;
      let ny = y - c.y;
      let d = Math.hypot(nx, ny);
      if (d === 0) {
        const fx = bar.x2 - bar.x1;
        const fy = bar.y2 - bar.y1;
        const fl = Math.hypot(fx, fy) || 1;
        nx = -fy / fl;
        ny = fx / fl;
        d = 1;
      }
      x = c.x + (nx / d) * rr;
      y = c.y + (ny / d) * rr;
    }
  }
  return {
    x: clamp(x, margin, worldW - margin),
    y: clamp(y, margin, worldH - margin),
  };
}

// ---------- Procedural graph generation ----------

export interface Pt {
  x: number;
  y: number;
}

export interface Edge {
  a: number;
  b: number;
  conductivity: number;
}

export interface Graph<N extends Pt> {
  nodes: N[];
  edges: Edge[];
  adj: Map<number, number[]>;
}

/** Poisson-ish disc sampling: scatter `count` points no closer than `minDist`,
 *  inside [margin, w/h-margin]. Deterministic if you pass a seeded `rand`. */
export function poissonSample(opts: {
  count: number;
  minDist: number;
  w: number;
  h: number;
  margin?: number;
  rand?: () => number;
  maxTries?: number;
}): Pt[] {
  const { count, minDist, w, h } = opts;
  const margin = opts.margin ?? 60;
  const rand = opts.rand ?? Math.random;
  const maxTries = opts.maxTries ?? 20000;
  const pts: Pt[] = [];
  const min2 = minDist * minDist;
  let guard = 0;
  while (pts.length < count && guard++ < maxTries) {
    const x = margin + rand() * (w - margin * 2);
    const y = margin + rand() * (h - margin * 2);
    if (pts.every((p) => dist2(p.x, p.y, x, y) > min2)) pts.push({ x, y });
  }
  return pts;
}

/** Build a de-duped k-nearest-neighbour edge graph from node geometry. The
 *  caller supplies `conductivity(a,b)` (per-edge base weight); any edge that
 *  crosses a barrier is damped (`solidDamp` for solid barriers, `softDamp`
 *  otherwise) but always KEPT, so the graph never disconnects. Deterministic
 *  from positions, so a save can store only nodes and rebuild edges on load. */
export function buildEdges<N extends Pt>(
  nodes: N[],
  opts: {
    neighbors?: number;
    conductivity?: (a: N, b: N) => number;
    barriers?: Barrier[];
    solidDamp?: number;
    softDamp?: number;
  } = {},
): Graph<N> {
  const neighbors = opts.neighbors ?? 3;
  const cond = opts.conductivity ?? (() => 1);
  const barriers = opts.barriers ?? [];
  const solidDamp = opts.solidDamp ?? 0.05;
  const softDamp = opts.softDamp ?? 0.45;

  const edges: Edge[] = [];
  const seen = new Set<string>();
  nodes.forEach((n, i) => {
    const near = nodes
      .map((m, j) => ({ m, j }))
      .filter((o) => o.j !== i)
      .sort((p, q) => dist2(p.m.x, p.m.y, n.x, n.y) - dist2(q.m.x, q.m.y, n.x, n.y))
      .slice(0, neighbors);
    for (const { m, j } of near) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let c = cond(n, m);
      for (const bar of barriers) {
        if (segIntersect(n.x, n.y, m.x, m.y, bar.x1, bar.y1, bar.x2, bar.y2)) {
          c *= bar.solid ? solidDamp : softDamp;
        }
      }
      edges.push({ a: i, b: j, conductivity: c });
    }
  });

  const adj = new Map<number, number[]>();
  for (const e of edges) {
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a)!.push(e.b);
    adj.get(e.b)!.push(e.a);
  }
  return { nodes, edges, adj };
}

/** The nearest labelled region to a point — for optional named zones/quarters. */
export function nearestRegion(
  x: number,
  y: number,
  regions: { name: string; x: number; y: number }[],
): string {
  let best = regions[0]?.name ?? "";
  let bd = Infinity;
  for (const r of regions) {
    const d = dist2(x, y, r.x, r.y);
    if (d < bd) {
      bd = d;
      best = r.name;
    }
  }
  return best;
}

// ---------- Sprites (optional PNGs over a vector fallback) ----------

/** A sprite set with graceful fallback. Every art/<name>.png that loads is
 *  used; anything missing keeps the game's vector primitive. Variants live in
 *  art/<variantId>/<name>.png and fall back to the base sprite when absent. */
export class SpriteRegistry {
  private loaded = new Set<string>();
  private probed = new Set<string>();
  constructor(
    private base: readonly string[],
    private variantNames: ReadonlySet<string>,
    private dir = "art",
  ) {}

  /** Probe each base sprite once; `onChange` fires per arrival so the shell
   *  can repaint as art pops in. No-op headless (no `Image`). */
  loadBase(onChange: () => void): void {
    if (typeof Image === "undefined") return;
    for (const name of this.base) {
      const img = new Image();
      img.onload = () => {
        this.loaded.add(name);
        onChange();
      };
      img.src = `${this.dir}/${name}.png`;
    }
  }

  /** Probe one variant's re-skins once. */
  loadVariant(variantId: string, onChange: () => void): void {
    if (typeof Image === "undefined" || this.probed.has(variantId)) return;
    this.probed.add(variantId);
    for (const name of this.variantNames) {
      const img = new Image();
      img.onload = () => {
        this.loaded.add(`${variantId}/${name}`);
        onChange();
      };
      img.src = `${this.dir}/${variantId}/${name}.png`;
    }
  }

  /** The art key to draw: variant if loaded, else base, else null (vector). */
  keyFor(name: string, variantId?: string): string | null {
    if (variantId && this.variantNames.has(name)) {
      const vk = `${variantId}/${name}`;
      if (this.loaded.has(vk)) return vk;
    }
    return this.loaded.has(name) ? name : null;
  }

  /** An <image> for a resolved key, centred on (x,y), through #spriteFade. */
  image(key: string, x: number, y: number, size: number, opacity = 1): SVGImageElement {
    return el("image", {
      href: `${this.dir}/${key}.png`,
      x: x - size / 2,
      y: y - size / 2,
      width: size,
      height: size,
      opacity,
      mask: "url(#spriteFade)",
    });
  }
}

// ---------- Camera / viewport (pan, pinch, wheel, joystick) ----------

export interface Camera {
  x: number;
  y: number;
  k: number;
}

export interface Viewport {
  cam: Camera;
  /** Live normalized move vector for action mode (from joystick / WASD). */
  move: { x: number; y: number };
  applyCam(): void;
  clampCam(): void;
  fitCam(): void;
  destroy(): void;
}

/** Wire pan/pinch/wheel/resize (and, in action mode, a floating joystick +
 *  WASD) onto an <svg> whose contents render into `layer`. World size is fixed
 *  at worldW×worldH; the layer's transform is the camera, so pan/zoom survive
 *  each repaint. `onTap(worldX, worldY)` fires for a quiet tap (or action-mode
 *  tap that never tilted the stick). Requires #stick / #stick-knob in the page
 *  only when actionMode is set. */
export function attachViewport(
  svg: SVGSVGElement,
  layer: SVGGElement,
  opts: {
    worldW: number;
    worldH: number;
    actionMode?: boolean;
    onTap?: (wx: number, wy: number) => void;
  },
): Viewport {
  const { worldW: W, worldH: H } = opts;
  const action = !!opts.actionMode;
  const cam: Camera = { x: 0, y: 0, k: 1 };
  let minK = 0.2;
  let maxK = 2;
  const move = { x: 0, y: 0 };
  const cleanups: Array<() => void> = []; // extra teardown (e.g. the WASD folder RAF)

  const applyCam = () =>
    layer.setAttribute("transform", `translate(${cam.x} ${cam.y}) scale(${cam.k})`);
  function clampCam(): void {
    const vw = svg.clientWidth;
    const vh = svg.clientHeight;
    cam.k = clamp(cam.k, minK, maxK);
    const mw = W * cam.k;
    const mh = H * cam.k;
    cam.x = mw <= vw ? (vw - mw) / 2 : clamp(cam.x, vw - mw, 0);
    cam.y = mh <= vh ? (vh - mh) / 2 : clamp(cam.y, vh - mh, 0);
  }
  function fitCam(): void {
    const vw = svg.clientWidth;
    const vh = svg.clientHeight;
    const fit = Math.min(vw / W, vh / H);
    const cover = Math.max(vw / W, vh / H);
    minK = fit * 0.95;
    maxK = Math.max(1.5, cover * 1.5);
    cam.k = cover <= fit * 1.75 ? cover : fit;
    cam.x = (vw - W * cam.k) / 2;
    cam.y = (vh - H * cam.k) / 2;
    clampCam();
    applyCam();
  }

  const toWorld = (cx: number, cy: number) => ({
    x: (cx - cam.x) / cam.k,
    y: (cy - cam.y) / cam.k,
  });

  const pointers = new Map<number, { x: number; y: number }>();
  let tap: { x: number; y: number; t: number; id: number } | null = null;
  let pinch: { d: number; k: number; wx: number; wy: number } | null = null;

  const STICK_MAX = 60;
  const keys = new Set<string>();
  let stick: { id: number; ox: number; oy: number; moved: boolean } | null = null;
  const stickEl = action ? document.getElementById("stick") : null;
  const knobEl = action ? document.getElementById("stick-knob") : null;
  const showStick = (sx: number, sy: number) => {
    if (!stickEl) return;
    stickEl.style.left = `${sx}px`;
    stickEl.style.top = `${sy}px`;
    stickEl.style.display = "block";
    if (knobEl) knobEl.style.transform = "translate(-50%, -50%)";
  };
  const moveKnob = (dx: number, dy: number) => {
    if (!knobEl) return;
    const mag = Math.hypot(dx, dy);
    const r = mag ? Math.min(STICK_MAX, mag) / mag : 0;
    knobEl.style.transform = `translate(calc(-50% + ${dx * r}px), calc(-50% + ${dy * r}px))`;
  };
  const hideStick = () => {
    if (stickEl) stickEl.style.display = "none";
  };

  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      if (action) {
        stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, moved: false };
        move.x = 0;
        move.y = 0;
        showStick(e.clientX, e.clientY);
      } else {
        tap = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
      }
    } else {
      tap = null;
      stick = null;
      hideStick();
      if (pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        pinch = {
          d: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1,
          k: cam.k,
          wx: (mx - cam.x) / cam.k,
          wy: (my - cam.y) / cam.k,
        };
      }
    }
  };
  const onMove = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (pointers.size === 1) {
      if (action && stick && stick.id === e.pointerId) {
        const dx = e.clientX - stick.ox;
        const dy = e.clientY - stick.oy;
        const mag = Math.hypot(dx, dy);
        if (mag > 8) stick.moved = true;
        const r = mag ? Math.min(1, mag / STICK_MAX) : 0;
        move.x = mag ? (dx / mag) * r : 0;
        move.y = mag ? (dy / mag) * r : 0;
        moveKnob(dx, dy);
      } else if (!action) {
        cam.x += e.clientX - p.x;
        cam.y += e.clientY - p.y;
        if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 9) tap = null;
        clampCam();
        applyCam();
      }
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 2 && pinch) {
      const [p1, p2] = [...pointers.values()];
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1;
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      cam.k = clamp(pinch.k * (d / pinch.d), minK, maxK);
      cam.x = mx - pinch.wx * cam.k;
      cam.y = my - pinch.wy * cam.k;
      clampCam();
      applyCam();
    }
  };
  const endPointer = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (stick && stick.id === e.pointerId) {
      if (!stick.moved && action) {
        const w = toWorld(e.clientX, e.clientY);
        opts.onTap?.(w.x, w.y);
      }
      stick = null;
      move.x = 0;
      move.y = 0;
      hideStick();
    }
    if (tap && tap.id === e.pointerId) {
      if (Date.now() - tap.t < 500) {
        const w = toWorld(e.clientX, e.clientY);
        opts.onTap?.(w.x, w.y);
      }
      tap = null;
    }
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const k = clamp(cam.k * Math.exp(-e.deltaY * 0.0015), minK, maxK);
    const wx = (e.clientX - cam.x) / cam.k;
    const wy = (e.clientY - cam.y) / cam.k;
    cam.k = k;
    cam.x = e.clientX - wx * k;
    cam.y = e.clientY - wy * k;
    clampCam();
    applyCam();
  };
  const onResize = () => {
    clampCam();
    applyCam();
  };

  svg.addEventListener("pointerdown", onDown);
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerup", endPointer);
  svg.addEventListener("pointercancel", endPointer);
  svg.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("resize", onResize);

  const MOVE_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
  const onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (MOVE_KEYS.includes(k)) {
      keys.add(k);
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
  const onBlur = () => keys.clear();
  if (action) {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    // Fold WASD into the move vector each frame the game reads it.
    let raf = 0;
    const folder = () => {
      if (!stick) {
        let dx = 0;
        let dy = 0;
        if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
        if (keys.has("d") || keys.has("arrowright")) dx += 1;
        if (keys.has("w") || keys.has("arrowup")) dy -= 1;
        if (keys.has("s") || keys.has("arrowdown")) dy += 1;
        if (dx || dy) {
          const mag = Math.hypot(dx, dy) || 1;
          move.x = dx / mag;
          move.y = dy / mag;
        } else {
          move.x = 0;
          move.y = 0;
        }
      }
      raf = requestAnimationFrame(folder);
    };
    raf = requestAnimationFrame(folder);
    cleanups.push(() => cancelAnimationFrame(raf));
  }

  return {
    cam,
    move,
    applyCam,
    clampCam,
    fitCam,
    destroy() {
      svg.removeEventListener("pointerdown", onDown);
      svg.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerup", endPointer);
      svg.removeEventListener("pointercancel", endPointer);
      svg.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      for (const c of cleanups) c();
    },
  };
}

// ---------- Persistence (versioned localStorage slots) ----------

/** Serialize `payload` under `key`, stamped with a schema `version` and time.
 *  Silently no-ops if storage is unavailable. Keep your node arrays compact
 *  (numbers, not objects) and rebuild edges with buildEdges() on load. */
export function saveState(key: string, version: number, payload: object): void {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ v: version, savedAt: Date.now(), ...payload }),
    );
  } catch {
    /* storage may be unavailable; play on */
  }
}

/** Load and version-check a slot. Returns the parsed object (with `v`,
 *  `savedAt`) or null if absent / unparseable / wrong version. */
export function loadState<T = Record<string, unknown>>(
  key: string,
  version: number,
): (T & { v: number; savedAt: number }) | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.v !== version) return null;
    return data;
  } catch {
    return null;
  }
}

export function clearState(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

// ---------- UI shell primitives (expect ids from shell.html) ----------

let toastTimer = 0;
/** Centered, italic, auto-fading line. Needs #toast in the page. */
export function showToast(text: string, ms = 3200): void {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("show"), ms);
}

export interface OverlayButton {
  label: string;
  onClick: () => void;
}

/** A modal "illuminated page": title + HTML body + up to a few buttons. Needs
 *  #overlay / #ov-title / #ov-body / #ov-buttons in the page. */
export function showOverlay(
  title: string,
  bodyHtml: string,
  buttons: OverlayButton[],
): void {
  const ov = document.getElementById("overlay");
  const t = document.getElementById("ov-title");
  const b = document.getElementById("ov-body");
  const row = document.getElementById("ov-buttons");
  if (!ov || !t || !b || !row) return;
  t.textContent = title;
  b.innerHTML = bodyHtml;
  row.innerHTML = "";
  for (const def of buttons) {
    const btn = document.createElement("button");
    btn.id = "ov-btn";
    btn.textContent = def.label;
    btn.addEventListener("click", def.onClick);
    row.appendChild(btn);
  }
  ov.classList.remove("hidden");
}

export function hideOverlay(): void {
  document.getElementById("overlay")?.classList.add("hidden");
}

let frescoTimer = 0;
/** Reveal a painted fragment: an image + caption that auto-fades. Falls back to
 *  a toast if the image is missing. Needs #fresco / #fresco-img / #fresco-cap. */
export function revealFresco(opts: { img?: string; caption: string; ms?: number }): void {
  const wrap = document.getElementById("fresco");
  const img = document.getElementById("fresco-img") as HTMLImageElement | null;
  const cap = document.getElementById("fresco-cap");
  if (!wrap || !img || !cap) {
    showToast(opts.caption);
    return;
  }
  if (!opts.img) {
    showToast(opts.caption);
    return;
  }
  const close = () => {
    wrap.classList.remove("show");
    wrap.removeEventListener("click", close);
  };
  img.onerror = () => {
    close();
    showToast(opts.caption);
  };
  img.src = opts.img;
  cap.textContent = opts.caption;
  wrap.classList.add("show");
  wrap.addEventListener("click", close);
  clearTimeout(frescoTimer);
  frescoTimer = window.setTimeout(close, opts.ms ?? 7000);
}

/** Open/close a generic modal panel by id (e.g. a rules sheet). */
export function openModal(id: string): void {
  document.getElementById(id)?.classList.add("show");
}
export function closeModal(id: string): void {
  document.getElementById(id)?.classList.remove("show");
}

// ---------- Loop drivers ----------

/** Turn-based driver: the world advances exactly one `step` per call to the
 *  returned `breathe()` (one player action, or a deliberate Wait), then runs
 *  `after` (typically save + render). No wall clock. */
export function turnLoop(step: () => void, after: () => void): () => void {
  return () => {
    step();
    after();
  };
}

/** Real-time driver: a RAF loop that calls `frame(dtMs)` every animation frame
 *  (dt clamped) and advances a *fixed-step* sim via `frame` itself — pass your
 *  fixed-step accumulation inside `frame`, or use the accumulator below. Returns
 *  start/stop controls. */
export function rafLoop(frame: (dtMs: number) => void): { start(): void; stop(): void } {
  let raf = 0;
  let last = 0;
  let running = false;
  const tick = (now: number) => {
    if (!running) return;
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    frame(dt);
    raf = requestAnimationFrame(tick);
  };
  return {
    start() {
      if (running) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(tick);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
  };
}

/** A fixed-timestep accumulator: feed it `dtMs` each frame; it calls `step()`
 *  zero or more times so the sim advances at a steady rate regardless of FPS. */
export function fixedStep(stepMs: number, step: () => void): (dtMs: number) => void {
  let acc = 0;
  return (dtMs: number) => {
    acc += dtMs;
    let guard = 0;
    while (acc >= stepMs && guard++ < 8) {
      step();
      acc -= stepMs;
    }
  };
}

// ---------- Test seam ----------

/** True when a headless harness has set globalThis.__GAME_TEST__ before import. */
export function isTestEnv(): boolean {
  return !!(globalThis as unknown as { __GAME_TEST__?: boolean }).__GAME_TEST__;
}

/** Expose a game's internals on globalThis.__game so a headless test can drive
 *  the pure sim with no browser. Call this *instead of* start() in test env. */
export function exposeForTest(api: Record<string, unknown>): void {
  (globalThis as unknown as { __game?: Record<string, unknown> }).__game = api;
}
