---
name: machined-gears-loop
category: signature-lookdev
energy: medium
duration: 3.5-5.0s
source: examples/flagship/scenes/04-closed-loop.ts
---

# Machined Gears & Feedback Loop (Precision Mechanical Rig)

Interlocking beveled metallic gears and precision orbital rings crafted with `createCinemaMaterial('brushed-metal' | 'anodized')` and `ExtrudeGeometry` — turns abstract "feedback loops / flywheels / pipelines" into tactile horological hardware.

## Visual Feel & Key Parameters
- **Best Role**: Explaining closed loops, compounding engineering systems, CI/CD flywheels, or iterative refinement.
- **Environment**: `studio` or `daylight` so brushed-metal bevels gleam with real IBL studio softbox reflections.
- **Audio Pairing**: `hum` or `room` bed + restrained `tick` `audio.burst` (`intervalSec: 0.14`, `pitchSpreadCents: 25`) + `fold` or `depth-dissolve` exit.

## Real Production Gotchas
1. **Exact Tooth-Ratio & Clearance**: Space gear centers at `pitchR1 + pitchR2 + 0.06` and rotate at exact inverse tooth ratios (`angleB = -angleA * (teethA / teethB) + phaseOffset`) driven from `frame.sceneTimeSec` so teeth never visually clip; seat gears cleanly above plinths (`bottomY > plinthTop + 0.15`).
2. **`ExtrudeGeometry` UV Scaling for CNC Metal**: `ExtrudeGeometry` assigns world-unit UVs, so default `createCinemaMaterial('brushed-metal')` (`normalScale: 0.35`) can look like coarse wood grain! Set `repeat: [6, 6]`, `normalScale: 0.08`, `roughness: 0.20`, `metalness: 0.94`, `envMapIntensity: 1.8` for crisp machined steel/brass bevels.
3. **Grounded Contact Shadows**: Pair directional shadow maps with a subtle soft radial contact-shadow disc flush on the ground under the pedestal so architectural hardware always looks physically seated.
