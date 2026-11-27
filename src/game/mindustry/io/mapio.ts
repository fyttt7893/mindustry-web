/**
 * MapIO — port of mindustry.io.MapIO (v159.7): reads and writes .msav map files
 * and renders map previews.
 *
 * A map file is a SaveVersion stream (see saveio.ts) whose meta region carries
 * the map tags (name/author/description/rules/genfilters/waves/...) merged
 * with the standard save meta keys. MapIO.createMap reads the header + meta
 * region only; generatePreview additionally walks the content header + map
 * region to render floors/walls/buildings into a Pixmap.
 *
 * Deviations from Java:
 * - createMap returns plain data (MapCreateInfo); the GameMap wrapper lives in
 *   maps/maps.ts (avoids a circular import; Java's MapIO returns a Map).
 * - generatePreview uses a dedicated lightweight parser instead of
 *   WorldContext + CachedTile + real Building construction: building team
 *   colors are read from the building chunk header (team byte at offset 6)
 *   instead of instantiating buildings. Produces the same pixels without
 *   touching the world.
 * - Map previews are Pixmaps kept in memory (Java additionally caches them as
 *   PNG files under previews/; the maps registry caches lazily instead).
 */
import { ByteBuf } from '@/game/arc/util/io';
import { inflate } from '@/game/arc/util/deflate';
import { Fi } from '@/game/arc/files/fi';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { ContentType, content } from '@/game/mindustry/core/content';
import { Team, rgbaPacked } from '@/game/mindustry/core/teams';
import { Version } from '@/game/mindustry/core/vars';
import { Tiles } from '@/game/mindustry/world/tile';
import type { Tile } from '@/game/mindustry/world/tile';
import { BlockFlag } from '@/game/mindustry/world/block';
import type { Block } from '@/game/mindustry/world/block';
import {
  SaveIO,
  readRegion,
  readStringMap,
  skipChunk,
  wrapBytes,
} from './saveio';

/** Minimal shape MapIO needs from a map (GameMap satisfies this structurally). */
export interface PreviewableMap {
  fi: Fi | null;
  width: number;
  height: number;
  teams: Set<number>;
  spawns: number;
}

/** Data read from a map file's header + meta region. */
export interface MapCreateInfo {
  fi: Fi;
  width: number;
  height: number;
  tags: Map<string, string>;
  custom: boolean;
  version: number;
  build: number;
}

const pngHeader = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** arc Pixmap.blend — exact port (src over dst, RGBA8888). */
function blend(src: number, dst: number): number {
  const srcA = src & 0xff;
  if (srcA === 0) return dst;
  let dstA = dst & 0xff;
  if (dstA === 0) return src;
  let dstB = (dst >>> 8) & 0xff;
  let dstG = (dst >>> 16) & 0xff;
  let dstR = (dst >>> 24) & 0xff;

  dstA -= Math.trunc((dstA * srcA) / 255);
  const a = dstA + srcA;
  dstR = Math.trunc((dstR * dstA + ((src >>> 24) & 0xff) * srcA) / a);
  dstG = Math.trunc((dstG * dstA + ((src >>> 16) & 0xff) * srcA) / a);
  dstB = Math.trunc((dstB * dstA + ((src >>> 8) & 0xff) * srcA) / a);
  return (((dstR << 24) | (dstG << 16) | (dstB << 8) | a) >>> 0) & 0xffffffff;
}

function blockById(id: number): Block | null {
  return content.get<Block>(ContentType.block, id) ?? null;
}

/** MapIO.colorFor — the minimap/preview color of a tile state. */
export function colorFor(wall: Block, floor: Block, overlay: Block, team: Team): number {
  if (wall.synthetic()) {
    return rgbaPacked(team.color);
  }
  const overlayWallOre = (overlay as unknown as { wallOre?: boolean }).wallOre === true;
  if (overlayWallOre) {
    return rgbaPacked(overlay.mapColor);
  }
  if (wall.solid) {
    return rgbaPacked(wall.mapColor);
  }
  // Java: !overlay.useColor ? floor.mapColor : overlay.mapColor.
  // AirBlock sets useColor=false in Java; our air keeps the default, so the
  // id-0 block is special-cased here (same effective behavior).
  if (!overlay.useColor || overlay.id === 0) {
    return rgbaPacked(floor.mapColor);
  }
  return rgbaPacked(overlay.mapColor);
}

/** Result of a map preview generation. */
export interface MapPreviewResult {
  pixmap: Pixmap;
  spawns: number;
  teams: Set<number>;
}

export const MapIO = {
  /** Whether this file is a PNG image (MapIO.isImage). */
  async isImage(fi: Fi): Promise<boolean> {
    try {
      const bytes = await fi.readBytes();
      for (let i = 0; i < pngHeader.length; i++) {
        if (bytes[i] !== pngHeader[i]) return false;
      }
      return true;
    } catch {
      return false;
    }
  },

  /** MapIO.createMap — reads the header + meta region of a map file. */
  async createMap(fi: Fi, custom: boolean): Promise<MapCreateInfo> {
    const data = await inflate(await fi.readBytes());
    const stream = wrapBytes(data);
    SaveIO.readHeader(stream);
    const version = stream.readInt();
    // NOTE: the meta region is first with identical framing in every save
    // version (1-13), so map meta is read without a version-specific reader —
    // this keeps old built-in maps (v2-v9 assets) loadable in the registry.
    const tags = new Map<string, string>();
    readRegion('meta', stream, (input) => {
      for (const [k, v] of readStringMap(input)) tags.set(k, v);
    });
    const width = parseInt(tags.get('width') ?? '0', 10) || 0;
    const height = parseInt(tags.get('height') ?? '0', 10) || 0;
    return { fi, width, height, tags, custom, version, build: Version.build };
  },

  /** MapIO.writeMap — saves the current world as a map file with the given tags. */
  async writeMap(fi: Fi, tags: Map<string, string>, embed = true): Promise<void> {
    await SaveIO.write(fi, { embedAssets: embed, extraTags: tags });
  },

  /** MapIO.loadMap — loads a map file into the world. */
  async loadMap(fi: Fi, context: Parameters<typeof SaveIO.load>[1]): Promise<void> {
    await SaveIO.load(fi, context);
  },

  /**
   * MapIO.generatePreview(Map) — renders a map file's preview pixmap without
   * touching the world. Also fills in spawn count + core teams.
   */
  async generatePreview(map: PreviewableMap): Promise<Pixmap> {
    const result = await this.generatePreviewData(map);
    return result.pixmap;
  },

  /** Like generatePreview but also returns the discovered spawns/teams. */
  async generatePreviewData(map: PreviewableMap): Promise<MapPreviewResult> {
    if (map.fi === null) throw new Error('MapIO: cannot generate preview of a map with no file');
    map.spawns = 0;
    map.teams.clear();

    const data = await inflate(await map.fi.readBytes());
    const stream = wrapBytes(data);
    SaveIO.readHeader(stream);
    const version = stream.readInt();
    const ver = SaveIO.getSaveWriterFor(version);
    if (ver === null || version < 4) {
      // v1-3 use an entirely different map format; previews unsupported
      throw new Error(`Unsupported map version for preview: ${version}`);
    }

    try {
      // meta region (read + discarded — tags were already read by createMap)
      readRegion('meta', stream, (input) => {
        readStringMap(input);
      });

      const floors = new Pixmap(map.width, map.height);
      const walls = new Pixmap(map.width, map.height);
      const black = 255;
      const shade = 0x00000080; // Color.rgba8888(0, 0, 0, 0.5)

      // region order + chunk framing by version (see saveio.ts version chain)
      if (ver.version >= 12) skipChunk(stream); // patches region
      readRegion('content', stream, (input) => ver.readContentHeader(input));
      if (ver.version === 11) skipChunk(stream); // patches after content in v11

      // v<=9: building chunks use 2-byte lengths; tile data has the old bit-2 format
      const shortChunks = version <= 9;
      const oldData = version <= 9;

      readRegion('map', stream, (input) => {
        this.readMapPreview(input, map, floors, walls, black, shade);
      });

      // floors.draw(walls, true) — alpha-blended blit
      for (let i = 0; i < floors.pixels.length; i++) {
        const src = walls.pixels[i];
        if ((src & 0xff) !== 0) {
          floors.pixels[i] = blend(src, floors.pixels[i]);
        }
      }

      return { pixmap: floors, spawns: map.spawns, teams: map.teams };
    } finally {
      content.setTemporaryMapper(null);
    }
  },

  /**
   * The map-region preview parser. Mirrors SaveVersion.readMap's framing but
   * renders colors instead of creating tiles/buildings (see header notes).
   */
  readMapPreview(
    stream: ByteBuf,
    map: PreviewableMap,
    floors: Pixmap,
    walls: Pixmap,
    black: number,
    shade: number
  ): void {
    const width = stream.readUShort();
    const height = stream.readUShort();
    const n = width * height;
    const air = blockById(0);
    const stone = content.getByName<Block>(ContentType.block, 'stone');
    const spawn = content.getByName<Block>(ContentType.block, 'spawn');
    const floorIds = new Int16Array(n);
    const overlays = new Uint8Array(n);

    // floor + overlay pass
    for (let i = 0; i < n; i++) {
      let floorid = stream.readShort();
      const oreid = stream.readShort();
      const consecutives = stream.readByte();
      if (blockById(floorid) === air && stone !== null) {
        floorid = stone.id;
      }

      for (let j = i; j <= i + consecutives; j++) {
        const x = j % width;
        const y = Math.trunc(j / width);
        if (oreid !== 0 && blockById(oreid) !== null && air !== null) {
          floors.set(x, height - 1 - y, colorFor(air, air, blockById(oreid)!, Team.derelict));
        } else if (air !== null) {
          floors.set(x, height - 1 - y, colorFor(air, blockById(floorid) ?? air, air, Team.derelict));
        }
        if (spawn !== null && blockById(oreid) === spawn) {
          map.spawns++;
        }
        floorIds[j] = floorid;
        overlays[j] = oreid !== 0 ? 1 : 0;
      }

      i += consecutives;
    }

    // block pass (fake tile for minimapColor implementations)
    const fakeTile = {
      x: 0,
      y: 0,
      data: 0,
      floorID: 0,
      overlayID: 0,
      blockID: 0,
    } as unknown as Tile;

    for (let i = 0; i < n; i++) {
      const bid = stream.readShort();
      const block = blockById(bid);
      const tileX = i % width;
      const tileY = Math.trunc(i / width);
      const packed = stream.readByte();
      const hadEntity = (packed & 1) !== 0;
      const hadData = (packed & 4) !== 0;

      let data = 0;
      let floorData = 0;
      let overlayData = 0;
      let extraData = 0;
      if (hadData) {
        data = stream.readByte();
        floorData = stream.readByte();
        overlayData = stream.readByte();
        extraData = stream.readInt();
      }

      let isCenter = true;
      if (hadEntity) {
        isCenter = stream.readBool();
      }

      if (air !== null && isCenter && block !== null) {
        // CachedTile.setBlock override: wall color + shading below it
        const c = colorFor(block, air, air, Team.derelict);
        if (c !== black) {
          walls.set(tileX, height - 1 - tileY, c);
          floors.set(tileX, height - 1 - tileY + 1, shade);
        }
      }

      if (hadData) {
        // onReadTileData: minimap colors for env blocks / floors
        const effBlock = isCenter ? block : air; // setBlock only runs for centers
        fakeTile.x = tileX;
        fakeTile.y = tileY;
        fakeTile.data = data;
        fakeTile.floorData = floorData;
        fakeTile.overlayData = overlayData;
        fakeTile.extraData = extraData;
        fakeTile.floorID = floorIds[i];
        fakeTile.blockID = effBlock !== null ? effBlock.id : 0;
        if (effBlock !== null && air !== null) {
          if (!effBlock.synthetic() && effBlock !== air) {
            const color = effBlock.minimapColor(fakeTile);
            if (color !== 0) {
              walls.set(tileX, walls.height - 1 - tileY, color);
            }
          } else if (overlays[i] === 0 && effBlock === air) {
            const floor = blockById(floorIds[i]);
            if (floor !== null) {
              const color = floor.minimapColor(fakeTile);
              if (color !== 0) {
                floors.set(tileX, floors.height - 1 - tileY, color);
              }
            }
          }
        }
      }

      if (hadEntity) {
        if (isCenter) {
          // read the building chunk (or skip it for non-building blocks)
          if (block !== null && block.hasBuilding()) {
            let teamId = 0;
            readChunkPreview(stream, (bytes) => {
              // [0]=revision, [1..4]=health float, [5]=rotation, [6]=team
              if (bytes.length > 6) teamId = bytes[6];
            });
            // onReadBuilding: team color across the block footprint
            const c = rgbaPacked(Team.get(teamId).color);
            const size = block.size;
            const offsetx = -Math.trunc((size - 1) / 2);
            const offsety = -Math.trunc((size - 1) / 2);
            for (let dx = 0; dx < size; dx++) {
              for (let dy = 0; dy < size; dy++) {
                const drawx = tileX + dx + offsetx;
                const drawy = tileY + dy + offsety;
                walls.set(drawx, floors.height - 1 - drawy, c);
              }
            }
            if (block.flags.has(BlockFlag.core) || block.name.startsWith('core-')) {
              map.teams.add(teamId);
            }
          } else {
            skipChunk(stream);
          }
        }
      } else if (!hadData) {
        const consecutives = stream.readByte();
        i += consecutives;
      }
    }
  },

  /** MapIO.generatePreview(Tiles) — preview from a live world. */
  generatePreviewFromTiles(tiles: Tiles): Pixmap {
    const pixmap = new Pixmap(tiles.width, tiles.height);
    const air = blockById(0);
    for (let x = 0; x < pixmap.width; x++) {
      for (let y = 0; y < pixmap.height; y++) {
        const tile = tiles.getn(x, y);
        let color = 0;
        if (tile.block !== air && !tile.block.synthetic()) {
          color = tile.block.minimapColor(tile);
        } else if (tile.overlay === air && tile.block === air && air !== null) {
          color = tile.floor.minimapColor(tile);
        }
        if (color === 0 && air !== null) {
          color = colorFor(tile.block, tile.floor, tile.overlay, tile.getTeam());
        }
        pixmap.set(x, pixmap.height - 1 - y, color);
      }
    }
    return pixmap;
  },

  /** MapIO.writeImage — editor image export (floor colors only). */
  writeImage(tiles: Tiles): Pixmap {
    const pix = new Pixmap(tiles.width, tiles.height);
    for (const tile of tiles) {
      const color =
        tile.block.hasColor && !tile.block.hasBuilding() ? rgbaPacked(tile.block.mapColor) : rgbaPacked(tile.floor.mapColor);
      pix.set(tile.x, tiles.height - 1 - tile.y, color);
    }
    return pix;
  },
};

/** Reads one framed chunk and hands the raw bytes to the consumer. */
function readChunkPreview(stream: ByteBuf, cons: (bytes: Uint8Array) => void): void {
  const length = stream.readInt();
  cons(stream.readBytes(length));
}

/** (MapIO.readImage — PNG import — is not supported: use .msav maps.) */
