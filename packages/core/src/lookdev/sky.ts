import * as THREE from 'three';
import type { SceneScopeHandle } from '../authoring/types.js';

export type AtmosphericSkyPreset =
  | 'daylight'
  | 'dawn'
  | 'dusk'
  | 'overcast'
  | 'moonlit'
  | 'stratosphere'
  | 'studio-dark';

export interface AtmosphericSkyOptions {
  preset?: AtmosphericSkyPreset;
  radius?: number;
  sunDirection?: [number, number, number];
  /** Optional cloud/haze wisp opacity [0..1] (default 0.35). */
  cloudStrength?: number;
}

export interface AtmosphericSkyHandle {
  mesh: THREE.Mesh;
  fogColor: THREE.Color;
  update(timeSec: number, altitudeBlend?: number): void;
  dispose(): void;
}

interface SkyPalette {
  zenith: [number, number, number];
  mid: [number, number, number];
  horizon: [number, number, number];
  ground: [number, number, number];
  sunCol: [number, number, number];
  sunDir: [number, number, number];
  sunPower: number;
  sunIntensity: number;
  cloudCol: [number, number, number];
  fogHex: string;
}

const SKY_PALETTES: Record<AtmosphericSkyPreset, SkyPalette> = {
  daylight: {
    zenith: [0.09, 0.24, 0.56],
    mid: [0.32, 0.52, 0.78],
    horizon: [0.84, 0.86, 0.88],
    ground: [0.18, 0.2, 0.24],
    sunCol: [2.2, 1.85, 1.35],
    sunDir: [-0.36, 0.32, -0.87],
    sunPower: 96,
    sunIntensity: 0.85,
    cloudCol: [0.95, 0.96, 0.98],
    fogHex: '#b8c4d4',
  },
  dawn: {
    zenith: [0.04, 0.07, 0.18],
    mid: [0.22, 0.16, 0.25],
    horizon: [0.88, 0.44, 0.22],
    ground: [0.06, 0.05, 0.07],
    sunCol: [2.4, 1.35, 0.58],
    sunDir: [0.18, 0.14, -0.97],
    sunPower: 64,
    sunIntensity: 0.95,
    cloudCol: [0.95, 0.58, 0.34],
    fogHex: '#5c3426',
  },
  dusk: {
    zenith: [0.025, 0.055, 0.14],
    mid: [0.12, 0.18, 0.32],
    horizon: [0.62, 0.38, 0.26],
    ground: [0.04, 0.05, 0.08],
    sunCol: [2.0, 1.12, 0.54],
    sunDir: [-0.28, 0.11, -0.95],
    sunPower: 72,
    sunIntensity: 0.75,
    cloudCol: [0.68, 0.46, 0.38],
    fogHex: '#282c3e',
  },
  overcast: {
    zenith: [0.36, 0.42, 0.5],
    mid: [0.56, 0.6, 0.65],
    horizon: [0.76, 0.78, 0.8],
    ground: [0.18, 0.19, 0.21],
    sunCol: [1.3, 1.28, 1.24],
    sunDir: [-0.2, 0.65, -0.73],
    sunPower: 12,
    sunIntensity: 0.35,
    cloudCol: [0.88, 0.9, 0.92],
    fogHex: '#a5aeb8',
  },
  moonlit: {
    zenith: [0.008, 0.018, 0.048],
    mid: [0.02, 0.042, 0.095],
    horizon: [0.058, 0.1, 0.185],
    ground: [0.008, 0.014, 0.028],
    sunCol: [1.35, 1.48, 1.78],
    sunDir: [0.08, 0.22, -0.97],
    sunPower: 180,
    sunIntensity: 1.0,
    cloudCol: [0.16, 0.24, 0.38],
    fogHex: '#0d182b',
  },
  // Inspired by atmospheric climb: misty daylight horizon rising into stratospheric deep blue
  stratosphere: {
    zenith: [0.012, 0.036, 0.11],
    mid: [0.08, 0.22, 0.48],
    horizon: [0.58, 0.68, 0.78],
    ground: [0.06, 0.09, 0.14],
    sunCol: [2.2, 1.78, 1.25],
    sunDir: [0.32, 0.28, -0.9],
    sunPower: 84,
    sunIntensity: 0.82,
    cloudCol: [0.86, 0.9, 0.95],
    fogHex: '#182b44',
  },
  'studio-dark': {
    zenith: [0.014, 0.02, 0.036],
    mid: [0.028, 0.038, 0.062],
    horizon: [0.065, 0.082, 0.118],
    ground: [0.012, 0.015, 0.022],
    sunCol: [0.9, 1.05, 1.3],
    sunDir: [-0.35, 0.48, -0.8],
    sunPower: 18,
    sunIntensity: 0.28,
    cloudCol: [0.12, 0.16, 0.24],
    fogHex: '#0d1320',
  },
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunCol;
  uniform vec3 uSunDir;
  uniform float uSunPower;
  uniform float uSunIntensity;
  uniform vec3 uCloudCol;
  uniform float uCloudStrength;
  uniform float uTime;
  uniform float uAltitude;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = p * 2.04 + vec2(11.3, 5.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;

    // Optional altitude darkening toward stratospheric space
    vec3 zen = mix(uZenith, vec3(0.005, 0.012, 0.036), uAltitude * 0.8);
    vec3 mid = mix(uMid, vec3(0.03, 0.08, 0.22), uAltitude * 0.72);
    vec3 hor = mix(uHorizon, uMid * 0.85, uAltitude * 0.6);

    vec3 sky = mix(hor, mid, smoothstep(0.0, 0.26, max(y, 0.0)));
    sky = mix(sky, zen, smoothstep(0.22, 0.82, max(y, 0.0)));
    vec3 col = mix(uGround, sky, smoothstep(-0.14, 0.04, y));

    // Mie forward scattering + solar/lunar disc
    float mu = clamp(dot(d, normalize(uSunDir)), 0.0, 1.0);
    float mie = pow(mu, 6.0) * 0.16 + pow(mu, 24.0) * 0.22;
    float disc = pow(mu, uSunPower) * 0.65;
    col += uSunCol * (mie + disc) * uSunIntensity;

    // High-altitude soft cirrus clouds projected onto sky hemisphere
    if (uCloudStrength > 0.005 && y > 0.02) {
      vec2 cloudUv = d.xz / (y + 0.18) * 1.15 + vec2(uTime * 0.012, -uTime * 0.006);
      float c1 = fbm(cloudUv);
      float c2 = fbm(cloudUv * 2.1 + vec2(c1 * 0.9, -c1 * 0.5));
      float cloud = smoothstep(0.46, 0.78, c1 * 0.55 + c2 * 0.45);
      float horizonFade = smoothstep(0.02, 0.22, y) * (1.0 - smoothstep(0.75, 0.98, y));
      float cloudLit = 0.65 + 0.55 * pow(mu, 4.0);
      col = mix(col, uCloudCol * cloudLit, cloud * horizonFade * uCloudStrength * (1.0 - uAltitude * 0.5));
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function getSkyFogColor(preset: AtmosphericSkyPreset): THREE.Color {
  return new THREE.Color(SKY_PALETTES[preset].fogHex);
}

/**
 * Physical atmospheric scattering sky dome with Rayleigh gradient, Mie aureole,
 * optional stratospheric climb darkening, and procedural high-altitude cirrus clouds.
 */
export function createAtmosphericSky(
  scope: SceneScopeHandle,
  opts: AtmosphericSkyOptions = {},
): AtmosphericSkyHandle {
  const preset = opts.preset ?? 'daylight';
  const pal = SKY_PALETTES[preset];
  const radius = opts.radius ?? 90;
  const sunDir = opts.sunDirection ?? pal.sunDir;

  const geo = scope.track(new THREE.SphereGeometry(radius, 32, 20));
  const mat = scope.track(
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uZenith: { value: new THREE.Vector3(...pal.zenith) },
        uMid: { value: new THREE.Vector3(...pal.mid) },
        uHorizon: { value: new THREE.Vector3(...pal.horizon) },
        uGround: { value: new THREE.Vector3(...pal.ground) },
        uSunCol: { value: new THREE.Vector3(...pal.sunCol) },
        uSunDir: { value: new THREE.Vector3(...sunDir) },
        uSunPower: { value: pal.sunPower },
        uSunIntensity: { value: pal.sunIntensity },
        uCloudCol: { value: new THREE.Vector3(...pal.cloudCol) },
        uCloudStrength: { value: opts.cloudStrength ?? 0.34 },
        uTime: { value: 0 },
        uAltitude: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  return {
    mesh,
    fogColor: new THREE.Color(pal.fogHex),
    update(timeSec: number, altitudeBlend = 0) {
      mat.uniforms['uTime']!.value = timeSec;
      mat.uniforms['uAltitude']!.value = Math.max(0, Math.min(1, altitudeBlend));
    },
    dispose() {
      mesh.removeFromParent();
    },
  };
}
