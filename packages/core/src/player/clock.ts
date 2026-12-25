import type { AnySceneDef, BeatDef, DeckDef } from '../authoring/types.js';

export const TICKS_PER_SECOND = 48_000;
export const DESIGN_WIDTH = 1920;
export const DESIGN_HEIGHT = 1080;

export function secToTicks(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.round(seconds * TICKS_PER_SECOND);
}

export function ticksToSec(ticks: number): number {
  return ticks / TICKS_PER_SECOND;
}

export interface TimelineBeatEntry {
  readonly index: number;
  readonly id: string;
  readonly def: BeatDef;
  readonly startTick: number; // relative to scene start
  readonly endTick: number;   // exclusive, relative to scene start
  readonly settleTick: number; // startTick + delay + enterTicks (relative)
  readonly globalStartTick: number;
  readonly globalEndTick: number;
}

export interface TimelineTransitionEntry {
  readonly id: string;
  readonly fromSceneIndex: number;
  readonly toSceneIndex: number;
  readonly startTick: number; // global
  readonly endTick: number;   // global exclusive
  readonly durationTicks: number;
  readonly params?: Record<string, number | string | boolean>;
}

export interface TimelineSceneEntry {
  readonly index: number;
  readonly id: string;
  readonly def: AnySceneDef;
  readonly startTick: number; // global inclusive
  readonly endTick: number;   // global exclusive (before exit transition)
  readonly durationTicks: number;
  readonly beats: readonly TimelineBeatEntry[];
  readonly exitTransition: TimelineTransitionEntry | null;
}

export interface Timeline {
  readonly totalTicks: number;
  readonly scenes: readonly TimelineSceneEntry[];
  readonly transitions: readonly TimelineTransitionEntry[];
}

export interface ResolvedBeat {
  readonly beat: TimelineBeatEntry;
  readonly beatProgress: number; // 0..1 within enter duration
  readonly sceneLocalTick: number;
}

export type ResolvedFrameState =
  | {
      kind: 'scene';
      globalTick: number;
      scene: TimelineSceneEntry;
      beat: TimelineBeatEntry;
      sceneLocalTick: number;
      beatProgress: number;
    }
  | {
      kind: 'transition';
      globalTick: number;
      transition: TimelineTransitionEntry;
      fromScene: TimelineSceneEntry;
      toScene: TimelineSceneEntry;
      /** Exact normalized progress [0..1] across exit transition. */
      progress: number;
      fromLocalTick: number;
      toLocalTick: number;
    };

export function buildTimeline(deck: DeckDef): Timeline {
  const scenes: TimelineSceneEntry[] = [];
  const transitions: TimelineTransitionEntry[] = [];
  let cursor = 0;

  for (let i = 0; i < deck.scenes.length; i++) {
    const def = deck.scenes[i]!;
    const sceneStart = cursor;
    const beats: TimelineBeatEntry[] = [];
    let localCursor = 0;

    for (let b = 0; b < def.beats.length; b++) {
      const beatDef = def.beats[b]!;
      const rawDelay = beatDef.delayTicks ?? 0;
      const rawEnter =
        beatDef.enterTicks !== undefined
          ? beatDef.enterTicks
          : beatDef.enterSec !== undefined
            ? secToTicks(beatDef.enterSec)
            : undefined;
      const rawHold =
        beatDef.holdTicks !== undefined
          ? beatDef.holdTicks
          : beatDef.holdSec !== undefined
            ? secToTicks(beatDef.holdSec)
            : undefined;
      if (!Number.isFinite(rawDelay) || rawDelay < 0) {
        throw new Error(`Scene "${def.id}" beat "${beatDef.id}" has invalid delayTicks: ${String(rawDelay)}`);
      }
      if (rawEnter === undefined || !Number.isFinite(rawEnter) || rawEnter < 0) {
        throw new Error(`Scene "${def.id}" beat "${beatDef.id}" has invalid enterTicks/enterSec: ${String(rawEnter)}`);
      }
      if (rawHold === undefined || !Number.isFinite(rawHold) || rawHold < 0) {
        throw new Error(`Scene "${def.id}" beat "${beatDef.id}" has invalid holdTicks/holdSec: ${String(rawHold)}`);
      }
      const delay = Math.max(0, Math.round(rawDelay));
      const enter = Math.max(0, Math.round(rawEnter));
      const hold = Math.max(1, Math.round(rawHold));
      const bStart = localCursor;
      const bEnd = bStart + delay + enter + hold;
      const settle = bStart + delay + enter;
      beats.push({
        index: b,
        id: beatDef.id,
        def: beatDef,
        startTick: bStart,
        endTick: bEnd,
        settleTick: settle,
        globalStartTick: sceneStart + bStart,
        globalEndTick: sceneStart + bEnd,
      });
      localCursor = bEnd;
    }

    const durationTicks = localCursor;
    const sceneEnd = sceneStart + durationTicks;
    cursor = sceneEnd;

    let exitTransition: TimelineTransitionEntry | null = null;
    if (def.exit && i < deck.scenes.length - 1) {
      const dur =
        def.exit.durationTicks !== undefined
          ? Math.max(1, Math.round(def.exit.durationTicks))
          : secToTicks(def.exit.durationSec ?? 1.0);
      exitTransition = {
        id: def.exit.transition,
        fromSceneIndex: i,
        toSceneIndex: i + 1,
        startTick: cursor,
        endTick: cursor + dur,
        durationTicks: dur,
        params: def.exit.params,
      };
      transitions.push(exitTransition);
      cursor += dur;
    }

    scenes.push({
      index: i,
      id: def.id,
      def,
      startTick: sceneStart,
      endTick: sceneEnd,
      durationTicks,
      beats,
      exitTransition,
    });
  }

  return {
    totalTicks: cursor,
    scenes,
    transitions,
  };
}

export function clampTick(tick: number, timeline: Timeline): number {
  if (!Number.isFinite(tick)) return 0;
  const maxTick = Math.max(0, timeline.totalTicks - 1);
  return Math.max(0, Math.min(maxTick, Math.round(tick)));
}

export function resolveBeatAtLocalTick(scene: TimelineSceneEntry, localTick: number): ResolvedBeat {
  const clamped = Math.max(0, Math.min(scene.durationTicks, localTick));
  let chosen = scene.beats[scene.beats.length - 1]!;
  for (const beat of scene.beats) {
    if (clamped >= beat.startTick && clamped < beat.endTick) {
      chosen = beat;
      break;
    }
  }
  const delay = Math.max(0, Math.round(chosen.def.delayTicks ?? 0));
  const rawEnter =
    chosen.def.enterTicks !== undefined
      ? chosen.def.enterTicks
      : chosen.def.enterSec !== undefined
        ? secToTicks(chosen.def.enterSec)
        : 0;
  const enter = Math.max(0, Math.round(rawEnter));
  let progress = 1;
  if (enter > 0) {
    progress = (clamped - (chosen.startTick + delay)) / enter;
    progress = Math.max(0, Math.min(1, progress));
  }
  return {
    beat: chosen,
    beatProgress: progress,
    sceneLocalTick: clamped,
  };
}

/**
 * Resolves a global tick into either a single active scene or an active exit transition.
 * Transitions use half-open intervals [startTick, endTick) and blend Scene A end state
 * (localTick = A.durationTicks) to Scene B tick 0.
 */
export function resolveTimelineFrame(timeline: Timeline, rawTick: number): ResolvedFrameState {
  const maxValid = Math.max(0, timeline.totalTicks);
  const tick = Math.max(0, Math.min(maxValid, Math.round(rawTick)));

  // Check transitions first using half-open [startTick, endTick)
  for (const tr of timeline.transitions) {
    if (tick >= tr.startTick && tick < tr.endTick) {
      const fromScene = timeline.scenes[tr.fromSceneIndex]!;
      const toScene = timeline.scenes[tr.toSceneIndex]!;
      const progress = Math.max(0, Math.min(1, (tick - tr.startTick) / tr.durationTicks));
      return {
        kind: 'transition',
        globalTick: tick,
        transition: tr,
        fromScene,
        toScene,
        progress,
        fromLocalTick: fromScene.durationTicks,
        toLocalTick: 0,
      };
    }
  }

  // Otherwise find active scene [startTick, endTick)
  for (const scene of timeline.scenes) {
    if (tick >= scene.startTick && tick < scene.endTick) {
      const localTick = tick - scene.startTick;
      const resolved = resolveBeatAtLocalTick(scene, localTick);
      return {
        kind: 'scene',
        globalTick: tick,
        scene,
        beat: resolved.beat,
        sceneLocalTick: localTick,
        beatProgress: resolved.beatProgress,
      };
    }
  }

  // Exact end tick clamps to last scene's final state
  const last = timeline.scenes[timeline.scenes.length - 1]!;
  const resolved = resolveBeatAtLocalTick(last, last.durationTicks);
  return {
    kind: 'scene',
    globalTick: tick,
    scene: last,
    beat: resolved.beat,
    sceneLocalTick: last.durationTicks,
    beatProgress: 1,
  };
}
