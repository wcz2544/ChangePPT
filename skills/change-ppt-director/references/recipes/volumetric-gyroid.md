---
name: volumetric-gyroid
category: signature-glsl
energy: medium-to-high
duration: 3.5-5.5s
source: examples/acceptance-gallery/scenes/shader-lab.ts
benchmark: gallery.html (Full-Viewport High-Frequency Micro-Detail)
---

# Volumetric Gyroid Raymarch (Full-Screen GLSL Escape Hatch)

Full-viewport procedural GLSL 3D raymarching (`sdGyroid` minimal surface, 24–32 steps) delivering continuous mathematical micro-detail across every pixel at native DPR — zero geometry poly-count limits and unmistakable visual polish.

## Visual Feel & Key Parameters
- **Best Role**: Abstract technical elegance, AI latent space, neural topology, or optical physics centerpiece.
- **Typography Pairing**: Monumental centered `display` (`72–84px`) + crisp `body` subtitle (`26–30px`) over a subtly darkened vignette center so copy reads effortlessly over the luminous volumetric fold.
- **PostFX**: `toneMap: 'agx'`, `bloomStrength: 0.28–0.36`, `vignette: 0.42`, `chromaticAberration: 0.002`.

## Real Production Gotchas
1. **Windows ANGLE GLSL Safety (`P3`)**: Never write `pow(signedExpr, 2.0)` — use explicit `x * x` or `pow(max(0.0, x), p)`, clamp `dot(N, V)` to `[0.0, 1.0]`, and avoid reserved variable name `active`.
2. **Never Double-Tone-Map**: Cinema PostFX already runs AgX; output crisp linear HDR radiance directly (`0.02..2.4`) without an extra `col / (1.0 + col)` Reinhard divide, or deep sapphire/gold contrast will flatten into muddy grey.
3. **Center Contrast Guard (`Q3`)**: Deepen cavity shadows and add a smooth radial center vignette inside the fragment shader so `>= 72px` white display and `>= 22px` eyebrow glyphs pop cleanly at 480px.
