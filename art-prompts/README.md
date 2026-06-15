# art-prompts/

One `.txt` per asset, copy-paste-ready for an image model (see `../ART_PROMPTS.md`
for the house-style block and recipes). Generate, save the output, process, ship:

```
# 1. paste a prompt into the image model, save output to art-prompts/<name>.png
# 2. for variants: art-prompts/<variantId>/<name>.png
python3 tools/process-sprites.py     # -> art/<variant>/<name>.png (flatten/resize/quantize)
node tools/gen-sw.mjs                 # fold new files into the offline cache
```

Base sprites you generate by hand (no variant) go straight into `art/<name>.png`
after processing; the loader picks up any `art/*.png` that exists and keeps the
vector fallback for the rest.

## Index (example game)

| Prompt file        | Output                | Notes                         |
| ------------------ | --------------------- | ----------------------------- |
| `01-app-icon.txt`  | (informs gen-icons)   | the spark mark                |
| `cell-dark.txt`    | `art/cell-dark.png`   | base for `cell-lit`           |
| `cell-lit.txt`     | `art/cell-lit.png`    | image-edit of `cell-dark`     |
| `relay.txt`        | `art/relay.png`       | fast carrier                  |
| `warden.txt`       | `art/warden.png`      | the cold adversary            |
| `scar.txt`         | `art/scar.png`        | ground decal                  |
| `player.txt`       | `art/player.png`      | action-mode presence          |
| `fresco-ember.txt` | `art/fresco-ember.jpg`| painted fragment              |

Variants: copy a sprite prompt into `art-prompts/<variantId>/<name>.txt` and lean
the description toward that level's material/mood.
