import * as THREE from 'three';
import {
  createAtmosphericSky,
  createCinemaMaterial,
  createPhysicalGround,
  createRoundedBoxGeometry,
  defineScene,
  secToTicks,
} from '@changeppt/core';

export default defineScene(
  {
    id: 'scene-id',
    title: { zh: '场景标题', en: 'Scene Title' },
    environment: 'studio',
    environmentIntensity: 1.15,
    exit: { transition: 'fold', durationSec: 1.1 },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      toneMap: 'agx',
      aoStrength: 0.36,
      exposure: 1.04,
      bloomStrength: 0.22,
      bloomThreshold: 0.96,
      vignette: 0.32,
      grain: 0.018,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '01 · 章节标签', en: '01 · CHAPTER LABEL' },
        style: { voice: 'mono', size: 20, color: '#a8c2e6', align: 'left', maxWidth: 800 },
      },
      headline: {
        kind: 'copy',
        value: { zh: '一句值得记住的话。', en: 'One sentence worth remembering.' },
        style: { voice: 'display', size: 72, color: '#f7f8fb', align: 'left', lineHeight: 1.18, maxWidth: 1120 },
      },
      subtitle: {
        kind: 'copy',
        value: {
          zh: '用克制的语言交代核心张力，把细节放进演讲者备注。',
          en: 'State the tension concisely; keep spoken detail inside presenter notes.',
        },
        style: { voice: 'body', size: 28, color: '#c4cfdf', align: 'left', lineHeight: 1.48, maxWidth: 880 },
      },
    },
    beats: [
      {
        id: 'enter',
        enterTicks: secToTicks(0.9),
        holdTicks: secToTicks(2.4),
        page: '1',
        notes: {
          zh: '这里写自然口语化的演讲提示，包含停顿与切页时机。',
          en: 'Write natural spoken delivery notes here, including pauses and cut cues.',
        },
      },
    ],
    audio: [
      { id: 'scene-bed', kind: 'bed', instrument: 'strings', gain: 0.14, durationSec: 1.0 },
      { id: 'scene-chime', kind: 'synth', instrument: 'pad', beatId: 'enter', notes: [50, 57, 62], gain: 0.28, durationSec: 2.4 },
      { id: 'scene-exit', kind: 'foley', instrument: 'paper', trigger: 'transition', gain: 0.42 },
    ],
  },
  (ctx) => {
    ctx.camera.position.set(0, 0.85, 8.2);
    ctx.camera.lookAt(1.0, 0.15, 0);

    // Physical atmospheric backdrop + concrete architectural floor (never bare GridHelper!)
    const sky = createAtmosphericSky(ctx.scope, { preset: 'studio-dark', cloudStrength: 0.16 });
    ctx.root.add(sky.mesh);
    ctx.root.fog = new THREE.FogExp2(sky.fogColor, 0.02);

    const ground = createPhysicalGround(ctx.scope, {
      y: -1.8,
      preset: 'concrete',
      color: '#171c26',
      hairlineOpacity: 0.08,
      receiveShadow: true,
    });
    ctx.root.add(ground.group);

    const hemi = new THREE.HemisphereLight('#b8cce8', '#141822', 0.75);
    const key = new THREE.DirectionalLight('#fff1dc', 2.4);
    key.position.set(-5, 7, 8);
    const rim = new THREE.DirectionalLight('#8eb8f0', 1.6);
    rim.position.set(7, 2.5, -4);
    ctx.root.add(hemi, key, rim);

    // Real beveled architectural monolith with procedural brushed-metal PBR micro-surface
    const monolithGeo = ctx.scope.track(createRoundedBoxGeometry(1.85, 2.8, 1.15, 0.09, 3));
    const monolithMat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
      color: '#a8b7c9',
      roughness: 0.34,
      metalness: 0.86,
      envMapIntensity: 1.35,
    });
    const hero = new THREE.Mesh(monolithGeo, monolithMat);
    hero.position.set(3.2, -0.35, 0);
    ctx.root.add(hero);

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const subtitle = ctx.text('subtitle');

    return {
      sample(frame) {
        const t = frame.sceneTimeSec;
        sky.update(t);
        hero.rotation.y = -0.32 + Math.sin(t * 0.35) * 0.22;

        // Hold steady full opacity on tick 0 / end for crisp transition handoffs
        eyebrow.show({ x: 112, y: 240, opacity: 0.92 });
        headline.show({ x: 112, y: 298, opacity: 1.0, glow: 0.08 });
        subtitle.show({ x: 112, y: 468, opacity: 0.9 });
      },
    };
  },
);
