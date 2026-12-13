/**
 * transport2.ts — stack conveyors + mass driver (W10-B3, gap G4 transport family).
 *
 * Java sources (Mindustry v159.7 @ c9686eb5):
 *   world/blocks/distribution/StackConveyor.java — stack conveyor state machine
 *   world/blocks/distribution/StackRouter.java    — surge router (batch unload)
 *   world/blocks/distribution/DuctRouter.java     — StackRouter base mechanics
 *   world/blocks/distribution/MassDriver.java     — item ballistics transfer
 *   entities/bullet/MassDriverBolt.java           — the driver bolt bullet
 *   world/blocks/Autotiler.java                   — blend bitmask (L101-161) +
 *                                                   predicates (L175-236)
 *   world/draw/Drawf.java                         — arrow (L484-499)
 *
 * Wiring: content/blocks.ts rows `plastanium-conveyor` / `surge-conveyor` /
 * `surge-router` / `mass-driver` set `block.buildType` directly (W10-C1
 * defense-row pattern); apply.ts only gap()s these names, which never touches
 * buildType.
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import type { Team } from '@/game/mindustry/core/teams';
import { Building } from '../building';
import type { Block } from '../block';
import { Edges, Geometry, Point2, Tile } from '../tile';
import { world } from '../world';
import type { Item } from '../../type/types';
import { StackConveyorBlock } from '../../content/blocks-def';
import { BasicBulletType, Bullet } from '../../entities/bullets';
import { Damage } from '../../entities/damage';
import { Effect, Fx, Pal } from '../../entities/effects';
import { Angles2 } from '../../entities/groups';
import { Layer, drawZ } from '../../graphics/layer';
import { queueZDraw, blockrenderer, crackRegions, maxCrackSize } from '../../graphics/blockrenderer';
import { LAccess } from '../../logic/logic';
import type { LAccessE } from '../../logic/logic';
import { DuctRouterBuild, ConveyorBuild, blockSquareSprite } from './distribution';
import {
  canDraw,
  findRegion,
  playSound,
  runEffect,
  st,
  BehaviorBuild,
} from './behavior-bridge';

const tilesize = Vars.tilesize;
/** Java Vars.itemSize = 5f (Vars.java L115) — used by StackConveyor.java L189. */
const itemSize = 5;
/** Java StackConveyor.glowColor = Pal.redLight (StackConveyor.java L35). */
const RED_LIGHT = new Color().setHex('feb380');

// ===========================================================================
// stat interfaces (carried by content/blocks-def.ts)
// ===========================================================================

/** Java StackConveyor.java fields (L34-43). */
export interface StackConveyorStats {
  glowAlpha?: number;
  /** Java default 0 (surge conveyor: 1). */
  baseEfficiency?: number;
  /** tiles/tick (plastanium 4/60, surge 5/60). */
  speed?: number;
  /** Java default true (surge conveyor: false). */
  outputRouter?: boolean;
  /** Java default 2 — loading docks needed to fill a line. */
  recharge?: number;
  loadEffect?: string;
  unloadEffect?: string;
}

/** Java MassDriver.java fields (L28-43). */
export interface MassDriverStats {
  range?: number;
  /** Java default 5. */
  rotateSpeed?: number;
  /** Java default 7. */
  translation?: number;
  /** Java default 10. */
  minDistribute?: number;
  /** Java default 4. */
  knockback?: number;
  /** Java default 100 (Blocks.java: 200). */
  reload?: number;
  bulletSpeed?: number;
  bulletLifetime?: number;
  shootEffect?: string;
  smokeEffect?: string;
  receiveEffect?: string;
  shootSound?: string;
  receiveSound?: string;
  shootSoundVolume?: number;
  shake?: number;
}

// ===========================================================================
// local helpers
// ===========================================================================

/** Java StackConveyor state constants (L25). */
export const stateMove = 0;
export const stateLoad = 1;
export const stateUnload = 2;

/** arc Interp.smooth (Interp.java L11): a*a*(3-2a). */
function interpSmooth(a: number): number {
  return a * a * (3 - 2 * a);
}

/** arc Interp.linear. */
function interpLinear(a: number): number {
  return a;
}

/**
 * Autotiler.sliced (Autotiler.java L55-75) — half-sprite slices used for the
 * load-dock input stubs. Java mutates the shared Tmp.tr1; this port must NOT
 * mutate the atlas region, so slices are cached per source region + mode.
 * - top: LEFT half of the sprite (setWidth(width/2)).
 * - bottom: right half, horizontally flipped (setWidth then setX past the edge).
 */
const sliceCache = new Map<string, TextureRegion>();
function slicedRegion(name: string, mode: 'top' | 'bottom'): TextureRegion | null {
  const src = findRegion(name);
  if (src === null) return null;
  const key = `${name}#${mode}`;
  let out = sliceCache.get(key);
  if (out === undefined) {
    out = new TextureRegion();
    out.set(src);
    if (mode === 'top') {
      // left half: u2 = u + (u2-u)/2
      out.setUV(src.u, src.v, src.u + (src.u2 - src.u) / 2, src.v2);
    } else {
      // right half flipped: u = right edge, u2 = middle (u > u2)
      out.setUV(src.u2, src.v, src.u + (src.u2 - src.u) / 2, src.v2);
    }
    sliceCache.set(key, out);
  }
  return out;
}

/**
 * Java Block.rotatedOutput for a stack-conveyor target is build-state
 * dependent (StackConveyor.java L106-112): a loading/moving conveyor outputs
 * to its rotation, an unloading one does not.
 */
function stackRotatedOutputAt(build: Building | null): boolean {
  if (build instanceof StackConveyorBuild) return build.state !== stateUnload;
  if (build === null || build.block === null) return false;
  return build.block.rotatedOutput(build.tileX, build.tileY);
}

/** Drawf.circles (Drawf.java): gray + colored stroked circles. */
function drawfCircles(x: number, y: number, radius: number, color: Color): void {
  Lines.stroke(3, Pal.gray);
  Lines.circle(x, y, radius);
  Lines.stroke(1, color);
  Lines.circle(x, y, radius);
  Draw.reset();
}

/** Drawf.arrow (Drawf.java L484-499): gray + colored triangle on a limited line. */
function drawfArrow(x: number, y: number, x2: number, y2: number, length: number, radius: number, color: Color): void {
  const angle = Angles2.angle(x, y, x2, y2);
  const dx = x2 - x, dy = y2 - y;
  const dst = Math.sqrt(dx * dx + dy * dy) || 1;
  const vx = (dx / dst) * length + x;
  const vy = (dy / dst) * length + y;

  Draw.color(Pal.gray);
  Fill.poly(vx, vy, 3, radius + 2, angle);
  Draw.color(color);
  Fill.poly(vx, vy, 3, radius, angle);
  Draw.color();
}

// ===========================================================================
// StackConveyor — Java StackConveyor.java
// ===========================================================================

/**
 * Java StackConveyor.StackConveyorBuild (L114-404): item stacks carried on
 * conveyor "craters". Three states per conveyor (move/load/unload) derived
 * from the neighbor blending topology in onProximityUpdate; a full stack is
 * transferred whole to the next conveyor, then reeled in over `recharge`
 * ticks before the next transfer.
 */
export class StackConveyorBuild extends BehaviorBuild {
  /** Java field `state` (L115). */
  state = stateMove;
  /** Java field `blendprox` (L115) — 4-bit neighbor blend mask. */
  blendprox = 0;

  /** Java field `link` (L117) — packed source-tile pos of the inbound crater. */
  link = -1;
  /** Java field `cooldown` (L118) — 1 → recharge while reeling in. */
  cooldown = 0;
  /** Java field `lastItem` (L119). */
  lastItem: Item | null = null;

  /** Java proxUpdating guard (L121). */
  protected proxUpdating = false;

  private get cstats(): StackConveyorStats {
    return st<StackConveyorStats>(this.block);
  }

  private get speed(): number {
    return this.cstats.speed ?? 0;
  }

  private get recharge(): number {
    return this.cstats.recharge ?? 2;
  }

  private get outputRouter(): boolean {
    return this.cstats.outputRouter !== false;
  }

  // ---- Autotiler predicates (Autotiler.java L175-236) ----

  /** Autotiler.facing (L175-177): position1 + d4(rotation1) == position2. */
  protected facingAt(x: number, y: number, rotation: number, x2: number, y2: number): boolean {
    const d = Geometry.d4[rotation];
    return x + d.x === x2 && y + d.y === y2;
  }

  /** Autotiler.blendsArmored (L197-202). */
  protected blendsArmoredAt(otherx: number, othery: number, otherrot: number, otherblock: Block): boolean {
    const tile = this.tile;
    const d = Geometry.d4[this.rotation];
    if (tile.x + d.x === otherx && tile.y + d.y === othery) return true;

    const facing = Edges.getFacingEdge(otherblock, otherx, othery, tile);
    const rel = Tile.relativeToCoords(tile.x, tile.y, facing.x, facing.y);
    const otherBuild = world.build(otherx, othery);
    return (
      ((!stackRotatedOutputAt(otherBuild) && rel === this.rotation) ||
        (stackRotatedOutputAt(otherBuild) && otherx + Geometry.d4x[otherrot] === tile.x && othery + Geometry.d4y[otherrot] === tile.y))
    );
  }

  /** Autotiler.notLookingAt (L205-207). */
  protected notLookingAt(otherx: number, othery: number, otherrot: number, otherblock: Block): boolean {
    void otherblock;
    const tile = this.tile;
    return !(stackRotatedOutputAt(world.build(otherx, othery)) && otherx + Geometry.d4x[otherrot] === tile.x && othery + Geometry.d4y[otherrot] === tile.y);
  }

  /** Autotiler.lookingAtEither (L211-219). */
  protected lookingAtEither(otherx: number, othery: number, otherrot: number, otherblock: Block): boolean {
    const tile = this.tile;
    const d = Geometry.d4[this.rotation];
    if (tile.x + d.x === otherx && tile.y + d.y === othery) return true; // facing the other
    if (!stackRotatedOutputAt(world.build(otherx, othery))) return true; // no rotated output
    const od = Geometry.d4[otherrot]; // other facing this one
    return otherx + od.x === tile.x && othery + od.y === tile.y;
  }

  /**
   * Java StackConveyor.blends(tile, rotation, otherx, othery, otherrot,
   * otherblock) (L71-87) — the Autotiler override. Direction meaning flips by
   * state: loading docks behave like conveyors, unloading (non-router) docks
   * like routers.
   */
  blendsTo(otherx: number, othery: number, otherrot: number, otherblock: Block): boolean {
    const otherBuild = world.build(otherx, othery);
    if (this.state === stateLoad) {
      // L74-75: standard conveyor mode
      return otherblock.outputsItems() && this.lookingAtEither(otherx, othery, otherrot, otherblock);
    } else if (this.state === stateUnload && !this.outputRouter) {
      // L76-83: router mode
      return (
        otherblock.acceptsItems &&
        (!otherblock.noSideBlend || this.lookingAtEither(otherx, othery, otherrot, otherblock)) &&
        (this.notLookingAt(otherx, othery, otherrot, otherblock) ||
          (otherblock instanceof StackConveyorBlock && this.facingAt(otherx, othery, otherrot, this.tile.x, this.tile.y))) &&
        !(otherBuild instanceof StackConveyorBuild && otherBuild.state === stateUnload) &&
        !(otherBuild instanceof StackConveyorBuild && otherBuild.state === stateMove &&
          !this.facingAt(otherx, othery, otherrot, this.tile.x, this.tile.y))
      );
    }
    // L86: armored-conveyor style: only other stack conveyors
    return otherblock.outputsItems() && this.blendsArmoredAt(otherx, othery, otherrot, otherblock) && otherblock instanceof StackConveyorBlock;
  }

  /** Java Autotiler.blends(tile, rotation, direction) (L192-195). */
  blendsDirection(direction: number): boolean {
    const other = this.tile.nearbyBuild(Mathf.mod(this.rotation - direction, 4));
    return other !== null && other.team === this.team && this.blendsTo(other.tileX, other.tileY, other.rotation, other.block!);
  }

  /**
   * Java Autotiler.buildBlending (L101-137) — only bits[0] (connection type)
   * and bits[3] (4-bit direction mask) are used by StackConveyor.
   */
  protected buildBlendBits(): { bits: number; mask: number } {
    const b = (dir: number): boolean => this.blendsDirection(dir);
    // L106-113: connection case from directions 1/2/3 (sides + back)
    const num: number =
      b(2) && b(1) && b(3) ? 0 :
      b(1) && b(3) ? 1 :
      b(1) && b(2) ? 2 :
      b(3) && b(2) ? 3 :
      b(1) ? 4 :
      b(3) ? 5 : -1;

    // transformCase (L146-161): -1 leaves bits at 0 (straight, no blends)
    let bits = 0;
    switch (num) {
      case 0: bits = 3; break;
      case 1: bits = 4; break;
      case 2: bits = 2; break;
      case 3: bits = 2; break; // (+ sclY -1, unused by stack conveyor draw)
      case 4: bits = 1; break;
      case 5: bits = 1; break;
    }

    // L118-124: direction bitmask
    let mask = 0;
    for (let i = 0; i < 4; i++) {
      if (b(i)) mask |= 1 << i;
    }
    return { bits, mask };
  }

  // ---- proximity / state machine (L217-260) ----

  override onProximityUpdate(): void {
    super.onProximityUpdate();
    // Java recache() — building cache; no per-block cache in this port yet.

    const lastState = this.state;

    this.state = stateMove;

    const { bits } = this.buildBlendBits();
    const back = this.back();
    // L226: a 0 (no side blends) that faces into a conveyor with none behind it → loading dock
    if (bits === 0 && this.blendsDirection(0) && (!this.blendsDirection(2) || back instanceof StackConveyorBuild && back.state === stateUnload)) this.state = stateLoad;
    // L227: a 0 that faces into none with a conveyor behind it → unloading dock
    if (this.outputRouter && bits === 0 && !this.blendsDirection(0) && this.blendsDirection(2)) this.state = stateUnload;
    // L228: non-router output always unloads into non-stack-conveyors
    if (!this.outputRouter && !(this.front() instanceof StackConveyorBuild)) this.state = stateUnload;

    // L230-238: blend mask (renderer state)
    this.blendprox = 0;
    for (let i = 0; i < 4; i++) {
      const near = this.nearbyRot(Mathf.mod(this.rotation - i, 4));
      if (this.blendsDirection(i) && (this.state !== stateUnload || this.outputRouter || i === 0 || near instanceof StackConveyorBuild)) {
        this.blendprox |= 1 << i;
      }
    }

    // L241-248: cannot load when another stack conveyor faces into this one
    if (this.state === stateLoad) {
      for (const near of this.proximity) {
        if (near instanceof StackConveyorBuild && near.front() === this) {
          this.state = stateMove;
          break;
        }
      }
    }

    // L250-259: cascade state updates to neighbors when this state changed
    if (this.state !== lastState) {
      this.proxUpdating = true;
      for (const near of this.proximity) {
        if (!(near instanceof StackConveyorBuild && near.proxUpdating && near.state !== stateUnload)) {
          near.onProximityUpdate();
        }
      }
      this.proxUpdating = false;
    }
  }

  override canUnload(): boolean {
    // Java L262-265
    return this.state !== stateLoad;
  }

  // ---- update (L267-316) ----

  override updateTile(): void {
    // L270: the item still needs to be "reeled" in when disabled
    const eff = this.enabled ? this.efficiency + (this.cstats.baseEfficiency ?? 0) : 1;

    // L273: reel in crater
    if (this.cooldown > 0) this.cooldown = Mathf.clamp(this.cooldown - this.speed * eff * this.delta(), 0, this.recharge);

    // L276: link == -1 indicates empty state
    if (this.link === -1) return;

    // L279: crater needs to be centered
    if (this.cooldown > 0) return;

    // L282-284: get current item
    if (this.lastItem === null || !this.items!.has(this.lastItem)) {
      this.lastItem = this.items!.first();
    }

    // L287: do not continue if disabled (one item may still be reeled in)
    if (!this.enabled) return;

    if (this.state === stateUnload) {
      // L289-300: unload — Java condition is the bare ternary
      // `(lastItem != null && !outputRouter) ? moveForward : dump` (dump(null)
      // is unreachable-with-items; the port's dump() takes null the same way)
      while ((this.lastItem !== null && !this.outputRouter) ? this.moveForward(this.lastItem) : this.dump(this.lastItem)) {
        if (!this.outputRouter && this.lastItem !== null) {
          this.items!.remove(this.lastItem, 1);
        }

        if (this.lastItem === null || !this.items!.has(this.lastItem)) {
          this.poofOut();
          this.lastItem = null;
          break;
        }
      }
    } else {
      // L301-314: transfer
      if (this.state !== stateLoad || this.items!.total >= this.getMaximumAccepted(this.lastItem!)) {
        const front = this.front();
        if (front instanceof StackConveyorBuild && front.team === this.team && front.link === -1) {
          front.items!.addModule(this.items!);
          front.lastItem = this.lastItem;
          front.link = this.pos();
          // ▲ to | from ▼ (L307 comment)
          this.link = -1;
          this.items!.clear();

          this.cooldown = this.recharge;
          front.cooldown = 1;
        }
      }
    }
  }

  override overwrote(previous: Building[]): void {
    // Java L319-326: upgrading a plain conveyor keeps its items
    if (previous.length > 0 && previous[0] instanceof ConveyorBuild) {
      const item = previous[0].items!.first();
      if (item !== null) {
        this.handleStack(item, previous[0].items!.get(item), null);
      }
    }
  }

  override shouldAmbientSound(): boolean {
    // Java L329-331: has no moving parts
    return false;
  }

  protected poofIn(): void {
    // Java L333-336
    this.link = this.pos();
    runEffect(this.cstats.loadEffect ?? 'conveyorPoof', this.x, this.y);
  }

  protected poofOut(): void {
    // Java L338-341
    runEffect(this.cstats.unloadEffect ?? 'conveyorPoof', this.x, this.y);
    this.link = -1;
  }

  override acceptStack(item: Item, amount: number, source: { team: Team } | null): number {
    // Java L343-347
    if (this.items!.any() && !this.items!.has(item)) return 0;
    return super.acceptStack(item, amount, source);
  }

  override handleItem(source: Building, item: Item): void {
    // Java L349-354
    if (this.items!.empty() && this.tile !== null) this.poofIn();
    super.handleItem(source, item);
    this.lastItem = item;
  }

  override handleStack(item: Item, amount: number, source: unknown): void {
    // Java L356-362
    if (amount <= 0) return;
    if (this.items!.empty() && this.tile !== null) this.poofIn();
    super.handleStack(item, amount, source);
    this.lastItem = item;
  }

  override removeStack(item: Item, amount: number): number {
    // Java L364-371 (try/finally)
    const result = super.removeStack(item, amount);
    if (this.items!.empty()) this.poofOut();
    return result;
  }

  override itemTaken(_item: Item): void {
    // Java L373-376
    if (this.items!.empty()) this.poofOut();
  }

  override acceptItem(source: Building, item: Item): boolean {
    // Java L378-386
    if (this === source) return this.items!.total < this.block.itemCapacity && (!this.items!.any() || this.items!.has(item)); // player threw items
    if (this.cooldown > this.recharge - 1) return false; // still cooling down
    return !(
      this.state !== stateLoad || // not a loading dock
      (this.items!.any() && !this.items!.has(item)) || // incompatible items
      this.items!.total >= this.getMaximumAccepted(item) || // filled to capacity
      this.front() === source
    );
  }

  /** Java StackConveyor.rotatedOutput (L106-112) — see stackRotatedOutputAt. */
  rotatedOutputNow(): boolean {
    return this.state !== stateUnload;
  }

  /** Java field `dropped` hook (L193-203) — payload-system callback; not on
   * the port's Building base yet (payload wave). */
  dropped(): void {
    // Java L193-203 (payload hook — inert until the payload wave calls it)
    const prev = Geometry.d4[(this.rotation + 2) % 4];
    if (this.items !== null && this.items.any()) {
      this.link = Point2.pack(this.tile.x + prev.x, this.tile.y + prev.y);
      this.cooldown = 0;
    } else {
      this.link = -1;
    }
  }

  // ---- draw (drawCached L124-148 + draw L151-191) ----

  /**
   * W22-R3 (Issue 1/3 root fix): Java StackConveyor ctor (StackConveyor.java
   * L56-57) is `drawCached=true, buildingCacheLayer=BuildingCacheLayer.under`
   * — the BASE sprites (regions[state] + edges + load/unload slices, drawn by
   * drawCached L124-148) replay at z=29.5, and only the dynamic crater (draw
   * L151-191) runs at z=29.9/31. The old port drew both halves inline in the
   * block pass (base at 30, crater at 30/31.01): the crater's leading half
   * slid UNDER the next tile's base (Java: 29.9 > 29.5, crater ABOVE base)
   * — craters clipped at every tile boundary — and the base covered
   * neighboring under-z sprites. This port's batch is pass-ordered, so the
   * halves are split the ConveyorBuild way (distribution.ts): drawCached via
   * blockrenderer's under pre-pass (29.5), the crater via drawUnderDynamic
   * (29.9 / 31.01), exactly the Java sorted order.
   */
  override draw(): void {
    // EMPTY — everything draws below Layer.block (29.5/29.9) or queues at
    // blockAdditive (31): drawCached() + drawUnderDynamic() below.
  }

  /** Java StackConveyorBuild.drawCached (StackConveyor.java L124-148) — the
   *  static base at BuildingCacheLayer.under (29.5): state region + edge
   *  ring + load/unload half-slices. Called by blockrenderer's under pre-pass
   *  (queueBuildingUnderPass cached wave, z=29.5 — Java SpriteCache replay).
   *  Recalled every frame, so state changes take effect immediately (Java
   *  re-caches the chunk via recache() on state change instead). */
  drawCached(): void {
    if (!canDraw()) return;
    const region = findRegion(`${this.block.name}-${this.state}`);
    if (region !== null) Draw.rect(region, this.x, this.y, this.rotdeg());

    const edgeRegion = findRegion(`${this.block.name}-edge`);
    for (let i = 0; i < 4; i++) {
      if ((this.blendprox & (1 << i)) === 0 && edgeRegion !== null) {
        Draw.rect(edgeRegion, this.x, this.y, (this.rotation - i) * 90);
      }
    }

    // draw inputs (L134-147)
    if (this.state === stateLoad) {
      for (let i = 0; i < 4; i++) {
        const dir = Mathf.mod(this.rotation - i, 4);
        const near = this.nearbyRot(dir);
        if ((this.blendprox & (1 << i)) !== 0 && i !== 0 && near !== null && near.block !== null && !blockSquareSprite(near.block)) {
          const slice = slicedRegion(`${this.block.name}-0`, 'bottom');
          if (slice !== null) {
            Draw.rect(slice, this.x + Geometry.d4x[dir] * tilesize * 0.75, this.y + Geometry.d4y[dir] * tilesize * 0.75, dir * 90);
          }
        }
      }
    } else if (this.state === stateUnload) {
      // L142-146: front unload ("TOOD hacky front check" — Java comment)
      const front = this.front();
      if ((this.blendprox & 1) !== 0 && front !== null && front.block !== null && !blockSquareSprite(front.block)) {
        const slice = slicedRegion(`${this.block.name}-0`, 'top');
        if (slice !== null) {
          Draw.rect(slice, this.x + Geometry.d4x[this.rotation] * tilesize * 0.75, this.y + Geometry.d4y[this.rotation] * tilesize * 0.75, this.rotation * 90);
        }
      }
    }
  }

  /**
   * W22-R3 hook: the under-z portions of Java StackConveyorBuild.draw
   * (StackConveyor.java L151-191) — glow at Layer.blockAdditive (L157), the
   * crater + item at Layer.block-0.1 (L152; 29.9, ABOVE every 29.5 base and
   * BELOW plain blocks at 30) or at blockAdditive+0.01 (L182, 31.01) when the
   * glow region exists (surge-alloy variant). The 29.9 entries go through
   * queueZDraw (flushed by blockrenderer's under pre-pass before the walls
   * layer); the 31/31.01 entries go through layer.ts drawZ (flushed by the
   * renderer at the Layer.blockProp boundary — Java's exact sorted position
   * between the block and prop layers).
   */
  drawUnderDynamic(): void {
    if (!canDraw()) return;
    // Java StackConveyorBuild.drawCracks (StackConveyor.java L206-209):
    // Draw.z(Layer.block - 0.15f) then the base cracks — 29.85, between the
    // 29.5 bases and the 29.9 craters, under every plain block (30). Java's
    // cracks call is independent of the crater-draw early-return below.
    if (this.damaged()) {
      queueZDraw(Layer.block - 0.15, () => this.drawStackConveyorCracks());
    }

    // L156-164: power glow (surge conveyor) — Draw.z(Layer.blockAdditive)
    const glowRegion = findRegion(`${this.block.name}-glow`);
    if (glowRegion !== null && this.power !== null && this.power.status > 0) {
      const x = this.x, y = this.y, rot = this.rotation * 90;
      const isLoad = this.state === stateLoad;
      const alpha = (this.cstats.glowAlpha ?? 1) * this.power.status;
      drawZ(Layer.blockAdditive, () => {
        const edgeGlow = findRegion(`${this.block.name}-edge-glow`) ?? glowRegion;
        Draw.color(RED_LIGHT, alpha);
        // arc Blending.additive (Blending.java L8) — all 4 factors
        // (SRC_ALPHA, ONE, ONE, ONE_MINUS_SRC_ALPHA).
        Draw.batch?.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303);
        Draw.rect(isLoad ? edgeGlow : glowRegion, x, y, rot);
        Draw.batch?.blend();
        Draw.color();
      });
    }

    // Java L152/L181-183: the crater draws at 29.9 (no glow region) or 31.01
    // (glow region exists — the stack renders just above the glow).
    const stackZ = glowRegion !== null ? Layer.blockAdditive + 0.01 : Layer.block - 0.1;
    const from = world.tile(this.link);
    if (this.link === -1 || from === null || this.lastItem === null) {
      return;
    }

    // L168: source building may be gone — fall back to own rotation
    const fromRot = from.build === null ? this.rotation : from.build.rotation;

    // L171-173: offset — crater slides from the source tile to this tile
    const t = interpLinear(1 - this.cooldown);
    const vx = from.worldx() + (this.x - from.worldx()) * t;
    const vy = from.worldy() + (this.y - from.worldy()) * t;

    // L176-179: rotation — special wrap-around cases
    let a = (fromRot % 4) * 90;
    const b = (this.rotation % 4) * 90;
    if (fromRot % 4 === 3 && this.rotation % 4 === 0) a = -90;
    if (fromRot % 4 === 0 && this.rotation % 4 === 3) a = 360;

    // Java StackConveyor.java L186: Interp.smooth.apply(1f - Mathf.clamp(cooldown*2, 0, 1))
    // — the missing `1 -` inverted the crater's rotation timing (turned the
    // wrong way / at the wrong time during the 2-tick cooldown window).
    const stackRot = Mathf.lerp(a, b, interpSmooth(1 - Mathf.clamp(this.cooldown * 2, 0, 1)));
    // Java draws lastItem.fullIcon; this port's atlas ships the item world
    // sprite as 'item-<name>' (Item.icon()) — bare '<name>' regions don't exist.
    const itemRegion = this.lastItem !== null ? findRegion(this.lastItem.icon()) : null;
    const stackSize = itemSize * Mathf.lerp(Math.min(this.items!.total / this.block.itemCapacity, 1), 1, 0.4);
    const drawCrater = () => {
      // L186: stack
      const stackRegion = findRegion(`${this.block.name}-stack`);
      if (stackRegion !== null) {
        Draw.rect(stackRegion, vx, vy, stackRot);
      }

      // L189-190: item icon scaled by stack fullness
      if (itemRegion !== null) {
        Draw.rect(itemRegion, vx, vy, stackSize, stackSize, 0);
      }
    };
    if (glowRegion !== null) {
      drawZ(stackZ, drawCrater);          // 31.01 — layer.ts queue (renderer blockProp flush)
    } else {
      queueZDraw(stackZ, drawCrater);      // 29.9 — blockrenderer under flush (before walls)
    }
  }

  /**
   * Java StackConveyorBuild.drawCracks (StackConveyor.java L206-209): the
   * BlockRenderer outer cracks call must stay a no-op — the cracks are drawn
   * from drawUnderDynamic at z=block-0.15 (the DrillBuild pattern,
   * production.ts L253-258).
   */
  drawCracks(): void {}

  /** BuildingComp.drawCracks body (BuildingComp.java L1236-1244) at z=29.85. */
  private drawStackConveyorCracks(): void {
    if (!canDraw()) return;
    const block = this.block;
    if (!block.drawCracks || block.size > maxCrackSize) return;
    const cracks = blockrenderer.cracks;
    if (cracks === null) return;
    const idx = Mathf.clamp(Math.trunc((1 - this.healthf()) * crackRegions), 0, crackRegions - 1);
    const region = cracks[block.size - 1]?.[idx] ?? null;
    if (region === null) return;
    Draw.colorla(0.2, 0.1 + (1 - this.healthf()) * 0.6);
    Draw.rect(region, this.x, this.y, (this.pos() % 4) * 90);
    Draw.color();
  }

  override write(write: Writes): void {
    // Java L389-394
    super.write(write);
    write.i(this.link);
    write.f(this.cooldown);
  }

  override read(read: Reads, revision: number): void {
    // Java L397-403
    super.read(read, revision);
    this.link = read.i();
    this.cooldown = read.f();
    this.lastItem = this.items!.first();
  }
}

// ===========================================================================
// StackRouter — Java StackRouter.java (+ DuctRouter base mechanics)
// ===========================================================================

/**
 * Java StackRouter.StackRouterBuild (L24-94) on the real DuctRouter item-flow
 * (DuctRouter.java L76-208): buffers one stack, starts a full-batch offload
 * timer when full, then dumps everything forward.
 */
export class StackRouterBuild extends DuctRouterBuild {
  /** Java field `unloading` (L25). progress/current/target/handleItem/etc.
   * come from DuctRouterBuild (now the full Java body) — Java StackRouterBuild
   * only adds the stack-buffer offload logic below. */
  unloading = false;

  private get srstats(): { speed?: number; baseEfficiency?: number; glowAlpha?: number } {
    return st<{ speed?: number; baseEfficiency?: number; glowAlpha?: number }>(this.block);
  }

  private get ductSpeed(): number {
    return this.srstats.speed ?? 5;
  }

  override updateTile(): void {
    // Java StackRouter.updateTile (L28-70)
    const eff = this.enabled ? this.efficiency + (this.srstats.baseEfficiency ?? 0) : 0;
    const cap = this.ductSpeed;

    if (!this.unloading && this.current !== null && this.items!.total >= this.block.itemCapacity) {
      if (this.progressv < cap) {
        // L33-35: when items are full, begin offload timer
        this.progressv += eff;
      }

      if (this.progressv >= cap) {
        this.unloading = true;
        this.progressv %= cap;
      }
    }

    // L45-59: unload as many as possible when in unloading state
    if (this.unloading && this.current !== null) {
      let target = this.target();
      while (target !== null && this.items!.get(this.current) > 0) {
        target.handleItem(this, this.current);
        this.items!.remove(this.current, 1);

        target = this.target();
      }

      // L56-58: if out of items, unloading is over
      if (this.current !== null && this.items!.get(this.current) === 0) {
        this.current = null;
        this.unloading = false;
      }
    }

    // L62-64
    if ((this.current === null || this.items!.get(this.current) === 0) && this.items!.total > 0) {
      this.current = this.items!.first();
    }

    // L66-69
    if (this.items!.empty()) {
      this.unloading = false;
      this.current = null;
    }
  }

  override draw(): void {
    if (!canDraw()) return;
    // Java StackRouter.drawCached → DuctRouterBuild.draw (DuctRouter.java L83-92)
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.sortItem !== null) {
      Draw.color(this.sortItem.color);
      Draw.rect('center', this.x, this.y);
      Draw.color();
    } else {
      const top = findRegion(`${this.block.name}-top`);
      if (top !== null) Draw.rect(top, this.x, this.y, this.rotdeg());
    }

    // Java StackRouter.draw (L78-87): power glow — Draw.z(Layer.blockAdditive)
    const glow = findRegion(`${this.block.name}-glow`) ?? findRegion('arrow-glow');
    if (glow !== null && this.power !== null && this.power.status > 0) {
      const x = this.x, y = this.y, rot = this.rotation * 90;
      const alpha = (this.srstats.glowAlpha ?? 1) * this.power.status;
      drawZ(Layer.blockAdditive, () => {
        Draw.color(RED_LIGHT, alpha);
        // arc Blending.additive (Blending.java L8) — all 4 factors
        // (SRC_ALPHA, ONE, ONE, ONE_MINUS_SRC_ALPHA).
        Draw.batch?.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303);
        Draw.rect(glow, x, y, rot);
        Draw.batch?.blend();
        Draw.color();
      });
    }
  }

  override acceptItem(source: Building, item: Item): boolean {
    // Java StackRouter.acceptItem (L90-93): facingEdge.relativeTo(tile) — the
    // direction FROM the facing edge TOWARD this tile (W11-A2 arg-order fix).
    const facing = Edges.getFacingEdge(source.block!, source.tile!.x, source.tile!.y, this.tile);
    return this.unloading === false && (this.current === null || item === this.current) && this.items!.total < this.block.itemCapacity &&
      Tile.relativeToCoords(facing.x, facing.y, this.tile.x, this.tile.y) === this.rotation;
  }
}

// ===========================================================================
// MassDriverBolt — Java MassDriverBolt.java
// ===========================================================================

/** Java MassDriver.DriverBulletData (L104-113) — pooled payload descriptor. */
export class DriverBulletData {
  from: MassDriverBuild | null = null;
  to: MassDriverBuild | null = null;
  items: number[] = new Array(content.count(ContentType.item)).fill(0);
}

/**
 * Java MassDriverBolt (L13-105) — the mass driver payload bullet. Flies to
 * the receiving driver (intersection test), delivers its items, and explodes
 * with the carried items' explosiveness/flammability/charge on any other end.
 */
export class MassDriverBoltType extends BasicBulletType {
  constructor() {
    // Java ctor L15-25: super(1f, 75)
    super(1, 75, 'shell');
    this.collidesTiles = false;
    this.lifetime = 1;
    this.width = 11;
    this.height = 13;
    this.shrinkY = 0;
    this.despawnEffect = 'smeltsmoke';
    this.hitEffect = 'hitBulletBig';
  }

  override updateBullet(b: Bullet): void {
    // Java MassDriverBolt.update (L28-71)
    super.updateBullet(b);

    // L32-35: data MUST be a DriverBulletData
    const data = b.data;
    if (!(data instanceof DriverBulletData)) {
      this.hitBullet(b, b.x, b.y, true);
      return;
    }

    const hitDst = 7;

    // L40-42: if the target is dead, just keep flying until the bullet explodes
    if (data.to === null || data.to.dead) return;

    const baseDst = data.from !== null ? data.from.dst(data.to.x, data.to.y) : 0;
    const dst1 = Mathf.dst(b.x, b.y, data.from!.x, data.from!.y);
    const dst2 = Mathf.dst(b.x, b.y, data.to.x, data.to.y);

    let intersect = false;

    // L51-61: bullet has gone past the destination point — did it intersect it?
    if (dst1 > baseDst) {
      const angleTo = Angles2.angle(b.x, b.y, data.to.x, data.to.y);
      const baseAngle = Angles2.angle(data.to.x, data.to.y, data.from!.x, data.from!.y);

      if (Angles2.withinAngle(angleTo, baseAngle, 2)) {
        intersect = true;
        // L58-59: snap bullet position back (low-FPS situations)
        b.set(data.to.x + Angles2.trnsx(baseAngle, hitDst), data.to.y + Angles2.trnsy(baseAngle, hitDst));
      }
    }

    // L64-65: on course and in range of the target
    if (Math.abs(dst1 + dst2 - baseDst) < 4 && dst2 <= hitDst) {
      intersect = true;
    } // else: bullet has gone off course, does not get received.

    if (intersect) {
      data.to.handlePayload(b, data);
    }
  }

  override despawnedBullet(b: Bullet): void {
    // Java MassDriverBolt.despawned (L74-86)
    super.despawnedBullet(b);

    const data = b.data;
    if (!(data instanceof DriverBulletData)) return;

    for (let i = 0; i < data.items.length; i++) {
      const amountDropped = Mathf.random(0, data.items[i]);
      if (amountDropped > 0) {
        const angle = b.rotationValue() + Mathf.range(100);
        const item = content.get<Item>(ContentType.item, i);
        if (item !== null) {
          Fx.dropItem.at(b.x, b.y, angle, Color.white, item);
        }
      }
    }
  }

  override hitBullet(b: Bullet, x = b.x, y = b.y, createFrags = true): void {
    // Java MassDriverBolt.hit (L89-104)
    super.hitBullet(b, x, y, createFrags);
    this.despawnedBullet(b);

    const data = b.data;
    if (data instanceof DriverBulletData) {
      let explosiveness = 0;
      let flammability = 0;
      let power = 0;
      for (let i = 0; i < data.items.length; i++) {
        const item = content.get<Item>(ContentType.item, i);
        if (item === null) continue;
        explosiveness += item.explosiveness * data.items[i];
        flammability += item.flammability * data.items[i];
        power += item.charge * Math.pow(data.items[i], 1.1) * 25;
      }
      // Java L102: Damage.dynamicExplosion(..., 1f, state.rules.damageExplosions)
      Damage.dynamicExplosion(b.x, b.y, flammability / 10, explosiveness / 10, power, 1, state.rules.damageExplosions);
    }
  }
}

/** Shared bolt type (Java MassDriver.bullet field instance). */
export const massDriverBolt = new MassDriverBoltType();

/**
 * Java MassDriver.DriverState (L374-380) — plain const object (a TS enum's
 * reverse mapping breaks `Object.values` ordinal lookups).
 */
export const DriverState = {
  idle: 0,
  accepting: 1,
  shooting: 2,
} as const;
export type DriverState = (typeof DriverState)[keyof typeof DriverState];

/**
 * Java MassDriver.MassDriverBuild (L115-372): charges, aims, fires item
 * payloads across the map as DriverBullets, and receives them.
 */
export class MassDriverBuild extends BehaviorBuild {
  link = -1;
  /**
   * Java field `rotation = 90` (L117) SHADOWS Building.rotation (int 0-3) —
   * the turret's aim angle in degrees. Kept separate here so the entity's
   * placement rotation (and its save byte) stays intact; the save chunk
   * writes this float exactly like Java.
   */
  driverRotation = 90;
  reloadCounter = 0;
  state: DriverState = DriverState.idle;
  /** Java OrderedSet<Building> waitingShooters (L121) — insertion ordered. */
  waitingShooters: Building[] = [];

  private get dstats(): MassDriverStats {
    return st<MassDriverStats>(this.block);
  }

  private get range(): number {
    return this.dstats.range ?? 0;
  }

  private get minDistribute(): number {
    return this.dstats.minDistribute ?? 10;
  }

  private get reload(): number {
    return this.dstats.reload ?? 100;
  }

  currentShooter(): Building | null {
    // Java L128-130
    return this.waitingShooters.length === 0 ? null : this.waitingShooters[0];
  }

  override updateTile(): void {
    // Java MassDriver.updateTile (L133-221)
    const linked = world.build(this.link);
    const hasLink = this.linkValid();

    if (hasLink && linked !== null) {
      this.link = linked.pos();
    }

    // L142-144: reload regardless of state
    if (this.reloadCounter > 0) {
      this.reloadCounter = Mathf.clamp(this.reloadCounter - this.edelta() / this.reload, 0, 1);
    }

    const current = this.currentShooter();

    // L148-150: cleanup waiting shooters that are not valid
    if (current !== null && !this.shooterValid(current)) {
      const idx = this.waitingShooters.indexOf(current);
      if (idx !== -1) this.waitingShooters.splice(idx, 1);
    }

    // L153-161: switch states
    if (this.state === DriverState.idle) {
      // start accepting when idle and there's space
      if (this.waitingShooters.length > 0 && this.block.itemCapacity - this.items!.total >= this.minDistribute) {
        this.state = DriverState.accepting;
      } else if (hasLink) {
        // switch to shooting if there's a valid link
        this.state = DriverState.shooting;
      }
    }

    // L163-166: dump when idle or accepting
    if (this.state === DriverState.idle || this.state === DriverState.accepting) {
      this.dumpAccumulate();
    }

    // L168-171: skip when there's no power
    if (this.efficiency <= 0) {
      return;
    }

    if (this.state === DriverState.accepting) {
      // L173-181: if there's nothing shooting at this, bail — or, items full
      if (this.currentShooter() === null || this.block.itemCapacity - this.items!.total < this.minDistribute) {
        this.state = DriverState.idle;
        return;
      }

      // align to shooter rotation
      const shooter = this.currentShooter()!;
      this.driverRotation = Angles2.moveToward(this.driverRotation, Angles2.angle(this.x, this.y, shooter.x, shooter.y), (this.dstats.rotateSpeed ?? 5) * this.efficiency);
    } else if (this.state === DriverState.shooting) {
      // L183-187: nothing to shoot at, or someone wants to shoot at this
      if (!hasLink || (this.waitingShooters.length > 0 && this.block.itemCapacity - this.items!.total >= this.minDistribute)) {
        this.state = DriverState.idle;
        return;
      }

      const target = world.build(this.link)!;
      const targetRotation = Angles2.angle(this.x, this.y, target.x, target.y);

      if (
        target.block !== null &&
        // L192: must shoot minimum amount of items
        this.items!.total >= this.minDistribute &&
        // L193: link must have minimum amount of space
        target.block.itemCapacity - (target.items?.total ?? 0) >= this.minDistribute
      ) {
        const other = target as MassDriverBuild;
        if (!this.waitingShooters.includes(other)) {
          other.waitingShooters.push(this);
        }

        if (this.reloadCounter <= 0.0001) {
          // L200-201: align to target location
          this.driverRotation = Angles2.moveToward(this.driverRotation, targetRotation, (this.dstats.rotateSpeed ?? 5) * this.efficiency);

          // L204-206: fire when it's the first in the queue and angles are ready
          if (
            other.currentShooter() === this &&
            other.state === DriverState.accepting &&
            Angles2.withinAngle(this.driverRotation, targetRotation, 2) &&
            Angles2.withinAngle(other.driverRotation, targetRotation + 180, 2)
          ) {
            // actually fire
            this.fire(other);
            const timeToArrive = Math.min((this.dstats.bulletLifetime ?? 200) / this.timeScaleValue(), this.dst(other.x, other.y) / ((this.dstats.bulletSpeed ?? 5.5) * this.timeScaleValue()));
            Time.run(timeToArrive, () => {
              // remove waiting shooters, it's done firing
              const idx = other.waitingShooters.indexOf(this);
              if (idx !== -1) other.waitingShooters.splice(idx, 1);
              other.state = DriverState.idle;
            });
            // driver is immediately idle
            this.state = DriverState.idle;
          }
        }
      }
    }
  }

  override sense(sensor: LAccessE): number {
    // Java L223-227
    if (sensor === LAccess.progress) return Mathf.clamp(1 - this.reloadCounter);
    return super.sense(sensor);
  }

  override draw(): void {
    if (!canDraw()) return;
    // Java draw (L229-241): base + recoiling turret barrel
    const base = findRegion(`${this.block.name}-base`);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const region = findRegion(this.block.name);
    if (region !== null) {
      // shadow first (Drawf.shadow, rotation - 90, offset by knockback)
      const backAngle = this.driverRotation + 180;
      const kx = Angles2.trnsx(backAngle, this.reloadCounter * (this.dstats.knockback ?? 4));
      const ky = Angles2.trnsy(backAngle, this.reloadCounter * (this.dstats.knockback ?? 4));
      Draw.color(Pal.shadow);
      Draw.rect(region, kx + this.x - this.block.size / 2, ky + this.y - this.block.size / 2, this.driverRotation - 90);
      Draw.color();

      Draw.rect(region, kx + this.x, ky + this.y, this.driverRotation - 90);
    }
  }

  override drawConfigure(): void {
    // Java drawConfigure (L244-263) — called by the config overlay pass
    const sin = Mathf.absin(Time.time, 6, 1);

    Draw.color(Pal.accent);
    Lines.stroke(1);
    drawfCircles(this.x, this.y, (this.block.size / 2 + 1) * tilesize + sin - 2, Pal.accent);

    for (const shooter of this.waitingShooters) {
      drawfCircles(shooter.x, shooter.y, (this.block.size / 2 + 1) * tilesize + sin - 2, Pal.place);
      drawfArrow(shooter.x, shooter.y, this.x, this.y, this.block.size * tilesize + sin, 4 + sin, Pal.place);
    }

    if (this.linkValid()) {
      const target = world.build(this.link);
      if (target !== null) {
        drawfCircles(target.x, target.y, ((target.block !== null ? target.block.size : this.block.size) / 2 + 1) * tilesize + sin - 2, Pal.place);
        drawfArrow(this.x, this.y, target.x, target.y, this.block.size * tilesize + sin, 4 + sin, Pal.accent);
      }
    }

    Lines.dashCircle(this.x, this.y, this.range);
    Draw.color();
  }

  override onConfigureBuildTapped(other: Building): boolean {
    // Java L265-282
    if (this === other) {
      if (this.link === -1) this.deselect();
      this.configure(-1);
      return false;
    }

    if (this.link === other.pos()) {
      this.configure(-1);
      return false;
    } else if (other.block === this.block && other.dst(this.x, this.y) <= this.range && other.team === this.team) {
      this.configure(other.pos());
      return false;
    }

    return true;
  }

  override acceptItem(_source: Building, _item: Item): boolean {
    // Java L284-288: mass drivers that output only cannot accept items
    return this.items!.total < this.block.itemCapacity && this.linkValid();
  }

  protected fire(target: MassDriverBuild): void {
    // Java fire (L290-317): reset reload, use power, send the payload
    this.reloadCounter = 1;

    const data = new DriverBulletData();
    data.from = this;
    data.to = target;
    let totalUsed = 0;
    for (let i = 0; i < content.count(ContentType.item); i++) {
      const item = content.get<Item>(ContentType.item, i);
      if (item === null) continue;
      const maxTransfer = Math.min(this.items!.get(item), this.block.itemCapacity - totalUsed);
      data.items[i] = maxTransfer;
      totalUsed += maxTransfer;
      this.items!.remove(item, maxTransfer);
    }

    const angle = Angles2.angle(this.x, this.y, target.x, target.y);
    const tx = Angles2.trnsx(angle, this.dstats.translation ?? 7);
    const ty = Angles2.trnsy(angle, this.dstats.translation ?? 7);

    // Java L307-309: bullet.create(this, team, x + trns, y + trns, angle,
    // totalUsed/2f, bulletSpeed * timeScale, bulletLifetime / timeScale, data)
    massDriverBolt.createFull(this, this, this.team,
      this.x + tx, this.y + ty, angle, totalUsed / 2,
      (this.dstats.bulletSpeed ?? 5.5) * this.timeScaleValue(),
      (this.dstats.bulletLifetime ?? 200) / this.timeScaleValue(), data, -1, -1, null);

    runEffect(this.dstats.shootEffect ?? 'shootBig2', this.x + tx, this.y + ty, angle);
    runEffect(this.dstats.smokeEffect ?? 'shootBigSmoke2', this.x + tx, this.y + ty, angle);

    // Java L314: Effect.shake(shake, shake, this)
    const shake = this.dstats.shake ?? 3;
    if (shake > 0) {
      Effect.shake(shake, shake, this.x, this.y);
    }

    playSound(this.dstats.shootSound ?? 'massdriver', this.x, this.y, this.dstats.shootSoundVolume ?? 0.5, 1 + Mathf.range(0.2));
  }

  /** Java handlePayload (L319-340) — called by the arriving bolt. */
  handlePayload(bullet: Bullet, data: DriverBulletData): void {
    let totalItems = this.items!.total;

    // add all the items possible (up to 2x capacity)
    for (let i = 0; i < data.items.length; i++) {
      const maxAdd = Math.min(data.items[i], this.block.itemCapacity * 2 - totalItems);
      const item = content.get<Item>(ContentType.item, i);
      if (item !== null && maxAdd > 0) {
        this.items!.add(item, maxAdd);
        data.items[i] -= maxAdd;
        totalItems += maxAdd;
      }

      if (totalItems >= this.block.itemCapacity * 2) {
        break;
      }
    }

    const shake = this.dstats.shake ?? 3;
    Effect.shake(shake, shake, this.x, this.y);

    runEffect(this.dstats.receiveEffect ?? 'mineBig', bullet.x, bullet.y, bullet.rotationValue());
    playSound(this.dstats.receiveSound ?? 'massdriverReceive', this.x, this.y, this.dstats.shootSoundVolume ?? 0.5, 1 + Mathf.range(0.2));

    this.reloadCounter = 1;
    bullet.remove();
  }

  protected shooterValid(other: Building): boolean {
    // Java L342-344
    return other instanceof MassDriverBuild &&
      other.isValid() &&
      other.efficiency > 0 &&
      other.block === this.block &&
      other.link === this.pos() &&
      this.within(this.range, other.x, other.y);
  }

  protected linkValid(): boolean {
    // Java L346-349
    if (this.link === -1) return false;
    const other = world.build(this.link);
    return other instanceof MassDriverBuild && other.block === this.block && other.team === this.team && this.within(this.range, other.x, other.y);
  }

  override config(): Point2 | null {
    // Java L351-355: link as a position RELATIVE to this tile
    if (this.tile === null) return null;
    const p = Point2.unpack(this.link);
    return new Point2(p.x - this.tile.x, p.y - this.tile.y);
  }

  override write(write: Writes): void {
    // Java L357-363
    super.write(write);
    write.i(this.link);
    write.f(this.driverRotation);
    write.b(this.state);
  }

  override read(read: Reads, revision: number): void {
    // Java L365-371
    super.read(read, revision);
    this.link = read.i();
    this.driverRotation = read.f();
    this.state = read.b() as DriverState;
  }
}
