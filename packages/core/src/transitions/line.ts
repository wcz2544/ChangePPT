import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance, GLSL_NOISE_LIB } from './shared.js';

const LINE_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;

  ${GLSL_NOISE_LIB}

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);

    // Column-by-column staggered vertical scanline stretch & vibrating guitar-string snap
    float colIdx = floor(vUv.x * 96.0);
    float colRand = hash21(vec2(colIdx, 7.13));
    float sweep = mix(-0.18, 1.24, ease);
    float colDelay = (colRand - 0.5) * 0.14;
    float localP = clamp((sweep - vUv.x + colDelay) * 4.2, 0.0, 1.0);

    // Vibrating horizontal string offset peaking along the snapping line
    float dSnap = abs(vUv.x - sweep) * 14.0;
    float snapWave = exp(-(dSnap * dSnap));
    float stringOsc = sin(vUv.y * 54.0 + p * 68.0 + colRand * 12.0) * 0.018 * snapWave * sin(p * 3.14159265);

    // 1D vertical scanline stretch when column transitions
    float stretch = sin(localP * 3.14159265);
    float yStretchA = mix(vUv.y, 0.5 + (vUv.y - 0.5) * (1.0 - 0.65 * stretch), localP);
    float yStretchB = mix(0.5 + (vUv.y - 0.5) * (1.0 + 0.55 * stretch), vUv.y, localP);

    vec2 uvA = clamp(vec2(vUv.x + stringOsc * 0.6, mix(vUv.y, 0.5, stretch * 0.42)), 0.0, 1.0);
    vec2 uvB = clamp(vec2(vUv.x - stringOsc * 0.4, mix(vUv.y, 0.5, (1.0 - localP) * 0.35)), 0.0, 1.0);

    // Slight RGB scanline separation at the vibrating snap seam
    float rgbSplit = snapWave * 0.009;
    vec3 colA = vec3(
      texture2D(uTexA, clamp(vec2(uvA.x + rgbSplit, yStretchA), 0.0, 1.0)).r,
      texture2D(uTexA, clamp(vec2(uvA.x, yStretchA), 0.0, 1.0)).g,
      texture2D(uTexA, clamp(vec2(uvA.x - rgbSplit, yStretchA), 0.0, 1.0)).b
    );
    vec3 colB = vec3(
      texture2D(uTexB, clamp(vec2(uvB.x + rgbSplit * 0.6, yStretchB), 0.0, 1.0)).r,
      texture2D(uTexB, clamp(vec2(uvB.x, yStretchB), 0.0, 1.0)).g,
      texture2D(uTexB, clamp(vec2(uvB.x - rgbSplit * 0.6, yStretchB), 0.0, 1.0)).b
    );

    float mixMask = smoothstep(0.32, 0.68, localP);
    vec3 col = mix(colA, colB, mixMask);

    // Luminous taut scanline string + vertical streak glow at snap front
    float dCore = abs(vUv.x - (sweep + stringOsc * 0.35)) * 220.0;
    float lineCore = exp(-(dCore * dCore));
    float dHalo = abs(vUv.x - sweep) * 24.0;
    float lineHalo = exp(-(dHalo * dHalo));
    float env = sin(p * 3.14159265);
    vec3 stringCol = vec3(0.75, 0.92, 1.55) * lineCore * 2.1 + vec3(0.32, 0.62, 1.25) * lineHalo * 0.55;

    // Subtle fine vertical harmonic pinstripes behind the snapping wave
    float fineLines = pow(0.5 + 0.5 * sin(vUv.x * 96.0 * 3.14159265), 14.0) * stretch * 0.22;
    col += stringCol * env + vec3(0.72, 0.88, 1.2) * fineLines * env;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const lineTransition: TransitionDef = {
  id: 'line',
  depthMode: 'none',
  create() {
    return createShaderTransitionInstance(LINE_FRAG);
  },
};
