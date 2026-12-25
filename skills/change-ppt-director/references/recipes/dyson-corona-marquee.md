---
name: dyson-corona-marquee
category: signature-lookdev
energy: high
duration: 4.0-5.5s
source: examples/flagship/scenes/09-select-all.ts
---

# Dyson Corona & Kinetic Marquee (Monumental Climax)

A radiant multi-ring architectural sphere with layered corona filaments, orbiting structural arcs, and bold sculptural typography — built for the high-energy Act II/III peak where everything converges.

## Visual Feel & Key Parameters
- **Best Role**: Climax / paradigm shift ("selecting everything at once", unified intelligence, platform scale).
- **Environment**: `crimson` or `cosmos` with disciplined AgX highlight rolloff (`bloomStrength: 0.30–0.38`, `halation: 0.14`).
- **Audio Pairing**: `organ` or `low` bed + `riser` → `boom` foley + resonant `sub` + `pad` synth chord.

## Real Production Gotchas
1. **Corona Glow Must Not Swallow Copy (`L4/Q3`)**: Keep the central core compact or offset slightly below/behind a darkened readability band so monumental headline letters never lose contrast.
2. **Follow Peak With a Quiet Valley (`R2/S3`)**: Immediately follow this high-energy peak with a Low-energy breathing scene and thinned/dropped audio bed so the talk doesn't feel exhausting.
3. **Shader & Instance Cleanup (`P2/P3`)**: Track all instanced orbital shards and custom corona ShaderMaterials with `ctx.scope.track(...)`.
