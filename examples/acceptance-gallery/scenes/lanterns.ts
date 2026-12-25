import { defineScene, secToTicks } from '@changeppt/core';
import { createLanternField } from '@changeppt/core/primitives/lantern-field';

export default defineScene(
  {
    id: 'lanterns',
    title: { zh: '从一盏灯到黎明', en: 'From One Lantern to Dawn' },
    exit: { transition: 'line', durationTicks: secToTicks(1.0) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: { exposure: 0.88, bloomStrength: 0.28, halation: 0.14 },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '09 · 体积光池与山谷天灯原语', en: '09 · VOLUMETRIC LANTERN FIELD' },
        style: { voice: 'mono', size: 20, color: '#ffe0a8', align: 'center', maxWidth: 820 },
      },
      title: {
        kind: 'copy',
        value: { zh: '先点亮一盏，再唤醒整片地平线', en: 'Light one lantern, then wake the horizon' },
        style: { voice: 'display', size: 62, color: '#fff8ea', align: 'center', maxWidth: 1280 },
      },
    },
    beats: [
      {
        id: 'sunrise',
        enterTicks: secToTicks(2.8),
        holdTicks: secToTicks(1.6),
        page: '9',
        notes: {
          zh: '程序化地形与体积雾面从一盏孤灯扩展至满谷天灯，最后迎来金色日出。下一拍触发 line 竖线弦振扫描转场。',
          en: 'Procedural terrain and mist expand from a single warm lantern pool to hundreds of lanterns and sunrise. Next triggers line.',
        },
      },
    ],
    audio: [
      { id: 'lantern-bed', kind: 'bed', instrument: 'choir', gain: 0.16, durationSec: 1.2 },
      { id: 'lantern-wind', kind: 'foley', instrument: 'wind', beatId: 'sunrise', gain: 0.28 },
      { id: 'lantern-creak', kind: 'foley', instrument: 'creak', trigger: 'transition', gain: 0.24 },
    ],
  },
  (ctx) => {
    const field = createLanternField(ctx, { count: 220 });
    const eyebrow = ctx.text('eyebrow');
    const title = ctx.text('title');

    return {
      sample(frame) {
        const p = Math.min(1, 0.22 + frame.beatProgress * 0.78);
        field.update(frame, p);

        eyebrow.show({ x: 960, y: 112, opacity: 0.92 });
        title.show({ x: 960, y: 158, opacity: 1.0, glow: 0.22 });
      },
    };
  },
);
