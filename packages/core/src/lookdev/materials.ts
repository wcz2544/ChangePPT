import * as THREE from 'three';
import type { SceneScopeHandle } from '../authoring/types.js';

export type CinemaMaterialPreset =
  | 'concrete'
  | 'brushed-metal'
  | 'matte-paper'
  | 'ceramic'
  | 'obsidian'
  | 'anodized'
  | 'frosted-glass';

export interface CinemaMaterialOptions {
  color?: THREE.ColorRepresentation;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  envMapIntensity?: number;
  normalScale?: number;
  opacity?: number;
  transparent?: boolean;
  side?: THREE.Side;
  vertexColors?: boolean;
  /** World-space UV tile repeat hint (clones lightweight texture wrapper if != 1). */
  repeat?: [number, number];
}

interface ProceduralSurfaceMaps {
  roughnessMap: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  dispose(): void;
}

// Fast deterministic periodic 2D hash & value noise (tileable at integer period!)
function hash2Periodic(ix: number, iy: number, periodX: number, periodY: number, seed: number): number {
  const px = ((ix % periodX) + periodX) % periodX;
  const py = ((iy % periodY) + periodY) % periodY;
  let n = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function tileableNoise(u: number, v: number, freqX: number, freqY: number, seed: number): number {
  const x = u * freqX;
  const y = v * freqY;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = hash2Periodic(ix, iy, freqX, freqY, seed);
  const b = hash2Periodic(ix + 1, iy, freqX, freqY, seed);
  const c = hash2Periodic(ix, iy + 1, freqX, freqY, seed);
  const d = hash2Periodic(ix + 1, iy + 1, freqX, freqY, seed);

  const ab = a + (b - a) * sx;
  const cd = c + (d - c) * sx;
  return ab + (cd - ab) * sy;
}

function tileableFbm(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let o = 0; o < octaves; o++) {
    sum += tileableNoise(u, v, fx, fy, seed + o * 97) * amp;
    norm += amp;
    fx *= 2;
    fy *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function buildSurfaceMaps(preset: CinemaMaterialPreset): ProceduralSurfaceMaps {
  const size = 128;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      let h = 0.5;
      let r = 0.5;

      switch (preset) {
        case 'concrete': {
          // Architectural poured concrete: broad subtle mottling + fine mineral sand + micro air pits
          const broad = tileableFbm(u, v, 4, 4, 3, 11);
          const grain = tileableFbm(u, v, 24, 24, 3, 29);
          const pit = tileableNoise(u, v, 48, 48, 53);
          const pore = pit < 0.07 ? (0.07 - pit) * 7.5 : 0;
          h = 0.55 * broad + 0.45 * grain - pore * 0.55;
          r = 0.62 + broad * 0.24 + grain * 0.1 + pore * 0.14;
          break;
        }
        case 'brushed-metal': {
          // Fine CNC anisotropic directional brushing (400-grit Leica/MacBook precision satin!)
          const streak = tileableFbm(u, v, 8, 96, 3, 71);
          const fine = tileableNoise(u, v, 16, 160, 89);
          const sheet = tileableFbm(u, v, 4, 4, 2, 103);
          h = 0.5 * streak + 0.35 * fine + 0.15 * sheet;
          r = 0.28 + streak * 0.22 + fine * 0.1;
          break;
        }
        case 'matte-paper': {
          // Cotton/rag paper fibers (interlocking soft X & Y threads + micro pulp speckle)
          const f1 = tileableFbm(u, v, 28, 12, 3, 131);
          const f2 = tileableFbm(u, v, 12, 28, 3, 149);
          const pulp = tileableNoise(u, v, 64, 64, 163);
          h = 0.4 * f1 + 0.4 * f2 + 0.2 * pulp;
          r = 0.72 + (f1 + f2 - 1.0) * 0.14 + pulp * 0.1;
          break;
        }
        case 'ceramic': {
          // Smooth satin porcelain/stoneware with subtle kiln mineral fleck & soft glaze ripple
          const ripple = tileableFbm(u, v, 5, 5, 2, 191);
          const fleck = tileableNoise(u, v, 40, 40, 211);
          h = 0.72 * ripple + 0.28 * fleck;
          r = 0.32 + ripple * 0.22 + (fleck > 0.9 ? 0.18 : 0);
          break;
        }
        case 'obsidian': {
          // Micro-etched volcanic stone/glass with subtle diagonal striation & satin-gloss patches
          const vein = tileableFbm(u + v * 0.25, v, 6, 14, 4, 233);
          const micro = tileableNoise(u, v, 48, 48, 251);
          h = 0.7 * vein + 0.3 * micro;
          r = 0.22 + vein * 0.38 + micro * 0.12;
          break;
        }
        case 'anodized': {
          // Bead-blasted anodized aluminum (Apple/industrial chassis micro-sparkle)
          const blast = tileableFbm(u, v, 32, 32, 3, 277);
          const glint = tileableNoise(u, v, 96, 96, 293);
          h = 0.65 * blast + 0.35 * glint;
          r = 0.38 + blast * 0.2 + (glint - 0.5) * 0.12;
          break;
        }
        case 'frosted-glass': {
          // Fine acid-etched glass frost
          const frost = tileableFbm(u, v, 20, 20, 3, 317);
          const micro = tileableNoise(u, v, 64, 64, 331);
          h = 0.6 * frost + 0.4 * micro;
          r = 0.26 + frost * 0.24 + micro * 0.1;
          break;
        }
      }

      height[idx] = Math.max(0, Math.min(1, h));
      rough[idx] = Math.max(0.05, Math.min(0.98, r));
    }
  }

  // Convert heightfield -> tangent-space normal map via wrap-around Sobel differences
  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const bumpStrength =
    preset === 'concrete'
      ? 1.15
      : preset === 'brushed-metal'
        ? 0.95
        : preset === 'matte-paper'
          ? 1.1
          : preset === 'obsidian'
            ? 0.85
            : 0.75;

  const sampleH = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx]!;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * bumpStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * bumpStrength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = dz * invLen;

      const i4 = (y * size + x) * 4;
      normalData[i4] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[i4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[i4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[i4 + 3] = 255;

      const rv = Math.round(rough[y * size + x]! * 255);
      roughData[i4] = rv;
      roughData[i4 + 1] = rv;
      roughData[i4 + 2] = rv;
      roughData[i4 + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.needsUpdate = true;

  return {
    roughnessMap,
    normalMap,
    dispose() {
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

interface PresetMaterialDefaults {
  color: string;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
  normalScale: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
}

const PRESET_DEFAULTS: Record<CinemaMaterialPreset, PresetMaterialDefaults> = {
  concrete: {
    color: '#c9c5bc',
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.82,
    normalScale: 0.16,
  },
  'brushed-metal': {
    color: '#9fb0c4',
    roughness: 0.32,
    metalness: 0.88,
    envMapIntensity: 1.35,
    normalScale: 0.14,
  },
  'matte-paper': {
    color: '#f2eee6',
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.65,
    normalScale: 0.18,
  },
  ceramic: {
    color: '#e8e2d8',
    roughness: 0.38,
    metalness: 0.06,
    envMapIntensity: 1.05,
    normalScale: 0.11,
    clearcoat: 0.35,
    clearcoatRoughness: 0.22,
  },
  obsidian: {
    color: '#1e212a',
    roughness: 0.32,
    metalness: 0.45,
    envMapIntensity: 1.25,
    normalScale: 0.12,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
  },
  anodized: {
    color: '#6b788a',
    roughness: 0.44,
    metalness: 0.78,
    envMapIntensity: 1.18,
    normalScale: 0.12,
  },
  'frosted-glass': {
    color: '#d8e8f8',
    roughness: 0.26,
    metalness: 0.08,
    envMapIntensity: 1.3,
    normalScale: 0.1,
    clearcoat: 0.6,
    clearcoatRoughness: 0.14,
  },
};

/**
 * Creates a tracked cinema-grade PBR material backed by shared procedural micro-surface
 * normal & roughness maps (cached once per preset in SceneScope).
 * Eliminates flat plastic shading without any external image files.
 */
export function createCinemaMaterial(
  scope: SceneScopeHandle,
  preset: CinemaMaterialPreset,
  opts: CinemaMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const maps = scope.useShared(`cppt:mat-maps:${preset}`, () => buildSurfaceMaps(preset));
  const def = PRESET_DEFAULTS[preset];

  let roughnessMap: THREE.Texture = maps.roughnessMap;
  let normalMap: THREE.Texture = maps.normalMap;

  // If custom repeat requested, clone lightweight texture wrapper (shares underlying GPU source)
  if (opts.repeat && (opts.repeat[0] !== 1 || opts.repeat[1] !== 1)) {
    const rClone = maps.roughnessMap.clone();
    rClone.repeat.set(opts.repeat[0], opts.repeat[1]);
    rClone.needsUpdate = true;
    const nClone = maps.normalMap.clone();
    nClone.repeat.set(opts.repeat[0], opts.repeat[1]);
    nClone.needsUpdate = true;
    roughnessMap = scope.track(rClone);
    normalMap = scope.track(nClone);
  }

  const ns = opts.normalScale ?? def.normalScale;
  const baseParams: THREE.MeshStandardMaterialParameters = {
    color: opts.color ?? def.color,
    emissive: opts.emissive ?? '#000000',
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    roughness: opts.roughness ?? def.roughness,
    metalness: opts.metalness ?? def.metalness,
    envMapIntensity: opts.envMapIntensity ?? def.envMapIntensity,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(ns, ns),
    opacity: opts.opacity ?? 1,
    transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
    side: opts.side ?? THREE.FrontSide,
    vertexColors: opts.vertexColors ?? false,
  };

  // Use lean MeshStandardMaterial by default (~5x faster D3D11 HLSL compile than MeshPhysicalMaterial),
  // upgrading to MeshPhysicalMaterial only for translucent frosted-glass clearcoat!
  const mat =
    preset === 'frosted-glass'
      ? new THREE.MeshPhysicalMaterial({
          ...baseParams,
          clearcoat: def.clearcoat ?? 0.6,
          clearcoatRoughness: def.clearcoatRoughness ?? 0.14,
        })
      : new THREE.MeshStandardMaterial(baseParams);

  return scope.track(mat);
}
