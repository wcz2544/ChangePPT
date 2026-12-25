import * as THREE from 'three';
import type { Locale, SampleFrame, SceneContext } from '../authoring/types.js';
import { createCinemaMaterial } from '../lookdev/materials.js';
import { createRoundedBoxGeometry } from '../lookdev/geometry.js';
import { clamp01, easeInOutCubic, easeOutBack, easeOutCubic, smoothstep } from './choreography.js';

export interface CorporateTakeoverOptions {
  /** Accent color of the glowing Figma/PPT selection box & handles. */
  accentColor?: string;
  /** Optional custom corporate slide title. */
  boringTitle?: { zh: string; en: string };
  /** Optional takeover replacement title. */
  takeoverTitle?: { zh: string; en: string };
}

export interface CorporateTakeoverHandle {
  group: THREE.Group;
  update(frame: SampleFrame, takeoverProgress: number): void;
  dispose(): void;
}

const SELECTION_BOX_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SELECTION_BOX_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uActive;
  uniform vec2 uSize;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    if (uOpacity < 0.005) discard;
    vec2 p = vUv * uSize;
    vec2 dEdge = min(p, uSize - p);
    float distBorder = min(dEdge.x, dEdge.y);

    // Marching dashed selection border
    float perimeterCoord = (dEdge.y < dEdge.x) ? p.x : p.y;
    float dash = smoothstep(0.45, 0.55, fract(perimeterCoord * 4.6 - uTime * 1.65));
    float stroke = (1.0 - smoothstep(0.015, 0.032, distBorder)) * mix(1.0, 0.45 + 0.55 * dash, uActive);

    // Soft glowing outer halo
    float halo = exp(-distBorder * 16.0) * 0.45;

    // 8 crisp Figma corner & midpoint resize handles
    vec2 corners[8];
    corners[0] = vec2(0.0, 0.0);
    corners[1] = vec2(0.5, 0.0);
    corners[2] = vec2(1.0, 0.0);
    corners[3] = vec2(1.0, 0.5);
    corners[4] = vec2(1.0, 1.0);
    corners[5] = vec2(0.5, 1.0);
    corners[6] = vec2(0.0, 1.0);
    corners[7] = vec2(0.0, 0.5);

    float handleFill = 0.0;
    float handleBorder = 0.0;
    float hHalf = 0.068;
    for (int i = 0; i < 8; i++) {
      vec2 hp = abs(p - corners[i] * uSize);
      float boxD = max(hp.x, hp.y);
      handleFill = max(handleFill, 1.0 - smoothstep(hHalf - 0.012, hHalf, boxD));
      handleBorder = max(handleBorder, (1.0 - smoothstep(hHalf, hHalf + 0.022, boxD)) * smoothstep(hHalf - 0.016, hHalf, boxD));
    }

    vec3 col = uColor * (stroke * 1.55 + halo + handleBorder * 1.8) + vec3(1.0) * handleFill * 1.3;
    float alpha = clamp(max(max(stroke, halo * 0.72), max(handleFill, handleBorder)), 0.0, 1.0) * uOpacity;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

function drawCorporateSlideCanvas(
  canvas: HTMLCanvasElement,
  locale: Locale,
  stateKey: string,
  typedLen: number,
  delFrac: number,
  showCursor: boolean,
  title: { zh: string; en: string },
  takeover: { zh: string; en: string },
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  // Classic painfully dull white/blue corporate PowerPoint template
  ctx.fillStyle = '#f6f7fa';
  ctx.fillRect(0, 0, w, h);

  // Heavy blue header bar
  ctx.fillStyle = '#1b4f8c';
  ctx.fillRect(0, 0, w, 132);
  ctx.fillStyle = '#3b82d6';
  ctx.fillRect(0, 132, w, 10);

  // Footer strip
  ctx.fillStyle = '#e5e9f1';
  ctx.fillRect(0, h - 54, w, 54);
  ctx.fillStyle = '#6b7a90';
  ctx.font = '500 20px "ChangePPT-Mono", "ChangePPT-Body", monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText('CONFIDENTIAL  |  FY2026 Q4 SYNERGY DECK', 48, h - 27);
  ctx.textAlign = 'right';
  ctx.fillText('SLIDE 01 OF 48', w - 48, h - 27);
  ctx.textAlign = 'left';

  // Header text
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 46px "ChangePPT-Body", "ChangePPT-Display"';
  ctx.fillText(locale === 'zh' ? '年度战略汇报 · 模板 v3.2' : 'Annual Strategy Template v3.2', 56, 68);

  // Bullet placeholders being deleted during takeover
  const bullets =
    locale === 'zh'
      ? ['• 1. 项目背景与议程 (Agenda)', '• 2. 核心优势与价值 (Benefits)', '• 3. 关键里程碑与交付 (Deliverables)', '• 4. 跨部门协同推进 (Next Steps)']
      : ['• 1. Executive Agenda & Context', '• 2. Key Benefits & Synergy Drivers', '• 3. Core Milestones & Deliverables', '• 4. Cross-Team Next Steps'];

  const fullTitle = locale === 'zh' ? title.zh : title.en;
  const fullTakeover = locale === 'zh' ? takeover.zh : takeover.en;

  // Strikethrough & fade bullets progressively as delFrac increases
  const bulletVisible = 1 - delFrac;
  if (bulletVisible > 0.02) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.08, bulletVisible);
    ctx.fillStyle = '#2d3748';
    ctx.font = '400 32px "ChangePPT-Body", "ChangePPT-Display"';
    bullets.forEach((b, i) => {
      const y = 370 + i * 74;
      ctx.fillText(b, 84, y);
      if (delFrac > 0.05) {
        const lineW = ctx.measureText(b).width * Math.min(1, delFrac * 1.45 - i * 0.12);
        if (lineW > 0) {
          ctx.fillStyle = '#e11d48';
          ctx.fillRect(84, y - 2, lineW, 4);
          ctx.fillStyle = '#2d3748';
        }
      }
    });
    ctx.restore();
  }

  // Right side boring clip-art pie chart card
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, 1 - delFrac * 1.15);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.fillRect(850, 290, 340, 300);
  ctx.strokeRect(850, 290, 340, 300);
  ctx.fillStyle = '#475569';
  ctx.font = '600 20px "ChangePPT-Body", "ChangePPT-Display"';
  ctx.fillText(locale === 'zh' ? 'Q4 预期增长图' : 'Q4 Projected Pie', 880, 330);
  // Boring blue/gray pie wedges
  const cx = 1020;
  const cy = 468;
  const rad = 82;
  const slices = [
    { a0: 0, a1: 2.5, c: '#2563eb' },
    { a0: 2.5, a1: 4.3, c: '#60a5fa' },
    { a0: 4.3, a1: 5.5, c: '#94a3b8' },
    { a0: 5.5, a1: Math.PI * 2, c: '#cbd5e1' },
  ];
  for (const s of slices) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, rad, s.a0, s.a1);
    ctx.closePath();
    ctx.fillStyle = s.c;
    ctx.fill();
  }
  ctx.restore();

  // Headline: grapheme-by-grapheme deletion of boring title -> typing takeover title
  const isDeleting = stateKey === 'delete';
  let displayHeadline = fullTitle;
  let headlineColor = '#0f172a';
  if (isDeleting) {
    const keep = Math.max(0, Math.round(Array.from(fullTitle).length * (1 - delFrac)));
    displayHeadline = Array.from(fullTitle).slice(0, keep).join('');
  } else if (stateKey === 'type' || stateKey === 'break') {
    const chars = Array.from(fullTakeover);
    displayHeadline = chars.slice(0, Math.min(chars.length, typedLen)).join('');
    headlineColor = '#1d4ed8';
  }

  ctx.fillStyle = headlineColor;
  ctx.font = '700 58px "ChangePPT-Display", "ChangePPT-Body"';
  ctx.fillText(displayHeadline, 76, 250);

  if (showCursor) {
    const tw = ctx.measureText(displayHeadline).width;
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(82 + tw, 214, 5, 70);
  }
}

/**
 * Meta-narrative primitive:
 * Dull white/blue corporate PPT slide -> glowing Figma/PPT selection-box shader with 8 handles ->
 * grapheme-by-grapheme deletion/typing self-editing takeover -> layout breaks into dark 3D stage.
 */
export function createCorporateTakeover(
  ctx: SceneContext,
  opts: CorporateTakeoverOptions = {},
): CorporateTakeoverHandle {
  const group = new THREE.Group();
  ctx.root.add(group);

  const boringTitle = opts.boringTitle ?? {
    zh: '议程 / 简介 / 核心收益',
    en: 'Agenda / Intro / Benefits',
  };
  const takeoverTitle = opts.takeoverTitle ?? {
    zh: '为什么幻灯片必须如此无聊？',
    en: 'Why do slides have to be boring?',
  };

  const slideCanvas = document.createElement('canvas');
  slideCanvas.width = 1280;
  slideCanvas.height = 720;
  const slideTex = ctx.scope.track(new THREE.CanvasTexture(slideCanvas));
  slideTex.colorSpace = THREE.SRGBColorSpace;
  slideTex.minFilter = THREE.LinearFilter;
  slideTex.magFilter = THREE.LinearFilter;

  const cardW = 8.4;
  const cardH = cardW * (9 / 16);

  // Main corporate slide plane with subtle tactile cardstock paper fiber relief under studio IBL
  const cardGeo = ctx.scope.track(new THREE.PlaneGeometry(cardW, cardH, 16, 10));
  const cardMat = createCinemaMaterial(ctx.scope, 'matte-paper', {
    color: '#ffffff',
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.72,
    normalScale: 0.16,
    emissive: '#1e2c48',
    emissiveIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  cardMat.map = slideTex;
  cardMat.emissiveMap = slideTex;
  cardMat.needsUpdate = true;
  const cardMesh = new THREE.Mesh(cardGeo, cardMat);
  group.add(cardMesh);

  // Beveled dark anodized aluminum backing chassis behind corporate card
  const backGeo = ctx.scope.track(createRoundedBoxGeometry(cardW + 0.16, cardH + 0.16, 0.14, 0.04, 2));
  const backMat = createCinemaMaterial(ctx.scope, 'anodized', {
    color: '#202634',
    metalness: 0.82,
    roughness: 0.36,
    envMapIntensity: 1.25,
  });
  const backMesh = new THREE.Mesh(backGeo, backMat);
  backMesh.position.z = -0.08;
  group.add(backMesh);

  // Shattered beveled obsidian/slate shards emerging from behind when layout breaks
  const shardCount = 18;
  const shardGeo = ctx.scope.track(createRoundedBoxGeometry(1.15, 0.68, 0.07, 0.024, 1));
  const shardMat = createCinemaMaterial(ctx.scope, 'obsidian', {
    color: '#263248',
    emissive: '#10203a',
    emissiveIntensity: 0.32,
    metalness: 0.65,
    roughness: 0.3,
    envMapIntensity: 1.3,
  });
  const shards = ctx.scope.track(new THREE.InstancedMesh(shardGeo, shardMat, shardCount));
  group.add(shards);

  // Glowing Figma/PPT selection-box shader overlay
  const selAccent = new THREE.Color(opts.accentColor ?? '#3b9eff');
  const selGeo = ctx.scope.track(new THREE.PlaneGeometry(1, 1));
  const selMat = ctx.scope.track(
    new THREE.ShaderMaterial({
      vertexShader: SELECTION_BOX_VERT,
      fragmentShader: SELECTION_BOX_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uActive: { value: 1 },
        uSize: { value: new THREE.Vector2(5.2, 0.9) },
        uColor: { value: new THREE.Vector3(selAccent.r, selAccent.g, selAccent.b) },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  const selBox = new THREE.Mesh(selGeo, selMat);
  selBox.position.z = 0.06;
  selBox.renderOrder = 4;
  group.add(selBox);

  // Subtle floating 3D corner anchor ring kept cleanly behind the card & typography
  const ringGeo = ctx.scope.track(new THREE.TorusGeometry(2.35, 0.02, 16, 120));
  const ringMat = ctx.scope.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#4f9eff').multiplyScalar(1.2),
      transparent: true,
      opacity: 0.0,
    }),
  );
  const bgRing = new THREE.Mesh(ringGeo, ringMat);
  bgRing.position.z = -3.8;
  group.add(bgRing);

  const dummy = new THREE.Object3D();
  let lastDrawKey = '';

  const update = (frame: SampleFrame, rawProgress: number) => {
    const p = clamp01(rawProgress);
    const t = frame.sceneTimeSec;

    // 0.00 - 0.18: boring slide sits flat & stiff
    // 0.16 - 0.42: Figma selection box snaps onto headline & deletes corporate bullets
    // 0.40 - 0.72: grapheme-by-grapheme typing takeover headline
    // 0.68 - 1.00: layout breaks into rotating 3D stage revealing depth & shards
    const selectAmt = smoothstep(0.14, 0.28, p);
    const deleteAmt = smoothstep(0.24, 0.44, p);
    const typeAmt = smoothstep(0.42, 0.72, p);
    const breakAmt = easeInOutCubic(smoothstep(0.68, 1.0, p));

    const chars = Array.from(frame.locale === 'zh' ? takeoverTitle.zh : takeoverTitle.en);
    const typedLen = Math.round(chars.length * typeAmt);
    const stateKey = p < 0.24 ? 'boring' : p < 0.44 ? 'delete' : p < 0.74 ? 'type' : 'break';
    const cursorOn = p >= 0.22 && p < 0.85 && Math.floor(t * 2.4) % 2 === 0;

    const drawKey = `${frame.locale}|${stateKey}|${typedLen}|${Math.round(deleteAmt * 25)}|${cursorOn ? 1 : 0}`;
    if (drawKey !== lastDrawKey) {
      drawCorporateSlideCanvas(
        slideCanvas,
        frame.locale,
        stateKey,
        typedLen,
        deleteAmt,
        cursorOn,
        boringTitle,
        takeoverTitle,
      );
      slideTex.needsUpdate = true;
      lastDrawKey = drawKey;
    }

    // Animate selection box snapping onto headline region then expanding to wrap the whole slide
    const wrapFull = easeOutBack(smoothstep(0.62, 0.80, p));
    const selW = THREE.MathUtils.lerp(5.4, cardW + 0.35, wrapFull);
    const selH = THREE.MathUtils.lerp(0.95, cardH + 0.32, wrapFull);
    const selX = THREE.MathUtils.lerp(-1.05, 0.0, wrapFull);
    const selY = THREE.MathUtils.lerp(0.68, 0.0, wrapFull);

    selBox.scale.set(selW, selH, 1);
    selBox.position.set(selX, selY, 0.06 + breakAmt * 0.22);
    selMat.uniforms['uSize']!.value.set(selW, selH);
    selMat.uniforms['uTime']!.value = t;
    selMat.uniforms['uOpacity']!.value = selectAmt * (1.0 - smoothstep(0.90, 1.0, p) * 0.25);

    // Whole corporate card tilts into dramatic 3D perspective & recedes cleanly
    group.rotation.set(
      breakAmt * -0.18 + Math.sin(t * 0.5) * 0.025 * breakAmt,
      breakAmt * -0.34 + Math.cos(t * 0.35) * 0.03 * breakAmt,
      breakAmt * 0.03,
    );
    group.position.set(breakAmt * 0.5, breakAmt * -0.1, -breakAmt * 1.45);
    cardMat.emissiveIntensity = THREE.MathUtils.lerp(0.25, 0.48, breakAmt);

    // Background luminous ring emerges cleanly behind the tilted card (never slashes across typography)
    ringMat.opacity = breakAmt * 0.28;
    bgRing.rotation.set(0.18 * breakAmt, t * 0.16, 0.12);
    bgRing.position.z = -3.8;
    bgRing.scale.setScalar(0.85 + easeOutCubic(breakAmt) * 0.2);

    // Scattered 3D depth shards orbit out behind the tilted slide
    for (let i = 0; i < shardCount; i++) {
      const ang = (i / shardCount) * Math.PI * 2 + t * 0.08;
      const rad = 2.6 + (i % 3) * 1.4;
      const burst = easeOutCubic(breakAmt);
      dummy.position.set(
        Math.cos(ang) * rad * burst,
        Math.sin(ang) * (rad * 0.58) * burst,
        -0.35 - burst * (0.8 + (i % 4) * 0.45),
      );
      dummy.rotation.set(burst * (i * 0.4), burst * (i * 0.65 + t * 0.2), ang * 0.3);
      const s = 0.001 + burst * (0.65 + (i % 3) * 0.32);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      shards.setMatrixAt(i, dummy.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    update,
    dispose() {
      ctx.root.remove(group);
    },
  };
}
