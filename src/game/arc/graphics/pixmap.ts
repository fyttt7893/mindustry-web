/**
 * Pixmap — port of the arc.graphics.Pixmap subset used by this engine
 * (minimap, map previews, screenshots, pixel ops).
 *
 * Storage: `pixels` is a Uint32Array with one 0xRRGGBBAA packed color per pixel,
 * row-major, index y * width + x — the same integer layout arc uses for its
 * RGBA8888 pixmap colors (arc Pixmap.get/set docs: "the color in RGBA8888 format",
 * and Color.rgba() packs (r << 24) | (g << 16) | (b << 8) | a).
 *
 * PixmapPacker — shelf packer with per-glyph padding and multiple pages, replacing
 * the (much larger) arc.graphics.g2d.PixmapPacker for glyph-cache use. Pages rasterize
 * lazily into OffscreenCanvases (`pageImages`) so `pack()` itself is pure data and
 * works headless (e.g. in tests); `pageDirty[i]` marks pages needing texture re-upload.
 */

/** 2D drawing context union (both share drawImage/getImageData used here) */
export type PackerContext2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

let oobWarned = false;
function warnOutOfBounds(x: number, y: number): void {
  if (oobWarned) return;
  oobWarned = true;
  console.warn(`[pixmap] out-of-bounds pixel access ignored (x=${x}, y=${y}); further accesses are silent`);
}

export class Pixmap {
  width: number;
  height: number;
  pixels: Uint32Array;

  constructor(width: number, height: number, clearColorRGBA = 0) {
    if (width <= 0 || height <= 0) throw new Error(`Pixmap: invalid size ${width}x${height}`);
    this.width = width;
    this.height = height;
    this.pixels = new Uint32Array(width * height);
    if (clearColorRGBA !== 0) this.fill(clearColorRGBA);
  }

  /** Decodes an image through a canvas 2D context into a Pixmap. */
  static fromImage(img: ImageBitmap | HTMLImageElement | OffscreenCanvas): Pixmap {
    const w = img.width;
    const h = img.height;
    if (!w || !h) throw new Error(`Pixmap.fromImage: invalid image size ${w}x${h}`);

    let ctx: PackerContext2D;
    if (typeof OffscreenCanvas !== 'undefined') {
      ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    } else {
      // very old browser fallback
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    }
    ctx.drawImage(img as CanvasImageSource, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;

    const out = new Pixmap(w, h);
    const px = out.pixels;
    for (let i = 0, j = 0; i < px.length; i++, j += 4) {
      px[i] = ((data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]) >>> 0;
    }
    return out;
  }

  /** @return whether this point is in the pixmap (arc Pixmap.in) */
  in(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** flat index of a pixel (y * width + x) */
  indexAt(x: number, y: number): number {
    return y * this.width + x;
  }

  /** Iterates every position in this Pixmap (arc Pixmap.each), rows top to bottom. */
  each(cons: (x: number, y: number) => void): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        cons(x, y);
      }
    }
  }

  /** The pixel color in RGBA8888 format, or 0 if out of bounds (arc semantics). */
  get(x: number, y: number): number {
    if (!this.in(x, y)) {
      warnOutOfBounds(x, y);
      return 0;
    }
    return this.pixels[y * this.width + x];
  }

  /** The pixel color in RGBA8888 format, clamped to image bounds. No bounds checks on the clamped coords. */
  getClamp(x: number, y: number): number {
    return this.getRaw(
      Math.max(Math.min(x, this.width - 1), 0),
      Math.max(Math.min(y, this.height - 1), 0)
    );
  }

  /** The pixel color in RGBA8888 format. No bounds checks are done! */
  getRaw(x: number, y: number): number {
    return this.pixels[y * this.width + x];
  }

  /** Sets a pixel with an RGBA8888 color. Out-of-bounds writes are ignored (arc semantics; warns once in dev). */
  set(x: number, y: number, rgba: number): void {
    if (this.in(x, y)) {
      this.pixels[y * this.width + x] = rgba >>> 0;
    } else {
      warnOutOfBounds(x, y);
    }
  }

  /** Sets a pixel with an RGBA8888 color. No bounds checks are done! */
  setRaw(x: number, y: number, rgba: number): void {
    this.pixels[y * this.width + x] = rgba >>> 0;
  }

  /** Fills the complete bitmap with the specified color. */
  fill(rgba: number): void {
    this.pixels.fill(rgba >>> 0);
  }

  /** Fills a rectangle (x, y, w, h) with clipping, y-axis pointing downwards (arc fillRect). */
  fillRect(x: number, y: number, w: number, h: number, rgba: number): void {
    let x2 = x + w - 1;
    let y2 = y + h - 1;
    if (x >= this.width || y >= this.height || x2 < 0 || y2 < 0) return;
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (x2 >= this.width) x2 = this.width - 1;
    if (y2 >= this.height) y2 = this.height - 1;
    const px = this.pixels;
    const c = rgba >>> 0;
    for (let yy = y; yy <= y2; yy++) {
      const row = yy * this.width;
      px.fill(c, row + x, row + x2 + 1);
    }
  }

  /** Draws a rectangle OUTLINE (x, y, w, h), y-axis pointing downwards (arc drawRect). */
  drawRect(x: number, y: number, w: number, h: number, rgba: number): void {
    this.hline(x, x + w - 1, y, rgba);
    this.hline(x, x + w - 1, y + h - 1, rgba);
    this.vline(y, y + h - 1, x, rgba);
    this.vline(y, y + h - 1, x + w - 1, rgba);
  }

  /** Draws a circle outline (midpoint algorithm — arc drawCircle). */
  drawCircle(x: number, y: number, radius: number, rgba: number): void {
    let px = 0;
    let py = radius;
    // Java int division truncates toward zero — Math.trunc matches
    let p = Math.trunc((5 - radius * 4) / 4);

    this.circlePoints(x, y, px, py, rgba);
    while (px < py) {
      px++;
      if (p < 0) {
        p += 2 * px + 1;
      } else {
        py--;
        p += 2 * (px - py) + 1;
      }
      this.circlePoints(x, y, px, py, rgba);
    }
  }

  private circlePoints(cx: number, cy: number, x: number, y: number, rgba: number): void {
    if (x === 0) {
      this.set(cx, cy + y, rgba);
      this.set(cx, cy - y, rgba);
      this.set(cx + y, cy, rgba);
      this.set(cx - y, cy, rgba);
    } else if (x === y) {
      this.set(cx + x, cy + y, rgba);
      this.set(cx - x, cy + y, rgba);
      this.set(cx + x, cy - y, rgba);
      this.set(cx - x, cy - y, rgba);
    } else if (x < y) {
      this.set(cx + x, cy + y, rgba);
      this.set(cx - x, cy + y, rgba);
      this.set(cx + x, cy - y, rgba);
      this.set(cx - x, cy - y, rgba);
      this.set(cx + y, cy + x, rgba);
      this.set(cx - y, cy + x, rgba);
      this.set(cx + y, cy - x, rgba);
      this.set(cx - y, cy - x, rgba);
    }
  }

  /** Fills a circle with the center at x, y (arc fillCircle). */
  fillCircle(x: number, y: number, radius: number, rgba: number): void {
    let f = 1 - radius;
    let ddF_x = 1;
    let ddF_y = -2 * radius;
    let px = 0;
    let py = radius;

    this.hline(x, x, y + radius, rgba);
    this.hline(x, x, y - radius, rgba);
    this.hline(x - radius, x + radius, y, rgba);

    while (px < py) {
      if (f >= 0) {
        py--;
        ddF_y += 2;
        f += ddF_y;
      }
      px++;
      ddF_x += 2;
      f += ddF_x;
      this.hline(x - px, x + px, y + py, rgba);
      this.hline(x - px, x + px, y - py, rgba);
      this.hline(x - py, x + py, y + px, rgba);
      this.hline(x - py, x + py, y - px, rgba);
    }
  }

  /** Draws a line between the given coordinates (Bresenham — arc drawLine). */
  drawLine(x1: number, y1: number, x2: number, y2: number, rgba: number): void {
    let x = x1;
    const dx = Math.abs(x2 - x);
    const sx = x < x2 ? 1 : -1;
    let y = y1;
    const dy = Math.abs(y2 - y);
    const sy = y < y2 ? 1 : -1;
    let err = dx - dy;

    for (;;) {
      this.set(x, y, rgba);
      if (x === x2 && y === y2) return;

      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }

  /** Draws the whole pixmap at x, y (top left), 1:1, no blending. */
  drawPixmap(pixmap: Pixmap, x: number, y: number): void {
    this.drawPixmapRegion(pixmap, 0, 0, pixmap.width, pixmap.height, x, y);
  }

  /**
   * Draws a sub-region of `src` at (dx, dy), 1:1, no blending or filtering
   * (arc Pixmap.draw same-size blit path). Clips against both pixmaps;
   * overlapping self-draws are handled safely.
   */
  drawPixmapRegion(src: Pixmap, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number): void {
    if (sw <= 0 || sh <= 0) return;
    // clip source
    let sx0 = sx, sy0 = sy;
    let dx0 = dx, dy0 = dy;
    if (sx0 < 0) { dx0 -= sx0; sx0 = 0; }
    if (sy0 < 0) { dy0 -= sy0; sy0 = 0; }
    const sx1 = Math.min(sx + sw, src.width);
    const sy1 = Math.min(sy + sh, src.height);
    if (sx1 <= sx0 || sy1 <= sy0) return;

    // clip destination
    if (dx0 >= this.width || dy0 >= this.height) return;
    const skipLeft = dx0 < 0 ? -dx0 : 0;
    const skipTop = dy0 < 0 ? -dy0 : 0;
    const copyW = Math.min(sx1 - (sx0 + skipLeft), this.width - dx0 - skipLeft);
    const copyH = Math.min(sy1 - (sy0 + skipTop), this.height - dy0 - skipTop);
    if (copyW <= 0 || copyH <= 0) return;

    const startX = dx0 + skipLeft;
    const startY = dy0 + skipTop;
    for (let row = 0; row < copyH; row++) {
      const srcIdx = (sy0 + skipTop + row) * src.width + (sx0 + skipLeft);
      const dstIdx = (startY + row) * this.width + startX;
      // TypedArray.set handles same-buffer overlap as if via a temporary copy
      this.pixels.set(src.pixels.subarray(srcIdx, srcIdx + copyW), dstIdx);
    }
  }

  /** @return a newly allocated copy with the same pixels. */
  copy(): Pixmap {
    const out = new Pixmap(this.width, this.height);
    out.pixels.set(this.pixels);
    return out;
  }

  /** @return a newly allocated pixmap, flipped vertically. */
  flipY(): Pixmap {
    const out = new Pixmap(this.width, this.height);
    for (let y = 0; y < this.height; y++) {
      const srcRow = y * this.width;
      const dstRow = (this.height - 1 - y) * this.width;
      out.pixels.set(this.pixels.subarray(srcRow, srcRow + this.width), dstRow);
    }
    return out;
  }

  /** @return a newly allocated pixmap, flipped horizontally. */
  flipX(): Pixmap {
    const out = new Pixmap(this.width, this.height);
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        out.pixels[row + this.width - 1 - x] = this.pixels[row + x];
      }
    }
    return out;
  }

  /** Converts to ImageData (RGBA byte order). */
  toImageData(): ImageData {
    const out = new ImageData(this.width, this.height);
    const d = out.data;
    const px = this.pixels;
    for (let i = 0, j = 0; i < px.length; i++, j += 4) {
      const v = px[i];
      d[j] = (v >>> 24) & 0xff;
      d[j + 1] = (v >>> 16) & 0xff;
      d[j + 2] = (v >>> 8) & 0xff;
      d[j + 3] = v & 0xff;
    }
    return out;
  }

  private hline(x1: number, x2: number, y: number, rgba: number): void {
    if (y < 0 || y >= this.height) return;
    if (x1 > x2) { const t = x1; x1 = x2; x2 = t; }
    if (x1 < 0) x1 = 0;
    if (x2 >= this.width) x2 = this.width - 1;
    if (x1 > x2) return;
    const row = y * this.width;
    this.pixels.fill(rgba >>> 0, row + x1, row + x2 + 1);
  }

  private vline(y1: number, y2: number, x: number, rgba: number): void {
    if (x < 0 || x >= this.width) return;
    if (y1 > y2) { const t = y1; y1 = y2; y2 = t; }
    if (y1 < 0) y1 = 0;
    if (y2 >= this.height) y2 = this.height - 1;
    const col = x;
    const c = rgba >>> 0;
    const px = this.pixels;
    for (let y = y1; y <= y2; y++) px[y * this.width + col] = c;
  }

  /** @return the blended result of the input colors (arc Pixmap.blend, RGBA8888). */
  static blend(src: number, dst: number): number {
    const src_a = src & 0xff;
    if (src_a === 0) return dst;

    const dst_a0 = dst & 0xff;
    if (dst_a0 === 0) return src;
    let dst_b = (dst >>> 8) & 0xff;
    let dst_g = (dst >>> 16) & 0xff;
    let dst_r = (dst >>> 24) & 0xff;

    const dst_a = dst_a0 - ((dst_a0 * src_a) / 255 | 0);
    const a = dst_a + src_a;
    dst_r = (dst_r * dst_a + ((src >>> 24) & 0xff) * src_a) / a | 0;
    dst_g = (dst_g * dst_a + ((src >>> 16) & 0xff) * src_a) / a | 0;
    dst_b = (dst_b * dst_a + ((src >>> 8) & 0xff) * src_a) / a | 0;
    return (((dst_r << 24) | (dst_g << 16) | (dst_b << 8) | a) >>> 0);
  }

  /** @return whether the alpha of this RGBA8888 color is 0 (arc Pixmap.empty). */
  static empty(i: number): boolean {
    return (i & 0x000000ff) === 0;
  }
}

/** a packed page region produced by PixmapPacker.pack */
export interface PackPageRegion {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** internal shelf state of one packer page */
interface ShelfPage {
  width: number;
  height: number;
  /** next free x in the current row */
  cursorX: number;
  /** top y of the current row */
  rowY: number;
  /** height of the current row */
  rowH: number;
}

/**
 * Shelf packer (rows per page, 2px inter-glyph spacing, unbounded pages).
 *
 * Every `pack(w, h)` reserves an allocation box of (w+2) x (h+2) and returns the
 * inner rect at (box + 1, box + 1). This matches the NET spacing of Mindustry's
 * UI.packer = new PixmapPacker(4096, 2048, 2, true) (Fonts.java L241 — arc
 * PixmapPacker padding 2 + duplicateBorder): 2 pixels between neighboring glyph
 * inks, and font.ts writes the duplicateBorder edge-replication ring (arc
 * PixmapPacker.java L274-286) into that padding, so packed regions never share
 * an edge pixel nor bleed through linear filtering. Rects larger than the page
 * size get a dedicated oversized page, so pack() never fails.
 */
export class PixmapPacker {
  readonly pageWidth: number;
  readonly pageHeight: number;

  private readonly pages: ShelfPage[] = [];
  /**
   * Raster surfaces per page, created lazily on first drawTo (keeps pack() usable
   * in non-DOM environments). Entry is null until the page is first drawn to.
   */
  readonly pageImages: (OffscreenCanvas | null)[] = [];
  /** true when a page's pixels changed since the owning texture was last uploaded */
  readonly pageDirty: boolean[] = [];

  constructor(pageWidth = 512, pageHeight = 512) {
    if (pageWidth <= 0 || pageHeight <= 0) throw new Error(`PixmapPacker: invalid page size ${pageWidth}x${pageHeight}`);
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
  }

  get pageCount(): number {
    return this.pages.length;
  }

  /** Packs a w x h rect and returns its region (with 1px padding around it). */
  pack(w: number, h: number): PackPageRegion {
    if (w <= 0 || h <= 0) throw new Error(`PixmapPacker.pack: invalid size ${w}x${h}`);
    const pad = 1;
    const pw = w + pad * 2;
    const ph = h + pad * 2;

    let page = this.pages[this.pages.length - 1];
    if (!page || !PixmapPacker.fits(page, pw, ph)) {
      // dedicated page when the rect cannot fit a standard page
      page = this.newPage(Math.max(this.pageWidth, pw), Math.max(this.pageHeight, ph));
    }

    // wrap to a new row if needed (guaranteed to fit)
    if (page.cursorX + pw > page.width) {
      page.rowY += page.rowH;
      page.rowH = 0;
      page.cursorX = 0;
    }

    const x = page.cursorX;
    const y = page.rowY;
    page.cursorX += pw;
    page.rowH = Math.max(page.rowH, ph);

    const index = this.pages.indexOf(page);
    return { page: index, x: x + pad, y: y + pad, w, h };
  }

  private static fits(page: ShelfPage, pw: number, ph: number): boolean {
    if (pw > page.width || ph > page.height) return false;
    let rowY = page.rowY;
    if (page.cursorX + pw > page.width) rowY += page.rowH;
    return rowY + ph <= page.height;
  }

  private newPage(width: number, height: number): ShelfPage {
    const page: ShelfPage = { width, height, cursorX: 0, rowY: 0, rowH: 0 };
    this.pages.push(page);
    this.pageImages.push(null);
    this.pageDirty.push(false);
    return page;
  }

  /** Gets (creating if needed) the raster surface of a page. */
  getPageImage(page: number): OffscreenCanvas {
    const existing = this.pageImages[page];
    if (existing) return existing;
    const info = this.pages[page];
    if (!info) throw new Error(`PixmapPacker: no such page ${page}`);
    if (typeof OffscreenCanvas === 'undefined') {
      throw new Error('PixmapPacker: OffscreenCanvas is not available in this environment');
    }
    const canvas = new OffscreenCanvas(info.width, info.height);
    this.pageImages[page] = canvas;
    return canvas;
  }

  /**
   * Rasterizes content into a packed region: `drawer(ctx, x, y)` must draw its
   * content with its top-left at (x, y) on the page context. Marks the page dirty.
   */
  drawTo(region: PackPageRegion, drawer: (ctx: PackerContext2D, x: number, y: number) => void): void {
    const canvas = this.getPageImage(region.page);
    const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    drawer(ctx, region.x, region.y);
    this.pageDirty[region.page] = true;
  }
}
