import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createExponentialTower } from '@changeppt/core/primitives/exponential-tower';

export default defineScene(
  {
    id: 'tower',
    title: { zh: '指数跃迁之塔', en: 'The Exponential Tower' },
    exit: { transition: 'fold', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '04 · 指数数据攀升原语', en: '04 · EXPONENTIAL TOWER PRIMITIVE' },
        style: { voice: 'mono', size: 20, color: '#9ec5ff', align: 'left', maxWidth: 720 },
      },
      title: {
        kind: 'copy',
        value: { zh: '真正的曲线', en: 'The Real Curve' },
        style: { voice: 'display', size: 72, color: '#f7faff', align: 'left', maxWidth: 760 },
      },
      counter: {
        kind: 'counter',
        format: { prefix: '×', suffix: '', decimals: 1, grouping: true },
        style: { voice: 'mono', size: 58, color: '#ffca7a', align: 'left', maxWidth: 460 },
      },
    },
    beats: [
      {
        id: 'climb',
        enterTicks: secToTicks(2.4),
        holdTicks: secToTicks(1.6),
        page: '4',
        notes: {
          zh: '对比线性虚线与指数柱塔的视觉冲击，镜头随曲线直冲云霄。下一拍触发 3D 真实阴影 fold 折纸转场。',
          en: 'Linear baseline vs towering exponential monoliths with dramatic upward camera fly-through. Next runs the 3D shadowed fold.',
        },
      },
    ],
    audio: [
      { id: 'tower-bed', kind: 'bed', instrument: 'low', gain: 0.16, durationSec: 1.0 },
      { id: 'tower-riser', kind: 'foley', instrument: 'riser', beatId: 'climb', gain: 0.30 },
      { id: 'tower-fold', kind: 'foley', instrument: 'paper', trigger: 'transition', gain: 0.44 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#060b16');
    ctx.root.fog = new THREE.FogExp2('#081020', 0.018);

    const hemi = new THREE.HemisphereLight('#8dbbff', '#141b2c', 0.9);
    const key = new THREE.DirectionalLight('#ffd7a3', 2.4);
    key.position.set(12, 26, 14);
    const rim = new THREE.DirectionalLight('#4f9eff', 2.0);
    rim.position.set(-14, 10, -8);
    ctx.root.add(hemi, key, rim);

    const tower = createExponentialTower(ctx, { barCount: 28, base: 1.24 });
    const eyebrow = ctx.text('eyebrow');
    const title = ctx.text('title');
    const counter = ctx.text('counter');

    return {
      sample(frame) {
        const p = Math.min(1, 0.14 + frame.beatProgress * 0.86);
        tower.update(frame, p);

        eyebrow.show({ x: 108, y: 108, opacity: 0.9 });
        title.show({ x: 108, y: 152, opacity: 1.0, glow: 0.15 });
        counter.counter(tower.getDisplayValue(p), { x: 108, y: 262, opacity: 1.0, glow: 0.24 });
      },
    };
  },
);
