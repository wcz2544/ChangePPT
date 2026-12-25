import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { clamp01, easeInOutCubic, lerp } from '@changeppt/core/primitives/choreography';

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSeaLevel;
  uniform float uChop;
  varying vec3 vWorldPos;
  varying vec2 vBaseXZ;

  vec3 gerstnerPos(vec2 p, vec2 dir, float amp, float freq, float speed) {
    float f = freq * (dot(dir, p) - speed * uTime);
    float steep = 0.42;
    return vec3(
      dir.x * (steep * amp * cos(f)),
      amp * sin(f),
      dir.y * (steep * amp * cos(f))
    );
  }

  void main() {
    vec3 p = position;
    float scale = mix(0.65, 1.42, uChop);
    vec3 disp = vec3(0.0);
    disp += gerstnerPos(p.xz, normalize(vec2(1.0, 0.35)), 0.22 * scale, 0.52, 1.65);
    disp += gerstnerPos(p.xz, normalize(vec2(-0.55, 0.85)), 0.14 * scale, 0.92, 1.95);
    disp += gerstnerPos(p.xz, normalize(vec2(0.28, -0.96)), 0.08 * scale, 1.72, 2.35);
    disp += gerstnerPos(p.xz, normalize(vec2(-0.92, -0.36)), 0.04 * scale, 2.65, 2.8);

    vec3 displaced = p + disp + vec3(0.0, uSeaLevel, 0.0);
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;
    vBaseXZ = p.xz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStorm;
  uniform float uChop;
  varying vec3 vWorldPos;
  varying vec2 vBaseXZ;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void gerstnerDeriv(vec2 p, vec2 dir, float amp, float freq, float speed, inout vec3 tangent, inout vec3 binormal) {
    float k = freq;
    float f = k * (dot(dir, p) - speed * uTime);
    float steep = 0.42;
    float s = sin(f);
    float c = cos(f);
    tangent += vec3(
      -dir.x * dir.x * (steep * amp * k * s),
      dir.x * (amp * k * c),
      -dir.x * dir.y * (steep * amp * k * s)
    );
    binormal += vec3(
      -dir.x * dir.y * (steep * amp * k * s),
      dir.y * (amp * k * c),
      -dir.y * dir.y * (steep * amp * k * s)
    );
  }

  void main() {
    // Analytic Gerstner normals computed per-fragment (eliminates faceted triangle speculars!)
    float scale = mix(0.65, 1.42, uChop);
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    gerstnerDeriv(vBaseXZ, normalize(vec2(1.0, 0.35)), 0.22 * scale, 0.52, 1.65, tangent, binormal);
    gerstnerDeriv(vBaseXZ, normalize(vec2(-0.55, 0.85)), 0.14 * scale, 0.92, 1.95, tangent, binormal);
    gerstnerDeriv(vBaseXZ, normalize(vec2(0.28, -0.96)), 0.08 * scale, 1.72, 2.35, tangent, binormal);
    gerstnerDeriv(vBaseXZ, normalize(vec2(-0.92, -0.36)), 0.04 * scale, 2.65, 2.8, tangent, binormal);
    vec3 baseN = normalize(cross(binormal, tangent));

    // Smooth micro-ripple FBM normal perturbation via finite differences
    vec2 uv = vWorldPos.xz * 0.62;
    float eps = 0.08;
    float r0 = noise(uv + vec2(uTime * 0.18, -uTime * 0.12)) * 0.65 + noise(uv * 2.4 - vec2(uTime * 0.25, uTime * 0.16)) * 0.35;
    float rx = noise(uv + vec2(eps + uTime * 0.18, -uTime * 0.12)) * 0.65 + noise((uv + vec2(eps, 0.0)) * 2.4 - vec2(uTime * 0.25, uTime * 0.16)) * 0.35;
    float rz = noise(uv + vec2(uTime * 0.18, eps - uTime * 0.12)) * 0.65 + noise((uv + vec2(0.0, eps)) * 2.4 - vec2(uTime * 0.25, uTime * 0.16)) * 0.35;
    vec3 N = normalize(baseN + vec3((r0 - rx) * 1.15, 0.0, (r0 - rz) * 1.15));

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 moonDir = normalize(vec3(0.08, 0.24, -1.0));
    vec3 H = normalize(moonDir + V);

    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
    float spec = pow(max(dot(N, H), 0.0), 120.0);
    float specWide = pow(max(dot(N, H), 0.0), 22.0);

    // Moody nocturnal moonlit indigo-obsidian ocean
    vec3 deepWater = vec3(0.006, 0.018, 0.048);
    vec3 skyReflect = mix(vec3(0.022, 0.056, 0.13), vec3(0.10, 0.20, 0.35), fresnel);
    vec3 col = mix(deepWater, skyReflect, 0.18 + fresnel * 0.62);

    // Softly dampen specular glare in foreground zone near bottom caption (z > 2.5)
    float fgCalm = 1.0 - smoothstep(1.8, 7.2, vWorldPos.z) * 0.72;
    col += vec3(0.84, 0.94, 1.14) * spec * 1.05 * fgCalm;
    col += vec3(0.15, 0.30, 0.54) * specWide * 0.24 * fgCalm;

    // Subtle crest foam catching moonlight under heavy storm tension
    float crest = smoothstep(0.14, 0.56, vWorldPos.y - (uStorm * 0.95));
    col += vec3(0.24, 0.36, 0.54) * crest * (0.05 + 0.10 * uStorm) * fgCalm;

    // Seamless midnight horizon mist
    float dist = length(vWorldPos.xz);
    float fog = smoothstep(10.0, 52.0, dist);
    vec3 horizonCol = vec3(0.018, 0.038, 0.088);
    col = mix(col, horizonCol, fog * 0.92);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const MOON_SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MOON_SKY_FRAG = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 low = vec3(0.025, 0.055, 0.125);
    vec3 mid = vec3(0.01, 0.024, 0.068);
    vec3 top = vec3(0.004, 0.01, 0.032);
    vec3 col = mix(low, mid, smoothstep(0.48, 0.64, h));
    col = mix(col, top, smoothstep(0.64, 0.92, h));

    vec3 moonDir = normalize(vec3(0.08, 0.19, -1.0));
    float md = max(dot(d, moonDir), 0.0);
    float disc = smoothstep(0.9974, 0.9985, md);
    float halo = pow(md, 28.0) * 0.30 + pow(md, 6.0) * 0.09;
    col += vec3(0.92, 0.96, 1.15) * disc * 1.45 + vec3(0.24, 0.42, 0.72) * halo;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export default defineScene(
  {
    id: 'anchor-sea',
    title: { zh: '锚定之海', en: 'The Anchored Sea' },
    exit: { transition: 'fold', durationTicks: secToTicks(1.2) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.06,
      contrast: 1.04,
      bloomStrength: 0.3,
      bloomThreshold: 0.9,
      halation: 0.16,
      chromaticAberration: 0.0011,
      vignette: 0.42,
      grain: 0.025,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '03 · 锚点与上涨的潮位', en: '03 · ANCHORS IN A RISING TIDE' },
        style: { voice: 'mono', size: 20, color: '#9cc7ff', align: 'left', maxWidth: 820 },
      },
      headline: {
        kind: 'variants',
        values: {
          calm: { zh: '旧规则曾经让我们安稳', en: 'Old rules once kept us steady' },
          pull: { zh: '直到海平面开始上涨', en: 'Until the sea began to rise' },
        },
        style: { voice: 'display', size: 62, color: '#f4f8ff', align: 'left', maxWidth: 1080 },
      },
      thesis: {
        kind: 'copy',
        value: {
          zh: '你无法把链条放得足够快，你只能松手。',
          en: 'You cannot pay out chain fast enough. You have to let go.',
        },
        style: { voice: 'body', size: 28, color: '#ffcf8f', align: 'center', maxWidth: 1200 },
      },
    },
    beats: [
      {
        id: 'calm',
        enterTicks: secToTicks(0.9),
        holdTicks: secToTicks(1.6),
        page: '3',
        notes: {
          zh: '月光海面平静无波，一艘极简小船安然抛锚。过去几十年的经验让我们信任这根链条。',
          en: 'A quiet moonlit sea and a minimalist vessel resting calmly on its anchor. Decades of stability trained us to trust that chain.',
        },
      },
      {
        id: 'rising',
        enterTicks: secToTicks(2.6),
        holdTicks: secToTicks(2.0),
        page: '3',
        notes: {
          zh: '潮位不断攀升，绷紧发亮的锚链死死拽住船头——当变化快过制度调整时，你无法把链条放得足够快，你只能松手。',
          en: 'As sea level rises, the taut glowing chain drags the bow underwater. When change outruns adjustment, you cannot pay out chain fast enough — you have to let go.',
        },
      },
    ],
    audio: [
      { id: 'sea-bed', kind: 'bed', instrument: 'air', gain: 0.14, durationSec: 1.0 },
      { id: 'sea-water', kind: 'foley', instrument: 'water', beatId: 'calm', gain: 0.28 },
      { id: 'sea-creak', kind: 'foley', instrument: 'creak', beatId: 'rising', gain: 0.36 },
      { id: 'sea-sub', kind: 'synth', instrument: 'sub', beatId: 'rising', note: 36, gain: 0.34, durationSec: 2.8 },
      { id: 'sea-paper', kind: 'foley', instrument: 'paper', trigger: 'transition', gain: 0.38 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#040b18');

    // Moonlit night sky dome
    const skyGeo = ctx.scope.track(new THREE.SphereGeometry(68, 28, 20));
    const skyMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: MOON_SKY_VERT,
        fragmentShader: MOON_SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    ctx.root.add(new THREE.Mesh(skyGeo, skyMat));

    const hemi = new THREE.HemisphereLight('#a8cfff', '#0e1d36', 1.35);
    const moonLight = new THREE.DirectionalLight('#dcebff', 2.8);
    moonLight.position.set(2, 9, -12);
    const fillLight = new THREE.DirectionalLight('#7ea8e8', 1.9);
    fillLight.position.set(-5, 4, 10);
    const warmTensionLight = new THREE.PointLight('#ff9b4a', 14, 18, 1.6);
    warmTensionLight.position.set(-1.5, 0.4, 1.2);
    ctx.root.add(hemi, moonLight, fillLight, warmTensionLight);

    // Custom GLSL Gerstner ocean plane
    const segs = ctx.gfx.quality === 'lean' ? 48 : 84;
    const oceanGeo = ctx.scope.track(new THREE.PlaneGeometry(76, 76, segs, segs));
    oceanGeo.rotateX(-Math.PI * 0.5);
    const oceanMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: OCEAN_VERT,
        fragmentShader: OCEAN_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uSeaLevel: { value: -0.6 },
          uChop: { value: 0.1 },
          uStorm: { value: 0 },
        },
      }),
    );
    ctx.root.add(new THREE.Mesh(oceanGeo, oceanMat));

    // Minimalist sculptural vessel (hull + deck + cabin lantern)
    const boat = new THREE.Group();
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-2.1, 0);
    hullShape.quadraticCurveTo(-1.85, -0.58, -1.1, -0.62);
    hullShape.lineTo(1.25, -0.62);
    hullShape.quadraticCurveTo(2.05, -0.45, 2.25, 0.25);
    hullShape.lineTo(-2.1, 0.12);
    hullShape.closePath();

    const hullGeo = ctx.scope.track(
      new THREE.ExtrudeGeometry(hullShape, {
        depth: 1.25,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.06,
        bevelSegments: 2,
      }),
    );
    hullGeo.translate(0, 0, -0.625);
    const hullMat = ctx.scope.track(
      new THREE.MeshStandardMaterial({
        color: '#46648f',
        emissive: '#10213a',
        emissiveIntensity: 0.42,
        metalness: 0.28,
        roughness: 0.46,
      }),
    );
    const hull = new THREE.Mesh(hullGeo, hullMat);
    boat.add(hull);

    // Subtle crisp deck rim & cabin silhouette
    const cabinGeo = ctx.scope.track(new THREE.BoxGeometry(1.15, 0.58, 0.86));
    const cabinMat = ctx.scope.track(
      new THREE.MeshStandardMaterial({
        color: '#5a79a6',
        emissive: '#142844',
        emissiveIntensity: 0.36,
        metalness: 0.24,
        roughness: 0.4,
      }),
    );
    const cabin = new THREE.Mesh(cabinGeo, cabinMat);
    cabin.position.set(0.35, 0.42, 0);
    boat.add(cabin);

    // Warm cabin porthole strip illuminating the silhouette
    const winGeo = ctx.scope.track(new THREE.BoxGeometry(0.68, 0.16, 0.88));
    const winMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd38a').multiplyScalar(1.65) }),
    );
    const win = new THREE.Mesh(winGeo, winMat);
    win.position.set(0.35, 0.46, 0);
    boat.add(win);

    // Warm bow/cabin beacon lantern
    const lampGeo = ctx.scope.track(new THREE.SphereGeometry(0.11, 16, 16));
    const lampMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd38a').multiplyScalar(2.0) }),
    );
    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(0.55, 0.92, 0);
    boat.add(lamp);

    const mastGeo = ctx.scope.track(new THREE.CylinderGeometry(0.028, 0.036, 1.85, 8));
    const mastMat = ctx.scope.track(new THREE.MeshStandardMaterial({ color: '#7ea2cf', metalness: 0.7, roughness: 0.3 }));
    const mast = new THREE.Mesh(mastGeo, mastMat);
    mast.position.set(0.55, 0.95, 0);
    boat.add(mast);

    ctx.root.add(boat);

    // Luminous taut anchor chain clearly arching from foreground anchor pylon to plunging bow
    // Subtle bottom dark edge scrim so moon specular shimmer never washes out thesis line
    const seaScrimGeo = ctx.scope.track(new THREE.PlaneGeometry(2, 2));
    const seaScrimMat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.x, position.y, -0.95, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            float botMask = 1.0 - smoothstep(0.06, 0.22, vUv.y);
            gl_FragColor = vec4(0.008, 0.018, 0.044, botMask * 0.88);
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    const seaScrim = new THREE.Mesh(seaScrimGeo, seaScrimMat);
    seaScrim.frustumCulled = false;
    seaScrim.renderOrder = 20;
    ctx.root.add(seaScrim);

    const anchorPos = new THREE.Vector3(-4.1, 0.2, 2.2);
    const anchorGeo = ctx.scope.track(new THREE.OctahedronGeometry(0.34, 0));
    const anchorMat = ctx.scope.track(
      new THREE.MeshStandardMaterial({
        color: '#88add9',
        emissive: '#ff8a48',
        emissiveIntensity: 0.45,
        metalness: 0.72,
        roughness: 0.25,
      }),
    );
    const anchorMesh = new THREE.Mesh(anchorGeo, anchorMat);
    anchorMesh.position.copy(anchorPos);
    ctx.root.add(anchorMesh);

    const linkCount = 28;
    const linkGeo = ctx.scope.track(new THREE.TorusGeometry(0.115, 0.036, 10, 18));
    const linkMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#78c4ff').multiplyScalar(1.55) }),
    );
    const links = ctx.scope.track(new THREE.InstancedMesh(linkGeo, linkMat, linkCount));
    ctx.root.add(links);

    const bowLocal = new THREE.Vector3(-2.0, 0.14, 0.45);
    const bowWorld = new THREE.Vector3();
    const linkPos = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const dummy = new THREE.Object3D();
    const q = new THREE.Quaternion();
    const upVec = new THREE.Vector3(1, 0, 0);
    const coolLink = new THREE.Color('#6db4ff').multiplyScalar(1.3);
    const hotLink = new THREE.Color('#ff7a3c').multiplyScalar(1.9);

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const thesis = ctx.text('thesis');

    return {
      sample(frame) {
        const p =
          frame.beatIndex === 0
            ? frame.beatProgress * 0.18
            : 0.18 + frame.beatProgress * 0.82;
        const t = frame.sceneTimeSec;
        const tension = easeInOutCubic(clamp01((p - 0.15) / 0.85));

        const seaLevel = lerp(-0.85, 0.72, tension);
        oceanMat.uniforms['uTime']!.value = t;
        oceanMat.uniforms['uSeaLevel']!.value = seaLevel;
        oceanMat.uniforms['uChop']!.value = tension;
        oceanMat.uniforms['uStorm']!.value = tension;

        // As the sea rises, the fixed-length anchor chain pulls the bow sharply downward!
        const pitch = lerp(Math.sin(t * 0.9) * 0.04, 0.34 + Math.sin(t * 1.9) * 0.04, tension);
        const boatY = lerp(seaLevel + 0.56 + Math.sin(t * 1.1) * 0.06, seaLevel + 0.44, tension);
        boat.position.set(0.75 + lerp(0, -0.25, tension), boatY, 0.2);
        boat.rotation.set(Math.sin(t * 0.75) * 0.03, -0.18, pitch);
        boat.updateMatrixWorld();

        // Keep anchor pylon visibly locked above the trough so the taut glowing chain cuts cleanly across foreground
        anchorPos.set(-4.2, lerp(0.45, seaLevel + 0.65, tension * 0.65), 2.35);
        anchorMesh.position.copy(anchorPos);

        // Update taut chain links between seabed anchor and bow
        bowWorld.copy(bowLocal).applyMatrix4(boat.matrixWorld);
        linkMat.color.copy(coolLink).lerp(hotLink, tension);
        links.renderOrder = 8;
        warmTensionLight.position.copy(bowWorld);
        warmTensionLight.intensity = 6 + tension * 22;

        const sag = lerp(0.42, 0.02, tension);
        for (let i = 0; i < linkCount; i++) {
          const u = i / (linkCount - 1);
          linkPos.lerpVectors(anchorPos, bowWorld, u);
          linkPos.y -= Math.sin(u * Math.PI) * sag;

          const uNext = Math.min(1, u + 0.03);
          tangent.lerpVectors(anchorPos, bowWorld, uNext);
          tangent.y -= Math.sin(uNext * Math.PI) * sag;
          tangent.sub(linkPos).normalize();
          q.setFromUnitVectors(upVec, tangent);

          dummy.position.copy(linkPos);
          dummy.quaternion.copy(q);
          if (i % 2 === 1) dummy.rotateX(Math.PI * 0.5);
          dummy.scale.setScalar(1.0);
          dummy.updateMatrix();
          links.setMatrixAt(i, dummy.matrix);
        }
        links.instanceMatrix.needsUpdate = true;

        // Cinematic low-side camera tracking the straining bow & moonlit horizon
        ctx.camera.position.set(
          lerp(-0.4, 1.35, tension) + Math.sin(t * 0.25) * 0.25,
          lerp(1.45, 2.55, tension),
          lerp(9.6, 8.2, tension),
        );
        ctx.camera.lookAt(-0.45, lerp(-0.1, 0.55, tension), -0.6);

        eyebrow.show({ x: 96, y: 84, opacity: 0.9 });
        if (frame.beatIndex === 0) {
          headline.variant('calm', { x: 96, y: 132, opacity: 1.0, glow: 0.14 });
        } else {
          headline.variant('pull', { x: 96, y: 132, opacity: 1.0, glow: 0.2 });
        }
        thesis.show({
          x: 960,
          y: 966,
          opacity: frame.beatIndex === 0 ? 0.68 : 0.96,
          glow: 0.18,
        });
      },
    };
  },
);
