# Storyboard & Beat Sheet — `<Deck Title>`

- **Autonomy Mode**: `Full Autonomy` (director executes end-to-end) | `Co-Creation Checkpoints` (pause after storyboard & first scene for feedback)
- **Duration Skeleton**: `3-min Pitch (5–7)` | `10-min Talk (9–12)` | `15–20 min Keynote (13–16)` *(see `references/energy-arcs.md`)*
- **Core Thesis (1 sentence)**: ...
- **Audience & Emotional Arc**: Hook → Tension → Escalation → Turn → Resolution
- **Page Number Motif**: e.g. Fibonacci (`1, 2, 3, 5, 8`), Exponential (`1, 2, 4, 8, 16`), or Scale (`10m, 384k, ∞`)
- **Sound Arc**: e.g. `room` → `strings` → `low` → *(quiet valley)* → `choir`

## Deck Look & Motion Tokens
*Derive directly from the topic's Energy × Tone axes before writing scene code.*

| Token | Choice | Rationale |
|---|---|---|
| **Primary / Contrast Environments** | e.g. `studio` + `daylight` + `twilight` + `cosmos` | Prevent monochrome dark-void fatigue (`L5`) |
| **Material Family** | e.g. `obsidian` + `brushed-metal` + `ceramic` (`createCinemaMaterial`) | Consistent physical craft (`L1`) |
| **Primary / Accent Color Temp** | e.g. Deep slate `#0b1222` / Warm gold `#f5c97a` / Cyan `#38bdf8` | Clear figure-ground contrast (`Q3`) |
| **Dominant Motion Easing & Overshoot** | e.g. `easeOutExpo` / `easeInOutCubic` (overshoot `<= 6%`) | Disciplined physical inertia (`Q5`) |
| **PostFX Baseline** | `toneMap: 'agx'`, `bloomStrength: 0.24`, `aoStrength: 0.45`, `grain: 0.02` | Crisp AgX highlights, zero neon mud (`L4`) |
| **Typography Scale Floor** | `display >= 56–78px`, `body >= 26–32px`, `mono >= 16px` | 480px & back-of-room legibility (`Q1`) |

## Scene-by-Scene Beat Sheet

| # | Scene ID | Page | Energy | Environment | Spatial Metaphor / Recipe Card | Headline (ZH / EN) | Beats (`enter / hold`) | Exit Transition | Audio Bed / Key SFX (`burst`?) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `hook` | `1` | H | `overcast` | `recipes/corporate-takeover.md` | ... | `0.6/1.4`, `1.8/1.8` | `tear` | `room` / `type` (`burst`) |
| 2 | `centerpiece` | `2` | L | `cosmos` | `recipes/optical-centerpiece.md` | ... | `1.0/2.6` | `portal-in` | `strings` / `pad` |
| 3 | `compare` | `3` | M | `daylight` | `recipes/split-comparator.md` | ... | `1.4/2.4` | `wash` | `air` / `water` |
| 4 | `finale` | `∞` | L | `twilight` | `recipes/lantern-field.md` | ... | `1.0/3.4` | — | `choir` / `shimmer` |
