import * as THREE from 'three';
import { createAtmosphericSky, defineScene, secToTicks } from '@changeppt/core';
import { createExponentialTower } from '@changeppt/core/primitives/exponential-tower';

export default defineScene(
  {
    id: 'real-curve',
    title: { zh: '真正的曲线', en: 'The Real Curve' },
    environment: 'twilight',
    environmentIntensity: 1.18,
    exit: { transition: 'portal-in', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.04,
      contrast: 1.04,
      bloomStrength: 0.24,
      bloomThreshold: 0.96,
      halation: 0.12,
      chromaticAberration: 0.0008,
      vignette: 0.34,
      grain: 0.02,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '02 · 线性直觉的失效', en: '02 · WHERE LINEAR INTUITION BREAKS' },
        style: { voice: 'mono', size: 20, color: '#8ac2ff', align: 'left', maxWidth: 820 },
      },
      headline: {
        kind: 'variants',
        values: {
          linear: { zh: '你以为是一条缓坡', en: 'You expect a gentle slope' },
          vertical: { zh: '其实是一面高墙', en: 'It is a vertical wall' },
        },
        style: { voice: 'display', size: 68, color: '#f8fbff', align: 'left', maxWidth: 940 },
      },
      milestones: {
        kind: 'copy',
        value: {
          zh: '4 分钟  →  2 小时  →  12 小时  →  40 小时  →  200 小时',
          en: '4 min  →  2 hr  →  12 hr  →  40 hr  →  200 hr',
        },
        style: { voice: 'mono', size: 22, color: '#ffd391', align: 'left', maxWidth: 1080 },
      },
      counter: {
        kind: 'counter',
        format: {
          prefix: '',
          suffix: { zh: ' 小时连续任务', en: ' hr autonomous horizon' },
          decimals: 1,
          grouping: true,
        },
        style: { voice: 'mono', size: 38, color: '#ffbe63', align: 'left', maxWidth: 820 },
      },
    },
    beats: [
      {
        id: 'linear',
        enterTicks: secToTicks(1.1),
        holdTicks: secToTicks(1.4),
        page: '2',
        notes: {
          zh: '左下角的几根柱子看起来平淡无奇：四分钟、两小时。人类天生习惯用直尺预测未来。',
          en: 'The opening bars look calm: four minutes, two hours. Human intuition instinctively projects the future with a straight ruler.',
        },
      },
      {
        id: 'climb',
        enterTicks: secToTicks(2.6),
        holdTicks: secToTicks(1.8),
        page: '2',
        notes: {
          zh: '镜头沿指数单体陡然攀升：十二小时、四十小时、两百小时——直到曲线穿出画框顶端。',
          en: 'The camera climbs beside the incandescent monolith: twelve, forty, two hundred hours — until the curve punctures the frame.',
        },
      },
    ],
    audio: [
      { id: 'curve-bed', kind: 'bed', instrument: 'low', gain: 0.14, durationSec: 1.0 },
      { id: 'curve-riser', kind: 'foley', instrument: 'riser', beatId: 'climb', gain: 0.34, durationSec: 2.2 },
      {
        id: 'curve-arp',
        kind: 'synth',
        instrument: 'marimba',
        beatId: 'climb',
        notes: [52, 59, 64, 71, 76],
        arpeggioSec: 0.22,
        gain: 0.24,
        durationSec: 1.4,
      },
      { id: 'curve-boom', kind: 'foley', instrument: 'boom', beatId: 'climb', offsetSec: 2.1, gain: 0.36 },
      { id: 'curve-exit', kind: 'foley', instrument: 'whoosh', trigger: 'transition', gain: 0.34 },
    ],
  },
  (ctx) => {
    const sky = createAtmosphericSky(ctx.scope, {
      preset: 'stratosphere',
      cloudStrength: 0.28,
      radius: 160,
    });
    ctx.root.add(sky.mesh);
    ctx.root.fog = new THREE.FogExp2(sky.fogColor, 0.018);

    const hemi = new THREE.HemisphereLight('#bfd8f8', '#141a26', 0.95);
    const key = new THREE.DirectionalLight('#fff2de', 2.4);
    key.position.set(-8, 18, 12);
    const rim = new THREE.DirectionalLight('#e8b272', 1.65);
    rim.position.set(14, 10, -8);
    ctx.root.add(hemi, key, rim);

    const tower = createExponentialTower(ctx, {
      barCount: 30,
      base: 1.25,
      lowColor: '#5278a8',
      highColor: '#d9a468',
    });

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const milestones = ctx.text('milestones');
    const counter = ctx.text('counter');

    return {
      sample(frame) {
        const p =
          frame.beatIndex === 0
            ? frame.beatProgress * 0.28
            : 0.28 + frame.beatProgress * 0.72;
        sky.update(frame.sceneTimeSec, p);
        tower.update(frame, p);

        // Smooth exponential horizon mapped cleanly from 0.07 hr (~4 min) -> 200 hr
        const hours = 0.07 * Math.pow(200 / 0.07, Math.pow(p, 1.15));

        eyebrow.show({ x: 96, y: 88, opacity: 0.9 });
        if (frame.beatIndex === 0) {
          headline.variant('linear', { x: 96, y: 136, opacity: 1.0, glow: 0.14 });
        } else {
          headline.variant('vertical', { x: 96, y: 136, opacity: 1.0, glow: 0.22 });
        }
        milestones.show({ x: 96, y: 238, opacity: 0.92 });
        counter.counter(hours, { x: 96, y: 292, opacity: 0.98, glow: 0.2 });
      },
    };
  },
);
