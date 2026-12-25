import * as THREE from 'three';
import type { SampleFrame, SceneContext } from '../authoring/types.js';
import { clamp01, easeInOutCubic, lerp, smoothstep } from './choreography.js';

export interface LanternFieldOptions {
  /** Number of floating lanterns (auto-scaled by quality tier). */
  count?: number;
}

export interface LanternFieldHandle {
  group: THREE.Group;
  update(frame: SampleFrame, progress: number): void;
  dispose(): void;
}

/**
 * Procedural undulating terrain + volumetric mist plane with warm light pools expanding
 * from a single lantern -> crowd of hundreds -> full golden horizon sunrise reveal.
 */
export function createLanternField(
  ctx: SceneContext,
  opts: LanternFieldOptions = {},
): LanternFieldHandle {
  const tierMult = ctx.gfx.quality === 'high' ? 1.25 : ctx.gfx.quality === 'lean' ? 0.55 : 1.0;
  const count = Math.round((opts.count ?? 220) * tierMult);

  const group = new THREE.Group();
  ctx.root.add(group);

  // Dawn gradient sky dome that wakes up from midnight indigo -> golden sunrise
  const skyGeo = ctx.scope.track(new THREE.SphereGeometry(72, 28, 20));
  const skyMat = ctx.scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSunrise;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 nightLow = vec3(0.03, 0.04, 0.11);
          vec3 nightTop = vec3(0.008, 0.012, 0.032);
          vec3 dawnLow = vec3(0.76, 0.30, 0.11);
          vec3 dawnMid = vec3(0.24, 0.10, 0.18);
          vec3 dawnTop = vec3(0.035, 0.055, 0.16);

          vec3 nightCol = mix(nightLow, nightTop, smoothstep(0.42, 0.85, h));
          vec3 dawnCol = mix(dawnLow, dawnMid, smoothstep(0.42, 0.62, h));
          dawnCol = mix(dawnCol, dawnTop, smoothstep(0.62, 0.90, h));

          vec3 col = mix(nightCol, dawnCol, uSunrise);

          // Glowing sun disc lifting cleanly above the mountain ridge without washing out top title
          vec3 sunDir = normalize(vec3(0.0, mix(-0.08, 0.10, uSunrise), -1.0));
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          col += vec3(1.35, 0.82, 0.36) * pow(s, 30.0) * (0.12 + 0.88 * uSunrise);
          col += vec3(1.1, 0.50, 0.20) * pow(s, 6.0) * 0.24 * uSunrise;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      uniforms: { uSunrise: { value: 0 } },
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  group.add(new THREE.Mesh(skyGeo, skyMat));

  // Procedural terrain valley plane illuminated by expanding warm pools
  const terrGeo = ctx.scope.track(new THREE.PlaneGeometry(76, 76, 68, 68));
  terrGeo.rotateX(-Math.PI * 0.5);
  const posAttr = terrGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const ridge = Math.sin(x * 0.16) * Math.cos(z * 0.15) * 2.2 + Math.sin(x * 0.07 - z * 0.09) * 1.8;
    const valley = Math.exp(-((x * x + (z + 4) * (z + 4)) * 0.008)) * -2.2;
    const backWall = Math.max(0, -z - 16) * 0.32;
    posAttr.setY(i, ridge + valley + backWall - 1.2);
  }
  terrGeo.computeVertexNormals();

  const terrMat = ctx.scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSpread;
        uniform float uSunrise;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          float dist = length(vWorldPos.xz - vec2(0.0, -2.0));
          // Expanding warm lantern light pool on valley floor
          float poolRadius = mix(3.2, 34.0, uSpread);
          float pool = exp(-pow(dist / max(poolRadius, 0.5), 1.85));

          vec3 baseDark = vec3(0.018, 0.025, 0.05);
          vec3 warmSoil = vec3(0.42, 0.18, 0.06);

          vec3 sunDir = normalize(vec3(0.0, mix(0.05, 0.38, uSunrise), -1.0));
          float ndotl = max(dot(normalize(vNormal), sunDir), 0.0);

          vec3 col = baseDark + warmSoil * pool * (0.55 + 0.85 * uSpread);
          col += vec3(0.95, 0.48, 0.18) * ndotl * uSunrise * 0.68;
          // Volumetric distance haze
          float fog = smoothstep(14.0, 52.0, length(vWorldPos.xz));
          vec3 fogCol = mix(vec3(0.02, 0.03, 0.075), vec3(0.72, 0.34, 0.16), uSunrise);
          col = mix(col, fogCol, fog * 0.78);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      uniforms: {
        uSpread: { value: 0 },
        uSunrise: { value: 0 },
      },
    }),
  );
  group.add(new THREE.Mesh(terrGeo, terrMat));

  // Translucent drifting volumetric mist sheet hugging the valley floor
  const mistGeo = ctx.scope.track(new THREE.PlaneGeometry(68, 68));
  mistGeo.rotateX(-Math.PI * 0.5);
  const mistMat = ctx.scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSunrise;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p);
          float wisp = 0.5 + 0.5 * sin(vUv.x * 14.0 + uTime * 0.35) * cos(vUv.y * 12.0 - uTime * 0.25);
          float mask = (1.0 - smoothstep(0.1, 0.52, r)) * wisp;
          vec3 col = mix(vec3(0.14, 0.18, 0.32), vec3(0.75, 0.36, 0.15), uSunrise);
          gl_FragColor = vec4(col, mask * mix(0.14, 0.22, uSunrise));
        }
      `,
      uniforms: {
        uTime: { value: 0 },
        uSunrise: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const mist = new THREE.Mesh(mistGeo, mistMat);
  mist.position.y = 0.35;
  group.add(mist);

  // GPU-instanced warm glowing rice-paper lanterns (index 0 is the hero solo lantern!)
  const lGeo = ctx.scope.track(new THREE.CylinderGeometry(0.19, 0.14, 0.38, 16, 4));
  const lMat = ctx.scope.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          // Warm candle ember core near bottom -> glowing amber rice paper -> darker top rim
          vec3 N = normalize(vNormalView);
          vec3 V = normalize(vViewPos);
          float rim = pow(max(1.0 - abs(dot(N, V)), 0.0), 1.8);
          float core = exp(-((vUv.y - 0.28) * 3.1) * ((vUv.y - 0.28) * 3.1));
          float topCap = smoothstep(0.84, 0.99, vUv.y);
          float botCap = 1.0 - smoothstep(0.01, 0.14, vUv.y);
          float flicker = 0.94 + 0.06 * sin(uTime * 5.4 + vUv.y * 9.0);

          vec3 ember = vec3(1.85, 1.24, 0.56);
          vec3 paper = vec3(1.22, 0.56, 0.16);
          vec3 rimCol = vec3(0.46, 0.16, 0.06);

          vec3 col = mix(paper, ember, clamp(core * 0.92, 0.0, 1.0));
          col = mix(col, rimCol, clamp(max(topCap * 0.85, botCap * 0.55) + rim * 0.35, 0.0, 0.82));
          // Subtle bamboo rib bands across rice paper
          float rib = 0.90 + 0.10 * cos(vUv.y * 38.0);
          col *= rib * flicker;

          gl_FragColor = vec4(col, 0.96);
        }
      `,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
    }),
  );
  const lanterns = ctx.scope.track(new THREE.InstancedMesh(lGeo, lMat, count));
  group.add(lanterns);

  const lData: Array<{ x: number; y: number; z: number; scale: number; phase: number; order: number }> = [];
  let seed = 77319;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  lData.push({ x: 0, y: 1.35, z: -2.0, scale: 1.85, phase: 0, order: 0 });
  for (let i = 1; i < count; i++) {
    const r = 1.6 + Math.pow(rand(), 0.72) * 26.0;
    const ang = rand() * Math.PI * 2;
    lData.push({
      x: Math.cos(ang) * r,
      y: 0.4 + rand() * 3.8,
      z: Math.sin(ang) * r * 0.85 - 5.5,
      scale: 0.62 + rand() * 0.92,
      phase: rand() * Math.PI * 2,
      order: i / Math.max(1, count - 1),
    });
  }

  const dummy = new THREE.Object3D();

  const update = (frame: SampleFrame, rawProgress: number) => {
    const p = clamp01(rawProgress);
    const spread = easeInOutCubic(smoothstep(0.08, 0.78, p));
    const sunrise = easeInOutCubic(smoothstep(0.45, 1.0, p));
    const t = frame.sceneTimeSec;

    skyMat.uniforms['uSunrise']!.value = sunrise;
    terrMat.uniforms['uSpread']!.value = spread;
    terrMat.uniforms['uSunrise']!.value = sunrise;
    mistMat.uniforms['uTime']!.value = t;
    mistMat.uniforms['uSunrise']!.value = sunrise;
    lMat.uniforms['uTime']!.value = t;

    for (let i = 0; i < count; i++) {
      const ld = lData[i]!;
      const wake = i === 0 ? 1.0 : smoothstep(ld.order * 0.72, ld.order * 0.72 + 0.22, spread);
      const rise = i === 0 ? p * 1.4 : wake * (0.6 + p * 1.9);
      const s = wake * ld.scale;
      dummy.position.set(
        ld.x + Math.sin(t * 0.65 + ld.phase) * 0.25,
        ld.y + rise + Math.cos(t * 0.85 + ld.phase) * 0.18,
        ld.z,
      );
      dummy.scale.setScalar(Math.max(0.001, s));
      dummy.rotation.set(0, t * 0.2 + ld.phase, Math.sin(t * 0.9 + ld.phase) * 0.08);
      dummy.updateMatrix();
      lanterns.setMatrixAt(i, dummy.matrix);
    }
    lanterns.instanceMatrix.needsUpdate = true;

    // Slow majestic pullback revealing entire glowing valley & rising sun
    ctx.camera.position.set(
      Math.sin(t * 0.16) * 0.9,
      lerp(2.2, 7.6, Math.pow(p, 0.85)),
      lerp(6.8, 19.5, Math.pow(p, 0.9)),
    );
    ctx.camera.lookAt(0, lerp(1.4, 3.2, sunrise), -8.0);
  };

  return {
    group,
    update,
    dispose() {
      ctx.root.remove(group);
    },
  };
}
