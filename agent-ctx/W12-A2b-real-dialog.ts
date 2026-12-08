/* W12-A2b harness v3 — REAL settingsDialog() headless: real bundle + styles +
 * fonts(metrics), stub GL; show the dialog, click the Graphics tab button,
 * validate the full tree, dump slider-row geometry. Goal: reproduce the
 * graphics-tab slider bug (slider squashed ~12px, content text above) that the
 * D1 screenshots show, while the game tab renders correctly.
 */
import { readFileSync } from 'fs';

async function main(): Promise<void> {
  (globalThis as Record<string, unknown>).ImageData = class FakeImageData { };

  const { Core } = await import('@/game/core');

  // real bundle properties
  const bundles = await import('@/game/mindustry/core/bundles');
  const props = bundles.bundle.properties as Map<string, string>;
  const raw = readFileSync('/home/z/my-project/public/assets/bundles/bundle.properties', 'utf8');
  for (const line of raw.split('\n')) {
    const idx = line.indexOf('=');
    if (idx <= 0 || line.startsWith('#')) continue;
    props.set(line.slice(0, idx).trim(), line.slice(idx + 1).replace(/\\n/g, '\n'));
  }
  Core.bundle = bundles.bundle as never;

  // atlas (stub textures)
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

  // fonts (real metrics, blank glyphs)
  const fontMod = await import('@/game/arc/graphics/font');
  (fontMod.Font.prototype as unknown as { rasterize: (cp: number) => unknown }).rasterize = function (
    this: { data: { spaceXadvance: number; glyphs: Map<number, unknown> }; exactAdvance?: (cp: number) => number | null },
    cp: number,
  ) {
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

  const { Scene } = await import('@/game/arc/scene/scene');
  const typeMod = await import('@/game/arc/graphics/batch');
  void typeMod;
  const batch = new Proxy({}, { get: () => () => undefined }) as never;
  const scene = new Scene(batch as never, 1280, 800);
  Core.scene = scene as never;

  const { Styles } = await import('@/game/mindustry/ui/styles');
  Styles.load();

  // register widget factories (Table.button etc.) as boot does
  const widgets = await import('@/game/arc/scene/widgets');
  if ('installWidgetFactories' in widgets) {
    (widgets as unknown as { installWidgetFactories: () => void }).installWidgetFactories();
  }

  const dialogs = await import('@/game/mindustry/ui/dialogs');
  // ui.ts sets BaseDialog.backIcon = Icon.left after icons load; emulate with
  // a plain region drawable (layout-only harness)
  const { BaseDialog } = await import('@/game/arc/scene/dialog');
  const { TextureRegionDrawable } = await import('@/game/arc/scene/drawable');
  BaseDialog.backIcon = new TextureRegionDrawable(atlas.find('whiteui'));
  const dialog = dialogs.settingsDialog();

  // show + validate the whole tree
  (dialog as unknown as { show: () => void }).show();
  const validateAll = (el: unknown): void => {
    const e = el as { validate?: () => void; children?: unknown[] };
    e.validate?.();
    (e.children ?? []).forEach(validateAll);
  };
  validateAll(scene.root as unknown);

  // find the "Graphics" menu button and click it
  const labelOf = (el: unknown): string => {
    const e = el as { textStr?: string; children?: unknown[]; constructor: { name: string } };
    if (e?.constructor?.name === 'Label') return e.textStr ?? '';
    for (const c of e.children ?? []) { const s = labelOf(c); if (s) return s; }
    return '';
  };
  let graphicsBtn: unknown = null;
  const findAll = (el: unknown, out: unknown[]): void => {
    const e = el as { constructor: { name: string }; children?: unknown[] };
    if (e?.constructor?.name === 'TextButton') out.push(el);
    (e?.children ?? []).forEach((c) => findAll(c, out));
  };
  const buttons: unknown[] = [];
  findAll(dialog as unknown, buttons);
  for (const b of buttons) {
    const t = labelOf(b);
    if (t.includes('Graphics') || t.includes('graphics')) { graphicsBtn = b; break; }
  }
  if (graphicsBtn == null) {
    console.log('buttons found:', buttons.map(labelOf));
    throw new Error('Graphics button not found');
  }
  (graphicsBtn as unknown as { fireClick: () => void }).fireClick();
  validateAll(scene.root as unknown);

  // dynamic cycles like the app loop: act (update callbacks) + full validate
  const sceneAny = scene as unknown as { act: (d: number) => void };
  for (let i = 0; i < 4; i++) {
    sceneAny.act(1 / 60);
    validateAll(scene.root as unknown);
  }

  // scroll the pane (graphics content is taller than the viewport)
  const panes: unknown[] = [];
  const collectPanes = (el: unknown): void => {
    const e = el as { constructor: { name: string }; children?: unknown[] };
    if (e?.constructor?.name === 'ScrollPane') panes.push(el);
    (e?.children ?? []).forEach(collectPanes);
  };
  collectPanes(dialog as unknown);
  for (const p of panes) {
    const sp = p as unknown as { setScrollYForce: (y: number) => void; getScrollY?: () => boolean; validate: () => void };
    try {
      sp.setScrollYForce(400);
      sp.validate();
    } catch (err) { console.log('scroll failed:', err); }
  }
  for (let i = 0; i < 4; i++) {
    sceneAny.act(1 / 60);
    validateAll(scene.root as unknown);
  }

  // dump slider rows: find Slider widgets with their parents
  const out: string[] = [];
  const walk = (el: unknown, depth: number): void => {
    const e = el as {
      x: number; y: number; width: number; height: number;
      constructor: { name: string }; children?: unknown[]; textStr?: string;
    };
    const interesting = e.constructor.name === 'Slider' || e.constructor.name === 'Stack'
      || e.constructor.name === 'SettingsTable';
    if (interesting) {
      out.push(`${'  '.repeat(depth)}${e.constructor.name} @${e.x.toFixed(1)},${e.y.toFixed(1)} ${e.width.toFixed(1)}x${e.height.toFixed(1)}`);
    }
    (e.children ?? []).forEach((c) => walk(c, depth + (interesting ? 1 : 0)));
  };
  walk(dialog as unknown, 0);
  console.log(out.slice(0, 60).join('\n'));

  // also: slider draw-relevant fields
  const sliders: unknown[] = [];
  const collect = (el: unknown): void => {
    const e = el as { constructor: { name: string }; children?: unknown[] };
    if (e?.constructor?.name === 'Slider') sliders.push(el);
    (e?.children ?? []).forEach(collect);
  };
  collect(dialog as unknown);
  console.log(`\nsliders found: ${sliders.length}`);
  for (const s of sliders.slice(0, 6)) {
    const e = s as unknown as {
      x: number; y: number; width: number; height: number; parent: { x: number; y: number; width: number; height: number } | null;
      getStyle: () => { background: { getMinHeight(): number } | null; knob: { getMinHeight(): number } | null };
    };
    const st = e.getStyle();
    console.log(`Slider @${e.x.toFixed(1)},${e.y.toFixed(1)} ${e.width.toFixed(1)}x${e.height.toFixed(1)} parent=${e.parent ? `${e.parent.width.toFixed(1)}x${e.parent.height.toFixed(1)}` : 'none'} bgH=${st.background?.getMinHeight()} knobH=${st.knob?.getMinHeight()}`);
  }
}

void main().catch((e) => { console.error('HARNESS FAILED:', e); process.exit(1); });
