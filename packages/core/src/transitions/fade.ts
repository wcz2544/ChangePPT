import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance } from './shared.js';

const FADE_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    // Smooth cinematic S-curve dissolve
    float s = p * p * p * (p * (p * 6.0 - 15.0) + 10.0);

    vec3 a = max(texture2D(uTexA, vUv).rgb, vec3(0.0));
    vec3 b = max(texture2D(uTexB, vUv).rgb, vec3(0.0));

    // Exposure-weighted perceptual blend: highlights linger slightly like film lap-dissolve
    float la = log2(1.0 + luma(a) * 1.6);
    float lb = log2(1.0 + luma(b) * 1.6);
    float wa = (1.0 - s) * (0.72 + 0.28 * la);
    float wb = s * (0.72 + 0.28 * lb);
    float wSum = max(wa + wb, 1e-4);

    vec3 col = (a * wa + b * wb) / wSum;

    // Gentle mid-transition film breath (slight exposure dip so scenes settle elegantly)
    float breath = 1.0 - 0.14 * sin(p * 3.14159265);
    gl_FragColor = vec4(col * breath, 1.0);
  }
`;

export const fadeTransition: TransitionDef = {
  id: 'fade',
  depthMode: 'none',
  create() {
    return createShaderTransitionInstance(FADE_FRAG);
  },
};
