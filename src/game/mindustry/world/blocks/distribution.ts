/**
 * distribution.ts — behavior classes for item/liquid transport blocks
 * (W3-N). Java sources:
 *   world/blocks/distribution/{Conveyor,Router,Junction,Sorter,OverflowGate,
 *   ItemBridge,Duct,DuctRouter,OverflowDuct,DirectionBridge,DuctBridge,
 *   DirectionLiquidBridge}.java
 *   world/blocks/liquid/{LiquidBlock,Conduit,ArmoredConduit,LiquidRouter,
 *   LiquidJunction,LiquidBridge}.java
 *   world/DirectionalItemBuffer.java
 *   world/blocks/Autotiler.java (W11-A2: duct/conduit autotiled rendering)
 *
 * The update/accept/handle logic is ported 1:1; draw() methods issue
 * Draw/Fill/Lines calls guarded by the behavior-bridge (no-op headless, real
 * atlas regions once the renderer wave registers the region provider).
 *
 * W11-A2: ducts/conduits now render 1:1 — Autotiler.buildBlending blendbits,
 * duct-top/bottom-0..4 + conduit-top/bottom-0..4 autotile sprites with sliced
 * half-sprite joins, smoothed fluid frames (rotateRegions), conduit caps,
 * duct-bridge/reinforced-bridge-conduit bridge spans, and liquid-router
 * tiled liquid frames. NOTE: there is no plain "duct"/"conduit" atlas region
 * (vanilla never draws block.region for these families).
 *
 * Stats are read through the structural `*Stats` interfaces — the content
 * wave (blocks-def.ts) populates these fields with the original values.
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Vars } from '@/game/mindustry/core/vars';
import { Building } from '../building';
import type { Block } from '../block';
import { Edges, Geometry, Point2, Tile } from '../tile';
import { world } from '../world';
import type { Item } from '../../type/types';
import { Liquid } from '../../type/types';
import { Layer } from '../../graphics/layer';
// W21-A1: under-z deferral for conduit/duct/conveyor sprites + bridge spans —
// blockrenderer's queueZDraw/flushStaticZ is the port's equivalent of Java's
// single z-sorted batch (Renderer.java L326 Draw.sort(true)); verified no
// import cycle (blockrenderer imports world/block+building only).
import { queueZDraw } from '../../graphics/blockrenderer';
import { renderer } from '../../graphics/renderer';
import { Drawf } from '../../graphics/drawf';
import { Pal } from '../../entities/effects';
import type { Unit } from '../../entities/unit';
import { state } from '@/game/mindustry/core/state';
// W27-C1 (MindustryX patch 0014): the mdtx hiddenItemTransparency slider
// consumer (RenderExt.java L75 SliderPref / L120 init read). settings.ts is a
// data-only leaf module — hud.ts imports it the same way (W27-C4 precedent);
// verified no import cycle (settings.ts imports core/vars only).
import { hiddenItemTransparencyPref } from '@/game/mods/mdtx/settings';
import { drawTiledFrames } from './drawers';
// W19-A2 P1-3: Java DirectionalUnloader.updateTile L97 excludes CoreBuild /
// linked StorageBuild — value import (instanceof); storage.ts does NOT import
// distribution.ts (verified), so no cycle.
import { CoreBuild, StorageBuild } from './storage';
import {
  Timers,
  angleTo,
  approachDelta,
  canDraw,
  ensureTimers,
  findRegion,
  lerpDelta,
  playSound,
  runEffect,
  st,
  BehaviorBuild,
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
  /** Conveyor.pushUnits (Conveyor.java L66, default true) — unitOn gate. */
  pushUnits?: boolean;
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
  /** Duct.armored — armored-duct blends/accept rules (Duct.java L28). */
  armored?: boolean;
}

/** ItemBridge.java fields (L27-38). */
export interface ItemBridgeStats {
  range?: number;
  transportTime?: number;
  arrowOffset?: number;
  fadeIn?: boolean;
  /** ItemBridge.pulse — phase-conduit black/white pulse (L35). */
  pulse?: boolean;
  /** ItemBridge.moveArrows (L34). */
  moveArrows?: boolean;
  /** ItemBridge.arrowSpacing/arrowPeriod/arrowTimeScl/bridgeWidth (L36-38). */
  arrowSpacing?: number;
  arrowPeriod?: number;
  arrowTimeScl?: number;
  bridgeWidth?: number;
  /** ItemBridge.linkSameType (v160.8 ItemBridge.java L35) — false allows
   *  linking with any ItemBridge block regardless of type. Default true. */
  linkSameType?: boolean;
  /** ItemBridge.noAcceptDisabled (v160.8 ItemBridge.java L42) — true stops
   *  accepting items/liquids while disabled (bridge-conduit, phase-conduit).
   *  Default false. */
  noAcceptDisabled?: boolean;
}

/** LiquidBlock/Conduit/LiquidRouter fields. */
export interface LiquidConduitStats {
  /** whether conduit leaks onto non-liquid blocks */
  leaks?: boolean;
  /** Conduit rotate -> forward flow; router dumps all directions */
  isRouter?: boolean;
  /** Conduit.botColor — under-pass tint (Conduit.java L32, default #565656). */
  botColor?: Color;
  /** Conduit.padCorners — pad liquid at corner tiles (Conduit.java L42). */
  padCorners?: boolean;
}

// ===========================================================================
// shared helpers
// ===========================================================================

/** Java Vars.itemSize = 5f (Vars.java L115) — world-unit size for items in transit. */
const itemSize = 5;

/**
 * Memoized atlas lookup for per-frame draw regions (R5-D7 perf): Java preloads
 * every @Load region once at load() time; the port re-built the key string and
 * re-queried the provider on every draw call (6-16 lookups per block per
 * frame). Only successful lookups are cached, so regions registered later
 * (renderer boot) still resolve; misses keep querying exactly as before.
 */
const cachedRegionCache = new Map<string, TextureRegion>();
function cachedRegion(name: string): TextureRegion | null {
  const hit = cachedRegionCache.get(name);
  if (hit !== undefined) return hit;
  const region = findRegion(name);
  if (region !== null) cachedRegionCache.set(name, region);
  return region;
}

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

/**
 * BuildingComp.drawItemSelection (BuildingComp.java L1255-1263) — the item
 * icon row above a selected/hovered block. Shared by Sorter/DuctRouter/
 * DirectionalUnloader drawSelect (Sorter.java L90-93, DuctRouter.java L95-98,
 * DirectionalUnloader.java L139-142); ItemSource/LiquidSource keep their
 * inline copies (W17-A11).
 */
function drawItemSelectionAt(build: Building, item: Item | null): void {
  if (item === null || build.block === null) return;
  const dx = build.x - (build.block.size * tilesize) / 2;
  const dy = build.y + (build.block.size * tilesize) / 2;
  const h = 24 / 4; // iconSmall / 4 — Vars.java L139: iconSmall = 8*3
  const region = findRegion(item.icon());
  if (region === null) return;
  const s = h * (region.width / region.height); // fullIcon.ratio()
  Draw.mixcol(Color.darkGray, 1);
  Draw.rect(region, dx, dy - 1, s, h);
  Draw.reset();
  Draw.rect(region, dx, dy, s, h);
}

/**
 * Drawf.select (Drawf.java L418-424) — the 3px gray + 1px color square
 * outline used by ItemBridge.drawConfigure (ItemBridge.java L270/278).
 */
function drawfSelectLocal(x: number, y: number, radius: number, color: Color): void {
  Lines.stroke(3, Pal.gray);
  Lines.square(x, y, radius + 1);
  Lines.stroke(1, color);
  Lines.square(x, y, radius);
  Draw.reset();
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
    // Java ConveyorBuild.acceptItem (Conveyor.java L353-359)
    const base =
      ((direction === 0 && this.minitem >= itemSpace) || (direction % 2 === 1 && this.minitem > 0.7)) &&
      !(source.block!.rotate && this.next === source);
    if (!base) return false;
    if (this.block.name !== 'armored-conveyor') return true;
    // Java ArmoredConveyorBuild.acceptItem (ArmoredConveyor.java L30-33):
    // super.acceptItem(...) && (source.block instanceof Conveyor ||
    //   Edges.getFacingEdge(source.tile, tile).relativeTo(tile) == rotation)
    // — armored conveyors take side input only from other Conveyor-family blocks.
    return (
      conveyorFamilyNames.has(source.block!.name) ||
      Tile.relativeToCoords(facing.x, facing.y, this.tile!.x, this.tile!.y) === this.rotation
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

    // Java ConveyorBuild.onProximityUpdate (Conveyor.java L212-224) —
    // buildBlending(tile, rotation, null, true); blending = bits[4]
    // (non-square-sprite blend mask), NOT bits[3].
    const bits = this.buildBlending(this.rotation);
    this.blendbits = bits[0];
    this.blendsclx = bits[1];
    this.blendscly = bits[2];
    this.blending = bits[4];

    this.next = this.front();
    this.nextc = this.next instanceof ConveyorBuild && this.next.team === this.team ? this.next : null;
    this.aligned = this.nextc !== null && this.next !== null && this.rotation === this.next.rotation;
  }

  /**
   * Autotiler.buildBlending (Autotiler.java L101-138), world form
   * (directional = null, checkWorld = true) with the Conveyor/ArmoredConveyor
   * blends predicate — [0] connection type, [1] X scale, [2] Y scale,
   * [3] 4-bit blend mask, [4] non-square-sprite blend mask.
   */
  protected buildBlending(rotation: number): number[] {
    const armored = this.block.name === 'armored-conveyor';
    return buildBlending(this.tile!, rotation, (tile, rot, ox, oy, orot, oblock) =>
      conveyorBlends(tile, rot, ox, oy, orot, oblock, armored));
  }

  draw(): void {
    // W21-A1: Java ConveyorBuild.draw (Conveyor.java L144-178) submits every
    // sprite BELOW Layer.block — blends at Layer.blockUnder (L148), the belt
    // body at Layer.block-0.2 (L158) and items at Layer.block-0.1 (L162) — so
    // nothing of a conveyor ever covers a z=30 building sprite in the sorted
    // batch. This port's batch is pass-ordered (no per-sprite sort), so draw()
    // is empty here and the whole belt is queued BELOW the block pass via
    // drawUnderDynamic; blockrenderer's under pre-pass flushes it at the
    // Layer.block-0.09 boundary (before the walls layer and every block),
    // reproducing the Java sorted order 29.5/29.8/29.9 → walls 29.91 → 30.
  }

  /**
   * W21-A1 hook: the under-z portions of Java ConveyorBuild.draw
   * (Conveyor.java L144-178), queued at their exact Java layers.
   */
  drawUnderDynamic(): void {
    queueZDraw(Layer.blockUnder, () => this.drawConveyorBlends());
    queueZDraw(Layer.block - 0.2, () => this.drawConveyorBody());
    queueZDraw(Layer.block - 0.1, () => this.drawConveyorItems());
  }

  /** Java ConveyorBuild.draw frame pick (Conveyor.java L145-147, v160.8 L146). */
  private conveyorFrame(): number {
    // frame = enabled && clogHeat <= 0.5f && !state.rules.editor
    //   ? (int)((Time.time * speed * 8f * timeScale * efficiency) % 4) : 0
    // (v160.8 freezes belt animation in the editor)
    return this.enabled && this.clogHeat <= 0.5 && !state.rules.editor
      ? Math.trunc((Time.time * this.speed * 8 * this.timeScaleValue() * this.efficiency) % 4)
      : 0;
  }

  /** Java Conveyor.java L147-156 — blend slices at Layer.blockUnder. */
  private drawConveyorBlends(): void {
    if (!canDraw()) return;
    const frame = this.conveyorFrame();
    Draw.z(Layer.blockUnder);
    for (let i = 0; i < 4; i++) {
      if ((this.blending & (1 << i)) !== 0) {
        const dir = this.rotation - i;
        const rot = i === 0 ? this.rotation * 90 : dir * 90;
        // sliced(regions[0][frame], i != 0 ? SliceMode.bottom : SliceMode.top)
        const region = sliced(
          cachedRegion(`${this.block.name}-0-${frame}`),
          i !== 0 ? SliceMode.bottom : SliceMode.top,
        );
        if (region !== null) {
          Draw.rect(
            region,
            this.x + Geometry.d4xi(dir) * tilesize * 0.75,
            this.y + Geometry.d4yi(dir) * tilesize * 0.75,
            rot,
          );
        }
      }
    }
  }

  /** Java Conveyor.java L158-160 — belt body at Layer.block-0.2. */
  private drawConveyorBody(): void {
    if (!canDraw()) return;
    const frame = this.conveyorFrame();
    // Draw.z(Layer.block - 0.2f) + the blend-scaled belt body (negative scale
    // flips the sprite, arc Draw.rect semantics).
    Draw.z(Layer.block - 0.2);
    const region = cachedRegion(`${this.block.name}-${this.blendbits}-${frame}`);
    if (region !== null) {
      Draw.rect(region, this.x, this.y, tilesize * this.blendsclx, tilesize * this.blendscly, this.rotation * 90);
    }
  }

  /**
   * Java Conveyor.java L162-177 — belt items at Layer.block-0.1 (29.9), ABOVE
   * every conveyor body (block-0.2, L158) and blend slice (blockUnder, L148),
   * BELOW plain blocks (Layer.block, BlockRenderer.java L721) — the leading
   * half of an item slides under a router's rim at handoff. Reached through
   * W21-A1's drawUnderDynamic queue (blockrenderer's under pre-pass flushes
   * it at the Layer.block-0.09 boundary), so this renders in the Java sorted
   * position even though the port's batch is pass-ordered. W21-A3 owns the
   * item-sprite specifics; verified line-for-line against Conveyor.java
   * (agent-ctx/W21-A3.md verification table).
   */
  private drawConveyorItems(): void {
    if (!canDraw()) return;
    // Tmp.v1.trns(rot*90, tilesize, 0) and Tmp.v2.trns(rot*90, -tilesize/2,
    // xs[i]*tilesize/2): Vec2.trns rotates (x,y) → (x·cos−y·sin, x·sin+y·cos)
    // (Vec2.java L44-46 → set(x,y).rotate(deg), Mathf.cosDeg/sinDeg — the
    // radian conversion below is equivalent).
    // Java draws item.fullIcon; the resolve chain (UnlockableContent.loadIcon,
    // UnlockableContent.java L108-118: item-<name>-full → <name>-full →
    // <name> → item-<name>) ends at 'item-<name>' — the ONLY item world-sprite
    // regions shipped in sprites.aatls (verified for all 21 items) — so
    // Item.icon() === Java fullIcon here. Drawn at itemSize=5 world units
    // (Vars.java L115); explicit w/h bypasses Draw.scl/xscl exactly like arc
    // Draw.rect(region,x,y,w,h) (arc Draw.java L377-379).
    Draw.z(Layer.block - 0.1);
    // Java Conveyor.java L172-175: per-item deterministic Draw.z epsilon
    // (ix/wwidth + iy/wheight) * 0.01 — in Java's sorted batch it orders
    // overlapping items from ADJACENT conveyors by world position. Here the
    // whole loop is one queueZDraw(Layer.block-0.1) entry, so the epsilon
    // cannot drive the queue z: an epsilon up to +0.02 (ix/ww+iy/wheight → 2
    // at the far map corner) would cross the Layer.block-0.09 flush boundary
    // and leak above the walls layer. Determinism is preserved instead by
    // the queue's (z, seq) order = tileview order; the only residual vs Java
    // is the tie-break of two items overlapping on perpendicular belts
    // (documented in agent-ctx/W21-A3.md, residual deviations).
    const layer = Layer.block - 0.1;
    const wwidth = world.unitWidth(), wheight = world.unitHeight(), scaling = 0.01;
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
      // keep draw position deterministic (Conveyor.java L174-175)
      Draw.z(layer + (ix / wwidth + iy / wheight) * scaling);
      const itemRegion = cachedRegion(item.icon());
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

  overwrote(previous: Building[]): void {
    // Java ConveyorBuild.overwrote (Conveyor.java L192-204): upgrading a
    // conveyor (→ titanium/armored) keeps its in-flight items, positions and
    // clog state instead of dropping everything on the floor.
    if (previous.length > 0 && previous[0] instanceof ConveyorBuild) {
      const build = previous[0];
      this.ids = build.ids.slice();
      this.xs = build.xs.slice();
      this.ys = build.ys.slice();
      this.len = build.len;
      this.clogHeat = build.clogHeat;
      this.lastInserted = build.lastInserted;
      this.mid = build.mid;
      this.minitem = build.minitem;
      this.items!.addModule(build.items!);
    }
  }

  unitOn(unit: Unit): void {
    // Java ConveyorBuild.unitOn (Conveyor.java L227-251): push grounded units
    // along the belt. Invoked from the unit update pass (UnitComp.java
    // L816-820) — the port's entities/unit.ts call site is still pending
    // wiring (see the W19-A2 report handover); the body matches Java 1:1.
    const pushUnits = st<ConveyorStats>(this.block).pushUnits !== false;
    if (!pushUnits || this.clogHeat > 0.5 || !this.enabled) return;

    this.noSleep();

    const mspeed = this.speed * tilesize * 55;
    const centerSpeed = 0.1;
    const centerDstScl = 3;
    const tx = Geometry.d4xi(this.rotation), ty = Geometry.d4yi(this.rotation);

    let centerx = 0, centery = 0;

    if (Math.abs(tx) > Math.abs(ty)) {
      centery = Mathf.clamp((this.y - unit.y) / centerDstScl, -centerSpeed, centerSpeed);
      if (Math.abs(this.y - unit.y) < 1) centery = 0;
    } else {
      centerx = Mathf.clamp((this.x - unit.x) / centerDstScl, -centerSpeed, centerSpeed);
      if (Math.abs(this.x - unit.x) < 1) centerx = 0;
    }

    if (this.len * itemSpace < 0.9) {
      unit.impulse((tx * mspeed + centerx) * this.delta(), (ty * mspeed + centery) * this.delta());
    }
  }
}

// ===========================================================================
// Router (also distributor + duct-router basic behavior)
// ===========================================================================

/** Java `block instanceof Router` — only router/distributor are Router
 * instances (duct-router is its own Block family in Java and neither a Router
 * nor instantTransfer, so routers pass into it instantly). */
const routerFamilyNames = new Set(['router', 'distributor']);

/**
 * Java Router.getTileTarget isControlled (Router.java L101): `unit != null &&
 * isControlled()` (ControlBlock + BlockUnitc). The port has no ControlBlock
 * yet (#17 command mode), so this duck-types the hooks — stays null until
 * that wave exposes unit()/isPlayer() on RouterBuild (cf. Building.blockUnit).
 */
interface RouterControlledUnit {
  aimX(): number;
  aimY(): number;
  isShooting(): boolean;
}
function routerControlledUnit(build: Building): RouterControlledUnit | null {
  const unitOf = (build as unknown as { unit?: () => unknown }).unit;
  if (typeof unitOf !== 'function') return null;
  const u = unitOf.call(build) as (RouterControlledUnit & { isPlayer?: () => boolean }) | null;
  if (u === null || typeof u.isPlayer !== 'function' || !u.isPlayer()) return null;
  return typeof u.aimX === 'function' && typeof u.aimY === 'function' && typeof u.isShooting === 'function' ? u : null;
}

export class RouterBuild extends BehaviorBuild {
  lastItem: Item | null = null;
  lastInput: Tile | null = null;
  /** W27-C1 (MindustryX patch 0014 Router.java L41): remembered output tile
   *  of the in-transit item — drives the hidden-item preview draw below. */
  lastTarget: Tile | null = null;
  time = 0;
  /** Java v160.8 Router.java L31: per-item output-position counters
   *  (byte[] cycles = new byte[content.items().size]) — fixes
   *  https://github.com/Anuken/Mindustry/issues/12471 (router round-robin
   *  desynced per item type, mixing item order on multi-item belts).
   *  Lazy sparse array keyed by item id (defaults 0 like Java's zeroed bytes). */
  cycles: number[] = [];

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
    // Java Router.getTileTarget (Router.java L100-117) — the controlled-unit
    // branch first: while player/logic controlled, the aim direction (rounded
    // to 4) picks the output while shooting. Inert until #17's ControlBlock
    // wave lands (duck-typed, see routerControlledUnit).
    const cu = routerControlledUnit(this);
    if (cu !== null) {
      const angle = Mathf.mod(Math.trunc((angleTo(this.x, this.y, cu.aimX(), cu.aimY()) + 45) / 90), 4);
      if (cu.isShooting()) {
        // Java v160.8 Router.java L112: no longer writes `rotation = angle` —
        // the aim direction only picks the output for THIS item.
        const other = this.nearbyRot(angle);
        if (other !== null && other.acceptItem(this, item)) {
          return other;
        }
      }
      return null;
    }

    // Java v160.8 Router.java L121-127: the round-robin counter is PER-ITEM
    // (cycles[item.id]) — each item type continues from its own position.
    const id = item.id;
    const counter = this.cycles[id] ?? 0;
    for (let i = 0; i < this.proximity.length; i++) {
      const other = this.proximity[(i + counter) % this.proximity.length];
      if (set) this.cycles[id] = ((this.cycles[id] ?? 0) + 1) % this.proximity.length;
      if (from !== null && other.tile === from && from.block.name === 'overflow-gate') continue;
      if (other.acceptItem(this, item)) {
        return other;
      }
    }
    return null;
  }

  draw(): void {
    if (!canDraw()) return;
    // Java Router has NO draw override (Router.java) — the base
    // BuildingComp.draw draws only block.region; routers never display the
    // item inside them.
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // W27-C1: MindustryX patch 0014 Router.java draw tail — the in-transit
    // item drawn translucent while hiddenItemTransparency > 0 (upstream:
    // `if(RenderExt.hiddenItemTransparency > 0)`). The item slides from the
    // facing edge of its input toward the facing edge of its chosen target
    // (progress = Interp.pow2 of the transport time), tinted Pal.remove when
    // input == target (a reflow loop). z = Layer.power + 0.1 (above the
    // ground units, under the darkness overlay — queued, flushed at the
    // renderer's Layer.darkness boundary like the bridge span).
    const alpha = hiddenItemTransparencyPref.get() / 100;
    if (alpha <= 0) return;
    const item = this.lastItem;
    const target = item === null ? null : this.getTileTarget(item, this.lastInput, false);
    if (target !== null) this.lastTarget = target.tile;
    if (item === null) return;
    queueZDraw(Layer.power + 0.1, () => {
      let itemX = this.x;
      let itemY = this.y;
      if (this.lastInput !== null && this.lastTarget !== null) {
        // Interp.pow2.apply(Mathf.clamp(time)) — t*t.
        const c = Mathf.clamp(this.time, 0, 1);
        const progress = c * c;
        // Edges.getFacingEdge(from, to) — the port's 3-arg form takes the
        // from-tile's block (routers and their neighbors are 1x1 in practice;
        // multiblock neighbors resolve through the same helper).
        const fromTile = progress < 0.5 ? this.lastInput : this.lastTarget;
        const edge = Edges.getFacingEdge(fromTile.block, fromTile.x, fromTile.y, this.tile!);
        const targetProgress = Math.abs(0.5 - progress);
        itemX = this.x + (edge.x * tilesize - this.x) * targetProgress;
        itemY = this.y + (edge.y * tilesize - this.y) * targetProgress;
      }
      // reflow hint: lastInput == lastTarget → Pal.remove
      Draw.color(this.lastInput !== null && this.lastInput === this.lastTarget ? Pal.remove : Color.white, alpha);
      const itemRegion = cachedRegion(item.icon());
      if (itemRegion !== null) Draw.rect(itemRegion, itemX, itemY, 4, 4);
      Draw.reset();
    });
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

  draw(): void {
    if (!canDraw()) return;
    // Java JunctionBuild has NO draw override (Junction.java) — the base
    // BuildingComp.draw draws only block.region (drawDefaultBuild's variant-
    // 0 / drawrot-0 case, same as RouterBuild.draw above). This override
    // exists ONLY to append the MindustryX hidden-item preview (W27-C1:
    // patch 0014 Junction.java draw); it must not change the base look.
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // W27-C1: `if(RenderExt.hiddenItemTransparency > 0)` — the four buffered
    // in-transit items drawn translucent at z = Layer.power + 0.1.
    const alpha = hiddenItemTransparencyPref.get() / 100;
    if (alpha <= 0) return;
    queueZDraw(Layer.power + 0.1, () => this.drawHiddenJunctionItems(alpha));
  }

  /**
   * W27-C1: MindustryX patch 0014 Junction.java draw — for each of the 4
   * directions, the buffered items lerp from the entry quarter-point to the
   * exit half-point (p = min((now-time)*timeScale/speed,
   * (capacity-i)/capacity)), one 4x4 icon each, white at the slider alpha.
   */
  private drawHiddenJunctionItems(alpha: number): void {
    Draw.color(Color.white, alpha);
    const speed = this.speed;
    const capacity = this.capacity;
    const buf = this.buffer;
    const timeScale = this.timeScaleValue();
    for (let dir = 0; dir < 4; dir++) {
      // Geometry.d4(dir) / d4(dir+1) — arc's d4 array wraps at 4 (d4[4] ==
      // d4[0]); the port's d4 has 4 entries so (dir+1)%4 is the equivalent.
      const d0 = Geometry.d4[dir];
      const d1 = Geometry.d4[(dir + 1) % 4];
      const endx = this.x + d0.x * tilesize / 2 + d1.x * tilesize / 4;
      const endy = this.y + d0.y * tilesize / 2 + d1.y * tilesize / 4;
      const begx = this.x - d0.x * tilesize / 4 + d1.x * tilesize / 4;
      const begy = this.y - d0.y * tilesize / 4 + d1.y * tilesize / 4;

      for (let i = 0; i < buf.indexes[dir]; i++) {
        const entry = buf.buffers[dir][i];
        if (entry === undefined) break;
        const item = content.get<Item>(ContentType.item, entry.id);
        if (item === undefined) continue;
        const p = Math.min(
          (Time.time - entry.time) * timeScale / speed,
          (capacity - i) / capacity,
        );
        const itemRegion = cachedRegion(item.icon());
        if (itemRegion !== null) {
          Draw.rect(itemRegion, Mathf.lerp(begx, endx, p), Mathf.lerp(begy, endy, p), 4, 4);
        }
      }
    }
    Draw.reset();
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
    // Java SorterBuild.isSame (Sorter.java L107-109): other.block.instantTransfer
    // — sorters AND overflow/underflow gates (blocks-def sets the flag on all
    // three; the old name-regex missed the two gates entirely).
    return other !== null && other.block!.instantTransfer;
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
      // Java Sorter.getTileTarget (Sorter.java L125-128):
      // !(a.block.instantTransfer && source.block.instantTransfer) — the
      // prevent-3-chains guard for instant pairs.
      const ac = a !== null && !(a.block!.instantTransfer && source.block!.instantTransfer) && a.acceptItem(this, item);
      const bc = b !== null && !(b.block!.instantTransfer && source.block!.instantTransfer) && b.acceptItem(this, item);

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

  drawSelect(): void {
    // Java SorterBuild.drawSelect (Sorter.java L90-93) → drawItemSelection.
    drawItemSelectionAt(this, this.sortItem);
  }

  config(): Item | null {
    return this.sortItem;
  }

  draw(): void {
    if (!canDraw()) return;
    // Java SorterBuild.draw (Sorter.java L105-114): the @Load("@-cross",
    // fallback "cross-full") cross when unconfigured, else the sort item's
    // color as a full-tile square; then super.draw() = the base region.
    // (No item sprite is drawn on top — vanilla sorters show only the tint.)
    if (this.sortItem === null) {
      const cross = cachedRegion(`${this.block.name}-cross`) ?? cachedRegion('cross-full');
      if (cross !== null) Draw.rect(cross, this.x, this.y);
    } else {
      Draw.color(this.sortItem.color);
      Fill.square(this.x, this.y, tilesize / 2 - 0.00001);
      Draw.color();
    }
    const base = cachedRegion(this.block.name);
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
    const from = relativeToEdgeOf(this, src.tile!);
    if (from === -1) return null;
    let to = this.nearbyRot((from + 2) % 4);
    // Java OverflowGate.getTileTarget (OverflowGate.java L56-57): fromInst =
    // src.block.instantTransfer; both-instant pairs cannot forward/side-dump.
    const fromInst = src.block!.instantTransfer;
    const canForward = to !== null && to.team === this.team && !(fromInst && to.block!.instantTransfer) && to.acceptItem(this, item);
    const inv = this.invert === this.enabled;

    if (!canForward || inv) {
      const a = this.nearbyRot(Mathf.mod(from - 1, 4));
      const b = this.nearbyRot(Mathf.mod(from + 1, 4));
      // Java L63-64: !(fromInst && a.block.instantTransfer).
      const ac = a !== null && !(fromInst && a.block!.instantTransfer) && a.team === this.team && a.acceptItem(this, item);
      const bc = b !== null && !(fromInst && b.block!.instantTransfer) && b.team === this.team && b.acceptItem(this, item);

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
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

// ===========================================================================
// Autotiler — 1:1 port of the pieces used by ducts/conduits
// (world/blocks/Autotiler.java; W11-A2)
// ===========================================================================

/** Autotiler.SliceMode (Autotiler.java L44-48). */
const SliceMode = { none: 0, bottom: 1, top: 2 } as const;

/** Block-specific blends(tile, rotation, otherx, othery, otherrot, otherblock). */
type BlendFn = (
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
) => boolean;

/** Autotiler.blendresult scratch (Autotiler.java L20). */
const blendresult = [0, 1, 1, 0, 0];

// ---------------------------------------------------------------------------
// squareSprite — ContentLoader.loadColors (ContentLoader.java L141-155)
// ---------------------------------------------------------------------------

/**
 * Java computes `block.squareSprite` at startup from
 * sprites/block_colors.png: every non-0/255 pixel applies
 * `block.mapColor.rgba8888(color); block.squareSprite = block.mapColor.a > 0.5f`
 * (partial-alpha pixels flag a NON-square sprite; DuctJunction.load() then
 * forces itself back to true, and it is never registered in v159.7 anyway).
 * block.ts defaults squareSprite=true and nothing assigns it, so this is the
 * decoded alpha<=127 name list (block_colors.png pixel index == Java
 * registration order, mirrored 1:1 by content/blocks.ts load()).
 * Consumers: Autotiler.buildBlending bits[4] (non-square blend mask → the
 * 0.75-tile duct/conveyor slices toward big output buildings) and
 * StackConveyor.draw input stubs (StackConveyor.java L138/L144).
 */
const NON_SQUARE_SPRITES = new Set([
  'spawn', 'remove-wall', 'remove-ore', 'cliff', 'rhyolite-vent', 'carbon-vent', 'arkyic-vent',
  'yellow-stone-vent', 'red-stone-vent', 'crystalline-vent', 'stone-vent', 'basalt-vent',
  'red-diamond-wall', 'spore-pine', 'snow-pine', 'pine', 'white-tree-dead', 'white-tree',
  'spore-cluster', 'redweed', 'pur-bush', 'yellowcoral', 'boulder', 'snow-boulder',
  'shale-boulder', 'sand-boulder', 'dacite-boulder', 'basalt-boulder', 'carbon-boulder',
  'ferric-boulder', 'beryllic-boulder', 'yellow-stone-boulder', 'arkyic-boulder',
  'crystal-cluster', 'vibrant-crystal-cluster', 'crystal-blocks', 'crystal-orbs',
  'crystalline-boulder', 'red-ice-boulder', 'rhyolite-boulder', 'red-stone-boulder',
  'character-overlay', 'character-overlay-white', 'rune-overlay', 'rune-overlay-crux',
  'pebbles', 'tendrils', 'silicon-arc-furnace', 'electrolyzer', 'slag-centrifuge',
  'scrap-wall', 'scrap-wall-large', 'shock-mine', 'radar', 'build-tower', 'regen-projector',
  'shockwave-tower', 'shield-projector', 'large-shield-projector', 'overflow-duct',
  'underflow-duct', 'duct-unloader', 'unit-cargo-loader', 'unit-cargo-unload-point',
  'mechanical-pump', 'rotary-pump', 'impulse-pump', 'reinforced-pump',
  'reinforced-bridge-conduit', 'reinforced-liquid-router', 'reinforced-liquid-container',
  'reinforced-liquid-tank', 'power-node', 'power-node-large', 'beam-node', 'beam-tower',
  'beam-link', 'turbine-condenser', 'chemical-combustion-chamber', 'pyrolysis-generator',
  'neoplasia-reactor', 'vent-condenser', 'impact-drill', 'eruption-drill', 'core-bastion',
  'core-citadel', 'core-acropolis', 'reinforced-container', 'reinforced-vault', 'breach',
  'diffuse', 'sublimate', 'titan', 'disperse', 'afflict', 'lustre', 'scathe', 'smite',
  'malign', 'unit-repair-tower', 'power-source', 'power-void', 'illuminator',
  'advanced-launch-pad', 'landing-pad', 'interplanetary-accelerator', 'micro-processor',
  'logic-processor', 'hyper-processor', 'world-processor',
]);

/**
 * Java `block.squareSprite` as of ContentLoader.loadColors — used by
 * Autotiler.buildBlending bits[4] and StackConveyor stub checks.
 */
export function blockSquareSprite(block: Block): boolean {
  return block.squareSprite && !NON_SQUARE_SPRITES.has(block.name);
}

/**
 * Java Block.rotatedOutput(fromX, fromY, destination) (Block.java L619-621)
 * delegates to rotatedOutput(x, y) (= `rotate`); StackConveyor OVERRIDES the
 * 2-arg form with build state (StackConveyor.java L106-112:
 * `s.state != stateUnload`), which the port's StackConveyorBuild exposes as
 * rotatedOutputNow() (transport2.ts L517-520). Duck-typed to avoid a
 * distribution↔transport2 import cycle.
 */
function blockRotatedOutputAt(oblock: Block, ox: number, oy: number): boolean {
  const build = world.build(ox, oy);
  const now = build === null ? undefined : (build as Building & { rotatedOutputNow?: () => boolean }).rotatedOutputNow;
  if (typeof now === 'function') return now.call(build);
  return oblock.rotatedOutput(ox, oy);
}

/** Java Tmp.tr1 — shared scratch region (Autotiler.java L61/L67). */
const tmpTr1 = new TextureRegion();
/** Java Tmp.c1. */
const tmpC1 = new Color();

/** Autotiler.facing (Autotiler.java L175-177): Point2.equals(x+d4(rot), x2). */
function atFacing(x: number, y: number, rotation: number, x2: number, y2: number): boolean {
  return x + Geometry.d4xi(rotation) === x2 && y + Geometry.d4yi(rotation) === y2;
}

/**
 * Java Building.relativeToEdge (BuildingComp.java L547-549): direction from this
 * build's tile toward the SOURCE's nearest facing edge (Edges.java L57-60 —
 * edge of the *source* block, not this one). The port's Building.relativeToEdge
 * computes the edge of THIS block instead, which is the build's own tile for
 * every 1×1 block (returns -1) — ducts, gates and bridges all use this local
 * copy instead. Reported to the orchestrator as a building.ts patch.
 */
function relativeToEdgeOf(build: Building, other: Tile): number {
  const edge = Edges.getFacingEdge(other.block!, other.x, other.y, build.tile!);
  // Java Building.relativeTo(Tile) → tile.absoluteRelativeTo (BuildingComp.java L551-553)
  return build.tile!.absoluteRelativeTo(edge.x, edge.y);
}

/** Autotiler.lookingAt (Autotiler.java L230-234). */
function lookingAt(tile: Tile, rotation: number, otherx: number, othery: number, otherblock: Block): boolean {
  const facing = Edges.getFacingEdge(otherblock, otherx, othery, tile);
  return facing !== null && atFacing(tile.x, tile.y, rotation, facing.x, facing.y);
}

/** Autotiler.lookingAtEither (Autotiler.java L211-219) — rotatedOutput is
 * the 3-arg Block form (→ StackConveyor build state via blockRotatedOutputAt). */
function lookingAtEither(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
): boolean {
  return (
    atFacing(tile.x, tile.y, rotation, otherx, othery) ||
    !blockRotatedOutputAt(otherblock, otherx, othery) ||
    atFacing(otherx, othery, otherrot, tile.x, tile.y)
  );
}

/** Autotiler.blendsArmored (Autotiler.java L197-202) — used by ArmoredConduit. */
function blendsArmoredBase(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
): boolean {
  const facing = Edges.getFacingEdge(otherblock, otherx, othery, tile);
  const rotated = blockRotatedOutputAt(otherblock, otherx, othery);
  return (
    atFacing(tile.x, tile.y, rotation, otherx, othery) ||
    ((!rotated && facing !== null &&
      // Java: facing.relativeTo(tile) — direction FROM the facing edge TOWARD this tile
      Tile.relativeToCoords(facing.x, facing.y, tile.x, tile.y) === rotation) ||
      (rotated &&
        atFacing(otherx, othery, otherrot, tile.x, tile.y)))
  );
}

/** Duct.blendsArmored (Duct.java L87-93) — Autotiler base + isDuct gate on the rotated clause. */
function blendsArmoredDuct(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
): boolean {
  const facing = Edges.getFacingEdge(otherblock, otherx, othery, tile);
  const rotated = blockRotatedOutputAt(otherblock, otherx, othery);
  return (
    atFacing(tile.x, tile.y, rotation, otherx, othery) ||
    ((!rotated && facing !== null &&
      // Java: facing.relativeTo(tile) — direction FROM the facing edge TOWARD this tile
      Tile.relativeToCoords(facing.x, facing.y, tile.x, tile.y) === rotation) ||
      (rotated && otherblock.isDuct &&
        atFacing(otherx, othery, otherrot, tile.x, tile.y)))
  );
}

/** Java `otherblock instanceof Conveyor` (Conveyor family only — StackConveyor
 * is a separate class; Junction/Duct are not Conveyors). */
const conveyorFamilyNames = new Set(['conveyor', 'titanium-conveyor', 'armored-conveyor']);

/** ArmoredConveyor.blendsArmored (ArmoredConveyor.java L22-27) — Autotiler base
 * with the rotated clause gated on `otherblock instanceof Conveyor`. */
function blendsArmoredConveyor(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
): boolean {
  const facing = Edges.getFacingEdge(otherblock, otherx, othery, tile);
  const rotated = blockRotatedOutputAt(otherblock, otherx, othery);
  return (
    atFacing(tile.x, tile.y, rotation, otherx, othery) ||
    ((!rotated && facing !== null &&
      // Java: facing.relativeTo(tile) — direction FROM the facing edge TOWARD this tile
      Tile.relativeToCoords(facing.x, facing.y, tile.x, tile.y) === rotation) ||
      (conveyorFamilyNames.has(otherblock.name) && rotated &&
        atFacing(otherx, othery, otherrot, tile.x, tile.y)))
  );
}

/**
 * Conveyor.blends (Conveyor.java L82-85) / ArmoredConveyor.blends
 * (ArmoredConveyor.java L16-19) — `armored` selects the ArmoredConveyor form
 * (the port reuses ConveyorBuild for all three conveyor blocks).
 */
function conveyorBlends(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
  armored: boolean,
): boolean {
  if (!armored) {
    return (
      (otherblock.outputsItems() || (lookingAt(tile, rotation, otherx, othery, otherblock) && otherblock.hasItems)) &&
      lookingAtEither(tile, rotation, otherx, othery, otherrot, otherblock)
    );
  }
  return (
    (otherblock.outputsItems() && blendsArmoredConveyor(tile, rotation, otherx, othery, otherrot, otherblock)) ||
    (lookingAt(tile, rotation, otherx, othery, otherblock) && otherblock.hasItems)
  );
}

/** Duct.blends (Duct.java L96-103) — `armored` from DuctStats. */
function ductBlends(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
  armored: boolean,
): boolean {
  if (!armored) {
    return (
      (otherblock.outputsItems() || (lookingAt(tile, rotation, otherx, othery, otherblock) && otherblock.hasItems)) &&
      lookingAtEither(tile, rotation, otherx, othery, otherrot, otherblock)
    );
  } else {
    return (
      (otherblock.outputsItems() && blendsArmoredDuct(tile, rotation, otherx, othery, otherrot, otherblock)) ||
      (lookingAt(tile, rotation, otherx, othery, otherblock) && otherblock.hasItems)
    );
  }
}

/** Java `otherblock instanceof LiquidJunction`. */
const liquidJunctionNames = new Set(['liquid-junction', 'reinforced-liquid-junction']);

/** Conduit.blends (Conduit.java L135-137). */
function conduitBlends(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
): boolean {
  return (
    otherblock.hasLiquids &&
    (otherblock.outputsLiquid || lookingAt(tile, rotation, otherx, othery, otherblock)) &&
    lookingAtEither(tile, rotation, otherx, othery, otherrot, otherblock)
  );
}

/** Java `block instanceof ArmoredConduit` (plated-conduit, reinforced-conduit). */
const armoredConduitNames = new Set(['plated-conduit', 'reinforced-conduit']);

/** ArmoredConduit.blends (ArmoredConduit.java L16-19). */
function armoredConduitBlends(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
): boolean {
  return (
    (otherblock.outputsLiquid && blendsArmoredBase(tile, rotation, otherx, othery, otherrot, otherblock)) ||
    (lookingAt(tile, rotation, otherx, othery, otherblock) && otherblock.hasLiquids) ||
    liquidJunctionNames.has(otherblock.name)
  );
}

/** Autotiler.blends(tile, rotation, direction) (Autotiler.java L192-195) — world variant. */
function blendsDir(tile: Tile, rotation: number, direction: number, blendsFn: BlendFn): boolean {
  const other = tile.nearbyBuild(Mathf.mod(rotation - direction, 4));
  return (
    other !== null && other.team === tile.team() &&
    blendsFn(tile, rotation, other.tileX, other.tileY, other.rotation, other.block!)
  );
}

/** Autotiler.transformCase (Autotiler.java L146-161). */
function transformCase(num: number, bits: number[]): void {
  switch (num) {
    case 0: bits[0] = 3; break;
    case 1: bits[0] = 4; break;
    case 2: bits[0] = 2; break;
    case 3: bits[0] = 2; bits[2] = -1; break;
    case 4: bits[0] = 1; bits[2] = -1; break;
    case 5: bits[0] = 1; break;
  }
}

/**
 * Autotiler.blends(tile, rotation, directional, direction, checkWorld)
 * (Autotiler.java L179-188): the PLAN-directional test first (the plan's
 * x/y/rotation/block through the same family blends), then the world check.
 */
function blendsPlanDir(
  tile: Tile, rotation: number, direction: number, blendsFn: BlendFn,
  directional: (AutotilerPlan | null)[] | null, checkWorld: boolean,
): boolean {
  const realDir = Mathf.mod(rotation - direction, 4);
  const req = directional !== null ? directional[realDir] : null;
  if (req !== null && req.block !== null && blendsFn(tile, rotation, req.x, req.y, req.rotation, req.block)) {
    return true;
  }
  return checkWorld && blendsDir(tile, rotation, direction, blendsFn);
}

/**
 * Autotiler.buildBlending (Autotiler.java L101-138) with the full plan form
 * (directional + checkWorld) used by getTiling for placement ghosts.
 */
function buildBlendingCore(
  tile: Tile, rotation: number, blendsFn: BlendFn,
  directional: (AutotilerPlan | null)[] | null, checkWorld: boolean,
): number[] {
  const b = (dir: number) => blendsPlanDir(tile, rotation, dir, blendsFn, directional, checkWorld);

  blendresult[0] = 0;
  blendresult[1] = 1;
  blendresult[2] = 1;

  const num =
    (b(2) && b(1) && b(3)) ? 0 :
      (b(1) && b(3)) ? 1 :
        (b(1) && b(2)) ? 2 :
          (b(3) && b(2)) ? 3 :
            b(1) ? 4 :
              b(3) ? 5 :
                -1;
  transformCase(num, blendresult);

  // Calculate bitmask for direction. (Autotiler.java L118-124)
  blendresult[3] = 0;
  for (let i = 0; i < 4; i++) {
    if (b(i)) {
      blendresult[3] |= 1 << i;
    }
  }

  // Calculate direction for non-square sprites. (Autotiler.java L128-135)
  // squareSprite is loadColors-derived — see blockSquareSprite above.
  blendresult[4] = 0;
  for (let i = 0; i < 4; i++) {
    const realDir = Mathf.mod(rotation - i, 4);
    const nb = tile.nearbyBuild(realDir);
    if (b(i) && nb !== null && !blockSquareSprite(nb.block!)) {
      blendresult[4] |= 1 << i;
    }
  }

  return blendresult;
}

/**
 * Autotiler.buildBlending (Autotiler.java L101-138), fixed to the world form
 * used by Duct/Conduit (directional = null, checkWorld = true):
 * [0] connection type, [1] X scale, [2] Y scale, [3] 4-bit blend mask,
 * [4] non-square-sprite blend mask.
 */
function buildBlending(tile: Tile, rotation: number, blendsFn: BlendFn): number[] {
  return buildBlendingCore(tile, rotation, blendsFn, null, true);
}

// ---------------------------------------------------------------------------
// plan tiling — Autotiler.getTiling (Autotiler.java L77-86) + the blendFinder
// (L24-38) + Block.findPlan (Block.java L870-879): the placement-GHOST form
// of buildBlending used by Duct/Conveyor/Conduit drawPlanRegion. Java queries
// the plans through InputHandler.QueryEachable (quadtree); a linear scan over
// the combined plan list is semantically identical (blendFinder filters
// precisely by footprint, breaking/self plans excluded).
// ---------------------------------------------------------------------------

/** The subset of BuildPlan that getTiling touches (structural — no cycle). */
export interface AutotilerPlan {
  x: number;
  y: number;
  rotation: number;
  block: Block;
  breaking: boolean;
  /** Java BuildPlan.worldContext (default true; only schematic-icon FBOs set false). */
  worldContext: boolean;
}

/** Autotiler.AutotilerHolder.directionals scratch (Autotiler.java L21). */
const planDirectionals: (AutotilerPlan | null)[] = [null, null, null, null];

/**
 * Autotiler.getTiling (Autotiler.java L77-86). Returns null when plan.tile()
 * is null (out of bounds) — Java getTiling contract used by every
 * drawPlanRegion override.
 */
export function getPlanTiling(plan: AutotilerPlan, list: readonly AutotilerPlan[], blendsFn: BlendFn): number[] | null {
  const tile = world.tile(plan.x, plan.y);
  if (tile === null) return null;

  // AutotilerHolder.blendFinder (Autotiler.java L24-38): for each d4
  // direction, any plan whose centered footprint covers the neighbor point
  // becomes directionals[i] (last writer wins, as in the Java scan).
  planDirectionals[0] = null; planDirectionals[1] = null;
  planDirectionals[2] = null; planDirectionals[3] = null;
  for (const other of list) {
    if (other.breaking || other === plan) continue;
    const size = other.block.size;
    const lo = -Math.trunc((size - 1) / 2), hi = Math.trunc(size / 2);
    for (let i = 0; i < 4; i++) {
      const px = plan.x + Geometry.d4xi(i), py = plan.y + Geometry.d4yi(i);
      if (px >= other.x + lo && px <= other.x + hi && py >= other.y + lo && py <= other.y + hi) {
        planDirectionals[i] = other;
      }
    }
  }

  return buildBlendingCore(tile, plan.rotation, blendsFn, planDirectionals, plan.worldContext);
}

// ---------------------------------------------------------------------------
// drawPlanRegion — the placement-ghost sprite passes (Duct.java L73-84,
// Conveyor.java L72-79, Conduit.java L107-120, DuctRouter.java L60-63).
// The caller (Java Block.drawPlan, Block.java L829-839) has already set the
// valid/invalid pulsing mixcol; these draw exactly what draw() would.
// ---------------------------------------------------------------------------

/** Java BuildPlan.drawx/drawy: x*tilesize + block.offset. */
function planDrawX(plan: AutotilerPlan): number { return plan.x * tilesize + plan.block.offset; }
function planDrawY(plan: AutotilerPlan): number { return plan.y * tilesize + plan.block.offset; }

/** Duct.drawPlanRegion (Duct.java L73-84). */
function drawDuctPlanRegion(plan: AutotilerPlan, list: readonly AutotilerPlan[]): void {
  const armored = st<DuctStats>(plan.block).armored === true;
  const bits = getPlanTiling(plan, list, (tile, rotation, ox, oy, orot, oblock) =>
    ductBlends(tile, rotation, ox, oy, orot, oblock, armored));
  if (bits === null) return;

  const name = plan.block.name;
  drawScl(bits[1], bits[2]);
  Draw.alpha(0.5);
  const bot = ductBotRegion(name, bits[0]);
  if (bot !== null) Draw.rect(bot, planDrawX(plan), planDrawY(plan), plan.rotation * 90);
  Draw.color();
  const top = ductTopRegion(name, bits[0]);
  if (top !== null) Draw.rect(top, planDrawX(plan), planDrawY(plan), plan.rotation * 90);
  drawScl(1, 1); // Java Draw.scl() (Draw.java L116-118)
}

/** Conveyor.drawPlanRegion (Conveyor.java L72-79) — ArmoredConveyor inherits it. */
function drawConveyorPlanRegion(plan: AutotilerPlan, list: readonly AutotilerPlan[]): void {
  const armored = plan.block.name === 'armored-conveyor';
  const bits = getPlanTiling(plan, list, (tile, rotation, ox, oy, orot, oblock) =>
    conveyorBlends(tile, rotation, ox, oy, orot, oblock, armored));
  if (bits === null) return;

  // regions[bits[0]][0] — frame 0 of the blend variant (Conveyor.java L77).
  // Explicit w/h scaled by bits[1]/bits[2] (arc TextureRegion.scl() = Draw.scl).
  const region = cachedRegion(`${plan.block.name}-${bits[0]}-0`);
  if (region === null) return;
  Draw.rect(region, planDrawX(plan), planDrawY(plan),
    region.width * bits[1] * Draw.scl, region.height * bits[2] * Draw.scl, plan.rotation * 90);
}

/** Conduit.drawPlanRegion (Conduit.java L107-120) — ArmoredConduit inherits it. */
function drawConduitPlanRegion(plan: AutotilerPlan, list: readonly AutotilerPlan[]): void {
  const armored = armoredConduitNames.has(plan.block.name);
  const bits = getPlanTiling(plan, list, (tile, rotation, ox, oy, orot, oblock) =>
    armored
      ? armoredConduitBlends(tile, rotation, ox, oy, orot, oblock)
      : conduitBlends(tile, rotation, ox, oy, orot, oblock));
  if (bits === null) return;

  const name = plan.block.name;
  const pa = Draw.getColorAlpha();
  const botColor = conduitBotColor(plan.block);
  drawScl(bits[1], bits[2]);
  Draw.color(botColor, pa * botColor.a);
  const bot = conduitBotRegion(name, bits[0]);
  if (bot !== null) Draw.rect(bot, planDrawX(plan), planDrawY(plan), plan.rotation * 90);
  Draw.color(Color.white, pa);
  const top = conduitTopRegion(name, bits[0]);
  if (top !== null) Draw.rect(top, planDrawX(plan), planDrawY(plan), plan.rotation * 90);
  drawScl(1, 1); // Java Draw.scl()
}

/** DuctRouter.drawPlanRegion (DuctRouter.java L60-63): base unrotated + top at rot*90. */
function drawDuctRouterPlanRegion(plan: AutotilerPlan): void {
  const base = cachedRegion(plan.block.name);
  if (base !== null) Draw.rect(base, planDrawX(plan), planDrawY(plan));
  const top = cachedRegion(`${plan.block.name}-top`);
  if (top !== null) Draw.rect(top, planDrawX(plan), planDrawY(plan), plan.rotation * 90);
}

/** DirectionBridge.drawPlanRegion (DirectionBridge.java L55-58): base + dir ghost. */
function drawDirectionBridgePlanRegion(plan: AutotilerPlan): void {
  const base = cachedRegion(plan.block.name);
  if (base !== null) Draw.rect(base, planDrawX(plan), planDrawY(plan));
  const dir = cachedRegion(`${plan.block.name}-dir`);
  if (dir !== null) Draw.rect(dir, planDrawX(plan), planDrawY(plan), plan.rotation * 90);
}

/** Java `otherblock instanceof StackConveyor` (a transport2 import would
 *  cycle — transport2 imports distribution; name duck-type like the other
 *  family sets). */
const stackConveyorNames = new Set(['plastanium-conveyor', 'surge-conveyor']);

/** Autotiler.notLookingAt (Autotiler.java L205-207). */
function notLookingAt(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
): boolean {
  return !(blockRotatedOutputAt(otherblock, otherx, othery) && atFacing(otherx, othery, otherrot, tile.x, tile.y));
}

/** StackConveyor states (StackConveyor.java L25; local duplicate of
 *  transport2 L106-108 stateMove/stateLoad/stateUnload — no reverse import). */
const stackStateMove = 0;
const stackStateLoad = 1;
const stackStateUnload = 2;

/** StackConveyor.blends (StackConveyor.java L71-87) — state-dependent. */
function stackConveyorBlends(
  tile: Tile, rotation: number,
  otherx: number, othery: number, otherrot: number, otherblock: Block,
  outputRouter: boolean,
): boolean {
  // Java L72: tile.build instanceof StackConveyorBuild — the tile's EXISTING
  // build (what sits at the ghost position); duck-typed state field.
  const own = world.build(tile.x, tile.y);
  const state = own !== null && stackConveyorNames.has(own.block!.name)
    ? (own as unknown as { state: number }).state : -1;
  if (state === stackStateLoad) {
    // standard conveyor mode (Java L74-75)
    return otherblock.outputsItems() && lookingAtEither(tile, rotation, otherx, othery, otherrot, otherblock);
  } else if (state === stackStateUnload && !outputRouter) {
    // router mode (Java L76-83)
    const nb = world.build(otherx, othery);
    const nbState = nb !== null && stackConveyorNames.has(nb.block!.name)
      ? (nb as unknown as { state: number }).state : -1;
    return otherblock.acceptsItems &&
      (!otherblock.noSideBlend || lookingAtEither(tile, rotation, otherx, othery, otherrot, otherblock)) &&
      (notLookingAt(tile, rotation, otherx, othery, otherrot, otherblock) ||
        (stackConveyorNames.has(otherblock.name) && atFacing(otherx, othery, otherrot, tile.x, tile.y))) &&
      !(nbState === stackStateUnload) &&
      !(nbState === stackStateMove && !atFacing(otherx, othery, otherrot, tile.x, tile.y));
  }
  // Java L86: the fallback (tile.build not a stack conveyor — e.g. ghosts).
  return otherblock.outputsItems() &&
    blendsArmoredBase(tile, rotation, otherx, othery, otherrot, otherblock) &&
    stackConveyorNames.has(otherblock.name);
}

/** StackConveyor.drawPlanRegion (StackConveyor.java L90-103): regions[0] +
 *  edge for every un-blended side (bits[3], the plain blend mask). */
function drawStackConveyorPlanRegion(plan: AutotilerPlan, list: readonly AutotilerPlan[]): void {
  // StackConveyor.outputRouter (L39, default true; surge-conveyor: false)
  const outputRouter = st<{ outputRouter?: boolean }>(plan.block).outputRouter !== false;
  const bits = getPlanTiling(plan, list, (tile, rotation, ox, oy, orot, oblock) =>
    stackConveyorBlends(tile, rotation, ox, oy, orot, oblock, outputRouter));
  if (bits === null) return;

  const region = cachedRegion(`${plan.block.name}-0`);
  if (region !== null) Draw.rect(region, planDrawX(plan), planDrawY(plan), plan.rotation * 90);

  const edge = cachedRegion(`${plan.block.name}-edge`);
  if (edge !== null) {
    for (let i = 0; i < 4; i++) {
      if ((bits[3] & (1 << i)) === 0) {
        Draw.rect(edge, planDrawX(plan), planDrawY(plan), (plan.rotation - i) * 90);
      }
    }
  }
}

/** DirectionalUnloader.drawPlanRegion (DirectionalUnloader.java L65-69):
 *  base + rotated top (the L68 drawPlanConfig dispatch comes from the
 *  inputhandler saveConfig hook instead — see drawAutotilerPlanRegion). */
function drawDuctUnloaderPlanRegion(plan: AutotilerPlan): void {
  const base = cachedRegion(plan.block.name);
  if (base !== null) Draw.rect(base, planDrawX(plan), planDrawY(plan));
  const top = cachedRegion(`${plan.block.name}-top`);
  if (top !== null) Draw.rect(top, planDrawX(plan), planDrawY(plan), plan.rotation * 90);
}

/** Java blocks that override drawPlanRegion in this port's families
 * (Duct: duct/armored-duct; Conveyor: conveyor/titanium/armored;
 * Conduit: conduit/plated/reinforced; DuctRouter). Returns false when the
 * generic fullIcon path should run. */
export function drawAutotilerPlanRegion(plan: AutotilerPlan, list: readonly AutotilerPlan[]): boolean {
  const name = plan.block.name;
  if (name === 'duct' || name === 'armored-duct') { drawDuctPlanRegion(plan, list); return true; }
  if (name === 'conveyor' || name === 'titanium-conveyor' || name === 'armored-conveyor') { drawConveyorPlanRegion(plan, list); return true; }
  if (name === 'conduit' || name === 'plated-conduit' || name === 'reinforced-conduit') { drawConduitPlanRegion(plan, list); return true; }
  if (name === 'duct-router') { drawDuctRouterPlanRegion(plan); return true; }
  // W19-A2 P2-10 (DirectionBridge.java L55-58): duct-bridge ghost.
  if (name === 'duct-bridge') { drawDirectionBridgePlanRegion(plan); return true; }
  // W19-A2 P1-3 (DirectionalUnloader.java L65-69): base + rotated top ghost;
  // the L68 drawPlanConfig dispatch is delivered by inputhandler's saveConfig
  // hook (block.drawPlanConfig, apply.ts wiring).
  if (name === 'duct-unloader') { drawDuctUnloaderPlanRegion(plan); return true; }
  // W19-A2 P2-8 (StackConveyor.java L90-103): plastanium/surge conveyor ghosts
  // — inert until the inputhandler isAutotiler name list adds these (A5).
  if (name === 'plastanium-conveyor' || name === 'surge-conveyor') { drawStackConveyorPlanRegion(plan, list); return true; }
  return false;
}

// ---------------------------------------------------------------------------
// sprite slicing — Autotiler.sliced/topHalf/botHalf (Autotiler.java L55-75)
// (top half = LEFT half of the region; bottom half = mirrored RIGHT half —
// arc setX only moves u, so u > u2 inverts the quad horizontally)
// ---------------------------------------------------------------------------

function topHalf(input: TextureRegion): TextureRegion {
  tmpTr1.set(input);
  const half = Math.trunc(tmpTr1.width / 2);
  tmpTr1.u2 = tmpTr1.u + half / (tmpTr1.texture?.width ?? 1);
  tmpTr1.width = half;
  return tmpTr1;
}

function botHalf(input: TextureRegion): TextureRegion {
  tmpTr1.set(input);
  const texW = tmpTr1.texture?.width ?? 1;
  const width = tmpTr1.width;
  const half = Math.trunc(width / 2);
  const x = Math.round(tmpTr1.u * texW);
  tmpTr1.u2 = tmpTr1.u + half / texW;
  tmpTr1.u = (x + width) / texW;
  tmpTr1.width = half;
  return tmpTr1;
}

function sliced(input: TextureRegion | null, mode: number): TextureRegion | null {
  if (input === null) return null;
  return mode === SliceMode.none ? input : mode === SliceMode.bottom ? botHalf(input) : topHalf(input);
}

// ---------------------------------------------------------------------------
// region tables — Java @Load("@-top-#"/"@-bottom-#", length 5, fallback)
// (Duct.java L30-31, Conduit.java L34-36)
// ---------------------------------------------------------------------------

function ductTopRegion(name: string, bits: number): TextureRegion | null {
  return cachedRegion(`${name}-top-${bits}`);
}

function ductBotRegion(name: string, bits: number): TextureRegion | null {
  const r = cachedRegion(`${name}-bottom-${bits}`);
  return r !== null ? r : cachedRegion(`duct-bottom-${bits}`);
}

function conduitTopRegion(name: string, bits: number): TextureRegion | null {
  return cachedRegion(`${name}-top-${bits}`);
}

function conduitBotRegion(name: string, bits: number): TextureRegion | null {
  const r = cachedRegion(`${name}-bottom-${bits}`);
  return r !== null ? r : cachedRegion(`conduit-bottom-${bits}`);
}

// ---------------------------------------------------------------------------
// conduit fluid frames — Conduit.rotateRegions (Conduit.java L27-28, L69-104)
// built from `fluid-{liquid|gas}-<frame>` (Renderer.java L132-141); the pad
// math is identical for every conduit block, so one shared table suffices.
// ---------------------------------------------------------------------------

const conduitRotatePad = 6; // Conduit.rotatePad
const conduitHpad = conduitRotatePad / 2 / 4; // Conduit.hpad = 0.75
const conduitRotateOffsets = [
  [conduitHpad, conduitHpad], [-conduitHpad, conduitHpad],
  [-conduitHpad, -conduitHpad], [conduitHpad, -conduitHpad],
];

/** arc TextureRegion pixel setters bridged to this port's flipped-v UVs. */
function trSetXpx(reg: TextureRegion, x: number): void {
  reg.u = x / (reg.texture?.width ?? 1);
}
function trSetYpx(reg: TextureRegion, y: number): void {
  // arc setY: v = y/texH (top-down) → port v2 = 1 - y/texH
  reg.v2 = 1 - y / (reg.texture?.height ?? 1);
}
function trSetWidthPx(reg: TextureRegion, w: number): void {
  reg.u2 = reg.u + w / (reg.texture?.width ?? 1);
  reg.width = w;
}
function trSetHeightPx(reg: TextureRegion, h: number): void {
  // arc setHeight: v2 = v + h/texH → port v = port.v2 - h/texH
  reg.v = reg.v2 - h / (reg.texture?.height ?? 1);
  reg.height = h;
}

let conduitRotateRegions: (TextureRegion | null)[][][] | null = null;

function buildConduitRotateRegions(): (TextureRegion | null)[][][] {
  const out: (TextureRegion | null)[][][] = [];
  for (let rot = 0; rot < 4; rot++) {
    out[rot] = [];
    for (let fluid = 0; fluid < 2; fluid++) {
      out[rot][fluid] = [];
      for (let frame = 0; frame < Liquid.animationFrames; frame++) {
        const base = cachedRegion(`fluid-${fluid === 1 ? 'gas' : 'liquid'}-${frame}`);
        if (base === null) {
          out[rot][fluid][frame] = null;
          continue;
        }
        const r = new TextureRegion();
        r.set(base);
        // Conduit.load() padding (Conduit.java L85-97)
        const tex = r.texture!;
        const px = Math.round(r.u * tex.width); // getX()
        const py = Math.round((1 - r.v2) * tex.height); // arc getY(): image-top row
        if (rot === 0) {
          trSetXpx(r, px + conduitRotatePad);
          trSetHeightPx(r, r.height - conduitRotatePad);
        } else if (rot === 1) {
          trSetWidthPx(r, r.width - conduitRotatePad);
          trSetHeightPx(r, r.height - conduitRotatePad);
        } else if (rot === 2) {
          trSetWidthPx(r, r.width - conduitRotatePad);
          trSetYpx(r, py + conduitRotatePad);
        } else {
          trSetXpx(r, px + conduitRotatePad);
          trSetYpx(r, py + conduitRotatePad);
        }
        out[rot][fluid][frame] = r;
      }
    }
  }
  return out;
}

function conduitRotateRegion(rot: number, gas: number, frame: number): TextureRegion | null {
  if (conduitRotateRegions === null) conduitRotateRegions = buildConduitRotateRegions();
  return conduitRotateRegions[rot][gas][frame];
}

/** Drawf.liquid (Drawf.java L391-396). */
function drawfLiquid(region: TextureRegion | null, x: number, y: number, alpha: number, color: Color): void {
  if (region === null || alpha < 1 / 255) return;
  Draw.color(color, alpha * color.a);
  Draw.rect(region, x, y);
  Draw.color();
}

/** arc Draw.scl(x, y) / Draw.scl() (Draw.java) — port keeps scl as a field. */
function drawScl(x: number, y: number): void {
  Draw.xscl = x;
  Draw.yscl = y;
}

/** Java Conduit default botColor (Conduit.java L32: #565656). */
const defaultConduitBotColor = new Color().setHex('565656');

function conduitBotColor(block: Block): Color {
  return st<LiquidConduitStats>(block).botColor ?? defaultConduitBotColor;
}

// ===========================================================================
// Duct (erekir) — one item in transit at a time
// ===========================================================================

export class DuctBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  current: Item | null = null;
  recDir = 0;
  /** DuctBuild blend state (Duct.java L134). */
  blendbits = 0;
  xscl = 1;
  yscl = 1;
  blending = 0;
  next: Building | null = null;
  nextc: DuctBuild | null = null;
  /** Java v160.8 Duct.java L137: prev/backCapped/capped — end-cap state for
   *  the new duct-cap sprite (drawn when the duct ends at nothing / a
   *  non-item building / another team). */
  prev: Building | null = null;
  capped = false;
  backCapped = false;

  get speed(): number {
    return st<DuctStats>(this.block).speed ?? 5;
  }

  get armored(): boolean {
    return st<DuctStats>(this.block).armored === true;
  }

  onProximityUpdate(): void {
    // Java DuctBuild.onProximityUpdate (Duct.java L246-257)
    super.onProximityUpdate();
    const bits = buildBlending(this.tile!, this.rotation, (tile, rotation, ox, oy, orot, oblock) =>
      ductBlends(tile, rotation, ox, oy, orot, oblock, this.armored));
    this.blendbits = bits[0];
    this.xscl = bits[1];
    this.yscl = bits[2];
    this.blending = bits[4];
    this.next = this.front();
    this.nextc = this.next instanceof DuctBuild ? this.next : null;

    // Java v160.8 Duct.java L264-266: track the back building + whether either
    // duct end is open (capped) — drives the end-cap overlay in drawDuct.
    const nx = this.next;
    const pv = this.back();
    this.prev = pv;
    this.capped = nx === null || nx.team !== this.team || !nx.block!.hasItems;
    this.backCapped = this.blendbits === 0 && (pv === null || pv.team !== this.team || !pv.block!.hasItems);
  }

  updateTile(): void {
    // Java DuctBuild.updateTile (Duct.java L193-209)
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
    // Java DuctBuild.acceptItem (Duct.java L212-221)
    void item;
    const facingEdge = Edges.getFacingEdge(source.block!, source.tile!.x, source.tile!.y, this.tile!);
    // Java: facingEdge.relativeTo(tile) — direction FROM the facing edge TOWARD this tile
    const rel = Tile.relativeToCoords(facingEdge.x, facingEdge.y, this.tile!.x, this.tile!.y);
    if (this.armored) {
      //armored acceptance
      return this.current === null && this.items!.total === 0 &&
        ((source.block!.rotate && source.front() === this && source.block!.hasItems && source.block!.isDuct) ||
          rel === this.rotation);
    }
    //standard acceptance - do not accept from front
    return this.current === null && this.items!.total === 0 &&
      !(source.block!.rotate && this.next === source) && facingEdge !== null &&
      Math.abs(rel - this.rotation) !== 2;
  }

  handleItem(source: Building, item: Item): void {
    // Java DuctBuild.handleItem (Duct.java L237-243)
    this.current = item;
    this.progressv = -1;
    this.recDir = relativeToEdgeOf(this, source.tile!);
    this.items!.add(item, 1);
    this.noSleep();
  }

  removeStack(item: Item, amount: number): number {
    // Java DuctBuild.removeStack (Duct.java L223-228)
    const removed = super.removeStack(item, amount);
    if (item === this.current) this.current = null;
    return removed;
  }

  handleStack(item: Item, amount: number, source: unknown): void {
    // Java DuctBuild.handleStack (Duct.java L230-234)
    super.handleStack(item, amount, source);
    this.current = item;
  }

  draw(): void {
    // W21-A1: Java DuctBuild.draw() → draw(false) (Duct.java L139-141)
    // submits EVERYTHING below Layer.block — the blend loop and body at
    // Layer.blockUnder+0.2 (L152/L174) and the item at Layer.blockUnder+0.1
    // (L165) — so nothing of a duct ever covers a z=30 building in the sorted
    // batch. This port's batch is pass-ordered, so draw() is empty and the
    // whole duct is queued below the block pass via drawUnderDynamic
    // (drawCached bottoms at 29.5, item at 29.6, top at 29.7 — flushed by
    // blockrenderer's under pre-pass at the Layer.block-0.09 boundary,
    // before the walls layer and every z=30 block, the Java sorted order).
  }

  /** Java DuctBuild.drawCached (Duct.java L144-146) → draw(true): botRegions + caps at BuildingCacheLayer.under (29.5). */
  drawCached(): void {
    if (!canDraw()) return;
    this.drawDuct(true);
  }

  /**
   * W21-A1 hook: the under-z portions of Java DuctBuild.draw(false)
   * (Duct.java L148-177) — item at Layer.blockUnder+0.1 (L165), blends+body
   * at Layer.blockUnder+0.2 (L152/L174). Queued separately so the global
   * (z, seq) flush orders them exactly like Java's sorted batch.
   */
  drawUnderDynamic(): void {
    queueZDraw(Layer.blockUnder + 0.1, () => {
      if (canDraw()) this.drawDuctItem();
    });
    queueZDraw(Layer.blockUnder + 0.2, () => {
      if (canDraw()) this.drawDuct(false);
    });
  }

  /** Java DuctBuild.draw(boolean under) (Duct.java L148-177) — blends + body (+ caps when under); the !under item moved to drawDuctItem (W21-A1). */
  protected drawDuct(under: boolean): void {
    const rotation = this.rotdeg();

    Draw.z(Layer.blockUnder + 0.2);

    //draw extra ducts facing this one for tiling purposes (Duct.java L154-161)
    for (let i = 0; i < 4; i++) {
      if ((this.blending & (1 << i)) !== 0) {
        const dir = this.rotation - i;
        const rot = i === 0 ? rotation : dir * 90;
        this.drawAt(
          this.x + Geometry.d4xi(dir) * tilesize * 0.75,
          this.y + Geometry.d4yi(dir) * tilesize * 0.75,
          0, rot, i !== 0 ? SliceMode.bottom : SliceMode.top, under,
        );
      }
    }

    drawScl(this.xscl, this.yscl);
    Draw.z(Layer.blockUnder + 0.2);
    this.drawAt(this.x, this.y, this.blendbits, rotation, SliceMode.none, under);
    Draw.reset();

    // Java v160.8 Duct.java L179-183: end caps draw in the UNDER pass only
    // (capRegion.found() → the v159.7 asset pack has no duct-cap region yet,
    // so this stays invisible until the atlas is upgraded — graceful no-op,
    // exactly like Java with a missing region).
    if (!under) return;

    const cap = cachedRegion(`${this.block.name}-cap`);
    if (this.capped && cap !== null) Draw.rect(cap, this.x, this.y, this.rotdeg());
    if (this.backCapped && cap !== null) Draw.rect(cap, this.x, this.y, this.rotdeg() + 180);
  }

  /**
   * Java Duct.java L163-171 — the in-transit item at z=Layer.blockUnder+0.1
   * (29.6, under the 29.7 duct top of ANY duct, the Java sorted position);
   * visible only through the top sprite's transparent window, and under the
   * CACHED bottoms at BuildingCacheLayer.under = Layer.block-0.5 (Duct.java
   * L53-54 drawCached + BuildingCacheLayer.java L4-5). Path: lerp(recDir edge
   * → rotation edge, clamp((progress+1)/(2-1/speed))) — exactly Tmp.v1.
   * set(...).lerp(...) (Vec2.lerp = from + (to-from)*t). W21-A3 owns the
   * item-sprite specifics; verified line-for-line against Duct.java
   * (agent-ctx/W21-A3.md) — 'item-<name>' region === Java fullIcon
   * (UnlockableContent.java L108-118 chain), itemSize=5 (Vars.java L115).
   */
  protected drawDuctItem(): void {
    if (this.current === null) return;
    Draw.z(Layer.blockUnder + 0.1);
    const r = this.rotation;
    const f = Mathf.clamp((this.progressv + 1) / (2 - 1 / this.speed));
    const fromX = Geometry.d4xi(this.recDir) * tilesize / 2;
    const fromY = Geometry.d4yi(this.recDir) * tilesize / 2;
    const toX = Geometry.d4xi(r) * tilesize / 2;
    const toY = Geometry.d4yi(r) * tilesize / 2;
    const ir = cachedRegion(this.current.icon());
    if (ir !== null) Draw.rect(ir, this.x + fromX + (toX - fromX) * f, this.y + fromY + (toY - fromY) * f, itemSize, itemSize);
  }

  /** Java DuctBuild.drawAt (Duct.java L184-190). */
  protected drawAt(x: number, y: number, bits: number, rotation: number, slice: number, under: boolean): void {
    const name = this.block.name;
    if (under) {
      const r = sliced(ductBotRegion(name, bits), slice);
      if (r !== null) Draw.rect(r, x, y, rotation);
    } else {
      const r = sliced(ductTopRegion(name, bits), slice);
      if (r !== null) Draw.rect(r, x, y, rotation);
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
    // Java DuctBridgeBuild.acceptItem (DuctBridge.java L61-67) — duct-bridge is
    // the only item-carrying DirectionBridge in vanilla, so the port carries
    // the override here.
    void item;
    //only accept if there's an output point.
    if (this.findLink() === null) return false;

    const rel = relativeToEdgeOf(this, source.tile!);
    return this.items!.total < this.block.itemCapacity && rel !== this.rotation &&
      this.occupied[(rel + 2) % 4] === null;
  }

  draw(): void {
    if (!canDraw()) return;
    // Java: the base sprites (region + dir) come from the cache layer
    // (DirectionBridgeBuild.drawCached, DirectionBridge.java L213-216) at
    // BuildingCacheLayer.normal=30 — drawn inline at the block pass like
    // every z=30 building; the dynamic draw (L219-225) only draws the bridge
    // at Draw.z(Layer.power - 1) = 69 — over ground units (60), under power
    // lasers (70) and the darkness overlay (80). W21-A1: queued and flushed
    // at the renderer's Layer.darkness boundary (the Java sorted position).
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const dir = cachedRegion(`${this.block.name}-dir`);
    if (dir !== null) Draw.rect(dir, this.x, this.y, this.rotdeg());

    const link = this.findLink();
    if (link !== null) {
      queueZDraw(Layer.power - 1, () => {
        if (!canDraw()) return;
        Draw.z(Layer.power - 1);
        this.drawBridge(this.rotation, this.x, this.y, link.x, link.y, null);
      });
    }
  }

  drawSelect(): void {
    // Java DirectionBridgeBuild.drawSelect (DirectionBridge.java L228-249):
    // drawPlace(..., line=false) — the forward output link — plus the
    // occupied[] incoming-bridge links per side.
    const found = this.findLink();
    const dx = Geometry.d4xi(this.rotation), dy = Geometry.d4yi(this.rotation);

    if (found !== null) {
      const length = Math.max(Math.abs(found.tileX - this.tileX), Math.abs(found.tileY - this.tileY));
      Drawf.dashLine(Pal.placing,
        this.x + dx * (tilesize / 2 + 2),
        this.y + dy * (tilesize / 2 + 2),
        this.x + dx * length * tilesize,
        this.y + dy * length * tilesize);
      Drawf.square(found.x, found.y, 2);
    }

    // draw incoming bridges (Java L231-248)
    for (let dir = 0; dir < 4; dir++) {
      if (dir !== this.rotation) {
        const idx = (dir + 2) % 4;
        const inc = this.occupied[idx];
        if (inc !== null && inc.isValid()) {
          const cdx = Geometry.d4xi(dir), cdy = Geometry.d4yi(dir);
          const length = Math.max(Math.abs(inc.tileX - this.tileX), Math.abs(inc.tileY - this.tileY));
          Drawf.dashLine(Pal.place,
            inc.x - cdx * (tilesize / 2 + 2),
            inc.y - cdy * (tilesize / 2 + 2),
            inc.x - cdx * length * tilesize,
            inc.y - cdy * length * tilesize);
          Drawf.square(inc.x, inc.y, 2, 45, Pal.place);
        }
      }
    }
  }

  /** Java DirectionBridge.drawBridge (DirectionBridge.java L166-196). */
  drawBridge(rotation: number, x1: number, y1: number, x2: number, y2: number, liquidColor: Color | null): void {
    const name = this.block.name;
    Draw.alpha(renderer.bridgeOpacity);
    const angle = angleTo(x1, y1, x2, y2);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const len = Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2)) - this.block.size * tilesize;

    const bridge = cachedRegion(`${name}-bridge`);
    if (bridge !== null) Draw.rect(bridge, cx, cy, len, bridge.height * Draw.scl, angle);
    if (liquidColor !== null) {
      // Java L175-180 — liquid variant (DirectionLiquidBridge)
      const liquidr = cachedRegion(`${name}-bridge-liquid`);
      if (liquidr !== null) {
        Draw.color(liquidColor, liquidColor.a * renderer.bridgeOpacity);
        Draw.rect(liquidr, cx, cy, len, liquidr.height * Draw.scl, angle);
        Draw.color();
        Draw.alpha(renderer.bridgeOpacity);
      }
    }
    const bridgeBot = cachedRegion(`${name}-bridge-bottom`);
    if (bridgeBot !== null) {
      Draw.color(0.4, 0.4, 0.4, 0.4 * renderer.bridgeOpacity);
      Draw.rect(bridgeBot, cx, cy, len, bridgeBot.height * Draw.scl, angle);
      Draw.reset();
    }
    Draw.alpha(renderer.bridgeOpacity);

    // Java L188-193: arrows under Lod.l1 — active at every normal zoom level
    // (Lod.threshold1 = 1.4 px/world unit ≈ 170 tiles across the screen), so
    // the port draws them unconditionally.
    const arrow = cachedRegion(`${name}-arrow`);
    if (arrow !== null) {
      for (let i = 6; i <= len + this.block.size * tilesize - 5; i += 5) {
        Draw.rect(arrow, x1 + Geometry.d4xi(rotation) * i, y1 + Geometry.d4yi(rotation) * i, angle);
      }
    }

    Draw.reset();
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
// DirectionLiquidBridge — reinforced-bridge-conduit (liquid duct bridge)
// ===========================================================================

/**
 * DirectionLiquidBridge.DuctBridgeBuild (DirectionLiquidBridge.java L36-93) —
 * forwards liquid to the linked bridge and draws the liquid-tinted bridge.
 */
export class DirectionLiquidBridgeBuild extends DirectionBridgeBuild {
  get liquidPadding(): number {
    // Java DirectionLiquidBridge.liquidPadding (L16, default 1)
    return st<{ liquidPadding?: number }>(this.block).liquidPadding ?? 1;
  }

  updateTile(): void {
    // Java DuctBridgeBuild.updateTile (DirectionLiquidBridge.java L60-78)
    const link = (this.lastLink = this.findLink());
    if (link !== null) {
      this.moveLiquid(link, this.liquids!.current());
      link.occupied[this.rotation % 4] = this;
    }

    if (link === null) {
      if (this.liquids!.currentAmount() > 0.0001 && this.timer(1, 1)) { // Java timerFlow (DirectionLiquidBridge.java L13: timers++ → 1, after Block.timerDump=0); no other timer on this build in the port
        this.moveLiquidForward(false, this.liquids!.current());
      }
    }

    for (let i = 0; i < 4; i++) {
      const occ = this.occupied[i];
      if (occ === null || occ.rotation !== i || !occ.isValid() || occ.lastLink !== this) {
        this.occupied[i] = null;
      }
    }
  }

  acceptItem(_source: Building, _item: Item): boolean {
    // R5-D3: this block carries no items. Java never overrides acceptItem here
    // (DirectionLiquidBridge.java has none), so the BuildingComp base runs
    // (BuildingComp.java L870-872): `block.consumesItem(item)` is false (no
    // item consumers) and it returns false WITHOUT touching the null items
    // module. The inherited DuctBridge override dereferences `items!` and
    // crashed when a duct facing a linked reinforced-bridge-conduit called
    // moveForward → acceptItem.
    return false;
  }

  acceptLiquid(source: Building, liquid: Liquid): boolean {
    // Java DuctBridgeBuild.acceptLiquid (DirectionLiquidBridge.java L81-92)
    const link = this.findLink();
    //only accept if there's an output point, or it comes from a link
    if (link === null && !(source instanceof DirectionBridgeBuild && source.findLink() === this)) return false;

    const rel = relativeToEdgeOf(this, source.tile!);

    return (
      this.block.hasLiquids && this.team === source.team &&
      (this.liquids!.current() === liquid || this.liquids!.get(this.liquids!.current()) < 0.2) && rel !== this.rotation &&
      (this.occupied[(rel + 2) % 4] === null || this.occupied[(rel + 2) % 4] === source)
    );
  }

  draw(): void {
    // Java DuctBridgeBuild.draw (DirectionLiquidBridge.java L44-57); the bottom
    // region comes from drawCached (L39-41: Draw.rect(bottomRegion, x, y)) at
    // BuildingCacheLayer.normal=30 — drawn inline at the block pass; the
    // bridge is Draw.z(Layer.power - 1) = 69 (L54) — W21-A1: queued and
    // flushed at the renderer's Layer.darkness boundary (the Java sorted
    // position: over ground units 60, under power lasers 70 / darkness 80).
    if (!canDraw()) return;
    const bottom = cachedRegion(`${this.block.name}-bottom`);
    if (bottom !== null) Draw.rect(bottom, this.x, this.y);

    if (this.liquids!.currentAmount() > 0.001) {
      const pad = this.liquidPadding;
      drawTiledFrames(this.block.size, this.x, this.y, pad, pad, pad, pad,
        this.liquids!.current(), this.liquids!.currentAmount() / this.block.liquidCapacity);
    }

    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const dir = cachedRegion(`${this.block.name}-dir`);
    if (dir !== null) Draw.rect(dir, this.x, this.y, this.rotdeg());

    const link = this.findLink();
    if (link !== null) {
      queueZDraw(Layer.power - 1, () => {
        if (!canDraw()) return;
        Draw.z(Layer.power - 1);
        const liquid = this.liquids!.current();
        // Java L55: Tmp.c1.set(color).a(amount / capacity * color.a)
        const color = tmpC1.setc(liquid.color).aof(
          Math.min(1, this.liquids!.currentAmount() / this.block.liquidCapacity) * liquid.color.a,
        );
        this.drawBridge(this.rotation, this.x, this.y, link.x, link.y, color);
      });
    }
  }
}

// ===========================================================================
// LiquidBridge — bridge-conduit, phase-conduit (liquid ItemBridge)
// (class body placed after ItemBridgeBuild below — it extends that class)
// ===========================================================================

// ===========================================================================
// OverflowDuct — overflow-duct, underflow-duct
// ===========================================================================

/** OverflowDuct.OverflowDuctBuild (OverflowDuct.java L63-160). */
export class OverflowDuctBuild extends BehaviorBuild {
  /** Java field `progress` (renamed). */
  progressv = 0;
  current: Item | null = null;

  get speed(): number {
    return st<DuctStats>(this.block).speed ?? 5;
  }

  get invert(): boolean {
    return st<{ invert?: boolean }>(this.block).invert === true;
  }

  updateTile(): void {
    // Java OverflowDuctBuild.updateTile (OverflowDuct.java L74-95)
    this.progressv += (this.edelta() / this.speed) * 2;

    if (this.current !== null) {
      if (this.progressv >= 1 - 1 / this.speed) {
        const target = this.target();
        if (target !== null) {
          target.handleItem(this, this.current);
          this.cdump = this.cdump === 0 ? 2 : 0;
          this.items!.remove(this.current, 1);
          this.current = null;
          this.progressv %= 1 - 1 / this.speed;
        }
      }
    } else {
      this.progressv = 0;
    }

    if (this.current === null && this.items!.total > 0) {
      this.current = this.items!.first();
    }
  }

  target(): Building | null {
    // Java OverflowDuctBuild.target (OverflowDuct.java L98-132)
    if (this.current === null) return null;

    if (this.invert) { //Lots of extra code. Make separate UnderflowDuct class?
      const l = this.left();
      const r = this.right();
      const lc = l !== null && l.team === this.team && l.acceptItem(this, this.current);
      const rc = r !== null && r.team === this.team && r.acceptItem(this, this.current);

      if (lc && !rc) {
        return l;
      } else if (rc && !lc) {
        return r;
      } else if (lc && rc) {
        return this.cdump === 0 ? l : r;
      }
    }

    const front = this.front();
    if (front !== null && front.team === this.team && front.acceptItem(this, this.current)) {
      return front;
    }

    if (this.invert) return null;

    for (let i = -1; i <= 1; i++) {
      const dir = Mathf.mod(this.rotation + (((i + this.cdump + 1) % 3) - 1), 4);
      if (dir === this.rotation) continue;
      const other = this.nearbyRot(dir);
      if (other !== null && other.team === this.team && other.acceptItem(this, this.current)) {
        return other;
      }
    }

    return null;
  }

  acceptItem(source: Building, item: Item): boolean {
    // Java OverflowDuctBuild.acceptItem (OverflowDuct.java L134-138):
    // Edges.getFacingEdge(source.tile, tile).relativeTo(tile) == rotation
    void item;
    if (this.current !== null || this.items!.total !== 0) return false;
    const facing = Edges.getFacingEdge(source.block!, source.tile!.x, source.tile!.y, this.tile!);
    return Tile.relativeToCoords(facing.x, facing.y, this.tile!.x, this.tile!.y) === this.rotation;
  }

  handleItem(_source: Building, item: Item): void {
    // Java OverflowDuctBuild.handleItem (OverflowDuct.java L154-159)
    this.current = item;
    this.progressv = -1;
    this.items!.add(item, 1);
    this.noSleep();
  }

  removeStack(item: Item, amount: number): number {
    // Java OverflowDuctBuild.removeStack (OverflowDuct.java L141-145)
    const removed = super.removeStack(item, amount);
    if (item === this.current) this.current = null;
    return removed;
  }

  handleStack(item: Item, amount: number, source: unknown): void {
    // Java OverflowDuctBuild.handleStack (OverflowDuct.java L148-151)
    super.handleStack(item, amount, source);
    this.current = item;
  }

  draw(): void {
    // Java OverflowDuctBuild.draw (OverflowDuct.java L68-71)
    if (!canDraw()) return;
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const top = cachedRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y, this.rotdeg());
  }
}

// ===========================================================================
// ItemBridge (item-bridge, phase-conveyor)
// ===========================================================================

/**
 * Java ItemBridge.lastBuild (ItemBridge.java L41) — the most recently
 * player-placed bridge per block type; findLink auto-links to it while it has
 * no link of its own. Keyed by block name == Java's per-block-instance field.
 */
const lastItemBridgeByBlock = new Map<string, ItemBridgeBuild>();

/** Java ItemBridge.lastBuild (ItemBridge.java L41) — block-level read for
 *  drawPlace (production.ts itemBridgeDrawPlace, W13-F1 P1): the most
 *  recently player-placed build of this exact block type. */
export function lastPlacedItemBridge(block: Block): ItemBridgeBuild | null {
  return lastItemBridgeByBlock.get(block.name) ?? null;
}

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
    // Java ItemBridgeBuild.playerPlaced (ItemBridge.java L211-220)
    const link = this.findLink(this.tile!.x, this.tile!.y);
    if (this.linkValid(this.tile, link) && this.link !== link!.pos() && !this.proximity.includes(link!.build!)) {
      (link!.build as ItemBridgeBuild).configure(this.tile!.pos());
    }
    // Java L219: lastBuild = this (feeds the next placement's findLink).
    lastItemBridgeByBlock.set(this.block.name, this);
  }

  /**
   * Java ItemBridge.findLink (ItemBridge.java L167-173) — NOT a radial scan:
   * returns the last player-placed bridge of this exact type when it is in
   * line/range, valid, not this tile, and still unlinked; otherwise null.
   * (The old 4-direction scan auto-linked to ANY bridge in range and could
   * overwrite an existing link — R5-D4.)
   */
  findLink(x: number, y: number): Tile | null {
    const tile = world.tile(x, y);
    const lastBuild = lastItemBridgeByBlock.get(this.block.name) ?? null;
    if (tile !== null && lastBuild !== null && this.linkValid(tile, lastBuild.tile) && lastBuild.tile !== tile && lastBuild.link === -1) {
      return lastBuild.tile;
    }
    return null;
  }

  linkValid(tile: Tile | null, other: Tile | null, checkDouble = true): boolean {
    // Java v160.8 ItemBridge.java L150-167 (linkValid rework for linkSameType):
    // when linkSameType=false the bridge can link to ANY ItemBridge block
    // (range = the larger of both bridges' ranges; both sides must share
    // items XOR liquids). With the vanilla default linkSameType=true this
    // reduces exactly to the v159.7 same-type rule.
    const stats = st<ItemBridgeStats>(this.block);
    const linkSameType = stats.linkSameType !== false;
    if (other === null || tile === null) return false;

    // `block instanceof ItemBridge` == `build instanceof ItemBridgeBuild` (the
    // file's established equivalence — bridge/phase-conveyor/bridge-conveyor/
    // bridge-conduit/phase-conduit all use ItemBridgeBuild subclasses).
    const otherIsBridge = other.build instanceof ItemBridgeBuild;
    const tileIsBridge = tile.build instanceof ItemBridgeBuild;
    const otherBridgeRange = otherIsBridge ? (st<ItemBridgeStats>(other.block).range ?? this.range) : this.range;
    const tileBridgeRange = tileIsBridge ? (st<ItemBridgeStats>(tile.block).range ?? this.range) : this.range;
    if (!this.positionsValid(tile.x, tile.y, other.x, other.y, linkSameType ? this.range : Math.max(tileBridgeRange, otherBridgeRange))) return false;

    if (!linkSameType) {
      // false if at least 1 module isn't shared (Java v160.8 L156-158)
      if (!((tile.block.hasItems && other.block.hasItems) || (tile.block.hasLiquids && other.block.hasLiquids))) return false;
    }

    // The second clause covers tiles that are not themselves ItemBridges
    // (e.g. drawPlace previews): then `other` only needs to be this block
    // type. `tile.build instanceof ItemBridgeBuild` == `tile.block()
    // instanceof ItemBridge` (bridge/phase-conveyor/bridge-conveyor/
    // bridge-conduit/phase-conduit).
    return (
      ((linkSameType ? other.block === tile.block && tile.block === this.block
        : tileIsBridge && otherIsBridge) ||
        (!(tile.build instanceof ItemBridgeBuild) && other.block === this.block)) &&
      (other.team() === tile.team() || tile.block !== this.block) &&
      (!checkDouble || (other.build as ItemBridgeBuild).link !== tile.pos())
    );
  }

  positionsValid(x1: number, y1: number, x2: number, y2: number, baseRange = this.range): boolean {
    // Java v160.8 ItemBridge.java L170-180: range check parameterized by
    // baseRange (== range unless cross-type linking merges both ranges).
    if (x1 === x2) {
      return Math.abs(y1 - y2) <= baseRange;
    } else if (y1 === y2) {
      return Math.abs(x1 - x2) <= baseRange;
    } else {
      return false;
    }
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
    // Java v160.8 ItemBridge.java L438: && (!noAcceptDisabled || enabled) —
    // noAcceptDisabled bridges (bridge-conduit, phase-conduit) stop accepting
    // items while disabled (power loss / logic control).
    return this.block.hasItems && this.team === source.team && this.items!.total < this.block.itemCapacity
      && (st<ItemBridgeStats>(this.block).noAcceptDisabled !== true || this.enabled)
      && this.checkAccept(source, world.tile(this.link));
  }

  canDumpLiquid(to: Building, _liquid: Liquid): boolean {
    void _liquid;
    return this.checkDump(to);
  }

  acceptLiquid(source: Building, liquid: Liquid): boolean {
    // Java ItemBridgeBuild.acceptLiquid (v160.8 ItemBridge.java L444-450) —
    // defined on the item-bridge base and inherited by LiquidBridgeBuild
    // (bridge-conduit/phase-conduit): a linked bridge accepts only matching /
    // nearly-empty liquid, never from the side it outputs to (checkAccept);
    // an unlinked bridge accepts nothing (checkAccept → false). v160.8 adds
    // (!noAcceptDisabled || enabled) — disabled conduits accept no liquid.
    return this.block.hasLiquids && this.team === source.team
      && (st<ItemBridgeStats>(this.block).noAcceptDisabled !== true || this.enabled)
      && (this.liquids!.current() === liquid || this.liquids!.get(this.liquids!.current()) < 0.2)
      && this.checkAccept(source, world.tile(this.link));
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
      return true;
    }

    // Java ItemBridgeBuild.checkDump (ItemBridge.java L488-491): with a
    // valid link, do not dump toward the link's side (rel != rel2).
    const rel = this.relativeTo(other!.x, other!.y);
    const rel2 = this.relativeTo(to.tileX, to.tileY);
    return rel !== rel2;
  }

  shouldConsume(): boolean {
    // Java ItemBridgeBuild.shouldConsume (ItemBridge.java L495-497) — bridges
    // (phase-conveyor/phase-conduit) only draw power with a valid link.
    return this.hadValidLink && this.enabled;
  }

  drawSelect(): void {
    // Java ItemBridgeBuild.drawSelect (ItemBridge.java L223-231): the active
    // link line + one per incoming bridge.
    const linkTile = world.tile(this.link);
    if (this.linkValid(this.tile, linkTile)) {
      this.drawInput(linkTile!);
    }
    for (const pos of this.incoming) {
      const t = world.tile(pos);
      if (t !== null) this.drawInput(t);
    }
    Draw.reset();
  }

  protected drawInput(other: Tile): void {
    // Java ItemBridgeBuild.drawInput (ItemBridge.java L233-266) — the animated
    // input link (gray background pass, then the colored pass with the
    // traveling arrow).
    if (!this.linkValid(this.tile, other, false)) return;
    const linked = other.pos() === this.link;

    // Tmp.v2.trns(tile.angleTo(other), 2f)
    const ang = angleTo(this.tile!.worldx(), this.tile!.worldy(), other.worldx(), other.worldy());
    const v2x = Math.cos((ang * Math.PI) / 180) * 2;
    const v2y = Math.sin((ang * Math.PI) / 180) * 2;
    const tx = this.tile!.drawx(), ty = this.tile!.drawy();
    const ox = other.drawx(), oy = other.drawy();
    const alpha = Math.abs((linked ? 100 : 0) - (Time.time * 2) % 100) / 100;
    const x = Mathf.lerp(ox, tx, alpha);
    const y = Mathf.lerp(oy, ty, alpha);

    const otherLink = linked ? other : this.tile!;
    const rel = (linked ? this.tile! : other).absoluteRelativeTo(otherLink.x, otherLink.y);

    // draw "background"
    Draw.color(Pal.gray);
    Lines.stroke(2.5);
    Lines.squareRot(ox, oy, 2, 45);
    Lines.stroke(2.5);
    Lines.line(tx + v2x, ty + v2y, ox - v2x, oy - v2y);

    const color = linked ? Pal.place : Pal.accent;

    // draw foreground colors
    Draw.color(color);
    Lines.stroke(1);
    Lines.line(tx + v2x, ty + v2y, ox - v2x, oy - v2y);

    Lines.squareRot(ox, oy, 2, 45);
    Draw.mixcol(color, 1);
    Draw.color();
    const arrow = cachedRegion(`${this.block.name}-arrow`);
    if (arrow !== null) Draw.rect(arrow, x, y, rel * 90);
    Draw.mixcol(null);
  }

  drawConfigure(): void {
    // Java ItemBridgeBuild.drawConfigure (ItemBridge.java L269-283): every
    // linkable tile in range gets a select square (pulsing when unlinked).
    drawfSelectLocal(this.x, this.y, (this.block.size * tilesize) / 2 + 2, Pal.accent);

    for (let i = 1; i <= this.range; i++) {
      for (let j = 0; j < 4; j++) {
        const other = this.tile!.nearby(Geometry.d4xi(j) * i, Geometry.d4yi(j) * i);
        if (other !== null && this.linkValid(this.tile, other)) {
          const linked = other.pos() === this.link;

          drawfSelectLocal(other.drawx(), other.drawy(),
            (other.block!.size * tilesize) / 2 + 2 + (linked ? 0 : Mathf.absin(Time.time, 4, 1)),
            linked ? Pal.place : Pal.breakInvalid);
        }
      }
    }
  }

  onConfigureBuildTapped(other: Building): boolean {
    // Java ItemBridgeBuild.onConfigureBuildTapped (ItemBridge.java L286-303):
    // reverse connection when the other bridge links here; toggle the link
    // when linkValid (returning false skips the config UI).
    if (other instanceof ItemBridgeBuild && other.link === this.pos()) {
      this.configure(other.pos());
      other.configure(-1);
      return true;
    }

    if (this.linkValid(this.tile, other.tile)) {
      if (this.link === other.pos()) {
        this.configure(-1);
      } else {
        this.configure(other.pos());
      }
      return false;
    }
    return true;
  }

  draw(): void {
    // Java ItemBridgeBuild.draw (ItemBridge.java L371-421): super.draw() (the
    // base region) is submitted by BlockRenderer's Draw.z(Layer.block)
    // (BlockRenderer.java L721) — z=30, drawn inline at the block pass; the
    // bridge span/end caps/arrows go to Draw.z(Layer.power) (L374) = 70 —
    // ABOVE every block (30) and ground unit (60), under the darkness overlay
    // (80). W21-A1: the span is queued at Layer.power and flushed at the
    // renderer's Layer.darkness boundary (the Java sorted-batch position,
    // alongside the power-node lasers queued by powerblocks.ts).
    if (!canDraw()) return;
    const base = cachedRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    // W27-C1: MindustryX patch 0014 ItemBridge.java draw — `if(items != null
    // && RenderExt.hiddenItemTransparency > 0)`: every item held by the
    // bridge during a transport drawn as a translucent icon stack under the
    // span (z = Layer.power + 0.1, one 4x4 icon per item unit, 0.6 apart).
    const alpha = hiddenItemTransparencyPref.get() / 100;
    if (this.items !== null && alpha > 0) {
      queueZDraw(Layer.power + 0.1, () => this.drawHiddenHeldItems(alpha));
    }

    queueZDraw(Layer.power, () => this.drawBridgeSpan());
  }

  /**
   * W27-C1: MindustryX patch 0014 ItemBridge.java draw — the held-item icon
   * stack: `for(iid < items.length()) for(itemid <= items.get(iid)) Draw.rect
   * (content.item(iid).fullIcon, x, y - tilesize/2 + 1 + 0.6f*loti++, 4, 4)`
   * at Draw.color(white, alpha).
   */
  private drawHiddenHeldItems(alpha: number): void {
    Draw.color(Color.white, alpha);
    const items = this.items!;
    let loti = 0;
    for (let iid = 0; iid < items.length(); iid++) {
      const count = items.getId(iid);
      for (let stack = 1; stack <= count; stack++) {
        const item = content.get<Item>(ContentType.item, iid);
        const itemRegion = item !== undefined ? cachedRegion(item.icon()) : null;
        if (itemRegion !== null) {
          Draw.rect(itemRegion, this.x, this.y - tilesize / 2 + 1 + 0.6 * (loti++), 4, 4);
        } else {
          loti++; // keep the stack spacing identical when a region is missing
        }
      }
    }
    Draw.reset();
  }

  /** Java ItemBridgeBuild.draw bridge portion (ItemBridge.java L374-420) at z=Layer.power. */
  private drawBridgeSpan(): void {
    if (!canDraw()) return;
    Draw.z(Layer.power);

    const other = world.tile(this.link);
    if (!this.linkValid(this.tile, other)) return;
    if (renderer.bridgeOpacity === 0) return;

    const i = this.relativeTo(other!.x, other!.y);
    const stats = st<ItemBridgeStats>(this.block);

    if (stats.pulse === true) {
      Draw.colorLerp(Color.white, Color.black, Mathf.absin(Time.time, 6, 0.07));
    }

    const warmup = this.block.hasPower ? this.warmup() : 1;

    Draw.alpha((stats.fadeIn !== false ? Math.max(warmup, 0.25) : 1) * renderer.bridgeOpacity);

    const end = cachedRegion(`${this.block.name}-end`);
    if (end !== null) {
      Draw.rect(end, this.x, this.y, i * 90 + 90);
      Draw.rect(end, other!.drawx(), other!.drawy(), i * 90 + 270);
    }

    // Java L394-402: textured bridge line between half-tile insets. The port
    // has no textured Lines, but links are always axis-aligned, so the span is
    // a stretched quad (same approach as DirectionBridge.drawBridge).
    const bridge = cachedRegion(`${this.block.name}-bridge`);
    const bridgeWidth = stats.bridgeWidth ?? 6.5;
    const dx = Geometry.d4xi(i), dy = Geometry.d4yi(i);
    const x1 = this.x + dx * (tilesize / 2), y1 = this.y + dy * (tilesize / 2);
    const x2 = other!.worldx() - dx * (tilesize / 2), y2 = other!.worldy() - dy * (tilesize / 2);
    if (bridge !== null) {
      Draw.rect(bridge, (x1 + x2) / 2, (y1 + y2) / 2, Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)), bridgeWidth, i * 90);
    } else {
      Lines.stroke(bridgeWidth);
      Lines.line(x1, y1, x2, y2);
    }

    const dist = Math.max(Math.abs(other!.x - this.tile!.x), Math.abs(other!.y - this.tile!.y)) - 1;

    Draw.color();

    // Java L408-418: moving arrows. Lod.l1 is active at every normal zoom
    // (Lod.java: alpha1 = 1 at >= 1.6 px/world unit), so drawn unconditionally
    // (same call as DirectionBridge.drawBridge).
    const arrow = cachedRegion(`${this.block.name}-arrow`);
    if (arrow !== null) {
      const arrowSpacing = stats.arrowSpacing ?? 4;
      const arrowOffset = stats.arrowOffset ?? 2;
      const arrowPeriod = stats.arrowPeriod ?? 0.4;
      const arrowTimeScl = stats.arrowTimeScl ?? 6.2;
      const arrows = Math.trunc(dist * tilesize / arrowSpacing);
      for (let a = 0; a < arrows; a++) {
        Draw.alpha(Mathf.absin(a - this.time / arrowTimeScl, arrowPeriod, 1) * warmup * renderer.bridgeOpacity);
        Draw.rect(arrow,
          this.x + dx * (tilesize / 2 + a * arrowSpacing + arrowOffset),
          this.y + dy * (tilesize / 2 + a * arrowSpacing + arrowOffset),
          i * 90);
      }
    }

    Draw.reset();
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
 * BufferedItemBridge.java fields (L12-14) — read through st() (blocks.ts
 * overrides both for bridge-conveyor: speed 74, bufferCapacity 14).
 */
export interface BufferedItemBridgeStats {
  /** BufferedItemBridge.speed (Java class default 40; Blocks.java L2111: 74). */
  speed?: number;
  /** BufferedItemBridge.bufferCapacity (Java default 50; Blocks.java L2111: 14). */
  bufferCapacity?: number;
}

/**
 * BufferedItemBridge.BufferedItemBridgeBuild (bridge-conveyor) — ItemBridge
 * fields plus an ItemBuffer of `bufferCapacity` TimeItem entries.
 */
export class BufferedItemBridgeBuild extends ItemBridgeBuild {
  /** Java L33: new ItemBuffer(bufferCapacity) — sized from the block stat
   * (bridge-conveyor: 14, Blocks.java L2111/blocks.ts L2567); the old 50
   * hardcode made the buffer 3.5x too large. Lazy like JunctionBuild._buffer
   * (block is unset during field initialization). */
  protected _buffer: ItemBuffer | null = null;

  get buffer(): ItemBuffer {
    if (this._buffer === null) this._buffer = new ItemBuffer(st<BufferedItemBridgeStats>(this.block).bufferCapacity ?? 50);
    return this._buffer;
  }

  /**
   * W27-C1: MindustryX patch 0014 BufferedItemBridge.java draw — super.draw()
   * (base sprite + held-item stack + span) then `if(hiddenItemTransparency
   * > 0)`: the ItemBuffer's in-transit items lerped along the bridge span
   * (z = Layer.power + 0.1) — the bridge-conveyor carry visualization.
   */
  draw(): void {
    super.draw();
    const alpha = hiddenItemTransparencyPref.get() / 100;
    if (alpha <= 0) return;
    queueZDraw(Layer.power + 0.1, () => this.drawHiddenBufferedItems(alpha));
  }

  /**
   * W27-C1: patch 0014 BufferedItemBridge.java — beg/end = the bridge
   * half-tile insets toward the linked end; each buffered item at
   * p = min((now-time)*timeScale/speed, (bufferCapacity-i)/bufferCapacity)
   * lerped between them, `Draw.alpha(v/100)` + one 4x4 icon.
   */
  private drawHiddenBufferedItems(alpha: number): void {
    const other = world.tile(this.link);
    if (!this.linkValid(this.tile, other)) return;

    const stats = st<BufferedItemBridgeStats>(this.block);
    const speed = stats.speed ?? 40;
    const bufferCapacity = stats.bufferCapacity ?? 50;
    const timeScale = this.timeScaleValue();

    const i = this.relativeTo(other!.x, other!.y);
    let ex = other!.worldx() - this.x - Geometry.d4xi(i) * tilesize / 2;
    let ey = other!.worldy() - this.y - Geometry.d4yi(i) * tilesize / 2;
    const warmup = state.isEditor ? 1 : this.warmup();
    ex *= warmup;
    ey *= warmup;
    const begx = this.x + Geometry.d4xi(i) * tilesize / 2;
    const begy = this.y + Geometry.d4yi(i) * tilesize / 2;
    const endx = this.x + ex;
    const endy = this.y + ey;

    const buf = this.buffer;
    for (let k = 0; k < buf.index; k++) {
      const entry = buf.buffer[k];
      if (entry === undefined) break;
      const item = content.get<Item>(ContentType.item, entry.id);
      if (item === undefined) continue;
      const p = Math.min(
        (Time.time - entry.time) * timeScale / speed,
        (bufferCapacity - k) / bufferCapacity,
      );
      Draw.alpha(alpha);
      const itemRegion = cachedRegion(item.icon());
      if (itemRegion !== null) {
        Draw.rect(itemRegion, Mathf.lerp(begx, endx, p), Mathf.lerp(begy, endy, p), 4, 4);
      }
    }
    Draw.reset();
  }

  updateTransport(other: Building): void {
    if (this.buffer.accepts() && this.items!.total > 0) {
      this.buffer.accept(this.items!.take()!);
    }

    // Java L41: buffer.poll(speed / timeScale) — BufferedItemBridge.speed
    // (bridge-conveyor: 74, Blocks.java L2111/blocks.ts L2565); the old 40
    // hardcode ran the bridge ~1.85x too slow.
    const item = this.buffer.poll((st<BufferedItemBridgeStats>(this.block).speed ?? 40) / this.timeScaleValue());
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

/** LiquidBridge.LiquidBridgeBuild (LiquidBridge.java L19-32) — bridge-conduit, phase-conduit. */
export class LiquidBridgeBuild extends ItemBridgeBuild {
  override updateTransport(other: Building): void {
    // Java L23-26: if(warmup >= 0.25f){ moved |= moveLiquid(other, current) > 0.05f; }
    if (this.warmupv >= 0.25) {
      this.moved = this.moveLiquid(other, this.liquids!.current()) > 0.05 || this.moved;
    }
  }

  override doDump(): void {
    // Java L29-31
    this.dumpLiquid(this.liquids!.current(), 1);
  }
}

// ===========================================================================
// DuctRouter (duct-router) — sorter-config router, persists sortItem
// ===========================================================================

/**
 * mindustry DuctRouter.DuctRouterBuild — version 1, s(sortItem).
 * Java DuctRouter extends Block (NOT Router): the whole body is its own
 * progress/current/target logic (DuctRouter.java L76-208), so this port extends
 * BehaviorBuild directly instead of reusing RouterBuild.
 */
export class DuctRouterBuild extends BehaviorBuild {
  sortItem: Item | null = null;
  /** Java field `progress` (renamed). */
  progressv = 0;
  current: Item | null = null;

  get speed(): number {
    // Java DuctRouter.speed = 5f; Blocks.java sets 4 (duct-router).
    return st<{ speed?: number }>(this.block).speed ?? 5;
  }

  config(): Item | null {
    return this.sortItem;
  }

  updateTile(): void {
    // Java DuctRouterBuild.updateTile (DuctRouter.java L101-121)
    this.progressv += (this.edelta() / this.speed) * 2;

    if (this.current !== null) {
      if (this.progressv >= 1 - 1 / this.speed) {
        const target = this.target();
        if (target !== null) {
          target.handleItem(this, this.current);
          this.items!.remove(this.current, 1);
          this.current = null;
          this.progressv %= 1 - 1 / this.speed;
        }
      }
    } else {
      this.progressv = 0;
    }

    if (this.current === null && this.items!.total > 0) {
      this.current = this.items!.first();
    }
  }

  target(): Building | null {
    // Java DuctRouterBuild.target (DuctRouter.java L138-157) — sort-aware
    // round-robin: when sortItem is set, matching items go front, others sideways.
    if (this.current === null) return null;

    const dump = this.cdump;

    for (let i = 0; i < this.proximity.length; i++) {
      const other = this.proximity[(i + dump) % this.proximity.length];
      const rel = this.relativeTo(other);

      if (
        !(this.sortItem !== null && (this.current === this.sortItem) !== (rel === this.rotation)) &&
        !(rel === (this.rotation + 2) % 4) && other.team === this.team && other.acceptItem(this, this.current)
      ) {
        this.incrementDump(this.proximity.length);
        return other;
      }

      this.incrementDump(this.proximity.length);
    }

    return null;
  }

  acceptItem(source: Building, item: Item): boolean {
    // Java DuctRouterBuild.acceptItem (DuctRouter.java L159-163): back-only.
    void item;
    if (this.current !== null || this.items!.total !== 0) return false;
    const facing = Edges.getFacingEdge(source.block!, source.tile!.x, source.tile!.y, this.tile!);
    return Tile.relativeToCoords(facing.x, facing.y, this.tile!.x, this.tile!.y) === this.rotation;
  }

  removeStack(item: Item, amount: number): number {
    // Java DuctRouterBuild.removeStack (DuctRouter.java L165-170)
    const removed = super.removeStack(item, amount);
    if (item === this.current) this.current = null;
    return removed;
  }

  handleStack(item: Item, amount: number, source: unknown): void {
    // Java DuctRouterBuild.handleStack (DuctRouter.java L172-176)
    super.handleStack(item, amount, source);
    this.current = item;
  }

  handleItem(_source: Building, item: Item): void {
    // Java DuctRouterBuild.handleItem (DuctRouter.java L178-184)
    this.current = item;
    this.progressv = -1;
    this.items!.add(item, 1);
    this.noSleep();
  }

  draw(): void {
    // Java DuctRouterBuild.draw (DuctRouter.java L83-92): base region, then
    // either the sort item's colored center square or the rotated top sprite.
    // (No in-transit item is drawn; Java Router has no draw override either —
    // Router.java L29-130 — items vanish inside both. v160.8 DuctRouter.java
    // L83-92 is identical.)
    if (!canDraw()) return;
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.sortItem !== null) {
      Draw.color(this.sortItem.color);
      Draw.rect('center', this.x, this.y);
      Draw.color();
    } else {
      const top = cachedRegion(`${this.block.name}-top`);
      if (top !== null) Draw.rect(top, this.x, this.y, this.rotdeg());
    }
  }

  drawSelect(): void {
    // Java DuctRouterBuild.drawSelect (DuctRouter.java L95-98) →
    // drawItemSelection.
    drawItemSelectionAt(this, this.sortItem);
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
  /** Java unloadTimer (DirectionalUnloader.java L88) — rate accumulator. */
  unloadTimer = 0;

  get speed(): number {
    // Java DirectionalUnloader.speed (L25, default 1; blocks.ts: 4).
    return st<{ speed?: number }>(this.block).speed ?? 1;
  }

  get allowCoreUnload(): boolean {
    // Java DirectionalUnloader.allowCoreUnload (L26, default false) — a BLOCK
    // field, never the rules (Unloader.java uses rules; this one does not).
    return st<{ allowCoreUnload?: boolean }>(this.block).allowCoreUnload === true;
  }

  updateTile(): void {
    // Java DirectionalUnloaderBuild.updateTile (DirectionalUnloader.java
    // L93-120): rate-limited forward-only unloading with item rotation.
    this.unloadTimer += this.edelta();
    if (this.unloadTimer >= this.speed) {
      const front = this.front();
      const back = this.back();

      if (
        front !== null && back !== null && back.items !== null &&
        front.team === this.team && back.team === this.team && back.canUnload() &&
        (this.allowCoreUnload || !(back instanceof CoreBuild || (back instanceof StorageBuild && back.linkedCore !== null)))
      ) {
        if (this.unloadItem === null) {
          // rotate through all item types, starting at `offset` (Java L98-110)
          const itemc = content.count(ContentType.item);
          for (let i = 0; i < itemc; i++) {
            const item = content.get<Item>(ContentType.item, (i + this.offset) % itemc);
            if (item !== null && back.items.has(item) && front.acceptItem(this, item)) {
              front.handleItem(this, item);
              back.items.remove(item, 1);
              back.itemTaken(item);
              this.offset = item.id + 1;
              break;
            }
          }
        } else if (back.items.has(this.unloadItem) && front.acceptItem(this, this.unloadItem)) {
          // Java L111-115: the configured item, when present.
          front.handleItem(this, this.unloadItem);
          back.items.remove(this.unloadItem, 1);
          back.itemTaken(this.unloadItem);
        }
      }

      this.unloadTimer %= this.speed;
    }
  }

  draw(): void {
    // Java DirectionalUnloaderBuild.draw (DirectionalUnloader.java
    // L123-136): base + rotated top, then the colored center when
    // configured, else the rotated arrow.
    if (!canDraw()) return;
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    const top = cachedRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y, this.rotdeg());

    if (this.unloadItem !== null) {
      Draw.color(this.unloadItem.color);
      // Java @Load("@-center", fallback "unloader-center") (L21)
      const center = cachedRegion(`${this.block.name}-center`) ?? cachedRegion('unloader-center');
      if (center !== null) Draw.rect(center, this.x, this.y);
      Draw.color();
    } else {
      const arrow = cachedRegion(`${this.block.name}-arrow`);
      if (arrow !== null) Draw.rect(arrow, this.x, this.y, this.rotdeg());
    }
  }

  drawSelect(): void {
    // Java DirectionalUnloaderBuild.drawSelect (L139-142) →
    // drawItemSelection.
    drawItemSelectionAt(this, this.unloadItem);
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

/** Conduit.ConduitBuild — autotiled conduit with smoothed liquid (Conduit.java L155-268). */
export class ConduitBuild extends LiquidBlockBuild {
  /** Java ConduitBuild fields (Conduit.java L156-158). */
  smoothLiquid = 0;
  blendbits = 0;
  xscl = 1;
  yscl = 1;
  blending = 0;
  capped = false;
  backCapped = false;

  get leaks(): boolean {
    return st<LiquidConduitStats>(this.block).leaks !== false;
  }

  /** Java `block instanceof ArmoredConduit` (plated-conduit, reinforced-conduit). */
  get armored(): boolean {
    return armoredConduitNames.has(this.block.name);
  }

  get padCorners(): boolean {
    // Conduit.padCorners (Conduit.java L42)
    return st<LiquidConduitStats>(this.block).padCorners !== false;
  }

  updateTile(): void {
    // Java ConduitBuild.updateTile (Conduit.java L248-257)
    this.smoothLiquid = lerpDelta(this.smoothLiquid, this.liquids!.currentAmount() / this.block.liquidCapacity, 0.05);

    if (this.liquids!.currentAmount() > 0.0001 && this.timer(1, 1)) { // Java timerFlow (Conduit.java L30: timers++ → 1, after Block.timerDump=0); conduit builds use no other timer in the port
      this.moveLiquidForward(this.leaks, this.liquids!.current());
      this.noSleep();
    } else {
      this.sleep();
    }
  }

  onProximityUpdate(): void {
    // Java ConduitBuild.onProximityUpdate (Conduit.java L225-238)
    super.onProximityUpdate();

    const bits = buildBlending(this.tile!, this.rotation, (tile, rotation, ox, oy, orot, oblock) =>
      this.armored
        ? armoredConduitBlends(tile, rotation, ox, oy, orot, oblock)
        : conduitBlends(tile, rotation, ox, oy, orot, oblock));
    this.blendbits = bits[0];
    this.xscl = bits[1];
    this.yscl = bits[2];
    this.blending = bits[4];

    const next = this.front();
    const prev = this.back();
    this.capped = next === null || next.team !== this.team || !next.block!.hasLiquids;
    this.backCapped = this.blendbits === 0 && (prev === null || prev.team !== this.team || !prev.block!.hasLiquids);
  }

  acceptLiquid(source: Building, liquid: Liquid): boolean {
    // Java ConduitBuild.acceptLiquid (Conduit.java L241-245): no liquid mixing
    // unless nearly empty, no back-flow from the block this conduit outputs
    // to, and wake the conduit so it can flow this tick (noSleep).
    this.noSleep();
    const base =
      (this.liquids!.current() === liquid || this.liquids!.currentAmount() < 0.2) &&
      (this.tile === null || source === this || (source.relativeTo(this.tile.x, this.tile.y) + 2) % 4 !== this.rotation);
    if (!this.armored) return base;
    // Java ArmoredConduitBuild.acceptLiquid (ArmoredConduit.java L23-27) —
    // armored conduits (plated/reinforced) additionally only take liquid from
    // conduits, reinforced bridge-conduits and liquid junctions, or from their
    // back side, or from non-adjacent sources. Java's `source.block instanceof
    // Conduit | DirectionLiquidBridge | LiquidJunction` maps to the port's
    // build classes (conduit/pulse-conduit/plated-conduit/reinforced-conduit →
    // ConduitBuild; reinforced-bridge-conduit → DirectionLiquidBridgeBuild;
    // liquid-junction/reinforced-liquid-junction → LiquidJunctionBuild).
    return base && (
      this.tile === null ||
      source instanceof ConduitBuild ||
      source instanceof DirectionLiquidBridgeBuild ||
      source instanceof LiquidJunctionBuild ||
      source.tile!.absoluteRelativeTo(this.tile.x, this.tile.y) === this.rotation ||
      !source.proximity.includes(this)
    );
  }

  draw(): void {
    // W21-A1: Java ConduitBuild.draw() → draw(false) (Conduit.java L166-168)
    // submits the blend loop at z=Layer.blockUnder=29.5 (L176-182) and the
    // body (liquid + topRegions) at z=Layer.block=30 (L184-188). Only the
    // body belongs to the z=30 block pass here; the blend tops are queued
    // BELOW every block by drawUnderDynamic (blockrenderer's under pre-pass
    // flushes them before the walls layer, the Java sorted-batch position —
    // this is the fix for conduit sprites overlapping adjacent buildings).
    if (!canDraw()) return;
    Draw.z(Layer.block);
    drawScl(this.xscl, this.yscl);
    this.drawAt(this.x, this.y, this.blendbits, this.rotation, SliceMode.none, false);
    Draw.reset();
  }

  /** Java ConduitBuild.drawCached (Conduit.java L161-163) → draw(true): botRegions + blend bottoms + caps at BuildingCacheLayer.under (29.5). */
  drawCached(): void {
    if (!canDraw()) return;
    this.drawConduit(true);
  }

  /**
   * W21-A1 hook: Java ConduitBuild.draw(false) blend loop (Conduit.java
   * L176-182) at z=Layer.blockUnder — the sliced TOP halves reaching into
   * neighbor tiles, sorting UNDER every z=30 block sprite like Java.
   */
  drawUnderDynamic(): void {
    queueZDraw(Layer.blockUnder, () => {
      if (!canDraw()) return;
      Draw.z(Layer.blockUnder);
      this.drawConduitBlends(false);
    });
  }

  /**
   * Java ConduitBuild.draw(boolean under) (Conduit.java L170-194) — the
   * cached under pass (under=true: botColor tint + blend bottoms + body
   * bottom + caps). The dynamic blend tops live in drawUnderDynamic.
   */
  protected drawConduit(under: boolean): void {
    const r = this.rotation;
    const name = this.block.name;

    if (under) Draw.color(conduitBotColor(this.block));

    //draw extra conduits facing this one for tiling purposes (Conduit.java L177-182)
    Draw.z(Layer.blockUnder);
    this.drawConduitBlends(under);

    Draw.z(Layer.block);

    drawScl(this.xscl, this.yscl);
    this.drawAt(this.x, this.y, this.blendbits, r, SliceMode.none, under);
    Draw.reset();

    if (!under) return;

    // caps (Conduit.java L192-193) — under pass only
    const cap = cachedRegion(`${name}-cap`);
    if (cap !== null) {
      if (this.capped) Draw.rect(cap, this.x, this.y, this.rotdeg());
      if (this.backCapped) Draw.rect(cap, this.x, this.y, this.rotdeg() + 180);
    }
  }

  /** Java Conduit.java L177-182 — the blend loop (sliced halves at 0.75 tile into the neighbor). */
  protected drawConduitBlends(under: boolean): void {
    const r = this.rotation;
    for (let i = 0; i < 4; i++) {
      if ((this.blending & (1 << i)) !== 0) {
        const dir = r - i;
        this.drawAt(
          this.x + Geometry.d4xi(dir) * tilesize * 0.75,
          this.y + Geometry.d4yi(dir) * tilesize * 0.75,
          0, i === 0 ? r : dir, i !== 0 ? SliceMode.bottom : SliceMode.top, under,
        );
      }
    }
  }

  /** Java ConduitBuild.drawAt (Conduit.java L196-222). */
  protected drawAt(x: number, y: number, bits: number, rotation: number, slice: number, under: boolean): void {
    const name = this.block.name;
    const angle = rotation * 90;
    if (under) {
      const r = sliced(conduitBotRegion(name, bits), slice);
      if (r !== null) Draw.rect(r, x, y, angle);
    } else {
      const offset = this.yscl === -1 ? 3 : 0;

      const liquid = this.liquids!.current();
      const frame = liquid.getAnimationFrame();
      const gas = liquid.gas ? 1 : 0;
      let ox = 0;
      let oy = 0;
      const wrapRot = (rotation + offset) % 4;
      let liquidr: TextureRegion | null = cachedRegion(`fluid-${gas === 1 ? 'gas' : 'liquid'}-${frame}`);
      if (bits === 1 && this.padCorners) {
        const padded = conduitRotateRegion(wrapRot, gas, frame);
        if (padded !== null) liquidr = padded;
        ox = conduitRotateOffsets[wrapRot][0];
        oy = conduitRotateOffsets[wrapRot][1];
      }

      //the drawing state machine sure was a great design choice with no
      //downsides or hidden behavior!!! (Conduit.java L214-218)
      const xscl = Draw.xscl, yscl = Draw.yscl;
      drawScl(1, 1);
      drawfLiquid(sliced(liquidr, slice), x + ox, y + oy, this.smoothLiquid, tmpC1.setc(liquid.color).aof(1));
      drawScl(xscl, yscl);

      const r = sliced(conduitTopRegion(name, bits), slice);
      if (r !== null) Draw.rect(r, x, y, angle);
    }
  }
}

/** LiquidRouter / liquid containers — dumps all directions (LiquidRouter.java L23-44). */
export class LiquidRouterBuild extends LiquidBlockBuild {
  get liquidPadding(): number {
    // LiquidRouter.liquidPadding (LiquidRouter.java L8)
    return st<{ liquidPadding?: number }>(this.block).liquidPadding ?? 0;
  }

  updateTile(): void {
    // Java LiquidRouterBuild.updateTile (LiquidRouter.java L25-27)
    this.dumpLiquid(this.liquids!.current());
  }

  acceptLiquid(_source: Building, liquid: Liquid): boolean {
    // Java LiquidRouterBuild.acceptLiquid (LiquidRouter.java L40-43) — no
    // consumer involved: accept the same liquid or when nearly empty. The
    // base (building.ts L1386 `hasLiquids && consumesLiquid`) made every
    // liquid router/container/tank reject ALL input (they have no consumer).
    return this.liquids!.current() === liquid || this.liquids!.currentAmount() < 0.2;
  }

  draw(): void {
    // Java LiquidRouterBuild.draw (LiquidRouter.java L30-38)
    if (!canDraw()) return;
    const bottom = cachedRegion(`${this.block.name}-bottom`);
    if (bottom !== null) Draw.rect(bottom, this.x, this.y);

    if (this.liquids!.currentAmount() > 0.001) {
      const pad = this.liquidPadding;
      drawTiledFrames(this.block.size, this.x, this.y, pad, pad, pad, pad,
        this.liquids!.current(), this.liquids!.currentAmount() / this.block.liquidCapacity);
    }

    const region = cachedRegion(this.block.name);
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
    const region = cachedRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

// ===========================================================================
// sandbox source/void blocks
// ===========================================================================

/** ItemSource — infinite configured item supply. */
export class ItemSourceBuild extends BehaviorBuild {
  sourceItem: Item | null = null;

  // W17-A11 (R9-29): Java ItemSourceBuild.draw (ItemSource.java L77-87) —
  // unconfigured: the "cross-full" placeholder region; configured: the whole
  // tile filled with the item's color (Fill.square, tilesize/2 - 0.00001f).
  // super.draw() (BuildingComp.draw L1276-1284) then draws the block region —
  // the item-source FRAME with its transparent center — on TOP, so the fill
  // shows through the middle. The port draws the base region directly
  // (blockrenderer dispatches override builds to build.draw() and handles
  // drawTeamTop itself; ItemSource has no team region).
  draw(): void {
    if (!canDraw()) return;
    if (this.sourceItem === null) {
      // Java: Draw.rect("cross-full", x, y)
      const cross = cachedRegion('cross-full');
      if (cross !== null) Draw.rect(cross, this.x, this.y);
    } else {
      Draw.color(this.sourceItem.color);
      Fill.square(this.x, this.y, tilesize / 2 - 0.00001);
      Draw.color();
    }
    const base = cachedRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
  }

  // W17-A11 (R9-29): Java ItemSourceBuild.drawSelect (ItemSource.java
  // L84-87): super.drawSelect() is a no-op for ItemSource (no drawOverlay /
  // unit-factory text), so only drawItemSelection(outputItem) remains —
  // BuildingComp.drawItemSelection (BuildingComp.java L1255-1263), duplicated
  // here like BeamDrillBuild.drawSelect (apply.ts) since production.ts's
  // helper is module-private.
  drawSelect(): void {
    if (this.sourceItem === null) return;
    const dx = this.x - (this.block.size * tilesize) / 2;
    const dy = this.y + (this.block.size * tilesize) / 2;
    const h = 24 / 4; // iconSmall / 4 — Vars.java L139: iconSmall = 8*3
    const region = findRegion(this.sourceItem.icon());
    if (region === null) return;
    const s = h * (region.width / region.height); // fullIcon.ratio()
    Draw.mixcol(Color.darkGray, 1);
    Draw.rect(region, dx, dy - 1, s, h);
    Draw.reset();
    Draw.rect(region, dx, dy, s, h);
  }

  // Java ItemSourceBuild.updateTile (ItemSource.java L89-103): the
  // RATE-LIMITED counter loop — limit = 60f / itemsPerSecond (L93-94) with
  // itemsPerSecond = 100 by default (ItemSource.java L18; no Blocks.java
  // override) → one dump every 0.6 ticks (100 items/s). W17-V1's 60/20
  // hardcode ran 5x too slow (20 items/s) — fixed W18-A2 R6 (item 29).
  private sourceCounter = 0;
  updateTile(): void {
    if (this.sourceItem !== null) {
      this.sourceCounter += this.edelta();
      const limit = 60 / (st<{ itemsPerSecond?: number }>(this.block).itemsPerSecond ?? 100);
      while (this.sourceCounter >= limit) {
        this.items!.set(this.sourceItem, 1);
        this.dump(this.sourceItem);
        this.produced(this.sourceItem); // Java L99 — sector production stats
        this.items!.set(this.sourceItem, 0);
        this.sourceCounter -= limit;
      }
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

  // W17-A11 (R9-29): Java LiquidSourceBuild.draw (LiquidSource.java L71-85):
  // super.draw() (base region) → "source-bottom" metal plate (@Load,
  // L26-27) → the "cross" placeholder region when unconfigured, else the
  // TILED liquid frames at full alpha (LiquidBlock.drawTiledFrames L39-74,
  // padding 0) → the block region AGAIN on top (the frame). Both base draws
  // kept 1:1 — the first is fully covered by the plate, the second frames
  // the liquid.
  draw(): void {
    if (!canDraw()) return;
    const base = cachedRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
    const bottom = cachedRegion('source-bottom');
    if (bottom !== null) Draw.rect(bottom, this.x, this.y);
    if (this.sourceLiquid === null) {
      // Java: Draw.rect(crossRegion, x, y) — @Load("cross")
      const cross = cachedRegion('cross') ?? cachedRegion('cross-full');
      if (cross !== null) Draw.rect(cross, this.x, this.y);
    } else {
      drawTiledFrames(this.block.size, this.x, this.y, 0, 0, 0, 0, this.sourceLiquid, 1);
    }
    if (base !== null) Draw.rect(base, this.x, this.y);
  }

  // W17-A11 (R9-29): Java LiquidSourceBuild.drawSelect (LiquidSource.java
  // L87-90): drawItemSelection(source) — same pattern as ItemSourceBuild.
  drawSelect(): void {
    if (this.sourceLiquid === null) return;
    const dx = this.x - (this.block.size * tilesize) / 2;
    const dy = this.y + (this.block.size * tilesize) / 2;
    const h = 24 / 4;
    const region = findRegion(this.sourceLiquid.icon());
    if (region === null) return;
    const s = h * (region.width / region.height);
    Draw.mixcol(Color.darkGray, 1);
    Draw.rect(region, dx, dy - 1, s, h);
    Draw.reset();
    Draw.rect(region, dx, dy, s, h);
  }

  updateTile(): void {
    // Java LiquidSourceBuild.updateTile (LiquidSource.java L61-69): clear
    // when unconfigured; SET (not add) to capacity when configured — `add`
    // never mattered here only because dumpLiquid drains it every tick.
    if (this.sourceLiquid === null) {
      this.liquids!.clear();
    } else {
      this.liquids!.set(this.sourceLiquid, this.block.liquidCapacity);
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
    // Java ItemVoidBuild.acceptItem (ItemVoid.java L33): enabled — a
    // logic-disabled void stops consuming.
    return this.enabled;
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

/** The BuildPlan subset the ghost-config draws need (Java BuildPlan.drawx()). */
interface PlanConfigPlan {
  x: number;
  y: number;
  rotation: number;
  block: Block;
  config: unknown;
}

/**
 * Block.drawPlanConfigCenter (Block.java L889-902), 4-arg form — the
 * placement ghost's config overlay: the `region` sprite tinted with the
 * content color at the ghost alpha; null config shows the "cross"
 * placeholder only when cross=true.
 */
function drawPlanConfigCenterRegion(plan: PlanConfigPlan, config: unknown, region: string, cross: boolean): void {
  const drawx = plan.x * tilesize + plan.block.offset;
  const drawy = plan.y * tilesize + plan.block.offset;
  if (config === null || config === undefined) {
    if (cross) {
      Draw.rect('cross', drawx, drawy);
    }
    return;
  }
  const color = (config as { color?: Color }).color;
  if (color === undefined) return;
  Draw.color(color, Draw.getColorAlpha());
  Draw.rect(region, drawx, drawy);
  Draw.color();
}

/** Block.drawPlanConfigCenter 3-arg (Block.java L904-905): region + cross=true
 *  — the ItemSource/LiquidSource/Sorter form. */
function drawPlanConfigCenter(plan: PlanConfigPlan, config: unknown): void {
  drawPlanConfigCenterRegion(plan, config, 'center', true);
}

/** Java ItemSource.drawPlanConfig (ItemSource.java L57-59). */
export function itemSourceDrawPlanConfig(plan: PlanConfigPlan): void {
  drawPlanConfigCenter(plan, plan.config);
}

/** Java LiquidSource.drawPlanConfig (LiquidSource.java L49-51). */
export function liquidSourceDrawPlanConfig(plan: PlanConfigPlan): void {
  drawPlanConfigCenter(plan, plan.config);
}

/** Java DirectionalUnloader.drawPlanConfig (DirectionalUnloader.java L72-74):
 *  drawPlanConfigCenter(plan, plan.config, "duct-unloader-center") — the
 *  3-arg Block form (cross=false: null config draws nothing). */
export function directionalUnloaderDrawPlanConfig(plan: PlanConfigPlan): void {
  drawPlanConfigCenterRegion(plan, plan.config, 'duct-unloader-center', false);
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
