# Visual Craft, Anti-Plastic LookDev & Cinema PostFX

> ChangePPT's engine automatically supplies **procedural HDR IBL (`PMREM`)**, **depth-aware Screen-Space Contact AO (SSAO)**, **AgX filmic tone mapping**, and **multi-level upsampled Bloom**. Use `@changeppt/core/lookdev` (also re-exported from `@changeppt/core`) so every scene achieves tactile architectural/cinema realism instead of flat plastic WebGL blocks.

---

## 1. Anti-Plastic Hard Bans (Non-Negotiable)
1. **NEVER use `THREE.GridHelper`** — raw wireframe grids scream "default Three.js tutorial". Use `createPhysicalGround(ctx.scope, ...)` with procedural concrete/obsidian micro-roughness and subtle `fwidth()` drafting hairlines (`hairlineOpacity <= 0.12`).
2. **NEVER use untextured pure-color `MeshStandardMaterial` on sharp `BoxGeometry` / `CylinderGeometry` stacks** — sharp 90° edges with zero roughness/normal variance look like injection-molded plastic toys. Always use:
   - `createCinemaMaterial(ctx.scope, preset, opts)` (auto-cached procedural tileable normal + roughness maps)
   - `createRoundedBoxGeometry(w, h, d, radius, segments)` so chamfers catch real IBL specular highlights
   - Sculpted procedural terrain/displacement meshes for natural landscapes (never stacked colored cylinders!).
3. **NEVER lock the whole deck into a black void + neon blue/orange palette** — alternate atmospheric worlds across acts: crisp paper white, overcast gallery clay, bright atmospheric daylight, golden twilight, moonlit mist, and deep cosmos.
4. **NEVER rely on `emissiveIntensity > 0.5` to rescue unlit metals** — declare `environment: 'studio' | 'daylight' | 'twilight' | 'overcast' | 'cosmos' | 'crimson'` so real HDR softbox/sky reflections illuminate metals & glass naturally.

---

## 2. Built-in Universal LookDev Toolkit (`@changeppt/core`)

### A. Procedural HDR IBL Environment (`scene.environment`)
Every `defineScene(...)` automatically receives a cached procedural HDR `PMREM` environment (`'studio'` by default, zero GPU leaks):
- `'studio'` — photographic softbox studio (warm key strip, cool fill, overhead softbox)
- `'daylight'` — crisp Rayleigh daylight sky + warm sun bounce
- `'twilight'` — amber low horizon + deep indigo zenith
- `'overcast'` — soft Nordic gallery skylight (outstanding for ceramic, stone, concrete, matte paper)
- `'cosmos'` — deep space with crisp studio rim arcs so metals still reflect cleanly
- `'crimson'` — moody brutalist dark gallery with restrained crimson/amber rim strips
- `'none'` — disable IBL explicitly

For secondary `THREE.Scene`s (e.g., inside `createSplitComparator`), call `ctx.gfx.applyEnvironment('daylight', 1.0, subScene)`.

### B. Procedural PBR Micro-Surface Materials (`createCinemaMaterial`)
```ts
const mat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
  color: '#aebcc9',
  roughness: 0.34,
  metalness: 0.88,
  envMapIntensity: 1.35,
  repeat: [2, 2],
});
```
Presets (all pure-code deterministic 128×128 tileable normal + roughness maps cached in `SceneScope`):
- `'concrete'` — architectural poured concrete with subtle mineral grain & micro-pores
- `'brushed-metal'` — anisotropic directional brushed steel/titanium/bronze
- `'matte-paper'` — rag/cotton cardstock fibers
- `'ceramic'` — satin porcelain/stoneware with subtle clearcoat glaze
- `'obsidian'` — micro-etched dark volcanic stone/glass with satin clearcoat
- `'anodized'` — bead-blasted anodized aluminum chassis finish
- `'frosted-glass'` — acid-etched translucent frosted glass

### C. Beveled Geometry, Physical Ground & Atmospheric Sky
```ts
const slabGeo = ctx.scope.track(createRoundedBoxGeometry(1.2, 2.4, 0.35, 0.06, 2));
const ground = createPhysicalGround(ctx.scope, { preset: 'concrete', color: '#191e28', hairlineOpacity: 0.08 });
const sky = createAtmosphericSky(ctx.scope, { preset: 'stratosphere', cloudStrength: 0.32 });
ctx.root.add(sky.mesh, ground.group);
ctx.root.fog = new THREE.FogExp2(sky.fogColor, 0.016);
```
Sky presets: `'daylight' | 'dawn' | 'dusk' | 'overcast' | 'moonlit' | 'stratosphere' | 'studio-dark'`.

---

## 3. Lighting & Contrast Discipline
- **Daylight / Overcast dark-ink protection**: GPU text renders into `Stage_Linear` *before* Cinema PostFX. On bright scenes (`daylight`, `overcast`), keep floor albedo `<= #c8c2b8` (warm limestone/travertine, never blown-out white), `exposure: 0.86–0.92`, and `bloomThreshold >= 1.15` so bloom never bleeds over `#0f172a` / `#1e293b` dark ink typography.
- **No double tone-mapping in custom GLSL**: Cinema PostFX already runs AgX filmic tone mapping. Never apply `col = col / (1.0 + col)` inside a scene's fragment shader — doing so double-compresses highlights into muddy grey.
- **Restrained color temperature**: Prefer architectural desaturated materials (limestone, travertine, brushed titanium, aged bronze, slate) accented by ONE deliberate warm or cool focal highlight — avoid oversaturated primary RGB blocks.
- **Shadows & Ground Clearance**: On grounded scenes (`dominoes`, machined sculptures, plinths), verify `bottomY >= plinthTopY + clearance` so zero rings or gears clip through pedestals; enable `sun.castShadow = true` with `ground.surface.receiveShadow = true` so engine SSAO + directional shadows ground every prop.

---

## 4. Cinema PostFX Recipes (`scene.postfx` / `beat.postfx`)
```ts
postfx: {
  toneMap: 'agx',             // default: Blender-style AgX filmic highlight rolloff (kills neon clipping)
  aoStrength: 0.36,           // screen-space depth contact AO (0 disables; auto-off on lean tier)
  exposure: 1.04,             // 0.88 (bright daylight) .. 1.12 (nocturnal studio)
  contrast: 1.03,             // gentle filmic S-curve punch
  saturation: 0.98,           // slightly restrained filmic saturation
  bloomStrength: 0.22,        // progressive multi-level upsampled optical bloom (0.16..0.32)
  bloomThreshold: 0.96,       // selective bloom only on true >1.0 HDR highlights
  halation: 0.09,             // subtle warm red-orange film edge halation
  chromaticAberration: 0.0008,// keep <= 0.0015 so CJK strokes remain razor-sharp
  vignette: 0.30,             // gentle optical edge framing
  grain: 0.018,               // deterministic virtual-frame 35mm film grain
}
```
> Keep `chromaticAberration <= 0.0015` and `bloomStrength <= 0.36` on text-heavy scenes so fine Chinese strokes stay razor-sharp.

---

## 5. Quality Tiers (`high` | `balanced` | `lean`)
- **`balanced`** (default): DPR up to 1.5 / 1080p cap, 3-level upsampled bloom, SSAO `0.34`, 1024 shadow map.
- **`high`**: DPR up to 2.0, 4-level upsampled bloom, SSAO `0.42`, 2048 shadow map.
- **`lean`**: 720p cap, 2-level bloom, SSAO disabled (`0`), 512 shadows (fast CI SwiftShader / older laptops).
