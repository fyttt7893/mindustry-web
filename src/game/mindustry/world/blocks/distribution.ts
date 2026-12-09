/**
 * distribution.ts — behavior classes for item/liquid transport blocks
 * (W3-N). Java sources:
 *   world/blocks/distribution/{Conveyor,Router,Junction,Sorter,OverflowGate,
 *   ItemBridge,Duct,DuctRouter,OverflowDuct}.java
 *   world/blocks/liquid/{LiquidBlock,Conduit,LiquidRouter,LiquidJunction}.java
 *   world/DirectionalItemBuffer.java
 *
 * The update/accept/handle logic is ported 1:1; draw() methods issue
 * Draw/Fill/Lines calls guarded by the behavior-bridge (no-op headless, real
 * atlas regions once the renderer wave registers the region provider).
 *
 * Stats are read through the structural `*Stats` interfaces — the content
 * wave (blocks-def.ts) populates these fields with the original values.
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Vars } from '@/game/mindustry/core/vars';
import { Building } from '../building';
import type { Block } from '../block';
import { Edges, Geometry, Point2, Tile } from '../tile';
import { world } from '../world';
import type { Item, Liquid } from '../../type/types';
import {
  BehaviorBuild,
  Timers,
  approachDelta,
  canDraw,
  ensureTimers,
  findRegion,
  playSound,
  runEffect,
  st,
} from './behavior-bridge';

const tilesize = Vars.tilesize;

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts)
// ===========================================================================

/** Conveyor.java fields. */
export interface ConveyorStats {
  /** tiles per tick — Conveyor.speed (Java default 0; Blocks.java sets 0.046 etc.). */
  speed?: number;
  displayedSpeed?: number;
}

/** Router.java / Junction.java fields. */
export interface RouterStats {
  /** Router.speed — item launch time divisor (Java field default 8). */
  speed?: number;
}

export interface JunctionStats {
  /** Junction.speed — frames for an item to pass through (Java default 26). */
  speed?: number;
  /** Junction.capacity — items buffered per direction (Java default 6). */
  capacity?: number;
}

export interface DuctStats {
  /** Duct.speed — ticks for an item to cross (Java default 5; Blocks.java sets 4). */
  speed?: number;
}

/** ItemBridge.java fields. */
export interface ItemBridgeStats {
  range?: number;
  transportTime?: number;
  arrowOffset?: number;
  fadeIn?: boolean;
}

/** LiquidBlock/Conduit/LiquidRouter fields. */
export interface LiquidConduitStats {
  /** whether conduit leaks onto non-liquid blocks */
  leaks?: boolean;
  /** Conduit rotate -> forward flow; router dumps all directions */
  isRouter?: boolean;
}

// ===========================================================================
// shared helpers
// ===========================================================================

/** Item tile size in world units (Mindustry Build.itemSize = 0.5 * tilesize). */
const itemSize = tilesize / 2;

// ---------------------------------------------------------------------------
// float <-> raw bits helpers (Java Float.floatToIntBits / intBitsToFloat)
// ---------------------------------------------------------------------------
const scratchView = new DataView(new ArrayBuffer(4));
function floatBits(v: number): number {
  scratchView.setFloat32(0, v);
  return scratchView.getUint32(0);
}
function bitsFloat(bits: number): number {
  scratchView.setUint32(0, bits >>> 0);
  return scratchView.getFloat32(0);
}

/** Java BufferItem struct: short item [0..16), float time [16..48). */
function packBufferItem(id: number, time: number): bigint {
  return BigInt(id & 0xffff) | (BigInt(floatBits(time) >>> 0) << 16n);
}
function unpackBufferItem(value: bigint): { id: number; time: number } {
  return {
    id: Number(value & 0xffffn),
    time: bitsFloat(Number((value >> 16n) & 0xffffffffn)),
  };
}

/** Java TimeItem struct: short data [0..16), short item [16..32), float time [32..64). */
function packTimeItem(data: number, id: number, time: number): bigint {
  return BigInt(data & 0xffff) | (BigInt(id & 0xffff) << 16n) | (BigInt(floatBits(time) >>> 0) << 32n);
}
function unpackTimeItem(value: bigint): { data: number; id: number; time: number } {
  return {
    data: Number(value & 0xffffn),
    id: Number((value >> 16n) & 0xffffn),
    time: bitsFloat(Number((value >> 32n) & 0xffffffffn)),
  };
}

// ===========================================================================
// Conveyor
// ===========================================================================

const itemSpace = 0.4;
const conveyorCapacity = 3;

export class ConveyorBuild extends BehaviorBuild {
  // parallel array data
  ids: (Item | null)[] = new Array(conveyorCapacity).fill(null);
  xs: number[] = new Array(conveyorCapacity).fill(0);
  ys: number[] = new Array(conveyorCapacity).fill(0);
  /** amount of items, always < capacity */
  len = 0;
  /** next entity */
  next: Building | null = null;
  nextc: ConveyorBuild | null = null;
  /** whether the next conveyor's rotation == tile rotation */
  aligned = false;

  lastInserted = 0;
  mid = 0;
  minitem = 1;

  blendbits = 0;
  blending = 0;
  blendsclx = 1;
  blendscly = 1;

  clogHeat = 0;

  get speed(): number {
    return st<ConveyorStats>(this.block).speed ?? 0;
  }

  updateTile(): void {
    this.minitem = 1;
    this.mid = 0;

    // skip updates if possible
    if (this.len === 0 && Mathf.equal(this.timeScaleValue(), 1)) {
      this.clogHeat = 0;
      this.sleep();
      return;
    }

    const nextMax = this.aligned ? 1 - Math.max(itemSpace - this.nextc!.minitem, 0) : 1;
    const moved = this.speed * this.edelta();

    for (let i = this.len - 1; i >= 0; i--) {
      const nextpos = (i === this.len - 1 ? 100 : this.ys[i + 1]) - itemSpace;
      const maxmove = Mathf.clamp(nextpos - this.ys[i], 0, moved);

      this.ys[i] += maxmove;

      if (this.ys[i] > nextMax) this.ys[i] = nextMax;
      if (this.ys[i] > 0.5 && i > 0) this.mid = i - 1;
      this.xs[i] = Mathf.approach(this.xs[i], 0, moved * 2);

      if (this.ys[i] >= 1 && this.pass(this.ids[i])) {
        // align X position if passing forwards
        if (this.aligned && this.nextc !== null) {
          this.nextc.xs[this.nextc.lastInserted] = this.xs[i];
        }
        // remove last item
        this.items!.remove(this.ids[i]!, this.len - i);
        this.len = Math.min(i, this.len);
      } else if (this.ys[i] < this.minitem) {
        this.minitem = this.ys[i];
      }
    }

    if (this.minitem < itemSpace + (this.blendbits === 1 ? 0.3 : 0)) {
      this.clogHeat = approachDelta(this.clogHeat, 1, 1 / 60);
    } else {
      this.clogHeat = 0;
    }

    this.noSleep();
  }

  pass(item: Item | null): boolean {
    if (item === null || this.next === null) return false;
    if (this.next.team === this.team && this.next.acceptItem(this, item)) {
      this.next.handleItem(this, item);
      return true;
    }
    return false;
  }

  removeStack(item: Item, amount: number): number {
    this.noSleep();
    let removed = 0;

    for (let j = 0; j < amount; j++) {
      for (let i = 0; i < this.len; i++) {
        if (this.ids[i] === item) {
          this.removeItemAt(i);
          removed++;
          break;
        }
      }
    }

    this.items!.remove(item, removed);
    return removed;
  }

  acceptStack(item: Item, amount: number, _source: unknown): number {
    void item;
    // Java: ConveyorBuild.acceptStack — Math.min((int)(minitem / itemSpace), amount)
    return Math.min(Math.trunc(this.minitem / itemSpace), amount);
  }

  handleStack(item: Item, amount: number, _source: unknown): void {
    amount = Math.min(amount, conveyorCapacity - this.len);

    for (let i = amount - 1; i >= 0; i--) {
      this.insertItem(0);
      this.xs[0] = 0;
      this.ys[0] = i * itemSpace;
      this.ids[0] = item;
      this.items!.add(item, 1);
    }

    this.noSleep();
  }

  /** relative direction of point (fx,fy) to this conveyor's tile (Java Tile.relativeTo coords). */
  protected facingRel(fx: number, fy: number): number {
    return Tile.relativeToCoords(fx, fy, this.tile!.x, this.tile!.y);
  }

  acceptItem(source: Building, item: Item): boolean {
    void item;
    if (this.len >= conveyorCapacity) return false;
    const facing = Edges.getFacingEdge(source.block!, source.tile!.x, source.tile!.y, this.tile!);
    const direction = Math.abs(this.facingRel(facing.x, facing.y) - this.rotation);
    return (
      ((direction === 0 && this.minitem >= itemSpace) || (direction % 2 === 1 && this.minitem > 0.7)) &&
      !(source.block!.rotate && this.next === source)
    );
  }

  handleItem(source: Building, item: Item): void {
    if (this.len >= conveyorCapacity) return;

    const r = this.rotation;
    const facing = Edges.getFacingEdge(source.block!, source.tile!.x, source.tile!.y, this.tile!);
    const rel = this.facingRel(facing.x, facing.y);
    const ang = rel - r;
    const x = ang === -1 || ang === 3 ? 1 : ang === 1 || ang === -3 ? -1 : 0;

    this.noSleep();
    this.items!.add(item, 1);

    if (Math.abs(rel - r) === 0) {
      // idx = 0
      this.insertItem(0);
      this.xs[0] = x;
      this.ys[0] = 0;
      this.ids[0] = item;
    } else {
      // idx = mid
      this.insertItem(this.mid);
      this.xs[this.mid] = x;
      this.ys[this.mid] = 0.5;
      this.ids[this.mid] = item;
    }
  }

  /** insert an item at index, shifting the rest back (Java private add(index)).
   * Java never assigns lastInserted (it stays 0 — the aligned pass-through in
   * updateTile always targets slot 0); keep that behavior exactly. */
  protected insertItem(index: number): void {
    if (this.len >= conveyorCapacity) return;
    for (let i = this.len - 1; i >= index; i--) {
      this.ids[i + 1] = this.ids[i];
      this.xs[i + 1] = this.xs[i];
      this.ys[i + 1] = this.ys[i];
    }
    this.len++;
  }

  /** remove an item at index (Java private remove(index)). */
  protected removeItemAt(index: number): void {
    for (let i = index; i < this.len - 1; i++) {
      this.ids[i] = this.ids[i + 1];
      this.xs[i] = this.xs[i + 1];
      this.ys[i] = this.ys[i + 1];
    }
    this.len--;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();

    const bits = this.buildBlending(this.rotation);
    this.blendbits = bits[0];
    this.blendsclx = bits[1];
    this.blendscly = bits[2];
    this.blending = bits[3];

    this.next = this.front();
    this.nextc = this.next instanceof ConveyorBuild && this.next.team === this.team ? this.next : null;
    this.aligned = this.nextc !== null && this.next !== null && this.rotation === this.next.rotation;
  }

  /**
   * Autotiler-ish blend calc (simplified buildBlending): 0 = straight, 1 = corner,
   * 2/3 = sides used only for scale. Renderer wave refines with true autotiling.
   */
  protected buildBlending(rotation: number): number[] {
    let blendbits = 0;
    const blending = 0;
    let sclx = 1;
    let scly = 1;

    const facing = (rot: number): Building | null => this.nearbyRot(rot);
    const front = facing(rotation);
    const back = facing(rotation + 2);

    const outputs = (b: Building | null): boolean => b !== null && b.block!.outputsItems();
    const looks = (b: Building | null): boolean => b !== null && b.block!.hasItems && (b.block!.rotate ? b.relativeTo(this) === ((rotation + 2) % 4) : true);

    if (outputs(front) || (looks(front) && front !== null && this.relativeTo(front) === ((rotation + 2) % 4))) {
      // forward is connected: straight
      blendbits = 0;
    }
    if (back !== null && this.relativeTo(back) === rotation && (outputs(back) || back.block!.hasItems)) {
      blendbits = blendbits === 0 ? 1 : 2; // corner or cross
    }
    // side input makes it a side-blend (scale flip)
    const left = facing(rotation + 1);
    const right = facing(rotation + 3);
    const side = (b: Building | null, dir: number): boolean => b !== null && (outputs(b) || b.block!.hasItems) && this.relativeTo(b) === dir;
    if (side(left, rotation + 1) || side(right, rotation + 3)) {
      if (blendbits === 0) {
        blendbits = 3;
        sclx = -1;
      }
    }
    return [blendbits, sclx, scly, blending];
  }

  draw(): void {
    if (!canDraw()) return;
    const frame = this.enabled && this.clogHeat <= 0.5 ? Math.trunc(((Time.time * this.speed * 8 * this.timeScaleValue() * this.efficiency) % 4 + 4) % 4) : 0;

    const region = findRegion(`${this.block.name}-${this.blendbits}-${frame}`);
    if (region !== null) {
      Draw.rect(region, this.x, this.y, tilesize * this.blendsclx, tilesize * this.blendscly, this.rotation * 90);
    }

    // draw the items on top (Java ConveyorBuild.draw: Tmp.v1.trns(rot*90, tilesize, 0),
    // Tmp.v2.trns(rot*90, -tilesize/2, xs[i]*tilesize/2) — Vec2.trns rotates the
    // (x, y) vector: v = (x·cos − y·sin, x·sin + y·cos))
    for (let i = 0; i < this.len; i++) {
      const item = this.ids[i];
      if (item === null) continue;
      const a = (this.rotation * 90 * Math.PI) / 180;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const v1x = ca * tilesize;
      const v1y = sa * tilesize;
      const v2x = (-tilesize / 2) * ca - (this.xs[i] * (tilesize / 2)) * sa;
      const v2y = (-tilesize / 2) * sa + (this.xs[i] * (tilesize / 2)) * ca;
      const ix = this.x + v1x * this.ys[i] + v2x;
      const iy = this.y + v1y * this.ys[i] + v2y;
      const itemRegion = findRegion(item.name);
      if (itemRegion !== null) Draw.rect(itemRegion, ix, iy, itemSize, itemSize);
    }
  }

  shouldAmbientSound(): boolean {
    return this.clogHeat <= 0.5;
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.i(this.len);

    for (let i = 0; i < this.len; i++) {
      const id = this.ids[i];
      write.s(id !== null ? id.id : -1);
      write.b(Math.trunc(this.xs[i] * 127) & 0xff);
      write.b((Math.trunc(this.ys[i] * 255) - 128) & 0xff);
    }
  }

  read(read: Reads, revision: number): void {
    const amount = read.i();
    this.len = Math.min(amount, conveyorCapacity);

    for (let i = 0; i < amount; i++) {
      let id: number;
      let x: number;
      let y: number;

      if (revision === 0) {
        const val = read.i();
        const sb = (v: number): number => (v > 127 ? v - 256 : v); // signed byte
        id = (val >> 24) & 0xff;
        x = sb((val >> 16) & 0xff) / 127;
        y = (sb((val >> 8) & 0xff) + 128) / 255;
      } else {
        // our Reads.b() is unsigned; Java reads signed bytes.
        const sb = (v: number): number => (v > 127 ? v - 256 : v);
        id = read.s();
        x = sb(read.b()) / 127;
        y = (sb(read.b()) + 128) / 255;
      }

      if (i < this.len) {
        this.ids[i] = content.get<Item>(ContentType.item, id) ?? null;
        this.xs[i] = x;
        this.ys[i] = y;
      }
    }

    // rebuild module totals from positions
    if (this.items !== null) {
      this.items.clear();
      for (let i = 0; i < this.len; i++) {
        if (this.ids[i] !== null) this.items.add(this.ids[i]!, 1);
      }
    }
  }
}

/** small local rotation-vector helpers (avoid importing full Angles here) */
function trnsX(angle: number, len: number): number {
  return Math.cos((angle * Math.PI) / 180) * len;
}
function trnsY(angle: number, len: number): number {
  return Math.sin((angle * Math.PI) / 180) * len;
}

// ===========================================================================
// Router (also distributor + duct-router basic behavior)
// ===========================================================================

/** Java `block instanceof Router` — only router/distributor are Router
 * instances (duct-router is its own Block family in Java and neither a Router
 * nor instantTransfer, so routers pass into it instantly). */
const routerFamilyNames = new Set(['router', 'distributor']);

export class RouterBuild extends BehaviorBuild {
  lastItem: Item | null = null;
  lastInput: Tile | null = null;
  time = 0;

  get speed(): number {
    return st<RouterStats>(this.block).speed ?? 8;
  }

  updateTile(): void {
    if (this.lastItem === null && this.items!.any()) {
      this.lastItem = this.items!.first();
    }

    if (this.lastItem !== null) {
      this.time += (1 / this.speed) * this.delta();
      const target = this.getTileTarget(this.lastItem, this.lastInput, false);

      // Java: pass instantly unless the target is another Router (router,
      // distributor, duct-router) or an instantTransfer block (sorter/gate);
      // router->router chains wait for `time >= 1` (1/speed ticks).
      if (target !== null && (this.time >= 1 || !(routerFamilyNames.has(target.block!.name) || target.block!.instantTransfer))) {
        this.getTileTarget(this.lastItem, this.lastInput, true);
        target.handleItem(this, this.lastItem);
        this.items!.remove(this.lastItem, 1);
        this.lastItem = null;
      }
    }
  }

  acceptStack(_item: Item, _amount: number, _source: unknown): number {
    return 0;
  }

  acceptItem(source: Building, _item: Item): boolean {
    void _item;
    return this.team === source.team && this.lastItem === null && this.items!.total === 0;
  }

  handleItem(source: Building, item: Item): void {
    this.items!.add(item, 1);
    this.lastItem = item;
    this.time = 0;
    this.lastInput = source.tile;
    this.noSleep();
  }

  removeStack(item: Item, amount: number): number {
    const result = super.removeStack(item, amount);
    if (result !== 0 && item === this.lastItem) {
      this.lastItem = null;
    }
    return result;
  }

  getTileTarget(item: Item, from: Tile | null, set: boolean): Building | null {
    const counter = this.rotation;
    for (let i = 0; i < this.proximity.length; i++) {
      const other = this.proximity[(i + counter) % this.proximity.length];
      if (set) this.rotation = (this.rotation + 1) % this.proximity.length;
      if (from !== null && other.tile === from && from.block.name === 'overflow-gate') continue;
      if (other.acceptItem(this, item)) {
        return other;
      }
    }
    return null;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.lastItem !== null) {
      const r = findRegion(this.lastItem.name);
      if (r !== null) Draw.rect(r, this.x, this.y, itemSize, itemSize);
    }
  }
}

// ===========================================================================
// Junction
// ===========================================================================

/** world/DirectionalItemBuffer — port (BufferItem packs item id + Time.time). */
export class DirectionalItemBuffer {
  buffers: { id: number; time: number }[][] = [[], [], [], []];
  indexes: number[] = [0, 0, 0, 0];

  constructor(public capacity: number) {}

  accepts(buffer: number): boolean {
    // Java: buffers are pre-sized to `capacity` (long[capacity]), so this is
    // purely "items in this direction < capacity" — NOT the live array length
    // (the port stores a compact queue, which shrinks on remove()).
    return this.indexes[buffer] < this.capacity;
  }

  accept(buffer: number, item: Item): void {
    if (!this.accepts(buffer)) return;
    this.buffers[buffer][this.indexes[buffer]++] = { id: item.id, time: Time.time };
  }

  poll(buffer: number, speed: number): Item | null {
    if (this.indexes[buffer] > 0) {
      const l = this.buffers[buffer][0];
      if (Time.time >= l.time + speed || Time.time < l.time) {
        return content.get<Item>(ContentType.item, l.id) ?? null;
      }
    }
    return null;
  }

  remove(buffer: number): void {
    this.buffers[buffer].shift();
    this.indexes[buffer]--;
  }

  write(write: Writes): void {
    // Java DirectionalItemBuffer.write: per direction b(index), b(capacity),
    // then `capacity` packed 8-byte BufferItem longs (dead slots included).
    for (let i = 0; i < 4; i++) {
      write.b(this.indexes[i]);
      write.b(this.capacity);
      for (let j = 0; j < this.capacity; j++) {
        const l = this.buffers[i][j];
        write.l(l ? packBufferItem(l.id, l.time) : 0n);
      }
    }
  }

  read(read: Reads, legacy: boolean): void {
    for (let i = 0; i < 4; i++) {
      this.buffers[i] = [];
      this.indexes[i] = read.b();
      const length = read.b();
      for (let j = 0; j < length; j++) {
        const value = read.l();
        let id: number;
        let time: number;
        if (legacy) {
          // BufferItemLegacy: byte item [0..8), float time [8..40) — convert to new format.
          id = Number(value & 0xffn);
          time = bitsFloat(Number((value >> 8n) & 0xffffffffn));
        } else {
          const e = unpackBufferItem(value);
          id = e.id;
          time = e.time;
        }
        if (j < this.capacity) this.buffers[i].push({ id, time });
      }
    }
  }
}

export class JunctionBuild extends BehaviorBuild {
  /** Java: new DirectionalItemBuffer(capacity) — sized from the block stat
   * (junction: 6 per side); created lazily since `block` is unset during
   * field initialization. */
  protected _buffer: DirectionalItemBuffer | null = null;

  get buffer(): DirectionalItemBuffer {
    if (this._buffer === null) this._buffer = new DirectionalItemBuffer(this.capacity);
    return this._buffer;
  }

  get speed(): number {
    return st<JunctionStats>(this.block).speed ?? 26;
  }

  get capacity(): number {
    return st<JunctionStats>(this.block).capacity ?? 6;
  }

  updateTile(): void {
    for (let i = 0; i < 4; i++) {
      if (this.buffer.indexes[i] > 0) {
        if (this.buffer.indexes[i] > this.capacity) this.buffer.indexes[i] = this.capacity;
        const l = this.buffer.buffers[i][0];
        const time = l.time;

        if (Time.time >= time + this.speed / this.timeScaleValue() || Time.time < time) {
          const item = content.get<Item>(ContentType.item, l.id);
          const dest = this.nearbyRot(i);

          // skip blocks that don't want the item, keep waiting until they do
          if (item == null || dest === null || !dest.acceptItem(this, item) || dest.team !== this.team) {
            continue;
          }

          dest.handleItem(this, item);
          this.buffer.buffers[i].shift();
          this.buffer.indexes[i]--;
        }
      }
    }
  }

  acceptStack(_item: Item, _amount: number, _source: unknown): number {
    return 0;
  }

  handleItem(source: Building, item: Item): void {
    // Java: int relative = source.relativeTo(tile) — direction of travel from
    // the source into the junction; the item continues out the same side.
    const relative = source.relativeTo(this);
    this.buffer.accept(relative, item);
  }

  acceptItem(source: Building, _item: Item): boolean {
    void _item;
    // Java: source.relativeTo(tile) — the direction of travel THROUGH the
    // junction (from the source toward this tile), so buffer[rel] exits on
    // the far side. this.relativeTo(source) would be the reverse direction.
    const relative = source.relativeTo(this);

    if (relative === -1 || !this.buffer.accepts(relative)) return false;
    const to = this.nearbyRot(relative);
    return to !== null && to.team === this.team;
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    this.buffer.write(write);
  }

  read(read: Reads, revision: number): void {
    this.buffer.read(read, revision === 0);
  }
}

// ===========================================================================
// Sorter (invert flag distinguishes inverted-sorter)
// ===========================================================================

export class SorterBuild extends BehaviorBuild {
  sortItem: Item | null = null;

  get invert(): boolean {
    return st<{ invert?: boolean }>(this.block).invert === true;
  }

  acceptItem(source: Building, item: Item): boolean {
    const to = this.getTileTarget(item, source, false);
    return to !== null && to.acceptItem(this, item) && to.team === this.team;
  }

  handleItem(source: Building, item: Item): void {
    this.getTileTarget(item, source, true)!.handleItem(this, item);
  }

  isSame(other: Building | null): boolean {
    return other !== null && other.block!.name.includes('sorter');
  }

  getTileTarget(item: Item, source: Building, flip: boolean): Building | null {
    const dir = source.relativeTo(this);
    if (dir === -1) return null;
    let to: Building | null;

    if ((item === this.sortItem) !== this.invert === this.enabled) {
      // prevent 3-chains
      if (this.isSame(source) && this.isSame(this.nearbyRot(dir))) {
        return null;
      }
      to = this.nearbyRot(dir);
    } else {
      const a = this.nearbyRot(Mathf.mod(dir - 1, 4));
      const b = this.nearbyRot(Mathf.mod(dir + 1, 4));
      const ac = a !== null && !this.isSame(a) && this.instantTransferOf(a) && a.acceptItem(this, item);
      const bc = b !== null && !this.isSame(b) && this.instantTransferOf(b) && b.acceptItem(this, item);

      if (ac && !bc) {
        to = a;
      } else if (bc && !ac) {
        to = b;
      } else if (!bc) {
        return null;
      } else {
        to = (this.rotation & (1 << dir)) === 0 ? a : b;
        if (flip) this.rotation ^= 1 << dir;
      }
    }

    return to;
  }

  /** Sorter/overflow-gate instantTransfer check (block flag on our side: name heuristics). */
  protected instantTransferOf(_other: Building): boolean {
    // Java: other.block.instantTransfer (sorters + gates); keep true to allow flow
    return true;
  }

  config(): Item | null {
    return this.sortItem;
  }

  draw(): void {
    if (!canDraw()) return;
    if (this.sortItem === null) {
      const cross = findRegion('cross-full');
      if (cross !== null) Draw.rect(cross, this.x, this.y);
    } else {
      Draw.color(this.sortItem.color);
      Fill.square(this.x, this.y, tilesize / 2 - 0.00001);
      Draw.color();
      const r = findRegion(this.sortItem.name);
      if (r !== null) Draw.rect(r, this.x, this.y, itemSize, itemSize);
    }
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
  }

  version(): number {
    return 2;
  }

  write(write: Writes): void {
    write.s(this.sortItem === null ? -1 : this.sortItem.id);
  }

  read(read: Reads, revision: number): void {
    const id = read.s();
    this.sortItem = id === -1 ? null : content.get<Item>(ContentType.item, id) ?? null;
    if (revision === 1) {
      // Java: new DirectionalItemBuffer(20).read(read) — NOT the legacy variant.
      new DirectionalItemBuffer(20).read(read, false);
    }
  }
}

// ===========================================================================
// OverflowGate / UnderflowGate (invert flag)
// ===========================================================================

export class OverflowGateBuild extends BehaviorBuild {
  get invert(): boolean {
    return st<{ invert?: boolean }>(this.block).invert === true;
  }

  acceptItem(source: Building, item: Item): boolean {
    const to = this.getTileTarget(item, source, false);
    return to !== null && to.acceptItem(this, item) && to.team === this.team;
  }

  handleItem(source: Building, item: Item): void {
    const target = this.getTileTarget(item, source, true);
    if (target !== null) target.handleItem(this, item);
  }

  getTileTarget(item: Item, src: Building, flip: boolean): Building | null {
    const from = this.relativeToEdge(src.tile!);
    if (from === -1) return null;
    let to = this.nearbyRot((from + 2) % 4);
    const fromInst = this.instantTransferOf(src);
    const canForward = to !== null && to.team === this.team && !fromInst && to.acceptItem(this, item);
    const inv = this.invert === this.enabled;

    if (!canForward || inv) {
      const a = this.nearbyRot(Mathf.mod(from - 1, 4));
      const b = this.nearbyRot(Mathf.mod(from + 1, 4));
      const ac = a !== null && !fromInst && a.team === this.team && a.acceptItem(this, item);
      const bc = b !== null && !fromInst && b.team === this.team && b.acceptItem(this, item);

      if (!ac && !bc) {
        return inv && canForward ? to : null;
      }

      if (ac && !bc) {
        to = a;
      } else if (bc && !ac) {
        to = b;
      } else {
        to = (this.rotation & (1 << from)) === 0 ? a : b;
        if (flip) this.rotation ^= 1 << from;
      }
    }

    return to;
  }

  protected instantTransferOf(_other: Building): boolean {
    return false;
  }

  version(): number {
    return 4;
  }

  read(read: Reads, revision: number): void {
    if (revision === 1) {
      // Java: new DirectionalItemBuffer(25).read(read) — non-legacy.
      new DirectionalItemBuffer(25).read(read, false);
    } else if (revision === 3) {
      read.i();
    }
    this.items?.clear();
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

// ===========================================================================
// Duct (erekir) — one item in transit at a time
// ===========================================================================

export class DuctBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  current: Item | null = null;
  recDir = 0;
  next: Building | null = null;

  get speed(): number {
    return st<DuctStats>(this.block).speed ?? 5;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();
    this.next = this.front();
  }

  updateTile(): void {
    this.progressv += (this.edelta() / this.speed) * 2;

    if (this.current !== null && this.next !== null) {
      if (this.progressv >= 1 - 1 / this.speed && this.moveForward(this.current)) {
        this.items!.remove(this.current, 1);
        this.current = null;
        this.progressv %= 1 - 1 / this.speed;
      }
    } else {
      this.progressv = 0;
    }

    if (this.current === null && this.items!.total > 0) {
      this.current = this.items!.first();
    }
  }

  acceptItem(source: Building, item: Item): boolean {
    const to = this.next;
    return this.team === source.team && this.items!.total === 0 && to !== null && to.acceptItem(this, item);
  }

  handleItem(source: Building, item: Item): void {
    this.recDir = this.relativeTo(source);
    this.items!.add(item, 1);
    this.current = item;
    this.noSleep();
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y, this.rotdeg());
    if (this.current !== null) {
      const r = findRegion(this.current.name);
      const f = Mathf.clamp((this.progressv + 1) / (2 - 1 / this.speed));
      const fx = this.x + trnsX(this.recDir * 90, tilesize / 2) * (1 - f) + trnsX(this.rotation * 90, tilesize / 2) * f;
      const fy = this.y + trnsY(this.recDir * 90, tilesize / 2) * (1 - f) + trnsY(this.rotation * 90, tilesize / 2) * f;
      if (r !== null) Draw.rect(r, fx, fy, itemSize, itemSize);
    }
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    // Java DuctBuild.write: only recDir persists (progress/current are runtime).
    write.b(this.recDir);
  }

  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      this.recDir = read.b();
    }
    this.current = this.items != null && this.items.total > 0 ? this.items.first() : null;
  }
}

// ===========================================================================
// DirectionBridge (duct-bridge) — persists NOTHING beyond the base
// ===========================================================================

/**
 * mindustry DirectionBridge.DirectionBridgeBuild — Java overrides neither
 * write nor read; the building chunk is exactly the base data. The link is
 * found dynamically each update by scanning forward in the rotation direction.
 */
export class DirectionBridgeBuild extends BehaviorBuild {
  /** incoming bridges per direction (Java DirectionBridgeBuild.occupied). */
  occupied: (DirectionBridgeBuild | null)[] = [null, null, null, null];
  lastLink: DirectionBridgeBuild | null = null;
  /** Java DuctBridgeBuild.progress (runtime only, not persisted). */
  progressv = 0;

  get range(): number {
    return st<DuctBridgeStats>(this.block).range ?? 4;
  }

  get ductSpeed(): number {
    return st<DuctBridgeStats>(this.block).speed ?? 5;
  }

  /** Java DirectionBridgeBuild.findLink — first bridge in the facing direction. */
  findLink(): DirectionBridgeBuild | null {
    for (let i = 1; i <= this.range; i++) {
      const other = this.tile!.nearby(Geometry.d4xi(this.rotation) * i, Geometry.d4yi(this.rotation) * i);
      if (
        other !== null && other.build instanceof DirectionBridgeBuild &&
        other.build.block === this.block && other.build.team === this.team
      ) {
        return other.build;
      }
    }
    return null;
  }

  updateTile(): void {
    const link = (this.lastLink = this.findLink());
    if (link !== null) {
      link.occupied[this.rotation % 4] = this;
      if (this.items!.any() && link.items!.total < link.block.itemCapacity) {
        this.progressv += this.edelta();
        while (this.progressv > this.ductSpeed) {
          const next = this.items!.take();
          if (next !== null && link.items!.total < link.block.itemCapacity) {
            link.handleItem(this, next);
          }
          this.progressv -= this.ductSpeed;
        }
      }
    }

    if (link === null && this.items!.any()) {
      const next = this.items!.first();
      if (next !== null && this.moveForward(next)) {
        this.items!.remove(next, 1);
      }
    }

    for (let i = 0; i < 4; i++) {
      const occ = this.occupied[i];
      if (occ === null || occ.rotation !== i || !occ.isValid() || occ.lastLink !== this) {
        this.occupied[i] = null;
      }
    }
  }

  acceptItem(source: Building, item: Item): boolean {
    void item;
    return this.team === source.team && this.items!.total < this.block.itemCapacity;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const dir = findRegion(`${this.block.name}-dir`);
    if (dir !== null) Draw.rect(dir, this.x, this.y, this.rotdeg());
  }
}

/** DuctBridge.java fields (duct-bridge). */
export interface DuctBridgeStats {
  /** DirectionBridge.range (Java default 4). */
  range?: number;
  /** DuctBridge.speed — ticks per item (Java default 5; Blocks.java sets 4). */
  speed?: number;
}

// ===========================================================================
// ItemBridge (item-bridge, phase-conveyor)
// ===========================================================================

export class ItemBridgeBuild extends BehaviorBuild {
  link = -1;
  incoming: number[] = [];
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  time = -8;
  timeSpeed = 0;
  wasMoved = false;
  moved = false;
  hadValidLink = false;
  transportCounter = 0;

  get range(): number {
    return st<ItemBridgeStats>(this.block).range ?? 0;
  }

  get transportTime(): number {
    return st<ItemBridgeStats>(this.block).transportTime ?? 0;
  }

  pickedUp(): void {
    this.link = -1;
  }

  playerPlaced(_config: unknown): void {
    const link = this.findLink(this.tile!.x, this.tile!.y);
    if (this.linkValid(this.tile, link) && this.link !== link!.pos() && !this.proximity.includes(link!.build!)) {
      (link!.build as ItemBridgeBuild).configure(this.tile!.pos());
    }
  }

  /** Java ItemBridge.findLink — scans outward in 4 directions. */
  findLink(x: number, y: number): Tile | null {
    const tile = world.tile(x, y);
    if (tile !== null) {
      for (let i = 0; i < 4; i++) {
        const d = [1, 0, -1, 0][i];
        const dy = [0, 1, 0, -1][i];
        for (let j = 1; j <= this.range; j++) {
          const other = world.tile(x + d * j, y + dy * j);
          if (this.linkValid(tile, other)) return other;
        }
      }
    }
    return null;
  }

  linkValid(tile: Tile | null, other: Tile | null, checkDouble = true): boolean {
    if (other === null || tile === null || !this.positionsValid(tile.x, tile.y, other.x, other.y)) return false;

    return (
      (other.block === tile.block && tile.block === this.block) &&
      (other.team() === tile.team() || tile.block !== this.block) &&
      (!checkDouble || (other.build as ItemBridgeBuild).link !== tile.pos())
    );
  }

  positionsValid(x1: number, y1: number, x2: number, y2: number): boolean {
    // same block, straight line, within range
    if (Math.abs(x1 - x2) > this.range || Math.abs(y1 - y2) > this.range) return false;
    return x1 === x2 || y1 === y2;
  }

  checkIncoming(): void {
    let idx = 0;
    while (idx < this.incoming.length) {
      const i = this.incoming[idx];
      const other = world.tile(i);
      if (
        !this.linkValid(this.tile, other, false) ||
        other!.build === null ||
        !(other!.build instanceof ItemBridgeBuild) ||
        (other!.build as ItemBridgeBuild).link !== this.tile!.pos()
      ) {
        this.incoming.splice(idx, 1);
        idx--;
      }
      idx++;
    }
  }

  updateTile(): void {
    if (this.timer(Timers.checkMoved, 30)) {
      this.wasMoved = this.moved;
      this.moved = false;
    }

    // smooth out animation, so it doesn't stop/start immediately
    this.timeSpeed = approachDelta(this.timeSpeed, this.wasMoved ? 1 : 0, 1 / 60);

    this.time += this.timeSpeed * this.delta();

    this.checkIncoming();

    const other = world.tile(this.link);
    this.hadValidLink = this.linkValid(this.tile, other);

    if (!this.hadValidLink) {
      this.doDump();
      this.warmupv = 0;
    } else {
      const inc = (other!.build as ItemBridgeBuild).incoming;
      const pos = this.tile.pos();
      if (!inc.includes(pos)) {
        inc.push(pos);
      }

      this.warmupv = approachDelta(this.warmupv, this.efficiency, 1 / 30);
      this.updateTransport(other!.build!);
    }
  }

  /** Java ItemBridgeBuild.warmup() override. */
  warmup(): number {
    return this.warmupv;
  }

  doDump(): void {
    // allow dumping multiple times per frame
    this.dumpAccumulate();
  }

  updateTransport(other: Building): void {
    this.transportCounter += this.edelta();
    while (this.transportCounter >= this.transportTime) {
      const item = this.items!.take();
      if (item !== null && other.acceptItem(this, item)) {
        other.handleItem(this, item);
        this.moved = true;
      } else if (item !== null) {
        this.items!.add(item, 1);
      }
      this.transportCounter -= this.transportTime;
    }
  }

  acceptItem(source: Building, _item: Item): boolean {
    void _item;
    return this.block.hasItems && this.team === source.team && this.items!.total < this.block.itemCapacity && this.checkAccept(source, world.tile(this.link));
  }

  canDumpLiquid(to: Building, _liquid: Liquid): boolean {
    void _liquid;
    return this.checkDump(to);
  }

  protected checkAccept(source: Building, link: Tile | null): boolean {
    if (this.tile === null || this.linked(source)) return true;

    if (this.linkValid(this.tile, link)) {
      const rel = this.relativeTo(link!.x, link!.y);
      const facing = Edges.getFacingEdge(source.block!, source.tile!.x, source.tile!.y, this.tile!);
      const rel2 = facing === null ? -1 : this.relativeTo(facing.x, facing.y);

      return rel !== rel2;
    }

    return false;
  }

  protected linked(source: Building): boolean {
    return source instanceof ItemBridgeBuild && this.linkValid(source.tile, this.tile) && source.link === this.pos();
  }

  canDump(to: Building, _item: Item): boolean {
    void _item;
    return this.checkDump(to);
  }

  protected checkDump(to: Building): boolean {
    const other = world.tile(this.link);
    if (!this.linkValid(this.tile, other)) {
      const edge = Edges.getFacingEdge(to.block!, to.tile!.x, to.tile!.y, this.tile!);
      const i = this.relativeTo(edge.x, edge.y);

      for (let j = 0; j < this.incoming.length; j++) {
        const v = this.incoming[j];
        if (this.relativeTo(Point2.x(v), Point2.y(v)) === i) {
          return false;
        }
      }
    }
    return true;
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const other = world.tile(this.link);
    if (!this.linkValid(this.tile, other)) return;

    const end = findRegion(`${this.block.name}-end`);
    const i = this.relativeTo(other!.x, other!.y);
    if (end !== null) {
      Draw.rect(end, this.x, this.y, i * 90 + 90);
      Draw.rect(end, other!.drawx(), other!.drawy(), i * 90 + 270);
    }
    Lines.stroke(1);
    Lines.line(this.x, this.y, other!.worldx(), other!.worldy());
    const arrow = findRegion('bridge-arrow');
    if (arrow !== null) {
      Draw.rect(arrow, (this.x + other!.worldx()) / 2, (this.y + other!.worldy()) / 2, i * 90);
    }
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    // Java ItemBridgeBuild.write: link, warmup, incoming list, moved flag.
    // time/timeSpeed/transportCounter are runtime-only and never persist.
    write.i(this.link);
    write.f(this.warmupv);
    write.b(this.incoming.length);
    for (const pos of this.incoming) {
      write.i(pos);
    }
    write.bool(this.wasMoved || this.moved);
  }

  read(read: Reads, revision: number): void {
    this.link = read.i();
    this.warmupv = read.f();
    const amount = read.b();
    this.incoming.length = 0;
    for (let i = 0; i < amount; i++) {
      this.incoming.push(read.i());
    }
    if (revision >= 1) {
      const moved = read.bool();
      this.wasMoved = moved;
      this.moved = moved;
    }
  }
}

// ===========================================================================
// world/ItemBuffer + BufferedItemBridge (bridge-conveyor)
// ===========================================================================

/** mindustry.world.ItemBuffer — TimeItem-packed FIFO for buffered bridges. */
export class ItemBuffer {
  buffer: { data: number; id: number; time: number }[] = [];
  index = 0;

  constructor(public capacity: number) {}

  accepts(): boolean {
    return this.index < this.capacity;
  }

  accept(item: Item, data = -1): void {
    this.buffer[this.index++] = { data, id: item.id, time: Time.time };
  }

  poll(speed: number): Item | null {
    if (this.index > 0) {
      const l = this.buffer[0];
      if (Time.time >= l.time + speed || Time.time < l.time) {
        return content.get<Item>(ContentType.item, l.id) ?? null;
      }
    }
    return null;
  }

  remove(): void {
    this.buffer.shift();
    this.index--;
  }

  write(write: Writes): void {
    // Java ItemBuffer.write: b(index), b(capacity), then ALL capacity entries
    // (dead slots carry stale values; we write zeros — readers ignore them).
    write.b(this.index);
    write.b(this.capacity);
    for (let i = 0; i < this.capacity; i++) {
      const e = this.buffer[i];
      write.l(e ? packTimeItem(e.data, e.id, e.time) : 0n);
    }
  }

  read(read: Reads): void {
    this.index = read.b();
    const length = read.b();
    this.buffer = [];
    for (let i = 0; i < length; i++) {
      const value = read.l();
      if (i < this.capacity) {
        this.buffer.push(unpackTimeItem(value));
      }
    }
    this.index = Math.min(this.index, length - 1);
  }
}

/**
 * BufferedItemBridge.BufferedItemBridgeBuild (bridge-conveyor) — ItemBridge
 * fields plus an ItemBuffer of `bufferCapacity` (50) TimeItem entries.
 */
export class BufferedItemBridgeBuild extends ItemBridgeBuild {
  buffer = new ItemBuffer(50);

  updateTransport(other: Building): void {
    if (this.buffer.accepts() && this.items!.total > 0) {
      this.buffer.accept(this.items!.take()!);
    }

    const item = this.buffer.poll(40 / this.timeScaleValue());
    if (this.timer(Timers.dump, 4 / this.timeScaleValue()) && item !== null && other.acceptItem(this, item)) {
      this.moved = true;
      other.handleItem(this, item);
      this.buffer.remove();
    }
  }

  doDump(): void {
    this.dump();
  }

  write(write: Writes): void {
    super.write(write);
    this.buffer.write(write);
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.buffer.read(read);
  }
}

// ===========================================================================
// DuctRouter (duct-router) — sorter-config router, persists sortItem
// ===========================================================================

/** mindustry DuctRouter.DuctRouterBuild — version 1, s(sortItem). */
export class DuctRouterBuild extends RouterBuild {
  sortItem: Item | null = null;

  config(): Item | null {
    return this.sortItem;
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.s(this.sortItem === null ? -1 : this.sortItem.id);
  }

  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      const id = read.s();
      this.sortItem = id === -1 ? null : content.get<Item>(ContentType.item, id) ?? null;
    }
  }
}

// ===========================================================================
// DuctJunction (duct-junction) — per-direction pass-through timers
// ===========================================================================

/**
 * mindustry DuctJunction.DuctJunctionBuild — 4× (f time, s item id).
 *
 * NOTE: Java v159.7 never registers a duct-junction block (Blocks.java has no
 * DuctJunction instantiation; Duct.junctionReplacement is commented out), so
 * this class is intentionally UNATTACHED — it is kept 1:1 for the wave that
 * eventually ports a mod/legacy save format that references it.
 */
export class DuctJunctionBuild extends BehaviorBuild {
  times: number[] = [0, 0, 0, 0];
  itemdata: (Item | null)[] = [null, null, null, null];

  /** Java DuctJunction.speed = 5f; init() sets itemCapacity = 4. */
  get speed(): number {
    return st<{ speed?: number }>(this.block).speed ?? 5;
  }

  updateTile(): void {
    // Java: float inc = edelta() / speed * 2f;
    const inc = (this.edelta() / this.speed) * 2;

    for (let i = 0; i < 4; i++) {
      const item = this.itemdata[i];
      if (item !== null) {
        this.times[i] += inc;
        if (this.times[i] >= 1 - 1 / this.speed) {
          const next = this.nearbyRot(i);

          if (next !== null && next.team === this.team && next.acceptItem(this, item)) {
            next.handleItem(this, item);
            this.itemdata[i] = null;
            this.items!.remove(item, 1);
            this.times[i] %= 1 - 1 / this.speed;
          }
        }
      } else {
        this.times[i] = 0;
      }
    }
  }

  handleItem(source: Building, item: Item): void {
    const relative = source.relativeTo(this);
    if (relative === -1) return;
    this.itemdata[relative] = item;
    this.times[relative] = -1;
    this.items!.add(item, 1);
  }

  acceptItem(source: Building, _item: Item): boolean {
    void _item;
    const relative = source.relativeTo(this);

    if (relative === -1 || this.itemdata[relative] !== null) return false;
    const to = this.nearbyRot(relative);
    return to !== null && to.team === this.team;
  }

  acceptStack(_item: Item, _amount: number, _source: unknown): number {
    return 0;
  }

  removeStack(item: Item, amount: number): number {
    let removed = 0;
    for (let i = 0; i < 4 && amount > 0; i++) {
      if (this.itemdata[i] === item) {
        amount--;
        removed++;
        this.itemdata[i] = null;
        this.items!.remove(item, 1);
      }
    }
    return removed;
  }

  write(write: Writes): void {
    // Java: 4× (write.f(times[i]), TypeIO.writeItem(write, itemdata[i])) — s(id|-1).
    for (let i = 0; i < 4; i++) {
      write.f(this.times[i]);
      write.s(this.itemdata[i] === null ? -1 : this.itemdata[i]!.id);
    }
  }

  read(read: Reads, _revision: number): void {
    for (let i = 0; i < 4; i++) {
      this.times[i] = read.f();
      const id = read.s();
      this.itemdata[i] = id === -1 ? null : content.get<Item>(ContentType.item, id) ?? null;
    }
  }
}

// ===========================================================================
// DirectionalUnloader (duct-unloader) — forward-only unloader
// ===========================================================================

/** mindustry DirectionalUnloader.DirectionalUnloaderBuild — s(item), s(offset). */
export class DirectionalUnloaderBuild extends BehaviorBuild {
  unloadItem: Item | null = null;
  /** rotates through same-item targets (persisted). */
  offset = 0;

  get speed(): number {
    return st<{ speed?: number }>(this.block).speed ?? 1;
  }

  config(): Item | null {
    return this.unloadItem;
  }

  write(write: Writes): void {
    write.s(this.unloadItem === null ? -1 : this.unloadItem.id);
    write.s(this.offset);
  }

  read(read: Reads, _revision: number): void {
    const id = read.s();
    this.unloadItem = id === -1 ? null : content.get<Item>(ContentType.item, id) ?? null;
    this.offset = read.s();
  }
}

// ===========================================================================
// Liquid transport: LiquidBlock / Conduit / LiquidRouter / LiquidJunction
// ===========================================================================

/** LiquidBlock.LiquidBuild — dumps current liquid to proximity. */
export class LiquidBlockBuild extends BehaviorBuild {
  updateTile(): void {
    if (this.liquids!.currentAmount() > 0.001) {
      this.dumpLiquid(this.liquids!.current());
    }
  }
}

/** Conduit.ConduitBuild — forwards current liquid to the facing tile. */
export class ConduitBuild extends LiquidBlockBuild {
  smoothLiquid = 0;

  get leaks(): boolean {
    return st<LiquidConduitStats>(this.block).leaks !== false;
  }

  updateTile(): void {
    const leaks = this.leaks && !this.nextLiquidSolid();
    this.moveLiquidForward(leaks, this.liquids!.current());
    this.smoothLiquid = lerpD(this.smoothLiquid, this.liquids!.currentAmount() > 0.001 ? 1 : 0, 0.08);
  }

  protected nextLiquidSolid(): boolean {
    const next = this.tile!.nearbyRot(this.rotation);
    return next !== null && next.block.hasLiquids;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y, this.rotdeg());
  }
}

/** LiquidRouter / liquid containers — dumps all directions (liquid router). */
export class LiquidRouterBuild extends LiquidBlockBuild {
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

/** LiquidJunction — routes liquid from side to the opposite side. */
export class LiquidJunctionBuild extends BehaviorBuild {
  acceptLiquid(source: Building, liquid: Liquid): boolean {
    const relative = this.relativeTo(source);
    if (relative === -1) return false;
    const to = this.nearbyRot(relative);
    return to !== null && to.team === this.team && to.acceptLiquid(this, liquid);
  }

  handleLiquid(source: Building, liquid: Liquid, amount: number): void {
    const relative = this.relativeTo(source);
    if (relative === -1) return;
    const to = this.nearbyRot(relative);
    if (to !== null) {
      to.handleLiquid(this, liquid, amount);
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

function lerpD(from: number, to: number, frac: number): number {
  return from + (to - from) * Math.min(1, frac * Time.delta);
}

// ===========================================================================
// sandbox source/void blocks
// ===========================================================================

/** ItemSource — infinite configured item supply. */
export class ItemSourceBuild extends BehaviorBuild {
  sourceItem: Item | null = null;

  updateTile(): void {
    if (this.sourceItem !== null) {
      this.items!.set(this.sourceItem, this.block.itemCapacity);
      this.dump(this.sourceItem);
    }
  }

  acceptItem(_source: Building, _item: Item): boolean {
    return false;
  }

  handleItem(_source: Building, _item: Item): void {
    // void
  }

  config(): Item | null {
    return this.sourceItem;
  }

  write(write: Writes): void {
    write.s(this.sourceItem === null ? -1 : this.sourceItem.id);
  }

  read(read: Reads, _revision: number): void {
    const id = read.s();
    this.sourceItem = id === -1 ? null : content.get<Item>(ContentType.item, id) ?? null;
  }
}

/** LiquidSource — infinite configured liquid supply. */
export class LiquidSourceBuild extends BehaviorBuild {
  sourceLiquid: Liquid | null = null;

  updateTile(): void {
    if (this.sourceLiquid !== null) {
      this.liquids!.add(this.sourceLiquid, this.block.liquidCapacity);
      this.dumpLiquid(this.sourceLiquid);
    }
  }

  acceptLiquid(_source: Building, _liquid: Liquid): boolean {
    return false;
  }

  config(): Liquid | null {
    return this.sourceLiquid;
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.s(this.sourceLiquid === null ? -1 : this.sourceLiquid.id);
  }

  read(read: Reads, revision: number): void {
    // Java LiquidSourceBuild.read: revision 0 stored the liquid id as a byte.
    const id = revision === 1 ? read.s() : read.b();
    this.sourceLiquid = id === -1 ? null : content.get<Liquid>(ContentType.liquid, id) ?? null;
  }
}

/** ItemVoid — deletes everything. */
export class ItemVoidBuild extends BehaviorBuild {
  acceptItem(_source: Building, _item: Item): boolean {
    return true;
  }

  handleItem(_source: Building, _item: Item): void {
    // deleted
  }
}

// ===========================================================================
// apply-time helpers exposed for apply.ts
// ===========================================================================

/** Config handler: sorter sortItem. */
export function sorterConfig(build: Building, value: unknown): void {
  const b = build as SorterBuild;
  b.sortItem = value instanceof Object && (value as Item).id !== undefined && (value as Item).contentType === ContentType.item ? (value as Item) : null;
}

/** Config handler: item source. */
export function itemSourceConfig(build: Building, value: unknown): void {
  (build as ItemSourceBuild).sourceItem = (value as Item) ?? null;
}

/** Config handler: liquid source. */
export function liquidSourceConfig(build: Building, value: unknown): void {
  (build as LiquidSourceBuild).sourceLiquid = (value as Liquid) ?? null;
}

/** Bridge config: Point2 relative / Integer absolute. */
export function bridgeConfigPoint(build: Building, value: unknown): void {
  const b = build as ItemBridgeBuild;
  const p = value as Point2;
  b.link = Point2.pack(p.x + b.tileX, p.y + b.tileY);
}

export function bridgeConfigInt(build: Building, value: unknown): void {
  (build as ItemBridgeBuild).link = value as number;
}

/** Effect hooks used by the families above (kept for symmetry). */
export function playBridgeSound(name: string | null | undefined, x: number, y: number, vol = 1, pitch = 1): void {
  playSound(name, x, y, vol, pitch);
}

export function bridgeEffect(name: string | null | undefined, x: number, y: number, rotation = 0, color?: number): void {
  runEffect(name, x, y, rotation, color);
}

/** re-export for apply.ts convenience. */
export { ensureTimers };
