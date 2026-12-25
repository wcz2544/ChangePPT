import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance, GLSL_NOISE_LIB } from './shared.js';

const PORTAL_IN_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;

  ${GLSL_NOISE_LIB}

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);
    float accel = pow(p, 1.6);
    float midEnv = sin(p * 3.14159265);

    vec2 center = vec2(0.5);
    vec2 rel = vUv - center;
    vec2 relAspect = vec2(rel.x * uAspect, rel.y);
    float r = length(relAspect);
    float ang = atan(relAspect.y, relAspect.x);

    // Smooth optical iris aperture opening into Scene B
    float portalRadius = mix(0.0, 1.18, pow(p, 1.32));
    float ripple = sin(ang * 8.0 + p * 6.0) * 0.004 * midEnv;
    float edgeMask = smoothstep(portalRadius - 0.075, portalRadius + 0.02, r + ripple);

    // Scene A accelerates cleanly outward with genuine 5-tap radial optical motion blur
    // (restrained CA eliminates cheap separated RGB polka-dot artifacts on stars/particles!)
    float zoomA = 1.0 + accel * 2.6;
    float swirlA = accel * 0.065 * smoothstep(0.0, 0.9, r);
    mat2 rotA = mat2(cos(swirlA), -sin(swirlA), sin(swirlA), cos(swirlA));
    vec2 uvA = center + (rotA * rel) / zoomA;
    vec2 dir = normalize(rel + vec2(1e-5));

    vec3 colA = vec3(0.0);
    float blurSpan = 0.028 * midEnv * clamp(r, 0.1, 1.0);
    for (int i = -2; i <= 2; i++) {
      float fi = float(i) * 0.5;
      vec2 suv = clamp(uvA - dir * blurSpan * fi, 0.0, 1.0);
      colA += texture2D(uTexA, suv).rgb;
    }
    colA *= 0.2;
    // Subtle optical lens fringe at aperture edge only
    float caA = 0.0032 * midEnv * (0.25 + r);
    colA.r = mix(colA.r, texture2D(uTexA, clamp(uvA + dir * caA, 0.0, 1.0)).r, 0.55);
    colA.b = mix(colA.b, texture2D(uTexA, clamp(uvA - dir * caA, 0.0, 1.0)).b, 0.55);

    // Scene B glides smoothly forward from depth into exact 1:1 framing at p=1
    float zoomB = mix(0.46, 1.0, ease);
    vec2 uvB = center + rel / max(zoomB, 0.001);
    float caB = 0.0022 * (1.0 - ease) * (0.25 + r);
    vec3 colB = vec3(
      texture2D(uTexB, clamp(uvB + dir * caB, 0.0, 1.0)).r,
      texture2D(uTexB, clamp(uvB, 0.0, 1.0)).g,
      texture2D(uTexB, clamp(uvB - dir * caB, 0.0, 1.0)).b
    );

    // Restrained anamorphic silver-champagne optical rim along iris lip
    float dRim = (r + ripple - portalRadius) * 26.0;
    float rimGlow = exp(-(dRim * dRim)) * midEnv;
    float shimmer = 0.78 + 0.22 * fbm2(vec2(ang * 2.5, p * 3.0));
    vec3 rimCol = mix(vec3(0.62, 0.78, 1.05), vec3(1.12, 0.94, 0.72), smoothstep(0.35, 0.85, p)) * rimGlow * 0.52 * shimmer;

    // Gentle optical vignette during transition dive
    float tunnelVig = 1.0 - 0.28 * midEnv * smoothstep(0.22, 0.98, r);
    vec3 col = mix(colB, colA * (1.0 - 0.32 * accel), edgeMask) * tunnelVig + rimCol;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const portalInTransition: TransitionDef = {
  id: 'portal-in',
  depthMode: 'none',
  create() {
    return createShaderTransitionInstance(PORTAL_IN_FRAG);
  },
};
