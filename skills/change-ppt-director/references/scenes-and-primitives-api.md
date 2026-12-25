# Scenes, Primitives & Custom GLSL API

## 1. Co-located `defineScene` Contract
Every scene lives in one self-contained `.ts` file exporting `default defineScene(spec, (ctx) => ({ sample(frame), dispose?, resize? }))`.

- **`ctx.root`**: `THREE.Scene` — attach lights, meshes, instanced fields, sky domes.
- **`ctx.camera`**: `THREE.PerspectiveCamera` — update aspect-aware positions deterministically in `sample(frame)`.
- **`ctx.scope`**: Track **every** GPU resource (`Geometry`, `Material`, `Texture`, `RenderTarget`) with `ctx.scope.track(res)` so sliding-window unmounting frees memory cleanly (`0` leaks).
- **`ctx.text(id)`**: Strongly typed handle returning `.show(opts)`, `.variant(key, opts)`, `.counter(val, opts)`, `.hide()`.
- **`ctx.audio`**: Imperative 48 kHz procedural sound API (`playFoley`, `playSynth`, `setBed`, `unlock`, `setMuted`, `isMuted`).
- **`ctx.gfx`**: Renderer info, `setCustomStageRenderer(hook)` for multi-FBO scenes, `setPostFX(overrides)` for dynamic grading, `applyEnvironment(preset, intensity?, targetScene?)` for procedural HDR IBL on main or secondary scenes.
- **`ctx.input`**: Live pointer state (`pointerX`, `pointerY`, `pointerDown`, `keys`).

## 1.5. Universal LookDev Toolkit (`@changeppt/core` & `@changeppt/core/lookdev`)
Every `defineScene({ environment?: 'studio' | 'daylight' | 'twilight' | 'overcast' | 'cosmos' | 'crimson' | 'none', environmentIntensity?: number })` automatically attaches a cached procedural HDR `PMREM` environment (`'studio'` by default) + depth-aware SSAO + AgX tone mapping + progressive multi-level upsampled Bloom.
- `createCinemaMaterial(ctx.scope, preset, opts?)` — `preset`: `'concrete' | 'brushed-metal' | 'matte-paper' | 'ceramic' | 'obsidian' | 'anodized' | 'frosted-glass'` (cached 256×256 tileable normal + roughness maps, zero external textures).
- `createRoundedBoxGeometry(w, h, d, radius?, segments?)` — smooth beveled 3D boxes with proportional box-projected UVs catching crisp IBL edge highlights.
- `createPhysicalGround(ctx.scope, opts?)` — procedural concrete/obsidian shadow-receiving ground with restrained `fwidth()` hairlines (replaces `THREE.GridHelper`).
- `createAtmosphericSky(ctx.scope, opts?)` — physical Rayleigh/Mie sky dome (`'daylight' | 'dawn' | 'dusk' | 'overcast' | 'moonlit' | 'stratosphere' | 'studio-dark'`) with `sky.fogColor` and `sky.update(timeSec, altitudeBlend?)`.

## 2. All 8 Built-in Primitives (`@changeppt/core/primitives/*`) & Key Options
| Primitive Import | Factory | Key Options | Narrative Use |
|---|---|---|---|
| `corporate-takeover` | `createCorporateTakeover(ctx, opts)` | `{ accentColor?, boringTitle?, takeoverTitle? }` | Plain slide → Figma selection box → grapheme rewrite → shatter |
| `split-comparator` | `createSplitComparator(ctx, opts)` | `{ worldLeft, worldRight, cameraLeft, cameraRight, environmentLeft?, environmentRight?, initialSplit?, minSplit?, maxSplit?, dividerColor?, onUpdateWorlds? }` | Dual-FBO pointer-draggable A/B 3D world comparison (auto-IBL on both worlds) |
| `exponential-tower` | `createExponentialTower(ctx, opts)` | `{ count?, base?, lowColor?, highColor?, maxHeight? }` | Linear baseline vs towering exponential monoliths + camera climb |
| `domino-cascade` | `createDominoCascade(ctx, opts)` | `{ count?, scaleRatio?, triggerDelayTicks? }` | 120 Hz fixed-step deterministic toppling dominoes (1.5× scale) |
| `swarm-field` | `createSwarmField(ctx, opts)` | `{ count?, maxCounter?, colors? }` | GPU-instanced multi-thousand agent formations + counter driver |
| `morph-calendar` | `createMorphCalendar(ctx, opts)` | `{ days?, cols?, weightPower? }` | 365-cell 3D grid morphing proportionally to nonlinear weights |
| `lantern-field` | `createLanternField(ctx, opts)` | `{ count? }` | Single lantern → glowing paper lanterns → volumetric sunrise reveal |
| `divergence-rig` | `createDivergenceRig(ctx, opts)` | `{ angleDeg?, rayColorA?, rayColorB? }` | 1° angular divergence logarithmic zoom (10 m → Moon → star) |

## 3. Choreography Helpers (`@changeppt/core/primitives/choreography`)
Import pure deterministic math helpers instead of rewriting easings:
- `clamp01(x)`, `lerp(a, b, t)`, `smoothstep(edge0, edge1, x)`, `invLerp(a, b, v)`
- `easeOutCubic(t)`, `easeInOutCubic(t)`, `easeOutQuart(t)`, `easeInOutQuart(t)`, `easeOutQuint(t)`, `easeOutExpo(t)`, `easeOutBack(t)`
- `createFixedStepRunner(stepTicks, simFn)` for deterministic 120 Hz (`400 ticks/step`) replay

## 4. Custom Three.js + GLSL Escape Hatch
Any scene can mount custom `THREE.ShaderMaterial` raymarchers, particle systems, or procedural geometry straight into the HDR `Stage_Linear` pipeline. Always:
- Track **every** `Geometry`, `Material`, `Texture`, `RenderTarget`, AND **`THREE.InstancedMesh`** via `ctx.scope.track(...)`.
- Avoid GLSL ES 3.00 undefined `pow(signed, 2.0)` — always square explicitly (`float d = ...; d * d`).
- Note: scenes registering `setCustomStageRenderer` do not write hardware depth for `depth-dissolve`; the player falls back safely to `fade` if paired together.
- Drive animation exclusively from `frame.sceneTimeSec` / `frame.beatProgress` — **never** `Date.now()`, `performance.now()`, or `Math.random()`.
- Use seeded deterministic PRNGs for procedural placement.
- Keep `sample(frame)` idempotent across forward, backward, and random seeks.
