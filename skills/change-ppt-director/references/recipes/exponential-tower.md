---
name: exponential-tower
category: primitive
energy: high
duration: 3.8-5.5s
source: packages/core/src/primitives/exponential-tower.ts
example: examples/acceptance-gallery/scenes/tower.ts
---

# Exponential Tower (`createExponentialTower`)

Dramatic vertical scale escalation using beveled architectural columns (`createRoundedBoxGeometry` + `createCinemaMaterial`) that climb exponentially while the camera cranes upward to convey orders-of-magnitude shock.

## Visual Feel & Key Parameters
- **Best Role**: Escalation / Proof peak — making `2^30`, compounding growth, or latency/cost cliffs physically visceral.
- **Environment**: `studio` or `twilight` with `createPhysicalGround` so towering columns cast grounded SSAO contact shadows.
- **Audio Pairing**: `low` bed + `domino` or `tick` `audio.burst` during climb + `riser` or `sub` synth on climax.

## Real Production Gotchas
1. **Readability During Crane Pullback (`Q2`)**: Anchor headline + numeric `counter` in a clean left/upper editorial lane (`x: 120..144`) so rising columns on the right never collide with typography.
2. **No Toy Plastic Blocks (`L1`)**: Keep beveled profiles and metallic/anodized micro-roughness so tall vertical faces catch directional rim highlights instead of looking like flat colored rectangles.
3. **Counter `extraChars`**: If your live exponential counter displays units like `×`, `^`, `km`, or `∞`, ensure they are in `format.suffix` or `format.extraChars` for WOFF2 closure.
