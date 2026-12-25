import * as THREE from 'three';
import type { SceneScopeHandle } from '../authoring/types.js';
import { createCinemaMaterial, type CinemaMaterialPreset } from './materials.js';

export interface PhysicalGroundOptions {
  /** Plane dimensions (default 140). */
  size?: number;
  /** Y elevation (default 0). */
  y?: number;
  /** Surface material preset (default 'concrete'). */
  preset?: CinemaMaterialPreset;
  /** Base ground albedo tint (default '#141923'). */
  color?: THREE.ColorRepresentation;
  /** Roughness override (default 0.78). */
  roughness?: number;
  /** Metalness override (default 0.08). */
  metalness?: number;
  /** Receive Three.js directional shadows (default true). */
  receiveShadow?: boolean;
  /** Subtle fwidth() anti-aliased architectural coordinate hairlines (replaces ugly GridHelper!). */
  hairlines?: boolean;
  /** Hairline spacing in world units (default 2.0). */
  hairlineSpacing?: number;
  /** Hairline color (default '#7f9bc4'). */
  hairlineColor?: THREE.ColorRepresentation;
  /** Hairline max opacity (default 0.12 — crisp & restrained, never neon Tron). */
  hairlineOpacity?: number;
  /** Radial fade distance for hairlines (default 28). */
  fadeRadius?: number;
}

export interface PhysicalGroundHandle {
  group: THREE.Group;
  surface: THREE.Mesh;
  dispose(): void;
}

const HAIRLINE_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const HAIRLINE_FRAG = /* glsl */ `
  uniform float uSpacing;
  uniform float uOpacity;
  uniform float uFadeRadius;
  uniform vec3 uColor;
  varying vec3 vWorldPos;

  void main() {
    vec2 coord = vWorldPos.xz / max(uSpacing, 0.05);
    vec2 grid = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), vec2(1e-4));
    float minorLine = 1.0 - min(min(grid.x, grid.y), 1.0);

    vec2 majorCoord = coord * 0.2;
    vec2 majorGrid = abs(fract(majorCoord - 0.5) - 0.5) / max(fwidth(majorCoord), vec2(1e-4));
    float majorLine = 1.0 - min(min(majorGrid.x, majorGrid.y), 1.0);

    float dist = length(vWorldPos.xz);
    float fade = 1.0 - smoothstep(uFadeRadius * 0.25, uFadeRadius, dist);
    float a = max(minorLine * 0.45, majorLine) * uOpacity * fade;
    if (a < 0.003) discard;

    gl_FragColor = vec4(uColor, a);
  }
`;

/**
 * Architectural physical ground plane with procedural micro-roughness/normal variation,
 * real shadow reception, and optional fwidth()-antialiased drafting hairlines.
 * Designed to permanently replace raw THREE.GridHelper!
 */
export function createPhysicalGround(
  scope: SceneScopeHandle,
  opts: PhysicalGroundOptions = {},
): PhysicalGroundHandle {
  // Large circular horizon disc (never shows an artificial square floor corner against the sky!)
  const radius = Math.max(opts.size ?? 240, 180) * 0.5;
  const y = opts.y ?? 0;
  const group = new THREE.Group();
  group.position.y = y;

  const planeGeo = scope.track(new THREE.CircleGeometry(radius, 72));
  planeGeo.rotateX(-Math.PI * 0.5);

  const surfaceMat = createCinemaMaterial(scope, opts.preset ?? 'concrete', {
    color: opts.color ?? '#141923',
    roughness: opts.roughness ?? 0.86,
    metalness: opts.metalness ?? 0.06,
    envMapIntensity: 0.78,
    normalScale: 0.1,
    repeat: [Math.round((radius * 2) / 6), Math.round((radius * 2) / 6)],
  });

  const surface = new THREE.Mesh(planeGeo, surfaceMat);
  surface.receiveShadow = opts.receiveShadow ?? true;
  group.add(surface);

  if (opts.hairlines !== false) {
    const hairGeo = scope.track(new THREE.CircleGeometry(Math.min(radius, (opts.fadeRadius ?? 32) * 1.4), 64));
    hairGeo.rotateX(-Math.PI * 0.5);
    const col = new THREE.Color(opts.hairlineColor ?? '#7f9bc4');
    const hairMat = scope.track(
      new THREE.ShaderMaterial({
        vertexShader: HAIRLINE_VERT,
        fragmentShader: HAIRLINE_FRAG,
        uniforms: {
          uSpacing: { value: opts.hairlineSpacing ?? 2.0 },
          uOpacity: { value: opts.hairlineOpacity ?? 0.09 },
          uFadeRadius: { value: opts.fadeRadius ?? 28.0 },
          uColor: { value: new THREE.Vector3(col.r, col.g, col.b) },
        },
        transparent: true,
        depthWrite: false,
      }),
    );
    const hairMesh = new THREE.Mesh(hairGeo, hairMat);
    hairMesh.position.y = 0.008;
    group.add(hairMesh);
  }

  return {
    group,
    surface,
    dispose() {
      group.removeFromParent();
    },
  };
}
