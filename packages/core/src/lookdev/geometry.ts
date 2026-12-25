import * as THREE from 'three';

/**
 * Generates a real beveled 3D box geometry with smooth rounded chamfers, analytic smooth normals,
 * and proportional box-projected UVs so IBL specular edges catch crisp architectural highlights
 * and procedural micro-surface textures never stretch!
 */
export function createRoundedBoxGeometry(
  width = 1,
  height = 1,
  depth = 1,
  radius = 0.06,
  segments = 3,
): THREE.BufferGeometry {
  const seg = Math.max(1, Math.min(6, Math.round(segments)));
  const maxR = Math.min(width, height, depth) * 0.45;
  const r = Math.max(0.001, Math.min(radius, maxR));

  const gridSeg = seg * 2 + 1;
  const geo = new THREE.BoxGeometry(1, 1, 1, gridSeg, gridSeg, gridSeg);

  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;

  const halfW = width * 0.5 - r;
  const halfH = height * 0.5 - r;
  const halfD = depth * 0.5 - r;

  const v = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const n = new THREE.Vector3();

  // Map subdivided cube grid cleanly onto rounded-box surface (smooth fillet arcs along all 12 edges & 8 corners)
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);

    // Push interior grid rings closer to corners so bevel arcs have dense vertex allocation
    const mapCoord = (c: number) => {
      const sign = c < 0 ? -1 : 1;
      const a = Math.abs(c) * 2; // [0..1]
      if (a <= 0.0001) return 0;
      // Preserve center flat face while concentrating segments smoothly into the chamfer curve
      const curved = 1 - Math.pow(1 - a, 1.55);
      return sign * curved * 0.5;
    };

    const sx = mapCoord(v.x) * width;
    const sy = mapCoord(v.y) * height;
    const sz = mapCoord(v.z) * depth;

    inner.set(
      Math.max(-halfW, Math.min(halfW, sx)),
      Math.max(-halfH, Math.min(halfH, sy)),
      Math.max(-halfD, Math.min(halfD, sz)),
    );

    n.set(sx - inner.x, sy - inner.y, sz - inner.z);
    const len = n.length();
    if (len > 1e-6) {
      n.divideScalar(len);
    } else {
      // Flat face interior: keep original BoxGeometry face normal
      n.fromBufferAttribute(norm, i).normalize();
    }

    const px = inner.x + n.x * r;
    const py = inner.y + n.y * r;
    const pz = inner.z + n.z * r;

    pos.setXYZ(i, px, py, pz);
    norm.setXYZ(i, n.x, n.y, n.z);

    // Proportional triplanar-style UV projection so surface grain scales naturally on tall/wide monoliths
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    if (ax >= ay && ax >= az) {
      uv.setXY(i, pz, py);
    } else if (ay >= ax && ay >= az) {
      uv.setXY(i, px, pz);
    } else {
      uv.setXY(i, px, py);
    }
  }

  pos.needsUpdate = true;
  norm.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}
