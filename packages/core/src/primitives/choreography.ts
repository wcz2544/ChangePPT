import * as THREE from 'three';

export const FIXED_STEP_HZ = 120;
export const TICKS_PER_FIXED_STEP = 400; // 48,000 / 120 = exact 400 ticks per physics step!

export function clamp01(t: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function remap(v: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
  if (inMax === inMin) return outMin;
  return lerp(outMin, outMax, clamp01((v - inMin) / (inMax - inMin)));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function linear(t: number): number {
  return clamp01(t);
}

export function easeInCubic(t: number): number {
  const k = clamp01(t);
  return k * k * k;
}

export function easeOutCubic(t: number): number {
  const k = clamp01(t);
  return 1 - Math.pow(1 - k, 3);
}

export function easeInOutCubic(t: number): number {
  const k = clamp01(t);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

export function easeOutQuart(t: number): number {
  const k = clamp01(t);
  return 1 - Math.pow(1 - k, 4);
}

export function easeInOutQuart(t: number): number {
  const k = clamp01(t);
  return k < 0.5 ? 8 * k * k * k * k : 1 - Math.pow(-2 * k + 2, 4) / 2;
}

export function easeOutQuint(t: number): number {
  const k = clamp01(t);
  return 1 - Math.pow(1 - k, 5);
}

export function easeOutExpo(t: number): number {
  const k = clamp01(t);
  return k >= 1 ? 1 : 1 - Math.pow(2, -10 * k);
}

export function easeOutBack(t: number): number {
  const k = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}

export interface CameraKeyframe {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
  ease?: (t: number) => number;
}

export interface CameraRig {
  sample(t: number): void;
  setPose(
    px: number,
    py: number,
    pz: number,
    tx: number,
    ty: number,
    tz: number,
    fov?: number,
  ): void;
}

/** Deterministic keyframed camera choreography helper. */
export function createCameraRig(
  camera: THREE.PerspectiveCamera,
  keyframes?: readonly CameraKeyframe[],
): CameraRig {
  const sorted = keyframes ? [...keyframes].sort((a, b) => a.t - b.t) : [];
  const tmpTarget = new THREE.Vector3();

  const applyPose = (
    px: number,
    py: number,
    pz: number,
    tx: number,
    ty: number,
    tz: number,
    fov?: number,
  ) => {
    camera.position.set(px, py, pz);
    tmpTarget.set(tx, ty, tz);
    camera.lookAt(tmpTarget);
    if (fov !== undefined && Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  };

  return {
    setPose: applyPose,
    sample(t: number) {
      if (sorted.length === 0) return;
      if (t <= sorted[0]!.t || sorted.length === 1) {
        const k = sorted[0]!;
        applyPose(k.position[0], k.position[1], k.position[2], k.target[0], k.target[1], k.target[2], k.fov);
        return;
      }
      const last = sorted[sorted.length - 1]!;
      if (t >= last.t) {
        applyPose(
          last.position[0],
          last.position[1],
          last.position[2],
          last.target[0],
          last.target[1],
          last.target[2],
          last.fov,
        );
        return;
      }
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i]!;
        const b = sorted[i + 1]!;
        if (t >= a.t && t <= b.t) {
          const span = Math.max(1e-6, b.t - a.t);
          const raw = (t - a.t) / span;
          const easeFn = b.ease ?? easeInOutCubic;
          const k = easeFn(raw);
          applyPose(
            lerp(a.position[0], b.position[0], k),
            lerp(a.position[1], b.position[1], k),
            lerp(a.position[2], b.position[2], k),
            lerp(a.target[0], b.target[0], k),
            lerp(a.target[1], b.target[1], k),
            lerp(a.target[2], b.target[2], k),
            a.fov !== undefined || b.fov !== undefined
              ? lerp(a.fov ?? camera.fov, b.fov ?? camera.fov, k)
              : undefined,
          );
          return;
        }
      }
    },
  };
}

export interface FixedStepSimOptions<TState> {
  /** Initial simulation state at step 0. */
  createInitialState(): TState;
  /** Pure/deterministic in-place physics advance by fixed dt = 1/120 sec. */
  step(state: TState, dtSec: number, stepIndex: number): void;
  /** Deep clone state for deterministic snapshot replay cache. */
  clone(state: TState): TState;
  /** Number of 120 Hz steps between cached snapshots (default 30 = 0.25s). */
  snapshotInterval?: number;
  /** Fixed step size in 48 kHz ticks (default 400 = 120 Hz). */
  ticksPerStep?: number;
}

/**
 * Deterministic 120 Hz fixed-step simulation adapter with snapshot replay.
 * Forward seeks, backward seeks, and random jumps produce bit-exact identical states!
 */
export class FixedStepSim<TState> {
  private readonly snapshotInterval: number;
  private readonly ticksPerStep: number;
  private readonly dtSec: number;
  private readonly snapshots = new Map<number, TState>();
  private currentStep = 0;
  private state: TState;

  constructor(private readonly opts: FixedStepSimOptions<TState>) {
    this.snapshotInterval = Math.max(1, opts.snapshotInterval ?? 30);
    this.ticksPerStep = Math.max(1, Math.round(opts.ticksPerStep ?? TICKS_PER_FIXED_STEP));
    this.dtSec = this.ticksPerStep / 48_000;
    this.state = opts.createInitialState();
    this.snapshots.set(0, opts.clone(this.state));
  }

  get stepCount(): number {
    return this.currentStep;
  }

  get snapshotCount(): number {
    return this.snapshots.size;
  }

  /** Advance or replay deterministically to the exact fixed step corresponding to `localTick`. */
  sampleAtTick(localTick: number): TState {
    const safeTick = Math.max(0, Math.round(localTick));
    const targetStep = Math.floor(safeTick / this.ticksPerStep);
    return this.sampleAtStep(targetStep);
  }

  sampleAtStep(targetStep: number): TState {
    const step = Math.max(0, Math.round(targetStep));
    if (step === this.currentStep) {
      return this.state;
    }

    if (step < this.currentStep) {
      // Find nearest snapshot <= targetStep and replay deterministically forward
      let bestSnap = 0;
      for (const k of this.snapshots.keys()) {
        if (k <= step && k > bestSnap) bestSnap = k;
      }
      const snapState = this.snapshots.get(bestSnap)!;
      this.state = this.opts.clone(snapState);
      this.currentStep = bestSnap;
    } else {
      // Also jump forward from a closer cached snapshot if one exists
      let bestSnap = this.currentStep;
      for (const k of this.snapshots.keys()) {
        if (k > bestSnap && k <= step) bestSnap = k;
      }
      if (bestSnap > this.currentStep) {
        this.state = this.opts.clone(this.snapshots.get(bestSnap)!);
        this.currentStep = bestSnap;
      }
    }

    while (this.currentStep < step) {
      this.opts.step(this.state, this.dtSec, this.currentStep);
      this.currentStep += 1;
      if (this.currentStep % this.snapshotInterval === 0 && !this.snapshots.has(this.currentStep)) {
        this.snapshots.set(this.currentStep, this.opts.clone(this.state));
      }
    }
    return this.state;
  }

  reset(): void {
    this.snapshots.clear();
    this.state = this.opts.createInitialState();
    this.currentStep = 0;
    this.snapshots.set(0, this.opts.clone(this.state));
  }
}
