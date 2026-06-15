# Art prompts

Copy-paste-ready prompts for an image-generation model. The reference workflow
uses **Gemini 2.5 Flash Image ("Nano Banana")** — it honors aspect-ratio
requests, iterates conversationally ("darker, more negative space, push the glow
warmer"), and has an **image-edit mode** for deriving state variations from a
base. Any capable image model works.

## House style block

Prepend this to **every** prompt. The bootstrap skill rewrites it from your
chosen palette + mood; this is the example game's block.

```
HOUSE STYLE: Contemplative, reverent, illuminated-manuscript meets minimal
poster art. Deep indigo night #080a14, warm gold light #e8b34b and #ffd87a with
a near-white hot core #fff2cf, cold steel-blue accents #9fc4e8. High contrast,
lots of negative darkness, soft volumetric glow, subtle film grain. No text, no
watermark, no logos. Painterly but restrained — quiet, a little melancholy.
```

## Prompt categories

Each `.txt` file under `art-prompts/` is one prompt = HOUSE STYLE block + a
per-asset body. They are grouped:

- **Icons / marketing** — `01-app-icon`, `02-social-card` (these inform the
  *look*; the actual PWA icons come from `tools/gen-icons.mjs`).
- **Sprites** — one per `SPRITE_NAMES` entry; state variants via image-edit.
- **Frescoes** — `fresco-*`: painted narrative fragments (square, sacred, aged).
- **Textures** — seamless, tileable overlays (optional).
- **Variants** — per-level re-skins under `art-prompts/<variantId>/`, one file
  per `VARIANT_SPRITES` entry.

## Recipes

**Sprite (on solid night, single subject):**
```
{HOUSE STYLE}
Square 1:1, 1024×1024. A single <SUBJECT>, centered, on a solid #080a14
background (NOT transparent, NOT white). Lit only by its own glow. No text,
no border.
```

**State edit (keep the silhouette):**
```
Using the previous image as a base, keep the exact same silhouette and framing,
but <CHANGE — e.g. "make it blaze: warm gold light pouring from within">.
```

**Fresco (painted fragment):**
```
{HOUSE STYLE}
A faded medieval fresco fragment on cracked whitewashed plaster, the whitewash
partly scraped away to reveal warm ochre-and-gold imagery glowing beneath.
Weathered, sacred, hairline cracks, gold leaf catching light. Square 1:1, no
text. SUBJECT: <…>
```

**Seamless texture:**
```
{HOUSE STYLE}
A seamless, fully tileable texture (left edge wraps to right, top to bottom).
Mostly deep indigo with faint <…> mottling. No focal point, no text.
```
