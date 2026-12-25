import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createSwarmField } from '@changeppt/core/primitives/swarm-field';

export default defineScene(
  {
    id: 'country-of-minds',
    title: { zh: '心智之国', en: 'A Country of Minds' },
    exit: { transition: 'portal-in', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.08,
      contrast: 1.04,
      bloomStrength: 0.36,
      bloomThreshold: 0.85,
      halation: 0.16,
      chromaticAberration: 0.0012,
      vignette: 0.38,
      grain: 0.022,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '05 · 从一个天才到一整个国家', en: '05 · FROM ONE GENIUS TO A COUNTRY' },
        style: { voice: 'mono', size: 20, color: '#9cd2ff', align: 'center', maxWidth: 920 },
      },
      headline: {
        kind: 'variants',
        values: {
          solo: { zh: '起初，只是一个发光的节点', en: 'First, a single luminous mind' },
          swarm: { zh: '然后，一整座心智之国醒来', en: 'Then a country of minds awakens' },
        },
        style: { voice: 'display', size: 62, color: '#f7fbff', align: 'center', maxWidth: 1220 },
      },
      counter: {
        kind: 'counter',
        format: {
          prefix: '',
          suffix: { zh: ' 思考年 / 秒', en: ' thinking-years / sec' },
          decimals: 0,
          grouping: true,
        },
        style: { voice: 'mono', size: 36, color: '#8ad4ff', align: 'center', maxWidth: 960 },
      },
    },
    beats: [
      {
        id: 'solo',
        enterTicks: secToTicks(0.9),
        holdTicks: secToTicks(1.4),
        page: '55',
        notes: {
          zh: '把一个顶尖学者放在数据中心里，他依然只是一个人。',
          en: 'Put one brilliant researcher in a data center and they are still one mind.',
        },
      },
      {
        id: 'swarm',
        enterTicks: secToTicks(2.8),
        holdTicks: secToTicks(1.8),
        page: '55',
        notes: {
          zh: '但如果能瞬间复制三万个、乃至上百万个心智并行协同呢？我们不再是在雇佣工具，而是在诞生一个国家。',
          en: 'Now copy that mind thirty thousand, then a million times in parallel. We are no longer building a tool — we are summoning a country.',
        },
      },
    ],
    audio: [
      { id: 'minds-bed', kind: 'bed', instrument: 'strings', gain: 0.14, durationSec: 1.1 },
      { id: 'minds-shimmer', kind: 'foley', instrument: 'shimmer', beatId: 'swarm', gain: 0.34 },
      {
        id: 'minds-bell',
        kind: 'synth',
        instrument: 'bell',
        beatId: 'swarm',
        offsetSec: 0.8,
        notes: [64, 71, 76, 83],
        arpeggioSec: 0.14,
        gain: 0.22,
        durationSec: 2.2,
      },
      { id: 'minds-exit', kind: 'foley', instrument: 'whoosh', trigger: 'transition', gain: 0.32 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#04060e');

    const swarm = createSwarmField(ctx, {
      count: 3400,
      maxCounter: 1_000_000,
    });

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const counter = ctx.text('counter');

    return {
      sample(frame) {
        const p =
          frame.beatIndex === 0
            ? frame.beatProgress * 0.2
            : 0.2 + frame.beatProgress * 0.8;
        swarm.update(frame, p);

        const thinkingYears = Math.max(1, Math.round(Math.pow(10, p * 5.2)));

        eyebrow.show({ x: 960, y: 80, opacity: 0.9 });
        if (frame.beatIndex === 0) {
          headline.variant('solo', { x: 960, y: 130, opacity: 1.0, glow: 0.14 });
        } else {
          headline.variant('swarm', { x: 960, y: 130, opacity: 1.0, glow: 0.24 });
        }
        counter.counter(thinkingYears, { x: 960, y: 954, opacity: 0.96, glow: 0.2 });
      },
    };
  },
);
