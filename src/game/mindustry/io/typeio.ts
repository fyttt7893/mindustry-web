/**
 * TypeIO — port of mindustry.io.TypeIO (v159.7): the typed-object and entity
 * reference serialization used inside save files (team block plan configs,
 * building payloads) and later by net packets.
 *
 * Port notes:
 * - `writeObject` mirrors the Java instanceof chain for every type the save
 *   format can contain. Numbers are written as int when integral, float when
 *   not (Java distinguishes Integer/Float by boxed type; our configs are
 *   untyped `unknown`).
 * - Reads that need entity groups (units) go through `typeioHooks` — the
 *   entities wave assigns `getUnitById` (Groups.unit.getByID). Until then,
 *   unit references read back as null (documented deviation: save-load of
 *   unit-referencing configs resolves them to null).
 * - LAccess reads return `{ laccess: ordinal }` marker objects instead of
 *   resolved LAccess entries (logic module owns that enum; vanilla block
 *   configs never store LAccess, so this only affects future net code).
 * - TechNode references (case 9) return the content itself — vanilla configs
 *   never store tech nodes either.
 */
import { Reads, Writes } from '@/game/arc/util/io';
import { Vec2 } from '@/game/arc/util/math';
import { content, Content, ContentType, ContentTypeAll } from '@/game/mindustry/core/content';
import { Team } from '@/game/mindustry/core/teams';
import { world } from '@/game/mindustry/world/world';
import { Point2 } from '@/game/mindustry/world/tile';
import type { Building } from '@/game/mindustry/world/building';
import type { Block } from '@/game/mindustry/world/block';
import type { Tile } from '@/game/mindustry/world/tile';

const maxArraySize = 1000;
const maxByteArraySize = 40_000;

/** Minimal unit shape (entities wave replaces with the real Unit class). */
export interface UnitRefLike {
  id: number;
  pos?(): number;
}

/** Hooks the entities wave assigns (Groups stand-ins). */
export const typeioHooks = {
  /** Groups.unit.getByID — resolves a unit by entity id. */
  getUnitById(_id: number): UnitRefLike | null {
    return null;
  },
};

/** Marker object for LAccess reads (logic wave may swap for real entries). */
export interface LAccessMarker {
  laccess: number;
}

// ---------------------------------------------------------------------------
// writeObject / readObject (typed config objects)
// ---------------------------------------------------------------------------

export function writeObject(write: Writes, object: unknown): void {
  if (object === null || object === undefined) {
    write.b(0);
  } else if (typeof object === 'number') {
    if (Number.isInteger(object)) {
      write.b(1);
      write.i(object);
    } else {
      write.b(3);
      write.f(object);
    }
  } else if (typeof object === 'bigint') {
    write.b(2);
    write.l(object);
  } else if (typeof object === 'string') {
    write.b(4);
    writeString(write, object);
  } else if (object instanceof Content) {
    write.b(5);
    write.b(object.contentType);
    write.s(object.id);
  } else if (object instanceof Team) {
    write.b(20);
    write.b(object.id);
  } else if (object instanceof Point2) {
    write.b(7);
    write.i(object.x);
    write.i(object.y);
  } else if (object instanceof Vec2) {
    write.b(19);
    write.f(object.x);
    write.f(object.y);
  } else if (object instanceof Uint8Array) {
    // byte[] — case 14
    if (object.length > maxByteArraySize) throw new Error(`Array size too large: ${object.length}`);
    write.b(14);
    write.i(object.length);
    write.bytes(object);
  } else if (Array.isArray(object)) {
    if (object.length > maxArraySize) throw new Error(`Array size too large: ${object.length}`);
    const first = object.find((v) => v !== null && v !== undefined) ?? null;
    if (first instanceof Point2) {
      // Point2[] — case 8 (max 255, byte length)
      if (object.length > 255) throw new Error(`Array size too large: ${object.length}`);
      write.b(8);
      write.b(object.length);
      for (const p of object as Point2[]) write.i(p.pack());
    } else if (first instanceof Vec2) {
      // Vec2[] — case 18
      write.b(18);
      write.s(object.length);
      for (const v of object as Vec2[]) {
        write.f(v.x);
        write.f(v.y);
      }
    } else if (typeof first === 'number') {
      // int[] — case 21
      write.b(21);
      writeInts(write, object as number[]);
    } else if (typeof first === 'boolean') {
      // boolean[] — case 16
      write.b(16);
      write.i(object.length);
      for (const b of object as boolean[]) write.bool(b);
    } else {
      // Object[] — case 22
      write.b(22);
      write.i(object.length);
      for (const obj of object) writeObject(write, obj);
    }
  } else if (typeof object === 'boolean') {
    write.b(10);
    write.bool(object);
  } else if (typeof object === 'object') {
    const o = object as Record<string, unknown>;
    if ('laccess' in o) {
      // LAccess marker round-trip (case 13)
      write.b(13);
      write.s(o.laccess as number);
    } else if (o.__unitRef === true && typeof o.id === 'number') {
      // unit reference — case 17 (entities wave marks units with __unitRef)
      write.b(17);
      write.i(o.id);
    } else if (typeof o.pos === 'function' && 'tile' in o) {
      // Building — case 12
      write.b(12);
      write.i((o as unknown as Building).pos());
    } else {
      throw new Error(`Unknown object type: ${String(object)}`);
    }
  } else {
    throw new Error(`Unknown object type: ${String(object)}`);
  }
}

export type TypeIOObject =
  | null
  | number
  | bigint
  | string
  | boolean
  | Content
  | Team
  | Point2
  | Vec2
  | Point2[]
  | Vec2[]
  | number[]
  | boolean[]
  | Uint8Array
  | unknown[]
  | Building
  | LAccessMarker
  | UnitRefLike;

export function readObject(read: Reads): TypeIOObject {
  return readObjectBoxed(read, false);
}

export function readObjectBoxed(read: Reads, box: boolean): TypeIOObject {
  const type = read.b();
  switch (type) {
    case 0:
      return null;
    case 1:
      return read.i();
    case 2:
      return read.l();
    case 3:
      return read.f();
    case 4: {
      const exists = read.b();
      if (exists !== 0) {
        return read.str();
      }
      return null;
    }
    case 5: {
      const ctype = ContentTypeAll[read.b()];
      return content.get<Content>(ctype, read.s());
    }
    case 6: {
      // IntSeq
      const len = read.s();
      const out: number[] = new Array(len);
      for (let i = 0; i < len; i++) out[i] = read.i();
      return out;
    }
    case 7:
      return new Point2(read.i(), read.i());
    case 8: {
      // Java TypeIO.java L248: `int len = read.ub()` — unsigned (W26 b/ub split).
      const len = read.ub();
      const out: Point2[] = new Array(len);
      for (let i = 0; i < len; i++) out[i] = Point2.unpack(read.i());
      return out;
    }
    case 9: {
      // TechNode -> return the content itself (vanilla configs never store these)
      const ctype = ContentTypeAll[read.b()];
      return content.get<Content>(ctype, read.s());
    }
    case 10:
      return read.bool();
    case 11:
      return read.d();
    case 12: {
      const pos = read.i();
      return box ? ({ __buildingBox: true, pos } as unknown as Building) : world.build(pos);
    }
    case 13: {
      // LAccess — marker object (logic wave owns the enum)
      return { laccess: read.s() };
    }
    case 14: {
      const len = read.i();
      if (len > maxByteArraySize) throw new Error(`Invalid array size: ${len}`);
      return read.bytes(len);
    }
    case 15: {
      // legacy unit command — read and discard
      read.b();
      return null;
    }
    case 16: {
      const len = read.i();
      const out: boolean[] = new Array(len);
      for (let i = 0; i < len; i++) out[i] = read.bool();
      return out;
    }
    case 17: {
      const id = read.i();
      return box ? ({ id } as UnitRefLike) : typeioHooks.getUnitById(id);
    }
    case 18: {
      const len = read.s();
      const out: Vec2[] = new Array(len);
      for (let i = 0; i < len; i++) out[i] = new Vec2(read.f(), read.f());
      return out;
    }
    case 19:
      return new Vec2(read.f(), read.f());
    case 20:
      // Java TypeIO.java L292: `Team.all[read.ub()]` — unsigned (W26 b/ub split).
      return Team.get(read.ub());
    case 21:
      return readInts(read);
    case 22: {
      const len = read.i();
      const out: unknown[] = new Array(len);
      for (let i = 0; i < len; i++) out[i] = readObjectBoxed(read, box);
      return out;
    }
    case 23: {
      // UnitCommand content
      return content.get<Content>(ContentType.unitCommand, read.s() & 0xffff);
    }
    default:
      throw new Error(`Unknown object type: ${type}`);
  }
}

// ---------------------------------------------------------------------------
// entity / world references
// ---------------------------------------------------------------------------

export function writeUnit(write: Writes, unit: UnitRefLike | null): void {
  const isBlockUnit = unit !== null && (unit as unknown as { __blockUnit?: boolean }).__blockUnit === true;
  write.b(unit === null ? 0 : isBlockUnit ? 1 : 2);
  if (isBlockUnit) {
    write.i(unit!.pos!());
  } else if (unit === null) {
    write.i(0);
  } else {
    write.i(unit.id);
  }
}

export function readUnit(read: Reads): UnitRefLike | null {
  const type = read.b();
  const id = read.i();
  if (type === 0) return null;
  if (type === 2) return typeioHooks.getUnitById(id);
  if (type === 1) {
    // block unit: tile must be a ControlBlock — entities wave; resolve building
    const build = world.build(id);
    const unit = (build as unknown as { unit?: () => UnitRefLike | null } | null)?.unit;
    return unit ? unit.call(build as never) : null;
  }
  return null;
}

export function writeBuilding(write: Writes, tile: Building | null): void {
  write.i(tile === null ? -1 : tile.pos());
}

export function readBuilding(read: Reads): Building | null {
  return world.build(read.i());
}

export function writeTile(write: Writes, tile: Tile | null): void {
  write.i(tile === null ? Point2.pack(-1, -1) : tile.pos());
}

export function readTile(read: Reads): Tile | null {
  return world.tile(read.i());
}

export function writeBlock(write: Writes, block: Block | null): void {
  write.s(block === null ? -1 : block.id);
}

export function readBlock(read: Reads): Block | null {
  const id = read.s();
  return id === -1 ? null : content.get<Block>(ContentType.block, id) ?? null;
}

export function writePosEntity(write: Writes, entity: { id: number } | null): void {
  write.i(entity === null ? -1 : entity.id);
}

export function readPosEntity(read: Reads): unknown {
  // Groups.sync.getByID — entities wave hook; resolves to null until then
  void read.i();
  return null;
}

export function writeEntity(write: Writes, entity: { id: number } | null): void {
  write.i(entity === null ? -1 : entity.id);
}

export function readEntity(read: Reads): unknown {
  void read.i();
  return null;
}

// ---------------------------------------------------------------------------
// strings / primitive arrays
// ---------------------------------------------------------------------------

export function writeString(write: Writes, string: string | null): void {
  if (string !== null) {
    write.b(1);
    write.str(string);
  } else {
    write.b(0);
  }
}

export function readString(read: Reads): string | null {
  const exists = read.b();
  if (exists !== 0) {
    return read.str();
  }
  return null;
}

export function writeInts(write: Writes, ints: number[]): void {
  write.s(ints.length);
  for (const i of ints) write.i(i);
}

export function readInts(read: Reads): number[] {
  const length = read.s();
  const out: number[] = new Array(length);
  for (let i = 0; i < length; i++) out[i] = read.i();
  return out;
}
