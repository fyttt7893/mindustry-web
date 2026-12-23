/**
 * W8-D probe — world data + terrain cache for wasteland.msav.
 * run: cd /home/z/my-project && bun agent-ctx/tmp/w8d-probe.ts
 */
process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });

import { readFileSync } from 'node:fs';
await import('/home/z/my-project/src/game/mindustry/input/inputhandler');

import { Core } from '/home/z/my-project/src/game/core';
import { parseAatls, TextureAtlas } from '/home/z/my-project/src/game/arc/graphics/region';
import type { AtlasRegion } from '/home/z/my-project/src/game/arc/graphics/region';
import type { Texture } from '/home/z/my-project/src/game/arc/graphics/texture';
import { Draw } from '/home/z/my-project/src/game/arc/graphics/batch';
import { Time } from '/home/z/my-project/src/game/arc/util/time';
import { Color } from '/home/z/my-project/src/game/arc/graphics/color';

// ── fake atlas: REAL sprites.aatls metadata + fake textures ────────────────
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

const W = 960, H = 540;
Core.graphics = { width: W, height: H, delta: 1 / 60, isPortrait() { return false; }, requestCursor(_c: string) { /* noop */ }, setCursor(_c: string) { /* noop */ } } as unknown as typeof Core.graphics;

// ── null batch ──────────────────────────────────────────────────────────────
const batch = {
  gl: null, projection: new Float32Array(16), colorPacked: 0xffffffff,
  setProjection() { /* noop */ }, begin() { /* noop */ }, end() { /* noop */ },
  draw() { /* noop */ }, quadRegion() { /* noop */ }, quadTex() { /* noop */ },
  pushTransform() { /* noop */ }, popTransform() { /* noop */ },
  translate() { /* noop */ }, rotate() { /* noop */ }, scale() { /* noop */ },
  setPackedColor() { /* noop */ }, getPackedColor() { return 0xffffffff; },
  getAlpha() { return 1; },
  setPackedMixColor() {}, getPackedMixColor() { return 0; }, setMixCol() {}, z() {}, flush() {},
};
Draw.setBatch(batch as unknown as Parameters<typeof Draw.setBatch>[0]);

// ── fonts ───────────────────────────────────────────────────────────────────
import type { Font } from '/home/z/my-project/src/game/arc/graphics/font';
const makeFont = (): Font => ({
  data: { scaleX: 1, scaleY: 1, descent: 4, setScale() { /* noop */ }, getGlyph: () => null, setGlyph() { /* noop */ } },
  lineHeight: 20, capHeight: 16, descent: 4, color: Color.white.cpy(),
  getWidth(s: string) { return s.length * 10; },
  ensureGlyphs() { /* noop */ },
  draw() { /* noop */ },
} as unknown as Font);
Core.fonts = new Map([['default', makeFont()], ['outline', makeFont()], ['icon', makeFont()], ['monospace', makeFont()], ['iconLarge', makeFont()], ['logic', makeFont()]]);

// ── bundles ─────────────────────────────────────────────────────────────────
const { loadBundles } = await import('/home/z/my-project/src/game/mindustry/core/bundles');
await loadBundles('en', {
  async fetchText(path) {
    try { return readFileSync(`/home/z/my-project/public/assets/${path}`, 'utf-8'); } catch { return null; }
  },
  async listBundles() { return []; },
});

// ── content boot ────────────────────────────────────────────────────────────
const { Items } = await import('/home/z/my-project/src/game/mindustry/content/items');
const { StatusEffects } = await import('/home/z/my-project/src/game/mindustry/content/statuses');
const { Liquids } = await import('/home/z/my-project/src/game/mindustry/content/liquids');
const { Bullets } = await import('/home/z/my-project/src/game/mindustry/entities/bullets');
const { UnitTypes } = await import('/home/z/my-project/src/game/mindustry/content/units');
const { Blocks } = await import('/home/z/my-project/src/game/mindustry/content/blocks');
const { Weathers } = await import('/home/z/my-project/src/game/mindustry/content/weathers');
const { Planets, SectorPresets } = await import('/home/z/my-project/src/game/mindustry/content/planets');
const { applyBlockBehaviors } = await import('/home/z/my-project/src/game/mindustry/world/blocks/apply');
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load(); Blocks.load();
Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();

const { settings } = await import('/home/z/my-project/src/game/arc/settings');
Core.settings = settings as unknown as typeof Core.settings;
Time.update(1 / 60);

const { renderer } = await import('/home/z/my-project/src/game/mindustry/graphics/renderer');
renderer.initGL(null);
renderer.camera.position.set(0, 0);
renderer.camera.width = 320; renderer.camera.height = 200;
renderer.camera.update();

// ── load the real wasteland map ─────────────────────────────────────────────
const { world } = await import('/home/z/my-project/src/game/mindustry/world/world');
const { MapIO } = await import('/home/z/my-project/src/game/mindustry/io/mapio');
const { GameMap } = await import('/home/z/my-project/src/game/mindustry/maps/maps');
const bytes = new Uint8Array(readFileSync('/home/z/my-project/public/assets/maps/default/wasteland.msav'));
const fi = {
  readBytes: async () => bytes,
  path: () => 'maps/default/wasteland.msav',
  nameWithoutExtension: () => 'wasteland',
  exists: () => true,
} as never;
const info = await MapIO.createMap(fi, false);
const gameMap = GameMap.fromInfo(info);
console.log('map:', gameMap.name(), gameMap.width, 'x', gameMap.height);

await MapIO.loadMap(fi, world.context);
console.log('world loaded:', world.width(), 'x', world.height());

// ── game state like startGame() ─────────────────────────────────────────────
const stateMod = await import('/home/z/my-project/src/game/mindustry/core/state');
const state = stateMod.state;
const State = stateMod.State;
const Gamemode = stateMod.Gamemode;
state.reset();
const rules = gameMap.applyRules(Gamemode.survival);
state.rules = rules;
state.map = { name: gameMap.name(), tags: {}, width: gameMap.width, height: gameMap.height, spawns: gameMap.spawns, teams: gameMap.teams.size };
state.set(State.playing);

const { Vars } = await import('/home/z/my-project/src/game/mindustry/core/vars');
Vars.player.team = state.rules.defaultTeam;

// ── PROBE 1: world tile statistics ─────────────────────────────────────────
const { Tile } = await import('/home/z/my-project/src/game/mindustry/world/tile');
const overlayCount = new Map<string, number>();
const floorCount = new Map<string, number>();
const blockCount = new Map<string, number>();
let total = 0;
for (let x = 0; x < world.width(); x++) {
  for (let y = 0; y < world.height(); y++) {
    const t = world.tile(x, y)!;
    total++;
    const ov = t.overlay.name; if (ov !== 'air') overlayCount.set(ov, (overlayCount.get(ov) ?? 0) + 1);
    const fl = t.floor.name; floorCount.set(fl, (floorCount.get(fl) ?? 0) + 1);
    const bl = t.block.name; if (bl !== 'air') blockCount.set(bl, (blockCount.get(bl) ?? 0) + 1);
  }
}
console.log('\n=== WORLD TILE STATS (total ' + total + ') ===');
console.log('overlays:', JSON.stringify([...overlayCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)));
console.log('floors  :', JSON.stringify([...floorCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)));
console.log('blocks  :', JSON.stringify([...blockCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)));

// ── PROBE 2: ore/water block definitions ────────────────────────────────────
const B = Blocks;
const { OreBlock } = await import('/home/z/my-project/src/game/mindustry/content/blocks-def');
const oreDef = (n: string, b: unknown) => {
  const o = b as { name: string; variants: number; cacheLayer: unknown; itemDrop?: { name: string } | null; wallOre?: boolean };
  console.log(`${n}: variants=${o.variants} cacheLayer=${String(o.cacheLayer)} instanceofOreBlock=${b instanceof OreBlock} itemDrop=${o.itemDrop?.name ?? 'NONE'} wallOre=${o.wallOre}`);
};
console.log('\n=== ORE / WATER DEFINITIONS ===');
oreDef('oreCopper', B.oreCopper);
oreDef('oreLead', B.oreLead);
oreDef('oreCoal', B.oreCoal);
oreDef('oreTitanium', B.oreTitanium);
oreDef('oreThorium', B.oreThorium);
const wdef = (n: string, b: unknown) => {
  const o = b as { name: string; variants: number; isLiquid?: boolean; cacheLayer: unknown; status?: string };
  console.log(`${n}: variants=${o.variants} isLiquid=${o.isLiquid} cacheLayer=${String(o.cacheLayer)}`);
};
wdef('water', B.water);
wdef('deepwater', B.deepwater);
wdef('sandWater', B.sandWater);
wdef('taintedWater', B.taintedWater);
wdef('darksandWater', B.darksandWater);
wdef('stone', B.stone);
wdef('sand', B.sand);
wdef('darksand', B.darksand);

// ── PROBE 3: atlas region availability ─────────────────────────────────────
console.log('\n=== ATLAS REGIONS ===');
for (const n of ['ore-copper1', 'ore-copper2', 'ore-copper3', 'ore-lead1', 'ore-lead2', 'ore-lead3',
  'water1', 'water2', 'water3', 'deepwater1', 'sand-water1', 'darksand-water1', 'stone1', 'stone2', 'stone3',
  'sand-floor1', 'darksand1', 'stone-edge', 'sand-floor-edge', 'darksand-edge']) {
  const r = atlas.opt(n);
  console.log(`${n}: ${r === null ? 'MISSING' : `${r.width}x${r.height}`}`);
}

// ── PROBE 4: terrain cache — which region names get cached ─────────────────
const { blockrenderer } = await import('/home/z/my-project/src/game/mindustry/graphics/blockrenderer');
blockrenderer.debugRecordNames = true;
blockrenderer.floor.reload();
blockrenderer.debugRecordNames = false;
const { CacheLayer } = await import('/home/z/my-project/src/game/mindustry/world/block');

// aggregate per layer
const layerNames = new Map<string, Map<string, number>>();
const chunksX = Math.ceil(world.width() / 30), chunksY = Math.ceil(world.height() / 30);
for (let cx = 0; cx < chunksX; cx++) {
  for (let cy = 0; cy < chunksY; cy++) {
    for (const layer of [CacheLayer.water, CacheLayer.mud, CacheLayer.tar, CacheLayer.slag, CacheLayer.arkycite, CacheLayer.cryofluid, CacheLayer.space, CacheLayer.normal, CacheLayer.walls]) {
      const mesh = blockrenderer.floor.chunkMesh(cx, cy, layer);
      if (mesh == null || mesh.debugNames == null) continue;
      const key = String(layer);
      let m = layerNames.get(key); if (!m) { m = new Map(); layerNames.set(key, m); }
      for (const n of mesh.debugNames) m.set(n, (m.get(n) ?? 0) + 1);
    }
  }
}
console.log('\n=== TERRAIN CACHE REGIONS (all chunks) ===');
for (const [layer, m] of layerNames) {
  const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]);
  const oreTotal = sorted.filter(([n]) => n.startsWith('ore-')).reduce((s, [, c]) => s + c, 0);
  console.log(`layer ${layer}: quads=${sorted.reduce((s, [, c]) => s + c, 0)} distinct=${sorted.length} oreQuads=${oreTotal}`);
  console.log('  top:', JSON.stringify(sorted.slice(0, 8)));
  const ores = sorted.filter(([n]) => n.startsWith('ore-')).slice(0, 6);
  if (ores.length) console.log('  ores:', JSON.stringify(ores));
}

console.log('\nquadsTotal:', blockrenderer.floor.quadsTotal);
