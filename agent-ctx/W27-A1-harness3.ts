/**
 * W27-A1 harness v3 — FULL input path: placeAt → plan → ConstructBuild site
 * (build3) → builder-driven progress → constructFinish → autolink → run.
 * Watches the drill tile for silent transitions to air.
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
const realFetch = globalThis.fetch;
(globalThis as unknown as { fetch: unknown }).fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.pathname : (url as Request).url;
  if (u.startsWith('/assets/')) {
    const f = Bun.file('/home/z/my-project/public' + u);
    if (await f.exists()) return new Response(await f.arrayBuffer(), { status: 200 });
    return new Response('', { status: 404 });
  }
  return realFetch(url as never, init as never);
}) as typeof fetch;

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

import { world } from '@/game/mindustry/world/world';
import { state, State } from '@/game/mindustry/core/state';
import { logic } from '@/game/mindustry/game/logic';
import { Team } from '@/game/mindustry/core/teams';
import { Time } from '@/game/arc/util/time';
import { control } from '@/game/mindustry/input/inputhandler';
import { Tile } from '@/game/mindustry/world/tile';
import { Fi } from '@/game/arc/files/fi';
import { MapIO } from '@/game/mindustry/io/mapio';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Block } from '@/game/mindustry/world/block';
import type { Unit } from '@/game/mindustry/entities/unit';
import { Events, BlockDestroyEvent } from '@/game/mindustry/core/events';

const mapName = process.argv[2] ?? 'maps/serpulo/groundZero.msav';
await MapIO.loadMap(new Fi(mapName, 'internal'), world.context);
state.set(State.playing);
state.rules.waves = false;
state.rules.fog = false;
state.rules.infiniteResources = false;  // REAL mode: builder-driven construction
state.rules.editor = false;

// fake builder unit (duck-typed)
const fakeUnit = {
  id: 99901,
  x: 125 * 8, y: 50 * 8,
  team: Team.sharded,
  dead: false,
  added: true,
  isValid: () => true,
  canBuild: () => true,
  within: (_x: number, _y: number, _r: number) => true,
  buildSpeedMultiplier: 1,
  type: { buildSpeed: 1, buildRange: 220 },
} as unknown as Unit;
(control.input as unknown as { playerUnitRef: Unit | null }).playerUnitRef = fakeUnit;

// watch block destroy events
Events.on(BlockDestroyEvent, (e) => {
  const b = (e as unknown as { build?: { block?: { name: string } } }).build;
  console.log('>> BlockDestroyEvent:', b?.block?.name ?? '?');
});

// instrument the drill tile
const drillTiles = new Set<string>();
const origSetBlock = Tile.prototype.setBlock;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Tile.prototype as any).setBlock = function (type: Block, ...rest: unknown[]) {
  const res = origSetBlock.call(this, type, ...rest);
  if (drillTiles.has(`${this.x},${this.y}`) && (type.name === 'air' || type.id === 0)) {
    console.error(`!!! DRILL TILE (${this.x},${this.y}) -> AIR at t=${Time.time.toFixed(0)}`);
    console.error(new Error('STACK').stack);
  }
  return res;
};

// a spot inside the map area with ore
const spot = { x: 125, y: 50 };
for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
  const tt = world.tile(spot.x + ox, spot.y + oy);
  if (tt != null && tt.overlay.name === 'air' && tt.block.isAir()) tt.setOverlay(Blocks.oreCopper);
}
for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
  drillTiles.add(`${spot.x + ox},${spot.y + oy}`);
}
drillTiles.add(`${spot.x + 4},${spot.y}`);   // power node tile
drillTiles.add(`${spot.x + 7},${spot.y}`);   // power source tile

// give the core the drill's build requirements (so sites actually complete)
const coreB = Team.sharded.data().core() as unknown as { items: { set: (i: unknown, n: number) => void } | null } | null;
if (coreB != null && coreB.items != null) {
  for (const it of ['copper', 'graphite', 'silicon', 'titanium', 'lead']) {
    const item = content.getByName(ContentType.item, it);
    if (item != null) coreB.items.set(item, 500);
  }
  console.log('core stocked');
}

const impl = control.input as unknown as {
  pickBlock: (b: Block | null) => void;
  placeAt: (x: number, y: number, block: Block | null, rotation?: number) => void;
  updateBuildPlans: () => void;
  plans: unknown[];
};

// 1) drill via the REAL placeAt (queued plan)
impl.pickBlock(Blocks.laserDrill);
impl.placeAt(spot.x, spot.y, Blocks.laserDrill, 0);
console.log('queued plans:', impl.plans.length);

// 2) power node + source placed after (they build fast — empty/cheap reqs)
const powerSource = content.getByName<Block>(ContentType.block, 'power-source')!;
impl.pickBlock(Blocks.powerNode);
impl.placeAt(spot.x + 4, spot.y, Blocks.powerNode, 0);
impl.pickBlock(powerSource);
impl.placeAt(spot.x + 7, spot.y, powerSource, 0);
console.log('queued plans after all:', impl.plans.length);

// 3) run the loop: logic (sites update) + updateBuildPlans each frame
let prev = world.tile(spot.x, spot.y)!.block.name;
for (let tick = 0; tick < 2400; tick++) {
  Time.update();
  logic.update();
  impl.updateBuildPlans();
  const b = world.build(spot.x, spot.y);
  const now = world.tile(spot.x, spot.y)!.block.name;
  if (now !== prev) {
    console.log(`t=${tick} block ${prev} -> ${now}`);
    prev = now;
  }
  if (tick % 240 === 0) {
    const coreB = Team.sharded.data().core() as { items?: { get: (i: unknown) => number } } | null;
    console.log(`   plans=${impl.plans.length} core=${coreB != null} copper=${coreB?.items?.get ? (content.getByName(ContentType.item, 'copper') as never) : '?'}`);
    console.log(`t=${tick} block=${now} eff=${b ? (b as unknown as { efficiency: number }).efficiency.toFixed(2) : '-'} status=${b?.power?.status?.toFixed(2) ?? '-'} progress=${b ? ((b as unknown as { progressv: number }).progressv ?? 0).toFixed(1) : '-'}`);
  }
}
console.log('FINAL:', world.tile(spot.x, spot.y)!.block.name, 'build:', world.build(spot.x, spot.y)?.block?.name ?? 'null',
  'node:', world.tile(spot.x + 4, spot.y)!.block.name, 'source:', world.tile(spot.x + 7, spot.y)!.block.name);
