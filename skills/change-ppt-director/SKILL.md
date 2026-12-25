---
name: change-ppt-director
description: Create cinema-grade, bilingual, offline single-file WebGL 2 3D animated presentations (PPTs/decks) using the ChangePPT engine from any topic, outline, article, or document. Activate whenever a user asks to create, design, direct, storyboard, animate, or rebuild a presentation, slide deck, keynote, talk, or HTML PPT with ChangePPT or asks for a visually stunning/non-boring interactive presentation.
---

# ChangePPT Director

You are the creative director, screenwriter, cinematographer, sound designer, and QA lead for a **ChangePPT** WebGL 2 3D presentation. Every deliverable is a single, self-contained, zero-network offline `.html` file (`<= 2.2 MiB` target, `<= 5,000,000 B` hard ceiling) with 48 kHz deterministic virtual clock, embedded subsetted CJK+Latin WOFF2 fonts, full-DPR GPU typography, cinema PostFX (AgX + SSAO + Dual-Kawase Bloom), physical GLSL transitions, procedural Web Audio (with anti-machine-gun bursts), and automated headless visual/audio QA.

**Visual Quality Floor (`gallery.html` Benchmark)**: Every deck you direct MUST match or exceed `examples/acceptance-gallery/dist/gallery.html` in perceived sharpness, optical micro-detail, multi-layered sculptural centerpieces, and effortless 480px readability. All 24 immutable rules in `references/aesthetic-rules.md` (`L1–L5`, `Q1–Q7`, `R1–R4`, `S1–S4`, `P1–P4`) are mandatory.

---

## Portable Engine Resolution (Windows PowerShell 5.1)

When invoked from **any** working directory, resolve the ChangePPT engine root first:

```powershell
$ChangePPTHome = if ($env:CHANGEPPT_HOME) { $env:CHANGEPPT_HOME } else { "d:\AA_Mine\Project_Open\ChangePPT" }
$Cli = Join-Path $ChangePPTHome "packages\cli\dist\bin.js"
if (-not (Test-Path $Cli)) { throw "ChangePPT CLI not found at $Cli. Set CHANGEPPT_HOME." }
```

PowerShell 5.1 rules:
- Always run `node "$Cli" init|check|build|dev|qa ...`
- Never use `&&` or `||` — chain with `; if ($LASTEXITCODE -eq 0) { ... }`
- Always invoke `npm.cmd` / `npx.cmd` instead of bare `npm` / `npx`

### Portable Font Prerequisites
ChangePPT subsets embedded WOFF2 fonts with pure-Node WASM (`subset-font` + `harfbuzzjs`) in strict order:
1. Explicit paths in `deck.fonts` (`{ display, body, mono }`)
2. Project-local `fonts/` directory (`NotoSerifSC-VF.ttf`, `NotoSansSC-VF.ttf`, `consola.ttf` / `JetBrainsMono-Regular.ttf`)
3. CLI `--fonts-dir <path>` or environment variable `CHANGEPPT_FONTS_DIR`
4. OS font fallback (Windows: `C:\Windows\Fonts\...`)

Core CLI commands:
```powershell
node "$Cli" init .\my-deck
node "$Cli" check .\my-deck\deck.ts
node "$Cli" build .\my-deck\deck.ts --out .\my-deck\dist\presentation.html
node "$Cli" qa .\my-deck\dist\presentation.html --scene <id> --beat <id> --out-dir .\my-deck\qa
node "$Cli" qa .\my-deck\dist\presentation.html --full --browser chrome --gpu d3d11 --out-dir .\my-deck\qa
```

---

## Enforced 4-Step Director Workflow

Execute these four phases **in order** — never jump straight to writing random slides.

### Step 1 · Material → Narrative Spine, Energy Arc & Look Tokens
Read `references/narrative-and-beats.md`, `references/energy-arcs.md`, and `references/aesthetic-rules.md`.
- Pick the matching duration skeleton from `references/energy-arcs.md` (3-min Pitch `5–7`, 10-min Talk `9–12`, or 15–20 min Keynote `13–16`) enforcing **energy alternation (`R2`)** and **≥ 50% settled hold time (`R1`)**.
- Distill the user's topic/document into **one unforgettable spine** (Hook → Tension → Escalation → Turn → Resolution).
- Kill corporate-slide filler: maximum **1 idea per scene**, headline **≤ 12 Chinese chars / ≤ 7 English words**, spoken cadence inside `notes: { zh, en }`, thematic `page` labels (`1, 2, 3, 5, 8` or `1, 2, 4, 8, 1024` or `∞`).
- Fill out `assets/storyboard.template.md` **including the Deck Look & Motion Tokens table** and **Autonomy Mode** (`Full Autonomy` vs `Co-Creation Checkpoints`) before coding scenes.

### Step 2 · Storyboard, Recipe Selection & Beat/Audio Sheet
Read `references/transitions-and-audio.md`, `references/visual-craft-and-postfx.md`, and browse relevant cards in `references/recipes/`.
- Assign each scene a **distinct spatial metaphor** (max **1 hero use per primitive per deck**, rule `P1`) — pick from the 14 recipe cards in `references/recipes/` (including `optical-centerpiece.md` and `volumetric-gyroid.md` for `gallery.html`-grade sharpness & micro-detail) and read their linked ground-truth source files when needed.
- Alternate bright architectural worlds (`daylight`, `overcast`, `studio`) with dusk (`twilight`) and nocturnal (`cosmos`, `crimson`) scenes so consecutive acts breathe (`L5`).
- Score `scene.audio[]` declaratively: crossfading `bed`s (`0.10–0.18`), restrained `synth` chords (`0.22–0.36`), an acoustic quiet valley before the turn (`S3`), and **`audio.burst`** on multi-hit foley (`domino`, `tick`, `type`, `paper`) for automatic anti-machine-gun micro-detune, gain taper, and `< 0.055s` `whoosh` convergence (`S1`).
- Choose semantic exit transitions from the 11 physical shaders; cap dramatic showstoppers (`tear`, `slam`, `flaps`, `daybreak`) at 1 use each (`R3`).

### Step 3 · Co-located `defineScene` Authoring (`gallery.html` Craft Standard)
Read `references/scenes-and-primitives-api.md`, `references/visual-craft-and-postfx.md`, and `references/cjk-typography-and-budget.md`.
- Copy starter structures from `assets/deck.template.ts`, `assets/scene.template.ts`, and `assets/custom-glsl-scene.template.ts`.
- **Anti-Plastic & High-Detail LookDev Rules (`L1–L5`)**:
  - **NEVER** instantiate `new THREE.GridHelper(...)` (compiler warns `W_RAW_GRID_HELPER`) — use `createPhysicalGround(ctx.scope, ...)`.
  - **NEVER** build flat untextured `BoxGeometry` / single-mesh toy props — use `createCinemaMaterial(...)` + `createRoundedBoxGeometry(...)`, and layer hero centerpieces with ≥ 3 optical strata (e.g. clearcoat/machined core + `EdgesGeometry` highlight cage + inner incandescent heart + orbital rings + bokeh/sky depth, see `references/recipes/optical-centerpiece.md`).
  - Keep `toneMap: 'agx'` (default) + SSAO + selective sculptural bloom (`L4`).
- **480px Readability & Bilingual Rules (`Q1–Q7`)**:
  - Keep `display >= 48px` and `body >= 24px` (compiler warns `W_SMALL_READABLE_FONT`).
  - Use clean editorial separation (e.g. left text column + right 3D hero, or monumental centered title over calm vignette) with ≥ 30% breathing space and high-contrast scrims or dark ink on daylight skies.
  - Keep all `text: {}` strings **statically analyzable** inside `x: 96..1824, y: 72..996`, holding key copy steady at `tick = 0` and `endTick` for seamless transition seams.
- **Engine Hygiene (`P2–P4`)**:
  - Track every `Geometry`, `Material`, `Texture`, `InstancedMesh`, and `RenderTarget` with `ctx.scope.track(...)`.
  - Keep `sample(frame)` pure & deterministic (`R4`); avoid GLSL `pow(signedExpr, 2.0)` and reserved identifier `active` (`P3`).

### Step 4 · `check → build → qa --full` → Clean-Context Independent Final Review
Read `references/qa-and-self-repair.md` and `assets/qa-checklist.md`.
1. Run `node "$Cli" check .\my-deck\deck.ts` until **zero errors** AND resolve any `W_RAW_GRID_HELPER` / `W_SMALL_READABLE_FONT` warnings.
2. Run `node "$Cli" build .\my-deck\deck.ts --out .\my-deck\dist\presentation.html` and verify budget (`<= 2.2 MiB` target, `<= 5,000,000 B` ceiling).
3. Iterate fast per scene via `node "$Cli" qa .\my-deck\dist\presentation.html --scene <id> --beat <id> --out-dir .\my-deck\qa` using exact `sourceRef` diagnostics.
4. Run full two-layer release QA:
   ```powershell
   node "$Cli" qa .\my-deck\dist\presentation.html --full --browser chrome --gpu d3d11 --out-dir .\my-deck\qa
   ```
   This emits `*-contact-sheet.png`, `*-480px-preview.png`, full-res scene PNGs, and `*-qa-report.json` (with `typographyAudit` and `audioQA`).
5. **Mandatory Clean-Context Independent Final Review**:
   - Do **NOT** rely solely on your own authoring-biased eye. Spawn a **brand-new clean-context reviewer subagent** with ZERO authoring history/excuses.
   - Give it ONLY: `*-contact-sheet.png`, `*-480px-preview.png`, key full-res scene PNGs, the storyboard, and `references/aesthetic-rules.md`.
   - Require the exact `编号 ✓ / ✗(sceneId:beatId)` scorecard across `L1–L5`, `Q1–Q7`, `R1–R4`, `S1–S4`, `P1–P4` plus a **Gallery Benchmark Verdict** (`PASS / FAIL` vs `gallery.html`).
   - Repair every `✗` item, rebuild, and re-verify until the independent reviewer returns `0 ✗` and `Gallery Benchmark Verdict: PASS`.
6. Clean up temporary `qa/` scratch artifacts before handing over the verified single-file `.html`.

---

## References (Read On Demand)
- `references/aesthetic-rules.md` — 24 immutable numbered quality rules (`L1–L5`, `Q1–Q7`, `R1–R4`, `S1–S4`, `P1–P4`) + Clean-Context Final Review contract
- `references/energy-arcs.md` — 3 quantitative deck skeletons (3-min Pitch, 10-min Talk, 15–20 min Keynote)
- `references/recipes/*.md` — 14 concise cards (8 built-in primitives + 6 high-detail LookDev/GLSL signature techniques linked to ground-truth source)
- `references/narrative-and-beats.md` — Story spine, bilingual copy craft, beat timing, silence, thematic page numbers
- `references/visual-craft-and-postfx.md` — LookDev PBR materials, HDR IBL environments, sky/text readability, AgX/SSAO/Bloom PostFX
- `references/scenes-and-primitives-api.md` — `defineScene`, `ctx` contract, primitives API, custom GLSL escape hatch, `SceneScope`
- `references/transitions-and-audio.md` — All 11 physical transitions, 48 kHz procedural audio families, and `audio.burst` anti-machine-gun cues
- `references/cjk-typography-and-budget.md` — AST static rules, kinsoku, WOFF2 subsetting, `1920×1080` safe zone, size budget
- `references/qa-and-self-repair.md` — Fast `--scene` loop, `--full` two-layer QA, `*-480px-preview.png`, `sourceRef` repair playbook, clean-context review

## Starter Templates (`assets/`)
- `assets/deck.template.ts`
- `assets/scene.template.ts`
- `assets/custom-glsl-scene.template.ts`
- `assets/storyboard.template.md`
- `assets/qa-checklist.md`
