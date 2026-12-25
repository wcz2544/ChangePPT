import * as THREE from 'three';
import type {
  QualityTier,
  TransitionDef,
  TransitionInstance,
  TransitionRenderContext,
} from '../authoring/types.js';
import { QUALITY_PROFILES } from '../render/quality.js';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const FOLD_PANEL_VERT = /* glsl */ `
  uniform vec2 uUvMin;
  uniform vec2 uUvMax;
  varying vec2 vTexUv;
  varying vec3 vNormalView;
  varying vec3 vWorldPos;
  varying float vCrease;

  void main() {
    vTexUv = mix(uUvMin, uUvMax, uv);
    vCrease = uv.x; // 0 along hinge, 1 along outer edge
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FOLD_PANEL_FRAG = /* glsl */ `
  uniform sampler2D uSceneTex;
  uniform float uFoldAmount;
  uniform float uFlipUvX;
  uniform float uPanelSide; // 0 = left fixed/tilted, 1 = right hinged
  uniform vec3 uLightDir;
  uniform float uShadowDim;

  varying vec2 vTexUv;
  varying vec3 vNormalView;
  varying vec3 vWorldPos;
  varying float vCrease;

  void main() {
    vec3 frontColor = texture2D(uSceneTex, vTexUv).rgb;
    float facing = gl_FrontFacing ? 1.0 : -1.0;

    // Origami paper reverse side (rich textured warm-slate matte stock)
    float grain = fract(sin(dot(vTexUv * 420.0, vec2(12.9898, 78.233))) * 43758.5453);
    float fiber = sin(vTexUv.x * 160.0 + grain * 2.0) * 0.015 + cos(vTexUv.y * 210.0) * 0.01;
    vec3 paperBack = vec3(0.42, 0.44, 0.49) * (0.94 + 0.06 * grain + fiber);

    vec3 n = normalize(vNormalView * facing);
    vec3 l = normalize(uLightDir);
    float ndotl = max(dot(n, l), 0.0);

    // Subtle specular sheen along crease when catching key light
    vec3 v = vec3(0.0, 0.0, 1.0);
    vec3 h = normalize(l + v);
    float spec = pow(max(dot(n, h), 0.0), 32.0) * 0.24 * uFoldAmount;

    // At p=0 (uFoldAmount=0), preserve Scene A pixel values EXACTLY (unlit pass-through)
    float lightFactor = mix(1.0, 0.36 + 0.88 * ndotl, uFoldAmount);

    // Contact crease AO shadow near the fold hinge & crisp bevel highlight
    float hingeDist = uPanelSide > 0.5 ? vCrease : (1.0 - vCrease);
    float creaseAO = 1.0 - uFoldAmount * 0.34 * exp(-hingeDist * 7.5);
    float edgeRim = uFoldAmount * 0.28 * exp(-hingeDist * 36.0);

    // Reverse face shows textured matte origami back blended with faint ink bleed-through
    vec3 baseCol = gl_FrontFacing
      ? frontColor
      : mix(paperBack, frontColor * 0.42 + paperBack * 0.52, 0.32);

    vec3 lit = baseCol * lightFactor * creaseAO * (1.0 - uShadowDim)
      + vec3(1.0, 0.96, 0.9) * spec
      + vec3(0.85, 0.9, 1.0) * edgeRim;

    // Keep exact frontColor when completely flat (p = 0)
    vec3 finalCol = mix(frontColor, lit, step(0.0001, uFoldAmount));
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const BACKDROP_FRAG = /* glsl */ `
  uniform sampler2D uSceneB;
  uniform float uShadowAlpha;
  uniform float uFoldProgress;
  uniform float uSweepX;
  varying vec2 vUv;

  void main() {
    vec3 col = texture2D(uSceneB, vUv).rgb;
    // Projected soft shadow cast by the folding paper wing onto Scene B
    float distToWing = vUv.x - uSweepX;
    float castMask = smoothstep(-0.32, 0.04, distToWing) * (1.0 - smoothstep(0.04, 0.36, distToWing));
    float shadow = castMask * uShadowAlpha * 0.58;
    // Subtle rim darkening under fold sweep
    float creaseLine = exp(-abs(vUv.x - uSweepX) * 45.0) * uShadowAlpha * 0.22;
    col *= (1.0 - shadow - creaseLine);
    gl_FragColor = vec4(col, 1.0);
  }
`;

class FoldTransitionInstance implements TransitionInstance {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly bgScene = new THREE.Scene();

  private readonly leftHinge = new THREE.Group();
  private readonly rightHinge = new THREE.Group();
  private readonly rightTipHinge = new THREE.Group();

  private readonly leftMesh: THREE.Mesh;
  private readonly midMesh: THREE.Mesh;
  private readonly tipMesh: THREE.Mesh;
  private readonly bgMesh: THREE.Mesh;
  private readonly shadowPlane: THREE.Mesh;

  private readonly leftMat: THREE.ShaderMaterial;
  private readonly midMat: THREE.ShaderMaterial;
  private readonly tipMat: THREE.ShaderMaterial;
  private readonly bgMat: THREE.ShaderMaterial;
  private readonly shadowCasterMat: THREE.MeshBasicMaterial;
  private readonly shadowReceiverMat: THREE.ShadowMaterial;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly shadowScene = new THREE.Scene();
  private readonly shadowLeftHinge = new THREE.Group();
  private readonly shadowRightHinge = new THREE.Group();
  private readonly shadowRightTipHinge = new THREE.Group();

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly fovDeg = 42;
  private readonly camDist = 2.6;
  private lastAspect = 16 / 9;

  constructor(private readonly renderer: THREE.WebGLRenderer, quality: QualityTier) {
    this.camera = new THREE.PerspectiveCamera(this.fovDeg, this.lastAspect, 0.1, 20);
    this.camera.position.set(0, 0, this.camDist);
    this.camera.lookAt(0, 0, 0);

    const shadowMapSize = QUALITY_PROFILES[quality].shadowMapSize;
    this.keyLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    this.keyLight.position.set(-2.4, 2.8, 3.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 12;
    this.keyLight.shadow.camera.left = -4;
    this.keyLight.shadow.camera.right = 4;
    this.keyLight.shadow.camera.top = 3;
    this.keyLight.shadow.camera.bottom = -3;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.radius = 3;

    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.35);
    this.shadowScene.add(this.keyLight, this.ambientLight);

    // Background plane showing Scene B underneath (full screen ortho pass)
    const bgGeo = new THREE.PlaneGeometry(2, 2);
    this.bgMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: BACKDROP_FRAG,
      uniforms: {
        uSceneB: { value: null },
        uShadowAlpha: { value: 0 },
        uFoldProgress: { value: 0 },
        uSweepX: { value: 0.5 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.bgMesh = new THREE.Mesh(bgGeo, this.bgMat);
    this.bgScene.add(this.bgMesh);

    // Three origami panels covering full frustum width at z=0:
    // Left half [0..0.5], Middle fold flap [0.5..0.75], Outer tip flap [0.75..1.0]
    const panelGeo = new THREE.PlaneGeometry(1, 1, 16, 16);

    const makePanelMat = (u0: number, u1: number, side: number) =>
      new THREE.ShaderMaterial({
        vertexShader: FOLD_PANEL_VERT,
        fragmentShader: FOLD_PANEL_FRAG,
        uniforms: {
          uSceneTex: { value: null },
          uUvMin: { value: new THREE.Vector2(u0, 0) },
          uUvMax: { value: new THREE.Vector2(u1, 1) },
          uFoldAmount: { value: 0 },
          uFlipUvX: { value: 0 },
          uPanelSide: { value: side },
          uLightDir: { value: new THREE.Vector3(-0.55, 0.62, 0.72).normalize() },
          uShadowDim: { value: 0 },
        },
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: true,
      });

    this.leftMat = makePanelMat(0.0, 0.5, 0.0);
    this.midMat = makePanelMat(0.5, 0.75, 1.0);
    this.tipMat = makePanelMat(0.75, 1.0, 1.0);

    // Left panel anchored at x = -planeW/2 (left screen edge), extends right to crease (x=0)
    this.leftMesh = new THREE.Mesh(panelGeo, this.leftMat);
    this.leftHinge.add(this.leftMesh);

    // Middle panel hinged at center crease (x=0), extends right
    this.midMesh = new THREE.Mesh(panelGeo, this.midMat);
    this.rightHinge.add(this.midMesh);

    // Outer tip panel hinged at far edge of middle panel
    this.tipMesh = new THREE.Mesh(panelGeo, this.tipMat);
    this.rightTipHinge.add(this.tipMesh);
    this.rightHinge.add(this.rightTipHinge);

    this.scene.add(this.leftHinge, this.rightHinge);

    // Shadow-map-only proxy geometry casting real Three.js directional shadows onto Scene B plane
    this.shadowCasterMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
    this.shadowCasterMat.colorWrite = false;
    this.shadowCasterMat.depthWrite = true;

    this.shadowReceiverMat = new THREE.ShadowMaterial({ opacity: 0.42 });
    const shadowRecvGeo = new THREE.PlaneGeometry(1, 1);
    this.shadowPlane = new THREE.Mesh(shadowRecvGeo, this.shadowReceiverMat);
    this.shadowPlane.receiveShadow = true;
    this.shadowPlane.position.z = -0.02;
    this.shadowScene.add(this.shadowPlane);

    const scLeft = new THREE.Mesh(panelGeo, this.shadowCasterMat);
    scLeft.castShadow = true;
    const scMid = new THREE.Mesh(panelGeo, this.shadowCasterMat);
    scMid.castShadow = true;
    const scTip = new THREE.Mesh(panelGeo, this.shadowCasterMat);
    scTip.castShadow = true;

    this.shadowLeftHinge.add(scLeft);
    this.shadowRightHinge.add(scMid);
    this.shadowRightTipHinge.add(scTip);
    this.shadowRightHinge.add(this.shadowRightTipHinge);
    this.shadowScene.add(this.shadowLeftHinge, this.shadowRightHinge);

    this.disposables.push(
      bgGeo,
      panelGeo,
      shadowRecvGeo,
      this.leftMat,
      this.midMat,
      this.tipMat,
      this.bgMat,
      this.shadowCasterMat,
      this.shadowReceiverMat,
    );
  }

  private layoutPanels(aspect: number): { planeW: number; planeH: number } {
    const planeH = 2 * this.camDist * Math.tan(THREE.MathUtils.degToRad(this.fovDeg * 0.5));
    const planeW = planeH * aspect;
    const halfW = planeW * 0.5;
    const qW = planeW * 0.25;

    // Visual meshes
    this.leftMesh.scale.set(halfW, planeH, 1);
    this.leftMesh.position.set(halfW * 0.5, 0, 0);
    this.leftHinge.position.set(-halfW, 0, 0);

    this.midMesh.scale.set(qW, planeH, 1);
    this.midMesh.position.set(qW * 0.5, 0, 0);
    this.rightHinge.position.set(0, 0, 0);

    this.tipMesh.scale.set(qW, planeH, 1);
    this.tipMesh.position.set(qW * 0.5, 0, 0);
    this.rightTipHinge.position.set(qW, 0, 0);

    // Shadow proxies match visual meshes
    this.shadowPlane.scale.set(planeW * 1.15, planeH * 1.15, 1);
    const scLeft = this.shadowLeftHinge.children[0]!;
    scLeft.scale.set(halfW, planeH, 1);
    scLeft.position.set(halfW * 0.5, 0, 0);
    this.shadowLeftHinge.position.set(-halfW, 0, 0);

    const scMid = this.shadowRightHinge.children[0]!;
    scMid.scale.set(qW, planeH, 1);
    scMid.position.set(qW * 0.5, 0, 0);
    this.shadowRightHinge.position.set(0, 0, 0);

    const scTip = this.shadowRightTipHinge.children[0]!;
    scTip.scale.set(qW, planeH, 1);
    scTip.position.set(qW * 0.5, 0, 0);
    this.shadowRightTipHinge.position.set(qW, 0, 0);

    return { planeW, planeH };
  }

  render(ctx: TransitionRenderContext): void {
    const p = Math.max(0, Math.min(1, ctx.progress));
    const aspect = ctx.width / Math.max(1, ctx.height);

    // Exact endpoint continuity: p === 0 shows pure Scene A, p === 1 shows pure Scene B
    if (p <= 0.0001) {
      this.bgMat.uniforms['uSceneB']!.value = ctx.textureA;
      this.bgMat.uniforms['uShadowAlpha']!.value = 0;
      this.renderer.setRenderTarget(ctx.target);
      this.renderer.clear(true, true, false);
      this.renderer.render(this.bgScene, this.orthoCamera);
      return;
    }
    if (p >= 0.9999) {
      this.bgMat.uniforms['uSceneB']!.value = ctx.textureB;
      this.bgMat.uniforms['uShadowAlpha']!.value = 0;
      this.renderer.setRenderTarget(ctx.target);
      this.renderer.clear(true, true, false);
      this.renderer.render(this.bgScene, this.orthoCamera);
      return;
    }

    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const { planeW } = this.layoutPanels(aspect);
    this.lastAspect = aspect;

    // Staged origami fold choreography:
    // Stage 1 (0.00 - 0.60): Right double-flap folds sharply inward revealing Scene B across right half
    // Stage 2 (0.18 - 1.00): Whole folded sheet swings left off-stage around the left spine
    const rightFoldT = smoothstep(0.0, 0.58, p);
    const tipFoldT = smoothstep(0.06, 0.52, p);
    const swingOutT = smoothstep(0.18, 1.0, p);

    const foldAmt = Math.sin(Math.min(1, p * 1.15) * Math.PI);
    const shadowAlpha = Math.sin(p * Math.PI);

    // Slide the whole sheet off-left cleanly near the end so Scene B is 100% unobstructed
    const slideX = -swingOutT * swingOutT * planeW * 1.08;
    const tiltZ = -Math.sin(p * Math.PI) * 0.085;
    const liftZ = Math.sin(p * Math.PI) * 0.14;

    // Right wing hinges left (-Y rotation lifts right edge toward viewer +Z and folds over center)
    const rightAngle = -rightFoldT * Math.PI * 0.86;
    const tipAngle = tipFoldT * Math.PI * 0.34;
    // Left half rotates slightly backwards/left around left spine
    const leftAngle = -swingOutT * Math.PI * 0.62;

    this.leftHinge.position.set(-planeW * 0.5 + slideX, 0, liftZ * 0.4);
    this.leftHinge.rotation.set(0, leftAngle, tiltZ);

    // Keep right hinge joined cleanly to the center edge of the left panel
    const leftCenterX = -planeW * 0.5 + slideX + Math.cos(leftAngle) * (planeW * 0.5);
    const leftCenterZ = liftZ * 0.4 - Math.sin(leftAngle) * (planeW * 0.5);
    this.rightHinge.position.set(leftCenterX, 0, leftCenterZ + 0.008);
    this.rightHinge.rotation.set(0, leftAngle + rightAngle, tiltZ);
    this.rightTipHinge.rotation.set(0, tipAngle, 0);

    // Mirror onto real Three.js shadow-map casters
    this.shadowLeftHinge.position.copy(this.leftHinge.position);
    this.shadowLeftHinge.rotation.copy(this.leftHinge.rotation);
    this.shadowRightHinge.position.copy(this.rightHinge.position);
    this.shadowRightHinge.rotation.copy(this.rightHinge.rotation);
    this.shadowRightTipHinge.rotation.copy(this.rightTipHinge.rotation);

    // Update shader uniforms
    const sweepX = Math.max(0, Math.min(1, 1.0 - rightFoldT * 0.5 - swingOutT * 0.65));
    this.bgMat.uniforms['uSceneB']!.value = ctx.textureB;
    this.bgMat.uniforms['uShadowAlpha']!.value = shadowAlpha;
    this.bgMat.uniforms['uFoldProgress']!.value = p;
    this.bgMat.uniforms['uSweepX']!.value = sweepX;

    const mats = [this.leftMat, this.midMat, this.tipMat];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i]!;
      m.uniforms['uSceneTex']!.value = ctx.textureA;
      m.uniforms['uFoldAmount']!.value = i === 0 ? Math.max(foldAmt * 0.55, swingOutT * 0.85) : Math.max(rightFoldT * 0.95, 0.05);
      m.uniforms['uShadowDim']!.value = i === 0 ? rightFoldT * 0.12 : 0;
    }

    // 1. Render Scene B backdrop into target
    const prevAutoClear = this.renderer.autoClear;
    const prevShadowEnabled = this.renderer.shadowMap.enabled;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(ctx.target);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.bgScene, this.orthoCamera);

    // 2. Render real directional shadow map cast onto Scene B
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.render(this.shadowScene, this.camera);

    // 3. Render 3D origami folding panels on top with depth buffer
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);

    this.renderer.shadowMap.enabled = prevShadowEnabled;
    this.renderer.autoClear = prevAutoClear;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
    this.keyLight.dispose();
  }
}

export const foldTransition: TransitionDef = {
  id: 'fold',
  depthMode: 'none',
  create(renderer: THREE.WebGLRenderer, quality: QualityTier): TransitionInstance {
    return new FoldTransitionInstance(renderer, quality);
  },
};
