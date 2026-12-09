/**
 * Scene2D style drawables — port of arc.scene.style.*
 * (Drawable, BaseDrawable, TextureRegionDrawable, NinePatchDrawable,
 * TiledDrawable) plus Mindustry's ColorDrawable / TintedDrawable /
 * ScaledDrawable used by Tex/Styles.
 *
 * All drawables draw with y-down coordinates. Tint semantics follow arc:
 * the current Draw color is multiplied into the drawable's own tint.
 */
import { Color } from '../graphics/color';
import { TextureRegion, AtlasRegion } from '../graphics/region';
import { Draw, Fill } from '../graphics/batch';
import type { SpriteBatch } from '../graphics/batch';
import { Scl } from '../util/math';

const tmpColor = new Color();

/** arc.scene.style.Drawable */
export interface Drawable {
  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void;
  drawTransformed?(batch: SpriteBatch, x: number, y: number, originX: number, originY: number,
    width: number, height: number, scaleX: number, scaleY: number, rotation: number): void;
  getLeftWidth(): number;
  setLeftWidth(leftWidth: number): void;
  getRightWidth(): number;
  setRightWidth(rightWidth: number): void;
  getTopHeight(): number;
  setTopHeight(topHeight: number): void;
  getBottomHeight(): number;
  setBottomHeight(bottomHeight: number): void;
  getMinWidth(): number;
  setMinWidth(minWidth: number): void;
  getMinHeight(): number;
  setMinHeight(minHeight: number): void;
  /** default: getMinWidth() */
  imageSize?(): number;
}

/** arc.scene.style.BaseDrawable — stores size info, draws nothing. */
export class BaseDrawable implements Drawable {
  protected name: string | null = null;
  private leftWidth = 0;
  private rightWidth = 0;
  private topHeight = 0;
  private bottomHeight = 0;
  private minWidth = 0;
  private minHeight = 0;

  constructor(drawable?: Drawable) {
    if (drawable) {
      if (drawable instanceof BaseDrawable) this.name = (drawable as BaseDrawable).getName();
      this.leftWidth = drawable.getLeftWidth();
      this.rightWidth = drawable.getRightWidth();
      this.topHeight = drawable.getTopHeight();
      this.bottomHeight = drawable.getBottomHeight();
      this.minWidth = drawable.getMinWidth();
      this.minHeight = drawable.getMinHeight();
    }
  }

  draw(_batch: SpriteBatch, _x: number, _y: number, _width: number, _height: number): void { /* noop */ }
  getLeftWidth(): number { return this.leftWidth; }
  setLeftWidth(leftWidth: number): void { this.leftWidth = leftWidth; }
  getRightWidth(): number { return this.rightWidth; }
  setRightWidth(rightWidth: number): void { this.rightWidth = rightWidth; }
  getTopHeight(): number { return this.topHeight; }
  setTopHeight(topHeight: number): void { this.topHeight = topHeight; }
  getBottomHeight(): number { return this.bottomHeight; }
  setBottomHeight(bottomHeight: number): void { this.bottomHeight = bottomHeight; }
  getMinWidth(): number { return this.minWidth; }
  setMinWidth(minWidth: number): void { this.minWidth = minWidth; }
  getMinHeight(): number { return this.minHeight; }
  setMinHeight(minHeight: number): void { this.minHeight = minHeight; }
  getName(): string | null { return this.name; }
  setName(name: string | null): void { this.name = name; }
  toString(): string { return this.name != null ? this.name : this.constructor.name; }
}

/** arc.scene.style.TextureRegionDrawable */
export class TextureRegionDrawable extends BaseDrawable {
  protected regionRef: TextureRegion | null = null;
  protected tintColor = new Color(1, 1, 1, 1);
  protected scaleFactor = 1;

  constructor(region?: TextureRegion, scale = 1) {
    super();
    this.scaleFactor = scale;
    if (region) this.setRegion(region);
  }

  static from(drawable: TextureRegionDrawable): TextureRegionDrawable {
    const d = new TextureRegionDrawable();
    if (drawable.regionRef) d.setRegion(drawable.regionRef);
    d.tintColor.setc(drawable.tintColor);
    d.scaleFactor = drawable.scaleFactor;
    d.setLeftWidth(drawable.getLeftWidth());
    d.setRightWidth(drawable.getRightWidth());
    d.setTopHeight(drawable.getTopHeight());
    d.setBottomHeight(drawable.getBottomHeight());
    d.setMinWidth(drawable.getMinWidth());
    d.setMinHeight(drawable.getMinHeight());
    return d;
  }

  imageSize(): number { return this.regionRef ? this.regionRef.width : 0; }

  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    if (!this.regionRef) return;
    // tint multiplied with the current color (arc semantics)
    const cur = Draw.getColor();
    tmpColor.set(this.tintColor.r * cur.r, this.tintColor.g * cur.g, this.tintColor.b * cur.b, this.tintColor.a * cur.a);
    Draw.color(tmpColor);
    Draw.rect(this.regionRef, x + width / 2, y + height / 2, width, height);
  }

  drawTransformed(batch: SpriteBatch, x: number, y: number, originX: number, originY: number,
    width: number, height: number, scaleX: number, scaleY: number, rotation: number): void {
    if (!this.regionRef) return;
    // Java: TextureRegionDrawable.draw(x,y,ox,oy,w,h,sx,sy,rot) L49-53 passes the
    // origin through to Draw.rect — rotation is about (originX, originY), not
    // the quad center.
    const cur = Draw.getColor();
    tmpColor.set(this.tintColor.r * cur.r, this.tintColor.g * cur.g, this.tintColor.b * cur.b, this.tintColor.a * cur.a);
    Draw.color(tmpColor);
    Draw.rect(this.regionRef, x + width / 2, y + height / 2, width * scaleX, height * scaleY, originX, originY, rotation);
    void batch;
  }

  set(region: TextureRegion): this {
    this.setRegion(region);
    return this;
  }

  getRegion(): TextureRegion | null { return this.regionRef; }

  setRegion(region: TextureRegion): void {
    this.regionRef = region;
    this.setMinWidth(this.scaleFactor * region.width);
    this.setMinHeight(this.scaleFactor * region.height);
  }

  getTint(): Color { return this.tintColor; }
  setTint(tint: Color): void { this.tintColor.setc(tint); }

  tint(tint: Color): TextureRegionDrawable;
  tint(r: number, g: number, b: number, a: number): TextureRegionDrawable;
  tint(tintOrR: Color | number, g?: number, b?: number, a?: number): TextureRegionDrawable {
    const drawable = TextureRegionDrawable.from(this);
    if (typeof tintOrR === 'number') drawable.tintColor.set(tintOrR, g!, b!, a!);
    else drawable.tintColor.setc(tintOrR);
    return drawable;
  }
}

/** Scaled drawable: wraps another drawable and multiplies its size by a factor. */
export class ScaledDrawable extends BaseDrawable {
  constructor(public drawable: Drawable | null = null, public scale = 1) {
    super();
    if (drawable) {
      this.setMinWidth(drawable.getMinWidth() * scale);
      this.setMinHeight(drawable.getMinHeight() * scale);
      this.setLeftWidth(drawable.getLeftWidth() * scale);
      this.setRightWidth(drawable.getRightWidth() * scale);
      this.setTopHeight(drawable.getTopHeight() * scale);
      this.setBottomHeight(drawable.getBottomHeight() * scale);
    }
  }

  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    if (!this.drawable) return;
    this.drawable.draw(batch, x, y, width * this.scale, height * this.scale);
  }
}

/** scratch region for NinePatch sub-quads (Java reuses its vertices array; we
 *  reuse one TextureRegion per call chain — synchronous use only). */
const patchRegion = new TextureRegion();
/** scratch color for NinePatch color*current (Java static tmpDrawColor). */
const patchTmpColor = new Color();

/**
 * arc.graphics.g2d.NinePatch — 9-slice drawing over a region with splits
 * [left, right, top, bottom]. Pads [left, right, top, bottom] optional;
 * unset pads are the -1 sentinel (getPad*() then falls back to the split
 * size, exactly like arc).
 * Y-down.
 */
export class NinePatch {
  region: TextureRegion;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** arc uses -1 as the "unset" sentinel; getPadLeft() then returns left. */
  padLeft = -1;
  padRight = -1;
  padTop = -1;
  padBottom = -1;
  color: Color | null = null;

  constructor(region: TextureRegion, left?: number, right?: number, top?: number, bottom?: number) {
    this.region = region;
    if (left !== undefined && right !== undefined && top !== undefined && bottom !== undefined) {
      this.left = left; this.right = right; this.top = top; this.bottom = bottom;
    } else if (region instanceof AtlasRegion && region.splits) {
      const s = region.splits;
      this.left = s[0]; this.right = s[1]; this.top = s[2]; this.bottom = s[3];
      // arc NinePatch(region, splits...) does NOT read region pads; the atlas
      // loader applies them afterwards via setPadding (TextureAtlas.createPatch).
    } else {
      this.left = 0; this.right = 0; this.top = 0; this.bottom = 0;
    }
  }

  getTotalWidth(): number { return this.region.width; }
  getTotalHeight(): number { return this.region.height; }
  getMiddleWidth(): number { return Math.max(0, this.region.width - this.left - this.right); }
  getMiddleHeight(): number { return Math.max(0, this.region.height - this.top - this.bottom); }

  /** arc setPadding. */
  setPadding(left: number, right: number, top: number, bottom: number): void {
    this.padLeft = left;
    this.padRight = right;
    this.padTop = top;
    this.padBottom = bottom;
  }

  /** Returns the left padding if set, else getLeftWidth() (arc). */
  getPadLeft(): number { return this.padLeft === -1 ? this.left : this.padLeft; }
  /** See {@link #setPadding}. */
  getPadRight(): number { return this.padRight === -1 ? this.right : this.padRight; }
  /** Returns the top padding if set, else getTopHeight() (arc). */
  getPadTop(): number { return this.padTop === -1 ? this.top : this.padTop; }
  /** Returns the bottom padding if set, else getBottomHeight() (arc). */
  getPadBottom(): number { return this.padBottom === -1 ? this.bottom : this.padBottom; }

  /**
   * draws the patch stretched to (width, height) with y-down top-left at (x, y).
   * `scale` replicates arc's ScaledNinePatchDrawable draw path
   * (patch.draw(x, y, 0, 0, width/scale, height/scale, scale, scale, 0)):
   * the destination split sizes are multiplied by scale while the source
   * fractions stay unscaled (1 = plain ninepatch).
   */
  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number, scale = 1): void {
    const region = this.region;
    const drawRegion = patchRegion;
    drawRegion.texture = region.texture;

    // NOTE: this port's atlas regions store GL v flipped: region.v is the
    // image BOTTOM edge, region.v2 the image TOP edge. V fractions are
    // therefore measured FROM THE IMAGE BOTTOM; the TOP patch must sample
    // the image's top strip ([1 - vTop, 1] in v-space), the BOTTOM patch the
    // bottom strip ([0, vBottom]) — swapping them renders the source
    // vertically mirrored (the old bug: rounded corners became inward
    // notches / "open frames", underlines drew at the top).
    const uvWidth = region.u2 - region.u;
    const uvHeight = region.v2 - region.v;

    const left = this.left * scale, right = this.right * scale, top = this.top * scale, bottom = this.bottom * scale;
    const srcMiddleWidth = this.getMiddleWidth();
    const srcMiddleHeight = this.getMiddleHeight();
    const middleWidth = srcMiddleWidth > 0 ? Math.max(0, width - left - right) : 0;
    const middleHeight = srcMiddleHeight > 0 ? Math.max(0, height - top - bottom) : 0;

    // source fractions use the UNSCALED splits (they describe the texture)
    const uLeft = this.left / region.width;
    const uRight = this.right / region.width;
    const vTop = this.top / region.height;
    const vBottom = this.bottom / region.height;

    // rows: [destY, destHeight, srcVStart(fraction from image bottom), srcVHeight(fraction)]
    const rows: [number, number, number, number][] = [];
    if (top > 0) rows.push([y, top, 1 - vTop, vTop]);
    if (middleHeight > 0) rows.push([y + top, middleHeight, vBottom, 1 - vTop - vBottom]);
    if (bottom > 0) rows.push([y + top + middleHeight, bottom, 0, vBottom]);

    // cols: [destX, destWidth, srcUStart(fraction from image left), srcUWidth(fraction)]
    const cols: [number, number, number, number][] = [];
    if (left > 0) cols.push([x, left, 0, uLeft]);
    if (middleWidth > 0) cols.push([x + left, middleWidth, uLeft, 1 - uLeft - uRight]);
    if (right > 0) cols.push([x + left + middleWidth, right, 1 - uRight, uRight]);

    const prevColor = this.color ? patchTmpColor.setc(Draw.getColor()) : null;
    if (this.color) {
      const cur = Draw.getColor();
      tmpColor.set(this.color.r * cur.r, this.color.g * cur.g, this.color.b * cur.b, this.color.a * cur.a);
      Draw.color(tmpColor);
    }

    for (const [dy, dh, sv, sh] of rows) {
      for (const [dx, dw, su, sw] of cols) {
        if (dw <= 0 || dh <= 0 || sw <= 0 || sh <= 0) continue;
        drawRegion.u = region.u + su * uvWidth;
        drawRegion.v = region.v + sv * uvHeight;
        drawRegion.u2 = region.u + (su + sw) * uvWidth;
        drawRegion.v2 = region.v + (sv + sh) * uvHeight;
        Draw.rect(drawRegion, dx + dw / 2, dy + dh / 2, dw, dh);
      }
    }

    if (prevColor) Draw.color(prevColor);
    void batch;
  }
}

/** arc.scene.style.NinePatchDrawable */
export class NinePatchDrawable extends BaseDrawable {
  protected patch: NinePatch | null = null;

  constructor(patch?: NinePatch) {
    super();
    if (patch) this.setPatch(patch);
  }

  static from(d: NinePatchDrawable): NinePatchDrawable {
    const out = new NinePatchDrawable();
    out.patch = d.patch;
    out.setMinWidth(d.getMinWidth());
    out.setMinHeight(d.getMinHeight());
    out.setLeftWidth(d.getLeftWidth());
    out.setRightWidth(d.getRightWidth());
    out.setTopHeight(d.getTopHeight());
    out.setBottomHeight(d.getBottomHeight());
    return out;
  }

  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    this.patch?.draw(batch, x, y, width, height);
  }

  getPatch(): NinePatch | null { return this.patch; }

  setPatch(patch: NinePatch): void {
    this.patch = patch;
    this.setMinWidth(patch.getTotalWidth());
    this.setMinHeight(patch.getTotalHeight());
    // arc: the drawable's content padding is the patch's PAD, which falls
    // back to the split sizes when unset — NOT zero. This insets children of
    // ninepatch-backed Tables (buttons, panes, fields) by the border width.
    this.setTopHeight(patch.getPadTop());
    this.setRightWidth(patch.getPadRight());
    this.setBottomHeight(patch.getPadBottom());
    this.setLeftWidth(patch.getPadLeft());
  }

  tint(tint: Color): NinePatchDrawable {
    const drawable = NinePatchDrawable.from(this);
    const old = drawable.patch!;
    const p = new NinePatch(old.region, old.left, old.right, old.top, old.bottom);
    p.padLeft = old.padLeft; p.padRight = old.padRight;
    p.padTop = old.padTop; p.padBottom = old.padBottom;
    p.color = tint.cpy();
    drawable.patch = p;
    return drawable;
  }
}

/**
 * arc.scene.style.ScaledNinePatchDrawable — nine patch scaled by Scl at draw
 * time and in its inset getters. Java ctor L7/L14: `this.scale =
 * Scl.scl(multiplier)` — on Android dpr 3 that is 2, on desktop 1; this
 * port's Scl is the same Java value divided by dpr (core/vars.ts +
 * ui/mobileui.ts applyMobileScl, W15-P2 CSS-space bridge), so the on-screen
 * border (split × scale) matches vanilla exactly: dpr 3 → 12 × 2/3 = 8 CSS
 * px = Java's 12 × 2 = 24 physical px. Every atlas ninepatch drawable goes
 * through this class in Java (arc TextureAtlas.drawable L240:
 * `new ScaledNinePatchDrawable(patch, drawableScale)`) — that missing wrapper
 * is why the port's mobile button borders/insets were dpr× too wide (W18
 * item 4 mid-word wraps) before W18-B1 wired atlasDrawable through here.
 */
export class ScaledNinePatchDrawable extends NinePatchDrawable {
  /** arc `scale` field — Scl.scl(multiplier), captured at construction. */
  readonly scale: number;

  constructor(patch: NinePatch, multiplier = 1) {
    super(patch);
    this.scale = Scl.sclx(multiplier);
    this.setMinWidth(patch.getTotalWidth() * this.scale);
    this.setMinHeight(patch.getTotalHeight() * this.scale);
  }

  /** arc ScaledNinePatchDrawable.draw — patch scaled by `scale` into the box. */
  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    this.patch?.draw(batch, x, y, width, height, this.scale);
  }

  getLeftWidth(): number { return this.patch ? this.patch.getPadLeft() * this.scale : super.getLeftWidth(); }
  getRightWidth(): number { return this.patch ? this.patch.getPadRight() * this.scale : super.getRightWidth(); }
  getTopHeight(): number { return this.patch ? this.patch.getPadTop() * this.scale : super.getTopHeight(); }
  getBottomHeight(): number { return this.patch ? this.patch.getPadBottom() * this.scale : super.getBottomHeight(); }
}

/** Flat color fill (Mindustry ColorDrawable). */
export class ColorDrawable extends BaseDrawable {
  color: Color;

  constructor(color: Color | number) {
    super();
    this.color = typeof color === 'number' ? new Color().setInt(color >>> 0) : color.cpy();
  }

  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    const cur = Draw.getColor();
    tmpColor.set(this.color.r * cur.r, this.color.g * cur.g, this.color.b * cur.b, this.color.a * cur.a);
    Draw.color(tmpColor);
    Fill.crect(x, y, width, height);
    void batch;
  }

  tint(tint: Color): ColorDrawable {
    return new ColorDrawable(tmpColor.setc(this.color).mul(tint));
  }
}

/** Mindustry Tex.TintedDrawable — a region drawable with a color multiply. */
export class TintedDrawable extends TextureRegionDrawable {
  constructor(drawable: Drawable, color: Color) {
    super();
    if (drawable instanceof TextureRegionDrawable && drawable.getRegion()) {
      this.setRegion(drawable.getRegion()!);
      this.tintColor.setc(drawable.getTint()).mul(color);
      this.setLeftWidth(drawable.getLeftWidth());
      this.setRightWidth(drawable.getRightWidth());
      this.setTopHeight(drawable.getTopHeight());
      this.setBottomHeight(drawable.getBottomHeight());
    } else {
      this.tintColor.setc(color);
    }
  }
}

/** scratch region for TiledDrawable partial tiles (Java Tmp.tr1). */
const tiledTmpRegion = new TextureRegion();

/**
 * arc.scene.style.TiledDrawable — repeats the region instead of stretching.
 * Faithful port of arc TiledDrawable.draw (L44-86), including its quirks:
 *  - the draw color is REPLACED (not multiplied with the current color);
 *  - full tiles are centered on the (x + i*w, y + ii*h) lattice (arc
 *    Draw.rect is centered — tiles overhang the box by half a tile and the
 *    partial edges use remainingY/2 as the vertical center offset).
 * Partial-tile UVs are translated to this port's flipped-v convention
 * (v = image bottom, v2 = image top): arc's Tmp.tr1.set(u, v2, u2, v)
 * becomes setUV(u, v, u2, v2) with this port's region v/v2 fields.
 */
export class TiledDrawable extends TextureRegionDrawable {
  private tileWidth = 0;
  private tileHeight = 0;
  private color = new Color(1, 1, 1, 1);

  constructor(region?: TextureRegion) {
    super(region);
    if (region) {
      this.tileWidth = region.width;
      this.tileHeight = region.height;
    }
  }

  setTileSize(w: number, h: number): void {
    this.tileWidth = w;
    this.tileHeight = h;
  }

  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    const region = this.getRegion();
    if (!region || this.tileWidth <= 0 || this.tileHeight <= 0) return;
    const texture = region.texture;
    if (!texture) return;
    const regionWidth = this.tileWidth, regionHeight = this.tileHeight;
    const fullX = Math.trunc(width / regionWidth), fullY = Math.trunc(height / regionHeight);
    const remainingX = width - regionWidth * fullX, remainingY = height - regionHeight * fullY;
    const startX = x, startY = y;
    const tile = tiledTmpRegion;
    tile.texture = texture;
    // Java: Draw.color(color) — replaces the color outright (the tint does
    // NOT multiply the current batch color here, unlike TextureRegionDrawable).
    Draw.color(this.color);
    for (let i = 0; i < fullX; i++) {
      y = startY;
      for (let ii = 0; ii < fullY; ii++) {
        Draw.rect(region, x, y, regionWidth, regionHeight);
        y += regionHeight;
      }
      x += regionWidth;
    }
    if (remainingX > 0) {
      // Right edge: partial width, full region height.
      tile.setUV(region.u, region.v, region.u + remainingX / texture.width, region.v2);
      y = startY;
      for (let ii = 0; ii < fullY; ii++) {
        Draw.rect(tile, x + remainingX / 2, y + remainingY / 2, remainingX, remainingY);
        y += regionHeight;
      }
      // Upper right corner: partial width, bottom remainingY strip.
      if (remainingY > 0) {
        tile.setUV(region.u, region.v, region.u + remainingX / texture.width,
          region.v + remainingY / texture.height);
        Draw.rect(tile, x + remainingX / 2, y + remainingY / 2, remainingX, remainingY);
      }
    }
    if (remainingY > 0) {
      // Top edge: full width, bottom remainingY strip.
      tile.setUV(region.u, region.v, region.u2, region.v + remainingY / texture.height);
      x = startX;
      y = startY + fullY * regionHeight;
      for (let i = 0; i < fullX; i++) {
        Draw.rect(tile, x + remainingX / 2, y + remainingY / 2, remainingX, remainingY);
        x += regionWidth;
      }
    }
    void batch;
  }
}
