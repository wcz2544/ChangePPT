import * as THREE from 'three';
import type { TransitionInstance, TransitionRenderContext } from '../authoring/types.js';

export const FULLSCREEN_TRANSITION_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const PASSTHROUGH_TRANSITION_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(uTex, vUv);
  }
`;

/** Reusable compact GLSL 2D hash / value noise / FBM helpers for physical transitions. */
export const GLSL_NOISE_LIB = /* glsl */ `
  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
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

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.04 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0,0,0));
    float n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0));
    float n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1));
    float n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1));
    float n111 = hash31(i + vec3(1,1,1));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
  }
`;

export function createShaderTransitionInstance(
  fragmentShader: string,
  extraUniforms: Record<string, THREE.IUniform> = {},
  onUpdate?: (material: THREE.ShaderMaterial, ctx: TransitionRenderContext, progress: number) => void,
): TransitionInstance {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.PlaneGeometry(2, 2);

  const passthroughMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_TRANSITION_VERT,
    fragmentShader: PASSTHROUGH_TRANSITION_FRAG,
    uniforms: { uTex: { value: null } },
    depthTest: false,
    depthWrite: false,
  });

  const mainMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_TRANSITION_VERT,
    fragmentShader,
    uniforms: {
      uTexA: { value: null },
      uTexB: { value: null },
      uDepthA: { value: null },
      uDepthB: { value: null },
      uProgress: { value: 0 },
      uAspect: { value: 16 / 9 },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      ...extraUniforms,
    },
    depthTest: false,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geo, mainMat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  return {
    render(ctx: TransitionRenderContext): void {
      const p = Math.max(0, Math.min(1, ctx.progress));

      // Exact mathematical endpoint continuity: p <= 0 -> exact A, p >= 1 -> exact B
      if (p <= 0.0001) {
        passthroughMat.uniforms['uTex']!.value = ctx.textureA;
        mesh.material = passthroughMat;
        ctx.renderer.setRenderTarget(ctx.target);
        ctx.renderer.clear(true, true, false);
        ctx.renderer.render(scene, camera);
        return;
      }
      if (p >= 0.9999) {
        passthroughMat.uniforms['uTex']!.value = ctx.textureB;
        mesh.material = passthroughMat;
        ctx.renderer.setRenderTarget(ctx.target);
        ctx.renderer.clear(true, true, false);
        ctx.renderer.render(scene, camera);
        return;
      }

      mainMat.uniforms['uTexA']!.value = ctx.textureA;
      mainMat.uniforms['uTexB']!.value = ctx.textureB;
      mainMat.uniforms['uDepthA']!.value = ctx.depthA ?? null;
      mainMat.uniforms['uDepthB']!.value = ctx.depthB ?? null;
      mainMat.uniforms['uProgress']!.value = p;
      mainMat.uniforms['uAspect']!.value = ctx.width / Math.max(1, ctx.height);
      mainMat.uniforms['uResolution']!.value.set(ctx.width, ctx.height);

      if (onUpdate) {
        onUpdate(mainMat, ctx, p);
      }

      mesh.material = mainMat;
      ctx.renderer.setRenderTarget(ctx.target);
      ctx.renderer.clear(true, true, false);
      ctx.renderer.render(scene, camera);
    },
    dispose(): void {
      geo.dispose();
      passthroughMat.dispose();
      mainMat.dispose();
    },
  };
}
