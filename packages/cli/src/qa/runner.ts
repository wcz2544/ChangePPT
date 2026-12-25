import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { buildSingleFileDeck } from '../compiler/bundler.js';
import { launchQABrowser, type BrowserKind, type GpuMode } from './browser.js';
import { generate480pxPreviewStrip, generateContactSheet, type ContactSheetTile } from './contact-sheet.js';

export interface QARunOptions {
  /** Path to built single-file .html OR authoring deck.ts file. */
  htmlPath: string;
  full?: boolean;
  /** Targeted fast mode: seek ONLY this scene id. */
  scene?: string;
  /** Targeted fast mode: seek ONLY this beat id within --scene. */
  beat?: string;
  browser?: BrowserKind;
  gpu?: GpuMode;
  outDir?: string;
  quality?: 'high' | 'balanced' | 'lean';
}

export interface QACheckItem {
  name: string;
  passed: boolean;
  detail: string;
  sourceRef?: string;
}

export interface TransitionMetric {
  id: string;
  fromScene: string;
  toScene: string;
  maeP0VsEnd: number;
  maeP1VsStart: number;
  maeP25VsEnd: number;
  maeP50VsEnd: number;
  maeP50VsStart: number;
  maeP75VsStart: number;
  minMidLuma: number;
  maxMidLuma: number;
  sourceRef?: string;
  passed: boolean;
}

export interface OfflineAudioQAReport {
  supported: boolean;
  passed: boolean;
  sampleRate: number;
  channels: number;
  durationSec: number;
  activeWindowSec: [number, number];
  silenceWindowSec: [number, number];
  allFinite: boolean;
  peak: number;
  activeRmsDbfs: number;
  silenceRmsDbfs: number;
  cueCount: number;
  bedCount: number;
  families: { foley: number; synth: number; bed: number };
  irReady: { hall: boolean; room: boolean };
  error?: string;
}

export interface SceneSourceMapEntry {
  scene: string;
  exit?: string;
  beats: Record<string, string>;
  text: Record<string, string>;
}

export interface DeckSourceMap {
  deck: string;
  scenes: Record<string, SceneSourceMapEntry>;
}

export interface QAReport {
  htmlPath: string;
  fileUrl: string;
  mode: 'targeted' | 'standard' | 'full';
  browser: string;
  executablePath: string;
  gpuMode: GpuMode;
  fullMode: boolean;
  rendererInfo: { vendor: string; renderer: string; webglVersion: string };
  durationMs: number;
  contactSheetPath: string | null;
  preview480Path: string | null;
  typographyAudit: {
    minDisplaySizePx: number | null;
    minBodySizePx: number | null;
    smallTextWarnings: string[];
  };
  checks: QACheckItem[];
  transitions: TransitionMetric[];
  audioQA: OfflineAudioQAReport | null;
  issues: Array<{ check: string; message: string; sourceRef: string | null }>;
  consoleErrors: string[];
  pageErrors: string[];
  externalRequests: string[];
  failedRequests: string[];
  metrics: {
    sceneCount: number;
    transitionCount: number;
    foldP0VsScene0MAE: number | null;
    foldP50VsScene0MAE: number | null;
    foldP50VsScene1MAE: number | null;
    foldP1VsScene1MAE: number | null;
    splitBeforeX: number | null;
    splitAfterDragLeftX: number | null;
    splitAfterDragRightX: number | null;
    splitDragMAE: number | null;
    scene0MeanLuma: number | null;
    scene1MeanLuma: number | null;
    textOverflowCount: number;
    textClippedCount: number;
    maxMountedScenes: number;
    sweep2Geometries: number | null;
    sweep5Geometries: number | null;
    sweep2Textures: number | null;
    sweep5Textures: number | null;
    dominoReplayMAE: number | null;
    contextLostCount: number;
    contextRestoredCount: number;
    contextRestoreLuma: number | null;
    overviewThumbCount: number;
    overviewThumbReadyCount: number;
    responsive1920Luma: number | null;
    targetedSceneLuma: number | null;
  };
  passed: boolean;
}

function savePngRGBA(filePath: string, width: number, height: number, rgba: Uint8Array): void {
  const png = new PNG({ width, height });
  png.data.set(rgba);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function computeMAE(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < len; i += 4) {
    sum += Math.abs(a[i]! - b[i]!);
    sum += Math.abs(a[i + 1]! - b[i + 1]!);
    sum += Math.abs(a[i + 2]! - b[i + 2]!);
    count += 3;
  }
  return sum / Math.max(1, count);
}

function computeMeanLuma(rgba: Uint8Array): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    sum += 0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!;
    count += 1;
  }
  return sum / Math.max(1, count);
}

interface StageCaptureSerialized {
  width: number;
  height: number;
  b64: string;
}

interface InPageTextBound {
  id: string;
  text: string;
  clipped: boolean;
  overflowed: boolean;
}

interface InPageTelemetry {
  inTransition: boolean;
  transitionId: string | null;
  textBounds: InPageTextBound[];
  textOverflowCount: number;
  textClippedCount: number;
  activeDividerX: number | null;
  hasInteractiveDivider?: boolean;
  hasFixedStepSim?: boolean;
  mountedSceneCount: number;
  trackedResources: number;
  glGeometries: number;
  glTextures: number;
  contextLostCount: number;
  contextRestoredCount: number;
  overviewOpen: boolean;
  notesDrawerOpen: boolean;
  shaderErrors: string[];
  fontsLoaded: { display: boolean; body: boolean; mono: boolean };
  fontFamilies: { display: string; body: string; mono: string };
  renderer: { vendor: string; renderer: string; webglVersion: string };
}

type LocalizedStringOrMap = string | Partial<Record<string, string>>;

interface InPageBeatSummary {
  id: string;
  startTick: number;
  endTick: number;
  settleTick: number;
  notes?: LocalizedStringOrMap;
  qa?: { allowBlank?: boolean; expectMinLuma?: number; checkText?: boolean };
}

interface InPageTimelineSummary {
  totalTicks: number;
  ticksPerSecond: number;
  locales?: string[];
  scenes: Array<{
    id: string;
    title?: LocalizedStringOrMap;
    startTick: number;
    endTick: number;
    durationTicks: number;
    exitTransition: string | null;
    exitStartTick: number | null;
    exitEndTick: number | null;
    beats: InPageBeatSummary[];
    textSpecs?: Array<{ id: string; voice: string; size: number }>;
  }>;
}

interface InPageQABridge {
  isReady: boolean;
  seek(tick: number, inputSnapshot?: Record<string, unknown>): Promise<void>;
  captureStage(): { width: number; height: number; rgba: Uint8Array };
  telemetry(): InPageTelemetry;
  verifyAudioOffline?(): Promise<OfflineAudioQAReport>;
  getSourceMap?(): DeckSourceMap | null;
  getTimelineSummary(): InPageTimelineSummary;
}

interface BrowserGlobalLike {
  __CHANGEPPT_QA__?: InPageQABridge;
  __CHANGEPPT_SOURCE_MAP__?: DeckSourceMap;
  open?: (...args: unknown[]) => unknown;
  document: {
    getElementById(id: string): {
      textContent: string | null;
      classList: { contains(c: string): boolean };
      getContext?(id: string): unknown;
    } | null;
    querySelectorAll(sel: string): ArrayLike<{
      classList: { contains(c: string): boolean };
      getAttribute(name: string): string | null;
    }>;
  };
}

function getSourceRef(
  sourceMap: DeckSourceMap | null,
  sceneId: string,
  opts?: { beatId?: string; textId?: string; isExit?: boolean },
): string | undefined {
  const sc = sourceMap?.scenes[sceneId];
  if (!sc) return undefined;
  if (opts?.textId && sc.text[opts.textId]) return sc.text[opts.textId];
  if (opts?.isExit && sc.exit) return sc.exit;
  if (opts?.beatId && sc.beats[opts.beatId]) return sc.beats[opts.beatId];
  return sc.scene;
}

export async function runM0QA(opts: QARunOptions): Promise<QAReport> {
  const t0 = performance.now();
  const inputAbs = path.resolve(opts.htmlPath);
  if (!fs.existsSync(inputAbs)) {
    throw new Error(`QA input file not found: ${inputAbs}`);
  }

  let absHtml = inputAbs;
  let tempBuildDir: string | null = null;
  if (/\.(ts|tsx|mts)$/i.test(inputAbs)) {
    tempBuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'changeppt-qa-build-'));
    const tempOut = path.join(tempBuildDir, 'deck.html');
    await buildSingleFileDeck({ deckPath: inputAbs, outPath: tempOut });
    absHtml = tempOut;
  }

  const fileUrlBase = pathToFileURL(absHtml).href;
  const qualityParam = opts.quality ? `&quality=${opts.quality}` : '';
  const headlessUrl =
    opts.scene && opts.beat
      ? `${fileUrlBase}?headless${qualityParam}#${opts.scene}-${opts.beat}`
      : opts.scene
        ? `${fileUrlBase}?headless${qualityParam}#${opts.scene}`
        : `${fileUrlBase}?headless${qualityParam}`;
  const targetedMode = Boolean(opts.scene);
  const fullMode = Boolean(opts.full) && !targetedMode;
  const mode: QAReport['mode'] = targetedMode ? 'targeted' : fullMode ? 'full' : 'standard';

  const { browser, detected, gpuMode } = await launchQABrowser(opts.browser ?? 'auto', opts.gpu ?? 'd3d11');
  const checks: QACheckItem[] = [];
  const transitions: TransitionMetric[] = [];
  const tiles: ContactSheetTile[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const failedRequests: string[] = [];
  let audioQA: OfflineAudioQAReport | null = null;
  let contactSheetPath: string | null = null;
  let preview480Path: string | null = null;
  let sourceMap: DeckSourceMap | null = null;
  const typographyAudit: QAReport['typographyAudit'] = {
    minDisplaySizePx: null,
    minBodySizePx: null,
    smallTextWarnings: [],
  };

  const metrics: QAReport['metrics'] = {
    sceneCount: 0,
    transitionCount: 0,
    foldP0VsScene0MAE: null,
    foldP50VsScene0MAE: null,
    foldP50VsScene1MAE: null,
    foldP1VsScene1MAE: null,
    splitBeforeX: null,
    splitAfterDragLeftX: null,
    splitAfterDragRightX: null,
    splitDragMAE: null,
    scene0MeanLuma: null,
    scene1MeanLuma: null,
    textOverflowCount: 0,
    textClippedCount: 0,
    maxMountedScenes: 0,
    sweep2Geometries: null,
    sweep5Geometries: null,
    sweep2Textures: null,
    sweep5Textures: null,
    dominoReplayMAE: null,
    contextLostCount: 0,
    contextRestoredCount: 0,
    contextRestoreLuma: null,
    overviewThumbCount: 0,
    overviewThumbReadyCount: 0,
    responsive1920Luma: null,
    targetedSceneLuma: null,
  };
  let rendererInfo = { vendor: '', renderer: '', webglVersion: '' };

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    context.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('file://') && !url.startsWith('data:') && !url.startsWith('blob:') && url !== 'about:blank') {
        externalRequests.push(url);
      }
    });
    context.on('requestfailed', (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
    });

    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('Context Lost')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });

    await page.goto(headlessUrl, { waitUntil: 'load' });
    await page.waitForFunction(
      () => {
        const g = globalThis as unknown as BrowserGlobalLike;
        return Boolean(g.__CHANGEPPT_QA__ && g.__CHANGEPPT_QA__.isReady);
      },
      null,
      { timeout: 25_000 },
    );

    const captureFrame = async (tick: number, inputSnapshot?: Record<string, unknown>) => {
      const res = await page.evaluate(
        async ({ t, snap }): Promise<{ cap: StageCaptureSerialized; tel: InPageTelemetry }> => {
          const g = globalThis as unknown as BrowserGlobalLike & { btoa: (s: string) => string };
          await g.__CHANGEPPT_QA__!.seek(t, snap);
          const cap = g.__CHANGEPPT_QA__!.captureStage();
          const bytes = cap.rgba;
          const chunks: string[] = [];
          const step = 0x8000;
          for (let i = 0; i < bytes.length; i += step) {
            const sub = bytes.subarray(i, Math.min(bytes.length, i + step));
            chunks.push(String.fromCharCode.apply(null, sub as unknown as number[]));
          }
          return {
            cap: { width: cap.width, height: cap.height, b64: g.btoa(chunks.join('')) },
            tel: g.__CHANGEPPT_QA__!.telemetry(),
          };
        },
        { t: tick, snap: inputSnapshot },
      );
      if (res.tel.mountedSceneCount > metrics.maxMountedScenes) {
        metrics.maxMountedScenes = res.tel.mountedSceneCount;
      }
      return {
        width: res.cap.width,
        height: res.cap.height,
        rgba: new Uint8Array(Buffer.from(res.cap.b64, 'base64')),
        tel: res.tel,
      };
    };

    const captureCurrentStage = async () => {
      return await page.evaluate((): { tel: InPageTelemetry; cap: StageCaptureSerialized } => {
        const g = globalThis as unknown as BrowserGlobalLike & { btoa: (s: string) => string };
        const cap = g.__CHANGEPPT_QA__!.captureStage();
        const bytes = cap.rgba;
        const chunks: string[] = [];
        for (let i = 0; i < bytes.length; i += 0x8000) {
          chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + 0x8000)) as unknown as number[]));
        }
        return {
          tel: g.__CHANGEPPT_QA__!.telemetry(),
          cap: { width: cap.width, height: cap.height, b64: g.btoa(chunks.join('')) },
        };
      });
    };

    const bootData = await page.evaluate(() => {
      const g = globalThis as unknown as BrowserGlobalLike;
      const qa = g.__CHANGEPPT_QA__!;
      return {
        summary: qa.getTimelineSummary(),
        tel: qa.telemetry(),
        sourceMap: (qa.getSourceMap ? qa.getSourceMap() : g.__CHANGEPPT_SOURCE_MAP__) ?? null,
      };
    });

    const summary = bootData.summary;
    const initTel = bootData.tel;
    sourceMap = bootData.sourceMap;
    rendererInfo = initTel.renderer;
    metrics.sceneCount = summary.scenes.length;
    metrics.transitionCount = summary.scenes.filter((s) => s.exitTransition !== null).length;

    // Collect typography size telemetry across all scenes for readability audit
    for (const sc of summary.scenes) {
      for (const ts of sc.textSpecs ?? []) {
        if (ts.voice === 'display') {
          typographyAudit.minDisplaySizePx =
            typographyAudit.minDisplaySizePx === null
              ? ts.size
              : Math.min(typographyAudit.minDisplaySizePx, ts.size);
          if (ts.size < 48) {
            typographyAudit.smallTextWarnings.push(`${sc.id}.${ts.id} (display ${ts.size}px < 48px)`);
          }
        } else if (ts.voice === 'body') {
          typographyAudit.minBodySizePx =
            typographyAudit.minBodySizePx === null
              ? ts.size
              : Math.min(typographyAudit.minBodySizePx, ts.size);
          if (ts.size < 24) {
            typographyAudit.smallTextWarnings.push(`${sc.id}.${ts.id} (body ${ts.size}px < 24px)`);
          }
        }
      }
    }

    checks.push({
      name: 'fonts_embedded_loaded',
      passed: initTel.fontsLoaded.display && initTel.fontsLoaded.body && initTel.fontsLoaded.mono,
      detail: `display=${initTel.fontsLoaded.display} (${initTel.fontFamilies.display}), body=${initTel.fontsLoaded.body} (${initTel.fontFamilies.body}), mono=${initTel.fontsLoaded.mono} (${initTel.fontFamilies.mono})`,
    });

    let maxOverflow = 0;
    let maxClipped = 0;
    const textIssues: string[] = [];
    let firstTextSourceRef: string | undefined;

    const recordTextTelemetry = (sceneId: string, beatId: string, tel: InPageTelemetry) => {
      if (tel.textOverflowCount > 0 || tel.textClippedCount > 0) {
        maxOverflow += tel.textOverflowCount;
        maxClipped += tel.textClippedCount;
        for (const tb of tel.textBounds) {
          if (tb.overflowed || tb.clipped) {
            const ref = getSourceRef(sourceMap, sceneId, { textId: tb.id, beatId });
            if (!firstTextSourceRef && ref) firstTextSourceRef = ref;
            textIssues.push(
              `${sceneId}.${tb.id}(${tb.overflowed ? 'overflow' : 'clip'}${ref ? ` @ ${ref}` : ''})`,
            );
          }
        }
      }
    };

    if (targetedMode) {
      // === TARGETED FAST MODE (--scene <id> [--beat <id>]) ===
      const scIdx = summary.scenes.findIndex((s) => s.id === opts.scene);
      if (scIdx === -1) {
        const available = summary.scenes.map((s) => s.id).join(', ');
        checks.push({
          name: 'targeted_scene_exists',
          passed: false,
          detail: `Scene "${opts.scene}" not found (available: ${available})`,
        });
      } else {
        const sc = summary.scenes[scIdx]!;
        const targetBeat = opts.beat
          ? sc.beats.find((b) => b.id === opts.beat)
          : sc.beats[sc.beats.length - 1]!;

        if (!targetBeat) {
          checks.push({
            name: 'targeted_beat_exists',
            passed: false,
            detail: `Beat "${opts.beat}" not found in scene "${sc.id}" (available: ${sc.beats.map((b) => b.id).join(', ')})`,
            sourceRef: getSourceRef(sourceMap, sc.id),
          });
        } else {
          let luma = 0;
          let tel: InPageTelemetry;
          let rgbaForOut: Uint8Array | null = null;
          let capW = 0;
          let capH = 0;

          if (opts.outDir) {
            const cap = await captureFrame(targetBeat.settleTick, { locale: 'zh' });
            luma = computeMeanLuma(cap.rgba);
            tel = cap.tel;
            rgbaForOut = cap.rgba;
            capW = cap.width;
            capH = cap.height;
          } else {
            // Fast in-page luma check avoids 3.7 MB base64 IPC copy when no PNG/contact sheet is written
            const fastRes = await page.evaluate(
              async ({ t }): Promise<{ luma: number; tel: InPageTelemetry; width: number; height: number }> => {
                const g = globalThis as unknown as BrowserGlobalLike;
                await g.__CHANGEPPT_QA__!.seek(t, { locale: 'zh' });
                const cap = g.__CHANGEPPT_QA__!.captureStage();
                const d = cap.rgba;
                let sum = 0;
                let cnt = 0;
                for (let i = 0; i < d.length; i += 4) {
                  sum += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
                  cnt += 1;
                }
                return {
                  luma: sum / Math.max(1, cnt),
                  tel: g.__CHANGEPPT_QA__!.telemetry(),
                  width: cap.width,
                  height: cap.height,
                };
              },
              { t: targetBeat.settleTick },
            );
            luma = fastRes.luma;
            tel = fastRes.tel;
            capW = fastRes.width;
            capH = fastRes.height;
          }

          metrics.targetedSceneLuma = luma;
          const allowBlank = Boolean(targetBeat.qa?.allowBlank);
          const minLuma = targetBeat.qa?.expectMinLuma ?? 4.0;
          const blankOk = allowBlank || (luma >= minLuma && luma <= 250);
          const beatRef = getSourceRef(sourceMap, sc.id, { beatId: targetBeat.id });

          checks.push({
            name: `scene_${sc.id}_beat_${targetBeat.id}_non_blank`,
            passed: blankOk,
            detail: `meanLuma=${luma.toFixed(2)}${allowBlank ? ' (allowBlank=true)' : ` (expected [${minLuma}, 250])`}`,
            sourceRef: beatRef,
          });

          recordTextTelemetry(sc.id, targetBeat.id, tel);
          if (rgbaForOut && opts.outDir) {
            tiles.push({
              label: `${sc.id}:${targetBeat.id}`,
              passed: blankOk && tel.shaderErrors.length === 0 && tel.textOverflowCount === 0 && tel.textClippedCount === 0,
              width: capW,
              height: capH,
              rgba: rgbaForOut,
            });
            savePngRGBA(
              path.join(opts.outDir, `${detected.kind}-targeted-${sc.id}-${targetBeat.id}.png`),
              capW,
              capH,
              rgbaForOut,
            );
          }

          // If no specific --beat requested and scene has an exit transition, also check exit transition
          if (!opts.beat && sc.exitTransition && sc.exitStartTick !== null && sc.exitEndTick !== null && scIdx + 1 < summary.scenes.length) {
            const nextSc = summary.scenes[scIdx + 1]!;
            const sEnd = await captureFrame(Math.max(0, sc.endTick - 1), { locale: 'zh' });
            const nextStart = await captureFrame(nextSc.startTick, { locale: 'zh' });
            const dur = sc.exitEndTick - sc.exitStartTick;
            const p0 = await captureFrame(sc.exitStartTick, { locale: 'zh' });
            const p50 = await captureFrame(sc.exitStartTick + Math.round(dur * 0.5), { locale: 'zh' });
            const p1 = await captureFrame(sc.exitEndTick - 1, { locale: 'zh' });

            const maeP0 = computeMAE(p0.rgba, sEnd.rgba);
            const maeP1 = computeMAE(p1.rgba, nextStart.rgba);
            const maeP50A = computeMAE(p50.rgba, sEnd.rgba);
            const maeP50B = computeMAE(p50.rgba, nextStart.rgba);
            const midLuma = computeMeanLuma(p50.rgba);
            const trRef = getSourceRef(sourceMap, sc.id, { isExit: true });
            const trOk = maeP0 < 5.5 && maeP1 < 5.5 && maeP50A > 4.0 && maeP50B > 4.0 && midLuma > 2.5 && p50.tel.inTransition;

            transitions.push({
              id: sc.exitTransition,
              fromScene: sc.id,
              toScene: nextSc.id,
              maeP0VsEnd: Number(maeP0.toFixed(2)),
              maeP1VsStart: Number(maeP1.toFixed(2)),
              maeP25VsEnd: 0,
              maeP50VsEnd: Number(maeP50A.toFixed(2)),
              maeP50VsStart: Number(maeP50B.toFixed(2)),
              maeP75VsStart: 0,
              minMidLuma: Number(midLuma.toFixed(2)),
              maxMidLuma: Number(midLuma.toFixed(2)),
              sourceRef: trRef,
              passed: trOk,
            });
            checks.push({
              name: `transition_${sc.exitTransition}_targeted`,
              passed: trOk,
              detail: `p0=${maeP0.toFixed(2)}, p1=${maeP1.toFixed(2)}, p50A=${maeP50A.toFixed(2)}, p50B=${maeP50B.toFixed(2)}, midL=${midLuma.toFixed(2)}`,
              sourceRef: trRef,
            });
          }
        }
      }

      // Check shader errors with targeted sourceRef
      const shaderTel = await page.evaluate(() => (globalThis as unknown as BrowserGlobalLike).__CHANGEPPT_QA__!.telemetry());
      checks.push({
        name: 'zero_shader_errors',
        passed: shaderTel.shaderErrors.length === 0,
        detail: shaderTel.shaderErrors.length === 0 ? '0 shader errors' : shaderTel.shaderErrors.join(' | '),
        sourceRef: shaderTel.shaderErrors.length > 0 && opts.scene ? getSourceRef(sourceMap, opts.scene) : undefined,
      });

      metrics.textOverflowCount = maxOverflow;
      metrics.textClippedCount = maxClipped;
      checks.push({
        name: 'text_no_overflow_or_clip',
        passed: maxOverflow === 0 && maxClipped === 0,
        detail:
          maxOverflow === 0 && maxClipped === 0
            ? 'overflow=0, clipped=0'
            : `overflow=${maxOverflow}, clipped=${maxClipped} [${textIssues.slice(0, 6).join('; ')}]`,
        sourceRef: firstTextSourceRef,
      });
    } else {
      // === FULL / STANDARD MODE ===
      const sceneEndCaptures = new Map<number, { rgba: Uint8Array; width: number; height: number }>();
      const sceneStartCaptures = new Map<number, { rgba: Uint8Array; width: number; height: number }>();
      let discoveredSplitScene: InPageTimelineSummary['scenes'][number] | null = null;
      let discoveredFixedStepScene: InPageTimelineSummary['scenes'][number] | null = null;

      if (fullMode) {
        const blankBeats: string[] = [];
        let firstBlankRef: string | undefined;
        let totalBeatChecks = 0;

        for (let i = 0; i < summary.scenes.length; i++) {
          const sc = summary.scenes[i]!;
          const lastBeat = sc.beats[sc.beats.length - 1]!;
          const sStart = await captureFrame(sc.startTick, { locale: 'zh' });
          let sMidFinal: Awaited<ReturnType<typeof captureFrame>> | null = null;

          // Verify EVERY beat start AND settle across BOTH zh and en locales
          const checkLocales: Array<'zh' | 'en'> =
            summary.locales && summary.locales.length > 0
              ? (summary.locales as Array<'zh' | 'en'>)
              : ['zh', 'en'];
          for (let bi = 0; bi < sc.beats.length; bi++) {
            const bt = sc.beats[bi]!;
            const allowBlank = Boolean(bt.qa?.allowBlank);
            const minLuma = bt.qa?.expectMinLuma ?? 4.0;
            for (const loc of checkLocales) {
              // Beat start check (respecting qa.allowBlank)
              const startCap = await captureFrame(bt.startTick, { locale: loc });
              totalBeatChecks += 1;
              const startLuma = computeMeanLuma(startCap.rgba);
              if (!allowBlank && (startLuma < minLuma || startLuma > 250)) {
                const ref = getSourceRef(sourceMap, sc.id, { beatId: bt.id });
                if (!firstBlankRef && ref) firstBlankRef = ref;
                blankBeats.push(`${sc.id}.${bt.id}:start[${loc}](${startLuma.toFixed(1)}${ref ? ` @ ${ref}` : ''})`);
              }
              recordTextTelemetry(sc.id, `${bt.id}:start`, startCap.tel);

              // Beat settle check
              const cap = await captureFrame(bt.settleTick, { locale: loc });
              totalBeatChecks += 1;
              if (cap.tel.hasInteractiveDivider && !discoveredSplitScene) {
                discoveredSplitScene = sc;
              }
              if (cap.tel.hasFixedStepSim && !discoveredFixedStepScene) {
                discoveredFixedStepScene = sc;
              }
              const luma = computeMeanLuma(cap.rgba);
              const beatOk = allowBlank || (luma >= minLuma && luma <= 250);
              if (!beatOk) {
                const ref = getSourceRef(sourceMap, sc.id, { beatId: bt.id });
                if (!firstBlankRef && ref) firstBlankRef = ref;
                blankBeats.push(`${sc.id}.${bt.id}:settle[${loc}](${luma.toFixed(1)}${ref ? ` @ ${ref}` : ''})`);
              }
              recordTextTelemetry(sc.id, bt.id, cap.tel);
              if (bi === sc.beats.length - 1 && loc === checkLocales[0]) {
                sMidFinal = cap;
              }
            }
          }

          const sMid = sMidFinal ?? (await captureFrame(lastBeat.settleTick, { locale: 'zh' }));
          const sEnd = await captureFrame(Math.max(0, sc.endTick - 1), { locale: 'zh' });

          sceneStartCaptures.set(i, { rgba: sStart.rgba, width: sStart.width, height: sStart.height });
          sceneEndCaptures.set(i, { rgba: sEnd.rgba, width: sEnd.width, height: sEnd.height });

          const luma = computeMeanLuma(sMid.rgba);
          if (i === 0) metrics.scene0MeanLuma = luma;
          if (i === 1) metrics.scene1MeanLuma = luma;

          const allowBlank = Boolean(lastBeat.qa?.allowBlank);
          const minLuma = lastBeat.qa?.expectMinLuma ?? 4.0;
          const sceneOk = allowBlank || (luma >= minLuma && luma <= 250);

          tiles.push({
            label: `S${String(i + 1).padStart(2, '0')} ${sc.id}`,
            passed: sceneOk && sMid.tel.textOverflowCount === 0 && sMid.tel.textClippedCount === 0,
            width: sMid.width,
            height: sMid.height,
            rgba: sMid.rgba,
          });

          if (opts.outDir) {
            savePngRGBA(
              path.join(opts.outDir, `${detected.kind}-scene-${String(i + 1).padStart(2, '0')}-${sc.id}.png`),
              sMid.width,
              sMid.height,
              sMid.rgba,
            );
          }
        }

        checks.push({
          name: 'all_scenes_non_blank',
          passed: blankBeats.length === 0,
          detail:
            blankBeats.length === 0
              ? `${summary.scenes.length}/${summary.scenes.length} scenes (${totalBeatChecks} beat×locale samples) visible`
              : `Blank: ${blankBeats.join(', ')}`,
          sourceRef: firstBlankRef,
        });

        // Bilingual check ONLY when deck declares >1 locale (check across scenes, avoiding false fail if Scene 0 is purely visual)
        const declaredLocales = summary.locales ?? ['zh', 'en'];
        if (declaredLocales.length > 1) {
          let maxBiMAE = 0;
          let matchedSceneId = '';
          for (const sc of summary.scenes) {
            const b = sc.beats[sc.beats.length - 1]!;
            const zhCap = await captureFrame(b.settleTick, { locale: 'zh' });
            const enCap = await captureFrame(b.settleTick, { locale: 'en' });
            const mae = computeMAE(zhCap.rgba, enCap.rgba);
            if (mae > maxBiMAE) {
              maxBiMAE = mae;
              matchedSceneId = sc.id;
            }
            if (mae > 0.5) break;
          }
          checks.push({
            name: 'bilingual_text_visible_diff',
            passed: maxBiMAE > 0.5,
            detail: `maxMAE(${matchedSceneId || 'none'}_zh,en)=${maxBiMAE.toFixed(2)}`,
            sourceRef: maxBiMAE <= 0.5 ? getSourceRef(sourceMap, summary.scenes[0]!.id) : undefined,
          });
        }

        // Verify EVERY exit transition at p = 0, 0.25, 0.5, 0.75, 1.0 (end-1)
        let firstTrFailRef: string | undefined;
        for (let i = 0; i < summary.scenes.length - 1; i++) {
          const scA = summary.scenes[i]!;
          const scB = summary.scenes[i + 1]!;
          if (!scA.exitTransition || scA.exitStartTick === null || scA.exitEndTick === null) continue;

          const dur = scA.exitEndTick - scA.exitStartTick;
          const endA = sceneEndCaptures.get(i)!;
          const startB = sceneStartCaptures.get(i + 1)!;

          const p0 = await captureFrame(scA.exitStartTick, { locale: 'zh' });
          const p25 = await captureFrame(scA.exitStartTick + Math.round(dur * 0.25), { locale: 'zh' });
          const p50 = await captureFrame(scA.exitStartTick + Math.round(dur * 0.5), { locale: 'zh' });
          const p75 = await captureFrame(scA.exitStartTick + Math.round(dur * 0.75), { locale: 'zh' });
          const p1 = await captureFrame(scA.exitEndTick - 1, { locale: 'zh' });

          const maeP0 = computeMAE(p0.rgba, endA.rgba);
          const maeP1 = computeMAE(p1.rgba, startB.rgba);
          const maeP25 = computeMAE(p25.rgba, endA.rgba);
          const maeP50A = computeMAE(p50.rgba, endA.rgba);
          const maeP50B = computeMAE(p50.rgba, startB.rgba);
          const maeP75 = computeMAE(p75.rgba, startB.rgba);

          const lumas = [computeMeanLuma(p25.rgba), computeMeanLuma(p50.rgba), computeMeanLuma(p75.rgba)];
          const minMidLuma = Math.min(...lumas);
          const maxMidLuma = Math.max(...lumas);
          const trRef = getSourceRef(sourceMap, scA.id, { isExit: true });

          const ok =
            maeP0 < 5.5 &&
            maeP1 < 5.5 &&
            maeP50A > 4.0 &&
            maeP50B > 4.0 &&
            minMidLuma > 2.5 &&
            p50.tel.inTransition;

          if (!ok && !firstTrFailRef && trRef) firstTrFailRef = trRef;

          transitions.push({
            id: scA.exitTransition,
            fromScene: scA.id,
            toScene: scB.id,
            maeP0VsEnd: Number(maeP0.toFixed(2)),
            maeP1VsStart: Number(maeP1.toFixed(2)),
            maeP25VsEnd: Number(maeP25.toFixed(2)),
            maeP50VsEnd: Number(maeP50A.toFixed(2)),
            maeP50VsStart: Number(maeP50B.toFixed(2)),
            maeP75VsStart: Number(maeP75.toFixed(2)),
            minMidLuma: Number(minMidLuma.toFixed(2)),
            maxMidLuma: Number(maxMidLuma.toFixed(2)),
            sourceRef: trRef,
            passed: ok,
          });

          tiles.push({
            label: `TR ${scA.exitTransition}`,
            passed: ok,
            width: p50.width,
            height: p50.height,
            rgba: p50.rgba,
          });

          if (opts.outDir) {
            savePngRGBA(
              path.join(opts.outDir, `${detected.kind}-tr-${scA.exitTransition}-p50.png`),
              p50.width,
              p50.height,
              p50.rgba,
            );
          }

          if (scA.exitTransition === 'fold') {
            metrics.foldP0VsScene0MAE = maeP0;
            metrics.foldP50VsScene0MAE = maeP50A;
            metrics.foldP50VsScene1MAE = maeP50B;
            metrics.foldP1VsScene1MAE = maeP1;
          }
        }

        const failedTr = transitions.filter((t) => !t.passed);
        const expectedMinTransitions = Math.max(0, summary.scenes.length - 1);
        checks.push({
          name: 'all_transitions_verified',
          passed: transitions.length >= Math.min(1, expectedMinTransitions) && failedTr.length === 0,
          detail:
            failedTr.length === 0
              ? `${transitions.length}/${transitions.length} transitions passed (p=0/0.25/0.5/0.75/1.0)`
              : `Failed: ${failedTr.map((t) => `${t.id}(p0=${t.maeP0VsEnd},p1=${t.maeP1VsStart},p50A=${t.maeP50VsEnd},p50B=${t.maeP50VsStart},minL=${t.minMidLuma}${t.sourceRef ? ` @ ${t.sourceRef}` : ''})`).join('; ')}`,
          sourceRef: firstTrFailRef,
        });

        // Deterministic 120 Hz fixed-step replay determinism check (capability-discovered, no hardcoded IDs)
        const dominoScene = discoveredFixedStepScene;
        if (dominoScene) {
          const targetTick = dominoScene.startTick + Math.round(dominoScene.durationTicks * 0.62);
          await captureFrame(dominoScene.startTick, { locale: 'zh' });
          for (let step = 1; step <= 8; step++) {
            const t = dominoScene.startTick + Math.round((dominoScene.durationTicks * 0.62 * step) / 8);
            await page.evaluate(async (tk) => {
              const g = globalThis as unknown as BrowserGlobalLike;
              await g.__CHANGEPPT_QA__!.seek(tk, { locale: 'zh' });
            }, t);
          }
          const forwardCap = await captureCurrentStage();
          const forwardRgba = new Uint8Array(Buffer.from(forwardCap.cap.b64, 'base64'));

          await page.evaluate(async (tk) => {
            const g = globalThis as unknown as BrowserGlobalLike;
            await g.__CHANGEPPT_QA__!.seek(tk, { locale: 'zh' });
          }, summary.scenes[summary.scenes.length - 1]!.startTick);
          await page.evaluate(async (tk) => {
            const g = globalThis as unknown as BrowserGlobalLike;
            await g.__CHANGEPPT_QA__!.seek(tk, { locale: 'zh' });
          }, 0);
          const jumpCap = await captureFrame(targetTick, { locale: 'zh' });

          metrics.dominoReplayMAE = computeMAE(forwardRgba, jumpCap.rgba);
          checks.push({
            name: 'domino_120hz_replay_determinism',
            passed: metrics.dominoReplayMAE < 0.05,
            detail: `MAE(forwardScrub, randomJump)=${metrics.dominoReplayMAE.toFixed(4)}`,
            sourceRef: metrics.dominoReplayMAE >= 0.05 ? getSourceRef(sourceMap, dominoScene.id) : undefined,
          });
        }

        // 5x full forward/backward sweeps verifying 3-scene sliding window & zero GPU leak
        for (let sweep = 1; sweep <= 5; sweep++) {
          const order =
            sweep % 2 === 1
              ? summary.scenes.map((_, idx) => idx)
              : summary.scenes.map((_, idx) => summary.scenes.length - 1 - idx);
          for (const idx of order) {
            const sc = summary.scenes[idx]!;
            const tel = await page.evaluate(async (tk) => {
              const g = globalThis as unknown as BrowserGlobalLike;
              await g.__CHANGEPPT_QA__!.seek(tk, { locale: 'zh' });
              return g.__CHANGEPPT_QA__!.telemetry();
            }, sc.startTick);
            if (tel.mountedSceneCount > metrics.maxMountedScenes) {
              metrics.maxMountedScenes = tel.mountedSceneCount;
            }
            if (idx === summary.scenes.length - 1 && sweep === 2) {
              metrics.sweep2Geometries = tel.glGeometries;
              metrics.sweep2Textures = tel.glTextures;
            }
          }
          if (sweep === 2 && metrics.sweep2Geometries === null) {
            const tel = await page.evaluate(() => (globalThis as unknown as BrowserGlobalLike).__CHANGEPPT_QA__!.telemetry());
            metrics.sweep2Geometries = tel.glGeometries;
            metrics.sweep2Textures = tel.glTextures;
          }
          if (sweep === 5) {
            const tel = await page.evaluate(() => (globalThis as unknown as BrowserGlobalLike).__CHANGEPPT_QA__!.telemetry());
            metrics.sweep5Geometries = tel.glGeometries;
            metrics.sweep5Textures = tel.glTextures;
          }
        }

        const geoDelta = (metrics.sweep5Geometries ?? 0) - (metrics.sweep2Geometries ?? 0);
        const texDelta = (metrics.sweep5Textures ?? 0) - (metrics.sweep2Textures ?? 0);
        checks.push({
          name: 'sliding_window_3_scenes_5x_sweep_no_leak',
          passed: metrics.maxMountedScenes <= 3 && geoDelta <= 2 && texDelta <= 2,
          detail: `maxMounted=${metrics.maxMountedScenes} (<=3), glGeometries ${metrics.sweep2Geometries}->${metrics.sweep5Geometries} (Δ=${geoDelta}), glTextures ${metrics.sweep2Textures}->${metrics.sweep5Textures} (Δ=${texDelta})`,
        });

        // Deterministic OfflineAudioContext QA (48 kHz stereo)
        audioQA = await page.evaluate(async () => {
          const g = globalThis as unknown as BrowserGlobalLike;
          if (!g.__CHANGEPPT_QA__?.verifyAudioOffline) return null;
          return await g.__CHANGEPPT_QA__.verifyAudioOffline();
        });
        if (audioQA) {
          checks.push({
            name: 'offline_audio_qa_48khz',
            passed: audioQA.passed,
            detail: `cues=${audioQA.cueCount} (foley=${audioQA.families.foley},synth=${audioQA.families.synth},bed=${audioQA.families.bed}), allFinite=${audioQA.allFinite}, peak=${audioQA.peak}, activeRMS=${audioQA.activeRmsDbfs}dBFS, silenceRMS=${audioQA.silenceRmsDbfs}dBFS, irHall=${audioQA.irReady.hall}, irRoom=${audioQA.irReady.room}`,
          });
        } else {
          checks.push({
            name: 'offline_audio_qa_48khz',
            passed: false,
            detail: 'verifyAudioOffline() unavailable on QA bridge',
          });
        }
      } else {
        // Fast standard mode (scene 0, exit transition, scene 1)
        const scene0 = summary.scenes[0]!;
        const scene1 = summary.scenes[1];
        const s0Beat0 = scene0.beats[0]!;
        const s0EndTick = Math.max(0, scene0.endTick - 1);

        const s0Zh = await captureFrame(s0Beat0.settleTick, { locale: 'zh' });
        const s0En = await captureFrame(s0Beat0.settleTick, { locale: 'en' });
        const s0End = await captureFrame(s0EndTick, { locale: 'zh' });
        metrics.scene0MeanLuma = computeMeanLuma(s0Zh.rgba);
        recordTextTelemetry(scene0.id, s0Beat0.id, s0Zh.tel);
        recordTextTelemetry(scene0.id, s0Beat0.id, s0En.tel);

        tiles.push({
          label: `S01 ${scene0.id}`,
          passed: metrics.scene0MeanLuma >= (s0Beat0.qa?.expectMinLuma ?? 4) && metrics.scene0MeanLuma <= 250,
          width: s0Zh.width,
          height: s0Zh.height,
          rgba: s0Zh.rgba,
        });

        if (opts.outDir) {
          savePngRGBA(path.join(opts.outDir, `${detected.kind}-scene0-zh.png`), s0Zh.width, s0Zh.height, s0Zh.rgba);
          savePngRGBA(path.join(opts.outDir, `${detected.kind}-scene0-en.png`), s0En.width, s0En.height, s0En.rgba);
        }

        const allowBlank0 = Boolean(s0Beat0.qa?.allowBlank);
        const minLuma0 = s0Beat0.qa?.expectMinLuma ?? 10;
        checks.push({
          name: 'scene0_non_blank',
          passed: allowBlank0 || (metrics.scene0MeanLuma >= minLuma0 && metrics.scene0MeanLuma < 245),
          detail: `meanLuma=${metrics.scene0MeanLuma.toFixed(2)}`,
          sourceRef: getSourceRef(sourceMap, scene0.id, { beatId: s0Beat0.id }),
        });

        const scene0ZhEnMAE = computeMAE(s0Zh.rgba, s0En.rgba);
        checks.push({
          name: 'bilingual_text_visible_diff',
          passed: scene0ZhEnMAE > 0.5,
          detail: `MAE(scene0_zh, scene0_en)=${scene0ZhEnMAE.toFixed(2)}`,
        });

        if (scene0.exitTransition && scene0.exitStartTick !== null && scene0.exitEndTick !== null && scene1) {
          const trDur = scene0.exitEndTick - scene0.exitStartTick;
          const p0 = await captureFrame(scene0.exitStartTick, { locale: 'zh' });
          const p50 = await captureFrame(scene0.exitStartTick + Math.round(trDur * 0.5), { locale: 'zh' });
          const p1 = await captureFrame(scene0.exitEndTick - 1, { locale: 'zh' });
          const s1Start = await captureFrame(scene1.startTick, { locale: 'zh' });

          metrics.foldP0VsScene0MAE = computeMAE(p0.rgba, s0End.rgba);
          metrics.foldP50VsScene0MAE = computeMAE(p50.rgba, s0End.rgba);
          metrics.foldP50VsScene1MAE = computeMAE(p50.rgba, s1Start.rgba);
          metrics.foldP1VsScene1MAE = computeMAE(p1.rgba, s1Start.rgba);

          const trRef = getSourceRef(sourceMap, scene0.id, { isExit: true });
          const trOk =
            metrics.foldP0VsScene0MAE < 5.5 &&
            metrics.foldP1VsScene1MAE < 5.5 &&
            metrics.foldP50VsScene0MAE > 4.0 &&
            metrics.foldP50VsScene1MAE > 4.0 &&
            p50.tel.inTransition;

          tiles.push({
            label: `TR ${scene0.exitTransition}`,
            passed: trOk,
            width: p50.width,
            height: p50.height,
            rgba: p50.rgba,
          });

          if (opts.outDir) {
            savePngRGBA(path.join(opts.outDir, `${detected.kind}-tr-p50.png`), p50.width, p50.height, p50.rgba);
          }

          checks.push({
            name: 'transition_p0_continuity',
            passed: metrics.foldP0VsScene0MAE < 5.5,
            detail: `MAE(p=0, scene0End)=${metrics.foldP0VsScene0MAE.toFixed(2)}`,
            sourceRef: trRef,
          });
          checks.push({
            name: 'transition_p50_distinct',
            passed: metrics.foldP50VsScene0MAE > 4.0 && metrics.foldP50VsScene1MAE > 4.0 && p50.tel.inTransition,
            detail: `inTransition=${p50.tel.inTransition}, MAE(p0.5,S0)=${metrics.foldP50VsScene0MAE.toFixed(2)}, MAE(p0.5,S1)=${metrics.foldP50VsScene1MAE.toFixed(2)}`,
            sourceRef: trRef,
          });
          checks.push({
            name: 'transition_p1_continuity',
            passed: metrics.foldP1VsScene1MAE < 5.5,
            detail: `MAE(p≈1, scene1Start)=${metrics.foldP1VsScene1MAE.toFixed(2)}`,
            sourceRef: trRef,
          });
        }
      }

      // Real mouse drag check on split-comparator scene (capability-discovered, no hardcoded IDs)
      if (!discoveredSplitScene && !fullMode) {
        for (const sc of summary.scenes) {
          const tel = await page.evaluate(async (tk) => {
            const g = globalThis as unknown as BrowserGlobalLike;
            await g.__CHANGEPPT_QA__!.seek(tk, { locale: 'zh' });
            return g.__CHANGEPPT_QA__!.telemetry();
          }, sc.beats[0]!.settleTick);
          if (tel.hasInteractiveDivider) {
            discoveredSplitScene = sc;
            break;
          }
        }
      }
      const splitScene = discoveredSplitScene;
      if (splitScene) {
        const sBeat = splitScene.beats[0]!;
        const sZh = await captureFrame(sBeat.settleTick, { locale: 'zh' });
        metrics.splitBeforeX = sZh.tel.activeDividerX;
        const startX = Math.round((metrics.splitBeforeX ?? 0.5) * 1280);
        await page.mouse.move(startX, 360);
        await page.mouse.down();
        await page.mouse.move(Math.round(0.22 * 1280), 360, { steps: 10 });
        await page.mouse.up();
        const afterLeft = await captureCurrentStage();
        metrics.splitAfterDragLeftX = afterLeft.tel.activeDividerX;
        const afterLeftRgba = new Uint8Array(Buffer.from(afterLeft.cap.b64, 'base64'));

        await page.mouse.move(Math.round(0.22 * 1280), 360);
        await page.mouse.down();
        await page.mouse.move(Math.round(0.78 * 1280), 360, { steps: 10 });
        await page.mouse.up();
        const afterRight = await captureCurrentStage();
        metrics.splitAfterDragRightX = afterRight.tel.activeDividerX;
        const afterRightRgba = new Uint8Array(Buffer.from(afterRight.cap.b64, 'base64'));
        metrics.splitDragMAE = computeMAE(afterLeftRgba, afterRightRgba);

        if (opts.outDir) {
          savePngRGBA(path.join(opts.outDir, `${detected.kind}-split-left.png`), afterLeft.cap.width, afterLeft.cap.height, afterLeftRgba);
          savePngRGBA(path.join(opts.outDir, `${detected.kind}-split-right.png`), afterRight.cap.width, afterRight.cap.height, afterRightRgba);
        }

        checks.push({
          name: 'split_comparator_mouse_drag',
          passed:
            metrics.splitAfterDragLeftX !== null &&
            metrics.splitAfterDragRightX !== null &&
            metrics.splitAfterDragLeftX < 0.3 &&
            metrics.splitAfterDragRightX > 0.7 &&
            metrics.splitDragMAE > 10,
          detail: `before=${metrics.splitBeforeX?.toFixed(2)}, left=${metrics.splitAfterDragLeftX?.toFixed(2)}, right=${metrics.splitAfterDragRightX?.toFixed(2)}, dragMAE=${metrics.splitDragMAE.toFixed(2)}`,
          sourceRef: getSourceRef(sourceMap, splitScene.id),
        });
      }

      // Simulated WEBGL_lose_context -> restoreContext() recovery test
      // Run on dragged splitScene when present so we verify dividerX persistence across context loss!
      if (fullMode) {
        const targetScene = splitScene ?? summary.scenes[Math.min(1, summary.scenes.length - 1)]!;
        const beforeLoss = await captureFrame(targetScene.beats[0]!.settleTick, { locale: 'zh' });
        const beforeDividerX = beforeLoss.tel.activeDividerX;
        const loseSupported = await page.evaluate(async () => {
          const g = globalThis as unknown as BrowserGlobalLike;
          const canvas = g.document.getElementById('stage') as {
            getContext(id: string): {
              getExtension(name: string): { loseContext(): void; restoreContext(): void } | null;
            } | null;
          } | null;
          const gl = canvas?.getContext('webgl2');
          if (!gl) return false;
          const ext = gl.getExtension('WEBGL_lose_context');
          if (!ext) return false;
          ext.loseContext();
          await new Promise((r) => setTimeout(r, 150));
          ext.restoreContext();
          await new Promise((r) => setTimeout(r, 350));
          return true;
        });
        if (loseSupported) {
          const afterRestore = await captureCurrentStage();
          const afterRgba = new Uint8Array(Buffer.from(afterRestore.cap.b64, 'base64'));
          metrics.contextLostCount = afterRestore.tel.contextLostCount;
          metrics.contextRestoredCount = afterRestore.tel.contextRestoredCount;
          metrics.contextRestoreLuma = computeMeanLuma(afterRgba);
          const restoreMAE = computeMAE(beforeLoss.rgba, afterRgba);
          const afterDividerX = afterRestore.tel.activeDividerX;
          const dividerOk =
            !splitScene ||
            (beforeDividerX !== null &&
              afterDividerX !== null &&
              Math.abs(afterDividerX - beforeDividerX) <= 0.02);
          if (opts.outDir) {
            savePngRGBA(path.join(opts.outDir, `${detected.kind}-after-context-restore.png`), afterRestore.cap.width, afterRestore.cap.height, afterRgba);
          }
          checks.push({
            name: 'webgl_context_loss_recovery',
            passed:
              metrics.contextLostCount >= 1 &&
              metrics.contextRestoredCount >= 1 &&
              metrics.contextRestoreLuma > 5 &&
              restoreMAE < 2.0 &&
              dividerOk &&
              afterRestore.tel.shaderErrors.length === 0,
            detail: `scene=${targetScene.id}, lost=${metrics.contextLostCount}, restored=${metrics.contextRestoredCount}, luma=${metrics.contextRestoreLuma.toFixed(2)}, restoreMAE=${restoreMAE.toFixed(2)}${splitScene ? `, divider=${beforeDividerX?.toFixed(2)}->${afterDividerX?.toFixed(2)}` : ''}`,
          });
        } else {
          checks.push({
            name: 'webgl_context_loss_recovery',
            passed: false,
            detail: 'WEBGL_lose_context extension unavailable',
          });
        }
      }

      metrics.textOverflowCount = maxOverflow;
      metrics.textClippedCount = maxClipped;
      checks.push({
        name: 'text_no_overflow_or_clip',
        passed: maxOverflow === 0 && maxClipped === 0,
        detail:
          maxOverflow === 0 && maxClipped === 0
            ? 'overflow=0, clipped=0'
            : `overflow=${maxOverflow}, clipped=${maxClipped} [${textIssues.slice(0, 6).join('; ')}]`,
        sourceRef: firstTextSourceRef,
      });

      const finalTel = await page.evaluate(() => (globalThis as unknown as BrowserGlobalLike).__CHANGEPPT_QA__!.telemetry());
      checks.push({
        name: 'zero_shader_errors',
        passed: finalTel.shaderErrors.length === 0,
        detail: finalTel.shaderErrors.length === 0 ? '0 shader errors' : finalTel.shaderErrors.join(' | '),
      });

      // === LAYER 2: Real Playwright page.screenshot() & Live Presenter Chrome Spot Checks ===
      const livePage = await context.newPage();
      livePage.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[live] ${m.text()}`);
      });
      livePage.on('pageerror', (e) => pageErrors.push(`[live] ${e.message}`));
      const liveUrl = opts.quality ? `${fileUrlBase}?quality=${opts.quality}` : fileUrlBase;
      await livePage.goto(liveUrl, { waitUntil: 'load' });
      await livePage.waitForTimeout(700);

      if (opts.outDir && fullMode) {
        await livePage.screenshot({ path: path.join(opts.outDir, `${detected.kind}-layer2-landing.png`) });
      }

      if (fullMode) {
        // Overview O (thumbnails!)
        await livePage.keyboard.press('o');
        await livePage.waitForTimeout(450);
        const ovState = await livePage.evaluate(() => {
          const g = globalThis as unknown as BrowserGlobalLike;
          const imgs = Array.from(g.document.querySelectorAll('.cppt-overview-img'));
          const ready = imgs.filter((img) => {
            const src = img.getAttribute('src') ?? '';
            return src.startsWith('data:image/jpeg;base64,') && src.length > 500;
          }).length;
          const modals = Array.from(g.document.querySelectorAll('.cppt-modal.is-open')).length;
          return { total: imgs.length, ready, modals };
        });
        metrics.overviewThumbCount = ovState.total;
        metrics.overviewThumbReadyCount = ovState.ready;
        if (opts.outDir) {
          await livePage.screenshot({ path: path.join(opts.outDir, `${detected.kind}-hud-overview.png`) });
        }
        checks.push({
          name: 'hud_overview_thumbnails',
          passed: ovState.modals >= 1 && ovState.total === summary.scenes.length && ovState.ready === ovState.total,
          detail: `open=${ovState.modals >= 1}, thumbnails=${ovState.ready}/${ovState.total}`,
        });
        await livePage.keyboard.press('Escape');
        await livePage.waitForTimeout(150);

        // Help H + Notes N + Blackout .
        await livePage.keyboard.press('h');
        await livePage.waitForTimeout(150);
        const helpOpen = await livePage.evaluate(
          () => (globalThis as unknown as BrowserGlobalLike).document.querySelectorAll('.cppt-modal.is-open').length > 0,
        );
        if (opts.outDir) {
          await livePage.screenshot({ path: path.join(opts.outDir, `${detected.kind}-layer2-help.png`) });
        }
        await livePage.keyboard.press('Escape');
        await livePage.waitForTimeout(120);

        await livePage.keyboard.press('n');
        await livePage.waitForTimeout(150);
        const notesOpen = await livePage.evaluate(
          () => (globalThis as unknown as BrowserGlobalLike).document.getElementById('cppt-notes-drawer')?.classList.contains('is-open') ?? false,
        );
        if (opts.outDir) {
          await livePage.screenshot({ path: path.join(opts.outDir, `${detected.kind}-layer2-notes.png`) });
        }
        await livePage.keyboard.press('n');
        await livePage.waitForTimeout(120);

        await livePage.keyboard.press('.');
        await livePage.waitForTimeout(160);
        const blackBuf = await livePage.screenshot();
        const blackPng = PNG.sync.read(blackBuf);
        const blackLuma = computeMeanLuma(blackPng.data);
        await livePage.keyboard.press('.');
        await livePage.waitForTimeout(160);
        const restoredBuf = await livePage.screenshot();
        const restoredPng = PNG.sync.read(restoredBuf);
        const restoredLuma = computeMeanLuma(restoredPng.data);

        const blackoutOk = blackLuma < 2.0 && restoredLuma > 4.0;
        checks.push({
          name: 'hud_shortcuts_H_N_blackout',
          passed: helpOpen && notesOpen && blackoutOk,
          detail: `helpOpen=${helpOpen}, notesOpen=${notesOpen}, blackLuma=${blackLuma.toFixed(2)}, restoredLuma=${restoredLuma.toFixed(2)}`,
        });

        // Responsive viewport check at 1920x1080
        await livePage.setViewportSize({ width: 1920, height: 1080 });
        await livePage.waitForTimeout(260);
        const buf1920 = await livePage.screenshot();
        const png1920 = PNG.sync.read(buf1920);
        metrics.responsive1920Luma = computeMeanLuma(png1920.data);
        if (opts.outDir) {
          fs.writeFileSync(path.join(opts.outDir, `${detected.kind}-layer2-1920x1080.png`), buf1920);
        }
        checks.push({
          name: 'responsive_viewport_1920x1080',
          passed: png1920.width === 1920 && png1920.height === 1080 && metrics.responsive1920Luma > 4,
          detail: `${png1920.width}x${png1920.height}, meanLuma=${metrics.responsive1920Luma.toFixed(2)}`,
        });
        await livePage.setViewportSize({ width: 1280, height: 720 });
      }

      // Dual-window P sync check
      const popupPromise = livePage.waitForEvent('popup', { timeout: 5000 }).catch(() => null);
      await livePage.keyboard.press('p');
      const popup = await popupPromise;

      const totalBeats = summary.scenes.reduce((acc, s) => acc + s.beats.length, 0);
      let popupOk = false;
      let popupDetail = 'Popup did not open';
      if (popup) {
        await popup.waitForLoadState('domcontentloaded').catch(() => {});
        await livePage.waitForTimeout(250);
        const beforeText = await popup.evaluate(() => {
          const g = globalThis as unknown as BrowserGlobalLike;
          return g.document.getElementById('cppt-p-counter')?.textContent ?? '';
        });
        if (totalBeats <= 1) {
          // Single-scene single-beat deck (e.g., changeppt init starter): verify counter, #cppt-p-scene title, AND exact expected notes
          const popupState = await popup.evaluate(() => {
            const g = globalThis as unknown as BrowserGlobalLike;
            return {
              deck: g.document.getElementById('cppt-p-deck')?.textContent?.trim() ?? '',
              counter: g.document.getElementById('cppt-p-counter')?.textContent?.trim() ?? '',
              scene: g.document.getElementById('cppt-p-scene')?.textContent?.trim() ?? '',
              notes: g.document.getElementById('cppt-p-notes')?.textContent?.trim() ?? '',
            };
          });
          const FALLBACK_NOTES = '(No speaker notes for this beat.)';
          const localeMatch = popupState.deck.match(/\[(ZH|EN)\]$/i);
          const activeLocale = localeMatch ? localeMatch[1]!.toLowerCase() : null;
          const collectLocalized = (val: LocalizedStringOrMap | undefined): string[] => {
            if (!val) return [];
            if (typeof val === 'string') return val.trim() ? [val.trim()] : [];
            if (activeLocale && typeof val[activeLocale] === 'string' && val[activeLocale]!.trim()) {
              return [val[activeLocale]!.trim()];
            }
            const out: string[] = [];
            for (const v of Object.values(val)) {
              if (typeof v === 'string' && v.trim()) out.push(v.trim());
            }
            return out;
          };
          const s0 = summary.scenes[0];
          const b0 = s0?.beats[0];
          const expectedTitles = collectLocalized(s0?.title);
          const expectedNotes = collectLocalized(b0?.notes);
          const counterOk = popupState.counter.includes('Scene 1/1') && popupState.counter.includes('Beat 1/1');
          const sceneOk = expectedTitles.length > 0
            ? expectedTitles.includes(popupState.scene)
            : popupState.scene.length > 0;
          const notesOk = expectedNotes.length > 0
            ? popupState.notes !== FALLBACK_NOTES && expectedNotes.includes(popupState.notes)
            : popupState.notes === FALLBACK_NOTES;
          popupOk = counterOk && sceneOk && notesOk;
          popupDetail = `singleBeat=true, counter="${popupState.counter}", scene="${popupState.scene}" (expected ${JSON.stringify(expectedTitles)}), notes="${popupState.notes}" (expected ${expectedNotes.length > 0 ? JSON.stringify(expectedNotes) : JSON.stringify([FALLBACK_NOTES])})`;
        } else {
          await livePage.keyboard.press('ArrowRight');
          await livePage.waitForTimeout(300);
          let afterText = await popup.evaluate(() => {
            const g = globalThis as unknown as BrowserGlobalLike;
            return g.document.getElementById('cppt-p-counter')?.textContent ?? '';
          });
          // If Scene 1 had a single beat, the first ArrowRight enters its exit transition;
          // a second press skips directly into Scene 2.
          if (afterText === beforeText) {
            await livePage.keyboard.press('ArrowRight');
            await livePage.waitForTimeout(300);
            afterText = await popup.evaluate(() => {
              const g = globalThis as unknown as BrowserGlobalLike;
              return g.document.getElementById('cppt-p-counter')?.textContent ?? '';
            });
          }
          popupOk = beforeText.length > 0 && afterText.length > 0 && beforeText !== afterText;
          popupDetail = `before="${beforeText}", after="${afterText}"`;
        }
        await popup.close().catch(() => {});
      }
      checks.push({
        name: 'presenter_window_P_file_url_sync',
        passed: popupOk,
        detail: popupDetail,
      });

      // Blocked popup fallback -> automatically opens on-screen N notes drawer + toast
      const blockedPage = await context.newPage();
      await blockedPage.addInitScript(() => {
        const g = globalThis as unknown as BrowserGlobalLike;
        g.open = () => null;
      });
      await blockedPage.goto(liveUrl, { waitUntil: 'load' });
      await blockedPage.waitForTimeout(500);
      await blockedPage.keyboard.press('p');
      await blockedPage.waitForTimeout(200);
      const fallbackState = await blockedPage.evaluate(() => {
        const g = globalThis as unknown as BrowserGlobalLike;
        const drawer = g.document.getElementById('cppt-notes-drawer');
        const toast = g.document.getElementById('cppt-toast');
        return {
          drawerOpen: drawer?.classList.contains('is-open') ?? false,
          toastVisible: toast?.classList.contains('is-visible') ?? false,
          toastText: toast?.textContent ?? '',
        };
      });
      checks.push({
        name: 'presenter_window_blocked_fallback_N',
        passed: fallbackState.drawerOpen && fallbackState.toastVisible,
        detail: `drawerOpen=${fallbackState.drawerOpen}, toastVisible=${fallbackState.toastVisible}, toast="${fallbackState.toastText}"`,
      });

      await blockedPage.close();
      await livePage.close();
    }

    await page.close();
    await context.close();
  } finally {
    await browser.close();
    if (tempBuildDir) {
      try {
        fs.rmSync(tempBuildDir, { recursive: true, force: true });
      } catch {
        // best-effort temp cleanup
      }
    }
  }

  checks.push({
    name: 'zero_external_requests',
    passed: externalRequests.length === 0 && failedRequests.length === 0,
    detail: `external=${externalRequests.length}, failed=${failedRequests.length}`,
  });
  checks.push({
    name: 'zero_console_and_page_errors',
    passed: consoleErrors.length === 0 && pageErrors.length === 0,
    detail: `consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}`,
  });

  if (opts.outDir && tiles.length > 0) {
    const csOut = path.join(opts.outDir, `${detected.kind}-${gpuMode}-contact-sheet.png`);
    const cs = generateContactSheet({ outPath: csOut, tiles });
    contactSheetPath = cs.outPath;

    const sceneOnlyTiles = tiles.filter((t) => !t.label.startsWith('TR '));
    const previewTiles = sceneOnlyTiles.length > 0 ? sceneOnlyTiles : tiles;
    const p480Out = path.join(opts.outDir, `${detected.kind}-${gpuMode}-480px-preview.png`);
    const p480 = generate480pxPreviewStrip({ outPath: p480Out, tiles: previewTiles });
    preview480Path = p480.outPath;
  }

  const issues = checks
    .filter((c) => !c.passed)
    .map((c) => ({
      check: c.name,
      message: c.detail,
      sourceRef: c.sourceRef ?? null,
    }));

  const passed = checks.every((c) => c.passed);
  const report: QAReport = {
    htmlPath: inputAbs,
    fileUrl: fileUrlBase,
    mode,
    browser: detected.kind,
    executablePath: detected.executablePath,
    gpuMode,
    fullMode,
    rendererInfo,
    durationMs: Math.round(performance.now() - t0),
    contactSheetPath,
    preview480Path,
    typographyAudit,
    checks,
    transitions,
    audioQA,
    issues,
    consoleErrors,
    pageErrors,
    externalRequests,
    failedRequests,
    metrics,
    passed,
  };

  if (opts.outDir) {
    fs.mkdirSync(opts.outDir, { recursive: true });
    fs.writeFileSync(
      path.join(opts.outDir, `${detected.kind}-${gpuMode}-qa-report.json`),
      JSON.stringify(report, null, 2),
      'utf8',
    );
  }

  return report;
}
