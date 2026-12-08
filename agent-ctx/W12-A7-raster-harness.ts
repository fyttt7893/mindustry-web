/**
 * W12-A7 visual rasterizer: load groundZero.msav through the REAL port load
 * path, build the FloorRenderer cache, then rasterize the cached terrain quads
 * (floor layers → walls) + shadow/darkness overlays into a PNG using the real
 * atlas pages — a pixel-faithful approximation of what the game canvas shows
 * for the terrain. Output: agent-ctx/W12-A7-gz-core.png (core area, 32px/tile)
 * + W12-A7-gz-full.png (whole map, 4px/tile).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { Fi } from '@/game/arc/files/fi';

// ---------------------------------------------------------------------------
// minimal PNG codec (8-bit RGB/RGBA, non-interlaced)
// ---------------------------------------------------------------------------
function decodePng(file: string): { w: number; h: number; rgba: Uint8Array } {
  const buf = readFileSync(file);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) throw new Error('not a png: ' + file);
  let pos = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`unsupported png ${file}: depth=${bitDepth} color=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = new Uint8Array(w * h * 4);
  const prev = new Uint8Array(stride);
  const line = new Uint8Array(stride);
  let rp = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++];
    line.set(raw.subarray(rp, rp + stride)); rp += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      switch (filter) {
        case 0: break;
        case 1: line[i] = (line[i] + a) & 0xff; break;
        case 2: line[i] = (line[i] + b) & 0xff; break;
        case 3: line[i] = (line[i] + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          line[i] = (line[i] + pred) & 0xff; break;
        }
        default: throw new Error('bad filter ' + filter);
      }
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      out[o] = line[x * bpp];
      out[o + 1] = line[x * bpp + 1];
      out[o + 2] = line[x * bpp + 2];
      out[o + 3] = bpp === 4 ? line[x * bpp + 3] : 255;
    }
    prev.set(line);
  }
  return { w, h, rgba: out };
}

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function encodePng(w: number, h: number, rgba: Uint8Array, file: string): void {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = y * (1 + w * 4) + 1 + x * 4;
      raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2]; raw[d + 3] = rgba[s + 3];
    }
  }
  const idat = deflateSync(raw, { level: 6 });
  const chunks: Buffer[] = [];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const push = (type: string, data: Buffer): void => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    chunks.push(Buffer.concat([len, td, crc]));
  };
  push('IHDR', ihdr);
  for (let o = 0; o < idat.length; o += 1 << 20) push('IDAT', idat.subarray(o, o + (1 << 20)));
  push('IEND', Buffer.alloc(0));
  writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...chunks]));
  console.log('wrote', file, `${w}x${h}`);
}

// ---------------------------------------------------------------------------
class NodeFi extends Fi {
  constructor(private abs: string, path: string) { super(path, 'internal'); }
  readBytes(): Promise<Uint8Array> { return Promise.resolve(new Uint8Array(readFileSync(this.abs))); }
}

async function main(): Promise<void> {
  await import('@/game/mindustry/core/content');
  await import('@/game/mindustry/world/world');
  const { Items } = await import('@/game/mindustry/content/items');
  const { StatusEffects } = await import('@/game/mindustry/content/statuses');
  const { Liquids } = await import('@/game/mindustry/content/liquids');
  const { Bullets } = await import('@/game/mindustry/entities/bullets');
  const { UnitTypes } = await import('@/game/mindustry/content/units');
  const { Blocks } = await import('@/game/mindustry/content/blocks');
  const { Weathers } = await import('@/game/mindustry/content/weathers');
  const { Planets } = await import('@/game/mindustry/content/planets');
  const { SectorPresets } = await import('@/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
  UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();

  // atlas: one UNIQUE stub texture per page → segment.texture identifies page
  const { Core } = await import('@/game/core');
  const { parseAatls, TextureAtlas } = await import('@/game/arc/graphics/region');
  const { Texture } = await import('@/game/arc/graphics/texture');
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const parsed = parseAatls(aatls);
  const atlas = new TextureAtlas();
  const pages: { w: number; h: number; rgba: Uint8Array; tex: Texture }[] = [];
  for (const page of parsed.pages) {
    const tex = new Texture();
    tex.width = page.width; tex.height = page.height; // UV math needs real page size
    atlas.textures.push(tex);
    pages.push({ ...decodePng('/home/z/my-project/public/assets/sprites/' + page.image), tex });
  }
  for (const region of parsed.regions) {
    const t = region as typeof region & { _page: number; _left: number; _top: number };
    region.texture = pages[t._page]!.tex;
    region.setRegion(t._left, t._top, region.packedWidth, region.packedHeight);
    atlas.regions.push(region);
    atlas.regionmap.set(region.name, region);
  }
  Core.atlas = atlas;

  // load map (real path)
  const { world } = await import('@/game/mindustry/world/world');
  const { state } = await import('@/game/mindustry/core/state');
  const { SaveIO } = await import('@/game/mindustry/io/saveio');
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  const { mapFilters } = await import('@/game/mindustry/gen/generators');
  const fi = new NodeFi('/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', 'maps/serpulo/groundZero.msav');
  const info = await MapIO.createMap(fi, false);
  const filters = mapFilters(info.tags);
  await SaveIO.load(fi, filters.length !== 0 ? world.filterContext(filters) : world.context);

  // build cache with name recording (renderer.initGL normally sets
  // Draw.scl = 1/'scale_marker'.width = 0.25 BEFORE any cache build)
  const { Draw } = await import('@/game/arc/graphics/batch');
  Draw.scl = 0.25;
  const { blockrenderer } = await import('@/game/mindustry/graphics/blockrenderer');
  const { CacheLayer } = await import('@/game/mindustry/world/block');
  blockrenderer.debugRecordNames = true;
  blockrenderer.floor.reload();

  const tilesize = 8;
  const pageIdxOf = (tex: Texture): number => pages.findIndex((p) => p.tex === tex);

  /** blend src over dst (premultiplied math avoided; straight alpha) */
  const blend = (img: Uint8Array, o: number, r: number, g: number, b: number, a: number): void => {
    const da = img[o + 3] / 255;
    const outA = a + da * (1 - a);
    if (outA <= 0) { img[o] = img[o + 1] = img[o + 2] = img[o + 3] = 0; return; }
    img[o] = Math.round((r * a + img[o] * da * (1 - a)) / outA);
    img[o + 1] = Math.round((g * a + img[o + 1] * da * (1 - a)) / outA);
    img[o + 2] = Math.round((b * a + img[o + 2] * da * (1 - a)) / outA);
    img[o + 3] = Math.round(outA * 255);
  };

  // debug counters
  let segDataDebug: { considered: number; degenerate: number; offscreen: number; alphaZero: number; pages: number[] } | null = null;

  // per-pixel write probe (debug)
  const writes = new Int32Array(1);
  const probePx = { x: -1, y: -1, hits: [] as string[] };

  const renderRegion = (
    tx0: number, ty0: number, tw: number, th: number, pxPerTile: number,
    file: string,
  ): void => {
    const W = tw * pxPerTile, H = th * pxPerTile;
    const img = new Uint8Array(W * H * 4);
    const scale = pxPerTile / tilesize;
    segDataDebug = { considered: 0, degenerate: 0, offscreen: 0, alphaZero: 0, pages: [] };

    const layerOrder = [CacheLayer.water, CacheLayer.mud, CacheLayer.tar, CacheLayer.slag,
      CacheLayer.arkycite, CacheLayer.cryofluid, CacheLayer.space, CacheLayer.normal, CacheLayer.walls];

    for (const layer of layerOrder) {
      for (let cx = 0; cx < blockrenderer.floor.chunksX; cx++) {
        for (let cy = 0; cy < blockrenderer.floor.chunksY; cy++) {
          const mesh = blockrenderer.floor.chunkMesh(cx, cy, layer);
          if (mesh == null) continue;
          for (const seg of mesh.segments) {
            const pIdx = pageIdxOf(seg.texture as Texture);
            if (pIdx < 0) continue;
            const page = pages[pIdx]!;
            const data = seg.data;
            const du32 = new Uint32Array(data.buffer, data.byteOffset, data.length);
            if (segDataDebug) { segDataDebug.considered += seg.quads; segDataDebug.pages.push(pIdx); }
            if (segDataDebug && segDataDebug.samples === undefined) { (segDataDebug as unknown as { samples: unknown }).samples = null; }
            if (segDataDebug && (segDataDebug as unknown as { logged?: boolean }).logged !== true) {
              (segDataDebug as unknown as { logged?: boolean }).logged = true;
              const o = 0;
              const du = new Uint32Array(data.buffer, data.byteOffset, data.length);
              console.log('QUAD0', 'xL', data[o], 'yB', data[o + 1], 'uL', data[o + 2], 'vB', data[o + 3],
                'xR', data[o + 12], 'yT', data[o + 7], 'uR', data[o + 14], 'vT', data[o + 9],
                'color', du[o + 4].toString(16), 'page', pIdx, 'pageW', page.w, 'pageH', page.h);
            }
            for (let q = 0; q < seg.quads; q++) {
              const o = q * 24;
              // vertices: v0(x,y,u,vBottom) v1(x,y+h,u,vTop) v2(x+w,y+h,u2,vTop) v3(x+w,y,u2,vBottom)
              const xL = data[o], yB = data[o + 1], uL = data[o + 2], vB = data[o + 3];
              const xR = data[o + 12], yT = data[o + 7], uR = data[o + 14], vT = data[o + 9];
              const color = du32[o + 4];
              const cr = ((color >>> 24) & 0xff) / 255, cg = ((color >>> 16) & 0xff) / 255;
              const cb = ((color >>> 8) & 0xff) / 255, ca = (color & 0xff) / 255;
              if (xR <= xL || yT <= yB) { if (segDataDebug) segDataDebug.degenerate++; continue; }
              // world-rect → screen rect (y-up world → y-down screen)
              const topWorldY = (ty0 + th) * tilesize;
              const dx1 = Math.max(0, Math.round((xL - tx0 * tilesize) * scale));
              const dx2 = Math.min(W - 1, Math.round((xR - tx0 * tilesize) * scale) - 1);
              const dy1 = Math.max(0, Math.round((topWorldY - yT) * scale));
              const dy2 = Math.min(H - 1, Math.round((topWorldY - yB) * scale) - 1);
              if (dx2 < dx1 || dy2 < dy1) { if (segDataDebug) segDataDebug.offscreen++; continue; }
              // atlas pixel rect from UVs (v GL → yImg = (1 - v) * pageH)
              const ax1 = uL * page.w, ax2 = uR * page.w;
              const aTop = (1 - vT) * page.h, aBottom = (1 - vB) * page.h;
              const qw = dx2 - dx1 + 1, qh = dy2 - dy1 + 1;
              for (let py = dy1; py <= dy2; py++) {
                for (let px = dx1; px <= dx2; px++) {
                  const fx = (px - dx1 + 0.5) / qw;
                  const fy = (py - dy1 + 0.5) / qh; // 0 = screen top = world yT = image top
                  const srcX = Math.min(page.w - 1, Math.max(0, Math.round(ax1 + fx * (ax2 - ax1))));
                  const srcY = Math.min(page.h - 1, Math.max(0, Math.round(aTop + fy * (aBottom - aTop))));
                  const so = (srcY * page.w + srcX) * 4;
                  const sr = page.rgba[so]! / 255, sg = page.rgba[so + 1]! / 255, sb = page.rgba[so + 2]! / 255;
                  const sa = (page.rgba[so + 3]! / 255) * ca;
                  if (sa <= 0) { if (segDataDebug) segDataDebug.alphaZero++; continue; }
                  const d = (py * W + px) * 4;
                  blend(img, d, Math.round(sr * cr * 255), Math.round(sg * cg * 255), Math.round(sb * cb * 255), sa);
                  if (px === probePx.x && py === probePx.y && probePx.hits.length < 12) {
                    probePx.hits.push(`layer=${layer} name=${mesh.debugNames?.[q] ?? '?'} src=(${srcX},${srcY}) sa=${sa.toFixed(2)} rgb=(${page.rgba[so]},${page.rgba[so+1]},${page.rgba[so+2]})`);
                  }
                }
              }
            }
          }
        }
      }
    }

    // shadow pass (Layer.block-1): black 0.71 where block.displayShadow
    for (let ty = ty0; ty < ty0 + th; ty++) {
      for (let tx = tx0; tx < tx0 + tw; tx++) {
        const tile = world.tile(tx, ty);
        if (tile === null) continue;
        if (tile.block.displayShadow(tile)) {
          for (let py = 0; py < pxPerTile; py++) {
            for (let px = 0; px < pxPerTile; px++) {
              const d = ((ty - ty0) * pxPerTile + py) * W * 4 + ((tx - tx0) * pxPerTile + px) * 4;
              blend(img, d, 0, 0, 0, 0.71);
            }
          }
        }
      }
    }

    // darkness pass (Layer.darkness): alpha = min((dark+0.5)/4, 1), linear filter
    // (approximated per tile center with bilinear tap = exact at texel centers)
    for (let ty = ty0; ty < ty0 + th; ty++) {
      for (let tx = tx0; tx < tx0 + tw; tx++) {
        const dark = world.getDarkness(tx, ty);
        if (dark <= 0) continue;
        const a = Math.min((dark + 0.5) / 4, 1);
        for (let py = 0; py < pxPerTile; py++) {
          for (let px = 0; px < pxPerTile; px++) {
            const d = ((ty - ty0) * pxPerTile + py) * W * 4 + ((tx - tx0) * pxPerTile + px) * 4;
            blend(img, d, 0, 0, 0, a);
          }
        }
      }
    }

    encodePng(W, H, img, file);
    console.log('raster stats', file, JSON.stringify({ ...segDataDebug, pages: [...new Set(segDataDebug!.pages)] }));
  };

  // core area (initial camera): core center ≈ (130.5, 56.5) tiles → 40x25 tiles around
  renderRegion(110, 44, 40, 25, 32, '/home/z/my-project/agent-ctx/W12-A7-gz-core.png');
  // whole map small
  // probe the snow tile (135,60) → pixel (540, 784) in the full-map render
  probePx.x = 135 * 4; probePx.y = 1024 - 60 * 4;
  renderRegion(0, 0, world.width(), world.height(), 4, '/home/z/my-project/agent-ctx/W12-A7-gz-full.png');
  console.log('PROBE hits at (540,784):', probePx.hits.length ? probePx.hits : 'NONE');
  probePx.x = -1; probePx.y = -1; probePx.hits.length = 0;
  // why is the full-map pixel black? dump the tile + darkness there
  {
    const t = world.tile(135, 60);
    console.log('tile(135,60):', t ? `block=${t.block.name} floor=${t.floor.name} data=${t.data} isDarkened=${t.isDarkened()} displayShadow=${t.block.displayShadow(t)}` : 'null');
    console.log('getDarkness(135,60):', world.getDarkness(135, 60), 'borderDarkness:', state.rules.borderDarkness, 'limitMapArea:', state.rules.limitMapArea);
    const t2 = world.tile(130, 56);
    console.log('tile(130,56):', t2 ? `block=${t2.block.name} floor=${t2.floor.name} data=${t2.data}` : 'null', 'dark:', world.getDarkness(130, 56));
    // histogram of darkness over the map
    const hist = new Map<number, number>();
    for (let y = 0; y < world.height(); y++) {
      for (let x = 0; x < world.width(); x++) {
        const d = world.getDarkness(x, y);
        hist.set(d, (hist.get(d) ?? 0) + 1);
      }
    }
    console.log('darkness histogram:', [...hist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(' '));
  }
  void state;
}

void main().catch((e) => { console.error('HARNESS FAILED:', e); process.exit(1); });
