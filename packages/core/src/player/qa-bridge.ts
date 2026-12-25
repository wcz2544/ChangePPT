import type {
  ChangePPTQABridge,
  DeckSourceMap,
  InputSnapshot,
  Locale,
  QATelemetry,
  QAStageCapture,
} from '../authoring/types.js';
import type { OfflineAudioQAReport } from '../audio/types.js';
import type { Timeline } from './clock.js';
import { TICKS_PER_SECOND } from './clock.js';

export interface QABridgeHost {
  readonly ready: Promise<void>;
  readonly isReady: boolean;
  readonly timeline: Timeline;
  readonly locales?: readonly Locale[];
  seekDeterministic(tick: number, inputSnapshot?: InputSnapshot): Promise<void>;
  captureStageRGBA(): QAStageCapture;
  getTelemetry(): QATelemetry;
  verifyAudioOffline(): Promise<OfflineAudioQAReport>;
  getSourceMap(): DeckSourceMap | null;
}

export function installQABridge(host: QABridgeHost): ChangePPTQABridge {
  const bridge: ChangePPTQABridge = {
    version: 1,
    get ready() {
      return host.ready;
    },
    get isReady() {
      return host.isReady;
    },
    seek(tick: number, inputSnapshot?: InputSnapshot): Promise<void> {
      return host.seekDeterministic(tick, inputSnapshot);
    },
    captureStage(): QAStageCapture {
      return host.captureStageRGBA();
    },
    telemetry(): QATelemetry {
      return host.getTelemetry();
    },
    verifyAudioOffline(): Promise<OfflineAudioQAReport> {
      return host.verifyAudioOffline();
    },
    getSourceMap(): DeckSourceMap | null {
      return host.getSourceMap();
    },
    getTimelineSummary() {
      return {
        totalTicks: host.timeline.totalTicks,
        ticksPerSecond: TICKS_PER_SECOND,
        ...(host.locales ? { locales: [...host.locales] } : {}),
        scenes: host.timeline.scenes.map((s) => ({
          id: s.id,
          title: s.def.title,
          startTick: s.startTick,
          endTick: s.endTick,
          durationTicks: s.durationTicks,
          exitTransition: s.exitTransition ? s.exitTransition.id : null,
          exitStartTick: s.exitTransition ? s.exitTransition.startTick : null,
          exitEndTick: s.exitTransition ? s.exitTransition.endTick : null,
          beats: s.beats.map((b) => ({
            id: b.id,
            startTick: b.globalStartTick,
            endTick: b.globalEndTick,
            settleTick: b.globalStartTick + (b.settleTick - b.startTick),
            ...(b.def.notes !== undefined ? { notes: b.def.notes } : {}),
            qa: b.def.qa,
          })),
          textSpecs: Object.entries(s.def.text).map(([id, spec]) => ({
            id,
            voice: spec.style.voice,
            size: spec.style.size,
          })),
        })),
      };
    },
  };

  window.__CHANGEPPT_QA__ = bridge;
  return bridge;
}
