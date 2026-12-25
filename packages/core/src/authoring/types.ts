import type * as THREE from 'three';
import type { AudioBurstSpec, OfflineAudioQAReport, SceneAudioAPI } from '../audio/types.js';
import type { EnvironmentPreset } from '../lookdev/environment.js';

export type Locale = 'zh' | 'en';

export type FontVoice = 'display' | 'body' | 'mono';

export type TextAlign = 'left' | 'center' | 'right';

export type TextAnimateMode = 'run' | 'glyph';

export type QualityTier = 'high' | 'balanced' | 'lean';

export type LocalizedText = {
  zh: string;
  en: string;
};

export type TextValueInput = string | LocalizedText;

export interface TextStyleSpec {
  voice: FontVoice;
  /** Logical font size in 1920x1080 design coordinates. */
  size: number;
  color: string;
  align?: TextAlign;
  weight?: number;
  lineHeight?: number;
  letterSpacing?: number;
  maxWidth?: number;
}

export interface CopyTextSpec {
  kind: 'copy';
  value: TextValueInput;
  style: TextStyleSpec;
  animate?: TextAnimateMode;
}

export interface VariantsTextSpec {
  kind: 'variants';
  values: Record<string, TextValueInput>;
  style: TextStyleSpec;
  animate?: TextAnimateMode;
}

export interface CounterFormatSpec {
  prefix?: TextValueInput;
  suffix?: TextValueInput;
  decimals?: number;
  grouping?: boolean;
  /** Additional literal characters that may appear dynamically in this counter's output. */
  extraChars?: string;
}

export interface CounterTextSpec {
  kind: 'counter';
  format: CounterFormatSpec;
  style: TextStyleSpec;
  animate?: TextAnimateMode;
}

export type TextSpec = CopyTextSpec | VariantsTextSpec | CounterTextSpec;

export interface BeatQASpec {
  allowBlank?: boolean;
  expectMinLuma?: number;
  checkText?: boolean;
}

export interface PostFXConfig {
  exposure?: number;
  contrast?: number;
  saturation?: number;
  /** RGB lift added to shadows (e.g. [0, 0, 0.01]). */
  lift?: [number, number, number];
  /** RGB gain multiplied into highlights (e.g. [1, 1, 1]). */
  gain?: [number, number, number];
  bloomStrength?: number;
  bloomThreshold?: number;
  halation?: number;
  chromaticAberration?: number;
  vignette?: number;
  grain?: number;
  fadeToBlack?: number;
  /** Screen-space depth contact ambient occlusion strength [0..1] (defaults by quality tier). */
  aoStrength?: number;
  /** Filmic tone mapper: 'agx' (default, natural filmic highlight rolloff) or 'aces'. */
  toneMap?: 'agx' | 'aces';
}

export interface BeatDef {
  id: string;
  enterTicks?: number;
  enterSec?: number;
  holdTicks?: number;
  holdSec?: number;
  delayTicks?: number;
  page?: string;
  notes?: TextValueInput;
  postfx?: Partial<PostFXConfig>;
  qa?: BeatQASpec;
}

export interface AudioCueDef {
  id: string;
  kind: 'foley' | 'synth' | 'bed';
  instrument: string;
  /** Optional legacy tick trigger relative to scene start. */
  atTick?: number;
  /** Declarative trigger mode (default: 'beat'). */
  trigger?: 'beat' | 'transition' | 'scene';
  /** Target beat ID for beat-scoped cues. */
  beatId?: string;
  offsetTicks?: number;
  offsetSec?: number;
  durationTicks?: number;
  durationSec?: number;
  gain?: number;
  pitch?: number | number[];
  note?: number;
  notes?: number[];
  arpeggioSec?: number;
  pan?: number;
  hallSend?: number;
  roomSend?: number;
  reverse?: boolean;
  /** Optional anti-machine-gun multi-hit burst specification for foley cues. */
  burst?: AudioBurstSpec;
  params?: Record<string, number | string | boolean>;
}

export interface ExitTransitionSpec {
  transition: string;
  durationSec?: number;
  durationTicks?: number;
  params?: Record<string, number | string | boolean>;
}

export interface SceneHudSpec {
  theme?: 'dark' | 'light';
  font?: FontVoice;
}

export interface TextDrawOptions {
  /** Normalized or 1920x1080 design coords — we use 1920x1080 design plane. */
  x: number;
  y: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  opacity?: number;
  color?: string;
  align?: TextAlign;
  maxWidth?: number;
  /** Motion blur offset in logical pixels along (vx, vy). */
  blurX?: number;
  blurY?: number;
  /** Clip rect in 1920x1080 design coords [x0, y0, x1, y1]. */
  clip?: [number, number, number, number];
  /** Reveal progress [0..1] for glyph or line wipes. */
  reveal?: number;
  /** Optional subtle glow factor [0..2]. */
  glow?: number;
}

export interface TextHandle {
  readonly id: string;
  readonly spec: TextSpec;
  /** Show copy text at design coordinates. */
  show(opts: TextDrawOptions): void;
  /** Show a specific variant key (for kind: 'variants'). */
  variant(key: string, opts: TextDrawOptions): void;
  /** Show a formatted numeric value (for kind: 'counter'). */
  counter(value: number, opts: TextDrawOptions): void;
  /** Explicitly hide this text handle for the current frame. */
  hide(): void;
}

export interface SceneInputState {
  pointerX: number; // normalized [0..1]
  pointerY: number; // normalized [0..1]
  pointerDown: boolean;
  dividerX?: number; // optional primitive override [0..1]
  keys: ReadonlySet<string>;
}

export interface InputSnapshot {
  pointerX?: number;
  pointerY?: number;
  pointerDown?: boolean;
  dividerX?: number;
  locale?: Locale;
}

export interface SampleFrame {
  /** Tick relative to scene start (0 .. scene.durationTicks). */
  tick: number;
  /** Global timeline tick. */
  globalTick: number;
  beatIndex: number;
  beatId: string;
  /** Eased/linear progress inside the active beat [0..1]. */
  beatProgress: number;
  sceneTimeSec: number;
  globalTimeSec: number;
  locale: Locale;
  aspect: number;
  width: number;
  height: number;
  dpr: number;
  quality: QualityTier;
  /** True when evaluating inside an exit/enter transition pass. */
  inTransition: boolean;
  inputSnapshot: InputSnapshot | null;
}

export interface SceneRenderLayerHook {
  /** Render a custom multi-FBO stage pass (e.g. split-comparator) directly into target. */
  renderStage(
    renderer: THREE.WebGLRenderer,
    target: THREE.WebGLRenderTarget,
    frame: SampleFrame,
  ): void;
}

export interface SceneScopeHandle {
  readonly signal: AbortSignal;
  track<T extends { dispose: () => void }>(resource: T): T;
  useShared<T extends { dispose: () => void }>(key: string, factory: () => T): T;
  onDispose(fn: () => void): void;
}

export interface SceneGfxContext {
  readonly renderer: THREE.WebGLRenderer;
  readonly quality: QualityTier;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly designWidth: number;
  readonly designHeight: number;
  /** Register an optional custom stage renderer (overrides default scene->Stage_Linear blit). */
  setCustomStageRenderer(hook: SceneRenderLayerHook | null): void;
  /** Set per-frame Cinema PostFX overrides for the current scene. */
  setPostFX(overrides: Partial<PostFXConfig> | null): void;
  /** Apply a cached procedural HDR IBL environment preset to the scene (or a custom sub-scene). */
  applyEnvironment(preset: EnvironmentPreset, intensity?: number, targetScene?: THREE.Scene): THREE.Texture | null;
}

export interface SceneContext<TText extends Record<string, TextSpec> = Record<string, TextSpec>> {
  readonly id: string;
  readonly root: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly scope: SceneScopeHandle;
  readonly gfx: SceneGfxContext;
  readonly input: SceneInputState;
  readonly locale: Locale;
  readonly audio: SceneAudioAPI;
  text<K extends keyof TText & string>(id: K): TextHandle;
  /** Register a scene-level event/state hook for pointer dragging etc. */
  onPointerDrag?(handler: (deltaXNorm: number, normX: number, normY: number, phase: 'down' | 'move' | 'up') => void): void;
  /** Optional: declare scene capabilities for deterministic QA discovery (e.g. 'interactive-divider', 'fixed-step-sim'). */
  registerCapability?(cap: 'interactive-divider' | 'fixed-step-sim'): void;
  setPointerOverride(value: number | null): void;
  getPointerOverride(): number | null;
}

export interface SceneInstance {
  sample(frame: SampleFrame): void;
  dispose?(): void;
  resize?(width: number, height: number, dpr: number): void;
}

export interface SceneDef<TText extends Record<string, TextSpec> = Record<string, TextSpec>> {
  readonly id: string;
  readonly title: TextValueInput;
  readonly exit?: ExitTransitionSpec;
  readonly hud?: SceneHudSpec;
  /** Procedural HDR IBL environment preset (defaults to 'studio' so PBR materials always have real reflections). */
  readonly environment?: EnvironmentPreset;
  /** IBL environment intensity multiplier (default 1.0). */
  readonly environmentIntensity?: number;
  readonly postfx?: Partial<PostFXConfig>;
  readonly text: TText;
  readonly beats: readonly BeatDef[];
  readonly audio?: readonly AudioCueDef[];
  readonly mount: (ctx: SceneContext<TText>) => SceneInstance;
}

export interface AnySceneDef {
  readonly id: string;
  readonly title: TextValueInput;
  readonly exit?: ExitTransitionSpec;
  readonly hud?: SceneHudSpec;
  readonly environment?: EnvironmentPreset;
  readonly environmentIntensity?: number;
  readonly postfx?: Partial<PostFXConfig>;
  readonly text: Record<string, TextSpec>;
  readonly beats: readonly BeatDef[];
  readonly audio?: readonly AudioCueDef[];
  readonly mount: (ctx: SceneContext<Record<string, TextSpec>>) => SceneInstance;
}

export interface DeckFontConfig {
  display?: string;
  body?: string;
  mono?: string;
}

export interface DeckDef {
  readonly id: string;
  readonly title: TextValueInput;
  readonly defaultLocale?: Locale;
  readonly locales?: readonly Locale[];
  readonly fonts?: DeckFontConfig;
  readonly transitions?: Record<string, TransitionDef>;
  readonly scenes: readonly AnySceneDef[];
  readonly quality?: QualityTier;
}

export type TransitionDepthMode = 'none' | 'both';

export interface TransitionRenderContext {
  readonly renderer: THREE.WebGLRenderer;
  readonly target: THREE.WebGLRenderTarget;
  readonly textureA: THREE.Texture;
  readonly textureB: THREE.Texture;
  readonly depthA?: THREE.Texture | null;
  readonly depthB?: THREE.Texture | null;
  readonly nearA?: number;
  readonly farA?: number;
  readonly nearB?: number;
  readonly farB?: number;
  readonly progress: number;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly quality: QualityTier;
  readonly params?: Record<string, number | string | boolean>;
}

export interface TransitionInstance {
  render(ctx: TransitionRenderContext): void;
  resize?(width: number, height: number, dpr: number): void;
  dispose(): void;
}

export interface TransitionDef {
  readonly id: string;
  readonly depthMode: TransitionDepthMode;
  create(renderer: THREE.WebGLRenderer, quality: QualityTier): TransitionInstance;
}

export interface EmbeddedFontMetrics {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  lineGap: number;
  ascenderEm: number;
  descenderEm: number;
  lineGapEm: number;
}

export interface EmbeddedFontPayload {
  family: string;
  voice: FontVoice;
  mime: 'font/woff2';
  base64: string;
  byteLength: number;
  sourceName: string;
  metrics?: EmbeddedFontMetrics;
}

export interface PrecomputedLineSegment {
  text: string;
  xEm: number;
  widthEm: number;
  gapBeforeEm?: number;
}

export interface PrecomputedLineRun {
  text: string;
  /** Shaped width in em units from HarfBuzz on the subsetted SFNT. */
  widthEm: number;
  ascenderEm: number;
  descenderEm: number;
  /** Optical CJK-Latin spacing segments when mixed scripts occur on a line. */
  segments?: PrecomputedLineSegment[];
}

export interface PrecomputedTextLayout {
  key: string;
  voice: FontVoice;
  sourceText: string;
  sizePx: number;
  maxWidthPx: number;
  ascenderEm: number;
  descenderEm: number;
  lineGapEm: number;
  unitsPerEm: number;
  kinsokuApplied: boolean;
  cjkLatinSpacing: boolean;
  lines: PrecomputedLineRun[];
}

export interface DeckFontManifest {
  fonts: Record<FontVoice, EmbeddedFontPayload>;
  glyphCount: number;
  voiceGlyphCounts?: Record<FontVoice, number>;
  layoutNotes?: {
    kinsokuApplied: boolean;
    cjkLatinSpacing: boolean;
    precomputedLines: Record<string, Record<string, string[]>>;
  };
  /** Real HarfBuzz-shaped line-break and baseline layouts baked at build time. */
  layouts?: Record<string, PrecomputedTextLayout>;
}

export interface TextBoundsTelemetry {
  id: string;
  text: string;
  voice: FontVoice;
  x: number;
  y: number;
  width: number;
  height: number;
  clipped: boolean;
  overflowed: boolean;
  atlasPage: number;
}

export interface QATelemetry {
  version: 1;
  tick: number;
  sceneId: string;
  beatId: string;
  beatIndex: number;
  inTransition: boolean;
  transitionId: string | null;
  transitionProgress: number;
  locale: Locale;
  quality: QualityTier;
  width: number;
  height: number;
  dpr: number;
  renderer: {
    vendor: string;
    renderer: string;
    webglVersion: string;
  };
  fontsLoaded: Record<FontVoice, boolean>;
  fontFamilies: Record<FontVoice, string>;
  mountedScenes: string[];
  mountedSceneCount: number;
  trackedResources: number;
  glGeometries: number;
  glTextures: number;
  contextLostCount: number;
  contextRestoredCount: number;
  adaptiveQualityDowngrades: number;
  disposedLeakCount: number;
  textBounds: TextBoundsTelemetry[];
  textOverflowCount: number;
  textClippedCount: number;
  activeDividerX: number | null;
  hasInteractiveDivider: boolean;
  hasFixedStepSim: boolean;
  overviewOpen: boolean;
  presenterWindowOpen: boolean;
  notesDrawerOpen: boolean;
  shaderErrors: string[];
}

export interface QAStageCapture {
  width: number;
  height: number;
  /** Top-down RGBA8 pixel buffer (length = width * height * 4). */
  rgba: Uint8Array;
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

export interface ChangePPTQABridge {
  readonly version: 1;
  readonly ready: Promise<void>;
  readonly isReady: boolean;
  seek(tick: number, inputSnapshot?: InputSnapshot): Promise<void>;
  captureStage(): QAStageCapture;
  telemetry(): QATelemetry;
  verifyAudioOffline(): Promise<OfflineAudioQAReport>;
  getSourceMap(): DeckSourceMap | null;
  getTimelineSummary(): {
    totalTicks: number;
    ticksPerSecond: number;
    locales?: Locale[];
    scenes: Array<{
      id: string;
      title?: TextValueInput;
      startTick: number;
      endTick: number;
      durationTicks: number;
      exitTransition: string | null;
      exitStartTick: number | null;
      exitEndTick: number | null;
      beats: Array<{
        id: string;
        startTick: number;
        endTick: number;
        settleTick: number;
        notes?: TextValueInput;
        qa?: BeatQASpec;
      }>;
      textSpecs?: Array<{
        id: string;
        voice: FontVoice;
        size: number;
      }>;
    }>;
  };
}

declare global {
  interface Window {
    __CHANGEPPT_QA__?: ChangePPTQABridge;
    __CHANGEPPT_FONT_MANIFEST__?: DeckFontManifest;
    __CHANGEPPT_SOURCE_MAP__?: DeckSourceMap;
  }
}
