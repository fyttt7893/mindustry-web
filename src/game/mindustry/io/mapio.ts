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
 *   colors are read from the building chunk header (team byte at offset 6;
 *   v1-3 maps use the legacy rotation-nibble encoding) instead of
 *   instantiating buildings. Produces the same pixels without touching the
 *   world. The content header is parsed preview-locally (readContentMapper)
 *   so block-id resolution matches Java ContentLoader.getByID semantics.
 *   Previews support every save version Java does (v1-13).
 * - Map previews are Pixmaps kept in memory (Java additionally caches them as
 *   PNG files under previews/; the maps registry caches lazily instead).
 * - Block mapColors come from the embedded BLOCK_MAP_COLOR_DATA table (the
 *   shipped v159.7 sprites/block_colors.png) instead of
 *   ContentLoader.loadColors() — see the table docs below.
 * - Cliff / ColoredFloor / ColoredWall minimapColor overrides live in
 *   previewMinimapColor() because the block classes in this port don't
 *   override minimapColor. Like Java's preview CachedTile, the fake tile's
 *   floor is always air, so cliffs render black in .msav previews.
 * - Java MapIO.onReadTileData indexes the overlay array with tile.array()
 *   (world-width dependent — a Java bug that reads the wrong entry whenever
 *   the live world differs from the map). This port indexes with the map
 *   width, matching create()'s indexing and the reference output.
 */
import { ByteBuf, readUTFBytes } from '@/game/arc/util/io';
import { inflate } from '@/game/arc/util/deflate';
import { Fi } from '@/game/arc/files/fi';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { ContentType, ContentTypeAll, content } from '@/game/mindustry/core/content';
import { Team, rgbaPacked } from '@/game/mindustry/core/teams';
import { Version } from '@/game/mindustry/core/vars';
import { state } from '@/game/mindustry/core/state';
import { Tile, Tiles } from '@/game/mindustry/world/tile';
import { world } from '@/game/mindustry/world/world';
import type { WorldContext } from '@/game/mindustry/world/world';
import { BlockFlag } from '@/game/mindustry/world/block';
import type { Block } from '@/game/mindustry/world/block';
import { mapFilters } from '@/game/mindustry/gen/generators';
import {
  SaveIO,
  mapFallback,
  modContentNameMap,
  readRegion,
  readStringMap,
  skipChunk,
  wrapBytes,
} from './saveio';
// campaign sector-save resume (W20-A2) — game/sector-save.ts has no import
// edge back into io/** so this adds no cycle (it imports saveio, not mapio).
import { tryResumeSectorSave } from '@/game/mindustry/game/sector-save';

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

// ===========================================================================
// block map colors — the shipped v159.7 sprites/block_colors.png
// ===========================================================================

/**
 * Per-block minimap/preview colors exactly as shipped in v159.7.
 *
 * Java block definitions don't carry mapColor values: the sprite generator
 * writes the average color of every block's full icon into
 * `sprites/block_colors.png` (one pixel per block id; alpha < 255 only flags a
 * non-square sprite) and ContentLoader.loadColors() applies it at startup
 * (`block.mapColor.rgba8888(color); mapColor.a = 1f; hasColor = true` for
 * every pixel that is not 0 or 255).
 *
 * Without this table every non-ore environment block keeps the default black
 * mapColor and map previews render as black silhouettes with scattered ore /
 * team dots. Ore blocks are intentionally absent: their pixels are 0 (skipped
 * by loadColors), so OreBlock's item-color mapColor (blocks-def.ts) stays
 * authoritative. Alpha is forced opaque (0xff) — loadColors only used it for
 * the squareSprite flag.
 *
 * Values keyed by content name (block ids are save-relative). Generated from
 * public/assets/sprites/block_colors.png indexed by the Java Blocks.java
 * registration order, which this port's blocks.ts mirrors 1:1.
 */
const BLOCK_MAP_COLOR_DATA = `
  spawn:a93527ff, remove-wall:ff603cff, remove-ore:c4432aff, cliff:7f7f7fff, deep-water:3d4980ff, shallow-water:47548fff,
  tainted-water:4a3972ff, deep-tainted-water:352953ff, darksand-tainted-water:39324aff, sand-water:74687aff, darksand-water:353751ff, tar:161817ff,
  pooled-cryofluid:549db5ff, molten-slag:c46332ff, space:050012ff, stone:424247ff, crater-stone:434347ff, char:3c3c42ff,
  basalt:312f2fff, hotrock:433831ff, magmarock:684a35ff, sand-floor:a7896fff, darksand:302e2eff, dirt:4f312aff,
  mud:291815ff, dacite:787986ff, rhyolite:5b392eff, rhyolite-crater:59372cff, rough-rhyolite:51322bff, regolith:724b36ff,
  yellow-stone:744d36ff, carbon-stone:22262bff, ferric-stone:383231ff, ferric-craters:3c3533ff, beryllic-stone:29302bff, crystalline-stone:2d272fff,
  crystal-floor:3a2f43ff, yellow-stone-plates:815d38ff, red-stone:8b3d41ff, dense-red-stone:924744ff, red-ice:c1aea8ff, arkycite-floor:55703bff,
  arkyic-stone:384932ff, rhyolite-vent:42231eff, carbon-vent:17191fff, arkyic-vent:283629ff, yellow-stone-vent:5c3826ff, red-stone-vent:6c2e37ff,
  crystalline-vent:1f1c22ff, stone-vent:333138ff, basalt-vent:262324ff, redmat:452b2aff, bluemat:2d2740ff, grass:548449ff,
  salt:bcbdbfff, snow:b3b7bbff, ice:a2a2c2ff, ice-snow:9c9ebbff, shale:4a4665ff, moss:56365cff,
  core-zone:6b5b4bff, spore-moss:563868ff, stone-wall:7a7a7fff, spore-wall:8b5695ff, dirt-wall:704640ff, dacite-wall:a0a1b8ff,
  ice-wall:d3d1ffff, snow-wall:eff7ffff, dune-wall:5a5959ff, regolith-wall:ca9a5aff, yellow-stone-wall:a46f48ff, rhyolite-wall:754539ff,
  carbon-wall:444c51ff, ferric-stone-wall:6d635cff, beryllic-stone-wall:4e5d50ff, arkyic-wall:678456ff, crystalline-stone-wall:6a5a69ff, red-ice-wall:fbdce3ff,
  red-stone-wall:bb5359ff, red-diamond-wall:e38166ff, sand-wall:ffdfbcff, salt-wall:f4f8ffff, shrubs:70bb67ff, shale-wall:7274a0ff,
  spore-pine:924e94ff, snow-pine:eef7ffff, pine:5a9f5cff, white-tree-dead:e1eafcff, white-tree:d6dbf9ff, spore-cluster:c4b2faff,
  redweed:dd6f4eff, pur-bush:5c58a4ff, yellowcoral:e68248ff, boulder:7c7c81ff, snow-boulder:eff7ffff, shale-boulder:777aa9ff,
  sand-boulder:ffddb9ff, dacite-boulder:a9aabeff, basalt-boulder:5b5a5aff, carbon-boulder:474f54ff, ferric-boulder:71665fff, beryllic-boulder:516153ff,
  yellow-stone-boulder:a06c45ff, arkyic-boulder:658155ff, crystal-cluster:846d82ff, vibrant-crystal-cluster:b97eb3ff, crystal-blocks:cfa15aff, crystal-orbs:7c9c62ff,
  crystalline-boulder:675666ff, red-ice-boulder:fedce1ff, rhyolite-boulder:96644bff, red-stone-boulder:bc5559ff, metal-floor:555760ff, metal-floor-damaged:53545eff,
  metal-floor-2:50515aff, metal-floor-3:5a5b65ff, metal-floor-4:5d5f6aff, metal-floor-5:6c584cff, dark-panel-1:3c3e47ff, dark-panel-2:413e45ff,
  dark-panel-3:3b3c45ff, dark-panel-4:43454fff, dark-panel-5:46434bff, dark-panel-6:4e454cff, dark-metal:7e808fff, metal-tiles-1:3a3a41ff,
  metal-tiles-2:2c2c33ff, metal-tiles-3:5d493cff, metal-tiles-4:633a3fff, metal-tiles-5:2f2f36ff, metal-tiles-6:864845ff, metal-tiles-7:3a3a41ff,
  metal-tiles-8:2d2c33ff, metal-tiles-9:313239ff, metal-tiles-10:38383fff, metal-tiles-11:34343bff, metal-tiles-12:783a3dff, metal-tiles-13:36373eff,
  metal-wall-1:5c5c67ff, metal-wall-2:666672ff, metal-wall-3:53535fff, colored-floor:b1acb8ff, colored-wall:f0ebfdff, character-overlay:545662ff,
  character-overlay-white:c4c4c4ff, rune-overlay:545662ff, rune-overlay-crux:c45551ff, pebbles:48474bff, tendrils:523459ff, graphitic-wall:505a6bff,
  graphite-press:9397a1ff, multi-press:8e929bff, silicon-smelter:898c94ff, silicon-crucible:8a8d95ff, kiln:a39a9cff, plastanium-compressor:aeb6aaff,
  phase-weaver:c6b09dff, surge-smelter:b4a698ff, cryofluid-mixer:9ba1baff, pyratite-mixer:baada8ff, blast-mixer:baa7a7ff, melter:bb9995ff,
  separator:b09c9fff, disassembler:b49a9bff, spore-press:9f9fb8ff, pulverizer:828591ff, coal-centrifuge:b1baa7ff, incinerator:8d706eff,
  silicon-arc-furnace:736e73ff, electrolyzer:73847eff, atmospheric-concentrator:8189a3ff, oxidation-chamber:71867eff, electric-heater:887f87ff, slag-heater:947c7eff,
  phase-heater:948988ff, heat-redirector:887f87ff, small-heat-redirector:8a7f86ff, heat-router:857e88ff, slag-incinerator:a08483ff, carbide-crucible:a07f7cff,
  slag-centrifuge:967c7cff, surge-crucible:8f8580ff, cyanogen-synthesizer:858ca6ff, phase-synthesizer:9f8c80ff, heat-reactor:887b82ff, copper-wall:c69b81ff,
  copper-wall-large:c79b81ff, titanium-wall:7f8fedff, titanium-wall-large:7e8fecff, plastanium-wall:e2f197ff, plastanium-wall-large:dbeb90ff, thorium-wall:8e81b5ff,
  thorium-wall-large:8e81b5ff, phase-wall:ffe1b6ff, phase-wall-large:ffdbafff, surge-wall:fddd7eff, surge-wall-large:fddc7eff, door:9faabaff,
  door-large:9ca4b6ff, scrap-wall:a5afc3ff, scrap-wall-large:a9b4c8ff, scrap-wall-huge:a7b2c5ff, scrap-wall-gigantic:a7b3c6ff, thruster:9fa8bcff,
  beryllium-wall:66a77aff, beryllium-wall-large:5e9a72ff, tungsten-wall:828491ff, tungsten-wall-large:7d7f8cff, blast-door:798389ff, reinforced-surge-wall:ffe885ff,
  reinforced-surge-wall-large:ffe283ff, carbide-wall:a48ab5ff, carbide-wall-large:9c84b0ff, shielded-wall:ffdbb0ff, mender:95b6a9ff, mend-projector:96b6a9ff,
  overdrive-projector:b7a1a1ff, overdrive-dome:ba9f9eff, force-projector:b0a9a8ff, shock-mine:595b65ff, radar:91847cff, build-tower:827674ff,
  regen-projector:80879dff, shockwave-tower:948185ff, shield-projector:938887ff, large-shield-projector:928887ff, conveyor:6f717cff, titanium-conveyor:676e92ff,
  plastanium-conveyor:747a69ff, armored-conveyor:686483ff, junction:818391ff, bridge-conveyor:7c7d8aff, phase-conveyor:bcaba2ff, sorter:6e707cff,
  inverted-sorter:77737aff, router:787a88ff, distributor:7d7f8cff, overflow-gate:70727eff, underflow-gate:79757dff, unloader:aaa3a4ff,
  mass-driver:9f9da1ff, duct:73747fff, armored-duct:848c9dff, duct-router:81838eff, overflow-duct:7d7f8cff, underflow-duct:85848cff,
  duct-bridge:737481ff, duct-unloader:8c8e99ff, surge-conveyor:8c776cff, surge-router:baa295ff, unit-cargo-loader:a28d82ff, unit-cargo-unload-point:978b87ff,
  mechanical-pump:a49da1ff, rotary-pump:949cc6ff, impulse-pump:8f99cfff, conduit:989da5ff, pulse-conduit:8b97c1ff, plated-conduit:8a85a7ff,
  liquid-router:969aa7ff, liquid-container:99a0c3ff, liquid-tank:969ec3ff, liquid-junction:adb4beff, bridge-conduit:a5aab5ff, phase-conduit:939cc5ff,
  reinforced-pump:7d8782ff, reinforced-conduit:85ab85ff, reinforced-liquid-junction:8da491ff, reinforced-bridge-conduit:728d79ff, reinforced-liquid-router:73857bff, reinforced-liquid-container:71877eff,
  reinforced-liquid-tank:748280ff, power-node:c4bba0ff, power-node-large:c8bfa1ff, surge-tower:d1b997ff, diode:a19f9eff, battery:c8b79fff,
  battery-large:c5b29dff, combustion-generator:bda894ff, thermal-generator:bd9f9eff, steam-generator:b7afa4ff, differential-generator:c1b39fff, rtg-generator:857ea1ff,
  solar-panel:8c92a1ff, solar-panel-large:808396ff, thorium-reactor:827e9aff, impact-reactor:b19799ff, beam-node:76907eff, beam-tower:748683ff,
  beam-link:738d80ff, turbine-condenser:907d81ff, chemical-combustion-chamber:758782ff, pyrolysis-generator:73877fff, flux-reactor:8e8581ff, neoplasia-reactor:947f83ff,
  mechanical-drill:9f8e88ff, pneumatic-drill:969ba6ff, laser-drill:9998b2ff, blast-drill:aa989cff, water-extractor:9198b2ff, cultivator:9293a6ff,
  oil-extractor:a3aaa2ff, vent-condenser:6e847aff, cliff-crusher:948584ff, large-cliff-crusher:8a7f80ff, plasma-bore:ad8e85ff, large-plasma-bore:9f8782ff,
  impact-drill:937f82ff, eruption-drill:80869dff, core-shard:c7b6a7ff, core-foundation:cdb5a0ff, core-nucleus:d1b59dff, core-bastion:a59287ff,
  core-citadel:b39886ff, core-acropolis:ae9686ff, container:b8afacff, vault:bbb1acff, reinforced-container:9f8f87ff, reinforced-vault:9a8d8bff,
  duo:908282ff, scatter:7f818aff, scorch:948c90ff, hail:968c8eff, wave:9a949dff, lancer:969fc0ff,
  arc:9599adff, parallax:a7acbcff, swarmer:957876ff, salvo:9293adff, segment:aca9b1ff, tsunami:83889cff,
  fuse:7c829bff, ripple:8b8185ff, cyclone:918e8aff, foreshadow:898682ff, spectre:8d8284ff, meltdown:877d7fff,
  breach:657273ff, diffuse:776c72ff, sublimate:766d80ff, titan:776e74ff, disperse:747784ff, afflict:797676ff,
  lustre:727582ff, scathe:7f7074ff, smite:827776ff, malign:807388ff, ground-factory:918990ff, air-factory:829393ff,
  naval-factory:81879fff, additive-reconstructor:89888eff, multiplicative-reconstructor:888890ff, exponential-reconstructor:89888fff, tetrative-reconstructor:8a868aff, repair-point:7d8d8dff,
  repair-turret:869a96ff, tank-fabricator:76696eff, ship-fabricator:6a687dff, mech-fabricator:6b6f80ff, tank-refabricator:726669ff, ship-refabricator:676478ff,
  mech-refabricator:686c7cff, prime-refabricator:746d6eff, tank-assembler:81757bff, ship-assembler:767389ff, mech-assembler:777b8cff, basic-assembler-module:786d6aff,
  unit-repair-tower:728981ff, payload-conveyor:6d707aff, payload-router:767985ff, reinforced-payload-conveyor:4d4f57ff, reinforced-payload-router:5a5b63ff, payload-mass-driver:7a7173ff,
  large-payload-mass-driver:82797aff, small-deconstructor:7b6f74ff, deconstructor:816c6dff, constructor:756d6fff, large-constructor:746c6fff, payload-loader:585667ff,
  payload-unloader:625c5dff, power-source:c4b2a0ff, power-void:ae9b89ff, item-source:907e71ff, item-void:917d72ff, liquid-source:b5a597ff,
  liquid-void:bba99cff, payload-source:8c827fff, payload-void:8f8083ff, heat-source:928788ff, illuminator:adb2bdff, launch-pad:b5a69fff,
  advanced-launch-pad:aba3a3ff, landing-pad:aba5a6ff, interplanetary-accelerator:b0a9a9ff, message:848396ff, switch:7b7990ff, micro-processor:a096c5ff,
  logic-processor:a09ac0ff, hyper-processor:a096c4ff, memory-cell:847d9dff, memory-bank:847a9eff, logic-display:717186ff, large-logic-display:68687bff,
  tile-logic-display:848897ff, canvas:5c5255ff, large-canvas:53494cff, reinforced-message:837c86ff, world-processor:c9ae9cff, world-cell:948982ff,
  world-message:8a898aff, world-switch:857f81ff,
`;

/** content name → packed rgba8888 mapColor (opaque). */
const blockMapColors = (() => {
  const map = new Map<string, number>();
  for (const token of BLOCK_MAP_COLOR_DATA.split(/[,\n]/)) {
    const entry = token.trim();
    if (entry.length === 0) continue;
    const idx = entry.indexOf(':');
    if (idx <= 0) continue;
    const value = parseInt(entry.slice(idx + 1), 16);
    if (Number.isNaN(value) || value === 0) continue; // 0/255 pixels are skipped by loadColors
    map.set(entry.slice(0, idx), value);
  }
  return map;
})();

/** packed rgba8888 of a block's mapColor, falling back to the shipped table. */
export function packedMapColor(block: Block): number {
  if (block.hasColor) return rgbaPacked(block.mapColor);
  const fromTable = blockMapColors.get(block.name);
  return fromTable !== undefined ? fromTable : rgbaPacked(block.mapColor);
}

/** Java Map.hasColor after loadColors(): whether the block has a map color. */
export function hasMapColor(block: Block): boolean {
  return block.hasColor || blockMapColors.has(block.name);
}

/** arc Color.mul(float) on a packed rgba8888 color (rgb multiplied, clamped). */
function mulColorPacked(packed: number, mul: number): number {
  const r = Math.min(1, (((packed >>> 24) & 0xff) / 255) * mul);
  const g = Math.min(1, (((packed >>> 16) & 0xff) / 255) * mul);
  const b = Math.min(1, (((packed >>> 8) & 0xff) / 255) * mul);
  return ((Math.trunc(r * 255) << 24) | (Math.trunc(g * 255) << 16) | (Math.trunc(b * 255) << 8) | 255) >>> 0;
}

/**
 * Block.minimapColor(Tile) for preview/minimap rendering, with the Java
 * overrides that this port's block classes don't implement:
 * - Cliff: the TILE's floor mapColor brightened by 1.2 (Cliff.java). The .msav
 *   preview path feeds a fake tile whose floor is always air (Java's CachedTile
 *   never gets a floor assigned), so cliffs render black in file previews —
 *   exactly like Java. Live-world previews (generatePreviewFromTiles) pass real
 *   tiles and get floor*1.2.
 * - ColoredFloor / ColoredWall: the color stored in tile extraData
 */
function previewMinimapColor(block: Block, tile: Tile, extraData: number): number {
  const base = block.minimapColor(tile);
  if (base !== 0) return base;
  if (block.name === 'cliff') {
    return mulColorPacked(packedMapColor(tile.floor), 1.2);
  }
  if (block.name === 'colored-floor' || block.name === 'colored-wall') {
    return (extraData | 0xff) >>> 0;
  }
  return 0;
}

// ===========================================================================
// MapIO
// ===========================================================================

function blockById(id: number): Block | null {
  return content.get<Block>(ContentType.block, id) ?? null;
}

/**
 * SaveVersion.readContentHeader for the preview path: reads every content
 * type's name list in stream order and keeps the BLOCK list, which the ids in
 * the map region index into. Unresolved names stay null — Java's
 * ContentLoader.getByID turns null/out-of-range entries into the id-0 block
 * (air) while the mapper is active.
 */
function readContentMapper(stream: ByteBuf): (Block | null)[] | null {
  const mapped = stream.readByte();
  let blocks: (Block | null)[] | null = null;
  for (let i = 0; i < mapped; i++) {
    const type = ContentTypeAll[stream.readByte()];
    const total = stream.readShort();
    const isBlocks = type === ContentType.block;
    if (isBlocks) blocks = new Array<Block | null>(total).fill(null);
    for (let j = 0; j < total; j++) {
      const name = readUTFBytes(stream);
      if (!isBlocks) continue;
      // Java: getByName(block, fallback.get(name, name)); getByName itself
      // applies modContentNameMap on top (same 4 renames fallback covers).
      const fallbackName = mapFallback(name);
      const mappedName = modContentNameMap.get(fallbackName) ?? fallbackName;
      blocks![j] = content.getByName<Block>(ContentType.block, mappedName);
    }
  }
  return blocks;
}

/** MapIO.colorFor — the minimap/preview color of a tile state. */
export function colorFor(wall: Block, floor: Block, overlay: Block, team: Team): number {
  if (wall.synthetic()) {
    return rgbaPacked(team.color);
  }
  const overlayWallOre = (overlay as unknown as { wallOre?: boolean }).wallOre === true;
  if (overlayWallOre) {
    return packedMapColor(overlay);
  }
  if (wall.solid) {
    return packedMapColor(wall);
  }
  // Java: !overlay.useColor ? floor.mapColor : overlay.mapColor.
  // AirBlock sets useColor=false in Java; our air keeps the default, so the
  // id-0 block is special-cased here (same effective behavior).
  if (!overlay.useColor || overlay.id === 0) {
    return packedMapColor(floor);
  }
  return packedMapColor(overlay);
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
    // Java MapIO.createMap (MapIO.java L41-42): SaveIO.getSaveWriter(version)
    // == null → "Unknown save version: ... newer version?" — reject future
    // .msav files instead of parsing garbage tags (W15-P2, W15-R2 LOW #9).
    if (SaveIO.getSaveWriterFor(version) === null) {
      throw new Error(`Unknown save version: ${version}. Are you trying to load a save from a newer version?`);
    }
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

  /**
   * MapIO.loadMap — loads a map file into the world.
   *
   * Java: `MapIO.loadMap(map, cons)` → `SaveIO.load(map.file, cons)` — the
   * filter pass is wired by the CALLER: `World.loadMap(map, rules)`
   * (World.java L344-353) passes `world.filterContext(map)` instead of the
   * plain context, so the map's generation filters (Map.filters(),
   * Maps.java L326-363 — the `genfilters` tag; empty ⇒ the DEFAULT list:
   * decoration scatter + one OreFilter per `oreDefault` ore) run at
   * context.end() and give the ore-less shipped built-in maps (no genfilters
   * tag — Ancient Caldera, Wasteland, …) their copper/lead veins + boulders.
   *
   * The port's play path (core/game.ts startGame) calls this method directly
   * with the plain world context, so the FilterContext is constructed here:
   * - the plain `world.context` (custom-game play / playtest / fallback map)
   *   is upgraded to a FilterContext — exactly what Java's World.loadMap does;
   * - editor loads keep the plain context (Java MapEditor.beginEdit uses a
   *   filter-less context of its own — MapEditor.java L58; state.rules.editor
   *   is true while the editor UI is up, and Control.playMap clears it only
   *   AFTER loading — Control.java L409);
   * - any other custom context is honored as passed (Java semantics).
   *
   * The tags are re-read from the file header (createMap — the meta region
   * carries them); SaveIO.load then re-reads the file (unavoidable without
   * touching saveio.ts).
   */
  async loadMap(fi: Fi, context: WorldContext): Promise<void> {
    // W20-A2 — Java Control.playSector (Control.java L452-458): when a sector
    // being launched has a save slot, `slot.load(...)` REPLACES the fresh map
    // load (buildings, resources, units and the player position all come back
    // from the save; no logic.play, so no landing cutscene/loadout either).
    // Java makes this decision in Control.playSector before world.loadSector;
    // the port's launch flow (dialogs-campaign.launchSector → startGame) has
    // no Control layer, so the decision lives here — state.rules.sector is
    // only ever non-null for campaign launches, and only the launched
    // sector's own preset map file (maps/<planet>/<preset>.msav) resumes.
    // Corrupt/core-less saves are deleted inside and fall through to the
    // fresh load (Java's SaveException branch, Control.java L553-559).
    if (await tryResumeSectorSave(fi)) return;

    let useContext: WorldContext = context;
    if (context === world.context && !state.isEditor) {
      const { tags } = await this.createMap(fi, false);
      const filters = mapFilters(tags);
      if (filters.length !== 0) {
        useContext = world.filterContext(filters);
      }
    }
    await SaveIO.load(fi, useContext);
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
    return this.generatePreviewDataInner(map);
  },

  async generatePreviewDataInner(map: PreviewableMap): Promise<MapPreviewResult> {
    if (map.fi === null) throw new Error('MapIO: cannot generate preview of a map with no file');
    const data = await inflate(await map.fi.readBytes());
    const stream = wrapBytes(data);
    SaveIO.readHeader(stream);
    const version = stream.readInt();
    // Java SaveIO registers writers for v1-13; v1-3 use the legacy tile format
    // (LegacySaveVersion.readMap) which readMapPreview implements below.
    if (version < 1 || version > 13) {
      throw new Error(`Unknown save version: ${version}. Are you trying to load a save from a newer version of the game?`);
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

      // region order + chunk framing by version (see saveio.ts version chain):
      // v12+ carry a patches region BEFORE content; v11 puts it AFTER content.
      if (version >= 12) skipChunk(stream);

      // content region — the map's own id→name lists (readContentHeader). Parsed
      // preview-locally so block-id resolution follows Java ContentLoader.getByID
      // exactly: null/out-of-range entries in the active mapper resolve to the
      // id-0 block (air), never to the global-registry block of the same id.
      const mapperRef: { list: (Block | null)[] | null } = { list: null };
      readRegion('content', stream, (input) => {
        mapperRef.list = readContentMapper(input);
      });
      if (version === 11) skipChunk(stream);

      // map region framing: v1-3 legacy tile data (no packed byte, legacy short
      // building chunks with the team packed into a rotation nibble); v4-9 short
      // (2-byte) building chunks + the old 1-byte tile-data bit; v10+ int chunks.
      const legacyTiles = version <= 3;
      const shortChunks = version <= 9;

      readRegion('map', stream, (input) => {
        this.readMapPreview(input, map, floors, walls, black, shade, legacyTiles, shortChunks, mapperRef.list);
      });

      // floors.draw(walls, true) — alpha-blended blit
      for (let i = 0; i < floors.pixels.length; i++) {
        const src = walls.pixels[i];
        if ((src & 0xff) !== 0) {
          floors.pixels[i] = Pixmap.blend(src, floors.pixels[i]);
        }
      }

      return { pixmap: floors, spawns: map.spawns, teams: map.teams };
    } finally {
      content.setTemporaryMapper(null);
    }
  },

  /**
   * The map-region preview parser. Mirrors LegacySaveVersion.readMap (v1-3,
   * `legacyTiles`), ShortChunkSaveVersion.readMap (v4-9, short chunks + old
   * 1-byte data bit) and SaveVersion.readMap (v10+) framing but renders colors
   * instead of creating tiles/buildings (see header notes).
   */
  readMapPreview(
    stream: ByteBuf,
    map: PreviewableMap,
    floors: Pixmap,
    walls: Pixmap,
    black: number,
    shade: number,
    legacyTiles: boolean,
    shortChunks: boolean,
    mapper: (Block | null)[] | null
  ): void {
    const width = stream.readUShort();
    const height = stream.readUShort();
    const n = width * height;
    const air = content.getByName<Block>(ContentType.block, 'air');
    if (air === null) return; // no content registry — nothing to render
    const stone = content.getByName<Block>(ContentType.block, 'stone');
    const spawn = content.getByName<Block>(ContentType.block, 'spawn');
    const floorIds = new Int16Array(n);
    const overlays = new Uint8Array(n);

    // Java ContentLoader.getByID against the map's own content header: ids in
    // the map region index the map's block list; null/out-of-range entries
    // become the id-0 block (air). With no block list at all (never happens
    // for real saves) the global registry ids would be used instead.
    const list = mapper;
    const byId = (id: number): Block => {
      if (list !== null && list.length !== 0) {
        if (id < 0 || id >= list.length || list[id] === null) return air;
        return list[id] as Block;
      }
      return content.get<Block>(ContentType.block, id) ?? air;
    };

    // floor + overlay pass (WorldContext.create per tile)
    for (let i = 0; i < n; i++) {
      let floorid = stream.readShort();
      const oreid = stream.readShort();
      const consecutives = stream.readByte();
      if (byId(floorid) === air && stone !== null) {
        // Java quirk kept 1:1: the replacement id is the GLOBAL stone id, then
        // resolved through the map's own content header below.
        floorid = stone.id;
      }

      for (let j = i; j <= i + consecutives && j < n; j++) {
        const x = j % width;
        const y = Math.trunc(j / width);
        const ore = oreid !== 0 ? byId(oreid) : null;
        if (ore !== null) {
          floors.set(x, height - 1 - y, colorFor(air, air, ore, Team.derelict));
        } else {
          floors.set(x, height - 1 - y, colorFor(air, byId(floorid), air, Team.derelict));
        }
        if (spawn !== null && ore === spawn) {
          map.spawns++;
        }
        floorIds[j] = floorid;
        overlays[j] = ore !== null ? 1 : 0;
      }

      i += consecutives;
    }

    // The preview reuses ONE CachedTile for every tile: its block is whatever
    // the last setBlock call left there (STALE for non-center multiblock
    // parts in onReadTileData), and its floor is ALWAYS air — create() never
    // assigns one.
    let cachedBlock: Block = air;

    // fake tile handed to Block.minimapColor overrides (base ignores it). A real
    // Tile instance so getters work; floorID stays air like the CachedTile,
    // making cliffs render black in file previews.
    const fakeTile = new Tile(0, 0);
    fakeTile.floorID = air.id;
    fakeTile.overlayID = 0;
    fakeTile.blockID = air.id;
    fakeTile.build = null;

    /** CachedTile.setBlock override: wall color + shade line under it. */
    const drawWall = (block: Block, x: number, y: number): void => {
      cachedBlock = block;
      const c = colorFor(block, air, air, Team.derelict);
      if (c !== black) {
        walls.set(x, walls.height - 1 - y, c);
        // Java writes at height-1-y+1 (one row further down); arc Pixmap drops
        // the write for y=0 — guarded here to keep Pixmap's OOB warn quiet.
        if (y > 0) floors.set(x, floors.height - y, shade);
      }
    };

    /** onReadBuilding: team color across the block footprint. */
    const paintTeam = (block: Block, tileX: number, tileY: number, teamId: number): void => {
      const c = rgbaPacked(Team.get(teamId).color);
      const size = block.size;
      const offset = -Math.trunc((size - 1) / 2);
      for (let dx = 0; dx < size; dx++) {
        for (let dy = 0; dy < size; dy++) {
          const drawx = tileX + dx + offset;
          const drawy = tileY + dy + offset;
          // arc Pixmap ignores out-of-bounds writes; guarded to keep
          // its OOB warn quiet (buildings may touch the map border)
          if (drawx >= 0 && drawx < width && drawy >= 0 && drawy < height) {
            walls.set(drawx, floors.height - 1 - drawy, c);
          }
        }
      }
    };

    if (legacyTiles) {
      // LegacySaveVersion.readMap (v1-3): no packed byte and no tile data;
      // building chunks are legacy-short with the team packed into the upper
      // nibble of the rotation byte (a nibble of 8 means a full team byte).
      for (let i = 0; i < n; i++) {
        const block = byId(stream.readShort());
        const tileX = i % width;
        const tileY = Math.trunc(i / width);

        // the "occupied by multiblock part" guard is always false here: the
        // preview CachedTile's build.tile is the tile itself → isCenter()
        // is always true → setBlock always runs.
        drawWall(block, tileX, tileY);

        if (block.hasBuilding()) {
          let teamId = 0;
          readChunkPreview(stream, true, (bytes) => {
            // [0]=version, [1..2]=health, [3]=packedrot, [4]=team when nibble==8
            if (bytes.length < 4) throw new Error(`Short legacy building chunk for block '${block.name}'`);
            const nibble = (bytes[3] >> 4) & 0x0f;
            teamId = nibble === 8 ? bytes[4] : nibble;
          });
          paintTeam(block, tileX, tileY, teamId);
          if (block.flags.has(BlockFlag.core)) {
            map.teams.add(teamId);
          }
        } else {
          const consecutives = stream.readByte();
          // Java: "air is a waste of time and may mess up multiblocks" —
          // consecutive air runs skip setBlock but still advance.
          if (block !== air) {
            for (let j = i + 1; j <= i + consecutives && j < n; j++) {
              drawWall(block, j % width, Math.trunc(j / width));
            }
          }
          i += consecutives;
        }
      }
      return;
    }

    // block pass (v4-13)
    for (let i = 0; i < n; i++) {
      const bid = stream.readShort();
      const block = byId(bid);
      const tileX = i % width;
      const tileY = Math.trunc(i / width);

      const packed = stream.readByte();
      const hadEntity = (packed & 1) !== 0;
      const hadDataOld = shortChunks && (packed & 2) !== 0; // legacy 1-byte data
      const hadDataNew = (packed & 4) !== 0; // 7-byte data

      let data = 0;
      let floorData = 0;
      let overlayData = 0;
      let extraData = 0;
      if (hadDataNew) {
        data = stream.readByte();
        floorData = stream.readByte();
        overlayData = stream.readByte();
        extraData = stream.readInt();
      }

      let isCenter = true;
      if (hadEntity) {
        isCenter = stream.readBool();
      }

      if (isCenter) {
        // Tile.setBlock → CachedTile override
        drawWall(block, tileX, tileY);
      }

      if (hadDataNew) {
        // onReadTileData: minimap colors for env blocks / floors — with the
        // STALE CachedTile block (Java tile.block()), not the stream block.
        fakeTile.x = tileX;
        fakeTile.y = tileY;
        fakeTile.data = data;
        fakeTile.floorData = floorData;
        fakeTile.overlayData = overlayData;
        fakeTile.extraData = extraData;
        fakeTile.blockID = cachedBlock.id;
        const floor = byId(floorIds[i]);
        if (!cachedBlock.synthetic() && cachedBlock !== air) {
          const color = previewMinimapColor(cachedBlock, fakeTile, extraData);
          if (color !== 0) {
            walls.set(tileX, walls.height - 1 - tileY, color);
          }
        } else if (overlays[i] === 0 && cachedBlock === air) {
          const color = previewMinimapColor(floor, fakeTile, extraData);
          if (color !== 0) {
            floors.set(tileX, floors.height - 1 - tileY, color);
          }
        }
      }

      if (hadEntity) {
        if (isCenter) {
          // read the building chunk (or skip it for non-building blocks)
          if (block.hasBuilding()) {
            let teamId = 0;
            readChunkPreview(stream, shortChunks, (bytes) => {
              // [0]=revision, [1..4]=health float, [5]=rotation, [6]=team
              if (bytes.length > 6) teamId = bytes[6];
            });
            // onReadBuilding: team color across the block footprint
            paintTeam(block, tileX, tileY, teamId);
            if (block.flags.has(BlockFlag.core)) {
              map.teams.add(teamId);
            }
          } else {
            skipChunkPreview(stream, shortChunks);
          }
        }
      } else if (hadDataOld) {
        // legacy bit-2 data: setBlock fired, then a single (unused) data byte
        drawWall(block, tileX, tileY);
        stream.readByte();
      } else if (!hadDataNew) {
        const consecutives = stream.readByte();
        // consecutive tiles each get setBlock → wall color + shade
        for (let j = i + 1; j <= i + consecutives && j < n; j++) {
          drawWall(block, j % width, Math.trunc(j / width));
        }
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
          color = previewMinimapColor(tile.block, tile, tile.extraData);
        } else if (tile.overlay === air && tile.block === air && air !== null) {
          color = previewMinimapColor(tile.floor, tile, tile.extraData);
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
        hasMapColor(tile.block) && !tile.block.hasBuilding()
          ? packedMapColor(tile.block)
          : packedMapColor(tile.floor);
      pix.set(tile.x, tiles.height - 1 - tile.y, color);
    }
    return pix;
  },
};

/** Reads one framed chunk and hands the raw bytes to the consumer. */
function readChunkPreview(stream: ByteBuf, legacy: boolean, cons: (bytes: Uint8Array) => void): void {
  const length = legacy ? stream.readUShort() : stream.readInt();
  cons(stream.readBytes(length));
}

/** Skips one framed chunk (SaveFileReader.skipChunk / skipLegacyShortChunk). */
function skipChunkPreview(stream: ByteBuf, legacy: boolean): void {
  const length = legacy ? stream.readUShort() : stream.readInt();
  stream.pos += length;
}

/** (MapIO.readImage — PNG import — is not supported: use .msav maps.) */
