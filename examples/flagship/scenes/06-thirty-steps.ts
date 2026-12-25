import * as THREE from 'three';
import { createAtmosphericSky, defineScene, secToTicks } from '@changeppt/core';
import { createDominoCascade } from '@changeppt/core/primitives/domino-cascade';

export default defineScene(
  {
    id: 'thirty-steps',
    title: { zh: '三十步', en: 'Thirty Steps' },
    environment: 'twilight',
    environmentIntensity: 1.15,
    exit: { transition: 'flaps', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.04,
      contrast: 1.04,
      bloomStrength: 0.18,
      bloomThreshold: 0.98,
      halation: 0.09,
      chromaticAberration: 0.0007,
      vignette: 0.3,
      grain: 0.018,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '06 · 1.5× 确定性 120Hz 多米诺级联', en: '06 · 1.5× DETERMINISTIC 120HZ CASCADE' },
        style: { voice: 'mono', size: 20, color: '#a8c6ff', align: 'left', maxWidth: 920 },
      },
      headline: {
        kind: 'copy',
        value: { zh: '1 厘米  →  1.28 公里', en: '1 cm  →  1.28 km' },
        style: { voice: 'display', size: 68, color: '#f8fbff', align: 'left', maxWidth: 1020 },
      },
      thesis: {
        kind: 'copy',
        value: {
          zh: '规则从未改变，只是重复了三十次。',
          en: 'The rule never changed. It just repeated thirty times.',
        },
        style: { voice: 'body', size: 28, color: '#ffcf86', align: 'left', maxWidth: 1120 },
      },
    },
    beats: [
      {
        id: 'cascade',
        enterTicks: secToTicks(3.2),
        holdTicks: secToTicks(1.8),
        page: '233',
        notes: {
          zh: '每块骨牌只比上一块高出百分之五十。看似温和的倍率，从指尖一厘米起跳，三十步后已高达 1.28 公里。规则从未改变。',
          en: 'Each domino stands only 1.5× taller than the last. From one centimeter at your fingertip, thirty steps reach 1.28 kilometers. The rule never changed.',
        },
      },
    ],
    audio: [
      { id: 'dom-bed', kind: 'bed', instrument: 'room', gain: 0.13, durationSec: 0.9 },
      { id: 'dom-1', kind: 'foley', instrument: 'domino', beatId: 'cascade', offsetSec: 0.35, gain: 0.32 },
      { id: 'dom-2', kind: 'foley', instrument: 'domino', beatId: 'cascade', offsetSec: 0.85, gain: 0.36 },
      { id: 'dom-3', kind: 'foley', instrument: 'domino', beatId: 'cascade', offsetSec: 1.45, gain: 0.4 },
      { id: 'dom-thud', kind: 'foley', instrument: 'thud', beatId: 'cascade', offsetSec: 2.1, gain: 0.42 },
      { id: 'dom-boom', kind: 'foley', instrument: 'boom', beatId: 'cascade', offsetSec: 2.65, gain: 0.38 },
      { id: 'dom-exit', kind: 'foley', instrument: 'snap', trigger: 'transition', gain: 0.32 },
    ],
  },
  (ctx) => {
    // Place dusk sun cleanly on the right horizon behind the towering 1.28 km domino so left typography sits against deep twilight indigo!
    const sky = createAtmosphericSky(ctx.scope, {
      preset: 'dusk',
      sunDirection: [0.58, 0.12, -0.8],
      cloudStrength: 0.24,
      radius: 160,
    });
    ctx.root.add(sky.mesh);
    ctx.root.fog = new THREE.FogExp2('#1c2436', 0.015);

    const cascade = createDominoCascade(ctx, {
      count: 15,
      scaleRatio: 1.5,
      triggerDelayTicks: secToTicks(0.28),
    });

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const thesis = ctx.text('thesis');

    return {
      sample(frame) {
        sky.update(frame.sceneTimeSec);
        cascade.update(frame, frame.beatProgress);

        eyebrow.show({ x: 96, y: 84, opacity: 0.9 });
        headline.show({ x: 96, y: 134, opacity: 1.0, glow: 0.16 });
        thesis.show({ x: 96, y: 232, opacity: 0.94, glow: 0.14 });
      },
    };
  },
);
