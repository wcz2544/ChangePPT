import * as THREE from 'three';
import type { SampleFrame, SceneContext } from '../authoring/types.js';
import { createCinemaMaterial } from '../lookdev/materials.js';
import { createRoundedBoxGeometry } from '../lookdev/geometry.js';
import { clamp01, easeInOutCubic, lerp } from './choreography.js';

export interface MorphCalendarOptions {
  /** Number of calendar days (default 365). */
  days?: number;
  /** Number of columns per year grid (default 53 weeks). */
  cols?: number;
  /** Exponential weight shaping how drastically late days expand relative to early days. */
  weightPower?: number;
}

export interface MorphCalendarHandle {
  group: THREE.Group;
  update(frame: SampleFrame, progress: number): void;
  dispose(): void;
}

/**
 * GPU-instanced 365-cell 3D calendar wall (53x7) whose cell sizes, spacing, and extrusion
 * heights dynamically morph proportionally to nonlinear progress weights.
 */
export function createMorphCalendar(
  ctx: SceneContext,
  opts: MorphCalendarOptions = {},
): MorphCalendarHandle {
  const days = opts.days ?? 365;
  const cols = opts.cols ?? 53;
  const rows = Math.ceil(days / cols);
  const weightPower = opts.weightPower ?? 2.8;

  const group = new THREE.Group();
  ctx.root.add(group);

  // Subtle architectural dark-stone backplane frame with real micro-surface texture
  const wallGeo = ctx.scope.track(new THREE.PlaneGeometry(24, 9.5));
  const wallMat = createCinemaMaterial(ctx.scope, 'obsidian', {
    color: '#111622',
    roughness: 0.68,
    metalness: 0.28,
    envMapIntensity: 0.9,
    repeat: [6, 3],
  });
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.z = -0.35;
  group.add(wall);

  // Beveled ceramic/anodized tiles catching crisp studio edge highlights
  const cellGeo = ctx.scope.track(createRoundedBoxGeometry(1, 1, 1, 0.11, 2));
  const cellMat = createCinemaMaterial(ctx.scope, 'ceramic', {
    color: '#ffffff',
    roughness: 0.42,
    metalness: 0.16,
    envMapIntensity: 1.15,
    normalScale: 0.2,
    emissive: '#091224',
    emissiveIntensity: 0.14,
  });
  const cells = ctx.scope.track(new THREE.InstancedMesh(cellGeo, cellMat, days));
  group.add(cells);

  // Precompute uniform & nonlinearly weighted column widths
  const uniformColW = new Float32Array(cols);
  const weightColW = new Float32Array(cols);
  const totalWallW = 19.6;
  const totalWallH = 5.4;

  let weightSum = 0;
  for (let c = 0; c < cols; c++) {
    const t = c / Math.max(1, cols - 1);
    const w = 0.22 + Math.pow(t, weightPower) * 4.8;
    weightColW[c] = w;
    weightSum += w;
    uniformColW[c] = totalWallW / cols;
  }
  for (let c = 0; c < cols; c++) {
    weightColW[c] = (weightColW[c]! / weightSum) * totalWallW;
  }

  // Refined architectural gradient: deep midnight slate -> cool glacial stone -> warm champagne sandstone
  const c0 = new THREE.Color('#273b56');
  const c1 = new THREE.Color('#6b8eb8');
  const c2 = new THREE.Color('#dfb274');
  const tmp = new THREE.Color();
  for (let i = 0; i < days; i++) {
    const t = i / Math.max(1, days - 1);
    if (t < 0.65) tmp.copy(c0).lerp(c1, t / 0.65);
    else tmp.copy(c1).lerp(c2, (t - 0.65) / 0.35);
    cells.setColorAt(i, tmp);
  }
  if (cells.instanceColor) cells.instanceColor.needsUpdate = true;

  const dummy = new THREE.Object3D();

  const update = (frame: SampleFrame, rawProgress: number) => {
    const morph = easeInOutCubic(clamp01(rawProgress));
    const t = frame.sceneTimeSec;

    // Accumulate blended column X centers
    const colCenters = new Float32Array(cols);
    const colWidths = new Float32Array(cols);
    let cursorX = -totalWallW * 0.5;
    for (let c = 0; c < cols; c++) {
      const w = lerp(uniformColW[c]!, weightColW[c]!, morph);
      colWidths[c] = w;
      colCenters[c] = cursorX + w * 0.5;
      cursorX += w;
    }

    const rowH = totalWallH / rows;
    for (let i = 0; i < days; i++) {
      const col = Math.floor(i / rows);
      const row = i % rows;
      const dayT = i / Math.max(1, days - 1);

      const cw = colWidths[col]!;
      const cx = colCenters[col]!;
      const cy = (totalWallH * 0.5 - rowH * 0.5) - row * rowH;

      // Height ripples gently on uniform wall, then explodes nonlinearly during morph
      const ripple = 0.08 * Math.sin(t * 1.8 + col * 0.25 + row * 0.45);
      const depthUniform = 0.16 + Math.max(0, ripple);
      const depthWeight = 0.12 + Math.pow(dayT, 2.5) * 3.6 + ((i * 37) % 11) * 0.03 * dayT;
      const depth = lerp(depthUniform, depthWeight, morph);

      const gapX = Math.min(cw * 0.22, 0.075);
      const gapY = 0.09;
      dummy.position.set(cx, cy, depth * 0.5);
      dummy.scale.set(Math.max(0.04, cw - gapX), Math.max(0.08, rowH - gapY), depth);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      cells.setMatrixAt(i, dummy.matrix);
    }
    cells.instanceMatrix.needsUpdate = true;

    // Gentle parallax orbit showing both flat wall clarity and 3D weighted relief
    const angle = lerp(0.0, -0.44, morph) + Math.sin(t * 0.3) * 0.05;
    const dist = lerp(15.2, 16.4, morph);
    ctx.camera.position.set(Math.sin(angle) * dist, lerp(0.6, 3.2, morph), Math.cos(angle) * dist);
    ctx.camera.lookAt(lerp(0, 1.4, morph), lerp(-0.2, 0.2, morph), 0);
  };

  return {
    group,
    update,
    dispose() {
      ctx.root.remove(group);
    },
  };
}
