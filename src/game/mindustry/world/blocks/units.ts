/**
 * units.ts — 1:1 port of mindustry.world.blocks.units (v159.7):
 *   UnitBlock.java     — UnitBuild base (progress/time/speedScl, spawned())
 *   UnitFactory.java   — ground/air/naval factories + Erekir tank/ship/mech
 *                        fabricators
 *   Reconstructor.java — Serpulo additive/multi/exp/tetrative reconstructors +
 *                        Erekir tank/ship/mech/prime refabricators
 * (RepairTower/RepairTurret — the other Java files in world/blocks/units/ —
 * live in defense.ts since W11.)
 *
 * Factories produce UnitPayloads that ride the shared PayloadBlockBuild state
 * machine (payloads.ts, W10-B2: moveOutPayload → front dump/move) and spawn
 * through UnitPayload.dump() (unit.add()) — same path as every other payload
 * producer in the game.
 *
 * Port deviations (all cited inline):
 *  - plans/upgrades carry unit content NAME strings (content-wave decision);
 *    resolved through content.getByName at runtime.
 *  - the unit command system (commandPos/UnitCommand config, Java
 *    UnitFactory.java L64-81/L424-430, Reconstructor L50-51/L337-343) is not
 *    ported; write/read still round-trip the Vec2/command slots so the save
 *    layout stays byte-compatible.
 *  - capacities[] (Java initCapacities — per-item max = stack.amount*2) is
 *    computed lazily per block (WeakMap) instead of at Block.init().
 *  - Drawf.construct for units is a CPU quad evaluation of unitbuild.frag
 *    (see drawConstructUnit below) — the port has no runtime shader pipeline.
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { UnlockableContent } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Events, Trigger, UnitCreateEvent } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { Effect, Fx, Pal } from '@/game/mindustry/entities/effects';
import { LAccess } from '@/game/mindustry/logic/logic';
import type { LAccessE } from '@/game/mindustry/logic/logic';
import { contentUnlockedNow } from '@/game/mindustry/game/research';
import type { UnitType } from '@/game/mindustry/content/units';
import type { Unit } from '../../entities/unit';
import { Building } from '../building';
import { Consume, BlockStatus } from '../block';
import type { Block } from '../block';
import { ItemStack } from '../../type/types';
import type { Item } from '../../type/types';
import { PayloadBlockBuild, UnitPayload, findFactoryRegion } from './payloads';
import {
  canDraw,
  findRegion,
  playSound,
  st,
  BehaviorBuild,
} from './behavior-bridge';

const tilesize = Vars.tilesize;

// ===========================================================================
// stats (blocks-def.ts UnitFactoryBlock / ReconstructorBlock carriers)
// ===========================================================================

/** UnitFactory.UnitPlan. */
export interface UnitPlanDef {
  /** unit content name, e.g. 'dagger' */
  unit: string;
  /** build time in ticks */
  time: number;
  requirements: ItemStack[];
}

export interface UnitFactoryStats {
  plans?: UnitPlanDef[];
  createSound?: string;
  createSoundVolume?: number;
}

export interface ReconstructorStats {
  constructTime?: number;
  /** [fromTypeName, toTypeName] pairs */
  upgrades?: [string, string][];
  createSound?: string;
  createSoundVolume?: number;
}

// ===========================================================================
// helpers
// ===========================================================================

/** content.getByName(ContentType.unit, name) — null when unknown. */
function unitTypeByName(name: string): UnitType | null {
  return content.getByName(ContentType.unit, name) as UnitType | null;
}

/** Java UnlockableContent.isBanned() → Rules.isBannedUnit (name-keyed here). */
function unitBanned(type: UnitType | null): boolean {
  return type !== null && state.rules.isBannedUnit(type.name);
}

/**
 * Java UnitFactory.initCapacities L99-107 / Reconstructor.initCapacities
 * L138-150: per-item capacity = max(stack.amount * 2) over every plan (factory)
 * or the ConsumeItems consumer (reconstructor); itemCapacity = max(10, that).
 * Computed once per block (Java does it in init()/afterPatch()).
 */
const capacityCache = new WeakMap<Block, Map<Item, number>>();

function capacitiesOf(block: Block, stacksList: ItemStack[][]): Map<Item, number> {
  let caps = capacityCache.get(block);
  if (caps === undefined) {
    caps = new Map();
    let itemCapacity = 10; // Java: unit factories can't control their own capacity
    for (const stacks of stacksList) {
      for (const stack of stacks) {
        caps.set(stack.item, Math.max(caps.get(stack.item) ?? 0, stack.amount * 2));
        itemCapacity = Math.max(itemCapacity, stack.amount * 2);
      }
    }
    // Java also assigns block.itemCapacity here (L101/L140) — the "items" bar
    // and LAccess.itemCapacity read it.
    block.itemCapacity = itemCapacity;
    capacityCache.set(block, caps);
  }
  return caps;
}

/** Java UnitFactory plans → requirements lists. */
function factoryCapacities(block: Block): Map<Item, number> {
  return capacitiesOf(block, (st<UnitFactoryStats>(block).plans ?? []).map((p) => p.requirements));
}

/** Java Reconstructor.findConsumer(ConsumeItems).items → requirements list. */
function reconCapacities(block: Block): Map<Item, number> {
  // Java Reconstructor.initCapacities L141: `ConsumeItems cons = findConsumer(...)`
  // — searches both the live consumers and the pre-init builder.
  const lists: ItemStack[][] = [];
  const fromConsumers = block.consumers.find((c) => (c as { items?: ItemStack[] }).items != null);
  if (fromConsumers != null) lists.push((fromConsumers as unknown as { items: ItemStack[] }).items);
  const builder = (block as unknown as { consumeBuilder?: Array<{ items?: ItemStack[] }> }).consumeBuilder;
  if (builder !== undefined) {
    for (const c of builder) if (c.items != null) lists.push(c.items);
  }
  return capacitiesOf(block, lists);
}

/**
 * BuildingComp.drawItemSelection — BuildingComp.java L1255-1263: the content's
 * fullIcon at the block's top-left corner, dark-gray shadow pass then main
 * pass. (UnitFactoryBuild.drawSelect L246-251 uses it with the plan's unit.)
 */
function drawItemSelection(build: Building, selection: UnlockableContent | null): void {
  if (selection == null || build.block == null) return;
  const region = findRegion(selection.icon());
  if (region === null) return;
  const dx = build.x - (build.block.size * tilesize) / 2;
  const dy = build.y + (build.block.size * tilesize) / 2;
  const h = 24 / 4, s = h * (region.width / region.height); // iconSmall/4, ratio()
  Draw.mixcol(Color.darkGray, 1);
  Draw.rect(region, dx, dy - 1, s, h);
  Draw.reset();
  Draw.rect(region, dx, dy, s, h);
}

// ---------------------------------------------------------------------------
// Drawf.construct (unit preview) — Drawf.java L556-558 → L582-603
// ---------------------------------------------------------------------------

/** Math.asin(0.9) — unitbuild.frag stripe threshold. */
const ASIN_09 = Math.asin(0.9);

/**
 * unitbuild.frag: `f = step(abs(sin(coords.x*2.0 + u_time)), 0.9)` — the ON
 * bands in coords.x ∈ [0,1] (region-relative), where |sin(a)| ≤ 0.9 with
 * a = 2·x + u_time (u_time = -time/20, Shaders.build.time assignment L569).
 * ON intervals of a: [kπ, kπ+asin(.9)] ∪ [kπ+π-asin(.9), (k+1)π].
 */
function stripeBands(uTime: number): Array<[number, number]> {
  const bands: Array<[number, number]> = [];
  const aLo = uTime, aHi = uTime + 2; // a spans exactly 2 rad over the sprite
  const kMin = Math.floor((aLo - Math.PI) / Math.PI) - 1;
  const kMax = Math.ceil(aHi / Math.PI) + 1;
  for (let k = kMin; k <= kMax; k++) {
    const intervals: Array<[number, number]> = [
      [k * Math.PI, k * Math.PI + ASIN_09],
      [k * Math.PI + Math.PI - ASIN_09, (k + 1) * Math.PI],
    ];
    for (const [s0, s1] of intervals) {
      const lo = Math.max(aLo, s0), hi = Math.min(aHi, s1);
      if (hi > lo) bands.push([(lo - uTime) / 2, (hi - uTime) / 2]);
    }
  }
  return bands;
}

/**
 * Drawf.construct — Java Drawf.java L556-558 (Building, UnlockableContent,
 * rotation, progress, alpha, time) → L582-603. The unit-under-construction
 * preview: sprite fading in with `progress` (unitbuild.frag `c.a *= u_progress`),
 * animated accent stripe bands (mix toward Pal.accent by `alpha` = speedScl),
 * and the Pal.accent scan line (`Lines.lineAngleCenter(x + sin(time, 20,
 * size/2), y, 90, size)` with Draw.alpha(alpha), L597-600).
 *
 * CPU quad evaluation — same convention as buildblock.ts drawConstructSprite
 * (the block twin of this shader): sub-quad UVs mapped y-up, rotated about the
 * build center. Alpha approximation noted at each pass (the per-pixel quirk
 * orig.a²·progress collapses to `progress` for the opaque unit sprites).
 */
function drawConstructUnit(
  x: number, y: number, region: TextureRegion,
  rotation: number, progress: number, alpha: number, time: number, size: number,
): void {
  const batch = Draw.batch;
  if (batch === null || region.texture === null || region.width <= 0 || region.height <= 0) return;

  const w = region.width, h = region.height;
  const cos = rotation === 0 ? 1 : Mathf.cosDeg(rotation);
  const sin = rotation === 0 ? 0 : Mathf.sinDeg(rotation);
  // center-origin rotation of a native-size quad (arc Draw.rect(region, x, y, rotation))
  const corner = (px: number, py: number): [number, number] => {
    if (rotation === 0) return [px, py];
    const dx = px - x, dy = py - y;
    return [x + cos * dx - sin * dy, y + sin * dx + cos * dy];
  };
  // draw the texel column band [tx0, tx1] (full height) with current color/mixcol
  const uOf = (tx: number): number => region.u + (tx / w) * (region.u2 - region.u);
  const drawBand = (tx0: number, tx1: number): void => {
    const [ax, ay] = corner(x - w / 2 + tx0, y - h / 2);
    const [bx, by] = corner(x - w / 2 + tx1, y - h / 2);
    const [cx, cy] = corner(x - w / 2 + tx1, y + h / 2);
    const [dx, dy] = corner(x - w / 2 + tx0, y + h / 2);
    batch.quadTex(region.texture!,
      ax, ay, bx, by, cx, cy, dx, dy,
      uOf(tx0), region.v2, uOf(tx1), region.v2, uOf(tx1), region.v, uOf(tx0), region.v);
  };

  // case: reveal — sprite at alpha = progress (frag L20-22: c.a *= u_progress,
  // then × orig alpha; opaque unit sprites → exactly progress)
  Draw.color(1, 1, 1, Mathf.clamp(progress));
  Draw.mixcol(null);
  drawBand(0, w);

  // case: stripes — mix(c, u_color, f * u_color.a) on the ON bands: the sprite
  // color lerped toward Pal.accent by `alpha` (speedScl warmup)
  if (alpha > 0.001) {
    Draw.mixcol(Pal.accent, Mathf.clamp(alpha));
    for (const [x0, x1] of stripeBands(-time / 20)) {
      drawBand(x0 * w, x1 * w);
    }
    Draw.mixcol(null);
  }

  // scan line — Drawf.java L597-600
  Draw.color(Pal.accent);
  Draw.alpha(Mathf.clamp(alpha));
  Lines.stroke(1); // arc Lines default stroke (Lines.java L12)
  Lines.lineAngleCenter(x + Mathf.sin(time, 20, size / 2), y, 90, size);

  Draw.reset();
}

// ===========================================================================
// UnitBlock.UnitBuild — UnitBlock.java L26-40
// ===========================================================================

/**
 * Base of UnitFactoryBuild/ReconstructorBuild (Java UnitBuild extends
 * PayloadBlockBuild&lt;UnitPayload&gt;). Fields `progress, time, speedScl`
 * (progress renamed progressv — Building.progress() is a method in the port).
 */
export class UnitBuild extends PayloadBlockBuild {
  progressv = 0;
  time = 0;
  speedScl = 0;

  /** Java UnitBuild.spawned L29-32. */
  spawned(): void {
    this.progressv = 0;
    this.payload = null;
  }

  /**
   * Java UnitBuild.dumpPayload L34-39: `if(payload.dump()){ Call.unitBlockSpawn(tile); }`
   * — the remote resolves to build.spawned() (no net in this port: direct call).
   * Replaces the base translate-forward/rollback body entirely.
   */
  dumpPayload(): void {
    if (this.payload !== null && this.payload.dump()) {
      this.spawned();
    }
  }
}

// ===========================================================================
// UnitFactory — UnitFactory.java
// ===========================================================================

export class UnitFactoryBuild extends UnitBuild {
  /** Java UnitFactoryBuild.commandPos (x part; null-able — see commandSet). */
  commandX = 0;
  /** Java UnitFactoryBuild.commandPos (y part). */
  commandY = 0;
  /** commandPos != null (commands not ported — save round-trip only). */
  commandSet = false;
  currentPlan = -1;

  get plans(): UnitPlanDef[] {
    return st<UnitFactoryStats>(this.block).plans ?? [];
  }

  /** The resolved UnitType of a plan (null when the content name is unknown). */
  planUnit(index: number): UnitType | null {
    const plan = this.plans[index];
    return plan == null ? null : unitTypeByName(plan.unit);
  }

  /** Java UnitFactoryBuild.unit() L468-470. */
  unit(): UnitType | null {
    return this.currentPlan === -1 ? null : this.planUnit(this.currentPlan);
  }

  /** Java UnitFactoryBuild.fraction L226-228. */
  fraction(): number {
    return this.currentPlan === -1 ? 0 : this.progressv / (this.plans[this.currentPlan]?.time ?? 1);
  }

  /**
   * Java UnitFactoryBuild.created L238-243: auto-set to the first plan whose
   * unit is unlocked ("it's better than nothing").
   */
  created(): void {
    if (this.currentPlan === -1) {
      this.currentPlan = this.plans.findIndex((p) => {
        const u = unitTypeByName(p.unit);
        return u !== null && contentUnlockedNow(u);
      });
    }
    // Java initCapacities (init()) — per-item capacity + block.itemCapacity
    // (max(10, stack.amount*2)); warmed on placement so bars/senses read it.
    factoryCapacities(this.block);
  }

  /** Java UnitFactoryBuild.drawSelect L246-251. */
  drawSelect(): void {
    // super.drawSelect() — Java BuildingComp.drawSelect L1242-1253 is
    // block.drawOverlay (empty default) + the inactiveUnitFactory activation
    // countdown (only under rules.unitActivationDelay — default 0, never shown).
    if (this.plans.length > 1 && this.currentPlan !== -1 && this.currentPlan < this.plans.length) {
      drawItemSelection(this, this.planUnit(this.currentPlan));
    }
  }

  /**
   * Java UnitFactoryBuild.updateTile L392-443 (verbatim).
   */
  updateTile(): void {
    if (!this.block.configurable) {
      this.currentPlan = 0;
    }

    if (this.currentPlan < 0 || this.currentPlan >= this.plans.length) {
      this.currentPlan = -1;
    }

    if (this.efficiency > 0 && this.currentPlan !== -1) {
      this.time += this.edelta() * this.speedScl * state.rules.unitBuildSpeed(this.team);
      this.progressv += this.edelta() * state.rules.unitBuildSpeed(this.team);
      this.speedScl = Mathf.lerpDelta(this.speedScl, 1, 0.05);
    } else {
      this.speedScl = Mathf.lerpDelta(this.speedScl, 0, 0.05);
    }

    this.moveOutPayload();

    if (this.currentPlan !== -1 && this.payload === null) {
      const plan = this.plans[this.currentPlan];
      const planUnit = this.planUnit(this.currentPlan);

      // make sure to reset plan when the unit got banned after placement
      // (Java L415-418; unknown unit types resolve null — same reset)
      if (planUnit === null || unitBanned(planUnit)) {
        this.currentPlan = -1;
        return;
      }

      if (this.progressv >= plan.time) {
        this.progressv %= 1;

        // Java L423-430: create + commandPos/default command assignment —
        // the command system is not ported (see header).
        const unit = planUnit.create(this.team);

        // Java L432: createSound.at(this, 1f + Mathf.range(0.06f), createSoundVolume)
        const stats = st<UnitFactoryStats>(this.block);
        playSound(stats.createSound ?? 'unitCreate', this.x, this.y,
          stats.createSoundVolume ?? 1, 1 + Mathf.range(0.06));
        this.payload = new UnitPayload(unit);
        this.payVector.zero();
        this.consume();
        Events.fire(new UnitCreateEvent(unit, this, null));
      }

      this.progressv = Mathf.clamp(this.progressv, 0, plan.time);
    } else {
      this.progressv = 0;
    }
  }

  /** Java UnitFactoryBuild.shouldConsume L446-449. */
  shouldConsume(): boolean {
    if (this.currentPlan === -1) return false;
    return this.enabled && this.payload === null && this.team.activateUnitFactories();
  }

  /** Java UnitFactoryBuild.status L452-455. */
  status(): BlockStatus {
    if (!this.team.activateUnitFactories()) return BlockStatus.inactiveUnitFactory;
    return super.status();
  }

  /** Java UnitFactoryBuild.getMaximumAccepted L458-460. */
  getMaximumAccepted(item: Item): number {
    return Math.round((factoryCapacities(this.block).get(item) ?? 0) * state.rules.unitCost(this.team));
  }

  /** Java UnitFactoryBuild.acceptItem L463-466. */
  acceptItem(_source: Building, item: Item): boolean {
    return this.currentPlan !== -1
      && this.items!.get(item) < this.getMaximumAccepted(item)
      && this.plans[this.currentPlan].requirements.some((stack) => stack.item === item);
  }

  /** Java UnitFactoryBuild.sense L269-274. */
  sense(sensor: LAccessE): number {
    if (sensor === LAccess.progress) return Mathf.clamp(this.fraction());
    if (sensor === LAccess.itemCapacity) {
      return Math.round(this.block.itemCapacity * state.rules.unitCost(this.team));
    }
    return super.sense(sensor);
  }

  /** Java UnitFactoryBuild.senseObject L264-267. */
  senseObject(sensor: LAccessE): unknown {
    if (sensor === LAccess.config) return this.unit();
    return super.senseObject(sensor);
  }

  /** Java UnitFactoryBuild.config L367-369. */
  config(): number {
    return this.currentPlan;
  }

  /** Java UnitFactoryBuild.draw L372-389 (verbatim region chain). */
  draw(): void {
    if (!canDraw()) return;
    // region (block's own sprite, unrotated)
    const region = findRegion(this.block.region);
    if (region !== null) Draw.rect(region, this.x, this.y);
    // outRegion (PayloadBlock.load: findFactoryRegion("-out")), rotated
    const out = findFactoryRegion(this.block, '-out');
    if (out !== null) Draw.rect(out, this.x, this.y, this.rotdeg());

    if (this.currentPlan !== -1) {
      const plan = this.plans[this.currentPlan];
      const unit = this.planUnit(this.currentPlan);
      if (unit != null) {
        const preview = findRegion(unit.icon()); // unit.fullIcon
        if (preview !== null) {
          // Java L378: Draw.draw(Layer.blockOver, () -> Drawf.construct(this,
          //   plan.unit, rotdeg() - 90f, progress / plan.time, speedScl, time))
          const rotation = this.rotdeg() - 90;
          const progress = this.progressv / plan.time;
          const speedScl = this.speedScl;
          const time = this.time;
          const size = this.block.size * tilesize - 4;
          const x = this.x, y = this.y;
          drawZ(Layer.blockOver, () =>
            drawConstructUnit(x, y, preview, rotation, progress, speedScl, time, size));
        }
      }
    }

    Draw.z(Layer.blockOver);

    this.payRotation = this.rotdeg();
    this.drawPayload();

    Draw.z(Layer.blockOver + 0.1);

    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) Draw.rect(top, this.x, this.y);
  }

  /** Java UnitFactoryBuild.version L472-475. */
  version(): number {
    return 3;
  }

  /**
   * Java UnitFactoryBuild.write L477-484: super (PayloadBlockBuild — payVector,
   * payRotation, payload) + f(progress) + s(currentPlan) + writeVecNullable +
   * writeCommand.
   */
  write(write: Writes): void {
    super.write(write);
    write.f(this.progressv);
    write.s(this.currentPlan);
    write.f(this.commandSet ? this.commandX : Number.NaN);
    write.f(this.commandSet ? this.commandY : Number.NaN);
    write.b(255); // TypeIO.writeCommand(null)
  }

  /** Java UnitFactoryBuild.read L486-498. */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.progressv = read.f();
    this.currentPlan = read.s();
    if (revision >= 2) {
      // TypeIO.readVecNullable: two floats (NaN = null)
      const x = read.f();
      const y = read.f();
      if (!Number.isNaN(x) && !Number.isNaN(y)) {
        this.commandX = x;
        this.commandY = y;
        this.commandSet = true;
      }
    }
    if (revision >= 3) {
      read.b(); // command id (255 = null; commands not tracked in this port)
    }
  }
}

/** Java UnitFactory config(Integer) L58-67. */
export function unitFactoryConfig(build: Building, value: unknown): void {
  const b = build as UnitFactoryBuild;
  const i = value as number;
  if (b.currentPlan === i) return;
  const plans = st<UnitFactoryStats>(b.block).plans ?? [];
  b.currentPlan = i < 0 || i >= plans.length ? -1 : i;
  b.progressv = 0;
}

// ===========================================================================
// Reconstructor — Reconstructor.java
// ===========================================================================

export class ReconstructorBuild extends UnitBuild {
  /** Java ReconstructorBuild.commandPos (x part). */
  commandX = 0;
  /** Java ReconstructorBuild.commandPos (y part). */
  commandY = 0;
  /** commandPos != null (commands not ported — save round-trip only). */
  commandSet = false;
  constructing = false;

  get constructTime(): number {
    return st<ReconstructorStats>(this.block).constructTime ?? 60 * 2;
  }

  get upgrades(): [string, string][] {
    return st<ReconstructorStats>(this.block).upgrades ?? [];
  }

  /** Java ReconstructorBuild.fraction L168-170. */
  fraction(): number {
    return this.progressv / this.constructTime;
  }

  /** Java initCapacities (init()) warm-up — see factoryCapacities. */
  created(): void {
    reconCapacities(this.block);
  }

  /** Java ReconstructorBuild.upgrade L393-396. */
  upgrade(type: UnitType): UnitType | null {
    for (const [from, to] of this.upgrades) {
      if (from === type.name) return unitTypeByName(to);
    }
    return null;
  }

  /** Java ReconstructorBuild.hasUpgrade L388-391. */
  hasUpgrade(type: UnitType): boolean {
    const t = this.upgrade(type);
    return t !== null && (contentUnlockedNow(t) || this.team.isAI()) && !unitBanned(type);
  }

  /** Java ReconstructorBuild.constructing L384-386. */
  constructingUnit(): boolean {
    return this.payload instanceof UnitPayload && this.hasUpgrade(this.payload.unit.type);
  }

  /** Java ReconstructorBuild.unit L377-382. */
  unit(): UnitType | null {
    if (!(this.payload instanceof UnitPayload)) return null;
    const t = this.upgrade(this.payload.unit.type);
    return t !== null && (contentUnlockedNow(t) || this.team.isAI()) ? t : null;
  }

  /** Java ReconstructorBuild.acceptUnitPayload L183-185. */
  acceptUnitPayload(unit: Unit): boolean {
    return this.hasUpgrade(unit.type) && !unitBanned(this.upgrade(unit.type));
  }

  /**
   * Java ReconstructorBuild.acceptPayload L233-257 (verbatim; the not-researched
   * overlay flash uses the icon regions 'icon-tree'/'icon-cancel' — font glyphs
   * in vanilla, absent from this port's atlas, so the overlay draws nothing).
   */
  acceptPayload(source: Building | null, payload: unknown): boolean {
    if (!(this.payload === null
      && (this.enabled || source === this)
      && this.relativeTo(source!) !== this.rotation
      && payload instanceof UnitPayload)) {
      return false;
    }

    const upgraded = this.upgrade(payload.unit.type);

    if (upgraded !== null) {
      if (!contentUnlockedNow(upgraded) && !this.team.isAI()) {
        // flash "not researched"
        payload.showOverlay('icon-tree');
        Events.fireTrigger(Trigger.cannotUpgrade);
      }

      if (unitBanned(upgraded)) {
        // flash an X, meaning 'banned'
        payload.showOverlay('icon-cancel');
      }
    }

    return upgraded !== null && (this.team.isAI() || contentUnlockedNow(upgraded)) && !unitBanned(upgraded);
  }

  /** Java ReconstructorBuild.status L260-263. */
  status(): BlockStatus {
    if (!this.team.activateUnitFactories()) return BlockStatus.inactiveUnitFactory;
    return super.status();
  }

  /** Java ReconstructorBuild.getMaximumAccepted L266-268. */
  getMaximumAccepted(item: Item): number {
    return Math.round((reconCapacities(this.block).get(item) ?? 0) * state.rules.unitCost(this.team));
  }

  /** Java ReconstructorBuild.overwrote L271-275. */
  overwrote(previous: Building[]): void {
    const first = previous[0];
    if (first != null && first.block === this.block && first.items != null && this.items != null) {
      this.items.addModule(first.items);
    }
  }

  /** Java ReconstructorBuild.sense L361-365. */
  sense(sensor: LAccessE): number {
    if (sensor === LAccess.progress) return Mathf.clamp(this.fraction());
    if (sensor === LAccess.itemCapacity) {
      return Math.round(this.block.itemCapacity * state.rules.unitCost(this.team));
    }
    return super.sense(sensor);
  }

  /** Java ReconstructorBuild.senseObject L311-314. */
  senseObject(sensor: LAccessE): unknown {
    if (sensor === LAccess.config) return this.unit();
    return super.senseObject(sensor);
  }

  /** Java ReconstructorBuild.updateTile L317-358 (verbatim). */
  updateTile(): void {
    // cache value to prevent repeated calls and multithreading issues
    this.constructing = this.constructingUnit();
    let valid = false;

    if (this.payload !== null) {
      // check if offloading
      if (!(this.payload instanceof UnitPayload) || !this.hasUpgrade(this.payload.unit.type)) {
        this.moveOutPayload();
      } else { // update progress
        if (this.moveInPayload()) {
          if (this.efficiency > 0) {
            valid = true;
            this.progressv += this.edelta() * state.rules.unitBuildSpeed(this.team);
          }

          // upgrade the unit
          if (this.progressv >= this.constructTime) {
            const unitPayload = this.payload as UnitPayload;
            const upgraded = this.upgrade(unitPayload.unit.type);
            if (upgraded !== null) {
              unitPayload.unit = upgraded.create(unitPayload.unit.team);
            }

            // Java L337-343: commandPos/command assignment — command system
            // not ported (see header).

            const stats = st<ReconstructorStats>(this.block);
            playSound(stats.createSound ?? 'unitCreate', this.x, this.y,
              stats.createSoundVolume ?? 1, 1 + Mathf.range(0.06));
            this.progressv %= 1;
            Effect.shake(2, 3, this.x, this.y);
            Fx.producesmoke.at(this.x, this.y);
            this.consume();
            Events.fire(new UnitCreateEvent(unitPayload.unit, this, null));
          }
        }
      }
    }

    this.speedScl = Mathf.lerpDelta(this.speedScl, valid ? 1 : 0, 0.05);
    this.time += this.edelta() * this.speedScl * state.rules.unitBuildSpeed(this.team);
  }

  /** Java ReconstructorBuild.shouldConsume L368-370. */
  shouldConsume(): boolean {
    return this.constructing && this.enabled && this.team.activateUnitFactories();
  }

  /** Java ReconstructorBuild.config L373-375 — the UnitCommand (not ported). */
  config(): unknown {
    return null;
  }

  /** Java ReconstructorBuild.draw L278-308 (verbatim region chain). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.region);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // draw input
    const inRegion = findFactoryRegion(this.block, '-in');
    if (inRegion !== null) {
      let fallback = true;
      for (let i = 0; i < 4; i++) {
        if (this.blends(i) && i !== this.rotation) {
          Draw.rect(inRegion, this.x, this.y, (i * 90) - 180);
          fallback = false;
        }
      }
      if (fallback) Draw.rect(inRegion, this.x, this.y, this.rotation * 90);
    }

    const out = findFactoryRegion(this.block, '-out');
    if (out !== null) Draw.rect(out, this.x, this.y, this.rotdeg());

    if (this.constructing && this.hasArrived() && this.payload instanceof UnitPayload) {
      const unitPayload = this.payload;
      const upgraded = this.upgrade(unitPayload.unit.type);
      const progress = this.progressv / this.constructTime;
      const speedScl = this.speedScl;
      const time = this.time;
      const x = this.x, y = this.y;
      const rotation = unitPayload.rotation() - 90;
      const size = this.block.size * tilesize - 4;
      drawZ(Layer.blockOver, () => {
        // Java L295-297: the OLD unit fading out under the preview
        Draw.alpha(1 - progress);
        const full = findRegion(unitPayload.unit.type.icon());
        if (full !== null) Draw.rect(full, x, y, rotation);
        Draw.reset();
        // Java L298: Drawf.construct(this, upgrade(...), payload.rotation() - 90f, ...)
        if (upgraded !== null) {
          const preview = findRegion(upgraded.icon());
          if (preview !== null) {
            drawConstructUnit(x, y, preview, rotation, progress, speedScl, time, size);
          }
        }
      });
    } else {
      Draw.z(Layer.blockOver);

      this.drawPayload();
    }

    Draw.z(Layer.blockOver + 0.1);

    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) Draw.rect(top, this.x, this.y);
  }

  /** Java ReconstructorBuild.version L398-401. */
  version(): number {
    return 3;
  }

  /**
   * Java ReconstructorBuild.write L403-410: super (PayloadBlockBuild) +
   * f(progress) + writeVecNullable + writeCommand.
   */
  write(write: Writes): void {
    super.write(write);
    write.f(this.progressv);
    write.f(this.commandSet ? this.commandX : Number.NaN);
    write.f(this.commandSet ? this.commandY : Number.NaN);
    write.b(255); // TypeIO.writeCommand(null)
  }

  /** Java ReconstructorBuild.read L412-427. */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    if (revision >= 1) {
      this.progressv = read.f();
    }
    if (revision >= 2) {
      const x = read.f();
      const y = read.f();
      if (!Number.isNaN(x) && !Number.isNaN(y)) {
        this.commandX = x;
        this.commandY = y;
        this.commandSet = true;
      }
    }
    if (revision >= 3) {
      read.b(); // command id
    }
  }
}

// ===========================================================================
// ConsumeItemDynamic port — plan-based item requirements (factories + recons)
// ===========================================================================

/** Java ConsumeItemDynamic(getter) for UnitFactory plans / Reconstructor upgrades. */
export class ConsumeItemPlans extends Consume {
  /** Java Consume.multiplier (Floatf&lt;Building&gt;) — the lead-owned base lacks the field. */
  multiplier: (build: Building) => number = () => 1;

  constructor(private getItems: (build: Building) => ItemStack[]) {
    super();
  }

  apply(block: Block): void {
    block.hasItems = true;
    block.acceptsItems = true;
  }

  trigger(build: Building): void {
    for (const stack of this.getItems(build)) {
      build.items!.remove(stack.item, Math.round(stack.amount * this.multiplier(build)));
    }
  }

  efficiency(build: Building): number {
    const items = this.getItems(build);
    return build.consumeTriggerValid() || build.items!.hasStacksScaled(items, this.multiplier(build)) ? 1 : 0;
  }
}
