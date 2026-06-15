# Game template — node-graph + SVG + offline PWA

A starting point for small web games that share one idea: a **procedurally
generated node graph** rendered as **layered SVG**, with something that
**propagates** across it and something that **opposes** that spread — shipped as
an installable, **offline PWA**, with zero runtime dependencies.

Extracted from [The Light-Bringer](../lightbringer/). The reusable *engine* is
split from the swappable *mechanic* so you can iterate on either alone.

## Quick start

```sh
npm install          # one-time: the TypeScript compiler (only dependency)
npm start            # build + serve on http://localhost:8000/
```

Open `http://localhost:8000/`. The example game **Embers** runs immediately —
playable with **no art** (vector fallback). Add `?action` for the real-time
variant.

```sh
npm run build        # tsc: engine.ts + game.ts -> .js
npm test             # build + headless smoke test (no browser)
npm run icons        # regenerate icons/*.png from code
npm run sw           # regenerate sw.js asset list + cache version
```

## What goes where

| File / dir         | What it is                                                        |
| ------------------ | ----------------------------------------------------------------- |
| **`engine.ts`**    | Generic core — graph gen, SVG/render helpers, sprites, camera, save/load, UI panels, loop drivers, geometry. **Rarely edited.** |
| **`game.ts`**      | **The game.** Tuning, levels, `stepSim()` (the mechanic), `render()`, the shell. **Edit this.** |
| `index.html`       | UI scaffold; palette lives in `:root` CSS variables.              |
| `sw.js`            | Offline service worker (asset list auto-generated).               |
| `tools/`           | `gen-sw` (asset list+cache), `gen-icons`, `process-sprites`, `smoke-test`. |
| `art/`, `art-prompts/` | Optional sprites + their generation prompts. See `ART_PLAN.md`. |

## To iterate

- **New mechanic, same art/structure:** edit `game.ts` (`TUNING`, `LEVELS`,
  `stepSim`, `render`). Leave `engine.ts` alone. `npm test`, `npm start`.
- **New art, same structure:** write prompts (`ART_PROMPTS.md`), generate, drop
  PNGs in `art/`, then `npm run sw` (+ `npm run icons` for a palette change).
- **Whole new game:** use the `game-bootstrap` skill (scaffolds a fresh game
  folder from this template — names it, sets the palette, writes the mechanic,
  and generates the art-prompt set).

## Invariants worth keeping

- **Pure sim / read-only render.** `stepSim()` mutates state; `render()` only
  reads it. This is what lets the headless test drive the game with no browser.
- **Edges are never saved.** They rebuild deterministically from node geometry
  (`buildEdges`) on load — the save stores only node scalars.
- **Art is additive.** Anything missing falls back to a vector primitive.

## Deploy

Push to `main`: `.github/workflows/deploy.yml` builds, regenerates `sw.js`, and
publishes the repo root to GitHub Pages. One-time: Settings → Pages → Source:
"GitHub Actions".
