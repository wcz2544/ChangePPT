import { defineDeck } from '@changeppt/core';
import boringCover from './scenes/01-boring-cover.js';
import realCurve from './scenes/02-real-curve.js';
import anchorSea from './scenes/03-anchor-sea.js';
import closedLoop from './scenes/04-closed-loop.js';
import countryOfMinds from './scenes/05-country-of-minds.js';
import thirtySteps from './scenes/06-thirty-steps.js';
import bentCalendar from './scenes/07-bent-calendar.js';
import horizonLantern from './scenes/08-horizon-lantern.js';
import selectAll from './scenes/09-select-all.js';
import oneDegree from './scenes/10-one-degree.js';
import twoWorlds from './scenes/11-two-worlds.js';
import youAreHere from './scenes/12-you-are-here.js';
import anyQuestions from './scenes/13-any-questions.js';

export default defineDeck({
  id: 'one-degree-off',
  title: {
    zh: '一度之后',
    en: 'One Degree Off',
  },
  defaultLocale: 'zh',
  locales: ['zh', 'en'],
  quality: 'balanced',
  scenes: [
    boringCover,     // 01 · page 1         · exit: fade
    realCurve,       // 02 · page 2         · exit: portal-in
    anchorSea,       // 03 · page 3         · exit: fold
    closedLoop,      // 04 · page 21        · exit: wash
    countryOfMinds,  // 05 · page 55        · exit: portal-in
    thirtySteps,     // 06 · page 233       · exit: flaps
    bentCalendar,    // 07 · page 1,597     · exit: slam
    horizonLantern,  // 08 · page 75,025    · exit: portal-out
    selectAll,       // 09 · page 2,178,309 · exit: daybreak
    oneDegree,       // 10 · page 433M+     · exit: line
    twoWorlds,       // 11 · page 1.3×10¹⁵  · exit: tear (live draggable split comparator!)
    youAreHere,      // 12 · page ∞ → 1     · exit: depth-dissolve
    anyQuestions,    // 13 · page 1         · finale (literal 1.0° tilt)
  ],
});
