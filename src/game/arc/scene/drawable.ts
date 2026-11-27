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
    const cur = Draw.getColor();
    tmpColor.set(this.tintColor.r * cur.r, this.tintColor.g * cur.g, this.tintColor.b * cur.b, this.tintColor.a * cur.a);
    Draw.color(tmpColor);
    Draw.rect(this.regionRef, x + width / 2, y + height / 2, width * scaleX, height * scaleY, rotation);
    void originX; void originY; void batch;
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

/**
 * arc.graphics.g2d.NinePatch — 9-slice drawing over a region with splits
 * [left, right, top, bottom]. Pads [left, right, top, bottom] optional.
 * Y-down.
 */
export class NinePatch {
  region: TextureRegion;
  left: number;
  right: number;
  top: number;
  bottom: number;
  padLeft = 0;
  padRight = 0;
  padTop = 0;
  padBottom = 0;
  color: Color | null = null;

  constructor(region: TextureRegion, left?: number, right?: number, top?: number, bottom?: number) {
    this.region = region;
    if (left !== undefined && right !== undefined && top !== undefined && bottom !== undefined) {
      this.left = left; this.right = right; this.top = top; this.bottom = bottom;
    } else if (region instanceof AtlasRegion && region.splits) {
      const s = region.splits;
      this.left = s[0]; this.right = s[1]; this.top = s[2]; this.bottom = s[3];
      if (region.pads) {
        const p = region.pads;
        this.padLeft = p[0]; this.padRight = p[1]; this.padTop = p[2]; this.padBottom = p[3];
      }
    } else {
      this.left = 0; this.right = 0; this.top = 0; this.bottom = 0;
    }
  }

  getTotalWidth(): number { return this.region.width; }
  getTotalHeight(): number { return this.region.height; }
  getMiddleWidth(): number { return Math.max(0, this.region.width - this.left - this.right); }
  getMiddleHeight(): number { return Math.max(0, this.region.height - this.top - this.bottom); }

  /** draws the patch stretched to (width, height) with y-down top-left at (x, y). */
  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    const region = this.region;
    const drawRegion = new TextureRegion();
    drawRegion.texture = region.texture;

    const uvWidth = region.u2 - region.u;
    const uvHeight = region.v2 - region.v;

    const left = this.left, right = this.right, top = this.top, bottom = this.bottom;
    const srcMiddleWidth = this.getMiddleWidth();
    const srcMiddleHeight = this.getMiddleHeight();
    const middleWidth = srcMiddleWidth > 0 ? Math.max(0, width - left - right) : 0;
    const middleHeight = srcMiddleHeight > 0 ? Math.max(0, height - top - bottom) : 0;

    const uLeft = left / region.width;
    const uRight = right / region.width;
    const vTop = top / region.height;
    const vBottom = bottom / region.height;

    // rows: [destY, destHeight, srcVStart(fraction), srcVHeight(fraction)]
    const rows: [number, number, number, number][] = [];
    if (top > 0) rows.push([y, top, 0, vTop]);
    if (middleHeight > 0) rows.push([y + top, middleHeight, vTop, 1 - vTop - vBottom]);
    if (bottom > 0) rows.push([y + top + middleHeight, bottom, 1 - vBottom, vBottom]);

    const cols: [number, number, number, number][] = [];
    if (left > 0) cols.push([x, left, 0, uLeft]);
    if (middleWidth > 0) cols.push([x + left, middleWidth, uLeft, 1 - uLeft - uRight]);
    if (right > 0) cols.push([x + left + middleWidth, right, 1 - uRight, uRight]);

    const prevColor = this.color ? Draw.getColor().cpy() : null;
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
    this.setTopHeight(patch.padTop);
    this.setRightWidth(patch.padRight);
    this.setBottomHeight(patch.padBottom);
    this.setLeftWidth(patch.padLeft);
  }

  tint(tint: Color): NinePatchDrawable {
    const drawable = NinePatchDrawable.from(this);
    const p = new NinePatch(drawable.patch!.region, drawable.patch!.left, drawable.patch!.right, drawable.patch!.top, drawable.patch!.bottom);
    p.padLeft = drawable.patch!.padLeft; p.padRight = drawable.patch!.padRight;
    p.padTop = drawable.patch!.padTop; p.padBottom = drawable.patch!.padBottom;
    p.color = tint.cpy();
    drawable.patch = p;
    return drawable;
  }
}

/** arc.scene.style.ScaledNinePatchDrawable semantics via patch scale. */
export class ScaledNinePatchDrawable extends NinePatchDrawable {
  constructor(patch: NinePatch, public scale = 1) {
    super(patch);
    this.setMinWidth(patch.getTotalWidth() * scale);
    this.setMinHeight(patch.getTotalHeight() * scale);
    this.setLeftWidth(0);
    this.setRightWidth(0);
    this.setTopHeight(0);
    this.setBottomHeight(0);
  }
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

/** arc.scene.style.TiledDrawable — repeats the region instead of stretching. */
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
    const cur = Draw.getColor();
    tmpColor.set(this.color.r * cur.r, this.color.g * cur.g, this.color.b * cur.b, this.color.a * cur.a);
    Draw.color(tmpColor);
    const fullX = Math.floor(width / this.tileWidth);
    const fullY = Math.floor(height / this.tileHeight);
    for (let i = 0; i <= fullX; i++) {
      for (let ii = 0; ii <= fullY; ii++) {
        const w = Math.min(this.tileWidth, width - i * this.tileWidth);
        const h = Math.min(this.tileHeight, height - ii * this.tileHeight);
        if (w <= 0 || h <= 0) continue;
        Draw.rect(region, x + i * this.tileWidth + w / 2, y + ii * this.tileHeight + h / 2, w, h);
      }
    }
    void batch;
  }
}
