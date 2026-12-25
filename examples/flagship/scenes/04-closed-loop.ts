import * as THREE from 'three';
import {
  createAtmosphericSky,
  createCinemaMaterial,
  createRoundedBoxGeometry,
  defineScene,
  secToTicks,
} from '@changeppt/core';
import { clamp01, easeInOutCubic, lerp } from '@changeppt/core/primitives/choreography';

function createGearGeometry(
  outerR: number,
  innerR: number,
  teeth: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  const toothR = outerR + (outerR - innerR) * 0.28;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.2;
    const a2 = a0 + step * 0.5;
    const a3 = a0 + step * 0.7;
    if (i === 0) shape.moveTo(Math.cos(a0) * outerR, Math.sin(a0) * outerR);
    else shape.lineTo(Math.cos(a0) * outerR, Math.sin(a0) * outerR);
    shape.lineTo(Math.cos(a1) * toothR, Math.sin(a1) * toothR);
    shape.lineTo(Math.cos(a2) * toothR, Math.sin(a2) * toothR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

const PLASMA_TORUS_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PLASMA_TORUS_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  varying vec2 vUv;
  varying vec3 vNormal;
  void main() {
    float flow1 = 0.5 + 0.5 * sin(vUv.x * 38.0 - uTime * (4.0 + uEnergy * 10.0));
    float flow2 = 0.5 + 0.5 * cos(vUv.x * 20.0 + vUv.y * 12.0 + uTime * 3.0);
    float ridge = pow(flow1 * flow2, 1.4);
    vec3 cool = vec3(0.22, 0.72, 1.55);
    vec3 warm = vec3(1.85, 0.92, 0.34);
    vec3 col = mix(cool, warm, clamp(uEnergy * 0.85 + ridge * 0.35, 0.0, 1.0));
    col *= (0.45 + ridge * 1.45) * (0.65 + uEnergy * 0.95);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export default defineScene(
  {
    id: 'closed-loop',
    title: { zh: '闭合的回环', en: 'The Closed Loop' },
    environment: 'studio',
    environmentIntensity: 1.3,
    exit: { transition: 'wash', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.04,
      contrast: 1.04,
      bloomStrength: 0.24,
      bloomThreshold: 0.96,
      halation: 0.11,
      chromaticAberration: 0.0008,
      vignette: 0.36,
      grain: 0.02,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '04 · 自我强化的反馈环', en: '04 · RECURSIVE SELF-IMPROVEMENT' },
        style: { voice: 'mono', size: 20, color: '#8ac8ff', align: 'left', maxWidth: 820 },
      },
      headline: {
        kind: 'variants',
        values: {
          mesh: { zh: '当工具开始造出下一个工具', en: 'When tools build the next tool' },
          ignite: { zh: '回环一旦闭合，速度自己加速', en: 'Once closed, speed feeds itself' },
        },
        style: { voice: 'display', size: 60, color: '#f8fbff', align: 'left', maxWidth: 1120 },
      },
      ratio: {
        kind: 'copy',
        value: { zh: '2 : 1  啮合加速比  ·  自持等离子回环', en: '2 : 1  GEAR RATIO  ·  SELF-SUSTAINING LOOP' },
        style: { voice: 'mono', size: 22, color: '#ffca78', align: 'center', maxWidth: 960 },
      },
    },
    beats: [
      {
        id: 'mesh',
        enterTicks: secToTicks(1.0),
        holdTicks: secToTicks(1.5),
        page: '21',
        notes: {
          zh: '大齿轮每转一圈，小齿轮转两圈。过去由人类在两个节点之间搬运经验。',
          en: 'For every turn of the primary ring, the secondary spins twice. Humans used to bridge the gap between generations.',
        },
      },
      {
        id: 'ignite',
        enterTicks: secToTicks(2.4),
        holdTicks: secToTicks(1.8),
        page: '21',
        notes: {
          zh: '当系统开始编写、测试并重写自身，代码光弧收紧成自持等离子回环——速度本身成了燃料。',
          en: 'When the system writes, tests, and rewrites itself, flowing arcs lock into a plasma torus — velocity becomes its own fuel.',
        },
      },
    ],
    audio: [
      { id: 'loop-bed', kind: 'bed', instrument: 'hum', gain: 0.14, durationSec: 1.0 },
      { id: 'loop-tick-1', kind: 'foley', instrument: 'tick', beatId: 'mesh', gain: 0.32 },
      { id: 'loop-tick-2', kind: 'foley', instrument: 'tick', beatId: 'ignite', offsetSec: 0.3, gain: 0.34 },
      { id: 'loop-shimmer', kind: 'foley', instrument: 'shimmer', beatId: 'ignite', gain: 0.38 },
      {
        id: 'loop-keys',
        kind: 'synth',
        instrument: 'keys',
        beatId: 'ignite',
        notes: [57, 64, 69, 76],
        arpeggioSec: 0.12,
        gain: 0.25,
        durationSec: 2.0,
      },
      { id: 'loop-exit', kind: 'foley', instrument: 'water', trigger: 'transition', gain: 0.36 },
    ],
  },
  (ctx) => {
    const sky = createAtmosphericSky(ctx.scope, { preset: 'studio-dark', cloudStrength: 0.12 });
    ctx.root.add(sky.mesh);

    const hemi = new THREE.HemisphereLight('#c4d8f2', '#141a28', 0.85);
    const key = new THREE.DirectionalLight('#fff2df', 2.8);
    key.position.set(-5, 8, 12);
    const rim = new THREE.DirectionalLight('#e8b272', 2.1);
    rim.position.set(9, -3, -4);
    const coreLight = new THREE.PointLight('#90bef0', 14, 24, 1.4);
    ctx.root.add(hemi, key, rim, coreLight);

    const rig = new THREE.Group();
    rig.position.set(0, -0.58, 0);
    rig.scale.setScalar(0.8);
    ctx.root.add(rig);

    // Primary 24-tooth gear (brushed titanium steel) & interlocking 12-tooth gear (burnished bronze)
    const g1Geo = ctx.scope.track(createGearGeometry(2.55, 1.55, 24, 0.36));
    const g1Mat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
      color: '#9db0c7',
      metalness: 0.9,
      roughness: 0.3,
      envMapIntensity: 1.45,
      repeat: [2, 2],
    });
    const gear1 = new THREE.Mesh(g1Geo, g1Mat);
    gear1.position.set(-1.55, 0.1, 0);
    // Machined inner axle hub + spokes for mechanical realism
    const hub1Geo = ctx.scope.track(new THREE.CylinderGeometry(0.42, 0.46, 0.44, 32));
    hub1Geo.rotateX(Math.PI * 0.5);
    const hub1Mat = createCinemaMaterial(ctx.scope, 'anodized', {
      color: '#465264',
      metalness: 0.84,
      roughness: 0.36,
    });
    gear1.add(new THREE.Mesh(hub1Geo, hub1Mat));
    const spokeGeo = ctx.scope.track(createRoundedBoxGeometry(3.25, 0.2, 0.22, 0.03, 1));
    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, hub1Mat);
      spoke.rotation.z = (s * Math.PI) / 3;
      gear1.add(spoke);
    }
    rig.add(gear1);

    const g2Geo = ctx.scope.track(createGearGeometry(1.32, 0.68, 12, 0.44));
    const g2Mat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
      color: '#c99762',
      metalness: 0.9,
      roughness: 0.28,
      envMapIntensity: 1.5,
      repeat: [2, 2],
    });
    const gear2 = new THREE.Mesh(g2Geo, g2Mat);
    gear2.position.set(2.48, 0.1, 0.08);
    const hub2Geo = ctx.scope.track(new THREE.CylinderGeometry(0.28, 0.3, 0.5, 24));
    hub2Geo.rotateX(Math.PI * 0.5);
    gear2.add(new THREE.Mesh(hub2Geo, hub1Mat));
    const spoke2Geo = ctx.scope.track(createRoundedBoxGeometry(1.48, 0.16, 0.24, 0.025, 1));
    for (let s = 0; s < 2; s++) {
      const sp = new THREE.Mesh(spoke2Geo, hub1Mat);
      sp.rotation.z = (s * Math.PI) / 2;
      gear2.add(sp);
    }
    rig.add(gear2);

    // Radiant plasma feedback torus wrapping the closed system
    const torusGeo = ctx.scope.track(new THREE.TorusGeometry(3.85, 0.085, 20, 128));
    const torusMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: PLASMA_TORUS_VERT,
        fragmentShader: PLASMA_TORUS_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0.2 },
        },
      }),
    );
    const torus = new THREE.Mesh(torusGeo, torusMat);
    torus.position.set(0.35, 0.1, -0.15);
    rig.add(torus);

    // Instanced metallic telemetry arcs orbiting cleanly around the torus
    const arcCount = 72;
    const arcGeo = ctx.scope.track(createRoundedBoxGeometry(0.4, 0.032, 0.04, 0.01, 1));
    const arcMat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
      color: '#b8d4f5',
      emissive: '#62a4e8',
      emissiveIntensity: 0.65,
      roughness: 0.24,
      metalness: 0.85,
    });
    const arcs = ctx.scope.track(new THREE.InstancedMesh(arcGeo, arcMat, arcCount));
    rig.add(arcs);
    const dummy = new THREE.Object3D();

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const ratio = ctx.text('ratio');

    return {
      sample(frame) {
        const p =
          frame.beatIndex === 0
            ? frame.beatProgress * 0.35
            : 0.35 + frame.beatProgress * 0.65;
        const energy = easeInOutCubic(clamp01(p));
        const t = frame.sceneTimeSec;
        sky.update(t);

        // Deterministic integral of accelerating phase
        const spin = t * 0.65 + p * p * 5.2;
        gear1.rotation.z = spin;
        gear2.rotation.z = -spin * 2.0 + Math.PI / 12;

        torusMat.uniforms['uTime']!.value = t;
        torusMat.uniforms['uEnergy']!.value = energy;
        torus.scale.setScalar(lerp(1.18, 0.96, energy));
        torus.rotation.x = Math.sin(t * 0.45) * 0.18;
        torus.rotation.y = Math.cos(t * 0.35) * 0.16;

        coreLight.color.set('#55b2ff').lerp(new THREE.Color('#ffaa48'), energy * 0.72);
        coreLight.intensity = 10 + energy * 18;

        for (let i = 0; i < arcCount; i++) {
          const lane = i % 3;
          const a = (i / arcCount) * Math.PI * 2 + spin * (1.1 + lane * 0.35);
          const rad = lerp(4.6, 3.35, energy) + (lane - 1) * 0.34;
          const z = Math.sin(a * 3.0 + t * 1.6) * (0.45 - energy * 0.18);
          dummy.position.set(0.35 + Math.cos(a) * rad, 0.1 + Math.sin(a) * rad, z);
          dummy.rotation.set(0, 0, a + Math.PI * 0.5);
          dummy.scale.set(lerp(0.75, 1.45, energy), 1, 1);
          dummy.updateMatrix();
          arcs.setMatrixAt(i, dummy.matrix);
        }
        arcs.instanceMatrix.needsUpdate = true;

        rig.rotation.y = lerp(-0.28, 0.22, energy) + Math.sin(t * 0.3) * 0.08;
        rig.rotation.x = lerp(0.24, 0.08, energy);

        ctx.camera.position.set(Math.sin(t * 0.25) * 0.45, lerp(1.1, 0.55, energy), lerp(10.8, 9.4, energy));
        ctx.camera.lookAt(0.25, -0.25, 0);

        eyebrow.show({ x: 96, y: 84, opacity: 0.9 });
        if (frame.beatIndex === 0) {
          headline.variant('mesh', { x: 96, y: 132, opacity: 1.0, glow: 0.14 });
        } else {
          headline.variant('ignite', { x: 96, y: 132, opacity: 1.0, glow: 0.24 });
        }
        ratio.show({ x: 960, y: 970, opacity: 0.92, glow: 0.16 });
      },
    };
  },
);
