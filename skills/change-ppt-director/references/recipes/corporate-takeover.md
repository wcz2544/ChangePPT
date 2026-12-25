---
name: corporate-takeover
category: primitive
energy: high
duration: 3.5-5.5s
source: packages/core/src/primitives/corporate-takeover.ts
example: examples/acceptance-gallery/scenes/takeover.ts
---

# Corporate Takeover (`createCorporateTakeover`)

Renders an intentionally bland corporate slide deck on a physical canvas plane, then hijacks it with live typing, red strikeout/selection, and a dramatic physical pivot into the real 3D talk.

## Visual Feel & Key Parameters
- **Best Role**: Scene 1 disruptive hook (subverting boring-PPT expectations).
- **Environment**: `overcast` or `studio` (crisp daylight paper contrast).
- **Key Options**: Custom `title`, `bullets`, `strikeText`, `replacement`, `accentColor` (all passed as static literals or `const` so AST extracts their glyphs).
- **Audio Pairing**: `room` bed (`0.12`) + `type` foley with `burst: { count: 6, intervalSec: 0.085 }` + `tear` or `fold` exit.

## Real Production Gotchas
1. **Static Glyph Closure**: Custom string options passed to `createCorporateTakeover(ctx, opts)` MUST be static literals or module/block `const` bindings — dynamic runtime strings will miss WOFF2 subsetting.
2. **Dark Ink Contrast**: The corporate template surface is bright paper; keep overlaid GPU text either dark ink (`#0f172a`) or revealed only after the surface folds/darkens.
3. **One-Per-Deck Cap (`P1`)**: Never reuse this gag twice; let Scene 2 pivot cleanly into a contrasting dark or architectural world (`L5`).
