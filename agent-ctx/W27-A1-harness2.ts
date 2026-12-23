/**
 * W27-A1 harness v2 — REAL map load (MapIO) + real placement + game loop.
 * Tests whether a laser-drill silently disappears on a real built-in map.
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

// fetch shim: serve /assets/* from the public dir on disk
const realFetch = globalThis.fetch;
(globalThis as unknown as { fetch: unknown }).fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.pathname : (url as Request).url;
  if (u.startsWith('/assets/')) {
    const local = '/home/z/my-project/public' + u;
    const f = Bun.file(local);
    if (await f.exists()) {
      const buf = await f.arrayBuffer();
      return new Response(buf, { status: 200 });
    }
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
import { BuildPlan } from '@/game/mindustry/input/inputhandler';
import { constructFinish } from '@/game/mindustry/world/blocks/buildblock';
import { Tile } from '@/game/mindustry/world/tile';
import { Fi } from '@/game/arc/files/fi';
import { MapIO } from '@/game/mindustry/io/mapio';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Block } from '@/game/mindustry/world/block';
import { Events, BlockDestroyEvent } from '@/game/mindustry/core/events';

const mapName = process.argv[2] ?? 'maps/serpulo/groundZero.msav';
console.log('loading map:', mapName);
await MapIO.loadMap(new Fi(mapName, "internal"), world.context);

state.set(State.playing);
state.rules.waves = false;      // keep enemies out of the loop for now
state.rules.fog = false;
state.rules.infiniteResources = true;
state.rules.editor = false;

console.log('map size:', world.width(), world.height(), 'buildings:', world.builds().length);
console.log('after load: isPaused=', state.isPaused, 'isEditor=', state.isEditor, 'isPlaying=', state.is(State.playing), 'infinite=', state.rules.infiniteResources);
state.set(State.playing);

// ---------------------------------------------------------------------------
// instrumentation
// ---------------------------------------------------------------------------
const drillTiles = new Set<string>();
const origSetBlock = Tile.prototype.setBlock;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Tile.prototype as any).setBlock = function (type: Block, ...rest: unknown[]) {
  const res = origSetBlock.call(this, type, ...rest);
  if (drillTiles.has(`${this.x},${this.y}`) && (type.name === 'air' || type.id === 0)) {
    console.error(`!!! DRILL TILE (${this.x},${this.y}) -> AIR at time=${Time.time.toFixed(0)}`);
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
Events.on(BlockDestroyEvent, () => {
  const e = arguments[0] as { build?: { block?: { name: string } }, tile?: { build?: { block?: { name: string } } } };
  console.log('>> BlockDestroyEvent:', e.build?.block?.name ?? e.tile?.build?.block?.name ?? '?');
});

// ---------------------------------------------------------------------------
// find an empty spot near map center with mineable ore (3x3)
// ---------------------------------------------------------------------------
const laserDrill = Blocks.laserDrill;
const powerSource = content.getByName<Block>(ContentType.block, 'power-source');
const powerNode = Blocks.powerNode;

const r0 = state.rules as unknown as { limitMapArea?: boolean; limitX?: number; limitY?: number; limitWidth?: number; limitHeight?: number };
const cx = r0.limitMapArea ? Math.trunc((r0.limitX ?? 0) + (r0.limitWidth ?? 200) / 2) : Math.trunc(world.width() / 2);
const cy = r0.limitMapArea ? Math.trunc((r0.limitY ?? 0) + (r0.limitHeight ?? 200) / 2) : Math.trunc(world.height() / 2);
let spot: { x: number; y: number } | null = null;
outer:
for (let r = 0; r < 40; r += 3) {
  for (let dy = -r; dy <= r; dy += 3) {
    for (let dx = -r; dx <= r; dx += 3) {
      const x = cx + dx, y = cy + dy;
      const t = world.tile(x, y);
      if (t == null) continue;
      // 3x3 free (ore stamped afterwards)
      let free = true;
      for (let ox = -1; ox <= 1 && free; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const tt = world.tile(x + ox, y + oy);
          if (tt == null || !tt.block.isAir()) { free = false; break; }
        }
      }
      if (free) { spot = { x, y }; break outer; }
    }
  }
}
if (spot === null) { console.error('no free ore spot found'); process.exit(1); }
console.log('spot:', spot.x, spot.y, 'floor:', world.tile(spot.x, spot.y)!.floor.name);
// stamp copper ore so the drill has something to mine
for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
  const tt = world.tile(spot.x + ox, spot.y + oy);
  if (tt != null && tt.overlay.name === 'air') tt.setOverlay(Blocks.oreCopper);
}

const place = (block: Block, x: number, y: number): void => {
  constructFinish(new BuildPlan(x, y, 0, block), Team.sharded);
};

place(laserDrill, spot.x, spot.y);
for (const t of world.tile(spot.x, spot.y)!.getLinkedTilesAs(laserDrill, [])) drillTiles.add(`${t.x},${t.y}`);
const drillBuild = world.build(spot.x, spot.y);
console.log('drill:', drillBuild?.block?.name, 'dominantItem:', (drillBuild as unknown as { dominantItem?: { name: string } | null } | null)?.dominantItem?.name ?? 'null');

place(powerNode, spot.x + 4, spot.y);
place(powerSource, spot.x + 7, spot.y);
console.log('node links:', JSON.stringify((world.build(spot.x + 4, spot.y)?.power?.links ?? []).map((p: number) => world.build(p)?.block?.name)));

// ---------------------------------------------------------------------------
// run the loop ~20s
// ---------------------------------------------------------------------------
let prev = world.tile(spot.x, spot.y)!.block.name;
for (let tick = 0; tick < 1200; tick++) {
  Time.update();
  logic.update();
  const b = world.build(spot.x, spot.y);
  if (tick % 120 === 0) {
    console.log(`t=${tick} block=${world.tile(spot.x, spot.y)!.block.name} eff=${b ? (b as unknown as { efficiency: number }).efficiency.toFixed(2) : '-'} status=${b?.power?.status?.toFixed(2) ?? '-'} progress=${b ? ((b as unknown as { progressv: number }).progressv ?? 0).toFixed(1) : '-'}`);
  }
  const now = world.tile(spot.x, spot.y)!.block.name;
  if (now !== prev) {
    console.error(`!!! BLOCK CHANGED at tick ${tick}: ${prev} -> ${now}`);
    prev = now;
  }
}
console.log('FINAL:', world.tile(spot.x, spot.y)!.block.name, 'build:', world.build(spot.x, spot.y)?.block?.name ?? 'null');
