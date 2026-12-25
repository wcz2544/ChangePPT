import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { easeInOutCubic, lerp } from '@changeppt/core/primitives/choreography';

function drawFinalCorporateSlide(canvas: HTMLCanvasElement, locale: 'zh' | 'en'): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  // Classic austere white corporate Q&A slide
  ctx.fillStyle = '#f8f9fc';
  ctx.fillRect(0, 0, w, h);

  // Thin corporate blue header bar
  ctx.fillStyle = '#1b4f8c';
  ctx.fillRect(0, 0, w, 92);
  ctx.fillStyle = '#3b82d6';
  ctx.fillRect(0, 92, w, 6);

  // Subtle footer
  ctx.fillStyle = '#e7ebf2';
  ctx.fillRect(0, h - 52, w, 52);
  ctx.fillStyle = '#64748b';
  ctx.font = '500 18px "ChangePPT-Mono", "ChangePPT-Body", monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(locale === 'zh' ? '一度之后  ·  ONE DEGREE OFF' : 'ONE DEGREE OFF  ·  FINALE', 46, h - 26);
  ctx.textAlign = 'right';
  ctx.fillText('1', w - 46, h - 26);

  // Centered austere headline
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 84px "ChangePPT-Display", "ChangePPT-Body"';
  ctx.fillText(locale === 'zh' ? '欢迎提问' : 'Any questions?', w * 0.5, h * 0.44);

  // Minimal underline rule
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(w * 0.5 - 72, h * 0.535, 144, 5);

  ctx.fillStyle = '#475569';
  ctx.font = '400 28px "ChangePPT-Body", "ChangePPT-Display"';
  ctx.fillText(
    locale === 'zh' ? '感谢聆听  ·  Thank you' : 'Thank you for your time',
    w * 0.5,
    h * 0.615,
  );
}

export default defineScene(
  {
    id: 'any-questions',
    title: { zh: '欢迎提问', en: 'Any Questions?' },
    hud: { theme: 'dark', font: 'mono' },
    postfx: {
      exposure: 1.02,
      contrast: 1.03,
      bloomStrength: 0.24,
      bloomThreshold: 0.92,
      halation: 0.14,
      chromaticAberration: 0.0009,
      vignette: 0.42,
      grain: 0.02,
    },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '13  ·  倾斜角 = +1.0°', en: '13  ·  TILT ANGLE = +1.0°' },
        style: { voice: 'mono', size: 20, color: '#8ac8ff', align: 'center', maxWidth: 820 },
      },
      thesis: {
        kind: 'copy',
        value: {
          zh: '当某种力量能改写世界，我们必须先想清楚自己究竟想要什么。',
          en: 'When something can rewrite the world, first decide what we actually want.',
        },
        style: { voice: 'body', size: 28, color: '#f3f7ff', align: 'center', maxWidth: 1320 },
      },
      colophon: {
        kind: 'copy',
        value: {
          zh: 'ChangePPT  ·  零外部依赖 WebGL 2 离线演播引擎',
          en: 'ChangePPT  ·  Zero-Network Offline WebGL 2 Presentation Engine',
        },
        style: { voice: 'mono', size: 18, color: '#7fa4d4', align: 'center', maxWidth: 1120 },
      },
    },
    beats: [
      {
        id: 'calm',
        enterTicks: secToTicks(0.7),
        holdTicks: secToTicks(1.5),
        page: '1',
        notes: {
          zh: '感谢聆听。假装一切回到了最初平淡无奇的白底企业结束页：“欢迎提问”。页码静静显示 1。',
          en: 'Deceptively return to the plain white corporate closing slide: "Any questions?" Page reads 1.',
        },
      },
      {
        id: 'tilt',
        enterTicks: secToTicks(1.8),
        holdTicks: secToTicks(3.6),
        page: '1',
        notes: {
          zh: '【终幕】整张幻灯片在深渊之上缓缓倾斜整整 1.0°，一声清澈钟鸣与低频共振落下：“当某种力量能改写世界，我们必须先想清楚自己究竟想要什么。” 保持安静两秒。',
          en: '[FINALE] The entire rendered slide card tilts by exactly 1.0° over the abyss backdrop on a single crystalline bell and resonant sub drone. Pause in silence for two seconds.',
        },
      },
    ],
    audio: [
      { id: 'fin-bed', kind: 'bed', instrument: 'hum', gain: 0.11, durationSec: 1.4 },
      { id: 'fin-bell', kind: 'synth', instrument: 'bell', beatId: 'tilt', note: 76, gain: 0.34, durationSec: 4.0 },
      { id: 'fin-sub', kind: 'synth', instrument: 'sub', beatId: 'tilt', note: 36, gain: 0.3, durationSec: 4.2 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#05070e');
    ctx.camera.position.set(0, 0, 9.2);
    ctx.camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight('#dcebff', '#0b101d', 1.15);
    const key = new THREE.DirectionalLight('#f4f8ff', 1.85);
    key.position.set(-4, 5, 9);
    const rim = new THREE.DirectionalLight('#5aaeff', 1.5);
    rim.position.set(5, -4, -3);
    ctx.root.add(hemi, key, rim);

    // Subtle deep abyss horizon hairline reference behind the tilting card so the 1.0° offset is unmistakably felt!
    const refLineGeo = ctx.scope.track(new THREE.BoxGeometry(14.5, 0.018, 0.018));
    const refLineMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#4fa3ff').multiplyScalar(1.35),
        transparent: true,
        opacity: 0.0,
      }),
    );
    const refLine = new THREE.Mesh(refLineGeo, refLineMat);
    refLine.position.set(0, 0, -0.35);
    ctx.root.add(refLine);

    // White corporate slide CanvasTexture rendered cleanly per locale
    const slideCanvas = document.createElement('canvas');
    slideCanvas.width = 1280;
    slideCanvas.height = 720;
    const slideTex = ctx.scope.track(new THREE.CanvasTexture(slideCanvas));
    slideTex.colorSpace = THREE.SRGBColorSpace;
    slideTex.minFilter = THREE.LinearFilter;
    slideTex.magFilter = THREE.LinearFilter;
    let renderedLocale: 'zh' | 'en' | null = null;

    const cardGroup = new THREE.Group();
    const cardW = 8.4;
    const cardH = cardW * (9 / 16);

    const faceGeo = ctx.scope.track(new THREE.PlaneGeometry(cardW, cardH));
    const faceMat = ctx.scope.track(
      new THREE.MeshStandardMaterial({
        map: slideTex,
        emissive: new THREE.Color('#1c2638'),
        emissiveMap: slideTex,
        emissiveIntensity: 0.34,
        roughness: 0.65,
        metalness: 0.05,
      }),
    );
    const face = new THREE.Mesh(faceGeo, faceMat);
    face.position.z = 0.07;
    cardGroup.add(face);

    const slabGeo = ctx.scope.track(new THREE.BoxGeometry(cardW + 0.14, cardH + 0.14, 0.12));
    const slabMat = ctx.scope.track(
      new THREE.MeshStandardMaterial({
        color: '#182132',
        metalness: 0.72,
        roughness: 0.35,
      }),
    );
    cardGroup.add(new THREE.Mesh(slabGeo, slabMat));

    // Luminous thin edge frame accentuating the exact 1° tilt angle
    const frameEdges = new THREE.EdgesGeometry(slabGeo);
    ctx.scope.track(frameEdges);
    const frameMat = ctx.scope.track(
      new THREE.LineBasicMaterial({
        color: '#6dbbff',
        transparent: true,
        opacity: 0.35,
      }),
    );
    cardGroup.add(new THREE.LineSegments(frameEdges, frameMat));

    ctx.root.add(cardGroup);

    const eyebrow = ctx.text('eyebrow');
    const thesis = ctx.text('thesis');
    const colophon = ctx.text('colophon');

    return {
      sample(frame) {
        if (renderedLocale !== frame.locale) {
          drawFinalCorporateSlide(slideCanvas, frame.locale);
          slideTex.needsUpdate = true;
          renderedLocale = frame.locale;
        }

        const tiltP = frame.beatIndex === 0 ? 0.0 : easeInOutCubic(frame.beatProgress);
        const tiltRad = THREE.MathUtils.degToRad(1.0) * tiltP;

        // Subtle zoom pullback into the dark abyss while rotating literally 1.0 degree!
        cardGroup.rotation.set(0, 0, -tiltRad);
        cardGroup.scale.setScalar(lerp(1.0, 0.94, tiltP));
        cardGroup.position.set(0, lerp(0.05, 0.16, tiltP), 0);

        refLineMat.opacity = tiltP * 0.78;
        frameMat.opacity = 0.2 + tiltP * 0.7;

        ctx.camera.position.set(0, 0, lerp(9.0, 9.7, tiltP));
        ctx.camera.lookAt(0, 0, 0);

        eyebrow.show({ x: 960, y: 80, opacity: tiltP * 0.92 });
        thesis.show({ x: 960, y: 928, opacity: 0.3 + tiltP * 0.7, glow: 0.16 * tiltP });
        colophon.show({ x: 960, y: 988, opacity: tiltP * 0.72 });
      },
    };
  },
);
