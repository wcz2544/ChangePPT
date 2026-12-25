---
name: split-comparator
category: primitive
energy: medium
duration: 3.5-6.0s
source: packages/core/src/primitives/split-comparator.ts
example: examples/acceptance-gallery/scenes/split-demo.ts
---

# Split Comparator (`createSplitComparator`)

Dual-FBO interactive before/after 3D stage with a draggable vertical optical divider (`dividerX` in `[0..1]`), automatic pointer-drag wiring, and `interactive-divider` QA capability registration.

## Visual Feel & Key Parameters
- **Best Role**: Mid-talk A/B contrast (old paradigm vs. new world, cold monoliths vs. warm landscape, naive vs. optimized).
- **Color Contrast**: Pair sharply contrasting worlds on `sceneA` vs. `sceneB` (e.g., deep cobalt monoliths `#1c3556` vs. warm sunset terracotta `#e26f43` + glowing lanterns, as in `gallery/split-demo.ts`).
- **Audio Pairing**: `air` or `strings` bed + `wash` exit transition.

## Real Production Gotchas
1. **Scrim Over Divider Handle (`Q3`)**: Keep left/right labels clear of the central divider line (`x ≈ 960`) or back bottom captions with a subtle dark scrim so the glowing divider handle never washes out glyphs.
2. **Sub-Scene Environment**: Call `ctx.gfx.applyEnvironment(preset, intensity, subScene)` separately on both `sceneA` and `sceneB` so each half gets crisp IBL reflections.
3. **Context-Loss Persistence**: `split-comparator` automatically preserves `dividerX` across `WEBGL_lose_context`; never store duplicate ad-hoc drag state outside `ctx.setPointerOverride`.
