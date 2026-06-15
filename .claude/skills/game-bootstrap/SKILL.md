---
name: game-bootstrap
description: Scaffold a new web game from this node-graph + SVG + PWA template (in the gmtemplate repo). Use when the user wants to start a new game from the template, "bootstrap a game", "spin up a new game", "make a new game like Embers/Light-Bringer", try a new mechanic on the same substrate, or re-skin/re-theme the art of a game built from this template. Copies the template, renames its identity, rewrites the mechanic in game.ts, sets the palette, and regenerates the art-prompt set — then builds, tests, and runs it.
---

# game-bootstrap

Scaffold a new game from this template (the `gmtemplate` repo: a procedural
node-graph rendered as layered SVG, with propagation + an adversary, shipped as
an offline PWA). The template splits a generic **`engine.ts`** from a swappable
**`game.ts`** mechanic; this skill produces a fresh, renamed, runnable game folder
with the mechanic and palette you describe, plus a matching art-prompt set.

Read `CLAUDE.md` and `README.md` in the template root first — they define the
invariants you must preserve (pure sim / read-only render, edges-never-saved,
art-is-additive, engine stays DOM-free at import).

## When to use which path

- **Whole new game** → run all steps below.
- **New mechanic, same art/structure** (game already scaffolded) → steps 3 + 6.
- **New art / re-theme, same structure** → step 5 + `npm run icons` + `npm run sw`.

## Step 1 — Gather the concept

Ask the user (one round, via the question tool if available) for:

1. **Name & id** — display title (e.g. "Tidewatch") and a lowercase id
   (`tidewatch`). The id becomes the package name, save-key prefix, and SW cache
   prefix.
2. **One-line pitch** — shown on the intro card.
3. **The mechanic** — *what propagates* across the graph, *what opposes* it, and
   the win/lose (or sandbox) condition. Concrete verbs ("water rises along
   canals; pumps hold it back; keep the dry districts dry").
4. **Tempo** — turn-based (default; one step per action / Wait) or real-time
   (a moving player, `?action`-style). The template ships both drivers.
5. **Palette & mood** — 4–6 hex colors (background, accent, accent-bright, core,
   cold, ink) and a one-word mood. Defaults to the example's gold-on-indigo.

If the user is vague, propose a concrete interpretation and proceed — the
example (`Embers`) is the fallback shape.

## Step 2 — Scaffold the folder

Pick a target dir (ask, default a sibling of the template: `../<id>`). Copy the
template, excluding build artifacts and VCS/deps:

```sh
TEMPLATE=<path to gmtemplate root>
TARGET=<path to ../id>
mkdir -p "$TARGET"
rsync -a --exclude='.git' --exclude='node_modules' \
  --exclude='engine.js' --exclude='game.js' --exclude='*.js.map' \
  "$TEMPLATE"/ "$TARGET"/
```

(If `rsync` is unavailable, `cp -R` then delete the excluded paths.) The
`.claude/` skill folder travels along so the new game can re-bootstrap variants.

## Step 3 — Rename identity & rewrite the mechanic

Work in `$TARGET`. Edit, don't regenerate from scratch — the example is the
reference; keep the structure and invariants.

**Identity** (search-and-replace the example's names with the new ones):

- `game.ts`: `GAME_ID`, `GAME_TITLE`, `PALETTE` constants.
- `index.html`: `:root` CSS variables (match `PALETTE`), `<title>`, `<h1>`,
  `<meta>` description/og, the rules-panel title.
- `package.json`: `name`, `description` (the SW cache prefix follows `name`).
- `manifest.webmanifest`: `name`, `short_name`, `description`, colors.
- `tools/gen-icons.mjs`: the palette constants at the top (so icons match).

**Mechanic** — this is the real work, all in `game.ts`:

- `NodeKind` / state types → your domain (what a node is, what states it has).
- `TUNING` constants → your rates/distances (the design surface).
- `LevelDef` + `LEVELS` → your generation dials; one level is fine to start.
- `generate()` → assign your node kinds; keep `buildEdges` for the graph.
- **`stepSim(g)`** → your rules. Keep it pure (mutate `g`, no DOM). This is the
  one place the game's behaviour lives; the loop drivers and idle/save paths all
  route through it.
- `render(g, layer)` → draw your state; keep it read-only and keep the
  vector-fallback branch so the game runs before any art exists.
- Update `serialize`/`deserialize` to match your node scalars, and bump
  `SAVE_VERSION` (it already keys off the new id).
- Update `exposeForTest({...})` and `tools/smoke-test.mjs` assertions to your
  mechanic, so `npm test` proves *your* rules.

For real-time tempo, keep the `?action` driver and the player block; for
turn-only, you may delete the action driver and the `#stick` markup.

## Step 4 — (skip if not theming now) palette already set in Step 3.

## Step 5 — Regenerate the art-prompt set

- Rewrite the **HOUSE STYLE block** in `ART_PROMPTS.md` from the chosen palette
  + mood.
- For each sprite name in `game.ts`'s `SPRITE_NAMES`, write/update an
  `art-prompts/<name>.txt` = house-style block + a one-subject body (use the
  recipes in `ART_PROMPTS.md`; derive state variants via the image-edit recipe).
- Update `art-prompts/README.md` and `ART_PLAN.md`'s asset table to the new set.
- Tell the user: paste each prompt into Gemini "Nano Banana", save outputs to
  `art-prompts/<...>.png`, then `python3 tools/process-sprites.py` and
  `node tools/gen-sw.mjs`. (You cannot call the image model yourself — produce
  the prompts and the instructions.)

## Step 6 — Verify

```sh
cd "$TARGET"
npm install
npm run build          # strict tsc must be clean
npm test               # your smoke test must pass
npm run icons          # palette-matched PWA icons
npm run sw             # asset list + cache version
npm start              # serve on :8000 for a manual look (Ctrl-C when done)
```

Report: build/test results, the new folder path, what `stepSim` now does, and
the remaining manual step (generate the art via the prompts, then `process-sprites`
+ `gen-sw`). Offer the two iteration loops (new mechanic / new art) for next time.

## Guardrails

- **Never edit `engine.js`/`game.js`** (build artifacts) — only the `.ts`.
- **Keep the invariants** from `CLAUDE.md`: pure sim / read-only render, edges
  rebuilt from geometry on load, art additive with vector fallback, engine
  DOM-free at import.
- **Don't carry the example's lore** into the new game — preserve structure, not
  story.
