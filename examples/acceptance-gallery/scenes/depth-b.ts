import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

export default defineScene(
  {
    id: 'depth-b',
    title: { zh: '景深终章 · 金色圣殿', en: 'Depth Finale · Golden Sanctuary' },
    hud: { theme: 'dark', font: 'mono' },
    postfx: { exposure: 1.06, bloomStrength: 0.36, halation: 0.18 },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '12 · M2 全管线验收完成', en: '12 · M2 FULL PIPELINE GALLERY' },
        style: { voice: 'mono', size: 22, color: '#ffd996', align: 'center', maxWidth: 960 },
      },
      title: {
        kind: 'copy',
        value: { zh: '11 种转场 · 8 大原语 · 全链路离线', en: '11 Transitions · 8 Primitives · 100% Offline' },
        style: { voice: 'display', size: 60, color: '#fff8ee', align: 'center', maxWidth: 1420 },
      },
      subtitle: {
        kind: 'copy',
        value: {
          zh: '按 O 打开缩略图总览 · 按 P 打开双屏备注窗 · 按 L 切换中英文。',
          en: 'Press O for live thumbnails · P for presenter window · L for ZH/EN.',
        },
        style: { voice: 'body', size: 26, color: '#f2dec2', align: 'center', maxWidth: 1120 },
      },
    },
    beats: [
      {
        id: 'finale',
        enterTicks: secToTicks(0.6),
        holdTicks: secToTicks(3.0),
        page: '12',
        notes: {
          zh: '验收画廊终章：金色立体同心圆环与地平线雕塑，展示 depth-dissolve 的 DepthB 层次感。',
          en: 'Acceptance gallery finale: golden concentric sanctuary rings providing rich DepthB geometry for depth-dissolve.',
        },
      },
    ],
    audio: [
      { id: 'depthb-bed', kind: 'bed', instrument: 'choir', gain: 0.15, durationSec: 1.2 },
      { id: 'depthb-swell', kind: 'synth', instrument: 'pad', beatId: 'finale', notes: [52, 59, 64, 68], gain: 0.34, durationSec: 2.8, reverse: true },
      { id: 'depthb-shimmer', kind: 'foley', instrument: 'shimmer', beatId: 'finale', offsetSec: 0.3, gain: 0.28 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#24120b');
    ctx.root.fog = new THREE.FogExp2('#30160c', 0.025);
    ctx.camera.near = 0.1;
    ctx.camera.far = 120;
    ctx.camera.position.set(0, 2.2, 13.5);
    ctx.camera.lookAt(0, 1.8, -4);

    const hemi = new THREE.HemisphereLight('#ffd299', '#2b120b', 1.15);
    const key = new THREE.DirectionalLight('#ffb86b', 3.0);
    key.position.set(0, 10, -10);
    const fill = new THREE.PointLight('#ff8f3f', 16, 40, 1.5);
    fill.position.set(0, 2.5, 4);
    ctx.root.add(hemi, key, fill);

    const floorGeo = ctx.scope.track(new THREE.PlaneGeometry(80, 80));
    const floorMat = ctx.scope.track(new THREE.MeshStandardMaterial({ color: '#2b150d', roughness: 0.48, metalness: 0.4 }));
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI * 0.5;
    ctx.root.add(floor);

    // Nested golden cathedral rings spanning near-to-far depth planes
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 7; i++) {
      const rGeo = ctx.scope.track(new THREE.TorusGeometry(2.2 + i * 0.95, 0.095, 16, 96));
      const rMat = ctx.scope.track(
        new THREE.MeshStandardMaterial({
          color: '#ffd28a',
          emissive: '#ff8a36',
          emissiveIntensity: 0.72 + (6 - i) * 0.08,
          metalness: 0.85,
          roughness: 0.2,
        }),
      );
      const r = new THREE.Mesh(rGeo, rMat);
      r.position.set(0, 2.2, 5.5 - i * 3.1);
      ctx.root.add(r);
      rings.push(r);
    }

    // Center levitating radiant sphere
    const orbGeo = ctx.scope.track(new THREE.SphereGeometry(1.15, 32, 32));
    const orbMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe0a8').multiplyScalar(1.85) }),
    );
    const orb = new THREE.Mesh(orbGeo, orbMat);
    orb.position.set(0, 2.2, -3.0);
    ctx.root.add(orb);

    const eyebrow = ctx.text('eyebrow');
    const title = ctx.text('title');
    const subtitle = ctx.text('subtitle');

    return {
      sample(frame) {
        const t = frame.sceneTimeSec;
        rings.forEach((r, i) => {
          r.rotation.z = t * (0.14 + i * 0.03) * (i % 2 === 0 ? 1 : -1);
          r.rotation.x = Math.sin(t * 0.35 + i * 0.7) * 0.14;
        });
        orb.scale.setScalar(1 + Math.sin(t * 1.4) * 0.04);

        eyebrow.show({ x: 960, y: 120, opacity: 0.95 });
        title.show({ x: 960, y: 168, opacity: 1.0, glow: 0.22 });
        subtitle.show({ x: 960, y: 942, opacity: 0.9 });
      },
    };
  },
);
