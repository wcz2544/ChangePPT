import * as THREE from 'three';
import { createAtmosphericSky, defineScene, secToTicks } from '@changeppt/core';
import { createMorphCalendar } from '@changeppt/core/primitives/morph-calendar';

export default defineScene(
  {
    id: 'bent-calendar',
    title: { zh: '变形的日历', en: 'The Bent Year' },
    environment: 'studio',
    environmentIntensity: 1.2,
    exit: { transition: 'slam', durationTicks: secToTicks(0.95) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.04,
      contrast: 1.04,
      bloomStrength: 0.2,
      bloomThreshold: 0.96,
      halation: 0.1,
      chromaticAberration: 0.0008,
      vignette: 0.34,
      grain: 0.018,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '07 · 365 天的非线性权重', en: '07 · 365 DAYS, NONLINEAR WEIGHT' },
        style: { voice: 'mono', size: 20, color: '#9cc8ff', align: 'center', maxWidth: 920 },
      },
      headline: {
        kind: 'variants',
        values: {
          grid: { zh: '我们以为每一天都等宽', en: 'We assume every day weighs the same' },
          bent: { zh: '但下半年挤进了整整十年', en: 'Yet autumn swallows a decade' },
        },
        style: { voice: 'display', size: 60, color: '#f8fbff', align: 'center', maxWidth: 1220 },
      },
      sub: {
        kind: 'copy',
        value: {
          zh: '一至三月被压缩成尘埃，盛夏的每一格却隆起为发光的柱体。',
          en: 'Jan–Mar collapse into dust while late summer extrudes into glowing pillars.',
        },
        style: { voice: 'body', size: 26, color: '#ffd391', align: 'center', maxWidth: 1180 },
      },
    },
    beats: [
      {
        id: 'grid',
        enterTicks: secToTicks(0.8),
        holdTicks: secToTicks(1.3),
        page: '1,597',
        notes: {
          zh: '墙上挂着一张再普通不过的 365 天年度网格——每一天面积完全相同。',
          en: 'An ordinary 365-day calendar wall where every square receives the exact same real estate.',
        },
      },
      {
        id: 'warp',
        enterTicks: secToTicks(2.4),
        holdTicks: secToTicks(1.7),
        page: '1,597',
        notes: {
          zh: '按真实进展重新分配面积后，年初迅速缩成细线，年底却堆叠成无法忽视的光柱。',
          en: 'Re-weight the year by actual progress: early months crush to slivers while the back half erupts toward the viewer.',
        },
      },
    ],
    audio: [
      { id: 'cal-bed', kind: 'bed', instrument: 'organ', gain: 0.13, durationSec: 1.0 },
      { id: 'cal-whoosh', kind: 'foley', instrument: 'whoosh', beatId: 'warp', gain: 0.34 },
      {
        id: 'cal-keys',
        kind: 'synth',
        instrument: 'keys',
        beatId: 'warp',
        notes: [50, 57, 62, 69],
        arpeggioSec: 0.18,
        gain: 0.24,
        durationSec: 2.2,
      },
      { id: 'cal-slam', kind: 'foley', instrument: 'boom', trigger: 'transition', gain: 0.44 },
    ],
  },
  (ctx) => {
    const sky = createAtmosphericSky(ctx.scope, { preset: 'studio-dark', cloudStrength: 0.14 });
    ctx.root.add(sky.mesh);

    const hemi = new THREE.HemisphereLight('#bfd8f5', '#101624', 0.85);
    const key = new THREE.DirectionalLight('#fff2de', 2.2);
    key.position.set(-8, 12, 16);
    const rim = new THREE.DirectionalLight('#e8b272', 1.55);
    rim.position.set(12, -4, 6);
    ctx.root.add(hemi, key, rim);

    const cal = createMorphCalendar(ctx, {
      days: 365,
      cols: 53,
      weightPower: 3.1,
    });

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const sub = ctx.text('sub');

    return {
      sample(frame) {
        const p =
          frame.beatIndex === 0
            ? frame.beatProgress * 0.08
            : 0.08 + frame.beatProgress * 0.92;
        sky.update(frame.sceneTimeSec);
        cal.update(frame, p);

        eyebrow.show({ x: 960, y: 80, opacity: 0.9 });
        if (frame.beatIndex === 0) {
          headline.variant('grid', { x: 960, y: 130, opacity: 1.0, glow: 0.14 });
        } else {
          headline.variant('bent', { x: 960, y: 130, opacity: 1.0, glow: 0.2 });
        }
        sub.show({ x: 960, y: 958, opacity: 0.92 });
      },
    };
  },
);
