import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance, GLSL_NOISE_LIB } from './shared.js';

/**
 * Depth-buffer-aware volumetric dissolve (`depthMode: 'both'`).
 * Samples real linearized DepthA and DepthB captured by RenderPipeline alongside multi-octave
 * 3D volumetric noise so foreground and background geometry dissolve organically by distance.
 */
const DEPTH_DISSOLVE_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform sampler2D uDepthA;
  uniform sampler2D uDepthB;
  uniform float uProgress;
  uniform float uAspect;
  uniform float uNearA;
  uniform float uFarA;
  uniform float uNearB;
  uniform float uFarB;
  varying vec2 vUv;

  ${GLSL_NOISE_LIB}

  float linearViewDepth(float d, float nearP, float farP) {
    float zNdc = d * 2.0 - 1.0;
    return (2.0 * nearP * farP) / max(farP + nearP - zNdc * (farP - nearP), 1e-4);
  }

  float depthFactor(float d, float nearP, float farP) {
    float z = linearViewDepth(d, nearP, farP);
    // Smooth near-to-far perceptual depth curve [0..1] peaking smoothly across 2m..38m
    return clamp(1.0 - exp(-z * 0.085), 0.0, 1.0);
  }

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);
    float env = sin(p * 3.14159265);

    float zA = depthFactor(texture2D(uDepthA, vUv).r, uNearA, uFarA);
    float zB = depthFactor(texture2D(uDepthB, vUv).r, uNearB, uFarB);

    // Multi-octave organic volumetric turbulence keyed by screen XY + real scene depth
    vec2 nc = vec2(vUv.x * 5.2 * uAspect, vUv.y * 5.2);
    float fbm = fbm2(nc + vec2(p * 0.85, -p * 0.55));
    float fine = vnoise3(vec3(nc * 2.1, (zA - zB) * 2.5 + p * 1.6));
    float turb = fbm * 0.65 + fine * 0.35;

    // Foreground geometry in Scene A stays longer while deep background yields early into Scene B
    float field = zA * 0.44 + (1.0 - zB) * 0.22 + turb * 0.34;
    float thresh = mix(1.16, -0.16, ease);
    float dist = field - thresh; // < 0 stays A, > 0 reveals B

    // Soft organic dissolve boundary
    float mask = smoothstep(-0.08, 0.08, dist); // 0 -> A, 1 -> B

    // Refined volumetric contour shimmer hugging the depth-intersection seam
    float dContour = dist / 0.032;
    float contour = exp(-(dContour * dContour)) * env;
    float subtleRipple = 0.008 * contour;
    vec2 shift = vec2(fbm - 0.5, fine - 0.5) * subtleRipple * 2.0;

    vec3 colA = texture2D(uTexA, clamp(vUv + shift, 0.0, 1.0)).rgb;
    vec3 colB = texture2D(uTexB, clamp(vUv - shift, 0.0, 1.0)).rgb;
    vec3 col = mix(colA, colB, mask);

    // Restrained cinema cyan-to-amber depth contour glow (never blows out bloom)
    float depthBlend = clamp(abs(zA - zB) * 1.6 + turb * 0.25, 0.0, 1.0);
    vec3 edgeColor = mix(vec3(0.24, 0.68, 1.25), vec3(1.22, 0.72, 0.28), depthBlend);
    col += edgeColor * contour * 0.58;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const depthDissolveTransition: TransitionDef = {
  id: 'depth-dissolve',
  depthMode: 'both',
  create() {
    return createShaderTransitionInstance(
      DEPTH_DISSOLVE_FRAG,
      {
        uNearA: { value: 0.1 },
        uFarA: { value: 200.0 },
        uNearB: { value: 0.1 },
        uFarB: { value: 200.0 },
      },
      (mat, ctx) => {
        mat.uniforms['uNearA']!.value = ctx.nearA ?? 0.1;
        mat.uniforms['uFarA']!.value = ctx.farA ?? 200.0;
        mat.uniforms['uNearB']!.value = ctx.nearB ?? 0.1;
        mat.uniforms['uFarB']!.value = ctx.farB ?? 200.0;
      },
    );
  },
};
