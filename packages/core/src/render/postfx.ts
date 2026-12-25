import * as THREE from 'three';
import type { PostFXConfig, QualityTier } from '../authoring/types.js';
import { QUALITY_PROFILES } from './quality.js';
import {
  BLIT_FRAG,
  BLIT_SSAO_FRAG,
  BLOOM_EXTRACT_FRAG,
  BLOOM_UPSAMPLE_FRAG,
  CINEMA_POSTFX_FRAG,
  FULLSCREEN_VERT,
  KAWASE_BLUR_FRAG,
} from './shaders.js';

export interface PostFXParams extends PostFXConfig {
  frameSeed: number;
  blackout?: number;
}

export class RenderPipeline {
  public scene3DHDR: THREE.WebGLRenderTarget;
  public stageLinear: THREE.WebGLRenderTarget;
  public stageA: THREE.WebGLRenderTarget;
  public stageB: THREE.WebGLRenderTarget;
  public compositeLinear: THREE.WebGLRenderTarget;

  private bloomTargets: THREE.WebGLRenderTarget[] = [];
  private bloomUpTargets: THREE.WebGLRenderTarget[] = [];
  private halationTarget: THREE.WebGLRenderTarget;
  private quadScene: THREE.Scene;
  private quadCamera: THREE.OrthographicCamera;
  private quadGeo: THREE.PlaneGeometry;
  private quadMesh: THREE.Mesh;

  private blitMat: THREE.ShaderMaterial;
  private blitAoMat: THREE.ShaderMaterial;
  private crossfadeMat: THREE.ShaderMaterial;
  private extractMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private upsampleMat: THREE.ShaderMaterial;
  private postfxMat: THREE.ShaderMaterial;

  private width = 1280;
  private height = 720;
  private sceneWidth = 1280;
  private sceneHeight = 720;
  private quality: QualityTier = 'balanced';
  private useHalfFloat = true;

  constructor(
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    sceneWidth: number,
    sceneHeight: number,
    quality: QualityTier,
  ) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.sceneWidth = Math.max(1, sceneWidth);
    this.sceneHeight = Math.max(1, sceneHeight);
    this.quality = quality;

    const gl = renderer.getContext();
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const extFloat = isWebGL2 ? gl.getExtension('EXT_color_buffer_float') : null;
    const extHalf = gl.getExtension('EXT_color_buffer_half_float');
    this.useHalfFloat = Boolean(extFloat || extHalf);

    this.scene3DHDR = this.createRT(this.sceneWidth, this.sceneHeight, true);
    this.stageLinear = this.createRT(this.width, this.height, true);
    this.stageA = this.createRT(this.width, this.height, true);
    this.stageB = this.createRT(this.width, this.height, true);
    this.compositeLinear = this.createRT(this.width, this.height, true);
    this.halationTarget = this.createRT(
      Math.max(1, Math.floor(this.width / 4)),
      Math.max(1, Math.floor(this.height / 4)),
      false,
    );
    this.rebuildBloomTargets();

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.blitMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLIT_FRAG,
      uniforms: { uTex: { value: null } },
      depthTest: false,
      depthWrite: false,
    });

    this.blitAoMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLIT_SSAO_FRAG,
      uniforms: {
        uTex: { value: null },
        uDepthTex: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / this.sceneWidth, 1 / this.sceneHeight) },
        uNear: { value: 0.1 },
        uFar: { value: 200.0 },
        uAoStrength: { value: QUALITY_PROFILES[this.quality].aoStrength },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.crossfadeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTexA;
        uniform sampler2D uTexB;
        uniform float uProgress;
        varying vec2 vUv;
        void main() {
          float t = smoothstep(0.0, 1.0, clamp(uProgress, 0.0, 1.0));
          gl_FragColor = mix(texture2D(uTexA, vUv), texture2D(uTexB, vUv), t);
        }
      `,
      uniforms: {
        uTexA: { value: null },
        uTexB: { value: null },
        uProgress: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.extractMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_EXTRACT_FRAG,
      uniforms: {
        uTex: { value: null },
        uThreshold: { value: 0.92 },
        uKnee: { value: 0.45 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: KAWASE_BLUR_FRAG,
      uniforms: {
        uTex: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / this.width, 1 / this.height) },
        uOffset: { value: 1.5 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.upsampleMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_UPSAMPLE_FRAG,
      uniforms: {
        uLowTex: { value: null },
        uHighTex: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / this.width, 1 / this.height) },
        uScatter: { value: 0.56 },
      },
      depthTest: false,
      depthWrite: false,
    });

    const profile = QUALITY_PROFILES[this.quality];
    this.postfxMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CINEMA_POSTFX_FRAG,
      uniforms: {
        uSceneTex: { value: null },
        uBloomTex: { value: null },
        uHalationTex: { value: null },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uBloomStrength: { value: profile.bloomStrength },
        uHalationStrength: { value: profile.halationStrength },
        uCaStrength: { value: profile.caStrength },
        uGrainStrength: { value: profile.grainStrength },
        uFrameSeed: { value: 0 },
        uExposure: { value: 1.05 },
        uContrast: { value: 1.0 },
        uSaturation: { value: 1.0 },
        uLift: { value: new THREE.Vector3(0, 0, 0) },
        uGain: { value: new THREE.Vector3(1, 1, 1) },
        uVignette: { value: 0.34 },
        uFadeToBlack: { value: 0 },
        uToneMap: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.blitMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  private createRT(w: number, h: number, withDepth: boolean): THREE.WebGLRenderTarget {
    const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: this.useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: withDepth,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    if (withDepth) {
      rt.depthTexture = new THREE.DepthTexture(Math.max(1, w), Math.max(1, h));
      rt.depthTexture.type = THREE.UnsignedIntType;
    }
    return rt;
  }

  private rebuildBloomTargets(): void {
    for (const rt of this.bloomTargets) rt.dispose();
    for (const rt of this.bloomUpTargets) rt.dispose();
    this.bloomTargets = [];
    this.bloomUpTargets = [];
    const levels = Math.max(1, QUALITY_PROFILES[this.quality].bloomLevels);
    for (let i = 0; i < levels + 1; i++) {
      const scale = Math.pow(2, i + 1);
      const bw = Math.max(1, Math.floor(this.width / scale));
      const bh = Math.max(1, Math.floor(this.height / scale));
      this.bloomTargets.push(this.createRT(bw, bh, false));
      if (i < levels) {
        this.bloomUpTargets.push(this.createRT(bw, bh, false));
      }
    }
  }

  resize(width: number, height: number, sceneWidth: number, sceneHeight: number, quality: QualityTier): void {
    if (
      width === this.width &&
      height === this.height &&
      sceneWidth === this.sceneWidth &&
      sceneHeight === this.sceneHeight &&
      quality === this.quality
    ) {
      return;
    }
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.sceneWidth = Math.max(1, sceneWidth);
    this.sceneHeight = Math.max(1, sceneHeight);
    this.quality = quality;

    this.scene3DHDR.setSize(this.sceneWidth, this.sceneHeight);
    this.stageLinear.setSize(this.width, this.height);
    this.stageA.setSize(this.width, this.height);
    this.stageB.setSize(this.width, this.height);
    this.compositeLinear.setSize(this.width, this.height);
    this.halationTarget.setSize(
      Math.max(1, Math.floor(this.width / 4)),
      Math.max(1, Math.floor(this.height / 4)),
    );
    this.rebuildBloomTargets();

    const profile = QUALITY_PROFILES[this.quality];
    this.blitAoMat.uniforms['uTexelSize']!.value.set(1 / this.sceneWidth, 1 / this.sceneHeight);
    this.postfxMat.uniforms['uResolution']!.value.set(this.width, this.height);
    this.postfxMat.uniforms['uBloomStrength']!.value = profile.bloomStrength;
    this.postfxMat.uniforms['uHalationStrength']!.value = profile.halationStrength;
    this.postfxMat.uniforms['uCaStrength']!.value = profile.caStrength;
    this.postfxMat.uniforms['uGrainStrength']!.value = profile.grainStrength;
  }

  blit(renderer: THREE.WebGLRenderer, source: THREE.Texture, target: THREE.WebGLRenderTarget | null): void {
    this.blitMat.uniforms['uTex']!.value = source;
    this.quadMesh.material = this.blitMat;
    renderer.setRenderTarget(target);
    renderer.clear(true, true, false);
    renderer.render(this.quadScene, this.quadCamera);
  }

  /**
   * Blits Scene3D_HDR into Stage_Linear with subtle depth-aware screen-space contact AO
   * BEFORE 2D GPU typography is composited (so text never darkens and contact shadows flow into transitions).
   */
  blitWithAO(
    renderer: THREE.WebGLRenderer,
    source: THREE.WebGLRenderTarget,
    near: number,
    far: number,
    aoStrength: number,
    target: THREE.WebGLRenderTarget | null,
  ): void {
    if (aoStrength <= 0.004 || !source.depthTexture) {
      this.blit(renderer, source.texture, target);
      return;
    }
    this.blitAoMat.uniforms['uTex']!.value = source.texture;
    this.blitAoMat.uniforms['uDepthTex']!.value = source.depthTexture;
    this.blitAoMat.uniforms['uTexelSize']!.value.set(1 / source.width, 1 / source.height);
    this.blitAoMat.uniforms['uNear']!.value = near;
    this.blitAoMat.uniforms['uFar']!.value = far;
    this.blitAoMat.uniforms['uAoStrength']!.value = aoStrength;
    this.quadMesh.material = this.blitAoMat;
    renderer.setRenderTarget(target);
    renderer.clear(true, true, false);
    renderer.render(this.quadScene, this.quadCamera);
  }

  crossfade(
    renderer: THREE.WebGLRenderer,
    texA: THREE.Texture,
    texB: THREE.Texture,
    progress: number,
    target: THREE.WebGLRenderTarget | null,
  ): void {
    this.crossfadeMat.uniforms['uTexA']!.value = texA;
    this.crossfadeMat.uniforms['uTexB']!.value = texB;
    this.crossfadeMat.uniforms['uProgress']!.value = progress;
    this.quadMesh.material = this.crossfadeMat;
    renderer.setRenderTarget(target);
    renderer.clear(true, true, false);
    renderer.render(this.quadScene, this.quadCamera);
  }

  renderPostFX(renderer: THREE.WebGLRenderer, source: THREE.WebGLRenderTarget, params: PostFXParams): void {
    const profile = QUALITY_PROFILES[this.quality];

    // 1. Bright extract into bloomTargets[0] (half-res)
    const b0 = this.bloomTargets[0]!;
    this.extractMat.uniforms['uTex']!.value = source.texture;
    this.extractMat.uniforms['uThreshold']!.value = params.bloomThreshold ?? 0.92;
    this.quadMesh.material = this.extractMat;
    renderer.setRenderTarget(b0);
    renderer.render(this.quadScene, this.quadCamera);

    // 2. Dual-Kawase downsample pyramid (bloomTargets[0 -> N])
    let prev = b0;
    for (let i = 1; i < this.bloomTargets.length; i++) {
      const dst = this.bloomTargets[i]!;
      this.blurMat.uniforms['uTex']!.value = prev.texture;
      this.blurMat.uniforms['uTexelSize']!.value.set(1 / prev.width, 1 / prev.height);
      this.blurMat.uniforms['uOffset']!.value = 1.2 + i * 0.45;
      this.quadMesh.material = this.blurMat;
      renderer.setRenderTarget(dst);
      renderer.render(this.quadScene, this.quadCamera);
      prev = dst;
    }

    // 3. Soft wide blur pass for warm film halation from coarsest mip
    this.blurMat.uniforms['uTex']!.value = prev.texture;
    this.blurMat.uniforms['uTexelSize']!.value.set(1 / prev.width, 1 / prev.height);
    this.blurMat.uniforms['uOffset']!.value = 2.4;
    this.quadMesh.material = this.blurMat;
    renderer.setRenderTarget(this.halationTarget);
    renderer.render(this.quadScene, this.quadCamera);

    // 4. Progressive 9-tap tent upsample pyramid back up to half-res (crisp core + silky wide halo!)
    let upTex = prev.texture;
    let upW = prev.width;
    let upH = prev.height;
    for (let i = this.bloomUpTargets.length - 1; i >= 0; i--) {
      const dst = this.bloomUpTargets[i]!;
      const highSrc = this.bloomTargets[i]!;
      this.upsampleMat.uniforms['uLowTex']!.value = upTex;
      this.upsampleMat.uniforms['uHighTex']!.value = highSrc.texture;
      this.upsampleMat.uniforms['uTexelSize']!.value.set(1 / upW, 1 / upH);
      this.upsampleMat.uniforms['uScatter']!.value = 0.56;
      this.quadMesh.material = this.upsampleMat;
      renderer.setRenderTarget(dst);
      renderer.render(this.quadScene, this.quadCamera);
      upTex = dst.texture;
      upW = dst.width;
      upH = dst.height;
    }

    // 5. Unified Cinema PostFX (AgX default / ACES optional) -> Screen
    this.postfxMat.uniforms['uSceneTex']!.value = source.texture;
    this.postfxMat.uniforms['uBloomTex']!.value = upTex;
    this.postfxMat.uniforms['uHalationTex']!.value = this.halationTarget.texture;
    this.postfxMat.uniforms['uBloomStrength']!.value = params.bloomStrength ?? profile.bloomStrength;
    this.postfxMat.uniforms['uHalationStrength']!.value = params.halation ?? profile.halationStrength;
    this.postfxMat.uniforms['uCaStrength']!.value = params.chromaticAberration ?? profile.caStrength;
    this.postfxMat.uniforms['uGrainStrength']!.value = params.grain ?? profile.grainStrength;
    this.postfxMat.uniforms['uFrameSeed']!.value = params.frameSeed;
    this.postfxMat.uniforms['uExposure']!.value = params.exposure ?? 1.05;
    this.postfxMat.uniforms['uContrast']!.value = params.contrast ?? 1.0;
    this.postfxMat.uniforms['uSaturation']!.value = params.saturation ?? 1.0;
    const lift = params.lift;
    if (lift) {
      this.postfxMat.uniforms['uLift']!.value.set(lift[0], lift[1], lift[2]);
    } else {
      this.postfxMat.uniforms['uLift']!.value.set(0, 0, 0);
    }
    const gain = params.gain;
    if (gain) {
      this.postfxMat.uniforms['uGain']!.value.set(gain[0], gain[1], gain[2]);
    } else {
      this.postfxMat.uniforms['uGain']!.value.set(1, 1, 1);
    }
    this.postfxMat.uniforms['uVignette']!.value = params.vignette ?? 0.32;
    this.postfxMat.uniforms['uFadeToBlack']!.value = Math.max(params.blackout ?? 0, params.fadeToBlack ?? 0);
    this.postfxMat.uniforms['uToneMap']!.value = params.toneMap === 'aces' ? 1.0 : 0.0;

    this.quadMesh.material = this.postfxMat;
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCamera);
  }

  dispose(): void {
    this.scene3DHDR.dispose();
    this.stageLinear.dispose();
    this.stageA.dispose();
    this.stageB.dispose();
    this.compositeLinear.dispose();
    this.halationTarget.dispose();
    for (const rt of this.bloomTargets) rt.dispose();
    for (const rt of this.bloomUpTargets) rt.dispose();
    this.quadGeo.dispose();
    this.blitMat.dispose();
    this.blitAoMat.dispose();
    this.crossfadeMat.dispose();
    this.extractMat.dispose();
    this.blurMat.dispose();
    this.upsampleMat.dispose();
    this.postfxMat.dispose();
  }
}
