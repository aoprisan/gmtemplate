// Headless smoke test — drives the pure sim with no browser.
//
// It sets globalThis.__GAME_TEST__ so game.ts exposes its internals on
// globalThis.__game (instead of calling start()), stubs the bit of `window` the
// engine touches, then imports the COMPILED game.js. So always build first:
//   npm run build && node tools/smoke-test.mjs     (or just: npm test)
//
// This is one file of assertion groups run top to bottom — no framework. To
// narrow your work, comment groups out locally. Add a sim function to the
// exposeForTest({...}) call in game.ts to reach it here.
import assert from "node:assert/strict";

// Minimal localStorage so save/load paths never throw under Node.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.__GAME_TEST__ = true;

await import("../game.js");
const g = globalThis.__game;
assert.ok(g, "game.ts did not expose globalThis.__game — is __GAME_TEST__ set before import?");

let passed = 0;
const ok = (cond, msg) => {
  assert.ok(cond, msg);
  passed++;
};

// --- generation ---
const game = g.generate(g.LEVELS[0], 12345); // seeded -> deterministic
ok(game.nodes.length > 0, "generation produces nodes");
ok(game.edges.length > 0, "generation produces edges");
ok(game.wardens.length === g.LEVELS[0].wardenCount, "warden count matches the level");
ok(
  game.nodes.some((n) => n.kind === "relay"),
  "generation assigns some relays",
);

// --- determinism: same seed -> same node positions ---
const again = g.generate(g.LEVELS[0], 12345);
ok(
  again.nodes.length === game.nodes.length &&
    again.nodes.every((n, i) => n.x === game.nodes[i].x && n.y === game.nodes[i].y),
  "same seed regenerates the same map",
);

// --- kindling + spread ---
ok(g.kindleAt(game, game.nodes[0].x, game.nodes[0].y, 50), "kindleAt lights a nearby cell");
ok(game.nodes[0].bright > 0.5, "kindled cell is bright");
const before = g.litStats(game).lit;
for (let i = 0; i < 12; i++) g.stepSim(game);
ok(game.tick === 12, "stepSim advances the tick");
ok(g.litStats(game).lit >= before, "light spreads (or holds) across breaths");

// --- wardens snuff something eventually ---
const hot = g.generate(g.LEVELS[0], 7);
// Light a cluster near the first warden so it has prey.
const w0 = hot.wardens[0];
hot.nodes.forEach((n) => {
  if ((n.x - w0.x) ** 2 + (n.y - w0.y) ** 2 < 200 * 200) n.bright = 1;
});
let sawScar = false;
for (let i = 0; i < 60; i++) {
  g.stepSim(hot);
  if (hot.nodes.some((n) => n.scar > 0.1)) {
    sawScar = true;
    break;
  }
}
ok(sawScar, "a warden snuffs a lit cell and leaves a scar");

// --- save round-trip rebuilds edges from geometry ---
const data = g.serialize(game);
const restored = g.deserialize(data);
ok(restored, "deserialize returns a game");
ok(restored.nodes.length === game.nodes.length, "round-trip preserves node count");
ok(restored.edges.length === game.edges.length, "round-trip rebuilds the same edge count");
ok(
  // Brightness is stored as round(bright*100); the restored value must match that
  // quantization for every node (faithful round-trip, not just node 0).
  restored.nodes.every(
    (n, i) => Math.abs(n.bright - Math.round(game.nodes[i].bright * 100) / 100) < 1e-9,
  ),
  "round-trip preserves brightness for every node",
);
ok(
  restored.nodes.every((n, i) => n.kind === game.nodes[i].kind),
  "round-trip preserves node kinds",
);

// --- frescoes surface once per milestone ---
const fresh = g.generate(g.LEVELS[0], 3);
fresh.nodes.forEach((n) => (n.bright = 1)); // fully lit -> top milestone
const idx = g.maybeFresco(fresh);
ok(idx >= 0, "a milestone queues a fresco");
ok(g.maybeFresco(fresh) === -1, "the same fresco does not re-fire");

console.log(`smoke test: ${passed} checks passed`);
