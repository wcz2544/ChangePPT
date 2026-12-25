import * as THREE from 'three';
import type { SampleFrame, SceneContext } from '../authoring/types.js';
import { clamp01, easeInOutCubic, lerp } from './choreography.js';

export interface SwarmFieldOptions {
  /** Base particle count on balanced tier (auto-scaled for high/lean). */
  count?: number;
  /** Optional headline scale value for synchronized counter hook. */
  maxCounter?: number;
}

export interface SwarmFieldHandle {
  group: THREE.Group;
  getAgentCount(progress: number): number;
  update(frame: SampleFrame, progress: number): void;
  dispose(): void;
}

/**
 * GPU-instanced multi-thousand luminous agent swarm morphing smoothly across formations:
 * solo point -> orbital cluster -> sprawling galaxy swarm.
 */
export function createSwarmField(
  ctx: SceneContext,
  opts: SwarmFieldOptions = {},
): SwarmFieldHandle {
  const tierMult = ctx.gfx.quality === 'high' ? 1.35 : ctx.gfx.quality === 'lean' ? 0.55 : 1.0;
  const count = Math.round((opts.count ?? 2800) * tierMult);
  const maxCounter = opts.maxCounter ?? 1_000_000;

  const group = new THREE.Group();
  ctx.root.add(group);

  // Precompute deterministic target formations for every agent on the GPU attribute level
  const baseGeo = new THREE.IcosahedronGeometry(0.055, 0);
  const geo = ctx.scope.track(new THREE.InstancedBufferGeometry());
  geo.index = baseGeo.index;
  geo.setAttribute('position', baseGeo.getAttribute('position'));
  geo.setAttribute('normal', baseGeo.getAttribute('normal'));

  const soloPos = new Float32Array(count * 3);
  const clusterPos = new Float32Array(count * 3);
  const swarmPos = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 2); // id01, twinkle phase

  let s = 90017;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const id01 = i / Math.max(1, count - 1);

    // Formation 0: tight luminous solo core sphere
    const sr = 0.08 + Math.pow(rand(), 2.5) * 0.45;
    const st = rand() * Math.PI * 2;
    const sp = Math.acos(2 * rand() - 1);
    soloPos[i3] = sr * Math.sin(sp) * Math.cos(st);
    soloPos[i3 + 1] = sr * Math.sin(sp) * Math.sin(st);
    soloPos[i3 + 2] = sr * Math.cos(sp);

    // Formation 1: structured orbital ring cluster
    const arm = i % 3;
    const cr = 1.6 + rand() * 3.8;
    const ca = rand() * Math.PI * 2;
    const tilt = arm * 0.92;
    const cx = Math.cos(ca) * cr;
    const cz = Math.sin(ca) * cr;
    const cy = (rand() - 0.5) * 0.48;
    clusterPos[i3] = cx * Math.cos(tilt) - cy * Math.sin(tilt);
    clusterPos[i3 + 1] = cx * Math.sin(tilt) + cy * Math.cos(tilt);
    clusterPos[i3 + 2] = cz;

    // Formation 2: vast spiraling galactic swarm
    const spiralArms = 4;
    const armIdx = i % spiralArms;
    const gr = Math.pow(rand(), 0.72) * 14.5;
    const ga = (armIdx / spiralArms) * Math.PI * 2 + gr * 0.38 + (rand() - 0.5) * 0.75;
    const gy = (rand() - 0.5) * (0.65 + (1 - gr / 14.5) * 2.8);
    swarmPos[i3] = Math.cos(ga) * gr;
    swarmPos[i3 + 1] = gy;
    swarmPos[i3 + 2] = Math.sin(ga) * gr;

    seeds[i * 2] = id01;
    seeds[i * 2 + 1] = rand() * Math.PI * 2;
  }

  geo.setAttribute('aSolo', new THREE.InstancedBufferAttribute(soloPos, 3));
  geo.setAttribute('aCluster', new THREE.InstancedBufferAttribute(clusterPos, 3));
  geo.setAttribute('aSwarm', new THREE.InstancedBufferAttribute(swarmPos, 3));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 2));
  geo.instanceCount = count;
  baseGeo.dispose();

  const mat = ctx.scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 aSolo;
        attribute vec3 aCluster;
        attribute vec3 aSwarm;
        attribute vec2 aSeed;

        uniform float uTime;
        uniform float uMorph1; // solo -> cluster
        uniform float uMorph2; // cluster -> swarm

        varying vec3 vColor;
        varying float vPulse;
        varying float vRim;

        void main() {
          vec3 p = mix(aSolo, aCluster, uMorph1);
          p = mix(p, aSwarm, uMorph2);

          // Gentle orbital swirl motion
          float r = length(p.xz);
          float swirl = uTime * (0.14 + 0.25 / (1.0 + r * 0.25));
          float cs = cos(swirl), sn = sin(swirl);
          p.xz = vec2(p.x * cs - p.z * sn, p.x * sn + p.z * cs);
          p.y += sin(uTime * 1.1 + aSeed.y + r * 0.35) * 0.14 * max(uMorph1, uMorph2);

          // Reveal scale smoothly as swarm multiplies
          float spawnAmt = smoothstep(aSeed.x * 0.65, aSeed.x * 0.65 + 0.35, max(0.28, uMorph1 * 0.72 + uMorph2 * 0.65));
          float twinkle = 0.78 + 0.36 * sin(uTime * 2.6 + aSeed.y * 4.0);
          float scale = (0.55 + 1.25 * (1.0 - aSeed.x)) * spawnAmt * (1.0 + uMorph2 * 0.35);

          // Restrained astrophotography starlight temperature palette (pairs cleanly with AgX!)
          vec3 colSolo = vec3(1.25, 1.14, 0.96);
          vec3 colCluster = mix(vec3(0.56, 0.82, 1.35), vec3(0.95, 0.86, 1.22), aSeed.x);
          vec3 colSwarm = mix(vec3(1.38, 0.96, 0.62), vec3(0.52, 0.84, 1.32), clamp(r / 11.5, 0.0, 1.0));
          vColor = mix(mix(colSolo, colCluster, uMorph1), colSwarm, uMorph2) * twinkle;
          vPulse = twinkle;

          vec3 worldPos = p + position * scale;
          vec4 mv = modelViewMatrix * vec4(worldPos, 1.0);
          vec3 vn = normalize(normalMatrix * normal);
          vec3 vv = normalize(-mv.xyz);
          vRim = clamp(dot(vn, vv), 0.0, 1.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vPulse;
        varying float vRim;
        void main() {
          // Soft spherical optical core falloff eliminates harsh polygonal pebble facets
          float core = pow(vRim, 1.45);
          gl_FragColor = vec4(vColor * (0.45 + 0.75 * core) * (0.85 + 0.15 * vPulse), 0.85 * core);
        }
      `,
      uniforms: {
        uTime: { value: 0 },
        uMorph1: { value: 0 },
        uMorph2: { value: 0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  group.add(mesh);

  // Subtle central anchor core beacon
  const coreGeo = ctx.scope.track(new THREE.SphereGeometry(0.42, 24, 24));
  const coreMat = ctx.scope.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffda99').multiplyScalar(1.9),
      transparent: true,
      opacity: 0.9,
    }),
  );
  const core = new THREE.Mesh(coreGeo, coreMat);
  group.add(core);

  const update = (frame: SampleFrame, rawProgress: number) => {
    const p = clamp01(rawProgress);
    const m1 = easeInOutCubic(clamp01(p * 2.0));
    const m2 = easeInOutCubic(clamp01((p - 0.45) / 0.55));
    const t = frame.sceneTimeSec;

    mat.uniforms['uTime']!.value = t;
    mat.uniforms['uMorph1']!.value = m1;
    mat.uniforms['uMorph2']!.value = m2;

    core.scale.setScalar(lerp(1.4, 0.72, m2) * (1 + 0.08 * Math.sin(t * 3.0)));
    coreMat.opacity = lerp(0.95, 0.58, m2);

    // Camera gracefully orbits out from tight solo shot to soaring galactic overview
    const dist = lerp(5.2, 21.5, Math.pow(p, 0.85));
    const elev = lerp(1.0, 9.2, m2);
    const ang = t * 0.12 + p * 0.85;
    ctx.camera.position.set(Math.sin(ang) * dist, elev, Math.cos(ang) * dist);
    ctx.camera.lookAt(0, 0, 0);
  };

  return {
    group,
    getAgentCount: (p: number) => Math.max(1, Math.round(Math.pow(clamp01(p), 2.6) * maxCounter)),
    update,
    dispose() {
      ctx.root.remove(group);
    },
  };
}
