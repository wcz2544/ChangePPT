import * as THREE from 'three';
import type {
  DeckFontManifest,
  EmbeddedFontMetrics,
  FontVoice,
  Locale,
  PrecomputedLineRun,
  PrecomputedTextLayout,
  TextAlign,
  TextAnimateMode,
  TextBoundsTelemetry,
  TextDrawOptions,
  TextHandle,
  TextSpec,
} from '../authoring/types.js';
import { formatCounterValue, resolveLocaleText } from '../authoring/define.js';
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../player/clock.js';
import { GPU_TEXT_INSTANCED_FRAG, GPU_TEXT_INSTANCED_VERT } from './shaders.js';

const ATLAS_SIZE = 2048;
const MAX_ATLAS_PAGES = 3;
const SAFE_PADDING_PX = 4;
const MAX_INSTANCES = 512;

interface AtlasPage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  cursorX: number;
  cursorY: number;
  rowHeight: number;
  dirty: boolean;
}

interface AtlasEntry {
  pageIndex: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Logical rendered size in design px (including safe padding). */
  logicalWidth: number;
  logicalHeight: number;
  /** Anchor offset so baseline/align positions text crisply. */
  padPx: number;
  overflowed: boolean;
}

interface DrawRequest {
  id: string;
  text: string;
  voice: FontVoice;
  size: number;
  weight: number;
  lineHeight: number;
  color: string;
  align: TextAlign;
  maxWidth: number;
  animate: TextAnimateMode;
  opts: TextDrawOptions;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function parseHexToLinearRGBA(hex: string, opacity: number): [number, number, number, number] {
  const clean = hex.trim().replace('#', '');
  let r = 1;
  let g = 1;
  let b = 1;
  if (clean.length === 3) {
    r = parseInt(clean[0]! + clean[0]!, 16) / 255;
    g = parseInt(clean[1]! + clean[1]!, 16) / 255;
    b = parseInt(clean[2]! + clean[2]!, 16) / 255;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) / 255;
    g = parseInt(clean.slice(2, 4), 16) / 255;
    b = parseInt(clean.slice(4, 6), 16) / 255;
  }
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b), Math.max(0, Math.min(1, opacity))];
}

// Strict zh-CN kinsoku (避头尾) rules matching CLI compiler layout.ts
const NO_LINE_START = new Set('，。！？；：、》」』】）…—·”’.,!?;:)]}%'.split(''));
const NO_LINE_END = new Set('《「『【（([{¥$“‘\u00A0'.split(''));

function isCjkChar(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x3000 && cp <= 0x303f) ||
    (cp >= 0xff00 && cp <= 0xffef)
  );
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  if (!text) return [''];
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
    return text.split('\n');
  }
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    const tokens: string[] = [];
    // Tokenize into words (Latin/digits) or individual CJK chars/punctuation
    let buf = '';
    for (const ch of para) {
      if (isCjkChar(ch) || ch === ' ') {
        if (buf) {
          tokens.push(buf);
          buf = '';
        }
        tokens.push(ch);
      } else {
        buf += ch;
      }
    }
    if (buf) tokens.push(buf);

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      const candidate = current + tok;
      if (current.length > 0 && ctx.measureText(candidate).width > maxWidth) {
        if (tok.length === 1 && NO_LINE_START.has(tok)) {
          // Keep punctuation attached to end of line
          current = candidate;
          lines.push(current.replace(/[ \t]+$/g, ''));
          current = '';
          continue;
        }
        const lastChar = current[current.length - 1] ?? '';
        if (NO_LINE_END.has(lastChar) && current.length > 1) {
          lines.push(current.slice(0, -1).replace(/[ \t]+$/g, ''));
          current = lastChar + tok.replace(/^[ \t]+/g, '');
          continue;
        }
        lines.push(current.replace(/[ \t]+$/g, ''));
        current = tok === ' ' ? '' : tok;
      } else {
        current = candidate;
      }
    }
    if (current.length > 0) {
      lines.push(current.replace(/[ \t]+$/g, ''));
    }
  }
  return lines.length > 0 ? lines : [''];
}

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

export class GPUTextEngine {
  private readonly pages: AtlasPage[] = [];
  private readonly cache = new Map<string, AtlasEntry>();
  private readonly measureCanvas: HTMLCanvasElement;
  private readonly measureCtx: CanvasRenderingContext2D;

  private readonly fontsLoaded: Record<FontVoice, boolean> = {
    display: false,
    body: false,
    mono: false,
  };
  private readonly fontFamilies: Record<FontVoice, string> = {
    display: 'ChangePPT-Display',
    body: 'ChangePPT-Body',
    mono: 'ChangePPT-Mono',
  };
  private readonly fontMetrics: Partial<Record<FontVoice, EmbeddedFontMetrics>> = {};
  private readonly bakedLayouts = new Map<string, PrecomputedTextLayout>();
  private readonly bakedLayoutsByText = new Map<string, PrecomputedTextLayout>();

  private readonly overlayScene = new THREE.Scene();
  private readonly overlayCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly pageMeshes: Array<{
    mesh: THREE.Mesh;
    geo: THREE.InstancedBufferGeometry;
    mat: THREE.ShaderMaterial;
    transformAttr: THREE.InstancedBufferAttribute;
    uvAttr: THREE.InstancedBufferAttribute;
    colorAttr: THREE.InstancedBufferAttribute;
    effectsAttr: THREE.InstancedBufferAttribute;
    clipAttr: THREE.InstancedBufferAttribute;
    count: number;
  }> = [];

  private drawQueue: DrawRequest[] = [];
  private lastTelemetry: TextBoundsTelemetry[] = [];
  private dprScale = 1;

  constructor(dpr: number) {
    this.dprScale = Math.max(1, Math.min(2, dpr || 1));
    this.measureCanvas = document.createElement('canvas');
    this.measureCanvas.width = 64;
    this.measureCanvas.height = 64;
    const mctx = this.measureCanvas.getContext('2d');
    if (!mctx) throw new Error('Canvas2D context unavailable for GPU text rasterization.');
    this.measureCtx = mctx;
    this.createAtlasPage();
  }

  getFontsLoaded(): Record<FontVoice, boolean> {
    return { ...this.fontsLoaded };
  }

  getFontFamilies(): Record<FontVoice, string> {
    return { ...this.fontFamilies };
  }

  getLastTelemetry(): TextBoundsTelemetry[] {
    return this.lastTelemetry;
  }

  async loadEmbeddedFonts(manifest?: DeckFontManifest): Promise<void> {
    if (!manifest) return;
    this.bakedLayouts.clear();
    this.bakedLayoutsByText.clear();
    if (manifest.layouts) {
      for (const layout of Object.values(manifest.layouts)) {
        this.bakedLayouts.set(
          `${layout.voice}|${Math.round(layout.sizePx)}|${Math.round(layout.maxWidthPx)}|${layout.sourceText}`,
          layout,
        );
        const fallbackKey = `${layout.voice}|${Math.round(layout.sizePx)}|${layout.sourceText}`;
        if (!this.bakedLayoutsByText.has(fallbackKey)) {
          this.bakedLayoutsByText.set(fallbackKey, layout);
        }
      }
    }
    const voices: FontVoice[] = ['display', 'body', 'mono'];
    const loads = voices.map(async (voice) => {
      const payload = manifest.fonts[voice];
      if (!payload) return;
      this.fontFamilies[voice] = payload.family;
      if (payload.metrics) {
        this.fontMetrics[voice] = payload.metrics;
      }
      const bytes = decodeBase64ToBytes(payload.base64);
      const face = new FontFace(payload.family, bytes.buffer as ArrayBuffer, {
        style: 'normal',
        weight: voice === 'mono' ? '400' : '100 900',
        display: 'block',
      });
      try {
        const loaded = await face.load();
        document.fonts.add(loaded);
        this.fontsLoaded[voice] = loaded.status === 'loaded';
      } catch (err) {
        console.error(`[ChangePPT] Failed to load embedded font "${voice}" (${payload.family}):`, err);
        this.fontsLoaded[voice] = false;
      }
    });
    await Promise.all(loads);
    this.clearCache();
  }

  setDpr(dpr: number): void {
    const next = Math.max(1, Math.min(2, dpr || 1));
    if (Math.abs(next - this.dprScale) > 0.05) {
      this.dprScale = next;
      this.clearCache();
    }
  }

  clearCache(): void {
    this.cache.clear();
    for (const page of this.pages) {
      page.ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      page.cursorX = 2;
      page.cursorY = 2;
      page.rowHeight = 0;
      page.dirty = true;
    }
  }

  /**
   * Rebuilds WebGL-bound atlas textures, instanced geometries, and shader materials
   * after a `webglcontextrestored` event while keeping loaded FontFaces and layouts intact.
   */
  rebuildGPU(): void {
    for (const pm of this.pageMeshes) {
      this.overlayScene.remove(pm.mesh);
      pm.geo.dispose();
      pm.mat.dispose();
    }
    for (const page of this.pages) {
      page.texture.dispose();
    }
    this.pageMeshes.length = 0;
    this.pages.length = 0;
    this.cache.clear();
    this.createAtlasPage();
  }

  private createAtlasPage(): AtlasPage {
    if (this.pages.length >= MAX_ATLAS_PAGES) {
      throw new Error(`GPU text atlas exceeded maximum ${MAX_ATLAS_PAGES} pages (${ATLAS_SIZE}x${ATLAS_SIZE}).`);
    }
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Failed to create Canvas2D atlas page.');
    ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.flipY = true;
    texture.colorSpace = THREE.NoColorSpace;

    const page: AtlasPage = {
      canvas,
      ctx,
      texture,
      cursorX: 2,
      cursorY: 2,
      rowHeight: 0,
      dirty: true,
    };
    const pageIndex = this.pages.length;
    this.pages.push(page);

    // Build instanced mesh for this page
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseQuad.index;
    geo.setAttribute('position', baseQuad.getAttribute('position'));
    geo.setAttribute('uv', baseQuad.getAttribute('uv'));

    const transformArr = new Float32Array(MAX_INSTANCES * 4);
    const uvArr = new Float32Array(MAX_INSTANCES * 4);
    const colorArr = new Float32Array(MAX_INSTANCES * 4);
    const effectsArr = new Float32Array(MAX_INSTANCES * 4);
    const clipArr = new Float32Array(MAX_INSTANCES * 4);

    const transformAttr = new THREE.InstancedBufferAttribute(transformArr, 4);
    const uvAttr = new THREE.InstancedBufferAttribute(uvArr, 4);
    const colorAttr = new THREE.InstancedBufferAttribute(colorArr, 4);
    const effectsAttr = new THREE.InstancedBufferAttribute(effectsArr, 4);
    const clipAttr = new THREE.InstancedBufferAttribute(clipArr, 4);

    transformAttr.setUsage(THREE.DynamicDrawUsage);
    uvAttr.setUsage(THREE.DynamicDrawUsage);
    colorAttr.setUsage(THREE.DynamicDrawUsage);
    effectsAttr.setUsage(THREE.DynamicDrawUsage);
    clipAttr.setUsage(THREE.DynamicDrawUsage);

    geo.setAttribute('aInstanceTransform', transformAttr);
    geo.setAttribute('aInstanceUV', uvAttr);
    geo.setAttribute('aInstanceColor', colorAttr);
    geo.setAttribute('aInstanceEffects', effectsAttr);
    geo.setAttribute('aInstanceClip', clipAttr);
    geo.instanceCount = 0;

    const mat = new THREE.ShaderMaterial({
      vertexShader: GPU_TEXT_INSTANCED_VERT,
      fragmentShader: GPU_TEXT_INSTANCED_FRAG,
      uniforms: {
        uAtlas: { value: texture },
        uDesignSize: { value: new THREE.Vector2(DESIGN_WIDTH, DESIGN_HEIGHT) },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10 + pageIndex;
    this.overlayScene.add(mesh);

    this.pageMeshes.push({
      mesh,
      geo,
      mat,
      transformAttr,
      uvAttr,
      colorAttr,
      effectsAttr,
      clipAttr,
      count: 0,
    });

    baseQuad.dispose();
    return page;
  }

  private fontString(voice: FontVoice, pxSize: number, weight: number): string {
    const family = this.fontFamilies[voice];
    if (voice === 'mono') {
      // Allow CJK characters inside mono copy to fall back strictly to embedded subsetted ChangePPT-Body
      return `${weight} ${pxSize.toFixed(2)}px "${family}", "${this.fontFamilies.body}"`;
    }
    // Strictly reference embedded family only (never generic system fallback so FontFace errors are caught honestly)
    return `${weight} ${pxSize.toFixed(2)}px "${family}"`;
  }

  private lookupBakedLayout(
    voice: FontVoice,
    text: string,
    sizePx: number,
    maxWidth: number,
  ): PrecomputedTextLayout | null {
    const exact = this.bakedLayouts.get(`${voice}|${Math.round(sizePx)}|${Math.round(maxWidth)}|${text}`);
    if (exact) return exact;
    const byText = this.bakedLayoutsByText.get(`${voice}|${Math.round(sizePx)}|${text}`);
    if (byText && Math.abs(byText.maxWidthPx - maxWidth) <= 1.5) return byText;
    return null;
  }

  private allocateAndRasterize(
    text: string,
    voice: FontVoice,
    size: number,
    weight: number,
    bakedLine?: PrecomputedLineRun,
  ): AtlasEntry {
    const segTag = bakedLine?.segments && bakedLine.segments.length > 1 ? `|seg:${bakedLine.segments.length}` : '';
    const key = `${voice}|${weight}|${size.toFixed(1)}|${this.dprScale.toFixed(2)}${segTag}|${text}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const rasterScale = this.dprScale;
    const pxSize = Math.max(8, size * rasterScale);
    const padPx = SAFE_PADDING_PX * rasterScale;

    this.measureCtx.font = this.fontString(voice, pxSize, weight);
    const fm = this.fontMetrics[voice];

    // Lock vertical ascent/descent to baked subset-SFNT font metrics for <= 1px cross-browser baseline consistency
    const useSegments = bakedLine?.segments && bakedLine.segments.length > 1 ? bakedLine.segments : null;
    const m = this.measureCtx.measureText(text);
    const metricAscent = fm ? Math.ceil(Math.abs(fm.ascenderEm) * pxSize) : 0;
    const metricDescent = fm ? Math.ceil(Math.abs(fm.descenderEm) * pxSize) : 0;

    let left = Math.ceil(Math.max(0, m.actualBoundingBoxLeft ?? 0));
    let right = Math.ceil(Math.max(m.width, m.actualBoundingBoxRight ?? m.width));
    if (useSegments) {
      let pen = 0;
      let maxRight = 0;
      for (let i = 0; i < useSegments.length; i++) {
        const seg = useSegments[i]!;
        if (i > 0 && seg.gapBeforeEm) {
          pen += seg.gapBeforeEm * pxSize;
        }
        const sm = this.measureCtx.measureText(seg.text);
        const segRight = pen + Math.max(sm.width, sm.actualBoundingBoxRight ?? sm.width);
        if (segRight > maxRight) maxRight = segRight;
        const segLeft = Math.max(0, sm.actualBoundingBoxLeft ?? 0);
        if (i === 0 && segLeft > left) left = Math.ceil(segLeft);
        pen += sm.width;
      }
      right = Math.ceil(Math.max(right, maxRight));
      left = Math.max(left, 1);
    }

    const ascent = Math.ceil(
      Math.max(
        metricAscent,
        pxSize * 0.78,
        m.actualBoundingBoxAscent ?? pxSize * 0.8,
      ),
    );
    const descent = Math.ceil(
      Math.max(
        metricDescent,
        pxSize * 0.22,
        m.actualBoundingBoxDescent ?? pxSize * 0.25,
      ),
    );

    const tileW = Math.min(ATLAS_SIZE - 8, Math.max(4, Math.ceil(left + right + padPx * 2)));
    const tileH = Math.min(ATLAS_SIZE - 8, Math.max(4, Math.ceil(ascent + descent + padPx * 2)));

    // Find a page with enough room
    let pageIndex = this.pages.length - 1;
    let page = this.pages[pageIndex]!;
    if (page.cursorX + tileW + 2 > ATLAS_SIZE) {
      page.cursorX = 2;
      page.cursorY += page.rowHeight + 2;
      page.rowHeight = 0;
    }
    if (page.cursorY + tileH + 2 > ATLAS_SIZE) {
      if (this.pages.length < MAX_ATLAS_PAGES) {
        page = this.createAtlasPage();
        pageIndex = this.pages.length - 1;
      } else {
        // Evict and clear oldest cache if all pages fill (rare in normal decks)
        this.clearCache();
        pageIndex = 0;
        page = this.pages[0]!;
      }
    }

    const x = page.cursorX;
    const y = page.cursorY;
    page.cursorX += tileW + 2;
    page.rowHeight = Math.max(page.rowHeight, tileH);

    const ctx = page.ctx;
    ctx.save();
    ctx.clearRect(x, y, tileW, tileH);
    ctx.font = this.fontString(voice, pxSize, weight);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if (useSegments) {
      let pen = x + padPx + left;
      for (let i = 0; i < useSegments.length; i++) {
        const seg = useSegments[i]!;
        if (i > 0 && seg.gapBeforeEm) {
          pen += seg.gapBeforeEm * pxSize;
        }
        ctx.fillText(seg.text, pen, y + padPx + ascent);
        pen += this.measureCtx.measureText(seg.text).width;
      }
    } else {
      ctx.fillText(text, x + padPx + left, y + padPx + ascent);
    }
    ctx.restore();

    // Edge-alpha overflow guard: inspect the 1px outer border of the padded tile
    let overflowed = false;
    try {
      const img = ctx.getImageData(x, y, tileW, tileH).data;
      // Top & bottom border rows
      for (let col = 0; col < tileW; col++) {
        if (img[col * 4 + 3]! > 10 || img[((tileH - 1) * tileW + col) * 4 + 3]! > 10) {
          overflowed = true;
          break;
        }
      }
      if (!overflowed) {
        // Left & right border cols
        for (let row = 0; row < tileH; row++) {
          if (img[row * tileW * 4 + 3]! > 10 || img[(row * tileW + (tileW - 1)) * 4 + 3]! > 10) {
            overflowed = true;
            break;
          }
        }
      }
    } catch {
      overflowed = false;
    }

    page.dirty = true;

    // Texture has flipY = true, so Canvas y=0 corresponds to UV v=1
    const u0 = x / ATLAS_SIZE;
    const u1 = (x + tileW) / ATLAS_SIZE;
    const v1 = 1 - y / ATLAS_SIZE;
    const v0 = 1 - (y + tileH) / ATLAS_SIZE;

    const entry: AtlasEntry = {
      pageIndex,
      u0,
      v0,
      u1,
      v1,
      logicalWidth: tileW / rasterScale,
      logicalHeight: tileH / rasterScale,
      padPx: SAFE_PADDING_PX,
      overflowed,
    };
    this.cache.set(key, entry);
    return entry;
  }

  private hiddenIds = new Set<string>();

  beginFrame(): void {
    this.drawQueue = [];
    this.hiddenIds.clear();
  }

  createHandle(id: string, spec: TextSpec, getLocale: () => Locale): TextHandle {
    const enqueue = (text: string, opts: TextDrawOptions) => {
      if (!text || this.hiddenIds.has(id) || (opts.opacity !== undefined && opts.opacity <= 0.001)) return;
      this.drawQueue.push({
        id,
        text,
        voice: spec.style.voice,
        size: spec.style.size,
        weight: spec.style.weight ?? (spec.style.voice === 'display' ? 700 : 400),
        lineHeight: spec.style.lineHeight ?? 1.24,
        color: opts.color ?? spec.style.color,
        align: opts.align ?? spec.style.align ?? 'left',
        maxWidth: opts.maxWidth ?? spec.style.maxWidth ?? DESIGN_WIDTH - 120,
        animate: spec.animate ?? 'run',
        opts,
      });
    };

    return {
      id,
      spec,
      show(opts: TextDrawOptions) {
        if (spec.kind === 'copy') {
          enqueue(resolveLocaleText(spec.value, getLocale()), opts);
        }
      },
      variant(key: string, opts: TextDrawOptions) {
        if (spec.kind === 'variants') {
          const val = spec.values[key];
          if (val !== undefined) {
            enqueue(resolveLocaleText(val, getLocale()), opts);
          }
        }
      },
      counter(value: number, opts: TextDrawOptions) {
        if (spec.kind === 'counter') {
          enqueue(formatCounterValue(value, spec.format, getLocale()), opts);
        }
      },
      hide: () => {
        this.hiddenIds.add(id);
        this.drawQueue = this.drawQueue.filter((q) => q.id !== id);
      },
    };
  }

  renderToStage(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
    // Reset per-page counters
    for (const pm of this.pageMeshes) {
      pm.count = 0;
    }
    const telemetry: TextBoundsTelemetry[] = [];

    for (const req of this.drawQueue) {
      this.measureCtx.font = this.fontString(req.voice, req.size, req.weight);
      const baked = this.lookupBakedLayout(req.voice, req.text, req.size, req.maxWidth);
      const lines = baked ? baked.lines.map((l) => l.text) : wrapTextLines(this.measureCtx, req.text, req.maxWidth);
      const bakedLines = baked?.lines ?? null;
      const lineStep = req.size * req.lineHeight;
      const scaleX = req.opts.scaleX ?? req.opts.scale ?? 1;
      const scaleY = req.opts.scaleY ?? req.opts.scale ?? 1;
      const opacity = req.opts.opacity ?? 1;
      const rot = req.opts.rotation ?? 0;
      const blurX = req.opts.blurX ?? 0;
      const blurY = req.opts.blurY ?? 0;
      const glow = req.opts.glow ?? 0;
      const clip = req.opts.clip ?? [-1000, -1000, DESIGN_WIDTH + 1000, DESIGN_HEIGHT + 1000];
      const [r, g, b, a] = parseHexToLinearRGBA(req.color, opacity);

      const totalGraphemes =
        req.animate === 'glyph' ? lines.reduce((acc, l) => acc + splitGraphemes(l).length, 0) : lines.length;
      const reveal = Math.max(0, Math.min(1, req.opts.reveal ?? 1));
      let glyphCursor = 0;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let anyOverflow = false;
      let usedPage = 0;

      for (let li = 0; li < lines.length; li++) {
        const line = lines[li]!;
        if (!line) continue;
        const lineY = req.opts.y + li * lineStep * scaleY;

        if (req.animate === 'glyph') {
          const glyphs = splitGraphemes(line);
          const fullW = this.measureCtx.measureText(line).width * scaleX;
          let penX =
            req.align === 'center'
              ? req.opts.x - fullW * 0.5
              : req.align === 'right'
                ? req.opts.x - fullW
                : req.opts.x;

          for (const ch of glyphs) {
            glyphCursor += 1;
            const gAlpha = Math.max(0, Math.min(1, (reveal * totalGraphemes - (glyphCursor - 1)) * 1.4));
            const adv = this.measureCtx.measureText(ch).width * scaleX;
            if (gAlpha > 0.004 && ch.trim().length > 0) {
              const entry = this.allocateAndRasterize(ch, req.voice, req.size, req.weight);
              usedPage = entry.pageIndex;
              anyOverflow = anyOverflow || entry.overflowed;
              const drawW = entry.logicalWidth * scaleX;
              const drawH = entry.logicalHeight * scaleY;
              const cx = penX + adv * 0.5;
              const cy = lineY + drawH * 0.5 - entry.padPx * scaleY;
              this.pushInstance(
                entry.pageIndex,
                cx,
                cy,
                drawW,
                drawH,
                entry.u0,
                entry.v0,
                entry.u1,
                entry.v1,
                r,
                g,
                b,
                a * gAlpha,
                rot,
                blurX,
                blurY,
                glow,
                clip,
              );
              minX = Math.min(minX, cx - drawW * 0.5 + entry.padPx * scaleX);
              maxX = Math.max(maxX, cx + drawW * 0.5 - entry.padPx * scaleX);
              minY = Math.min(minY, cy - drawH * 0.5 + entry.padPx * scaleY);
              maxY = Math.max(maxY, cy + drawH * 0.5 - entry.padPx * scaleY);
            }
            penX += adv;
          }
        } else {
          const entry = this.allocateAndRasterize(
            line,
            req.voice,
            req.size,
            req.weight,
            bakedLines?.[li],
          );
          usedPage = entry.pageIndex;
          anyOverflow = anyOverflow || entry.overflowed;
          const drawW = entry.logicalWidth * scaleX;
          const drawH = entry.logicalHeight * scaleY;
          const contentW = (entry.logicalWidth - entry.padPx * 2) * scaleX;
          const cx =
            req.align === 'center'
              ? req.opts.x
              : req.align === 'right'
                ? req.opts.x - contentW * 0.5
                : req.opts.x + contentW * 0.5;
          const cy = lineY + drawH * 0.5 - entry.padPx * scaleY;

          const lineReveal =
            lines.length > 1
              ? Math.max(0, Math.min(1, (reveal * lines.length - li) * 1.25))
              : reveal;

          if (lineReveal > 0.004) {
            this.pushInstance(
              entry.pageIndex,
              cx,
              cy,
              drawW,
              drawH,
              entry.u0,
              entry.v0,
              entry.u1,
              entry.v1,
              r,
              g,
              b,
              a * lineReveal,
              rot,
              blurX,
              blurY,
              glow,
              clip,
            );
            minX = Math.min(minX, cx - contentW * 0.5);
            maxX = Math.max(maxX, cx + contentW * 0.5);
            minY = Math.min(minY, lineY);
            maxY = Math.max(maxY, lineY + (entry.logicalHeight - entry.padPx * 2) * scaleY);
          }
        }
      }

      if (Number.isFinite(minX)) {
        const clipped = minX < 0 || minY < 0 || maxX > DESIGN_WIDTH || maxY > DESIGN_HEIGHT;
        telemetry.push({
          id: req.id,
          text: req.text,
          voice: req.voice,
          x: Math.round(minX * 10) / 10,
          y: Math.round(minY * 10) / 10,
          width: Math.round((maxX - minX) * 10) / 10,
          height: Math.round((maxY - minY) * 10) / 10,
          clipped,
          overflowed: anyOverflow,
          atlasPage: usedPage,
        });
      }
    }

    // Upload dirty atlas textures
    for (const page of this.pages) {
      if (page.dirty) {
        page.texture.needsUpdate = true;
        page.dirty = false;
      }
    }

    // Update instance counts and render directly into Stage_Linear BEFORE transitions
    let hasAny = false;
    for (const pm of this.pageMeshes) {
      pm.geo.instanceCount = pm.count;
      pm.mesh.visible = pm.count > 0;
      if (pm.count > 0) {
        pm.transformAttr.needsUpdate = true;
        pm.uvAttr.needsUpdate = true;
        pm.colorAttr.needsUpdate = true;
        pm.effectsAttr.needsUpdate = true;
        pm.clipAttr.needsUpdate = true;
        hasAny = true;
      }
    }

    this.lastTelemetry = telemetry;
    if (!hasAny) return;

    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.overlayScene, this.overlayCamera);
    renderer.autoClear = prevAutoClear;
  }

  private pushInstance(
    pageIndex: number,
    cx: number,
    cy: number,
    w: number,
    h: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    r: number,
    g: number,
    b: number,
    a: number,
    rot: number,
    blurX: number,
    blurY: number,
    glow: number,
    clip: [number, number, number, number],
  ): void {
    const pm = this.pageMeshes[pageIndex];
    if (!pm || pm.count >= MAX_INSTANCES) return;
    const i = pm.count;
    const i4 = i * 4;
    const tArr = pm.transformAttr.array as Float32Array;
    tArr[i4] = cx;
    tArr[i4 + 1] = cy;
    tArr[i4 + 2] = w;
    tArr[i4 + 3] = h;

    const uArr = pm.uvAttr.array as Float32Array;
    uArr[i4] = u0;
    uArr[i4 + 1] = v0;
    uArr[i4 + 2] = u1;
    uArr[i4 + 3] = v1;

    const cArr = pm.colorAttr.array as Float32Array;
    cArr[i4] = r;
    cArr[i4 + 1] = g;
    cArr[i4 + 2] = b;
    cArr[i4 + 3] = a;

    const eArr = pm.effectsAttr.array as Float32Array;
    eArr[i4] = rot;
    eArr[i4 + 1] = blurX;
    eArr[i4 + 2] = blurY;
    eArr[i4 + 3] = glow;

    const clArr = pm.clipAttr.array as Float32Array;
    clArr[i4] = clip[0];
    clArr[i4 + 1] = clip[1];
    clArr[i4 + 2] = clip[2];
    clArr[i4 + 3] = clip[3];

    pm.count += 1;
  }

  dispose(): void {
    for (const pm of this.pageMeshes) {
      pm.geo.dispose();
      pm.mat.dispose();
    }
    for (const page of this.pages) {
      page.texture.dispose();
    }
    this.pageMeshes.length = 0;
    this.pages.length = 0;
    this.cache.clear();
  }
}
