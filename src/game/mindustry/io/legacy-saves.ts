/**
 * legacy-saves.ts — save format v1-3 world readers (W17-R3).
 *
 * Port of mindustry.io.versions.LegacySaveVersion (Java file
 * io/versions/LegacySaveVersion.java, v159.7) plus the team-plan reader of
 * Save3 (io/versions/Save3.java). The class hierarchy that hooks these into
 * SaveIO's version registry (LegacySaveVersion → Save1/Save2/Save3 extending
 * LegacyRegionSaveVersion) lives in ./saveio.ts next to the other version
 * classes; this file holds the format logic so saveio.ts stays the single
 * owner of the version-class graph (and the saveio ↔ legacy-saves import
 * cycle stays function-level only, like the existing saveio ↔ entityio pair).
 *
 * WHAT MAKES v1-3 DIFFERENT from v4+ (all citations LegacySaveVersion.java):
 * - The map region's block pass has NO packedCheck byte: every tile is just
 *   `short blockID`, then either a legacy building chunk (when the block
 *   has a building) or a `consecutives` byte (L48-101).
 * - The building chunk is a *legacy short chunk* whose payload is the OLD
 *   Building#read() layout: version byte, ushort health, packed
 *   rotation+team byte (high/low nibble, arc Pack.java L44-50; nibble value
 *   8 escapes to a full team byte), then items/power/liquids modules in
 *   LEGACY encoding (byte IDs/counts — BlockModule.java L10-17,
 *   ItemModule.java L308-321, LiquidModule.java L170-184), one skipped
 *   cons.valid byte, then the block-specific Building.read() (L63-83).
 * - The entities region is legacy groups (byte group count, int amount per
 *   group, one legacy short chunk per entity — all skipped: L107-117).
 *   Save3 additionally prefixes it with team block plans whose config is a
 *   RAW INT, not TypeIO.writeObject (Save3.java L17-29).
 *
 * Deviations from Java (documented, same class as saveio.ts's existing ones):
 * - Java's readLegacyShortChunk shares the underlying stream with the runner
 *   (SaveFileReader.java L159-164), so LegacySaveVersion.readMap reads
 *   health/packedrot/team from the OUTER stream while the modules come from
 *   the chunk Reads. The port's readLegacyShortChunk copies the chunk bytes
 *   (saveio.ts L990-994); reading the header fields from that copy hits the
 *   exact same byte positions, so both are byte-equivalent. As in Java, the
 *   chunk length is trusted (never re-verified against consumed bytes).
 * - Air-block lookup is duplicated from saveio.ts's local helper (not
 *   exported there) to keep this module's saveio imports function-level.
 */
import { ByteBuf } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Team, BlockPlan } from '@/game/mindustry/core/teams';
import type { Block } from '@/game/mindustry/world/block';
import type { WorldContext } from '@/game/mindustry/world/world';
import { readLegacyShortChunk, skipLegacyShortChunk } from './saveio';

// ===========================================================================
// arc.util.Pack nibble helpers (arc/util/Pack.java L44-50)
// ===========================================================================

/** Pack.leftByte — high nibble of a byte. */
function leftByte(value: number): number {
  return (value >> 4) & 0x0f;
}

/** Pack.rightByte — low nibble of a byte. */
function rightByte(value: number): number {
  return value & 0x0f;
}

/** The air block — same lazy lookup as saveio.ts's local airBlock(). */
let airBlockCached: Block | null = null;
function airBlock(): Block {
  if (airBlockCached === null) {
    const air = content.getByName<Block>(ContentType.block, 'air') ?? content.get<Block>(ContentType.block, 0);
    if (air === undefined || air === null) {
      throw new Error('legacy-saves: no air block registered (content/blocks.ts must register "air" first)');
    }
    airBlockCached = air;
  }
  return airBlockCached;
}

// ===========================================================================
// LegacySaveVersion.readMap — Java LegacySaveVersion.java L19-105
// ===========================================================================

/**
 * v1-3 map region reader. Called from saveio.LegacySaveVersion.readMap.
 * Java: mindustry.io.versions.LegacySaveVersion.readMap L19-105.
 */
export function readLegacyMap(stream: ByteBuf, context: WorldContext): void {
  const width = stream.readUShort();
  const height = stream.readUShort();
  const n = width * height;

  const generating = context.isGenerating();

  if (!generating) context.begin();
  try {
    context.resize(width, height);

    // read floor and create tiles first (Java L29-45)
    for (let i = 0; i < n; i++) {
      const x = i % width;
      const y = Math.trunc(i / width);
      let floorid = stream.readShort();
      const oreid = stream.readShort();
      // Java L32: `int consecutives = stream.readUnsignedByte()` — W27-A2R F2:
      // the pre-W26 readByte() WAS unsigned; W26's signed flip (1:1 Java
      // ByteBuffer.get) left this site reading SIGNED bytes, so a uniform
      // floor run of ≥128 tiles (canyon.msav's plateaus) read as a negative
      // count → `i += consecutives` walked BACKWARD → the block pass ran out
      // of region bytes ("Out of bounds access", deterministic canyon load
      // failure). Same b/ub split fix as saveio.ts L723.
      const consecutives = stream.readUByte();
      if (content.get<Block>(ContentType.block, floorid) === airBlock()) {
        const stone = content.getByName<Block>(ContentType.block, 'stone');
        if (stone !== null) floorid = stone.id;
      }

      context.create(x, y, floorid, oreid, 0);

      for (let j = i + 1; j < i + 1 + consecutives; j++) {
        const newx = j % width;
        const newy = Math.trunc(j / width);
        context.create(newx, newy, floorid, oreid, 0);
      }

      i += consecutives;
    }

    // read blocks (Java L47-101)
    for (let i = 0; i < n; i++) {
      let block = content.get<Block>(ContentType.block, stream.readShort());
      const tile = context.tile(i);
      if (block === undefined) block = airBlock();

      // occupied by multiblock part (Java L54)
      const occupied =
        tile.build !== null && !tile.isCenter() && (tile.build.block === block || block === airBlock());

      // do not override occupied cells (Java L56-60)
      if (!occupied) {
        tile.setBlock(block);
        if (tile.build !== null) tile.build.enabled = true;
      }

      if (block.hasBuilding()) {
        try {
          // legacy Building#read() (Java L63-83)
          readLegacyShortChunk(stream, (input) => {
            const build = tile.build!;
            const version = input.b();
            // Java reads these from the shared outer stream; the port's chunk
            // copy holds the same bytes at the same offsets (see file header).
            build.health = input.s() & 0xffff; // readUnsignedShort
            const packedrot = input.b();
            const teamNibble = leftByte(packedrot);
            const team = teamNibble === 8 ? input.b() : teamNibble;
            const rotation = rightByte(packedrot);

            tile.setTeam(Team.get(team));
            build.rotation = rotation;

            // legacy module encodings (byte IDs/counts)
            if (build.items !== null) build.items.read(input, true);
            // BlockModule.read(read, legacy) default delegates to read(read)
            if (build.power !== null) build.power.read(input);
            if (build.liquids !== null) build.liquids.read(input, true);
            // skip cons.valid boolean, it's not very important here (Java L78)
            input.b();

            // read only from subclasses! (Java L82)
            build.read(input, version);
          });
        } catch (e) {
          throw new Error(`Failed to read tile entity of block: ${(block as Block).name}: ${(e as Error).message}`);
        }

        context.onReadBuilding?.();
      } else {
        // Java L93: `int consecutives = stream.readUnsignedByte()` — W27-A2R
        // F2: readUByte for the same signed-flip reason as the floor pass
        // (runs ≥128 read negative and rewound `i`).
        const consecutives = stream.readUByte();

        // air is a waste of time and may mess up multiblocks (Java L93)
        if (block !== airBlock()) {
          for (let j = i + 1; j < i + 1 + consecutives; j++) {
            context.tile(j).setBlock(block);
          }
        }

        i += consecutives;
      }
    }
  } finally {
    if (!generating) context.end();
  }
}

// ===========================================================================
// LegacySaveVersion.readLegacyEntities — Java LegacySaveVersion.java L107-117
// ===========================================================================

/**
 * v1-3 entities region: legacy entity groups, all skipped.
 * Java: mindustry.io.versions.LegacySaveVersion.readLegacyEntities L107-117.
 */
export function readLegacyEntities(stream: ByteBuf): void {
  // Java L108: `int groups = stream.readUnsignedByte()` — W27-A2R F2 ub
  // alignment (same signed-flip family as the consecutives sites).
  const groups = stream.readUByte();

  for (let i = 0; i < groups; i++) {
    const amount = stream.readInt();
    for (let j = 0; j < amount; j++) {
      // simply skip all the entities (Java L113-115)
      skipLegacyShortChunk(stream);
    }
  }
}

// ===========================================================================
// Save3.readEntities team-plan prefix — Java Save3.java L17-29
// ===========================================================================

/**
 * v3 entities region team-plan prefix: team id, plan count, then plans of
 * (short x, short y, short rotation, short blockID, int config) — the config
 * is a raw int in this format, NOT TypeIO.writeObject (unlike v4+).
 * Java: mindustry.io.versions.Save3.readEntities L18-26.
 */
export function readSave3TeamPlans(stream: ByteBuf): void {
  const teamc = stream.readInt();
  for (let i = 0; i < teamc; i++) {
    const team = Team.get(stream.readInt());
    const data = team.data();
    const blocks = stream.readInt();
    for (let j = 0; j < blocks; j++) {
      data.plans.push(
        new BlockPlan(
          stream.readShort(),
          stream.readShort(),
          stream.readShort(),
          content.get<Block>(ContentType.block, stream.readShort()),
          stream.readInt(),
        ),
      );
    }
  }
}
