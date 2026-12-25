---
name: domino-cascade
category: primitive
energy: high
duration: 3.5-5.0s
source: packages/core/src/primitives/domino-cascade.ts
example: examples/acceptance-gallery/scenes/domino.ts
---

# Domino Cascade (`createDominoCascade`)

120 Hz fixed-step deterministic chain-reaction simulation (`fixed-step-sim` QA capability) where sculpted architectural slabs topple in sequence along a curving stage.

## Visual Feel & Key Parameters
- **Best Role**: Cause-and-effect escalation, compounding consequences, or cascading system failures/wins.
- **Environment**: `studio` or `daylight` over `createPhysicalGround` so toppling slabs read sharply against a bright or warm-keyed floor.
- **Audio Pairing**: Declarative `domino` foley with `burst: { count: 8, intervalSec: 0.085, gainDecay: 0.91, pitchSpreadCents: 40 }` (rule `S1` anti-machine-gun).

## Real Production Gotchas
1. **120 Hz Replay Determinism (`R4`)**: Never drive topple angles from `Date.now()`, `Math.random()`, or incremental `delta` outside the fixed-step integrator — QA runs forward scrub vs. random jump (`MAE < 0.05`).
2. **InstancedMesh Tracking (`P2`)**: Always track any auxiliary `THREE.InstancedMesh` or custom geometry via `ctx.scope.track(...)` so 5× sweeps leak zero GPU buffers.
3. **Hold After Final Impact (`R1`)**: Keep ≥ 1.6s of settled hold after the last slab lands so the audience reads the thesis punchline calmly.
