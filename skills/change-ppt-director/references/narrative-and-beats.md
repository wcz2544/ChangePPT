# Narrative Arc & Beat Sheet Craft

## 1. Anti-Boring Spine
Every great presentation follows tension, not bullet lists:
1. **Hook (Scene 1)**: Disrupt expectations visually (e.g., `corporate-takeover`, stark scale contrast, or a provocative question).
2. **Setup & Stakes (Scenes 2–3)**: Name the hidden gap or assumption cleanly.
3. **Escalation (Middle)**: Climb through physical metaphors — comparison (`split-comparator`), growth (`exponential-tower`), chain reaction (`domino-cascade`), scale (`swarm-field` / `divergence-rig`).
4. **Turn / Reveal**: Quiet down, drop the noise, shift color temperature (cold blue → warm gold) and transition (`daybreak`, `line`, `tear`).
5. **Resolution (Finale)**: One unforgettable sentence + lingering visual horizon + warm acoustic tail.

## 2. Spoken Bilingual Copy Rules
- **One idea per scene.** If you want three bullets, build three beats or split into two scenes.
- **Headline budget**: ≤ 12 Chinese characters or ≤ 7 English words.
- **Subtitle budget**: ≤ 24 Chinese characters or ≤ 14 English words.
- **Presenter notes (`notes: { zh, en }`)**: Write natural spoken delivery, pauses, and transition cues ("停顿一秒再翻页").
- **Equal rhythm across locales**: Test both `?locale=zh` and `?locale=en` so neither overflows `maxWidth`.

## 3. Beat Timing at 48 kHz (`secToTicks`)
| Beat Role | `enterTicks` | `holdTicks` | Purpose |
|---|---:|---:|---|
| Punchy reveal / question | `0.5–0.8 s` | `1.4–2.2 s` | Fast lock-in, immediate curiosity |
| Complex 3D primitive / simulation | `2.2–3.6 s` | `1.4–2.0 s` | Let physics/camera complete its arc |
| Turn / emotional silence | `0.8–1.2 s` | `2.5–3.8 s` | Give the room space to absorb |
| Finale | `0.7–1.2 s` | `3.0–4.5 s` | Clean lingering breath |

## 4. Thematic Page Labels
Override `beat.page` to reinforce narrative progression silently:
- Linear → exponential surprise: `"1"`, `"2"`, `"4"`, `"8"`, `"16"`, `"1024"`
- Fibonacci build: `"1"`, `"1"`, `"2"`, `"3"`, `"5"`, `"8"`, `"13"`
- Scale/horizon talks: `"10m"`, `"384k"`, `"4.2ly"`, `"∞"`
