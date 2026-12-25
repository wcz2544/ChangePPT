import * as THREE from 'three';
import type { SampleFrame, SceneContext } from '../authoring/types.js';
import { createCinemaMaterial } from '../lookdev/materials.js';
import { createPhysicalGround } from '../lookdev/ground.js';
import { clamp01, easeInOutCubic, lerp } from './choreography.js';

export interface DivergenceRigOptions {
  /** Divergence angle in degrees (default 1.0°). */
  angleDeg?: number;
}

export interface DivergenceRigHandle {
  group: THREE.Group;
  /** Returns physical separation distance along the current logarithmic scale zoom (for counters). */
  getLateralErrorMeters(progress: number): number;
  getScaleLabel(progress: number): 'room' | 'moon' | 'star';
  update(frame: SampleFrame, progress: number): void;
  dispose(): void;
}

/**
 * 1-degree angular ray divergence 3D visualization smoothly zooming camera scales
 * (10 m room -> Earth-Moon -> nearest star) with precision target rings & geometric arc.
 */
export function createDivergenceRig(
  ctx: SceneContext,
  opts: DivergenceRigOptions = {},
): DivergenceRigHandle {
  const angleDeg = opts.angleDeg ?? 1.0;
  const angleRad = THREE.MathUtils.degToRad(angleDeg);
  // Visual angle exaggerated slightly for legibility while math counter stays exact 1°
  const visualHalfAngle = Math.atan(0.24);

  const group = new THREE.Group();
  ctx.root.add(group);

  // Origin beacon
  const originGeo = ctx.scope.track(new THREE.SphereGeometry(0.24, 24, 24));
  const originMat = ctx.scope.track(
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(1.8) }),
  );
  const origin = new THREE.Mesh(originGeo, originMat);
  origin.position.set(-8.0, 0, 0);
  group.add(origin);

  // Reference baseline ray (0°) + diverging ray (+1°)
  const makeRay = (yEnd: number, color: string, radius: number) => {
    const curve = new THREE.LineCurve3(new THREE.Vector3(-8, 0, 0), new THREE.Vector3(24, yEnd, 0));
    const rGeo = ctx.scope.track(new THREE.TubeGeometry(curve, 16, radius, 8, false));
    const rMat = ctx.scope.track(
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.55) }),
    );
    const m = new THREE.Mesh(rGeo, rMat);
    group.add(m);
    return m;
  };
  makeRay(0, '#72b0ff', 0.04);
  makeRay(32 * Math.tan(visualHalfAngle), '#ffb357', 0.048);

  // Precision geometric arc marking the 1° vertex angle
  const arcPts: THREE.Vector3[] = [];
  const arcR = 3.2;
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * visualHalfAngle;
    arcPts.push(new THREE.Vector3(-8 + Math.cos(a) * arcR, Math.sin(a) * arcR, 0));
  }
  const arcGeo = ctx.scope.track(new THREE.BufferGeometry().setFromPoints(arcPts));
  const arcMat = ctx.scope.track(new THREE.LineBasicMaterial({ color: '#ffd996' }));
  group.add(new THREE.Line(arcGeo, arcMat));

  // Scale milestone target rings (brushed metallic optical reticles catching real IBL highlights)
  const ringPositions = [0.0, 9.5, 20.5];
  const ringColors = ['#8eb8e8', '#d2ddf0', '#e6b16c'];
  const rings: THREE.Mesh[] = [];
  const errorBars: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const x = ringPositions[i]!;
    const dist = x + 8.0;
    const errY = dist * Math.tan(visualHalfAngle);
    const rGeo = ctx.scope.track(new THREE.TorusGeometry(Math.max(1.25, errY * 1.15), 0.045 + i * 0.015, 20, 96));
    const rMat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
      color: ringColors[i]!,
      emissive: ringColors[i]!,
      emissiveIntensity: 0.34,
      roughness: 0.28,
      metalness: 0.86,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.86,
    });
    const ring = new THREE.Mesh(rGeo, rMat);
    ring.rotation.y = Math.PI * 0.5;
    ring.position.set(x, errY * 0.5, 0);
    group.add(ring);
    rings.push(ring);

    // Vertical error strut connecting reference ray -> diverged ray
    const bGeo = ctx.scope.track(new THREE.CylinderGeometry(0.036, 0.036, errY, 12));
    const bMat = createCinemaMaterial(ctx.scope, 'brushed-metal', {
      color: '#f2a468',
      emissive: '#e07a3c',
      emissiveIntensity: 0.72,
      roughness: 0.26,
      metalness: 0.85,
    });
    const bar = new THREE.Mesh(bGeo, bMat);
    bar.position.set(x, errY * 0.5, 0);
    group.add(bar);
    errorBars.push(bar);
  }

  // Deep starfield backdrop for cosmic perspective
  const starCount = 600;
  const starPos = new Float32Array(starCount * 3);
  let s = 31337;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < starCount; i++) {
    starPos[i * 3] = (rand() - 0.3) * 80;
    starPos[i * 3 + 1] = (rand() - 0.5) * 44;
    starPos[i * 3 + 2] = -8 - rand() * 36;
  }
  const starGeo = ctx.scope.track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = ctx.scope.track(
    new THREE.PointsMaterial({
      size: 0.14,
      color: '#cfe2ff',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // Restrained architectural obsidian horizon plane with fwidth hairline scale (replaces GridHelper!)
  const ground = createPhysicalGround(ctx.scope, {
    size: 96,
    y: -4.5,
    preset: 'obsidian',
    color: '#0c121f',
    roughness: 0.58,
    metalness: 0.24,
    receiveShadow: false,
    hairlines: true,
    hairlineSpacing: 3.0,
    hairlineColor: '#698bc2',
    hairlineOpacity: 0.08,
    fadeRadius: 36,
  });
  ground.group.position.x = 6;
  group.add(ground.group);

  // Real physical distances (meters) on log10 zoom curve: 10 m -> 3.844e8 m -> 4.01e16 m
  const getDistanceMeters = (p: number) => Math.pow(10, lerp(1.0, 16.6, clamp01(p)));

  const update = (frame: SampleFrame, rawProgress: number) => {
    const p = clamp01(rawProgress);
    const e = easeInOutCubic(p);
    const t = frame.sceneTimeSec;

    rings.forEach((r, i) => {
      r.rotation.x = t * (0.28 + i * 0.1);
    });

    // Camera smoothly zooms back & pans from origin vertex across all 3 scale rings
    const camX = lerp(-4.5, 8.8, e) + Math.sin(t * 0.25) * 0.25;
    const camY = lerp(1.2, 4.8, e);
    const camZ = lerp(9.5, 29.0, Math.pow(e, 1.15));
    const lookX = lerp(-3.0, 7.6, e);
    const lookY = lerp(0.5, 2.8, e);
    ctx.camera.position.set(camX, camY, camZ);
    ctx.camera.lookAt(lookX, lookY, 0);
  };

  return {
    group,
    getLateralErrorMeters: (p: number) => getDistanceMeters(p) * Math.tan(angleRad),
    getScaleLabel: (p: number) => (p < 0.35 ? 'room' : p < 0.72 ? 'moon' : 'star'),
    update,
    dispose() {
      ctx.root.remove(group);
    },
  };
}
