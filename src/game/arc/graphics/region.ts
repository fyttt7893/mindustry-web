/**
 * TextureRegion / AtlasRegion / TextureAtlas — port of arc.graphics.g2d.TextureAtlas.
 * `.aatls` binary format verified against the official v159.7 release atlas.
 */
import type { Texture } from './texture';

export class TextureRegion {
  texture: Texture | null = null;
  u = 0; v = 0; u2 = 1; v2 = 1;
  width = 0; height = 0;

  constructor(texture?: Texture, x?: number, y?: number, w?: number, h?: number) {
    if (texture && x !== undefined && y !== undefined && w !== undefined && h !== undefined) {
      this.texture = texture;
      this.setRegion(x, y, w, h);
    }
  }
  /**
   * Sets the region from pixel coords (arc TextureRegion.set(int,int,int,int) L103-111).
   *
   * V-flip note: this port uploads textures with rows flipped (pre-flipped
   * ImageBitmaps / UNPACK_FLIP_Y_WEBGL — see Texture.fromImage and the batch
   * ctor), so GL v grows from the image BOTTOM: v = image bottom edge,
   * v2 = image top edge (v < v2). arc computes v = y/h unflipped because arc
   * uploads pixmaps unflipped (v = image top, v2 = image bottom); this flip
   * is the bridge between the two upload conventions and matches
   * TextureAtlas.load below — the ONLY self-consistent choice for this port's
   * batch/drawable UV math. Full-texture (0,0,w,h) regions are unaffected
   * ([0,1] both ways).
   */
  setRegion(x: number, y: number, w: number, h: number): void {
    const tex = this.texture!;
    const inv = 1 / tex.width, invH = 1 / tex.height;
    this.u = x * inv;
    this.v = 1 - (y + h) * invH;
    this.u2 = (x + w) * inv;
    this.v2 = 1 - y * invH;
    this.width = Math.abs(w); this.height = Math.abs(h);
    // W18-B1 parity: arc set(int,int,int,int) L103-111 delegates to set(float..)
    // L113-132, which insets 1x1 regions by a quarter texel per side ("For a 1x1
    // region, adjust UVs toward pixel center to avoid filtering artifacts on AMD
    // GPUs when drawing very stretched"). Our old inline skipped that inset.
    if (this.width === 1 && this.height === 1) {
      const adjustX = 0.25 / tex.width;
      this.u += adjustX;
      this.u2 -= adjustX;
      const adjustY = 0.25 / tex.height;
      this.v += adjustY;
      this.v2 -= adjustY;
    }
  }
  set(reg: TextureRegion): void {
    this.texture = reg.texture;
    this.u = reg.u; this.v = reg.v; this.u2 = reg.u2; this.v2 = reg.v2;
    this.width = reg.width; this.height = reg.height;
  }
  flip(x: boolean, y: boolean): void {
    if (x) { const t = this.u; this.u = this.u2; this.u2 = t; }
    if (y) { const t = this.v; this.v = this.v2; this.v2 = t; }
  }
  /**
   * Sets UVs directly (arc TextureRegion.set(float,float,float,float) L113-132),
   * including arc's 1x1-region quarter-texel inset (avoids edge-texel sampling
   * artifacts on stretched 1x1 regions on some GPUs).
   * Callers pass GL v-space UVs in THIS port's flipped convention
   * (v = image bottom edge, v2 = image top edge).
   */
  setUV(u: number, v: number, u2: number, v2: number): void {
    this.width = Math.round(Math.abs(u2 - u) * (this.texture?.width ?? 0));
    this.height = Math.round(Math.abs(v2 - v) * (this.texture?.height ?? 0));
    if (this.width === 1 && this.height === 1 && this.texture) {
      const adjustX = 0.25 / this.texture.width;
      u += adjustX; u2 -= adjustX;
      const adjustY = 0.25 / this.texture.height;
      v += adjustY; v2 -= adjustY;
    }
    this.u = u; this.v = v; this.u2 = u2; this.v2 = v2;
  }
}

export class AtlasRegion extends TextureRegion {
  name = '';
  offsetX = 0; offsetY = 0;
  originalWidth = 0; originalHeight = 0;
  packedWidth = 0; packedHeight = 0;
  splits: number[] | null = null;
  pads: number[] | null = null;
}

const FILTER_NAMES = ['nearest', 'linear', 'mipmap', 'mipmapNearestNearest', 'mipmapLinearNearest', 'mipmapNearestLinear', 'mipmapLinearLinear'] as const;
const WRAP_NAMES = ['mirroredRepeat', 'clampToEdge', 'repeat'] as const;
export type TextureFilterName = typeof FILTER_NAMES[number];
export type TextureWrapName = typeof WRAP_NAMES[number];

export interface AtlasPageInfo {
  image: string;
  width: number;
  height: number;
  minFilter: TextureFilterName;
  magFilter: TextureFilterName;
  wrapX: TextureWrapName;
  wrapY: TextureWrapName;
}

// W18-B1 (audit of the W18-A3 atlasUiPx change): splits/pads stay RAW
// texture px — the exact mirror of arc AtlasRegion.splits/pads
// (TextureAtlas.java L347-355 reads them verbatim into int[]). Do NOT divide
// them by devicePixelRatio here:
//  1. Java's ninepatch border is NOT a fixed physical size either — arc
//     TextureAtlas.drawable(name) L240 wraps every split region in
//     `new ScaledNinePatchDrawable(patch, drawableScale)`, whose scale is
//     `Scl.scl(multiplier)` (ScaledNinePatchDrawable.java L7/L14) — so a
//     `button` border on Android dpr 3 draws at 12×Scl.scl(1) = 24 PHYSICAL
//     px (= 8 CSS px in this port's space), not 12 physical (4 CSS).
//     Dividing by dpr here AND missing the Scaled wrapper would leave borders
//     2× thinner than vanilla; the mobile fix is the ScaledNinePatchDrawable
//     wrapper in drawable.ts + styles.ts atlasDrawable (landed together with
//     this revert).
//  2. NinePatch.draw uses splits for BOTH the destination border size AND
//     the source UV fractions (`left / region.width`, drawable.ts L265-268) —
//     exactly like Java, where texture px == UI units on every native
//     backend. Storing ÷dpr values here corrupted the source fractions
//     (button middle sampled 28/36 of the texture instead of 12/36).
//  3. Desktop/web must stay dpr-invariant (arc Scl.java L29 ignores density
//     on desktop; same invariant as font.ts rasterScaleDpr) — an
//     unconditional ÷dpr shrank borders on Windows 125-150% scaling desktops.

/**
 * Parses `.aatls` bytes → { pages: PageInfo[], regions: AtlasRegion[] }.
 * Format: "AATLS" + version byte, then per page: marker(1) str(image) s(w) s(h) b(min) b(mag) b(wrapX) b(wrapY) i(count),
 * per region: str(name) s(left) s(top) s(w) s(h) bool(hasOffsets→4s) bool(hasSplits→4s) bool(hasPads→4s).
 */
export function parseAatls(data: Uint8Array): { pages: AtlasPageInfo[]; regions: AtlasRegion[] } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 0;
  const rdStr = (): string => {
    const len = view.getUint16(pos); pos += 2;
    const s = utf8Decode(data, pos, len); pos += len;
    return s;
  };
  const rdByte = (): number => view.getUint8(pos++);
  const rdShort = (): number => { const v = view.getInt16(pos); pos += 2; return v; };
  const rdInt = (): number => { const v = view.getInt32(pos); pos += 4; return v; };

  if (data.length < 6 || String.fromCharCode(data[0], data[1], data[2], data[3], data[4]) !== 'AATLS') {
    throw new Error('Invalid .aatls header');
  }
  pos = 6; // skip magic + version

  const pages: AtlasPageInfo[] = [];
  const regions: AtlasRegion[] = [];
  while (pos < data.length) {
    const marker = rdByte();
    if (marker !== 1) throw new Error(`Invalid page marker at ${pos}`);
    const image = rdStr();
    const width = rdShort(), height = rdShort();
    const min = FILTER_NAMES[rdByte()], mag = FILTER_NAMES[rdByte()];
    const wrapX = WRAP_NAMES[rdByte()], wrapY = WRAP_NAMES[rdByte()];
    const count = rdInt();
    const pageIdx = pages.length;
    pages.push({ image, width, height, minFilter: min, magFilter: mag, wrapX, wrapY });
    for (let j = 0; j < count; j++) {
      const region = new AtlasRegion();
      region.name = rdStr();
      const left = rdShort(), top = rdShort(), w = rdShort(), h = rdShort();
      region.packedWidth = w; region.packedHeight = h;
      region.width = w; region.height = h;
      region.originalWidth = w; region.originalHeight = h;
      // Stash pixel coords: page index in texture lookup happens at load.
      (region as AtlasRegion & { _page: number; _left: number; _top: number })._page = pageIdx;
      (region as AtlasRegion & { _page: number; _left: number; _top: number })._left = left;
      (region as AtlasRegion & { _page: number; _left: number; _top: number })._top = top;
      if (rdByte()) {
        region.offsetX = rdShort(); region.offsetY = rdShort();
        region.originalWidth = rdShort(); region.originalHeight = rdShort();
      }
      if (rdByte()) region.splits = [rdShort(), rdShort(), rdShort(), rdShort()];
      if (rdByte()) region.pads = [rdShort(), rdShort(), rdShort(), rdShort()];
      regions.push(region);
    }
  }
  return { pages, regions };
}

function utf8Decode(bytes: Uint8Array, off: number, len: number): string {
  // Java modified UTF-8: 0 byte encodes as 2-byte; otherwise standard.
  let out = '';
  let end = off + len;
  for (let i = off; i < end; ) {
    const b = bytes[i++];
    if (b < 0x80) out += String.fromCharCode(b);
    else if ((b >> 5) === 6) out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else if ((b >> 4) === 14) out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else out += '\ufffd';
  }
  return out;
}

export interface TextureAtlasOptions {
  /** base url for page images, e.g. "/assets/sprites/". Image names appended. */
  baseUrl: string;
  /** loads and assigns textures to pages/regions */
  loadTexture: (page: AtlasPageInfo, url: string) => Promise<Texture>;
}

export class TextureAtlas {
  readonly textures: Texture[] = [];
  readonly regions: AtlasRegion[] = [];
  private regionmap = new Map<string, AtlasRegion>();
  error: AtlasRegion | null = null;

  /** Construct from parsed aatls: loads page textures and binds UVs (regions top-left origin → GL bottom-left v flip). */
  static async load(data: Uint8Array, opts: TextureAtlasOptions): Promise<TextureAtlas> {
    const atlas = new TextureAtlas();
    const parsed = parseAatls(data);
    const pageTextures: Texture[] = [];
    for (const page of parsed.pages) {
      const tex = await opts.loadTexture(page, opts.baseUrl + page.image);
      pageTextures.push(tex);
      atlas.textures.push(tex);
    }
    for (const region of parsed.regions) {
      const tagged = region as AtlasRegion & { _page: number; _left: number; _top: number };
      region.texture = pageTextures[tagged._page];
      // setRegion implements the GL v-flip (image y-down → texture v-up), so
      // atlas regions are ready to draw as-is: u = left, u2 = right,
      // v = image BOTTOM edge, v2 = image TOP edge (both in 0..1, v < v2).
      region.setRegion(tagged._left, tagged._top, region.packedWidth, region.packedHeight);
      atlas.regions.push(region);
      atlas.regionmap.set(region.name, region);
      if (region.name === 'error') atlas.error = region;
    }
    if (!atlas.error) {
      atlas.error = atlas.regionmap.get('error') ?? null;
    }
    return atlas;
  }

  find(name: string): AtlasRegion {
    const r = this.regionmap.get(name);
    if (r) return r;
    if (this.error) return this.error;
    throw new Error(`Region "${name}" does not exist`);
  }
  findOr(name: string, fallback: string): AtlasRegion {
    const r = this.regionmap.get(name);
    if (r) return r;
    const f = this.regionmap.get(fallback);
    return f ?? this.error!;
  }
  opt(name: string): AtlasRegion | null { return this.regionmap.get(name) ?? null; }
  has(name: string): boolean { return this.regionmap.has(name); }
  texture(): Texture { return this.textures[0]; }
}
