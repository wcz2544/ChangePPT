import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

function easeOutCubic(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - k, 3);
}

const ATMOSPHERE_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMOSPHERE_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldDir;

  void main() {
    float y = clamp(vWorldDir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 deep = vec3(0.006, 0.010, 0.026);
    vec3 mid = vec3(0.016, 0.032, 0.072);
    vec3 horizon = vec3(0.055, 0.038, 0.105);

    vec3 col = mix(deep, mid, smoothstep(0.0, 0.7, y));
    float dBand = (y - 0.42) * 3.6;
    float glowBand = exp(-(dBand * dBand));
    col += horizon * glowBand * 0.65;

    // Warm rim source off to upper right
    vec3 sunDir = normalize(vec3(0.62, 0.28, -0.72));
    float sun = pow(max(dot(normalize(vWorldDir), sunDir), 0.0), 12.0);
    col += vec3(0.95, 0.48, 0.20) * sun * 0.26;

    // Cool opposing accent off to left
    vec3 coolDir = normalize(vec3(-0.7, 0.15, -0.65));
    float cool = pow(max(dot(normalize(vWorldDir), coolDir), 0.0), 8.0);
    col += vec3(0.14, 0.42, 0.95) * cool * 0.24;

    // Subtle slow atmospheric shimmer
    col *= 0.98 + 0.02 * sin(uTime * 0.8 + vWorldDir.x * 4.0);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export default defineScene(
  {
    id: 'intro',
    title: { zh: '光影与秩序之间', en: 'Between Light & Order' },
    exit: { transition: 'portal-in', durationTicks: secToTicks(1.0) },
    hud: { theme: 'dark', font: 'mono' },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: 'CHANGEPPT · 离线 3D 演示引擎', en: 'CHANGEPPT · OFFLINE 3D DECK ENGINE' },
        style: { voice: 'body', size: 22, color: '#9ec5ff', align: 'left', weight: 500, maxWidth: 900 },
        animate: 'run',
      },
      headline: {
        kind: 'copy',
        value: { zh: '让每一页幻灯片，\n拥有真实的物理光影。', en: 'Every slide carries\nreal physical light.' },
        style: { voice: 'display', size: 74, color: '#f7f9ff', align: 'left', weight: 700, lineHeight: 1.2, maxWidth: 820 },
        animate: 'run',
      },
      subtitle: {
        kind: 'copy',
        value: {
          zh: '单文件离线交付 · 48 kHz 虚拟时钟 · 全 DPR GPU 排版与真实折纸转场。',
          en: 'Single-file offline HTML · 48 kHz virtual clock · full-DPR GPU type & real origami fold.',
        },
        style: { voice: 'body', size: 28, color: '#c4d0e8', align: 'left', weight: 400, lineHeight: 1.5, maxWidth: 660 },
        animate: 'run',
      },
      clockLabel: {
        kind: 'copy',
        value: { zh: '虚拟时钟精度', en: 'VIRTUAL CLOCK' },
        style: { voice: 'body', size: 20, color: '#8da4c9', align: 'left', weight: 500, maxWidth: 400 },
        animate: 'run',
      },
      clockCounter: {
        kind: 'counter',
        format: { prefix: '', suffix: ' Hz', decimals: 0, grouping: true },
        style: { voice: 'mono', size: 52, color: '#ffd399', align: 'left', weight: 400, maxWidth: 500 },
        animate: 'run',
      },
    },
    beats: [
      {
        id: 'open',
        enterTicks: secToTicks(0.9),
        holdTicks: secToTicks(3.5),
        page: '1',
        notes: {
          zh: '核心视觉场景：HDR 折射二十面体、发光双环与定制大气球面 Shader。下一步触发 portal-in 空间隧道转场。',
          en: 'Hero optical scene: HDR faceted icosahedron, twin luminous orbital rings, and custom atmospheric GLSL dome. Next press triggers portal-in.',
        },
      },
      {
        id: 'focus',
        enterTicks: secToTicks(0.7),
        holdTicks: secToTicks(2.5),
        page: '1',
        notes: {
          zh: '第二拍：镜头推近玻璃几何体，强调 48,000 Hz 确定性虚拟时钟与 HDR Bloom/Halation 管线。下一拍将触发 1.0s 真实阴影折纸转场。',
          en: 'Beat 2: Camera pushes toward the refractive core, emphasizing the 48,000 Hz deterministic clock and HDR Bloom/Halation pipeline. Next press runs the 1.0s shadowed fold transition.',
        },
      },
    ],
    audio: [
      { id: 'intro-bed', kind: 'bed', instrument: 'strings', gain: 0.16, durationSec: 1.1 },
      { id: 'intro-pad', kind: 'synth', instrument: 'pad', beatId: 'open', notes: [50, 57, 62, 66], gain: 0.32, durationSec: 2.8, hallSend: 0.55 },
      { id: 'intro-whoosh', kind: 'foley', instrument: 'whoosh', trigger: 'transition', gain: 0.38 },
    ],
  },
  (ctx) => {
    const { root, camera, scope } = ctx;
    camera.position.set(-0.6, 0.25, 7.6);
    camera.lookAt(1.8, 0.0, 0.0);

    // Atmospheric radial dome shader
    const domeGeo = scope.track(new THREE.SphereGeometry(48, 32, 24));
    const domeMat = scope.track(
      new THREE.ShaderMaterial({
        vertexShader: ATMOSPHERE_VERT,
        fragmentShader: ATMOSPHERE_FRAG,
        uniforms: { uTime: { value: 0 } },
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    root.add(new THREE.Mesh(domeGeo, domeMat));

    // Lighting rig: cool key + warm amber rim + crisp zenith fill
    const hemi = new THREE.HemisphereLight(0x88b4ff, 0x161224, 0.55);
    const key = new THREE.DirectionalLight(0x9bc7ff, 2.4);
    key.position.set(-5, 4.5, 6);
    const rim = new THREE.DirectionalLight(0xff9b54, 2.9);
    rim.position.set(7.5, 2.2, -3.5);
    const fill = new THREE.PointLight(0x5288ff, 12, 24, 2);
    fill.position.set(1.2, -2.0, 4.0);
    root.add(hemi, key, rim, fill);

    // Sculptural hero object anchored on right side leaving generous typography breathing room
    const heroGroup = new THREE.Group();
    heroGroup.position.set(3.85, 0.0, 0.0);
    root.add(heroGroup);

    const coreGeo = scope.track(new THREE.IcosahedronGeometry(1.55, 1));
    const coreMat = scope.track(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#274378'),
        emissive: new THREE.Color('#13244a'),
        emissiveIntensity: 0.65,
        metalness: 0.45,
        roughness: 0.16,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        flatShading: true,
      }),
    );
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    heroGroup.add(coreMesh);

    // Crisp luminous wireframe cage around core
    const wireGeo = scope.track(new THREE.EdgesGeometry(coreGeo));
    const wireMat = scope.track(
      new THREE.LineBasicMaterial({
        color: new THREE.Color('#a4cbff'),
        transparent: true,
        opacity: 0.65,
      }),
    );
    const wire = new THREE.LineSegments(wireGeo, wireMat);
    wire.scale.setScalar(1.015);
    heroGroup.add(wire);

    // Inner incandescent heart
    const heartGeo = scope.track(new THREE.OctahedronGeometry(0.62, 0));
    const heartMat = scope.track(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#ffbe78').multiplyScalar(1.65),
      }),
    );
    const heart = new THREE.Mesh(heartGeo, heartMat);
    heroGroup.add(heart);

    // Orbital machined rings
    const ringGeo1 = scope.track(new THREE.TorusGeometry(2.45, 0.028, 16, 128));
    const ringMat1 = scope.track(
      new THREE.MeshStandardMaterial({
        color: '#a8cbff',
        emissive: '#4d8aff',
        emissiveIntensity: 0.9,
        metalness: 0.85,
        roughness: 0.22,
      }),
    );
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.set(Math.PI * 0.34, 0.42, 0.18);
    heroGroup.add(ring1);

    const ringGeo2 = scope.track(new THREE.TorusGeometry(3.05, 0.018, 16, 128));
    const ringMat2 = scope.track(
      new THREE.MeshStandardMaterial({
        color: '#ffd0a1',
        emissive: '#ff8b3d',
        emissiveIntensity: 1.05,
        metalness: 0.9,
        roughness: 0.18,
      }),
    );
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.set(-Math.PI * 0.28, -0.5, 0.35);
    heroGroup.add(ring2);

    // Deterministic drifting stardust particles
    const count = 420;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      const r = 3.2 + rand() * 14.0;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta) + 1.5;
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.65;
      positions[i * 3 + 2] = r * Math.cos(phi) - 2.0;

      const warm = rand() > 0.65;
      colors[i * 3] = warm ? 1.1 : 0.62;
      colors[i * 3 + 1] = warm ? 0.78 : 0.82;
      colors[i * 3 + 2] = warm ? 0.45 : 1.15;
    }
    const pGeo = scope.track(new THREE.BufferGeometry());
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Soft circular bokeh sprite texture so stardust particles never render as hard squares
    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.width = 64;
    spriteCanvas.height = 64;
    const sctx = spriteCanvas.getContext('2d')!;
    const grad = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.72)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 64, 64);
    const spriteTex = scope.track(new THREE.CanvasTexture(spriteCanvas));

    const pMat = scope.track(
      new THREE.PointsMaterial({
        size: 0.14,
        map: spriteTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const particles = new THREE.Points(pGeo, pMat);
    root.add(particles);

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const subtitle = ctx.text('subtitle');
    const clockLabel = ctx.text('clockLabel');
    const clockCounter = ctx.text('clockCounter');

    return {
      sample(frame) {
        const t = frame.sceneTimeSec;
        const enter = easeOutCubic(frame.beatIndex === 0 ? frame.beatProgress : 1);
        const focusPush = frame.beatIndex >= 1 ? easeOutCubic(frame.beatProgress) : 0;

        domeMat.uniforms['uTime']!.value = t;

        // Deterministic camera choreography
        camera.position.set(
          -0.6 + Math.sin(t * 0.25) * 0.18 + focusPush * 0.85,
          0.25 + Math.cos(t * 0.22) * 0.1 - focusPush * 0.1,
          7.6 - focusPush * 1.15,
        );
        camera.lookAt(1.8 + focusPush * 0.5, 0.0, 0.0);

        heroGroup.rotation.y = t * 0.26 + focusPush * 0.45;
        heroGroup.rotation.x = Math.sin(t * 0.2) * 0.16;
        heart.rotation.y = -t * 0.85;
        heart.rotation.z = t * 0.45;
        ring1.rotation.z = 0.18 + t * 0.34;
        ring2.rotation.z = 0.35 - t * 0.28;
        particles.rotation.y = t * 0.03;

        // GPU Typography composited into Stage_Linear BEFORE transitions
        const slideOffset = (1 - enter) * 28;
        eyebrow.show({
          x: 132,
          y: 230 + slideOffset * 0.5,
          opacity: enter * 0.95,
          blurY: (1 - enter) * 8,
        });
        headline.show({
          x: 132,
          y: 294 + slideOffset,
          opacity: enter,
          blurY: (1 - enter) * 14,
          glow: 0.12,
        });
        subtitle.show({
          x: 132,
          y: 526 + slideOffset * 1.15,
          opacity: easeOutCubic(Math.max(0, (enter - 0.15) / 0.85)) * 0.92,
        });
        clockLabel.show({
          x: 132,
          y: 742 + slideOffset,
          opacity: enter * 0.78,
        });
        const counterVal = Math.round(48000 * enter);
        clockCounter.counter(counterVal, {
          x: 132,
          y: 780 + slideOffset,
          opacity: enter,
          glow: 0.28,
        });
      },
    };
  },
);
