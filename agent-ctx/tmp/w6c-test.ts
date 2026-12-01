/**
 * W6-c verification test — menu final polish (uniform columns, vertical
 * distribution, panel, logo/version, discord banner).
 * (Run copy: /tmp/w6c-test.ts + /tmp/agent-tests/w6c-test.ts — never commit.)
 *
 * run:  cd /home/z/my-project && bun /tmp/w6c-test.ts
 *
 * Harness: fake graphics + recording batch + recording fonts + the REAL
 * sprites.aatls region metadata (fake page textures) + REAL Styles.load and
 * REAL menufrag.build. Icon drawables are stubbed with REALISTIC glyph
 * metrics measured from the evidence screenshots: the play triangle reports
 * imageSize() 22 (narrow glyph — the Java per-glyph quirk) while every other
 * menu icon reports 30 — so the uniform-column checks prove the W6-c lock
 * holds even when glyph metrics vary.
 *
 * Ground truth (agent-ctx/evidence-orig-menu.png, measured pixel-exact):
 * the original is a 900x700 game view letterboxed in a 1280x800 png
 * (content offset +190,+50). In game coords:
 *   - panel: black alpha-0.6 strip, x 90..320 (= W/10 .. +230), FULL height,
 *     sharp edges, no gradient (measured 0.40x background ratio everywhere);
 *   - buttons: 6 rows of 70px, span y 140..560 (centered: 140 top/bottom gap
 *     = (700-6*70)/2), icon cells x 101..131, labels centered at x 225.5;
 *   - logo: region 768x107, centered (fx=450), top at y 6;
 *   - version text: outline font, centered x 450, cap line y = 6+107+2 = 115
 *     (text pixels y 115..130), i.e. fully ABOVE the first button (y 140);
 *   - discord: 84x45 button FLUSH at the bottom-right corner (banner glyph
 *     pixels 822..899 x 659..699 — the 89x50 banner sprite's transparent
 *     padding inside the flush 84x45 button).
 *
 * Checks:
 *  A. 900x700 (evidence viewport):
 *   1. (c) panel: element + full-height bounds at x=W/10, 230 wide, black6
 *      alpha 0.6, and it RENDERS as that exact translucent quad;
 *   2. (a) uniform columns: all 6 buttons' icon cells start at the same x
 *      (variance < 1px) with width 30 (even Play, whose glyph reports 22),
 *      label cells all start at the same x, labels centered at 225.5;
 *   3. (b) vertical span: rows evenly spaced 70px (gap variance < 2px),
 *      span 420px >= 60% of 700, centered (top gap == bottom gap);
 *   4. (d) logo quad (centered, 768x107, top y=6) + version text drawn with
 *      the OUTLINE font at x=450, cap line y=115, above the buttons;
 *   5. (item 4) discord button 84x45 flush bottom-right + banner quad +
 *      Java-fresh style (up only);
 *   6. submenu (click Play): spacer = Play.y, first submenu button aligned
 *      with Play, uniform icon cells, same 230x70 rows.
 *  B. 1280x800 (web window): ResizeEvent re-layout — buttons still centered
 *     (Java: span is viewport-height-dependent via growY + align center),
 *     uniform columns (icon x=139, label x=169), panel full-height at x=128,
 *     logo/version recentered, discord flush corner.
 */
process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });

import { readFileSync } from 'node:fs';
// NOTE: input/inputhandler.ts must load FIRST — it statically binds the
// control impl at module scope (game.ts ↔ inputhandler.ts ↔ ui.ts cycle
// introduced by hud.ts' inputControl import); loading it first makes its
// top-level bindControl() run after game.ts finished evaluating.
await import('/home/z/my-project/src/game/mindustry/input/inputhandler');

import { Core } from '/home/z/my-project/src/game/core';
import { parseAatls, TextureAtlas, TextureRegion, AtlasRegion } from '/home/z/my-project/src/game/arc/graphics/region';
import type { Texture } from '/home/z/my-project/src/game/arc/graphics/texture';
import { Draw } from '/home/z/my-project/src/game/arc/graphics/batch';
import { Time } from '/home/z/my-project/src/game/arc/util/time';
import { Color } from '/home/z/my-project/src/game/arc/graphics/color';
import { Align } from '/home/z/my-project/src/game/arc/graphics/font';
import type { Font } from '/home/z/my-project/src/game/arc/graphics/font';
import { WidgetGroup, Table, Cell } from '/home/z/my-project/src/game/arc/scene/table';
import { Button, TextButton, ImageButton, ImageButtonStyle } from '/home/z/my-project/src/game/arc/scene/widgets';
import { TextureRegionDrawable, BaseDrawable } from '/home/z/my-project/src/game/arc/scene/drawable';
import type { Drawable } from '/home/z/my-project/src/game/arc/scene/drawable';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const close = (a: number, b: number, eps = 0.01): boolean => Math.abs(a - b) <= eps;
const variance = (xs: number[]): number => (xs.length === 0 ? 0 : Math.max(...xs) - Math.min(...xs));

// ── deterministic Math.random (xorshift, fixed seed) ──────────────────────
function seedRandom(seed: number): void {
  let s = seed | 0;
  Math.random = () => {
    s ^= s << 13; s |= 0; s ^= s >>> 17; s ^= s << 5; s |= 0;
    return ((s >>> 0) % 1000000) / 1000000;
  };
}

// ── fake atlas: REAL sprites.aatls metadata + REAL UVs, fake textures ─────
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

const W = 900, H = 700; // the evidence screenshot's actual game viewport
Core.graphics = { width: W, height: H, delta: 1 / 60, isPortrait() { return false; } } as unknown as typeof Core.graphics;
Draw.scl = 0.25; // renderer.initGL sets 1/scale_marker.width

// ── recording batch + recording fonts ─────────────────────────────────────
let curColor = 0xffffffff;
interface Rec { name: string; x: number; y: number; w: number; h: number; color: number }
let quads: Rec[] = [];
const batch = {
  gl: null, projection: new Float32Array(16), colorPacked: 0xffffffff,
  draw(r: TextureRegion, x: number, y: number, w?: number, h?: number) {
    quads.push({ name: (r as unknown as { name?: string }).name ?? '<anon>', x, y, w: w ?? 0, h: h ?? 0, color: curColor });
  },
  quadRegion(r: TextureRegion, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
    const xs = [x1, x2, x3, x4], ys = [y1, y2, y3, y4];
    quads.push({ name: (r as unknown as { name?: string }).name ?? '<anon>', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), color: curColor });
  },
  quadTex(_t: Texture) { /* noop */ },
  setPackedColor(p: number) { curColor = p >>> 0; },
  getPackedColor() { return curColor; },
  getAlpha() { return ((curColor >>> 24) & 0xff) / 255; },
  setPackedMixColor(_p: number) {}, getPackedMixColor() { return 0; }, setMixCol(_c: unknown, _a: number) {}, z(_z: number) {}, flush() {},
};
Draw.setBatch(batch as unknown as Parameters<typeof Draw.setBatch>[0]);
const alphaOf = (rec: Rec): number => ((rec.color >>> 24) & 0xff) / 255;

interface FontRec { text: string; x: number; y: number; align?: number }
const fontDraws: FontRec[] = [];
const makeFont = (): Font => ({
  data: { scaleX: 1, scaleY: 1, setScale(_x: number, _y: number) { /* noop */ } },
  lineHeight: 20, capHeight: 16, descent: 4, color: Color.white.cpy(),
  getWidth(s: string) { return s.length * 10; },
  draw(text: string, x: number, y: number, _color?: unknown, align?: number) { fontDraws.push({ text, x, y, align }); },
} as unknown as Font);
Core.fonts = new Map([['default', makeFont()], ['outline', makeFont()]]);
Core.scene = {
  marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0,
  getStyle: () => null, addStyle() { /* noop */ },
} as unknown as typeof Core.scene;

// ── content boot ──────────────────────────────────────────────────────────
const { Items } = await import('/home/z/my-project/src/game/mindustry/content/items');
const { StatusEffects } = await import('/home/z/my-project/src/game/mindustry/content/statuses');
const { Liquids } = await import('/home/z/my-project/src/game/mindustry/content/liquids');
const { Bullets } = await import('/home/z/my-project/src/game/mindustry/entities/bullets');
const { UnitTypes } = await import('/home/z/my-project/src/game/mindustry/content/units');
const { Blocks } = await import('/home/z/my-project/src/game/mindustry/content/blocks');
const { applyBlockBehaviors } = await import('/home/z/my-project/src/game/mindustry/world/blocks/apply');
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load(); Blocks.load();
applyBlockBehaviors();

const { Styles } = await import('/home/z/my-project/src/game/mindustry/ui/styles');
Styles.load();
const { Icon } = await import('/home/z/my-project/src/game/mindustry/ui/icons');
const { Version } = await import('/home/z/my-project/src/game/mindustry/core/vars');

// Icon stubs with REALISTIC glyph metrics (measured from the screenshots):
// play = the narrow triangle (Java imageSize() 22), everything else = 30.
function iconStub(imageSize: number): Drawable {
  const d = new BaseDrawable();
  d.setMinWidth(imageSize); d.setMinHeight(30);
  return Object.assign(d, { imageSize: () => imageSize }) as unknown as Drawable;
}
const STUB_SIZES: Record<string, number> = {
  play: 22, add: 30, terrain: 30, download: 30, menu: 30, paste: 30,
  book: 30, info: 30, settings: 30, exit: 30, discord: 30,
};
for (const [n, sz] of Object.entries(STUB_SIZES)) {
  (Icon as unknown as Record<string, Drawable>)[n] = iconStub(sz);
}

seedRandom(0x516c77);
Time.update(1 / 60);

const { menufrag } = await import('/home/z/my-project/src/game/mindustry/ui/mainmenu');
const { Events, ResizeEvent } = await import('/home/z/my-project/src/game/mindustry/core/events');

const group = new WidgetGroup();
group.setFillParent(true);
group.setSize(W, H);
menufrag.build(group);

function findByName(el: { name?: string; getChildren?: () => unknown[] }, name: string): unknown | null {
  if (el.name === name) return el;
  for (const c of el.getChildren?.() ?? []) { const f = findByName(c as never, name); if (f != null) return f; }
  return null;
}

// act + draw the whole root once — exactly the scene per-frame order.
// act() evaluates every visibility provider (arc Element.act L83 — the empty
// submenu's visible() provider turns it off) and runs update() callbacks;
// draw() then validates every fill table (renderer, pane, discord, logo)
// and records quads. Font draws are recorded by the mock fonts.
function actDraw(delta = 1 / 60): void {
  quads = [];
  curColor = 0xffffffff;
  fontDraws.length = 0;
  group.act(delta);
  group.draw(batch as unknown as Parameters<typeof Draw.setBatch>[0]);
}

// ═════════════════════════ A. 900x700 (evidence viewport) ═════════════════
console.log('\n=== A. 900x700 — the evidence screenshot viewport ===');
actDraw();

const container = findByName(group, 'menu container') as Table | null;
const buttonsTable = findByName(group, 'buttons') as Table | null;
const submenu = findByName(group, 'submenu') as Table | null;
check('A: menu container / buttons / submenu tables exist',
  container != null && buttonsTable != null && submenu != null);

// ── A1. (c) the menu column panel ─────────────────────────────────────────
if (buttonsTable != null) {
  const b6 = buttonsTable.getBackground() as TextureRegionDrawable | null;
  check('A1: panel background = black6 (whiteui tinted rgba(0,0,0,0.6))',
    b6 != null && b6.getRegion()?.name === 'whiteui'
    && b6.getTint().r === 0 && b6.getTint().g === 0 && b6.getTint().b === 0
    && close(b6.getTint().a, 0.6), b6?.getTint()?.toString());
  check('A1: panel bounds x=W/10..x+230 — evidence x 90..320, FULL viewport height',
    close(buttonsTable.x, W / 10, 0.51) && close(buttonsTable.width, 230, 0.51)
    && close(buttonsTable.y, 0, 0.51) && close(buttonsTable.height, H, 0.51),
    `x=${buttonsTable.x} y=${buttonsTable.y} w=${buttonsTable.width} h=${buttonsTable.height}`);
  const stripQuads = quads.filter((q) => q.name === 'whiteui' && close(q.w, 230, 0.51) && close(q.h, H, 0.51));
  const panelQuad = stripQuads[0];
  check('A1: panel RENDERS as a full-height 230-wide quad at x=W/10 with alpha 0.6',
    panelQuad != null && close(panelQuad.x, W / 10, 0.51) && close(alphaOf(panelQuad), 0.6, 0.01),
    panelQuad ? `x=${panelQuad.x} a=${alphaOf(panelQuad).toFixed(3)}` : 'no quad');
  // sharp edges: no second (submenu) strip at rest — evidence x>320 is bright
  check('A1: exactly ONE panel strip at rest (submenu hidden while empty — Java visible())',
    stripQuads.length === 1, `${stripQuads.length}`);
}

// ── A2. (a) uniform icon+label columns ────────────────────────────────────
if (buttonsTable != null) {
  const buttons = buttonsTable.getChildren().filter((c) => c instanceof Button) as TextButton[];
  check('A2: 6 main-menu buttons on the strip', buttons.length === 6, `${buttons.length}`);
  // after getCells().reverse(): [icon, label]; cell x is button-local —
  // add the button's own x (button-local) and the strip's x (scene-local)
  const SX = buttonsTable.x;
  const iconXs: number[] = [], iconWs: number[] = [], labelXs: number[] = [], labelCenters: number[] = [];
  for (const b of buttons) {
    const cells = b.getCells() as unknown as Cell<unknown>[];
    const iconCell = cells[0], labelCell = cells[cells.length - 1];
    iconXs.push(SX + b.x + iconCell.elementX);
    iconWs.push(iconCell.elementWidth);
    labelXs.push(SX + b.x + labelCell.elementX);
    const lab = labelCell.element as unknown as { x: number; width: number };
    labelCenters.push(SX + b.x + lab.x + lab.width / 2);
  }
  check('A2: all 6 icon cells start at the same x (variance < 1px)',
    variance(iconXs) < 1, `variance=${variance(iconXs).toFixed(2)} xs=${iconXs.map((v) => v.toFixed(1)).join(',')}`);
  check('A2: all 6 label cells start at the same x (variance < 1px)',
    variance(labelXs) < 1, `variance=${variance(labelXs).toFixed(2)} xs=${labelXs.map((v) => v.toFixed(1)).join(',')}`);
  check('A2: icon cell width uniform 30 (Play\'s 22px glyph is locked to the column too)',
    variance(iconWs) < 1 && close(iconWs[0]!, 30, 0.51), `ws=${iconWs.map((v) => v.toFixed(1)).join(',')}`);
  check('A2: icon column at evidence x=101 (W/10 + margin 11), labels at 131',
    close(iconXs[0]!, 101, 0.51) && close(labelXs[0]!, 131, 0.51),
    `icon=${iconXs[0]?.toFixed(1)} label=${labelXs[0]?.toFixed(1)}`);
  check('A2: labels centered at evidence x=225.5 (all six, variance < 1px)',
    variance(labelCenters) < 1 && close(labelCenters[0]!, 225.5, 1.01),
    `centers=${labelCenters.map((v) => v.toFixed(1)).join(',')}`);

  // ── A3. (b) vertical span + even spacing ────────────────────────────────
  const tops = buttons.map((b) => b.y);
  const bots = buttons.map((b) => b.y + b.height);
  const gaps = tops.slice(1).map((y, i) => y - tops[i]!);
  const spanTop = Math.min(...tops), spanBot = Math.max(...bots);
  check('A3: rows evenly spaced (gap variance < 2px, all 70px)',
    variance(gaps) < 2 && gaps.every((g) => close(g, 70, 1.01)),
    `gaps=${gaps.map((g) => g.toFixed(1)).join(',')}`);
  check('A3: span covers >= 60% of viewport height',
    (spanBot - spanTop) / H >= 0.6, `span=${spanBot - spanTop}/${H} = ${(((spanBot - spanTop) / H) * 100).toFixed(1)}%`);
  check('A3: column centered vertically (evidence y 140..560: 140 gap top AND bottom)',
    close(spanTop, (H - (spanBot - spanTop)) / 2, 1.01) && close(H - spanBot, spanTop, 1.01),
    `top=${spanTop} bottom=${H - spanBot}`);
  check('A3: every button spans the full 230px strip at 70px height',
    buttons.every((b) => close(b.width, 230, 0.51) && close(b.height, 70, 0.51)));

  // ── A4. (d) logo + version text above the buttons ──────────────────────
  const logo = quads.find((q) => q.name === 'logo');
  const logoRegion = Core.atlas!.find('logo');
  const logoW = Math.min(logoRegion.width * 1, W - 20); // Scl.sclx(1) = 1
  const logoH = logoW * (logoRegion.height / logoRegion.width);
  // Draw.rect records CENTER-based coords converted by the port's Draw.rect
  // to a corner-based batch.draw — the mock records the corner (x, y) + size.
  check('A4: logo quad drawn, centered fx=W/2, top y=6, 768x107 (min(region, W-20))',
    logo != null && close(logo.x + logo.w / 2, W / 2, 0.51) && close(logo.y, 6, 0.51)
    && close(logo.w, logoW, 0.51) && close(logo.h, logoH, 0.51),
    logo ? `c=(${logo.x + logo.w / 2},${logo.y + logo.h / 2}) top=${logo.y} ${logo.w}x${logo.h} want ${logoW}x${logoH}` : 'no logo quad');
  const versionText = (Version.build === -1 ? '[#fc8140aa]' : '[#ffffffba]') + Version.combined();
  const vrec = fontDraws.find((f) => f.text === versionText);
  check('A4: version text drawn with the outline font, centered at fx, cap line y = 6+logoh+2 = 115',
    vrec != null && close(vrec.x, W / 2, 0.51) && close(vrec.y, 6 + logoH + 2, 0.51)
    && vrec.align === Align.center,
    vrec ? `x=${vrec.x} y=${vrec.y} align=${vrec.align}` : `no draw (want "${versionText}")`);
  check('A4: version text sits fully ABOVE the first button (text bottom < y 140)',
    vrec != null && vrec.y + 20 <= spanTop + 0.01, `y=${vrec?.y}+20 vs first row ${spanTop}`);
  check('A4: logo also above the buttons (logo bottom 113 < 140)',
    logo != null && logo.y + logo.h / 2 <= spanTop, `logo bottom=${logo ? logo.y + logo.h / 2 : '?'}`);
}

// ── A5. discord banner flush bottom-right (evidence: 816..900 x 655..700) ─
{
  const discord = findByName(group, 'discord') as ImageButton | null;
  check('A5: discord button exists (atlas has discord-banner)', discord != null);
  if (discord != null) {
    check('A5: discord 84x45 FLUSH bottom-right corner (evidence x 816..900, y 655..700)',
      close(discord.x, W - 84, 0.51) && close(discord.y, H - 45, 0.51)
      && close(discord.width, 84, 0.51) && close(discord.height, 45, 0.51),
      `x=${discord.x} y=${discord.y} ${discord.width}x${discord.height}`);
    const bannerQuad = quads.find((q) => q.name === 'discord-banner');
    check('A5: banner quad drawn over the button bounds',
      bannerQuad != null && close(bannerQuad.w, 84, 0.51) && close(bannerQuad.h, 45, 0.51)
      && close(bannerQuad.x + bannerQuad.w / 2, W - 42, 0.51) && close(bannerQuad.y + bannerQuad.h / 2, H - 22.5, 0.51),
      bannerQuad ? `${bannerQuad.x},${bannerQuad.y} ${bannerQuad.w}x${bannerQuad.h}` : 'no quad');
    const st = (discord as unknown as { style: ImageButtonStyle }).style;
    check('A5: Java-fresh style — up = banner only, no over/down patch (MenuFragment L63)',
      st != null && st.up != null && st.over == null && st.down == null && st.checked == null);
  }
}

// ── A6. submenu opens aligned with the clicked button ─────────────────────
{
  const bt = findByName(group, 'buttons') as Table | null;
  const buttons = bt?.getChildren().filter((c) => c instanceof Button) as TextButton[] ?? [];
  const play = buttons[0];
  check('A6: Play button found for the submenu click', play != null);
  if (play != null && submenu != null) {
    // fade-in guard: before any click the submenu sits at alpha 0 (Java
    // starts NO action until fadeInMenu) — the port must not pre-fade it
    check('A6: submenu alpha 0 before any click (Java: no action until fadeInMenu)',
      close(submenu.color.a, 0, 0.001), `a=${submenu.color.a}`);
    play.fireClick();
    const subButtons = submenu.getChildren().filter((c) => c instanceof Button) as TextButton[];
    check('A6: Play click opens the 4-button submenu (campaign/join/custom/load)',
      subButtons.length === 4, `${subButtons.length}`);
    // first open FADES IN (Java Actions.alpha(1, 0.15s, Interp.fade)) — one
    // frame in, the alpha is mid-fade (0 < a < 1)
    actDraw();
    check('A6: first submenu open fades in (alpha mid-fade one frame after click)',
      submenu.color.a > 0.001 && submenu.color.a < 0.999, `a=${submenu.color.a.toFixed(3)}`);
    for (let i = 0; i < 10; i++) actDraw();
    check('A6: fade completes to alpha 1 within 0.15s (Java fadeInMenu)',
      close(submenu.color.a, 1, 0.01), `a=${submenu.color.a.toFixed(3)}`);
    // Java L281 spacer: submenu first row top == clicked button top (140)
    check('A6: submenu spacer = clicked Play.y → first submenu row aligns with Play',
      subButtons.length > 0 && close(subButtons[0]!.y, play.y, 1.01), `first=${subButtons[0]?.y} play=${play.y}`);
    // uniform icon cells in the submenu too (same menuButton path)
    const subIconXs = subButtons.map((b) => submenu.x + b.x + (b.getCells() as unknown as Cell<unknown>[])[0]!.elementX);
    const subIconWs = subButtons.map((b) => (b.getCells() as unknown as Cell<unknown>[])[0]!.elementWidth);
    check('A6: submenu icon cells uniform (variance < 1px, width 30 — incl. campaign\'s play glyph)',
      variance(subIconXs) < 1 && variance(subIconWs) < 1 && subIconWs.length > 0 && close(subIconWs[0]!, 30, 0.51),
      `xs=${subIconXs.map((v) => v.toFixed(1)).join(',')} ws=${subIconWs.join(',')}`);
    check('A6: submenu strip at x=320 (right after the buttons strip), same black6 + 230x70 rows',
      close(submenu.x, W / 10 + 230, 0.51) && close(submenu.width, 230, 0.51)
      && subButtons.every((b) => close(b.height, 70, 0.51) && close(b.width, 230, 0.51)),
      `x=${submenu.x} w=${submenu.width}`);
  }
}

// ═════════════════════════ B. 1280x800 resize (web window) ════════════════
console.log('\n=== B. 1280x800 — ResizeEvent re-layout (viewport-height-dependent) ===');
{
  const W2 = 1280, H2 = 800;
  Core.graphics = { width: W2, height: H2, delta: 1 / 60, isPortrait() { return false; } } as unknown as typeof Core.graphics;
  group.setSize(W2, H2);
  Events.fire(new ResizeEvent());
  actDraw();

  const bt = findByName(group, 'buttons') as Table | null;
  check('B: panel rebuilt full-height at x=W/10=128, 230 wide (growY follows the new height)',
    bt != null && close(bt.x, W2 / 10, 0.51) && close(bt.width, 230, 0.51) && close(bt.height, H2, 0.51),
    bt ? `x=${bt.x} h=${bt.height}` : 'missing');
  const buttons = bt?.getChildren().filter((c) => c instanceof Button) as TextButton[] ?? [];
  check('B: 6 buttons rebuilt after resize', buttons.length === 6, `${buttons.length}`);
  const tops = buttons.map((b) => b.y);
  const gaps = tops.slice(1).map((y, i) => y - tops[i]!);
  const spanTop = Math.min(...tops), spanBot = Math.max(...buttons.map((b) => b.y + b.height));
  check('B: rows still evenly spaced 70px',
    variance(gaps) < 2 && gaps.every((g) => close(g, 70, 1.01)), `gaps=${gaps.join(',')}`);
  check('B: column re-centered for the new height ((800-420)/2 = 190 top AND bottom)',
    close(spanTop, (H2 - 420) / 2, 1.01) && close(H2 - spanBot, (H2 - 420) / 2, 1.01),
    `top=${spanTop} bottom=${H2 - spanBot}`);
  const iconXs = buttons.map((b) => bt!.x + b.x + (b.getCells() as unknown as Cell<unknown>[])[0]!.elementX);
  const labelXs = buttons.map((b) => bt!.x + b.x + (b.getCells() as unknown as Cell<unknown>[])[b.getCells().length - 1]!.elementX);
  check('B: uniform columns kept (icon x=139, label x=169 — web-screenshot ground truth)',
    variance(iconXs) < 1 && variance(labelXs) < 1 && iconXs.length > 0
    && close(iconXs[0]!, W2 / 10 + 11, 0.51) && close(labelXs[0]!, W2 / 10 + 41, 0.51),
    `icon=${iconXs[0]?.toFixed(1)} label=${labelXs[0]?.toFixed(1)}`);
  const logo = quads.find((q) => q.name === 'logo');
  check('B: logo still centered (fx=640) with capped width 768 (min(region, W-20))',
    logo != null && close(logo.x + logo.w / 2, W2 / 2, 0.51) && close(logo.w, 768, 0.51) && close(logo.h, 107, 0.51),
    logo ? `${logo.x + logo.w / 2} ${logo.w}x${logo.h}` : 'no logo');
  const vrec = fontDraws.find((f) => f.text.includes(Version.combined()));
  check('B: version text still under the logo (x=640, cap line y=115)',
    vrec != null && close(vrec.x, W2 / 2, 0.51) && close(vrec.y, 115, 0.51),
    vrec ? `x=${vrec.x} y=${vrec.y}` : 'no draw');
  const discord = findByName(group, 'discord') as ImageButton | null;
  check('B: discord still flush bottom-right (1196..1280 x 755..800)',
    discord != null && close(discord.x, W2 - 84, 0.51) && close(discord.y, H2 - 45, 0.51),
    discord ? `${discord.x},${discord.y}` : 'missing');
}

// ── summary ───────────────────────────────────────────────────────────────
console.log('\n================ W6-c RESULT ================');
console.log(`${pass}/${pass + fail} checks passed`);
if (fail > 0) {
  console.log('FAILED checks above');
  process.exit(1);
}
console.log('ALL PASS');
