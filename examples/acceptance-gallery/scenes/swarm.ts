import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createSwarmField } from '@changeppt/core/primitives/swarm-field';

export default defineScene(
  {
    id: 'swarm',
    title: { zh: '群体智能星群', en: 'Swarm Intelligence Field' },
    exit: { transition: 'slam', durationTicks: secToTicks(1.0) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: { exposure: 1.08, bloomStrength: 0.42, halation: 0.2 },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '07 · GPU 实例化智能体群场', en: '07 · GPU-INSTANCED SWARM FIELD' },
        style: { voice: 'mono', size: 20, color: '#9ec5ff', align: 'center', maxWidth: 820 },
      },
      counter: {
        kind: 'counter',
        format: { prefix: '', suffix: ' 智能体', decimals: 0, grouping: true },
        style: { voice: 'mono', size: 68, color: '#ffd996', align: 'center', maxWidth: 860 },
      },
      caption: {
        kind: 'copy',
        value: {
          zh: '从单个节点、轨道集群，演化为百万级协作星系。',
          en: 'Morphing seamlessly from solo node to orbital cluster to galaxy swarm.',
        },
        style: { voice: 'body', size: 26, color: '#d7e4fb', align: 'center', maxWidth: 980 },
      },
    },
    beats: [
      {
        id: 'morph',
        enterTicks: secToTicks(2.8),
        holdTicks: secToTicks(1.5),
        page: '7',
        notes: {
          zh: '数千个 GPU 实例化发光智能体平滑变换阵型，配合同步计数器展示规模跃迁。下一拍触发重锤砸落 slam 转场。',
          en: 'Multi-thousand GPU-instanced luminous agents morph smoothly across formations with a synchronized counter. Next runs slam.',
        },
      },
    ],
    audio: [
      { id: 'swarm-bed', kind: 'bed', instrument: 'warm', gain: 0.15, durationSec: 1.0 },
      { id: 'swarm-snap', kind: 'foley', instrument: 'snap', beatId: 'morph', gain: 0.34 },
      { id: 'swarm-slam', kind: 'foley', instrument: 'boom', trigger: 'transition', gain: 0.40 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#040712');
    const swarm = createSwarmField(ctx, { count: 2800, maxCounter: 1_000_000 });
    const eyebrow = ctx.text('eyebrow');
    const counter = ctx.text('counter');
    const caption = ctx.text('caption');

    return {
      sample(frame) {
        const p = Math.min(1, 0.08 + frame.beatProgress * 0.92);
        swarm.update(frame, p);

        eyebrow.show({ x: 960, y: 88, opacity: 0.9 });
        counter.counter(swarm.getAgentCount(p), { x: 960, y: 128, opacity: 1.0, glow: 0.25 });
        caption.show({ x: 960, y: 956, opacity: 0.88 });
      },
    };
  },
);
