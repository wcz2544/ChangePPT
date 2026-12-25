---
name: swarm-field
category: primitive
energy: high
duration: 3.5-5.5s
source: packages/core/src/primitives/swarm-field.ts
example: examples/acceptance-gallery/scenes/swarm.ts
---

# Swarm Field (`createSwarmField`)

GPU-instanced flocking / collective intelligence field of sculpted directional agents moving cohesively through atmospheric space (`country of minds`, distributed networks, parallel agents).

## Visual Feel & Key Parameters
- **Best Role**: Illustrating scale, parallelism, emergent coordination, or multi-agent collaboration.
- **Environment**: `cosmos` or `twilight` with subtle cool-to-warm rim contrast so individual agent facets sparkle cleanly without neon bloom mud.
- **Audio Pairing**: `strings` or `air` bed (`0.14`) + `shimmer` or arpeggiated `marimba` synth chord.

## Real Production Gotchas
1. **Avoid Visual Soup Behind Text (`Q2/Q3`)**: Keep swarm centroid offset or parted away from the headline lane, or raise a subtle dark vignette behind centered display copy.
2. **Quality-Tier Instance Count**: Respect `ctx.gfx.quality` (`high` vs `balanced` vs `lean`) so laptop GPUs stay smooth without triggering adaptive downgrades.
3. **Deterministic Seed (`R4`)**: Seed agent orbits purely from index + `frame.sceneTimeSec` — never `Math.random()` inside `sample()`.
