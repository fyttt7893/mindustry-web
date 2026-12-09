/* W12-A2b: headless layout harness #2 — REAL SettingsTable (from dialogs.ts)
 * with real Styles (stub-GL atlas + real Font metrics, rasterize stubbed to
 * blank glyphs). Reproduces the settings dialog structure:
 *   prefs(Table, top, margin 14) → [SettingsTable] inside ScrollPane, dialog-like sizing.
 * Then dumps the widget tree bounds to find the graphics-tab slider row bug
 * (slider squashed to ~12px at row bottom, content text above it, no knob —
 * vs the correct game-tab render: full 42px frame + knob + centered text).
 */
import { readFileSync } from 'fs';

async function main(): Promise<void> {
  // ---- minimal browser stubs ----
  (globalThis as Record<string, unknown>).ImageData = class FakeImageData { };

  const { Core } = await import('@/game/core');

  // atlas with stub textures (no GL)
  const { TextureAtlas, parseAatls } = await import('@/game/arc/graphics/region');
  const { Texture } = await import('@/game/arc/graphics/texture');
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const parsed = parseAatls(aatls);
  const stubTexture = new Texture(1, 1);
  const atlas = new TextureAtlas();
  for (const page of parsed.pages) atlas.textures.push(stubTexture);
  for (const region of parsed.regions) {
    const tagged = region as typeof region & { _page: number; _left: number; _top: number };
    region.texture = stubTexture;
    region.setRegion(tagged._left, tagged._top, region.packedWidth, region.packedHeight);
    atlas.regions.push(region);
    atlas.regionmap.set(region.name, region);
  }
  Core.atlas = atlas;

  // fonts: real metrics, blank-glyph rasterization (no canvas) — built
  // directly (loadFonts() needs a browser FontFace; metrics come from
  // FONT_METRICS so headless construction is exact)
  const fontMod = await import('@/game/arc/graphics/font');
  const FontProto = fontMod.Font.prototype as unknown as {
    rasterize: (cp: number) => unknown;
  };
  FontProto.rasterize = function (this: { data: { spaceXadvance: number; glyphs: Map<number, unknown> }; exactAdvance?: (cp: number) => number | null }, cp: number) {
    const adv = this.exactAdvance?.(cp) ?? this.data.spaceXadvance;
    const glyph = {
      id: cp, page: 0, srcX: 0, srcY: 0, srcW: 0, srcH: 0,
      xoffset: 0, yoffset: 0, xadvance: adv, width: 0, height: 0,
      u: 0, u2: 0, v: 0, v2: 0, texture: null, fixedWidth: false,
    };
    this.data.glyphs.set(cp, glyph);
    return glyph;
  };
  const def = new fontMod.Font('mindustry-font', 18, { shadowOffset: 2, shadowColor: '#3f3f3f' });
  const outline = new fontMod.Font('mindustry-font', 18, { outline: 2, outlineColor: '#3f3f3f' });
  const fonts = new Map<string, fontMod.Font>();
  fonts.set('default', def);
  fonts.set('outline', outline);
  Core.fonts = fonts as never;

  const { Settings } = await import('@/game/arc/settings');
  Core.settings = new Settings('w12a2b-harness') as never;

  // scene (dummy batch — layout only)
  const { Scene } = await import('@/game/arc/scene/scene');
  const { SpriteBatch } = await import('@/game/arc/graphics/batch');
  void SpriteBatch;
  const batch = new Proxy({}, {
    get: (_t, _p) => () => undefined,
  }) as unknown as SpriteBatch;
  const scene = new Scene(batch, 1280, 800);
  Core.scene = scene as never;

  // fonts + styles
  const { Styles } = await import('@/game/mindustry/ui/styles');
  Styles.load();

  // REAL SettingsTable
  const dialogs = await import('@/game/mindustry/ui/dialogs');
  const { Table, Stack } = await import('@/game/arc/scene/table');
  const { ScrollPane } = await import('@/game/arc/scene/widgets');

  const graphics = new dialogs.SettingsTable();
  graphics.sliderPref('uiEdgePadding', 0, 0, 100, 1, (s) => `${s}px`);
  graphics.sliderPref('uiscale', 100, 25, 300, 5, (s) => `${s}%`);
  graphics.sliderPref('screenshake', 4, 0, 8, 1, (i) => `${i / 4}x`);
  graphics.checkPref('vsync', true);

  // dialog structure (SettingsMenuDialog): prefs table top/margin 14 → pane
  const prefs = new Table();
  prefs.top();
  prefs.margin(14);
  prefs.add(graphics);
  const pane = new ScrollPane(prefs);
  pane.setFadeScrollBars(false);
  const root = new Table();
  root.add(pane).grow().top();
  root.setSize(560, 500); // dialog content area-ish
  scene.root.addChild?.(root as never);
  // validate everything
  root.validate?.();
  pane.validate?.();
  prefs.validate?.();
  graphics.validate?.();

  // dump the tree
  const dump = (el: unknown, depth: number, path: string): void => {
    const e = el as {
      x: number; y: number; width: number; height: number;
      constructor: { name: string };
      children?: unknown[]; cells?: { element: unknown; elementWidth: number; elementHeight: number }[];
      getPrefWidth?: () => number; getPrefHeight?: () => number;
    };
    const b = `${e.x.toFixed(1)},${e.y.toFixed(1)} ${e.width.toFixed(1)}x${e.height.toFixed(1)}`;
    const pref = `pref=${e.getPrefWidth?.().toFixed?.(1) ?? '?'}x${e.getPrefHeight?.().toFixed?.(1) ?? '?'}`;
    console.log(`${'  '.repeat(depth)}${path}: ${e.constructor.name} @${b} ${pref}`);
    const kids = e.children ?? [];
    kids.forEach((k, i) => dump(k, depth + 1, `[${i}]`));
  };
  console.log('=== graphics SettingsTable tree ===');
  dump(graphics, 0, 'root');

  // slider-row specifics
  const sliderRows: unknown[] = [];
  const walk = (el: unknown): void => {
    const e = el as { children?: unknown[]; constructor: { name: string } };
    if (e?.constructor?.name === 'Slider' || e?.constructor?.name === 'Stack') sliderRows.push(el);
    (e?.children ?? []).forEach(walk);
  };
  walk(graphics);
  for (const s of sliderRows.slice(0, 8)) {
    const e = s as { constructor: { name: string }; x: number; y: number; width: number; height: number; parent: { x: number; y: number; width: number; height: number; constructor: { name: string } } | null };
    console.log(`${e.constructor.name}: @${e.x.toFixed(1)},${e.y.toFixed(1)} ${e.width.toFixed(1)}x${e.height.toFixed(1)}` +
      (e.parent ? ` parent=${e.parent.constructor.name}@${e.parent.x.toFixed(1)},${e.parent.y.toFixed(1)} ${e.parent.width.toFixed(1)}x${e.parent.height.toFixed(1)}` : ''));
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type unknownAsAny = any;

void main().catch((e) => { console.error('HARNESS FAILED:', e); process.exit(1); });
