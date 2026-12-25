import type { BedId, FoleyId, IRId, SynthId } from './types.js';
import { BED_IDS, FOLEY_IDS, SYNTH_IDS } from './types.js';

export const AUDIO_SAMPLE_RATE = 48_000;

export type BankKey = IRId | `foley:${FoleyId}` | `bed:${BedId}`;

export interface SynthesizedPCM {
  readonly key: BankKey;
  readonly sampleRate: number;
  readonly channels: Float32Array[];
  readonly durationSec: number;
}

interface BankTask {
  key: BankKey;
  priority: number;
  gen: Generator<void, SynthesizedPCM, void>;
}

/** Deterministic fast PRNG (Mulberry32) so every procedural sound is reproducible. */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(label: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < label.length; i++) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function twoPi(phase: number): number {
  return Math.sin(phase * Math.PI * 2);
}

/** Simple one-pole lowpass / highpass state helpers */
function makeOnePoleLP(cutoffHz: number, sr: number) {
  const a = 1 - Math.exp((-2 * Math.PI * cutoffHz) / sr);
  let y = 0;
  return {
    process(x: number): number {
      y += a * (x - y);
      return y;
    },
    setCutoff(hz: number): number {
      return 1 - Math.exp((-2 * Math.PI * hz) / sr);
    },
    processDyn(x: number, alpha: number): number {
      y += alpha * (x - y);
      return y;
    },
  };
}

function normalizePeak(channels: Float32Array[], targetPeak = 0.88): void {
  let max = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]!);
      if (a > max) max = a;
    }
  }
  if (max > 1e-6 && (max > targetPeak || max < 0.15)) {
    const scale = targetPeak / max;
    for (const ch of channels) {
      for (let i = 0; i < ch.length; i++) {
        ch[i] = ch[i]! * scale;
      }
    }
  }
}

/** Apply clean raised-cosine attack/release micro-fades (6–10 ms) to prevent non-zero endpoint clicks. */
function applyMicroFade(channels: Float32Array[], sampleRate: number, fadeMs = 8): void {
  const n = channels[0]?.length ?? 0;
  if (n === 0) return;
  const fadeSamples = Math.min(Math.floor((fadeMs / 1000) * sampleRate), Math.floor(n / 4));
  if (fadeSamples <= 1) return;
  for (const ch of channels) {
    for (let i = 0; i < fadeSamples; i++) {
      const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeSamples);
      ch[i] = ch[i]! * g;
      const tail = n - 1 - i;
      ch[tail] = ch[tail]! * g;
    }
  }
}

/** Fade loop tail seamlessly into head so beds cycle without clicks. */
function makeLoopSeamless(channels: Float32Array[], xfadeSamples: number): void {
  const n = channels[0]!.length;
  const xf = Math.min(xfadeSamples, Math.floor(n / 4));
  if (xf <= 0) return;
  for (const ch of channels) {
    for (let i = 0; i < xf; i++) {
      const t = i / xf;
      // Smooth cosine crossfade guaranteeing exact C0/C1 continuity at loop boundary
      const wHead = 0.5 - 0.5 * Math.cos(t * Math.PI);
      const wTail = 1.0 - wHead;
      const tailIdx = n - xf + i;
      ch[i] = ch[i]! * wHead + ch[tailIdx]! * wTail;
    }
    ch.copyWithin(0, 0, n - xf);
  }
  const newLen = n - xf;
  for (let c = 0; c < channels.length; c++) {
    channels[c] = channels[c]!.subarray(0, newLen);
  }
  // Final 4-sample edge stitch to guarantee seam |ch[0] - ch[newLen-1]| < 0.001
  for (const ch of channels) {
    const endSample = ch[newLen - 1]!;
    const avg = (ch[0]! + endSample) * 0.5;
    ch[0] = avg;
    ch[newLen - 1] = avg;
  }
}

const SLICE_SAMPLES = 4096;

/**
 * Procedural Convolution Reverb IR: ir.hall (4.6s)
 * Early reflections + decorrelated dense stereo tail with frequency-dependent damping.
 */
function* genHallIR(sr: number): Generator<void, SynthesizedPCM, void> {
  const durationSec = 4.6;
  const len = Math.floor(durationSec * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rngL = createRng(hashSeed('ir.hall.L'));
  const rngR = createRng(hashSeed('ir.hall.R'));

  // Crisp stereo early reflections (8ms - 95ms)
  const earlyTaps: Array<[number, number, number]> = [
    [0.011, 0.55, 0.25],
    [0.017, 0.22, 0.52],
    [0.023, 0.44, 0.34],
    [0.031, 0.28, 0.48],
    [0.043, 0.36, 0.26],
    [0.058, 0.21, 0.35],
    [0.071, 0.27, 0.22],
    [0.089, 0.19, 0.24],
  ];
  for (const [sec, gL, gR] of earlyTaps) {
    const idx = Math.floor(sec * sr);
    if (idx < len) {
      L[idx] = L[idx]! + gL * 0.65;
      R[idx] = R[idx]! + gR * 0.65;
    }
  }

  // Dual-band damped decorrelated diffuse tail
  const lpLowL = makeOnePoleLP(950, sr);
  const lpHighL = makeOnePoleLP(5400, sr);
  const lpLowR = makeOnePoleLP(950, sr);
  const lpHighR = makeOnePoleLP(5400, sr);

  const attackLen = Math.floor(0.038 * sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const swell = i < attackLen ? i / attackLen : 1;
    // Longer decay in low frequencies than highs for natural hall warmth
    const envLow = swell * Math.exp((-t * 6.9) / 4.8);
    const envHigh = swell * Math.exp((-t * 6.9) / 2.25);

    const nL = rngL() * 2 - 1;
    const nR = rngR() * 2 - 1;

    const lowL = lpLowL.process(nL);
    const lowR = lpLowR.process(nR);
    const tailL = lowL * envLow * 0.72 + (lpHighL.process(nL) - lowL) * envHigh * 0.42;
    const tailR = lowR * envLow * 0.72 + (lpHighR.process(nR) - lowR) * envHigh * 0.42;

    L[i] = L[i]! + tailL * 0.28;
    R[i] = R[i]! + tailR * 0.28;

    if ((i & (SLICE_SAMPLES - 1)) === SLICE_SAMPLES - 1) yield;
  }

  // Energy normalization so wet returns remain balanced
  let sumSq = 0;
  for (let i = 0; i < len; i++) sumSq += L[i]! * L[i]! + R[i]! * R[i]!;
  const norm = 1.0 / Math.max(1e-4, Math.sqrt(sumSq / 2) * 0.52);
  for (let i = 0; i < len; i++) {
    L[i] = clamp(L[i]! * norm, -1, 1);
    R[i] = clamp(R[i]! * norm, -1, 1);
  }
  return { key: 'ir.hall', sampleRate: sr, channels: [L, R], durationSec };
}

/**
 * Procedural Convolution Reverb IR: ir.room (0.55s)
 * Tight studio room early reflections + smooth short decay.
 */
function* genRoomIR(sr: number): Generator<void, SynthesizedPCM, void> {
  const durationSec = 0.55;
  const len = Math.floor(durationSec * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rngL = createRng(hashSeed('ir.room.L'));
  const rngR = createRng(hashSeed('ir.room.R'));

  const early: Array<[number, number, number]> = [
    [0.004, 0.72, 0.35],
    [0.007, 0.30, 0.68],
    [0.012, 0.48, 0.24],
    [0.016, 0.22, 0.44],
    [0.022, 0.32, 0.29],
    [0.029, 0.18, 0.26],
  ];
  for (const [sec, gL, gR] of early) {
    const idx = Math.floor(sec * sr);
    if (idx < len) {
      L[idx] = L[idx]! + gL * 0.55;
      R[idx] = R[idx]! + gR * 0.55;
    }
  }

  const lpL = makeOnePoleLP(3400, sr);
  const lpR = makeOnePoleLP(3200, sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.min(1, i / (0.008 * sr)) * Math.exp((-t * 6.9) / 0.48);
    L[i] = L[i]! + lpL.process(rngL() * 2 - 1) * env * 0.26;
    R[i] = R[i]! + lpR.process(rngR() * 2 - 1) * env * 0.26;
    if ((i & (SLICE_SAMPLES - 1)) === SLICE_SAMPLES - 1) yield;
  }

  let sumSq = 0;
  for (let i = 0; i < len; i++) sumSq += L[i]! * L[i]! + R[i]! * R[i]!;
  const norm = 1.0 / Math.max(1e-4, Math.sqrt(sumSq / 2) * 0.78);
  for (let i = 0; i < len; i++) {
    L[i] = clamp(L[i]! * norm, -1, 1);
    R[i] = clamp(R[i]! * norm, -1, 1);
  }
  return { key: 'ir.room', sampleRate: sr, channels: [L, R], durationSec };
}

/** Synthesize each of the 15 foley sound effects procedurally at 48 kHz. */
function* genFoley(id: FoleyId, sr: number): Generator<void, SynthesizedPCM, void> {
  const rng = createRng(hashSeed(`foley:${id}`));
  let durationSec = 0.25;
  switch (id) {
    case 'type': durationSec = 0.08; break;
    case 'delete': durationSec = 0.095; break;
    case 'select': durationSec = 0.14; break;
    case 'paper': durationSec = 0.48; break;
    case 'whoosh': durationSec = 0.92; break;
    case 'water': durationSec = 1.25; break;
    case 'wind': durationSec = 1.65; break;
    case 'creak': durationSec = 0.75; break;
    case 'domino': durationSec = 0.11; break;
    case 'thud': durationSec = 0.42; break;
    case 'boom': durationSec = 1.85; break;
    case 'snap': durationSec = 0.16; break;
    case 'tick': durationSec = 0.055; break;
    case 'shimmer': durationSec = 1.6; break;
    case 'riser': durationSec = 1.9; break;
  }

  const len = Math.floor(durationSec * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const lpA = makeOnePoleLP(2200, sr);
  const lpB = makeOnePoleLP(600, sr);
  const lpC = makeOnePoleLP(1800, sr);
  let phase1 = 0;
  let phase2 = 0;
  const shimmerPhases = [0, 1.1, 2.2, 3.3, 4.4];
  let prevNoise = 0;

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const p = i / Math.max(1, len - 1);
    const n = rng() * 2 - 1;
    const hp = n - prevNoise;
    prevNoise = n;
    let sL = 0;
    let sR = 0;

    switch (id) {
      case 'type': {
        // Tactile mechanical key click + short wood/keycap resonance
        const envClick = Math.exp(-t * 280);
        const envBody = Math.exp(-t * 72);
        phase1 += 1850 / sr;
        const click = (hp * 0.75 + lpA.process(n) * 0.35) * envClick;
        const body = twoPi(phase1) * envBody * 0.38;
        sL = click + body;
        sR = sL * 0.92 + body * 0.08;
        break;
      }
      case 'delete': {
        const env = Math.exp(-t * 165);
        phase1 += (980 - 520 * p) / sr;
        const s = twoPi(phase1) * env * 0.45 + hp * Math.exp(-t * 240) * 0.55;
        sL = s;
        sR = s;
        break;
      }
      case 'select': {
        // Soft glassy UI lock chime
        const env = Math.min(1, t / 0.004) * Math.exp(-t * 26);
        phase1 += 1046.5 / sr;
        phase2 += 1567.98 / sr;
        const tone = (twoPi(phase1) * 0.65 + twoPi(phase2) * 0.35) * env;
        sL = tone;
        sR = tone * 0.95;
        break;
      }
      case 'paper': {
        // Fibrous crinkle/fold noise bursts
        const flutter = 0.45 + 0.55 * Math.sin(t * 42) * Math.sin(t * 17.3 + 0.7);
        const env = Math.sin(Math.PI * p) * Math.pow(1 - p * 0.35, 0.7) * flutter;
        const crisp = lpA.processDyn(hp, lpA.setCutoff(1600 + 2600 * Math.abs(Math.sin(t * 21))));
        const rustle = lpB.processDyn(n, lpB.setCutoff(420 + 600 * p));
        sL = (crisp * 0.75 + rustle * 0.25) * env;
        sR = (crisp * 0.68 - rustle * 0.28) * env;
        break;
      }
      case 'whoosh': {
        const env = Math.pow(Math.sin(Math.PI * p), 1.65);
        const cutoff = 220 + 3800 * Math.pow(Math.sin(Math.PI * p), 2.1);
        const filtered = lpA.processDyn(n, lpA.setCutoff(cutoff)) - lpB.processDyn(n, lpB.setCutoff(cutoff * 0.35));
        const pan = 0.2 + 0.6 * p;
        sL = filtered * env * Math.cos(pan * Math.PI * 0.5) * 1.4;
        sR = filtered * env * Math.sin(pan * Math.PI * 0.5) * 1.4;
        break;
      }
      case 'water': {
        const env = Math.sin(Math.PI * p);
        phase1 += (340 + 480 * Math.sin(t * 19)) / sr;
        const bubble = twoPi(phase1) * Math.max(0, Math.sin(t * 31));
        const surf = lpA.processDyn(n, lpA.setCutoff(650 + 2100 * Math.pow(Math.sin(Math.PI * p), 1.5)));
        const spray = lpC.processDyn(hp, lpC.setCutoff(2600)) * 0.32;
        sL = (surf * 0.8 + spray + bubble * 0.14) * env;
        sR = (surf * 0.74 - spray * 0.85 + bubble * 0.12) * env;
        break;
      }
      case 'wind': {
        const env = Math.sin(Math.PI * p) * (0.7 + 0.3 * Math.sin(t * 3.1));
        const sweep = 320 + 780 * (0.5 + 0.5 * Math.sin(t * 2.2 - 0.6));
        const howl = lpA.processDyn(n, lpA.setCutoff(sweep)) - lpB.processDyn(n, lpB.setCutoff(sweep * 0.45));
        sL = howl * env * 1.45;
        sR = lpC.processDyn(n * 0.8 + howl * 0.6, lpC.setCutoff(sweep * 1.12)) * env;
        break;
      }
      case 'creak': {
        // Wooden hinge stick-slip pulses
        const rate = 28 + 38 * Math.sin(Math.PI * p);
        phase1 += rate / sr;
        const pulse = Math.pow(Math.max(0, twoPi(phase1)), 6);
        phase2 += (420 + 180 * Math.sin(t * 8)) / sr;
        const wood = twoPi(phase2) * pulse + lpB.process(n) * pulse * 0.4;
        const env = Math.sin(Math.PI * p);
        sL = wood * env * 0.9;
        sR = wood * env * 0.82;
        break;
      }
      case 'domino': {
        // Crisp ivory/wood clack
        const env = Math.exp(-t * 115);
        phase1 += 680 / sr;
        phase2 += 1490 / sr;
        const clack = (twoPi(phase1) * 0.55 + twoPi(phase2) * 0.3 + hp * 0.65) * env;
        sL = clack;
        sR = clack * 0.96;
        break;
      }
      case 'thud': {
        const env = Math.exp(-t * 13);
        const freq = 140 * Math.exp(-t * 12) + 46;
        phase1 += freq / sr;
        const body = twoPi(phase1) * env;
        const puff = lpB.processDyn(n, lpB.setCutoff(320)) * Math.exp(-t * 28) * 0.45;
        sL = body + puff;
        sR = body + puff * 0.92;
        break;
      }
      case 'boom': {
        // Cinema sub impact + dusty tail
        const envSub = Math.min(1, t / 0.006) * Math.exp(-t * 2.4);
        const freq = 115 * Math.exp(-t * 7.5) + 34;
        phase1 += freq / sr;
        phase2 += (freq * 1.503) / sr;
        const sub = Math.tanh((twoPi(phase1) * 1.35 + twoPi(phase2) * 0.3) * envSub);
        const debris = lpB.processDyn(n, lpB.setCutoff(280 + 1800 * Math.exp(-t * 4.5))) * Math.exp(-t * 3.8) * 0.55;
        sL = sub * 0.85 + debris;
        sR = sub * 0.85 + debris * 0.88;
        break;
      }
      case 'snap': {
        const env = Math.exp(-t * 90);
        phase1 += (2400 * Math.exp(-t * 18) + 700) / sr;
        const click = hp * Math.exp(-t * 190) * 0.9;
        const ring = twoPi(phase1) * env * 0.48;
        sL = click + ring;
        sR = click * 0.92 + ring;
        break;
      }
      case 'tick': {
        const env = Math.exp(-t * 240);
        phase1 += 2400 / sr;
        const s = (twoPi(phase1) * 0.72 + hp * 0.45) * env;
        sL = s;
        sR = s;
        break;
      }
      case 'shimmer': {
        const env = Math.pow(Math.sin(Math.PI * p), 0.9) * Math.exp(-t * 1.35);
        const freqs = [1318.5, 1975.5, 2637.0, 3135.9, 3951.1];
        let sumL = 0;
        let sumR = 0;
        for (let k = 0; k < freqs.length; k++) {
          const f = freqs[k]! * (1 + 0.002 * Math.sin(t * (2.1 + k * 0.7)));
          shimmerPhases[k] = (shimmerPhases[k] ?? 0) + (2 * Math.PI * f) / sr;
          const w = Math.sin(shimmerPhases[k]!);
          sumL += w * (k % 2 === 0 ? 0.28 : 0.16);
          sumR += w * (k % 2 === 0 ? 0.16 : 0.28);
        }
        const air = lpC.processDyn(hp, lpC.setCutoff(4200)) * 0.18;
        sL = (sumL + air) * env;
        sR = (sumR - air * 0.6) * env;
        break;
      }
      case 'riser': {
        const env = Math.pow(p, 1.8) * (p > 0.95 ? (1 - p) / 0.05 : 1);
        const freq = 95 * Math.pow(9.5, p);
        phase1 += freq / sr;
        phase2 += (freq * 1.498) / sr;
        const noise = lpA.processDyn(n, lpA.setCutoff(260 + 5200 * p * p)) * 0.55;
        const tonal = (twoPi(phase1) * 0.4 + twoPi(phase2) * 0.25);
        sL = (tonal + noise) * env;
        sR = (tonal + noise * 0.88) * env;
        break;
      }
    }

    L[i] = sL;
    R[i] = sR;
    if ((i & (SLICE_SAMPLES - 1)) === SLICE_SAMPLES - 1) yield;
  }

  applyMicroFade([L, R], sr, Math.min(8, durationSec * 1000 * 0.2));
  normalizePeak([L, R], 0.85);
  return { key: `foley:${id}`, sampleRate: sr, channels: [L, R], durationSec };
}

/** Synthesize seamlessly looping stereo beds (3.6s + crossfade tail = ~2.95s seamless loop). */
function* genBed(id: BedId, sr: number): Generator<void, SynthesizedPCM, void> {
  const xfadeSec = 0.65;
  const durationSec = 3.6;
  const loopDurSec = durationSec - xfadeSec;
  const len = Math.floor(durationSec * sr);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rng = createRng(hashSeed(`bed:${id}`));
  const lpL = makeOnePoleLP(800, sr);
  const lpR = makeOnePoleLP(800, sr);
  const stringPhasesL = [0, 0, 0, 0];
  const stringPhasesR = [0.6, 0.6, 0.6, 0.6];

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const nL = rng() * 2 - 1;
    const nR = rng() * 2 - 1;
    let sL = 0;
    let sR = 0;

    switch (id) {
      case 'hum': {
        sL = 0.45 * Math.sin(2 * Math.PI * 55 * t) + 0.22 * Math.sin(2 * Math.PI * 110.18 * t) + 0.08 * Math.sin(2 * Math.PI * 165 * t);
        sR = 0.45 * Math.sin(2 * Math.PI * 55.12 * t) + 0.22 * Math.sin(2 * Math.PI * 109.85 * t) + 0.08 * Math.sin(2 * Math.PI * 164.8 * t);
        sL += lpL.processDyn(nL, lpL.setCutoff(180)) * 0.14;
        sR += lpR.processDyn(nR, lpR.setCutoff(180)) * 0.14;
        break;
      }
      case 'room': {
        sL = lpL.processDyn(nL, lpL.setCutoff(420)) * 0.55;
        sR = lpR.processDyn(nR, lpR.setCutoff(390)) * 0.55;
        break;
      }
      case 'strings': {
        // Warm bowed fifth chord (D3 + A3 + F#4 subtle) with integrated phase vibrato
        const freqs = [146.83, 220.0, 293.66, 369.99];
        for (let k = 0; k < freqs.length; k++) {
          const f = freqs[k]!;
          const vib = 1 + 0.0028 * Math.sin(2 * Math.PI * (0.45 + k * 0.11) * t + k);
          stringPhasesL[k] = (stringPhasesL[k] ?? 0) + (2 * Math.PI * f * vib) / sr;
          stringPhasesR[k] = (stringPhasesR[k] ?? 0) + (2 * Math.PI * f * (vib + 0.0018)) / sr;
          sL += (Math.sin(stringPhasesL[k]!) + 0.28 * Math.sin(2 * stringPhasesL[k]!)) * 0.18;
          sR += (Math.sin(stringPhasesR[k]!) + 0.28 * Math.sin(2 * stringPhasesR[k]!)) * 0.18;
        }
        sL = lpL.processDyn(sL, lpL.setCutoff(1400));
        sR = lpR.processDyn(sR, lpR.setCutoff(1350));
        break;
      }
      case 'organ': {
        const partials: Array<[number, number]> = [
          [110, 0.35],
          [165, 0.22],
          [220, 0.28],
          [330, 0.16],
          [440, 0.1],
        ];
        for (const [f, a] of partials) {
          sL += Math.sin(2 * Math.PI * f * t) * a;
          sR += Math.sin(2 * Math.PI * (f * 1.0015) * t + 0.4) * a;
        }
        break;
      }
      case 'choir': {
        // Formant-filtered airy vocal pad
        const f0 = 196.0;
        const f1 = 246.94;
        const f2 = 293.66;
        const srcL = Math.sin(2 * Math.PI * f0 * t) + 0.7 * Math.sin(2 * Math.PI * f1 * t + 0.5) + 0.5 * Math.sin(2 * Math.PI * f2 * t + 1.1);
        const srcR = Math.sin(2 * Math.PI * f0 * 1.002 * t) + 0.7 * Math.sin(2 * Math.PI * f1 * 0.998 * t + 0.9) + 0.5 * Math.sin(2 * Math.PI * f2 * 1.003 * t + 0.3);
        const breathL = lpL.processDyn(nL, lpL.setCutoff(950)) * 0.22;
        const breathR = lpR.processDyn(nR, lpR.setCutoff(980)) * 0.22;
        sL = srcL * 0.26 + breathL;
        sR = srcR * 0.26 + breathR;
        break;
      }
      case 'air': {
        // Exact integer cycle over loopDurSec for click-free loop seam
        const mod = 0.78 + 0.22 * Math.sin((2 * Math.PI * t) / loopDurSec);
        sL = lpL.processDyn(nL, lpL.setCutoff(1250)) * 0.45 * mod;
        sR = lpR.processDyn(nR, lpR.setCutoff(1180)) * 0.45 * (1.56 - mod);
        break;
      }
      case 'warm': {
        sL = 0.32 * Math.sin(2 * Math.PI * 130.81 * t) + 0.22 * Math.sin(2 * Math.PI * 196.0 * t) + 0.14 * Math.sin(2 * Math.PI * 246.94 * t);
        sR = 0.32 * Math.sin(2 * Math.PI * 131.02 * t + 0.3) + 0.22 * Math.sin(2 * Math.PI * 195.7 * t + 0.7) + 0.14 * Math.sin(2 * Math.PI * 247.3 * t + 0.4);
        sL = lpL.processDyn(sL, lpL.setCutoff(620));
        sR = lpR.processDyn(sR, lpR.setCutoff(620));
        break;
      }
      case 'low': {
        sL = 0.55 * Math.sin(2 * Math.PI * 41.2 * t) + 0.25 * Math.sin(2 * Math.PI * 82.41 * t) + lpL.processDyn(nL, lpL.setCutoff(120)) * 0.25;
        sR = 0.55 * Math.sin(2 * Math.PI * 41.28 * t) + 0.25 * Math.sin(2 * Math.PI * 82.3 * t) + lpR.processDyn(nR, lpR.setCutoff(120)) * 0.25;
        break;
      }
    }

    L[i] = sL;
    R[i] = sR;
    if ((i & (SLICE_SAMPLES - 1)) === SLICE_SAMPLES - 1) yield;
  }

  const channels = [L, R];
  makeLoopSeamless(channels, Math.floor(xfadeSec * sr));
  normalizePeak(channels, 0.62);
  return { key: `bed:${id}`, sampleRate: sr, channels, durationSec: channels[0]!.length / sr };
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Direct FM/additive pitched synth note generator (used both live & in OfflineAudioContext).
 * Supports pad, bell, marimba, keys, and sub + optional reversed swell.
 */
export function synthesizeNotePCM(
  id: SynthId,
  midiNote: number,
  durationSec: number,
  sampleRate = AUDIO_SAMPLE_RATE,
  reverse = false,
): Float32Array[] {
  const dur = clamp(durationSec, 0.08, 12);
  const len = Math.floor(dur * sampleRate);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const freq = midiToHz(midiNote);
  const lpL = makeOnePoleLP(id === 'sub' ? 220 : id === 'pad' ? 1800 : 5200, sampleRate);
  const lpR = makeOnePoleLP(id === 'sub' ? 220 : id === 'pad' ? 1750 : 5200, sampleRate);

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const p = i / Math.max(1, len - 1);
    let sL = 0;
    let sR = 0;

    switch (id) {
      case 'pad': {
        const atk = Math.min(1, t / Math.min(0.45, dur * 0.35));
        const rel = p > 0.72 ? (1 - p) / 0.28 : 1;
        const env = atk * atk * rel;
        const d1 = 1.003;
        const d2 = 0.997;
        const rawL =
          0.42 * Math.sin(2 * Math.PI * freq * t) +
          0.26 * Math.sin(2 * Math.PI * freq * d1 * t) +
          0.16 * Math.sin(2 * Math.PI * freq * 2.0 * t);
        const rawR =
          0.42 * Math.sin(2 * Math.PI * freq * d2 * t + 0.35) +
          0.26 * Math.sin(2 * Math.PI * freq * 1.004 * t + 0.8) +
          0.16 * Math.sin(2 * Math.PI * freq * 2.0 * t + 0.4);
        sL = lpL.processDyn(rawL, lpL.setCutoff(900 + 1400 * env)) * env * 0.75;
        sR = lpR.processDyn(rawR, lpR.setCutoff(900 + 1400 * env)) * env * 0.75;
        break;
      }
      case 'bell': {
        // FM metallic bell
        const modIdx = 2.4 * Math.exp(-t * 3.8);
        const mod = Math.sin(2 * Math.PI * freq * 3.5 * t) * modIdx;
        const env = Math.min(1, t / 0.004) * Math.exp(-t * (2.4 / Math.max(0.4, dur * 0.6)));
        const carrierL = Math.sin(2 * Math.PI * freq * t + mod);
        const carrierR = Math.sin(2 * Math.PI * freq * 1.0018 * t + mod * 0.94);
        const shimmer = 0.2 * Math.sin(2 * Math.PI * freq * 2.01 * t) * Math.exp(-t * 4.5);
        sL = (carrierL * 0.72 + shimmer) * env;
        sR = (carrierR * 0.72 + shimmer * 0.85) * env;
        break;
      }
      case 'marimba': {
        // Warm woody mallet strike
        const env = Math.min(1, t / 0.003) * Math.exp(-t * 6.5);
        const envOver = Math.exp(-t * 22);
        const body = Math.sin(2 * Math.PI * freq * t) * 0.78 + Math.sin(2 * Math.PI * freq * 3.98 * t) * 0.28 * envOver;
        sL = lpL.process(body * env);
        sR = lpR.process(body * env * 0.97);
        break;
      }
      case 'keys': {
        // Electric-piano-inspired warm FM keys
        const atk = Math.min(1, t / 0.006);
        const rel = Math.exp(-t * (2.8 / Math.max(0.5, dur * 0.55)));
        const env = atk * rel * (p > 0.88 ? (1 - p) / 0.12 : 1);
        const tine = Math.sin(2 * Math.PI * freq * 7 * t) * 0.65 * Math.exp(-t * 14);
        const core = Math.sin(2 * Math.PI * freq * t + tine) + 0.24 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 4);
        sL = lpL.process(core * env * 0.72);
        sR = lpR.process(Math.sin(2 * Math.PI * freq * 1.001 * t + tine) * env * 0.72);
        break;
      }
      case 'sub': {
        const atk = Math.min(1, t / 0.025);
        const rel = p > 0.75 ? (1 - p) / 0.25 : 1;
        const env = atk * rel;
        const sub = Math.tanh((Math.sin(2 * Math.PI * freq * t) * 1.15 + Math.sin(2 * Math.PI * freq * 0.5 * t) * 0.28) * env);
        sL = lpL.process(sub) * 0.88;
        sR = lpR.process(sub) * 0.88;
        break;
      }
    }

    L[i] = sL;
    R[i] = sR;
  }

  if (reverse) {
    L.reverse();
    R.reverse();
  }

  // Apply clean raised-cosine attack/release micro-fades AFTER filtering & reversal
  applyMicroFade([L, R], sampleRate, Math.min(9, dur * 1000 * 0.18));
  normalizePeak([L, R], 0.8);
  return [L, R];
}

function createTask(key: BankKey, priority: number, sampleRate: number): BankTask {
  if (key === 'ir.hall') return { key, priority, gen: genHallIR(sampleRate) };
  if (key === 'ir.room') return { key, priority, gen: genRoomIR(sampleRate) };
  if (key.startsWith('foley:')) {
    return { key, priority, gen: genFoley(key.slice(6) as FoleyId, sampleRate) };
  }
  return { key, priority, gen: genBed(key.slice(4) as BedId, sampleRate) };
}

/**
 * Priority-scheduled frame-sliced procedural PCM bank.
 * Runs generator coroutines in 1–2 ms slices during idle frames so startup never freezes rendering,
 * AND supports synchronous eager synthesis on demand (e.g. OfflineAudioContext QA or instant cue trigger).
 */
export class AudioBufferBank {
  public readonly sampleRate: number;
  private readonly pcmCache = new Map<BankKey, SynthesizedPCM>();
  private readonly bufferCache = new WeakMap<BaseAudioContext, Map<BankKey, AudioBuffer>>();
  private readonly queue: BankTask[] = [];
  private activeTask: BankTask | null = null;
  private sliceTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(sampleRate = AUDIO_SAMPLE_RATE) {
    this.sampleRate = sampleRate;
  }

  /** Enqueue all standard IRs, foley, and beds prioritized by immediacy. */
  public enqueueDefaults(): void {
    const push = (key: BankKey, priority: number) => {
      if (this.pcmCache.has(key)) return;
      if (this.activeTask?.key === key) return;
      if (this.queue.some((t) => t.key === key)) return;
      this.queue.push(createTask(key, priority, this.sampleRate));
    };

    // Highest priority: reverb IRs + crisp UI/intro foley
    push('ir.room', 100);
    push('ir.hall', 98);
    push('foley:select', 90);
    push('foley:type', 88);
    push('foley:delete', 86);
    push('foley:whoosh', 82);
    push('foley:paper', 80);
    push('foley:tick', 78);
    for (const f of FOLEY_IDS) push(`foley:${f}`, 60);
    for (const b of BED_IDS) push(`bed:${b}`, 40);

    this.queue.sort((a, b) => b.priority - a.priority);
  }

  public startIdleSlicing(budgetMs = 1.6): void {
    if (this.disposed || this.sliceTimer !== null) return;
    const step = () => {
      this.sliceTimer = null;
      if (this.disposed) return;
      const done = this.pumpSlice(budgetMs);
      if (!done && !this.disposed) {
        this.sliceTimer = setTimeout(step, 8);
      }
    };
    this.sliceTimer = setTimeout(step, 4);
  }

  /** Execute coroutine steps up to `budgetMs` ms. Returns true when queue is drained. */
  public pumpSlice(budgetMs = 1.6): boolean {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    while (!this.disposed) {
      if (!this.activeTask) {
        this.activeTask = this.queue.shift() ?? null;
        if (!this.activeTask) return true;
      }
      const res = this.activeTask.gen.next();
      if (res.done) {
        this.pcmCache.set(this.activeTask.key, res.value);
        this.activeTask = null;
      }
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (elapsed >= budgetMs) {
        return false;
      }
    }
    return true;
  }

  /** Synchronously synthesize a specific sound key if not yet cached. */
  public getPCMSync(key: BankKey): SynthesizedPCM {
    const cached = this.pcmCache.get(key);
    if (cached) return cached;

    let gen: Generator<void, SynthesizedPCM, void>;
    if (this.activeTask?.key === key) {
      gen = this.activeTask.gen;
      this.activeTask = null;
    } else {
      const idx = this.queue.findIndex((t) => t.key === key);
      if (idx !== -1) {
        gen = this.queue.splice(idx, 1)[0]!.gen;
      } else {
        gen = createTask(key, 100, this.sampleRate).gen;
      }
    }

    let step = gen.next();
    while (!step.done) step = gen.next();
    this.pcmCache.set(key, step.value);
    return step.value;
  }

  public getAudioBuffer(ctx: BaseAudioContext, key: BankKey): AudioBuffer {
    let ctxMap = this.bufferCache.get(ctx);
    if (!ctxMap) {
      ctxMap = new Map<BankKey, AudioBuffer>();
      this.bufferCache.set(ctx, ctxMap);
    }
    const existing = ctxMap.get(key);
    if (existing) return existing;

    const pcm = this.getPCMSync(key);
    const len = pcm.channels[0]!.length;
    const buf = ctx.createBuffer(pcm.channels.length, len, pcm.sampleRate);
    for (let c = 0; c < pcm.channels.length; c++) {
      buf.copyToChannel(pcm.channels[c] as Float32Array<ArrayBuffer>, c);
    }
    ctxMap.set(key, buf);
    return buf;
  }

  public getSynthBuffer(
    ctx: BaseAudioContext,
    id: SynthId,
    midiNote: number,
    durationSec: number,
    reverse = false,
  ): AudioBuffer {
    const channels = synthesizeNotePCM(id, midiNote, durationSec, ctx.sampleRate, reverse);
    const buf = ctx.createBuffer(channels.length, channels[0]!.length, ctx.sampleRate);
    for (let c = 0; c < channels.length; c++) {
      buf.copyToChannel(channels[c] as Float32Array<ArrayBuffer>, c);
    }
    return buf;
  }

  public hasPCM(key: BankKey): boolean {
    return this.pcmCache.has(key);
  }

  public getLoadedCount(): number {
    return this.pcmCache.size;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.sliceTimer !== null) {
      clearTimeout(this.sliceTimer);
      this.sliceTimer = null;
    }
    this.queue.length = 0;
    this.activeTask = null;
    this.pcmCache.clear();
  }
}

export { FOLEY_IDS, SYNTH_IDS, BED_IDS };
