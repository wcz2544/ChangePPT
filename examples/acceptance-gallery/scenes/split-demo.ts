import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createSplitComparator } from '@changeppt/core/primitives/split-comparator';

function buildColdWorld(scope: { track<T extends { dispose: () => void }>(r: T): T }): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(t: number): void;
} {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#091529');
  scene.fog = new THREE.FogExp2('#0c1b36', 0.038);

  const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 100);
  camera.position.set(0, 4.4, 12.2);
  camera.lookAt(0, 1.8, -4);

  // Cool architectural horizon gradient dome
  const skyGeo = scope.track(new THREE.SphereGeometry(55, 24, 16));
  const skyMat = scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 low = vec3(0.08, 0.22, 0.48);
          vec3 mid = vec3(0.035, 0.085, 0.20);
          vec3 top = vec3(0.012, 0.025, 0.065);
          vec3 col = mix(low, mid, smoothstep(0.35, 0.62, h));
          col = mix(col, top, smoothstep(0.62, 0.92, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const hemi = new THREE.HemisphereLight('#a8d0ff', '#162c4e', 1.25);
  const key = new THREE.DirectionalLight('#9ed0ff', 3.4);
  key.position.set(-10, 12, 10);
  const rim = new THREE.DirectionalLight('#55a4ff', 2.8);
  rim.position.set(10, 6, -6);
  const fill = new THREE.PointLight('#6eb8ff', 10, 38, 1.5);
  fill.position.set(-6, 9, 9);
  scene.add(hemi, key, rim, fill);

  // Reflective precision grid floor
  const floorGeo = scope.track(new THREE.PlaneGeometry(60, 60));
  const floorMat = scope.track(
    new THREE.MeshStandardMaterial({
      color: '#112544',
      metalness: 0.72,
      roughness: 0.24,
    }),
  );
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI * 0.5;
  scene.add(floor);

  const grid = new THREE.GridHelper(52, 26, '#4c94ef', '#1f4170');
  grid.position.y = 0.02;
  scope.track(grid.geometry);
  if (Array.isArray(grid.material)) {
    for (const m of grid.material) scope.track(m);
  } else {
    scope.track(grid.material);
  }
  scene.add(grid);

  // Instanced towering cold geometric monoliths
  const cols = 7;
  const rows = 7;
  const total = cols * rows;
  const boxGeo = scope.track(new THREE.BoxGeometry(1.15, 1.0, 1.15));
  const boxMat = scope.track(
    new THREE.MeshStandardMaterial({
      color: '#2e4e7e',
      emissive: '#10284c',
      emissiveIntensity: 0.65,
      metalness: 0.52,
      roughness: 0.28,
    }),
  );
  const monoliths = scope.track(new THREE.InstancedMesh(boxGeo, boxMat, total));
  const capGeo = scope.track(new THREE.BoxGeometry(1.18, 0.08, 1.18));
  const capMat = scope.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#6db8ff').multiplyScalar(1.55),
    }),
  );
  const caps = scope.track(new THREE.InstancedMesh(capGeo, capMat, total));

  const dummy = new THREE.Object3D();
  const heights: number[] = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const dist = Math.hypot(c - 3, r - 3);
      const h = 1.6 + Math.max(0, 4.2 - dist * 0.85) * 1.45 + ((c * 7 + r * 3) % 5) * 0.35;
      heights.push(h);
      dummy.position.set((c - 3) * 2.35, h * 0.5, (r - 3) * 2.35 - 3.5);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      monoliths.setMatrixAt(idx, dummy.matrix);

      dummy.position.set((c - 3) * 2.35, h + 0.04, (r - 3) * 2.35 - 3.5);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      caps.setMatrixAt(idx, dummy.matrix);
      idx += 1;
    }
  }
  monoliths.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  scene.add(monoliths, caps);

  return {
    scene,
    camera,
    update(t: number) {
      camera.position.set(Math.sin(t * 0.22) * 0.9, 4.4 + Math.cos(t * 0.2) * 0.18, 12.2);
      camera.lookAt(0, 2.2, -3.5);
      // Subtle geometric breathing pulse
      let k = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const h = heights[k]! + Math.sin(t * 1.2 + c * 0.5 + r * 0.4) * 0.18;
          dummy.position.set((c - 3) * 2.35, h * 0.5, (r - 3) * 2.35 - 3.5);
          dummy.scale.set(1, h, 1);
          dummy.updateMatrix();
          monoliths.setMatrixAt(k, dummy.matrix);

          dummy.position.set((c - 3) * 2.35, h + 0.04, (r - 3) * 2.35 - 3.5);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          caps.setMatrixAt(k, dummy.matrix);
          k += 1;
        }
      }
      monoliths.instanceMatrix.needsUpdate = true;
      caps.instanceMatrix.needsUpdate = true;
    },
  };
}

function buildWarmWorld(scope: { track<T extends { dispose: () => void }>(r: T): T }): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(t: number): void;
} {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#28110c');
  scene.fog = new THREE.FogExp2('#3b180e', 0.036);

  const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 120);
  camera.position.set(0, 4.4, 12.2);
  camera.lookAt(0, 1.8, -4);

  // Warm sunrise sky dome
  const skyGeo = scope.track(new THREE.SphereGeometry(55, 24, 16));
  const skyMat = scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 low = vec3(0.95, 0.42, 0.16);
          vec3 mid = vec3(0.45, 0.16, 0.12);
          vec3 top = vec3(0.11, 0.06, 0.14);
          vec3 col = mix(low, mid, smoothstep(0.35, 0.62, h));
          col = mix(col, top, smoothstep(0.62, 0.92, h));
          vec3 sunDir = normalize(vec3(0.0, 0.22, -1.0));
          float sun = pow(max(dot(normalize(vDir), sunDir), 0.0), 18.0);
          col += vec3(1.5, 0.95, 0.48) * sun * 0.85;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const hemi = new THREE.HemisphereLight('#ffb87a', '#3b150e', 0.95);
  const sun = new THREE.DirectionalLight('#ffbe73', 3.4);
  sun.position.set(2, 6, -10);
  const bounce = new THREE.PointLight('#ff7e38', 18, 28, 1.8);
  bounce.position.set(0, 3.2, 2);
  scene.add(hemi, sun, bounce);

  // Undulating organic golden-terracotta terrain
  const terrGeo = scope.track(new THREE.PlaneGeometry(46, 46, 56, 56));
  terrGeo.rotateX(-Math.PI * 0.5);
  const posAttr = terrGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y =
      Math.sin(x * 0.28) * Math.cos(z * 0.22) * 1.45 +
      Math.sin((x + z) * 0.16) * 0.95 +
      Math.exp(-((x * x + (z + 8) * (z + 8)) * 0.01)) * 2.1;
    posAttr.setY(i, y);
  }
  terrGeo.computeVertexNormals();

  const terrMat = scope.track(
    new THREE.MeshStandardMaterial({
      color: '#a84f2b',
      emissive: '#3c1409',
      emissiveIntensity: 0.4,
      metalness: 0.12,
      roughness: 0.72,
      flatShading: false,
    }),
  );
  const terrain = new THREE.Mesh(terrGeo, terrMat);
  terrain.position.set(0, -0.4, -5.0);
  scene.add(terrain);

  // Luminous rising lantern orbs over the warm ridge
  const lanternGeo = scope.track(new THREE.SphereGeometry(0.28, 16, 16));
  const lanternMat = scope.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffda91').multiplyScalar(1.95),
    }),
  );
  const lanterns: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  for (let i = 0; i < 18; i++) {
    const m = new THREE.Mesh(lanternGeo, lanternMat);
    const angle = (i / 18) * Math.PI * 2;
    const rad = 2.6 + (i % 4) * 1.9;
    const baseX = Math.cos(angle) * rad;
    const baseZ = Math.sin(angle) * rad * 0.8 - 4.0;
    const baseY = 2.1 + (i % 5) * 0.78;
    const scale = 0.55 + (i % 3) * 0.35;
    m.scale.setScalar(scale);
    m.position.set(baseX, baseY, baseZ);
    scene.add(m);
    lanterns.push({ mesh: m, baseX, baseY, baseZ, phase: i * 0.7 });
  }

  return {
    scene,
    camera,
    update(t: number) {
      camera.position.set(Math.sin(t * 0.22) * 0.9, 4.4 + Math.cos(t * 0.2) * 0.18, 12.2);
      camera.lookAt(0, 2.2, -3.5);
      for (const l of lanterns) {
        l.mesh.position.y = l.baseY + Math.sin(t * 0.95 + l.phase) * 0.38;
        l.mesh.position.x = l.baseX + Math.cos(t * 0.55 + l.phase) * 0.22;
      }
    },
  };
}

export default defineScene(
  {
    id: 'split-demo',
    title: { zh: '双世界实时对比', en: 'Live Split-World Comparator' },
    exit: { transition: 'wash', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    text: {
      badgeLeft: {
        kind: 'copy',
        value: { zh: '冷峻几何秩序', en: 'COLD ORDER' },
        style: { voice: 'display', size: 48, color: '#cfe4ff', align: 'left', weight: 700, maxWidth: 680 },
        animate: 'run',
      },
      subLeft: {
        kind: 'copy',
        value: { zh: '结构 · 精密 · 约束', en: 'Structure · Precision · Rigor' },
        style: { voice: 'body', size: 24, color: '#9ec5ff', align: 'left', weight: 400, maxWidth: 640 },
        animate: 'run',
      },
      badgeRight: {
        kind: 'copy',
        value: { zh: '温暖有机世界', en: 'WARM LIVING' },
        style: { voice: 'display', size: 48, color: '#ffecd1', align: 'right', weight: 700, maxWidth: 680 },
        animate: 'run',
      },
      subRight: {
        kind: 'copy',
        value: { zh: '光影 · 生命 · 共鸣', en: 'Light · Warmth · Resonance' },
        style: { voice: 'body', size: 24, color: '#ffca92', align: 'right', weight: 400, maxWidth: 640 },
        animate: 'run',
      },
      hint: {
        kind: 'copy',
        value: { zh: '左右拖动中线实时对比两个 3D 世界', en: 'Drag the center handle to compare both 3D worlds' },
        style: { voice: 'body', size: 22, color: '#eef3ff', align: 'center', weight: 500, maxWidth: 960 },
        animate: 'run',
      },
    },
    beats: [
      {
        id: 'compare',
        enterTicks: secToTicks(0.6),
        holdTicks: secToTicks(5.0),
        page: '2',
        notes: {
          zh: '双 FBO 实时对比器：左右分别为两个独立渲染的 3D 世界。支持鼠标拖拽分割线、触控手势以及 headless QA inputSnapshot.dividerX 精确控制。按 P 开启双屏备注窗，按 L 切换中英文。',
          en: 'Dual-FBO split comparator: two independently lit 3D worlds rendered side by side. Drag the center handle live with pointer capture, or control deterministically via QA inputSnapshot.dividerX. Press P for presenter notes, L to toggle ZH/EN.',
        },
      },
    ],
    audio: [
      { id: 'split-bed', kind: 'bed', instrument: 'air', gain: 0.14, durationSec: 0.9 },
      { id: 'split-keys', kind: 'synth', instrument: 'keys', beatId: 'compare', notes: [55, 62, 67], gain: 0.26, durationSec: 2.2 },
      { id: 'split-wash', kind: 'foley', instrument: 'water', trigger: 'transition', gain: 0.36 },
    ],
  },
  (ctx) => {
    const cold = buildColdWorld(ctx.scope);
    const warm = buildWarmWorld(ctx.scope);

    createSplitComparator(ctx, {
      initialSplit: 0.5,
      dividerColor: '#b7d4ff',
      worldLeft: cold.scene,
      worldRight: warm.scene,
      cameraLeft: cold.camera,
      cameraRight: warm.camera,
      onUpdateWorlds: (frame) => {
        cold.update(frame.sceneTimeSec);
        warm.update(frame.sceneTimeSec);
      },
    });

    const badgeLeft = ctx.text('badgeLeft');
    const subLeft = ctx.text('subLeft');
    const badgeRight = ctx.text('badgeRight');
    const subRight = ctx.text('subRight');
    const hint = ctx.text('hint');

    return {
      sample() {
        // Constant full opacity at tick 0 guarantees exact p=1 transition handoff continuity
        const op = 1.0;

        badgeLeft.show({
          x: 96,
          y: 112,
          opacity: op,
          glow: 0.14,
        });
        subLeft.show({
          x: 96,
          y: 178,
          opacity: op * 0.9,
        });

        badgeRight.show({
          x: 1920 - 96,
          y: 112,
          opacity: op,
          glow: 0.14,
        });
        subRight.show({
          x: 1920 - 96,
          y: 178,
          opacity: op * 0.9,
        });

        hint.show({
          x: 960,
          y: 966,
          opacity: op * 0.88,
        });
      },
    };
  },
);
