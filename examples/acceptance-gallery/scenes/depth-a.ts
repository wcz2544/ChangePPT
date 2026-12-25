import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

export default defineScene(
  {
    id: 'depth-a',
    title: { zh: '景深交叠 · 前景柱列', en: 'Depth Field · Pillars' },
    exit: { transition: 'depth-dissolve', durationTicks: secToTicks(1.2) },
    hud: { theme: 'dark', font: 'mono' },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '11 · DEPTH-DISSOLVE 深度感知转场 (A)', en: '11 · DEPTH-AWARE DISSOLVE (SCENE A)' },
        style: { voice: 'mono', size: 20, color: '#8ac2ff', align: 'left', maxWidth: 920 },
      },
      title: {
        kind: 'copy',
        value: { zh: '真实深度缓冲驱动体积溶解', en: 'Real Depth-Buffer Volumetric Dissolve' },
        style: { voice: 'display', size: 60, color: '#ffffff', align: 'left', maxWidth: 1120 },
      },
    },
    beats: [
      {
        id: 'pillars',
        enterTicks: secToTicks(0.6),
        holdTicks: secToTicks(2.2),
        page: '11',
        notes: {
          zh: '前中远三层真实 3D 建筑柱列，用于向 depth-dissolve 转场提供鲜明的 DepthA 深度缓冲纹理。',
          en: 'Three layered 3D architectural pillar planes providing strong DepthA hardware depth contrast for depth-dissolve.',
        },
      },
    ],
    audio: [
      { id: 'deptha-bed', kind: 'bed', instrument: 'strings', gain: 0.15, durationSec: 1.0 },
      { id: 'deptha-pad', kind: 'synth', instrument: 'pad', beatId: 'pillars', notes: [48, 55, 62], gain: 0.30, durationSec: 2.4 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#091326');
    ctx.root.fog = new THREE.FogExp2('#0c1a36', 0.032);
    ctx.camera.near = 0.1;
    ctx.camera.far = 120;
    ctx.camera.position.set(0, 2.8, 12.5);
    ctx.camera.lookAt(0, 1.4, -8);

    const hemi = new THREE.HemisphereLight('#8cc0ff', '#10182b', 1.1);
    const key = new THREE.DirectionalLight('#b5dcff', 2.6);
    key.position.set(-8, 12, 10);
    const rim = new THREE.DirectionalLight('#4788ff', 2.2);
    rim.position.set(10, 4, -10);
    ctx.root.add(hemi, key, rim);

    const floorGeo = ctx.scope.track(new THREE.PlaneGeometry(70, 70));
    const floorMat = ctx.scope.track(new THREE.MeshStandardMaterial({ color: '#0d1b36', roughness: 0.4, metalness: 0.55 }));
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI * 0.5;
    ctx.root.add(floor);

    // Distinct foreground / midground / far pillars to stress real hardware DepthA
    const pGeo = ctx.scope.track(new THREE.BoxGeometry(1.1, 1.0, 1.1));
    const pMat = ctx.scope.track(
      new THREE.MeshStandardMaterial({
        color: '#2b4f82',
        emissive: '#0e254c',
        emissiveIntensity: 0.65,
        metalness: 0.55,
        roughness: 0.25,
      }),
    );
    const total = 24;
    const pillars = ctx.scope.track(new THREE.InstancedMesh(pGeo, pMat, total));
    const dummy = new THREE.Object3D();
    for (let i = 0; i < total; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2);
      const z = 7.5 - row * 2.8;
      const x = side * (2.6 + (row % 3) * 1.9);
      const h = 4.2 + (row % 4) * 2.2;
      dummy.position.set(x, h * 0.5, z);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      pillars.setMatrixAt(i, dummy.matrix);
    }
    pillars.instanceMatrix.needsUpdate = true;
    ctx.root.add(pillars);

    // Foreground glowing cyan portal frame
    const fGeo = ctx.scope.track(new THREE.TorusGeometry(3.4, 0.14, 16, 64));
    const fMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#66b5ff').multiplyScalar(1.6) }),
    );
    const frameRing = new THREE.Mesh(fGeo, fMat);
    frameRing.position.set(0, 2.2, 2.5);
    ctx.root.add(frameRing);

    const eyebrow = ctx.text('eyebrow');
    const title = ctx.text('title');

    return {
      sample(frame) {
        const t = frame.sceneTimeSec;
        ctx.camera.position.set(Math.sin(t * 0.25) * 0.45, 2.8, 12.5);
        ctx.camera.lookAt(0, 1.8, -6);
        frameRing.rotation.z = t * 0.22;

        eyebrow.show({ x: 96, y: 88, opacity: 0.92 });
        title.show({ x: 96, y: 128, opacity: 1.0, glow: 0.18 });
      },
    };
  },
);
