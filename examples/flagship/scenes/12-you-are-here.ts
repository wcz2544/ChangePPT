import * as THREE from 'three';
import {
  createAtmosphericSky,
  createCinemaMaterial,
  createPhysicalGround,
  defineScene,
  secToTicks,
} from '@changeppt/core';
import { clamp01, easeInOutCubic, lerp } from '@changeppt/core/primitives/choreography';

export default defineScene(
  {
    id: 'you-are-here',
    title: { zh: '你在这里', en: 'You Are Here' },
    environment: 'twilight',
    environmentIntensity: 1.1,
    exit: { transition: 'depth-dissolve', durationTicks: secToTicks(1.1) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.04,
      contrast: 1.04,
      bloomStrength: 0.24,
      bloomThreshold: 0.96,
      halation: 0.12,
      chromaticAberration: 0.0008,
      vignette: 0.36,
      grain: 0.02,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '12 · 从云端俯冲回今天', en: '12 · RETURNING TO TODAY' },
        style: { voice: 'mono', size: 20, color: '#9cd2ff', align: 'left', maxWidth: 860 },
      },
      headline: {
        kind: 'variants',
        values: {
          descent: { zh: '我们一路飞过了整座悬崖', en: 'We flew past the entire cliff' },
          here: { zh: '其实，你正站在平坦的谷底', en: 'You are here — on the flat floor' },
        },
        style: { voice: 'display', size: 60, color: '#f8fbff', align: 'left', maxWidth: 1120 },
      },
      marker: {
        kind: 'copy',
        value: {
          zh: '●  你在这里  ·  前方几步之外，便是陡峭的垂直墙面',
          en: '●  YOU ARE HERE  ·  The vertical wall looms just steps ahead',
        },
        style: { voice: 'body', size: 26, color: '#ffd38a', align: 'center', maxWidth: 1180 },
      },
    },
    beats: [
      {
        id: 'descent',
        enterTicks: secToTicks(2.2),
        holdTicks: secToTicks(0.9),
        page: '∞',
        notes: {
          zh: '镜头沿着发光的指数崖壁高速俯冲，穿过所有遥远的里程碑，跌回我们此刻所在的平坦谷底。',
          en: 'The camera rockets back down the glowing exponential cliff, rushing past distant milestones to today’s flat valley floor.',
        },
      },
      {
        id: 'look-up',
        enterTicks: secToTicks(1.5),
        holdTicks: secToTicks(2.0),
        page: '1',
        notes: {
          zh: '页码从无穷大回到 1。脚下安静平坦，但只要抬头，那堵高耸入云的墙就在前方几步之外。',
          en: 'The page counter drops from infinity back to 1. The ground beneath feels flat — until you tilt up at the towering wall right ahead.',
        },
      },
    ],
    audio: [
      { id: 'yah-bed', kind: 'bed', instrument: 'strings', gain: 0.14, durationSec: 1.0 },
      { id: 'yah-whoosh', kind: 'foley', instrument: 'whoosh', beatId: 'descent', gain: 0.36 },
      { id: 'yah-sub', kind: 'synth', instrument: 'sub', beatId: 'look-up', note: 38, gain: 0.32, durationSec: 2.8 },
      { id: 'yah-bell', kind: 'synth', instrument: 'bell', beatId: 'look-up', offsetSec: 0.5, note: 74, gain: 0.24, durationSec: 2.4 },
    ],
  },
  (ctx) => {
    const sky = createAtmosphericSky(ctx.scope, { preset: 'stratosphere', cloudStrength: 0.28, radius: 110 });
    ctx.root.add(sky.mesh);
    ctx.root.fog = new THREE.FogExp2(sky.fogColor, 0.017);

    const hemi = new THREE.HemisphereLight('#b5cff2', '#0b1222', 0.9);
    const key = new THREE.DirectionalLight('#f4e8d8', 2.3);
    key.position.set(-8, 16, 12);
    const rim = new THREE.DirectionalLight('#e6a862', 1.7);
    rim.position.set(16, 12, -10);
    ctx.root.add(hemi, key, rim);

    // Physical poured concrete valley floor with subtle fwidth drafting hairlines (zero GridHelper!)
    const ground = createPhysicalGround(ctx.scope, {
      size: 96,
      y: -0.01,
      preset: 'concrete',
      color: '#111824',
      roughness: 0.68,
      metalness: 0.12,
      receiveShadow: false,
      hairlines: true,
      hairlineSpacing: 2.0,
      hairlineColor: '#7698c4',
      hairlineOpacity: 0.09,
      fadeRadius: 34,
    });
    ctx.root.add(ground.group);

    // Sweeping 3D exponential cliff wall built with extruded glowing ribbon + side grid ribs
    const curvePts: THREE.Vector3[] = [];
    const ribbonCount = 60;
    for (let i = 0; i <= ribbonCount; i++) {
      const u = i / ribbonCount;
      const z = lerp(12, -16, u);
      const y = Math.pow(u, 4.4) * 32.0 + 0.08;
      curvePts.push(new THREE.Vector3(0, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const tubeGeo = ctx.scope.track(new THREE.TubeGeometry(curve, 96, 0.14, 12, false));
    const tubeMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          varying float vScreenY;
          void main() {
            vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position = clip;
            vScreenY = (clip.y / max(clip.w, 1e-4)) * 0.5 + 0.5;
          }
        `,
        fragmentShader: /* glsl */ `
          varying float vScreenY;
          void main() {
            // Smoothly fade the HDR golden center ribbon out across the bottom 18% of the viewport
            float botFade = smoothstep(0.06, 0.24, vScreenY);
            vec3 col = vec3(1.0, 0.816, 0.51) * (0.20 + 1.45 * botFade);
            gl_FragColor = vec4(col, botFade);
          }
        `,
        transparent: true,
      }),
    );
    ctx.root.add(new THREE.Mesh(tubeGeo, tubeMat));

    // Smooth indexed vertical cliff curtain mesh directly beneath the glowing curve (zero jagged triangles!)
    const cliffGeo = ctx.scope.track(new THREE.BufferGeometry());
    const verts: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const cLow = new THREE.Color('#19469c');
    const cHigh = new THREE.Color('#e0983c');
    const tmp = new THREE.Color();
    const halfW = 3.2;

    for (let i = 0; i <= ribbonCount; i++) {
      const pt = curvePts[i]!;
      const t = i / ribbonCount;
      // 4 shared vertices per cross-section slice: [0]=bottom-left, [1]=top-left, [2]=top-right, [3]=bottom-right
      tmp.copy(cLow).lerp(cHigh, t * 0.35);
      verts.push(-halfW, 0, pt.z);
      colors.push(tmp.r, tmp.g, tmp.b);

      tmp.copy(cLow).lerp(cHigh, t);
      verts.push(-halfW, pt.y, pt.z);
      colors.push(tmp.r, tmp.g, tmp.b);

      verts.push(halfW, pt.y, pt.z);
      colors.push(tmp.r, tmp.g, tmp.b);

      tmp.copy(cLow).lerp(cHigh, t * 0.35);
      verts.push(halfW, 0, pt.z);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    for (let i = 0; i < ribbonCount; i++) {
      const a = i * 4;
      const b = (i + 1) * 4;
      // Top sweeping ramp deck
      indices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
      // Smooth left side wall
      indices.push(a + 0, a + 1, b + 1, a + 0, b + 1, b + 0);
      // Smooth right side wall
      indices.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
    }
    cliffGeo.setIndex(indices);
    cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    cliffGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    cliffGeo.computeVertexNormals();
    const cliffMat = createCinemaMaterial(ctx.scope, 'concrete', {
      color: '#ffffff',
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      roughness: 0.62,
      metalness: 0.18,
      envMapIntensity: 1.05,
      side: THREE.DoubleSide,
    });
    ctx.root.add(new THREE.Mesh(cliffGeo, cliffMat));

    // Dark frosted rounded pill scrim + subtle bottom gradient so marker caption ("几步") has 100% crisp contrast
    const botScrimGeo = ctx.scope.track(new THREE.PlaneGeometry(2, 2));
    const botScrimMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        uniforms: {
          uPillHalfW: { value: 365.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.x, position.y, -0.95, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uPillHalfW;
          varying vec2 vUv;
          void main() {
            // Subtle bottom edge vignette fade
            float botMask = 1.0 - smoothstep(0.02, 0.20, vUv.y);
            // Rounded opaque dark frosted pill centered behind bottom marker
            // (marker.show top anchor y = 966 -> vertical center design y = 982 -> vUv.y = 1 - 982/1080 = 0.0907)
            vec2 p = vec2((vUv.x - 0.5) * 1920.0, (vUv.y - 0.0907) * 1080.0);
            vec2 halfSize = vec2(uPillHalfW, 34.0);
            vec2 q = abs(p) - (halfSize - vec2(19.0));
            float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 19.0;
            float pill = 1.0 - smoothstep(-1.0, 1.5, sdf);
            float border = (1.0 - smoothstep(0.0, 1.8, abs(sdf))) * 0.56;
            vec3 pillFill = vec3(0.014, 0.020, 0.044);
            vec3 pillCol = mix(pillFill, vec3(1.0, 0.82, 0.52), border);
            vec3 col = mix(vec3(0.010, 0.016, 0.040), pillCol, step(0.01, pill));
            float a = max(botMask * 0.88, pill * 0.998);
            gl_FragColor = vec4(col, a);
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    const botScrim = new THREE.Mesh(botScrimGeo, botScrimMat);
    botScrim.frustumCulled = false;
    botScrim.renderOrder = 20;
    ctx.root.add(botScrim);

    // Towering luminous vertical beacon ribs rising at cliff milestones
    const ribGeo = ctx.scope.track(new THREE.BoxGeometry(0.06, 1, 0.06));
    const ribMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#6db4ff').multiplyScalar(1.25) }),
    );
    const ribCount = 12;
    const ribs = ctx.scope.track(new THREE.InstancedMesh(ribGeo, ribMat, ribCount));
    const d = new THREE.Object3D();
    for (let i = 0; i < ribCount; i++) {
      const u = (i + 1) / (ribCount + 1);
      const z = lerp(12, -16, u);
      const y = Math.pow(u, 4.4) * 32.0 + 0.08;
      d.position.set(0, y * 0.5, z);
      d.scale.set(1, Math.max(0.1, y), 1);
      d.updateMatrix();
      ribs.setMatrixAt(i, d.matrix);
    }
    ribs.instanceMatrix.needsUpdate = true;
    ctx.root.add(ribs);

    // "You Are Here" pulsing cyan floor beacon near today's flat valley floor
    const beaconGeo = ctx.scope.track(new THREE.SphereGeometry(0.24, 24, 24));
    const beaconMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#6ce0ff').multiplyScalar(2.0) }),
    );
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(-2.4, 0.24, 4.6);
    ctx.root.add(beacon);

    const ringGeo = ctx.scope.track(new THREE.RingGeometry(0.45, 0.58, 48));
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({
        color: '#6ce0ff',
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
      }),
    );
    const pulseRing = new THREE.Mesh(ringGeo, ringMat);
    pulseRing.position.set(-2.4, 0.04, 4.6);
    ctx.root.add(pulseRing);

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const marker = ctx.text('marker');

    return {
      sample(frame) {
        const t = frame.sceneTimeSec;
        const descentP = frame.beatIndex === 0 ? easeInOutCubic(frame.beatProgress) : 1.0;
        const tiltP = frame.beatIndex === 1 ? easeInOutCubic(frame.beatProgress) : 0.0;
        sky.update(t, 1.0 - descentP * 0.85);

        // Beat 0: rocket down from high above the vertical cliff to valley floor
        // Beat 1: stand on flat valley floor & tilt up at the towering wall ahead
        const camX = lerp(4.8, 0.65, descentP) + Math.sin(t * 0.25) * 0.2;
        const camY = lerp(22.5, 1.55, descentP) + lerp(0, -0.15, tiltP);
        const camZ = lerp(-3.5, 11.4, descentP) + lerp(0, -1.2, tiltP);

        const lookY = lerp(12.0, 1.4, descentP) + lerp(0, 7.6, tiltP);
        const lookZ = lerp(-12.5, -2.5, descentP) + lerp(0, -8.5, tiltP);

        ctx.camera.position.set(camX, camY, camZ);
        ctx.camera.lookAt(0, lookY, lookZ);

        const pulse = 1.0 + Math.sin(t * 3.0) * 0.22;
        pulseRing.scale.setScalar(pulse);
        ringMat.opacity = clamp01(0.85 - Math.sin(t * 3.0) * 0.28);

        eyebrow.show({ x: 96, y: 80, opacity: 0.9 });
        if (frame.beatIndex === 0) {
          headline.variant('descent', { x: 96, y: 128, opacity: 1.0, glow: 0.16 });
        } else {
          headline.variant('here', { x: 96, y: 128, opacity: 1.0, glow: 0.22 });
        }
        botScrimMat.uniforms['uPillHalfW']!.value = frame.locale === 'zh' ? 355.0 : 455.0;
        marker.show({ x: 960, y: 966, opacity: frame.beatIndex === 0 ? 0.65 : 0.98, glow: 0.14 });
      },
    };
  },
);
