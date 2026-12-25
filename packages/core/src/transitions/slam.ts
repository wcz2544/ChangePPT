import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance, GLSL_NOISE_LIB } from './shared.js';

const SLAM_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;

  ${GLSL_NOISE_LIB}

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    // Phase 1 (0.00 - 0.38): heavy incoming dark architectural slab accelerates onto Scene A
    // Phase 2 (0.38 - 0.52): impact flash + compressed rim air + micro camera shake
    // Phase 3 (0.48 - 1.00): shockwave / dust ring blasts outward clearing slab to reveal Scene B
    float slamT = clamp(p / 0.38, 0.0, 1.0);
    float slamEase = slamT * slamT * slamT; // heavy gravity fall

    float clearT = clamp((p - 0.42) / 0.58, 0.0, 1.0);
    float clearEase = 1.0 - pow(1.0 - clearT, 3.0);

    // Impact micro-shake decaying rapidly after t=0.38
    float impactTime = max(0.0, p - 0.36);
    float shakeEnv = exp(-impactTime * 18.0) * step(0.36, p) * (1.0 - smoothstep(0.68, 0.85, p));
    vec2 shake = vec2(sin(impactTime * 180.0), cos(impactTime * 210.0)) * 0.014 * shakeEnv;
    vec2 uvS = clamp(vUv + shake, 0.0, 1.0);

    vec2 centered = (uvS - 0.5) * vec2(uAspect, 1.0);
    float r = length(centered);

    vec3 colA = texture2D(uTexA, uvS).rgb;
    vec3 colB = texture2D(uTexB, uvS).rgb;

    // Slight radial air-compression bulge on Scene A right before slab lands
    float compress = slamEase * 0.045 * (1.0 - smoothstep(0.38, 0.55, p));
    vec2 uvA = clamp(0.5 + (uvS - 0.5) * (1.0 - compress * (1.0 - r * 0.4)), 0.0, 1.0);
    colA = texture2D(uTexA, uvA).rgb;

    // Heavy rectangular dark slab scaling down onto viewport (from 2.2 -> 1.0)
    float slabScale = mix(2.15, 1.0, slamEase);
    vec2 slabQ = abs(uvS - 0.5) * 2.0 / slabScale;
    float slabEdge = max(slabQ.x, slabQ.y);
    float slabMask = 1.0 - smoothstep(0.97, 1.0, slabEdge);
    float slabAlpha = smoothstep(0.08, 0.38, p) * (1.0 - smoothstep(0.42, 0.52, p));

    // Compressed air & glowing amber/white light squeezed around slab rim
    float dEdge = abs(slabEdge - 1.0) * 18.0;
    float rimLight = exp(-(dEdge * dEdge)) * smoothstep(0.04, 0.36, p) * (1.0 - smoothstep(0.40, 0.56, p));
    vec3 slabCol = vec3(0.012, 0.016, 0.026) + vec3(0.95, 0.85, 0.72) * rimLight * 0.65;

    // Scene A darkened by impending shadow of slab
    vec3 underSlab = colA * (1.0 - 0.58 * slamEase) + vec3(1.15, 0.92, 0.72) * rimLight * 0.9;
    vec3 phase1Col = mix(underSlab, slabCol, slabMask * slamEase * (1.0 - smoothstep(0.42, 0.52, p)));

    // Phase 3: expanding circular shockwave clears slab to reveal Scene B
    float waveR = mix(0.0, 1.25, clearEase);
    float dustNoise = fbm2(centered * 7.5 - vec2(0.0, clearT * 2.2));
    float ringDist = r - (waveR + (dustNoise - 0.5) * 0.14);
    float revealB = 1.0 - smoothstep(-0.08, 0.04, ringDist);

    // Dusty glowing shockwave ring
    float dRing = ringDist / 0.075;
    float shockRing = exp(-(dRing * dRing)) * (1.0 - clearEase) * step(0.36, p);
    vec3 dustCol = mix(vec3(0.62, 0.58, 0.52), vec3(1.65, 1.38, 1.02), dustNoise) * shockRing * (0.9 + 0.55 * dustNoise);

    // Subtle instantaneous impact flash right at slam moment
    float dFlash = (p - 0.39) * 28.0;
    float flash = exp(-(dFlash * dFlash)) * 0.55;

    vec3 col = mix(phase1Col, colB, revealB * step(0.36, p));
    col += dustCol + vec3(1.0, 0.94, 0.85) * flash;

    // Guarantee crisp unobstructed Scene B across final tail
    col = mix(col, colB, smoothstep(0.88, 1.0, p));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const slamTransition: TransitionDef = {
  id: 'slam',
  depthMode: 'none',
  create() {
    return createShaderTransitionInstance(SLAM_FRAG);
  },
};
