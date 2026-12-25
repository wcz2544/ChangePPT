import type { AudioCueDef } from '../authoring/types.js';
import { AUDIO_SAMPLE_RATE, AudioBufferBank } from './bank.js';
import {
  BED_IDS,
  DEFAULT_MASTERING_PARAMS,
  FOLEY_IDS,
  SYNTH_IDS,
  type AudioBurstSpec,
  type BedId,
  type BedOptions,
  type FoleyId,
  type FoleyPlayOptions,
  type MasteringParams,
  type SceneAudioAPI,
  type SynthId,
  type SynthPlayOptions,
} from './types.js';

export interface MasteringBusNodes {
  dryBus: GainNode;
  hallSend: GainNode;
  roomSend: GainNode;
  hallConvolver: ConvolverNode;
  roomConvolver: ConvolverNode;
  hallReturn: GainNode;
  roomReturn: GainNode;
  compressor: DynamicsCompressorNode;
  shaper: WaveShaperNode;
  masterGain: GainNode;
}

/** Build warm soft-clip saturation curve (tanh-based with smooth asymptote <= 0.96). */
export function buildSoftClipCurve(drive = 1.25, samples = 2048): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = (Math.tanh(x * drive) / norm) * 0.96;
  }
  return curve;
}

export function createMasteringBus(
  ctx: BaseAudioContext,
  bank: AudioBufferBank,
  params: MasteringParams = DEFAULT_MASTERING_PARAMS,
): MasteringBusNodes {
  const dryBus = ctx.createGain();
  const hallSend = ctx.createGain();
  const roomSend = ctx.createGain();

  const hallConvolver = ctx.createConvolver();
  hallConvolver.normalize = false;
  hallConvolver.buffer = bank.getAudioBuffer(ctx, 'ir.hall');

  const roomConvolver = ctx.createConvolver();
  roomConvolver.normalize = false;
  roomConvolver.buffer = bank.getAudioBuffer(ctx, 'ir.room');

  const hallReturn = ctx.createGain();
  hallReturn.gain.value = params.hallReturnGain;

  const roomReturn = ctx.createGain();
  roomReturn.gain.value = params.roomReturnGain;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = params.compressorThreshold;
  compressor.knee.value = params.compressorKnee;
  compressor.ratio.value = params.compressorRatio;
  compressor.attack.value = params.compressorAttack;
  compressor.release.value = params.compressorRelease;

  const shaper = ctx.createWaveShaper();
  shaper.curve = buildSoftClipCurve(params.saturationDrive);
  shaper.oversample = '2x';

  const masterGain = ctx.createGain();
  masterGain.gain.value = params.masterGain;

  dryBus.connect(compressor);
  hallSend.connect(hallConvolver);
  hallConvolver.connect(hallReturn);
  hallReturn.connect(compressor);

  roomSend.connect(roomConvolver);
  roomConvolver.connect(roomReturn);
  roomReturn.connect(compressor);

  compressor.connect(shaper);
  shaper.connect(masterGain);
  masterGain.connect(ctx.destination);

  return {
    dryBus,
    hallSend,
    roomSend,
    hallConvolver,
    roomConvolver,
    hallReturn,
    roomReturn,
    compressor,
    shaper,
    masterGain,
  };
}

export function isValidFoleyId(id: string): id is FoleyId {
  return (FOLEY_IDS as readonly string[]).includes(id);
}

export function isValidSynthId(id: string): id is SynthId {
  return (SYNTH_IDS as readonly string[]).includes(id);
}

export function isValidBedId(id: string): id is BedId {
  return (BED_IDS as readonly string[]).includes(id);
}

interface ActiveBedVoice {
  id: BedId;
  source: AudioBufferSourceNode;
  gain: GainNode;
  filter: BiquadFilterNode;
}

export function resolveCueOffsetSec(cue: Pick<AudioCueDef, 'offsetSec' | 'offsetTicks'>): number {
  if (cue.offsetSec !== undefined) return Math.max(0, cue.offsetSec);
  if (cue.offsetTicks !== undefined) return Math.max(0, cue.offsetTicks / AUDIO_SAMPLE_RATE);
  return 0;
}

const ANTI_MACHINE_GUN_PATTERN = [0, 1, -0.75, 0.55, -1, 0.35, -0.45, 0.85] as const;

export interface PlannedFoleyHit {
  instrument: FoleyId;
  delaySec: number;
  gain: number;
  rate: number;
  pan: number;
  converged: boolean;
}

/**
 * Deterministic anti-machine-gun burst planner shared by live playback and OfflineAudioContext QA.
 * - Alternates deterministic micro-detune (±pitchSpreadCents) and tapers gain (gainDecay^i)
 *   so repeated foley hits sound organic rather than robotic.
 * - Collapses dense bursts (count >= 3 and intervalSec < convergeToWhooshBelowSec) into a
 *   single sculpted `whoosh` so high-frequency repetition never buzzes.
 */
export function planFoleyBurst(
  instrument: FoleyId,
  baseGain: number,
  basePan: number,
  burst: AudioBurstSpec,
): PlannedFoleyHit[] {
  const count = Math.max(1, Math.min(24, Math.round(burst.count)));
  const intervalSec = Math.max(0, burst.intervalSec);
  const convergeBelow = burst.convergeToWhooshBelowSec ?? 0.055;
  const clampedBaseGain = Math.max(0, Math.min(1.5, baseGain));
  const clampedBasePan = Math.max(-1, Math.min(1, basePan));

  if (count >= 3 && intervalSec < convergeBelow) {
    return [
      {
        instrument: 'whoosh',
        delaySec: 0,
        gain: Math.min(0.85, clampedBaseGain * 0.9),
        rate: 1.0 + Math.min(0.25, count * 0.015),
        pan: clampedBasePan,
        converged: true,
      },
    ];
  }

  const gainDecay = Math.max(0.5, Math.min(1.0, burst.gainDecay ?? 0.92));
  const spreadCents = Math.max(0, Math.min(200, burst.pitchSpreadCents ?? 35));
  const hits: PlannedFoleyHit[] = [];

  for (let i = 0; i < count; i++) {
    const pattern = ANTI_MACHINE_GUN_PATTERN[i % ANTI_MACHINE_GUN_PATTERN.length]!;
    const cents = pattern * spreadCents;
    const rate = Math.pow(2, cents / 1200);
    const gain = clampedBaseGain * Math.pow(gainDecay, i);
    const panJitter = i === 0 ? 0 : (i % 2 === 0 ? -1 : 1) * Math.min(0.18, i * 0.03);
    hits.push({
      instrument,
      delaySec: i * intervalSec,
      gain,
      rate,
      pan: Math.max(-1, Math.min(1, clampedBasePan + panJitter)),
      converged: false,
    });
  }
  return hits;
}

interface ActiveOneShot {
  source: AudioBufferSourceNode;
  gain: GainNode;
  startTime: number;
}

/**
 * Live 48 kHz procedural Web Audio Engine with:
 * - Frame-sliced coroutine PCM buffer bank
 * - Dry + ir.hall (4.6s) + ir.room (0.55s) sends -> compressor -> 2x soft-clip -> master
 * - Smooth scene bed crossfading & explicit clearing on bedless scenes
 * - Active one-shot tracking & clean fade/stop on cuts, mute, blackout, context loss
 * - Pending pre-unlock state replay on first user gesture
 * - Zero external audio files
 */
export class ChangePPTAudioEngine {
  public readonly bank: AudioBufferBank;
  private readonly headless: boolean;
  private ctx: AudioContext | null = null;
  private bus: MasteringBusNodes | null = null;
  private activeBed: ActiveBedVoice | null = null;
  private readonly activeOneShots = new Set<ActiveOneShot>();
  private readonly recentFoleyHits = new Map<FoleyId, { lastWhen: number; streak: number }>();
  private muted = false;
  private silenced = false; // blackout / pause / contextLost
  private unlocked = false;
  private disposed = false;
  private lastSceneId: string | null = null;
  private lastBeatKey: string | null = null;
  private lastTransitionKey: string | null = null;
  private pendingState: {
    sceneId: string;
    beatId: string;
    cues: readonly AudioCueDef[] | undefined;
    transitionId: string | null;
  } | null = null;

  constructor(headless = false) {
    this.headless = headless;
    this.bank = new AudioBufferBank(AUDIO_SAMPLE_RATE);
    if (!headless) {
      this.bank.enqueueDefaults();
      this.bank.startIdleSlicing(1.6);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public async unlock(): Promise<boolean> {
    if (this.headless || this.disposed) return false;
    if (!this.ctx) {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) return false;
      try {
        this.ctx = new AudioCtxCtor({ sampleRate: AUDIO_SAMPLE_RATE });
        this.bus = createMasteringBus(this.ctx, this.bank, DEFAULT_MASTERING_PARAMS);
        this.applyMasterGain(true);
      } catch {
        return false;
      }
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    const wasUnlocked = this.unlocked;
    this.unlocked = this.ctx.state === 'running';
    if (!wasUnlocked && this.unlocked && this.pendingState) {
      const p = this.pendingState;
      this.lastSceneId = null;
      this.lastBeatKey = null;
      this.lastTransitionKey = null;
      this.onTimelineEnter(p.sceneId, p.beatId, p.cues, p.transitionId);
    }
    return this.unlocked;
  }

  private stopActiveOneShots(fadeSec = 0.05): void {
    if (!this.ctx || this.activeOneShots.size === 0) return;
    const now = this.ctx.currentTime;
    for (const shot of this.activeOneShots) {
      try {
        shot.gain.gain.cancelScheduledValues(now);
        if (shot.startTime > now) {
          // Queued future one-shot: cancel immediately so it never fires after cut/mute/blackout!
          shot.gain.gain.setValueAtTime(0, now);
          shot.source.stop(now);
        } else {
          // Already-playing one-shot: fade smoothly to avoid clicks
          shot.gain.gain.setValueAtTime(shot.gain.gain.value, now);
          shot.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
          shot.source.stop(now + fadeSec + 0.02);
        }
      } catch {
        // already stopped
      }
    }
    this.activeOneShots.clear();
    this.recentFoleyHits.clear();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopActiveOneShots(0.06);
    this.applyMasterGain(false);
  }

  public setSilenced(silenced: boolean): void {
    this.silenced = silenced;
    if (silenced) this.stopActiveOneShots(0.06);
    this.applyMasterGain(false);
  }

  private applyMasterGain(immediate: boolean): void {
    if (!this.ctx || !this.bus) return;
    const target = this.muted || this.silenced ? 0 : DEFAULT_MASTERING_PARAMS.masterGain;
    const now = this.ctx.currentTime;
    const g = this.bus.masterGain.gain;
    g.cancelScheduledValues(now);
    if (immediate) {
      g.setValueAtTime(target, now);
    } else {
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(target, now + (target === 0 ? 0.08 : 0.14));
    }
  }

  public playFoley(id: FoleyId, opts: FoleyPlayOptions = {}): void {
    if (this.headless || this.disposed || !this.ctx || !this.bus || this.ctx.state !== 'running') return;
    if (this.muted || this.silenced) return;

    const when = this.ctx.currentTime + Math.max(0, opts.delaySec ?? 0);
    let effectiveRate = opts.rate ?? 1;
    let effectiveGain = opts.gain ?? 0.55;

    // Automatic anti-machine-gun guard for rapid repeated calls to the same foley within 400 ms
    if (!opts.bypassAntiMachineGun) {
      const prev = this.recentFoleyHits.get(id);
      const dt = prev ? Math.abs(when - prev.lastWhen) : Infinity;
      const streak = dt < 0.4 ? Math.min(12, (prev?.streak ?? 0) + 1) : 0;
      this.recentFoleyHits.set(id, { lastWhen: when, streak });
      if (streak > 0) {
        const pattern = ANTI_MACHINE_GUN_PATTERN[streak % ANTI_MACHINE_GUN_PATTERN.length]!;
        effectiveRate *= Math.pow(2, (pattern * 35) / 1200);
        effectiveGain *= Math.pow(0.92, Math.min(streak, 6));
      }
    }

    const buffer = this.bank.getAudioBuffer(this.ctx, `foley:${id}`);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (effectiveRate !== 1) src.playbackRate.value = Math.max(0.25, Math.min(4, effectiveRate));

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.value = Math.max(0, Math.min(1.5, effectiveGain));

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, opts.pan ?? 0));

    src.connect(voiceGain);
    voiceGain.connect(panner);
    panner.connect(this.bus.dryBus);

    const hallSendVal = opts.hallSend ?? 0.16;
    if (hallSendVal > 0) {
      const s = this.ctx.createGain();
      s.gain.value = hallSendVal;
      panner.connect(s);
      s.connect(this.bus.hallSend);
    }

    const roomSendVal = opts.roomSend ?? 0.24;
    if (roomSendVal > 0) {
      const s = this.ctx.createGain();
      s.gain.value = roomSendVal;
      panner.connect(s);
      s.connect(this.bus.roomSend);
    }

    const entry: ActiveOneShot = { source: src, gain: voiceGain, startTime: when };
    this.activeOneShots.add(entry);
    src.onended = () => {
      this.activeOneShots.delete(entry);
    };
    src.start(when);
  }

  public playSynth(id: SynthId, opts: SynthPlayOptions = {}): void {
    if (this.headless || this.disposed || !this.ctx || !this.bus || this.ctx.state !== 'running') return;
    if (this.muted || this.silenced) return;

    const notes = opts.notes && opts.notes.length > 0 ? opts.notes : [opts.note ?? 60];
    const arp = Math.max(0, opts.arpeggioSec ?? 0);
    const dur = Math.max(0.12, Math.min(10, opts.durationSec ?? (id === 'pad' ? 3.2 : id === 'bell' ? 2.4 : 1.1)));
    const gainPerVoice = Math.max(0, Math.min(1.2, (opts.gain ?? 0.34) / Math.sqrt(notes.length)));
    const baseTime = this.ctx.currentTime + Math.max(0, opts.delaySec ?? 0);

    for (let i = 0; i < notes.length; i++) {
      const midi = notes[i]!;
      const startTime = baseTime + i * arp;
      const buf = this.bank.getSynthBuffer(this.ctx, id, midi, dur, Boolean(opts.reverse));
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const voiceGain = this.ctx.createGain();
      voiceGain.gain.value = gainPerVoice;

      const panner = this.ctx.createStereoPanner();
      const spread = notes.length > 1 ? ((i / (notes.length - 1)) * 2 - 1) * 0.28 : 0;
      panner.pan.value = Math.max(-1, Math.min(1, (opts.pan ?? 0) + spread));

      src.connect(voiceGain);
      voiceGain.connect(panner);
      panner.connect(this.bus.dryBus);

      const hallVal = opts.hallSend ?? (id === 'pad' || id === 'bell' ? 0.55 : 0.25);
      if (hallVal > 0) {
        const s = this.ctx.createGain();
        s.gain.value = hallVal;
        panner.connect(s);
        s.connect(this.bus.hallSend);
      }

      const roomVal = opts.roomSend ?? 0.18;
      if (roomVal > 0) {
        const s = this.ctx.createGain();
        s.gain.value = roomVal;
        panner.connect(s);
        s.connect(this.bus.roomSend);
      }

      const entry: ActiveOneShot = { source: src, gain: voiceGain, startTime };
      this.activeOneShots.add(entry);
      src.onended = () => {
        this.activeOneShots.delete(entry);
      };
      src.start(startTime);
    }
  }

  public setBed(id: BedId | null, opts: BedOptions = {}): void {
    if (this.headless || this.disposed || !this.ctx || !this.bus) return;
    const fadeSec = Math.max(0.08, opts.fadeSec ?? 0.85);
    const now = this.ctx.currentTime;

    // Skip restart if identical bed is already active
    if (id && this.activeBed && this.activeBed.id === id) {
      const targetG = Math.max(0, Math.min(0.65, opts.gain ?? 0.16));
      this.activeBed.gain.gain.cancelScheduledValues(now);
      this.activeBed.gain.gain.setValueAtTime(this.activeBed.gain.gain.value, now);
      this.activeBed.gain.gain.linearRampToValueAtTime(targetG, now + fadeSec * 0.5);
      return;
    }

    // Fade out existing bed cleanly
    if (this.activeBed) {
      const prev = this.activeBed;
      this.activeBed = null;
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
      prev.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
      try {
        prev.source.stop(now + fadeSec + 0.05);
      } catch {
        // already stopped
      }
    }

    if (!id) return;

    const buf = this.bank.getAudioBuffer(this.ctx, `bed:${id}`);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = opts.lowpassHz ?? 2400;

    const gain = this.ctx.createGain();
    const targetG = Math.max(0, Math.min(0.65, opts.gain ?? 0.16));
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(targetG, now + fadeSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus.dryBus);

    const hallVal = opts.hallSend ?? 0.42;
    if (hallVal > 0) {
      const s = this.ctx.createGain();
      s.gain.value = hallVal;
      gain.connect(s);
      s.connect(this.bus.hallSend);
    }

    src.start(now);
    this.activeBed = { id, source: src, gain, filter };
  }

  public createSceneAPI(): SceneAudioAPI {
    return {
      playFoley: (id, opts) => this.playFoley(id, opts),
      playSynth: (id, opts) => this.playSynth(id, opts),
      setBed: (id, opts) => this.setBed(id, opts),
      unlock: () => this.unlock(),
      setMuted: (m) => this.setMuted(m),
      isMuted: () => this.isMuted(),
    };
  }

  public triggerCue(cue: AudioCueDef, delaySec = 0): void {
    const pitchArr = Array.isArray(cue.pitch) ? cue.pitch : undefined;
    const pitchSingle = typeof cue.pitch === 'number' ? cue.pitch : undefined;
    const durSec =
      cue.durationSec ?? (cue.durationTicks !== undefined ? cue.durationTicks / AUDIO_SAMPLE_RATE : undefined);

    if (cue.kind === 'foley' && isValidFoleyId(cue.instrument)) {
      if (cue.burst) {
        const hits = planFoleyBurst(cue.instrument, cue.gain ?? 0.55, cue.pan ?? 0, cue.burst);
        for (const hit of hits) {
          this.playFoley(hit.instrument, {
            gain: hit.gain,
            pan: hit.pan,
            rate: hit.rate,
            hallSend: cue.hallSend,
            roomSend: cue.roomSend,
            delaySec: delaySec + hit.delaySec,
            bypassAntiMachineGun: true,
          });
        }
      } else {
        this.playFoley(cue.instrument, {
          gain: cue.gain,
          pan: cue.pan,
          hallSend: cue.hallSend,
          roomSend: cue.roomSend,
          delaySec,
        });
      }
    } else if (cue.kind === 'synth' && isValidSynthId(cue.instrument)) {
      this.playSynth(cue.instrument, {
        note: cue.note ?? pitchSingle,
        notes: cue.notes ?? pitchArr,
        arpeggioSec: cue.arpeggioSec,
        gain: cue.gain,
        durationSec: durSec,
        pan: cue.pan,
        hallSend: cue.hallSend,
        roomSend: cue.roomSend,
        reverse: cue.reverse,
        delaySec,
      });
    } else if (cue.kind === 'bed' && isValidBedId(cue.instrument)) {
      this.setBed(cue.instrument, {
        gain: cue.gain,
        fadeSec: durSec ?? 0.9,
        hallSend: cue.hallSend,
      });
    }
  }

  /** Called by DeckPlayer when entering a scene/beat so declarative audio[] cues fire once per entry. */
  public onTimelineEnter(
    sceneId: string,
    beatId: string,
    cues: readonly AudioCueDef[] | undefined,
    transitionId: string | null,
  ): void {
    if (this.headless || this.disposed) return;

    this.pendingState = { sceneId, beatId, cues, transitionId };
    if (!this.unlocked || !this.ctx || !this.bus || this.ctx.state !== 'running') {
      return;
    }

    if (transitionId) {
      const trKey = `${sceneId}:${transitionId}`;
      if (trKey !== this.lastTransitionKey) {
        this.lastTransitionKey = trKey;
        this.stopActiveOneShots(0.05);
        const trCues = (cues ?? []).filter((c) => c.trigger === 'transition');
        if (trCues.length > 0) {
          for (const cue of trCues) {
            this.triggerCue(cue, resolveCueOffsetSec(cue));
          }
        } else {
          // Subtle tasteful built-in transition foley mapping
          if (transitionId === 'tear' || transitionId === 'fold') this.playFoley('paper', { gain: 0.36 });
          else if (transitionId === 'wash') this.playFoley('water', { gain: 0.32 });
          else if (transitionId === 'slam') this.playFoley('boom', { gain: 0.34 });
          else if (transitionId === 'flaps') this.playFoley('domino', { gain: 0.35 });
          else if (transitionId === 'daybreak') this.playFoley('shimmer', { gain: 0.30 });
          else this.playFoley('whoosh', { gain: 0.28 });
        }
      }
      return;
    }

    const wasInTransition = this.lastTransitionKey !== null;
    this.lastTransitionKey = null;
    const isNewScene = sceneId !== this.lastSceneId;
    const beatKey = `${sceneId}:${beatId}`;
    const isNewBeat = beatKey !== this.lastBeatKey;

    if (wasInTransition || isNewScene || isNewBeat) {
      this.stopActiveOneShots(0.06);
    }

    if (isNewScene) {
      this.lastSceneId = sceneId;
      const bedCue = (cues ?? []).find((c) => c.kind === 'bed');
      if (bedCue && isValidBedId(bedCue.instrument)) {
        this.setBed(bedCue.instrument, {
          gain: bedCue.gain ?? 0.14,
          fadeSec: bedCue.durationSec ?? 0.9,
          hallSend: bedCue.hallSend ?? 0.42,
        });
      } else {
        // Explicitly clear previous bed when entering a bedless scene
        this.setBed(null, { fadeSec: 0.65 });
      }
    }

    if (isNewBeat) {
      this.lastBeatKey = beatKey;
      for (const cue of cues ?? []) {
        if (cue.kind === 'bed') continue;
        if (cue.trigger === 'transition') continue;
        if (cue.trigger === 'scene') {
          if (!isNewScene) continue;
        } else if (cue.beatId && cue.beatId !== beatId) {
          continue;
        }
        this.triggerCue(cue, resolveCueOffsetSec(cue));
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopActiveOneShots(0.03);
    this.setBed(null, { fadeSec: 0.08 });
    this.bank.dispose();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.bus = null;
    }
  }
}
