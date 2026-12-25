import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAspect;
  varying vec2 vUv;

  void main() {
    vec2 uv = (vUv - 0.5) * vec2(uAspect, 1.0) * 2.0;
    float r = length(uv);
    float wave = 0.5 + 0.5 * sin(r * 7.0 - uTime * 1.4);
    vec3 col = vec3(0.02, 0.035, 0.08);
    col += mix(vec3(0.14, 0.52, 1.15), vec3(1.15, 0.52, 0.20), wave) * exp(-r * 1.65) * 0.52;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export default defineScene(
  {
    id: 'glsl-scene',
    title: { zh: '自定义 GLSL 场景', en: 'Custom GLSL Scene' },
    exit: { transition: 'portal-out', durationSec: 1.0 },
    hud: { theme: 'dark', font: 'mono' },
    postfx: { exposure: 1.06, bloomStrength: 0.34, halation: 0.16, chromaticAberration: 0.0014 },
    text: {
      badge: {
        kind: 'copy',
        value: { zh: 'CUSTOM GLSL SHADER', en: 'CUSTOM GLSL SHADER' },
        style: { voice: 'mono', size: 22, color: '#9ed6ff', align: 'center', maxWidth: 800 },
      },
      title: {
        kind: 'copy',
        value: { zh: '用光线定义空间', en: 'Define Space With Light' },
        style: { voice: 'display', size: 78, color: '#ffffff', align: 'center', maxWidth: 1180 },
      },
    },
    beats: [
      {
        id: 'field',
        enterTicks: secToTicks(0.7),
        holdTicks: secToTicks(2.6),
        page: '2',
        notes: {
          zh: '全自定义 GLSL 片元着色器示例，直接接入 ACES Filmic + Bloom + Halation 后期管线。',
          en: 'Custom GLSL fragment shader plugged straight into the HDR ACES Filmic + Bloom + Halation pipeline.',
        },
      },
    ],
    audio: [
      { id: 'glsl-bed', kind: 'bed', instrument: 'hum', gain: 0.14, durationSec: 1.0 },
      { id: 'glsl-shimmer', kind: 'foley', instrument: 'shimmer', beatId: 'field', gain: 0.3 },
    ],
  },
  (ctx) => {
    ctx.camera.position.set(0, 0, 1);
    const geo = ctx.scope.track(new THREE.PlaneGeometry(2, 2));
    const mat = ctx.scope.track(
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uTime: { value: 0 },
          uAspect: { value: 16 / 9 },
        },
        depthWrite: false,
        depthTest: false,
      }),
    );
    const quad = new THREE.Mesh(geo, mat);
    quad.position.z = -1;
    ctx.root.add(quad);

    const badge = ctx.text('badge');
    const title = ctx.text('title');

    return {
      sample(frame) {
        const h = 2 * 2.0 * Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov * 0.5));
        quad.scale.set(h * frame.aspect * 0.55, h * 0.55, 1);
        mat.uniforms['uTime']!.value = frame.sceneTimeSec;
        mat.uniforms['uAspect']!.value = frame.aspect;

        badge.show({ x: 960, y: 406, opacity: 0.92 });
        title.show({ x: 960, y: 468, opacity: 1.0, glow: 0.22 });
      },
    };
  },
);
