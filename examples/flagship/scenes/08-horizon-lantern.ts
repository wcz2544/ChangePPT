import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createLanternField } from '@changeppt/core/primitives/lantern-field';

export default defineScene(
  {
    id: 'horizon-lantern',
    title: { zh: '你能看多远', en: 'How Far You Can See' },
    exit: { transition: 'portal-out', durationTicks: secToTicks(1.2) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 0.76,
      contrast: 1.05,
      bloomStrength: 0.22,
      bloomThreshold: 0.98,
      halation: 0.12,
      chromaticAberration: 0.001,
      vignette: 0.44,
      grain: 0.022,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '08 · 黑暗山谷中的视距', en: '08 · VISIBILITY IN THE VALLEY' },
        style: { voice: 'mono', size: 20, color: '#ffdfa8', align: 'center', maxWidth: 920 },
      },
      headline: {
        kind: 'variants',
        values: {
          single: { zh: '黑暗中，你只能看见脚下一圈', en: 'In the dark, you see one lantern pool' },
          dawn: { zh: '直到天亮，群山才显现真实轮廓', en: 'Only dawn reveals the full mountain range' },
        },
        style: { voice: 'display', size: 58, color: '#fff9ee', align: 'center', maxWidth: 1260 },
      },
      sub: {
        kind: 'copy',
        value: {
          zh: '不是因为问题突然出现，而是光终于照到了远处。',
          en: 'The peaks did not suddenly appear — the light finally reached them.',
        },
        style: { voice: 'body', size: 25, color: '#fff0d6', align: 'center', maxWidth: 1180 },
      },
    },
    beats: [
      {
        id: 'single',
        enterTicks: secToTicks(0.9),
        holdTicks: secToTicks(1.4),
        page: '75,025',
        notes: {
          zh: '浓雾里只有一盏孤灯。绝大多数关于未来的争论，都发生在彼此视距只有十米的时候。',
          en: 'One lantern in thick fog. Most arguments about the future happen while everyone can only see ten meters ahead.',
        },
      },
      {
        id: 'sunrise',
        enterTicks: secToTicks(2.8),
        holdTicks: secToTicks(2.0),
        page: '75,025',
        notes: {
          zh: '成千上万盏灯火升起，金色黎明终于漫过山脊。标题锚定在深靛色天顶带，即使日出峰值也保持锐利可读。',
          en: 'Thousands of lanterns wake the valley and golden dawn crests the ridge. Copy stays anchored inside the deep indigo zenith band so contrast remains razor-sharp at peak sunrise.',
        },
      },
    ],
    audio: [
      { id: 'lan-bed', kind: 'bed', instrument: 'choir', gain: 0.14, durationSec: 1.2 },
      { id: 'lan-wind', kind: 'foley', instrument: 'wind', beatId: 'single', gain: 0.28 },
      {
        id: 'lan-pad',
        kind: 'synth',
        instrument: 'pad',
        beatId: 'sunrise',
        notes: [53, 60, 65, 69],
        gain: 0.26,
        durationSec: 3.2,
      },
      {
        id: 'lan-bell',
        kind: 'synth',
        instrument: 'bell',
        beatId: 'sunrise',
        offsetSec: 1.2,
        notes: [69, 76, 81],
        arpeggioSec: 0.15,
        gain: 0.2,
        durationSec: 2.2,
      },
      { id: 'lan-exit', kind: 'foley', instrument: 'whoosh', trigger: 'transition', gain: 0.28 },
    ],
  },
  (ctx) => {
    const field = createLanternField(ctx, { count: 240 });

    // Proper fullscreen NDC deep-indigo zenith scrim drawn cleanly above sun & lanterns so headline stays razor-sharp!
    const scrimGeo = ctx.scope.track(new THREE.PlaneGeometry(2, 2));
    const scrimMat = ctx.scope.track(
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
            // Top twilight indigo band covering upper 40% (headline sits near vUv.y = 0.83..0.90)
            float topMask = smoothstep(0.60, 0.80, vUv.y);
            // Soft bottom espresso band keeping closing subtitle crisp over horizon
            float botMask = 1.0 - smoothstep(0.08, 0.22, vUv.y);
            vec3 topCol = vec3(0.012, 0.02, 0.062);
            vec3 botCol = vec3(0.024, 0.014, 0.012);
            float alpha = max(topMask * 0.92, botMask * 0.84);
            vec3 col = mix(botCol, topCol, step(0.5, vUv.y));
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    const scrim = new THREE.Mesh(scrimGeo, scrimMat);
    scrim.frustumCulled = false;
    scrim.renderOrder = 20;
    ctx.root.add(scrim);

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const sub = ctx.text('sub');

    return {
      sample(frame) {
        const p =
          frame.beatIndex === 0
            ? 0.04 + frame.beatProgress * 0.24
            : 0.28 + frame.beatProgress * 0.72;
        field.update(frame, p);

        eyebrow.show({ x: 960, y: 74, opacity: 0.94 });
        if (frame.beatIndex === 0) {
          headline.variant('single', { x: 960, y: 122, opacity: 1.0, glow: 0.16 });
        } else {
          headline.variant('dawn', { x: 960, y: 122, opacity: 1.0, glow: 0.16 });
        }
        sub.show({ x: 960, y: 964, opacity: 0.94 });
      },
    };
  },
);
