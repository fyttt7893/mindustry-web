/**
 * production.ts — behavior classes for production/crafting blocks (W3-N).
 * Java sources:
 *   world/blocks/production/{Drill,GenericCrafter,AttributeCrafter,Pump,
 *   SolidPump,Separator,WallCrafter}.java
 *
 * This file also covers the "crafting" family (GenericCrafter + subclasses);
 * a separate crafting.ts was not needed — all crafting logic fits here.
 *
 * Stats are read through structural `*Stats` interfaces populated by the
 * content wave. Heat-based crafters (HeatCrafter, e.g. atmospheric-concentrator)
 * run with the GenericCrafterBuild behavior — heat input is treated as
 * satisfied (documented deviation; heat wave can refine).
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Draw } from '@/game/arc/graphics/batch';
import { Building } from '../building';
import type { Block } from '../block';
import { world } from '../world';
import type { Tile } from '../tile';
import type { Item, Liquid } from '../../type/types';
import { ItemStack } from '../../type/types';
import { Attribute } from '../block';
import {
  BehaviorBuild,
  Timers,
  approachDelta,
  randomRange,
  canDraw,
  findRegion,
  runEffect,
  st,
} from './behavior-bridge';

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts)
// ===========================================================================

/** Drill.java fields. */
export interface DrillStats {
  tier?: number;
  drillTime?: number;
  hardnessDrillMultiplier?: number;
  liquidBoostIntensity?: number;
  warmupSpeed?: number;
  rotateSpeed?: number;
  drawMineItem?: boolean;
  drillEffectChance?: number;
  updateEffectChance?: number;
  updateEffect?: string;
  /** item the drill cannot mine (Java blockedItem — Drill.init() folds it into blockedItems). */
  blockedItem?: Item | null;
  /** items the drill cannot mine (Java blockedItems: Seq<Item>) */
  blockedItems?: Item[];
  /** per-item drill time multipliers (Java ObjectFloatMap<Item>, default 1). */
  drillMultipliers?: Map<Item, number>;
}

/** Java GenericCrafter.legacyReadWarmup — only the cultivator sets it (Blocks.java). */
const legacyReadWarmupBlocks = new Set(['cultivator']);

/** GenericCrafter.java fields. */
export interface GenericCrafterStats {
  craftTime?: number;
  outputItem?: ItemStack | null;
  outputItems?: ItemStack[] | null;
  outputLiquid?: LiquidStackDef | null;
  outputLiquids?: LiquidStackDef[] | null;
  liquidOutputDirections?: number[];
  dumpExtraLiquid?: boolean;
  ignoreLiquidFullness?: boolean;
  warmupSpeed?: number;
  /** AttributeCrafter */
  attribute?: string;
  baseEfficiency?: number;
  boostScale?: number;
  maxBoost?: number;
  minEfficiency?: number;
  displayEfficiency?: boolean;
  scaleLiquidConsumption?: boolean;
  /** Separator */
  results?: ItemStack[];
  /** effect names (entities wave) */
  craftEffect?: string;
  updateEffect?: string;
  updateEffectChance?: number;
}

/** mindustry.type.LiquidStack. */
export interface LiquidStackDef {
  liquid: Liquid;
  amount: number;
}

/** Pump.java fields. */
export interface PumpStats {
  pumpAmount?: number;
  consumeTime?: number;
  warmupSpeed?: number;
}

/** SolidPump.java fields (water-extractor). */
export interface SolidPumpStats {
  pumpAmount?: number;
  rotateSpeed?: number;
  updateEffectChance?: number;
  baseEfficiency?: number;
  attribute?: string;
  /** result liquid name (content lookup when not a Liquid instance) */
  result?: Liquid | string;
}

/** WallCrafter.java fields (cliff-crusher). */
export interface WallCrafterStats {
  drillTime?: number;
  rotateSpeed?: number;
  output?: Item | string;
  tieDirection?: number;
}

// ===========================================================================
// Drill
// ===========================================================================

export class DrillBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  timeDrilled = 0;
  lastDrillSpeed = 0;

  dominantItems = 0;
  dominantItem: Item | null = null;

  protected oreCount: Map<number, number> = new Map();
  protected itemArray: Item[] = [];

  shouldConsume(): boolean {
    return this.items!.total < this.block.itemCapacity && this.enabled && this.dominantItem !== null;
  }

  shouldAmbientSound(): boolean {
    return this.efficiency > 0.01 && this.items!.total < this.block.itemCapacity;
  }

  /** drill warmup visual */
  warmupValue(): number {
    return this.warmupv;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();
    this.updateDominant();
  }

  protected updateDominant(): void {
    const stats = st<DrillStats>(this.block);
    const tier = stats.tier ?? 1;
    // Java blockedItems: Seq<Item> — object containment, not names.
    // (Java Drill.init() folds a lone blockedItem into blockedItems; the port
    // has no Drill.init hook, so fold it here — behaviorally identical.)
    const blocked = new Set<Item>(stats.blockedItems ?? (stats.blockedItem != null ? [stats.blockedItem] : []));
    this.oreCount.clear();
    this.itemArray.length = 0;

    const tiles: Tile[] = [];
    this.tile!.getLinkedTilesAs(this.block, tiles);
    for (const other of tiles) {
      if (this.canMine(other, tier, blocked)) {
        const drop = other.drop()!;
        this.oreCount.set(drop.id, (this.oreCount.get(drop.id) ?? 0) + 1);
      }
    }

    // Java Drill.countOre: ascending sort by (!lowPriority, oreCount, id);
    // the dominant item is itemArray.peek() — the LAST element, i.e. the
    // non-lowPriority item with the MOST ore tiles (highest id as tiebreak).
    this.itemArray = [...this.oreCount.keys()].map((id) => content.get<Item>(ContentType.item, id));
    this.itemArray.sort((item1, item2) => {
      const type = Number(!item1.lowPriority) - Number(!item2.lowPriority);
      if (type !== 0) return type;
      const amounts = (this.oreCount.get(item1.id) ?? 0) - (this.oreCount.get(item2.id) ?? 0);
      if (amounts !== 0) return amounts;
      return item1.id - item2.id;
    });

    if (this.itemArray.length === 0) {
      this.dominantItem = null;
      this.dominantItems = 0;
      return;
    }

    this.dominantItem = this.itemArray[this.itemArray.length - 1];
    this.dominantItems = this.oreCount.get(this.dominantItem.id) ?? 0;
  }

  protected canMine(tile: Tile, tier: number, blocked: Set<Item>): boolean {
    if (tile.block.isStatic()) return false;
    const drops = tile.drop();
    return drops !== null && drops.hardness <= tier && !blocked.has(drops);
  }

  getDrillTime(item: Item): number {
    const stats = st<DrillStats>(this.block);
    const mult = stats.drillMultipliers?.get(item) ?? 1;
    return ((stats.drillTime ?? 300) + (stats.hardnessDrillMultiplier ?? 50) * item.hardness) / mult;
  }

  updateTile(): void {
    if (this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      this.dump(this.dominantItem !== null && this.items!.has(this.dominantItem) ? this.dominantItem : null);
    }

    if (this.dominantItem === null) {
      return;
    }

    this.timeDrilled += this.warmupv * this.delta();

    const delay = this.getDrillTime(this.dominantItem);
    const stats = st<DrillStats>(this.block);

    if (this.items!.total < this.block.itemCapacity && this.dominantItems > 0 && this.efficiency > 0) {
      const speed = Mathf.lerp(1, stats.liquidBoostIntensity ?? 1.6, this.optionalEfficiency) * this.efficiency;

      this.lastDrillSpeed = (speed * this.dominantItems * this.warmupv) / delay;
      this.warmupv = approachDelta(this.warmupv, speed, stats.warmupSpeed ?? 0.015);
      this.progressv += this.delta() * this.dominantItems * speed * this.warmupv;

      // Java: Mathf.chanceDelta(updateEffectChance * warmup)
      const updateChance = (stats.updateEffectChance ?? 0) * this.warmupv;
      if (updateChance > 0 && Math.random() < updateChance * Time.delta) {
        runEffect(stats.updateEffect, this.x + randomRange(this.block.size * 2), this.y + randomRange(this.block.size * 2));
      }
    } else {
      this.lastDrillSpeed = 0;
      this.warmupv = approachDelta(this.warmupv, 0, stats.warmupSpeed ?? 0.015);
      return;
    }

    if (this.dominantItems > 0 && this.progressv >= delay && this.items!.total < this.block.itemCapacity) {
      const amount = Math.trunc(this.progressv / delay);
      for (let i = 0; i < amount; i++) {
        this.offload(this.dominantItem!);
      }

      this.progressv %= delay;

      // Java: Mathf.chanceDelta(drillEffectChance * warmup)
      const drillChance = (stats.drillEffectChance ?? 0.02) * this.warmupv;
      if (drillChance > 0 && Math.random() < drillChance * Time.delta) {
        runEffect('mine', this.x + randomRange(this.block.size), this.y + randomRange(this.block.size), 0, this.dominantItem!.color.packRgba());
      }
    }
  }

  progressValue(): number {
    return this.dominantItem === null ? 0 : Mathf.clamp(this.progressv / this.getDrillTime(this.dominantItem));
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const rotator = findRegion(`${this.block.name}-rotator`);
    if (rotator !== null) {
      const stats = st<DrillStats>(this.block);
      Draw.rect(rotator, this.x, this.y, this.timeDrilled * (stats.rotateSpeed ?? 2) * 100);
    }
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);
    if (this.dominantItem !== null && st<DrillStats>(this.block).drawMineItem !== false) {
      const itemRegion = findRegion(this.dominantItem.name);
      if (itemRegion !== null) Draw.rect(itemRegion, this.x, this.y, 4, 4);
    }
  }

  write(write: Writes): void {
    write.f(this.progressv);
    write.f(this.warmupv);
  }

  read(read: Reads, revision: number): void {
    // Java DrillBuild.read: fields only exist since revision 1.
    if (revision >= 1) {
      this.progressv = read.f();
      this.warmupv = read.f();
    }
  }
}

// ===========================================================================
// GenericCrafter (+ AttributeCrafter, Separator, HeatCrafter approximations)
// ===========================================================================

export class GenericCrafterBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  /** Java field `totalProgress` (renamed: Building.totalProgress() is a method in the port). */
  totalProgressv = 0;
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;

  get craftTime(): number {
    return st<GenericCrafterStats>(this.block).craftTime ?? 80;
  }

  get outputItems(): ItemStack[] | null {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.outputItems != null) return stats.outputItems;
    if (stats.outputItem != null) return [stats.outputItem];
    return null;
  }

  get outputLiquids(): LiquidStackDef[] | null {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.outputLiquids != null) return stats.outputLiquids;
    if (stats.outputLiquid != null) return [stats.outputLiquid];
    return null;
  }

  shouldConsume(): boolean {
    if (this.outputItems !== null) {
      for (const output of this.outputItems) {
        if (this.items!.get(output.item) + output.amount > this.block.itemCapacity) {
          return false;
        }
      }
    }

    const outputs = this.outputLiquids;
    if (outputs !== null && st<GenericCrafterStats>(this.block).ignoreLiquidFullness !== true) {
      let allFull = true;
      for (const output of outputs) {
        if (this.liquids!.get(output.liquid) >= this.block.liquidCapacity - 0.001) {
          if (st<GenericCrafterStats>(this.block).dumpExtraLiquid !== true) {
            return false;
          }
        } else {
          allFull = false;
        }
      }
      if (allFull) return false;
    }

    return this.enabled;
  }

  updateTile(): void {
    const stats = st<GenericCrafterStats>(this.block);

    if (this.efficiency > 0) {
      this.progressv += this.getProgressIncrease(this.craftTime);
      this.warmupv = approachDelta(this.warmupv, this.warmupTarget(), stats.warmupSpeed ?? 0.019);

      // continuously output based on efficiency
      if (this.outputLiquids !== null) {
        const inc = this.getProgressIncrease(1);
        for (const output of this.outputLiquids) {
          this.handleLiquid(this, output.liquid, Math.min(output.amount * inc, this.block.liquidCapacity - this.liquids!.get(output.liquid)));
        }
      }

      // Java: Mathf.chanceDelta(updateEffectChance * efficiency)
      const updateChance = (stats.updateEffectChance ?? 0) * this.efficiency;
      if (updateChance > 0 && Math.random() < updateChance * Time.delta) {
        runEffect(stats.updateEffect, this.x + randomRange(this.block.size * 4), this.y + randomRange(this.block.size * 4));
      }
    } else {
      this.warmupv = approachDelta(this.warmupv, 0, stats.warmupSpeed ?? 0.019);
    }

    this.totalProgressv += this.warmupv * Time.delta;

    if (this.progressv >= 1) {
      this.craft();
    }

    this.dumpOutputs();
  }

  /** AttributeCrafter multiplier: baseEfficiency + boost (0 when no attribute stat). */
  attrsum = 0;

  getProgressIncrease(baseTime: number): number {
    return super.getProgressIncrease(baseTime) * this.efficiencyMultiplier();
  }

  efficiencyMultiplier(): number {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute == null) return 1;
    return (stats.baseEfficiency ?? 1) + Math.min(stats.maxBoost ?? 1, (stats.boostScale ?? 1) * this.attrsum);
  }

  efficiencyScale(): number {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute != null && stats.scaleLiquidConsumption === true) {
      return this.efficiencyMultiplier();
    }
    return super.efficiencyScale();
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute != null) {
      this.attrsum = this.block.sumAttribute(stats.attribute, this.tile!.x, this.tile!.y);
    }
  }

  warmupTarget(): number {
    return 1;
  }

  craft(): void {
    this.consume();

    if (this.outputItems !== null) {
      for (const output of this.outputItems) {
        for (let i = 0; i < output.amount; i++) {
          this.offload(output.item);
        }
      }
    }

    runEffect(st<GenericCrafterStats>(this.block).craftEffect, this.x, this.y);
    this.progressv %= 1;
  }

  dumpOutputs(): void {
    if (this.outputItems !== null && this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      for (const output of this.outputItems) {
        this.dump(output.item);
      }
    }

    if (this.outputLiquids !== null) {
      const stats = st<GenericCrafterStats>(this.block);
      for (let i = 0; i < this.outputLiquids.length; i++) {
        const dir = stats.liquidOutputDirections != null && stats.liquidOutputDirections.length > i ? stats.liquidOutputDirections[i] : -1;
        this.dumpLiquid(this.outputLiquids[i].liquid, 2, dir);
      }
    }
  }

  progressValue(): number {
    return Mathf.clamp(this.progressv);
  }

  getMaximumAccepted(_item: Item): number {
    return this.block.itemCapacity;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.warmupv > 0.01) {
      const lights = findRegion(`${this.block.name}-lights`);
      if (lights !== null) Draw.rect(lights, this.x, this.y);
    }
  }

  /** Java GenericCrafterBuild display accessors. */
  override progress(): number {
    return this.progressv;
  }

  override totalProgress(): number {
    return this.totalProgressv;
  }

  override warmup(): number {
    return this.warmupv;
  }

  write(write: Writes): void {
    // Java GenericCrafterBuild.write: progress + warmup only (totalProgress is
    // runtime state and does NOT persist); cultivator writes an extra 0 float.
    write.f(this.progressv);
    write.f(this.warmupv);
    if (legacyReadWarmupBlocks.has(this.block.name)) write.f(0);
  }

  read(read: Reads, _revision: number): void {
    this.progressv = read.f();
    this.warmupv = read.f();
    if (legacyReadWarmupBlocks.has(this.block.name)) read.f();
    this.totalProgressv = 0;
  }
}

// ===========================================================================
// Separator (random-output crafter) — full behavior
// ===========================================================================

export class SeparatorBuild extends GenericCrafterBuild {
  /** Java SeparatorBuild.seed (Mathf.randomSeed chain index). */
  seed = 0;

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    // Java SeparatorBuild extends Building (NOT GenericCrafterBuild): the
    // chunk is exactly progress + warmup + seed (no GenericCrafter fields).
    write.f(this.progressv);
    write.f(this.warmupv);
    write.i(this.seed);
  }

  read(read: Reads, revision: number): void {
    this.progressv = read.f();
    this.warmupv = read.f();
    if (revision === 1) this.seed = read.i();
  }

  craft(): void {
    // consume ingredients
    this.consume();

    const stats = st<GenericCrafterStats & { results?: ItemStack[] }>(this.block);
    const results = stats.results ?? [];

    if (results.length > 0) {
      let sum = 0;
      const weights: number[] = [];
      for (const stack of results) {
        sum += stack.amount;
        weights.push(stack.amount);
      }
      let found = Math.random() * sum;
      let item: Item | null = null;
      for (let i = 0; i < weights.length; i++) {
        found -= weights[i];
        if (found < 0) {
          item = results[i].item;
          break;
        }
      }
      if (item !== null) {
        this.offload(item);
      }
    }

    runEffect(st<GenericCrafterStats>(this.block).craftEffect, this.x, this.y);
    this.progressv %= 1;
  }
}

// ===========================================================================
// Pump (mechanical/rotary/impulse + reinforced)
// ===========================================================================

export class PumpBuild extends BehaviorBuild {
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  /** Java field `totalProgress` (renamed: Building.totalProgress() is a method in the port). */
  totalProgressv = 0;
  consTimer = 0;
  amount = 0;
  liquidDrop: Liquid | null = null;

  shouldConsume(): boolean {
    return this.liquidDrop !== null && this.liquids!.get(this.liquidDrop) < this.block.liquidCapacity - 0.01 && this.enabled;
  }

  pickedUp(): void {
    this.amount = 0;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();

    this.amount = 0;
    this.liquidDrop = null;

    const tiles: Tile[] = [];
    this.tile.getLinkedTilesArray(tiles);
    for (const other of tiles) {
      const drop = (other.floor as unknown as { liquidDrop?: Liquid | null }).liquidDrop ?? null;
      if (drop !== null) {
        this.liquidDrop = drop;
        this.amount += (other.floor as unknown as { liquidMultiplier?: number }).liquidMultiplier ?? 1;
      }
    }
  }

  updateTile(): void {
    const stats = st<PumpStats>(this.block);
    const pumpAmount = stats.pumpAmount ?? 0.2;
    const consumeTime = stats.consumeTime ?? 300;

    if (this.efficiency > 0 && this.liquidDrop !== null) {
      const maxPump = Math.min(this.block.liquidCapacity - this.liquids!.get(this.liquidDrop), this.amount * pumpAmount * this.edelta());
      this.liquids!.add(this.liquidDrop, maxPump);

      // does nothing for most pumps, as those do not require items.
      if ((this.consTimer += this.delta()) >= consumeTime) {
        this.consume();
        this.consTimer %= 1;
      }

      this.warmupv = approachDelta(this.warmupv, maxPump > 0.001 ? 1 : 0, stats.warmupSpeed ?? 0.019);
    } else {
      this.warmupv = approachDelta(this.warmupv, 0, stats.warmupSpeed ?? 0.019);
    }

    this.totalProgressv += this.warmupv * Time.delta;

    if (this.liquidDrop !== null) {
      this.dumpLiquid(this.liquidDrop);
    }
  }

  progressValue(): number {
    return Mathf.clamp(this.consTimer / (st<PumpStats>(this.block).consumeTime ?? 300));
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const rotator = findRegion(`${this.block.name}-rotator`);
    if (rotator !== null) {
      Draw.rect(rotator, this.x, this.y, this.totalProgressv * 24);
    }
  }

  override warmup(): number {
    return this.warmupv;
  }
}

// ===========================================================================
// SolidPump (water-extractor)
// ===========================================================================

export class SolidPumpBuild extends PumpBuild {
  pumpTime = 0;
  validTiles = 0;
  boost = 0;

  get result(): Liquid | null {
    return resolveLiquid(st<SolidPumpStats>(this.block).result ?? null);
  }

  shouldConsume(): boolean {
    const res = this.result;
    return res !== null && this.liquids!.get(res) < this.block.liquidCapacity - 0.01;
  }

  updateTile(): void {
    const stats = st<SolidPumpStats>(this.block);
    const res = this.result;
    this.liquidDrop = res;
    if (res === null) return;

    const fraction = Math.max(this.validTiles + this.boost, 0);

    if (this.efficiency > 0 && this.liquids!.get(res) < this.block.liquidCapacity - 0.001) {
      const maxPump = Math.min(
        this.block.liquidCapacity - this.liquids!.get(res),
        (stats.pumpAmount ?? 0.2) * this.delta() * fraction * this.efficiency
      );
      this.liquids!.add(res, maxPump);
      this.warmupv = Mathf.lerpDelta(this.warmupv, 1, 0.02);
    } else {
      this.warmupv = Mathf.lerpDelta(this.warmupv, 0, 0.02);
    }

    this.pumpTime += this.warmupv * this.edelta();

    this.dumpLiquid(res);
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();

    const stats = st<SolidPumpStats>(this.block);
    const attr = stats.attribute ?? null;
    this.boost = attr != null ? this.block.sumAttribute(attr, this.tile!.x, this.tile!.y) / this.block.size / this.block.size : 0;
    this.validTiles = 0;
    const tiles: Tile[] = [];
    this.tile.getLinkedTilesArray(tiles);
    for (const other of tiles) {
      // SolidPump.canPump: solid (non-liquid) floor
      if ((other.floor as unknown as { isLiquid?: boolean }).isLiquid !== true) {
        this.validTiles += (stats.baseEfficiency ?? 1) / (this.block.size * this.block.size);
      }
    }
    this.liquidDrop = this.result;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const rotator = findRegion(`${this.block.name}-rotator`);
    if (rotator !== null) Draw.rect(rotator, this.x, this.y, this.pumpTime * (st<SolidPumpStats>(this.block).rotateSpeed ?? 1) * 100);
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);
  }
}

// ===========================================================================
// WallCrafter (cliff-crusher) — mines facing wall tiles into items
// ===========================================================================

export class WallCrafterBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  timeDrilled = 0;
  dominantItem: Item | null = null;

  get output(): Item | null {
    const o = st<WallCrafterStats>(this.block).output ?? null;
    if (o === null) return null;
    return typeof o === 'string' ? content.getByName<Item>(ContentType.item, o) : o;
  }

  get drillTime(): number {
    return st<WallCrafterStats>(this.block).drillTime ?? 300;
  }

  shouldConsume(): boolean {
    return this.items!.total < this.block.itemCapacity && this.dominantItem !== null;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();
    this.dominantItem = this.findItem();
  }

  protected findItem(): Item | null {
    const facing = this.tile!.nearbyRot(this.rotation);
    if (facing === null || !facing.block.solid || facing.block.itemDrop === null) return null;
    return facing.block.itemDrop;
  }

  updateTile(): void {
    if (this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      this.dump(this.dominantItem !== null && this.items!.has(this.dominantItem) ? this.dominantItem : null);
    }

    if (this.dominantItem === null) {
      this.warmupv = approachDelta(this.warmupv, 0, 0.02);
      return;
    }

    this.timeDrilled += this.warmupv * this.delta();

    if (this.items!.total < this.block.itemCapacity && this.efficiency > 0) {
      this.warmupv = approachDelta(this.warmupv, this.efficiency, 0.02);
      this.progressv += this.delta() * this.efficiency;
    } else {
      this.warmupv = approachDelta(this.warmupv, 0, 0.02);
      return;
    }

    if (this.progressv >= this.drillTime && this.items!.total < this.block.itemCapacity) {
      const amount = Math.trunc(this.progressv / this.drillTime);
      for (let i = 0; i < amount; i++) {
        this.offload(this.dominantItem!);
      }
      this.progressv %= this.drillTime;
    }
  }

  progressValue(): number {
    return this.dominantItem === null ? 0 : Mathf.clamp(this.progressv / this.drillTime);
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const rotator = findRegion(`${this.block.name}-rotator`);
    if (rotator !== null) Draw.rect(rotator, this.x, this.y, this.timeDrilled * (st<WallCrafterStats>(this.block).rotateSpeed ?? 2) * 100);
  }
}

// ===========================================================================
// helpers
// ===========================================================================

/** resolve a liquid stat value that may be a name string */
export function resolveLiquid(v: Liquid | string | null | undefined): Liquid | null {
  if (v == null) return null;
  if (typeof v !== 'string') return v;
  return content.getByName<Liquid>(ContentType.liquid, v);
}

/** Attribute key mapping used by AttributeCrafter stats ('heat' etc.). */
export function attributeKey(name: string | undefined): string | null {
  if (name == null) return null;
  const attr = (Attribute as Record<string, string>)[name];
  return attr ?? name;
}

/** re-export world for convenience in tests */
export { world };
