import type { QualityTier } from '../authoring/types.js';

export interface QualityProfile {
  readonly tier: QualityTier;
  readonly maxDpr: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly sceneScale: number;
  readonly shadowMapSize: number;
  readonly bloomLevels: number;
  readonly bloomStrength: number;
  readonly halationStrength: number;
  readonly caStrength: number;
  readonly grainStrength: number;
  readonly aoStrength: number;
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    maxDpr: 2.0,
    maxWidth: 2560,
    maxHeight: 1440,
    sceneScale: 1.0,
    shadowMapSize: 2048,
    bloomLevels: 4,
    bloomStrength: 0.26,
    halationStrength: 0.12,
    caStrength: 0.001,
    grainStrength: 0.018,
    aoStrength: 0.42,
  },
  balanced: {
    tier: 'balanced',
    maxDpr: 1.5,
    maxWidth: 1920,
    maxHeight: 1080,
    sceneScale: 1.0,
    shadowMapSize: 1024,
    bloomLevels: 3,
    bloomStrength: 0.22,
    halationStrength: 0.09,
    caStrength: 0.0008,
    grainStrength: 0.015,
    aoStrength: 0.34,
  },
  lean: {
    tier: 'lean',
    maxDpr: 1.0,
    maxWidth: 1280,
    maxHeight: 720,
    sceneScale: 0.85,
    shadowMapSize: 512,
    bloomLevels: 2,
    bloomStrength: 0.16,
    halationStrength: 0.05,
    caStrength: 0.0,
    grainStrength: 0.008,
    aoStrength: 0.0,
  },
};

export function resolveQualityTier(requested?: string | null): QualityTier {
  if (requested === 'high' || requested === 'balanced' || requested === 'lean') {
    return requested;
  }
  return 'balanced';
}

export function computeRenderSize(
  cssWidth: number,
  cssHeight: number,
  windowDpr: number,
  tier: QualityTier,
): { width: number; height: number; dpr: number; sceneWidth: number; sceneHeight: number } {
  const profile = QUALITY_PROFILES[tier];
  const dpr = Math.max(1, Math.min(profile.maxDpr, windowDpr || 1));
  let width = Math.max(1, Math.round(cssWidth * dpr));
  let height = Math.max(1, Math.round(cssHeight * dpr));

  const scaleCap = Math.min(1, profile.maxWidth / width, profile.maxHeight / height);
  width = Math.max(1, Math.round(width * scaleCap));
  height = Math.max(1, Math.round(height * scaleCap));

  const sceneWidth = Math.max(1, Math.round(width * profile.sceneScale));
  const sceneHeight = Math.max(1, Math.round(height * profile.sceneScale));
  return { width, height, dpr, sceneWidth, sceneHeight };
}

const DOWNGRADE_ORDER: readonly QualityTier[] = ['high', 'balanced', 'lean'];

/**
 * Rolling frame-time monitor for live playback. Gracefully downgrades quality tier
 * (high -> balanced -> lean) if sustained slow frames occur over the sample window.
 * Never active when running in `?headless` QA mode so captures stay 100% deterministic.
 */
export class AdaptiveQualityMonitor {
  private readonly samples: number[] = [];
  private readonly maxSamples = 45;
  private cooldownFrames = 90;
  private downgradeCount = 0;

  constructor(
    private readonly enabled: boolean,
    private readonly slowThresholdMs = 34.0,
  ) {}

  get downgrades(): number {
    return this.downgradeCount;
  }

  recordFrame(frameDurationMs: number, currentTier: QualityTier): QualityTier | null {
    if (!this.enabled || !Number.isFinite(frameDurationMs) || frameDurationMs <= 0) {
      return null;
    }
    if (this.cooldownFrames > 0) {
      this.cooldownFrames -= 1;
      return null;
    }
    const idx = DOWNGRADE_ORDER.indexOf(currentTier);
    if (idx === -1 || idx >= DOWNGRADE_ORDER.length - 1) return null;

    this.samples.push(Math.min(frameDurationMs, 250));
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    if (this.samples.length < this.maxSamples) return null;

    let slowCount = 0;
    let sum = 0;
    for (const s of this.samples) {
      sum += s;
      if (s > this.slowThresholdMs) slowCount += 1;
    }
    const avg = sum / this.samples.length;
    if (avg > this.slowThresholdMs && slowCount >= Math.floor(this.maxSamples * 0.72)) {
      this.samples.length = 0;
      this.cooldownFrames = 120;
      this.downgradeCount += 1;
      return DOWNGRADE_ORDER[idx + 1]!;
    }
    return null;
  }

  reset(): void {
    this.samples.length = 0;
    this.cooldownFrames = 90;
  }
}
