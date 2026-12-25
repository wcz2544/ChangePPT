import * as THREE from 'three';
import type { SampleFrame, SceneContext, SceneRenderLayerHook } from '../authoring/types.js';
import type { EnvironmentPreset } from '../lookdev/environment.js';

export interface SplitComparatorOptions {
  initialSplit?: number;
  minSplit?: number;
  maxSplit?: number;
  dividerColor?: string;
  /** Optional procedural HDR IBL preset for left world (auto-defaults to 'studio' if unset). */
  environmentLeft?: EnvironmentPreset;
  /** Optional procedural HDR IBL preset for right world (auto-defaults to 'daylight' if unset). */
  environmentRight?: EnvironmentPreset;
  worldLeft: THREE.Scene;
  worldRight: THREE.Scene;
  cameraLeft: THREE.PerspectiveCamera;
  cameraRight: THREE.PerspectiveCamera;
  onUpdateWorlds?: (frame: SampleFrame, splitX: number) => void;
}

const SPLIT_COMPOSITE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const SPLIT_COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D uLeftTex;
  uniform sampler2D uRightTex;
  uniform float uSplitX;
  uniform vec2 uResolution;
  uniform vec3 uDividerColor;
  uniform float uHover;
  varying vec2 vUv;

  void main() {
    vec3 leftCol = texture2D(uLeftTex, vUv).rgb;
    vec3 rightCol = texture2D(uRightTex, vUv).rgb;

    float aspect = uResolution.x / max(uResolution.y, 1.0);
    float dx = vUv.x - uSplitX;
    float pxDist = abs(dx) * uResolution.x;

    // Crisp anti-aliased edge
    float sideMask = smoothstep(-1.0 / uResolution.x, 1.0 / uResolution.x, dx);
    vec3 col = mix(leftCol, rightCol, sideMask);

    // Subtle directional contrast shadow beside the seam
    float seamShadow = exp(-pxDist * 0.09) * 0.18;
    col *= (1.0 - seamShadow);

    // Glowing optical vertical divider line
    float lineCore = 1.0 - smoothstep(1.0, 2.2, pxDist);
    float lineGlow = exp(-pxDist * 0.16) * (0.45 + 0.35 * uHover);
    col += uDividerColor * (lineCore * 1.45 + lineGlow * 0.65);

    // Center draggable glass pill handle with twin chevrons
    vec2 handleDelta = vec2(dx * aspect, vUv.y - 0.5);
    float handleDist = length(handleDelta);
    float r = 0.036 + uHover * 0.004;
    float disc = 1.0 - smoothstep(r - 0.003, r + 0.002, handleDist);
    float ring = 1.0 - smoothstep(0.002, 0.0055, abs(handleDist - r));

    // Inner dark glass disc
    col = mix(col, vec3(0.04, 0.055, 0.085), disc * 0.82);
    col += uDividerColor * ring * (1.1 + uHover * 0.4);

    // Left / right chevron arrows inside handle
    float chY = abs(handleDelta.y);
    float leftArrow = step(chY, 0.011) * (1.0 - smoothstep(0.0018, 0.0038, abs((handleDelta.x + 0.012) - chY * 0.72)));
    float rightArrow = step(chY, 0.011) * (1.0 - smoothstep(0.0018, 0.0038, abs((handleDelta.x - 0.012) + chY * 0.72)));
    col = mix(col, vec3(1.0), clamp((leftArrow + rightArrow) * disc, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface SplitComparatorHandle {
  getSplitX(): number;
  setSplitX(value: number): void;
  nudge(delta: number): void;
  renderStage: SceneRenderLayerHook['renderStage'];
  dispose(): void;
}

export function createSplitComparator(
  ctx: SceneContext,
  opts: SplitComparatorOptions,
): SplitComparatorHandle {
  const minSplit = opts.minSplit ?? 0.08;
  const maxSplit = opts.maxSplit ?? 0.92;
  const clampSplit = (v: number) => Math.max(minSplit, Math.min(maxSplit, v));
  let internalSplit = clampSplit(ctx.getPointerOverride() ?? opts.initialSplit ?? 0.5);
  let isDragging = false;

  // Automatically equip both contrasting 3D sub-worlds with procedural HDR IBL if not already set!
  if (!opts.worldLeft.environment && opts.environmentLeft !== 'none') {
    ctx.gfx.applyEnvironment(opts.environmentLeft ?? 'studio', 1.0, opts.worldLeft);
  }
  if (!opts.worldRight.environment && opts.environmentRight !== 'none') {
    ctx.gfx.applyEnvironment(opts.environmentRight ?? 'daylight', 1.0, opts.worldRight);
  }

  const gl = ctx.gfx.renderer.getContext();
  const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  const hasFloat = Boolean(
    (isWebGL2 && gl.getExtension('EXT_color_buffer_float')) ||
      gl.getExtension('EXT_color_buffer_half_float'),
  );

  const makeTarget = () =>
    new THREE.WebGLRenderTarget(Math.max(1, ctx.gfx.width), Math.max(1, ctx.gfx.height), {
      type: hasFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });

  const leftRT = ctx.scope.track(makeTarget());
  const rightRT = ctx.scope.track(makeTarget());

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = ctx.scope.track(new THREE.PlaneGeometry(2, 2));
  const dividerColor = new THREE.Color(opts.dividerColor ?? '#9ec5ff');

  const compMat = ctx.scope.track(
    new THREE.ShaderMaterial({
      vertexShader: SPLIT_COMPOSITE_VERT,
      fragmentShader: SPLIT_COMPOSITE_FRAG,
      uniforms: {
        uLeftTex: { value: leftRT.texture },
        uRightTex: { value: rightRT.texture },
        uSplitX: { value: internalSplit },
        uResolution: { value: new THREE.Vector2(ctx.gfx.width, ctx.gfx.height) },
        uDividerColor: { value: new THREE.Vector3(dividerColor.r, dividerColor.g, dividerColor.b) },
        uHover: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    }),
  );

  const quadMesh = new THREE.Mesh(quadGeo, compMat);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  const setSplitX = (v: number) => {
    internalSplit = clampSplit(v);
    ctx.setPointerOverride(internalSplit);
  };

  // Register pointer drag handler from player canvas (with pointer capture managed by player)
  if (ctx.onPointerDrag) {
    ctx.onPointerDrag((_dx, normX, _normY, phase) => {
      if (phase === 'down') {
        isDragging = true;
        setSplitX(normX);
      } else if (phase === 'move' && isDragging) {
        setSplitX(normX);
      } else if (phase === 'up') {
        isDragging = false;
      }
    });
  }

  // Expose initial split override & interactive capability for telemetry
  ctx.registerCapability?.('interactive-divider');
  ctx.setPointerOverride(internalSplit);

  // Keyboard [ / ] adjustment scoped cleanly to scene lifetime
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (e.key === '[') {
      e.preventDefault();
      setSplitX(internalSplit - 0.06);
      window.dispatchEvent(new Event('resize'));
    } else if (e.key === ']') {
      e.preventDefault();
      setSplitX(internalSplit + 0.06);
      window.dispatchEvent(new Event('resize'));
    }
  };
  window.addEventListener('keydown', onKeyDown, { signal: ctx.scope.signal });

  const renderStage: SceneRenderLayerHook['renderStage'] = (renderer, target, frame) => {
    // Allow QA inputSnapshot or live pointer drag to control the divider deterministically
    const snapSplit = frame.inputSnapshot?.dividerX;
    const overrideVal = ctx.getPointerOverride();
    const activeSplit = clampSplit(
      snapSplit !== undefined ? snapSplit : overrideVal !== null ? overrideVal : internalSplit,
    );
    internalSplit = activeSplit;

    const w = Math.max(1, target.width);
    const h = Math.max(1, target.height);
    if (leftRT.width !== w || leftRT.height !== h) {
      leftRT.setSize(w, h);
      rightRT.setSize(w, h);
    }

    const aspect = w / h;
    opts.cameraLeft.aspect = aspect;
    opts.cameraLeft.updateProjectionMatrix();
    opts.cameraRight.aspect = aspect;
    opts.cameraRight.updateProjectionMatrix();

    if (opts.onUpdateWorlds) {
      opts.onUpdateWorlds(frame, activeSplit);
    }

    // 1. Render Left contrasting 3D world into leftRT
    renderer.setRenderTarget(leftRT);
    renderer.clear(true, true, false);
    renderer.render(opts.worldLeft, opts.cameraLeft);

    // 2. Render Right contrasting 3D world into rightRT
    renderer.setRenderTarget(rightRT);
    renderer.clear(true, true, false);
    renderer.render(opts.worldRight, opts.cameraRight);

    // 3. Composite both FBOs with draggable optical seam directly into Stage_Linear
    compMat.uniforms['uLeftTex']!.value = leftRT.texture;
    compMat.uniforms['uRightTex']!.value = rightRT.texture;
    compMat.uniforms['uSplitX']!.value = activeSplit;
    compMat.uniforms['uResolution']!.value.set(w, h);
    const distToSeam = Math.abs((frame.inputSnapshot?.pointerX ?? ctx.input.pointerX) - activeSplit);
    compMat.uniforms['uHover']!.value = isDragging ? 1.0 : Math.max(0, 1.0 - distToSeam * 10.0);

    renderer.setRenderTarget(target);
    renderer.clear(true, true, false);
    renderer.render(quadScene, quadCamera);
  };

  ctx.gfx.setCustomStageRenderer({ renderStage });

  const handle: SplitComparatorHandle = {
    getSplitX: () => internalSplit,
    setSplitX,
    nudge: (delta: number) => setSplitX(internalSplit + delta),
    renderStage,
    dispose: () => {
      ctx.gfx.setCustomStageRenderer(null);
    },
  };

  ctx.scope.onDispose(() => handle.dispose());
  return handle;
}
