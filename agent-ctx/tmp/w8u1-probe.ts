/**
 * W8-U1 probe — core sprite + starting units + weapon NaN (headless).
 * run: cd /home/z/my-project && bun agent-ctx/tmp/w8u1-probe.ts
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

const W = 1280, H = 720;
Core.graphics = { width: W, height: H, delta: 1 / 60, isPortrait() { return false; }, requestCursor(_c: string) { /* noop */ }, setCursor(_c: string) { /* noop */ } } as unknown as typeof Core.graphics;

// ── recording batch: captures Draw.rect calls ───────────────────────────────
interface RectCall { name: string; x: number; y: number; w?: number; h?: number; rot?: number; color: string }
const rectCalls: RectCall[] = [];
let curColor = 'ffffffff';
const batch = {
  gl: null, projection: new Float32Array(16), colorPacked: 0xffffffff,
  setProjection() { /* noop */ }, begin() { /* noop */ }, end() { /* noop */ },
  draw() { /* noop */ },
  quadRegion(region: { name?: string }, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
    const cx = (x1 + x2 + x3 + x4) / 4, cy = (y1 + y2 + y3 + y4) / 4;
    rectCalls.push({ name: String((region as { name?: string }).name ?? '?'), x: cx, y: cy, color: curColor });
  },
  quadTex() { /* noop */ },
  pushTransform() { /* noop */ }, popTransform() { /* noop */ },
  translate() { /* noop */ }, rotate() { /* noop */ }, scale() { /* noop */ },
  setPackedColor(c: number) { curColor = (c >>> 0).toString(16).padStart(8, '0'); },
  getPackedColor() { return 0xffffffff; },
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
renderer.camera.width = W; renderer.camera.height = H;
renderer.camera.update();

// ── load the real caldera map (same map the task enters) ────────────────────
const { world } = await import('/home/z/my-project/src/game/mindustry/world/world');
const { MapIO } = await import('/home/z/my-project/src/game/mindustry/io/mapio');
const { GameMap } = await import('/home/z/my-project/src/game/mindustry/maps/maps');
const bytes = new Uint8Array(readFileSync('/home/z/my-project/public/assets/maps/default/caldera.msav'));
const fi = {
  readBytes: async () => bytes,
  path: () => 'maps/default/caldera.msav',
  nameWithoutExtension: () => 'caldera',
  exists: () => true,
} as never;
const info = await MapIO.createMap(fi, false);
const gameMap = GameMap.fromInfo(info);
console.log('map:', gameMap.name(), gameMap.width, 'x', gameMap.height);

// ── game state like startGame() — reset BEFORE the world load (game.ts order) ─
const stateMod = await import('/home/z/my-project/src/game/mindustry/core/state');
const state = stateMod.state;
const State = stateMod.State;
const Gamemode = stateMod.Gamemode;
state.reset();
const rules = gameMap.applyRules(Gamemode.survival);

await MapIO.loadMap(fi, world.context);
console.log('world loaded:', world.width(), 'x', world.height());
state.rules = rules;
state.map = { name: gameMap.name(), tags: {}, width: gameMap.width, height: gameMap.height, spawns: gameMap.spawns, teams: gameMap.teams.size };
state.set(State.playing);

const { Vars } = await import('/home/z/my-project/src/game/mindustry/core/vars');
Vars.player.team = state.rules.defaultTeam;
console.log('\n=== PROBE 1: PLAYER CORES ===');
const cores = state.teams.playerCores();
console.log('playerCores:', cores.length);
const { Building } = await import('/home/z/my-project/src/game/mindustry/world/building');
for (const c of cores) {
  const b = c as unknown as { block: { name: string; teamRegion: string; region: string; size: number }; team: { name: string; color: { toString(): string }; hasPalette: boolean }; x: number; y: number; tile: { x: number; y: number; pos(): number } };
  console.log(`core @(${b.x},${b.y}) tile(${b.tile.x},${b.tile.y}) block=${b.block.name} size=${b.block.size} team=${b.team.name} teamColor=${b.team.color.toString()} hasPalette=${b.team.hasPalette}`);
  console.log(`  block.region='${b.block.region}' block.teamRegion='${b.block.teamRegion}'`);
  console.log(`  ctor=${c.constructor?.name} drawOverridden=${c.draw !== Building.prototype.draw}`);
}

// ── PROBE 2: atlas regions for the core ────────────────────────────────────
console.log('\n=== PROBE 2: CORE ATLAS REGIONS ===');
for (const n of ['core-shard', 'core-shard-team', 'core-shard-team-sharded', 'core-shard-team-crux', 'block-core-shard-full']) {
  const r = atlas.opt(n);
  console.log(`${n}: ${r === null ? 'MISSING' : `${r.width}x${r.height}`}`);
}

// ── PROBE 3: what the core actually DRAWS (behavior draw, current code) ────
console.log('\n=== PROBE 3: CORE DRAW CALLS (current code) ===');
const core = cores[0] as unknown as { draw(): void; x: number; y: number; block: { name: string } };
rectCalls.length = 0;
core.draw();
for (const c of rectCalls) console.log(`  rect name='${c.name}' @(${c.x},${c.y}) color=${c.color}`);
if (rectCalls.length === 0) console.log('  (nothing drawn)');

// ── PROBE 4: player unit spawn (control.begin → respawnAt) ──────────────────
console.log('\n=== PROBE 4: PLAYER UNIT SPAWN (control.begin) ===');
const { control } = await import('/home/z/my-project/src/game/mindustry/input/inputhandler');
const { Groups } = await import('/home/z/my-project/src/game/mindustry/entities/groups');
control.begin();
console.log('after control.begin(): Groups.unit.all =', Groups.unit.all.length);
const pu = control.playerUnit();
console.log('playerUnit():', pu === null ? 'NULL' : `${pu.type?.name} @(${Math.round(pu.x)},${Math.round(pu.y)}) added=${pu.added} dead=${pu.dead} valid=${pu.isValid()}`);
if (pu !== null) {
  console.log('  mounts:', pu.mounts.length, JSON.stringify(pu.mounts.map(m => ({ w: m.weapon.name, x: m.weapon.x, y: m.weapon.y, recoil: m.recoil, rot: m.rotation, baseRot: m.weapon.baseRotation, flip: m.weapon.flipSprite }))));
}

// ── PROBE 5: weapon NaN reproduction (unit.update → Weapon.update) ─────────
console.log('\n=== PROBE 5: WEAPON NaN REPRODUCTION ===');
if (pu !== null) {
  for (let i = 0; i < 5; i++) {
    Time.update(1 / 60);
    pu.update();
  }
  for (const m of pu.mounts) {
    console.log(`  mount ${m.weapon.name}: recoil=${m.recoil} rotation=${m.rotation} heat=${m.heat} warmup=${m.warmup}`);
  }
  const bad = pu.mounts.filter(m => !Number.isFinite(m.recoil) || !Number.isFinite(m.rotation));
  console.log('  NaN mounts:', bad.length);
}

// ── PROBE 6: what unitrenderer would draw for the player unit ──────────────
console.log('\n=== PROBE 6: UNIT DRAW CALLS (unitrenderer.drawUnit path) ===');
if (pu !== null) {
  console.log('  Groups.unit.all:', Groups.unit.all.length, Groups.unit.all.map(u => `${u.type?.name}(added=${u.added},dead=${u.dead},valid=${u.isValid()},fly=${u.isFlying()},elev=${u.elevation.toFixed(2)},x=${Math.round(u.x)},y=${Math.round(u.y)})`).join(' '));
  const fakeBatch2 = batch as unknown as Record<string, unknown>;
  fakeBatch2.draw = (r: { name?: string }, x: number, y: number, w: number, h: number, _ox: number, _oy: number, _rot: number) => {
    rectCalls.push({ name: String(r.name ?? '?'), x: x + w / 2, y: y + h / 2, w, h, color: curColor });
  };
  rectCalls.length = 0;
  const { unitrenderer } = await import('/home/z/my-project/src/game/mindustry/graphics/unitrenderer');
  // drawUnder + ground/flying pass for just this unit — use the public pass
  unitrenderer.drawUnder();
  if (pu.isFlying()) unitrenderer.drawFlying(); else unitrenderer.drawGround();
  const seen = new Map<string, number>();
  for (const c of rectCalls) seen.set(c.name, (seen.get(c.name) ?? 0) + 1);
  console.log('  regions drawn:', JSON.stringify([...seen.entries()]));
  const nanCalls = rectCalls.filter(c => !Number.isFinite(c.x) || !Number.isFinite(c.y));
  console.log('  non-finite rect centers:', nanCalls.length, nanCalls.slice(0, 4).map(c => `${c.name}@(${c.x},${c.y})`).join(' '));
  console.log('  all calls:', rectCalls.slice(0, 12).map(c => `${c.name}@(${Math.round(c.x)},${Math.round(c.y)})`).join(' '));
}

// ── PROBE 7: core block def stats (unitType) ───────────────────────────────
console.log('\n=== PROBE 7: CORE BLOCK STATS ===');
const coreBlock = (cores[0] as unknown as { block: unknown }).block as { unitType?: string | null };
console.log('core-shard block.unitType =', JSON.stringify(coreBlock.unitType));

// ── PROBE 8: drawBlocks pass over the core (renderer-level, current code) ──
console.log('\n=== PROBE 8: drawBlocks CORE DRAW (after fix) ===');
const cb = cores[0] as unknown as { x: number; y: number };
renderer.camera.position.set(cb.x, cb.y);
renderer.camera.width = 320; renderer.camera.height = 200;
renderer.camera.update();
const { blockrenderer } = await import('/home/z/my-project/src/game/mindustry/graphics/blockrenderer');
rectCalls.length = 0;
blockrenderer.processBlocks();
blockrenderer.drawBlocks();
const coreCalls = rectCalls.filter(c => c.name.startsWith('core-shard'));
console.log('core-shard* rect calls:', coreCalls.map(c => `${c.name}@(${Math.round(c.x)},${Math.round(c.y)})`).join(' '));
console.log('team-top drawn:', coreCalls.some(c => c.name.includes('-team')) ? 'YES' : 'NO');
const nanRects = rectCalls.filter(c => !Number.isFinite(c.x) || !Number.isFinite(c.y));
console.log('non-finite rects in block pass:', nanRects.length);
