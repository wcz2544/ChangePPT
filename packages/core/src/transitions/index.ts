export { fadeTransition } from './fade.js';
export { portalInTransition } from './portal-in.js';
export { portalOutTransition } from './portal-out.js';
export { foldTransition } from './fold.js';
export { washTransition } from './wash.js';
export { flapsTransition } from './flaps.js';
export { slamTransition } from './slam.js';
export { daybreakTransition } from './daybreak.js';
export { lineTransition } from './line.js';
export { tearTransition } from './tear.js';
export { depthDissolveTransition } from './depth-dissolve.js';

import type { TransitionDef } from '../authoring/types.js';
import { fadeTransition } from './fade.js';
import { portalInTransition } from './portal-in.js';
import { portalOutTransition } from './portal-out.js';
import { foldTransition } from './fold.js';
import { washTransition } from './wash.js';
import { flapsTransition } from './flaps.js';
import { slamTransition } from './slam.js';
import { daybreakTransition } from './daybreak.js';
import { lineTransition } from './line.js';
import { tearTransition } from './tear.js';
import { depthDissolveTransition } from './depth-dissolve.js';

export const BUILTIN_TRANSITION_MAP: Record<string, TransitionDef> = {
  fade: fadeTransition,
  'portal-in': portalInTransition,
  'portal-out': portalOutTransition,
  fold: foldTransition,
  wash: washTransition,
  flaps: flapsTransition,
  slam: slamTransition,
  daybreak: daybreakTransition,
  line: lineTransition,
  tear: tearTransition,
  'depth-dissolve': depthDissolveTransition,
};
