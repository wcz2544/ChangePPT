import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance } from './shared.js';

const DAYBREAK_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    // Warm golden solar bloom wave rising from low horizon across the frame
    float waveFront = smoothstep(0.0, 0.82, p);
    float settle = smoothstep(0.32, 1.0, p);

    vec2 sunOrigin = vec2(0.5, mix(-0.18, 0.62, waveFront));
    vec2 d = (vUv - sunOrigin) * vec2(uAspect, 1.0);
    float dist = length(d);

    // Diagonal radiant sweep envelope (sculpted warm golden-amber dawn flare without clipping to flat white)
    float solarEnv = smoothstep(dist * 0.78 - 0.12, dist * 0.78 + 0.30, waveFront * 1.42);
    float peakBloom = sin(clamp(p, 0.0, 1.0) * 3.14159265);
    float intenseBloom = pow(max(peakBloom, 0.0), 1.35);

    vec3 colA = texture2D(uTexA, vUv).rgb;
    vec3 colB = texture2D(uTexB, vUv).rgb;

    // Subtle upward thermal shimmer inside dawn wave
    vec2 shimmer = vec2(sin(vUv.y * 28.0 + p * 12.0) * 0.0022 * intenseBloom, 0.0);
    colA = texture2D(uTexA, clamp(vUv + shimmer, 0.0, 1.0)).rgb;

    // Rich cinema amber-gold horizon wash (stays luminous & golden around meanLuma ~145–190 at midpoint)
    vec3 dawnAmber = vec3(0.95, 0.44, 0.11);
    vec3 dawnGold = vec3(1.18, 0.78, 0.34);

    float mixAB = smoothstep(0.28, 0.74, p + (1.0 - dist) * 0.12 - 0.06);
    vec3 baseCol = mix(colA, colB, clamp(mixAB, 0.0, 1.0));

    // Radial sunshafts / volumetric golden flare
    float ang = atan(d.y, d.x);
    float rays = 0.70 + 0.30 * sin(ang * 14.0 + p * 1.4) * cos(ang * 7.0 - p * 0.9);
    float coreGlow = exp(-dist * 2.55) * intenseBloom * (0.58 + 0.32 * rays);
    float dHoriz = (vUv.y - mix(0.06, 0.46, waveFront)) * 3.4;
    float horizonBand = exp(-(dHoriz * dHoriz)) * intenseBloom * 0.48;

    // Controlled golden lift preserving scene silhouettes & rich sky gradients
    float liftAmt = intenseBloom * (0.28 + 0.24 * solarEnv) * (1.0 - 0.32 * settle);
    vec3 bloomWash = mix(dawnAmber, dawnGold, clamp(coreGlow * 0.85 + intenseBloom * 0.38, 0.0, 1.0));

    vec3 col = baseCol * (1.0 + liftAmt * 0.42) * mix(vec3(1.0), vec3(1.08, 0.92, 0.76), intenseBloom * 0.45);
    col += bloomWash * (liftAmt * 0.48 + coreGlow * 0.44 + horizonBand * 0.34);
    // Warm tint veil fading out smoothly to 0 as p -> 1
    col = mix(col, colB, smoothstep(0.76, 1.0, p));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const daybreakTransition: TransitionDef = {
  id: 'daybreak',
  depthMode: 'none',
  create() {
    return createShaderTransitionInstance(DAYBREAK_FRAG);
  },
};
