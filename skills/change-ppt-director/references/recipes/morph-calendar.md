---
name: morph-calendar
category: primitive
energy: medium
duration: 3.5-5.0s
source: packages/core/src/primitives/morph-calendar.ts
example: examples/acceptance-gallery/scenes/calendar.ts
---

# Morph Calendar (`createMorphCalendar`)

Physical grid of sculpted day/month tiles that bends, ripples, or compresses in 3D space to visualize time compression, long-horizon deadlines, or schedule distortion.

## Visual Feel & Key Parameters
- **Best Role**: Time-horizon storytelling ("what used to take a year now takes a week"), roadmaps without boring Gantt bars.
- **Environment**: `daylight` or `overcast` (warm architectural paper/ceramic look) — great bright breather between dark scenes (`L5`).
- **Audio Pairing**: `flaps` exit transition + `tick` or `paper` `audio.burst` (`intervalSec: 0.09`).

## Real Production Gotchas
1. **Dark Ink on Daylight Paper (`Q3`)**: When pairing `morph-calendar` with `daylight`/`overcast`, use high-contrast dark slate typography (`#0f172a` / `#334155`) instead of pale white text.
2. **Avoid Tiny Tile Clutter (`Q1`)**: Keep the calendar sculpture as a tactile 3D metaphor rather than cramming unreadable micro-labels onto individual tiles; put the readable takeaway in a crisp `>= 56px` headline.
3. **Steady Transition Endpoints (`Q7`)**: Freeze the morph curve smoothly before `endTick` so `flaps` or `fold` captures a clean seam (`MAE < 5.5`).
