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
 *  - Drawf.construct for units is the canonical CPU quad evaluation of
 *    unitbuild.frag in graphics/drawf.ts (W17-A10 construct region — the
 *    port has no runtime shader pipeline); the W15-F5 local copy drew raw
 *    region pixels (4× too big, R9-15) and was removed.
 */
import { Mathf, Vec2, Rect } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines, Fill } from '@/game/arc/graphics/batch';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { UnlockableContent } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Events, Trigger, UnitCreateEvent, WorldLoadBeginEvent } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { queueZDraw } from '@/game/mindustry/graphics/blockrenderer'; // W21-B1: payload/factory z-order queues
import { Drawf } from '@/game/mindustry/graphics/drawf'; // W17-A10: canonical Drawf.construct
import { Effect, Fx, Pal } from '@/game/mindustry/entities/effects';
import { Groups } from '@/game/mindustry/entities/groups';
import { LAccess } from '@/game/mindustry/logic/logic';
import type { LAccessE } from '@/game/mindustry/logic/logic';
import type { ContentLike } from '@/game/mindustry/logic/logic';
import { contentUnlockedNow } from '@/game/mindustry/game/research';
import type { UnitType } from '@/game/mindustry/content/units';
import { UnitTypes } from '@/game/mindustry/content/units';
import type { Unit } from '../../entities/unit';
import { Building } from '../building';
import { Consume, ConsumeItems, BlockStatus } from '../block';
import type { Block } from '../block';
import { ItemStack } from '../../type/types';
import type { Item } from '../../type/types';
import { Geometry, Tile } from '../tile';
import { world } from '../world';
import {
  PayloadBlockBuild,
  PayloadSeq,
  PayloadLoaderBuild,
  PayloadUnloaderBuild,
  ConstructorBuild,
  UnitPayload,
  BuildPayload,
  canCreateUnit,
  constructorConfig,
  constructorConfigClear,
  payloadTimerLoad,
  ConsumePowerDynamic,
  findFactoryRegion,
  type Payload,
  type PayloadAcceptor,
  type PayloadBlockStats,
  type ConstructorStats,
  type PayloadLoaderStats,
} from './payloads';
import { AssemblerAI, assignSpawnAI, getUnitAI } from '@/game/mindustry/ai';
import type { AssemblerUnitPlan } from '../../content/blocks-def';
import {
  angleTo,
  approachDelta,
  canDraw,
  consumeBuilderOf,
  ensureTimers,
  findRegion,
  playSound,
  st,
  trnsx,
  trnsy,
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
        const preview = findRegion(unit.icon()); // Java fullIcon (loadIcon chain)
        if (preview !== null) {
          // Java L378: Draw.draw(Layer.blockOver, () -> Drawf.construct(this,
          //   plan.unit, rotdeg() - 90f, progress / plan.time, speedScl, time))
          // → the (t, region, rotation, ...) Building form: Pal.accent + scan
          // line, size default block.size*tilesize - 4 (Drawf.java L582-584).
          // W21-B1: queueZDraw (flushes at Layer.groundUnit = the Java sorted
          // position of 35; the old layer.ts drawZ flushed at flyingUnit/115,
          // over bullets/units).
          const rotation = this.rotdeg() - 90;
          const progress = this.progressv / plan.time;
          const speedScl = this.speedScl;
          const time = this.time;
          queueZDraw(Layer.blockOver, () =>
            Drawf.construct(this, preview, rotation, progress, speedScl, time));
        }
      }
    }

    // Java L381-388: Draw.z(Layer.blockOver) + drawPayload() (the payload
    // queues itself at 35, W21-B1) then top at Layer.blockOver + 0.1 (35.1)
    // — the top must ALSO be queued to stay above the deferred payload.
    Draw.z(Layer.blockOver);

    this.payRotation = this.rotdeg();
    this.drawPayload();

    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) {
      const x = this.x, y = this.y;
      queueZDraw(Layer.blockOver + 0.1, () => {
        Draw.rect(top, x, y);
      });
    }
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
      // Java L294-299: Draw.draw(Layer.blockOver, ...) — queueZDraw for the
      // exact sorted position of 35 (W21-B1; was layer.ts drawZ → flushed at
      // flyingUnit/115, over bullets/units).
      queueZDraw(Layer.blockOver, () => {
        // Java L295-297: the OLD unit fading out under the preview
        Draw.alpha(1 - progress);
        const full = findRegion(unitPayload.unit.type.icon()); // fullIcon
        if (full !== null) Draw.rect(full, x, y, rotation);
        Draw.reset();
        // Java L298: Drawf.construct(this, upgrade(...), payload.rotation() - 90f,
        //   progress / constructTime, speedScl, time) — Building form
        if (upgraded !== null) {
          const preview = findRegion(upgraded.icon());
          if (preview !== null) {
            Drawf.construct(this, preview, rotation, progress, speedScl, time);
          }
        }
      });
    } else {
      // Java L300-303: Draw.z(Layer.blockOver) + drawPayload() — the payload
      // queues itself at 35 (W21-B1).
      Draw.z(Layer.blockOver);

      this.drawPayload();
    }

    // Java L305-307: top at Layer.blockOver + 0.1 (35.1) — queued above the
    // deferred payload sprite (W21-B1).
    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) {
      const x = this.x, y = this.y;
      queueZDraw(Layer.blockOver + 0.1, () => {
        Draw.rect(top, x, y);
      });
    }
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

// ===========================================================================
// W20-A6 — UnitAssembler + UnitAssemblerModule + UnitCargoLoader +
// UnitCargoUnloadPoint (the Erekir payload economy back half)
// ===========================================================================

/** UnitAssembler stats shape (blocks-def.ts UnitAssemblerBlock carriers;
 *  drone fields are Java block defaults — UnitAssembler.java L45-55 — the
 *  stat carrier does not define them). */
export interface UnitAssemblerStats extends PayloadBlockStats {
  plans?: AssemblerUnitPlan[];
  areaSize?: number;
  /** Java droneType (UnitType) — content name here; default 'assembly-drone'. */
  droneType?: string;
  /** Java dronesCreated = 4 (L48). */
  dronesCreated?: number;
  /** Java droneConstructTime = 60f*4f (L49). */
  droneConstructTime?: number;
  createSound?: string;
  createSoundVolume?: number;
}

/** A resolved mindustry.type.PayloadStack (item content + amount). */
interface ResolvedPayloadStack {
  item: UnlockableContent;
  amount: number;
}

/** Resolve a plan's PayloadStack name records to content (cached per build
 *  by current tier — the plan set never changes at runtime). */
const assemblerStackCache = new WeakMap<Building, { tier: number; stacks: ResolvedPayloadStack[] }>();

function resolvePlanStacks(build: Building): ResolvedPayloadStack[] {
  const b = build as UnitAssemblerBuild;
  const plan = b.plan();
  const cached = assemblerStackCache.get(build);
  if (cached !== undefined && cached.tier === b.currentTier) return cached.stacks;

  const stacks: ResolvedPayloadStack[] = [];
  if (plan != null) {
    for (const stack of plan.requirements) {
      if (stack.block !== undefined) {
        const block = content.getByName<Block>(ContentType.block, stack.block);
        if (block != null) stacks.push({ item: block, amount: stack.amount });
      } else if (stack.unit !== undefined) {
        const unit = content.getByName<UnitType>(ContentType.unit, stack.unit);
        if (unit != null) stacks.push({ item: unit, amount: stack.amount });
      }
    }
  }
  assemblerStackCache.set(build, { tier: b.currentTier, stacks });
  return stacks;
}

/**
 * ConsumePayloadDynamic — mindustry/world/consumers/ConsumePayloadDynamic.java
 * (whole class): efficiency/trigger over the building's PayloadSeq vs the
 * current plan's PayloadStacks (UnitAssembler.init L158 registers it).
 */
export class ConsumePayloadDynamic extends Consume {
  constructor(private getStacks: (build: Building) => ResolvedPayloadStack[]) {
    super();
  }

  efficiency(build: Building): number {
    const mult = this.multiplier(build);
    // PayloadSeqLike (building.ts) carries only total/get — the real
    // PayloadSeq (payloads.ts) provides contains/remove; every payload-
    // economy block implements getPayloads() returning a PayloadSeq.
    const seq = build.getPayloads() as PayloadSeq | null;
    if (seq === null) return 0;
    for (const stack of this.getStacks(build)) {
      if (!seq.contains(stack.item, Math.round(stack.amount * mult))) {
        return 0;
      }
    }
    return 1;
  }

  trigger(build: Building): void {
    const mult = this.multiplier(build);
    const seq = build.getPayloads() as PayloadSeq | null;
    if (seq === null) return;
    for (const stack of this.getStacks(build)) {
      seq.remove(stack.item, Math.round(stack.amount * mult));
    }
  }
}

/** YeetData — UnitAssembler.java L292-301 (the payloadDeposit effect data). */
interface YeetData {
  target: { x: number; y: number };
  item: UnlockableContent;
}

/** Units.anyEntities(x, y, w, h, filter) — Units.java L430-443 (square). */
function anyEntities(x: number, y: number, size: number, filter: (u: Unit) => boolean): boolean {
  const hw = size / 2;
  for (const u of Groups.unit.all) {
    if (u.x >= x - hw && u.x <= x + hw && u.y >= y - hw && u.y <= y + hw && filter(u)) return true;
  }
  return false;
}

/** Groups.unit.getByID — port: linear scan (entityio.ts findUnitById). */
function unitById(id: number): Unit | null {
  for (const u of Groups.unit.all) {
    if (u.id === id) return u;
  }
  return null;
}

/** BuildingTetherComp duck-type (entities/unit.ts is A1-owned — the tether is
 *  attached as an instance property by the spawning block, consumed by
 *  CargoAI/AssemblerAI holders; despawn on tether loss is driven from the
 *  block's onRemoved, matching BuildingTetherComp.update's net effect). */
interface TetheredUnit {
  tetherBuilding?: () => Building | null;
}

/** Drawf.dashRectBasic — Drawf.java L268-273 (via dashLineBasic L245-247:
 *  segments = max(|dx|,|dy|)/tilesize*2, Lines.dashLine). */
function dashLineBasic(x1: number, y1: number, x2: number, y2: number): void {
  const segments = Math.trunc(Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2)) / tilesize * 2);
  Lines.dashLine(x1, y1, x2, y2, segments);
}

function dashRectBasic(x: number, y: number, width: number, height: number): void {
  dashLineBasic(x, y, x + width, y);
  dashLineBasic(x + width, y, x + width, y + height);
  dashLineBasic(x + width, y + height, x, y + height);
  dashLineBasic(x, y + height, x, y);
}

function dashSquareBasic(x: number, y: number, size: number): void {
  dashRectBasic(x - size / 2, y - size / 2, size, size);
}

// ===========================================================================
// UnitAssemblerBuild — UnitAssembler.java L315-786 (UnitAssemblerBuild)
// ===========================================================================

/** UnitAssembler.java L315+. */
export class UnitAssemblerBuild extends PayloadBlockBuild {
  /** Java readUnits (IntSeq) — unit ids to resolve on the first update. */
  readUnits: number[] = [];
  /** Java commandPos (Vec2 @Nullable) — command system not ported (save round-trip). */
  commandX = 0;
  commandY = 0;
  commandSet = false;
  /** Java units (Seq&lt;Unit&gt;) — the assembly drones. */
  units: Unit[] = [];
  /** Java modules (Seq&lt;UnitAssemblerModuleBuild&gt;). */
  modules: UnitAssemblerModuleBuild[] = [];
  /** Java blocks (PayloadSeq) — the consumed payload inventory. */
  blocks = new PayloadSeq();
  progressv = 0;
  /** Java field warmup (UnitAssembler.java L47 region) — renamed warmupv:
   *  Building.warmup() is a *method* in the port (UnitBuild renamed its
   *  progress the same way, see L203-211). No warmup() override in Java
   *  either — external warmup() calls stay at the base 0, 1:1. */
  warmupv = 0;
  droneWarmup = 0;
  powerWarmup = 0;
  sameTypeWarmup = 0;
  invalidWarmup = 0;
  currentTier = 0;
  lastTier = -2;
  wasOccupied = false;
  droneProgress = 0;
  totalDroneProgress = 0;

  get assemblerStats(): UnitAssemblerStats {
    return st<UnitAssemblerStats>(this.block);
  }

  get areaSize(): number {
    return this.assemblerStats.areaSize ?? 11;
  }

  get dronesCreated(): number {
    return this.assemblerStats.dronesCreated ?? 4;
  }

  get droneConstructTime(): number {
    return this.assemblerStats.droneConstructTime ?? 60 * 4;
  }

  get droneType(): UnitType {
    const name = this.assemblerStats.droneType ?? 'assembly-drone';
    return content.getByName<UnitType>(ContentType.unit, name) ?? UnitTypes.assemblyDrone;
  }

  /** Java getUnitSpawn (L332-336). */
  getUnitSpawn(): Vec2 {
    const len = tilesize * (this.areaSize + this.block.size) / 2;
    return new Vec2(
      this.x + Geometry.d4xi(this.rotation) * len,
      this.y + Geometry.d4yi(this.rotation) * len,
    );
  }

  /** Java getRect (L76-84, static form) — the construction-area rect. */
  getRect(rect: Rect, x: number, y: number, rotation: number): Rect {
    const s = this.areaSize * tilesize;
    rect.set(x - s / 2, y - s / 2, s, s);
    const len = tilesize * (this.areaSize + this.block.size) / 2;
    rect.x += Geometry.d4xi(rotation) * len;
    rect.y += Geometry.d4yi(rotation) * len;
    return rect;
  }

  /** Java moduleFits (L338-351). */
  moduleFits(other: Block, ox: number, oy: number, rotation: number): boolean {
    const dx = ox + Geometry.d4xi(rotation) * (other.size / 2 + 0.5) * tilesize;
    const dy = oy + Geometry.d4yi(rotation) * (other.size / 2 + 0.5) * tilesize;

    const spawn = this.getUnitSpawn();

    if (Tile.relativeToFloat(ox, oy, spawn.x, spawn.y) !== rotation) {
      return false;
    }

    const dst = Math.max(Math.abs(dx - spawn.x), Math.abs(dy - spawn.y));
    return Mathf.equal(dst, tilesize * this.areaSize / 2 - tilesize / 2);
  }

  /** Java updateModules (L353-356). */
  updateModules(build: UnitAssemblerModuleBuild): void {
    if (!this.modules.includes(build)) this.modules.push(build);
    this.checkTier();
  }

  /** Java removeModule (L358-361). */
  removeModule(build: UnitAssemblerModuleBuild): void {
    const i = this.modules.indexOf(build);
    if (i !== -1) this.modules.splice(i, 1);
    this.checkTier();
  }

  /** Java checkTier (L363-377) — modules sorted by tier, contiguous raise. */
  checkTier(): void {
    this.modules.sort((a, b) => a.tierOf() - b.tierOf());
    let max = 0;
    for (const mod of this.modules) {
      if (mod.tierOf() === max || mod.tierOf() === max + 1) {
        max = mod.tierOf();
      } else {
        //tier gap, TODO warning?
        break;
      }
    }
    this.currentTier = max;
  }

  /** Java unit() (L379-381). */
  unit(): UnitType | null {
    const plan = this.plan();
    return plan === null ? null : unitTypeByName(plan.unit);
  }

  /** Java plan() (L383-386) — clamps to the module tier. */
  plan(): AssemblerUnitPlan | null {
    const plans = this.assemblerStats.plans ?? [];
    if (plans.length === 0) return null;
    return plans[Math.min(this.currentTier, plans.length - 1)];
  }

  /** Java shouldConsume (L388-392): liquid only consumed while building. */
  shouldConsume(): boolean {
    // Java: consPayload.efficiency(this) > 0 && consItem.efficiency(this) > 0
    // — the payload consumer is registered on the block (applyPayloadEconomy),
    // so it already gates `efficiency`; shouldConsume only adds the rest.
    return this.enabled && !this.wasOccupied && canCreateUnit(this.team, this.unit()!)
      && this.team.activateUnitFactories();
  }

  /** Java drawSelect (L394-402). */
  drawSelect(): void {
    super.drawSelect();
    for (const mod of this.modules) {
      // Java: Drawf.selected(module, Pal.accent) unwraps the Building to its
      // TILE coords (Drawf.java L330-336: selected(tile.x, tile.y, block, c);
      // the int overload L338-348 multiplies by tilesize) — the port's
      // selected() is the tile form, so pass tileX/tileY, NOT world x/y.
      Drawf.selected(mod.tileX, mod.tileY, mod.block!, Pal.accent);
    }

    const rect = this.getRect(new Rect(), this.x, this.y, this.rotation);
    const color = new Color().setc(Pal.accent).lerp(Pal.remove, this.invalidWarmup);
    // Drawf.dashRect(color, rect) — Drawf.java L253-262 (via dashLine)
    dashRectColored(color, rect.x, rect.y, rect.width, rect.height);
  }

  /** Java updateTile (L429-533). */
  updateTile(): void {
    if (this.readUnits.length > 0) {
      this.units.length = 0;
      for (const id of this.readUnits) {
        const unit = unitById(id);
        if (unit != null) {
          this.units.push(unit);
        }
      }
      this.readUnits.length = 0;
    }

    if (this.lastTier !== this.currentTier) {
      if (this.lastTier >= 0) {
        this.progressv = 0;
      }

      this.lastTier = this.lastTier === -2 ? -1 : this.currentTier;
    }

    // prune dead drones / drones whose controller was replaced
    this.units = this.units.filter(
      (u) => u.added && !u.dead && getUnitAI(u) instanceof AssemblerAI,
    );

    //unsupported
    if (!this.allowUpdate()) {
      this.progressv = 0;
      for (const u of this.units) u.kill();
      this.units.length = 0;
    }

    const powerStatus = !this.enabled ? 0 : this.power === null ? 1 : this.power.status;
    // NOTE 1:1 Java quirk (L470) — lerpDelta(powerStatus, ...) reads the
    // CURRENT power status as the "from" value, not the warmup field.
    this.powerWarmup = Mathf.lerpDelta(powerStatus, powerStatus > 0.0001 ? 1 : 0, 0.1);
    this.droneWarmup = Mathf.lerpDelta(this.droneWarmup, this.units.length < this.dronesCreated ? powerStatus : 0, 0.1);
    this.totalDroneProgress += this.droneWarmup * this.delta();

    if (this.units.length < this.dronesCreated && this.enabled
      && (this.droneProgress += this.delta() * state.rules.unitBuildSpeed(this.team) * powerStatus / this.droneConstructTime) >= 1) {
      const unit = this.droneType.create(this.team);
      // Java: reject units whose controller is not AssemblerAI (bad data
      // patch/mod); the port assigns the spawn AI (UnitType.create doesn't).
      unit.controller = assignSpawnAI(unit) ? 'ai' : 'attack';
      if (getUnitAI(unit) instanceof AssemblerAI) {
        // BuildingTetherComp.building(this) — instance-property tether
        (unit as unknown as TetheredUnit).tetherBuilding = () => this;
        // Java Unit.set(x, y) — the port's Unit exposes plain x/y fields
        // (entities/unit.ts L386-387; no set(x,y) member exists).
        unit.x = this.x;
        unit.y = this.y;
        unit.rotation = 90;
        unit.add();
        this.units.push(unit);
        // Call.assemblerDroneSpawned → droneSpawned(id)
        this.droneSpawned();
      } else {
        this.droneProgress = 0;
      }
    }

    if (this.units.length >= this.dronesCreated) {
      this.droneProgress = 0;
    }

    const spawn = this.getUnitSpawn();

    if (this.moveInPayload() && !this.wasOccupied) {
      this.yeetPayload(this.payload!);
      this.payload = null;
    }

    // arrange units around perimeter
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      const ai = getUnitAI(unit) as AssemblerAI;
      const angle = i * 90 + 45;
      const len = this.areaSize / 2 * Math.SQRT2 * tilesize;
      ai.targetPos.set(
        trnsx(angle, len) + spawn.x,
        trnsy(angle, len) + spawn.y,
      );
      ai.targetAngle = angle + 180;
    }

    this.wasOccupied = this.checkSolidAt(spawn.x, spawn.y, false);
    const visualOccupied = this.checkSolidAt(spawn.x, spawn.y, true);
    let inPos = 0;
    for (const u of this.units) {
      if ((getUnitAI(u) as AssemblerAI).inPosition()) inPos++;
    }
    const eff = inPos / this.dronesCreated;

    this.sameTypeWarmup = Mathf.lerpDelta(this.sameTypeWarmup, this.wasOccupied && !visualOccupied ? 0 : 1, 0.1);
    this.invalidWarmup = Mathf.lerpDelta(this.invalidWarmup, visualOccupied ? 1 : 0, 0.1);

    const plan = this.plan();

    //check if all requirements are met
    if (plan !== null && !this.wasOccupied && this.efficiency > 0 && canCreateUnit(this.team, this.unit()!)) {
      this.warmupv = Mathf.lerpDelta(this.warmupv, this.efficiency, 0.1);

      if ((this.progressv += this.edelta() * state.rules.unitBuildSpeed(this.team) * eff / plan.time) >= 1) {
        this.spawned();
      }
    } else {
      this.warmupv = Mathf.lerpDelta(this.warmupv, 0, 0.1);
    }
  }

  /** Java droneSpawned (L535-541; the @Remote resolves here — no net). */
  droneSpawned(): void {
    Fx.spawn.at(this.x, this.y);
    this.droneProgress = 0;
  }

  /** Java spawned (L543-571). */
  spawned(): void {
    const spawn = this.getUnitSpawn();
    this.consume();

    const unit = this.unit()!.create(this.team);
    // Java: unit.isCommandable() && commandPos != null → command position —
    // the command system is not ported (see header).
    unit.x = spawn.x + Mathf.range(0.001);
    unit.y = spawn.y + Mathf.range(0.001);
    unit.rotation = this.rotdeg();
    const targetBuild = world.buildWorld(unit.x, unit.y);
    //'source' is the target build instead of this building; this is because some blocks only accept things from certain angles, and this is a non-standard payload
    const payload = new UnitPayload(unit);
    if (targetBuild !== null && targetBuild.team === this.team
      && (targetBuild as Building & PayloadAcceptor).acceptPayload(targetBuild, payload)) {
      (targetBuild as Building & PayloadAcceptor).handlePayload(targetBuild, payload);
    } else {
      unit.add();
      // Java: Units.notifyUnitSpawn — no net/event hook in this port
    }

    playSound(this.assemblerStats.createSound ?? 'unitCreateBig', spawn.x, spawn.y,
      this.assemblerStats.createSoundVolume ?? 1, 1 + Mathf.range(0.06));

    this.progressv = 0;
    Fx.unitAssemble.at(spawn.x, spawn.y, this.rotdeg() - 90, this.unit()!);

    this.blocks.clear();

    Events.fire(new UnitCreateEvent(unit, this, null));
  }

  /** Java draw (L574-673). */
  draw(): void {
    if (!canDraw()) return;
    const atlasRegions = {
      region: findRegion(this.block.region),
      inRegion: findFactoryRegion(this.block, '-in'),
      sideRegion1: findRegion(`${this.block.name}-side1`),
      sideRegion2: findRegion(`${this.block.name}-side2`),
      topRegion: findFactoryRegion(this.block, '-top'),
    };

    if (atlasRegions.region !== null) Draw.rect(atlasRegions.region, this.x, this.y);

    //draw input conveyors
    if (atlasRegions.inRegion !== null) {
      for (let i = 0; i < 4; i++) {
        if (this.blends(i) && i !== this.rotation) {
          Draw.rect(atlasRegions.inRegion, this.x, this.y, (i * 90) - 180);
        }
      }
    }

    const sideRegion = this.rotation >= 2 ? atlasRegions.sideRegion2 : atlasRegions.sideRegion1;
    if (sideRegion !== null) Draw.rect(sideRegion, this.x, this.y, this.rotdeg());

    // Java L584-591: Draw.z(Layer.blockOver) + drawPayload() (the payload
    // queues itself at 35, W21-B1) then top at Layer.blockOver + 0.1 (35.1,
    // queued above the deferred payload).
    Draw.z(Layer.blockOver);

    this.payRotation = this.rotdeg();
    this.drawPayload();

    if (atlasRegions.topRegion !== null) {
      const x = this.x, y = this.y;
      const topRegion = atlasRegions.topRegion;
      queueZDraw(Layer.blockOver + 0.1, () => {
        Draw.rect(topRegion, x, y);
      });
    }

    if (this.isPayload()) return;

    const plan = this.plan();
    if (plan === null) return;

    //draw drone construction
    if (this.droneWarmup > 0.001) {
      const droneIcon = findRegion(this.droneType.icon());
      if (droneIcon !== null) {
        // Java L597-601: Draw.draw(Layer.blockOver + 0.2f, ...) — queueZDraw
        // (W21-B1; was layer.ts drawZ → flushed at flyingUnit/115).
        const droneProgress = this.droneProgress;
        const droneWarmup = this.droneWarmup;
        const totalDroneProgress = this.totalDroneProgress;
        queueZDraw(Layer.blockOver + 0.2, () => {
          Drawf.construct(this, droneIcon, Pal.accent, 0, droneProgress, droneWarmup, totalDroneProgress, 14);
        });
      }
    }

    const spawn = this.getUnitSpawn();
    const sx = spawn.x, sy = spawn.y;

    const unitType = this.unit();
    if (unitType === null) return;

    //draw the unit construction as outline
    const fullIcon = findRegion(unitType.icon());
    if (fullIcon !== null) {
      // Java L608-623: Draw.draw(Layer.blockBuilding, ...) — queueZDraw
      // (W21-B1; was layer.ts drawZ → flushed at flyingUnit/115).
      const rotation = this.rotdeg() - 90;
      const progress = Mathf.clamp(this.progressv + 0.05);
      const warmup = this.warmupv;
      queueZDraw(Layer.blockBuilding, () => {
        Drawf.constructXY(sx, sy, fullIcon, Pal.accent, rotation,
          progress, warmup, Time.time);
      });
    }

    Draw.reset();

    // Java L627-663: the ENTIRE beam/silhouette/area section runs at
    // Draw.z(Layer.buildBeam) = 122 — ABOVE every block, unit and bullet in
    // Java's sorted batch (only under shields 125 / weather 130 / fog 155).
    // W21-B1: wrapped in layer.ts drawZ(122), which the renderer flushes at
    // the fogOfWar(155) boundary — after the flying-unit pass — the exact
    // Java position (was drawn inline during the block pass, i.e. UNDER
    // ground units/bullets).
    drawZ(Layer.buildBeam, () => {
    Draw.z(Layer.buildBeam);

    //draw unit silhouette
    Draw.mixcol(new Color().setc(Pal.accent).lerp(Pal.remove, this.invalidWarmup), 1);
    Draw.alpha(Math.min(this.powerWarmup, this.sameTypeWarmup));
    if (fullIcon !== null) Draw.rect(fullIcon, spawn.x, spawn.y, this.rotdeg() - 90);

    //build beams do not draw when invalid
    Draw.alpha(Math.min(1 - this.invalidWarmup, this.warmupv));

    //draw build beams
    for (const unit of this.units) {
      const ai = getUnitAI(unit) as AssemblerAI;
      if (!ai.inPosition()) continue;

      const px = unit.x + trnsx(unit.rotation, unit.type.buildBeamOffset);
      const py = unit.y + trnsy(unit.rotation, unit.type.buildBeamOffset);

      Drawf.buildBeam(px, py, spawn.x, spawn.y, unitType.hitSize / 2);
    }

    //fill square in middle
    Fill.square(spawn.x, spawn.y, unitType.hitSize / 2);

    Draw.reset();

    Draw.z(Layer.buildBeam);

    const fulls = this.areaSize * tilesize / 2;

    //draw full area
    Lines.stroke(2, Pal.accent);
    Draw.alpha(this.powerWarmup);
    dashRectBasic(spawn.x - fulls, spawn.y - fulls, fulls * 2, fulls * 2);

    Draw.reset();

    const outSize = unitType.hitSize + 9;

    if (this.invalidWarmup > 0) {
      //draw small square for area
      Lines.stroke(2, new Color().setc(Pal.accent).lerp(Pal.remove, this.invalidWarmup).aof(this.invalidWarmup));
      dashSquareBasic(spawn.x, spawn.y, outSize);
    }

    Draw.reset();
    }); // end drawZ(Layer.buildBeam) — W21-B1
  }

  /** Java checkSolid (L675-681) — renamed checkSolidAt: the port's Building
   *  already has the no-arg BuildingComp.checkSolid(): boolean method
   *  (building.ts L1918) and TS cannot hold same-name members; this is the
   *  assembler's own 3-arg overload, NOT an override. */
  checkSolidAt(x: number, y: number, same: boolean): boolean {
    const output = this.unit();
    if (output === null) return false;
    const hsize = output.hitSize * 1.4;

    // collisions.overlapsTile(rect, solid) — any solid tile under the
    // hitSize-square around the spawn point
    if (!output.flying) {
      const hw = output.hitSize / 2;
      const minX = Math.floor((x - hw) / tilesize), maxX = Math.floor((x + hw) / tilesize);
      const minY = Math.floor((y - hw) / tilesize), maxY = Math.floor((y + hw) / tilesize);
      for (let tx = minX; tx <= maxX; tx++) {
        for (let ty = minY; ty <= maxY; ty++) {
          if (world.solid(tx, ty)) return true;
        }
      }
    }

    return anyEntities(x - hsize / 2, y - hsize / 2, hsize, (u) =>
      (!same || u.type !== output) && !u.spawnedByCore
      && ((u.type.allowLegStep && output.allowLegStep)
        || (output.flying && u.isFlying())
        || (!output.flying && u.isGrounded())));
  }

  /** @return true if this block is ready to produce units — Java ready() (L684-686). */
  ready(): boolean {
    return this.efficiency > 0 && !this.wasOccupied;
  }

  /** Java yeetPayload (L688-695) — payload fired onto the assembly area. */
  yeetPayload(payload: Payload): void {
    const spawn = this.getUnitSpawn();
    this.blocks.add(payload.content(), 1);
    const rot = angleTo(payload.x(), payload.y(), spawn.x, spawn.y);
    Fx.shootPayloadDriver.at(payload.x(), payload.y(), rot);
    Fx.payloadDeposit.at(payload.x(), payload.y(), rot, { target: { x: spawn.x, y: spawn.y }, item: payload.content() } as YeetData);
    playSound('shootPayload', this.x, this.y, 1, 1 + Mathf.range(0.1));
  }

  /** Java status (L697-701). */
  status(): BlockStatus {
    if (!this.team.activateUnitFactories()) return BlockStatus.inactiveUnitFactory;
    return super.status();
  }

  /** Java sense (L703-707). */
  sense(sensor: LAccessE): number {
    if (sensor === LAccess.progress) return this.progressv;
    return super.sense(sensor);
  }

  /** Java acceptUnitPayload (L709-714). */
  acceptUnitPayload(unit: Unit): boolean {
    const plan = this.plan();
    if (plan === null) return false;
    const unitCost = state.rules.unitCost(this.team);
    return resolvePlanStacks(this).some(
      (b) => b.item === (unit.type as unknown as UnlockableContent)
        && this.blocks.get(unit.type) < Math.round(b.amount * unitCost),
    );
  }

  /** Java getPayloads (L716-719). */
  getPayloads(): PayloadSeq {
    return this.blocks;
  }

  /** Java acceptPayload (L721-728). */
  acceptPayload(source: Building | null, payload: Payload): boolean {
    const plan = this.plan();
    if (plan === null) return false;
    const fromModule = source instanceof UnitAssemblerModuleBuild;
    const unitCost = state.rules.unitCost(this.team);
    if (!(this.payload === null || fromModule)) return false;
    return resolvePlanStacks(this).some((b) => {
      const content = payload.content();
      const allowance = Math.round(b.amount * unitCost)
        - (fromModule && this.payload !== null && this.payload.contentEquals(payload) ? 1 : 0);
      return b.item === content && this.blocks.get(content) < allowance;
    });
  }

  /** Java getMaximumAccepted (L730-733) — capacities[] from initCapacities
   *  (itemReq-based; vanilla assembler plans carry no itemReq → 0). */
  getMaximumAccepted(item: Item): number {
    return Math.round((assemblerCapacitiesOf(this.block).get(item) ?? 0) * state.rules.unitCost(this.team));
  }

  /** Java acceptItem (L735-739): only plan itemReqs (none in vanilla). */
  acceptItem(_source: Building, _item: Item): boolean {
    return false;
  }

  /** Java getCommandPosition (L741-744) — commands not ported. */
  getCommandPosition(): { x: number; y: number } | null {
    return this.commandSet ? { x: this.commandX, y: this.commandY } : null;
  }

  /** Java onCommand (L746-749). */
  onCommand(target: { x: number; y: number }): void {
    this.commandX = target.x;
    this.commandY = target.y;
    this.commandSet = true;
  }

  /** Java version (L751-754). */
  version(): number {
    return 1;
  }

  /** Java write (L756-768). */
  write(write: Writes): void {
    super.write(write);

    write.f(this.progressv);
    write.b(this.units.length);
    for (const unit of this.units) {
      write.i(unit.id);
    }

    this.blocks.write(write);
    // TypeIO.writeVecNullable
    write.f(this.commandSet ? this.commandX : Number.NaN);
    write.f(this.commandSet ? this.commandY : Number.NaN);
  }

  /** Java read (L770-785). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.progressv = read.f();
    const count = read.b();
    this.readUnits.length = 0;
    for (let i = 0; i < count; i++) {
      this.readUnits.push(read.i());
    }

    this.blocks.read(read);
    if (revision >= 1) {
      // TypeIO.readVecNullable: two floats (NaN = null)
      const x = read.f(), y = read.f();
      this.commandSet = Number.isFinite(x) && Number.isFinite(y);
      this.commandX = x;
      this.commandY = y;
    }
  }

  /** BuildingTetherComp cleanup side — despawn drones when the assembler
   *  goes away (Java: the drones' own BuildingTetherComp.update). */
  onRemoved(): void {
    super.onRemoved();
    for (const u of this.units) {
      if (u.added && !u.dead) {
        Fx.unitDespawn.at(u.x, u.y, 0, u);
        u.remove();
      }
    }
    this.units.length = 0;
  }
}

/** Java Drawf.dashRect(Color, x, y, w, h) — Drawf.java L257-262 (the
 *  double-stroke dashLine variant L223-234). */
function dashRectColored(color: Color, x: number, y: number, width: number, height: number): void {
  const dashLineColored = (x1: number, y1: number, x2: number, y2: number): void => {
    const segments = Math.trunc(Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2)) / tilesize * 2);
    Lines.stroke(3);
    // Java: Draw.color(Pal.gray, color.a) — gray with the target alpha
    Draw.color(Color.gray, color.a);
    Lines.dashLine(x1, y1, x2, y2, segments);
    Lines.stroke(1, color);
    Lines.dashLine(x1, y1, x2, y2, segments);
    Draw.reset();
  };
  dashLineColored(x, y, x + width, y);
  dashLineColored(x + width, y, x + width, y + height);
  dashLineColored(x + width, y + height, x, y + height);
  dashLineColored(x, y + height, x, y);
}

/** Java UnitAssembler.initCapacities (L174-193) — per-item capacity from
 *  plan itemReqs (vanilla: none → itemCapacity stays 10, capacities 0). */
const assemblerCapacityCache = new WeakMap<Block, Map<Item, number>>();

function assemblerCapacitiesOf(block: Block): Map<Item, number> {
  let caps = assemblerCapacityCache.get(block);
  if (caps === undefined) {
    caps = new Map();
    // Java initCapacities (L174-193) also folds plan itemReq stacks into
    // per-item capacities — the vanilla stat rows carry no itemReq/liquidReq
    // (blocks.ts plans = Java Blocks.java plans: payload requirements only),
    // so itemCapacity stays 10 and no item is directly acceptable.
    block.itemCapacity = 10;
    assemblerCapacityCache.set(block, caps);
  }
  return caps;
}

// ===========================================================================
// UnitAssemblerModuleBuild — UnitAssemblerModule.java L71-144
// ===========================================================================

/** UnitAssemblerModule stats shape (blocks-def.ts UnitAssemblerModuleBlock). */
export interface UnitAssemblerModuleStats extends PayloadBlockStats {
  /** Java tier = 1 (L22). */
  tier?: number;
}

/** Java UnitAssemblerModule.getLink (L65-69) — the block-level static form
 *  (module builds call it with their own tile). */
function findAssemblerLink(team: import('../../core/teams').Team, x: number, y: number, rotation: number, self: Block): UnitAssemblerBuild | null {
  for (const b of state.teams.get(team).buildings as unknown as Building[]) {
    if (b instanceof UnitAssemblerBuild && b.moduleFits(self, x, y, rotation)) {
      return b;
    }
  }
  return null;
}

/** UnitAssemblerModule.java L71+. */
export class UnitAssemblerModuleBuild extends PayloadBlockBuild {
  /** Java link (@Nullable UnitAssemblerBuild). */
  link: UnitAssemblerBuild | null = null;
  /** Java lastChange = -2 (vs world.tileChanges). */
  lastChange = -2;

  get tier(): number {
    return st<UnitAssemblerModuleStats>(this.block).tier ?? 1;
  }

  /** Java tier() (L85-87). */
  tierOf(): number {
    return this.tier;
  }

  /** Java findLink (L75-83). */
  findLink(): void {
    if (this.link !== null) {
      this.link.removeModule(this);
    }
    this.link = findAssemblerLink(this.team,
      this.tile!.x * tilesize + this.block.offset, this.tile!.y * tilesize + this.block.offset,
      this.rotation, this.block);
    if (this.link !== null) {
      this.link.updateModules(this);
    }
  }

  /** Java draw (L90-107) — note drawSideRegion(inRegion, x, y, i - 2) for
   *  the input conveyors (the int-i form: rotation = i - 2, NOT i*90-180). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.region);
    if (region !== null) Draw.rect(region, this.x, this.y);

    //draw input conveyors
    const inRegion = findFactoryRegion(this.block, '-in');
    if (inRegion !== null) {
      for (let i = 0; i < 4; i++) {
        if (this.blends(i) && i !== this.rotation) {
          // drawSideRegion(inRegion, x, y, i - 2) — UnitAssemblerModule.java
          // L96: drawSideRegion rotates by (rotation * 90) of the INT param...
          // (Java draws at `i - 2` = i*90 - 180 equivalent through the
          // drawSideRegion helper L143-149 — the standard -180 offset)
          Draw.rect(inRegion, this.x, this.y, (i * 90) - 180);
        }
      }
    }

    // drawSideRegion(rotation >= 2 ? sideRegion2 : sideRegion1, x, y, rotation)
    const sideRegion = this.rotation >= 2
      ? findRegion(`${this.block.name}-side2`)
      : findRegion(`${this.block.name}-side1`);
    if (sideRegion !== null) Draw.rect(sideRegion, this.x, this.y, this.rotdeg());

    // Java L100-105: Draw.z(Layer.blockOver) + drawPayload() (payload queues
    // itself at 35, W21-B1) then top at Layer.blockOver + 0.1 — queued so it
    // stays above the deferred payload sprite.
    Draw.z(Layer.blockOver);
    this.payRotation = this.rotdeg();
    this.drawPayload();
    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) {
      const x = this.x, y = this.y;
      queueZDraw(Layer.blockOver + 0.1, () => {
        Draw.rect(top, x, y);
      });
    }
  }

  /** Java acceptPayload (L110-112) — delegates to the linked assembler. */
  acceptPayload(source: Building | null, payload: Payload): boolean {
    return this.link !== null && this.payload === null && this.link.acceptPayload(this, payload);
  }

  /** Java drawSelect (L115-120). */
  drawSelect(): void {
    if (this.link !== null) {
      // Java: Drawf.selected(link, Pal.accent) — Building unwrap to TILE
      // coords (Drawf.java L330-336; the port's selected() is the tile form).
      Drawf.selected(this.link.tileX, this.link.tileY, this.link.block!, Pal.accent);
    }
  }

  /** Java onRemoved (L123-129). */
  onRemoved(): void {
    super.onRemoved();

    if (this.link !== null) {
      this.link.removeModule(this);
    }
  }

  /** Java updateTile (L131-142). */
  updateTile(): void {
    if (this.lastChange !== world.tileChanges) {
      this.lastChange = world.tileChanges;
      this.findLink();
    }

    if (this.moveInPayload() && this.link !== null && this.payload !== null
      && this.link.moduleFits(this.block, this.x, this.y, this.rotation)
      && !this.link.wasOccupied && this.link.acceptPayload(this, this.payload) && this.efficiency > 0) {
      this.link.yeetPayload(this.payload);
      this.payload = null;
    }
  }
}

// ---------------------------------------------------------------------------
// drawPlace — placement-ghost area preview (W27-D1, wired W27-D1R)
//
// Java UnitAssembler.drawPlace (L86-98) draws the dashed construction-area
// rect; Java UnitAssemblerModule.drawPlace (L39-46) draws the LINKED
// assembler's area (the module preview shows where the matrix goes).
//
// The port's placement-ghost dispatcher is production.ts drawBlockPlace
// (W12-A8, called from inputhandler's ghost pass, DesktopInput.java L211) —
// these two functions are dispatched from its 2 instanceof branches
// (UnitAssemblerBlock / UnitAssemblerModuleBlock, W27-D1R — no import cycle:
// units.ts does not import production.ts). Java's `super.drawPlace` chain
// (Block.drawPotentialLinks, Block.java L491-529) is handled by the shared
// drawPowerBlockPlace entry in the same dispatcher, so it needs no branch
// here.
// ---------------------------------------------------------------------------

/** Java UnitAssembler.getRect (L76-84) — the block-level static form (the
 *  build method mirror is UnitAssemblerBuild.getRect, L1012-1019). */
function assemblerBlockGetRect(block: Block, rect: Rect, x: number, y: number, rotation: number): Rect {
  const ab = block as unknown as { areaSize?: number };
  const s = (ab.areaSize ?? 11) * tilesize;
  rect.set(x - s / 2, y - s / 2, s, s);
  const len = (tilesize * ((ab.areaSize ?? 11) + block.size)) / 2;
  rect.x += Geometry.d4xi(rotation) * len;
  rect.y += Geometry.d4yi(rotation) * len;
  return rect;
}

/** Java UnitAssembler.drawPlace (L86-98) — dashed construction-area rect
 *  (accent when placeable, red when invalid). x/y are TILE coords. */
export function assemblerDrawPlace(block: Block, x: number, y: number, rotation: number, valid: boolean): void {
  const wx = x * tilesize + block.offset;
  const wy = y * tilesize + block.offset;
  const rect = assemblerBlockGetRect(block, new Rect(), wx, wy, rotation);
  // Drawf.dashRect(color, rect) — Drawf.java L253-262 (same call the
  // assembler's drawSelect uses, units.ts L1097-1100)
  dashRectColored(valid ? Pal.accent : Pal.remove, rect.x, rect.y, rect.width, rect.height);
}

/** Java UnitAssemblerModule.drawPlace (L39-46) — draws the construction
 *  area of the assembler this module would link to (getLink L65-69, called
 *  with the placement's TILE coords). x/y are TILE coords. */
export function assemblerModuleDrawPlace(block: Block, x: number, y: number, rotation: number): void {
  const link = findAssemblerLink(Vars.player.team,
    x * tilesize + block.offset, y * tilesize + block.offset, rotation, block);
  if (link !== null) {
    assemblerDrawPlace(link.block!, link.tileX, link.tileY, link.rotation, true);
  }
}

// ===========================================================================
// UnitTransportSourceBuild — UnitCargoLoader.java L84-186
// ===========================================================================

/** UnitCargoLoader stats shape (blocks-def.ts UnitCargoLoaderBlock). */
export interface UnitCargoLoaderStats {
  unitType?: string;
  unitBuildTime?: number;
  polyStroke?: number;
  polyRadius?: number;
  polySides?: number;
}

/** Java polyRotateSpeed = 1f / polyColor = Pal.accent (L29-30). */
const CARGO_POLY_ROTATE_SPEED = 1;

/** UnitCargoLoader.java L84+ (UnitTransportSourceBuild). */
export class UnitTransportSourceBuild extends BehaviorBuild {
  /** Java readUnitId = -1 (unboxed on first update after save load). */
  readUnitId = -1;
  buildProgress = 0;
  /** Java fields totalProgress/warmup (UnitCargoLoader.java L87-88) —
   *  renamed with the v suffix: Building.totalProgress()/warmup() are
   *  methods in the port (progressv precedent, units.ts L203-211). */
  totalProgressv = 0;
  warmupv = 0;
  readyness = 0;
  /** Java unit (@Nullable Unit) — the tethered manifold drone. */
  unitv: Unit | null = null;

  get unitType(): UnitType {
    const name = st<UnitCargoLoaderStats>(this.block).unitType ?? 'manifold';
    return content.getByName<UnitType>(ContentType.unit, name) ?? UnitTypes.manifold;
  }

  get unitBuildTime(): number {
    return st<UnitCargoLoaderStats>(this.block).unitBuildTime ?? 60 * 8;
  }

  /** Java updateTile (L92-125). */
  updateTile(): void {
    //unit was lost/destroyed
    if (this.unitv !== null && (this.unitv.dead || !this.unitv.added)) {
      this.unitv = null;
    }

    if (this.readUnitId !== -1) {
      this.unitv = unitById(this.readUnitId);
      this.readUnitId = -1;
    }

    this.warmupv = approachDelta(this.warmupv, this.efficiency, 1 / 60);
    this.readyness = approachDelta(this.readyness, this.unitv !== null ? 1 : 0, 1 / 60);

    if (this.unitv === null && canCreateUnit(this.team, this.unitType)) {
      this.buildProgress += this.edelta() / this.unitBuildTime;
      this.totalProgressv += this.edelta();

      if (this.buildProgress >= 1) {
        const unit = this.unitType.create(this.team);
        unit.controller = assignSpawnAI(unit) ? 'ai' : 'attack';
        // BuildingTetherComp.building(this)
        (unit as unknown as TetheredUnit).tetherBuilding = () => this;
        // Java Unit.set(x, y) — the port's Unit exposes plain x/y fields
        // (entities/unit.ts L386-387; no set(x,y) member exists).
        unit.x = this.x;
        unit.y = this.y;
        unit.rotation = 90;
        unit.add();
        this.unitv = unit;
        // Call.unitTetherBlockSpawned → spawned(id)
        this.spawned();
      }
    }
  }

  /** Java spawned (L127-133; @Remote resolves here — no net). */
  spawned(): void {
    Fx.spawn.at(this.x, this.y);
    this.buildProgress = 0;
  }

  /** Java acceptItem (L136-138). */
  acceptItem(_source: Building, _item: Item): boolean {
    return this.items!.total < this.block.itemCapacity;
  }

  /** Java shouldConsume (L141-143). */
  shouldConsume(): boolean {
    return this.unitv === null;
  }

  /** Java draw (L146-161). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.region);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.unitv === null) {
      const icon = findRegion(this.unitType.icon());
      if (icon !== null) {
        // Java L149-152: Draw.draw(Layer.blockOver, ...) — queueZDraw
        // (W21-B1; was layer.ts drawZ → flushed at flyingUnit/115).
        const buildProgress = this.buildProgress;
        const warmup = this.warmupv;
        const totalProgress = this.totalProgressv;
        queueZDraw(Layer.blockOver, () => {
          Drawf.construct(this, icon, 0, buildProgress, warmup, totalProgress);
        });
      }
    } else {
      // Java L154-159: readiness polygon at Draw.z(Layer.bullet - 0.01f) =
      // 99.99 — above ALL blocks/turrets/ground units/flying units, just
      // under the bullets. W21-B1: queueZDraw — the renderer's
      // flushStaticZ(Layer.bullet + 0.01) executes it right before the
      // bullets pass, the exact Java sorted position (was drawn inline
      // during the block pass, under everything).
      const stats = st<UnitCargoLoaderStats>(this.block);
      const polyStroke = stats.polyStroke ?? 1.8;
      const polySides = stats.polySides ?? 6;
      const polyRadius = stats.polyRadius ?? 8;
      const readyness = this.readyness;
      const x = this.x, y = this.y;
      queueZDraw(Layer.bullet - 0.01, () => {
        Draw.z(Layer.bullet - 0.01);
        Draw.color(Pal.accent);
        Lines.stroke(polyStroke * readyness);
        Lines.poly(x, y, polySides, polyRadius,
          Time.time * CARGO_POLY_ROTATE_SPEED);
        Draw.reset();
        Draw.z(Layer.block);
      });
    }
  }

  /** Java totalProgress (L164-166) — an @Override of BuildingComp's
   *  totalProgress(); the port's Building.totalProgress() defaults to
   *  Time.time (building.ts L1819), overridden here to the field. */
  override totalProgress(): number {
    return this.totalProgressv;
  }

  /** Java progress (L168-170) — @Override of BuildingComp.progress(). */
  override progress(): number {
    return this.buildProgress;
  }

  /** Java write (L174-178). */
  write(write: Writes): void {
    super.write(write);
    write.i(this.unitv === null ? -1 : this.unitv.id);
  }

  /** Java read (L181-185). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.readUnitId = read.i();
  }

  /** BuildingTetherComp cleanup side — despawn the manifold when the loader
   *  goes away (Java: the drone's own BuildingTetherComp.update). */
  onRemoved(): void {
    super.onRemoved();
    if (this.unitv !== null && this.unitv.added && !this.unitv.dead) {
      Fx.unitDespawn.at(this.unitv.x, this.unitv.y, 0, this.unitv);
      this.unitv.remove();
    }
    this.unitv = null;
  }
}

// ===========================================================================
// UnitCargoUnloadPointBuild — UnitCargoUnloadPoint.java L37-104
// ===========================================================================

/** Java staleTimeDuration = 60f*6f (L20). */
const CARGO_STALE_TIME = 60 * 6;

/** UnitCargoUnloadPoint.java L37+. */
export class UnitCargoUnloadPointBuild extends BehaviorBuild {
  /** Java field item (@Nullable Item) — the configured filter. */
  item: Item | null = null;
  /** Java field staleTimer. */
  staleTimer = 0;
  /** Java field stale. */
  stale = false;

  /** Java draw (L43-51). */
  draw(): void {
    super.draw();

    if (this.item !== null) {
      Draw.color(this.item.color);
      const top = findRegion(`${this.block.name}-top`);
      if (top !== null) Draw.rect(top, this.x, this.y);
      Draw.color();
    }
  }

  /** Java drawSelect (L54-57) — drawItemSelection. */
  drawSelect(): void {
    super.drawSelect();
    drawItemSelection(this, this.item);
  }

  /** Java updateTile (L60-74). */
  updateTile(): void {
    super.updateTile();

    if (this.items!.total < this.block.itemCapacity) {
      this.staleTimer = 0;
      this.stale = false;
    }

    if (this.dumpAccumulate()) {
      this.staleTimer = 0;
      this.stale = false;
    } else if (this.items!.total >= this.block.itemCapacity
      && (this.staleTimer += Time.delta) >= CARGO_STALE_TIME) {
      this.stale = true;
    }
  }

  /** Java acceptStack (L77-79). */
  acceptStack(item: Item, amount: number, _source: { team: import('../../core/teams').Team } | null): number {
    return Math.min(this.block.itemCapacity - this.items!.total, amount);
  }

  /** Java config (L87-89). */
  config(): unknown {
    return this.item;
  }

  /** Java write (L92-96). */
  write(write: Writes): void {
    super.write(write);
    write.s(this.item === null ? -1 : this.item.id);
    write.bool(this.stale);
  }

  /** Java read (L99-103). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.item = content.get<Item>(ContentType.item, read.s()) ?? null;
    this.stale = read.bool();
  }
}

/** Java UnitCargoUnloadPoint config(Item)/configClear (L33-34). */
export function cargoUnloadPointConfig(build: Building, value: unknown): void {
  (build as UnitCargoUnloadPointBuild).item = (value as Item) ?? null;
}

/** Java UnitCargoUnloadPoint configClear (L34). */
export function cargoUnloadPointConfigClear(build: Building): void {
  (build as UnitCargoUnloadPointBuild).item = null;
}

// ===========================================================================
// W20-A6 wiring — applyPayloadEconomy
// ===========================================================================

/**
 * Java ConsumeItemDynamic for BlockProducer (BlockProducer.java ctor
 * L39-55): the current recipe's requirements × buildCostMultiplier, ceiled
 * (Java caches the cloned array and refreshes item/amount every call — the
 * port allocates fresh, same semantics).
 */
function constructorRecipeItems(build: Building): ItemStack[] {
  const recipe = (build as ConstructorBuild).recipev;
  if (recipe === null) return ItemStack.empty;
  return recipe.requirements.map(
    (s) => new ItemStack(s.item, Math.ceil(s.amount * state.rules.buildCostMultiplier)),
  );
}

/** Java PayloadLoader.init L77-84 — the dynamic power draw closure. */
function makeLoaderPowerUse(base: number): (build: Building) => number {
  return (build) => {
    const loader = build as PayloadLoaderBuild;
    loader.basePowerUse = base;
    // Java: loader.shouldConsume() ? (loader.hasBattery() && !loader.exporting
    //   ? maxPowerConsumption + basePowerUse : basePowerUse) : 0f
    const maxPowerConsumption = 40;
    return loader.shouldConsume()
      ? (loader.hasBattery() && !loader.exporting ? maxPowerConsumption + base : base)
      : 0;
  };
}

/**
 * Attach the W20-A6 payload-economy behaviors. Equivalent of the Java
 * buildType wiring + per-block init() consumers, done from HERE because
 * content/blocks.ts is read-only and apply.ts belongs to another wave:
 *
 *  - tank/ship/mech-assembler  → UnitAssemblerBuild (+ ConsumePayloadDynamic,
 *    Java UnitAssembler.init L155-165 + initCapacities L174-193)
 *  - basic-assembler-module    → UnitAssemblerModuleBuild
 *  - constructor/large-constructor → ConstructorBuild (+ recipe ConsumeItems,
 *    Java BlockProducer ctor L39-55 + config handlers L31-38)
 *  - payload-loader/unloader   → PayloadLoaderBuild/PayloadUnloaderBuild
 *    (+ ConsumePowerDynamic, Java PayloadLoader.init L77-84)
 *  - unit-cargo-loader         → UnitTransportSourceBuild
 *  - unit-cargo-unload-point   → UnitCargoUnloadPointBuild (+ config L33-34)
 *
 * Idempotent — safe to call multiple times.
 */
export function applyPayloadEconomy(): void {
  // ---- UnitAssembler (tank/ship/mech) — t5 units -----------------------
  for (const name of ['tank-assembler', 'ship-assembler', 'mech-assembler']) {
    const b = content.getByName<Block>(ContentType.block, name);
    if (b === null) continue;
    b.buildType = () => new UnitAssemblerBuild();
    ensureTimers(b, 8);
    assemblerCapacitiesOf(b); // Java initCapacities (itemCapacity warm-up)
    if (!consumeBuilderOf(b).some((c) => c instanceof ConsumePayloadDynamic)) {
      b.consume(new ConsumePayloadDynamic(resolvePlanStacks));
    }
    // Java initCapacities L175: every consumer's multiplier = unitCost(team)
    for (const c of consumeBuilderOf(b)) {
      if ('multiplier' in c) {
        (c as unknown as { multiplier: (build: Building) => number }).multiplier =
          (build) => state.rules.unitCost(build.team);
      }
    }
    b.reinitializeConsumers();
  }

  // ---- UnitAssemblerModule ---------------------------------------------
  {
    const b = content.getByName<Block>(ContentType.block, 'basic-assembler-module');
    if (b !== null) {
      b.buildType = () => new UnitAssemblerModuleBuild();
      ensureTimers(b, 8);
    }
  }

  // ---- Constructor (small/large) — block payloads ------------------------
  for (const name of ['constructor', 'large-constructor']) {
    const b = content.getByName<Block>(ContentType.block, name);
    if (b === null) continue;
    b.buildType = () => new ConstructorBuild();
    b.config('Block', constructorConfig);
    b.configClear(constructorConfigClear);
    if (!consumeBuilderOf(b).some((c) => c instanceof ConsumeItemPlans)) {
      b.consume(new ConsumeItemPlans(constructorRecipeItems));
    }
    b.reinitializeConsumers();
  }

  // ---- PayloadLoader / PayloadUnloader ----------------------------------
  for (const name of ['payload-loader', 'payload-unloader']) {
    const b = content.getByName<Block>(ContentType.block, name);
    if (b === null) continue;
    b.buildType = name === 'payload-unloader'
      ? () => new PayloadUnloaderBuild()
      : () => new PayloadLoaderBuild();
    ensureTimers(b, 8); // payloadTimerLoad = 7
    // Java PayloadLoader.init L77-84: loadPowerDynamic → the static power
    // consumer becomes a dynamic one (base + battery-charging draw).
    // PayloadUnloader sets loadPowerDynamic = false (ctor L18).
    const loadPowerDynamic = (b as unknown as { loadPowerDynamic?: boolean }).loadPowerDynamic !== false;
    if (loadPowerDynamic && !consumeBuilderOf(b).some((c) => c instanceof ConsumePowerDynamic)) {
      const base = b.consPower !== null ? b.consPower.usage : 0;
      b.consume(new ConsumePowerDynamic(base, makeLoaderPowerUse(base)));
    }
    b.reinitializeConsumers();
  }

  // ---- UnitCargoLoader / UnitCargoUnloadPoint (manifold freight) --------
  {
    const b = content.getByName<Block>(ContentType.block, 'unit-cargo-loader');
    if (b !== null) {
      b.buildType = () => new UnitTransportSourceBuild();
      ensureTimers(b);
    }
  }
  {
    const b = content.getByName<Block>(ContentType.block, 'unit-cargo-unload-point');
    if (b !== null) {
      b.buildType = () => new UnitCargoUnloadPointBuild();
      b.config('Item', cargoUnloadPointConfig);
      b.configClear(cargoUnloadPointConfigClear);
      // Java ctor L24-35: update/solid/hasItems/configurable/saveConfig/
      // clearOnDoubleTap + the unitCargoUnloadPoint flag — set by blocks-def.
    }
  }
}

/**
 * The wiring trigger: WorldLoadBeginEvent fires at the START of every map
 * load (world.beginMapLoad) — before any tile or building is created, with
 * content fully initialized. Registered at module scope like ai/index.ts's
 * Events.on hook (no registration-time reads of other modules' values → no
 * TDZ risk; the callback only touches content after it is loaded).
 */
let payloadEconomyWired = false;
Events.on(WorldLoadBeginEvent, () => {
  if (payloadEconomyWired) return;
  payloadEconomyWired = true;
  applyPayloadEconomy();
});
