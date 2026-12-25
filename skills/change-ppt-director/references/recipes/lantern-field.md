---
name: lantern-field
category: primitive
energy: low
duration: 4.0-6.0s
source: packages/core/src/primitives/lantern-field.ts
example: examples/acceptance-gallery/scenes/lanterns.ts
---

# Lantern Field (`createLanternField`)

Warm floating paper/glass lanterns drifting gently over a deep twilight/nocturnal horizon — an emotional sanctuary built for pauses, human reflection, and unforgettable finales.

## Visual Feel & Key Parameters
- **Best Role**: Quiet Act III/IV resolution, human-meaning turn, or closing "Any Questions?" horizon.
- **Environment**: `twilight` or `cosmos` with warm amber emissive cores + soft AgX halation (`bloomStrength: 0.28–0.36`).
- **Audio Pairing**: `choir` or `warm` bed (`0.14`) + sparse `bell` synth (`notes: [62, 69, 74]`, `arpeggioSec: 0.16`) + `shimmer`.

## Real Production Gotchas
1. **Protect Finale Copy From Lantern Bloom (`L4/Q3`)**: Keep lantern drift lanes below or flanking the headline so glowing cores never pass directly behind white serif glyphs.
2. **Earn the Quiet Hold (`R1`)**: Give finale beats `holdSec: 3.0–4.5` so the floating lanterns and hall reverb tail linger unhurriedly.
3. **Never Over-Bloom**: Keep `bloomStrength <= 0.38` under AgX so warm lantern cores keep golden-amber gradients instead of clipping to flat white circles.
