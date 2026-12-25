# CJK Typography, Static AST Rules & Size Budgets

## 1. Static AST Extraction Rules
The ChangePPT CLI extracts all text, beats, page labels, notes, and source locations (`file:line:col`) using the **TypeScript Compiler API** — it **never executes** browser scene code in Node.
- Keep `id`, `title`, `text`, `beats`, `exit`, `page`, and `notes` as static literals or exported `const` values.
- Static object spreads (`...STATIC_OBJ`) inside `defineScene()` / `text` are evaluated in JS order; non-static spreads emit `E_DYNAMIC_EXPR`.
- Every beat MUST specify finite non-negative integer `enterTicks` (or `enterSec`) and `holdTicks` (or `holdSec`).
- **Forbidden inside metadata**: function calls (`makeTitle()`), `Math.random()`, dynamic template holes, runtime computed keys, invalid `scene.audio[]` instrument names or unknown `beatId` references (`E_INVALID_AUDIO_CUE`). All emit exact `file:line:col` errors.
- Every `scene.id`, `beat.id` (within a scene), and `text` key must be unique.
- Use `kind: 'counter'` with `extraChars` if your dynamic formatted number displays special units/symbols beyond `0123456789-+.,%×^∞ `.
- Non-ASCII/CJK characters inside `mono` copy are automatically unioned into the embedded `ChangePPT-Body` subset and rendered with the fallback chain `"ChangePPT-Mono", "ChangePPT-Body"`.

## 2. Three Font Voices & Subsetting
- `display` — bold headlines (`NotoSerifSC` / `NotoSansSC` subsetted WOFF2)
- `body` — clean subtitles, captions, speaker notes
- `mono` — HUD counters, technical eyebrows, tabular numbers (`Consolas` subsetted WOFF2)
- The CLI automatically runs **HarfBuzz** shaping + **UAX #14 / strict `zh-CN` kinsoku (避头尾)** + optical CJK-Latin spacing, then embeds only the exact closed glyph set as Base64 WOFF2.

## 3. `1920×1080` Safe Zone & Overflow Prevention
- Canvas design space is always `1920 × 1080`.
- Keep all text blocks safely inside:
  - Horizontal: `x ∈ [96, 1824]` (with generous `maxWidth` leaving `>= 80px` edge padding)
  - Vertical: `y ∈ [72, 996]` (bottom HUD bar sits subtly at the bottom-right corner)
- Always set `align: 'left' | 'center' | 'right'` and explicit `maxWidth` matching the intended column.
- For bilingual decks, test English strings too — English often wraps wider than compact Chinese headlines.

## 4. Bundle Size Budget
| Item | Target | Hard Ceiling |
|---|---:|---:|
| Final single-file offline `.html` | **`<= 2.2 MiB`** (`2,306,867 B`) | **`<= 5,000,000 B`** |
| Display / Body CJK WOFF2 | `<= 250 KiB` each | — |
| Mono WOFF2 | `<= 60 KiB` | — |
| External network requests | **`0`** | **`0`** |
| External audio files | **`0`** | **`0`** |
| Reproducibility | Byte-identical SHA-256 across clean builds | — |
