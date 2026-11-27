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
  setRegion(x: number, y: number, w: number, h: number): void {
    const tex = this.texture!;
    const inv = 1 / tex.width, invH = 1 / tex.height;
    this.u = x * inv; this.v = y * invH;
    this.u2 = (x + w) * inv; this.v2 = (y + h) * invH;
    this.width = Math.abs(w); this.height = Math.abs(h);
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
  /** set to fraction sub-region like arc TextureRegion.set(u,v,u2,v2) */
  setUV(u: number, v: number, u2: number, v2: number): void {
    this.u = u; this.v = v; this.u2 = u2; this.v2 = v2;
    const tex = this.texture;
    if (tex) {
      this.width = Math.round((u2 - u) * tex.width);
      this.height = Math.round((v2 - v) * tex.height);
    }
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
      const tex = pageTextures[tagged._page];
      region.texture = tex;
      const x = tagged._left, y = tagged._top;
      region.setRegion(x, y, region.packedWidth, region.packedHeight);
      // GL UV: v flipped (image y-down → texture v-up)
      const inv = 1 / tex.width, invH = 1 / tex.height;
      region.u = x * inv;
      region.u2 = (x + region.packedWidth) * inv;
      region.v = 1 - (y + region.packedHeight) * invH;
      region.v2 = 1 - y * invH;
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
