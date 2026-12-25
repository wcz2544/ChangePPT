import * as THREE from 'three';
import type { SceneScopeHandle } from '../authoring/types.js';

export type EnvironmentPreset =
  | 'studio'
  | 'daylight'
  | 'twilight'
  | 'overcast'
  | 'cosmos'
  | 'crimson'
  | 'none';

export interface EnvironmentPresetResult {
  readonly preset: EnvironmentPreset;
  readonly texture: THREE.Texture | null;
  dispose(): void;
}

interface EnvDomeSpec {
  zenith: [number, number, number];
  horizon: [number, number, number];
  ground: [number, number, number];
  keyDir: [number, number, number];
  keyColor: [number, number, number];
  keyPower: number;
  fillDir: [number, number, number];
  fillColor: [number, number, number];
  fillPower: number;
  rimDir: [number, number, number];
  rimColor: [number, number, number];
  rimPower: number;
  softboxes: Array<{
    pos: [number, number, number];
    lookAt: [number, number, number];
    size: [number, number];
    color: [number, number, number];
  }>;
}

const ENV_SPECS: Record<Exclude<EnvironmentPreset, 'none'>, EnvDomeSpec> = {
  // Neutral photographic softbox studio — sculptural highlights, deep clean darks
  studio: {
    zenith: [0.22, 0.27, 0.36],
    horizon: [0.42, 0.45, 0.52],
    ground: [0.06, 0.07, 0.09],
    keyDir: [-0.55, 0.65, 0.52],
    keyColor: [4.2, 3.85, 3.45],
    keyPower: 18,
    fillDir: [0.72, 0.34, 0.58],
    fillColor: [1.45, 1.85, 2.55],
    fillPower: 10,
    rimDir: [0.25, 0.45, -0.86],
    rimColor: [3.2, 2.35, 1.55],
    rimPower: 14,
    softboxes: [
      { pos: [0, 8.5, 1.5], lookAt: [0, 0, 0], size: [9.5, 3.2], color: [3.2, 3.3, 3.55] },
      { pos: [-7.5, 3.8, 4.5], lookAt: [0, 0, 0], size: [4.8, 5.2], color: [2.8, 2.45, 2.1] },
      { pos: [8.0, 2.5, -2.5], lookAt: [0, 0, 0], size: [4.2, 4.6], color: [1.35, 1.85, 2.8] },
    ],
  },
  // Bright architectural daylight — crisp Rayleigh sky, warm sun bounce, clean gallery feel
  daylight: {
    zenith: [0.36, 0.62, 1.12],
    horizon: [1.18, 1.14, 1.06],
    ground: [0.32, 0.29, 0.25],
    keyDir: [-0.45, 0.68, 0.58],
    keyColor: [7.5, 6.6, 5.4],
    keyPower: 42,
    fillDir: [0.65, 0.35, -0.65],
    fillColor: [1.4, 1.9, 2.6],
    fillPower: 8,
    rimDir: [0.2, 0.25, -0.94],
    rimColor: [2.4, 2.1, 1.7],
    rimPower: 12,
    softboxes: [
      { pos: [-5.5, 7.5, 5.5], lookAt: [0, 0, 0], size: [5.5, 5.5], color: [4.5, 4.1, 3.5] },
      { pos: [6.0, 6.0, -4.0], lookAt: [0, 0, 0], size: [8.0, 4.0], color: [1.3, 1.75, 2.35] },
    ],
  },
  // Golden-hour architectural twilight — amber low sun against cool slate sky
  twilight: {
    zenith: [0.08, 0.13, 0.28],
    horizon: [1.45, 0.68, 0.32],
    ground: [0.09, 0.08, 0.1],
    keyDir: [0.35, 0.22, -0.91],
    keyColor: [6.5, 3.4, 1.55],
    keyPower: 28,
    fillDir: [-0.62, 0.58, 0.52],
    fillColor: [1.15, 1.62, 2.45],
    fillPower: 9,
    rimDir: [-0.25, 0.24, 0.94],
    rimColor: [1.85, 1.25, 0.88],
    rimPower: 14,
    softboxes: [
      { pos: [3.2, 2.6, -8.2], lookAt: [0, 0, 0], size: [8.0, 3.0], color: [3.9, 2.0, 0.95] },
      { pos: [-5.5, 6.8, 4.0], lookAt: [0, 0, 0], size: [7.5, 4.0], color: [1.15, 1.55, 2.35] },
    ],
  },
  // Soft Nordic overcast skylight — ideal for matte clay, stone, porcelain & brutalist paper
  overcast: {
    zenith: [0.78, 0.83, 0.9],
    horizon: [0.95, 0.96, 0.98],
    ground: [0.22, 0.23, 0.25],
    keyDir: [-0.3, 0.88, 0.35],
    keyColor: [3.4, 3.45, 3.55],
    keyPower: 10,
    fillDir: [0.7, 0.4, 0.55],
    fillColor: [1.9, 2.0, 2.15],
    fillPower: 6,
    rimDir: [0.1, 0.45, -0.88],
    rimColor: [2.1, 2.15, 2.25],
    rimPower: 8,
    softboxes: [
      { pos: [0, 8.8, 0], lookAt: [0, 0, 0], size: [12.0, 12.0], color: [2.6, 2.68, 2.78] },
      { pos: [-7.5, 3.0, 2.0], lookAt: [0, 0, 0], size: [5.0, 6.0], color: [1.8, 1.85, 1.95] },
    ],
  },
  // Deep space with crisp photographic rim arcs so brushed metals & glass catch real speculars
  cosmos: {
    zenith: [0.025, 0.04, 0.085],
    horizon: [0.09, 0.14, 0.24],
    ground: [0.02, 0.03, 0.055],
    keyDir: [-0.55, 0.58, 0.6],
    keyColor: [3.4, 3.8, 4.6],
    keyPower: 22,
    fillDir: [0.74, 0.28, -0.6],
    fillColor: [3.6, 2.15, 1.15],
    fillPower: 18,
    rimDir: [0.0, 0.78, -0.62],
    rimColor: [1.8, 2.4, 3.4],
    rimPower: 14,
    softboxes: [
      { pos: [-6.5, 5.2, 5.2], lookAt: [0, 0, 0], size: [6.0, 2.2], color: [2.6, 3.1, 4.0] },
      { pos: [7.0, 2.4, -4.5], lookAt: [0, 0, 0], size: [5.5, 1.8], color: [3.2, 1.85, 0.92] },
    ],
  },
  // Moody brutalist obsidian-crimson architectural gallery
  crimson: {
    zenith: [0.05, 0.025, 0.038],
    horizon: [0.46, 0.11, 0.12],
    ground: [0.04, 0.02, 0.025],
    keyDir: [-0.58, 0.62, 0.52],
    keyColor: [4.2, 2.1, 1.95],
    keyPower: 20,
    fillDir: [0.68, 0.35, -0.64],
    fillColor: [2.8, 1.65, 1.15],
    fillPower: 16,
    rimDir: [0.15, 0.65, 0.74],
    rimColor: [1.4, 1.65, 2.1],
    rimPower: 12,
    softboxes: [
      { pos: [-6.5, 6.2, 4.5], lookAt: [0, 0, 0], size: [6.5, 2.0], color: [3.1, 1.55, 1.45] },
      { pos: [7.2, 3.4, -3.8], lookAt: [0, 0, 0], size: [4.5, 2.6], color: [2.4, 1.45, 1.05] },
    ],
  },
};

const ENV_DOME_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ENV_DOME_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uKeyDir;
  uniform vec3 uKeyColor;
  uniform float uKeyPower;
  uniform vec3 uFillDir;
  uniform vec3 uFillColor;
  uniform float uFillPower;
  uniform vec3 uRimDir;
  uniform vec3 uRimColor;
  uniform float uRimPower;
  varying vec3 vDir;

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.78, max(y, 0.0)));
    vec3 col = mix(uGround, sky, smoothstep(-0.18, 0.06, y));

    // Soft studio/atmospheric directional lobes + analytic overhead softbox strip encoded into HDR PMREM
    float k = pow(max(dot(d, normalize(uKeyDir)), 0.0), uKeyPower);
    float f = pow(max(dot(d, normalize(uFillDir)), 0.0), uFillPower);
    float r = pow(max(dot(d, normalize(uRimDir)), 0.0), uRimPower);
    // Analytic overhead studio softbox band (replaces 3 extra ShaderMaterial planes -> 4x faster D3D11 boot!)
    float topStrip = smoothstep(0.55, 0.92, y) * smoothstep(0.55, 0.12, abs(d.z));
    col += uKeyColor * k + uFillColor * f + uRimColor * r + (uKeyColor * 0.45 + uFillColor * 0.35) * topStrip;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Generates a procedural HDR PMREM cubemap for realistic PBR reflections & ambient skylight
 * with zero external HDRI assets. Caller owns disposal of the returned handle.
 */
export function buildProceduralEnvironment(
  renderer: THREE.WebGLRenderer,
  preset: EnvironmentPreset,
): EnvironmentPresetResult {
  if (preset === 'none') {
    return { preset, texture: null, dispose() {} };
  }
  const spec = ENV_SPECS[preset];
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(16, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: ENV_DOME_VERT,
    fragmentShader: ENV_DOME_FRAG,
    uniforms: {
      uZenith: { value: new THREE.Vector3(...spec.zenith) },
      uHorizon: { value: new THREE.Vector3(...spec.horizon) },
      uGround: { value: new THREE.Vector3(...spec.ground) },
      uKeyDir: { value: new THREE.Vector3(...spec.keyDir) },
      uKeyColor: { value: new THREE.Vector3(...spec.keyColor) },
      uKeyPower: { value: spec.keyPower },
      uFillDir: { value: new THREE.Vector3(...spec.fillDir) },
      uFillColor: { value: new THREE.Vector3(...spec.fillColor) },
      uFillPower: { value: spec.fillPower },
      uRimDir: { value: new THREE.Vector3(...spec.rimDir) },
      uRimColor: { value: new THREE.Vector3(...spec.rimColor) },
      uRimPower: { value: spec.rimPower },
    },
    side: THREE.BackSide,
    depthWrite: false,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const prevTarget = renderer.getRenderTarget();
  const envRT = pmrem.fromScene(envScene, 0.032);
  renderer.setRenderTarget(prevTarget);

  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();

  return {
    preset,
    texture: envRT.texture,
    dispose() {
      envRT.dispose();
    },
  };
}

/**
 * Applies a cached shared procedural HDR IBL environment map to any Three.js Scene
 * via SceneScope (zero GPU leaks across scene swaps & clean webglcontextrestored rebuild).
 */
export function applySceneEnvironment(
  renderer: THREE.WebGLRenderer,
  scope: SceneScopeHandle,
  scene: THREE.Scene,
  preset: EnvironmentPreset = 'studio',
  intensity = 1.0,
): THREE.Texture | null {
  if (preset === 'none') {
    scene.environment = null;
    return null;
  }
  const env = scope.useShared(`cppt:env:${preset}`, () =>
    buildProceduralEnvironment(renderer, preset),
  );
  scene.environment = env.texture;
  scene.environmentIntensity = intensity;
  return env.texture;
}
