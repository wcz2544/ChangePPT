import * as THREE from 'three';
import type { SampleFrame, SceneContext } from '../authoring/types.js';
import { createCinemaMaterial } from '../lookdev/materials.js';
import { createRoundedBoxGeometry } from '../lookdev/geometry.js';
import { createPhysicalGround } from '../lookdev/ground.js';
import { QUALITY_PROFILES } from '../render/quality.js';
import { FixedStepSim, clamp01, lerp } from './choreography.js';

export interface DominoCascadeOptions {
  /** Number of geometrically scaling dominoes (default 14). */
  count?: number;
  /** Scale ratio between consecutive dominoes (default 1.5x). */
  scaleRatio?: number;
  /** Trigger delay in ticks before first domino receives impulse (default 12,000 = 0.25s). */
  triggerDelayTicks?: number;
}

export interface DominoSimState {
  angles: Float64Array;
  angVels: Float64Array;
  triggered: boolean;
}

export interface DominoCascadeHandle {
  group: THREE.Group;
  sim: FixedStepSim<DominoSimState>;
  getToppledCount(): number;
  update(frame: SampleFrame, progress: number): void;
  dispose(): void;
}

/**
 * GPU-instanced 3D dominoes scaling geometrically (default 1.5x per step) with real directional
 * shadow map and a deterministic 120 Hz fixed-step physics adapter (400 ticks/step) with snapshot
 * replay so forward, backward, and random seeks produce identical exact topple angles!
 */
export function createDominoCascade(
  ctx: SceneContext,
  opts: DominoCascadeOptions = {},
): DominoCascadeHandle {
  const count = Math.max(4, Math.min(20, opts.count ?? 14));
  const ratio = opts.scaleRatio ?? 1.5;
  const triggerDelayTicks = opts.triggerDelayTicks ?? 12_000;

  // Normalize display scale so even domino #14 fits dramatically inside camera frustum
  const heights: number[] = [];
  const thicknesses: number[] = [];
  const widths: number[] = [];
  const xPos: number[] = [];
  const baseH = 0.26;
  // Soften visual ratio slightly if count is high while preserving dramatic geometric growth
  const effectiveRatio = Math.min(ratio, Math.pow(36, 1 / Math.max(1, count - 1)));
  let cursorX = -6.0;
  for (let i = 0; i < count; i++) {
    const h = baseH * Math.pow(effectiveRatio, i);
    const th = h * 0.16;
    const w = h * 0.48;
    heights.push(h);
    thicknesses.push(th);
    widths.push(w);
    xPos.push(cursorX);
    // Spacing carefully tuned so each domino strikes its taller neighbor around 0.48 rad
    cursorX += h * 0.54;
  }

  const maxAngle = 1.24; // resting contact angle on ground/neighbor

  const sim = new FixedStepSim<DominoSimState>({
    ticksPerStep: 400, // exact 120 Hz fixed-step on 48 kHz virtual clock
    snapshotInterval: 24, // snapshot every 0.20 s
    createInitialState: () => ({
      angles: new Float64Array(count),
      angVels: new Float64Array(count),
      triggered: false,
    }),
    clone: (s) => ({
      angles: new Float64Array(s.angles),
      angVels: new Float64Array(s.angVels),
      triggered: s.triggered,
    }),
    step: (s, dt, stepIndex) => {
      const triggerStep = Math.floor(triggerDelayTicks / 400);
      if (!s.triggered && stepIndex >= triggerStep) {
        s.triggered = true;
        s.angVels[0] = 3.2; // deterministic initial nudge impulse
      }

      const g = 9.81;
      for (let i = 0; i < count; i++) {
        const theta = s.angles[i]!;
        let omega = s.angVels[i]!;
        const h = heights[i]!;

        // Inverted pendulum torque scaled gently by sqrt(1/h) for convincing mass inertia
        if (theta > 0.002 || omega > 0.001) {
          const alpha = (g * 0.85 * Math.sin(theta + 0.06)) / Math.max(0.28, Math.pow(h, 0.36));
          omega += alpha * dt;
          omega *= Math.pow(0.96, dt * 60); // slight air & pivot damping
        }

        let nextTheta = theta + omega * dt;

        // Transfer collision impulse to next domino cleanly at strike angle
        if (i < count - 1) {
          const strikeAngle = 0.46;
          if (nextTheta >= strikeAngle && s.angles[i + 1]! < 0.005 && s.angVels[i + 1]! < 0.1) {
            const transferVel = Math.max(2.35, omega * 0.92);
            s.angVels[i + 1] = transferVel;
            omega *= 0.42; // realistic momentum absorption
          }
        }

        // Clamp against ground / leaning neighbor
        const restAngle = i < count - 1 ? 1.06 : maxAngle;
        if (nextTheta >= restAngle) {
          nextTheta = restAngle;
          omega = 0;
        }
        s.angles[i] = nextTheta;
        s.angVels[i] = omega;
      }
    },
  });

  const group = new THREE.Group();
  ctx.root.add(group);

  // Warm architectural key sun + cool skylight fill so beveled stone dominoes feel sculptural
  const shadowSize = QUALITY_PROFILES[ctx.gfx.quality].shadowMapSize;
  const hemi = new THREE.HemisphereLight('#c4d6f0', '#242228', 0.85);
  group.add(hemi);

  const sun = new THREE.DirectionalLight('#fff1dc', 2.8);
  sun.position.set(-10, 18, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 65;
  sun.shadow.camera.left = -22;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 18;
  sun.shadow.camera.bottom = -10;
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 3.0;
  group.add(sun);

  const rim = new THREE.DirectionalLight('#8bb2e8', 1.15);
  rim.position.set(14, 8, -10);
  group.add(rim);

  ctx.scope.onDispose(() => {
    sun.dispose();
  });

  // Architectural poured concrete floor catching domino shadows + subtle fwidth hairlines (zero GridHelper!)
  const ground = createPhysicalGround(ctx.scope, {
    size: 140,
    y: 0,
    preset: 'concrete',
    color: '#191e28',
    roughness: 0.78,
    metalness: 0.08,
    receiveShadow: true,
    hairlines: true,
    hairlineSpacing: 2.0,
    hairlineColor: '#7a94bd',
    hairlineOpacity: 0.09,
    fadeRadius: 34,
  });
  group.add(ground.group);

  // Real beveled domino geometry (catches crisp IBL edge speculars!) shifted so local y=0 is bottom front edge
  const domGeo = ctx.scope.track(createRoundedBoxGeometry(1, 1, 1, 0.085, 2));
  domGeo.translate(0.5, 0.5, 0);
  const domMat = createCinemaMaterial(ctx.scope, 'ceramic', {
    color: '#ebe6dc',
    roughness: 0.42,
    metalness: 0.08,
    envMapIntensity: 1.15,
    normalScale: 0.24,
  });
  const dominoes = ctx.scope.track(new THREE.InstancedMesh(domGeo, domMat, count));
  dominoes.castShadow = true;
  dominoes.receiveShadow = true;
  ctx.registerCapability?.('fixed-step-sim');

  // Restrained architectural stone palette: cool slate alabaster -> warm limestone -> burnished terracotta bronze
  const c0 = new THREE.Color('#b6c5d8');
  const c1 = new THREE.Color('#e6dfd4');
  const c2 = new THREE.Color('#c88a55');
  const cTmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    if (t < 0.5) cTmp.copy(c0).lerp(c1, t * 2);
    else cTmp.copy(c1).lerp(c2, (t - 0.5) * 2);
    dominoes.setColorAt(i, cTmp);
  }
  if (dominoes.instanceColor) dominoes.instanceColor.needsUpdate = true;
  group.add(dominoes);

  const dummy = new THREE.Object3D();
  let lastToppled = 0;

  const update = (frame: SampleFrame, progress: number) => {
    const prevShadow = ctx.gfx.renderer.shadowMap.enabled;
    ctx.gfx.renderer.shadowMap.enabled = true;
    ctx.gfx.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    void prevShadow;

    // Step deterministic 120 Hz simulation straight from frame.tick
    const state = sim.sampleAtTick(frame.tick);
    let toppled = 0;
    let focusX = xPos[0]!;
    let focusH = heights[0]!;

    for (let i = 0; i < count; i++) {
      const ang = state.angles[i]!;
      if (ang > 0.12) {
        toppled += 1;
        focusX = xPos[i]!;
        focusH = heights[i]!;
      }
      dummy.position.set(xPos[i]!, 0, 0);
      // Tip forward around bottom-front hinge (-Z rotates +Y toward +X)
      dummy.rotation.set(0, 0, -ang);
      dummy.scale.set(thicknesses[i]!, heights[i]!, widths[i]!);
      dummy.updateMatrix();
      dominoes.setMatrixAt(i, dummy.matrix);
    }
    dominoes.instanceMatrix.needsUpdate = true;
    lastToppled = toppled;

    // Smooth cinematic side-dolly pullback following the geometric scale cascade
    const p = clamp01(progress);
    const camX = lerp(-4.8, 12.5, p);
    const camY = lerp(2.2, 10.6, Math.pow(p, 1.15));
    const camZ = lerp(6.8, 28.5, Math.pow(p, 1.1));
    ctx.camera.position.set(camX, camY, camZ);
    ctx.camera.lookAt(lerp(-3.5, Math.max(4.5, focusX * 0.52), p), lerp(0.8, Math.max(2.6, focusH * 0.35), p), 0);
  };

  return {
    group,
    sim,
    getToppledCount: () => lastToppled,
    update,
    dispose() {
      ctx.root.remove(group);
    },
  };
}
