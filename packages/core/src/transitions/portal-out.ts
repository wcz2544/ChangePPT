import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance } from './shared.js';

const PORTAL_OUT_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);
    float invEase = 1.0 - pow(1.0 - p, 2.2);

    vec2 center = vec2(0.5);
    vec2 rel = vUv - center;
    vec2 relA = vec2(rel.x * uAspect, rel.y);
    float r = length(relA);

    // Scene A recedes cleanly into the distance as a glowing framed card / circular lens
    float scaleA = mix(1.0, 0.14, invEase);
    vec2 uvA = center + rel / max(scaleA, 0.01);
    float insideA = step(0.0, uvA.x) * step(uvA.x, 1.0) * step(0.0, uvA.y) * step(uvA.y, 1.0);

    // Soft rounded rectangle / aperture mask shrinking with Scene A
    vec2 cardQ = abs(uvA - center) - vec2(0.495);
    float cardDist = length(max(cardQ, 0.0)) + min(max(cardQ.x, cardQ.y), 0.0);
    float cardMask = (1.0 - smoothstep(-0.008, 0.012, cardDist)) * (1.0 - smoothstep(0.76, 1.0, p));

    // Scene B pulls back from slightly magnified framing into exact 1:1 framing
    float scaleB = mix(1.55, 1.0, ease);
    vec2 uvB = center + rel / scaleB;
    vec2 dir = normalize(rel + vec2(1e-5));
    float caB = 0.012 * (1.0 - ease) * r;
    vec3 colB = vec3(
      texture2D(uTexB, clamp(uvB + dir * caB, 0.0, 1.0)).r,
      texture2D(uTexB, clamp(uvB, 0.0, 1.0)).g,
      texture2D(uTexB, clamp(uvB - dir * caB, 0.0, 1.0)).b
    );

    // Subtle atmospheric shadow cast by receding Scene A frame onto Scene B
    float dropShadow = (1.0 - smoothstep(0.0, 0.18, cardDist)) * sin(p * 3.14159265) * 0.45;
    colB *= (1.0 - dropShadow * (1.0 - cardMask));

    // Crisp luminous bezel around receding Scene A portal window
    float bezel = exp(-abs(cardDist) * 55.0) * sin(p * 3.14159265);
    vec3 colA = texture2D(uTexA, clamp(uvA, 0.0, 1.0)).rgb * insideA;

    // Slight radial darkening on receding frame for convincing spatial depth
    colA *= mix(1.0, 0.65, invEase);

    // Cross-dissolve final 12% of shrunk core into Scene B
    vec3 col = mix(colB, colA, cardMask * (1.0 - smoothstep(0.72, 0.98, p)));
    col += vec3(0.78, 0.9, 1.25) * bezel * 0.72;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const portalOutTransition: TransitionDef = {
  id: 'portal-out',
  depthMode: 'none',
  create() {
    return createShaderTransitionInstance(PORTAL_OUT_FRAG);
  },
};
