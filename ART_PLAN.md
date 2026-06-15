# Art plan

How art is generated and shipped for this template. The game is fully playable
with **zero art** (every sprite has a vector fallback in `game.ts`), so art is
strictly additive — generate it in any order, ship what you have.

## Generation rules (apply to every sprite prompt)

1. **No transparency on a flat fill.** Generate each sprite on the solid board
   night (`#080a14`), never on white — a white background haloes at the edges
   once the game's glow draws over it. The render masks each square through
   `#spriteFade` (a radial fade) so the solid edge melts into the dark.
2. **Silhouette continuity across states.** When a thing has multiple states
   (e.g. `cell-dark` → `cell-lit`), generate the base state first, then use the
   model's image-edit mode to derive the others from it, so the silhouette never
   jumps when the game swaps them.
3. **One subject, centered, square.** 1024×1024 PNG, single subject, no text, no
   watermark, no border.
4. **Seamless where tiled.** Ground / texture overlays must tile (left edge
   wraps to right, top to bottom).
5. **Process before shipping.** Run `python3 tools/process-sprites.py` to flatten
   onto night, resize to 512², and palette-quantize. Then `node tools/gen-sw.mjs`
   to fold the new files into the offline cache.

## Asset inventory

The example game (`Embers`) declares these in `game.ts` (`SPRITE_NAMES` /
`VARIANT_SPRITES`). When you change the mechanic, update this table and the two
lists together.

| File (`art/…`)        | Purpose                              | Variant? | States from |
| --------------------- | ------------------------------------ | -------- | ----------- |
| `cell-dark.png`       | An unlit cell                        | yes      | base        |
| `cell-lit.png`        | A lit cell (warm glow)               | yes      | `cell-dark` |
| `relay.png`           | A relay (fast carrier)               | yes      | base        |
| `warden.png`          | The cold adversary                   | no       | base        |
| `scar.png`            | A snuff scar (ground decal)          | no       | base        |
| `player.png`          | The player presence (action mode)    | no       | base        |
| `fresco-*.jpg`        | Painted narrative fragments          | no       | base        |
| `texture-*.jpg`       | Seamless overlay grain (optional)    | no       | base        |

**Variants** (`art/<variantId>/<name>.png`) re-skin a level: only the sprites in
`VARIANT_SPRITES` are ever re-skinned; the adversary, scar, and player are
universal and always draw the base. Variant ids are level ids (`LEVELS[].id`).

## Icons

PWA icons (`icons/icon-{192,512}.png`, `maskable-512.png`, `icon-180.png`) are
**generated from code** — `node tools/gen-icons.mjs` — not from prompts. Retune
the palette constants at the top of `tools/gen-icons.mjs` to match the game.
