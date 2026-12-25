import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createCorporateTakeover } from '@changeppt/core/primitives/corporate-takeover';

export default defineScene(
  {
    id: 'takeover',
    title: { zh: '告别无聊幻灯片', en: 'Beyond Boring Slides' },
    exit: { transition: 'fade', durationTicks: secToTicks(0.9) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: { exposure: 1.04, vignette: 0.36, bloomStrength: 0.24 },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '01 · 元叙事接管原语', en: '01 · META TAKEOVER PRIMITIVE' },
        style: { voice: 'mono', size: 20, color: '#8ec0ff', align: 'center', maxWidth: 800 },
      },
      caption: {
        kind: 'copy',
        value: {
          zh: '从陈旧模板到发光选框，逐字删除并重构为三维舞台。',
          en: 'From stale corporate bullets to glowing selection handles and a live 3D stage.',
        },
        style: { voice: 'body', size: 26, color: '#d8e4fb', align: 'center', maxWidth: 1100 },
      },
    },
    beats: [
      {
        id: 'boring',
        enterTicks: secToTicks(0.4),
        holdTicks: secToTicks(1.2),
        page: '1',
        notes: {
          zh: '第一幕：刻意展示传统白底蓝栏企业 PPT 模板，为视觉接管制造强烈反差。',
          en: 'Opening beat: deliberately plain corporate white/blue slide template to frame the visual takeover.',
        },
      },
      {
        id: 'takeover',
        enterTicks: secToTicks(2.2),
        holdTicks: secToTicks(1.8),
        page: '1',
        notes: {
          zh: '第二拍：Figma 发光选框锁住标题，逐字删除并重写文案，随后整个平面旋转破碎进入深色三维舞台。下一拍触发 fade 转场。',
          en: 'Beat 2: Glowing Figma selection handles lock the headline, delete and retype grapheme-by-grapheme, then shatter into the dark 3D stage. Next triggers fade.',
        },
      },
    ],
    audio: [
      { id: 'room-bed', kind: 'bed', instrument: 'room', gain: 0.14, durationSec: 0.8 },
      { id: 'lock-select', kind: 'foley', instrument: 'select', beatId: 'takeover', gain: 0.42 },
      { id: 'key-type-1', kind: 'foley', instrument: 'type', beatId: 'takeover', offsetSec: 0.18, gain: 0.35 },
      { id: 'key-del', kind: 'foley', instrument: 'delete', beatId: 'takeover', offsetSec: 0.36, gain: 0.35 },
      { id: 'takeover-chime', kind: 'synth', instrument: 'bell', beatId: 'takeover', notes: [60, 67, 72], arpeggioSec: 0.09, gain: 0.28, durationSec: 1.8 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#070b14');
    ctx.camera.position.set(0, 0.2, 8.6);
    ctx.camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight('#bfd9ff', '#101829', 1.1);
    const key = new THREE.DirectionalLight('#dcebff', 1.6);
    key.position.set(-4, 5, 8);
    const rim = new THREE.DirectionalLight('#60a5ff', 1.2);
    rim.position.set(6, -2, -3);
    ctx.root.add(hemi, key, rim);

    const takeover = createCorporateTakeover(ctx, {
      accentColor: '#3b9eff',
      boringTitle: { zh: '议程 / 简介 / 核心收益', en: 'Agenda / Intro / Benefits' },
      takeoverTitle: { zh: '为什么演示必须如此无聊？', en: 'Why must slides be boring?' },
    });

    const eyebrow = ctx.text('eyebrow');
    const caption = ctx.text('caption');

    return {
      sample(frame) {
        const raw = frame.beatIndex === 0 ? frame.beatProgress * 0.16 : 0.16 + frame.beatProgress * 0.84;
        takeover.update(frame, raw);

        eyebrow.show({ x: 960, y: 74, opacity: 0.92 });
        caption.show({ x: 960, y: 972, opacity: 0.9 });
      },
    };
  },
);
