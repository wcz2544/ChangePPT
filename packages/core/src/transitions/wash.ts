import type { TransitionDef } from '../authoring/types.js';
import { createShaderTransitionInstance, GLSL_NOISE_LIB } from './shared.js';

const WASH_FRAG = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;
  uniform float uAspect;
  varying vec2 vUv;

  ${GLSL_NOISE_LIB}

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float ease = p * p * (3.0 - 2.0 * p);

    // Diagonal ocean wave crest sweeping top-right / left-to-right across the glass
    vec2 nCoord = vec2(vUv.x * 3.8 * uAspect, vUv.y * 4.2);
    float waveProfile =
      0.065 * sin(vUv.y * 9.5 + p * 7.2) +
      0.032 * sin(vUv.y * 21.0 - p * 11.4) +
      0.075 * (fbm2(nCoord + vec2(-p * 3.2, p * 1.4)) - 0.5);

    // Gravity-driven trailing water rivulets dripping downward behind the crest
    float rivuletNoise = fbm2(vec2(vUv.x * 16.0 * uAspect, vUv.y * 3.2 + p * 5.6));
    float drips = pow(smoothstep(0.45, 0.92, rivuletNoise), 1.6) * 0.14 * sin(p * 3.14159265);

    float sweep = mix(-0.32, 1.38, ease);
    float slant = (vUv.y - 0.5) * 0.24;
    float edge = sweep + slant + waveProfile + drips;
    float dist = vUv.x - edge; // < 0 behind wave (Scene B), > 0 ahead of wave (Scene A)

    // Refractive water sheet & meniscus band around the wave lip
    float sheetWidth = 0.22;
    float waterBand = (1.0 - smoothstep(-sheetWidth, 0.02, dist)) * smoothstep(-sheetWidth * 1.65, -sheetWidth * 0.2, dist);
    float foamWidth = 0.045;
    float dFoam = dist / foamWidth;
    float foamCore = exp(-(dFoam * dFoam));

    // Normal perturbation from wave + draining sheets for real refraction of Scene B & A
    float h0 = fbm2(nCoord * 1.6 + vec2(-p * 4.0, p * 2.5));
    float hx = fbm2(nCoord * 1.6 + vec2(0.08 - p * 4.0, p * 2.5));
    float hy = fbm2(nCoord * 1.6 + vec2(-p * 4.0, 0.08 + p * 2.5));
    vec2 refractVec = vec2(hx - h0, hy - h0) * (waterBand * 0.095 + foamCore * 0.055);
    // Vertical downward drain smear inside water sheet
    refractVec.y -= waterBand * 0.045;

    vec3 colA = texture2D(uTexA, clamp(vUv + refractVec * 0.45, 0.0, 1.0)).rgb;
    // Slight chromatic dispersion through curved ocean glass lip
    vec3 colB = vec3(
      texture2D(uTexB, clamp(vUv + refractVec * 1.15, 0.0, 1.0)).r,
      texture2D(uTexB, clamp(vUv + refractVec * 0.95, 0.0, 1.0)).g,
      texture2D(uTexB, clamp(vUv + refractVec * 0.75, 0.0, 1.0)).b
    );

    float revealMask = smoothstep(-0.02, 0.028, dist);
    vec3 col = mix(colB, colA, revealMask);

    // Aqua-deep water absorption tint inside trailing sheet
    vec3 waterTint = vec3(0.08, 0.36, 0.56);
    col = mix(col, col * vec3(0.76, 0.95, 1.12) + waterTint * 0.28, waterBand * 0.72);

    // Specular sunlight glints along curved rivulets and curling lip
    float glint = pow(max(dot(normalize(vec3(hx - h0, hy - h0, 0.08)), normalize(vec3(-0.4, 0.7, 0.6))), 0.0), 18.0);
    col += vec3(0.85, 0.96, 1.15) * glint * waterBand * 0.95;

    // Aerated white-cyan seafoam crest
    float bubbleTex = smoothstep(0.32, 0.78, fbm2(vUv * vec2(32.0 * uAspect, 32.0) + vec2(p * 6.0, -p * 3.0)));
    vec3 foamCol = mix(vec3(0.55, 0.85, 1.05), vec3(1.45, 1.52, 1.62), bubbleTex);
    col += foamCol * foamCore * (0.48 + 0.55 * bubbleTex) * sin(p * 3.14159265);

    // Wet glass darkening shadow just ahead of wave lip
    float dPre = max(dist, 0.0) / 0.06;
    float preShadow = exp(-(dPre * dPre)) * smoothstep(-0.01, 0.01, dist) * 0.28;
    col *= (1.0 - preShadow * sin(p * 3.14159265));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const washTransition: TransitionDef = {
  id: 'wash',
  depthMode: 'none',
  create() {
    return createShaderTransitionInstance(WASH_FRAG);
  },
};
