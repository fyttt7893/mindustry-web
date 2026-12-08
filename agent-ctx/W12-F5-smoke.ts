// W12-F5 headless smoke: import-order + API-shape check for the patch batch.
// renderer must import FIRST (pre-existing blockrenderer<->renderer cycle note,
// see W12-F4-smoke.ts).
import { renderer } from '../src/game/mindustry/graphics/renderer';
import { Drawf } from '../src/game/mindustry/graphics/drawf';
import * as apply from '../src/game/mindustry/world/blocks/apply';
import { TallBlockDef, BurstDrillBlock } from '../src/game/mindustry/content/blocks-def';
import { control } from '../src/game/mindustry/input/inputhandler';
import { logic } from '../src/game/mindustry/game/logic';

console.log('renderer-first import ok (apply/inputhandler/logic/drawf all loaded)');

// R7: canonical Drawf members used by apply.ts/inputhandler.ts
console.log('Drawf.laser:', typeof Drawf.laser);
console.log('Drawf.dashLineDst:', typeof Drawf.dashLineDst);
console.log('Drawf.selected:', typeof Drawf.selected);

// R1: BurstDrillBuild is re-exported through the production import in apply.ts
// (statically verified; runtime check = module graph loads with the edge).

// R2: BurstDrillBlock default arrows (Java BurstDrill.java L28 = 3)
console.log('BurstDrillBlock.arrows default:', new BurstDrillBlock('probe').arrows);

// F4-D8: TallBlockDef.init override exists (prototype method)
console.log('TallBlockDef.init:', typeof TallBlockDef.prototype.init);

// R9: logic.play exists (loadout gate inside)
console.log('logic.play:', typeof logic.play);

// F2-D8: splan machinery — drawOverlapCheck + validPlace are impl methods
const impl = control.input as unknown as {
  drawOverlapCheck?: unknown;
  validPlace?: unknown;
  drawPlan?: unknown;
};
console.log('control.drawOverlapCheck:', typeof impl.drawOverlapCheck);
console.log('control.validPlace:', typeof impl.validPlace);
console.log('control.drawPlan:', typeof impl.drawPlan);
console.log('apply module keys > 0:', Object.keys(apply).length > 0);
console.log('renderer.blocks:', renderer.blocks !== null && renderer.blocks !== undefined);
