# ChangePPT

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20-339933.svg)](package.json)
[![Skill](https://img.shields.io/badge/AI%20Skill-change--ppt--director-7c3aed.svg)](skills/change-ppt-director/SKILL.md)

**ChangePPT** is an AI Director Skill (`change-ppt-director`) backed by a WebGL 2 3D presentation engine and static AST compiler (`@changeppt/core`, `@changeppt/cli`). It turns any topic, outline, or document into a **cinema-grade, bilingual (CJK + Latin), zero-network, single-file offline `.html` presentation** (`<= 2.2 MiB` target, `<= 5 MB` ceiling).

---

## Install the Skill

Clone the repo, build the engine CLI, and copy `skills/change-ppt-director` into your agent's global skills directory.

### 1. Clone & Build

```bash
git clone https://github.com/wcz2544/ChangePPT.git
cd ChangePPT
npm install
npm run build
```

*(On Windows PowerShell 5.1, use `npm.cmd install; npm.cmd run build`.)*

### 2. Mount `change-ppt-director`

**Antigravity (Windows PowerShell):**
```powershell
$env:CHANGEPPT_HOME = (Get-Location).Path
Copy-Item -Recurse -Force .\skills\change-ppt-director "$HOME\.gemini\config\skills\change-ppt-director"
```

**Codex (Windows PowerShell):**
```powershell
$env:CHANGEPPT_HOME = (Get-Location).Path
Copy-Item -Recurse -Force .\skills\change-ppt-director "$HOME\.codex\skills\change-ppt-director"
```

**macOS / Linux:**
```bash
export CHANGEPPT_HOME="$(pwd)"
cp -r ./skills/change-ppt-director ~/.codex/skills/change-ppt-director
# or ~/.gemini/config/skills/change-ppt-director
```

> Set `CHANGEPPT_HOME` to your cloned `ChangePPT` path so the Skill can locate `packages/cli/dist/bin.js` from any working directory.

---

## What's Inside the Skill (`change-ppt-director`)

The Skill enforces a **4-step Director Workflow** (`Material → Narrative Arc & Tokens → Storyboard & Recipes → Co-located Authoring → Check / Build / Full QA → Clean-Context Independent Final Review`):

- **[SKILL.md](skills/change-ppt-director/SKILL.md)**: Portable CLI resolution, LookDev hard rules, 4-step workflow, and clean-context final review gate.
- **[references/aesthetic-rules.md](skills/change-ppt-director/references/aesthetic-rules.md)**: 24 immutable numbered rules (`L1–L5` LookDev & anti-plastic, `Q1–Q7` 480px readability & contrast, `R1–R4` beat pacing & determinism, `S1–S4` anti-machine-gun sound discipline, `P1–P4` spatial diversity & hygiene).
- **[references/energy-arcs.md](skills/change-ppt-director/references/energy-arcs.md)**: 3 quantitative deck skeletons (3-min Pitch, 10-min Tech Talk, 15–20 min Keynote).
- **[references/recipes/](skills/change-ppt-director/references/recipes/)**: 14 concise cards (8 built-in primitives + 6 high-detail LookDev/GLSL signature techniques) linked to ground-truth source code and real production gotchas.
- **5 Starter Templates** in [assets/](skills/change-ppt-director/assets/): `deck.template.ts`, `scene.template.ts`, `custom-glsl-scene.template.ts`, `storyboard.template.md` (with Deck Look & Motion Tokens), and `qa-checklist.md`.

---

## Engine Highlights (`@changeppt/core` + `@changeppt/cli`)

- **Universal Anti-Plastic LookDev**: Cached procedural HDR `PMREM` IBL (`studio`, `daylight`, `twilight`, `overcast`, `cosmos`, `crimson`), 7 tileable PBR micro-surface presets, beveled geometry (`createRoundedBoxGeometry`), circular `createPhysicalGround`, Rayleigh/Mie `createAtmosphericSky`, 8-tap depth SSAO, Dual-Kawase Bloom, and AgX filmic tone mapping.
- **Full-DPR CJK + Latin GPU Typography**: Build-time HarfBuzz shaping, UAX #14 / strict `zh-CN` kinsoku (避头尾), optical CJK–Latin spacing, and embedded subsetted WOFF2 fonts.
- **48 kHz Deterministic Virtual Clock**: Integer ticks (`48,000 ticks/sec`), idempotent seeking, and a 120 Hz fixed-step replay adapter for physics cascades.
- **11 Physical GLSL/3D Transitions**: `fade`, `portal-in`, `portal-out`, `fold`, `wash`, `flaps`, `slam`, `daybreak`, `line`, `tear`, and `depth-dissolve`.
- **8 Reusable 3D & Meta-Narrative Primitives**: `corporate-takeover`, `split-comparator`, `exponential-tower`, `domino-cascade`, `swarm-field`, `morph-calendar`, `lantern-field`, and `divergence-rig`.
- **Procedural 48 kHz Web Audio (Zero External Files)**: Frame-sliced synthesis (`bed`, `foley`, `synth`), convolution reverb (`ir.hall`, `ir.room`), declarative `audio.burst` anti-machine-gun micro-detune/taper + dense `whoosh` convergence, and `OfflineAudioContext` automated QA.
- **Static AST Warnings & Two-Layer Headless QA**:
  - Non-blocking `W_RAW_GRID_HELPER` and `W_SMALL_READABLE_FONT` (`display < 48px` / `body < 24px`) diagnostics at exact `file:line:col`.
  - Layer 1 FBO readback + Layer 2 Playwright screenshots, `*-contact-sheet.png`, exact `480px`-wide `*-480px-preview.png` readability strip, `typographyAudit`, GPU leak sweeps, and `WEBGL_lose_context` recovery.

---

## Repository Structure

```text
ChangePPT/
├─ skills/
│  └─ change-ppt-director/        # AI Director Skill (SKILL.md, references/, recipes/, assets/)
├─ packages/
│  ├─ core/                       # @changeppt/core (browser-safe WebGL 2 engine, lookdev, audio, primitives, transitions)
│  └─ cli/                        # @changeppt/cli (AST compiler, WOFF2 subsetter, dev server, headless QA)
├─ examples/
│  ├─ acceptance-gallery/         # 12-scene full pipeline acceptance gallery (sharpness & detail benchmark)
│  └─ flagship/                   # 《一度之后 / One Degree Off》 (13-scene bilingual flagship)
├─ LICENSE                        # MIT
└─ package.json
```

---

## CLI Quickstart

```bash
# Validate and test the monorepo
npm run typecheck
npm test

# Create, check, build, and QA a presentation
node packages/cli/dist/bin.js init ./my-deck
node packages/cli/dist/bin.js dev ./my-deck/deck.ts
node packages/cli/dist/bin.js check ./my-deck/deck.ts
node packages/cli/dist/bin.js build ./my-deck/deck.ts --out ./my-deck/dist/presentation.html
node packages/cli/dist/bin.js qa ./my-deck/dist/presentation.html --scene <id> --beat <id> --out-dir ./qa
node packages/cli/dist/bin.js qa ./my-deck/dist/presentation.html --full --browser chrome --gpu d3d11 --out-dir ./qa
```

### Build the Included Examples

```bash
node packages/cli/dist/bin.js build examples/acceptance-gallery/deck.ts --out examples/acceptance-gallery/dist/gallery.html
node packages/cli/dist/bin.js build examples/flagship/deck.ts --out examples/flagship/dist/one-degree-off.html
```

Open either generated `.html` directly over `file://` in a Chromium browser — zero server and zero internet required.

### Presenter Controls

| Key | Action |
|---|---|
| `→` / `↓` / `Space` / `Enter` / Click | Next beat or scene |
| `←` / `↑` / `Backspace` | Previous beat or scene |
| `Home` / `End` | First / last scene |
| `L` | Toggle language (`zh` / `en`) |
| `P` | Dual-window presenter notes (auto-falls back to `N` drawer if blocked) |
| `N` | On-screen speaker notes drawer |
| `O` | Slide overview thumbnail grid |
| `A` / `M` / `F` | Autoplay / Mute / Fullscreen |
| `.` or `B` | Black screen |
| `H` or `?` | Keyboard shortcut help overlay |

---

## License

[MIT](LICENSE)
