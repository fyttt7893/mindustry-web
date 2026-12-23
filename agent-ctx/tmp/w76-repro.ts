/**
 * W7-6 repro — find what paints the beige void beyond the map edge.
 * run: cd /home/z/my-project && bun agent-ctx/tmp/w76-repro.ts
 *
 * Boots real content + real atlas metadata headless, loads the real
 * wasteland.msav, positions the camera like the evidence screenshot
 * (map right edge at screen x≈850 of 1280 → view extends past the map),
 * then runs the world pass with a RECORDING batch and dumps every quad
 * that reaches beyond the map's right edge (world x > 2400).
 */
process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });

import { readFileSync } from 'node:fs';
await import('/home/z/my-project/src/game/mindustry/input/inputhandler');

import { Core } from '/home/z/my-project/src/game/core';
import { parseAatls, TextureAtlas } from '/home/z/my-project/src/game/arc/graphics/region';
import type { AtlasRegion } from '/home/z/my-project/src/game/arc/graphics/region';
import type { Texture } from '/home/z/my-project/src/game/arc/graphics/texture';
import { TextureRegion } from '/home/z/my-project/src/game/arc/graphics/region';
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

const W = 1280, H = 800;
Core.graphics = { width: W, height: H, delta: 1 / 60, isPortrait() { return false; }, requestCursor(_c: string) { /* noop */ }, setCursor(_c: string) { /* noop */ } } as unknown as typeof Core.graphics;

// ── recording batch ─────────────────────────────────────────────────────────
let curColor = 0xffffffff;
interface Rec { name: string; x: number; y: number; w: number; h: number; color: number; phase: string }
const quads: Rec[] = [];
let phase = 'boot';
const batch = {
  gl: null, projection: new Float32Array(16), colorPacked: 0xffffffff,
  setProjection() { /* noop */ },
  begin() { /* noop */ },
  end() { /* noop */ },
  draw(r: TextureRegion, x: number, y: number, w?: number, h?: number) {
    quads.push({ name: (r as unknown as { name?: string }).name ?? '<anon>', x, y, w: w ?? 0, h: h ?? 0, color: curColor, phase });
  },
  quadRegion(r: TextureRegion, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
    const xs = [x1, x2, x3, x4], ys = [y1, y2, y3, y4];
    quads.push({ name: (r as unknown as { name?: string }).name ?? '<anon>', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), color: curColor, phase });
  },
  quadTex(_t: Texture) { /* noop */ },
  pushTransform() { /* noop */ },
  popTransform() { /* noop */ },
  translate(_x: number, _y: number) { /* noop */ },
  rotate(_r: number) { /* noop */ },
  scale(_x: number, _y: number) { /* noop */ },
  setPackedColor(p: number) { curColor = p >>> 0; },
  getPackedColor() { return curColor; },
  getAlpha() { return ((curColor >>> 24) & 0xff) / 255; },
  setPackedMixColor(_p: number) {}, getPackedMixColor() { return 0; }, setMixCol(_c: unknown, _a: number) {}, z(_z: number) {}, flush() {},
};
Draw.setBatch(batch as unknown as Parameters<typeof Draw.setBatch>[0]);

// ── recording fonts ─────────────────────────────────────────────────────────
import type { Font } from '/home/z/my-project/src/game/arc/graphics/font';
const makeFont = (): Font => ({
  data: { scaleX: 1, scaleY: 1, descent: 4, setScale(_x: number, _y: number) { /* noop */ }, getGlyph: () => null, setGlyph() { /* noop */ } },
  lineHeight: 20, capHeight: 16, descent: 4, color: Color.white.cpy(),
  getWidth(s: string) { return s.length * 10; },
  ensureGlyphs(_s: string) { /* noop */ },
  draw(_text: string, _x: number, _y: number, _c?: unknown, _a?: number) { /* record nothing */ },
} as unknown as Font);
Core.fonts = new Map([['default', makeFont()], ['outline', makeFont()], ['icon', makeFont()], ['monospace', makeFont()], ['iconLarge', makeFont()], ['logic', makeFont()]]);

// ── real bundles ────────────────────────────────────────────────────────────
const { loadBundles } = await import('/home/z/my-project/src/game/mindustry/core/bundles');
await loadBundles('en', {
  async fetchText(path) {
    try {
      return readFileSync(`/home/z/my-project/public/assets/${path}`, 'utf-8');
    } catch {
      return null;
    }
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

const { Styles } = await import('/home/z/my-project/src/game/mindustry/ui/styles');
Styles.load();

// real settings store (Core.settings — soundctl/dialogs read it)
const { settings } = await import('/home/z/my-project/src/game/arc/settings');
Core.settings = settings as unknown as typeof Core.settings;

Time.update(1 / 60);

// ── renderer headless init ──────────────────────────────────────────────────
const { renderer } = await import('/home/z/my-project/src/game/mindustry/graphics/renderer');
renderer.initGL(null);
renderer.camera.position.set(2347.5, 400);   // evidence view: map edge at screen x≈850/1280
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
console.log('map:', gameMap.name(), gameMap.width, 'x', gameMap.height, 'tags:', [...gameMap.tags.keys()].join(','));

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
state.map = { name: gameMap.name(), tags: Object.fromEntries(gameMap.tags), width: gameMap.width, height: gameMap.height, spawns: gameMap.spawns, teams: gameMap.teams.size };
state.set(State.playing);
console.log('borderDarkness:', (state.rules as { borderDarkness?: boolean }).borderDarkness);

const { Vars } = await import('/home/z/my-project/src/game/mindustry/core/vars');
Vars.player.team = state.rules.defaultTeam;
renderer.camera.position.set(2347.5, 400);
renderer.camera.width = 320; renderer.camera.height = 200;
renderer.camera.update();

// ── WORLD PASS (recording) ──────────────────────────────────────────────────
const { blockrenderer } = await import('/home/z/my-project/src/game/mindustry/graphics/blockrenderer');
const { CacheLayer } = await import('/home/z/my-project/src/game/mindustry/world/block');

phase = 'world:full-pass';
quads.length = 0;
blockrenderer.draw();
try {
  const { unitrenderer } = await import('/home/z/my-project/src/game/mindustry/graphics/unitrenderer');
  unitrenderer.drawUnder();
  unitrenderer.drawGround();
  unitrenderer.drawBullets();
} catch (e) { console.log('[units skipped]', (e as Error).message); }
try {
  const { Effect } = await import('/home/z/my-project/src/game/mindustry/entities/effects');
  Effect.render();
} catch (e) { console.log('[effects skipped]', (e as Error).message); }
try {
  const { flushZ } = await import('/home/z/my-project/src/game/mindustry/graphics/layer');
  flushZ();
} catch (e) { console.log('[flushZ skipped]', (e as Error).message); }
try {
  const { unitrenderer } = await import('/home/z/my-project/src/game/mindustry/graphics/unitrenderer');
  unitrenderer.drawFlying();
} catch (e) { console.log('[flying skipped]', (e as Error).message); }
try {
  for (const cb of renderer.drawOverlays) cb();
} catch (e) { console.log('[overlays skipped]', (e as Error).message); }

const MAPW = world.width() * 8, MAPH = world.height() * 8;
console.log('\n=== batch quads beyond map right edge (x+w > %d) — world pass ===', MAPW);
let found = 0;
for (const q of quads) {
  if (q.x + q.w > MAPW + 1) {
    found++;
    if (found < 25) console.log(`  ${q.phase} ${q.name} [${q.x.toFixed(1)},${q.y.toFixed(1)} ${q.w.toFixed(1)}x${q.h.toFixed(1)}] color=0x${q.color.toString(16).padStart(8, '0')}`);
  }
}
console.log(`  total: ${found} of ${quads.length}`);
// also: any quad fully left of the map (x < -1)?
let foundL = 0;
for (const q of quads) { if (q.x < -1) foundL++; }
console.log('  quads beyond LEFT edge:', foundL);

// floor cache: max vertex X
console.log('\n=== floor cache chunk mesh extents ===');
let maxX = -Infinity, maxY = -Infinity, minX = Infinity, minY = Infinity, quadsTotal = 0;
for (let cx = 0; cx < Math.ceil(world.width() / 30); cx++) {
  for (let cy = 0; cy < Math.ceil(world.height() / 30); cy++) {
    for (const layer of [CacheLayer.water, CacheLayer.mud, CacheLayer.tar, CacheLayer.slag, CacheLayer.arkycite, CacheLayer.cryofluid, CacheLayer.space, CacheLayer.normal, CacheLayer.walls]) {
      const mesh = blockrenderer.floor.chunkMesh(cx, cy, layer);
      if (mesh == null) continue;
      quadsTotal += mesh.quads;
      for (const seg of mesh.segments) {
        const d = seg.data;
        for (let i = 0; i < d.length; i += 6) {
          if (d[i]! > maxX) maxX = d[i]!;
          if (d[i]! < minX) minX = d[i]!;
          if (d[i + 1]! > maxY) maxY = d[i + 1]!;
          if (d[i + 1]! < minY) minY = d[i + 1]!;
        }
      }
    }
  }
}
console.log(`  cached quads=${quadsTotal} vertex extents: x [${minX.toFixed(1)}, ${maxX.toFixed(1)}] y [${minY.toFixed(1)}, ${maxY.toFixed(1)}] (map: 0..${MAPW}, 0..${MAPH})`);

// darkness ramp sample (in-bounds edge column)
console.log('\n=== world.getDarkness ramp (top-right corner region) ===');
for (let x = world.width() - 5; x < world.width(); x++) {
  const ds: number[] = [];
  for (let y = 295; y < 300; y++) ds.push(world.getDarkness(x, y));
  console.log(`  x=${x}: ${ds.join(' ')}`);
}

// ── HUD scene pass (recording) — hudfrag ONLY (dialogs-campaign is being
//    actively edited by a parallel agent and currently crashes on import) ────
const { Scene } = await import('/home/z/my-project/src/game/arc/scene/scene');
const scene = new Scene(batch as unknown as never, W, H);
Core.scene = scene;
const { WidgetGroup } = await import('/home/z/my-project/src/game/arc/scene/table');
const { hudfrag } = await import('/home/z/my-project/src/game/mindustry/ui/hud');
const { Icon } = await import('/home/z/my-project/src/game/mindustry/ui/icons');
const { BaseDrawable } = await import('/home/z/my-project/src/game/arc/scene/drawable');
import type { Drawable } from '/home/z/my-project/src/game/arc/scene/drawable';
function iconStub(imageSize: number): Drawable {
  const d = new BaseDrawable();
  d.setMinWidth(imageSize); d.setMinHeight(30);
  return Object.assign(d, { imageSize: () => imageSize }) as unknown as Drawable;
}
for (const n of Object.keys(Icon) as string[]) {
  if (n === 'icons') continue;
  (Icon as unknown as Record<string, unknown>)[n] = iconStub(30);
}
(Icon as unknown as { icons: Map<string, Drawable> }).icons = new Map(
  Object.keys(Icon).filter((n) => n !== 'icons').map((n) => [n, iconStub(30)]),
);

const hudGroup = new WidgetGroup();
hudGroup.setFillParent(true);
hudGroup.setVisible(() => true);
scene.add(hudGroup);
hudfrag.build(hudGroup);
hudfrag.shown = true;
scene.act(1 / 60);
quads.length = 0;
scene.draw();
console.log('\n=== HUD scene quads (screen space) — ALL ===');
for (const q of quads) {
  console.log(`  ${q.name} [${q.x.toFixed(1)},${q.y.toFixed(1)} ${q.w.toFixed(1)}x${q.h.toFixed(1)}] color=0x${q.color.toString(16).padStart(8, '0')}`);
}
console.log(`  total: ${quads.length}`);

// scene element bounds dump (find mislaid-out tables)
interface El { name?: string; x: number; y: number; width: number; height: number; getChildren?: () => El[]; constructor: { name: string } }
function dumpTree(el: El, depth = 0, out: string[] = []): string[] {
  out.push(`${'  '.repeat(depth)}${el.constructor.name}${el.name != null ? `(${el.name})` : ''} [${el.x.toFixed(0)},${el.y.toFixed(0)} ${el.width.toFixed(0)}x${el.height.toFixed(0)}]`);
  for (const ch of el.getChildren?.() ?? []) dumpTree(ch, depth + 1, out);
  return out;
}
console.log('\n=== scene tree ===');
console.log(dumpTree(scene.root as unknown as El).slice(0, 60).join('\n'));
console.log('\nDONE');
