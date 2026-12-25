---
name: frosted-scrim-and-cliff
category: signature-lookdev
energy: low-to-medium
duration: 4.0-5.5s
source: examples/flagship/scenes/11-two-worlds.ts
example: examples/flagship/scenes/12-you-are-here.ts
---

# Frosted Scrim & Architectural Horizon Cliff (Daylight Contrast Craft)

Combines crisp daylight/dawn architectural terrain (`createPhysicalGround` + layered sculptural horizon) with a subtle translucent dark/frosted readability scrim (`ShaderMaterial` or tapered edge gradient) so white or dark editorial typography reads with magazine clarity over bright skies.

## Visual Feel & Key Parameters
- **Best Role**: Bright Act III/IV perspective shift ("you are here", standing on the overlook, contrasting bright futures).
- **Environment**: `daylight` or `twilight` with `createAtmosphericSky(...)` and soft horizon mist.
- **Audio Pairing**: `warm` or `choir` bed (`0.14`) + `daybreak` transition into the horizon + `bell` synth chime.

## Real Production Gotchas
1. **Always Guard Text Over Bright Sky (`Q3`)**: Whenever sky luminance exceeds `0.55`, either switch to deep slate ink (`#0f172a`) OR place a soft gradient scrim behind the copy band (zero hard boxy rectangles!).
2. **Frosted Glass Performance**: Use `createCinemaMaterial(ctx.scope, 'frosted-glass', ...)` sparingly (only for 1–2 focal glass planes, since `MeshPhysicalMaterial` compiles slower on D3D11 ANGLE than standard presets).
3. **480px Horizon Check (`Q1`)**: Verify on `*-480px-preview.png` that the horizon silhouette frames the copy rather than cutting horizontally through letters.
