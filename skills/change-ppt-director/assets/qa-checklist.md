# ChangePPT Release QA Checklist

- [ ] `node "$Cli" check <deck.ts>` exits `0` (zero AST errors AND zero unresolved `W_RAW_GRID_HELPER` / `W_SMALL_READABLE_FONT` warnings)
- [ ] `node "$Cli" build <deck.ts> --out <out.html>` exits `0`
- [ ] Final single-file `.html` size `<= 2.2 MiB` target (hard ceiling `<= 5,000,000 B`)
- [ ] Zero external network requests & zero external audio files
- [ ] `node "$Cli" qa <out.html> --full --browser chrome --gpu d3d11 --out-dir <qa>` exits `0`
  - [ ] Embedded `display`, `body`, `mono` WOFF2 fonts loaded
  - [ ] Every scene non-blank across `zh` & `en` (intentional blackouts marked `qa: { allowBlank: true }`)
  - [ ] Bilingual `zh` / `en` visible diff verified; `textOverflowCount === 0` & `textClippedCount === 0`
  - [ ] Every exit transition passed `p = 0, 0.25, 0.5, 0.75, 1.0`
  - [ ] 3-scene sliding window (`maxMounted <= 3`) & 5× sweep zero GPU leak
  - [ ] `WEBGL_lose_context` recovery passed
  - [ ] 48 kHz `OfflineAudioContext` QA passed (`allFinite=true`, `peak <= 0.99`, `activeRMS > -60 dBFS`, `silenceRMS < -60 dBFS`; multi-hit foley uses `audio.burst`)
  - [ ] Layer 2 overlays (`O` thumbnails, `H` help, `N` notes, `P` sync + fallback, `1920×1080` responsive) passed
- [ ] **Clean-Context Independent Final Review** (`references/aesthetic-rules.md`) returned `0 ✗` and `Gallery Benchmark Verdict: PASS`:
  - [ ] `*-480px-preview.png` inspected — every headline (`>= 48px`) and body line (`>= 24px`) reads effortlessly at 480px
  - [ ] `*-contact-sheet.png` + full-res scene PNGs match/exceed `gallery.html` sharpness, multi-layered optical centerpieces (`L2`), high-frequency micro-detail (`L3`), varied act atmospheres (`L5`), and contrast scrims (`Q3`)
  - [ ] Zero duplicate hero primitives (`P1`) and clear energy alternation (`R2`)
- [ ] Temporary `qa/` or scratch directories cleaned up; final `.html` intact
