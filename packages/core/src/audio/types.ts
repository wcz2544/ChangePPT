export type FoleyId =
  | 'type'
  | 'delete'
  | 'select'
  | 'paper'
  | 'whoosh'
  | 'water'
  | 'wind'
  | 'creak'
  | 'domino'
  | 'thud'
  | 'boom'
  | 'snap'
  | 'tick'
  | 'shimmer'
  | 'riser';

export type SynthId = 'pad' | 'bell' | 'marimba' | 'keys' | 'sub';

export type BedId = 'hum' | 'room' | 'strings' | 'organ' | 'choir' | 'air' | 'warm' | 'low';

export type IRId = 'ir.hall' | 'ir.room';

export type SoundFamily = 'foley' | 'synth' | 'bed';

export const FOLEY_IDS: readonly FoleyId[] = [
  'type',
  'delete',
  'select',
  'paper',
  'whoosh',
  'water',
  'wind',
  'creak',
  'domino',
  'thud',
  'boom',
  'snap',
  'tick',
  'shimmer',
  'riser',
] as const;

export const SYNTH_IDS: readonly SynthId[] = ['pad', 'bell', 'marimba', 'keys', 'sub'] as const;

export const BED_IDS: readonly BedId[] = [
  'hum',
  'room',
  'strings',
  'organ',
  'choir',
  'air',
  'warm',
  'low',
] as const;

export interface FoleyPlayOptions {
  gain?: number;
  pan?: number;
  rate?: number;
  hallSend?: number;
  roomSend?: number;
  delaySec?: number;
  /** Internal flag: skip automatic rapid-repeat detune/taper when caller already scheduled a burst. */
  bypassAntiMachineGun?: boolean;
}

export interface AudioBurstSpec {
  /** Number of foley hits in the burst (1..24). */
  count: number;
  /** Seconds between consecutive hits. Below `convergeToWhooshBelowSec`, collapses into a smooth whoosh. */
  intervalSec: number;
  /** Per-hit gain taper multiplier in (0.5..1.0] (default 0.92). */
  gainDecay?: number;
  /** Deterministic alternating pitch variation amplitude in cents (default 35). */
  pitchSpreadCents?: number;
  /** Interval threshold in seconds below which rapid hits (>= 3) collapse into a single whoosh (default 0.055). */
  convergeToWhooshBelowSec?: number;
}

export interface SynthPlayOptions {
  note?: number;
  notes?: readonly number[];
  arpeggioSec?: number;
  gain?: number;
  durationSec?: number;
  pan?: number;
  hallSend?: number;
  roomSend?: number;
  reverse?: boolean;
  delaySec?: number;
}

export interface BedOptions {
  gain?: number;
  fadeSec?: number;
  hallSend?: number;
  roomSend?: number;
  lowpassHz?: number;
}

export interface SceneAudioAPI {
  playFoley(id: FoleyId, opts?: FoleyPlayOptions): void;
  playSynth(id: SynthId, opts?: SynthPlayOptions): void;
  setBed(id: BedId | null, opts?: BedOptions): void;
  unlock(): Promise<boolean>;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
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
  families: {
    foley: number;
    synth: number;
    bed: number;
  };
  irReady: {
    hall: boolean;
    room: boolean;
  };
  error?: string;
}

export interface MasteringParams {
  compressorThreshold: number;
  compressorKnee: number;
  compressorRatio: number;
  compressorAttack: number;
  compressorRelease: number;
  saturationDrive: number;
  hallReturnGain: number;
  roomReturnGain: number;
  masterGain: number;
}

export const DEFAULT_MASTERING_PARAMS: MasteringParams = {
  compressorThreshold: -15,
  compressorKnee: 10,
  compressorRatio: 5,
  compressorAttack: 0.004,
  compressorRelease: 0.18,
  saturationDrive: 1.25,
  hallReturnGain: 0.34,
  roomReturnGain: 0.22,
  masterGain: 0.82,
};
