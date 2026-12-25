import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createDominoCascade } from '@changeppt/core/primitives/domino-cascade';

export default defineScene(
  {
    id: 'domino',
    title: { zh: '几何级数多米诺', en: 'Geometric Domino Cascade' },
    exit: { transition: 'flaps', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '06 · 120 HZ 固定步长确定性物理', en: '06 · 120 HZ FIXED-STEP PHYSICS' },
        style: { voice: 'mono', size: 20, color: '#9ec5ff', align: 'left', maxWidth: 820 },
      },
      title: {
        kind: 'copy',
        value: { zh: '每一次倒下，放大 1.5 倍', en: 'Each fall scales 1.5× taller' },
        style: { voice: 'display', size: 64, color: '#ffffff', align: 'left', maxWidth: 920 },
      },
      counter: {
        kind: 'counter',
        format: { prefix: '', suffix: ' / 14 倒下', decimals: 0 },
        style: { voice: 'mono', size: 48, color: '#ffb86b', align: 'left', maxWidth: 540 },
      },
    },
    beats: [
      {
        id: 'cascade',
        enterTicks: secToTicks(3.6),
        holdTicks: secToTicks(1.4),
        page: '6',
        notes: {
          zh: '120 Hz 固定步长（400 ticks/step）快照回放物理适配器：正向播放、反向拖拽或随机跳转至任意时刻，所有骨牌倾角像素级完全一致！下一拍触发 3D flaps 翻牌转场。',
          en: '120 Hz fixed-step (400 ticks/step) snapshot replay adapter: forward, backward, and random seeks produce pixel-identical domino angles. Next triggers 3D flaps.',
        },
      },
    ],
    audio: [
      { id: 'domino-bed', kind: 'bed', instrument: 'room', gain: 0.12, durationSec: 0.8 },
      { id: 'domino-click', kind: 'foley', instrument: 'domino', beatId: 'cascade', gain: 0.44 },
      { id: 'domino-marimba', kind: 'synth', instrument: 'marimba', beatId: 'cascade', notes: [60, 64, 67, 72], arpeggioSec: 0.11, gain: 0.28, durationSec: 0.9 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#090e1a');
    ctx.root.fog = new THREE.FogExp2('#0b1120', 0.016);

    const hemi = new THREE.HemisphereLight('#bfd6ff', '#1b1d28', 0.9);
    const fill = new THREE.PointLight('#6aa8ff', 14, 48, 1.5);
    fill.position.set(12, 8, 10);
    ctx.root.add(hemi, fill);

    const cascade = createDominoCascade(ctx, {
      count: 14,
      scaleRatio: 1.5,
      triggerDelayTicks: secToTicks(0.18),
    });

    const eyebrow = ctx.text('eyebrow');
    const title = ctx.text('title');
    const counter = ctx.text('counter');

    return {
      sample(frame) {
        cascade.update(frame, frame.beatProgress);
        eyebrow.show({ x: 96, y: 88, opacity: 0.9 });
        title.show({ x: 96, y: 128, opacity: 1.0, glow: 0.14 });
        counter.counter(cascade.getToppledCount(), { x: 96, y: 224, opacity: 0.95 });
      },
    };
  },
);
