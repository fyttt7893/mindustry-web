// W14-A2b: geometry harness — drives the REAL widgets.ts TextField/Label draw
// paths headlessly with a recording mock batch, a synthetic-glyph Font (Java
// EXACT_METRICS advances + realistic ink boxes) and the REAL atlas underline
// ninepatch (splits 12/12/12/12, pads null → padTop/Bottom = 12 like arc).
//
// Verifies:
//  A. TextField message cap-line y vs the field box (round-7 item 8 "搜索 drifts up")
//  B. "[stat]1[lightgray]x 装填倍数" run-boundary glyph x positions (round-7 item 2 "1x")
//  C. Label wrapped draw (CJK anywhere-break) after the GlyphLayout reroute.
import { TextField, TextFieldStyle, Label, LabelStyle } from '@/game/arc/scene/widgets';
import { Font, Glyph } from '@/game/arc/graphics/font';
import type { Texture } from '@/game/arc/graphics/texture';
import { Colors, Color } from '@/game/arc/graphics/color';
import { Draw } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { parseAatls, AtlasRegion } from '@/game/arc/graphics/region';
import { NinePatch, NinePatchDrawable } from '@/game/arc/scene/drawable';
import { readFileSync } from 'fs';

// ── synthetic glyph metrics (cp → [xoffset, width, yoffset, height]) ────────
// advances come from the real EXACT_METRICS table via exactAdvance().
const INK: Record<number, [number, number, number, number]> = {
  32: [0, 6, 0, 0],     // ' ' (width = advance per A1)
  46: [0, 3, 0, 4],     // '.'
  49: [0, 4, 0, 13],    // '1' adv 7
  50: [0, 9, 0, 13],    // '2'
  53: [0, 9, 0, 13],    // '5'
  107: [0, 8, 0, 10],   // 'k'
  120: [1, 9, 0, 10],   // 'x' adv 13
};
const CJK = new Set('搜索装填倍数很长很的中文文本没有空格段落'.split('').map((c) => c.codePointAt(0)!));

class TestFont extends Font {
  constructor() {
    super('mindustry-font', 18, {});
  }
  protected rasterize(cp: number): Glyph {
    const adv = this.exactAdvance(cp) ?? 18;
    let m: [number, number, number, number];
    if (INK[cp] != null) {
      m = INK[cp];
      if (cp === 32) m = [m[0], adv, m[2], m[3]];
    } else if (CJK.has(cp)) {
      m = [0, 17, -2, 18]; // CJK: ink rises 2px above the cap line
    } else {
      m = [0, Math.min(adv, 17), 0, 13];
    }
    const [xo, w, yo, h] = m;
    const g: Glyph = {
      id: cp, page: 0, srcX: 0, srcY: 0, srcW: w, srcH: h,
      xoffset: xo, yoffset: yo, xadvance: adv, width: w, height: h,
      u: 0, u2: 1, v: 0, v2: 1, texture: {} as Texture, fixedWidth: false,
    };
    this.data.glyphs.set(cp, g);
    return g;
  }
}

// ── recording mock batch ────────────────────────────────────────────────────
interface TexQuad { x: number; y: number; x2: number; y2: number; color: number }
const texQuads: { tag: string; q: TexQuad }[] = [];
const rects: { x: number; y: number; w: number; h: number }[] = [];
let currentTag = '';
const mockBatch = {
  setPackedColor(_c: number): void { /* recorded per-quad anyway */ },
  getPackedColor(): number { return 0xffffffff; },
  setPackedMixColor(_c: number): void { },
  getPackedMixColor(): number { return 0; },
  getAlpha(): number { return 1; },
  flush(): void { },
  z(_z?: number): void { },
  quadTex(_tex: unknown, x1: number, y1: number, x2: number, y2: number,
    x3: number, y3: number, x4: number, y4: number,
    _u: number, _v: number, _u2: number, _v2: number, _u3: number, _v3: number, _u4: number, _v4: number,
    c1: number, _c2: number, _c3: number, _c4: number): void {
    // drawLayout order: (gx, gy), (gx, gy2), (gx2, gy2), (gx2, gy)
    texQuads.push({
      tag: currentTag,
      q: { x: Math.min(x1, x2, x3, x4), y: Math.min(y1, y2, y3, y4), x2: Math.max(x1, x2, x3, x4), y2: Math.max(y1, y2, y3, y4), color: c1 },
    });
  },
  draw(_r: unknown, x: number, y: number, w: number, h: number, _ox: number, _oy: number, _rot: number): void {
    if (rects.length === 0) {
      console.log('    [mock] batch.draw raw:', { x, y, w, h });
      console.log((new Error('trace').stack ?? '').split('\n').slice(1, 7).join('\n'));
    }
    rects.push({ x, y, w, h });
  },
} as unknown as SpriteBatch;

Draw.batch = mockBatch;

// ── vanilla markup palette (UI.java L104-110 + arc base subset) ────────────
function put(name: string, hex: string): void {
  const c = new Color().setHex(hex);
  Colors.set(name, c);
  Colors.set(name.toUpperCase(), c);
}
put('white', '#ffffff');
put('lightgray', '#bfbfbf');
put('gray', '#7f7f7f');
put('stat', '#ffd37f');
put('negstat', '#e55454');

const font = new TestFont();

// ── real atlas underline drawable ───────────────────────────────────────────
const aatls = parseAatls(new Uint8Array(readFileSync('public/assets/sprites/sprites.aatls')));
const uRegion = aatls.regions.find((r) => r.name === 'underline')!;
const region = new AtlasRegion();
region.name = 'underline';
region.packedWidth = uRegion.packedWidth; region.packedHeight = uRegion.packedHeight;
region.width = uRegion.width; region.height = uRegion.height;
region.originalWidth = uRegion.originalWidth; region.originalHeight = uRegion.originalHeight;
region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
(region as AtlasRegion & { texture: unknown }).texture = {} as Texture;
const underline = new NinePatchDrawable(new NinePatch(region, 12, 12, 12, 12));
console.log('underline pads: top', underline.getTopHeight(), 'bottom', underline.getBottomHeight(),
  'left', underline.getLeftWidth(), 'right', underline.getRightWidth());

// ══════════════════════════════════════════════════════════════════════════
// A. TextField message geometry (round-7 item 8)
// ══════════════════════════════════════════════════════════════════════════
{
  const style = new TextFieldStyle();
  style.font = font;
  style.fontColor = Color.white.cpy();
  style.messageFont = font;
  style.messageFontColor = Color.gray.cpy();
  style.background = underline;
  style.selection = null as unknown as null;
  style.cursor = null as unknown as null;

  const field = new TextField('', style);
  field.setMessageText('搜索');
  field.setPosition(100, 200);
  field.setSize(400, field.getPrefHeight());
  console.log('\n[A] TextField prefHeight =', field.getPrefHeight(),
    'textHeight =', (field as unknown as { textHeight: number }).textHeight,
    'capHeight =', font.capHeight, 'descent =', font.data.descent);
  const textTop = (field as unknown as { getTextTop(): number }).getTextTop();
  const fInternals = field as unknown as { textOffset: number; renderOffset: number; textHAlign: number; fontOffset: number; visibleTextStart: number; visibleTextEnd: number };
  console.log('[A] field box (y-down):', 200, '→', 200 + field.getHeight(),
    '| textTop(cursor-box top) =', textTop,
    '| textOffset =', fInternals.textOffset, 'renderOffset =', fInternals.renderOffset,
    'align =', fInternals.textHAlign);

  texQuads.length = 0; rects.length = 0;
  currentTag = 'message';
  field.draw(mockBatch);
  const msgQuads = texQuads.filter((t) => t.tag === 'message');
  console.log('[A] message quads:', msgQuads.map((t) =>
    `y[${t.q.y.toFixed(1)},${t.q.y2.toFixed(1)}] x[${t.q.x.toFixed(1)},${t.q.x2.toFixed(1)}]`).join('  '));
  console.log('[A] bg rects:', rects.map((r) => `y[${r.y.toFixed(1)},${(r.y + r.h).toFixed(1)}]`).join('  '));
  if (msgQuads.length > 0) {
    const top = Math.min(...msgQuads.map((t) => t.q.y));
    const bot = Math.max(...msgQuads.map((t) => t.q.y2));
    const boxTop = 200 + textTop;
    const boxBot = boxTop + (field as unknown as { textHeight: number }).textHeight;
    console.log(`[A] message ink y[${top}, ${bot}] vs cursor-box [${boxTop}, ${boxBot}] — center offsets: top ${(top - boxTop).toFixed(1)} bottom ${(boxBot - bot).toFixed(1)}`);
    console.log('[A] JAVA expected: glyph cap-line at boxTop + |descent| =', boxTop + Math.abs(font.data.descent),
      '→ ink top ≈', boxTop + Math.abs(font.data.descent) + -2, '(CJK yoffset −2), baseline ≈', boxTop + Math.abs(font.data.descent) + font.capHeight);
  } else {
    console.log('[A] !!! NO MESSAGE QUADS EMITTED');
  }
}

// ══════════════════════════════════════════════════════════════════════════
// B. "1x" run-boundary positions (round-7 item 2)
// ══════════════════════════════════════════════════════════════════════════
{
  const stat = '[stat]1[lightgray]x 装填倍数';
  const layout = font.getLayout(stat);
  console.log('\n[B] layout runs for', JSON.stringify(stat));
  for (const r of layout.runs) console.log('   run', JSON.stringify(r.text), 'x=', r.x, 'width=', r.width, 'line', r.lineIndex);

  texQuads.length = 0; currentTag = '1x';
  font.draw(stat, 0, 0, Color.white);
  const qs = texQuads.filter((t) => t.tag === '1x');
  console.log('[B] drawn glyph quads (ink-left x):', qs.slice(0, 5).map((t) => t.q.x).join(', '));
  console.log('[B] JAVA expected: 1@0, x@8 (adv(1)=7 + xoffset(x)=1)');
  console.log('[B] layout.width =', layout.width, '(Java: runWidth = 7+13+6+18*3+18 = 98)');
}
