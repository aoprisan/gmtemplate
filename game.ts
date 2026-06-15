// =============================================================================
// game.ts — THE GAME. This is the file you edit to make a new game.
//
// It is a deliberately-generic *reference* mechanic built on engine.ts:
//
//   "Embers" — tap to kindle a cell. Light spreads cell-to-cell along the
//   graph's edges (relays carry it fast). Cold "wardens" roam, hunt the
//   brightest cell, and snuff it — leaving a scar that resists relighting.
//   Light as much of the lattice as you can before the wardens catch up.
//
// It captures the substrate's essence — *propagation + an adversary on a
// procedural node graph* — with none of any specific game's lore. To make your
// own game, change three things and leave the engine alone:
//
//   1) TUNING + LEVELS   — the design surface (counts, rates, palette).
//   2) stepSim()         — your rules (what spreads, what opposes).
//   3) render()          — how state is drawn.
//
// Architecture rules carried over from The Light-Bringer (keep them):
//   • Pure sim / read-only render: stepSim() mutates `g`; render() only reads.
//     This is what lets the headless smoke test drive the game with no browser.
//   • Edges are NEVER saved — they rebuild deterministically from node geometry
//     via buildEdges() on load (see deserialize()).
// =============================================================================

import {
  Barrier,
  Edge,
  SpriteRegistry,
  attachViewport,
  buildEdges,
  byId,
  clamp,
  closeModal,
  dist2,
  el,
  exposeForTest,
  fixedStep,
  hideOverlay,
  isTestEnv,
  loadState,
  openModal,
  poissonSample,
  rafLoop,
  revealFresco,
  rng,
  saveState,
  showOverlay,
  turnLoop,
} from "./engine.js";

// ---------- Identity ----------
// The bootstrap skill rewrites these when scaffolding a new game.
const GAME_ID = "embers";
const GAME_TITLE = "Embers";
const SAVE_VERSION = 1;
const SAVE_KEY = `${GAME_ID}.save.v${SAVE_VERSION}`;

// Palette — mirrors the CSS variables in shell.html. SVG attributes can't read
// CSS custom properties directly, so the draw colors live here too. Keep the
// two in sync (the bootstrap skill sets both from your chosen palette).
const PALETTE = {
  accent: "#e8b34b",
  accentBright: "#ffd87a",
  core: "#fff2cf",
  cold: "#9fc4e8",
  ink: "#cbc6da",
  edge: "#2a2f4a",
};

// World is a fixed coordinate space; the camera maps it to the screen.
const W = 1000;
const H = 1400;

// ---------- Types ----------

type NodeKind = "cell" | "relay";

interface GameNode {
  x: number;
  y: number;
  kind: NodeKind;
  bright: number; // 0..1 — how lit this cell is
  scar: number; // 0..1 — snuff damage; resists relighting, decays slowly
  region: string;
}

interface Warden {
  x: number;
  y: number;
  target: number; // node index it is hunting, or -1
  cooldown: number; // ticks until it can snuff again
}

interface Game {
  level: LevelDef;
  nodes: GameNode[];
  edges: Edge[];
  adj: Map<number, number[]>;
  barriers: Barrier[];
  wardens: Warden[];
  tick: number;
  // live-play / shell state (not all persisted)
  player?: { x: number; y: number }; // action mode only
  seenFrescoes: number[];
}

// ---------- Tuning (the design surface — change balance here) ----------

const NEIGHBORS = 3;
const SPREAD = 0.34; // share of a lit cell's light pushed to a neighbour / tick
const RELAY_BONUS = 0.3; // relays carry light faster
const DECAY = 0.012; // ambient brightness lost / tick
const SCAR_DECAY = 0.02; // scar healed / tick
const KINDLE = 1; // brightness a tap/relay/player sets
const WARDEN_SPEED = 14; // world units / tick toward target
const WARDEN_SIGHT = 360; // how far a warden can see a bright cell
const WARDEN_REACH = 36; // distance at which it snuffs
const WARDEN_SNUFF_EVERY = 2; // ticks between snuffs
const SNUFF_SCAR = 0.8; // scar left on a snuffed cell
const PLAYER_SPEED = 240; // action mode, world units / second
const PLAYER_KINDLE_REACH = 70;
const ACTION_STEP_MS = 170; // fixed sim step in action mode

// ---------- Levels (each a different map in the same language) ----------

interface LevelDef {
  id: string;
  name: string;
  blurb: string;
  nodeCount: number;
  minDist: number;
  relayFrac: number;
  wardenCount: number;
  regions: string[];
  barriers?: Barrier[];
}

// One example level. Add more by leaning these dials — the rules never change
// per level, so each is a different puzzle, not a different game.
const LEVELS: LevelDef[] = [
  {
    id: "lattice",
    name: "The Lattice",
    blurb: "An even field. A fair place to learn the spread.",
    nodeCount: 90,
    minDist: 78,
    relayFrac: 0.16,
    wardenCount: 4,
    regions: ["North", "East", "South", "West", "Heart"],
  },
];

const levelById = (id: string): LevelDef | undefined => LEVELS.find((l) => l.id === id);

// Frescoes — optional painted fragments revealed as you light the field. Text
// always shows (as a toast); a matching art/fresco-*.jpg upgrades it to a card.
const FRESCOES: { caption: string; img?: string }[] = [
  { caption: "A single ember remembers the whole fire.", img: "art/fresco-ember.jpg" },
  { caption: "The lattice was always willing — it only waited to be asked." },
  { caption: "What the cold takes, it scars; what scars, slowly heals." },
];

// ---------- Generation ----------

function generate(level: LevelDef, seed?: number): Game {
  const rand = rng(seed);
  const pts = poissonSample({
    count: level.nodeCount,
    minDist: level.minDist,
    w: W,
    h: H,
    rand,
  });
  // Region anchors spread around the field, for labelled zones.
  const anchors = level.regions.map((name, i) => ({
    name,
    x: W * (0.25 + 0.5 * ((i % 2) === 0 ? 0 : 1)),
    y: H * ((i + 1) / (level.regions.length + 1)),
  }));
  const nodes: GameNode[] = pts.map((p) => ({
    x: p.x,
    y: p.y,
    kind: "cell",
    bright: 0,
    scar: 0,
    region: nearest(p.x, p.y, anchors),
  }));

  // A fraction become relays (fast carriers).
  const nRelay = Math.floor(nodes.length * level.relayFrac);
  [...nodes]
    .sort(() => rand() - 0.5)
    .slice(0, nRelay)
    .forEach((n) => (n.kind = "relay"));

  const { edges, adj } = buildEdges(nodes, {
    neighbors: NEIGHBORS,
    conductivity: (a, b) =>
      0.5 + (a.kind === "relay" ? RELAY_BONUS : 0) + (b.kind === "relay" ? RELAY_BONUS : 0),
    barriers: level.barriers ?? [],
  });

  // Wardens start spread apart, away from the lattice's heart.
  const wardens: Warden[] = [];
  for (let i = 0; i < level.wardenCount; i++) {
    wardens.push({
      x: 80 + rand() * (W - 160),
      y: 80 + rand() * (H - 160),
      target: -1,
      cooldown: 0,
    });
  }

  return {
    level,
    nodes,
    edges,
    adj,
    barriers: level.barriers ?? [],
    wardens,
    tick: 0,
    seenFrescoes: [],
  };
}

const nearest = (
  x: number,
  y: number,
  anchors: { name: string; x: number; y: number }[],
): string => {
  let best = anchors[0]?.name ?? "";
  let bd = Infinity;
  for (const a of anchors) {
    const d = dist2(x, y, a.x, a.y);
    if (d < bd) {
      bd = d;
      best = a.name;
    }
  }
  return best;
};

// ---------- Simulation (THE MECHANIC — pure, headless-testable) ----------

/** Light the nearest dark-enough cell to (wx,wy) within reach; returns true if
 *  it actually kindled something (so the turn driver knows to spend a breath). */
function kindleAt(g: Game, wx: number, wy: number, reach: number): boolean {
  let best = -1;
  let bd = reach * reach;
  g.nodes.forEach((n, i) => {
    if (n.bright > 0.6) return;
    const d = dist2(n.x, n.y, wx, wy);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  if (best < 0) return false;
  g.nodes[best].bright = Math.max(g.nodes[best].bright, KINDLE - g.nodes[best].scar * 0.5);
  return true;
}

/** One unit of simulated time. Spread → wardens → decay. The single place a
 *  "step" is defined, so the turn loop and the action loop never drift. */
function stepSim(g: Game): void {
  g.tick++;

  // 1) Spread: lit cells push light to neighbours along edges.
  const add = new Array(g.nodes.length).fill(0);
  for (const e of g.edges) {
    const a = g.nodes[e.a];
    const b = g.nodes[e.b];
    const flow = SPREAD * e.conductivity;
    if (a.bright > 0.05) add[e.b] += a.bright * flow * (1 - b.scar);
    if (b.bright > 0.05) add[e.a] += b.bright * flow * (1 - a.scar);
  }
  g.nodes.forEach((n, i) => {
    n.bright = clamp(n.bright + add[i] - DECAY, 0, 1);
    if (n.scar > 0) n.scar = Math.max(0, n.scar - SCAR_DECAY);
  });

  // 2) Wardens: hunt the brightest cell in sight, snuff on reach.
  for (const w of g.wardens) {
    if (w.cooldown > 0) w.cooldown--;
    let target = -1;
    let bestBright = 0.15;
    g.nodes.forEach((n, i) => {
      if (n.bright <= bestBright) return;
      if (dist2(n.x, n.y, w.x, w.y) > WARDEN_SIGHT * WARDEN_SIGHT) return;
      bestBright = n.bright;
      target = i;
    });
    w.target = target;
    if (target < 0) continue;
    const n = g.nodes[target];
    const dx = n.x - w.x;
    const dy = n.y - w.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d <= WARDEN_REACH) {
      if (w.cooldown === 0) {
        n.bright = 0;
        n.scar = SNUFF_SCAR;
        w.cooldown = WARDEN_SNUFF_EVERY;
      }
    } else {
      w.x += (dx / d) * WARDEN_SPEED;
      w.y += (dy / d) * WARDEN_SPEED;
    }
  }
}

/** Lit fraction + raw counts — used by the HUD and the smoke test. */
function litStats(g: Game): { lit: number; total: number; frac: number } {
  const total = g.nodes.length;
  const lit = g.nodes.filter((n) => n.bright > 0.5).length;
  return { lit, total, frac: total ? lit / total : 0 };
}

/** Queue a fresco when the field crosses a lighting milestone (sim-side only;
 *  the shell decides how to surface it). */
function maybeFresco(g: Game): number {
  const frac = litStats(g).frac;
  const idx = frac > 0.6 ? 2 : frac > 0.35 ? 1 : frac > 0.12 ? 0 : -1;
  if (idx >= 0 && !g.seenFrescoes.includes(idx)) {
    g.seenFrescoes.push(idx);
    return idx;
  }
  return -1;
}

// ---------- Persistence (edges rebuilt from geometry, never saved) ----------

function serialize(g: Game): object {
  return {
    level: g.level.id,
    tick: g.tick,
    seenFrescoes: g.seenFrescoes,
    nodes: g.nodes.map((n) => [
      n.x | 0,
      n.y | 0,
      n.kind === "relay" ? 1 : 0,
      Math.round(n.bright * 100),
      Math.round(n.scar * 100),
    ]),
    wardens: g.wardens.map((w) => [w.x | 0, w.y | 0]),
  };
}

function deserialize(data: {
  level: string;
  tick: number;
  seenFrescoes?: number[];
  nodes: number[][];
  wardens: number[][];
}): Game | null {
  if (!Array.isArray(data.nodes)) return null;
  const level = levelById(data.level) ?? LEVELS[0];
  const nodes: GameNode[] = data.nodes.map((r) => ({
    x: r[0],
    y: r[1],
    kind: r[2] ? "relay" : "cell",
    bright: r[3] / 100,
    scar: r[4] / 100,
    region: "",
  }));
  const { edges, adj } = buildEdges(nodes, {
    neighbors: NEIGHBORS,
    conductivity: (a, b) =>
      0.5 + (a.kind === "relay" ? RELAY_BONUS : 0) + (b.kind === "relay" ? RELAY_BONUS : 0),
    barriers: level.barriers ?? [],
  });
  return {
    level,
    nodes,
    edges,
    adj,
    barriers: level.barriers ?? [],
    wardens: (data.wardens ?? []).map((r) => ({ x: r[0], y: r[1], target: -1, cooldown: 0 })),
    tick: data.tick || 0,
    seenFrescoes: Array.isArray(data.seenFrescoes) ? data.seenFrescoes : [],
  };
}

function save(g: Game): void {
  saveState(SAVE_KEY, SAVE_VERSION, serialize(g));
}

function load(): Game | null {
  const data = loadState<{
    level: string;
    tick: number;
    seenFrescoes?: number[];
    nodes: number[][];
    wardens: number[][];
  }>(SAVE_KEY, SAVE_VERSION);
  return data ? deserialize(data) : null;
}

// ---------- Sprites ----------

const SPRITE_NAMES = ["cell-dark", "cell-lit", "relay", "warden", "scar", "player"] as const;
const VARIANT_SPRITES = new Set<string>(["cell-dark", "cell-lit", "relay"]);
const sprites = new SpriteRegistry(SPRITE_NAMES, VARIANT_SPRITES);

// ---------- Rendering (read-only — never mutates g) ----------

/** Build the static SVG defs once and return the camera layer group. */
function scaffold(svg: SVGSVGElement): SVGGElement {
  svg.innerHTML = "";
  const defs = el("defs", {});
  // A soft glow for lit cells.
  defs.innerHTML = `
    <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="6" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <radialGradient id="spriteFadeGrad">
      <stop offset="60%" stop-color="#fff" stop-opacity="1"/>
      <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <mask id="spriteFade">
      <rect x="-1000" y="-1000" width="4000" height="4000" fill="url(#spriteFadeGrad)"/>
    </mask>`;
  svg.appendChild(defs);
  const layer = el("g", { class: "layer" });
  svg.appendChild(layer);
  return layer;
}

function render(g: Game, layer: SVGGElement): void {
  layer.innerHTML = "";

  // Edges first, faint; brighter where light is flowing.
  for (const e of g.edges) {
    const a = g.nodes[e.a];
    const b = g.nodes[e.b];
    const live = Math.min(a.bright, b.bright);
    layer.appendChild(
      el("line", {
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        stroke: PALETTE.accent,
        "stroke-opacity": (0.06 + live * 0.5).toFixed(3),
        "stroke-width": 1 + live * 1.5,
      }),
    );
  }

  // Cells.
  g.nodes.forEach((n) => {
    const r = n.kind === "relay" ? 9 : 7;
    if (n.scar > 0.05) {
      layer.appendChild(
        el("circle", {
          cx: n.x,
          cy: n.y,
          r: r + 6,
          fill: PALETTE.cold,
          "fill-opacity": (n.scar * 0.25).toFixed(3),
        }),
      );
    }
    const spriteName =
      n.bright > 0.5 ? "cell-lit" : n.kind === "relay" ? "relay" : "cell-dark";
    const key = sprites.keyFor(spriteName, g.level.id);
    if (key) {
      layer.appendChild(sprites.image(key, n.x, n.y, r * 4, clamp(0.4 + n.bright, 0.4, 1)));
    } else {
      // Vector fallback — the game is fully playable with zero art.
      const lit = n.bright > 0.03;
      layer.appendChild(
        el("circle", {
          cx: n.x,
          cy: n.y,
          r,
          fill: lit ? PALETTE.accentBright : "#1a1d33",
          "fill-opacity": lit ? (0.4 + n.bright * 0.6).toFixed(3) : "0.9",
          stroke: n.kind === "relay" ? PALETTE.accent : PALETTE.edge,
          "stroke-width": n.kind === "relay" ? 1.5 : 1,
          filter: n.bright > 0.5 ? "url(#glow)" : "none",
        }),
      );
      if (n.bright > 0.5) {
        layer.appendChild(
          el("circle", { cx: n.x, cy: n.y, r: r * 0.4, fill: PALETTE.core }),
        );
      }
    }
  });

  // Wardens — cold diamonds, with a faint sight ring.
  for (const w of g.wardens) {
    layer.appendChild(
      el("circle", {
        cx: w.x,
        cy: w.y,
        r: WARDEN_SIGHT,
        fill: "none",
        stroke: PALETTE.cold,
        "stroke-opacity": "0.05",
      }),
    );
    const key = sprites.keyFor("warden");
    if (key) {
      layer.appendChild(sprites.image(key, w.x, w.y, 44, 1));
    } else {
      layer.appendChild(
        el("path", {
          d: `M ${w.x} ${w.y - 12} L ${w.x + 12} ${w.y} L ${w.x} ${w.y + 12} L ${w.x - 12} ${w.y} Z`,
          fill: "#11142a",
          stroke: PALETTE.cold,
          "stroke-width": 1.5,
        }),
      );
    }
  }

  // Player (action mode).
  if (g.player) {
    const key = sprites.keyFor("player");
    if (key) layer.appendChild(sprites.image(key, g.player.x, g.player.y, 48, 1));
    else
      layer.appendChild(
        el("circle", {
          cx: g.player.x,
          cy: g.player.y,
          r: 10,
          fill: PALETTE.core,
          stroke: PALETTE.accentBright,
          "stroke-width": 2,
          filter: "url(#glow)",
        }),
      );
  }
}

// ---------- Game shell (wiring — DOM lives only here) ----------

function start(): void {
  const actionMode = /[?&]action\b/.test(location.search);
  const svg = byId<HTMLElement>("city") as unknown as SVGSVGElement;
  const layer = scaffold(svg);

  let g: Game = load() ?? generate(LEVELS[0]);
  if (actionMode && !g.player) g.player = { x: W / 2, y: H / 2 };

  const hud = () => {
    const s = litStats(g);
    byId("stat-lit").textContent = `${Math.round(s.frac * 100)}% lit`;
    byId("stat-tick").textContent = `Tick ${g.tick}`;
  };
  const draw = () => {
    render(g, layer);
    hud();
  };

  const surfaceFresco = () => {
    const idx = maybeFresco(g);
    if (idx >= 0) revealFresco(FRESCOES[idx]);
  };

  // --- Turn-based driver: one breath per kindle or Wait. ---
  const breathe = turnLoop(
    () => stepSim(g),
    () => {
      surfaceFresco();
      save(g);
      draw();
    },
  );

  const view = attachViewport(svg, layer, {
    worldW: W,
    worldH: H,
    actionMode,
    onTap: (wx, wy) => {
      if (actionMode) return; // action mode kindles from the player's body
      if (kindleAt(g, wx, wy, 90)) breathe();
    },
  });
  view.fitCam();

  // --- Action driver: a moving player, fixed-step sim, autosave cadence. ---
  let saveAcc = 0;
  const advance = fixedStep(ACTION_STEP_MS, () => {
    stepSim(g);
    surfaceFresco();
  });
  const action = rafLoop((dt) => {
    if (g.player) {
      g.player.x = clamp(g.player.x + view.move.x * PLAYER_SPEED * (dt / 1000), 12, W - 12);
      g.player.y = clamp(g.player.y + view.move.y * PLAYER_SPEED * (dt / 1000), 12, H - 12);
      kindleAt(g, g.player.x, g.player.y, PLAYER_KINDLE_REACH);
    }
    advance(dt);
    saveAcc += dt;
    if (saveAcc > 2000) {
      saveAcc = 0;
      save(g);
    }
    draw();
  });

  // Footer buttons.
  byId("btn-wait").addEventListener("click", () => {
    if (!actionMode) breathe();
  });
  byId("btn-reset").addEventListener("click", () => {
    g = generate(LEVELS[0]);
    if (actionMode) g.player = { x: W / 2, y: H / 2 };
    save(g);
    view.fitCam();
    draw();
  });
  byId("rules-btn").addEventListener("click", () => openModal("rules"));
  byId("rules-close").addEventListener("click", () => closeModal("rules"));
  byId("rules-body").innerHTML = `
    <p class="lede">Carry the light across the lattice before the cold finds it.</p>
    <p>Tap a dark cell to <em>kindle</em> it. Light spreads on its own along the
    edges each breath — <em>relays</em> carry it fastest. The world only moves
    when you act, or when you <em>Wait</em>.</p>
    <p>The cold <em>wardens</em> hunt your brightest cell and snuff it, leaving a
    <em>scar</em> that resists relighting until it heals.</p>
    <p style="opacity:.7">Add <code>?action</code> to the URL for a real-time
    variant: move with the joystick or WASD and kindle as you pass.</p>`;

  sprites.loadBase(draw);
  sprites.loadVariant(g.level.id, draw);

  // Intro overlay.
  showOverlay(
    GAME_TITLE,
    `<p class="lede">${g.level.blurb}</p>
     <p>Light the lattice. Keep ahead of the cold.</p>`,
    [
      {
        label: actionMode ? "Begin the run" : "Carry the flame",
        onClick: () => {
          hideOverlay();
          if (actionMode) action.start();
        },
      },
    ],
  );

  draw();

  // Expose for manual poking in the console.
  (window as unknown as { __embers?: unknown }).__embers = { g, stepSim, generate, litStats };
}

// ---------- Entry / test seam ----------

if (isTestEnv()) {
  exposeForTest({
    W,
    H,
    LEVELS,
    generate,
    stepSim,
    kindleAt,
    litStats,
    maybeFresco,
    serialize,
    deserialize,
    buildEdges,
  });
} else {
  // Register the service worker (offline PWA), then boot.
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
}

// Keep tsc treating this as a module even if imports change.
export {};
