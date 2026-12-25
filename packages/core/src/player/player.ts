import * as THREE from 'three';
import type {
  AnySceneDef,
  DeckDef,
  InputSnapshot,
  Locale,
  PostFXConfig,
  QATelemetry,
  QAStageCapture,
  QualityTier,
  SampleFrame,
  SceneContext,
  SceneInstance,
  SceneRenderLayerHook,
  TextHandle,
  TransitionDef,
  TransitionInstance,
} from '../authoring/types.js';
import { resolveLocaleText } from '../authoring/define.js';
import {
  buildTimeline,
  clampTick,
  DESIGN_HEIGHT,
  DESIGN_WIDTH,
  resolveTimelineFrame,
  TICKS_PER_SECOND,
  ticksToSec,
  type Timeline,
} from './clock.js';
import { PresenterHUD } from './hud.js';
import { PresenterNotesController } from './presenter-notes.js';
import { installQABridge } from './qa-bridge.js';
import { SceneScope, SharedResourceRegistry } from './scope.js';
import { AdaptiveQualityMonitor, computeRenderSize, QUALITY_PROFILES, resolveQualityTier } from '../render/quality.js';
import { RenderPipeline } from '../render/postfx.js';
import { GPUTextEngine } from '../render/text-engine.js';
import { ChangePPTAudioEngine } from '../audio/engine.js';
import { renderOfflineAudioQA } from '../audio/offline-qa.js';
import { applySceneEnvironment } from '../lookdev/environment.js';

type PointerDragHandler = (
  deltaXNorm: number,
  normX: number,
  normY: number,
  phase: 'down' | 'move' | 'up',
) => void;

interface MountedScene {
  sceneIndex: number;
  def: AnySceneDef;
  root: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  scope: SceneScope;
  instance: SceneInstance;
  textHandles: Map<string, TextHandle>;
  customStageRenderer: SceneRenderLayerHook | null;
  postFxOverrides: Partial<PostFXConfig> | null;
  pointerDragHandler: PointerDragHandler | null;
  pointerOverride: number | null;
  capabilities: Set<'interactive-divider' | 'fixed-step-sim'>;
}

export interface DeckPlayerOptions {
  canvas?: HTMLCanvasElement;
  uiRoot?: HTMLElement;
  deck: DeckDef;
  transitions?: Record<string, TransitionDef>;
}

export class DeckPlayer {
  public readonly timeline: Timeline;
  public readonly ready: Promise<void>;

  private readonly deck: DeckDef;
  private readonly canvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;
  private readonly headless: boolean;
  private readonly transitionRegistry = new Map<string, TransitionDef>();
  private readonly transitionInstances = new Map<string, TransitionInstance>();
  private readonly sharedRegistry = new SharedResourceRegistry();
  private readonly mounted = new Map<number, MountedScene>();
  private readonly sceneOverrides = new Map<string, number>();
  private readonly shaderErrors: string[] = [];
  private readonly qualityMonitor: AdaptiveQualityMonitor;
  private readonly audioEngine: ChangePPTAudioEngine;

  private renderer!: THREE.WebGLRenderer;
  private pipeline!: RenderPipeline;
  private textEngine!: GPUTextEngine;
  private hud!: PresenterHUD;
  private notesCtrl!: PresenterNotesController;
  private thumbCanvas: HTMLCanvasElement | null = null;
  private thumbCtx: CanvasRenderingContext2D | null = null;
  private thumbRT: THREE.WebGLRenderTarget | null = null;
  private contextLostCount = 0;
  private contextRestoredCount = 0;

  private quality: QualityTier = 'balanced';
  private locale: Locale = 'zh';
  private width = 1280;
  private height = 720;
  private sceneWidth = 1280;
  private sceneHeight = 720;
  private dpr = 1;

  private currentTick = 0;
  private rafId: number | null = null;
  private lastPerfTime = 0;
  private autoplay = false;
  private muted = false;
  private blackout = false;
  private contextLost = false;
  private disposed = false;
  private isReadyFlag = false;
  private disposedLeakCount = 0;
  private elapsedStartMs = performance.now();

  private activeInput: {
    pointerX: number;
    pointerY: number;
    pointerDown: boolean;
    keys: Set<string>;
  } = {
    pointerX: 0.5,
    pointerY: 0.5,
    pointerDown: false,
    keys: new Set<string>(),
  };

  private pointerDownPos: { x: number; y: number } | null = null;
  private lastPointerNormX = 0.5;
  private pointerDragged = false;
  private activeDragSceneIndex: number | null = null;
  private activeInputSnapshot: InputSnapshot | null = null;
  private lastRenderedSceneId = '';
  private lastRenderedBeatId = '';
  private lastRenderedBeatIndex = 0;
  private lastInTransition = false;
  private lastTransitionId: string | null = null;
  private lastTransitionProgress = 0;

  constructor(opts: DeckPlayerOptions) {
    this.deck = opts.deck;
    this.timeline = buildTimeline(opts.deck);

    const params = new URLSearchParams(window.location.search);
    this.headless = params.has('headless');
    this.qualityMonitor = new AdaptiveQualityMonitor(!this.headless, 34.0);
    this.audioEngine = new ChangePPTAudioEngine(this.headless);
    this.quality = resolveQualityTier(params.get('quality') ?? opts.deck.quality ?? 'balanced');
    const urlLocale = params.get('locale');
    if (urlLocale === 'zh' || urlLocale === 'en') {
      this.locale = urlLocale;
    } else {
      this.locale = opts.deck.defaultLocale ?? 'zh';
    }

    if (opts.deck.transitions) {
      for (const [k, v] of Object.entries(opts.deck.transitions)) {
        this.transitionRegistry.set(k, v);
      }
    }
    if (opts.transitions) {
      for (const [k, v] of Object.entries(opts.transitions)) {
        this.transitionRegistry.set(k, v);
      }
    }

    const canvas = opts.canvas ?? (document.getElementById('stage') as HTMLCanvasElement | null);
    if (!canvas) throw new Error('Missing <canvas id="stage"> element.');
    this.canvas = canvas;

    const uiRoot = opts.uiRoot ?? (document.getElementById('ui') as HTMLElement | null);
    if (!uiRoot) throw new Error('Missing <div id="ui"> element.');
    this.uiRoot = uiRoot;

    this.initRenderer();
    this.notesCtrl = new PresenterNotesController(this.uiRoot);
    this.hud = new PresenterHUD(
      this.uiRoot,
      this.timeline,
      {
        onNext: () => this.stepNext(),
        onPrev: () => this.stepPrev(),
        onHome: () => this.jumpToScene(0),
        onEnd: () => this.jumpToScene(this.timeline.scenes.length - 1),
        onJumpScene: (idx) => this.jumpToScene(idx),
        onToggleAutoplay: () => {
          this.autoplay = !this.autoplay;
          this.syncChrome();
        },
        onToggleMute: () => {
          this.muted = !this.muted;
          this.audioEngine.setMuted(this.muted);
          this.syncChrome();
        },
        onToggleFullscreen: () => this.toggleFullscreen(),
        onToggleNotesDrawer: () => {
          this.notesCtrl.toggleDrawer();
        },
        onOpenPresenterWindow: () => {
          this.notesCtrl.openPresenterWindow();
        },
        onToggleBlackout: () => {
          this.blackout = !this.blackout;
          this.audioEngine.setSilenced(this.blackout || this.contextLost);
          this.renderCurrentFrame();
        },
        onToggleLocale: () => {
          this.locale = this.locale === 'zh' ? 'en' : 'zh';
          this.renderCurrentFrame();
          this.syncChrome();
        },
        onCaptureOverviewThumbnail: (sceneIndex) => this.captureOverviewThumbnail(sceneIndex),
      },
      this.headless,
    );

    this.bindEvents();
    this.applyInitialHash();

    this.ready = this.boot();
    if (this.headless) {
      installQABridge({
        ready: this.ready,
        isReady: this.isReadyFlag,
        timeline: this.timeline,
        locales: this.deck.locales ?? ['zh', 'en'],
        seekDeterministic: (tick, inputSnapshot) => this.seekDeterministic(tick, inputSnapshot),
        captureStageRGBA: () => this.captureStageRGBA(),
        getTelemetry: () => this.getTelemetry(),
        verifyAudioOffline: () => renderOfflineAudioQA(this.deck),
        getSourceMap: () => window.__CHANGEPPT_SOURCE_MAP__ ?? null,
      });
      // Patch getter dynamically so isReady stays accurate
      Object.defineProperty(window.__CHANGEPPT_QA__!, 'isReady', {
        get: () => this.isReadyFlag,
        configurable: true,
      });
    }
  }

  private initRenderer(): void {
    const cssW = Math.max(1, window.innerWidth || 1280);
    const cssH = Math.max(1, window.innerHeight || 720);
    const sizes = computeRenderSize(cssW, cssH, window.devicePixelRatio || 1, this.quality);
    this.width = sizes.width;
    this.height = sizes.height;
    this.sceneWidth = sizes.sceneWidth;
    this.sceneHeight = sizes.sceneHeight;
    this.dpr = sizes.dpr;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.headless,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.width, this.height, false);
    this.canvas.style.setProperty('width', '100vw');
    this.canvas.style.setProperty('height', '100vh');
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = true;

    // Hook shader compilation diagnostics honestly
    this.renderer.debug.checkShaderErrors = true;
    this.renderer.debug.onShaderError = (_gl, _program, vs, fs) => {
      const gl = this.renderer.getContext();
      const vsLog = gl.getShaderInfoLog(vs) || '';
      const fsLog = gl.getShaderInfoLog(fs) || '';
      const msg = `ShaderError: VS=[${vsLog.trim()}] FS=[${fsLog.trim()}]`;
      this.shaderErrors.push(msg);
      console.error('[ChangePPT]', msg);
    };

    this.pipeline = new RenderPipeline(
      this.renderer,
      this.width,
      this.height,
      this.sceneWidth,
      this.sceneHeight,
      this.quality,
    );
    this.textEngine = new GPUTextEngine(this.dpr);
  }

  private async boot(): Promise<void> {
    await this.textEngine.loadEmbeddedFonts(window.__CHANGEPPT_FONT_MANIFEST__);
    this.notesCtrl.setFontManifest(window.__CHANGEPPT_FONT_MANIFEST__);
    this.updateMountedWindow(this.getActiveSceneIndex(this.currentTick));
    this.renderCurrentFrame();
    this.syncChrome();
    this.isReadyFlag = true;
    if (!this.headless) {
      this.startLoop();
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleAudioUnlockGesture, { passive: true });
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private handleAudioUnlockGesture = (): void => {
    void this.audioEngine.unlock();
  };

  private applyInitialHash(): void {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    for (const sc of this.timeline.scenes) {
      for (const b of sc.beats) {
        if (`${sc.id}-${b.id}` === hash || sc.id === hash) {
          this.currentTick = b.globalStartTick;
          return;
        }
      }
    }
  }

  private handleResize = (): void => {
    const cssW = Math.max(1, window.innerWidth || 1280);
    const cssH = Math.max(1, window.innerHeight || 720);
    const sizes = computeRenderSize(cssW, cssH, window.devicePixelRatio || 1, this.quality);
    this.width = sizes.width;
    this.height = sizes.height;
    this.sceneWidth = sizes.sceneWidth;
    this.sceneHeight = sizes.sceneHeight;
    this.dpr = sizes.dpr;

    this.renderer.setSize(this.width, this.height, false);
    this.pipeline.resize(this.width, this.height, this.sceneWidth, this.sceneHeight, this.quality);
    this.textEngine.setDpr(this.dpr);

    for (const m of this.mounted.values()) {
      m.camera.aspect = this.width / Math.max(1, this.height);
      m.camera.updateProjectionMatrix();
      m.instance.resize?.(this.width, this.height, this.dpr);
    }
    this.renderCurrentFrame();
  };

  private getPointerNorm(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  }

  private getActiveSingleScene(): MountedScene | null {
    const resolved = resolveTimelineFrame(this.timeline, this.currentTick);
    if (resolved.kind === 'scene') {
      return this.mounted.get(resolved.scene.index) ?? null;
    }
    return null;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    void this.audioEngine.unlock();
    const norm = this.getPointerNorm(e);
    this.activeInput.pointerX = norm.x;
    this.activeInput.pointerY = norm.y;
    this.activeInput.pointerDown = true;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.lastPointerNormX = norm.x;
    this.pointerDragged = false;
    this.activeInputSnapshot = null;

    const active = this.getActiveSingleScene();
    if (active && active.pointerDragHandler) {
      this.activeDragSceneIndex = active.sceneIndex;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      active.pointerDragHandler(0, norm.x, norm.y, 'down');
      this.renderCurrentFrame();
    } else {
      this.activeDragSceneIndex = null;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const norm = this.getPointerNorm(e);
    const dx = norm.x - this.lastPointerNormX;
    this.lastPointerNormX = norm.x;
    this.activeInput.pointerX = norm.x;
    this.activeInput.pointerY = norm.y;

    if (this.pointerDownPos) {
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist > 5) {
        this.pointerDragged = true;
      }
    }

    if (this.activeDragSceneIndex !== null) {
      const target = this.mounted.get(this.activeDragSceneIndex);
      if (target && target.pointerDragHandler) {
        target.pointerDragHandler(dx, norm.x, norm.y, 'move');
        this.renderCurrentFrame();
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const norm = this.getPointerNorm(e);
    this.activeInput.pointerDown = false;
    const hadDragHandler = this.activeDragSceneIndex !== null;

    if (this.activeDragSceneIndex !== null) {
      const target = this.mounted.get(this.activeDragSceneIndex);
      if (target && target.pointerDragHandler) {
        target.pointerDragHandler(0, norm.x, norm.y, 'up');
      }
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      this.activeDragSceneIndex = null;
      this.renderCurrentFrame();
    }

    // Advance on clean left-click when scene didn't consume a pointer drag
    if (this.pointerDownPos && !this.pointerDragged && !hadDragHandler && e.target === this.canvas) {
      this.stepNext();
    }
    this.pointerDownPos = null;
    this.pointerDragged = false;
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.contextLostCount += 1;
    this.audioEngine.setSilenced(true);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.contextRestoredCount += 1;
    this.audioEngine.setSilenced(this.blackout);
    this.hud.invalidateThumbnails();
    if (this.thumbRT) {
      this.thumbRT.dispose();
      this.thumbRT = null;
    }
    // Dispose old mounted scenes & recreate FBOs + GPU text atlas + transitions deterministically
    for (const idx of Array.from(this.mounted.keys())) {
      this.unmountScene(idx);
    }
    for (const tr of this.transitionInstances.values()) {
      tr.dispose();
    }
    this.transitionInstances.clear();
    this.pipeline.dispose();
    this.textEngine.rebuildGPU();
    this.pipeline = new RenderPipeline(
      this.renderer,
      this.width,
      this.height,
      this.sceneWidth,
      this.sceneHeight,
      this.quality,
    );
    this.updateMountedWindow(this.getActiveSceneIndex(this.currentTick));
    this.renderCurrentFrame();
    this.syncChrome();
    if (!this.headless) {
      this.startLoop();
    }
  };

  private getActiveSceneIndex(tick: number): number {
    const resolved = resolveTimelineFrame(this.timeline, tick);
    if (resolved.kind === 'scene') return resolved.scene.index;
    return resolved.fromScene.index;
  }

  private mountScene(sceneIndex: number): MountedScene {
    const existing = this.mounted.get(sceneIndex);
    if (existing) return existing;

    const entry = this.timeline.scenes[sceneIndex]!;
    const def = entry.def;
    const root = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, this.width / Math.max(1, this.height), 0.1, 200);
    const scope = new SceneScope(def.id, this.sharedRegistry);

    // Automatically attach a cached procedural HDR IBL environment map to every scene
    // so PBR materials always get realistic studio/sky reflections with zero external HDRIs!
    applySceneEnvironment(
      this.renderer,
      scope,
      root,
      def.environment ?? 'studio',
      def.environmentIntensity ?? 1.0,
    );

    const textHandles = new Map<string, TextHandle>();
    for (const [key, spec] of Object.entries(def.text)) {
      textHandles.set(key, this.textEngine.createHandle(key, spec, () => this.locale));
    }

    const mounted: MountedScene = {
      sceneIndex,
      def,
      root,
      camera,
      scope,
      instance: { sample() {} },
      textHandles,
      customStageRenderer: null,
      postFxOverrides: null,
      pointerDragHandler: null,
      pointerOverride: this.sceneOverrides.get(def.id) ?? null,
      capabilities: new Set(),
    };

    const ctx: SceneContext<Record<string, typeof def.text[string]>> = {
      id: def.id,
      root,
      camera,
      scope,
      gfx: {
        renderer: this.renderer,
        quality: this.quality,
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        designWidth: DESIGN_WIDTH,
        designHeight: DESIGN_HEIGHT,
        setCustomStageRenderer: (hook) => {
          mounted.customStageRenderer = hook;
        },
        setPostFX: (overrides) => {
          mounted.postFxOverrides = overrides;
        },
        applyEnvironment: (preset, intensity = 1.0, targetScene = root) =>
          applySceneEnvironment(this.renderer, scope, targetScene, preset, intensity),
      },
      input: this.activeInput,
      locale: this.locale,
      audio: this.audioEngine.createSceneAPI(),
      text: (id) => {
        const handle = textHandles.get(id);
        if (!handle) {
          throw new Error(`Scene "${def.id}" requested unknown text handle "${id}".`);
        }
        return handle;
      },
      onPointerDrag: (handler) => {
        mounted.pointerDragHandler = handler;
      },
      registerCapability: (cap) => {
        mounted.capabilities.add(cap);
      },
      setPointerOverride: (v) => {
        mounted.pointerOverride = v;
        if (v === null) {
          this.sceneOverrides.delete(def.id);
        } else {
          this.sceneOverrides.set(def.id, v);
        }
      },
      getPointerOverride: () => mounted.pointerOverride,
    };

    mounted.instance = def.mount(ctx);
    this.mounted.set(sceneIndex, mounted);
    return mounted;
  }

  private unmountScene(sceneIndex: number): void {
    const m = this.mounted.get(sceneIndex);
    if (!m) return;
    this.mounted.delete(sceneIndex);
    try {
      m.instance.dispose?.();
    } catch {
      this.disposedLeakCount += 1;
    }
    this.disposedLeakCount += m.scope.dispose();
  }

  /** Sliding window mount: keep at most [center - 1, center, center + 1] mounted. */
  private updateMountedWindow(centerIndex: number, forceInclude?: number): void {
    const keep = new Set<number>();
    for (let i = centerIndex - 1; i <= centerIndex + 1; i++) {
      if (i >= 0 && i < this.timeline.scenes.length) {
        keep.add(i);
      }
    }
    if (forceInclude !== undefined && forceInclude >= 0 && forceInclude < this.timeline.scenes.length) {
      keep.add(forceInclude);
    }

    for (const idx of Array.from(this.mounted.keys())) {
      if (!keep.has(idx)) {
        this.unmountScene(idx);
      }
    }
    for (const idx of keep) {
      this.mountScene(idx);
    }
  }

  private resolveEffectivePostFX(
    mounted: MountedScene,
    beatPostFX?: Partial<PostFXConfig>,
  ): PostFXConfig {
    return {
      ...(mounted.def.postfx ?? {}),
      ...(beatPostFX ?? {}),
      ...(mounted.postFxOverrides ?? {}),
    };
  }

  private renderSceneIntoStage(
    mounted: MountedScene,
    target: THREE.WebGLRenderTarget,
    frame: SampleFrame,
    captureDepth = false,
  ): void {
    // Prepare GPU text frame queue before calling scene.sample
    this.textEngine.beginFrame();
    mounted.instance.sample(frame);

    if (mounted.customStageRenderer) {
      mounted.customStageRenderer.renderStage(this.renderer, target, frame);
    } else if (captureDepth) {
      // Render 3D scene directly into stageA/stageB so its DepthTexture holds exact hardware depth
      this.renderer.setRenderTarget(target);
      this.renderer.clear(true, true, false);
      this.renderer.render(mounted.root, mounted.camera);
    } else {
      // 1. Render 3D scene into Scene3D_HDR
      this.renderer.setRenderTarget(this.pipeline.scene3DHDR);
      this.renderer.clear(true, true, false);
      this.renderer.render(mounted.root, mounted.camera);

      // 2. Blit/upsample Scene3D_HDR into full-DPR Stage_Linear with subtle contact SSAO
      const beatDef = mounted.def.beats[frame.beatIndex];
      const effFx = this.resolveEffectivePostFX(mounted, beatDef?.postfx);
      const aoStrength = effFx.aoStrength ?? QUALITY_PROFILES[this.quality].aoStrength;
      this.pipeline.blitWithAO(
        this.renderer,
        this.pipeline.scene3DHDR,
        mounted.camera.near,
        mounted.camera.far,
        aoStrength,
        target,
      );
    }

    // 3. Composite full-DPR GPU typography directly into Stage_Linear BEFORE transitions!
    this.textEngine.renderToStage(this.renderer, target);
  }

  private getTransitionInstance(id: string): TransitionInstance | null {
    const existing = this.transitionInstances.get(id);
    if (existing) return existing;
    const def = this.transitionRegistry.get(id);
    if (!def) return null;
    const inst = def.create(this.renderer, this.quality);
    this.transitionInstances.set(id, inst);
    return inst;
  }

  private renderCurrentFrame(): void {
    if (this.contextLost || this.disposed) return;

    const prevLocale = this.locale;
    if (this.activeInputSnapshot?.locale) {
      this.locale = this.activeInputSnapshot.locale;
    }

    const resolved = resolveTimelineFrame(this.timeline, this.currentTick);
    const aspect = this.width / Math.max(1, this.height);

    if (resolved.kind === 'scene') {
      this.updateMountedWindow(resolved.scene.index);
      const mounted = this.mountScene(resolved.scene.index);
      const frame: SampleFrame = {
        tick: resolved.sceneLocalTick,
        globalTick: resolved.globalTick,
        beatIndex: resolved.beat.index,
        beatId: resolved.beat.id,
        beatProgress: resolved.beatProgress,
        sceneTimeSec: ticksToSec(resolved.sceneLocalTick),
        globalTimeSec: ticksToSec(resolved.globalTick),
        locale: this.locale,
        aspect,
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        quality: this.quality,
        inTransition: false,
        inputSnapshot: this.activeInputSnapshot,
      };
      this.renderSceneIntoStage(mounted, this.pipeline.stageLinear, frame, false);
      const mergedPostFX = this.resolveEffectivePostFX(mounted, resolved.beat.def.postfx);
      this.pipeline.renderPostFX(this.renderer, this.pipeline.stageLinear, {
        ...mergedPostFX,
        frameSeed: Math.floor(resolved.globalTick / 800), // deterministic virtual-frame seed (~60Hz)
        blackout: this.blackout ? 1 : 0,
      });

      this.lastRenderedSceneId = resolved.scene.id;
      this.lastRenderedBeatId = resolved.beat.id;
      this.lastRenderedBeatIndex = resolved.beat.index;
      this.lastInTransition = false;
      this.lastTransitionId = null;
      this.lastTransitionProgress = 0;

      if (!this.headless) {
        this.audioEngine.onTimelineEnter(resolved.scene.id, resolved.beat.id, resolved.scene.def.audio, null);
      }
    } else {
      // Exit transition: blend Scene A end state -> Scene B tick 0
      this.updateMountedWindow(resolved.fromScene.index, resolved.toScene.index);
      const mountedA = this.mountScene(resolved.fromScene.index);
      const mountedB = this.mountScene(resolved.toScene.index);

      const lastBeatA = resolved.fromScene.beats[resolved.fromScene.beats.length - 1]!;
      const firstBeatB = resolved.toScene.beats[0]!;

      const frameA: SampleFrame = {
        tick: resolved.fromLocalTick,
        globalTick: resolved.fromScene.endTick,
        beatIndex: lastBeatA.index,
        beatId: lastBeatA.id,
        beatProgress: 1,
        sceneTimeSec: ticksToSec(resolved.fromLocalTick),
        globalTimeSec: ticksToSec(resolved.fromScene.endTick),
        locale: this.locale,
        aspect,
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        quality: this.quality,
        inTransition: true,
        inputSnapshot: this.activeInputSnapshot,
      };

      const frameB: SampleFrame = {
        tick: 0,
        globalTick: resolved.toScene.startTick,
        beatIndex: 0,
        beatId: firstBeatB.id,
        beatProgress: 0,
        sceneTimeSec: 0,
        globalTimeSec: ticksToSec(resolved.toScene.startTick),
        locale: this.locale,
        aspect,
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        quality: this.quality,
        inTransition: true,
        inputSnapshot: this.activeInputSnapshot,
      };

      const trDef = this.transitionRegistry.get(resolved.transition.id);
      const customUsesDepthSkip = Boolean(mountedA.customStageRenderer || mountedB.customStageRenderer);
      const needsDepth = trDef?.depthMode === 'both' && !customUsesDepthSkip;

      this.renderSceneIntoStage(mountedA, this.pipeline.stageA, frameA, needsDepth);
      this.renderSceneIntoStage(mountedB, this.pipeline.stageB, frameB, needsDepth);

      const trInst =
        trDef?.depthMode === 'both' && customUsesDepthSkip
          ? this.getTransitionInstance('fade')
          : this.getTransitionInstance(resolved.transition.id);
      if (trInst) {
        trInst.render({
          renderer: this.renderer,
          target: this.pipeline.compositeLinear,
          textureA: this.pipeline.stageA.texture,
          textureB: this.pipeline.stageB.texture,
          depthA: needsDepth ? this.pipeline.stageA.depthTexture : null,
          depthB: needsDepth ? this.pipeline.stageB.depthTexture : null,
          nearA: mountedA.camera.near,
          farA: mountedA.camera.far,
          nearB: mountedB.camera.near,
          farB: mountedB.camera.far,
          progress: resolved.progress,
          width: this.width,
          height: this.height,
          dpr: this.dpr,
          quality: this.quality,
          params: resolved.transition.params,
        });
      } else {
        // Built-in smooth linear crossfade fallback (never hard-cut at p=0.5!)
        this.pipeline.crossfade(
          this.renderer,
          this.pipeline.stageA.texture,
          this.pipeline.stageB.texture,
          resolved.progress,
          this.pipeline.compositeLinear,
        );
      }

      const trPostFX: PostFXConfig = (() => {
        const a = this.resolveEffectivePostFX(mountedA, lastBeatA.def.postfx);
        const b = this.resolveEffectivePostFX(mountedB, firstBeatB.def.postfx);
        const profile = QUALITY_PROFILES[this.quality];
        const t = resolved.progress;
        const mixBase = (va: number | undefined, vb: number | undefined, defVal: number) => {
          return (va ?? defVal) + ((vb ?? defVal) - (va ?? defVal)) * t;
        };
        const mixTuple3 = (
          va: [number, number, number] | undefined,
          vb: [number, number, number] | undefined,
          defVal: [number, number, number],
        ): [number, number, number] => {
          const la = va ?? defVal;
          const lb = vb ?? defVal;
          return [
            la[0] + (lb[0] - la[0]) * t,
            la[1] + (lb[1] - la[1]) * t,
            la[2] + (lb[2] - la[2]) * t,
          ];
        };
        return {
          exposure: mixBase(a.exposure, b.exposure, 1.05),
          contrast: mixBase(a.contrast, b.contrast, 1.0),
          saturation: mixBase(a.saturation, b.saturation, 1.0),
          lift: mixTuple3(a.lift, b.lift, [0, 0, 0]),
          gain: mixTuple3(a.gain, b.gain, [1, 1, 1]),
          bloomStrength: mixBase(a.bloomStrength, b.bloomStrength, profile.bloomStrength),
          bloomThreshold: mixBase(a.bloomThreshold, b.bloomThreshold, 0.92),
          halation: mixBase(a.halation, b.halation, profile.halationStrength),
          chromaticAberration: mixBase(a.chromaticAberration, b.chromaticAberration, profile.caStrength),
          vignette: mixBase(a.vignette, b.vignette, 0.32),
          grain: mixBase(a.grain, b.grain, profile.grainStrength),
          fadeToBlack: mixBase(a.fadeToBlack, b.fadeToBlack, 0),
          toneMap: t < 0.5 ? (a.toneMap ?? 'agx') : (b.toneMap ?? 'agx'),
        };
      })();

      this.pipeline.renderPostFX(this.renderer, this.pipeline.compositeLinear, {
        ...trPostFX,
        frameSeed: Math.floor(resolved.globalTick / 800),
        blackout: this.blackout ? 1 : 0,
      });

      this.lastRenderedSceneId = `${resolved.fromScene.id}->${resolved.toScene.id}`;
      this.lastRenderedBeatId = resolved.transition.id;
      this.lastRenderedBeatIndex = resolved.fromScene.beats.length - 1;
      this.lastInTransition = true;
      this.lastTransitionId = resolved.transition.id;
      this.lastTransitionProgress = resolved.progress;

      if (!this.headless) {
        this.audioEngine.onTimelineEnter(
          resolved.fromScene.id,
          resolved.transition.id,
          resolved.fromScene.def.audio,
          resolved.transition.id,
        );
      }
    }

    this.locale = prevLocale;
  }

  private syncChrome(): void {
    const resolved = resolveTimelineFrame(this.timeline, this.currentTick);
    const scene = resolved.kind === 'scene' ? resolved.scene : resolved.fromScene;
    const beat = resolved.kind === 'scene' ? resolved.beat : scene.beats[scene.beats.length - 1]!;
    const pageLabel = beat.def.page ?? String(scene.index + 1);
    const nextScene = this.timeline.scenes[scene.index + 1];
    const nextBeat = scene.beats[beat.index + 1];
    const nextHint = nextBeat
      ? `${scene.id} · ${nextBeat.id}`
      : nextScene
        ? resolveLocaleText(nextScene.def.title, this.locale)
        : 'End of deck';

    const bilingual = (this.deck.locales?.length ?? 2) > 1;
    this.hud.update({
      sceneIndex: scene.index,
      beatIndex: beat.index,
      sceneId: scene.id,
      beatId: beat.id,
      pageLabel,
      progress: this.timeline.totalTicks > 0 ? this.currentTick / this.timeline.totalTicks : 0,
      autoplay: this.autoplay,
      muted: this.muted,
      blackout: this.blackout,
      locale: this.locale,
      bilingual,
      theme: scene.def.hud?.theme ?? 'dark',
    });

    this.notesCtrl.update({
      deckTitle: resolveLocaleText(this.deck.title, this.locale),
      sceneIndex: scene.index,
      sceneCount: this.timeline.scenes.length,
      sceneId: scene.id,
      sceneTitle: resolveLocaleText(scene.def.title, this.locale),
      beatIndex: beat.index,
      beatCount: scene.beats.length,
      beatId: beat.id,
      pageLabel,
      notes: resolveLocaleText(beat.def.notes, this.locale),
      nextHint,
      locale: this.locale,
      elapsedSec: (performance.now() - this.elapsedStartMs) / 1000,
    });
  }

  private stepNext(): void {
    const resolved = resolveTimelineFrame(this.timeline, this.currentTick);
    if (resolved.kind === 'transition') {
      this.currentTick = resolved.toScene.startTick;
      this.renderCurrentFrame();
      this.syncChrome();
      return;
    }
    const { scene, beat } = resolved;
    const nextBeat = scene.beats[beat.index + 1];
    if (nextBeat) {
      this.currentTick = nextBeat.globalStartTick;
    } else if (scene.index + 1 < this.timeline.scenes.length) {
      // Smoothly trigger exit transition playback when live, or jump to start of next scene
      const nextScene = this.timeline.scenes[scene.index + 1]!;
      if (scene.exitTransition && !this.headless) {
        this.currentTick = scene.exitTransition.startTick;
        this.autoplayTransitionUntil = scene.exitTransition.endTick;
      } else {
        this.currentTick = nextScene.startTick;
      }
    }
    this.renderCurrentFrame();
    this.syncChrome();
  }

  private autoplayTransitionUntil: number | null = null;

  private stepPrev(): void {
    this.autoplayTransitionUntil = null;
    const resolved = resolveTimelineFrame(this.timeline, this.currentTick);
    const scene = resolved.kind === 'scene' ? resolved.scene : resolved.fromScene;
    const beatIndex = resolved.kind === 'scene' ? resolved.beat.index : scene.beats.length - 1;
    if (beatIndex > 0) {
      this.currentTick = scene.beats[beatIndex - 1]!.globalStartTick;
    } else if (scene.index > 0) {
      const prevScene = this.timeline.scenes[scene.index - 1]!;
      this.currentTick = prevScene.beats[prevScene.beats.length - 1]!.globalStartTick;
    }
    this.renderCurrentFrame();
    this.syncChrome();
  }

  private jumpToScene(sceneIndex: number): void {
    this.autoplayTransitionUntil = null;
    const clamped = Math.max(0, Math.min(this.timeline.scenes.length - 1, sceneIndex));
    this.currentTick = this.timeline.scenes[clamped]!.startTick;
    this.renderCurrentFrame();
    this.syncChrome();
  }

  private toggleFullscreen(): void {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  private startLoop(): void {
    this.lastPerfTime = performance.now();
    const tick = (now: number) => {
      if (this.disposed || this.contextLost) return;
      const dtSec = Math.min(0.1, Math.max(0, (now - this.lastPerfTime) / 1000));
      this.lastPerfTime = now;
      const dtTicks = Math.round(dtSec * TICKS_PER_SECOND);

      if (this.autoplayTransitionUntil !== null) {
        this.currentTick += dtTicks;
        if (this.currentTick >= this.autoplayTransitionUntil) {
          this.currentTick = this.autoplayTransitionUntil;
          this.autoplayTransitionUntil = null;
        }
        this.syncChrome();
      } else if (this.autoplay) {
        this.currentTick = Math.min(this.timeline.totalTicks - 1, this.currentTick + dtTicks);
        this.syncChrome();
      } else {
        // Gentle live idle animation inside current beat? Keep deterministic clock advancing within hold unless paused
        const resolved = resolveTimelineFrame(this.timeline, this.currentTick);
        if (resolved.kind === 'scene') {
          const next = this.currentTick + dtTicks;
          const cap = Math.max(resolved.beat.globalStartTick, resolved.beat.globalEndTick - 1);
          this.currentTick = Math.min(cap, next);
        }
      }

      const renderStart = performance.now();
      this.renderCurrentFrame();
      const renderMs = performance.now() - renderStart;
      const downgraded = this.qualityMonitor.recordFrame(renderMs, this.quality);
      if (downgraded) {
        this.quality = downgraded;
        this.handleResize();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private async seekDeterministic(tick: number, inputSnapshot?: InputSnapshot): Promise<void> {
    await this.ready;
    this.autoplayTransitionUntil = null;
    this.currentTick = clampTick(tick, this.timeline);
    this.activeInputSnapshot = inputSnapshot ?? null;
    if (inputSnapshot?.pointerX !== undefined) this.activeInput.pointerX = inputSnapshot.pointerX;
    if (inputSnapshot?.pointerY !== undefined) this.activeInput.pointerY = inputSnapshot.pointerY;
    if (inputSnapshot?.pointerDown !== undefined) this.activeInput.pointerDown = inputSnapshot.pointerDown;
    this.renderCurrentFrame();
    this.syncChrome();
  }

  private captureStageRGBA(): QAStageCapture {
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const bottomUp = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bottomUp);

    // Flip vertically to return standard top-down RGBA8 buffer
    const topDown = new Uint8Array(w * h * 4);
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcOffset = (h - 1 - y) * rowBytes;
      const dstOffset = y * rowBytes;
      topDown.set(bottomUp.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
    }
    return { width: w, height: h, rgba: topDown };
  }

  /**
   * Renders a crisp 256x144 offscreen preview thumbnail for the Overview grid (O)
   * without disturbing currentTick, active input, or exceeding the 3-scene sliding window.
   */
  private captureOverviewThumbnail(sceneIndex: number): string | null {
    if (this.contextLost || this.disposed) return null;
    const entry = this.timeline.scenes[sceneIndex];
    if (!entry) return null;

    const tw = 256;
    const th = 144;
    if (!this.thumbCanvas) {
      this.thumbCanvas = document.createElement('canvas');
      this.thumbCanvas.width = tw;
      this.thumbCanvas.height = th;
      this.thumbCtx = this.thumbCanvas.getContext('2d');
    }
    if (!this.thumbRT) {
      this.thumbRT = new THREE.WebGLRenderTarget(tw, th, {
        type: THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      });
    }
    const ctx2d = this.thumbCtx;
    if (!ctx2d) return null;

    const wasMounted = this.mounted.has(sceneIndex);
    const activeCenter = this.getActiveSceneIndex(this.currentTick);
    const prevTick = this.currentTick;
    const prevViewport = new THREE.Vector4();
    this.renderer.getViewport(prevViewport);

    try {
      const m = this.mountScene(sceneIndex);
      const firstBeat = entry.beats[0]!;
      const settleLocal = Math.min(entry.durationTicks, firstBeat.settleTick);
      const frame: SampleFrame = {
        tick: settleLocal,
        globalTick: entry.startTick + settleLocal,
        beatIndex: 0,
        beatId: firstBeat.id,
        beatProgress: 1,
        sceneTimeSec: ticksToSec(settleLocal),
        globalTimeSec: ticksToSec(entry.startTick + settleLocal),
        locale: this.locale,
        aspect: tw / th,
        width: tw,
        height: th,
        dpr: 1,
        quality: this.quality,
        inTransition: false,
        inputSnapshot: null,
      };

      const prevAspect = m.camera.aspect;
      m.camera.aspect = tw / th;
      m.camera.updateProjectionMatrix();

      this.textEngine.beginFrame();
      m.instance.sample(frame);

      if (m.customStageRenderer) {
        m.customStageRenderer.renderStage(this.renderer, this.thumbRT, frame);
      } else {
        this.renderer.setRenderTarget(this.thumbRT);
        this.renderer.clear(true, true, false);
        this.renderer.render(m.root, m.camera);
      }

      // Composite crisp GPU typography onto the overview thumbnail
      this.textEngine.renderToStage(this.renderer, this.thumbRT);

      const buf = new Uint8Array(tw * th * 4);
      this.renderer.readRenderTargetPixels(this.thumbRT, 0, 0, tw, th, buf);
      this.renderer.setRenderTarget(null);

      // Flip vertically & apply gentle ACES-like filmic curve + sRGB encode
      const imgData = ctx2d.createImageData(tw, th);
      const dst = imgData.data;
      const toByte = (v: number) => {
        const lin = Math.max(0, v / 255);
        const mapped = (lin * (2.51 * lin + 0.03)) / (lin * (2.43 * lin + 0.59) + 0.14);
        const srgb = mapped <= 0.0031308 ? mapped * 12.92 : 1.055 * Math.pow(mapped, 1 / 2.4) - 0.055;
        return Math.max(0, Math.min(255, Math.round(srgb * 255)));
      };
      for (let y = 0; y < th; y++) {
        const srcRow = (th - 1 - y) * tw * 4;
        const dstRow = y * tw * 4;
        for (let x = 0; x < tw * 4; x += 4) {
          dst[dstRow + x] = toByte(buf[srcRow + x]!);
          dst[dstRow + x + 1] = toByte(buf[srcRow + x + 1]!);
          dst[dstRow + x + 2] = toByte(buf[srcRow + x + 2]!);
          dst[dstRow + x + 3] = 255;
        }
      }
      ctx2d.putImageData(imgData, 0, 0);

      m.camera.aspect = prevAspect;
      m.camera.updateProjectionMatrix();

      if (!wasMounted) {
        this.unmountScene(sceneIndex);
      }
      this.updateMountedWindow(activeCenter);
      this.currentTick = prevTick;
      this.renderer.setViewport(prevViewport.x, prevViewport.y, prevViewport.z, prevViewport.w);
      this.renderCurrentFrame();

      return this.thumbCanvas.toDataURL('image/jpeg', 0.8);
    } catch {
      this.renderer.setRenderTarget(null);
      if (!wasMounted && this.mounted.has(sceneIndex)) {
        this.unmountScene(sceneIndex);
      }
      this.updateMountedWindow(activeCenter);
      this.currentTick = prevTick;
      return null;
    }
  }

  private getTelemetry(): QATelemetry {
    const gl = this.renderer.getContext();
    const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = dbgInfo ? String(gl.getParameter(dbgInfo.UNMASKED_VENDOR_WEBGL)) : String(gl.getParameter(gl.VENDOR));
    const rendererName = dbgInfo
      ? String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    const webglVersion = String(gl.getParameter(gl.VERSION));

    const textBounds = this.textEngine.getLastTelemetry();
    const activeScene = this.getActiveSingleScene();
    const activeDividerX = activeScene ? activeScene.pointerOverride : null;
    let trackedResources = 0;
    for (const m of this.mounted.values()) {
      trackedResources += m.scope.trackedCount;
    }
    const infoMem = this.renderer.info.memory;

    return {
      version: 1,
      tick: this.currentTick,
      sceneId: this.lastRenderedSceneId,
      beatId: this.lastRenderedBeatId,
      beatIndex: this.lastRenderedBeatIndex,
      inTransition: this.lastInTransition,
      transitionId: this.lastTransitionId,
      transitionProgress: this.lastTransitionProgress,
      locale: this.activeInputSnapshot?.locale ?? this.locale,
      quality: this.quality,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      renderer: {
        vendor,
        renderer: rendererName,
        webglVersion,
      },
      fontsLoaded: this.textEngine.getFontsLoaded(),
      fontFamilies: this.textEngine.getFontFamilies(),
      mountedScenes: Array.from(this.mounted.values()).map((m) => m.def.id),
      mountedSceneCount: this.mounted.size,
      trackedResources,
      glGeometries: infoMem.geometries,
      glTextures: infoMem.textures,
      contextLostCount: this.contextLostCount,
      contextRestoredCount: this.contextRestoredCount,
      adaptiveQualityDowngrades: this.qualityMonitor.downgrades,
      disposedLeakCount: this.disposedLeakCount,
      textBounds,
      textOverflowCount: textBounds.filter((t) => t.overflowed).length,
      textClippedCount: textBounds.filter((t) => t.clipped).length,
      activeDividerX: activeDividerX ?? null,
      hasInteractiveDivider: activeScene ? activeScene.capabilities.has('interactive-divider') : false,
      hasFixedStepSim: activeScene ? activeScene.capabilities.has('fixed-step-sim') : false,
      overviewOpen: this.hud.isOverviewOpen(),
      presenterWindowOpen: this.notesCtrl.isPopupOpen(),
      notesDrawerOpen: this.notesCtrl.isDrawerOpen(),
      shaderErrors: [...this.shaderErrors],
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleAudioUnlockGesture);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    for (const idx of Array.from(this.mounted.keys())) {
      this.unmountScene(idx);
    }
    for (const tr of this.transitionInstances.values()) {
      tr.dispose();
    }
    this.transitionInstances.clear();
    if (this.thumbRT) {
      this.thumbRT.dispose();
      this.thumbRT = null;
    }
    this.audioEngine.dispose();
    this.hud.dispose();
    this.notesCtrl.dispose();
    this.textEngine.dispose();
    this.pipeline.dispose();
    this.renderer.dispose();
  }
}

export function mountDeck(opts: DeckPlayerOptions): DeckPlayer {
  return new DeckPlayer(opts);
}
