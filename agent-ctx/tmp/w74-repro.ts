/**
 * W7-4 repro — DatabaseDialog detail pane (ContentInfoDialog side) render test.
 * run: cd /home/z/my-project && bun agent-ctx/tmp/w74-repro.ts
 *
 * Harness: real atlas metadata, real bundles, real content, real Styles.load,
 * real Scene + DatabaseDialogImpl; recording batch + recording fonts.
 */
process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });

import { readFileSync } from 'node:fs';
await import('/home/z/my-project/src/game/mindustry/input/inputhandler');

import { Core } from '/home/z/my-project/src/game/core';
import { parseAatls, TextureAtlas, AtlasRegion } from '/home/z/my-project/src/game/arc/graphics/region';
import type { Texture } from '/home/z/my-project/src/game/arc/graphics/texture';
import type { TextureRegion } from '/home/z/my-project/src/game/arc/graphics/region';
import { Draw } from '/home/z/my-project/src/game/arc/graphics/batch';
import { Time } from '/home/z/my-project/src/game/arc/util/time';
import { Color } from '/home/z/my-project/src/game/arc/graphics/color';
import { Align } from '/home/z/my-project/src/game/arc/graphics/font';
import type { Font } from '/home/z/my-project/src/game/arc/graphics/font';
import { Scene } from '/home/z/my-project/src/game/arc/scene/scene';
import { Table } from '/home/z/my-project/src/game/arc/scene/table';

// ── fake atlas: REAL sprites.aatls metadata + fake textures ────────────────
const parsed = parseAatls(new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls')));
const atlas = new TextureAtlas();
const pageTex = parsed.pages.map((p) => ({ width: p.width, height: p.height }) as unknown as Texture);
for (const r of parsed.regions) {
  const t = r as AtlasRegion & { _page: number; _left: number; _top: number };
  r.texture = pageTex[t._page];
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
Core.graphics = { width: W, height: H, delta: 1 / 60, isPortrait() { return false; } } as unknown as typeof Core.graphics;

// ── recording batch ─────────────────────────────────────────────────────────
let curColor = 0xffffffff;
interface Rec { name: string; x: number; y: number; w: number; h: number; color: number }
let quads: Rec[] = [];
const batch = {
  gl: null, projection: new Float32Array(16), colorPacked: 0xffffffff,
  setProjection() { /* noop */ },
  begin() { /* noop */ },
  end() { /* noop */ },
  draw(r: TextureRegion, x: number, y: number, w?: number, h?: number) {
    quads.push({ name: (r as unknown as { name?: string }).name ?? '<anon>', x, y, w: w ?? 0, h: h ?? 0, color: curColor });
  },
  quadRegion(r: TextureRegion, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
    const xs = [x1, x2, x3, x4], ys = [y1, y2, y3, y4];
    quads.push({ name: (r as unknown as { name?: string }).name ?? '<anon>', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), color: curColor });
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
interface FontRec { text: string; x: number; y: number; color?: unknown; align?: number }
const fontDraws: FontRec[] = [];
const makeFont = (): Font => ({
  data: { scaleX: 1, scaleY: 1, descent: 4, setScale(_x: number, _y: number) { /* noop */ }, getGlyph: () => null, setGlyph() { /* noop */ } },
  lineHeight: 20, capHeight: 16, descent: 4, color: Color.white.cpy(),
  getWidth(s: string) { return s.length * 10; },
  ensureGlyphs(_s: string) { /* noop */ },
  draw(text: string, x: number, y: number, color?: unknown, align?: number) { fontDraws.push({ text, x, y, color, align }); },
} as unknown as Font);

const scene = new Scene(batch as unknown as never, W, H);
Core.scene = scene;
Core.fonts = new Map([['default', makeFont()], ['outline', makeFont()], ['icon', makeFont()]]);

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
const { Icon } = await import('/home/z/my-project/src/game/mindustry/ui/icons');
// Icon stubs (glyph drawables with realistic metrics)
const { BaseDrawable } = await import('/home/z/my-project/src/game/arc/scene/drawable');
import type { Drawable } from '/home/z/my-project/src/game/arc/scene/drawable';
function iconStub(imageSize: number): Drawable {
  const d = new BaseDrawable();
  d.setMinWidth(imageSize); d.setMinHeight(30);
  return Object.assign(d, { imageSize: () => imageSize }) as unknown as Drawable;
}
for (const n of ['zoom', 'lock', 'info', 'link', 'book']) {
  (Icon as unknown as Record<string, Drawable>)[n] = iconStub(30);
}

Time.update(1 / 60);

// ── the dialog under test ───────────────────────────────────────────────────
const { databaseDialog } = await import('/home/z/my-project/src/game/mindustry/ui/dialogs-info');
const db = databaseDialog();
db.show();

// click "copper" in the item grid (Java: image.clicked -> showInfo)
const { content, ContentType } = await import('/home/z/my-project/src/game/mindustry/core/content');
const copper = content.getByName(ContentType.item, 'copper')!;
db.showInfo(copper);

scene.act(1 / 60);
scene.draw();

// ── dump helpers ────────────────────────────────────────────────────────────
interface El { name?: string; x: number; y: number; width: number; height: number; getChildren?: () => El[]; }
function dump(el: El, depth = 0, out: string[] = []): string[] {
  const c = el.constructor.name;
  const nm = el.name != null ? ` name=${el.name}` : '';
  out.push(`${'  '.repeat(depth)}${c}${nm} [${el.x.toFixed(1)},${el.y.toFixed(1)} ${el.width.toFixed(1)}x${el.height.toFixed(1)}]`);
  for (const ch of el.getChildren?.() ?? []) dump(ch, depth + 1, out);
  return out;
}
function findByName(el: El, name: string): El | null {
  if (el.name === name) return el;
  for (const c of el.getChildren?.() ?? []) { const f = findByName(c, name); if (f != null) return f; }
  return null;
}

console.log('=== scene tree (dialog area) ===');
console.log(dump(scene.root as unknown as El).join('\n'));

// NaN diagnostics: which element first reports NaN pref sizes?
function nanDiag(el: El, depth = 0, out: string[] = []): string[] {
  const e = el as unknown as { getPrefWidth?: () => number; getPrefHeight?: () => number; getMinWidth?: () => number; getMinHeight?: () => number };
  const vals: string[] = [];
  if (e.getPrefWidth) { const v = e.getPrefWidth(); if (!Number.isFinite(v)) vals.push(`prefW=${v}`); }
  if (e.getPrefHeight) { const v = e.getPrefHeight(); if (!Number.isFinite(v)) vals.push(`prefH=${v}`); }
  if (e.getMinWidth) { const v = e.getMinWidth(); if (!Number.isFinite(v)) vals.push(`minW=${v}`); }
  if (e.getMinHeight) { const v = e.getMinHeight(); if (!Number.isFinite(v)) vals.push(`minH=${v}`); }
  if (vals.length > 0) out.push(`${'  '.repeat(depth)}${el.constructor.name}${el.name != null ? `(${el.name})` : ''} → ${vals.join(' ')}`);
  for (const ch of el.getChildren?.() ?? []) nanDiag(ch, depth + 1, out);
  return out;
}
console.log('\n=== NaN pref-size diagnostics ===');
console.log(nanDiag(scene.root as unknown as El).join('\n') || '(none)');

const detailPane = findByName(scene.root as unknown as El, 'detail-pane');
console.log('\n=== detail-pane bounds ===', detailPane ? `${detailPane.x},${detailPane.y} ${detailPane.width}x${detailPane.height}` : 'NOT FOUND');

console.log('\n=== font draws inside detail-pane (x > pane.x) ===');
if (detailPane != null) {
  for (const f of fontDraws) {
    if (f.x > detailPane.x && f.x < detailPane.x + detailPane.width + 60 && f.y > detailPane.y - 20) {
      console.log(`  (${f.x.toFixed(1)},${f.y.toFixed(1)}) "${f.text}"`);
    }
  }
}

console.log('\n=== ALL font draws ===');
for (const f of fontDraws) console.log(`  (${f.x.toFixed(1)},${f.y.toFixed(1)}) "${f.text}"`);

console.log('\n=== quads inside detail-pane ===');
if (detailPane != null) {
  for (const q of quads) {
    if (q.x > detailPane.x - 2 && q.x < detailPane.x + detailPane.width + 2) {
      console.log(`  (${q.x.toFixed(1)},${q.y.toFixed(1)}) ${q.w.toFixed(1)}x${q.h.toFixed(1)} ${q.name} alpha=${(((q.color >>> 24) & 0xff) / 255).toFixed(2)}`);
    }
  }
}
