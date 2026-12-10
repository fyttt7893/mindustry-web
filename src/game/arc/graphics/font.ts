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
 *   - every renderCount(2) composite is a SEQUENTIAL draw of the single
 *     gamma'd mainPixmap over the current page (border pixmap, then the
 *     shadow stamp) — integer OVER is not associative (±1 on ~22%/~46% of
 *     alpha/rgb inputs), so Java's draw order is replicated exactly,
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
 * ─── W17-A3: physical-px rasterization (mobile; R9-5 root causes 1+3) ───────
 * Java rasterizes its fonts at PHYSICAL px (Fonts.java L248-256,
 * FreetypeFontLoader.loadSync: size = (int)(Scl.scl(size)) and the outline
 * font's borderWidth = Scl.scl(2f), where arc Scl is the PHYSICAL-space
 * factor — Scl.java L33, density 3 → 2 → def/outline raster 36px, border 4px)
 * and draws them at scale 1 in a physical-pixel scene. The port's scene is
 * CSS px with the GL backing store at CSS × dpr (webapp.ts applyResize), so
 * the Font ctor rasterizes at rasterSize = (int)(size × Scl.scl × dpr) with
 * INTEGER outline/shadow/box math (FreeType bitmaps are integral by
 * construction; the old 12-CSS-px raster with a fractional 1.333px outline
 * produced non-integer ImageData dims → [EnforceRange] TypeError mid-draw =
 * the R9-5 "text disappears, icons remain" symptom) and stores every LAYOUT
 * metric (advances, offsets, FontData metrics) in CSS px = raster/dpr, so
 * glyph quads draw at CSS size and map the physical atlas 1:1 onto device
 * texels (no 3× upscale blur). dpr 1 (desktop): rasterScale 1 → byte-identical
 * to the previous behavior.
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
import { Scl } from '../util/math';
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
  /** arc FontData default = false; Mindustry enables markup ONLY on def and
   *  outline (UI.java loadSync L115-116) — icon/tech/monospace keep false so
   *  '[' in their strings stays literal (C2 T5; set true in ui.ts loadFonts). */
  markupEnabled = false;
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

  /** arc FontData.breakChars (Font.java L540) — extra characters a line may
   *  break after. Vanilla Mindustry NEVER sets it, so this stays null and
   *  isBreakChar() is always false: CJK break-anywhere comes solely from
   *  GlyphLayout.java L193-196 (run.x == 0 && wrapIndex == 0 → i - 1). */
  breakChars: string[] | null = null;

  /** Java: Font.java L919-924. */
  isBreakChar(c: string): boolean {
    if (this.breakChars == null) return false;
    for (const br of this.breakChars) if (c === br) return true;
    return false;
  }

  /**
   * Java: Font.java L907-917 — the first valid glyph index to wrap to the
   * next line, scanning backwards from `start` (the xAdvance index of the
   * glyph that did not fit). Whitespace/break chars return i + 1 (break
   * after them); no candidate → 0 (whole run moves).
   */
  getWrapIndex(glyphs: Glyph[], start: number): number {
    let i = start - 1;
    if (this.isWhitespace(String.fromCharCode(glyphs[i].id))) return i;
    for (; i > 0; i--) if (!this.isWhitespace(String.fromCharCode(glyphs[i].id))) break;
    for (; i > 0; i--) {
      const ch = String.fromCharCode(glyphs[i].id);
      if (this.isWhitespace(ch) || this.isBreakChar(ch)) return i + 1;
    }
    return 0;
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

/**
 * W17-A3: raster scale = devicePixelRatio captured at Font construction
 * (physical px per layout/CSS px) — MOBILE ONLY. Java rasterizes AND draws
 * its fonts in the PHYSICAL-pixel scene on mobile (Android surface px, arc
 * Scl.java L33 uses Core.graphics.getDensity()); this port's GL backing store
 * is CSS × dpr (webapp.ts applyResize), so rasterizing at size × dpr and
 * storing layout metrics in CSS px reproduces Java's atlas 1:1.
 *
 * Desktop/web keeps rasterScale 1 even on HiDPI displays: arc Scl.java L29
 * (`if(Core.app.isDesktop() || Core.app.isWeb()) scl = product`) IGNORES the
 * density there — the real game rasters its fonts at 18px on a Retina desktop
 * too, so the port must not sharpen desktop text. The mobile flag is read
 * from the `__mindustryMobile__` global (core/vars.ts — strict arc→mindustry
 * import boundary). Headless (bun harness / SSR): 1.
 */
function rasterScaleDpr(): number {
  if ((globalThis as { __mindustryMobile__?: boolean }).__mindustryMobile__ !== true) return 1;
  if (typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0) {
    return window.devicePixelRatio;
  }
  return 1;
}

/**
 * The Java PHYSICAL-space Scl factor = port Scl.scl (CSS px) × dpr (desktop
 * always 1 — arc Scl.java L29 ignores density there). Converts a port
 * CSS-space quantity into the Java physical-pixel space, e.g.
 * `camerascale() * dprFactor()` in mapobjectives.ts is `javaScl`-style
 * conversion applied to the camera scale (Java camerascale = port × dpr).
 *
 * ⚠ W19-S2 ADJUDICATION (supersedes the W19-B2 §6-1 hand-off note, which was
 * refuted by W19-D1 and re-verified by W19-S2): do NOT use javaScl() as the
 * world-text Scl divisor. Java's `Scl.scl(1f)` at world-text sites
 * (Block.java L542, WorldLabelComp.java L77, Drawf.java L41) must be ported
 * as the plain CSS-space `Scl.scl`, because this port's glyph layout metrics
 * are ALREADY Java-physical/dpr (measureMetrics: s = 1/rasterScale). Equal
 * world quads require sx = s_java × dpr = 1/(4×Scl.scl_css) = 1/4/Scl.scl;
 * dividing by javaScl() instead would cancel the dpr twice → 3× too small at
 * dpr3 (and it would break Java's invariant that world text renders at the
 * UI on-screen size: 1/4/Scl_java = 1/camerascale_java, since camerascale =
 * 4×Scl). Canonical sites: production.ts drawPlaceTextColored,
 * buildblock.ts ConstructBuild.drawSelect, mapobjectives.ts worldLabelDrawAt
 * (all `÷Scl.scl`; mapobjectives' autoscale camerascale term alone takes the
 * ×dpr Java-space conversion).
 */
export function javaScl(v = 1): number {
  return v * Scl.scl * rasterScaleDpr();
}

export interface FontOptions {
  /** baked outline width in px, PRE-Scl (Java raw parameter — the ctor applies
   *  Scl.scl(2f) in PHYSICAL px for the Mindustry outline font per Fonts.java
   *  L248-251; iconLarge's fixed 5f is never scaled → pass `unscaled: true`) */
  outline?: number;
  outlineColor?: string;
  /** baked shadow offset in RASTER px (Fonts.java def font: 2 — NOT Scl-scaled,
   *  FreeTypeFontParameter.shadowOffsetY is a raw parameter) */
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
  /**
   * W15-M2b: Mindustry's FreetypeFontLoader scales the raster size of every
   * font by Scl.scl at load time — `size = (int)(Scl.scl(size))` (Fonts.java
   * L253-256) — EXCEPT the "unscaled" set {iconLarge, logic} (Fonts.java L31).
   * The outline font's borderWidth is likewise Scl-scaled (`borderWidth =
   * Scl.scl(2f)`, Fonts.java L248-251) while iconLarge's fixed 5f is not.
   * Scl.scl === 1 on desktop, so this is a no-op there (bit-identical).
   */
  unscaled?: boolean;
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
  'mindustry-font': { 18: { ascent: 16, descent: -3, lineHeight: 20, capInk: 13, xHeight: 10, spaceXadvance: 6, adv: '32a6 33a5 34a7 35a13 36a10 37a16 38a12 39a4 40a8 41a8 42a10 43a10 44a4 45a10 46a4 47a12 48a17 49a7 50a13 51a13 52a14 53a13 54a13 55a12 56a13 57a13 58a4 59a5 60a9 61a10 62a9 63a12 64a12 65a15 66a14 67a13 68a14 69a13 70a13 71a14 72a15 73a5 74a14 75a14 76a13 77a17 78a15 79a15 80a14 81a15 82a14 83a14 84a14 85a15 86a14 87a18 88a14 89a14 90a13 91a7 92a12 93a6 94a9 95a12 96a10 97a12 98a12 99a11 100a12 101a12 102a10 103a12 104a12 105a4 106a4 107a12 108a6 109a15 110a12 111a12 112a12 113a12 114a10 115a11 116a11 117a12 118a12 119a16 120a13 121a12 122a11 123a8 124a4 125a8 126a11' },
    // W17-A3: Scl-scaled raster sizes — Java Fonts.java L253-256 computes
    // `size = (int)(Scl.scl(size))` in PHYSICAL px (arc Scl.java L33 factor
    // 1.5/2/2.5 on mobile dpr 2/3/3.5 → raster 27/36/45). Measured with the
    // same freetype-py pipeline as the entries above
    // (agent-ctx/tmp/w17a3-emit-tables.py) — hinted metrics do NOT scale
    // linearly (e.g. ascent@36 is 31, not 2×16), so each size needs its own
    // entry; layout code divides these by rasterScale (dpr) into CSS px.
    27: { ascent: 23, descent: -5, lineHeight: 29, capInk: 19, xHeight: 14, spaceXadvance: 9, adv: '32a9 33a7 34a10 35a20 36a14 37a23 38a19 39a6 40a12 41a11 42a15 43a14 44a6 45a16 46a6 47a18 48a25 49a10 50a20 51a19 52a21 53a21 54a21 55a18 56a20 57a20 58a7 59a7 60a14 61a16 62a14 63a18 64a18 65a23 66a22 67a20 68a22 69a20 70a20 71a23 72a23 73a7 74a20 75a22 76a20 77a26 78a23 79a23 80a22 81a23 82a22 83a21 84a21 85a23 86a21 87a27 88a21 89a21 90a19 91a10 92a18 93a9 94a13 95a19 96a15 97a18 98a19 99a16 100a19 101a17 102a16 103a19 104a20 105a7 106a7 107a19 108a9 109a24 110a19 111a18 112a19 113a19 114a15 115a16 116a16 117a19 118a18 119a25 120a19 121a20 122a16 123a12 124a7 125a11 126a16' },
    36: { ascent: 31, descent: -6, lineHeight: 39, capInk: 25, xHeight: 19, spaceXadvance: 12, adv: '32a12 33a10 34a14 35a26 36a18 37a31 38a24 39a8 40a15 41a15 42a20 43a19 44a8 45a21 46a7 47a24 48a34 49a12 50a27 51a26 52a28 53a27 54a27 55a23 56a27 57a27 58a9 59a10 60a19 61a20 62a19 63a24 64a24 65a30 66a29 67a27 68a30 69a28 70a27 71a29 72a31 73a10 74a26 75a30 76a27 77a35 78a31 79a31 80a29 81a31 82a30 83a28 84a27 85a30 86a28 87a36 88a28 89a28 90a26 91a13 92a24 93a13 94a16 95a24 96a20 97a24 98a25 99a23 100a25 101a24 102a20 103a25 104a25 105a9 106a9 107a24 108a11 109a31 110a25 111a25 112a25 113a25 114a19 115a22 116a21 117a25 118a24 119a33 120a25 121a25 122a22 123a16 124a9 125a15 126a23' },
    45: { ascent: 39, descent: -7, lineHeight: 49, capInk: 32, xHeight: 24, spaceXadvance: 15, adv: '32a15 33a12 34a17 35a33 36a25 37a40 38a31 39a10 40a20 41a19 42a25 43a25 44a10 45a27 46a10 47a30 48a42 49a16 50a34 51a32 52a35 53a34 54a34 55a28 56a33 57a34 58a11 59a11 60a24 61a27 62a24 63a30 64a30 65a38 66a36 67a34 68a37 69a34 70a33 71a37 72a38 73a12 74a33 75a36 76a33 77a43 78a38 79a38 80a36 81a38 82a37 83a35 84a33 85a38 86a35 87a45 88a35 89a36 90a32 91a17 92a30 93a17 94a20 95a31 96a25 97a29 98a31 99a28 100a31 101a29 102a25 103a31 104a32 105a12 106a12 107a31 108a14 109a40 110a31 111a30 112a31 113a31 114a25 115a27 116a25 117a31 118a30 119a41 120a31 121a32 122a27 123a20 124a12 125a20 126a28' },
  },
  'mindustry-mono': { 16: { ascent: 15, descent: -5, lineHeight: 20, capInk: 11, xHeight: 9, spaceXadvance: 10, adv: '32a10 33a10 34a10 35a10 36a10 37a10 38a10 39a10 40a10 41a10 42a10 43a10 44a10 45a10 46a10 47a10 48a10 49a10 50a10 51a10 52a10 53a10 54a10 55a10 56a10 57a10 58a10 59a10 60a10 61a10 62a10 63a10 64a10 65a10 66a10 67a10 68a10 69a10 70a10 71a10 72a10 73a10 74a10 75a10 76a10 77a10 78a10 79a10 80a10 81a10 82a10 83a10 84a10 85a10 86a10 87a10 88a10 89a10 90a10 91a10 92a10 93a10 94a10 95a10 96a10 97a10 98a10 99a10 100a10 101a10 102a10 103a10 104a10 105a10 106a10 107a10 108a10 109a10 110a10 111a10 112a10 113a10 114a10 115a10 116a10 117a10 118a10 119a10 120a10 121a10 122a10 123a10 124a10 125a10 126a10' },
    // W17-A3: Scl-scaled raster sizes (physical px; see the font-family note
    // above) — mobile scl 1.5/2/2.5 → 24/32/40 (mono advances stay uniform,
    // but the font metrics do not scale linearly).
    24: { ascent: 23, descent: -8, lineHeight: 30, capInk: 17, xHeight: 13, spaceXadvance: 15, adv: '32a15 33a15 34a15 35a15 36a15 37a15 38a15 39a15 40a15 41a15 42a15 43a15 44a15 45a15 46a15 47a15 48a15 49a15 50a15 51a15 52a15 53a15 54a15 55a15 56a15 57a15 58a15 59a15 60a15 61a15 62a15 63a15 64a15 65a15 66a15 67a15 68a15 69a15 70a15 71a15 72a15 73a15 74a15 75a15 76a15 77a15 78a15 79a15 80a15 81a15 82a15 83a15 84a15 85a15 86a15 87a15 88a15 89a15 90a15 91a15 92a15 93a15 94a15 95a15 96a15 97a15 98a15 99a15 100a15 101a15 102a15 103a15 104a15 105a15 106a15 107a15 108a15 109a15 110a15 111a15 112a15 113a15 114a15 115a15 116a15 117a15 118a15 119a15 120a15 121a15 122a15 123a15 124a15 125a15 126a15' },
    32: { ascent: 30, descent: -10, lineHeight: 39, capInk: 23, xHeight: 18, spaceXadvance: 20, adv: '32a20 33a20 34a20 35a20 36a20 37a20 38a20 39a20 40a20 41a20 42a20 43a20 44a20 45a20 46a20 47a20 48a20 49a20 50a20 51a20 52a20 53a20 54a20 55a20 56a20 57a20 58a20 59a20 60a20 61a20 62a20 63a20 64a20 65a20 66a20 67a20 68a20 69a20 70a20 71a20 72a20 73a20 74a20 75a20 76a20 77a20 78a20 79a20 80a20 81a20 82a20 83a20 84a20 85a20 86a20 87a20 88a20 89a20 90a20 91a20 92a20 93a20 94a20 95a20 96a20 97a20 98a20 99a20 100a20 101a20 102a20 103a20 104a20 105a20 106a20 107a20 108a20 109a20 110a20 111a20 112a20 113a20 114a20 115a20 116a20 117a20 118a20 119a20 120a20 121a20 122a20 123a20 124a20 125a20 126a20' },
    40: { ascent: 37, descent: -13, lineHeight: 49, capInk: 28, xHeight: 21, spaceXadvance: 25, adv: '32a25 33a25 34a25 35a25 36a25 37a25 38a25 39a25 40a25 41a25 42a25 43a25 44a25 45a25 46a25 47a25 48a25 49a25 50a25 51a25 52a25 53a25 54a25 55a25 56a25 57a25 58a25 59a25 60a25 61a25 62a25 63a25 64a25 65a25 66a25 67a25 68a25 69a25 70a25 71a25 72a25 73a25 74a25 75a25 76a25 77a25 78a25 79a25 80a25 81a25 82a25 83a25 84a25 85a25 86a25 87a25 88a25 89a25 90a25 91a25 92a25 93a25 94a25 95a25 96a25 97a25 98a25 99a25 100a25 101a25 102a25 103a25 104a25 105a25 106a25 107a25 108a25 109a25 110a25 111a25 112a25 113a25 114a25 115a25 116a25 117a25 118a25 119a25 120a25 121a25 122a25 123a25 124a25 125a25 126a25' },
  },
  'mindustry-icon': {
    30: { ascent: 26, descent: -5, lineHeight: 33, capInk: 0, xHeight: 31, spaceXadvance: 30, adv: '9888a27 59392a30 59393a27 59394a26 59395a26 59396a28 59397a28 59398a17 59399a31 59400a31 59401a26 59402a26 59403a25 59404a13 59405a26 59406a30 59407a25 59408a22 59409a29 59410a30 59411a25 59412a30 59413a24 59414a30 59415a30 59416a29 59417a25 59418a31 59419a27 59420a30 59421a28 59422a27 59423a19 59424a28 59425a26 59426a39 59427a19 59428a30 59429a21 59430a30 59431a25 59432a32 59433a16 59434a42 59435a30 59436a30 59437a24 59438a32 59439a26 59440a33 59441a32 59442a31 59443a30 59444a36 59445a25 59446a25 59447a26 59448a34 59449a19 59450a15 59451a22 59452a31 59453a26 59454a28 59455a28 59456a31 59457a31 59458a15 59459a28 59460a26 59461a28 59468a30 59469a30 59474a26 59475a30 59483a27 59484a30 59485a33 59486a27 59487a30 59489a37 59492a30 59493a30 59495a30 59496a30 59497a30 59498a30 59499a28 59500a30 59501a38 59502a30 59503a25 59504a30 59505a27 59506a30 59507a30 59508a28 59509a30 59510a25 59511a30 59512a33 59513a30 59515a30 59516a30 59517a24 59530a30 59531a40 59532a30 59533a27 59534a48 59535a40 61481a27 61616a24 61672a30 61677a32 61678a32 61686a26 61716a28 61717a32 61728a28 61737a11 61741a32 61787a26 61788a26 61825a26 61893a26 61894a26 61895a26 61896a26 61897a26 62016a39 62017a39 62018a39 62019a39 62020a39 62081a30 62208a26 62216a37' },
    48: { ascent: 41, descent: -8, lineHeight: 52, capInk: 0, xHeight: 49, spaceXadvance: 48, adv: '9888a44 59392a48 59393a43 59394a41 59395a41 59396a45 59397a45 59398a28 59399a50 59400a50 59401a42 59402a41 59403a40 59404a21 59405a42 59406a48 59407a40 59408a35 59409a46 59410a48 59411a40 59412a48 59413a38 59414a48 59415a48 59416a47 59417a40 59418a50 59419a44 59420a48 59421a45 59422a43 59423a31 59424a45 59425a41 59426a63 59427a30 59428a48 59429a34 59430a48 59431a40 59432a51 59433a25 59434a67 59435a48 59436a48 59437a38 59438a51 59439a41 59440a53 59441a51 59442a50 59443a48 59444a58 59445a40 59446a40 59447a41 59448a55 59449a31 59450a25 59451a35 59452a50 59453a42 59454a45 59455a45 59456a50 59457a50 59458a24 59459a45 59460a41 59461a44 59468a48 59469a48 59474a41 59475a48 59483a44 59484a48 59485a52 59486a43 59487a48 59489a59 59492a48 59493a48 59495a48 59496a48 59497a48 59498a48 59499a44 59500a48 59501a60 59502a48 59503a40 59504a48 59505a43 59506a48 59507a48 59508a45 59509a48 59510a40 59511a48 59512a53 59513a48 59515a48 59516a48 59517a38 59530a48 59531a64 59532a48 59533a44 59534a77 59535a64 61481a44 61616a38 61672a48 61677a51 61678a51 61686a41 61716a45 61717a51 61728a45 61737a17 61741a51 61787a41 61788a41 61825a41 61893a41 61894a41 61895a41 61896a41 61897a41 62016a62 62017a62 62018a62 62019a62 62020a62 62081a48 62208a41 62216a59' },
    // W17-A3: Scl-scaled raster sizes (physical px) — mobile scl 1.5/2/2.5 →
    // 45/60/75 (the icon font IS Scl-scaled; only iconLarge stays at 48).
    45: { ascent: 39, descent: -7, lineHeight: 49, capInk: 0, xHeight: 46, spaceXadvance: 45, adv: '9888a41 59392a45 59393a41 59394a39 59395a39 59396a42 59397a42 59398a26 59399a47 59400a47 59401a39 59402a39 59403a38 59404a19 59405a39 59406a45 59407a38 59408a33 59409a43 59410a45 59411a38 59412a45 59413a35 59414a45 59415a45 59416a44 59417a38 59418a47 59419a41 59420a45 59421a42 59422a41 59423a29 59424a42 59425a39 59426a59 59427a28 59428a45 59429a32 59430a45 59431a38 59432a48 59433a23 59434a63 59435a45 59436a45 59437a35 59438a48 59439a39 59440a50 59441a48 59442a47 59443a45 59444a54 59445a38 59446a38 59447a39 59448a51 59449a29 59450a23 59451a33 59452a47 59453a39 59454a42 59455a42 59456a47 59457a47 59458a23 59459a42 59460a39 59461a41 59468a45 59469a45 59474a39 59475a45 59483a41 59484a45 59485a49 59486a40 59487a45 59489a55 59492a45 59493a45 59495a45 59496a45 59497a45 59498a45 59499a42 59500a45 59501a56 59502a45 59503a37 59504a45 59505a40 59506a45 59507a45 59508a42 59509a45 59510a37 59511a45 59512a50 59513a45 59515a45 59516a45 59517a35 59530a45 59531a60 59532a45 59533a41 59534a72 59535a60 61481a41 61616a35 61672a45 61677a48 61678a48 61686a39 61716a42 61717a48 61728a42 61737a16 61741a48 61787a39 61788a39 61825a39 61893a39 61894a39 61895a39 61896a39 61897a39 62016a58 62017a58 62018a58 62019a58 62020a58 62081a45 62208a39 62216a55' },
    60: { ascent: 51, descent: -9, lineHeight: 65, capInk: 0, xHeight: 60, spaceXadvance: 60, adv: '9888a55 59392a60 59393a54 59394a51 59395a51 59396a56 59397a56 59398a34 59399a62 59400a62 59401a52 59402a51 59403a50 59404a26 59405a53 59406a60 59407a50 59408a44 59409a58 59410a60 59411a50 59412a60 59413a47 59414a59 59415a60 59416a59 59417a50 59418a63 59419a55 59420a60 59421a56 59422a54 59423a39 59424a56 59425a51 59426a79 59427a38 59428a60 59429a43 59430a60 59431a50 59432a64 59433a31 59434a84 59435a60 59436a60 59437a47 59438a64 59439a51 59440a67 59441a64 59442a62 59443a60 59444a72 59445a50 59446a50 59447a51 59448a68 59449a38 59450a31 59451a44 59452a62 59453a52 59454a56 59455a56 59456a62 59457a62 59458a30 59459a56 59460a51 59461a55 59468a60 59469a60 59474a51 59475a60 59483a55 59484a60 59485a65 59486a53 59487a60 59489a74 59492a60 59493a60 59495a60 59496a60 59497a60 59498a60 59499a55 59500a60 59501a75 59502a60 59503a50 59504a60 59505a53 59506a60 59507a60 59508a56 59509a60 59510a50 59511a60 59512a66 59513a60 59515a60 59516a60 59517a47 59530a60 59531a80 59532a60 59533a55 59534a96 59535a80 61481a55 61616a47 61672a60 61677a64 61678a64 61686a51 61716a56 61717a64 61728a56 61737a21 61741a64 61787a51 61788a51 61825a51 61893a51 61894a51 61895a51 61896a51 61897a51 62016a77 62017a77 62018a77 62019a77 62020a77 62081a60 62208a51 62216a74' },
    75: { ascent: 64, descent: -12, lineHeight: 82, capInk: 0, xHeight: 76, spaceXadvance: 75, adv: '9888a69 59392a75 59393a68 59394a64 59395a64 59396a70 59397a70 59398a43 59399a78 59400a78 59401a65 59402a64 59403a63 59404a32 59405a66 59406a75 59407a63 59408a55 59409a72 59410a75 59411a63 59412a75 59413a59 59414a74 59415a75 59416a74 59417a63 59418a78 59419a68 59420a75 59421a70 59422a68 59423a48 59424a70 59425a64 59426a98 59427a47 59428a75 59429a54 59430a75 59431a63 59432a80 59433a39 59434a105 59435a75 59436a75 59437a59 59438a80 59439a64 59440a83 59441a80 59442a78 59443a75 59444a90 59445a63 59446a63 59447a64 59448a86 59449a48 59450a39 59451a55 59452a78 59453a65 59454a70 59455a70 59456a78 59457a78 59458a38 59459a70 59460a64 59461a69 59468a75 59469a75 59474a64 59475a75 59483a68 59484a75 59485a82 59486a67 59487a75 59489a92 59492a75 59493a75 59495a75 59496a75 59497a75 59498a75 59499a69 59500a75 59501a94 59502a75 59503a62 59504a75 59505a67 59506a75 59507a75 59508a70 59509a75 59510a62 59511a75 59512a83 59513a75 59515a75 59516a75 59517a59 59530a75 59531a100 59532a75 59533a68 59534a120 59535a100 61481a68 61616a59 61672a75 61677a80 61678a80 61686a64 61716a70 61717a80 61728a70 61737a27 61741a80 61787a64 61788a64 61825a64 61893a64 61894a64 61895a64 61896a64 61897a64 62016a96 62017a96 62018a96 62019a96 62020a96 62081a75 62208a64 62216a92' },
  },
  'mindustry-tech': { 18: { ascent: 14, descent: 0, lineHeight: 14, capInk: 14, xHeight: 14, spaceXadvance: 9, adv: '32a9 33a5 34a10 35a24 36a21 37a21 38a24 39a5 40a10 41a10 42a15 43a23 44a5 45a24 46a5 47a20 48a23 49a13 50a23 51a23 52a23 53a23 54a23 55a23 56a24 57a24 58a5 59a5 60a14 61a24 62a14 63a23 64a44 65a23 66a23 67a24 68a23 69a23 70a23 71a24 72a23 73a5 74a23 75a24 76a23 77a24 78a23 79a23 80a23 81a23 82a23 83a20 84a23 85a23 86a20 87a23 88a24 89a23 90a20 91a10 92a20 93a10 94a20 95a24 96a14 97a23 98a23 99a24 100a23 101a23 102a23 103a24 104a23 105a5 106a23 107a24 108a23 109a23 110a23 111a23 112a23 113a23 114a23 115a20 116a24 117a23 118a20 119a24 120a24 121a23 122a20 123a11 124a5 125a11 126a15' },
    // W17-A3: Scl-scaled raster sizes (physical px; see the font-family note
    // above) — mobile scl 1.5/2/2.5 → 27/36/45.
    27: { ascent: 21, descent: 0, lineHeight: 20, capInk: 20, xHeight: 20, spaceXadvance: 14, adv: '32a14 33a8 34a15 35a35 36a31 37a31 38a35 39a8 40a15 41a16 42a21 43a35 44a8 45a35 46a8 47a30 48a35 49a21 50a35 51a35 52a35 53a35 54a35 55a35 56a35 57a35 58a8 59a8 60a20 61a35 62a20 63a35 64a65 65a35 66a35 67a35 68a35 69a35 70a35 71a35 72a35 73a8 74a35 75a35 76a35 77a37 78a35 79a35 80a35 81a35 82a35 83a30 84a35 85a35 86a30 87a35 88a35 89a35 90a30 91a15 92a30 93a15 94a30 95a35 96a20 97a35 98a35 99a35 100a35 101a35 102a35 103a35 104a35 105a8 106a35 107a35 108a35 109a35 110a35 111a35 112a35 113a35 114a35 115a30 116a35 117a35 118a31 119a37 120a35 121a34 122a30 123a17 124a8 125a17 126a22' },
    36: { ascent: 27, descent: 0, lineHeight: 27, capInk: 27, xHeight: 27, spaceXadvance: 18, adv: '32a18 33a10 34a20 35a46 36a40 37a40 38a46 39a10 40a20 41a20 42a28 43a46 44a10 45a46 46a10 47a41 48a46 49a27 50a46 51a46 52a46 53a46 54a46 55a46 56a46 57a46 58a10 59a10 60a27 61a46 62a27 63a46 64a87 65a46 66a46 67a46 68a46 69a46 70a46 71a46 72a46 73a10 74a46 75a46 76a46 77a48 78a46 79a46 80a46 81a46 82a46 83a41 84a46 85a46 86a41 87a46 88a46 89a46 90a41 91a20 92a41 93a20 94a41 95a46 96a27 97a46 98a46 99a46 100a46 101a46 102a46 103a46 104a46 105a10 106a46 107a46 108a46 109a46 110a46 111a46 112a46 113a46 114a46 115a41 116a46 117a46 118a40 119a48 120a46 121a46 122a41 123a23 124a10 125a23 126a29' },
    45: { ascent: 34, descent: 0, lineHeight: 34, capInk: 34, xHeight: 34, spaceXadvance: 23, adv: '32a23 33a13 34a25 35a57 36a50 37a50 38a57 39a13 40a25 41a26 42a35 43a57 44a13 45a57 46a13 47a51 48a58 49a34 50a58 51a57 52a58 53a58 54a58 55a58 56a57 57a57 58a13 59a13 60a34 61a57 62a34 63a58 64a108 65a58 66a57 67a57 68a58 69a58 70a58 71a57 72a58 73a13 74a58 75a57 76a58 77a60 78a58 79a58 80a58 81a58 82a58 83a50 84a57 85a57 86a51 87a58 88a57 89a58 90a50 91a25 92a51 93a25 94a51 95a57 96a34 97a58 98a57 99a57 100a58 101a58 102a58 103a57 104a58 105a13 106a58 107a57 108a58 109a58 110a58 111a58 112a58 113a58 114a58 115a50 116a57 117a58 118a51 119a60 120a57 121a57 122a50 123a28 124a13 125a28 126a37' },
  },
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

/**
 * MAIN-GLYPH COVERAGE CALIBRATION (W12-A1e, round-6 "text too bold").
 *
 * Java's main pixmap coverage comes from FreeType with autoMedium hinting
 * (FreeTypeFontGenerator.getLoadingFlags: FT_LOAD_FORCE_AUTOHINT |
 * FT_LOAD_TARGET_NORMAL). The browser canvas (Skia) instead renders glyphs
 * unhinted with its own text-gamma boost: measured coverage ≈ linear A8
 * coverage ^ (1/2.2) (W12-A1e per-pixel fit, @napi-rs/canvas Skia replication
 * of this exact function). Replicated end-to-end for e/o/a/m/i/0/8/M/W/P/l/S
 * at 18px, our canvas path produced def-font ink (gamma 1.8 + renderCount 2 +
 * 2px shadow) +8%..+22% OVER the Java FreeType ground truth (mean +13.9%):
 *
 *   glyph   e     o     a     m     i     0     8     M     W     P     l     S
 *   before +8.0 +14.5  +9.6 +16.3 +22.0  +8.1 +12.5 +11.3 +13.8 +16.8 +20.3 +13.0 %
 *
 * Fix: one calibrated inverse power on the MAIN glyph alpha BEFORE the Java
 * gamma — cov' = 255*(cov/255)^2.45 (median per-pixel canvas→FreeType power
 * ≈ 2.2-2.6; ink fit optimum 2.35 [body] .. 2.55 [body+shadow], 2.45 = joint
 * optimum). After the correction (same glyph set, vs FreeType GT):
 *
 *   def ink (body+shadow): mean +0.4%, rms 1.9%, worst 3.8%
 *     (was mean +13.9%, worst +22.0%)
 *   main ink (body only):  mean -1.2%, rms 2.9%, worst 6.0%
 *     (was mean +19.0%, worst +23.8%)
 *
 * Border/shadow stay Java-exact: borderCov keeps the raw strokeText coverage
 * (A1d verified ring 1:1), and the shadow derives from the corrected main
 * exactly as Java's derives from its own (thinner) main pixmap. Applied to
 * the main path only — interior (255) and empty (0) coverages are unchanged.
 *
 * Derivation + measurement scripts: agent-ctx/tmp/w12a1e-{ft-gt.py,
 * canvas-sim.ts,analyze.py}; table + fidelity notes: agent-ctx/W12-A1e.md.
 * If R1's pre-baked FreeType atlas (fix-ladder step 3) ever lands, set this
 * exponent to 1.0 and the canvas path becomes Java-exact again.
 */
const MAIN_COV_EXPONENT = 2.45;
const MAIN_COV_LUT = new Uint8Array(256);
for (let c = 0; c < 256; c++) {
  MAIN_COV_LUT[c] = Math.round(255 * Math.pow(c / 255, MAIN_COV_EXPONENT));
}

/**
 * arc Pixmap.blend alpha (Pixmap.java L719-720): `dstA -= (dstA*srcA)/255`
 * with Java integer division, then `a = dstA' + srcA`. (The previous form
 * `srcA + floor(dstA*(255-srcA)/255)` is algebraically equal but off by 1 on
 * ~97% of integer inputs — W14-A1 brute force, agent-ctx/tmp/w14a1-verify.py.)
 */
function blendAlpha(srcA: number, dstA: number): number {
  return srcA + (dstA - Math.floor(dstA * srcA / 255));
}

// blendPx result registers (avoids per-pixel array allocation)
let blendR = 0, blendG = 0, blendB = 0, blendA = 0;

/**
 * arc Pixmap.blend (Pixmap.java L709-725): straight-alpha integer src-over of
 * (sr,sg,sb,sa) over (dr,dg,db,da); the result lands in blendR/G/B/A.
 * Replicates Java exactly, including the early returns (srcA 0 → dst,
 * dstA 0 → src) and the integer forms `dstA -= (dstA*srcA)/255`,
 * `(dstRGB*dstA' + srcRGB*srcA)/a`.
 */
function blendPx(sr: number, sg: number, sb: number, sa: number,
                 dr: number, dg: number, db: number, da: number): void {
  if (sa === 0) { blendR = dr; blendG = dg; blendB = db; blendA = da; return; }
  if (da === 0) { blendR = sr; blendG = sg; blendB = sb; blendA = sa; return; }
  const da2 = da - Math.floor(da * sa / 255);
  const a = da2 + sa;
  blendR = Math.floor((dr * da2 + sr * sa) / a);
  blendG = Math.floor((dg * da2 + sg * sa) / a);
  blendB = Math.floor((db * da2 + sb * sa) / a);
  blendA = a;
}

/**
 * (w+2)x(h+2) copy of `src` with the outermost pixel row/column replicated
 * into a 1px ring (plus the 4 corners) — arc PixmapPacker's duplicateBorder
 * (PixmapPacker.java L274-286). Mindustry packs every font glyph through
 * UI.packer = new PixmapPacker(4096, 2048, 2, true) (Fonts.java L241): with
 * linear filtering, samples at a glyph quad's edge blend the edge texel with
 * the adjacent padding texel, so the padding must REPEAT the edge pixels —
 * transparent padding would render the outermost border/shadow row at ~half
 * strength on scaled/non-integer text.
 */
function expandBorder(src: ImageData): ImageData {
  const w = src.width, h = src.height;
  const out = new ImageData(w + 2, h + 2);
  const s = src.data, d = out.data;
  const stride = (w + 2) * 4;
  // interior rows
  for (let y = 0; y < h; y++) {
    d.set(s.subarray(y * w * 4, (y + 1) * w * 4), (y + 1) * stride + 4);
  }
  // top / bottom edge rows (replicate rows 0 and h-1)
  d.set(s.subarray(0, w * 4), 4);
  d.set(s.subarray((h - 1) * w * 4, h * w * 4), ((h + 1) * (w + 2) + 1) * 4);
  // left / right edge columns
  for (let y = 0; y < h; y++) {
    const dl = ((y + 1) * (w + 2) + 1) * 4;
    const sl = y * w * 4;
    d[dl - 4] = s[sl]; d[dl - 3] = s[sl + 1]; d[dl - 2] = s[sl + 2]; d[dl - 1] = s[sl + 3];
    const dr = dl + w * 4;
    const sr = sl + (w - 1) * 4;
    d[dr] = s[sr]; d[dr + 1] = s[sr + 1]; d[dr + 2] = s[sr + 2]; d[dr + 3] = s[sr + 3];
  }
  // 4 corners
  const o00 = 0;
  const o10 = (w + 1) * 4;
  const o01 = (h + 1) * (w + 2) * 4;
  const o11 = o01 + (w + 1) * 4;
  const c00 = 0;
  const c10 = (w - 1) * 4;
  const c01 = (h - 1) * w * 4;
  const c11 = c01 + (w - 1) * 4;
  d[o00] = s[c00]; d[o00 + 1] = s[c00 + 1]; d[o00 + 2] = s[c00 + 2]; d[o00 + 3] = s[c00 + 3];
  d[o10] = s[c10]; d[o10 + 1] = s[c10 + 1]; d[o10 + 2] = s[c10 + 2]; d[o10 + 3] = s[c10 + 3];
  d[o01] = s[c01]; d[o01 + 1] = s[c01 + 1]; d[o01 + 2] = s[c01 + 2]; d[o01 + 3] = s[c01 + 3];
  d[o11] = s[c11]; d[o11 + 1] = s[c11 + 1]; d[o11 + 2] = s[c11 + 2]; d[o11 + 3] = s[c11 + 3];
  return out;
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
  if (scratchCtx && scratchW >= w && scratchH >= h) {
    // callers do device-space clearRect/getImageData on the returned context —
    // make sure a previous user's leftover transform can never shift them
    scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
    return scratchCtx;
  }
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

/** arc GlyphLayout port: wrapped lines + colored runs (setText is ported
 *  line-for-line from GlyphLayout.java in Font.layoutInto — W14-A2e). */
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

// ─────────────────────────────────────────────────────────────────────────────
// Font
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Shared UI font packer + page textures (Java mindustry.core.UI.packer).
 *
 * Java Fonts.java L241: `UI.packer = new PixmapPacker(max >= 4096 ? 4096 :
 * 2048, 2048, 2, true)` — ONE packer shared by EVERY FreeType font (the
 * FreetypeFontLoader sets `parameter.fontParameters.packer = UI.packer` for
 * all of them, Fonts.java L260). The port previously gave each Font its own
 * 1024×1024 packer; raising that to Java's 4096×2048 per font would cost each
 * of the six fonts a private 32MB page-0 texture (~192MB GPU — fatal on
 * phones), so the faithful port of L241 is a SHARED singleton with Java's
 * exact sizing, spill behavior, and memory profile (32MB/page across ALL
 * fonts together, matching real Mindustry on iPhone).
 */
let uiPacker: PixmapPacker | null = null;
/** GL texture per shared-packer page (Java PixmapPacker.Page.texture). */
let uiPageTextures: (Texture | null)[] = [];
/** T1b (C2/W18): (font,page) keys already reported for a texture==null skip. */
const warnedNoTexturePages = new Set<string>();
let probedMaxTextureSize = -1;

/** Java `Gl.getInt(Gl.maxTextureSize)` (Fonts.java L239). The port builds
 *  fonts BEFORE any GL context exists (fontsInitGL runs later), so probe a
 *  throwaway context once; failsafe 2048 = Java's small-GPU fallback width. */
function queryMaxTextureSize(): number {
  if (probedMaxTextureSize > 0) return probedMaxTextureSize;
  let max = 0;
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
      if (gl != null) {
        max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch { /* headless/SSR — falls back below */ }
  }
  probedMaxTextureSize = max >= 2048 ? max : 2048;
  return probedMaxTextureSize;
}

/** The shared UI.packer, sized per Fonts.java L241. */
function uiPackerFor(): PixmapPacker {
  if (uiPacker == null) {
    const max = queryMaxTextureSize();
    uiPacker = new PixmapPacker(max >= 4096 ? 4096 : 2048, 2048);
  }
  return uiPacker;
}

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
  /** raster size in PHYSICAL px (Java `(int)(Scl.scl(size))`, Fonts.java
   *  L253-256). Equals the CSS-px size at dpr 1 — i.e. "the font size" for
   *  every desktop-era caller. */
  readonly size: number;
  /** W17-A3: physical raster px per layout (CSS) px = dpr at construction. */
  protected readonly rasterScale: number;
  protected readonly outline: number;
  protected readonly outlineColor: string;
  protected readonly shadowOffset: number;
  protected readonly shadowColor: string;
  protected readonly fallbackFaces: string[];
  /** exact FreeType metrics for (faceName, size), when known */
  protected readonly exact: ParsedExactMetrics | null;

  /** shared UI.packer (see uiPackerFor — Fonts.java L241/L260). */
  protected get packer(): PixmapPacker { return uiPackerFor(); }
  /** GL textures of the shared packer's pages (all fonts share them). */
  protected get pageTextures(): (Texture | null)[] { return uiPageTextures; }
  protected glRef: GL | null = null;
  protected cssFont = '';
  private layoutScratch = new GlyphLayout();
  private wrapRegion: TextureRegion | null = null;

  constructor(faceName: string, size: number, opts?: FontOptions) {
    this.faceName = faceName;
    // W15-M2b → W17-A3 (Fonts.java L248-256, FreetypeFontLoader.loadSync):
    // the raster size is Scl-scaled for every font except the unscaled set
    // {iconLarge, logic} (L31); the outline font's borderWidth is Scl-scaled
    // too (L248-251: Scl.scl(2f)). Java's Scl.scl is the PHYSICAL-space
    // factor (arc Scl.java L33: max(round((density/1.5)/0.5)*0.5, 1) — density
    // 3 → 2 → raster 36px), while the port's Scl.scl is that factor / dpr
    // (CSS space, vars.ts L466-469) — so the raster size must be computed in
    // Java's physical space: rasterSize = (int)(size × Scl.scl × dpr). The
    // 0.5-grid snap removes the float error in Scl.scl×dpr (2/3×3 =
    // 1.9999999999999998 → 2; Scl values are always 0.5-multiples per the
    // round(…)×0.5 formula), and the (int) cast AFTER the physical multiply
    // matches Java (monospace 16 → 32 at Scl 2, not trunc(16×2/3)×3 = 30).
    // Desktop/web (rasterScale gated to 1 for ANY dpr — see rasterScaleDpr):
    // rasterSize = size, outline = raw — this constructor is a NO-OP there
    // (pixel-identity by inspection).
    const dpr = rasterScaleDpr();
    let sclJava = (opts?.unscaled === true ? 1 : Scl.scl) * dpr;
    const snapped = Math.round(sclJava * 2) / 2;
    if (Math.abs(sclJava - snapped) < 1e-9) sclJava = snapped;
    this.rasterScale = dpr;
    this.size = Math.max(1, Math.trunc(opts?.unscaled === true ? size : size * sclJava));
    this.outline = (opts?.outline ?? 0) * (opts?.unscaled === true ? 1 : sclJava);
    // shadowOffsetY is NOT Scl-scaled (Fonts.java L358-364 fontParameter) —
    // raw PHYSICAL raster px (2) on every device, like Java.
    this.shadowOffset = opts?.shadowOffset ?? 0;
    this.outlineColor = opts?.outlineColor ?? '#3f3f3f';
    this.shadowColor = opts?.shadowColor ?? '#3f3f3f';
    this.fallbackFaces = opts?.fallbackFaces ?? [];
    this.integer = opts?.integer ?? true;
    this.hasOutline = this.outline > 0;
    this.exact = getExactMetrics(faceName, this.size);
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
   * When the (family, rasterSize) pair is one of Mindustry's fonts, the numbers
   * come from EXACT_METRICS — the exact FreeType values the Java client
   * computes at the same PHYSICAL raster size (see EXACT_METRICS_RAW docs).
   * Otherwise canvas metrics approximate them with FreeType-style rounding
   * (ceil, arc FreeType.toInt semantics), measured at the raster size.
   *
   * W17-A3: every value is a RASTER-px number scaled by 1/rasterScale into the
   * port's CSS-px layout space (= Java's physical px / dpr). rasterScale 1
   * (desktop) → the raw numbers, byte-identical to before.
   *
   * capHeight follows FreeTypeFontGenerator:
   *   capHeight = hinted 'M' height + abs(shadowOffsetY)
   * (the shadow case pushes the ink shadowOffsetY RASTER px below the cap
   * line — FreeTypeFontGenerator L725-731; verified against FontCache.addText
   * + createGlyph yoffset math).
   */
  protected measureMetrics(): void {
    const s = 1 / this.rasterScale; // raster px → layout (CSS) px
    const shadow = this.shadowOffset > 0 ? Math.round(Math.abs(this.shadowOffset)) : 0; // raster px
    const ex = this.exact;
    if (ex != null) {
      this.data.capHeight = (ex.capInk + shadow) * s;
      this.data.ascent = ex.ascent * s - this.data.capHeight; // arc: ascent -= capHeight
      this.data.descent = Math.abs(ex.descent) * s;           // y-down: below baseline
      this.data.lineHeight = ex.lineHeight * s;
      this.data.down = ex.lineHeight * s;                     // y-down: -lineHeight in arc
      this.data.spaceXadvance = ex.spaceXadvance * s;
      this.data.xHeight = ex.xHeight * s;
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
      this.data.capHeight = (capH + shadow) * s;
      this.data.ascent = (Math.ceil(fba) - (capH + shadow)) * s;
      this.data.descent = Math.max(1, Math.ceil(fbd)) * s;
      this.data.lineHeight = Math.ceil(fba + fbd) * s;
      this.data.down = this.data.lineHeight;
      this.data.spaceXadvance = Math.max(1, Math.ceil(ctx.measureText(' ').width || this.size * 0.28)) * s;
      this.data.xHeight = Math.ceil(ctx.measureText('x').actualBoundingBoxAscent || this.size * 0.45) * s;
    } finally {
      ctx.font = prev;
    }
  }

  /** Exact hinted advance for a codepoint in RASTER px, or null when not in
   *  the table (callers scale by 1/rasterScale into CSS layout px). */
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

  /**
   * arc Font.setScale — affects metrics and drawing.
   *
   * WARNING (W19-A8, B2 §6-2): this is a RELATIVE accumulator
   * (FontData.setScale multiplies the metrics by old/new ratio — arc
   * FontData.java L168-182), NOT an absolute assignment. Every caller that
   * scales for one draw must restore with `setScale(1)` in a `try/finally`:
   * unlike Java (where a thrown exception kills the visible frame), this
   * port's render loop swallows per-callback exceptions
   * (blockrenderer.ts L210 isolation), so an un-restored scale silently
   * leaves the font at ~1% size — every later text of that font "disappears"
   * while icons (atlas regions, not glyphs) stay visible (B2 F3).
   */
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
      const s = 1 / this.rasterScale; // raster px → layout (CSS) px

      if (ch === ' ' || ch === '\t' || ch === '\u00a0') {
        let advance: number;
        if (ch === '\t') {
          advance = Math.ceil(this.data.spaceXadvance * 4);
        } else {
          const ex = this.exactAdvance(cp);
          // exact raster-px advance (or canvas fallback measured at the raster
          // size) → CSS px; spaceXadvance is already CSS px.
          advance = ex != null ? ex * s
            : m.width > 0 ? Math.ceil(m.width) * s
            : this.data.spaceXadvance;
        }
        glyph = blankGlyph(cp, advance);
        glyph.fixedWidth = ch === '\t';
        // Java FreeTypeFontGenerator L509-516: a space glyph's width is set
        // to its xadvance (+ padRight = 0) so wrap/ink math measures
        // trailing spaces at their advance instead of 0.
        if (ch === ' ') glyph.width = advance;
        this.data.glyphs.set(cp, glyph);
        return glyph;
      }

      const bbLeft = (m as TextMetrics).actualBoundingBoxLeft ?? 0;
      const bbRight = (m as TextMetrics).actualBoundingBoxRight ?? m.width;
      const bbAscent = (m as TextMetrics).actualBoundingBoxAscent ?? this.data.capHeight;
      const bbDescent = (m as TextMetrics).actualBoundingBoxDescent ?? 2;

      // W17-A3: box math in RASTER (physical) px. Java's FreeType bitmaps are
      // integer-sized by construction; the border width is an INTEGER physical
      // value (Fonts.java L248-251 Scl.scl(2f) — the stroker setup truncates
      // borderWidth×64 to 26.6 units, FreeTypeFontGenerator L418-423) and the
      // shadow offset is the raw 2, so floor/ceil keep every box dim integral
      // → ImageData/OffscreenCanvas never receive fractional sizes. (The old
      // CSS-space math produced a fractional 1.333px outline at Scl 2/3 →
      // non-integer srcW/srcH → [EnforceRange] TypeError = R9-5.)
      const outline = Math.round(this.outline);
      const shadowExtra = this.shadowOffset > 0 ? Math.ceil(this.shadowOffset) : 0;
      const boxLeft = Math.floor(-bbLeft) - outline;
      const boxRight = Math.ceil(bbRight) + outline;
      const boxTop = Math.floor(-bbAscent) - outline;
      const boxBottom = Math.ceil(bbDescent) + outline + shadowExtra;
      let srcW = boxRight - boxLeft;
      let srcH = boxBottom - boxTop;
      if (srcW <= 0 || srcH <= 0) {
        glyph = blankGlyph(cp, (this.exactAdvance(cp) ?? Math.ceil(m.width || 1)) * s);
        this.data.glyphs.set(cp, glyph);
        return glyph;
      }
      if (srcW > 1024 || srcH > 1024) {
        srcW = Math.min(srcW, 1024);
        srcH = Math.min(srcH, 1024);
      }

      const region = this.packer.pack(srcW, srcH);
      this.rasterizePixels(region, ch, boxLeft, boxTop, srcW, srcH);

      // W18-A14: a lazily-rasterized glyph may have spilled onto a packer page
      // created AFTER initGL — create that page's GL texture now (Java
      // PixmapPacker.Page.updateTexture creation branch). The upload itself is
      // deferred: rasterizePixels marks the page dirty and drawLayout's
      // flushDirtyPages() uploads it once per frame (a whole-page texImage2D per
      // NEW GLYPH — the old behavior — stalled mobile for seconds when a dialog
      // rasterized hundreds of CJK glyphs in one frame).
      this.ensurePageTexture(region.page);
      const pageImage = this.packer.pageImages[region.page];
      const pageW = pageImage ? pageImage.width : this.packer.pageWidth;
      const pageH = pageImage ? pageImage.height : this.packer.pageHeight;

      glyph = {
        id: cp,
        page: region.page,
        // srcX/srcY/srcW/srcH + u/v stay in RASTER px (packer-page space);
        // every LAYOUT field below is CSS px (raster / dpr) so quads draw at
        // CSS size and the physical-raster atlas maps 1:1 onto device texels.
        srcX: region.x, srcY: region.y, srcW, srcH,
        xoffset: boxLeft * s,
        // Scale-INDEPENDENT baseline: Java's incremental getGlyph divides
        // the (setScale-mutated) metrics back out — FreeTypeFontGenerator
        // L730 `baseline = ((flipped ? -ascent : ascent) + capHeight) /
        // scaleY` — because createGlyph stores yoffset in unscaled units and
        // FontCache.addGlyph multiplies by scaleY at draw. data.capHeight is
        // already scaled here when a glyph is FIRST rasterized while the
        // font is scaled (world labels set ~0.25-0.3 before CJK markers
        // draw), so without /scaleY the capHeight component would be
        // double-scaled at draw (W14-R1 M4; latent).
        yoffset: this.data.capHeight / this.data.scaleY + boxTop * s,
        // arc: xadvance = FreeType.toInt(hinted advance) (+ borderWidth + spaceX,
        // which cancel out for Mindustry's outline font and are 0 elsewhere)
        xadvance: (this.exactAdvance(cp) ?? Math.ceil(m.width || 1)) * s,
        width: srcW * s, height: srcH * s,
        u: region.x / pageW,
        u2: (region.x + srcW) / pageW,
        v: 1 - (region.y + srcH) / pageH,
        v2: 1 - region.y / pageH,
        texture: this.pageTextures[region.page] ?? null,
        fixedWidth: false,
      };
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
   *   every renderCount(2) composite is a SEQUENTIAL draw of the single
   *     mainPixmap over the current page (borderPixmap, then the shadow
   *     stamp), replicated in Java's draw order — integer OVER is NOT
   *     associative (±1 on ~22%/~46% of alpha/rgb inputs, W14-A1 brute
   *     force, agent-ctx/tmp/w14a1-verify.py), so closed forms like
   *     "(M over M) over L" are avoided.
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

    // border coverage (outline fonts): white stroke on transparent, alpha only.
    // Java: FreeTypeFontGenerator.createGlyph L544-565 — the stroker (L418-423:
    // radius borderWidth*64 in 26.6 fixed point = borderWidth px, LINECAP_ROUND +
    // LINEJOIN_ROUND, borderStraight=false) produces the OUTER band only via
    // FT_Glyph_StrokeBorder inside=false (FreeType.java L591-595). A canvas
    // stroke centered on the glyph outline with lineWidth = borderWidth*2 has
    // the same outer half; the inner half lands under the main fill and is
    // hidden by the OVER composite below (= borderPixmap.draw(mainPixmap,
    // offsetX, offsetY, true), L557-559 — main UNDER nothing, OVER the border).
    let borderCov: Uint8ClampedArray | null = null;
    if (this.outline > 0) {
      sctx.strokeStyle = '#ffffff';
      // canvas strokes center on the path; Java's stroker is (int)(borderWidth
      // × 64) 26.6 units = the integer raster-px width (see rasterize()).
      sctx.lineWidth = Math.round(this.outline) * 2;
      sctx.lineJoin = 'round';
      sctx.miterLimit = 2;
      sctx.strokeText(ch, 0, 0);
      borderCov = sctx.getImageData(0, 0, srcW, srcH).data;
      // Clear the read region in DEVICE space. clearRect is subject to the
      // CTM and the (-boxLeft,-boxTop) translation is active, so passing
      // (0,0,srcW,srcH) here would only wipe the [x0..)x[y0..) corner of the
      // canvas: the stale stroke left everywhere else is picked up as MAIN
      // coverage by the fill pass below, turning the border ring and the
      // counter-lining stroke into white glyph growth with a dark band only
      // along the bottom edge (W12-A1d root cause of the missing outline —
      // verified against the W9-D3 glyph-page dump).
      sctx.clearRect(boxLeft, boxTop, srcW, srcH);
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

    // per-pixel alphas: gA = gamma'd main, bA = gamma'd border
    // (main coverage goes through MAIN_COV_LUT first — see its derivation
    // block: Skia's unhinted gamma-boosted coverage ≈ FreeType autohint
    // coverage ^ (1/2.2); the 2.45 power inverts the ~14% ink overshoot.)
    const gA = new Uint16Array(n);
    const bA = hasBorder ? new Uint16Array(n) : null;
    for (let i = 0; i < n; i++) {
      gA[i] = GAMMA_LUT[MAIN_COV_LUT[mainCov[i * 4 + 3]]];
      if (bA) bA[i] = Math.floor(GAMMA_LUT[borderCov![i * 4 + 3]] * ba);
    }

    // ── stage 1: the glyph layer (Java: mainPixmap after the border pass) ──
    // Border fonts: borderPixmap starts as B and mainPixmap is drawn over it
    // renderCount(2) times, sequentially (L557-563). Plain/shadow fonts keep
    // the SINGLE mainPixmap here — the plain self-draw (L601-602) happens in
    // stage 2. layerA is also the shadow stamp's source (L577-591: the stamp
    // copies the post-border mainPixmap alpha of the pixel above).
    const layerR = new Uint8Array(n);
    const layerG = new Uint8Array(n);
    const layerB = new Uint8Array(n);
    const layerA = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const m = gA[i];
      if (!hasBorder) {
        layerR[i] = 255; layerG[i] = 255; layerB[i] = 255; layerA[i] = m;
        continue;
      }
      // draw 1: src (white, m) over dst (borderColor, bA)
      blendPx(255, 255, 255, m, br, bgc, bbc, bA![i]);
      // draw 2: src (white, m) over the draw-1 result
      blendPx(255, 255, 255, m, blendR, blendG, blendB, blendA);
      layerR[i] = blendR; layerG[i] = blendG; layerB[i] = blendB; layerA[i] = blendA;
    }

    // ── stage 2: shadow pass (L567-598) / plain self-draw (L599-603) ──
    // The stage-1 layer is drawn over the shadow stamp renderCount(2) times,
    // sequentially. The stamp is (shadowColor, layerAlpha[y-shadowOff]*a)
    // (L577-591); rows above the stamp see two draws over empty pixels =
    // M over M. Plain fonts (no border, no shadow) self-draw renderCount-1
    // = 1 time; bordered fonts without a shadow (outline / iconLarge) take
    // no stage-2 draw at all (L599 `else if borderWidth == 0`).
    const out = new ImageData(srcW, srcH);
    const dst = out.data;
    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const i = y * srcW + x;
        const la = layerA[i];
        let fr: number, fg: number, fb: number, fa: number;
        if (shadowOff <= 0) {
          if (hasBorder) {
            fr = layerR[i]; fg = layerG[i]; fb = layerB[i]; fa = la;
          } else {
            fr = 255; fg = 255; fb = 255; fa = blendAlpha(la, la);
          }
        } else if (y < shadowOff) {
          fr = layerR[i]; fg = layerG[i]; fb = layerB[i]; fa = blendAlpha(la, la);
        } else {
          const sSrc = layerA[i - shadowOff * srcW];
          if (sSrc > 0) {
            const sAA = Math.floor(sSrc * sa);
            // draw 1: layer over the stamp; draw 2: layer over draw-1
            blendPx(layerR[i], layerG[i], layerB[i], la, src, sgc, sbc, sAA);
            blendPx(layerR[i], layerG[i], layerB[i], la, blendR, blendG, blendB, blendA);
            fr = blendR; fg = blendG; fb = blendB; fa = blendA;
          } else {
            fr = layerR[i]; fg = layerG[i]; fb = layerB[i]; fa = blendAlpha(la, la);
          }
        }

        const o = i * 4;
        dst[o] = fr;
        dst[o + 1] = fg;
        dst[o + 2] = fb;
        dst[o + 3] = fa;
      }
    }

    // Write with the duplicateBorder ring into the page padding (see
    // expandBorder) — the packer reserves (w+2)x(h+2) per glyph, so the
    // ring lands exactly in the padding around this region.
    const pageCtx = this.packer.getPageImage(region.page).getContext('2d') as PackerContext2D;
    pageCtx.putImageData(expandBorder(out), region.x - 1, region.y - 1);
    this.packer.pageDirty[region.page] = true;
  }

  glyphFor(cp: number): Glyph | null {
    return this.data.getGlyph(cp);
  }

  // -- GL ----------------------------------------------------------------------

  /** Creates GL textures for the packer pages and uploads dirty pages. */
  initGL(gl: GL): void {
    // GL context change (Fast Refresh swapped the canvas): glyph pages bound
    // to the dead context are unusable on the new one — rebuild them. Shared
    // packer: this disposes the SHARED page textures; every font's initGL
    // (fontsInitGL runs all six in one synchronous pass) re-patches its own
    // glyphs to the new Texture objects.
    if (uiPageTextures.length > 0 && uiPageTextures[0]?.glContext !== gl.raw) {
      for (const t of uiPageTextures) {
        try { t?.dispose(); } catch { /* dead context — ignore */ }
      }
      uiPageTextures = [];
      for (let i = 0; i < this.packer.pageCount; i++) this.packer.pageDirty[i] = true;
    }
    this.glRef = gl;
    for (let i = 0; i < this.packer.pageCount; i++) {
      this.ensurePageTexture(i);
      if (this.packer.pageDirty[i]) this.uploadPage(i);
    }
    // patch glyph texture references (glyphs rasterized before initGL)
    for (const g of this.data.glyphs.values()) {
      if (g.page >= 0) g.texture = this.pageTextures[g.page] ?? null;
    }
  }

  /**
   * W18-A14: creates the GL texture for packer page `page` on demand.
   *
   * Java: arc PixmapPacker.Page.updateTexture (PixmapPacker.java L675-693) —
   * "Creates the texture if it has not been created, else reuploads the entire
   * page pixmap if the pixmap has changed" — Mindustry's incremental FreeType
   * fonts (def/outline/icon, Fonts.java incremental=true) hit the CREATION
   * branch whenever a lazily-rasterized glyph spills onto a fresh packer page,
   * at ANY point in the session. The port previously created page textures
   * only inside initGL (boot), so glyphs packed after boot onto a new page kept
   * `texture = null` and were silently skipped by drawLayout — the W18 item-5
   * "mobile text disappears, icons remain" root cause (mobile rasters are
   * Scl×dpr physical px — 36px vs 18px desktop = 4× the atlas area per glyph, so
   * a zh_CN session overflows the 1024² page 0 mid-game; desktop never does).
   * Marks the page dirty; the actual upload is deferred to flushDirtyPages().
   */
  protected ensurePageTexture(page: number): void {
    const gl = this.glRef;
    if (!gl || this.pageTextures[page]) return;
    const image = this.packer.pageImages[page];
    const w = image ? image.width : this.packer.pageWidth;
    const h = image ? image.height : this.packer.pageHeight;
    this.pageTextures[page] = Texture.empty(gl.raw, w, h);
    this.pageTextures[page]!.setFilter('linear', 'linear');
    this.packer.pageDirty[page] = true;
  }

  /**
   * W18-A14: uploads every dirty page ONCE (whole-page texImage2D). Called at
   * drawLayout/drawLayoutWorld entry so a frame that lazily rasterizes N new
   * glyphs (CJK dialog open: hundreds) performs at most one upload per dirty
   * page instead of N (Java Page.updateTexture's `dirty` flag has exactly these
   * semantics — checked when the texture is used, cleared on upload).
   */
  protected flushDirtyPages(): void {
    if (!this.glRef) return;
    for (let i = 0; i < this.packer.pageCount; i++) {
      if (this.packer.pageDirty[i]) this.uploadPage(i);
    }
  }

  /** Re-uploads page i (whole-page upload keeps the flip-Y convention). */
  protected uploadPage(page: number): void {
    const gl = this.glRef;
    const image = this.packer.pageImages[page];
    if (!gl || !image) return;
    // Java Page.updateTexture creation branch (see ensurePageTexture).
    this.ensurePageTexture(page);
    const tex = this.pageTextures[page];
    if (!tex || !tex.glTexture) return;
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
    // Java: every font shares UI.packer's pages (Fonts.java L241/L260) —
    // disposing here would free textures every OTHER font still draws from,
    // and nothing disposes fonts in-session in Mindustry. Keep API parity but
    // leave the shared pages alone (no caller exists today).
  }

  // -- measurement ---------------------------------------------------------------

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

  // -- layout (GlyphLayout.java 1:1: markup parse + arc wrap) ------------------

  /**
   * Internal: fills `out` with the laid-out runs/lines of `text`.
   *
   * Line-for-line port of arc GlyphLayout.setText (GlyphLayout.java L73-303)
   * with FontData.getGlyphs (Font.java L866-901), FontData.getWrapIndex
   * (Font.java L907-917) and GlyphLayout.wrap/adjustLastGlyph — replaces the
   * old simplified word-splitter (W14-R1 C1). Vanilla properties:
   *   - breaks happen at whitespace via getWrapIndex; when a run STARTS its
   *     line (run.x == 0) and no break char is found, the i-1 fallback breaks
   *     BETWEEN ANY TWO GLYPHS — vanilla's CJK break-anywhere behavior
   *     (breakChars is never set in vanilla Mindustry);
   *   - markup runs keep their color across wrapped lines;
   *   - padLeft/padRight are 0 (FreeTypeFontGenerator) and port glyphs carry
   *     no kerning pairs (see W14-A1).
   */
  layoutInto(out: GlyphLayout, text: string, wrapWidth: number, align: number, baseColor: Color): void {
    out.lines.length = 0;
    out.runs.length = 0;
    if (text.length === 0) {
      out.width = 0;
      out.height = this.data.capHeight;
      return;
    }
    this.ensureGlyphs(text);

    const fontData = this.data;
    const scaleX = fontData.scaleX;
    const markupEnabled = fontData.markupEnabled;
    // Java: GlyphLayout.java L78-81 — wrap off when the target can't fit ~3
    // spaces (fontData.spaceXadvance is already scale-adjusted).
    const wrap = wrapWidth > fontData.spaceXadvance * 3;

    // Java GlyphLayout.GlyphRun (GlyphLayout.java L502-516).
    interface Run {
      color: Color;
      markup: boolean;
      glyphs: Glyph[];
      /** glyphs.length+1 entries: [0] = first-glyph left offset, [k] = advance onto glyph k-1, last = last-glyph width. */
      xAdvances: number[];
      x: number;
      y: number;
      width: number;
      /** visual line index (port addition — arc tracks only y). */
      lineIndex: number;
    }
    const runs: Run[] = [];

    const isWsGlyph = (g: Glyph): boolean => fontData.isWhitespace(String.fromCharCode(g.id));

    // Java: GlyphLayout.adjustLastGlyph (GlyphLayout.java L419-425) — the last
    // xAdvance becomes the glyph's width (tight bounds).
    const adjustLastGlyph = (run: Run): void => {
      const last = run.glyphs[run.glyphs.length - 1];
      if (last == null || last.fixedWidth) return;
      const width = (last.width + last.xoffset) * scaleX; // - padRight (= 0)
      run.width += width - run.xAdvances[run.xAdvances.length - 1];
      run.xAdvances[run.xAdvances.length - 1] = width;
    };

    // Java: GlyphLayout.wrap (GlyphLayout.java L360-416) — splits `first` at
    // wrapIndex, trimming whitespace on both sides of the split. Returns the
    // second run, or null when everything past the wrap point was whitespace.
    const wrapSplit = (first: Run, wrapIndex: number, widthIndex: number): Run | null => {
      const glyphCount = first.glyphs.length;

      // Skip whitespace before the wrap index.
      let firstEnd = wrapIndex;
      while (firstEnd > 0 && isWsGlyph(first.glyphs[firstEnd - 1])) firstEnd--;

      // Skip whitespace after the wrap index.
      let secondStart = wrapIndex;
      while (secondStart < glyphCount && isWsGlyph(first.glyphs[secondStart])) secondStart++;

      // Increase first run width up to the end index.
      while (widthIndex < firstEnd) first.width += first.xAdvances[widthIndex++];
      // Reduce first run width by the wrapped glyphs that have contributed to the width.
      for (let n = firstEnd + 1; widthIndex > n;) first.width -= first.xAdvances[--widthIndex];

      let second: Run | null = null;
      if (secondStart < glyphCount) {
        const glyphs2 = first.glyphs.slice(secondStart);
        // Java removes entries [1..secondStart] then overwrites entry 0 with
        // the new line-start offset (GlyphLayout.java L398-399).
        const xAdvances2 = first.xAdvances.slice(secondStart + 1);
        xAdvances2.unshift(-glyphs2[0].xoffset * scaleX); // - padLeft (= 0)
        second = {
          color: first.color.cpy(), markup: first.markup,
          glyphs: glyphs2, xAdvances: xAdvances2,
          x: 0, y: 0, width: 0, lineIndex: 0,
        };
        first.glyphs = first.glyphs.slice(0, firstEnd);
        first.xAdvances = first.xAdvances.slice(0, firstEnd + 1);
      } else {
        // Second run is empty, just trim whitespace glyphs from end of first run.
        first.glyphs.length = firstEnd;
        first.xAdvances.length = firstEnd + 1;
      }

      if (firstEnd === 0) {
        // If the first run is now empty, remove it.
        runs.pop();
      } else {
        adjustLastGlyph(first);
      }
      return second;
    };

    // Java: FontData.getGlyphs (Font.java L866-901) over a plain source range
    // (no tags inside; "[[" escapes collapse to one '[' glyph).
    const getGlyphsFor = (start: number, end: number, lastGlyph: Glyph | null): { glyphs: Glyph[]; xAdvances: number[] } => {
      const glyphs: Glyph[] = [];
      const xAdvances: number[] = [];
      let i = start;
      while (i < end) {
        const ch = text[i++];
        const glyph = fontData.getGlyph(ch.codePointAt(0)!);
        if (glyph == null) continue; // missingGlyph == null in the port
        glyphs.push(glyph);
        if (lastGlyph == null) {
          // First glyph on a line: adjust so it isn't drawn left of 0.
          xAdvances.push(glyph.fixedWidth ? 0 : -glyph.xoffset * scaleX); // - padLeft
        } else {
          xAdvances.push(lastGlyph.xadvance * scaleX); // + kerning (none in port)
        }
        lastGlyph = glyph;
        // "[[" is an escaped left square bracket — skip the second character.
        if (markupEnabled && ch === '[' && i < end && text[i] === '[') i++;
      }
      if (lastGlyph != null) {
        xAdvances.push(lastGlyph.fixedWidth ? lastGlyph.xadvance * scaleX
          : (lastGlyph.width + lastGlyph.xoffset) * scaleX); // - padRight
      }
      return { glyphs, xAdvances };
    };

    // Java: GlyphLayout.parseColorMarkup (GlyphLayout.java L427-471). `from`
    // is the index just past '['. Returns: >= 0 valid tag (chars consumed
    // from `from`; 0 = "[]" pop), -1 = not a tag, -2 = "[[" escape.
    const parseColorMarkup = (from: number): number => {
      if (from === end) return -1; // String ended with "[".
      const first = text[from];
      if (first === '#') {
        // Parse hex color RRGGBBAA where AA is optional and defaults to 0xFF
        // when fewer than 6 chars are used.
        let colorInt = 0;
        for (let i = from + 1; i < end; i++) {
          const ch = text[i];
          if (ch === ']') {
            if (i < from + 2 || i > from + 9 || i === from + 8) break; // Illegal number of hex digits.
            if (i - from <= 7) { // RRGGBB or fewer chars.
              for (let k = 0, nn = 9 - (i - from); k < nn; k++) colorInt = colorInt * 16;
              colorInt = (colorInt | 0xff) >>> 0;
            }
            colorStack.push(new Color().rgba8888(colorInt));
            return i - from;
          }
          if (ch >= '0' && ch <= '9') colorInt = colorInt * 16 + (ch.charCodeAt(0) - 48);
          else if (ch >= 'a' && ch <= 'f') colorInt = colorInt * 16 + (ch.charCodeAt(0) - 87);
          else if (ch >= 'A' && ch <= 'F') colorInt = colorInt * 16 + (ch.charCodeAt(0) - 55);
          else break; // Unexpected character in hex color.
        }
        return -1;
      }
      if (first === '[') return -2; // "[[" is an escaped left square bracket.
      if (first === ']') { // "[]" is a "pop" color tag.
        if (colorStack.length > 1) colorStack.pop();
        return 0;
      }
      // Parse named color — exact name, like arc (no case fallback).
      const close = text.indexOf(']', from + 1);
      if (close !== -1) {
        const named = Colors.get(text.substring(from, close));
        if (named != null) {
          colorStack.push(named.cpy());
          return close - from;
        }
      }
      return -1; // Unknown color name / unclosed tag.
    };

    // Java: GlyphLayout.setText main loop (GlyphLayout.java L90-271).
    let x = 0, y = 0, width = 0;
    let lines = 0, blankLines = 0, lineIndex = 0;
    let lastGlyph: Glyph | null = null;
    const colorStack: Color[] = [baseColor];
    let color = baseColor;
    // `markup` mirrors `color`/`nextColor` assignments (arc has no flag — a
    // run's color simply IS the tag color; the port needs the flag for
    // drawLayout's mul-vs-replace decision). Reading colorStack.length at
    // run creation would be one boundary STALE because parseColorMarkup
    // pushes/pops while scanning the tag that ENDS the run.
    let colorMarkup = false;
    let nextColor = baseColor;
    let nextColorMarkup = false;
    let start = 0;
    let runStart = 0;
    const end = text.length;

    outer:
    while (true) {
      // Each run is delimited by newline or left square bracket.
      let runEnd = -1;
      let newline = false;
      if (start === end) {
        if (runStart === end) break; // End of string with no run to process.
        runEnd = end; // End of string, process last run.
      } else {
        const c = text[start++];
        if (c === '\n') {
          runEnd = start - 1;
          newline = true;
        } else if (c === '[' && markupEnabled) {
          const length = parseColorMarkup(start);
          if (length >= 0) {
            runEnd = start - 1;
            start += length + 1;
            nextColor = colorStack[colorStack.length - 1];
            nextColorMarkup = colorStack.length > 1;
          } else if (length === -2) {
            start++; // Skip first of "[[" escape sequence.
            continue outer;
          }
        }
      }

      if (runEnd !== -1) {
        if (runEnd !== runStart) { // Eg, when a color tag is at text start or a line is "\n".
          const { glyphs, xAdvances } = getGlyphsFor(runStart, runEnd, lastGlyph);
          if (glyphs.length !== 0) {
            const run: Run = {
              color: color.cpy(), markup: colorMarkup,
              glyphs, xAdvances,
              x, y, width: 0, lineIndex,
            };
            if (lastGlyph != null) {
              // Move back the width of the last glyph from the previous run
              // (GlyphLayout.java L147-150 — its ink contribution was added
              // by the previous run's final xAdvance entry).
              x -= lastGlyph.fixedWidth ? lastGlyph.xadvance * scaleX
                : (lastGlyph.width + lastGlyph.xoffset) * scaleX; // - padRight
            }
            lastGlyph = glyphs[glyphs.length - 1];
            run.x = x;
            run.y = y;
            if (newline || runEnd === end) adjustLastGlyph(run);
            runs.push(run);

            if (!wrap) { // No wrap (GlyphLayout.java L159-166).
              let runWidth = 0;
              for (let i = 0; i < xAdvances.length; i++) runWidth += xAdvances[i];
              x += runWidth;
              run.width = runWidth;
            } else {
              // Wrap or truncate-less wrap (GlyphLayout.java L168-251).
              let cur = run;
              let curXA = xAdvances;
              let n = curXA.length;
              x += curXA[0];
              cur.width = curXA[0];
              if (n > 1) {
                x += curXA[1];
                cur.width += curXA[1];
              }
              for (let i = 2; i < n; i++) {
                const glyph = cur.glyphs[i - 1];
                const glyphWidth = (glyph.width + glyph.xoffset) * scaleX; // - padRight (L176)
                if (x + glyphWidth <= wrapWidth) {
                  // Glyph fits.
                  x += curXA[i];
                  cur.width += curXA[i];
                  continue;
                }

                // Wrap.
                let wrapIndex = fontData.getWrapIndex(cur.glyphs, i);
                if ((cur.x === 0 && wrapIndex === 0) // Require at least one glyph per line.
                  || wrapIndex >= cur.glyphs.length) { // Wrap at least the glyph that didn't fit.
                  wrapIndex = i - 1;
                }
                let next: Run | null;
                if (wrapIndex === 0) { // Move entire run to next line (GlyphLayout.java L198-224).
                  next = cur;
                  cur.width = 0;

                  // Remove leading whitespace.
                  let wi = 0;
                  while (wi < cur.glyphs.length && isWsGlyph(cur.glyphs[wi])) wi++;
                  if (wi > 0) {
                    cur.glyphs.splice(0, wi);
                    cur.xAdvances.splice(1, wi);
                  }
                  if (cur.glyphs.length > 0) {
                    cur.xAdvances[0] = -cur.glyphs[0].xoffset * scaleX; // - padLeft
                  }

                  if (runs.length > 1) { // Previous run is now at the end of a line.
                    const previous = runs[runs.length - 2];
                    let lastIndex = previous.glyphs.length - 1;
                    for (; lastIndex > 0; lastIndex--) {
                      const g = previous.glyphs[lastIndex];
                      if (!isWsGlyph(g)) break;
                      previous.width -= previous.xAdvances[lastIndex + 1];
                    }
                    previous.glyphs.length = lastIndex + 1;
                    previous.xAdvances.length = lastIndex + 2;
                    adjustLastGlyph(previous);
                    width = Math.max(width, previous.x + previous.width);
                  }
                } else {
                  next = wrapSplit(cur, wrapIndex, i);
                  width = Math.max(width, cur.x + cur.width);
                  if (next == null) { // All wrapped glyphs were whitespace.
                    x = 0;
                    y += fontData.down;
                    lines++;
                    lineIndex++;
                    lastGlyph = null;
                    break;
                  }
                  runs.push(next);
                }

                // Start the loop over with the new run on the next line
                // (GlyphLayout.java L238-250).
                cur = next;
                curXA = next.xAdvances;
                n = curXA.length;
                x = curXA[0];
                if (n > 1) x += curXA[1];
                next.width += x;
                y += fontData.down;
                lines++;
                lineIndex++;
                next.x = 0;
                next.y = y;
                next.lineIndex = lineIndex;
                i = 1; // Java L248 — the for-increment resumes the fit check at glyph 1.
                lastGlyph = null; // Java L250 — stale lastGlyph would mis-apply the move-back.
              }
            }
          }
          // (glyphs.length === 0 → Java frees the run and breaks `runEnded`.)
        }

        if (newline) {
          // Next run will be on the next line.
          width = Math.max(width, x);
          x = 0;
          let down = fontData.down;
          if (runEnd === runStart) { // Blank line.
            down *= fontData.blankLineScale;
            blankLines++;
          } else lines++;
          lineIndex++;
          y += down;
          lastGlyph = null;
        }

        runStart = start;
        color = nextColor;
        colorMarkup = nextColorMarkup;
      }
    }
    width = Math.max(width, x);

    // Align runs to center or right of wrapWidth (GlyphLayout.java L278-299).
    if ((align & Align.left) === 0) {
      const center = (align & Align.center) !== 0;
      let lineWidth = 0;
      let lineY = Number.NEGATIVE_INFINITY;
      let lineStart = 0;
      for (let i = 0, n = runs.length; i < n; i++) {
        const run = runs[i];
        if (run.y !== lineY) {
          lineY = run.y;
          let shift = wrapWidth - lineWidth;
          if (center) shift /= 2;
          while (lineStart < i) runs[lineStart++].x += shift;
          lineWidth = 0;
        }
        lineWidth = Math.max(lineWidth, run.x + run.width);
      }
      let shift = wrapWidth - lineWidth;
      if (center) shift /= 2;
      while (lineStart < runs.length) runs[lineStart++].x += shift;
    }

    // Emit port GlyphRunInfo + per-line records.
    const lineCount = 1 + lines + blankLines;
    for (let i = 0; i < lineCount; i++) out.lines.push({ text: '', width: 0 });
    for (const run of runs) {
      let text2 = '';
      for (const g of run.glyphs) text2 += String.fromCodePoint(g.id);
      out.runs.push({
        text: text2,
        x: run.x,
        y: run.y,
        width: run.width,
        color: run.color,
        markup: run.markup,
        lineIndex: run.lineIndex,
      });
      const line = out.lines[run.lineIndex];
      if (line != null) {
        line.text += text2;
        line.width = Math.max(line.width, run.x + run.width);
      }
    }

    out.width = width;
    // Java L302: capHeight - lines*down - blankLines*down*blankLineScale
    // (arc `down` is negative; this y-down port negates it back).
    out.height = fontData.capHeight + lines * fontData.down + blankLines * fontData.down * fontData.blankLineScale;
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
   * multiply the base color per run on ALL channels (FontCache.java L141).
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

  /**
   * T1b (C2 W18 recommendation): Java FontCache.addGlyph CANNOT skip a glyph
   * — an untextured packer page is a hard error there. The port's old silent
   * `g.texture != null` skip is what let the page-spill regression (glyphs
   * packed onto pages created after initGL kept texture=null and vanished —
   * item 5 "text disappears, icons remain") survive six review rounds.
   * ensurePageTexture + flushDirtyPages now create/upload page textures on
   * demand, so a null texture at draw time (post-initGL) is a REGRESSION —
   * surface it loudly, once per (font, page). Pre-initGL null textures are
   * expected (initGL patches them), hence the glRef guard at call sites.
   */
  private warnNullTexture(g: Glyph, cp: number): void {
    const key = `${this.faceName}#${g.page}`;
    if (warnedNoTexturePages.has(key)) return;
    warnedNoTexturePages.add(key);
    console.warn(
      `[Font ${this.faceName}] glyph U+${cp.toString(16).toUpperCase()} on packer page ${g.page} has no GL texture — draw skipped. ` +
      'Page-spill regression: ensurePageTexture/flushDirtyPages should have created + uploaded the page. ' +
      'Java FontCache.addGlyph cannot skip glyphs, so this must never happen.',
    );
  }

  /** Draws a pre-built layout (arc Font.draw(GlyphLayout, x, y)). */
  drawLayout(layout: GlyphLayout, x: number, y: number, base: Color): void {
    const batch = Draw.batch;
    if (!batch) return;
    // W18-A14: flush lazily-rasterized glyph pages before emitting quads (Java
    // Page.updateTexture is invoked when a page's texture is used — same
    // dirty-check-once-per-upload semantics; see flushDirtyPages).
    if (this.glRef) this.flushDirtyPages();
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
        // Java FontCache.tint (FontCache.java L141): tempColor.set(run.color)
        // .mul(tint) — markup colors multiply the base color on ALL channels
        // (Label.java L224-225 color.mul(fontColor) feeds that tint), NOT
        // alpha-only: markup runs on tinted/disabled labels must desaturate
        // with the label (W14-A1 report patch / W14-R1 H2).
        runColor.setc(run.color).mul(base);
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
        if (g.width > 0 && g.height > 0) {
          if (g.texture == null) {
            // T1b: loud regression tripwire (was a silent skip — see
            // warnNullTexture).
            if (this.glRef != null) this.warnNullTexture(g, cp);
          } else {
          let gx = pen + g.xoffset * sx;
          let gy = lineCapY + g.yoffset * sy;
          let gw = g.width * sx;
          let gh = g.height * sy;
          // Java: FontCache.addGlyph rounds the quad rect when the font uses
          // integer positions (FreeType fonts are built with integer=true —
          // FreeTypeFontGenerator L202 `new Font(data, data.regions, true)`);
          // fractional quads would make the linear-filtered glyph pages
          // resample every texel → soft/deformed text. W17-A3: Java rounds in
          // its PHYSICAL-px scene — the port must round on the raster grid
          // (× rasterScale) and map back, not on CSS-px integers (which
          // quantize to whole dpr-step blocks on mobile). rasterScale 1 →
          // plain Math.round, byte-identical to before.
          if (this.integer) {
            const rs = this.rasterScale;
            gx = Math.round(gx * rs) / rs;
            gy = Math.round(gy * rs) / rs;
            gw = Math.round(gw * rs) / rs;
            gh = Math.round(gh * rs) / rs;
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
        }
        prev = g;
      }
    }
  }

  // -- draw (world pass, y-up) ----------------------------------------------
  // W14-A4: Java/arc has ONE Font.draw used in BOTH the UI scene and the
  // y-up world (WorldLabelComp.drawAt L121, Block.drawPlaceText L549) — arc
  // is y-up everywhere. This port's draw/drawLayout above is y-DOWN native
  // (the UI scene), so world-pass text (The Onset tutorial markers, drill
  // place text, construction-site counts) rendered vertically mirrored:
  // upside-down glyphs + icons, reversed line order, inverted yoffsets.
  // drawWorld/drawLayoutWorld replicate arc FontCache.addGlyph's exact y-up
  // quad math using the port's stored (y-down) glyph fields:
  //   addText (FontCache.java L557) passes y + data.ascent into addToCache,
  //   so arc quad top = y + run.y + (ascent + yoffsetArc + h)·scaleY with
  //   yoffsetArc = −ascent − yoffsetPort − h (W12-R1 D1's conversion, all in
  //   unscaled units) — the two ascent terms CANCEL, leaving
  //   ⇒ top = lineY − yoffsetPort·scaleY, bot = top − h·scaleY
  //   (W14-R1 M5: the earlier −ascent term here was a sign-derivation slip).
  // The UPPER-left vertex takes (u, v2) and the LOWER-left (u, v) — arc
  // FontCache.java L391-434 vertex order — so glyphs, embedded content-icon
  // glyphs (icons.ts registerContentIcons) and font-rasterized glyphs all
  // render upright under the y-up world camera. Lines stack DOWN the screen:
  // arc data.down = −lineHeight while this port's layout run.y = +lineHeight,
  // hence lineY = y − run.y.

  /**
   * Draws text in WORLD space (inside renderer's beginWorldPass bracket —
   * y-up projection). Same signature/semantics as draw(); see the section
   * comment above. Java: arc Font.draw (y-up) via WorldLabelComp.drawAt.
   */
  drawWorld(text: string, x: number, y: number, color?: number | Color, align?: number, wrapWidth?: number): GlyphLayout {
    const base = color == null ? this.color : (color instanceof Color ? color : new Color().rgba8888(color >>> 0));
    const halign = align ?? Align.left;
    const layout = this.layoutScratch;
    this.layoutInto(layout, text, wrapWidth ?? 0, halign, base);
    this.drawLayoutWorld(layout, x, y, base);
    return layout;
  }

  /** y-up-space variant of drawLayout (see the section comment above). */
  drawLayoutWorld(layout: GlyphLayout, x: number, y: number, base: Color): void {
    const batch = Draw.batch;
    if (!batch) return;
    // W18-A14: flush lazily-rasterized glyph pages (see drawLayout).
    if (this.glRef) this.flushDirtyPages();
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
        // Same full-channel multiply as drawLayout (FontCache.java L141
        // set(run.color).mul(tint); W14-A1 report patch / W14-R1 H2).
        runColor.setc(run.color).mul(base);
      } else {
        runColor.setc(base);
      }
      const packed = packColor(runColor.r, runColor.g, runColor.b, runColor.a);
      // arc run.y is negative-down (data.down = -lineHeight); the port's
      // layout stores +down — either way line 1 sits BELOW line 0 on screen.
      const lineCapY = y - run.y;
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
        if (g.width > 0 && g.height > 0) {
          if (g.texture == null) {
            // T1b: loud regression tripwire (was a silent skip — see
            // warnNullTexture).
            if (this.glRef != null) this.warnNullTexture(g, cp);
          } else {
          let gx = pen + g.xoffset * sx;
          // arc FontCache.addText (L557) adds +data.ascent to y, then
          // addGlyph's quad top = y + run.y + (ascent + yoffsetArc + h)·sy;
          // with yoffsetArc = −ascent − yoffsetPort − h (W12-R1 D1 identity,
          // unscaled units) BOTH ascent terms cancel ⇒ top = lineY −
          // yoffset·sy — NO extra −ascent (the old form was 1px low at
          // scale 1; W14-R1 M5, re-derived and verified on 'M':
          // y+1·s+(−18)·s+15·s = y−2·s = y−yoffset·s).
          let top = lineCapY - g.yoffset * sy;
          let gw = g.width * sx;
          let gh = g.height * sy;
          // Same physical-grid integer rounding as drawLayout (FontCache
          // addGlyph; see the comment there — W17-A3).
          if (this.integer) {
            const rs = this.rasterScale;
            gx = Math.round(gx * rs) / rs;
            top = Math.round(top * rs) / rs;
            gw = Math.round(gw * rs) / rs;
            gh = Math.round(gh * rs) / rs;
          }
          const bot = top - gh;
          const gx2 = gx + gw;
          // Corner UV attachment = arc addGlyph vertex order: LOWER-left ←
          // (u, v), UPPER-left ← (u, v2), UPPER-right ← (u2, v2),
          // LOWER-right ← (u2, v) — same UV list as drawLayout, positions
          // passed top-first (this batch takes corners 1..4; no face culling).
          batch.quadTex(
            g.texture,
            gx, top, gx, bot, gx2, bot, gx2, top,
            g.u, g.v2, g.u, g.v, g.u2, g.v, g.u2, g.v2,
            packed, packed, packed, packed,
          );
          }
        }
        prev = g;
      }
    }
  }
}

const tmpColor1 = new Color();

// ─────────────────────────────────────────────────────────────────────────────
// Markup color registry — EXACTLY vanilla (W14-A2f; W14-R1 H-finding):
//   arc Colors.reset()  — arc-core/src/arc/graphics/Colors.java L52-97
//   + UI.loadColors()   — mindustry/core/src/mindustry/core/UI.java L104-110
// Vanilla registers NO Pal.* color as a markup name and never overrides
// [gray]: bundle strings' [gray] resolves to arc gray #7f7f7f (Color.java
// L14), NOT Pal.gray #454545 — the old ~70-Pal-color table + [gray] override
// made ~26 bundle strings render darker than vanilla. Values mirror
// logic.ts's ColorsMap (the same vanilla table for mlog %[] literals).
// ─────────────────────────────────────────────────────────────────────────────

function put(name: string, hex: string, alpha = 1): void {
  const c = new Color().setHex(hex);
  c.a = alpha;
  Colors.set(name, c);
}

/** arc Color.java statics, keyed exactly as arc Colors.reset() puts them. */
const arcColors: Array<[string, string]> = [
  ['CLEAR', '#00000000'], ['BLACK', '#000000'],
  ['WHITE', '#ffffff'], ['LIGHT_GRAY', '#bfbfbf'], ['GRAY', '#7f7f7f'], ['DARK_GRAY', '#3f3f3f'],
  ['LIGHT_GREY', '#bfbfbf'], ['GREY', '#7f7f7f'], ['DARK_GREY', '#3f3f3f'],
  ['BLUE', '#4169e1'], // = Color.royal — "overridden for better visuals" (Colors.java L70)
  ['NAVY', '#000080'], ['ROYAL', '#4169e1'], ['SLATE', '#708090'], ['SKY', '#87ceeb'],
  ['CYAN', '#00ffff'], ['TEAL', '#008080'],
  ['GREEN', '#38d667'], // "overridden for better visuals" (Colors.java L79)
  ['ACID', '#7fff00'], ['LIME', '#32cd32'], ['FOREST', '#228b22'], ['OLIVE', '#6b8e23'],
  ['YELLOW', '#ffff00'], ['GOLD', '#ffd700'], ['GOLDENROD', '#daa520'], ['ORANGE', '#ffa500'],
  ['BROWN', '#8b4513'], ['TAN', '#d2b48c'], ['BRICK', '#b22222'],
  ['RED', '#e55454'], // "overridden for better visuals" (Colors.java L89)
  ['SCARLET', '#ff341c'], ['CRIMSON', '#dc143c'], ['CORAL', '#ff7f50'], ['SALMON', '#fa8072'],
  ['PINK', '#ff69b4'], ['MAGENTA', '#ff00ff'],
  ['PURPLE', '#a020f0'], ['VIOLET', '#ee82ee'], ['MAROON', '#b03060'],
];

/**
 * Installs the markup color palette — EXACTLY the vanilla set (arc
 * Colors.reset() + Mindustry UI.loadColors()'s 5 additions), plus a small
 * PORT-INTERNAL block for the logic editor's syntax highlighting (vanilla
 * LogicDialog.java L84 colors tokens with direct Pal.* objects, not markup;
 * the port's lcanvas.ts/dialogs-logic.ts emit [name] markup instead — these
 * keys never appear in bundles). Idempotent.
 */
export function registerMindustryColors(): void {
  // arc Colors.reset() (Colors.java L52-93): the predefined UPPER-case map.
  for (const [name, hex] of arcColors) put(name, hex, name === 'CLEAR' ? 0 : 1);
  // Colors.java L96: lowercase copy of every key, '_' stripped.
  for (const [name] of arcColors) {
    Colors.set(name.toLowerCase().replace(/_/g, ''), Colors.get(name)!);
  }

  // UI.loadColors() (UI.java L104-110) — Mindustry's ONLY markup additions.
  put('accent', '#ffd37f');  // Pal.accent  (Pal.java L79)
  put('unlaunched', '#8982ed');
  putC('highlight', new Color().setHex('#ffd37f').lerp(Color.white, 0.3));
  put('stat', '#ffd37f');    // Pal.stat   (Pal.java L80)
  put('negstat', '#e55454'); // Pal.negativeStat (Pal.java L81)

  // PORT-INTERNAL (NOT vanilla): logic-editor highlight names — lcanvas.ts
  // categoryDefs (darkishGray/logic*) + dialogs-logic.ts classMarkup
  // (ammo=string tokens, place=number tokens, Java LogicDialog typeColor).
  put('darkishGray', '#4d4d4d');
  put('logicIo', '#a08a8a');
  put('logicBlocks', '#d4816b');
  put('logicOperations', '#877bad');
  put('logicControl', '#6bb2b2');
  put('logicUnits', '#c7b59d');
  put('logicWorld', '#6b84d4');
  put('ammo', '#ff8947');    // Pal.ammo
  put('place', '#6335f8');   // Pal.place
}

function putC(name: string, c: Color): void {
  Colors.set(name, c);
}
