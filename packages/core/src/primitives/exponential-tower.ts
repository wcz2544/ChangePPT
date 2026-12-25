import * as THREE from 'three';
import type { SampleFrame, SceneContext } from '../authoring/types.js';
import { createCinemaMaterial } from '../lookdev/materials.js';
import { createRoundedBoxGeometry } from '../lookdev/geometry.js';
import { createPhysicalGround } from '../lookdev/ground.js';
import { clamp01, easeInOutCubic, easeOutCubic, lerp } from './choreography.js';

export interface ExponentialTowerOptions {
  /** Number of bars along the curve (default 28). */
  barCount?: number;
  /** Exponent base shaping linear-to-exponential explosion (default 1.24). */
  base?: number;
  /** Cool-to-warm bar color ramp. */
  lowColor?: string;
  highColor?: string;
}

export interface ExponentialTowerHandle {
  group: THREE.Group;
  /** Current normalized exponential height value suitable for driving a counter text handle. */
  getDisplayValue(progress: number): number;
  update(frame: SampleFrame, progress: number): void;
  dispose(): void;
}

/**
 * 3D linear-to-exponential glowing data curve + towering vertical bar monoliths
 * with luminous milestone rings and upward camera fly-through.
 */
export function createExponentialTower(
  ctx: SceneContext,
  opts: ExponentialTowerOptions = {},
): ExponentialTowerHandle {
  const count = Math.max(8, Math.min(64, opts.barCount ?? 28));
  const base = opts.base ?? 1.24;
  const lowCol = new THREE.Color(opts.lowColor ?? '#2c6be0');
  const highCol = new THREE.Color(opts.highColor ?? '#ffb85c');

  const group = new THREE.Group();
  ctx.root.add(group);

  // Architectural satin-slate physical floor with restrained fwidth drafting hairlines (zero GridHelper!)
  const ground = createPhysicalGround(ctx.scope, {
    size: 96,
    y: -0.01,
    preset: 'concrete',
    color: '#111722',
    roughness: 0.62,
    metalness: 0.14,
    receiveShadow: true,
    hairlines: true,
    hairlineSpacing: 2.0,
    hairlineColor: '#6f92c2',
    hairlineOpacity: 0.09,
    fadeRadius: 30,
  });
  group.add(ground.group);

  // Precompute bar heights & milestone positions
  const maxH = 26.0;
  const spanX = 18.0;
  const rawHeights: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const expH = (Math.pow(base, i) - 1) / (Math.pow(base, count - 1) - 1);
    rawHeights.push(0.28 + expH * maxH + t * 0.25);
  }

  // Beveled anodized-metal monolith bars catching crisp IBL edge speculars
  const barGeo = ctx.scope.track(createRoundedBoxGeometry(0.46, 1.0, 0.46, 0.055, 2));
  const barMat = createCinemaMaterial(ctx.scope, 'anodized', {
    color: '#ffffff',
    roughness: 0.38,
    metalness: 0.72,
    envMapIntensity: 1.35,
    normalScale: 0.26,
    emissive: '#0c1628',
    emissiveIntensity: 0.16,
  });
  const bars = ctx.scope.track(new THREE.InstancedMesh(barGeo, barMat, count));

  const capGeo = ctx.scope.track(createRoundedBoxGeometry(0.49, 0.08, 0.49, 0.025, 1));
  const capMat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
    color: '#ffffff',
    roughness: 0.28,
    metalness: 0.82,
    envMapIntensity: 1.45,
    emissive: '#ffd59e',
    emissiveIntensity: 0.26,
  });
  const caps = ctx.scope.track(new THREE.InstancedMesh(capGeo, capMat, count));

  const colorTmp = new THREE.Color();
  const capTmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    colorTmp.copy(lowCol).lerp(highCol, Math.pow(t, 1.25));
    bars.setColorAt(i, colorTmp);
    capTmp.copy(colorTmp).lerp(new THREE.Color('#fff1dc'), 0.35);
    caps.setColorAt(i, capTmp);
  }
  if (bars.instanceColor) bars.instanceColor.needsUpdate = true;
  if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
  group.add(bars, caps);

  // Reference linear dashed comparison line
  const linPts = [new THREE.Vector3(-spanX * 0.5, 0.28, 0.55), new THREE.Vector3(spanX * 0.5, 4.2, 0.55)];
  const linGeo = ctx.scope.track(new THREE.BufferGeometry().setFromPoints(linPts));
  const linMat = ctx.scope.track(
    new THREE.LineDashedMaterial({
      color: '#7a95ba',
      dashSize: 0.45,
      gapSize: 0.25,
      transparent: true,
      opacity: 0.62,
    }),
  );
  const linLine = new THREE.Line(linGeo, linMat);
  linLine.computeLineDistances();
  group.add(linLine);

  // Refined champagne-gold optical curve tube connecting bar tops
  const curvePts = rawHeights.map((h, i) => {
    const x = -spanX * 0.5 + (i / (count - 1)) * spanX;
    return new THREE.Vector3(x, h + 0.16, 0);
  });
  const curve = new THREE.CatmullRomCurve3(curvePts);
  const tubeGeo = ctx.scope.track(new THREE.TubeGeometry(curve, 96, 0.055, 10, false));
  const tubeMat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
    color: '#ffe0a8',
    emissive: '#ffb864',
    emissiveIntensity: 0.72,
    roughness: 0.24,
    metalness: 0.85,
  });
  const curveTube = new THREE.Mesh(tubeGeo, tubeMat);
  group.add(curveTube);

  // Brushed metallic milestone altitude rings catching real IBL highlights
  const milestones = [2.8, 9.5, 21.0];
  const milestoneRings: THREE.Mesh[] = [];
  for (let i = 0; i < milestones.length; i++) {
    const rGeo = ctx.scope.track(new THREE.TorusGeometry(2.2 + i * 0.5, 0.032, 16, 84));
    const rMat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
      color: i === 2 ? '#e8bd84' : '#94b2d8',
      emissive: i === 2 ? '#9c6224' : '#264a7a',
      emissiveIntensity: 0.42,
      roughness: 0.3,
      metalness: 0.88,
      transparent: true,
      opacity: 0.72,
    });
    const ring = new THREE.Mesh(rGeo, rMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(spanX * 0.5 - (2 - i) * 1.1, milestones[i]!, 0);
    group.add(ring);
    milestoneRings.push(ring);
  }

  const dummy = new THREE.Object3D();

  const update = (frame: SampleFrame, rawProgress: number) => {
    const p = clamp01(rawProgress);
    const grow = easeOutCubic(Math.min(1, p * 1.18));
    const fly = easeInOutCubic(Math.max(0, (p - 0.18) / 0.82));
    const t = frame.sceneTimeSec;

    for (let i = 0; i < count; i++) {
      const localP = clamp01((grow * (count + 4) - i) / 5);
      const h = Math.max(0.05, rawHeights[i]! * easeOutCubic(localP));
      const x = -spanX * 0.5 + (i / (count - 1)) * spanX;
      dummy.position.set(x, h * 0.5, 0);
      dummy.scale.set(1, h, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      bars.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, h + 0.045, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      caps.setMatrixAt(i, dummy.matrix);
    }
    bars.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;

    // Gentle pulse on milestone rings
    milestoneRings.forEach((ring, i) => {
      ring.rotation.z = t * (0.28 + i * 0.1);
      const s = 0.96 + 0.06 * Math.sin(t * 2.0 + i * 1.4);
      ring.scale.setScalar(s);
    });

    // Dramatic upward camera fly-through showing both full ramp & glowing apex
    const camX = lerp(-6.2, 5.4, fly) + Math.sin(t * 0.35) * 0.35;
    const camY = lerp(3.4, 21.0, Math.pow(fly, 1.25));
    const camZ = lerp(19.2, 18.0, fly);
    const lookX = lerp(-0.5, 4.2, fly);
    const lookY = lerp(2.2, 15.8, Math.pow(fly, 1.18));
    ctx.camera.position.set(camX, camY, camZ);
    ctx.camera.lookAt(lookX, lookY, 0);
  };

  return {
    group,
    getDisplayValue: (p: number) => Math.round(Math.pow(base, clamp01(p) * (count - 1)) * 10) / 10,
    update,
    dispose() {
      ctx.root.remove(group);
    },
  };
}
