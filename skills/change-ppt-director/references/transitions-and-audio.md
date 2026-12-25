# Physical Transitions & Procedural 48 kHz Audio

## 1. All 11 Built-in Transitions
Set on `exit: { transition: '<id>', durationSec: <s?> }`. CLI auto-registers only the transitions your deck imports/uses (zero dead weight).

| Transition ID | Depth | Physical Feel & Best Narrative Use |
|---|---|---|
| `fade` | none | Calm cinema cross-dissolve (opening → setup, quiet reflection) |
| `portal-in` | none | Radial zoom dive into the next world (entering a concept/system) |
| `portal-out` | none | Pullback zoom reveal (zooming out to bigger picture) |
| `fold` | none | 3D origami paper fold with directional shadows (turning a chapter) |
| `wash` | none | Ocean wave sweep over glass with draining trails (reset / contrast) |
| `flaps` | none | 3D departure-board split-flap cascade (data, time, schedules) |
| `slam` | none | Heavy impact slam + radial dust ring (sudden consequence / shock) |
| `daybreak` | none | Golden dawn overexposure bloom sweep (epiphany / breakthrough) |
| `line` | none | 1D vertical scanline stretch & string snap (distillation / focus) |
| `tear` | none | Fibrous torn paper with white core bevel & confetti (rebellion / turn) |
| `depth-dissolve` | both | Hardware depth-buffer volumetric dissolve between 3D architectures |

**Endpoint Continuity Rule (`Q7`)**: Hold key text at steady full opacity at `tick = 0` (entering scene B) and `endTick` (exiting scene A) so `p=0` and `p=1` transitions blend seamlessly (`MAE < 5.5`) without popping. Cap dramatic showstoppers (`tear`, `slam`, `flaps`, `daybreak`) at 1 use per deck (`R3`).

## 2. Procedural 48 kHz Web Audio (ZERO External Audio Files)
Declare cues directly in `scene.audio[]`. All sound is synthesized procedurally in frame-sliced coroutines through a mastering bus (`dry + ir.hall 4.6s + ir.room 0.55s → compressor → 2× soft-clip → master gain`).

### Families & Instruments
- **`bed`** (continuous crossfading stereo loop per scene):
  `hum`, `room`, `strings`, `organ`, `choir`, `air`, `warm`, `low`
- **`foley`** (tactile SFX on beat or transition):
  `type`, `delete`, `select`, `paper`, `whoosh`, `water`, `wind`, `creak`, `domino`, `thud`, `boom`, `snap`, `tick`, `shimmer`, `riser`
- **`synth`** (FM/additive pitched instruments with `note` or chord `notes[]` + `arpeggioSec`, `durationSec`, `reverse`):
  `pad`, `bell`, `marimba`, `keys`, `sub`

### Anti-Machine-Gun Multi-Hit Bursts (`audio.burst` — Rule `S1`)
Never fire identical unvaried foley in rapid succession — it sounds mechanical and harsh. Use declarative `burst` on any `foley` cue:
- **Deterministic alternating micro-detune** (`pitchSpreadCents`, default `±35 cents`) + **stepped gain taper** (`gainDecay`, default `0.92^i`) + gentle stereo drift.
- **High-frequency whoosh convergence**: If `count >= 3` and `intervalSec < convergeToWhooshBelowSec` (default `0.055s`), the engine automatically collapses the buzz into a single sculpted `whoosh` (mirrored identically in `OfflineAudioContext` QA).
- Even imperative `ctx.audio.playFoley()` calls repeated within `< 400 ms` receive automatic micro-detune and gain taper.

### Example Cue Sheet
```ts
audio: [
  { id: 'bed', kind: 'bed', instrument: 'strings', gain: 0.14, durationSec: 1.0 },
  {
    id: 'cascade',
    kind: 'foley',
    instrument: 'domino',
    beatId: 'fall',
    gain: 0.42,
    burst: { count: 7, intervalSec: 0.09, gainDecay: 0.91, pitchSpreadCents: 38 },
  },
  { id: 'chord', kind: 'synth', instrument: 'pad', beatId: 'open', notes: [50, 57, 62], gain: 0.3, durationSec: 2.6 },
  { id: 'exit', kind: 'foley', instrument: 'paper', trigger: 'transition', gain: 0.44 },
],
```

### Gain & Silence Discipline (`S2–S3`)
- Keep `bed` gain restrained (`0.10–0.18`), `foley` tactile (`0.24–0.46`), and `synth` warm (`0.22–0.36`).
- Omit `bed` on a quiet pivot scene right before the climax/finale so the arrival lands with emotional contrast (`S3`).
- `OfflineAudioContext` QA enforces `allFinite=true`, `peak <= 0.99`, `activeRmsDbfs > -60`, and `silenceRmsDbfs < -60`.
