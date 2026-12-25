import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';
import { createMorphCalendar } from '@changeppt/core/primitives/morph-calendar';

export default defineScene(
  {
    id: 'calendar',
    title: { zh: '非线性时间之墙', en: 'Nonlinear Morph Calendar' },
    exit: { transition: 'daybreak', durationTicks: secToTicks(1.2) },
    hud: { theme: 'dark', font: 'mono' },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: '08 · 365 格非线性形变日历墙', en: '08 · 365-CELL MORPH CALENDAR' },
        style: { voice: 'mono', size: 20, color: '#9ec5ff', align: 'left', maxWidth: 820 },
      },
      title: {
        kind: 'copy',
        value: { zh: '并非每一天，都拥有同等重量', en: 'Not every day carries equal weight' },
        style: { voice: 'display', size: 60, color: '#f7faff', align: 'left', maxWidth: 1120 },
      },
      caption: {
        kind: 'copy',
        value: {
          zh: '365 个三维单元格按指数进度权重实时重组面积与纵深。',
          en: '365 instanced 3D cells morph column width & height proportionally to nonlinear progress.',
        },
        style: { voice: 'body', size: 25, color: '#cad8f2', align: 'left', maxWidth: 1020 },
      },
    },
    beats: [
      {
        id: 'morph',
        enterTicks: secToTicks(2.4),
        holdTicks: secToTicks(1.5),
        page: '8',
        notes: {
          zh: '均匀日历墙实时形变为非线性权重雕塑，直观呈现复利与时间密度。下一拍触发破晓金色光晕 daybreak 转场。',
          en: 'Uniform 365-day calendar morphs into a weighted 3D relief. Next triggers the warm golden daybreak bloom transition.',
        },
      },
    ],
    audio: [
      { id: 'cal-bed', kind: 'bed', instrument: 'organ', gain: 0.13, durationSec: 1.0 },
      { id: 'cal-tick', kind: 'foley', instrument: 'tick', beatId: 'morph', gain: 0.30 },
      { id: 'cal-thud', kind: 'foley', instrument: 'thud', beatId: 'morph', offsetSec: 0.25, gain: 0.28 },
    ],
  },
  (ctx) => {
    ctx.root.background = new THREE.Color('#070b15');
    const hemi = new THREE.HemisphereLight('#9ec5ff', '#161b2a', 1.0);
    const key = new THREE.DirectionalLight('#ffe4bc', 2.4);
    key.position.set(10, 12, 16);
    const rim = new THREE.DirectionalLight('#4a8eff', 2.2);
    rim.position.set(-14, -4, 10);
    ctx.root.add(hemi, key, rim);

    const cal = createMorphCalendar(ctx, { days: 365, cols: 53, weightPower: 2.8 });
    const eyebrow = ctx.text('eyebrow');
    const title = ctx.text('title');
    const caption = ctx.text('caption');

    return {
      sample(frame) {
        const p = Math.min(1, 0.1 + frame.beatProgress * 0.9);
        cal.update(frame, p);

        eyebrow.show({ x: 96, y: 82, opacity: 0.9 });
        title.show({ x: 96, y: 120, opacity: 1.0, glow: 0.12 });
        caption.show({ x: 96, y: 952, opacity: 0.88 });
      },
    };
  },
);
