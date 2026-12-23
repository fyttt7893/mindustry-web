/**
 * W27-A2 drill-survive harness v2 — FULL-FIDELITY repro of "powered drill
 * silently vanishes ~15 s after power node/source placed" (W26-B Issue 1).
 *
 * Run: cd /home/z/my-project && bun agent-ctx/w27a2-drill-survive.ts
 *
 * v1 (plain logic tick, drill fills+idles) did NOT reproduce. v2 adds every
 * real-game system the master's repro missed:
 *  - logic.beginRun (player unit spawn, loadout, wave timer — not state.set)
 *  - per-frame input.update() + control.update() + logic.update() + updatePhysics()
 *  - blockrenderer.draw() every frame (no-op recording batch, w76 pattern)
 *  - an infinite item sink (core shard adjacent to the drill) so the drill
 *    keeps MINING + offloading forever instead of idling full
 *  - drill on ore + power source + power node via real constructFinish
 *    (placed() → PowerNode autolink)
 *  - Tile.setBlock / Tile.remove / Building.killed stack tracers
 */
process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });
const store = new Map<string, string>();
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: unknown) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

import { readFileSync } from 'node:fs';

// module-graph eval order: units-first (bun TDZ workaround)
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

import { Core } from '@/game/core';
import { parseAatls, TextureAtlas } from '@/game/arc/graphics/region';
import type { AtlasRegion } from '@/game/arc/graphics/region';
import type { Texture } from '@/game/arc/graphics/texture';
import { Draw } from '@/game/arc/graphics/batch';
import { Time } from '@/game/arc/util/time';
import { Color } from '@/game/arc/graphics/color';

Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();
console.log('[boot] content + behaviors loaded');

// ── fake atlas: REAL sprites.aatls metadata + fake textures (w76 pattern) ──
const parsed = parseAatls(new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls')));
const atlas = new TextureAtlas();
const pageTex: Record<number, Texture> = {};
for (let i = 0; i < parsed.pages.length; i++) {
  const p = parsed.pages[i]!;
  pageTex[i] = { width: p.width, height: p.height, glTexture: null } as unknown as Texture;
}
for (const r of parsed.regions as AtlasRegion[]) {
  const t = r as AtlasRegion & { _page: number; _left: number; _top: number };
  r.texture = pageTex[t._page] ?? pageTex[0]!;
  const x = t._left, y = t._top;
  r.setRegion(x, y, r.packedWidth, r.packedHeight);
  const inv = 1 / r.texture.width, invH = 1 / r.texture.height;
  r.u = x * inv; r.u2 = (x + r.packedWidth) * inv;
  r.v = 1 - (y + r.packedHeight) * invH; r.v2 = 1 - y * invH;
  atlas.regions.push(r);
  (atlas as unknown as { regionmap: Map<string, AtlasRegion> }).regionmap.set(r.name, r);
}
Core.atlas = atlas as unknown as typeof Core.atlas;
Core.graphics = { width: 1280, height: 800, delta: 1 / 60, isPortrait() { return false; }, requestCursor(_c: string) {}, setCursor(_c: string) {} } as unknown as typeof Core.graphics;

const { settings } = await import('@/game/arc/settings');
Core.settings = settings as unknown as typeof Core.settings;

const { loadBundles } = await import('@/game/mindustry/core/bundles');
await loadBundles('en', {
  async fetchText(path) {
    try { return readFileSync(`/home/z/my-project/public/assets/${path}`, 'utf-8'); } catch { return null; }
  },
  async listBundles() { return []; },
});

// ── no-op batch (w76 pattern, without recording) ───────────────────────────
let curColor = 0xffffffff;
const noop = (): void => {};
const batch = {
  gl: null, projection: new Float32Array(16), colorPacked: 0xffffffff,
  setProjection: noop, begin: noop, end: noop, flush: noop,
  draw: noop, quadRegion: noop, quadTex: noop,
  pushTransform: noop, popTransform: noop, translate: noop, rotate: noop, scale: noop,
  setColor: noop, setColorf: noop,
  setAlpha: noop,
  setPackedColor(p: number) { curColor = p >>> 0; }, getPackedColor() { return curColor; },
  getAlpha() { return ((curColor >>> 24) & 0xff) / 255; },
  setPackedMixColor: noop, getPackedMixColor() { return 0; }, setMixCol: noop, z: noop,
};
Draw.setBatch(batch as unknown as Parameters<typeof Draw.setBatch>[0]);

// ── fake fonts ────────────────────────────────────────────────────────────
import type { Font } from '@/game/arc/graphics/font';
const makeFont = (): Font => ({
  data: { scaleX: 1, scaleY: 1, descent: 4, setScale() {}, getGlyph: () => null, setGlyph() {} },
  lineHeight: 20, capHeight: 16, descent: 4, color: Color.white.cpy(),
  getWidth(s: string) { return s.length * 10; }, ensureGlyphs() {},
  draw() {},
} as unknown as Font);
Core.fonts = new Map([['default', makeFont()], ['outline', makeFont()], ['icon', makeFont()], ['monospace', makeFont()], ['iconLarge', makeFont()], ['logic', makeFont()]]);

// ── load the real wasteland map ────────────────────────────────────────────
import { world } from '@/game/mindustry/world/world';
import { MapIO } from '@/game/mindustry/io/mapio';
import { GameMap } from '@/game/mindustry/maps/maps';
import { state, Gamemode } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { logic } from '@/game/mindustry/game/logic';
import { control } from '@/game/mindustry/input/inputhandler';
import { BuildPlan } from '@/game/mindustry/input/inputhandler';
import { constructFinish } from '@/game/mindustry/world/blocks/buildblock';
import { Tile } from '@/game/mindustry/world/tile';
import { Building } from '@/game/mindustry/world/building';
import { Events, TilePreChangeEvent, TileChangeEvent, BlockDestroyEvent, BlockBuildEndEvent } from '@/game/mindustry/core/events';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { blockrenderer } from '@/game/mindustry/graphics/blockrenderer';
import { updatePhysics } from '@/game/mindustry/entities/physics';

const bytes = new Uint8Array(readFileSync('/home/z/my-project/public/assets/maps/default/wasteland.msav'));
const fi = {
  readBytes: async () => bytes,
  path: () => 'maps/default/wasteland.msav',
  nameWithoutExtension: () => 'wasteland',
  exists: () => true,
} as never;
const info = await MapIO.createMap(fi, false);
const gameMap = GameMap.fromInfo(info);
console.log('[boot] map:', gameMap.name(), gameMap.width, 'x', gameMap.height);
await MapIO.loadMap(fi, world.context);
console.log('[boot] world loaded:', world.width(), 'x', world.height());

// real game start: beginRun → play + control.begin (player unit + loadout)
const rules = gameMap.applyRules(Gamemode.survival);
state.reset();
logic.beginRun(null, rules);
console.log('[boot] beginRun done; player team =', Vars.player.team.name,
  'player unit =', Vars.player.unit !== null ? 'spawned' : 'null',
  'isGame =', state.isGame);

const team = state.rules.defaultTeam;

// camera over the drill area (blockrenderer needs it)
renderer.initGL(null);
renderer.camera.position.set(198 * 8 + 4, 2 * 8 + 4);
renderer.camera.width = 320; renderer.camera.height = 200;
renderer.camera.update();

// ── tracer patches ─────────────────────────────────────────────────────────
const watched = new Set<number>();
let watching = false;
function nearWatched(x: number, y: number): boolean {
  if (!watching) return false;
  for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) {
    if (watched.has((x + dx) + (y + dy) * world.tiles.width)) return true;
  }
  return false;
}
const origSetBlock = Tile.prototype.setBlock;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Tile.prototype as any).setBlock = function (this: InstanceType<typeof Tile>, type: { name?: string } | null, ...rest: unknown[]) {
  if (nearWatched(this.x, this.y)) {
    console.log(`\n[TRACE] Tile.setBlock(${type?.name}) @ ${this.x},${this.y} @t=${Time.time.toFixed(0)} (prev=${this.block.name})`);
    console.log(new Error('trace').stack?.split('\n').slice(1, 10).join('\n'));
  }
  return origSetBlock.call(this, type, ...rest);
};
const origRemove = Tile.prototype.remove;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Tile.prototype as any).remove = function (this: InstanceType<typeof Tile>) {
  if (nearWatched(this.x, this.y)) {
    console.log(`\n[TRACE] Tile.remove() @ ${this.x},${this.y} @t=${Time.time.toFixed(0)} (block=${this.block.name})`);
    console.log(new Error('trace').stack?.split('\n').slice(1, 10).join('\n'));
  }
  return origRemove.call(this);
};
const origKilled = Building.prototype.killed;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Building.prototype as any).killed = function (this: Building) {
  if (nearWatched(this.tile?.x ?? -999, this.tile?.y ?? -999)) {
    console.log(`\n[TRACE] Building.killed() @ ${this.tile?.x},${this.tile?.y} block=${this.block?.name} health=${this.health.toFixed(0)} @t=${Time.time.toFixed(0)}`);
    console.log(new Error('trace').stack?.split('\n').slice(1, 10).join('\n'));
  }
  return origKilled.call(this);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
Events.on(TilePreChangeEvent, (e: any) => {
  const t = e.tile;
  if (t && nearWatched(t.x, t.y)) console.log(`[EVENT] TilePreChange @ ${t.x},${t.y} block=${t.block.name} @t=${Time.time.toFixed(0)}`);
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
Events.on(TileChangeEvent, (e: any) => {
  const t = e.tile;
  if (t && nearWatched(t.x, t.y)) console.log(`[EVENT] TileChange @ ${t.x},${t.y} block=${t.block.name} @t=${Time.time.toFixed(0)}`);
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
Events.on(BlockDestroyEvent, (e: any) => {
  const t = e.tile;
  if (t && nearWatched(t.x, t.y)) console.log(`[EVENT] BlockDestroy @ ${t.x},${t.y} block=${t.block.name} @t=${Time.time.toFixed(0)}`);
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
Events.on(BlockBuildEndEvent, (e: any) => {
  const t = e.tile;
  if (t && nearWatched(t.x, t.y)) console.log(`[EVENT] BlockBuildEnd @ ${t.x},${t.y} block=${t.block.name} breaking=${e.breaking} @t=${Time.time.toFixed(0)}`);
});

// ── find a 3x3 copper patch away from map edges ───────────────────────────
let drillX = -1, drillY = -1;
outer: for (let y = 4; y < world.height() - 4; y++) {
  for (let x = 4; x < world.width() - 4; x++) {
    let ok = true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const t = world.tile(x + dx, y + dy);
      if (t === null || t.drop()?.name !== 'copper') { ok = false; }
    }
    if (ok) { drillX = x; drillY = y; break outer; }
  }
}
if (drillX < 0) { console.log('NO copper patch — abort'); process.exit(1); }
console.log(`[place] copper patch center: ${drillX},${drillY}`);

// ── placement via the REAL constructFinish path ────────────────────────────
function finish(block: unknown, x: number, y: number, rot = 0): void {
  if (block == null) { console.log('NULL BLOCK', x, y); process.exit(1); }
  const plan = new BuildPlan(x, y, rot, block as never);
  constructFinish(plan, team);
}

// core shard adjacent to the drill = infinite item sink (real-game flow)
finish(Blocks.coreShard, drillX + 3, drillY);
// drill
finish(Blocks.laserDrill, drillX, drillY);
// power source + node (autolink on placed())
finish(Blocks.powerSource, drillX - 4, drillY);
finish(Blocks.powerNode, drillX - 2, drillY + 2);

const drillTile = world.tile(drillX, drillY)!;
const drillBuild0 = drillTile.build!;
const nodeTile = world.tile(drillX - 2, drillY + 2)!;
console.log('[place] drill:', drillTile.block.name, 'dom=', (drillBuild0 as unknown as { dominantItem?: { name: string } }).dominantItem?.name,
  '| node links:', (nodeTile.build!.power?.links ?? []).length,
  '| core items exist:', (world.tile(drillX + 3, drillY)!.build as unknown as { items?: { total: number } }).items?.total);

for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
  watched.add((drillX + dx) + (drillY + dy) * world.tiles.width);
}
watching = true;

// re-bind the player unit to the fresh core (real games have a player unit)
control.begin();
console.log('[boot] player unit after re-begin:', Vars.player.unit !== null ? 'spawned' : 'null');

// ── main loop: input + control + logic + physics + renderer draw ──────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drillState(): string {
  const t = world.tile(drillX, drillY);
  if (t === null) return 'NULL';
  const b = t.build as (null | (Building & { power?: { status: number } | null; efficiency: number; items: { total: number } | null; dominantItem: { name: string } | null; progressv?: number }));
  return `block=${t.block.name} power=${b?.power?.status.toFixed(2) ?? '-'} eff=${b?.efficiency.toFixed(2) ?? '-'} items=${b?.items?.total ?? '-'} prog=${b?.progressv?.toFixed(0) ?? '-'}`;
}

console.log('\n=== 60 s full loop ===');
const TICKS = 60 * 60;
let drillGoneAt = -1;
let lastErr = '';
for (let i = 0; i < TICKS; i++) {
  Time.update(1 / 60);
  try { control.update(); } catch (e) { const m = (e as Error).message; if (m !== lastErr) { lastErr = m; console.log('[control.update threw]:', m); } }
  try { logic.update(); } catch (e) { const m = (e as Error).message; if (m !== lastErr) { lastErr = m; console.log('[logic.update threw]:', m); } break; }
  try { updatePhysics(); } catch (e) { const m = (e as Error).message; if (m !== lastErr) { lastErr = m; console.log('[physics threw]:', m); } }
  try { blockrenderer.draw(); } catch (e) { const m = (e as Error).message; if (m !== lastErr) { lastErr = m; console.log('[blockrenderer.draw threw]:', m); } }

  if (i % 30 === 0) {
    const t = world.tile(drillX, drillY)!;
    if (t.build === null || t.block.name !== 'laser-drill') {
      if (drillGoneAt < 0) { drillGoneAt = i; console.log(`\n!!! DRILL GONE @ t=${(i / 60).toFixed(1)}s: ${drillState()}`); }
    } else if (drillGoneAt < 0) {
      console.log(`t=${(i / 60).toFixed(0)}s  ${drillState()}`);
    }
  }
  if (drillGoneAt >= 0 && i - drillGoneAt > 120) break;
}

console.log('\n=== FINAL ===');
console.log('drill:', drillState());
const finalTile = world.tile(drillX, drillY)!;
console.log(drillGoneAt < 0 && finalTile.block.name === 'laser-drill'
  ? 'RESULT: drill SURVIVED 60 s (no repro this run)'
  : `RESULT: drill VANISHED @ ${(drillGoneAt / 60).toFixed(1)}s — REPRODUCED`);
