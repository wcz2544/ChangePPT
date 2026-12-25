import * as THREE from 'three';
import type {
  QualityTier,
  TransitionDef,
  TransitionInstance,
  TransitionRenderContext,
} from '../authoring/types.js';
import { FULLSCREEN_TRANSITION_VERT, PASSTHROUGH_TRANSITION_FRAG } from './shared.js';

const FLAP_TILE_VERT = /* glsl */ `
  attribute vec4 aTileRect;  // u0, v0, u1, v1
  attribute vec2 aTileMeta;  // delay [0..1], seed

  uniform float uProgress;
  uniform vec2 uPlaneSize;   // planeW, planeH
  uniform vec2 uGrid;        // cols, rows

  varying vec2 vUvA;
  varying vec2 vUvB;
  varying vec2 vLocalUv;
  varying vec3 vNormalView;
  varying float vFlipAmt;

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    // Stagger each departure-board flap across the grid (left->right, top->bottom)
    float delay = aTileMeta.x * 0.48;
    float localP = clamp((p - delay) / 0.52, 0.0, 1.0);
    // Slight mechanical overshoot detent as the flap clicks into place
    float angle;
    if (localP < 0.85) {
      float t = localP / 0.85;
      angle = t * t * (3.0 - 2.0 * t) * 3.14159265;
    } else {
      float t = (localP - 0.85) / 0.15;
      angle = 3.14159265 + sin(t * 3.14159265) * 0.09 * (1.0 - t);
    }

    vec2 cellSize = uPlaneSize / uGrid;
    vec2 cellCenterUv = (aTileRect.xy + aTileRect.zw) * 0.5;
    vec2 cellCenterWorld = (cellCenterUv - 0.5) * uPlaneSize;

    // Slight shrink gap gives authentic machined split-flap board seam when flipping
    float flipEnv = sin(clamp(localP, 0.0, 1.0) * 3.14159265);
    float gapScale = 1.0 - flipEnv * 0.055;
    vec3 localPos = vec3(position.x * cellSize.x * gapScale, position.y * cellSize.y * gapScale, 0.0);

    // Rotate around X axis (split-flap horizontal axle)
    float cs = cos(angle);
    float sn = sin(angle);
    vec3 rotPos = vec3(
      localPos.x,
      localPos.y * cs - localPos.z * sn,
      localPos.y * sn + localPos.z * cs
    );
    // Subtle forward arc lift so rotating tiles never z-fight neighbors
    rotPos.z += flipEnv * 0.14;

    vec3 rotNormal = vec3(0.0, -sn, cs);
    vec3 worldPos = vec3(cellCenterWorld, 0.0) + rotPos;

    vLocalUv = uv;
    vUvA = mix(aTileRect.xy, aTileRect.zw, uv);
    // Reverse face shows upright Scene B once flipped 180 deg around X
    vUvB = mix(aTileRect.xy, aTileRect.zw, vec2(uv.x, 1.0 - uv.y));
    vNormalView = normalize(normalMatrix * rotNormal);
    vFlipAmt = flipEnv;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

const FLAP_TILE_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  varying vec2 vUvA;
  varying vec2 vUvB;
  varying vec2 vLocalUv;
  varying vec3 vNormalView;
  varying float vFlipAmt;

  void main() {
    vec3 frontCol = texture2D(uTexA, vUvA).rgb;
    vec3 backCol = texture2D(uTexB, vUvB).rgb;
    vec3 baseCol = gl_FrontFacing ? frontCol : backCol;

    float facing = gl_FrontFacing ? 1.0 : -1.0;
    vec3 n = normalize(vNormalView * facing);
    vec3 l = normalize(vec3(-0.35, 0.72, 0.85));
    vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));

    float ndotl = max(dot(n, l), 0.0);
    // Perspective tilt darkening + restrained crisp specular glint while mid-flip
    float light = mix(1.0, 0.56 + 0.54 * ndotl, vFlipAmt);
    float spec = pow(max(dot(n, h), 0.0), 36.0) * 0.14 * vFlipAmt;

    // Slight darkening on back-face edge + brushed horizontal split-flap center axle seam
    float dHinge = (vLocalUv.y - 0.5) * 32.0;
    float hingeSeam = 1.0 - vFlipAmt * 0.28 * exp(-(dHinge * dHinge));
    float border = min(min(vLocalUv.x, 1.0 - vLocalUv.x), min(vLocalUv.y, 1.0 - vLocalUv.y));
    float bezelAO = mix(1.0, smoothstep(0.0, 0.08, border) * 0.88 + 0.12, vFlipAmt);
    float backDim = gl_FrontFacing ? 1.0 : mix(1.0, 0.86, vFlipAmt);

    vec3 col = baseCol * light * hingeSeam * bezelAO * backDim + vec3(1.0, 0.96, 0.92) * spec;
    gl_FragColor = vec4(col, 1.0);
  }
`;

class FlapsTransitionInstance implements TransitionInstance {
  private readonly cols = 12;
  private readonly rows = 7;
  private readonly scene = new THREE.Scene();
  private readonly bgScene = new THREE.Scene();
  private readonly orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly camera: THREE.PerspectiveCamera;
  private readonly camDist = 3.2;
  private readonly fovDeg = 40;

  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly bgGeo: THREE.PlaneGeometry;
  private readonly bgMat: THREE.ShaderMaterial;
  private readonly passthroughMat: THREE.ShaderMaterial;
  private readonly bgMesh: THREE.Mesh;

  constructor(_quality: QualityTier) {
    this.camera = new THREE.PerspectiveCamera(this.fovDeg, 16 / 9, 0.1, 20);
    this.camera.position.set(0, 0, this.camDist);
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
      fragmentShader: /* glsl */ `
        uniform sampler2D uTexB;
        uniform float uDim;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(texture2D(uTexB, vUv).rgb * (1.0 - uDim), 1.0);
        }
      `,
      uniforms: { uTexB: { value: null }, uDim: { value: 0.45 } },
      depthTest: false,
      depthWrite: false,
    });
    this.bgMesh = new THREE.Mesh(this.bgGeo, this.bgMat);
    this.bgScene.add(this.bgMesh);

    const total = this.cols * this.rows;
    const base = new THREE.PlaneGeometry(1, 1, 1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.geo.setAttribute('uv', base.getAttribute('uv'));

    const rects = new Float32Array(total * 4);
    const meta = new Float32Array(total * 2);

    let idx = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const u0 = c / this.cols;
        const u1 = (c + 1) / this.cols;
        const v0 = r / this.rows;
        const v1 = (r + 1) / this.rows;
        rects[idx * 4] = u0;
        rects[idx * 4 + 1] = v0;
        rects[idx * 4 + 2] = u1;
        rects[idx * 4 + 3] = v1;

        // Deterministic staggered diagonal departure-board wave
        const hash = Math.abs(Math.sin((c * 12.9898 + r * 78.233) * 1.13)) % 1;
        const wave = (c / Math.max(1, this.cols - 1)) * 0.52 + ((this.rows - 1 - r) / Math.max(1, this.rows - 1)) * 0.34;
        meta[idx * 2] = Math.min(1, wave + hash * 0.14);
        meta[idx * 2 + 1] = hash;
        idx += 1;
      }
    }

    this.geo.setAttribute('aTileRect', new THREE.InstancedBufferAttribute(rects, 4));
    this.geo.setAttribute('aTileMeta', new THREE.InstancedBufferAttribute(meta, 2));
    this.geo.instanceCount = total;
    base.dispose();

    this.mat = new THREE.ShaderMaterial({
      vertexShader: FLAP_TILE_VERT,
      fragmentShader: FLAP_TILE_FRAG,
      uniforms: {
        uTexA: { value: null },
        uTexB: { value: null },
        uProgress: { value: 0 },
        uPlaneSize: { value: new THREE.Vector2(4, 2.25) },
        uGrid: { value: new THREE.Vector2(this.cols, this.rows) },
      },
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    });

    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  render(ctx: TransitionRenderContext): void {
    const p = Math.max(0, Math.min(1, ctx.progress));

    // Exact endpoint continuity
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
    const planeH = 2 * this.camDist * Math.tan(THREE.MathUtils.degToRad(this.fovDeg * 0.5));
    const planeW = planeH * aspect;

    this.bgMat.uniforms['uTexB']!.value = ctx.textureB;
    this.bgMat.uniforms['uDim']!.value = 0.24 * Math.sin(p * Math.PI);
    this.bgMesh.material = this.bgMat;

    this.mat.uniforms['uTexA']!.value = ctx.textureA;
    this.mat.uniforms['uTexB']!.value = ctx.textureB;
    this.mat.uniforms['uProgress']!.value = p;
    this.mat.uniforms['uPlaneSize']!.value.set(planeW, planeH);

    const prevAutoClear = ctx.renderer.autoClear;
    ctx.renderer.autoClear = false;
    ctx.renderer.setRenderTarget(ctx.target);
    ctx.renderer.clear(true, true, false);
    ctx.renderer.render(this.bgScene, this.orthoCamera);
    ctx.renderer.clearDepth();
    ctx.renderer.render(this.scene, this.camera);
    ctx.renderer.autoClear = prevAutoClear;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.bgGeo.dispose();
    this.bgMat.dispose();
    this.passthroughMat.dispose();
  }
}

export const flapsTransition: TransitionDef = {
  id: 'flaps',
  depthMode: 'none',
  create(_renderer: THREE.WebGLRenderer, quality: QualityTier): TransitionInstance {
    return new FlapsTransitionInstance(quality);
  },
};
