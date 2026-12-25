import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createDivergenceRig } from '@changeppt/core/primitives/divergence-rig';

export default defineScene(
  {
    id: 'one-degree',
    title: { zh: '一度之差', en: 'One Degree' },
    exit: { transition: 'line', durationTicks: secToTicks(1.0) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.08,
      contrast: 1.04,
      bloomStrength: 0.34,
      bloomThreshold: 0.88,
      halation: 0.16,
      chromaticAberration: 0.0012,
      vignette: 0.38,
      grain: 0.022,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '10 · 1.0° 航向偏差放大', en: '10 · 1.0° ANGULAR DIVERGENCE' },
        style: { voice: 'mono', size: 20, color: '#9cd2ff', align: 'left', maxWidth: 860 },
      },
      headline: {
        kind: 'variants',
        values: {
          room: { zh: '10 米外  →  偏差 17 厘米', en: 'At 10 m  →  17 cm off' },
          moon: { zh: '到月球  →  偏离 6,700 公里', en: 'To the Moon  →  6,700 km off' },
          star: { zh: '到比邻星  →  失之 4,700 天文单位', en: 'To Proxima  →  4,700 AU off' },
        },
        style: { voice: 'display', size: 58, color: '#f8fbff', align: 'left', maxWidth: 1200 },
      },
      thesis: {
        kind: 'copy',
        value: {
          zh: '所有公开演示，都发生在十米之内。',
          en: 'Every public demo happens inside the first ten meters.',
        },
        style: { voice: 'body', size: 28, color: '#ffd080', align: 'center', maxWidth: 1180 },
      },
    },
    beats: [
      {
        id: 'room',
        enterTicks: secToTicks(1.0),
        holdTicks: secToTicks(1.2),
        page: '433,494,437',
        notes: {
          zh: '只偏离一度，在十米长的会议室里不过差了十七厘米——肉眼几乎看不出来，掌声依旧热烈。',
          en: 'One degree off across a ten-meter room is only seventeen centimeters. Almost invisible — everyone claps.',
        },
      },
      {
        id: 'moon',
        enterTicks: secToTicks(1.4),
        holdTicks: secToTicks(1.3),
        page: '433,494,437',
        notes: {
          zh: '同样的一度，飞到月球就错开了六千七百公里——比月球本身还宽将近两倍。',
          en: 'The exact same degree misses the Moon by 6,700 kilometers — nearly twice its diameter.',
        },
      },
      {
        id: 'star',
        enterTicks: secToTicks(1.5),
        holdTicks: secToTicks(1.6),
        page: '433,494,437',
        notes: {
          zh: '飞到比邻星时，偏差变成四千七百个天文单位。记住：所有公开演示，都发生在十米之内。',
          en: 'By Proxima Centauri, the gap is 4,700 astronomical units. Every public demo happens inside the first ten meters.',
        },
      },
    ],
    audio: [
      { id: 'deg-bed', kind: 'bed', instrument: 'low', gain: 0.14, durationSec: 1.0 },
      { id: 'deg-tick-1', kind: 'foley', instrument: 'tick', beatId: 'room', gain: 0.3 },
      { id: 'deg-tick-2', kind: 'foley', instrument: 'snap', beatId: 'moon', gain: 0.34 },
      { id: 'deg-tick-3', kind: 'foley', instrument: 'snap', beatId: 'star', gain: 0.36 },
      {
        id: 'deg-keys',
        kind: 'synth',
        instrument: 'keys',
        beatId: 'star',
        notes: [69, 76, 81],
        arpeggioSec: 0.16,
        gain: 0.22,
        durationSec: 2.0,
      },
      { id: 'deg-exit', kind: 'foley', instrument: 'creak', trigger: 'transition', gain: 0.26 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#050914');

    const rig = createDivergenceRig(ctx, { angleDeg: 1.0 });

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const thesis = ctx.text('thesis');

    return {
      sample(frame) {
        const seg = 1 / 3;
        const p = Math.min(1, frame.beatIndex * seg + frame.beatProgress * seg);
        rig.update(frame, p);

        eyebrow.show({ x: 96, y: 80, opacity: 0.9 });
        const key = frame.beatIndex === 0 ? 'room' : frame.beatIndex === 1 ? 'moon' : 'star';
        headline.variant(key, { x: 96, y: 128, opacity: 1.0, glow: 0.2 });
        thesis.show({ x: 960, y: 964, opacity: frame.beatIndex === 2 ? 0.98 : 0.72, glow: 0.16 });
      },
    };
  },
);
