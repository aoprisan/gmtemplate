#!/usr/bin/env python3
"""Process raw generated sprite art into the shipped form.

An image model (e.g. Gemini "Nano Banana") emits sprites as large, transparent,
high-res PNGs. The shipped form is smaller, flattened onto the board's night,
and palette-quantized so every sprite reads consistently and loads fast.

For each variant it reads art-prompts/<variant>/<name>.png and writes
art/<variant>/<name>.png, doing, for each:
  - flatten any alpha onto the board night (#080a14),
  - resize to TARGET (Lanczos),
  - quantize to a 256-color palette with dithering.

Missing sources are skipped with a warning, so it is safe to run a variant that
is only partly generated; rerun as more sprites arrive. After shipping, run
`node tools/gen-sw.mjs` to fold the new files into the offline cache.

Requires Pillow (`pip install Pillow`).

Usage:
  python3 tools/process-sprites.py                 # every art-prompts/<dir>/
  python3 tools/process-sprites.py ashfold drowned # just these variants
"""
import os
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("This script needs Pillow: pip install Pillow")

# Board night the base sprites are flattened onto (sync with the palette).
NIGHT = (8, 10, 20)
TARGET = (512, 512)

# The re-skinnable sprite names — keep in sync with VARIANT_SPRITES in game.ts.
SPRITES = ["cell-dark", "cell-lit", "relay"]

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def discover_variants():
    """Every subdirectory under art-prompts/ is treated as a variant."""
    base = os.path.join(ROOT, "art-prompts")
    if not os.path.isdir(base):
        return []
    return sorted(
        d for d in os.listdir(base)
        if os.path.isdir(os.path.join(base, d)) and not d.startswith(".")
    )


def process_one(src, dst):
    im = Image.open(src)
    has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
    if has_alpha:
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, NIGHT)
        bg.paste(im, mask=im.split()[-1])
        im = bg
    else:
        im = im.convert("RGB")
    im = im.resize(TARGET, Image.LANCZOS)
    im = im.quantize(colors=256, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG)
    im.save(dst, optimize=True)
    return os.path.getsize(dst)


def process_variant(variant):
    src_dir = os.path.join(ROOT, "art-prompts", variant)
    dst_dir = os.path.join(ROOT, "art", variant)
    if not os.path.isdir(src_dir):
        print(f"{variant}: no art-prompts/{variant}/ — skipping")
        return
    os.makedirs(dst_dir, exist_ok=True)
    print(f"{variant}:")
    done = 0
    for name in SPRITES:
        src = os.path.join(src_dir, name + ".png")
        if not os.path.isfile(src):
            print(f"  {name:14s} -- no source PNG yet (run the prompt)")
            continue
        size = process_one(src, os.path.join(dst_dir, name + ".png"))
        print(f"  {name:14s} {size // 1024}K")
        done += 1
    print(f"  -> {done}/{len(SPRITES)} sprites written to art/{variant}/")


def main():
    variants = sys.argv[1:] or discover_variants()
    if not variants:
        print("No variants found under art-prompts/. Nothing to do.")
        return
    for v in variants:
        process_variant(v)


if __name__ == "__main__":
    main()
