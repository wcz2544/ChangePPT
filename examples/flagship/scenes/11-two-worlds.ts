import * as THREE from 'three';
import {
  createAtmosphericSky,
  createCinemaMaterial,
  createPhysicalGround,
  createRoundedBoxGeometry,
  defineScene,
  secToTicks,
} from '@changeppt/core';
import type { SceneScopeHandle } from '@changeppt/core';
import { createSplitComparator } from '@changeppt/core/primitives/split-comparator';

function buildIndustrialCrimsonWorld(scope: SceneScopeHandle): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(t: number): void;
} {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#12060a');
  scene.fog = new THREE.FogExp2('#1c090e', 0.032);

  const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 100);
  camera.position.set(0, 4.9, 13.8);
  camera.lookAt(0, 2.35, -3.6);

  // Obsidian-crimson atmospheric dome
  const skyGeo = scope.track(new THREE.SphereGeometry(56, 24, 16));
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
          vec3 low = vec3(0.36, 0.06, 0.08);
          vec3 mid = vec3(0.11, 0.03, 0.048);
          vec3 top = vec3(0.025, 0.014, 0.028);
          vec3 col = mix(low, mid, smoothstep(0.36, 0.62, h));
          col = mix(col, top, smoothstep(0.62, 0.92, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const hemi = new THREE.HemisphereLight('#e8949c', '#1a090e', 0.95);
  const key = new THREE.DirectionalLight('#ff8f92', 2.8);
  key.position.set(-8, 12, 10);
  const rim = new THREE.DirectionalLight('#f2b688', 2.0);
  rim.position.set(10, 5, -6);
  const fill = new THREE.PointLight('#d95262', 12, 36, 1.4);
  fill.position.set(-3, 5.5, 9);
  scene.add(hemi, key, rim, fill);

  // Dark satin obsidian deck with subtle architectural fwidth hairlines (zero GridHelper!)
  const ground = createPhysicalGround(scope, {
    size: 72,
    y: 0,
    preset: 'obsidian',
    color: '#170d11',
    roughness: 0.42,
    metalness: 0.36,
    receiveShadow: false,
    hairlines: true,
    hairlineSpacing: 2.25,
    hairlineColor: '#9c3644',
    hairlineOpacity: 0.11,
    fadeRadius: 26,
  });
  scene.add(ground.group);

  // Beveled brutalist obsidian monoliths with procedural micro-surface relief + warm ember crown bevels
  const cols = 7;
  const rows = 7;
  const total = cols * rows;
  const boxGeo = scope.track(createRoundedBoxGeometry(1.18, 1.0, 1.18, 0.06, 2));
  const boxMat = createCinemaMaterial(scope, 'obsidian', {
    color: '#2e242b',
    emissive: '#280a10',
    emissiveIntensity: 0.35,
    metalness: 0.62,
    roughness: 0.34,
    envMapIntensity: 1.35,
  });
  const towers = scope.track(new THREE.InstancedMesh(boxGeo, boxMat, total));

  const capGeo = scope.track(createRoundedBoxGeometry(1.22, 0.08, 1.22, 0.025, 1));
  const capMat = createCinemaMaterial(scope, 'brushed-metal', {
    color: '#d95866',
    emissive: '#c83444',
    emissiveIntensity: 0.95,
    roughness: 0.28,
    metalness: 0.8,
  });
  const caps = scope.track(new THREE.InstancedMesh(capGeo, capMat, total));

  const dummy = new THREE.Object3D();
  const baseH: number[] = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const d = Math.hypot(c - 3, r - 3);
      const h = 2.0 + Math.max(0, 4.4 - d * 0.72) * 1.55 + ((c * 5 + r * 7) % 4) * 0.45;
      baseH.push(h);
      dummy.position.set((c - 3) * 2.25, h * 0.5, (r - 3) * 2.25 - 3.6);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      towers.setMatrixAt(idx, dummy.matrix);
      dummy.position.set((c - 3) * 2.25, h + 0.045, (r - 3) * 2.25 - 3.6);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      caps.setMatrixAt(idx, dummy.matrix);
      idx += 1;
    }
  }
  towers.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  scene.add(towers, caps);

  return {
    scene,
    camera,
    update(t: number) {
      camera.position.set(Math.sin(t * 0.2) * 0.75, 4.9 + Math.cos(t * 0.18) * 0.14, 13.8);
      camera.lookAt(0, 2.35, -3.6);
      let k = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const h = baseH[k]! + Math.sin(t * 1.4 + c * 0.6 + r * 0.4) * 0.15;
          dummy.position.set((c - 3) * 2.25, h * 0.5, (r - 3) * 2.25 - 3.6);
          dummy.scale.set(1, h, 1);
          dummy.updateMatrix();
          towers.setMatrixAt(k, dummy.matrix);
          dummy.position.set((c - 3) * 2.25, h + 0.045, (r - 3) * 2.25 - 3.6);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          caps.setMatrixAt(k, dummy.matrix);
          k += 1;
        }
      }
      towers.instanceMatrix.needsUpdate = true;
      caps.instanceMatrix.needsUpdate = true;
    },
  };
}

function buildCoastalSanctuaryWorld(scope: SceneScopeHandle): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(t: number): void;
} {
  const scene = new THREE.Scene();
  const sky = createAtmosphericSky(scope, {
    preset: 'daylight',
    radius: 62,
    sunDirection: [0.35, 0.22, -0.91],
    cloudStrength: 0.38,
  });
  scene.add(sky.mesh);
  scene.fog = new THREE.FogExp2('#9eb2c4', 0.022);

  const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 120);
  camera.position.set(0, 4.9, 13.8);
  camera.lookAt(0, 2.35, -3.6);

  const hemi = new THREE.HemisphereLight('#dceaff', '#485d56', 0.95);
  const sun = new THREE.DirectionalLight('#fff0d2', 3.0);
  sun.position.set(8, 10, -12);
  const fill = new THREE.DirectionalLight('#8bb8d8', 0.9);
  fill.position.set(-8, 6, 8);
  scene.add(hemi, sun, fill);

  // Calm reflective coastal bay with realistic Fresnel sky reflection & shoreline foam
  const waterGeo = scope.track(new THREE.PlaneGeometry(72, 72, 32, 32));
  waterGeo.rotateX(-Math.PI * 0.5);
  const waterMat = scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWp;
        void main() {
          vec3 p = position;
          p.y += sin(p.x * 0.45 + uTime * 1.1) * 0.04 + cos(p.z * 0.52 - uTime * 0.9) * 0.035;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWp;
        void main() {
          vec2 uv = vWp.xz * 0.55;
          float r1 = sin(uv.x * 2.4 + uTime * 1.1) * cos(uv.y * 2.8 - uTime * 0.85);
          float r2 = sin((uv.x - uv.y) * 5.2 - uTime * 1.4) * 0.5;
          vec3 N = normalize(vec3((r1 + r2) * 0.08, 1.0, (r1 - r2) * 0.08));
          vec3 V = normalize(cameraPosition - vWp);
          vec3 L = normalize(vec3(0.35, 0.28, -0.9));
          vec3 H = normalize(L + V);
          float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
          float spec = pow(max(dot(N, H), 0.0), 96.0);

          vec3 deepTeal = vec3(0.055, 0.19, 0.24);
          vec3 skyRefl = vec3(0.46, 0.62, 0.74);
          vec3 col = mix(deepTeal, skyRefl, 0.16 + fres * 0.62);
          col += vec3(1.15, 0.92, 0.64) * spec * 0.85;

          // Subtle coastline foam ring around headland base
          float headlandDist = length(vec2((vWp.x - 2.6) * 0.68, vWp.z + 5.6));
          float foam = smoothstep(5.9, 5.1, headlandDist) * smoothstep(3.8, 5.1, headlandDist);
          col = mix(col, vec3(0.86, 0.91, 0.93), foam * 0.42);

          // Aerial mist fade & subtle bottom calm for pill contrast
          float fog = smoothstep(14.0, 44.0, length(vWp.xz));
          col = mix(col, vec3(0.62, 0.7, 0.77), fog * 0.82);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      uniforms: { uTime: { value: 0 } },
    }),
  );
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = 0.05;
  scene.add(water);

  // Continuous sculpted coastal headland terrain with twin asymmetric ridges + seated terraced pavilions
  const evalHeadlandHeight = (lx: number, lz: number): number => {
    const r1 = Math.hypot((lx - 0.6) * 0.17, (lz + 0.2) * 0.19);
    const r2 = Math.hypot((lx - 4.6) * 0.15, (lz + 2.8) * 0.16);
    const peak1 = Math.max(0, 1.05 - r1 * 0.92) * 3.1;
    const peak2 = Math.max(0, 1.15 - r2 * 0.85) * 4.5;
    const ridgeNoise =
      Math.sin(lx * 0.48 + lz * 0.32) * 0.28 +
      Math.cos(lx * 0.95 - lz * 0.72) * 0.14 +
      Math.sin(lx * 1.85 + lz * 1.55) * 0.045;
    const base = Math.max(peak1, peak2);
    const rawH = base + ridgeNoise * Math.min(1, base * 0.45);
    const stepSize = 0.56;
    const stepped =
      Math.floor(rawH / stepSize) * stepSize +
      smoothstepTerrace((rawH % stepSize) / stepSize) * stepSize;
    return rawH > 0.14 ? rawH * 0.42 + stepped * 0.58 - 0.28 : -0.65;
  };

  const terrGeo = scope.track(new THREE.PlaneGeometry(28, 22, 84, 68));
  terrGeo.rotateX(-Math.PI * 0.5);
  const pos = terrGeo.getAttribute('position') as THREE.BufferAttribute;
  const colArr = new Float32Array(pos.count * 3);
  const cSand = new THREE.Color('#c8b28e');
  const cStone = new THREE.Color('#b69772');
  const cSage = new THREE.Color('#476e4f');
  const cPine = new THREE.Color('#2f4d3d');
  const cRidge = new THREE.Color('#cfc0a8');
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const h = evalHeadlandHeight(lx, lz);
    pos.setY(i, h);

    if (h < 0.2) {
      cTmp.copy(cSand);
    } else if (h < 1.25) {
      cTmp.copy(cStone).lerp(cSage, Math.max(0, Math.min(1, (h - 0.2) / 1.05)));
    } else if (h < 2.8) {
      cTmp.copy(cSage).lerp(cPine, Math.max(0, Math.min(1, (h - 1.25) / 1.55)));
    } else {
      cTmp.copy(cPine).lerp(cRidge, Math.max(0, Math.min(1, (h - 2.8) / 1.5)));
    }
    colArr[i * 3] = cTmp.r;
    colArr[i * 3 + 1] = cTmp.g;
    colArr[i * 3 + 2] = cTmp.b;
  }
  terrGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  terrGeo.computeVertexNormals();

  const terrMat = createCinemaMaterial(scope, 'concrete', {
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.85,
    normalScale: 0.22,
    repeat: [9, 9],
  });
  const headland = new THREE.Mesh(terrGeo, terrMat);
  headland.position.set(2.4, 0, -5.6);
  scene.add(headland);

  // Crisp sunlit limestone sanctuary pavilions accurately seated atop coastal terrace elevations
  const pavGeo = scope.track(createRoundedBoxGeometry(1.15, 0.42, 0.78, 0.035, 1));
  const pavMat = createCinemaMaterial(scope, 'ceramic', {
    color: '#f2eadc',
    roughness: 0.44,
    metalness: 0.04,
    envMapIntensity: 1.05,
  });
  const winGeo = scope.track(new THREE.BoxGeometry(0.86, 0.14, 0.8));
  const winMat = createCinemaMaterial(scope, 'obsidian', {
    color: '#1e2c3a',
    emissive: '#ffcf86',
    emissiveIntensity: 0.35,
    roughness: 0.18,
    metalness: 0.5,
  });
  const pavCoords: Array<[number, number, number]> = [
    [0.1, 1.4, 0.28],
    [1.6, 0.6, -0.18],
    [3.2, -0.6, 0.14],
    [4.4, -2.0, -0.25],
    [2.2, -2.2, 0.32],
    [0.6, -0.8, -0.1],
  ];
  for (const [lx, lz, ry] of pavCoords) {
    const h = evalHeadlandHeight(lx, lz);
    const pav = new THREE.Group();
    pav.add(new THREE.Mesh(pavGeo, pavMat));
    const win = new THREE.Mesh(winGeo, winMat);
    win.position.y = 0.02;
    pav.add(win);
    pav.position.set(2.4 + lx, h + 0.18, -5.6 + lz);
    pav.rotation.y = ry;
    scene.add(pav);
  }

  return {
    scene,
    camera,
    update(t: number) {
      sky.update(t);
      waterMat.uniforms['uTime']!.value = t;
      camera.position.set(Math.sin(t * 0.2) * 0.75, 4.9 + Math.cos(t * 0.18) * 0.14, 13.8);
      camera.lookAt(0, 2.35, -3.6);
    },
  };
}

function smoothstepTerrace(x: number): number {
  const t = Math.max(0, Math.min(1, (x - 0.18) / 0.64));
  return t * t * (3 - 2 * t);
}

export default defineScene(
  {
    id: 'two-worlds',
    title: { zh: '两种未来', en: 'Two Futures' },
    exit: { transition: 'tear', durationTicks: secToTicks(1.25) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.0,
      contrast: 1.03,
      bloomStrength: 0.26,
      bloomThreshold: 0.92,
      halation: 0.14,
      chromaticAberration: 0.001,
      vignette: 0.34,
      grain: 0.02,
    },
    text: {
      leftTitle: {
        kind: 'copy',
        value: { zh: '偏离一度', en: 'ONE DEGREE OFF' },
        style: { voice: 'display', size: 46, color: '#ffd1d6', align: 'left', maxWidth: 680 },
      },
      leftSub: {
        kind: 'copy',
        value: { zh: '冰冷的极致效率 · 黑曜与赤红巨塔', en: 'Cold hyper-optimization · Obsidian-crimson bay' },
        style: { voice: 'body', size: 22, color: '#ff9ea8', align: 'left', maxWidth: 680 },
      },
      rightTitle: {
        kind: 'copy',
        value: { zh: '校准之后', en: 'TRUE AIM' },
        style: { voice: 'display', size: 46, color: '#102438', align: 'right', maxWidth: 680 },
      },
      rightSub: {
        kind: 'copy',
        value: { zh: '温暖阳光海岸 · 平静水域与有机梯田', en: 'Sunlit coastal sanctuary · Calm water & terraces' },
        style: { voice: 'body', size: 22, color: '#1f3e59', align: 'right', maxWidth: 680 },
      },
      hint: {
        kind: 'copy',
        value: {
          zh: '现场拖动分割线，在两种未来之间往返',
          en: 'Drag the live divider to compare both futures',
        },
        style: { voice: 'body', size: 22, color: '#f4f7ff', align: 'center', maxWidth: 1020 },
      },
    },
    beats: [
      {
        id: 'compare',
        enterTicks: secToTicks(0.6),
        holdTicks: secToTicks(5.2),
        page: '1.3×10¹⁵',
        notes: {
          zh: '【现场互动提示】停顿并亲手左右拖动中央分割线！左边是偏离一度后过度优化的黑曜石工业巨塔湾，右边是对准人类价值的暖阳海岸栖居地。下一拍撕裂纸面转场进入退回现实。',
          en: '[LIVE SPEAKER CUE] Pause and drag the center divider live! Left: obsidian-crimson hyper-optimized monolith bay (1° off). Right: warm sunlit coastal sanctuary with calm water and organic terraces (true aim). Next triggers tear transition.',
        },
      },
    ],
    audio: [
      { id: 'tw-bed', kind: 'bed', instrument: 'air', gain: 0.14, durationSec: 1.0 },
      { id: 'tw-pad', kind: 'synth', instrument: 'pad', beatId: 'compare', notes: [50, 57, 62, 65], gain: 0.24, durationSec: 3.4 },
      { id: 'tw-tear', kind: 'foley', instrument: 'paper', trigger: 'transition', gain: 0.44 },
    ],
  },
  (ctx) => {
    const left = buildIndustrialCrimsonWorld(ctx.scope);
    const right = buildCoastalSanctuaryWorld(ctx.scope);

    const baseComp = createSplitComparator(ctx, {
      initialSplit: 0.5,
      dividerColor: '#ffd394',
      environmentLeft: 'crimson',
      environmentRight: 'daylight',
      worldLeft: left.scene,
      worldRight: right.scene,
      cameraLeft: left.camera,
      cameraRight: right.camera,
      onUpdateWorlds: (frame) => {
        left.update(frame.sceneTimeSec);
        right.update(frame.sceneTimeSec);
      },
    });

    // Sleek dark-glass bottom hint pill & subtle top scrim drawn over divider so
    // the golden seam never slices through "在两" and crimson title clears tower caps!
    const pillScene = new THREE.Scene();
    const pillCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const pillGeo = ctx.scope.track(new THREE.PlaneGeometry(2, 2));
    const pillMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            // Rounded dark-glass backing pill centered behind bottom hint (design y = 966 -> vUv.y ~ 0.095)
            vec2 p = vec2((vUv.x - 0.5) * 1920.0, (vUv.y - 0.093) * 1080.0);
            vec2 halfSize = vec2(275.0, 27.0);
            vec2 q = abs(p) - (halfSize - vec2(18.0));
            float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 18.0;
            float pill = 1.0 - smoothstep(-1.0, 1.5, sdf);
            float border = (1.0 - smoothstep(0.0, 1.8, abs(sdf))) * 0.48;
            // Subtle top edge gradient for crimson/coastal title legibility
            float topScrim = smoothstep(0.76, 0.98, vUv.y) * 0.50;
            vec3 pillCol = mix(vec3(0.024, 0.032, 0.06), vec3(0.92, 0.76, 0.48), border);
            float a = max(pill * 0.88, topScrim);
            vec3 col = mix(vec3(0.02, 0.025, 0.045), pillCol, step(0.01, pill));
            gl_FragColor = vec4(col, a);
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    const pillMesh = new THREE.Mesh(pillGeo, pillMat);
    pillMesh.frustumCulled = false;
    pillScene.add(pillMesh);

    ctx.gfx.setCustomStageRenderer({
      renderStage(renderer, target, frame) {
        baseComp.renderStage(renderer, target, frame);
        const prevAuto = renderer.autoClear;
        renderer.autoClear = false;
        renderer.setRenderTarget(target);
        renderer.render(pillScene, pillCam);
        renderer.autoClear = prevAuto;
      },
    });

    const leftTitle = ctx.text('leftTitle');
    const leftSub = ctx.text('leftSub');
    const rightTitle = ctx.text('rightTitle');
    const rightSub = ctx.text('rightSub');
    const hint = ctx.text('hint');

    return {
      sample() {
        leftTitle.show({ x: 96, y: 74, opacity: 1.0, glow: 0.16 });
        leftSub.show({ x: 96, y: 136, opacity: 0.94 });
        rightTitle.show({ x: 1920 - 96, y: 74, opacity: 1.0 });
        rightSub.show({ x: 1920 - 96, y: 136, opacity: 0.96 });
        hint.show({ x: 960, y: 966, opacity: 0.96 });
      },
    };
  },
);
