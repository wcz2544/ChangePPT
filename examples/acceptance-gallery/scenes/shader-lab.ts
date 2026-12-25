import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

const PLASMA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PLASMA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAspect;
  varying vec2 vUv;

  mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
  }

  float sdGyroid(vec3 p, float scale, float thick) {
    p *= scale;
    return abs(dot(sin(p), cos(p.yzx)) - thick) / scale;
  }

  void main() {
    vec2 uv = (vUv - 0.5) * vec2(uAspect, 1.0) * 2.0;
    vec3 ro = vec3(0.0, 0.0, uTime * 0.85);
    vec3 rd = normalize(vec3(uv, 1.45));
    rd.xy *= rot(uTime * 0.12);
    rd.yz *= rot(sin(uTime * 0.18) * 0.18);

    // Lightweight volumetric gyroid raymarch (safe & snappy even on SwiftShader)
    vec3 col = vec3(0.015, 0.025, 0.055);
    float t = 0.0;
    for (int i = 0; i < 28; i++) {
      vec3 p = ro + rd * t;
      float d = sdGyroid(p, 1.6, 0.38);
      d = max(d, 0.035);
      float glow = exp(-d * 9.5) * 0.055;
      float hue = 0.5 + 0.5 * sin(p.z * 0.45 + uTime * 0.4);
      vec3 tint = mix(vec3(0.16, 0.65, 1.45), vec3(1.55, 0.62, 0.25), hue);
      col += tint * glow;
      t += d * 0.72 + 0.08;
      if (t > 12.0) break;
    }

    float r = length(uv);
    col += vec3(0.28, 0.55, 1.1) * exp(-r * 2.1) * 0.18;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export default defineScene(
  {
    id: 'shader-lab',
    title: { zh: '定制 GLSL 体积光场', en: 'Custom GLSL Volumetric Field' },
    exit: { transition: 'portal-out', durationTicks: secToTicks(1.0) },
    hud: { theme: 'dark', font: 'mono' },
    postfx: { exposure: 1.08, bloomStrength: 0.38, halation: 0.18, chromaticAberration: 0.0018 },
    text: {
      badge: {
        kind: 'copy',
        value: { zh: '03 · 原生 THREE.JS + GLSL 通道', en: '03 · RAW THREE.JS + GLSL ACCESS' },
        style: { voice: 'mono', size: 22, color: '#9ed6ff', align: 'center', maxWidth: 960 },
      },
      title: {
        kind: 'copy',
        value: { zh: '体积陀螺仪光场', en: 'Volumetric Gyroid Field' },
        style: { voice: 'display', size: 78, color: '#ffffff', align: 'center', maxWidth: 1120 },
      },
      sub: {
        kind: 'copy',
        value: {
          zh: '任何场景均可直接挂载自定义着色器并接入全管线 ACES 后期。',
          en: 'Any scene can mount custom raymarched GLSL straight into the HDR ACES pipeline.',
        },
        style: { voice: 'body', size: 26, color: '#d0def8', align: 'center', maxWidth: 1020 },
      },
    },
    beats: [
      {
        id: 'raymarch',
        enterTicks: secToTicks(0.7),
        holdTicks: secToTicks(2.6),
        page: '3',
        notes: {
          zh: '定制 GLSL 体积陀螺仪光线步进着色器展示，下一拍触发 portal-out 空间拉远转场。',
          en: 'Custom GLSL volumetric gyroid raymarch showcase. Next press runs portal-out.',
        },
      },
    ],
    audio: [
      { id: 'lab-bed', kind: 'bed', instrument: 'hum', gain: 0.15, durationSec: 0.9 },
      { id: 'lab-shimmer', kind: 'foley', instrument: 'shimmer', beatId: 'raymarch', gain: 0.32 },
      { id: 'lab-sub', kind: 'synth', instrument: 'sub', beatId: 'raymarch', note: 38, gain: 0.34, durationSec: 2.0 },
    ],
  },
  (ctx) => {
    ctx.camera.position.set(0, 0, 1);
    const geo = ctx.scope.track(new THREE.PlaneGeometry(2, 2));
    const mat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: PLASMA_VERT,
        fragmentShader: PLASMA_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uAspect: { value: 16 / 9 },
        },
        depthWrite: false,
        depthTest: false,
      }),
    );
    const quad = new THREE.Mesh(geo, mat);
    // Render fullscreen via orthographic override OR large scaled plane at z=-1
    const fovRad = THREE.MathUtils.degToRad(ctx.camera.fov);
    const planeH = 2 * 2.0 * Math.tan(fovRad * 0.5);
    quad.position.z = -1;
    quad.scale.set(planeH * (16 / 9) * 0.55, planeH * 0.55, 1);
    ctx.root.add(quad);

    const badge = ctx.text('badge');
    const title = ctx.text('title');
    const sub = ctx.text('sub');

    return {
      sample(frame) {
        const aspect = frame.aspect;
        const h = 2 * 2.0 * Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov * 0.5));
        quad.scale.set(h * aspect * 0.55, h * 0.55, 1);
        mat.uniforms['uTime']!.value = frame.sceneTimeSec;
        mat.uniforms['uAspect']!.value = aspect;

        badge.show({ x: 960, y: 382, opacity: 0.92 });
        title.show({ x: 960, y: 444, opacity: 1.0, glow: 0.24 });
        sub.show({ x: 960, y: 564, opacity: 0.9 });
      },
    };
  },
);
