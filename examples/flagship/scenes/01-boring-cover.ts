import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createCorporateTakeover } from '@changeppt/core/primitives/corporate-takeover';

export default defineScene(
  {
    id: 'boring-cover',
    title: { zh: '人工智能的未来', en: 'The Future of AI' },
    exit: { transition: 'fade', durationTicks: secToTicks(1.0) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.04,
      contrast: 1.03,
      bloomStrength: 0.26,
      bloomThreshold: 0.9,
      halation: 0.14,
      chromaticAberration: 0.001,
      vignette: 0.38,
      grain: 0.022,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: {
          zh: '一度之后  ·  ONE DEGREE OFF',
          en: 'ONE DEGREE OFF  ·  一度之后',
        },
        style: { voice: 'mono', size: 20, color: '#8ac2ff', align: 'center', maxWidth: 960 },
      },
      caption: {
        kind: 'variants',
        values: {
          template: {
            zh: '目录 · 引言 · 机遇与挑战 · 最佳实践 · 问答',
            en: 'Agenda · Intro · Challenges · Best Practices · Q&A',
          },
          rewrite: {
            zh: '这页太无聊了。我来重写。',
            en: 'This slide is boring. Let me rewrite it.',
          },
        },
        style: { voice: 'body', size: 28, color: '#e6effc', align: 'center', maxWidth: 1280 },
      },
      sub: {
        kind: 'copy',
        value: {
          zh: '关于复利速度、人类锚点与一度偏差的现场推演',
          en: 'A live study of compounding speed, human anchors, and one degree of aim.',
        },
        style: { voice: 'body', size: 22, color: '#9bb4d8', align: 'center', maxWidth: 1120 },
      },
    },
    beats: [
      {
        id: 'template',
        enterTicks: secToTicks(0.5),
        holdTicks: secToTicks(1.6),
        page: '1',
        notes: {
          zh: '刻意用最沉闷的白底蓝栏企业汇报模板开场。停顿两秒，让观众以为这又是一场例行公事的 AI 讲座。目录、引言、机遇与挑战、最佳实践、问答。',
          en: 'Open deliberately with a dull white-and-blue corporate template. Pause two seconds so the room expects another routine AI talk: Agenda, Intro, Challenges, Best Practices, Q&A.',
        },
      },
      {
        id: 'rewrite',
        enterTicks: secToTicks(2.4),
        holdTicks: secToTicks(2.0),
        page: '1',
        notes: {
          zh: '发光选框瞬间锁定页面，光标逐字输入“这页太无聊了。我来重写。”，删除企业废话，将平淡模板击碎进深黑三维剧场。',
          en: 'A glowing selection box snaps onto the bullets. The cursor types "This slide is boring. Let me rewrite it.", wipes the filler, and shatters the white card into cinema obsidian.',
        },
      },
    ],
    audio: [
      { id: 'cover-bed', kind: 'bed', instrument: 'room', gain: 0.13, durationSec: 1.0 },
      { id: 'cover-select', kind: 'foley', instrument: 'select', beatId: 'rewrite', gain: 0.42 },
      { id: 'cover-type-1', kind: 'foley', instrument: 'type', beatId: 'rewrite', offsetSec: 0.16, gain: 0.34 },
      { id: 'cover-type-2', kind: 'foley', instrument: 'type', beatId: 'rewrite', offsetSec: 0.34, gain: 0.32 },
      { id: 'cover-delete', kind: 'foley', instrument: 'delete', beatId: 'rewrite', offsetSec: 0.52, gain: 0.36 },
      { id: 'cover-snap', kind: 'foley', instrument: 'snap', beatId: 'rewrite', offsetSec: 1.35, gain: 0.38 },
      {
        id: 'cover-chime',
        kind: 'synth',
        instrument: 'bell',
        beatId: 'rewrite',
        offsetSec: 1.4,
        notes: [62, 69, 74],
        arpeggioSec: 0.08,
        gain: 0.25,
        durationSec: 2.0,
      },
      { id: 'cover-exit', kind: 'foley', instrument: 'whoosh', trigger: 'transition', gain: 0.26 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#060a14');
    ctx.camera.position.set(0, 0.18, 8.75);
    ctx.camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight('#c8dcff', '#0b1220', 1.15);
    const key = new THREE.DirectionalLight('#e8f1ff', 1.75);
    key.position.set(-4.5, 5.2, 8.5);
    const rim = new THREE.DirectionalLight('#4ba3ff', 1.35);
    rim.position.set(6.5, -2.2, -3.5);
    ctx.root.add(hemi, key, rim);

    // Subtle deep-space dust motes emerging behind the shattering slide
    const moteCount = ctx.gfx.quality === 'lean' ? 90 : 180;
    const moteGeo = ctx.scope.track(new THREE.BufferGeometry());
    const motePos = new Float32Array(moteCount * 3);
    let seed = 42191;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (rand() - 0.5) * 18;
      motePos[i * 3 + 1] = (rand() - 0.5) * 10;
      motePos[i * 3 + 2] = -2.2 - rand() * 8.0;
    }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = ctx.scope.track(
      new THREE.PointsMaterial({
        color: '#6bb8ff',
        size: 0.055,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const motes = new THREE.Points(moteGeo, moteMat);
    ctx.root.add(motes);

    const takeover = createCorporateTakeover(ctx, {
      accentColor: '#3b9eff',
      boringTitle: { zh: '人工智能的未来', en: 'The Future of AI' },
      takeoverTitle: { zh: '这页太无聊了。我来重写。', en: 'This slide is boring. I will rewrite it.' },
    });

    const eyebrow = ctx.text('eyebrow');
    const caption = ctx.text('caption');
    const sub = ctx.text('sub');

    return {
      sample(frame) {
        const raw =
          frame.beatIndex === 0
            ? frame.beatProgress * 0.14
            : 0.14 + frame.beatProgress * 0.86;
        takeover.update(frame, raw);

        motes.rotation.y = frame.sceneTimeSec * 0.02;
        moteMat.opacity = frame.beatIndex === 0 ? 0.18 : 0.25 + frame.beatProgress * 0.45;

        eyebrow.show({ x: 960, y: 64, opacity: 0.92 });
        if (frame.beatIndex === 0) {
          caption.variant('template', { x: 960, y: 942, opacity: 0.9 });
          sub.show({ x: 960, y: 990, opacity: 0.62 });
        } else {
          caption.variant('rewrite', { x: 960, y: 942, opacity: 0.98, glow: 0.22 });
          sub.show({ x: 960, y: 990, opacity: 0.88 });
        }
      },
    };
  },
);
