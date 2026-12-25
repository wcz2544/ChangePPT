# ChangePPT Aesthetic Rules (Immutable Numbered Case Law)

Every ChangePPT deck is graded against these 24 numbered rules. They are grounded in real production failures and anchored to the visual benchmark of `examples/acceptance-gallery/dist/gallery.html` (razor-sharp typography, multi-layered optical centerpieces, high-frequency micro-detail, and strong figure-ground contrast).

---

## L · LookDev & Anti-Plastic (`L1–L5`)

- **L1 · Zero Raw Wireframe Grids or Flat Plastic Blocks**
  - *Rule*: Never use `new THREE.GridHelper(...)` (compiler emits `W_RAW_GRID_HELPER`) or flat untextured `MeshStandardMaterial` + sharp `BoxGeometry` stacks as hero props. Use `createPhysicalGround()`, `createCinemaMaterial()`, and `createRoundedBoxGeometry()`.
  - *Precedent*: Early decks looked like a default Three.js sandbox until procedural normal/roughness maps + beveled edges + PMREM IBL replaced flat meshes.
  - *Self-Check*: Do beveled edges catch subtle IBL highlights and sit grounded with soft SSAO contact shadows?

- **L2 · Multi-Layered Sculptural Centerpieces (`gallery.html` Benchmark)**
  - *Rule*: Never leave a hero 3D focal point as a single bare primitive. Layer at least 3 optical strata: e.g. clearcoat/machined outer shell + crisp `EdgesGeometry` wireframe accent or warm incandescent inner core + contrasting secondary framing rings/orbiters + soft bokeh stardust or architectural backdrop.
  - *Precedent*: `examples/acceptance-gallery/scenes/intro.ts` reads noticeably sharper and richer than single-mesh slides because layered specular + edge highlights + warm core create real optical depth.
  - *Self-Check*: Does the hero object still look sculpted and intricate at 1920×1080 full-screen?

- **L3 · Continuous Optical Micro-Detail & Perceived Sharpness**
  - *Rule*: Avoid sterile flat-color voids. Fill negative space with restrained high-frequency depth — procedural micro-surface PBR, atmospheric sky domes (`createAtmosphericSky`), volumetric GLSL raymarching (`shader-lab.ts`), soft radial bokeh sprites, or layered horizon fog.
  - *Precedent*: Flat solid hex backgrounds make presentations feel low-effort and low-resolution even at 4K.
  - *Self-Check*: Does the background have smooth tonal gradients and subtle depth without fighting the foreground text?

- **L4 · Selective HDR & Natural AgX Rolloff**
  - *Rule*: Keep default `toneMap: 'agx'` and reserve emissive HDR bloom for small sculptural accents (cores, lantern flames, rim hairlines). Never wash large surfaces in neon `MeshBasicMaterial` > 1.8 intensity.
  - *Precedent*: Over-bloomed neon fills bleed halation over typography and turn colors chalky.
  - *Self-Check*: Are highlights crisp and golden/luminous rather than clipped white blobs?

- **L5 · Atmospheric Act Breathing**
  - *Rule*: Alternate bright architectural worlds (`daylight`, `overcast`, `studio`) with dusk (`twilight`) and nocturnal (`cosmos`, `crimson`) scenes across acts. Never lock a multi-scene deck inside one uniform dark void.
  - *Precedent*: Consecutive dark navy slides blur together into visual fatigue by scene 4.
  - *Self-Check*: On `*-contact-sheet.png`, do consecutive tiles clearly shift color temperature and value key?

---

## Q · Clarity, Framing & Readability (`Q1–Q7`)

- **Q1 · 480px Back-of-Room Readability Floor**
  - *Rule*: Keep `display >= 48px` and `body >= 24px` (compiler warns `W_SMALL_READABLE_FONT`; only `mono` eyebrows/page indices may go smaller). Inspect `*-480px-preview.png` so every headline and body line remains legible in a 480px small window or from the back of a lecture hall.
  - *Precedent*: 18–20px body copy looked crisp on a 27" monitor at 100% but dissolved into unreadable grey fuzz at 480px.
  - *Self-Check*: Can you read every headline and subtitle effortlessly on `*-480px-preview.png` without zooming in?

- **Q2 · Editorial Asymmetry & ≥ 30% Breathing Space**
  - *Rule*: Separate the typography zone cleanly from the 3D hero (e.g. left editorial column `x ≈ 128..148` + right sculptural hero, or centered monumental display over balanced symmetry). Preserve ≥ 30% uncluttered negative space.
  - *Precedent*: Placing copy directly across high-contrast 3D silhouettes muddles both text and sculpture.
  - *Self-Check*: Does the eye immediately know where to read first and where to look second?

- **Q3 · Contrast Scrim Discipline**
  - *Rule*: Never float pale text over bright skies, sunlit horizons, bloom peaks, or bright divider handles. Add a subtle translucent dark/frosted scrim or switch to dark ink (`#0f172a` / `#1e293b`) on daylight worlds.
  - *Precedent*: White captions over a warm sunset horizon failed legibility until a soft bottom scrim / ink switch was added.
  - *Self-Check*: Is every glyph backed by ≥ 4.5:1 visual contrast across the entire beat animation?

- **Q4 · Safe-Zone & Bilingual (`zh` / `en`) Symmetry**
  - *Rule*: Keep all text inside `1920×1080` safe bounds (`x: 96..1824`, `y: 72..996`) with conservative `maxWidth`. Verify **both** `zh` and `en` produce zero overflow, zero clipping, and balanced line breaks.
  - *Precedent*: Concise Chinese fit on 1 line while its English translation wrapped to 3 lines and collided with the lower figure.
  - *Self-Check*: Are `textOverflowCount === 0` and `textClippedCount === 0` in both locales?

- **Q5 · Purposeful, Calm Camera Staging**
  - *Rule*: Give every scene intentional perspective and gentle parallax/push-in motion. Never leave a dead static orthographic-feeling frame, and never spin the camera fast enough to induce motion sickness.
  - *Self-Check*: Does camera movement guide attention toward the thesis rather than distract from it?

- **Q6 · One Idea & Spoken Copy Budget**
  - *Rule*: Maximum 1 core idea per scene. Headline ≤ 12 Chinese chars / ≤ 7 English words; subtitle ≤ 24 Chinese chars / ≤ 14 English words. Move explanations into spoken `notes: { zh, en }`.
  - *Self-Check*: Can a viewer grasp the entire slide in < 2 seconds?

- **Q7 · Seamless Transition Endpoints**
  - *Rule*: Hold key scene copy at steady full opacity at `tick = 0` (Scene B start) and `endTick` (Scene A end) so exit transitions pass `p = 0` and `p = 1` continuity (`MAE < 5.5`) without popping.
  - *Self-Check*: Does `all_transitions_verified` pass every transition at `p = 0, 0.25, 0.5, 0.75, 1.0`?

---

## R · Rhythm & Beat Pacing (`R1–R4`)

- **R1 · Hold-First Breathing Budget**
  - *Rule*: Reserve ≥ 50% of each scene's duration for settled `holdTicks` (`1.2–4.0s`) after crisp `enterTicks` (`0.5–2.6s`). Let the visual settle before asking the audience to process the next move.
  - *Self-Check*: Does the room have time to breathe and read on every beat?

- **R2 · Energy Alternation**
  - *Rule*: Never chain 3+ High-energy scenes back-to-back without a Low/Medium breathing valley (`references/energy-arcs.md`).
  - *Self-Check*: Does the storyboard energy curve visibly rise, peak, breathe, and resolve?

- **R3 · Semantic Transitions, Zero Gimmick Spam**
  - *Rule*: Every cut matches narrative causality (`fold` = chapter turn, `tear` = breaking convention, `daybreak` = breakthrough, `wash` = reset, `depth-dissolve` = architectural continuity). Use any dramatic showstopper (`tear`, `slam`, `flaps`, `daybreak`) at most once per deck.
  - *Self-Check*: Could you justify every exit transition in one plain sentence?

- **R4 · Pure Deterministic `sample(frame)`**
  - *Rule*: Compute all transforms/shaders purely from `frame.tick` / `frame.sceneTimeSec` / fixed-step deterministic simulation. Forward scrub, backward scrub, and random jumps must render pixel-identical frames.
  - *Self-Check*: Does `domino_120hz_replay_determinism` pass (`MAE < 0.05`) when fixed-step physics is used?

---

## S · Sound Discipline (`S1–S4`)

- **S1 · Anti-Machine-Gun Foley**
  - *Rule*: Never loop identical bare foley hits. For multi-hit cascades (`domino`, `tick`, `type`, `paper`), declare `audio.burst: { count, intervalSec, gainDecay, pitchSpreadCents }` so the engine applies deterministic micro-detune, stepped gain taper, and automatic `< 0.055s` convergence into a sculpted `whoosh`.
  - *Precedent*: Unvaried rapid `tick`/`domino` triggers sounded metallic and robotic like a toy machine gun.
  - *Self-Check*: Do multi-hit cues sound organic and tapered?

- **S2 · Restrained Mastering Gain Hierarchy**
  - *Rule*: Keep `bed` at `0.10–0.18`, `foley` at `0.24–0.46`, `synth` at `0.22–0.36`. Enforce clean offline audio QA (`allFinite=true`, `peak <= 0.99`, `activeRMS > -60 dBFS`, `silenceRMS < -60 dBFS`).
  - *Self-Check*: Does `offline_audio_qa_48khz` pass with zero clipping?

- **S3 · Intentional Silence Before the Turn**
  - *Rule*: Drop or thin the ambient `bed` right before the pivot or finale so the emotional release lands with contrast.
  - *Self-Check*: Is there at least one quiet acoustic valley in the deck?

- **S4 · 100% Procedural Offline Audio**
  - *Rule*: Never import external `.mp3`/`.wav` files or external URLs. Synthesize everything through `@changeppt/core`'s 48 kHz procedural bank.

---

## P · Spatial Diversity & Engineering Hygiene (`P1–P4`)

- **P1 · Max 1 Hero Use Per Primitive / Spatial Metaphor**
  - *Rule*: Never use the same built-in primitive (e.g., `exponential-tower` or `lantern-field`) as the hero of two scenes in one deck, and never repeat the same visual composition back-to-back.
  - *Self-Check*: Does every scene own a distinct silhouette on `*-contact-sheet.png`?

- **P2 · Zero GPU Resource Leaks**
  - *Rule*: Track every Three.js `Geometry`, `Material`, `Texture`, `InstancedMesh`, and `RenderTarget` via `ctx.scope.track(...)` (or `ctx.scope.useShared(...)`).
  - *Precedent*: Untracked `InstancedMesh` buffers leaked across the 5× sweep QA check.
  - *Self-Check*: Does `sliding_window_3_scenes_5x_sweep_no_leak` pass (`Δ geometries <= 2`, `Δ textures <= 2`)?

- **P3 · WebGL 2 / Windows ANGLE GLSL Safety**
  - *Rule*: Never write `pow(signedExpr, 2.0)` (use `x * x` or `pow(max(0.0, x), p)`), never name a variable `active` (reserved GLSL keyword), and clamp `dot(N, V)` to `[0.0, 1.0]`.
  - *Precedent*: D3D11 ANGLE rejected `pow(signed, 2.0)` and `active` identifiers with silent black frames or shader errors.
  - *Self-Check*: Does `zero_shader_errors` pass on Chrome D3D11?

- **P4 · Offline Single-File & Static AST Budget**
  - *Rule*: Keep all `text: {}` strings statically analyzable, final `.html` `<= 2.2 MiB` target (`<= 5,000,000 B` hard ceiling), and zero external network requests.

---

## Clean-Context Independent Final Review Contract

After `changeppt qa --full` passes, launch a **brand-new clean-context reviewer subagent** that has **ZERO** memory of authoring excuses. Pass it ONLY:
1. `*-contact-sheet.png`
2. `*-480px-preview.png`
3. Key full-resolution scene PNGs (`*-scene-*.png`)
4. The deck's storyboard markdown
5. This file (`references/aesthetic-rules.md`)

The reviewer MUST return a strict structured scorecard covering every applicable rule:
```text
L1 ✓ | L2 ✓ | L3 ✗(scene-03:hold — flat dark backdrop lacks atmospheric depth; add createAtmosphericSky or subtle bokeh) | ...
Q1 ✓ | Q2 ✓ | ...
R1 ✓ | ...
S1 ✓ | ...
P1 ✓ | ...

Gallery Benchmark Verdict (vs gallery.html): PASS / FAIL
- Sharpness & typography legibility (480px + 1280px): ...
- Optical micro-detail & multi-layered centerpiece craft: ...
- Required fixes before release (if any): ...
```
If ANY rule is marked `✗` or the Gallery Benchmark Verdict is `FAIL`, repair those exact scenes, rebuild, re-run `--full` QA, and re-verify before delivery.
