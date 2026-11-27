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
 * ─── Rasterization ───────────────────────────────────────────────────────────
 * Each codepoint is rasterized on first use (CJK included, cached forever) into
 * a shared PixmapPacker page (1024x1024) through a canvas 2D context:
 *   ctx.font = `${size}px face, fallback1, ...`
 *   textBaseline = 'alphabetic', white fill; optional baked outline
 *   (strokeText with lineWidth = 2*outline BEFORE fillText — Mindustry's
 *   FreeType border equivalent) and optional baked shadow (drawn first,
 *   offset by shadowOffsetY, in shadowColor — Fonts.java's def font params).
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

  readonly faceName: string;
  readonly size: number;
  protected readonly outline: number;
  protected readonly outlineColor: string;
  protected readonly shadowOffset: number;
  protected readonly shadowColor: string;
  protected readonly fallbackFaces: string[];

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
    this.hasOutline = this.outline > 0;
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

  /** (Re)measures font metrics with the current css font (call after the face loads). */
  refreshMetrics(): void {
    this.measureMetrics();
    this.data.glyphs.clear();
    this.precacheCommon();
  }

  protected measureMetrics(): void {
    const ctx = getMeasureContext();
    const prev = ctx.font;
    ctx.font = this.cssFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    try {
      const mH = ctx.measureText('H');
      const mG = ctx.measureText('Mg');
      const capH = Math.ceil(mH.actualBoundingBoxAscent || mG.actualBoundingBoxAscent || this.size * 0.7);
      const fba = (mG as TextMetrics).fontBoundingBoxAscent ?? capH * 1.35;
      const fbd = (mG as TextMetrics).fontBoundingBoxDescent ?? Math.ceil(mG.actualBoundingBoxDescent || this.size * 0.22);
      const ascent = Math.max(fba, capH);
      const descent = Math.max(1, fbd);
      this.data.capHeight = capH;
      this.data.ascent = ascent;
      this.data.descent = descent;
      this.data.lineHeight = Math.max(capH + 2, Math.ceil(ascent + descent));
      this.data.down = this.data.lineHeight;
      this.data.spaceXadvance = Math.max(1, Math.ceil(ctx.measureText(' ').width || this.size * 0.28));
      this.data.xHeight = Math.ceil(ctx.measureText('x').actualBoundingBoxAscent || this.size * 0.45);
    } finally {
      ctx.font = prev;
    }
  }

  /** Rasterizes the common ASCII set so early frames don't rasterize mid-draw. */
  protected precacheCommon(): void {
    this.ensureGlyphs('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;!@#%()[]{}-+/\'"');
  }

  get capHeight(): number { return this.data.capHeight; }
  get lineHeight(): number { return this.data.lineHeight; }
  get spaceXadvance(): number { return this.data.spaceXadvance; }
  getScaleX(): number { return this.data.scaleX; }
  getScaleY(): number { return this.data.scaleY; }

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
          : Math.ceil(m.width || this.data.spaceXadvance);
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
        glyph = blankGlyph(cp, Math.ceil(m.width || 1));
        this.data.glyphs.set(cp, glyph);
        return glyph;
      }
      if (srcW > 1024 || srcH > 1024) {
        srcW = Math.min(srcW, 1024);
        srcH = Math.min(srcH, 1024);
      }

      const region = this.packer.pack(srcW, srcH);
      this.packer.drawTo(region, (pctx: PackerContext2D, x: number, y: number) => {
        pctx.save();
        // pen origin inside the packed box
        pctx.translate(x - boxLeft, y - boxTop);
        pctx.font = this.cssFont;
        pctx.textAlign = 'left';
        pctx.textBaseline = 'alphabetic';
        if (this.shadowOffset > 0) {
          pctx.fillStyle = this.shadowColor;
          pctx.fillText(ch, 0, this.shadowOffset);
        }
        if (this.outline > 0) {
          pctx.strokeStyle = this.outlineColor;
          pctx.lineWidth = this.outline * 2;
          pctx.lineJoin = 'round';
          pctx.miterLimit = 2;
          pctx.strokeText(ch, 0, 0);
        }
        pctx.fillStyle = '#ffffff';
        pctx.fillText(ch, 0, 0);
        pctx.restore();
      });

      const pageImage = this.packer.pageImages[region.page];
      const pageW = pageImage ? pageImage.width : this.packer.pageWidth;
      const pageH = pageImage ? pageImage.height : this.packer.pageHeight;

      glyph = {
        id: cp,
        page: region.page,
        srcX: region.x, srcY: region.y, srcW, srcH,
        xoffset: boxLeft,
        yoffset: this.data.capHeight + boxTop,
        xadvance: Math.ceil(m.width || 1),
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

  glyphFor(cp: number): Glyph | null {
    return this.data.getGlyph(cp);
  }

  // -- GL ----------------------------------------------------------------------

  /** Creates GL textures for the packer pages and uploads dirty pages. */
  initGL(gl: GL): void {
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

      let shift = 0;
      if ((align & Align.left) === 0 && wrapWidth > 0) {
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
          const gx = pen + g.xoffset * sx;
          const gy = lineCapY + g.yoffset * sy;
          const gw = g.width * sx;
          const gh = g.height * sy;
          batch.quadTex(
            g.texture,
            gx, gy, gx, gy + gh, gx + gw, gy + gh, gx + gw, gy,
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
