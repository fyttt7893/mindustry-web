/**
 * Font — port of arc.graphics.g2d.{Font, FontData, Glyph, GlyphLayout} +
 * GlyphLayout's markup parser, backed by a lazily-rasterized glyph cache
 * (PixmapPacker pages from pixmap.ts) instead of FreeType.
 *
 * Sources:
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/graphics/g2d/Font.java
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/graphics/g2d/GlyphLayout.java
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/Fonts.java  (sizes/
 *     outline widths / shadow parameters used when constructing fonts)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/graphics/Pal.java
 *     (markup color names via registerMindustryColors)
 *
 * ─── Coordinate conventions (y-down, like the rest of this port) ─────────────
 * Font.draw(str, x, y) places y at the CAP-LINE of the first line: the tops of
 * capital letters sit at y, the baseline is at y + capHeight, and line i's
 * cap-line is y + i * lineHeight (lines stack downward). Glyph quads are drawn
 * at (penX + glyph.xoffset * scaleX, capLineY + glyph.yoffset * scaleY) where
 * yoffset is negative when a glyph rises above the cap line (accents,
 * ascenders) — the y-down equivalent of arc's negative yoffset in y-up space.
 * Arc Label positions text the same way ("y += textHeight" then draw).
 *
 * ─── Rasterization (matches FreeTypeFontGenerator pixel math) ────────────────
 * Each codepoint is rasterized on first use (CJK included, cached forever) into
 * a shared PixmapPacker page (1024x1024) through a canvas 2D scratch surface:
 *   ctx.font = `${size}px face, fallback1, ...`, textBaseline 'alphabetic'
 * and then post-processed per-pixel exactly like the Java original:
 *   - glyph alpha = coverage^gamma (gamma 1.8, FreeType Bitmap.getPixmap —
 *     FreeTypeFontParameter.gamma default),
 *   - main glyph composited over itself/border/shadow TWICE
 *     (FreeTypeFontParameter.renderCount default 2) → a' = a + a*(1-a),
 *   - border (outline font) = stroked silhouette in borderColor, gamma'd
 *     (borderGamma 1.8), drawn under the main glyph (Pixmap.blend = OVER),
 *   - shadow (def font) = main silhouette in shadowColor, offset
 *     shadowOffsetY px down (darkGray/2px, Fonts.java fontParameter),
 *   - exact per-glyph advances/metrics from FONT_METRICS (FreeType 2.14.3,
 *     autoMedium hinting = FT_LOAD_FORCE_AUTOHINT|TARGET_NORMAL — see below).
 * Glyph quads are emitted at Math.round'ed positions/sizes (arc FontCache
 * integer=true — FreeType fonts are constructed with integer positions in
 * FreeTypeFontGenerator.generateFont) so texels land on whole pixels with the
 * linear/linear filtering Mindustry uses (magFilter/minFilter = linear).
 * Pages upload to GL textures via initGL(gl) and re-upload when dirty
 * (whole-page texImage2D with UNPACK_FLIP_Y_WEBGL, matching region.ts UVs).
 *
 * ─── Markup ──────────────────────────────────────────────────────────────────
 * `[name]` (named color from the Colors map), `[#rrggbb(aa)]`, `[]` pop,
 * `[[` escaped '['. Unknown tags pass through literally. Markup colors REPLACE
 * the base color for their run (arc semantics); the drawn alpha of a markup run
 * is the markup alpha multiplied by the base color's alpha (arc: run color
 * replaces, then the cache tint multiplies — what Mindustry Label renders).
 * Tags consume no layout width.
 */
import { Color, Colors } from './color';
import { Texture } from './texture';
import { TextureRegion } from './region';
import { PixmapPacker, type PackerContext2D } from './pixmap';
import { Draw, packColor } from './batch';
import type { GL } from './gl';

// ─────────────────────────────────────────────────────────────────────────────
// Align — exact port of arc.util.Align.java
// ─────────────────────────────────────────────────────────────────────────────

/** arc.util.Align bit flags (values ported EXACTLY: center=1, top=2, ...). */
export const Align = {
  center: 1,
  top: 1 << 1,
  bottom: 1 << 2,
  left: 1 << 3,
  right: 1 << 4,
  topLeft: (1 << 1) | (1 << 3),
  topRight: (1 << 1) | (1 << 4),
  bottomLeft: (1 << 2) | (1 << 3),
  bottomRight: (1 << 2) | (1 << 4),
} as const;
export type AlignBits = number;

export const AlignBits = {
  isLeft(align: number): boolean { return (align & Align.left) !== 0; },
  isRight(align: number): boolean { return (align & Align.right) !== 0; },
  isTop(align: number): boolean { return (align & Align.top) !== 0; },
  isBottom(align: number): boolean { return (align & Align.bottom) !== 0; },
  isCenterVertical(align: number): boolean { return (align & Align.top) === 0 && (align & Align.bottom) === 0; },
  isCenterHorizontal(align: number): boolean { return (align & Align.left) === 0 && (align & Align.right) === 0; },
};

// ─────────────────────────────────────────────────────────────────────────────
// Glyph / FontData
// ─────────────────────────────────────────────────────────────────────────────

/** arc Font.Glyph — one rasterized codepoint. */
export interface Glyph {
  id: number;
  /** packer page index (-1 for blank glyphs like space) */
  page: number;
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  /** ink-left offset from the pen (px, may be negative) */
  xoffset: number;
  /** glyph-quad top offset from the line's cap-line (px, usually negative) */
  yoffset: number;
  /** pen advance (px) */
  xadvance: number;
  width: number;
  height: number;
  /** page UVs (region.ts convention: v=1 at image top) */
  u: number;
  v: number;
  u2: number;
  v2: number;
  texture: Texture | null;
  fixedWidth: boolean;
}

function blankGlyph(id: number, xadvance: number): Glyph {
  return {
    id, page: -1, srcX: 0, srcY: 0, srcW: 0, srcH: 0,
    xoffset: 0, yoffset: 0, xadvance, width: 0, height: 0,
    u: 0, v: 0, u2: 0, v2: 0, texture: null, fixedWidth: false,
  };
}

/** arc Font.FontData — metrics + glyph map. */
export class FontData {
  glyphs = new Map<number, Glyph>();
  /** fallback datas consulted on glyph miss (arc FontData.addFallback) */
  fallbacks: FontData[] = [];
  markupEnabled = true;
  scaleX = 1;
  scaleY = 1;
  lineHeight = 20;
  capHeight = 16;
  ascent = 16;
  descent = 4;
  /** y-down: distance to the next line's cap-line (arc: -lineHeight in y-up) */
  down = 20;
  spaceXadvance = 8;
  xHeight = 8;
  cursorX = 0;
  blankLineScale = 1;
  missingGlyph: Glyph | null = null;

  setScale(scaleX: number, scaleY = scaleX): void {
    if (scaleX === 0 || scaleY === 0) throw new Error('scaleX/scaleY cannot be 0.');
    const x = scaleX / this.scaleX;
    const y = scaleY / this.scaleY;
    this.lineHeight *= y;
    this.spaceXadvance *= x;
    this.xHeight *= y;
    this.capHeight *= y;
    this.ascent *= y;
    this.descent *= y;
    this.down *= y;
    this.cursorX *= x;
    this.scaleX = scaleX;
    this.scaleY = scaleY;
  }

  getGlyph(cp: number): Glyph | null {
    const g = this.glyphs.get(cp);
    if (g != null) return g;
    for (const f of this.fallbacks) {
      const fg = f.glyphs.get(cp);
      if (fg != null) return fg;
    }
    return null;
  }

  hasGlyph(cp: number): boolean {
    return this.missingGlyph != null || this.getGlyph(cp) != null;
  }

  setGlyph(cp: number, glyph: Glyph): void {
    this.glyphs.set(cp, glyph);
  }

  addFallback(data: FontData): void {
    this.fallbacks.push(data);
  }

  isWhitespace(c: string): boolean {
    return c === '\n' || c === '\r' || c === '\t' || c === ' ';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Font face registry
// ─────────────────────────────────────────────────────────────────────────────

const fontFaces = new Map<string, FontFace>();

/**
 * Registers a font face under `name` so `new Font(name, ...)` can rasterize
 * with it. When document.fonts is available the face is also added there (the
 * boot loader should `await face.load()` first so metrics are exact).
 */
export function registerFontFace(name: string, face: FontFace): void {
  fontFaces.set(name, face);
  if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.add === 'function') {
    try { document.fonts.add(face); } catch { /* duplicate or detached — ignore */ }
  }
}

/** Shared measurement context (created lazily; works headless via OffscreenCanvas). */
let measureCtx: PackerContext2D | null = null;
function getMeasureContext(): PackerContext2D {
  if (measureCtx) return measureCtx;
  if (typeof OffscreenCanvas !== 'undefined') {
    measureCtx = new OffscreenCanvas(8, 8).getContext('2d')! as OffscreenCanvasRenderingContext2D;
  } else if (typeof document !== 'undefined') {
    measureCtx = document.createElement('canvas').getContext('2d')!;
  } else {
    throw new Error('Font: no canvas 2D context available (need OffscreenCanvas or document)');
  }
  return measureCtx;
}

export interface FontOptions {
  /** baked outline width in px (Mindustry outline font: Scl.scl(2)) */
  outline?: number;
  outlineColor?: string;
  /** baked shadow offset in px (Fonts.java def font: 2) */
  shadowOffset?: number;
  shadowColor?: string;
  /** additional CSS font families tried per-glyph (icon font merge, CJK) */
  fallbackFaces?: string[];
  /**
   * arc Font "integer positions" — round glyph quad x/y/width/height to whole
   * pixels when emitting (arc constructs FreeType fonts with integer=true).
   * Default true.
   */
  integer?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Exact FreeType metrics (replaces FreeType's runtime numbers)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Mindustry rasterizes its fonts through arc's FreeTypeFontGenerator with
 * hinting = autoMedium (FT_LOAD_FORCE_AUTOHINT | FT_LOAD_TARGET_NORMAL),
 * size scaled by Scl, and every metric routed through arc's
 * `FreeType.toInt(v) = ((v + 63) & -64) >> 6` (ceil of the 26.6 value).
 * The table below was extracted from the exact font files in
 * public/assets/fonts with the identical algorithm (freetype-py / FreeType
 * 2.13.2; arc bundles 2.14.3 — metric selection is unchanged between the
 * two: font.woff/monospace.woff/icon.ttf set OS/2 USE_TYPO_METRICS, so
 * ascent/descent/height come from the sTypo* fields; tech/logic use hhea).
 *
 * Fields (px, unscaled): ascent/descent = FT_Size_Metrics (descension
 * negative), lineHeight = FT height, capInk = hinted 'M' outline height
 * (Java capChars[0] — BEFORE the `+ abs(shadowOffsetY)` adjustment, which is
 * font-instance specific and applied in measureMetrics), xHeight = hinted
 * 'x' height (icon.ttf: its only xChar is U+F15C), spaceXadvance = hinted
 * advance of ' ' (icon.ttf: notdef, per Java's loadChar behavior), adv =
 * hinted per-glyph advances "cp a advance" (only truly mapped codepoints —
 * Java createGlyph drops getCharIndex()==0).
 */
interface ExactFontMetrics {
  ascent: number;
  descent: number;
  lineHeight: number;
  capInk: number;
  xHeight: number;
  spaceXadvance: number;
  adv: string;
}

/** parsed adv string → (codepoint → advance px) */
interface ParsedExactMetrics extends Omit<ExactFontMetrics, 'adv'> {
  advances: Map<number, number>;
}

const EXACT_METRICS_RAW: Record<string, Record<number, ExactFontMetrics>> = {
  'mindustry-font': { 18: { ascent: 16, descent: -3, lineHeight: 20, capInk: 13, xHeight: 10, spaceXadvance: 6, adv: '32a6 33a5 34a7 35a13 36a10 37a16 38a12 39a4 40a8 41a8 42a10 43a10 44a4 45a10 46a4 47a12 48a17 49a7 50a13 51a13 52a14 53a13 54a13 55a12 56a13 57a13 58a4 59a5 60a9 61a10 62a9 63a12 64a12 65a15 66a14 67a13 68a14 69a13 70a13 71a14 72a15 73a5 74a14 75a14 76a13 77a17 78a15 79a15 80a14 81a15 82a14 83a14 84a14 85a15 86a14 87a18 88a14 89a14 90a13 91a7 92a12 93a6 94a9 95a12 96a10 97a12 98a12 99a11 100a12 101a12 102a10 103a12 104a12 105a4 106a4 107a12 108a6 109a15 110a12 111a12 112a12 113a12 114a10 115a11 116a11 117a12 118a12 119a16 120a13 121a12 122a11 123a8 124a4 125a8 126a11' } },
  'mindustry-mono': { 16: { ascent: 15, descent: -5, lineHeight: 20, capInk: 11, xHeight: 9, spaceXadvance: 10, adv: '32a10 33a10 34a10 35a10 36a10 37a10 38a10 39a10 40a10 41a10 42a10 43a10 44a10 45a10 46a10 47a10 48a10 49a10 50a10 51a10 52a10 53a10 54a10 55a10 56a10 57a10 58a10 59a10 60a10 61a10 62a10 63a10 64a10 65a10 66a10 67a10 68a10 69a10 70a10 71a10 72a10 73a10 74a10 75a10 76a10 77a10 78a10 79a10 80a10 81a10 82a10 83a10 84a10 85a10 86a10 87a10 88a10 89a10 90a10 91a10 92a10 93a10 94a10 95a10 96a10 97a10 98a10 99a10 100a10 101a10 102a10 103a10 104a10 105a10 106a10 107a10 108a10 109a10 110a10 111a10 112a10 113a10 114a10 115a10 116a10 117a10 118a10 119a10 120a10 121a10 122a10 123a10 124a10 125a10 126a10' } },
  'mindustry-icon': {
    30: { ascent: 26, descent: -5, lineHeight: 33, capInk: 0, xHeight: 31, spaceXadvance: 30, adv: '9888a27 59392a30 59393a27 59394a26 59395a26 59396a28 59397a28 59398a17 59399a31 59400a31 59401a26 59402a26 59403a25 59404a13 59405a26 59406a30 59407a25 59408a22 59409a29 59410a30 59411a25 59412a30 59413a24 59414a30 59415a30 59416a29 59417a25 59418a31 59419a27 59420a30 59421a28 59422a27 59423a19 59424a28 59425a26 59426a39 59427a19 59428a30 59429a21 59430a30 59431a25 59432a32 59433a16 59434a42 59435a30 59436a30 59437a24 59438a32 59439a26 59440a33 59441a32 59442a31 59443a30 59444a36 59445a25 59446a25 59447a26 59448a34 59449a19 59450a15 59451a22 59452a31 59453a26 59454a28 59455a28 59456a31 59457a31 59458a15 59459a28 59460a26 59461a28 59468a30 59469a30 59474a26 59475a30 59483a27 59484a30 59485a33 59486a27 59487a30 59489a37 59492a30 59493a30 59495a30 59496a30 59497a30 59498a30 59499a28 59500a30 59501a38 59502a30 59503a25 59504a30 59505a27 59506a30 59507a30 59508a28 59509a30 59510a25 59511a30 59512a33 59513a30 59515a30 59516a30 59517a24 59530a30 59531a40 59532a30 59533a27 59534a48 59535a40 61481a27 61616a24 61672a30 61677a32 61678a32 61686a26 61716a28 61717a32 61728a28 61737a11 61741a32 61787a26 61788a26 61825a26 61893a26 61894a26 61895a26 61896a26 61897a26 62016a39 62017a39 62018a39 62019a39 62020a39 62081a30 62208a26 62216a37' },
    48: { ascent: 41, descent: -8, lineHeight: 52, capInk: 0, xHeight: 49, spaceXadvance: 48, adv: '9888a44 59392a48 59393a43 59394a41 59395a41 59396a45 59397a45 59398a28 59399a50 59400a50 59401a42 59402a41 59403a40 59404a21 59405a42 59406a48 59407a40 59408a35 59409a46 59410a48 59411a40 59412a48 59413a38 59414a48 59415a48 59416a47 59417a40 59418a50 59419a44 59420a48 59421a45 59422a43 59423a31 59424a45 59425a41 59426a63 59427a30 59428a48 59429a34 59430a48 59431a40 59432a51 59433a25 59434a67 59435a48 59436a48 59437a38 59438a51 59439a41 59440a53 59441a51 59442a50 59443a48 59444a58 59445a40 59446a40 59447a41 59448a55 59449a31 59450a25 59451a35 59452a50 59453a42 59454a45 59455a45 59456a50 59457a50 59458a24 59459a45 59460a41 59461a44 59468a48 59469a48 59474a41 59475a48 59483a44 59484a48 59485a52 59486a43 59487a48 59489a59 59492a48 59493a48 59495a48 59496a48 59497a48 59498a48 59499a44 59500a48 59501a60 59502a48 59503a40 59504a48 59505a43 59506a48 59507a48 59508a45 59509a48 59510a40 59511a48 59512a53 59513a48 59515a48 59516a48 59517a38 59530a48 59531a64 59532a48 59533a44 59534a77 59535a64 61481a44 61616a38 61672a48 61677a51 61678a51 61686a41 61716a45 61717a51 61728a45 61737a17 61741a51 61787a41 61788a41 61825a41 61893a41 61894a41 61895a41 61896a41 61897a41 62016a62 62017a62 62018a62 62019a62 62020a62 62081a48 62208a41 62216a59' },
  },
  'mindustry-tech': { 18: { ascent: 14, descent: 0, lineHeight: 14, capInk: 14, xHeight: 14, spaceXadvance: 9, adv: '32a9 33a5 34a10 35a24 36a21 37a21 38a24 39a5 40a10 41a10 42a15 43a23 44a5 45a24 46a5 47a20 48a23 49a13 50a23 51a23 52a23 53a23 54a23 55a23 56a24 57a24 58a5 59a5 60a14 61a24 62a14 63a23 64a44 65a23 66a23 67a24 68a23 69a23 70a23 71a24 72a23 73a5 74a23 75a24 76a23 77a24 78a23 79a23 80a23 81a23 82a23 83a20 84a23 85a23 86a20 87a23 88a24 89a23 90a20 91a10 92a20 93a10 94a20 95a24 96a14 97a23 98a23 99a24 100a23 101a23 102a23 103a24 104a23 105a5 106a23 107a24 108a23 109a23 110a23 111a23 112a23 113a23 114a23 115a20 116a24 117a23 118a20 119a24 120a24 121a23 122a20 123a11 124a5 125a11 126a15' } },
  'mindustry-logic': { 16: { ascent: 10, descent: -4, lineHeight: 13, capInk: 8, xHeight: 6, spaceXadvance: 7, adv: '32a7 33a7 34a7 35a7 36a7 37a7 38a7 39a7 40a7 41a7 42a7 43a7 44a7 45a7 46a7 47a7 48a7 49a7 50a7 51a7 52a7 53a7 54a7 55a7 56a7 57a7 58a7 59a7 60a7 61a7 62a7 63a7 64a7 65a7 66a7 67a7 68a7 69a7 70a7 71a7 72a7 73a7 74a7 75a7 76a7 77a7 78a7 79a7 80a7 81a7 82a7 83a7 84a7 85a7 86a7 87a7 88a7 89a7 90a7 91a7 92a7 93a7 94a7 95a7 96a7 97a7 98a7 99a7 100a7 101a7 102a7 103a7 104a7 105a7 106a7 107a7 108a7 109a7 110a7 111a7 112a7 113a7 114a7 115a7 116a7 117a7 118a7 119a7 120a7 121a7 122a7 123a7 124a7 125a7 126a7' } },
};

const exactMetricsCache = new Map<string, ParsedExactMetrics | null>();

/** Looks up (and lazily parses) the exact metrics for family+size. */
function getExactMetrics(family: string, size: number): ParsedExactMetrics | null {
  const key = `${family}@${size}`;
  const cached = exactMetricsCache.get(key);
  if (cached !== undefined) return cached;
  const raw = EXACT_METRICS_RAW[family]?.[size] ?? null;
  if (raw == null) {
    exactMetricsCache.set(key, null);
    return null;
  }
  const advances = new Map<number, number>();
  for (const token of raw.adv.split(' ')) {
    const a = token.indexOf('a');
    if (a <= 0) continue;
    advances.set(parseInt(token.slice(0, a), 10), parseInt(token.slice(a + 1), 10));
  }
  const parsed: ParsedExactMetrics = {
    ascent: raw.ascent, descent: raw.descent, lineHeight: raw.lineHeight,
    capInk: raw.capInk, xHeight: raw.xHeight, spaceXadvance: raw.spaceXadvance,
    advances,
  };
  exactMetricsCache.set(key, parsed);
  return parsed;
}

// ─────────────────────────────────────────────────────────────────────────────
// FreeType pixel-math helpers (getPixmap gamma, renderCount=2, Pixmap.blend)
// ─────────────────────────────────────────────────────────────────────────────

/** FreeTypeFontParameter.gamma / borderGamma default. */
const FONT_GAMMA = 1.8;

/** alpha LUT: (int)(255 * (c/255)^gamma) — FreeType.Bitmap.getPixmap. */
const GAMMA_LUT = new Uint8Array(256);
for (let c = 0; c < 256; c++) {
  GAMMA_LUT[c] = Math.floor(255 * Math.pow(c / 255, FONT_GAMMA));
}

/** arc Pixmap.blend alpha: srcA + dstA*(1 - srcA/255), integer math. */
function blendAlpha(srcA: number, dstA: number): number {
  return srcA + Math.floor(dstA * (255 - srcA) / 255);
}

/** '#rrggbb' / '#rrggbbaa' → [r,g,b,a∈0..1] (fallback darkGray). */
function parseCssColor(css: string): [number, number, number, number] {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(css.trim());
  if (!m) return [63, 63, 63, 1];
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  const a = m[2] ? parseInt(m[2], 16) / 255 : 1;
  return [r, g, b, a];
}

/** Reusable scratch surface for coverage rasterization (alpha-only reads). */
let scratchCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
let scratchCtx: PackerContext2D | null = null;
let scratchW = 0;
let scratchH = 0;
function getScratch(w: number, h: number): PackerContext2D {
  if (scratchCtx && scratchW >= w && scratchH >= h) return scratchCtx;
  const sw = Math.max(w, scratchW, 64);
  const sh = Math.max(h, scratchH, 64);
  if (typeof OffscreenCanvas !== 'undefined') {
    scratchCanvas = new OffscreenCanvas(sw, sh);
    scratchCtx = (scratchCanvas as OffscreenCanvas).getContext('2d', { willReadFrequently: true })!;
  } else if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    scratchCanvas = c;
    scratchCtx = c.getContext('2d', { willReadFrequently: true })!;
  } else {
    throw new Error('Font: no canvas 2D context available for glyph rasterization');
  }
  scratchW = sw; scratchH = sh;
  return scratchCtx;
}

// ─────────────────────────────────────────────────────────────────────────────
// GlyphLayout
// ─────────────────────────────────────────────────────────────────────────────

/** One same-color segment of a laid-out line. */
export interface GlyphRunInfo {
  /** plain text (markup stripped, '[[' unescaped) */
  text: string;
  /** pen origin of the run's first glyph, relative to the line start (incl. align shift) */
  x: number;
  /** cap-line offset of the line this run is on (lineIndex * down) */
  y: number;
  /** ink width of the run */
  width: number;
  color: Color;
  /** true when the color came from a markup tag (alpha gets multiplied by base) */
  markup: boolean;
  lineIndex: number;
}

/** Simplified GlyphLayout: wrapped lines + colored runs (W1 contract). */
export class GlyphLayout {
  width = 0;
  height = 0;
  lines: { text: string; width: number }[] = [];
  runs: GlyphRunInfo[] = [];

  setText(font: Font, text: string, wrapWidth = 0, align: number = Align.left, color: Color = Color.white): this {
    font.layoutInto(this, text, wrapWidth, align, color);
    return this;
  }
}

/** word token used by the wrap algorithm */
interface Word {
  text: string;
  color: Color;
  markup: boolean;
  ink: number; // ink width of the word (arc run-width math)
  pen: number; // pen advance after this word
  lineOffset: number; // pen origin of the word's first glyph within the line
}

// ─────────────────────────────────────────────────────────────────────────────
// Font
// ─────────────────────────────────────────────────────────────────────────────

export class Font {
  data: FontData;
  /** color applied when draw() gets no color argument */
  readonly color = new Color(1, 1, 1, 1);
  /** true when this font bakes an outline/shadow into its glyphs */
  readonly hasOutline: boolean;
  /**
   * arc Font integer positions (default true — FreeType fonts are built with
   * integer=true in FreeTypeFontGenerator.generateFont): glyph quad x/y/w/h
   * are Math.round'ed at emit so linear filtering never resamples texels.
   */
  integer: boolean;

  readonly faceName: string;
  readonly size: number;
  protected readonly outline: number;
  protected readonly outlineColor: string;
  protected readonly shadowOffset: number;
  protected readonly shadowColor: string;
  protected readonly fallbackFaces: string[];
  /** exact FreeType metrics for (faceName, size), when known */
  protected readonly exact: ParsedExactMetrics | null;

  protected packer = new PixmapPacker(1024, 1024);
  protected pageTextures: (Texture | null)[] = [];
  protected glRef: GL | null = null;
  protected cssFont = '';
  private layoutScratch = new GlyphLayout();
  private wrapRegion: TextureRegion | null = null;

  constructor(faceName: string, size: number, opts?: FontOptions) {
    this.faceName = faceName;
    this.size = size;
    this.outline = opts?.outline ?? 0;
    this.outlineColor = opts?.outlineColor ?? '#3f3f3f';
    this.shadowOffset = opts?.shadowOffset ?? 0;
    this.shadowColor = opts?.shadowColor ?? '#3f3f3f';
    this.fallbackFaces = opts?.fallbackFaces ?? [];
    this.integer = opts?.integer ?? true;
    this.hasOutline = this.outline > 0;
    this.exact = getExactMetrics(faceName, size);
    this.data = new FontData();
    this.buildCssFont();
    this.measureMetrics();
    this.precacheCommon();
  }

  /** Registers a face so fonts can reference it by name (see registerFontFace). */
  static registerFace(name: string, face: FontFace): void {
    registerFontFace(name, face);
  }

  /** Faces registered so far (mostly for diagnostics). */
  static registeredFaces(): Map<string, FontFace> {
    return fontFaces;
  }

  // -- metrics -------------------------------------------------------------

  protected buildCssFont(): void {
    const families = [this.faceName, ...this.fallbackFaces];
    const list = families.map((f) => (/^[A-Za-z0-9_-]+$/.test(f) ? f : `"${f}"`)).join(', ');
    this.cssFont = `${this.size}px ${list}`;
  }

  /** (Re)measures font metrics (call after the face loads); re-rasterizes glyphs. */
  refreshMetrics(): void {
    this.measureMetrics();
    this.data.glyphs.clear();
    this.precacheCommon();
  }

  /**
   * Measures font metrics for the current css font.
   *
   * When the (family, size) pair is one of Mindustry's fonts, the numbers come
   * from FONT_METRICS — the exact FreeType values the Java client computes
   * (see EXACT_METRICS_RAW docs). Otherwise canvas metrics approximate them
   * with FreeType-style rounding (ceil, arc FreeType.toInt semantics).
   *
   * capHeight follows FreeTypeFontGenerator:
   *   capHeight = hinted 'M' height + abs(shadowOffsetY)
   * (the shadow case pushes the ink 2px below the cap line — verified against
   * FontCache.addText + createGlyph yoffset math).
   */
  protected measureMetrics(): void {
    const shadow = this.shadowOffset > 0 ? Math.round(Math.abs(this.shadowOffset)) : 0;
    const ex = this.exact;
    if (ex != null) {
      this.data.capHeight = ex.capInk + shadow;
      this.data.ascent = ex.ascent - this.data.capHeight; // arc: ascent -= capHeight
      this.data.descent = Math.abs(ex.descent);           // y-down: below baseline
      this.data.lineHeight = ex.lineHeight;
      this.data.down = ex.lineHeight;                     // y-down: -lineHeight in arc
      this.data.spaceXadvance = ex.spaceXadvance;
      this.data.xHeight = ex.xHeight;
      return;
    }
    const ctx = getMeasureContext();
    const prev = ctx.font;
    ctx.font = this.cssFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    try {
      const mM = ctx.measureText('M'); // arc capChars[0]
      const mG = ctx.measureText('Mg');
      const capH = Math.ceil(mM.actualBoundingBoxAscent || (mG as TextMetrics).actualBoundingBoxAscent || this.size * 0.7);
      const fba = (mG as TextMetrics).fontBoundingBoxAscent ?? capH * 1.35;
      const fbd = (mG as TextMetrics).fontBoundingBoxDescent ?? Math.ceil(mG.actualBoundingBoxDescent || this.size * 0.22);
      this.data.capHeight = capH + shadow;
      this.data.ascent = Math.ceil(fba) - this.data.capHeight;
      this.data.descent = Math.max(1, Math.ceil(fbd));
      this.data.lineHeight = Math.ceil(fba + fbd);
      this.data.down = this.data.lineHeight;
      this.data.spaceXadvance = Math.max(1, Math.ceil(ctx.measureText(' ').width || this.size * 0.28));
      this.data.xHeight = Math.ceil(ctx.measureText('x').actualBoundingBoxAscent || this.size * 0.45);
    } finally {
      ctx.font = prev;
    }
  }

  /** Exact hinted advance for a codepoint, or null when not in the table. */
  protected exactAdvance(cp: number): number | null {
    return this.exact?.advances.get(cp) ?? null;
  }

  /** Rasterizes the common ASCII set so early frames don't rasterize mid-draw. */
  protected precacheCommon(): void {
    this.ensureGlyphs('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;!@#%()[]{}-+/\'"');
  }

  get capHeight(): number { return this.data.capHeight; }
  get lineHeight(): number { return this.data.lineHeight; }
  get spaceXadvance(): number { return this.data.spaceXadvance; }
  get xHeight(): number { return this.data.xHeight; }
  /** arc Font.getAscent — distance from the cap line to the top of the ascent. */
  get ascent(): number { return this.data.ascent; }
  /** distance from the baseline to the lowest glyph extent (|arc descent|). */
  get descent(): number { return this.data.descent; }
  getScaleX(): number { return this.data.scaleX; }
  getScaleY(): number { return this.data.scaleY; }

  /** arc Font.setUseIntegerPositions. */
  setUseIntegerPositions(use: boolean): void { this.integer = use; }
  /** arc Font.usesIntegerPositions. */
  usesIntegerPositions(): boolean { return this.integer; }

  /** arc Font.setScale — affects metrics and drawing. */
  setScale(scale: number): this {
    this.data.setScale(scale, scale);
    return this;
  }

  // -- glyph cache -----------------------------------------------------------

  /** Rasterizes every codepoint of `text` not yet cached (CJK lazy path). */
  ensureGlyphs(text: string): void {
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      if (cp === 10 || cp === 13) continue;
      if (!this.data.glyphs.has(cp)) this.rasterize(cp);
    }
  }

  /** Rasterizes one codepoint into the packer and caches it. */
  protected rasterize(cp: number): Glyph {
    const ch = String.fromCodePoint(cp);
    const ctx = getMeasureContext();
    const prevFont = ctx.font;
    ctx.font = this.cssFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let glyph: Glyph;
    try {
      const m = ctx.measureText(ch);

      if (ch === ' ' || ch === '\t' || ch === '\u00a0') {
        const advance = ch === '\t'
          ? Math.ceil(this.data.spaceXadvance * 4)
          : this.exactAdvance(cp) ?? Math.ceil(m.width || this.data.spaceXadvance);
        glyph = blankGlyph(cp, advance);
        glyph.fixedWidth = ch === '\t';
        this.data.glyphs.set(cp, glyph);
        return glyph;
      }

      const bbLeft = (m as TextMetrics).actualBoundingBoxLeft ?? 0;
      const bbRight = (m as TextMetrics).actualBoundingBoxRight ?? m.width;
      const bbAscent = (m as TextMetrics).actualBoundingBoxAscent ?? this.data.capHeight;
      const bbDescent = (m as TextMetrics).actualBoundingBoxDescent ?? 2;

      const outline = this.outline;
      const shadowExtra = this.shadowOffset > 0 ? Math.ceil(this.shadowOffset) : 0;
      const boxLeft = Math.floor(-bbLeft) - outline;
      const boxRight = Math.ceil(bbRight) + outline;
      const boxTop = Math.floor(-bbAscent) - outline;
      const boxBottom = Math.ceil(bbDescent) + outline + shadowExtra;
      let srcW = boxRight - boxLeft;
      let srcH = boxBottom - boxTop;
      if (srcW <= 0 || srcH <= 0) {
        glyph = blankGlyph(cp, this.exactAdvance(cp) ?? Math.ceil(m.width || 1));
        this.data.glyphs.set(cp, glyph);
        return glyph;
      }
      if (srcW > 1024 || srcH > 1024) {
        srcW = Math.min(srcW, 1024);
        srcH = Math.min(srcH, 1024);
      }

      const region = this.packer.pack(srcW, srcH);
      this.rasterizePixels(region, ch, boxLeft, boxTop, srcW, srcH);

      const pageImage = this.packer.pageImages[region.page];
      const pageW = pageImage ? pageImage.width : this.packer.pageWidth;
      const pageH = pageImage ? pageImage.height : this.packer.pageHeight;

      glyph = {
        id: cp,
        page: region.page,
        srcX: region.x, srcY: region.y, srcW, srcH,
        xoffset: boxLeft,
        yoffset: this.data.capHeight + boxTop,
        // arc: xadvance = FreeType.toInt(hinted advance) (+ borderWidth + spaceX,
        // which cancel out for Mindustry's outline font and are 0 elsewhere)
        xadvance: this.exactAdvance(cp) ?? Math.ceil(m.width || 1),
        width: srcW, height: srcH,
        u: region.x / pageW,
        u2: (region.x + srcW) / pageW,
        v: 1 - (region.y + srcH) / pageH,
        v2: 1 - region.y / pageH,
        texture: this.pageTextures[region.page] ?? null,
        fixedWidth: false,
      };
      if (this.glRef && this.packer.pageDirty[region.page]) this.uploadPage(region.page);
    } finally {
      ctx.font = prevFont;
    }
    this.data.glyphs.set(cp, glyph);
    return glyph;
  }

  /**
   * Renders the glyph pixels into `region` of the packer page, replicating
   * FreeTypeFontGenerator.createGlyph's pixmap pipeline exactly:
   *
   *   main   = Bitmap.getPixmap(color, gamma=1.8)   alpha = 255*(cov/255)^1.8
   *   border = stroked silhouette, gamma'd, UNDER main
   *   shadow = composite silhouette in shadowColor, offset +shadowOffsetY
   *   main is composited over the layer below renderCount (2) times:
   *     (M over M) over L  — Porter-Duff OVER is associative, so the doubled
   *     main D = (color, a + a*(1-a)) over the lower layer L is exact.
   *
   * Compositing uses arc Pixmap.blend's integer straight-alpha OVER math.
   * Output is written un-premultiplied via putImageData (raw replacement).
   */
  protected rasterizePixels(
    region: { page: number; x: number; y: number },
    ch: string, boxLeft: number, boxTop: number, srcW: number, srcH: number,
  ): void {
    const sctx = getScratch(srcW, srcH);
    sctx.clearRect(0, 0, srcW, srcH);
    sctx.save();
    sctx.translate(-boxLeft, -boxTop);
    sctx.font = this.cssFont;
    sctx.textAlign = 'left';
    sctx.textBaseline = 'alphabetic';

    // border coverage (outline fonts): white stroke on transparent, alpha only
    let borderCov: Uint8ClampedArray | null = null;
    if (this.outline > 0) {
      sctx.strokeStyle = '#ffffff';
      sctx.lineWidth = this.outline * 2; // canvas strokes center on the path
      sctx.lineJoin = 'round';
      sctx.miterLimit = 2;
      sctx.strokeText(ch, 0, 0);
      borderCov = sctx.getImageData(0, 0, srcW, srcH).data;
      sctx.clearRect(0, 0, srcW, srcH);
    }
    // main glyph coverage: white fill on transparent (alpha = AA coverage)
    sctx.fillStyle = '#ffffff';
    sctx.fillText(ch, 0, 0);
    const mainCov = sctx.getImageData(0, 0, srcW, srcH).data;
    sctx.restore();

    const hasBorder = borderCov != null;
    const [br, bgc, bbc, ba] = parseCssColor(this.outlineColor);
    const [src, sgc, sbc, sa] = parseCssColor(this.shadowColor);
    const shadowOff = this.shadowOffset > 0 ? Math.round(this.shadowOffset) : 0;
    const n = srcW * srcH;

    // per-pixel alphas: gA = gamma'd main, bA = gamma'd border,
    // aC1 = single main-over-border composite (the shadow's source),
    // dMain = double-rendered main (M over M)
    const gA = new Uint16Array(n);
    const bA = hasBorder ? new Uint16Array(n) : null;
    const aC1 = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const g = GAMMA_LUT[mainCov[i * 4 + 3]];
      gA[i] = g;
      const b = hasBorder ? Math.floor(GAMMA_LUT[borderCov![i * 4 + 3]] * ba) : 0;
      if (bA) bA[i] = b;
      aC1[i] = hasBorder ? blendAlpha(g, b) : g;
    }

    // layer = D over (border): D = (white, dMain) — M over M
    // rgbL/aL follow Pixmap.blend with src = D, dst = border
    const out = new ImageData(srcW, srcH);
    const dst = out.data;
    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const i = y * srcW + x;
        const dMain = blendAlpha(gA[i], gA[i]); // renderCount = 2
        let aL: number, rL: number, gL: number, bL: number;
        if (hasBorder) {
          const b = bA![i];
          const dstW = Math.floor(b * (255 - dMain) / 255);
          aL = dMain + dstW;
          if (aL <= 0) continue;
          rL = Math.floor((255 * dMain + br * dstW) / aL);
          gL = Math.floor((255 * dMain + bgc * dstW) / aL);
          bL = Math.floor((255 * dMain + bbc * dstW) / aL);
        } else {
          aL = dMain;
          rL = 255; gL = 255; bL = 255;
          if (aL <= 0) {
            // no glyph here — the shadow may still cover this pixel
            if (shadowOff <= 0 || y < shadowOff) continue;
          }
        }

        let aF = aL, rF = rL, gF = gL, bF = bL;
        if (shadowOff > 0 && hasBorder) {
          // Java: the bordered composite itself is drawn over the shadow
          // pixmap renderCount (2) times → C1 over C1 (RGB unchanged)
          aF = blendAlpha(aL, aL);
        }
        if (shadowOff > 0 && y >= shadowOff) {
          // shadow source alpha = the (pre-shadow) composite alpha of the
          // pixel shadowOffsetY above, times shadowColor.a
          const sSrc = aC1[i - shadowOff * srcW];
          if (sSrc > 0) {
            const sAA = Math.floor(sSrc * sa);
            const dstW = Math.floor(sAA * (255 - aF) / 255);
            const a2 = aF + dstW;
            if (a2 > 0) {
              rF = Math.floor((rL * aF + src * dstW) / a2);
              gF = Math.floor((gL * aF + sgc * dstW) / a2);
              bF = Math.floor((bL * aF + sbc * dstW) / a2);
              aF = a2;
            }
          }
        }

        const o = i * 4;
        dst[o] = rF;
        dst[o + 1] = gF;
        dst[o + 2] = bF;
        dst[o + 3] = aF;
      }
    }

    const pageCtx = this.packer.getPageImage(region.page).getContext('2d') as PackerContext2D;
    pageCtx.putImageData(out, region.x, region.y);
    this.packer.pageDirty[region.page] = true;
  }

  glyphFor(cp: number): Glyph | null {
    return this.data.getGlyph(cp);
  }

  // -- GL ----------------------------------------------------------------------

  /** Creates GL textures for the packer pages and uploads dirty pages. */
  initGL(gl: GL): void {
    // GL context change (Fast Refresh swapped the canvas): glyph pages bound
    // to the dead context are unusable on the new one — rebuild them.
    if (this.pageTextures.length > 0 && this.pageTextures[0]?.glContext !== gl.raw) {
      for (const t of this.pageTextures) {
        try { t?.dispose(); } catch { /* dead context — ignore */ }
      }
      this.pageTextures = [];
      for (let i = 0; i < this.packer.pageCount; i++) this.packer.pageDirty[i] = true;
    }
    this.glRef = gl;
    for (let i = 0; i < this.packer.pageCount; i++) {
      if (!this.pageTextures[i]) {
        this.pageTextures[i] = Texture.empty(gl.raw, this.packer.pageWidth, this.packer.pageHeight);
        this.pageTextures[i]!.setFilter('linear', 'linear');
        this.packer.pageDirty[i] = true;
      }
      if (this.packer.pageDirty[i]) this.uploadPage(i);
    }
    // patch glyph texture references (glyphs rasterized before initGL)
    for (const g of this.data.glyphs.values()) {
      if (g.page >= 0) g.texture = this.pageTextures[g.page] ?? null;
    }
  }

  /** Re-uploads page i (whole-page upload keeps the flip-Y convention). */
  protected uploadPage(page: number): void {
    const gl = this.glRef;
    const image = this.packer.pageImages[page];
    const tex = this.pageTextures[page];
    if (!gl || !image || !tex || !tex.glTexture) return;
    const raw = gl.raw;
    raw.bindTexture(raw.TEXTURE_2D, tex.glTexture);
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, true);
    raw.texImage2D(raw.TEXTURE_2D, 0, raw.RGBA, raw.RGBA, raw.UNSIGNED_BYTE, image as unknown as TexImageSource);
    tex.width = image.width;
    tex.height = image.height;
    this.packer.pageDirty[page] = false;
  }

  /** First page as a region (Mindustry Fonts.getGlyph-style access). */
  getRegion(): TextureRegion | null {
    const tex = this.pageTextures[0];
    if (!tex) return null;
    if (!this.wrapRegion) this.wrapRegion = new TextureRegion();
    this.wrapRegion.texture = tex;
    this.wrapRegion.u = 0; this.wrapRegion.v = 0;
    this.wrapRegion.u2 = 1; this.wrapRegion.v2 = 1;
    this.wrapRegion.width = tex.width; this.wrapRegion.height = tex.height;
    return this.wrapRegion;
  }

  dispose(): void {
    for (const t of this.pageTextures) t?.dispose();
    this.pageTextures = [];
  }

  // -- measurement ---------------------------------------------------------------

  /**
   * Ink width / trailing pen of a text fragment (arc getGlyphs + adjustLastGlyph
   * math with padLeft/Right = 0; the first glyph gets the -xoffset adjustment).
   */
  protected runInk(text: string): { ink: number; pen: number } {
    let pen = 0;
    let prev: Glyph | null = null;
    const sx = this.data.scaleX;
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      const g = this.data.getGlyph(cp);
      if (g == null) continue;
      if (prev == null) {
        pen = g.fixedWidth ? 0 : -g.xoffset * sx;
      } else {
        pen += prev.xadvance * sx;
      }
      prev = g;
    }
    if (prev == null) return { ink: 0, pen: 0 };
    const lastWidth = prev.fixedWidth ? prev.xadvance * sx : (prev.width + prev.xoffset) * sx;
    return { ink: pen + lastWidth, pen: pen + prev.xadvance * sx };
  }

  /** Plain-text width (markup stripped), max over lines, in current scale. */
  getWidth(text: string): number {
    return this.getLayout(text).width;
  }

  /** Layout height: capHeight + (lineCount-1) * lineHeight (arc formula, y-down). */
  getHeight(text: string): number {
    return this.getLayout(text).height;
  }

  /** Measures and returns a fresh layout. */
  getLayout(text: string, wrapWidth = 0, align: number = Align.left): GlyphLayout {
    const layout = new GlyphLayout();
    this.layoutInto(layout, text, wrapWidth, align, Color.white);
    return layout;
  }

  // -- layout (markup parse + word wrap) --------------------------------------

  /** Internal: fills `out` with the laid-out runs/lines of `text`. */
  layoutInto(out: GlyphLayout, text: string, wrapWidth: number, align: number, baseColor: Color): void {
    out.lines.length = 0;
    out.runs.length = 0;
    if (text.length === 0) {
      out.width = 0;
      out.height = this.data.capHeight;
      return;
    }
    this.ensureGlyphs(text);

    const sx = this.data.scaleX;
    const markup = this.data.markupEnabled;
    const wrap = wrapWidth > this.data.spaceXadvance * sx * 3;

    // 1. tokenize into per-paragraph colored words
    const paragraphs: Word[][] = [];
    let words: Word[] = [];
    const colorStack: Color[] = [baseColor];
    let cur = '';
    let i = 0;
    const flushWord = (): void => {
      if (cur.length === 0) return;
      const color = colorStack[colorStack.length - 1];
      const { ink, pen } = this.runInk(cur);
      words.push({ text: cur, color: color.cpy(), markup: colorStack.length > 1, ink, pen, lineOffset: 0 });
      cur = '';
    };
    const parseAt = (idx: number): { push: boolean; color: Color | null; next: number } | null => {
      const start = idx + 1;
      if (start >= text.length) return null;
      const first = text[start];
      if (first === '[') return null; // escape handled by caller
      if (first === ']') return { push: false, color: null, next: start + 1 };
      if (first === '#') {
        let colorInt = 0;
        for (let j = start + 1; j < text.length; j++) {
          const ch = text[j];
          if (ch === ']') {
            const digits = j - start - 1;
            if (digits < 1 || digits > 8 || digits === 7) return null;
            if (digits <= 6) colorInt = (colorInt << 4) | 0xff;
            return { push: true, color: new Color().rgba8888(colorInt >>> 0), next: j + 1 };
          }
          let v: number;
          if (ch >= '0' && ch <= '9') v = ch.charCodeAt(0) - 48;
          else if (ch >= 'a' && ch <= 'f') v = ch.charCodeAt(0) - 87;
          else if (ch >= 'A' && ch <= 'F') v = ch.charCodeAt(0) - 55;
          else return null;
          colorInt = colorInt * 16 + v;
        }
        return null;
      }
      const close = text.indexOf(']', start);
      if (close === -1) return null;
      const name = text.substring(start, close);
      const named = Colors.get(name) ?? Colors.get(name.toLowerCase());
      if (named == null) return null;
      return { push: true, color: named.cpy(), next: close + 1 };
    };
    while (i < text.length) {
      const c = text[i];
      if (c === '\n') {
        flushWord();
        paragraphs.push(words);
        words = [];
        i++;
        continue;
      }
      if (markup && c === '[') {
        const parsed = parseAt(i);
        if (parsed != null) {
          flushWord();
          if (parsed.push) colorStack.push(parsed.color!);
          else if (colorStack.length > 1) colorStack.pop();
          i = parsed.next;
          continue;
        }
        if (i + 1 < text.length && text[i + 1] === '[') {
          cur += '[';
          i += 2;
          continue;
        }
        cur += '[';
        i++;
        continue;
      }
      if (c === ' ' || c === '\t') {
        flushWord();
        let sp = '';
        while (i < text.length && (text[i] === ' ' || text[i] === '\t')) { sp += text[i]; i++; }
        const { ink, pen } = this.runInk(sp);
        words.push({ text: sp, color: colorStack[colorStack.length - 1].cpy(), markup: colorStack.length > 1, ink, pen, lineOffset: 0 });
        continue;
      }
      cur += c;
      i++;
    }
    flushWord();
    paragraphs.push(words);

    // 2. wrap words into lines (word wrap at whitespace; hard-break long words)
    const lineWords: Word[][] = [];
    for (const para of paragraphs) {
      let line: Word[] = [];
      let lineWidth = 0;
      let started = false;
      let paraStarted = false;
      const pushLine = (): void => {
        // trim trailing space words
        while (line.length > 0 && line[line.length - 1].text.trim().length === 0) line.pop();
        lineWords.push(line);
        line = [];
        lineWidth = 0;
        started = false;
      };
      const appendWord = (w: Word): void => {
        if (!started) {
          w.lineOffset = 0;
          lineWidth = w.ink;
          started = true;
        } else {
          w.lineOffset = lineWidth;
          lineWidth += w.ink;
        }
        line.push(w);
      };
      for (const w of para) {
        const isSpace = w.text.trim().length === 0;
        if (wrap && started && !isSpace && lineWidth + w.ink > wrapWidth) {
          pushLine();
          // drop leading whitespace on the new line
          if (isSpace) continue;
        }
        if (wrap && !started && isSpace && paraStarted) continue;
        if (wrap && !started && !isSpace && w.ink > wrapWidth) {
          // hard-break a single overlong word by glyphs
          let chunk = '';
          let chunkInk = 0;
          for (const ch of w.text) {
            const cp = ch.codePointAt(0)!;
            const g = this.data.getGlyph(cp);
            const adv = g ? g.xadvance * sx : 0;
            if (chunk.length > 0 && chunkInk + adv > wrapWidth) {
              const { ink, pen } = this.runInk(chunk);
              appendWord({ text: chunk, color: w.color, markup: w.markup, ink, pen, lineOffset: 0 });
              pushLine();
              chunk = '';
              chunkInk = 0;
            }
            chunk += ch;
            chunkInk += adv;
          }
          if (chunk.length > 0) {
            const { ink, pen } = this.runInk(chunk);
            appendWord({ text: chunk, color: w.color, markup: w.markup, ink, pen, lineOffset: 0 });
          }
          paraStarted = true;
          continue;
        }
        appendWord(w);
        paraStarted = true;
      }
      pushLine();
    }

    // 3. emit lines + runs (exact pen walk per line, arc advance math)
    let maxWidth = 0;
    for (let li = 0; li < lineWords.length; li++) {
      const ws = lineWords[li];
      let lineText = '';
      let pen = 0;
      let prev: Glyph | null = null;

      interface RunAcc { text: string; color: Color; markup: boolean; start: number; endPen: number; last: Glyph | null; }
      let acc: RunAcc | null = null;
      const accs: RunAcc[] = [];
      const sameColor = (a: Color, b: Color): boolean =>
        a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
      for (const w of ws) {
        lineText += w.text;
        if (acc && acc.markup === w.markup && sameColor(acc.color, w.color)) {
          acc.text += w.text;
        } else {
          acc = { text: w.text, color: w.color, markup: w.markup, start: w.lineOffset, endPen: pen, last: prev };
          accs.push(acc);
        }
        for (const ch of w.text) {
          const cp = ch.codePointAt(0)!;
          const g = this.data.getGlyph(cp);
          if (g == null) continue;
          if (prev == null) pen += g.fixedWidth ? 0 : -g.xoffset * sx;
          else pen += prev.xadvance * sx;
          prev = g;
        }
        if (acc) { acc.endPen = pen; acc.last = prev; }
      }
      const lastVisual = prev == null ? 0
        : prev.fixedWidth ? prev.xadvance * sx : (prev.width + prev.xoffset) * sx;
      const lineWidth = pen + lastVisual;

      // arc GlyphLayout: alignment applies whenever halign != left — with
      // targetWidth 0 (no wrap), center shifts each line by -lineWidth/2 and
      // right by -lineWidth, so the text is centered/right-aligned around x.
      let shift = 0;
      if ((align & Align.left) === 0) {
        shift = wrapWidth - lineWidth;
        if ((align & Align.right) === 0) shift /= 2; // center
      }
      for (const a of accs) {
        const aLast = a.last;
        const aEnd = a.endPen;
        const aWidth = aLast == null ? 0
          : aLast.fixedWidth ? (aEnd - a.start + aLast.xadvance * sx)
            : (aEnd - a.start + (aLast.width + aLast.xoffset) * sx);
        out.runs.push({
          text: a.text,
          x: shift + a.start,
          y: li * this.data.down,
          width: aWidth,
          color: a.color,
          markup: a.markup,
          lineIndex: li,
        });
      }
      out.lines.push({ text: lineText, width: lineWidth });
      maxWidth = Math.max(maxWidth, lineWidth);
    }

    out.width = maxWidth;
    out.height = this.data.capHeight + Math.max(0, lineWords.length - 1) * this.data.down;
  }

  /** Removes markup tags; `[[` becomes `[` (plain measurement / search text). */
  stripMarkup(text: string): string {
    if (text.indexOf('[') === -1) return text;
    const saved = this.data.markupEnabled;
    this.data.markupEnabled = true;
    let out = '';
    let i = 0;
    const parseAt = (idx: number): number => {
      // returns chars consumed by the tag, or -1 when not a valid tag
      const start = idx + 1;
      if (start >= text.length) return -1;
      const first = text[start];
      if (first === '[') return -1;
      if (first === ']') return 2; // "[]" pop tag consumes both chars
      if (first === '#') {
        let digits = 0;
        for (let j = start + 1; j < text.length; j++) {
          const ch = text[j];
          if (ch === ']') {
            if (digits < 1 || digits > 8 || digits === 7) return -1;
            return j - idx + 1;
          }
          digits++;
        }
        return -1;
      }
      const close = text.indexOf(']', start);
      if (close === -1) return -1;
      const name = text.substring(start, close);
      if ((Colors.get(name) ?? Colors.get(name.toLowerCase())) == null) return -1;
      return close - idx + 1;
    };
    try {
      while (i < text.length) {
        const c = text[i];
        if (c === '[') {
          const len = parseAt(i);
          if (len > 0) { i += len; continue; }
          if (i + 1 < text.length && text[i + 1] === '[') { out += '['; i += 2; continue; }
          out += '[';
          i++;
          continue;
        }
        out += c;
        i++;
      }
    } finally {
      this.data.markupEnabled = saved;
    }
    return out;
  }

  // -- draw --------------------------------------------------------------------

  /**
   * Draws text. y = cap-line of the first line (see file docs). Markup colors
   * replace the base color per run (alpha multiplied by the base alpha).
   */
  draw(text: string, x: number, y: number, color?: number | Color, align?: number, wrapWidth?: number): GlyphLayout {
    const base = color == null ? this.color : (color instanceof Color ? color : new Color().rgba8888(color >>> 0));
    const halign = align ?? Align.left;
    const layout = this.layoutScratch;
    this.layoutInto(layout, text, wrapWidth ?? 0, halign, base);
    this.drawLayout(layout, x, y, base);
    return layout;
  }

  /** Wrapping draw (arc Font.draw(targetWidth, halign, wrap)). */
  drawWrapped(text: string, x: number, y: number, wrapWidth: number, align: number = Align.left, color?: number | Color): GlyphLayout {
    return this.draw(text, x, y, color, align, wrapWidth);
  }

  /** Draws a pre-built layout (arc Font.draw(GlyphLayout, x, y)). */
  drawLayout(layout: GlyphLayout, x: number, y: number, base: Color): void {
    const batch = Draw.batch;
    if (!batch) return;
    const d = this.data;
    const sx = d.scaleX, sy = d.scaleY;
    let prev: Glyph | null = null;
    let curLine = -1;
    for (const run of layout.runs) {
      if (run.lineIndex !== curLine) {
        prev = null;
        curLine = run.lineIndex;
      }
      const runColor = tmpColor1;
      if (run.markup) {
        runColor.setc(run.color);
        runColor.a = run.color.a * base.a;
      } else {
        runColor.setc(base);
      }
      const packed = packColor(runColor.r, runColor.g, runColor.b, runColor.a);
      const lineCapY = y + run.y;
      let pen = x + run.x;
      for (const ch of run.text) {
        const cp = ch.codePointAt(0)!;
        const g = this.data.getGlyph(cp);
        if (g == null) continue;
        if (prev == null) {
          pen += g.fixedWidth ? 0 : -g.xoffset * sx;
        } else {
          pen += prev.xadvance * sx;
        }
        if (g.texture != null && g.width > 0 && g.height > 0) {
          let gx = pen + g.xoffset * sx;
          let gy = lineCapY + g.yoffset * sy;
          let gw = g.width * sx;
          let gh = g.height * sy;
          // Java: FontCache.addGlyph rounds the quad rect when the font uses
          // integer positions (FreeType fonts are built with integer=true —
          // FreeTypeFontGenerator L202 `new Font(data, data.regions, true)`);
          // fractional quads would make the linear-filtered glyph pages
          // resample every texel → soft/deformed text.
          if (this.integer) {
            gx = Math.round(gx);
            gy = Math.round(gy);
            gw = Math.round(gw);
            gh = Math.round(gh);
          }
          const gx2 = gx + gw;
          const gy2 = gy + gh;
          batch.quadTex(
            g.texture,
            gx, gy, gx, gy2, gx2, gy2, gx2, gy,
            g.u, g.v2, g.u, g.v, g.u2, g.v, g.u2, g.v2,
            packed, packed, packed, packed,
          );
        }
        prev = g;
      }
    }
  }
}

const tmpColor1 = new Color();

// ─────────────────────────────────────────────────────────────────────────────
// Mindustry color registry (arc Colors.reset + UI.java + Pal.java)
// ─────────────────────────────────────────────────────────────────────────────

function put(name: string, hex: string, alpha = 1): void {
  const c = new Color().setHex(hex);
  c.a = alpha;
  Colors.set(name, c);
}

/**
 * Installs the full markup color palette:
 *  - arc Colors.reset() base set (lower + UPPER case keys, arc values)
 *  - Mindustry UI.java additions (accent, unlaunched, highlight, stat, negstat)
 *  - every Pal.* color (markup usage like [accent], [lightgray], [stat]...)
 * Idempotent.
 */
export function registerMindustryColors(): void {
  // arc base colors (Color.java statics; GREEN/RED overridden for visuals)
  const base: Record<string, string> = {
    clear: '#00000000', black: '#000000',
    white: '#ffffff', lightgray: '#bfbfbf', gray: '#7f7f7f', darkgray: '#3f3f3f',
    blue: '#4169e1', navy: '#000080', royal: '#4169e1', slate: '#708090', sky: '#87ceeb',
    cyan: '#00ffff', teal: '#008080',
    green: '#38d667', acid: '#7fff00', lime: '#32cd32', forest: '#228b22', olive: '#6b8e23',
    yellow: '#ffff00', gold: '#ffd700', goldenrod: '#daa520', orange: '#ffa500',
    brown: '#8b4513', tan: '#d2b48c', brick: '#b22222',
    red: '#e55454', scarlet: '#ff341c', crimson: '#dc143c', coral: '#ff7f50',
    salmon: '#fa8072', pink: '#ff69b4', magenta: '#ff00ff',
    purple: '#a020f0', violet: '#ee82ee', maroon: '#b03060',
  };
  for (const [name, hex] of Object.entries(base)) {
    put(name, hex);
    put(name.toUpperCase(), hex);
  }
  // alternate spellings arc registers
  Colors.set('lightgrey', Colors.get('lightgray')!);
  Colors.set('grey', Colors.get('gray')!);
  Colors.set('darkgrey', Colors.get('darkgray')!);

  // Mindustry UI.java
  put('accent', '#ffd37f');
  put('unlaunched', '#8982ed');
  putC('highlight', new Color().setHex('#ffd37f').lerp(Color.white, 0.3));
  put('stat', '#ffd37f');
  put('negstat', '#e55454');
  put('negativeStat', '#e55454');

  // Pal.java — every color field under its Pal name
  const pal: Record<string, string> = {
    water: '#596ab8', darkOutline: '#2d2f39', thoriumPink: '#f9a3c7', coalBlack: '#272727',
    items: '#2ea756', command: '#eab678',
    sap: '#665c9f', sapBullet: '#bf92f9', sapBulletBack: '#6d56bf',
    regen: '#d1efff', reactorPurple: '#bf92f9', reactorPurple2: '#8a73c6', spore: '#7457ce',
    bulletYellow: '#fff8e8', bulletYellowBack: '#f9c27a',
    darkMetal: '#6e7080', darkerMetal: '#565666', darkestMetal: '#38393f',
    missileYellow: '#ffd2ae', missileYellowBack: '#e58956', meltdownHit: '#ffb98b',
    plastaniumBack: '#d8d97f', plastaniumFront: '#fffac6',
    lightFlame: '#ffdd55', darkFlame: '#db401c', lightPyraFlame: '#ffb855', darkPyraFlame: '#db661c',
    turretHeat: '#ab3400', lightOrange: '#f68021', lightishOrange: '#f8ad42', lighterOrange: '#f6e096',
    lightishGray: '#a2a2a2', darkishGray: '#4d4d4d', darkerGray: '#333333', darkestGray: '#1a1a1a',
    darkestestGray: '#0d0d0d', ammo: '#ff8947', rubble: '#1c1817',
    boostTo: '#ffad4d', boostFrom: '#ff7f57', lancerLaser: '#a9d8ff',
    stoneGray: '#8f8f8f', engine: '#ffbb64', yellowBoltFront: '#ffd27e',
    health: '#ff341c', heal: '#98ffa9', bar: '#708090',
    accentBack: '#d4816b', place: '#6335f8', remove: '#e55454', noplace: '#ffa697',
    removeBack: '#a73e3e', placeRotate: '#ffd37f', breakInvalid: '#d44b3d', range: '#f4ba6e',
    power: '#fbad67', powerBar: '#ec7b4c', powerLight: '#fbd367', placing: '#ffd37f',
    unitFront: '#ffa665', unitBack: '#d06b53', lightTrail: '#ffe2a9', surge: '#f3e979',
    plastanium: '#a1b46e', redSpark: '#fbb97f', orangeSpark: '#d2b29c',
    redDust: '#ffa480', redderDust: '#ff7b69', plasticSmoke: '#f1e479', adminChat: '#ff4000',
    neoplasmOutline: '#2e191d', neoplasm1: '#f98f4a', neoplasmMid: '#e05438', neoplasm2: '#9e172c',
    neoplasmAcid: '#8ead44', neoplasmAcidGlow: '#68e43e',
    logicBlocks: '#d4816b', logicControl: '#6bb2b2', logicOperations: '#877bad',
    logicIo: '#a08a8a', logicUnits: '#c7b59d', logicWorld: '#6b84d4',
    berylShot: '#b1dd7e', tungstenShot: '#768a9a', plasticBurn: '#e9ead3', muddy: '#432722',
    redLight: '#feb380', slagOrange: '#ffa166', techBlue: '#8ca9e8', vent: '#6b4e4e', vent2: '#3b2a2a',
    copperAmmoFront: '#eac1a8', copperAmmoBack: '#d39169',
    graphiteAmmoBack: '#7d89d8', graphiteAmmoFront: '#dae1ee',
    siliconAmmoBack: '#707594', siliconAmmoFront: '#999ba0',
    glassAmmoBack: '#b9c9df', glassAmmoFront: '#ffffff',
    scrapAmmoFront: '#f5e0cc', scrapAmmoBack: '#d8887e',
    surgeAmmoFront: '#ffffff', surgeAmmoBack: '#f3e979',
    blastAmmoBack: '#e9665b', blastAmmoFront: '#eeab89',
    thoriumAmmoBack: '#f595be', thoriumAmmoFront: '#ffffff',
  };
  for (const [name, hex] of Object.entries(pal)) {
    put(name, hex);
  }
  // Pal colors that are derived Color objects in Java
  Colors.set('suppress', new Color().setHex('#665c9f').mulFloat(1.6));
  put('shadow', '#000000', 0.22);
  put('shield', '#ffd37f', 0.7);
  put('gray', '#454545'); // Pal.gray overrides arc gray for Mindustry markup
}

function putC(name: string, c: Color): void {
  Colors.set(name, c);
}
