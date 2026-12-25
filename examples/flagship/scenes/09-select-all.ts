import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { clamp01, easeInOutCubic, easeOutBack, lerp } from '@changeppt/core/primitives/choreography';

const STAR_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vPos;
  void main() {
    vPos = position;
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const STAR_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSelect;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.07;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.4);

    float n = fbm(vPos * 1.45 + vec3(uTime * 0.22, -uTime * 0.14, uTime * 0.1));
    float gran = fbm(vPos * 3.4 - vec3(uTime * 0.35, uTime * 0.18, 0.0));
    float plasma = clamp(n * 0.65 + gran * 0.48, 0.0, 1.0);

    vec3 darkCrust = vec3(0.55, 0.13, 0.02);
    vec3 solarMid = vec3(1.45, 0.58, 0.12);
    vec3 solarHot = vec3(2.15, 1.55, 0.72);
    vec3 col = mix(darkCrust, solarMid, smoothstep(0.22, 0.65, plasma));
    col = mix(col, solarHot, smoothstep(0.65, 0.96, plasma));

    // Rim corona shimmer with cool cyan hint as vector marquee locks on
    vec3 corona = mix(vec3(1.65, 0.78, 0.24), vec3(0.75, 1.35, 1.85), uSelect * 0.28);
    col += corona * fresnel * 1.15;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const MARQUEE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MARQUEE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec2 uSize;
  varying vec2 vUv;

  void main() {
    if (uOpacity < 0.005) discard;
    vec2 p = vUv * uSize;
    vec2 d = min(p, uSize - p);
    float edge = min(d.x, d.y);
    float coord = d.y < d.x ? p.x : p.y;
    float dash = smoothstep(0.42, 0.54, fract(coord * 3.8 - uTime * 1.3));
    float stroke = (1.0 - smoothstep(0.018, 0.04, edge)) * (0.45 + 0.55 * dash);
    float glow = exp(-edge * 12.0) * 0.35;

    // 4 crisp corner brackets + 8 handles
    float handleFill = 0.0;
    float h = 0.11;
    vec2 c[4];
    c[0] = vec2(0.0, 0.0);
    c[1] = vec2(1.0, 0.0);
    c[2] = vec2(1.0, 1.0);
    c[3] = vec2(0.0, 1.0);
    for (int i = 0; i < 4; i++) {
      vec2 hp = abs(p - c[i] * uSize);
      float bd = max(hp.x, hp.y);
      handleFill = max(handleFill, 1.0 - smoothstep(h - 0.02, h, bd));
    }

    vec3 col = vec3(0.35, 0.78, 1.55) * (stroke * 1.45 + glow) + vec3(1.2) * handleFill;
    float alpha = clamp(max(stroke, max(glow * 0.65, handleFill)), 0.0, 1.0) * uOpacity;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export default defineScene(
  {
    id: 'select-all',
    title: { zh: '全选世界', en: 'Select All' },
    exit: { transition: 'daybreak', durationTicks: secToTicks(1.15) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.02,
      contrast: 1.05,
      bloomStrength: 0.38,
      bloomThreshold: 0.88,
      halation: 0.22,
      chromaticAberration: 0.0014,
      vignette: 0.4,
      grain: 0.022,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '09 · 从编辑像素到编辑原子', en: '09 · FROM EDITING PIXELS TO ATOMS' },
        style: { voice: 'mono', size: 20, color: '#9cd2ff', align: 'left', maxWidth: 920 },
      },
      headline: {
        kind: 'variants',
        values: {
          star: { zh: '当初我们只选中了一页幻灯片', en: 'At first we only selected a slide' },
          all: { zh: '现在，选中框套住了整颗恒星', en: 'Now the marquee encloses a star' },
        },
        style: { voice: 'display', size: 60, color: '#fff8ec', align: 'left', maxWidth: 1120 },
      },
      shortcut: {
        kind: 'copy',
        value: { zh: 'Ctrl + A  ·  轨道戴森环阵列  ·  100% 物质可编程', en: 'Ctrl + A  ·  ORBITAL DYSON RINGS  ·  MATTER AS CODE' },
        style: { voice: 'mono', size: 21, color: '#ffd391', align: 'center', maxWidth: 1180 },
      },
    },
    beats: [
      {
        id: 'corona',
        enterTicks: secToTicks(1.0),
        holdTicks: secToTicks(1.4),
        page: '2,178,309',
        notes: {
          zh: '第一页里，我们用发光选框选中了文字。此刻，同样的选框出现在物理世界中央。',
          en: 'On slide one, a glowing marquee grabbed text. Now the same selection frame opens around physics itself.',
        },
      },
      {
        id: 'dyson',
        enterTicks: secToTicks(2.4),
        holdTicks: secToTicks(1.8),
        page: '2,178,309',
        notes: {
          zh: '轨道收集环依次展开，选框收缩锁定整颗恒星。Ctrl+A 不再只是全选像素，而是全选世界。',
          en: 'Orbital collector rings lock into place as the bounding marquee sweeps across the system. Ctrl+A no longer selects pixels — it selects the world.',
        },
      },
    ],
    audio: [
      { id: 'sa-bed', kind: 'bed', instrument: 'warm', gain: 0.14, durationSec: 1.0 },
      { id: 'sa-select', kind: 'foley', instrument: 'select', beatId: 'dyson', gain: 0.42 },
      { id: 'sa-riser', kind: 'foley', instrument: 'riser', beatId: 'dyson', gain: 0.3, durationSec: 2.0 },
      {
        id: 'sa-pad',
        kind: 'synth',
        instrument: 'pad',
        beatId: 'dyson',
        offsetSec: 0.4,
        notes: [48, 55, 60, 67],
        gain: 0.28,
        durationSec: 3.0,
      },
      { id: 'sa-shimmer', kind: 'foley', instrument: 'shimmer', trigger: 'transition', gain: 0.34 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#05060c');

    // Deep subtle starfield behind the Dyson star
    const starCount = ctx.gfx.quality === 'lean' ? 220 : 480;
    const sfGeo = ctx.scope.track(new THREE.BufferGeometry());
    const sfPos = new Float32Array(starCount * 3);
    let seed = 314159;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < starCount; i++) {
      const r = 18 + rand() * 26;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      sfPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      sfPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      sfPos[i * 3 + 2] = r * Math.cos(phi);
    }
    sfGeo.setAttribute('position', new THREE.BufferAttribute(sfPos, 3));
    const sfMat = ctx.scope.track(
      new THREE.PointsMaterial({
        color: '#b8d4ff',
        size: 0.08,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    ctx.root.add(new THREE.Points(sfGeo, sfMat));

    const system = new THREE.Group();
    system.position.set(0, -0.78, 0);
    ctx.root.add(system);

    // Radiant GLSL solar core
    const sunGeo = ctx.scope.track(new THREE.SphereGeometry(1.5, 40, 32));
    const sunMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uSelect: { value: 0 },
        },
      }),
    );
    system.add(new THREE.Mesh(sunGeo, sunMat));

    // Soft additive BackSide corona (negated normal so glow peaks near star rim and fades cleanly to 0!)
    const haloGeo = ctx.scope.track(new THREE.SphereGeometry(2.65, 36, 28));
    const haloMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vV = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            float facing = max(dot(normalize(-vN), normalize(vV)), 0.0);
            float corona = pow(facing, 2.8) * 0.85 + pow(facing, 6.0) * 0.65;
            gl_FragColor = vec4(vec3(1.35, 0.56, 0.16) * corona, corona);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    );
    system.add(new THREE.Mesh(haloGeo, haloMat));

    // 3 inclined Dyson orbital collector rings + orbiting node beads
    const rings: THREE.Group[] = [];
    const ringConfigs = [
      { r: 2.25, tube: 0.04, rx: 0.42, rz: 0.18, color: '#6cb8ff' },
      { r: 2.82, tube: 0.034, rx: -0.68, rz: 0.55, color: '#ffd080' },
      { r: 3.35, tube: 0.03, rx: 1.05, rz: -0.45, color: '#8ad4ff' },
    ];
    for (const cfg of ringConfigs) {
      const rg = new THREE.Group();
      rg.rotation.set(cfg.rx, 0, cfg.rz);
      const rGeo = ctx.scope.track(new THREE.TorusGeometry(cfg.r, cfg.tube, 12, 108));
      const rMat = ctx.scope.track(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(cfg.color).multiplyScalar(1.35),
          transparent: true,
          opacity: 0.85,
        }),
      );
      rg.add(new THREE.Mesh(rGeo, rMat));

      const nodeGeo = ctx.scope.track(new THREE.BoxGeometry(0.16, 0.08, 0.22));
      const nodeMat = ctx.scope.track(
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(1.4) }),
      );
      const nodeCount = 12;
      const nodes = ctx.scope.track(new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount));
      const d = new THREE.Object3D();
      for (let i = 0; i < nodeCount; i++) {
        const a = (i / nodeCount) * Math.PI * 2;
        d.position.set(Math.cos(a) * cfg.r, Math.sin(a) * cfg.r, 0);
        d.rotation.set(0, 0, a);
        d.updateMatrix();
        nodes.setMatrixAt(i, d.matrix);
      }
      nodes.instanceMatrix.needsUpdate = true;
      rg.add(nodes);
      system.add(rg);
      rings.push(rg);
    }

    // Glowing Figma/Vector bounding selection marquee sweeping across the star system (kept cleanly below headline!)
    const marqueeW = 7.6;
    const marqueeH = 5.0;
    const mGeo = ctx.scope.track(new THREE.PlaneGeometry(marqueeW, marqueeH));
    const mMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: MARQUEE_VERT,
        fragmentShader: MARQUEE_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uSize: { value: new THREE.Vector2(marqueeW, marqueeH) },
        },
        transparent: true,
        depthWrite: false,
      }),
    );
    const marquee = new THREE.Mesh(mGeo, mMat);
    marquee.position.set(0, -0.78, 2.2);
    ctx.root.add(marquee);

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const shortcut = ctx.text('shortcut');

    return {
      sample(frame) {
        const p =
          frame.beatIndex === 0
            ? frame.beatProgress * 0.35
            : 0.35 + frame.beatProgress * 0.65;
        const lock = easeInOutCubic(clamp01((p - 0.25) / 0.75));
        const t = frame.sceneTimeSec;

        sunMat.uniforms['uTime']!.value = t;
        sunMat.uniforms['uSelect']!.value = lock;

        rings.forEach((rg, i) => {
          const expand = easeOutBack(clamp01(p * 1.4 - i * 0.14));
          rg.scale.setScalar(lerp(0.55, 1.0, expand));
          rg.rotation.y = t * (0.28 + i * 0.14) * (i % 2 === 0 ? 1 : -1);
        });

        mMat.uniforms['uTime']!.value = t;
        mMat.uniforms['uOpacity']!.value = lock * 0.96;
        marquee.scale.setScalar(lerp(1.42, 0.92, lock));

        ctx.camera.position.set(Math.sin(t * 0.18) * 0.5, 0.25, lerp(9.2, 10.6, lock));
        ctx.camera.lookAt(0, -0.2, 0);

        eyebrow.show({ x: 96, y: 80, opacity: 0.9 });
        if (frame.beatIndex === 0) {
          headline.variant('star', { x: 96, y: 128, opacity: 1.0, glow: 0.16 });
        } else {
          headline.variant('all', { x: 96, y: 128, opacity: 1.0, glow: 0.22 });
        }
        shortcut.show({ x: 960, y: 970, opacity: 0.55 + lock * 0.42, glow: 0.16 });
      },
    };
  },
);
