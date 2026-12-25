import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createDivergenceRig } from '@changeppt/core/primitives/divergence-rig';

export default defineScene(
  {
    id: 'divergence',
    title: { zh: '一度的偏差', en: 'One Degree Off' },
    exit: { transition: 'tear', durationTicks: secToTicks(1.25) },
    hud: { theme: 'dark', font: 'mono' },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '10 · 对数尺度角偏离原语', en: '10 · 1° ANGULAR DIVERGENCE RIG' },
        style: { voice: 'mono', size: 20, color: '#9ec5ff', align: 'left', maxWidth: 820 },
      },
      title: {
        kind: 'copy',
        value: { zh: '起点只差 1°，终点相距星辰', en: 'Off by 1° here, worlds apart afar' },
        style: { voice: 'display', size: 62, color: '#ffffff', align: 'left', maxWidth: 1100 },
      },
      stage: {
        kind: 'variants',
        values: {
          room: { zh: '尺度：10 米房间', en: 'Scale: 10 m Room' },
          moon: { zh: '尺度：地月距离', en: 'Scale: Earth–Moon' },
          star: { zh: '尺度：比邻星', en: 'Scale: Nearest Star' },
        },
        style: { voice: 'mono', size: 28, color: '#ffcb7d', align: 'left', maxWidth: 680 },
      },
    },
    beats: [
      {
        id: 'zoom',
        enterTicks: secToTicks(2.6),
        holdTicks: secToTicks(1.6),
        page: '10',
        notes: {
          zh: '对数缩放展示 1° 夹角在房间、地月、恒星三个尺度下的惊人偏移。下一拍触发招牌 tear 撕纸与纸屑飞舞转场。',
          en: 'Logarithmic zoom from 10 m to Moon to nearest star for a 1° divergence. Next triggers the signature physical tear transition.',
        },
      },
    ],
    audio: [
      { id: 'div-bed', kind: 'bed', instrument: 'air', gain: 0.14, durationSec: 1.0 },
      { id: 'div-bell', kind: 'synth', instrument: 'bell', beatId: 'zoom', note: 69, gain: 0.26, durationSec: 2.0 },
      { id: 'div-tear', kind: 'foley', instrument: 'paper', trigger: 'transition', gain: 0.48 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#040712');
    const rig = createDivergenceRig(ctx, { angleDeg: 1.0 });
    const eyebrow = ctx.text('eyebrow');
    const title = ctx.text('title');
    const stage = ctx.text('stage');

    return {
      sample(frame) {
        const p = Math.min(1, 0.1 + frame.beatProgress * 0.9);
        rig.update(frame, p);

        eyebrow.show({ x: 96, y: 84, opacity: 0.9 });
        title.show({ x: 96, y: 122, opacity: 1.0, glow: 0.15 });
        stage.variant(rig.getScaleLabel(p), { x: 96, y: 940, opacity: 0.95 });
      },
    };
  },
);
