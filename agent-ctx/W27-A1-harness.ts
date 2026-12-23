/**
 * W27-A1 harness (bun) — laser-drill silent disappearance audit.
 * Reproduces the REAL placement path (constructFinish → placed() → autolink)
 * headlessly, runs the game loop, and traces WHO turns the drill tile to air.
 * Run: cd /home/z/my-project && bun agent-ctx/W27-A1-harness.ts
 */
const store = new Map<string, string>();
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: unknown) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

import '@/game/mindustry/content/units';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';

Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();

import { world } from "@/game/mindustry/world/world";

import { state, State } from '@/game/mindustry/core/state';
import { logic } from '@/game/mindustry/game/logic';
import { Team } from '@/game/mindustry/core/teams';
import { Time } from '@/game/arc/util/time';
import { BuildPlan } from '@/game/mindustry/input/inputhandler';
import { constructFinish } from '@/game/mindustry/world/blocks/buildblock';
import { Tile } from '@/game/mindustry/world/tile';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Block } from '@/game/mindustry/world/block';
import { Events, BlockDestroyEvent } from '@/game/mindustry/core/events';

// ---------------------------------------------------------------------------
// world setup: 48x48, stone floor everywhere, copper ore under the drill area
// ---------------------------------------------------------------------------
state.set(State.playing);
state.rules.waves = false;
state.rules.fog = false;
state.rules.infiniteResources = true;
state.rules.editor = false;

world.loadGenerator(48, 48, (tiles) => {
  tiles.fill();
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const t = tiles.getn(x, y);
      t.setFloor(Blocks.stone);
      if (x >= 8 && x <= 14 && y >= 8 && y <= 14) t.setOverlay(Blocks.oreCopper);
    }
  }
});

const laserDrill = Blocks.laserDrill;
const powerSource = content.getByName<Block>(ContentType.block, 'power-source');
const powerNode = Blocks.powerNode;
if (laserDrill == null || powerSource == null || powerNode == null) {
  console.error('MISSING BLOCKS', { laserDrill: !!laserDrill, powerSource: !!powerSource, powerNode: !!powerNode });
  process.exit(1);
}

// watch destruction events
Events.on(BlockDestroyEvent, (e) => {
  const b = (e as unknown as { build?: unknown }).build ?? (e as unknown as { tile?: { build?: unknown } }).tile;
  console.log('>> BlockDestroyEvent fired for', (b as { block?: { name: string } } | null)?.block?.name ?? '?');
});

// ---------------------------------------------------------------------------
// instrumentation: trace any transition of the drill's tiles to air
// ---------------------------------------------------------------------------
const drillTiles = new Set<string>();
const watch = (t: Tile): void => { drillTiles.add(`${t.x},${t.y}`); };

const origSetBlock = Tile.prototype.setBlock;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Tile.prototype as any).setBlock = function (type: Block, ...rest: unknown[]) {
  const before = this.blockID;
  const res = origSetBlock.call(this, type, ...rest);
  if (drillTiles.has(`${this.x},${this.y}`) && (type.name === 'air' || type.id === 0)) {
    console.error(`!!! DRILL TILE (${this.x},${this.y}) -> AIR at time=${Time.time.toFixed(0)} (was blockID ${before})`);
    console.error(new Error('STACK').stack);
  }
  return res;
};
const origRemove = Tile.prototype.remove;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Tile.prototype as any).remove = function (...args: unknown[]) {
  if (drillTiles.has(`${this.x},${this.y}`)) {
    console.error(`!!! DRILL TILE (${this.x},${this.y}).remove() at time=${Time.time.toFixed(0)} block=${this.block?.name}`);
    console.error(new Error('STACK').stack);
  }
  return origRemove.apply(this, args);
};
const origKilled = Tile.prototype.setAir;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Tile.prototype as any).setAir = function (...args: unknown[]) {
  if (drillTiles.has(`${this.x},${this.y}`)) {
    console.error(`!!! DRILL TILE (${this.x},${this.y}).setAir() at time=${Time.time.toFixed(0)}`);
    console.error(new Error('STACK').stack);
  }
  return origKilled.apply(this, args);
};

// ---------------------------------------------------------------------------
// REAL placement path (constructFinish — what the game calls when a site
// completes; includes placed() → power autolink, unlike raw tile.setBlock)
// ---------------------------------------------------------------------------
const place = (block: Block, x: number, y: number, rotation = 0): void => {
  const plan = new BuildPlan(x, y, rotation, block);
  constructFinish(plan, Team.sharded);
};

// laser drill 3x3 centered at (10,10); mark its 9 tiles as watched
place(laserDrill, 10, 10);
for (const t of world.tile(10, 10)!.getLinkedTilesAs(laserDrill, [])) watch(t);
const drillBuild = world.build(10, 10);
console.log('drill placed:', drillBuild?.block?.name, 'team', drillBuild?.team?.name,
  'size', drillBuild?.block?.size, 'hasPower', drillBuild?.block?.hasPower,
  'power?', drillBuild?.power != null, 'consPower?', drillBuild?.block?.consPower != null);

place(powerSource, 19, 10);
place(powerNode, 15, 10);

const nodeBuild = world.build(15, 10);
console.log('node links:', (nodeBuild?.power?.links ?? []).length,
  JSON.stringify((nodeBuild?.power?.links ?? []).map((p: number) => {
    const b = world.build(p);
    return b?.block?.name;
  })));
console.log('drill power links:', JSON.stringify(drillBuild?.power?.links ?? []));
console.log('drill graph:', drillBuild?.power?.graph?.toString?.());

// ---------------------------------------------------------------------------
// run the game loop ~30 seconds (1800 ticks)
// ---------------------------------------------------------------------------
let sawEfficiency = 0;
let prevBlock = world.tile(10, 10)!.block.name;
for (let tick = 0; tick < 1800; tick++) {
  Time.update(); // tick with delta=1
  try {
    logic.update();
  } catch (e) {
    console.error('logic.update threw at tick', tick, e);
    break;
  }
  const b = world.build(10, 10);
  if (b && (b as unknown as { efficiency?: number }).efficiency !== undefined) {
    const eff = (b as unknown as { efficiency: number }).efficiency;
    if (tick % 120 === 0) {
      sawEfficiency = eff;
      console.log(`t=${tick} drill block=${world.tile(10, 10)!.block.name} eff=${eff.toFixed(3)} ` +
        `status=${b.power?.status?.toFixed(3)} progress=${(b as unknown as { progressv?: number }).progressv ?? '?'} ` +
        `added=${(b as unknown as { added: boolean }).added} dead=${(b as unknown as { dead: boolean }).dead}`);
    }
  }
  const nowBlock = world.tile(10, 10)!.block.name;
  if (nowBlock !== prevBlock) {
    console.error(`!!! BLOCK CHANGED at tick ${tick}: ${prevBlock} -> ${nowBlock}`);
    prevBlock = nowBlock;
  }
}

console.log('FINAL: block at (10,10) =', world.tile(10, 10)!.block.name,
  'build:', world.build(10, 10)?.block?.name ?? 'null');
console.log('last sampled efficiency:', sawEfficiency.toFixed(3));
