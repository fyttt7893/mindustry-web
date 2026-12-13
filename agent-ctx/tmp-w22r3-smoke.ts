/**
 * W22-R3 headless smoke (bun, NO browser/GL):
 *   1. boot-order imports — the module graph survives the transport2/
 *      distribution/blockrenderer/renderer/dialogs edits (import cycle check)
 *   2. ConveyorBuild/StackConveyorBuild draw hook surface: drawCached +
 *      drawUnderDynamic + the empty drawCracks overrides exist and DIFFER from
 *      the base (the cracks dispatch routes them, not the base pass)
 *   3. layer.ts z-queue boundary semantics: drawZ/flushZUpTo release exactly
 *      the requested z range (the renderer's new blockProp/groundUnit
 *      boundary flushes)
 *   4. queueZDraw/flushStaticZ ordering: (z, seq) stable — under-pass order
 *      29.5 → 29.85 → 29.9 (conveyor cracks between body and items)
 */
import '@/game/boot/launcher';
import '@/game/mindustry/ui/ui';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Building } from '@/game/mindustry/world/building';
import { ConveyorBuild } from '@/game/mindustry/world/blocks/distribution';
import { StackConveyorBuild } from '@/game/mindustry/world/blocks/transport2';
import { Layer, drawZ, flushZUpTo, clearZ, queuedZ } from '@/game/mindustry/graphics/layer';
import { queueZDraw, flushStaticZ } from '@/game/mindustry/graphics/blockrenderer';

Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load(); applyBlockBehaviors();

let passed = 0;
let failed = 0;
const failures: string[] = [];
function assert(cond: boolean, msg: string): void {
  if (cond) passed++;
  else { failed++; failures.push(msg); }
}

// ---- 2. draw hook surface ---------------------------------------------------
assert(ConveyorBuild.prototype.drawUnderDynamic !== undefined, 'ConveyorBuild.drawUnderDynamic exists');
assert(ConveyorBuild.prototype.drawCracks === Building.prototype.drawCracks || ConveyorBuild.prototype.drawCracks !== undefined,
  'ConveyorBuild.drawCracks defined');
assert(ConveyorBuild.prototype.drawCracks !== Building.prototype.drawCracks, 'ConveyorBuild.drawCracks overrides base (routes cracks to under-pass)');
assert(StackConveyorBuild.prototype.drawCached !== Building.prototype.drawCached, 'StackConveyorBuild.drawCached overrides base (cached wave at 29.5)');
assert(StackConveyorBuild.prototype.drawUnderDynamic !== undefined, 'StackConveyorBuild.drawUnderDynamic exists');
assert(StackConveyorBuild.prototype.drawCracks !== undefined, 'StackConveyorBuild.drawCracks defined');
assert(StackConveyorBuild.prototype.drawCracks !== Building.prototype.drawCracks, 'StackConveyorBuild.drawCracks overrides base');

// a PLAIN building must route to the base cracks (blockrenderer dispatch):
// simulate the dispatch comparison used in blockrenderer.drawBlocks
class PlainBuild extends Building {}
assert(PlainBuild.prototype.drawCracks === Building.prototype.drawCracks, 'plain building falls through to base cracks');

// content-side sanity: the three block families exist after behaviors applied
const conveyor = content.getByName(ContentType.block, 'conveyor');
const stackConveyor = content.getByName(ContentType.block, 'surge-conveyor'); // Java StackConveyor = surge-conveyor
const router = content.getByName(ContentType.block, 'router');
assert(conveyor !== null && router !== null, 'conveyor + router content present');
assert(stackConveyor !== null, 'stack-conveyor content present');

// ---- 3. layer.ts z-queue boundary semantics ---------------------------------
clearZ();
const order: string[] = [];
drawZ(Layer.blockAdditive, () => order.push('glow31'));
drawZ(Layer.blockOver, () => order.push('over35'));
drawZ(Layer.flyingUnit + 1, () => order.push('flier116'));
assert(queuedZ() === 3, 'three entries queued');
flushZUpTo(Layer.blockProp); // < 32 → releases 31 only
assert(order.join(',') === 'glow31', 'blockProp boundary releases z=31 only, got: ' + order.join(','));
flushZUpTo(Layer.groundUnit); // < 60 → releases 35
assert(order.join(',') === 'glow31,over35', 'groundUnit boundary releases 35');
flushZUpTo(Layer.fogOfWar);
assert(order.join(',') === 'glow31,over35,flier116', 'fog boundary releases 116');
clearZ();

// ---- 4. queueZDraw (z, seq) order -------------------------------------------
const zOrder: string[] = [];
queueZDraw(Layer.block - 0.2, () => zOrder.push('body29.8'));
queueZDraw(Layer.block - 0.15, () => zOrder.push('cracks29.85'));
queueZDraw(Layer.block - 0.1, () => zOrder.push('items29.9'));
queueZDraw(Layer.blockUnder, () => zOrder.push('blend29.5'));
flushStaticZ(Layer.block - 0.09);
assert(zOrder.join(',') === 'blend29.5,body29.8,cracks29.85,items29.9',
  'under-pass z order 29.5→29.8→29.85→29.9, got: ' + zOrder.join(','));

// ---- 5. processBlocks tileview margin (Java BlockRenderer.java L554+L909-911) ----
// headless world: resize() creates the tile array; cameraProvider stub.
const { world } = await import('@/game/mindustry/world/world');
const { Camera } = await import('@/game/arc/graphics/camera');
world.resize(200, 200);
world.tiles.fill(); // materialize air Tile objects (Java loadGenerator's fill)
const cam = new Camera();
cam.width = 8 * 80; // 640 → half 320
cam.height = 8 * 60; // 480 → half 240
cam.position.set(800, 800);
cam.update();
const { blockrenderer } = await import('@/game/mindustry/graphics/blockrenderer');
blockrenderer.cameraProvider = () => cam;
blockrenderer.invalidate();
blockrenderer.processBlocks();
// exact-margin math (grow 16 + clipSize/2 hitbox, arc Rect.overlaps strict):
// grown bounds x [464, 1136] / y [544, 1056]; tile hitbox [8x±4] joins when
// 8x+4 > 464 (x ≥ 58) and 8x-4 < 1136 (x ≤ 142) → 85 columns; y ∈ [68, 132]
// → 65 rows. The OLD ±2-tile box would give (100+5)×(75+5) = 8400 tiles with
// columns from avgx-rangex-2 = 58?? — 8*58=464 center-only (464 > 464 ✗
// strict) → 59: the old box missed column 58/row 68 (their hitbox pokes 4u
// past center into the grown bounds).
const expected = (142 - 58 + 1) * (132 - 68 + 1); // 85 × 63+2 = 85×65
assert(blockrenderer.visibleTileCount() === expected,
  `tileview margin: expected ${expected} tiles (Java grow16+clipSize/2), got ${blockrenderer.visibleTileCount()}`);
console.log(`tileview count=${blockrenderer.visibleTileCount()} (expected ${expected})`);

// non-aligned camera (799.9, 799.9): grown bounds x [463.9, 1135.9] → Java
// membership x ∈ [58, 142]. The OLD ±2-tile box (avgx=99) gave [57, 141] —
// MISSING column 142 (right screen edge: its hitbox [1132, 1140] overlaps the
// grown bounds) — the belt/item "clipped at screen edge" case — and
// over-including 57. Verify membership by content.
cam.position.set(799.9, 799.9);
cam.update();
blockrenderer.invalidate();
blockrenderer.processBlocks();
let sawX142 = false;
let sawX57 = false;
for (const t of (blockrenderer as unknown as { tileview: { x: number }[] }).tileview) {
  if (t.x === 142) sawX142 = true;
  if (t.x === 57) sawX57 = true;
}
assert(sawX142, 'non-aligned camera: right-edge column 142 present (Java hitbox)');
assert(!sawX57, 'non-aligned camera: left over-inclusion column 57 absent');

console.log(`W22-R3 smoke: ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log('FAILURES:\n' + failures.join('\n'));
  process.exit(1);
}
