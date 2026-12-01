/**
 * w4c-test.ts — W4-c production/transport/power chain verification (headless).
 *
 * Real content loads (Items/StatusEffects/Liquids/Bullets/UnitTypes/Blocks +
 * applyBlockBehaviors), real world with copper-ore tiles, real Building/
 * PowerGraph entities, fake Draw batch (visual-position capture) — no GL/atlas.
 *
 * Scenarios (task spec):
 *  A) mechanical drill on copper ore → 60s @60fps → produced count matches the
 *     Java Drill formula: delay = (drillTime 600 + hardnessDrillMultiplier 50
 *     × copper hardness 1) / drillMultipliers.get(item, 1); progress +=
 *     delta × dominantItems(4) × speed × warmup; warmup approaches 1 at
 *     warmupSpeed 0.015/tick  →  expected ≈ 21 items in 3600 ticks (±1).
 *  B) drill → conveyor×4 → core-shard: core copper > 0 after 60s and
 *     conservation (core + drill + belts == produced — no loss, no dupes).
 *  C) conveyor movement: logical (ys advances 0.046/tick base, 0.0801 titanium,
 *     22/13 ticks per tile) AND visual (item slot draw position == Java
 *     Tmp.v1.trns / Tmp.v2.trns formula, captured via fake batch).
 *  D) router: 3 items in → 1/1/1 out on the 3 output sides.
 *  E) junction: pass-through, no block (5 items through, 26 ticks each,
 *     capacity 6/side, nothing lost).
 *  F) combustion gen + coal + power node + battery: production > 0 (1/tick),
 *     one shared graph, satisfaction 1 while fueled, battery charges while
 *     fueled and discharges after fuel runs out (satisfaction → 0 when empty).
 *  G) power node link range == Java laserRange(6) × tilesize(8) = 48 world
 *     units: 6-tile battery links (circle-rect: 48-4=44 ≤ 48), 7-tile (52)
 *     does not; maxNodes 10.
 *  H) core-shard itemCapacity per Java CoreBlock: storageCapacity 4000,
 *     acceptItem gated at 4000 when rules.coreIncinerates = false.
 *  I) duct-junction sanity: Java v159.7 Blocks.java registers NO duct-junction
 *     (DuctJunction class exists but is never instantiated) — the TS content
 *     must not register it either; no behavior attached.
 */
const PROJECT = '/home/z/my-project';
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (url.startsWith('/assets')) return realFetch(`file://${PROJECT}/public${url}`, init);
  return realFetch(input as RequestInfo, init);
}) as typeof fetch;
if (typeof (globalThis as Record<string, unknown>).window === 'undefined') {
  (globalThis as Record<string, unknown>).window = globalThis;
}

const { Items } = await import('@/game/mindustry/content/items');
const { StatusEffects } = await import('@/game/mindustry/content/statuses');
const { Liquids } = await import('@/game/mindustry/content/liquids');
const { Bullets } = await import('@/game/mindustry/entities/bullets');
const { UnitTypes } = await import('@/game/mindustry/content/units');
const { Blocks } = await import('@/game/mindustry/content/blocks');
const { applyBlockBehaviors, attachedByFamily } = await import('@/game/mindustry/world/blocks/apply');
Items.load();
StatusEffects.load();
Liquids.load();
Bullets.load();
UnitTypes.load();
Blocks.load();
applyBlockBehaviors();

import { world } from '@/game/mindustry/world/world';
import { Tile } from '@/game/mindustry/world/tile';
import { state, State } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Time } from '@/game/arc/util/time';
import { Groups } from '@/game/mindustry/entities/groups';
import { PowerGraph } from '@/game/mindustry/world/power';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Draw } from '@/game/arc/graphics/batch';
import { TextureRegion } from '@/game/arc/graphics/region';
import { registerRegionProvider } from '@/game/mindustry/world/blocks/behavior-bridge';
import { Item } from '@/game/mindustry/type/types';
import type { Building } from '@/game/mindustry/world/building';
import { ConveyorBuild, RouterBuild, JunctionBuild, DirectionalItemBuffer } from '@/game/mindustry/world/blocks/distribution';
import { DrillBuild } from '@/game/mindustry/world/blocks/production';
import { ConsumeGeneratorBuild, PowerNodeBuild, BatteryBuild } from '@/game/mindustry/world/blocks/powerblocks';
import { CoreBuild, StorageBuild } from '@/game/mindustry/world/blocks/storage';

state.reset();
state.set(State.playing);

// -- world -------------------------------------------------------------------
const W = 48, H = 48;
const ORE = new Set<string>();
function oreAt(x: number, y: number): void { ORE.add(`${x},${y}`); }
for (const [x, y] of [[10, 10], [11, 10], [10, 11], [11, 11]]) oreAt(x, y);
function loadWorld(): void {
  world.loadGenerator(W, H, (tiles) => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        tiles.set(x, y, new Tile(x, y, Blocks.stone, ORE.has(`${x},${y}`) ? Blocks.oreCopper : Blocks.air, Blocks.air));
      }
    }
  });
}
loadWorld();

/** One game frame: time → power graphs → buildings (logic.ts order). */
function frame(): void {
  Time.update(1 / 60);
  const graphs = new Set<PowerGraph>();
  for (const b of [...world.builds()]) {
    if (b.power !== null && b.power.graph !== null) graphs.add(b.power.graph);
  }
  for (const g of graphs) g.update();
  for (const b of [...world.builds()]) {
    if (!b.dead && b.added) b.update();
  }
}

function clearWorld(): void {
  Groups.clear();
  for (const t of world.tiles) {
    if (t != null && t.build != null) world.rawTile(t.x, t.y).setBlock(Blocks.air);
  }
  state.teams.cores(Team.sharded).length = 0;
  loadWorld();
}

/** place a block like the game does (inputhandler: setBlock then build.placed()). */
function place(tx: number, ty: number, block: unknown, rotation = 0): Building {
  world.rawTile(tx, ty).setBlock(block as never, Team.sharded, rotation);
  const b = world.build(tx, ty)!;
  b.placed();
  return b;
}

// -- assert harness ------------------------------------------------------------
const results: Array<[string, boolean, string]> = [];
function check(name: string, ok: boolean, detail = ''): void {
  results.push([name, ok, detail]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}
const eps = 1e-6;
function near(a: number, b: number, tol = eps): boolean { return Math.abs(a - b) <= tol; }

// =============================================================================
// content stat pins (Java Blocks.java / Drill.java defaults)
// =============================================================================
console.log('\n=== 0) content stats match Java ===');
{
  check('0.1 mechanical-drill: tier=2 drillTime=600 hardnessDrillMultiplier=50 size=2',
    Blocks.mechanicalDrill.tier === 2 && Blocks.mechanicalDrill.drillTime === 600 &&
    Blocks.mechanicalDrill.hardnessDrillMultiplier === 50 && Blocks.mechanicalDrill.size === 2,
    `tier=${Blocks.mechanicalDrill.tier} drillTime=${Blocks.mechanicalDrill.drillTime} hdm=${Blocks.mechanicalDrill.hardnessDrillMultiplier} size=${Blocks.mechanicalDrill.size}`);
  check('0.2 copper hardness=1', Items.copper.hardness === 1, `hardness=${Items.copper.hardness}`);
  check('0.3 conveyor speed=0.046, titanium-conveyor speed=0.0801',
    Blocks.conveyor.speed === 0.046 && Blocks.titaniumConveyor.speed === 0.0801,
    `conveyor=${Blocks.conveyor.speed} titanium=${Blocks.titaniumConveyor.speed}`);
  check('0.4 router speed=8 (Java Router field), junction speed=26 capacity=6',
    Blocks.router.speed === 8 && Blocks.junction.speed === 26 && Blocks.junction.capacity === 6,
    `router=${Blocks.router.speed} junction=${Blocks.junction.speed}/${Blocks.junction.capacity}`);
  check('0.5 power-node laserRange=6 maxNodes=10; battery capacity=4000',
    Blocks.powerNode.laserRange === 6 && Blocks.powerNode.maxNodes === 10 &&
    Blocks.battery.consPower!.capacity === 4000,
    `laserRange=${Blocks.powerNode.laserRange} maxNodes=${Blocks.powerNode.maxNodes} batteryCap=${Blocks.battery.consPower!.capacity}`);
  check('0.6 combustion-generator powerProduction=1 itemDuration=120; core-shard itemCapacity=4000',
    Blocks.combustionGenerator.powerProduction === 1 && Blocks.combustionGenerator.itemDuration === 120 &&
    Blocks.coreShard.itemCapacity === 4000,
    `gen=${Blocks.combustionGenerator.powerProduction}/${Blocks.combustionGenerator.itemDuration} core=${Blocks.coreShard.itemCapacity}`);
}

// =============================================================================
// A) mechanical drill on copper ore — Java formula
// =============================================================================
console.log('\n=== A) drill output vs Java Drill formula (60s @60fps) ===');
/** exact Java DrillBuild tick simulation (delta=1, speed=1, no liquid boost) */
function expectedDrillItems(ticks: number, drillTime: number, hardness: number, oreTiles: number): number {
  const delay = drillTime + 50 * hardness;
  let progress = 0, warmup = 0, items = 0;
  for (let t = 0; t < ticks; t++) {
    const speed = 1;
    warmup = warmup < speed ? Math.min(warmup + 0.015 * 1, speed) : Math.max(warmup - 0.015 * 1, speed);
    progress += 1 * oreTiles * speed * warmup;
    if (progress >= delay) {
      items += Math.trunc(progress / delay);
      progress %= delay;
    }
  }
  return items;
}
{
  const drill = place(10, 10, Blocks.mechanicalDrill) as unknown as DrillBuild & { offload(item: Item): void };
  const sink = place(12, 10, Blocks.container) as unknown as StorageBuild; // 300-cap item sink

  check('A1 drill dominantItem=copper dominantItems=4 (2x2 ore patch)',
    drill.dominantItem === Items.copper && drill.dominantItems === 4,
    `${drill.dominantItem?.name ?? 'null'} × ${drill.dominantItems}`);
  check('A2 drill getDrillTime(copper) = 600 + 50×1 = 650',
    near(drill.getDrillTime(Items.copper), 650), `${drill.getDrillTime(Items.copper)}`);

  let produced = 0;
  const origOffload = drill.offload.bind(drill);
  drill.offload = (item: Item) => { produced++; origOffload(item); };

  for (let f = 0; f < 3600; f++) frame();

  const expected = expectedDrillItems(3600, 600, 1, 4);
  console.log(`produced=${produced} expected(Java formula)=${expected} sink.copper=${sink.items!.get(Items.copper)} drillItems=${drill.items!.get(Items.copper)}`);
  check('A3 drill produced == Java formula within ±1', Math.abs(produced - expected) <= 1,
    `produced=${produced} expected=${expected}`);
  check('A4 all produced items are accounted for (sink + drill)', produced === sink.items!.get(Items.copper) + drill.items!.get(Items.copper),
    `sink=${sink.items!.get(Items.copper)} drill=${drill.items!.get(Items.copper)}`);
  clearWorld();
}

// =============================================================================
// B) drill → conveyor×4 → core-shard (transport + conservation)
// =============================================================================
console.log('\n=== B) drill → 4× conveyor → core-shard ===');
{
  const drill = place(10, 10, Blocks.mechanicalDrill) as unknown as DrillBuild & { offload(item: Item): void };
  const convs = [
    place(12, 10, Blocks.conveyor, 0),
    place(13, 10, Blocks.conveyor, 0),
    place(14, 10, Blocks.conveyor, 0),
    place(15, 10, Blocks.conveyor, 0),
  ] as unknown as ConveyorBuild[];
  const core = place(17, 10, Blocks.coreShard) as unknown as CoreBuild;

  let produced = 0;
  const origOffload = drill.offload.bind(drill);
  drill.offload = (item: Item) => { produced++; origOffload(item); };

  for (let f = 0; f < 3600; f++) frame();

  const coreCopper = core.items!.get(Items.copper);
  const drillItems = drill.items!.get(Items.copper);
  const beltItems = convs.reduce((s, c) => s + c.items!.get(Items.copper), 0);
  const expected = expectedDrillItems(3600, 600, 1, 4);
  console.log(`produced=${produced} core=${coreCopper} drill=${drillItems} belts=${beltItems} (expected≈${expected})`);
  check('B1 core received copper (>0 after 60s)', coreCopper > 0, `core.copper=${coreCopper}`);
  check('B2 no loss / no dupes: core + drill + belts == produced',
    coreCopper + drillItems + beltItems === produced,
    `${coreCopper}+${drillItems}+${beltItems} === ${produced}`);
  check('B3 everything arrived (nothing stuck in transit after 60s)',
    beltItems === 0 && drillItems === 0 && Math.abs(coreCopper - produced) === 0,
    `belts=${beltItems} drill=${drillItems} core=${coreCopper}/${produced}`);
  check('B4 produced matches Java formula ±1', Math.abs(produced - expected) <= 1,
    `produced=${produced} expected=${expected}`);
  clearWorld();
}

// =============================================================================
// C) conveyor logical + visual item movement
// =============================================================================
//
// NOTE: Java `container` is a 2×2 StorageBlock — all feed sources in this
// test are 1×1 conveyors so the facing-edge geometry is exact.
// =============================================================================
console.log('\n=== C) conveyor speed (logical ys + visual slot position) ===');
{
  const src = place(28, 10, Blocks.conveyor, 0) as unknown as ConveyorBuild; // feeding source (west of conv1)
  const conv1 = place(29, 10, Blocks.conveyor, 0) as unknown as ConveyorBuild;
  const conv2 = place(30, 10, Blocks.conveyor, 0) as unknown as ConveyorBuild;

  conv1.handleItem(src, Items.copper); // enters from behind → slot 0, ys=0
  const ysProgression: number[] = [];
  let transferredAt = -1;
  for (let f = 0; f < 40; f++) {
    frame();
    ysProgression.push(conv1.len > 0 ? conv1.ys[0] : 1);
    if (transferredAt === -1 && conv2.len === 1) transferredAt = f + 1;
  }
  const perTick = ysProgression[0];
  console.log(`ys after 1 tick=${ysProgression[0].toFixed(4)} (Java moved=speed×edelta=0.046), transferred to conv2 at tick ${transferredAt} (1/0.046=21.7)`);
  check('C1 logical: ys advances by speed 0.046 per tick', near(perTick, 0.046, 1e-4), `${perTick.toFixed(4)}`);
  check('C2 logical: item crosses one tile in 22 ticks (ceil(1/0.046))', transferredAt === 22, `tick=${transferredAt}`);
  check('C3 no item lost on conveyor→conveyor pass (conv1 0 + conv2 1)',
    conv1.items!.total === 0 && conv2.items!.get(Items.copper) === 1,
    `conv1=${conv1.items!.total} conv2=${conv2.items!.get(Items.copper)}`);

  // titanium conveyor speed 0.0801 → 13 ticks/tile (1/0.0801 = 12.48)
  const convT1 = place(33, 10, Blocks.titaniumConveyor, 0) as unknown as ConveyorBuild;
  const convT2 = place(34, 10, Blocks.titaniumConveyor, 0) as unknown as ConveyorBuild;
  const srcT = place(32, 10, Blocks.conveyor, 0) as unknown as ConveyorBuild;
  convT1.handleItem(srcT, Items.copper);
  let tTransferred = -1;
  for (let f = 0; f < 30; f++) {
    frame();
    if (tTransferred === -1 && convT2.len === 1) tTransferred = f + 1;
  }
  check('C4 titanium conveyor: 0.0801/tick → 13 ticks per tile', tTransferred === 13, `tick=${tTransferred}`);

  // visual: item draw position must equal the Java ConveyorBuild.draw formula:
  //   Tmp.v1.trns(rot*90, tilesize, 0); Tmp.v2.trns(rot*90, -tilesize/2, xs*tilesize/2);
  //   ix = x + v1.x*ys + v2.x ; iy = y + v1.y*ys + v2.y
  const TS = 8;
  function javaItemPos(rotDeg: number, bx: number, by: number, xs: number, ys: number): [number, number] {
    const a = (rotDeg * Math.PI) / 180;
    const v1x = Math.cos(a) * TS, v1y = Math.sin(a) * TS;
    const v2x = (-TS / 2) * Math.cos(a) - (xs * (TS / 2)) * Math.sin(a);
    const v2y = (-TS / 2) * Math.sin(a) + (xs * (TS / 2)) * Math.cos(a);
    return [bx + v1x * ys + v2x, by + v1y * ys + v2y];
  }
  // fake batch + region provider to capture Draw.rect calls
  const drawn: Array<{ region: string; x: number; y: number }> = [];
  const fakeBatch = {
    draw(r: TextureRegion, x: number, y: number, w: number, h: number, _ox: number, _oy: number, _rot: number): void {
      const named = r as TextureRegion & { name?: string };
      drawn.push({ region: named.name ?? '?', x: x + w / 2, y: y + h / 2 });
    },
    flush(): void {},
    setPackedColor(): void {},
  };
  (Draw as unknown as { batch: unknown }).batch = fakeBatch;
  const regions = new Map<string, TextureRegion & { name: string }>();
  for (const n of ['conveyor-0-0', 'copper', 'titanium-conveyor-0-0']) {
    const r = new TextureRegion() as TextureRegion & { name: string };
    r.width = 8; r.height = 8; r.name = n;
    regions.set(n, r);
  }
  registerRegionProvider((name) => regions.get(name) ?? null);

  // base conveyor (rot 0) with an item at a lateral offset (xs=+1, ys=0.5)
  const convE = place(29, 20, Blocks.conveyor, 0) as unknown as ConveyorBuild;
  (convE as unknown as { insertItem: (i: number) => void }).insertItem(0);
  convE.ids[0] = Items.copper; convE.xs[0] = 1; convE.ys[0] = 0.5;
  convE.items!.add(Items.copper, 1);
  drawn.length = 0;
  convE.draw();
  const itemDrawE = drawn.find((d) => d.region === 'copper');
  const [expEx, expEy] = javaItemPos(0, convE.x, convE.y, 1, 0.5);
  console.log(`rot0 item draw=(${itemDrawE?.x.toFixed(3)}, ${itemDrawE?.y.toFixed(3)}) Java-expected=(${expEx.toFixed(3)}, ${expEy.toFixed(3)})`);
  check('C5 visual: rot-0 item slot position == Java trns formula (xs=+1 lateral)',
    itemDrawE != null && near(itemDrawE.x, expEx, 1e-3) && near(itemDrawE.y, expEy, 1e-3),
    `got=(${itemDrawE?.x.toFixed(3)},${itemDrawE?.y.toFixed(3)}) want=(${expEx.toFixed(3)},${expEy.toFixed(3)})`);

  // north-facing conveyor (rot 1): lateral offset must rotate with the belt
  const convN = place(29, 22, Blocks.conveyor, 1) as unknown as ConveyorBuild;
  (convN as unknown as { insertItem: (i: number) => void }).insertItem(0);
  convN.ids[0] = Items.copper; convN.xs[0] = 1; convN.ys[0] = 0.25;
  convN.items!.add(Items.copper, 1);
  drawn.length = 0;
  convN.draw();
  const itemDrawN = drawn.find((d) => d.region === 'copper');
  const [expNx, expNy] = javaItemPos(90, convN.x, convN.y, 1, 0.25);
  console.log(`rot90 item draw=(${itemDrawN?.x.toFixed(3)}, ${itemDrawN?.y.toFixed(3)}) Java-expected=(${expNx.toFixed(3)}, ${expNy.toFixed(3)})`);
  check('C6 visual: rot-90 item slot position == Java trns formula',
    itemDrawN != null && near(itemDrawN.x, expNx, 1e-3) && near(itemDrawN.y, expNy, 1e-3),
    `got=(${itemDrawN?.x.toFixed(3)},${itemDrawN?.y.toFixed(3)}) want=(${expNx.toFixed(3)},${expNy.toFixed(3)})`);

  (Draw as unknown as { batch: unknown }).batch = null;
  registerRegionProvider(() => null);
  clearWorld();
}

// =============================================================================
// D) router: 3 items in → 1/1/1 out on 3 sides
// =============================================================================
console.log('\n=== D) router round-robin ===');
{
  const router = place(20, 10, Blocks.router) as unknown as RouterBuild;
  const east = place(21, 10, Blocks.conveyor, 0) as unknown as ConveyorBuild;
  const north = place(20, 11, Blocks.conveyor, 1) as unknown as ConveyorBuild;
  const south = place(20, 9, Blocks.conveyor, 3) as unknown as ConveyorBuild;
  const input = place(19, 10, Blocks.conveyor, 0) as unknown as ConveyorBuild; // faces INTO router

  // feed 3 items into the router directly (source-of-record: the input belt),
 // spaced 2 ticks — Java RouterBuild passes instantly to non-router targets;
 // a 2-tick spacing keeps the previously-fed belt slot at ys < itemSpace so
 // the round-robin visits all three output sides (Java acceptItem gating).
  for (let i = 0; i < 3; i++) {
    if (!router.acceptItem(input, Items.copper)) { check(`D-feed ${i} router accepted`, false, 'rejected'); break; }
    router.handleItem(input, Items.copper);
    frame(); frame();
  }
  for (let f = 0; f < 40; f++) frame(); // let items settle at the dead ends

  const counts = { east: east.items!.get(Items.copper), north: north.items!.get(Items.copper), south: south.items!.get(Items.copper) };
  console.log(`router outputs: east=${counts.east} north=${counts.north} south=${counts.south}; input=${input.items!.get(Items.copper)} router=${router.items!.total}`);
  check('D1 router distributed 1/1/1 on the three output sides',
    counts.east === 1 && counts.north === 1 && counts.south === 1,
    `east=${counts.east} north=${counts.north} south=${counts.south}`);
  check('D2 nothing pushed back into the input belt, router empty',
    input.items!.get(Items.copper) === 0 && router.items!.total === 0,
    `input=${input.items!.get(Items.copper)} router=${router.items!.total}`);
  check('D3 all 3 items conserved (3 total on output belts)',
    east.items!.get(Items.copper) + north.items!.get(Items.copper) + south.items!.get(Items.copper) === 3,
    `sum=${counts.east + counts.north + counts.south}`);
  clearWorld();
}

// =============================================================================
// E) junction pass-through (no block)
// =============================================================================
console.log('\n=== E) junction pass-through ===');
{
  const src = place(9, 20, Blocks.conveyor, 0) as unknown as ConveyorBuild;
  const convA = place(10, 20, Blocks.conveyor, 0) as unknown as ConveyorBuild;
  const junction = place(11, 20, Blocks.junction) as unknown as JunctionBuild;
  const convB = place(12, 20, Blocks.conveyor, 0) as unknown as ConveyorBuild;
  const sink = place(13, 20, Blocks.container) as unknown as StorageBuild; // 2x2, covers 13-14/20-21

  check('E1 junction buffer capacity = 6 (Java Junction.capacity)',
    junction.capacity === 6 && junction.buffer.capacity === 6,
    `block=${Blocks.junction.capacity}`);

  let ticks = 0;
  let firstFeedTick = -1;
  let firstArrivalTick = -1;
  let maxInJunction = 0;
  const sink0 = 13 * 8 + 4; // sink center x — arrival check via items
  for (let i = 0; i < 5; i++) {
    // guarded feed: only insert when convA accepts (Java semantics — an
    // upstream block never calls handleItem without acceptItem)
    let waited = 0;
    while (!convA.acceptItem(src, Items.copper)) {
      frame(); ticks++;
      if (++waited > 100) break;
    }
    if (firstFeedTick === -1) firstFeedTick = ticks;
    convA.handleItem(src, Items.copper);
    frame(); ticks++;
  }
  for (let f = 0; f < 260; f++) {
    frame(); ticks++;
    const inJ = junction.buffer.indexes.reduce((s, v) => s + v, 0);
    maxInJunction = Math.max(maxInJunction, inJ);
    if (firstArrivalTick === -1 && sink.items!.get(Items.copper) === 1) firstArrivalTick = ticks;
  }
  const arrived = sink.items!.get(Items.copper);
  const transit = firstArrivalTick - firstFeedTick;
  console.log(`arrived=${arrived}/5 maxInJunction=${maxInJunction} first transit=${transit} ticks (belt 22 + junction 26 + belt 22 = 70); sinkX=${sink0}`);
  check('E2 junction passed all 5 items through (no block, no loss)', arrived === 5, `sink=${arrived}`);
  check('E3 items actually buffered inside the junction while passing', maxInJunction >= 2, `max=${maxInJunction}`);
  check('E4 junction transit ≈ 26 ticks (first arrival 60..90 after feed)',
    transit >= 60 && transit <= 90, `transit=${transit}`);
  const stillIn = convA.items!.total + convB.items!.total + junction.buffer.indexes.reduce((s, v) => s + v, 0);
  check('E5 nothing stuck in belts/junction after settling', stillIn === 0, `left=${stillIn}`);
  clearWorld();
}

// =============================================================================
// F) combustion generator + coal + power node + battery
// =============================================================================
console.log('\n=== F) combustion gen + coal + node + battery ===');
{
  const gen = place(10, 30, Blocks.combustionGenerator) as unknown as ConsumeGeneratorBuild;
  const battery = place(14, 30, Blocks.battery) as unknown as BatteryBuild;
  // phase conveyors = pure power consumers (0.3/tick each, Java consumePower(0.3))
  place(15, 30, Blocks.phaseConveyor);
  place(16, 30, Blocks.phaseConveyor);
  place(17, 30, Blocks.phaseConveyor);
  const node = place(12, 32, Blocks.powerNode) as unknown as PowerNodeBuild; // placed LAST → autolinks

  // Java getPotentialLinks double-link prevention: the phase-conveyor at
  // (15,30) conducts to the battery (adjacency) → same graph → skipped; the
  // two standalone conveyors (16,30)/(17,30) get individual links.
  const convLinkedPos = (16 << 16) | 30;
  const convSharedPos = (15 << 16) | 30;
  check('F1 node autolinked gen + battery + 2 standalone consumers = 4 links\n' +
    '   (3rd phase-conveyor shares the battery graph → Java double-link prevention)',
    node.power!.links.length === 4 &&
    node.power!.links.includes(gen.pos()) && node.power!.links.includes(battery.pos()) &&
    node.power!.links.includes(convLinkedPos) && !node.power!.links.includes(convSharedPos),
    `links=${node.power!.links.length}`);
  check('F2 gen/battery/node share one power graph',
    gen.power!.graph === battery.power!.graph && battery.power!.graph === node.power!.graph,
    gen.power!.graph.toString());

  for (let i = 0; i < 2; i++) gen.handleItem(gen, Items.coal); // 2 coal → 240 ticks of burn
  const graph = gen.power!.graph;

  let stored100 = 0, stored200 = 0, produced100 = 0, sat100 = 0;
  for (let f = 0; f < 700; f++) {
    frame();
    if (f === 100) { stored100 = graph.getLastPowerStored(); produced100 = graph.getLastPowerProduced(); sat100 = graph.getSatisfaction(); }
    if (f === 200) stored200 = graph.getLastPowerStored();
  }
  console.log(`t100: produced=${produced100} stored=${stored100.toFixed(2)} satisfaction=${sat100}; t200: stored=${stored200.toFixed(2)}`);
  check('F3 generator produces power while burning coal (production > 0)', produced100 >= 1 - eps, `${produced100}`);
  check('F4 graph satisfaction == 1 while fueled (produced 1 ≥ needed 0.9)', near(sat100, 1), `${sat100}`);
  check('F5 battery charges while fueled (stored rising)', stored200 > stored100 && stored100 > 0,
    `t100=${stored100.toFixed(3)} t200=${stored200.toFixed(3)}`);

  // fuel exhausted (~t245) → battery discharges (0.9/tick) → empty at ~t272
  let satAfterDrain = 1, storedAfterDrain = 0, convStatusAfterDrain = 1;
  for (let f = 0; f < 300; f++) {
    frame();
    if (f === 299) {
      satAfterDrain = graph.getSatisfaction();
      storedAfterDrain = graph.getLastPowerStored();
      convStatusAfterDrain = (world.build(15, 30) as unknown as { power: { status: number } }).power.status;
    }
  }
  console.log(`after fuel-out + drain: stored=${storedAfterDrain.toFixed(3)} satisfaction=${satAfterDrain} consumer status=${convStatusAfterDrain}`);
  check('F6 battery discharged after fuel ran out (stored back to ~0)', storedAfterDrain < eps, `${storedAfterDrain.toFixed(4)}`);
  check('F7 satisfaction drops to 0 with empty battery + no fuel', satAfterDrain < eps, `${satAfterDrain}`);
  check('F8 consumer lost power (status 0) when graph is dry', convStatusAfterDrain < eps, `${convStatusAfterDrain}`);
  clearWorld();
}

// =============================================================================
// G) power node link range (laserRange × tilesize)
// =============================================================================
console.log('\n=== G) power node link range ===');
{
  const battNear = place(26, 30, Blocks.battery) as unknown as BatteryBuild;   // 6 tiles east → links
  const battFar = place(27, 31, Blocks.battery) as unknown as BatteryBuild;   // 7 tiles away  → no link
  const node = place(20, 30, Blocks.powerNode) as unknown as PowerNodeBuild;

  const nearDist = Math.hypot(battNear.x - node.x, battNear.y - node.y);
  const farDist = Math.hypot(battFar.x - node.x, battFar.y - node.y);
  console.log(`node(${node.x},${node.y}) near battery dist=${nearDist} (rect edge ${nearDist - 4} ≤ 48), far dist=${farDist} (edge ${farDist - 4} > 48)`);
  check('G1 linkValid accepts battery within laserRange×8=48 (6 tiles, edge 44)',
    node.linkValid(battNear), `dist=${nearDist}`);
  check('G2 linkValid rejects battery beyond range (7 tiles, edge 52 > 48)',
    !node.linkValid(battFar), `dist=${farDist}`);
  check('G3 autolink linked the near battery only',
    node.power!.links.includes(battNear.pos()) && !node.power!.links.includes(battFar.pos()),
    `links=${node.power!.links.length}`);
  check('G4 near battery is on the node graph, far one is not',
    battNear.power!.graph === node.power!.graph && battFar.power!.graph !== node.power!.graph, '');
  clearWorld();
}

// =============================================================================
// H) core-shard capacity (Java CoreBlock itemCapacity = 4000)
// =============================================================================
console.log('\n=== H) core-shard item capacity ===');
{
  const core = place(17, 10, Blocks.coreShard) as unknown as CoreBuild;
  const src = place(15, 10, Blocks.container) as unknown as StorageBuild;

  check('H1 core storageCapacity == 4000 (core-shard itemCapacity)',
    core.storageCapacity === 4000 && Blocks.coreShard.itemCapacity === 4000,
    `${core.storageCapacity}`);

  // Java default rules.coreIncinerates = true → accepts everything, stores to cap
  core.items!.set(Items.copper, 4000);
  check('H2 coreIncinerates=true → acceptItem always true (Java default)',
    core.acceptItem(src, Items.copper) === true, '');

  state.rules.coreIncinerates = false;
  check('H3 coreIncinerates=false → acceptItem false at 4000 (capacity gate)',
    core.acceptItem(src, Items.copper) === false, `copper=${core.items!.get(Items.copper)}`);
  core.items!.set(Items.copper, 3999);
  check('H4 coreIncinerates=false → acceptItem true at 3999',
    core.acceptItem(src, Items.copper) === true, `copper=${core.items!.get(Items.copper)}`);
  core.items!.set(Items.copper, 4000);
  core.handleItem(src, Items.copper);
  check('H5 handleItem at capacity does not add (no overfill)',
    core.items!.get(Items.copper) === 4000, `${core.items!.get(Items.copper)}`);
  state.rules.coreIncinerates = true; // restore default
  clearWorld();
}

// =============================================================================
// I) duct-junction registration sanity vs Java Blocks.java
// =============================================================================
console.log('\n=== I) duct-junction sanity ===');
{
  // Java v159.7 Blocks.java registers NO duct-junction (the DuctJunction class
  // exists but is never instantiated; duct.junctionReplacement is commented
  // out), so the TS content must not register it either.
  const dj = content.getByName(ContentType.block, 'duct-junction');
  const attached = [...attachedByFamily.values()].some((list) => list.includes('duct-junction'));
  console.log(`duct-junction registered=${dj !== null} behaviorAttached=${attached}`);
  check('I1 duct-junction NOT registered (matches Java v159.7 Blocks.java)', dj === null, `registered=${dj !== null}`);
  check('I2 no duct-junction behavior attached', !attached, '');
  check('I3 junction/router/conveyor/duct ARE registered',
    content.getByName(ContentType.block, 'junction') !== null &&
    content.getByName(ContentType.block, 'router') !== null &&
    content.getByName(ContentType.block, 'conveyor') !== null &&
    content.getByName(ContentType.block, 'duct') !== null, '');
}

// -- summary -------------------------------------------------------------------
const failed = results.filter(r => !r[1]);
console.log('\n================ W4-c RESULT ================');
console.log(`${results.length - failed.length}/${results.length} checks passed`);
for (const [name, ok, detail] of results) {
  if (!ok) console.log(`  FAILED: ${name} ${detail}`);
}
console.log(failed.length === 0 ? 'ALL PASS' : 'SOME CHECKS FAILED');
if (failed.length > 0) process.exit(1);
