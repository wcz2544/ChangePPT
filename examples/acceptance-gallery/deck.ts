import { defineDeck } from '@changeppt/core';
import takeover from './scenes/takeover.js';
import intro from './scenes/intro.js';
import shaderLab from './scenes/shader-lab.js';
import tower from './scenes/tower.js';
import splitDemo from './scenes/split-demo.js';
import domino from './scenes/domino.js';
import swarm from './scenes/swarm.js';
import calendar from './scenes/calendar.js';
import lanterns from './scenes/lanterns.js';
import divergence from './scenes/divergence.js';
import depthA from './scenes/depth-a.js';
import depthB from './scenes/depth-b.js';

export default defineDeck({
  id: 'changeppt-m2-gallery',
  title: {
    zh: 'ChangePPT M2 — 全管线验收画廊',
    en: 'ChangePPT M2 — Full Pipeline Acceptance Gallery',
  },
  defaultLocale: 'zh',
  locales: ['zh', 'en'],
  quality: 'balanced',
  scenes: [
    takeover,    // 01 -> fade
    intro,       // 02 -> portal-in
    shaderLab,   // 03 -> portal-out
    tower,       // 04 -> fold
    splitDemo,   // 05 -> wash
    domino,      // 06 -> flaps
    swarm,       // 07 -> slam
    calendar,    // 08 -> daybreak
    lanterns,    // 09 -> line
    divergence,  // 10 -> tear
    depthA,      // 11 -> depth-dissolve
    depthB,      // 12 (finale)
  ],
});
