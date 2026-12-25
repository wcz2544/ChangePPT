---
name: optical-centerpiece
category: signature-lookdev
energy: low-to-medium
duration: 3.5-5.5s
source: examples/acceptance-gallery/scenes/intro.ts
benchmark: gallery.html (Sharpness & Micro-Detail Gold Standard)
---

# Optical Centerpiece (Multi-Layered Sculpture + Editorial Column)

The exact visual grammar that makes `gallery.html` feel ultra-crisp and luxury-crafted: a **4-layer optical sculpture** anchored on the right (`x ≈ 3.6–4.0`) paired with an uncluttered **left editorial typography column** (`x ≈ 128–144`, `74px` display, `28px` body, `52px` gold counter).

## 4-Layer Optical Stack
1. **Outer Sculpted Core**: `IcosahedronGeometry` / beveled crystal with high `clearcoat: 1.0`, `metalness: 0.25`, `roughness: 0.14` (catching PMREM IBL speculars).
2. **Crisp Edge Highlight Cage**: Slightly scaled `EdgesGeometry(coreGeo)` + `LineSegments` (`opacity: 0.65`, bright cyan/gold accent) for razor-sharp geometric precision.
3. **Incandescent Inner Heart**: Smaller inner core with warm amber emissive (`#f5b554`) glowing through/behind the structure.
4. **Machined Orbital Rings & Bokeh Dust**: Twin tilted brushed-metal torus rings rotating counter-phase + soft radial-gradient `CanvasTexture` bokeh stardust + custom atmospheric sky dome.

## Real Production Gotchas
1. **Never Single-Mesh (`L2`)**: Skipping the edge cage, inner core, or orbital rings drops perceived detail dramatically — keep at least 3 distinct material/optical strata.
2. **Editorial Separation (`Q2`)**: Keep the sculpture strictly on the right third (`x > 3.2`) and all copy cleanly left-aligned (`x: 132`, `maxWidth: 920`) so typography sits over pure calm sky gradient.
3. **Track Every CanvasTexture & EdgesGeometry (`P2`)**: Always wrap custom bokeh `CanvasTexture`, `EdgesGeometry`, `LineBasicMaterial`, and rings in `ctx.scope.track(...)`.
