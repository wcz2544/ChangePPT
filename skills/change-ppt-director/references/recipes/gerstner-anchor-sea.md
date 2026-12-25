---
name: gerstner-anchor-sea
category: signature-glsl
energy: medium
duration: 4.0-5.5s
source: examples/flagship/scenes/03-anchor-sea.ts
---

# Gerstner Anchor Sea (Custom Ocean Shader + Architectural Horizon)

Custom vertex/fragment Gerstner wave ocean paired with an anchored focal beacon and layered twilight atmospheric sky — creates instant cinema scale and quiet dramatic tension.

## Visual Feel & Key Parameters
- **Best Role**: Metaphors for uncertainty, navigation, drift vs. anchors, or vast unexplored waters.
- **Environment**: `twilight` or `cosmos` with low golden/cyan horizon rim light catching wave crests.
- **Audio Pairing**: `air` or `low` bed + subtle `water` or `wind` foley on beat entry + `wash` exit transition.

## Real Production Gotchas
1. **Horizon Specular Glare vs. Copy (`Q3`)**: Place display typography in the calm upper sky dome (`y: 120..260`) where tonal gradients are smooth, away from bright glinting wave crests.
2. **Analytical Wave Normals (`P3`)**: Compute wave normals smoothly in the shader without `pow(negative, p)` and keep Fresnel clamped (`clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0)`).
3. **Deterministic Phase (`R4`)**: Drive wave phases strictly from `frame.sceneTimeSec` so scrubbing backward/forward matches pixel-for-pixel.
