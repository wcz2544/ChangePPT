import * as THREE from 'three';
import type {
  QualityTier,
  TransitionDef,
  TransitionInstance,
  TransitionRenderContext,
} from '../authoring/types.js';
import { FULLSCREEN_TRANSITION_VERT, GLSL_NOISE_LIB, PASSTHROUGH_TRANSITION_FRAG } from './shared.js';

/**
 * Signature physical torn-paper transition:
 * - Procedural multi-octave FBM ragged diagonal tear seam with fine protruding paper fibers
 * - Exposed fibrous white cotton-core bevel where surface ink lifts off the sheet
 * - Curled ink lip micro-shadow cast onto Scene B underneath
 * - Real 3D curling paper-edge dual flaps lifting into Z with directional key light
 * - GPU-instanced fluttering torn paper confetti shreds with aerodynamic drag & tumble
 */
const TEAR_COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;

  ${GLSL_NOISE_LIB}

  float tearProfile(float y, float p) {
    float coarse = (fbm2(vec2(y * 3.8, 1.7)) - 0.5) * 0.14;
    float mid = (fbm2(vec2(y * 14.0, 4.3)) - 0.5) * 0.045;
    float fine = (vnoise(vec2(y * 62.0, 9.1)) - 0.5) * 0.022;
    float fiber = (vnoise(vec2(y * 185.0, 2.5)) - 0.5) * 0.011;
    // Slight diagonal slant gives dramatic physical rip trajectory
    float slant = (y - 0.5) * 0.18;
    float base = mix(-0.18, 1.24, p);
    return base + slant + coarse + mid + fine + fiber;
  }

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);
    float env = sin(p * 3.14159265);

    // Tear moves across frame exposing Scene B underneath on the left while Scene A peels off right
    float seamX = tearProfile(vUv.y, ease);
    float dist = vUv.x - seamX; // < 0 torn open (Scene B), > 0 intact (Scene A)

    // Protruding wispy cotton paper fibers along the ragged edge
    float fiberNoise = vnoise(vec2(vUv.y * 190.0, vUv.x * 24.0 + 3.1));
    float fiberSpan = mix(0.012, 0.036, fiberNoise);

    // Exposed white fibrous core bevel where dark/colored ink tears back from paper edge
    float inkTearWidth = 0.018 + 0.026 * fbm2(vec2(vUv.y * 28.0, vUv.x * 16.0));
    float isPaperCore = step(0.0, dist) * (1.0 - smoothstep(inkTearWidth * 0.45, inkTearWidth, dist));

    // Tiny curled shadow lip beneath the lifted Scene A edge cast onto Scene B
    float dropShadow = (1.0 - smoothstep(-0.085, 0.0, dist)) * step(dist, 0.0);
    vec3 colB = texture2D(uTexB, vUv).rgb * (1.0 - dropShadow * 0.58 * env);

    // Subtle UV peel-curl compression right near the lifted edge of Scene A
    float dCurl = max(dist, 0.0) / 0.09;
    float curlBand = exp(-(dCurl * dCurl)) * step(0.0, dist);
    vec2 uvA = clamp(vec2(vUv.x - curlBand * 0.024 * env, vUv.y + curlBand * 0.01 * sin(vUv.y * 6.0)), 0.0, 1.0);
    vec3 colA = texture2D(uTexA, uvA).rgb;

    // Directional paper curl lighting (highlight crest, shade crease)
    float dCrease = (dist - 0.09) / 0.05;
    float curlShade = 1.0 + 0.28 * curlBand * env - 0.14 * exp(-(dCrease * dCrease)) * env;
    colA *= curlShade;

    // Warm ivory cotton paper core stock with fine pulp fiber grain
    float pulp = 0.88 + 0.18 * fbm2(vUv * vec2(120.0 * uAspect, 120.0));
    vec3 coreStock = vec3(0.94, 0.91, 0.84) * pulp;
    // Slight darkened deckle shadow right where ink lifts away from raw fibers
    float dLip = (dist - inkTearWidth) / 0.008;
    float inkLipShadow = exp(-(dLip * dLip)) * 0.34;
    vec3 sheetA = mix(colA * (1.0 - inkLipShadow), coreStock, isPaperCore * 0.95);

    // Crisp torn boundary with wispy protruding fibers
    float fiberMask = step(-fiberSpan * env, dist) * step(dist, 0.0) * smoothstep(0.42, 0.78, fiberNoise);
    float sheetMask = smoothstep(-0.002, 0.003, dist);

    vec3 col = mix(colB, sheetA, sheetMask);
    col = mix(col, coreStock * 0.98, fiberMask * 0.92 * env);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// GPU-instanced curling paper shreds flying off the tear seam with aerodynamic tumble & drag
const SHRED_VERT = /* glsl */ `
  attribute vec4 aSeed;   // spawnY, phaseOffset, speed, scale
  attribute vec4 aSpin;   // rx, ry, rz, driftX

  uniform float uProgress;
  uniform float uAspect;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vShade;

  float tearXApprox(float y, float p) {
    float slant = (y - 0.5) * 0.18;
    float rip = sin(y * 11.0 + 1.3) * 0.045 + cos(y * 23.0 - 0.6) * 0.018;
    return mix(-0.18, 1.24, p) + slant + rip;
  }

  void main() {
    vUv = uv;
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);

    // When the tear crosses this shred's spawn seam time, launch it into 3D air
    float spawnP = clamp(aSeed.y * 0.68, 0.02, 0.78);
    float age = max(0.0, p - spawnP) / max(1.0 - spawnP, 0.1);
    float alive = step(spawnP, p) * (1.0 - smoothstep(0.75, 1.0, age));

    // Aerodynamic drag: fast burst followed by fluttering drift & gentle gravity
    float dragT = 1.0 - exp(-age * 3.1);
    float spawnX = tearXApprox(aSeed.x, spawnP * spawnP * (3.0 - 2.0 * spawnP));
    float wx = (spawnX - 0.5) * 2.0 * uAspect * 1.45 - dragT * (0.28 + aSpin.w * 0.55) + sin(age * 16.0 + aSeed.x * 12.0) * 0.09 * age;
    float wy = (aSeed.x - 0.5) * 2.0 * 1.45 - age * age * 0.62 + cos(age * 12.0 + aSeed.y * 15.0) * 0.12 * age;
    float wz = dragT * 0.75 + sin(age * 11.0 + aSeed.x * 20.0) * 0.16;

    // 3D tumble rotation matrix
    float ax = aSpin.x * age * 8.5 + age * 2.4;
    float ay = aSpin.y * age * 10.0 + age * 1.7;
    float az = aSpin.z * age * 6.5;

    float sz = aSeed.w * alive;
    vec3 pLoc = position * vec3(sz * 1.35, sz * 0.65, 1.0);
    // Subtle paper curl bend along X
    pLoc.z += pLoc.x * pLoc.x * 1.8 * sin(age * 9.0 + aSeed.x * 10.0);

    // Rotate X -> Y -> Z
    float cx = cos(ax), sx = sin(ax);
    pLoc = vec3(pLoc.x, pLoc.y * cx - pLoc.z * sx, pLoc.y * sx + pLoc.z * cx);
    float cy = cos(ay), sy = sin(ay);
    pLoc = vec3(pLoc.x * cy + pLoc.z * sy, pLoc.y, -pLoc.x * sy + pLoc.z * cy);
    float cz = cos(az), szr = sin(az);
    pLoc = vec3(pLoc.x * cz - pLoc.y * szr, pLoc.x * szr + pLoc.y * cz, pLoc.z);

    vec3 norm = vec3(0.0, 0.0, 1.0);
    norm = vec3(norm.x, norm.y * cx - norm.z * sx, norm.y * sx + norm.z * cx);
    norm = vec3(norm.x * cy + norm.z * sy, norm.y, -norm.x * sy + norm.z * cy);

    vShade = 0.45 + 0.65 * abs(dot(normalize(norm), normalize(vec3(-0.4, 0.7, 0.65))));
    vAlpha = alive;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(vec3(wx, wy, wz) + pLoc, 1.0);
  }
`;

const SHRED_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  varying float vShade;

  void main() {
    if (vAlpha < 0.01) discard;
    // Ragged organic shred silhouette
    float jag = sin(vUv.x * 18.0) * 0.1 + cos(vUv.y * 22.0) * 0.08;
    float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)) + jag * 0.45;
    if (edge < 0.06) discard;
    // Creamy torn cotton fiber paper color
    vec3 col = vec3(0.95, 0.92, 0.85) * vShade;
    gl_FragColor = vec4(col, vAlpha * 0.94);
  }
`;

// Curling 3D lip ribbon tracking the vertical tear seam to add physical parallax thickness
const CURL_FLAP_VERT = /* glsl */ `
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;
  varying float vShade;

  float tearProfile(float y, float p) {
    float slant = (y - 0.5) * 0.18;
    float rip = sin(y * 11.0 + 1.3) * 0.045 + cos(y * 23.0 - 0.6) * 0.018;
    return mix(-0.18, 1.24, p) + slant + rip;
  }

  void main() {
    vUv = uv;
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);
    float env = sin(p * 3.14159265);

    float y01 = uv.y;
    float x01 = uv.x; // 0 along tear seam -> 1 curling outward
    float seamX = tearProfile(y01, ease);

    float curlAngle = x01 * 1.65 * env;
    float radius = 0.048 * env + 0.004;
    float dx = sin(curlAngle) * radius * 0.72;
    float dz = (1.0 - cos(curlAngle)) * radius * 1.6;

    float wx = ((seamX - 0.5) * 2.0 * uAspect + dx) * 1.45;
    float wy = (y01 - 0.5) * 2.0 * 1.45;
    vShade = 0.62 + 0.48 * cos(curlAngle * 0.8);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(wx, wy, dz + 0.01, 1.0);
  }
`;

const CURL_FLAP_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying float vShade;

  void main() {
    float fadeOut = 1.0 - smoothstep(0.12, 0.78, vUv.x);
    float fiber = 0.92 + 0.08 * sin(vUv.y * 140.0 + vUv.x * 24.0);
    vec3 col = vec3(0.94, 0.91, 0.84) * vShade * fiber;
    gl_FragColor = vec4(col, fadeOut * 0.62);
  }
`;

class TearTransitionInstance implements TransitionInstance {
  private readonly bgScene = new THREE.Scene();
  private readonly orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly fxScene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;

  private readonly bgGeo: THREE.PlaneGeometry;
  private readonly bgMat: THREE.ShaderMaterial;
  private readonly passthroughMat: THREE.ShaderMaterial;
  private readonly bgMesh: THREE.Mesh;

  private readonly flapGeo: THREE.PlaneGeometry;
  private readonly flapMat: THREE.ShaderMaterial;

  private readonly shredGeo: THREE.InstancedBufferGeometry;
  private readonly shredMat: THREE.ShaderMaterial;

  constructor(quality: QualityTier) {
    this.camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 20);
    this.camera.position.set(0, 0, 3.5);
    this.camera.lookAt(0, 0, 0);

    this.bgGeo = new THREE.PlaneGeometry(2, 2);
    this.passthroughMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_TRANSITION_VERT,
      fragmentShader: PASSTHROUGH_TRANSITION_FRAG,
      uniforms: { uTex: { value: null } },
      depthTest: false,
      depthWrite: false,
    });
    this.bgMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_TRANSITION_VERT,
      fragmentShader: TEAR_COMPOSITE_FRAG,
      uniforms: {
        uTexA: { value: null },
        uTexB: { value: null },
        uProgress: { value: 0 },
        uAspect: { value: 16 / 9 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.bgMesh = new THREE.Mesh(this.bgGeo, this.bgMat);
    this.bgScene.add(this.bgMesh);

    // 3D curling paper edge flap ribbon
    this.flapGeo = new THREE.PlaneGeometry(1, 1, 8, 48);
    this.flapMat = new THREE.ShaderMaterial({
      vertexShader: CURL_FLAP_VERT,
      fragmentShader: CURL_FLAP_FRAG,
      uniforms: {
        uProgress: { value: 0 },
        uAspect: { value: 16 / 9 },
      },
      transparent: true,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
    });
    const flapMesh = new THREE.Mesh(this.flapGeo, this.flapMat);
    flapMesh.frustumCulled = false;
    this.fxScene.add(flapMesh);

    // GPU-instanced fluttering torn paper confetti shreds
    const shredCount = quality === 'high' ? 120 : quality === 'balanced' ? 84 : 44;
    const base = new THREE.PlaneGeometry(0.11, 0.08, 4, 2);
    this.shredGeo = new THREE.InstancedBufferGeometry();
    this.shredGeo.index = base.index;
    this.shredGeo.setAttribute('position', base.getAttribute('position'));
    this.shredGeo.setAttribute('uv', base.getAttribute('uv'));

    const seeds = new Float32Array(shredCount * 4);
    const spins = new Float32Array(shredCount * 4);
    let s = 42019;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    for (let i = 0; i < shredCount; i++) {
      seeds[i * 4] = rand();                     // spawnY
      seeds[i * 4 + 1] = rand();                 // phaseOffset
      seeds[i * 4 + 2] = 0.6 + rand() * 0.9;     // speed
      seeds[i * 4 + 3] = 0.5 + rand() * 1.15;    // scale

      spins[i * 4] = (rand() - 0.5) * 2.0;       // rx
      spins[i * 4 + 1] = (rand() - 0.5) * 2.0;   // ry
      spins[i * 4 + 2] = (rand() - 0.5) * 2.0;   // rz
      spins[i * 4 + 3] = rand();                 // driftX
    }
    this.shredGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    this.shredGeo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spins, 4));
    this.shredGeo.instanceCount = shredCount;
    base.dispose();

    this.shredMat = new THREE.ShaderMaterial({
      vertexShader: SHRED_VERT,
      fragmentShader: SHRED_FRAG,
      uniforms: {
        uProgress: { value: 0 },
        uAspect: { value: 16 / 9 },
      },
      transparent: true,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
    });
    const shredMesh = new THREE.Mesh(this.shredGeo, this.shredMat);
    shredMesh.frustumCulled = false;
    this.fxScene.add(shredMesh);
  }

  render(ctx: TransitionRenderContext): void {
    const p = Math.max(0, Math.min(1, ctx.progress));

    // Exact endpoint continuity: p <= 0 -> A, p >= 1 -> B
    if (p <= 0.0001) {
      this.passthroughMat.uniforms['uTex']!.value = ctx.textureA;
      this.bgMesh.material = this.passthroughMat;
      ctx.renderer.setRenderTarget(ctx.target);
      ctx.renderer.clear(true, true, false);
      ctx.renderer.render(this.bgScene, this.orthoCamera);
      return;
    }
    if (p >= 0.9999) {
      this.passthroughMat.uniforms['uTex']!.value = ctx.textureB;
      this.bgMesh.material = this.passthroughMat;
      ctx.renderer.setRenderTarget(ctx.target);
      ctx.renderer.clear(true, true, false);
      ctx.renderer.render(this.bgScene, this.orthoCamera);
      return;
    }

    const aspect = ctx.width / Math.max(1, ctx.height);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.bgMat.uniforms['uTexA']!.value = ctx.textureA;
    this.bgMat.uniforms['uTexB']!.value = ctx.textureB;
    this.bgMat.uniforms['uProgress']!.value = p;
    this.bgMat.uniforms['uAspect']!.value = aspect;
    this.bgMesh.material = this.bgMat;

    this.flapMat.uniforms['uProgress']!.value = p;
    this.flapMat.uniforms['uAspect']!.value = aspect;
    this.shredMat.uniforms['uProgress']!.value = p;
    this.shredMat.uniforms['uAspect']!.value = aspect;

    const prevAutoClear = ctx.renderer.autoClear;
    ctx.renderer.autoClear = false;
    ctx.renderer.setRenderTarget(ctx.target);
    ctx.renderer.clear(true, true, false);
    ctx.renderer.render(this.bgScene, this.orthoCamera);
    ctx.renderer.clearDepth();
    ctx.renderer.render(this.fxScene, this.camera);
    ctx.renderer.autoClear = prevAutoClear;
  }

  dispose(): void {
    this.bgGeo.dispose();
    this.bgMat.dispose();
    this.passthroughMat.dispose();
    this.flapGeo.dispose();
    this.flapMat.dispose();
    this.shredGeo.dispose();
    this.shredMat.dispose();
  }
}

export const tearTransition: TransitionDef = {
  id: 'tear',
  depthMode: 'none',
  create(_renderer: THREE.WebGLRenderer, quality: QualityTier): TransitionInstance {
    return new TearTransitionInstance(quality);
  },
};
