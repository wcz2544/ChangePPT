# QA, Static Warnings & Clean-Context Self-Repair Loop

## 1. Compiler Static Checks & Aesthetic Warnings (`changeppt check`)
Before building, `changeppt check <deck.ts>` performs static TypeScript AST validation:
- **Blocking Errors (`exit 1`)**: Dynamic expressions in `text: {}`, invalid transition/instrument IDs, invalid `audio.burst` bounds (`count` must be integer `1..24`, `intervalSec >= 0`), duplicate IDs, missing fonts.
- **Non-Blocking Aesthetic Warnings (`exit 0`, fix before release!)**:
  - `W_RAW_GRID_HELPER`: Scene instantiates `new THREE.GridHelper(...)`. Replace with `createPhysicalGround(ctx.scope, ...)` (`L1`).
  - `W_SMALL_READABLE_FONT`: `display` font `< 48px` or `body` font `< 24px` (only `mono` eyebrows/badges are exempt). Raise font size for auditorium & 480px readability (`Q1`).

## 2. Targeted Fast Loop (`--scene` / `--beat`)
Use targeted QA while authoring or fixing a single scene — warm runs complete in `< 5 s`:
```powershell
node "$Cli" qa .\my-deck\dist\presentation.html --scene tower --beat climb --out-dir .\my-deck\qa
```
You can also pass `deck.ts` directly (auto-compiles to temp HTML). Omit `--beat` to verify the scene's exit transition too.

## 3. Full Release Gate (`--full`)
Run before final handoff to verify **both layers**:
```powershell
node "$Cli" qa .\my-deck\dist\presentation.html --full --browser chrome --gpu d3d11 --out-dir .\my-deck\qa
```
Layer 1 checks:
- Embedded fonts loaded (`display`, `body`, `mono`)
- Every beat across **both `zh` and `en`** locales non-blank & zero text overflow/clipping (honoring `beat.qa.allowBlank` & `expectMinLuma`)
- Bilingual visible diff (`zh` vs `en`)
- Every exit transition at `p = 0, 0.25, 0.5, 0.75, 1.0`
- Capability-discovered `fixed-step-sim` 120 Hz replay determinism (`MAE < 0.05`)
- 3-scene sliding window (`maxMounted <= 3`) & 5× sweep zero GPU leak
- `WEBGL_lose_context` recovery (`restoreMAE < 2.0`, interactive state preserved)
- Deterministic 48 kHz `OfflineAudioContext` QA (`allFinite`, `peak <= 0.99`, `activeRMS > -60 dBFS`, `silenceRMS < -60 dBFS`, honoring `audio.burst`)
- Generated review artifacts in `--out-dir`:
  - `*-contact-sheet.png` (overview grid of all scenes + transitions)
  - `*-480px-preview.png` (exact `480px`-wide vertical strip simulating back-of-room / small-window legibility for rule `Q1`)
  - `*-scene-*.png` (full-resolution 1280×720 stage captures)
  - `*-qa-report.json` (structured report with `sourceRef`, `audioQA`, and `typographyAudit: { minDisplaySizePx, minBodySizePx, smallTextWarnings }`)

Layer 2 checks:
- Real Playwright `page.screenshot()` captures (landing, `O` overview thumbnails with GPU text, `H` help, `N` notes, real blackout `.` pixel check, `1920×1080` responsive)
- Capability-discovered real pointer drag test on `split-comparator` (if present)
- `P` dual-window presenter notes sync (single-beat aware) + blocked-popup fallback to `N` drawer
- `--quality high|balanced|lean` propagated to both layers; external network monitoring at browser context level

## 4. `sourceRef` Repair Playbook
| QA Failure / Warning | Likely Cause | Fix |
|---|---|---|
| `W_RAW_GRID_HELPER` | Raw `new THREE.GridHelper(...)` | Swap to `createPhysicalGround(ctx.scope, ...)` |
| `W_SMALL_READABLE_FONT` | `display < 48px` or `body < 24px` | Raise font size & tighten copy for 480px readability |
| `zero_shader_errors` | GLSL syntax, `pow(signed, 2.0)`, or reserved `active` | Open `sourceRef`, fix GLSL (`x * x`, rename `active`), rebuild |
| `*_non_blank` | Dark background with unlit/occluded mesh or black material | Add hemisphere/directional/rim light or raise albedo/exposure; or set `qa: { allowBlank: true }` |
| `text_no_overflow_or_clip` | Text `maxWidth` or `(x, y)` extends outside `1920×1080` safe zone | Open exact `sourceRef` (`text.<key>`), tighten copy, adjust `maxWidth`, or move `(x, y)` inward |
| `all_transitions_verified` | Frozen transition (`p50 ≈ A` or `B`) or abrupt seam (`p0`/`p1` > 5.5 MAE) | Check `exit` registration and keep scene A end / scene B `tick = 0` text steady |
| `offline_audio_qa_48khz` | Peak clipping (> 0.99), NaN sample, or silent deck with invalid cues | Lower cue `gain`, verify instrument IDs & `burst` specs |

## 5. Mandatory Clean-Context Independent Final Review
Never ship purely on self-review — the author's context is biased toward excusing compromises.
After `--full` QA exits `0`:
1. Launch a **brand-new clean-context reviewer subagent** with ZERO authoring history.
2. Provide ONLY: `*-contact-sheet.png`, `*-480px-preview.png`, key full-res scene PNGs, the storyboard markdown, and `references/aesthetic-rules.md`.
3. Require the structured `编号 ✓ / ✗(sceneId:beatId)` scorecard across `L1–L5`, `Q1–Q7`, `R1–R4`, `S1–S4`, `P1–P4` plus a **Gallery Benchmark Verdict** (`PASS / FAIL` vs `gallery.html` sharpness & optical micro-detail).
4. Fix every `✗` item, rebuild, re-run `--full` QA, and confirm clean-context PASS before delivery.
