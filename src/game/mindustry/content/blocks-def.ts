/**
 * Generic block family classes — stat carriers ported from
 * mindustry/world/blocks/** (v159.7) for content/blocks.ts.
 *
 * These reproduce each Java family's CONSTRUCTOR defaults and public stat
 * fields 1:1. Real behavior (Buildings) is attached later by the world/blocks
 * wave (W3-N): every block instance exposes `buildType: () => Building`
 * (see world/block.ts — `newBuilding()` calls `this.buildType!()`), so W3-N
 * patches per-instance with `block.buildType = () => new XBuild()` (and may
 * set `block.subclass` for canReplace size logic). Nothing in this file
 * overrides `newBuilding()`.
 *
 * Java-only visual metadata (DrawBlock drawer trees, bullet colors, DrawPart
 * animations) is intentionally NOT ported here; gameplay-relevant stats only.
 * Sounds/Effects are string names (block.ts convention).
 */
import {
  Block,
  BlockFlag,
  BlockGroup,
  BuildVisibility,
  CacheLayer,
  BuildingCacheLayer,
  Category,
  Consume,
  ConsumeItems,
  ConsumeLiquid,
  ConsumeLiquidBase,
  ConsumePower,
  Env,
  TargetPriority,
} from '../world/block';
import { Vars } from '../core/vars';
import type { Building } from '../world/building';
import { Layer } from '../graphics/layer'; // W12-A3c P5
import { Item, ItemStack, Liquid, StatusEffect } from '../type/types';
import { content, ContentType } from '../core/content';
import { Liquids } from './liquids';
import { Color } from '../../arc/graphics/color';

// ===========================================================================
// shared data types
// ===========================================================================

/** mindustry.type.LiquidStack (minimal port; types.ts has no LiquidStack yet). */
export class LiquidStack {
  constructor(public liquid: Liquid, public amount = 0) {}

  static with(...liquids: (Liquid | number)[]): LiquidStack[] {
    const out: LiquidStack[] = [];
    for (let i = 0; i < liquids.length; i += 2) out.push(new LiquidStack(liquids[i] as Liquid, liquids[i + 1] as number));
    return out;
  }
}

/** mindustry.type.UnitPlan (unit stored as content name; units wave resolves). */
export interface UnitPlan {
  unit: string;
  time: number;
  requirements: ItemStack[];
}

/** mindustry.type.PayloadStack entry (unit OR block + amount). */
export interface PayloadStack {
  unit?: string;
  block?: string;
  amount: number;
}

/** mindustry.world.blocks.units.AssemblerUnitPlan. */
export interface AssemblerUnitPlan {
  unit: string;
  time: number;
  requirements: PayloadStack[];
}

/** turret ammo entry — anonymous Java bullet types stored as data.
 *
 * Fields mirror entities/bullet/BulletType.java v159.7 (defaults in brackets):
 * lifetime [40], speed [1], damage [1], hitSize [4], drag [0], pierceCap [-1],
 * pierceDamageFactor [0], ammoMultiplier [2], reloadMultiplier [1],
 * buildingDamageMultiplier [1], shieldDamageMultiplier [1], splashDamage [0],
 * scaledSplashDamage [false], statusDuration [480], collides* [true],
 * hittable [true], makeFire [false], fragOnHit [true], fragLifeMin [0],
 * fragVelocityMin/Max [1], intervalBullets [0], lifeScaleRandMin/Max [1].
 * Visual-only fields (colors, sprites, trails, sounds, layers) are omitted —
 * see the file header. */
export interface AmmoData {
  /** Java bullet class name, e.g. 'BasicBulletType'. */
  type: string;
  speed: number;
  damage: number;
  lifetime?: number;
  ammoMultiplier?: number;
  reloadMultiplier?: number;
  rangeChange?: number;
  splashDamage?: number;
  splashDamageRadius?: number;
  status?: StatusEffect | null;
  statusDuration?: number;
  pierce?: boolean;
  pierceCap?: number;
  collidesAir?: boolean;
  collidesGround?: boolean;
  collidesTiles?: boolean;
  /** BulletType.collides — master collision toggle [true]. */
  collides?: boolean;
  homingPower?: number;
  homingRange?: number;
  /** ticks before homing activates (BulletType.homingDelay). */
  homingDelay?: number;
  knockback?: number;
  width?: number;
  height?: number;
  /** BulletType.hitSize — bullet collision radius [4]. */
  hitSize?: number;
  /** whether OTHER bullets can hit this bullet [true]. */
  hittable?: boolean;
  /** per-tick velocity fraction lost (BulletType.drag). */
  drag?: number;
  /** leaves fire on hit (BulletType.makeFire). */
  makeFire?: boolean;
  lightning?: number;
  lightningDamage?: number;
  lightningLength?: number;
  /** extra random lightning length (BulletType.lightningLengthRand). */
  lightningLengthRand?: number;
  /** lightning spread cone in degrees (BulletType.lightningCone). */
  lightningCone?: number;
  fragBullets?: number;
  fragDamage?: number;
  /** full custom frag bullet (Java fragBullet); overrides fragDamage when set. */
  fragBullet?: AmmoData;
  /** whether frags spawn on hit [true]. */
  fragOnHit?: boolean;
  /** frag velocity scale range [1]. */
  fragVelocityMin?: number;
  fragVelocityMax?: number;
  /** frag lifetime multiplier [0 -> 1? see BulletType.fragLifeMin]. */
  fragLifeMin?: number;
  /** per-frag spread and random spread angles [0]. */
  fragSpread?: number;
  fragRandomSpread?: number;
  /** continuous-interval sub-bullet (BulletType.intervalBullet). */
  intervalBullet?: AmmoData;
  /** ticks between interval bullet spawns. */
  bulletInterval?: number;
  /** count of interval bullets per spawn [0]. */
  intervalBullets?: number;
  intervalAngle?: number;
  intervalSpread?: number;
  intervalRandomSpread?: number;
  /** lifetime random scale range (artillery) [1]. */
  lifeScaleRandMin?: number;
  lifeScaleRandMax?: number;
  /** splash radius scales with remaining lifetime (artillery) [false]. */
  scaledSplashDamage?: boolean;
  /** FlakBulletType proximity detonation radius. */
  explodeRange?: number;
  /** FlakBulletType detonation delay after entering range. */
  explodeDelay?: number;
  /** FlakBulletType re-check interval. */
  flakInterval?: number;
  /** damage retained after each pierce (BulletType.pierceDamageFactor) [0]. */
  pierceDamageFactor?: number;
  /** damage scales with state timescale (continuous lasers). */
  timescaleDamage?: boolean;
  /** BulletType.hitColor hex override (meltdown: Pal.meltdownHit — Blocks.java
   *  L4334; consumed by turrets.ts muzzle FX + laser colors). */
  hitColor?: string;
  /** BulletType.chargeEffect — string[] = Java MultiEffect children fired
   *  together (lancer: lancerLaserCharge + lancerLaserChargeBegin — Blocks.java
   *  L3587); a bare string = a single Effect name. */
  chargeEffect?: string | string[];
  /** incendiarism on hit (continuous lasers). */
  incendChance?: number;
  incendSpread?: number;
  incendAmount?: number;
  /** ignores armor (BulletType.pierceArmor). */
  pierceArmor?: boolean;
  /** velocity randomization fraction (BulletType.velocityRnd). */
  velocityRnd?: number;
  /** extra margin added to maxRange for chasing targets. */
  extraRangeMargin?: number;
  /** damage multiplier vs shields [1]. */
  shieldDamageMultiplier?: number;
  /** bullet disappears instantly on expiry (no despawn effects). */
  instantDisappear?: boolean;
  hitEffect?: string;
  despawnEffect?: string;
  shootEffect?: string;
  smokeEffect?: string;
  /** BulletType.shootSound — wins over the block's shootSound (Turret.java L796,
   *  e.g. breach carbide Sounds.shootBreachCarbide — Blocks.java L4411). */
  shootSound?: string;
  spawnUnit?: string;
  /** laser/shrapnel/flame reach in world units (LaserBulletType.length etc). */
  length?: number;
  /** damage multiplier vs buildings. */
  buildingDamageMultiplier?: number;
  /** target armor multiplier on hit. */
  armorMultiplier?: number;
  pierceBuilding?: boolean;
  /** named bullet content reference, when the ammo uses a Bullets.* entry. */
  bullet?: string;
  /** Per-ammo unit target sort (Java: BulletType.java L125, v160.8 —
   *  `public Sortf unitSort = UnitSorts.closest`; Turret.findEnemy prefers
   *  ammo.unitSort over the block-level Turret.unitSort when not 'closest'
   *  (Turret.java L643). Used by ripple silicon (closest) and titan ammo
   *  (grouped/strongest/grouped) in Blocks.java L4019/L4702/L4741/L4820. */
  unitSort?: 'closest' | 'strongest' | 'grouped';
}

/** ShootPattern data (Java entities.pattern.*). */
export interface ShootPatternData {
  type: 'ShootPattern' | 'ShootAlternate' | 'ShootSpread' | 'ShootBarrel' | 'ShootSummon' | 'ShootMulti' | 'ShootHelix';
  shots?: number;
  shotDelay?: number;
  firstShotDelay?: number;
  spread?: number;
  barrels?: number;
  /** ShootBarrel barrel list (x, y, rotation triplets). */
  barrelX?: number[];
  barrelY?: number[];
  barrelRot?: number[];
  /** ShootMulti children. */
  children?: ShootPatternData[];
  /** ShootHelix. */
  scl?: number;
  mag?: number;
  /** ShootSummon(x, y, radius, spread) — the 4th ctor arg is the ±rotation
   *  spread (ShootSummon.java L8-13: handler.shoot(..., Mathf.range(spread),
   *  delay)), NOT a delay. */
  xScl?: number;
  yScl?: number;
  radius?: number;
}

// ===========================================================================
// generic consumers missing from world/block.ts (world/consumers/*)
// ===========================================================================

/** world.consumers.ConsumeItemFilter — accepts any item matching a filter.
 * Behavior completed 1:1 (W3-c): trigger removes one matching item, efficiency
 * gates on a matching item being present (or one still "burning" via
 * consumeTriggerValid), and efficiencyMultiplier scales with the item. */
export class ConsumeItemFilterDef extends Consume {
  constructor(public filter: (item: Item) => boolean) {
    super();
  }

  apply(block: Block): void {
    block.hasItems = true;
    block.acceptsItems = true;
    for (let i = 0; i < content.count(ContentType.item); i++) {
      const item = content.get<Item>(ContentType.item, i);
      if (item && this.filter(item)) block.itemFilter[i] = true;
    }
  }

  /** Java ConsumeItemFilter.getConsumed — first held item matching the filter (content order). */
  getConsumed(build: Building): Item | null {
    if (build.items === null) return null;
    for (let i = 0; i < content.count(ContentType.item); i++) {
      const item = content.get<Item>(ContentType.item, i);
      if (item !== null && item !== undefined && build.items.has(item) && this.filter(item)) {
        return item;
      }
    }
    return null;
  }

  trigger(build: Building): void {
    const item = this.getConsumed(build);
    if (item !== null) {
      build.items!.remove(item, 1);
    }
  }

  efficiency(build: Building): number {
    return build.consumeTriggerValid() || this.getConsumed(build) !== null ? 1 : 0;
  }

  efficiencyMultiplier(build: Building): number {
    const item = this.getConsumed(build);
    return item === null ? 0 : this.itemEfficiencyMultiplier(item);
  }

  /** overridable per-item multiplier (Java: 1). */
  itemEfficiencyMultiplier(_item: Item): number {
    return 1;
  }
}

/** world.consumers.ConsumeItemFlammable — efficiency scales with flammability. */
export class ConsumeItemFlammableDef extends ConsumeItemFilterDef {
  constructor(public minFlammability = 0.2) {
    super((item) => item.flammability >= minFlammability);
  }

  itemEfficiencyMultiplier(item: Item): number {
    return item.flammability;
  }
}

export function ConsumeItemFlammable(): ConsumeItemFlammableDef {
  return new ConsumeItemFlammableDef();
}

/** world.consumers.ConsumeItemRadioactive — efficiency scales with radioactivity. */
export class ConsumeItemRadioactiveDef extends ConsumeItemFilterDef {
  constructor(public minRadioactivity = 0.2) {
    super((item) => item.radioactivity >= minRadioactivity);
  }

  itemEfficiencyMultiplier(item: Item): number {
    return item.radioactivity;
  }
}

export function ConsumeItemRadioactive(): ConsumeItemRadioactiveDef {
  return new ConsumeItemRadioactiveDef();
}

/** world.consumers.ConsumeItemExplode — causes a block to (slowly) explode
 * when explosive items are moved into it (combustion/steam generators).
 * Java: filter = item.explosiveness >= threshold (default 0.5); the consumer
 * consumes nothing — update() damages the building at ~6%/sec per point of
 * excess explosiveness while such an item is held. */
export class ConsumeItemExplodeDef extends ConsumeItemFilterDef {
  /** damage per procs (Java damage = 4). */
  damage = 4;
  /** explosiveness at which items start counting (Java threshold = 0.5). */
  threshold = 0.5;
  /** chance per tick baseline (Java baseChance = 0.06). */
  baseChance = 0.06;

  constructor(threshold = 0.5) {
    super((item) => item.explosiveness >= threshold);
    this.threshold = threshold;
  }

  /** Java ConsumeItemExplode consumes nothing. */
  trigger(_build: Building): void {}

  /** Java override: empty apply() — does NOT set item filters. */
  apply(_block: Block): void {}

  efficiency(_build: Building): number {
    return 1;
  }

  /** Java update(): random damage while an explosive item is held. */
  updateConsumer(build: Building): void {
    const item = this.getConsumed(build);
    if (item === null) return;
    // Java: Mathf.chance(delta * baseChance * Mathf.clamp(explosiveness - threshold))
    const chance = build.delta() * this.baseChance * Math.min(Math.max(item.explosiveness - this.threshold, 0), 1);
    if (Math.random() < chance) build.damage(this.damage);
  }
}

/** world.consumers.ConsumeLiquidFilter — accepts liquids matching a filter.
 * Behavior completed 1:1 (W3-c): consumes/removes the current or first
 * matching liquid each tick; efficiency gates on its presence. */
export class ConsumeLiquidFilterDef extends ConsumeLiquidBase {
  constructor(public liquidFilter: (liquid: Liquid) => boolean, amount: number) {
    super(amount);
  }

  apply(block: Block): void {
    block.hasLiquids = true;
    for (let i = 0; i < content.count(ContentType.liquid); i++) {
      const l = content.get<Liquid>(ContentType.liquid, i);
      if (l && this.liquidFilter(l)) block.liquidFilter[i] = true;
    }
  }

  /** Java ConsumeLiquidFilter.getConsumed — current liquid if it matches, else first held match. */
  getConsumed(build: Building): Liquid | null {
    if (build.liquids === null) return null;
    const current = build.liquids.current();
    if (this.liquidFilter(current) && build.liquids.currentAmount() > 0) {
      return current;
    }
    for (let i = 0; i < content.count(ContentType.liquid); i++) {
      const l = content.get<Liquid>(ContentType.liquid, i);
      if (l !== null && l !== undefined && this.liquidFilter(l) && build.liquids.get(l) > 0) {
        return l;
      }
    }
    return null;
  }

  updateConsumer(build: Building): void {
    const liq = this.getConsumed(build);
    if (liq !== null) {
      build.liquids!.remove(liq, this.amount * build.edelta() * this.multiplier(build));
    }
  }

  efficiency(build: Building): number {
    const liq = this.getConsumed(build);
    const ed = build.edelta();
    if (ed <= 0.00000001) return 0;
    return liq !== null ? Math.min(build.liquids!.get(liq) / (this.amount * ed * this.multiplier(build)), 1) : 0;
  }

  efficiencyMultiplier(build: Building): number {
    const liq = this.getConsumed(build);
    return liq === null ? 0 : this.liquidEfficiencyMultiplier(liq);
  }

  /** overridable per-liquid multiplier (Java: 1). */
  liquidEfficiencyMultiplier(_liquid: Liquid): number {
    return 1;
  }

  consumes(liquid: Liquid): boolean {
    return this.liquidFilter(liquid);
  }
}

/** world.consumers.ConsumeCoolant — turret/generator coolant. */
export class ConsumeCoolantDef extends ConsumeLiquidFilterDef {
  constructor(amount: number) {
    super((liquid) => liquid.coolant && !liquid.gas && liquid.temperature <= 0.5 && liquid.flammability < 0.1, amount);
  }
}

/**
 * world.consumers.ConsumeLiquidFilter — the anonymous turret-ammo subclass
 * used by LiquidTurret.init (LiquidTurret.java L44-56: amount 1, EMPTY
 * update — no per-tick drain, ammo is spent by useAmmo on shoot) and
 * ContinuousLiquidTurret.init (ContinuousLiquidTurret.java L38-53: amount =
 * liquidConsumed 18/60, multiplier = 1/ammoMultiplier of the CURRENT
 * liquid's ammo type — `ammoTypes.get(b.liquids.current()) == null ? 1 :
 * 1/ammo.ammoMultiplier` — and a REAL per-tick drain while consuming). Both
 * override display(Stats) EMPTY (Stat.ammo lists the liquids instead).
 */
export class ConsumeLiquidAmmoDef extends ConsumeLiquidFilterDef {
  constructor(
    liquidFilter: (liquid: Liquid) => boolean,
    amount: number,
    /** (liquid) → its ammo type's ammoMultiplier, or null when not an ammo liquid (multiplier stays 1). */
    ammoMultiplierOf: ((liquid: Liquid) => number | null) | null = null,
  ) {
    super(liquidFilter, amount);
    this.noStatDisplay = true;
    if (ammoMultiplierOf !== null) {
      // Java: the anonymous initializer block's multiplier lambda.
      this.multiplier = (b) => {
        const mult = b.liquids !== null ? ammoMultiplierOf(b.liquids.current()) : null;
        return mult === null ? 1 : 1 / mult;
      };
    }
  }
}

/** world.consumers.ConsumeLiquids — multiple required liquids at once. */
export class ConsumeLiquidsDef extends ConsumeLiquidBase {
  constructor(public liquids: LiquidStack[]) {
    super(0);
  }

  apply(block: Block): void {
    block.hasLiquids = true;
    for (const s of this.liquids) block.liquidFilter[s.liquid.id] = true;
  }

  updateConsumer(build: unknown): void {
    // behavior wave (W3-N) implements per-liquid removal
  }

  efficiency(): number {
    return 1; // consumers are validated by the behavior wave
  }

  consumes(liquid: Liquid): boolean {
    return this.liquids.some((s) => s.liquid === liquid);
  }
}

// ===========================================================================
// helper
// ===========================================================================

/** Apply a Java anonymous-class body to a freshly registered block. */
export function def<T extends Block>(b: T, cons: (b: T) => void): T {
  cons(b);
  return b;
}

// ===========================================================================
// environment (mindustry.world.blocks.environment)
// ===========================================================================

/** Base for pure environment blocks. */
export class EnvironmentBlock extends Block {}

/** Floor — floor tiles are Blocks in the content list. */
export class FloorBlock extends Block {
  /** edge fallback, used mainly for ores. */
  edge = 'stone';
  /** Multiplies unit velocity by this when walked on. */
  speedMultiplier = 1;
  /** Multiplies unit drag by this when walked on. */
  dragMultiplier = 1;
  /** Damage taken per tick on this tile. */
  damageTaken = 0;
  /** How many ticks it takes to drown on this. 0 to disable. */
  drownTime = 0;
  /** Sound name made when walking. */
  walkSound: string | null = null;
  walkSoundVolume = 0.1;
  walkSoundPitchMin = 0.8;
  walkSoundPitchMax = 1.2;
  /** Status effect applied when walking on (null = none). */
  status: StatusEffect | null = null;
  /** Intensity of applied status effect. */
  statusDuration = 60;
  /** liquids that drop from this block, used for pumps. */
  liquidDrop: Liquid | null = null;
  /** Multiplier for pumped liquids, used for deep water. */
  liquidMultiplier = 1;
  /** whether this block is liquid. */
  isLiquid = false;
  /** for liquid floors, opacity of the overlay drawn on top. */
  overlayAlpha = 0.65;
  /** whether this floor supports an overlay floor. */
  supportsOverlay = false;
  /** If false, this floor can't be used as an overlay (liquid underlay), even
   *  if the floor it's placed on supports it. Java: Floor.java L58 (v160.8). */
  supportsBeingOverlaid = true;
  /** shallow water flag used for generation. */
  shallow = false;
  /** Group of blocks that this block does not draw edges on (null = this). */
  blendGroup: FloorBlock | null = null;
  /** Whether this ore generates in maps by default. */
  oreDefault = false;
  /** Ore generation params. */
  oreScale = 24;
  oreThreshold = 0.828;
  /** Wall variant of this block. null = air. */
  wall: Block | null = null;
  /** Decoration block. Usually a rock. null = air. */
  decoration: Block | null = null;
  /** Whether units can draw shadows over this. */
  canShadow = true;
  /** If true, this floor ignores the obstructsLight flag of overlays. */
  forceDrawLight = false;
  /** Whether this overlay needs a surface to be on. */
  needsSurface = true;
  /** If true, cores can be placed on this floor. */
  allowCorePlacement = false;
  /** If true, this ore is allowed on walls. */
  wallOre = false;
  /** If true, this floor uses autotiling; variants are not supported. */
  autotile = false;
  /** If >1, the middle region of the autotile has random variants. */
  autotileMidVariants = 1;
  /** Variants of the main autotile sprite. */
  autotileVariants = 1;
  /** If true (default), this floor will draw edges of other floors on itself. */
  drawEdgeIn = true;
  /** If true (default), this floor will draw its edges onto other floors. */
  drawEdgeOut = true;

  constructor(name: string, variants = 3) {
    super(name);
    this.variants = variants;
    this.placeableLiquid = true;
    this.allowRectanglePlacement = true;
    this.instantBuild = true;
    this.ignoreBuildDarkness = true;
    this.obstructsLight = false;
    this.placeEffect = 'rotateBlock';
  }
}

/** OverlayFloor — overlays like pebbles/tendrils/ores. */
export class OverlayFloorBlock extends FloorBlock {
  constructor(name: string) {
    super(name);
    this.useColor = false;
  }
}

/** OreBlock — floor overlay dropping an item. */
export class OreBlock extends OverlayFloorBlock {
  constructor(name: string, ore?: Item) {
    super(name);
    if (ore !== undefined) {
      this.itemDrop = ore;
      this.mapColor = ore.color.cpy();
    }
    this.variants = 3;
    this.useColor = true;
  }

  /** Java: OreBlock ctor + setup() — localizedName = ore.localizedName
   * ( + " " + bundle "wallore" when wallOre). Ores have no block.<name>.name keys. */
  get localizedName(): string {
    if (this.itemDrop == null) return super.localizedName;
    const b = (globalThis as unknown as { __mindustryBundle?: { get(k: string): string; has(k: string): boolean } }).__mindustryBundle;
    const wall = this.wallOre && b != null && b.has('wallore') ? ` ${b.get('wallore')}` : '';
    return this.itemDrop.localizedName + wall;
  }
}

/** ShallowLiquid — blended liquid over a floor base. */
export class ShallowLiquidBlock extends FloorBlock {
  liquidOpacity = 0.35;
  liquidBase: FloorBlock | null = null;
  floorBase: FloorBlock | null = null;

  constructor(name: string) {
    super(name);
  }

  /** Java ShallowLiquid.set(liquid, floor). */
  set(liquid: FloorBlock, floor: FloorBlock): void {
    this.liquidBase = liquid;
    this.floorBase = floor;
    this.isLiquid = true;
    this.variants = floor.variants;
    this.status = liquid.status;
    this.liquidDrop = liquid.liquidDrop;
    this.cacheLayer = liquid.cacheLayer;
    this.shallow = true;
  }
}

/** SteamVent — erekir steam vent floor. */
export class SteamVentBlock extends FloorBlock {
  parent: Block | null = null;
  effect = 'ventSteam';
  effectColorHex = 'ffffff'; // Pal.vent
  effectSpacing = 15;

  constructor(name: string) {
    super(name);
    this.variants = 2;
    this.flags.add(BlockFlag.steamVent);
  }
}

/** EmptyFloor — draws only edges (map background). */
export class EmptyFloorBlock extends FloorBlock {
  constructor(name: string) {
    super(name);
    this.variants = 0;
    this.canShadow = false;
    this.placeableOn = false;
    this.solid = true;
    this.drawEdgeOut = false;
  }
}

/** ColoredFloor — editor colorable floor. */
export class ColoredFloorBlock extends FloorBlock {
  defaultColor = Color.white.cpy();

  constructor(name: string) {
    super(name);
    this.saveData = true;
    this.editorConfigurable = true;
    this.saveConfig = true;
  }
}

/** SpawnBlock — enemy spawn point marker overlay. */
export class SpawnBlockDef extends OverlayFloorBlock {
  constructor(name: string) {
    super(name);
    this.variants = 0;
    this.needsSurface = false;
  }
}

/** RemoveOre — editor brush that clears overlays. */
export class RemoveOreBlock extends OverlayFloorBlock {
  constructor(name: string) {
    super(name);
    this.allowRectanglePlacement = true;
    this.placeEffect = 'rotateBlock';
    this.instantBuild = true;
    this.ignoreBuildDarkness = true;
    this.placeableLiquid = true;
    this.inEditor = false;
    this.variants = 0;
  }
}

/** RemoveWall — editor brush that clears blocks. */
export class RemoveWallBlock extends Block {
  constructor(name: string) {
    super(name);
    this.allowRectanglePlacement = true;
    this.placeEffect = 'rotateBlock';
    this.instantBuild = true;
    this.ignoreBuildDarkness = true;
    this.placeableLiquid = true;
    this.inEditor = false;
  }
}

/** Cliff — procedural cliff wall. */
export class CliffBlock extends Block {
  constructor(name: string) {
    super(name);
    this.breakable = false;
    this.alwaysReplace = false;
    this.solid = true;
    this.cacheLayer = CacheLayer.walls;
    this.fillsTile = false;
    this.hasShadow = false;
  }
}

/** Prop — breakable decoration (bushes etc.). */
export class PropBlock extends Block {
  constructor(name: string) {
    super(name);
    this.breakable = true;
    this.alwaysReplace = true;
    this.instantDeconstruct = true;
    this.unitMoveBreakable = true;
    this.breakEffect = 'breakProp';
    this.breakSound = 'rockBreak';
  }
}

/** StaticProp — cached, non-updating prop (boulders). */
export class StaticPropBlock extends PropBlock {
  constructor(name: string) {
    super(name);
    this.drawDynamic = false;
    this.drawCached = true;
  }
}

/** TallBlock — tall drawn-over props (crystal clusters). */
export class TallBlockDef extends PropBlock {
  shadowOffset = -3;
  shadowAlpha = 0.6;
  rotationRand = 20;

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.clipSize = 90;
    this.customShadow = true;
  }

  /** Java TallBlock.init (TallBlock.java L25-28): re-enable the buffer
   *  shadow AFTER Block.init's customShadow→hasShadow=false (Block.java
   *  L1369-1371) — crystal clusters cast 1px/tile buffer shadows (erekir).
   *  Runs via the apply.ts content-init loop (`b.init()` for every block). */
  init(): void { super.init(); this.hasShadow = true; }
}

/** Seaweed — animated underwater prop. */
export class SeaweedBlock extends PropBlock {
  constructor(name: string) {
    super(name);
  }
}

/** SeaBush — animated underwater prop with lobes. */
export class SeaBushBlock extends PropBlock {
  lobesMin = 7;
  lobesMax = 7;
  botAngle = 60;
  origin = 0.1;
  sclMin = 30;
  sclMax = 50;
  magMin = 5;
  magMax = 15;
  timeRange = 40;
  spread = 0;

  constructor(name: string) {
    super(name);
  }
}

/** StaticWall — environment wall. */
export class StaticWallBlock extends PropBlock {
  autotile = false;
  autotileMidVariants = 1;

  constructor(name: string) {
    super(name);
    this.breakable = false;
    this.alwaysReplace = false;
    this.unitMoveBreakable = false;
    this.solid = true;
    this.variants = 2;
    this.cacheLayer = CacheLayer.walls;
    this.allowRectanglePlacement = true;
    this.placeEffect = 'rotateBlock';
    this.instantBuild = true;
    this.ignoreBuildDarkness = true;
    this.placeableLiquid = true;
  }
}

/** StaticTree — pine-style tree wall. */
export class StaticTreeBlock extends StaticWallBlock {
  constructor(name: string) {
    super(name);
    this.variants = 0;
  }
}

/** TreeBlock — serpulo trees. */
export class TreeBlockDef extends Block {
  shadowOffset = -4;

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.clipSize = 90;
    this.customShadow = true;
  }
}

/** ColoredWall — editor colorable wall. */
export class ColoredWallBlock extends StaticWallBlock {
  defaultColor = Color.white.cpy();

  constructor(name: string) {
    super(name);
    this.saveData = true;
    this.editorConfigurable = true;
    this.saveConfig = true;
  }
}

/** CharacterOverlay — text overlay. */
export class CharacterOverlayBlock extends OverlayFloorBlock {
  color = Color.white.cpy();

  constructor(name: string) {
    super(name);
    this.saveData = true;
    this.variants = 0;
    this.rotate = true;
    this.drawArrow = false;
    this.saveConfig = true;
    this.editorConfigurable = true;
  }
}

/** RuneOverlay — rune glyph overlay. */
export class RuneOverlayBlock extends OverlayFloorBlock {
  color = Color.white.cpy();

  constructor(name: string) {
    super(name);
    this.saveData = true;
    this.variants = 0;
    this.saveConfig = true;
    this.editorConfigurable = true;
  }
}

/** ConstructBlock — in-progress construction ghost (build1..build16). */
export class ConstructBlockDef extends Block {
  constructor(size: number) {
    super('build' + size);
    this.size = size;
    this.update = true;
    this.health = 10;
    this.consumesTap = true;
    this.solidifes = true;
    this.inEditor = false;
    this.sync = true;
  }
}

// ===========================================================================
// crafting (mindustry.world.blocks.production + heat)
// ===========================================================================

/** GenericCrafter — single-recipe crafter. */
export class GenericCrafter extends Block {
  craftTime = 80;
  outputItem: ItemStack | null = null;
  outputItems: ItemStack[] | null = null;
  outputLiquid: LiquidStack | null = null;
  outputLiquids: LiquidStack[] | null = null;
  liquidOutputDirections: number[] | null = null;
  craftEffect = 'none';
  updateEffect = 'none';
  updateEffectChance = 0.04;
  updateEffectSpread = 4;
  warmupSpeed = 0.019;
  legacyReadWarmup = false;
  dumpExtraLiquid = true;
  ignoreLiquidFullness = false;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.hasItems = true;
    this.ambientSound = 'loopMachine';
    this.sync = true;
    this.ambientSoundVolume = 0.03;
    this.flags.add(BlockFlag.factory);
    this.drawArrow = false;
  }
}

/** AttributeCrafter — efficiency scales with a floor attribute. */
export class AttributeCrafter extends GenericCrafter {
  attribute = 'heat';
  /** Base efficiency of the crafter. */
  baseEfficiency = 1;
  /** Maximum efficiency/output boost from attributes. */
  maxBoost = 1;
  /** Minimum efficiency required to place this block. */
  minEfficiency = -1;
  /** Whether to show the efficiency bar in the UI. */
  displayEfficiency = true;
  /** Whether to show the scaled-output (yield) bar in the UI (Java: AttributeCrafter.java L21, v160.8). */
  displayScaledOutput = true;
  /** Whether liquid consumption scales with efficiency. */
  scaleLiquidConsumption = false;
  /** Scaled output (yield) multiplier, scales with attribute. <=0 to disable
   *  (Java: AttributeCrafter.java L25, v160.8 — e.g. silicon-crucible 0.15). */
  outputScale = 0;
  /** Scaled efficiency (speed) multiplier, scales with attribute (Java v160.8 moved this below outputScale). */
  boostScale = 1;
  /** @deprecated Removed from Java AttributeCrafter in v160.8 (kept only on
   *  ThermalGenerator); retained here until blocks.ts/UI readers migrate. */
  displayEfficiencyScale = 1;
}

/** HeatCrafter — requires heat input. */
export class HeatCrafter extends GenericCrafter {
  heatRequirement = 10;
  overheatScale = 1;
  maxEfficiency = 4;
}

/** HeatProducer — crafter that outputs heat (GenericCrafter subclass). */
export class HeatProducerBlock extends GenericCrafter {
  heatOutput = 10;
  warmupRate = 0.15;

  constructor(name: string) {
    super(name);
    this.rotateDraw = false;
    this.rotate = true;
    this.canOverdrive = false;
    this.drawArrow = true;
    // doesn't count as a standard crafter
    this.flags.clear();
  }
}

/** HeatConductor — erekir heat pipe. */
export class HeatConductorBlock extends Block {
  visualMaxHeat = 15;
  splitHeat = false;
  /** Java: Block.researchCostMultipliers (hoist to Block when block.ts allows). */
  researchCostMultipliers = new Map<Item, number>();

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.rotate = true;
    this.rotateDraw = false;
    this.size = 3;
    this.noUpdateDisabled = true;
  }
}

/** Separator — random-output crafter. */
export class SeparatorBlock extends Block {
  results: ItemStack[] | null = null;
  craftTime = 0;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.hasItems = true;
    this.hasLiquids = true;
    this.sync = true;
  }
}

/** WallCrafter — mines walls into items (cliff crushers). */
export class WallCrafterBlock extends Block {
  drillTime = 150;
  liquidBoostIntensity = 1.6;
  updateEffect = 'mineWallSmall';
  updateEffectChance = 0.02;
  rotateSpeed = 2;
  attribute = 'sand';
  output: Item | null = null;
  boostItemUseTime = 120;
  itemBoostIntensity = 1.6;
  /** item boost consumer (Java: @Nullable Consume itemConsumer). */
  itemConsumer: Consume | null = null;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.rotate = true;
    this.update = true;
    this.solid = true;
    this.ignoreLineRotation = true;
    this.regionRotated1 = 1;
    this.envEnabled |= Env.space;
    this.flags.add(BlockFlag.drill);
  }

  /** Java WallCrafter.rotatedOutput (WallCrafter.java L114-117) — false
   *  despite rotate=true; conveyor blend bits key off this. */
  rotatedOutput(_x: number, _y: number): boolean {
    return false;
  }
}

/** Drill — standard rotating drill. */
export class GenericDrill extends Block {
  hardnessDrillMultiplier = 50;
  drillTime = 300;
  liquidBoostIntensity = 1.6;
  warmupSpeed = 0.015;
  drawMineItem = true;
  drillEffectRnd = -1;
  drillEffectChance = 0.02;
  drillEffect = 'mine';
  updateEffect = 'pulverizeSmall'; // Java: Drill.java L61 — Fx.pulverizeSmall (W13-R3 D5; 'pulverize' was the wrong default — mechanical/pneumatic drills puffed too big)
  updateEffectChance = 0.02;
  rotateSpeed = 2;
  drawRim = false;
  drawSpinSprite = true;
  tier = 1;
  blockedItem: Item | null = null;
  blockedItems: Item[] | null = null;
  /** per-item drill time multipliers (impact/eruption drills). */
  drillMultipliers = new Map<Item, number>();

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.group = BlockGroup.drills;
    this.hasLiquids = true;
    this.hasItems = true;
    this.ambientSound = 'loopDrill';
    this.ambientSoundVolume = 0.019;
    // drills work in space I guess
    this.envEnabled |= Env.space;
    this.flags.add(BlockFlag.drill);
  }
}

/** BeamDrill — plasma bore. */
export class BeamDrillBlock extends Block {
  drillTime = 200;
  range = 5;
  tier = 1;
  laserWidth = 0.65;
  optionalBoostIntensity = 2.5;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.rotate = true;
    this.update = true;
    this.solid = true;
    this.drawArrow = false;
    this.regionRotated1 = 1;
    this.ignoreLineRotation = true;
    this.ambientSoundVolume = 0.05;
    this.ambientSound = 'loopMineBeam';
    this.flags.add(BlockFlag.drill);
  }

  /** Java BeamDrill.rotatedOutput (BeamDrill.java L102-105) — false despite
   *  rotate=true; conveyor blend bits key off this. */
  rotatedOutput(_x: number, _y: number): boolean {
    return false;
  }
}

/** BurstDrill — impact/eruption drill (Drill subclass). */
export class BurstDrillBlock extends GenericDrill {
  shake = 2; // Java BurstDrill.java L35 default (W12-F7b N5)
  arrowOffset = 0;
  arrowSpacing = 4;
  arrows = 3; // Java: BurstDrill.java L28 (impact-drill uses the default; eruption-drill overrides 2)
  /** Java: glowColor = arrowColor.cpy() (feb380). */
  glowColor = new Color().setHex('feb380');

  constructor(name: string) {
    super(name);
    this.hardnessDrillMultiplier = 0;
    this.drillEffectRnd = 0;
    this.drillEffect = 'shockwave';
    this.ambientSoundVolume = 0.18;
    this.ambientSound = 'drillCharge';
  }
}

/** Incinerator — burns items/liquids it receives. */
export class IncineratorBlock extends Block {
  constructor(name: string) {
    super(name);
    this.hasPower = true;
    this.hasLiquids = true;
    this.update = true;
    this.solid = true;
  }
}

/** ItemIncinerator — slag-incinerator. */
export class ItemIncineratorBlock extends Block {
  effect = 'incinerateSlag';
  effectChance = 0.2;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
  }
}

// ===========================================================================
// liquid (mindustry.world.blocks.liquid)
// ===========================================================================

/** LiquidBlock — base for liquid transport. */
export class LiquidBlockDef extends Block {
  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.hasLiquids = true;
    this.group = BlockGroup.liquids;
    this.outputsLiquid = true;
    this.envEnabled |= Env.space | Env.underwater;
  }
}

/** Pump. */
export class PumpBlock extends LiquidBlockDef {
  pumpAmount = 0.2;
  consumeTime = 60 * 5;
  warmupSpeed = 0.019;

  constructor(name: string) {
    super(name);
    this.group = BlockGroup.liquids;
    this.floating = true;
    this.envEnabled = Env.terrestrial;
  }
}

/** SolidPump — pumps a liquid from ground attribute. */
export class SolidPumpBlock extends PumpBlock {
  result: Liquid | null = null;
  updateEffect = 'none';
  updateEffectChance = 0.02;
  rotateSpeed = 1;
  baseEfficiency = 1;
  attribute = 'water';

  constructor(name: string) {
    super(name);
    this.hasPower = true;
    // only supports ground by default
    this.envEnabled = Env.terrestrial;
  }
}

/** Fracker — attribute pump boosted by items. */
export class FrackerBlock extends SolidPumpBlock {
  itemUseTime = 100;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.ambientSound = 'loopDrill';
    this.ambientSoundVolume = 0.03;
    this.envRequired |= Env.groundOil;
  }
}

/** Conduit. */
export class ConduitBlock extends LiquidBlockDef {
  botColor = new Color().setHex('565656');
  padCorners = true;
  leaks = true;

  constructor(name: string) {
    super(name);
    this.rotate = true;
    this.solid = false;
    this.floating = true;
    this.underBullets = true;
    this.conveyorPlacement = true;
    this.noUpdateDisabled = true;
    this.canOverdrive = false;
    this.priority = TargetPriority.transport;
    this.drawCached = true;
    this.buildingCacheLayer = BuildingCacheLayer.under;
  }
}

/** ArmoredConduit — no side input. */
export class ArmoredConduitBlock extends ConduitBlock {
  junctionReplacement: Block | null = null;
  rotBridgeReplacement: Block | null = null;

  constructor(name: string) {
    super(name);
    this.leaks = false;
  }
}

/** LiquidRouter. */
export class LiquidRouterBlock extends LiquidBlockDef {
  liquidPadding = 0;

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.noUpdateDisabled = true;
    this.canOverdrive = false;
    this.floating = true;
  }
}

/** LiquidJunction. */
export class LiquidJunctionBlock extends LiquidBlockDef {
  constructor(name: string) {
    super(name);
    this.floating = true;
    this.destructible = true;
    this.update = false;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

// ===========================================================================
// distribution (mindustry.world.blocks.distribution + storage.Unloader)
// ===========================================================================

/** Conveyor. */
export class ConveyorBlock extends Block {
  /** movement speed in tiles/tick (0.046 etc.). */
  speed = 0;
  displayedSpeed = 0;
  pushUnits = true;

  constructor(name: string) {
    super(name);
    this.rotate = true;
    this.update = true;
    this.group = BlockGroup.transportation;
    this.hasItems = true;
    this.itemCapacity = 3; // Conveyor.capacity
    this.priority = TargetPriority.transport;
    this.conveyorPlacement = true;
    this.underBullets = true;
    this.ambientSound = 'loopConveyor';
    this.ambientSoundVolume = 0.0022;
    this.unloadable = false;
  }
}

/** ArmoredConveyor. */
export class ArmoredConveyorBlock extends ConveyorBlock {
  constructor(name: string) {
    super(name);
    this.noSideBlend = true;
  }
}

/** StackConveyor — plastanium/surge conveyors. */
export class StackConveyorBlock extends Block {
  glowAlpha = 1;
  baseEfficiency = 0;
  speed = 0;
  outputRouter = true;
  recharge = 2;
  loadEffect = 'conveyorPoof';
  unloadEffect = 'conveyorPoof';

  constructor(name: string) {
    super(name);
    this.rotate = true;
    this.update = true;
    this.group = BlockGroup.transportation;
    this.hasItems = true;
    this.itemCapacity = 10;
    this.conveyorPlacement = true;
    this.underBullets = true;
    this.priority = TargetPriority.transport;
    this.drawCached = true;
    this.buildingCacheLayer = BuildingCacheLayer.under;
    this.unloadable = false;
  }
}

/** Junction. */
export class JunctionBlock extends Block {
  speed = 26; // frames taken to go through this junction
  capacity = 6;
  displayedSpeed = 13;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = false;
    this.underBullets = true;
    this.group = BlockGroup.transportation;
    this.unloadable = false;
    this.noUpdateDisabled = true;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

/** ItemBridge. */
export class ItemBridgeBlock extends Block {
  fadeIn = true;
  moveArrows = true;
  pulse = false;
  /** If true, only allows this bridge to link with the same block type;
   *  otherwise it can link with any ItemBridge. Java: ItemBridge.java L35 (v160.8). */
  linkSameType = true;
  arrowSpacing = 4;
  arrowOffset = 2;
  arrowPeriod = 0.4;
  arrowTimeScl = 6.2;
  bridgeWidth = 6.5;
  /** If true, this bridge will not accept items or liquids when disabled.
   *  Java: ItemBridge.java L42 (v160.8). */
  noAcceptDisabled = false;
  range = 0;
  transportTime = 0;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.underBullets = true;
    this.hasPower = true;
    this.itemCapacity = 10;
    this.configurable = true;
    this.hasItems = true;
    this.unloadable = false;
    this.group = BlockGroup.transportation;
    this.noUpdateDisabled = true;
    this.allowDiagonal = false;
    this.copyConfig = false;
    this.allowConfigInventory = false;
    this.ignoreResizeConfig = true;
    this.priority = TargetPriority.transport;
    this.delayLandingConfig = true;
  }
}

/** BufferedItemBridge. */
export class BufferedItemBridgeBlock extends ItemBridgeBlock {
  speed = 40;
  bufferCapacity = 50;

  constructor(name: string) {
    super(name);
    this.hasPower = false;
    this.hasItems = true;
    this.canOverdrive = true;
  }
}

/** DirectionBridge (duct bridges / reinforced bridge conduits). */
export class DirectionBridgeBlock extends ItemBridgeBlock {
  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.rotate = true;
    this.group = BlockGroup.transportation;
    this.noUpdateDisabled = true;
    this.priority = TargetPriority.transport;
    this.envEnabled = Env.space | Env.terrestrial | Env.underwater;
    this.drawArrow = false;
    this.allowDiagonal = false;
    this.regionRotated1 = 1;
    this.drawCached = true;
  }
}

/** LiquidBridge (extends ItemBridge in Java). */
export class LiquidBridgeBlock extends ItemBridgeBlock {
  constructor(name: string) {
    super(name);
    this.hasItems = false;
    this.hasLiquids = true;
    this.outputsLiquid = true;
    this.canOverdrive = false;
    this.group = BlockGroup.liquids;
    this.envEnabled = Env.any;
  }
}

/** DirectionLiquidBridge (extends DirectionBridge). */
export class DirectionLiquidBridgeBlock extends DirectionBridgeBlock {
  constructor(name: string) {
    super(name);
    this.hasItems = false;
    this.hasLiquids = true;
    this.outputsLiquid = true;
    this.group = BlockGroup.liquids;
  }
}

/** DuctBridge. */
export class DuctBridgeBlock extends DirectionBridgeBlock {
  speed = 5;

  constructor(name: string) {
    super(name);
    this.itemCapacity = 4;
    this.hasItems = true;
    this.underBullets = true;
    this.isDuct = true;
  }
}

/** Sorter. */
export class SorterBlock extends Block {
  invert = false;

  constructor(name: string) {
    super(name);
    this.update = false;
    this.destructible = true;
    this.underBullets = true;
    this.instantTransfer = true;
    this.group = BlockGroup.transportation;
    this.configurable = true;
    this.unloadable = false;
    this.saveConfig = true;
    this.clearOnDoubleTap = true;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

/** Router. */
export class RouterBlock extends Block {
  speed = 8;

  constructor(name: string) {
    super(name);
    this.solid = false;
    this.underBullets = true;
    this.update = true;
    this.hasItems = true;
    this.itemCapacity = 1;
    this.group = BlockGroup.transportation;
    this.unloadable = false;
    this.noUpdateDisabled = true;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

/** OverflowGate. */
export class OverflowGateBlock extends Block {
  speed = 1;
  invert = false;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.underBullets = true;
    this.update = false;
    this.destructible = true;
    this.group = BlockGroup.transportation;
    this.instantTransfer = true;
    this.unloadable = false;
    this.canOverdrive = false;
    this.itemCapacity = 0;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

/** Duct. */
export class DuctBlock extends Block {
  speed = 5;
  armored = false;

  constructor(name: string) {
    super(name);
    this.group = BlockGroup.transportation;
    this.update = true;
    this.solid = false;
    this.hasItems = true;
    this.conveyorPlacement = true;
    this.unloadable = false;
    this.itemCapacity = 1;
    this.noUpdateDisabled = true;
    this.underBullets = true;
    this.rotate = true;
    this.noSideBlend = true;
    this.priority = TargetPriority.transport;
  }
}

/** DuctRouter. */
export class DuctRouterBlock extends Block {
  speed = 5;

  constructor(name: string) {
    super(name);
    this.group = BlockGroup.transportation;
    this.update = true;
    this.solid = false;
    this.hasItems = true;
    this.unloadable = false;
    this.itemCapacity = 1;
    this.noUpdateDisabled = true;
    this.configurable = true;
    this.saveConfig = true;
    this.rotate = true;
    this.clearOnDoubleTap = true;
    this.priority = TargetPriority.transport;
  }

  /** Java DuctRouter.rotatedOutput (DuctRouter.java L71-74) — the duct router
   *  does NOT rotate its output despite rotate=true (it feeds all sides).
   *  Autotiler.lookingAtEither's `!otherblock.rotatedOutput(x, y)` clause
   *  (distribution.ts blockRotatedOutputAt) keys off this for duct/conduit
   *  blend bits. StackRouter (surge-router) inherits. */
  rotatedOutput(_x: number, _y: number): boolean {
    return false;
  }
}

/** StackRouter (extends DuctRouter). */
export class StackRouterBlock extends DuctRouterBlock {
  baseEfficiency = 0;
  glowAlpha = 1;

  constructor(name: string) {
    super(name);
    this.itemCapacity = 10;
    this.drawDynamic = true;
  }
}

/** OverflowDuct. */
export class OverflowDuctBlock extends Block {
  speed = 5;
  invert = false;

  constructor(name: string) {
    super(name);
    this.group = BlockGroup.transportation;
    this.update = true;
    this.solid = false;
    this.hasItems = true;
    this.conveyorPlacement = true;
    this.unloadable = false;
    this.itemCapacity = 1;
    this.noUpdateDisabled = true;
    this.rotate = true;
    this.underBullets = true;
    this.priority = TargetPriority.transport;
  }

  /** Java OverflowDuct.rotatedOutput (OverflowDuct.java L58-61) — returns
   *  false despite rotate=true; underflow-duct (same class, invert=true)
   *  inherits. Drives duct blend bits (Autotiler.lookingAtEither). */
  rotatedOutput(_x: number, _y: number): boolean {
    return false;
  }
}

/** DirectionalUnloader (duct unloader). */
export class DirectionalUnloaderBlock extends Block {
  speed = 1;
  allowCoreUnload = false;

  constructor(name: string) {
    super(name);
    this.group = BlockGroup.transportation;
    this.update = true;
    this.solid = true;
    this.hasItems = true;
    this.configurable = true;
    this.saveConfig = true;
    this.rotate = true;
    this.itemCapacity = 0;
    this.noUpdateDisabled = true;
    this.unloadable = false;
    this.isDuct = true;
  }
}

/** Unloader. */
export class UnloaderBlock extends Block {
  speed = 1;
  allowCoreUnload = true;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.health = 70;
    this.hasItems = true;
    this.configurable = true;
    this.saveConfig = true;
    this.itemCapacity = 0;
    this.noUpdateDisabled = true;
    this.clearOnDoubleTap = true;
    this.unloadable = false;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

/** MassDriver. */
export class MassDriverBlock extends Block {
  rotateSpeed = 5;
  translation = 7;
  minDistribute = 10;
  knockback = 4;
  reload = 100;
  bulletSpeed = 5.5;
  bulletLifetime = 200;
  shootSoundVolume = 0.5;
  shake = 3;
  range = 0;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.configurable = true;
    this.hasItems = true;
    this.hasPower = true;
    this.outlineIcon = true;
    this.sync = true;
    this.envEnabled |= Env.space;
  }
}

// ===========================================================================
// power (mindustry.world.blocks.power + sandbox sources)
// ===========================================================================

/** PowerBlock — base power block. */
export class PowerBlockDef extends Block {
  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.hasPower = true;
    this.group = BlockGroup.power;
  }
}

/** PowerDistributor. */
export class PowerDistributorBlock extends PowerBlockDef {
  constructor(name: string) {
    super(name);
    this.consumesPower = false;
    this.outputsPower = true;
  }
}

/** PowerGenerator. */
export class PowerGeneratorBlock extends PowerDistributorBlock {
  powerProduction = 0;
  explosionRadius = 12;
  explosionDamage = 0;
  explodeEffect = 'none';
  explodeSound = 'none';
  explosionPuddles = 10;
  explosionPuddleRange = 16; // tilesize * 2
  explosionPuddleAmount = 100;
  explosionPuddleLiquid: Liquid | null = null;
  explosionMinWarmup = 0;
  // Java: PowerGenerator.java L45-55 (v160.8) — new explosion visual/fire
  // fields (onExplosion rework: scorch decals, tile ignition, boulder
  // breaking, extra fireballs).
  /** Whether the explosion breaks props/boulders in radius. */
  explosionBreaksProps = true;
  /** Size of the scorch decal after explosion (1-9; <1 disables). */
  explosionScorchSize = 0;
  /** Chance per tile in radius to catch fire. */
  explosionIgnitionChance = 0;
  /** If true, ignition chance decreases with distance. */
  explosionScaleIgnitionChance = true;
  /** Speed at which ignition spreads (tiles/tick). */
  explosionSpeed = 0.4;
  /** Extra number of fireballs spawned from the explosion. */
  explosionFireballs = 0;
  /** Explosion screen shake magnitude (Java: PowerGenerator.java L40 —
   *  `explosionShake = 0f, explosionShakeDuration = 6f`; NuclearReactor's
   *  ctor overrides to 6/16, instance overrides per block). */
  explosionShake = 0;
  /** Explosion screen shake duration in ticks (Java: PowerGenerator.java L40). */
  explosionShakeDuration = 6;

  constructor(name: string) {
    super(name);
    this.sync = true;
    this.baseExplosiveness = 5;
    this.flags.add(BlockFlag.generator);
  }
}

/** ConsumeGenerator. */
export class ConsumeGeneratorBlock extends PowerGeneratorBlock {
  itemDuration = 120;
  warmupSpeed = 0.05;
  effectChance = 0.01;
  generateEffect = 'none';
  consumeEffect = 'none';
  generateEffectRange = 3;
  baseLightRadius = 65;
  explodeOnFull = false;
  itemDurationMultipliers = new Map<Item, number>();
  outputLiquid: LiquidStack | null = null;

  constructor(name: string) {
    super(name);
  }
}

/** ThermalGenerator. */
export class ThermalGeneratorBlock extends PowerGeneratorBlock {
  generateEffect = 'none';
  effectChance = 0.05;
  minEfficiency = 0;
  displayEfficiencyScale = 1;
  displayEfficiency = true;
  attribute = 'heat';
  outputLiquid: LiquidStack | null = null;

  constructor(name: string) {
    super(name);
    this.noUpdateDisabled = true;
  }
}

/** SolarGenerator. */
export class SolarGeneratorBlock extends PowerGeneratorBlock {
  constructor(name: string) {
    super(name);
    // lower priority target than other generators
    this.flags.clear();
    this.envEnabled = Env.any;
  }
}

/** NuclearReactor. */
export class NuclearReactorBlock extends PowerGeneratorBlock {
  lightColor = new Color().setHex('7f19ea');
  coolColor = new Color(1, 1, 1, 0);
  hotColor = new Color().setHex('ff9575a3');
  itemDuration = 120;
  heating = 0.01;
  /** Max heat this block can output PER SIDE (Java v160.8: 15 -> 8, NuclearReactor.java L33). */
  heatOutput = 8;
  /** Rate at which heat progress increases. */
  heatWarmupRate = 1;
  /** Rate at which fuel consumption scales with heat (Java: NuclearReactor.java L37, v160.8). */
  heatConsumeRate = 10;
  ambientCooldownTime = 60 * 20;
  smokeThreshold = 0.3;
  flashThreshold = 0.46;
  coolantPower = 0.5;
  fuelItem: Item | null = null;

  constructor(name: string) {
    super(name);
    this.itemCapacity = 30;
    this.liquidCapacity = 30;
    this.hasItems = true;
    this.hasLiquids = true;
    this.rebuildable = false;
    this.emitLight = true;
    this.flags.add(BlockFlag.reactor);
    this.schematicPriority = -5;
    this.envEnabled = Env.any;
    // Java: NuclearReactor ctor L63-71 — explosion overrides
    // (explosionShake/Duration were previously shadow-declared here at 6/16;
    // now inherited from PowerGenerator and set per Java ctor).
    this.explosionShake = 6;
    this.explosionShakeDuration = 16;
    this.explosionRadius = 19;
    this.explosionDamage = 1250 * 4;
    this.explodeEffect = 'reactorExplosion';
    this.explodeSound = 'explosionReactor';
  }
}

/** ImpactReactor. */
export class ImpactReactorBlock extends PowerGeneratorBlock {
  warmupSpeed = 0.001;
  itemDuration = 60;
  explosionRadius = 40;
  explosionDamage = 900;

  constructor(name: string) {
    super(name);
    this.hasPower = true;
    this.hasLiquids = true;
    this.liquidCapacity = 30;
    this.hasItems = true;
    this.outputsPower = true;
    this.consumesPower = true;
    this.flags.add(BlockFlag.reactor);
  }
}

/** VariableReactor — flux reactor. */
export class VariableReactorBlock extends PowerGeneratorBlock {
  maxHeat = 100;
  unstableSpeed = 1 / 60 / 3;
  warmupSpeed = 0.1;
  effectChance = 0.05;
  explosionRadius = 16;
  explosionDamage = 1500;
  explosionPuddles = 70;
  explosionPuddleRange = 48; // tilesize * 6
  // Java: VariableReactor.java L49 (constructor) — flux reactors explode into
  // slag puddles. Instances are only built during Blocks.load(), which runs
  // after Liquids.load() in the boot sequence, so the registry object is live.
  explosionPuddleLiquid: Liquid | null = Liquids.slag;
  explosionPuddleAmount = 100;
  explosionMinWarmup = 0;

  constructor(name: string) {
    super(name);
    this.powerProduction = 20;
    this.rebuildable = false;
  }
}

/** HeaterGenerator — generator that outputs heat (neoplasia reactor). */
export class HeaterGeneratorBlock extends ConsumeGeneratorBlock {
  heatOutput = 10;
  warmupRate = 0.15;

  constructor(name: string) {
    super(name);
    this.rotateDraw = false;
    this.rotate = true;
    this.canOverdrive = false;
    this.drawArrow = true;
  }

  /** Java HeaterGenerator.rotatedOutput (HeaterGenerator.java L33-36) —
   *  false despite rotate=true; conveyor blend bits key off this. */
  rotatedOutput(_x: number, _y: number): boolean {
    return false;
  }
}

/** PowerNode. */
export class PowerNodeBlock extends PowerBlockDef {
  laserRange = 6;
  maxNodes = 3;
  autolink = true;
  drawRange = true;
  sameBlockConnection = false;
  laserScale = 0.25;
  useLod = true;

  constructor(name: string) {
    super(name);
    this.configurable = true;
    this.ignoreResizeConfig = true;
    this.consumesPower = false;
    this.outputsPower = false;
    this.canOverdrive = false;
    this.swapDiagonalPlacement = true;
    this.schematicPriority = -10;
    this.drawDisabled = false;
    this.envEnabled |= Env.space;
    this.destructible = true;
    this.delayLandingConfig = true;
    this.drawCached = true;
    // nodes do not even need to update
    this.update = false;
  }
}

/** LongPowerNode — beam link. */
export class LongPowerNodeBlock extends PowerNodeBlock {
  powerLayer = Layer.legUnit + 2; // Java Blocks.java L2677 (beam-link); Layer.legUnit = 75 (W12-A3c P5)
  laserColor2 = new Color().setHex('ffd9c2');

  constructor(name: string) {
    super(name);
    this.drawRange = false;
  }
}

/** BeamNode — erekir power beam. */
export class BeamNodeBlock extends PowerBlockDef {
  range = 5;
  laserColor2 = new Color().setHex('ffd9c2');
  pulseScl = 7;
  pulseMag = 0.05;
  laserWidth = 0.4;

  constructor(name: string) {
    super(name);
    this.consumesPower = false;
    this.outputsPower = false;
    this.drawDisabled = false;
    this.envEnabled |= Env.space;
    this.allowDiagonal = false;
    this.underBullets = true;
    this.priority = TargetPriority.transport;
  }
}

/** Battery. */
export class BatteryBlock extends PowerDistributorBlock {
  constructor(name: string) {
    super(name);
    this.outputsPower = true;
    this.consumesPower = true;
    this.canOverdrive = false;
    this.flags.add(BlockFlag.battery);
    this.envEnabled |= Env.space;
    this.destructible = true;
    // batteries don't need to update
    this.update = false;
  }
}

/** PowerDiode. */
export class PowerDiodeBlock extends Block {
  constructor(name: string) {
    super(name);
    this.rotate = true;
    this.update = true;
    this.solid = true;
    this.insulated = true;
    this.group = BlockGroup.power;
    this.noUpdateDisabled = true;
    this.schematicPriority = 10;
    this.envEnabled |= Env.space;
  }
}

// ===========================================================================
// sandbox (mindustry.world.blocks.sandbox + LightBlock)
// ===========================================================================

/** PowerSource. */
export class PowerSourceBlock extends PowerNodeBlock {
  powerProduction = 10000;

  constructor(name: string) {
    super(name);
    this.maxNodes = 100;
    this.powerProduction = 10000;
    this.outputsPower = true;
    this.consumesPower = false;
    this.drawDisabled = true;
    this.envEnabled = Env.any;
  }
}

/** PowerVoid. */
export class PowerVoidBlock extends PowerBlockDef {
  constructor(name: string) {
    super(name);
    this.consume(new ConsumePower(Number.MAX_VALUE, 0, false));
    this.envEnabled = Env.any;
    this.enableDrawStatus = false;
  }
}

/** ItemSource. */
export class ItemSourceBlock extends Block {
  itemsPerSecond = 100;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.update = true;
    this.solid = true;
    this.group = BlockGroup.transportation;
    this.configurable = true;
    this.saveConfig = true;
    this.noUpdateDisabled = true;
    this.envEnabled = Env.any;
    this.clearOnDoubleTap = true;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

/** ItemVoid. */
export class ItemVoidBlock extends Block {
  constructor(name: string) {
    super(name);
    this.group = BlockGroup.transportation;
    this.update = true;
    this.solid = true;
    this.acceptsItems = true;
    this.envEnabled = Env.any;
  }
}

/** LiquidSource. */
export class LiquidSourceBlock extends Block {
  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.hasLiquids = true;
    this.liquidCapacity = 10000;
    this.configurable = true;
    this.outputsLiquid = true;
    this.saveConfig = true;
    this.noUpdateDisabled = true;
    this.displayFlow = false;
    this.group = BlockGroup.liquids;
    this.envEnabled = Env.any;
    this.clearOnDoubleTap = true;
  }
}

/** LiquidVoid. */
export class LiquidVoidBlock extends Block {
  constructor(name: string) {
    super(name);
    this.hasLiquids = true;
    this.solid = true;
    this.update = true;
    this.group = BlockGroup.liquids;
    this.envEnabled = Env.any;
    this.liquidCapacity = 10000;
  }
}

/** LightBlock — illuminator. */
export class LightBlockDef extends Block {
  brightness = 0.9;
  radius = 200;

  constructor(name: string) {
    super(name);
    this.hasPower = true;
    this.update = true;
    this.configurable = true;
    this.saveConfig = true;
    this.envEnabled |= Env.space;
    this.swapDiagonalPlacement = true;
  }
}

// ===========================================================================
// defense (mindustry.world.blocks.defense)
// ===========================================================================

/** Wall. */
export class WallBlock extends Block {
  lightningChance = -1;
  lightningDamage = 20;
  lightningLength = 17;
  chanceDeflect = -1;
  flashHit = false;
  schematicPriority = 0;

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.destructible = true;
    this.group = BlockGroup.walls;
    this.buildCostMultiplier = 6;
    this.canOverdrive = false;
    this.drawDisabled = false;
    this.crushDamageMultiplier = 5;
    this.priority = TargetPriority.wall;
    // it's a wall, of course it's supported everywhere
    this.envEnabled = Env.any;
  }

  init(): void {
    // Java: Wall.java L73-74 — 2x2 walls use the dedicated wall explode sound
    // (must run BEFORE Block.init's size-based default, which keeps it).
    if (this.size === 2 && this.destroySound === null) this.destroySound = 'blockExplodeWall';
    super.init();
  }
}

/** Door. */
export class DoorBlock extends WallBlock {
  openfx = 'dooropen';
  closefx = 'doorclose';

  constructor(name: string) {
    super(name);
    this.solid = false;
    this.solidifes = true;
    this.consumesTap = true;
  }
}

/** AutoDoor — blast door. */
export class AutoDoorBlock extends WallBlock {
  checkInterval = 20;
  openfx = 'dooropen';
  closefx = 'doorclose';
  triggerMargin = 12;

  constructor(name: string) {
    super(name);
    this.solid = false;
    this.solidifes = true;
    this.update = true;
    this.teamPassable = true;
    this.noUpdateDisabled = true;
    this.drawDisabled = true;
  }
}

/** Thruster — sandbox scrap wall thruster. */
export class ThrusterBlock extends WallBlock {
  constructor(name: string) {
    super(name);
    this.rotate = true;
    this.quickRotate = false;
  }
}

/** ShieldWall — erekir shielded wall. */
export class ShieldWallBlock extends WallBlock {
  shieldHealth = 900;
  breakCooldown = 60 * 10;
  regenSpeed = 2;

  constructor(name: string) {
    super(name);
    this.update = true;
  }
}

/** ShockMine. */
export class ShockMineBlock extends Block {
  cooldown = 80;
  tileDamage = 5;
  damage = 13;
  length = 10;
  tendrils = 6;
  shots = 6;
  inaccuracy = 0;
  teamAlpha = 0.3;

  constructor(name: string) {
    super(name);
    this.update = false;
    this.destructible = true;
    this.solid = false;
    this.targetable = false;
  }
}

/** TargetDummy — sandbox DPS-testing dummy block (world/blocks/defense/
 *  TargetDummy.java, v160.8 NEW). Data plane only: the build behavior
 *  (tethered dummy unit spawn/pull, DPS meter bars, 5-value int[] config,
 *  save/read of unit id) is NOT ported yet — see TargetDummyBuild in Java.
 *  Java: unitType = UnitTypes.dummy (content/units.ts 'dummy', NoAI). */
export class TargetDummyBlock extends Block {
  /** Unit type spawned and tethered to this block (Java: UnitTypes.dummy).
   *  String name — resolved against Units content by the behavior layer. */
  unitTypeName = 'dummy';
  /** Pull strength toward the block as a fraction of distance
   *  (Java TargetDummy.java: pullScale = 0.33f). */
  pullScale = 0.33;
  /** Placeholder shown by the DPS bar when no damage recorded yet
   *  (Java: emptyStr = "---"). */
  emptyStr = '---';
  /** static maxDummySize = 30f (Java L26) — hitSize clamp, tiles. */
  maxDummySize = 30;
  /** Java: allowedInPayloads = false (ctor L48). Field is new on Block in
   *  v160.8 (world/Block.java backlog, unassigned); declared here so the
   *  data is 1:1 until the base-class field lands. */
  allowedInPayloads = false;

  constructor(name: string) {
    super(name);
    // Java TargetDummy ctor L40-52.
    this.update = true;
    this.alwaysUpdateInUnits = true;
    this.configurable = true;
    this.logicConfigurable = true;
    this.underBullets = true;
    this.targetable = false;
    this.canOverdrive = false;
    this.saveConfig = true;
  }
}

/** MendProjector. */
export class MendProjectorBlock extends Block {
  baseColor = new Color().setHex('84f491');
  phaseColor = this.baseColor.cpy();
  reload = 250;
  range = 60;
  healPercent = 12;
  phaseBoost = 12;
  phaseRangeBoost = 50;
  useTime = 400;

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.update = true;
    this.group = BlockGroup.projectors;
    this.hasPower = true;
    this.hasItems = true;
    this.emitLight = true;
    this.lightRadius = 50;
    this.suppressable = true;
    this.envEnabled |= Env.space;
    this.flags.add(BlockFlag.blockRepair);
    this.drawCached = true;
  }
}

/** OverdriveProjector. */
export class OverdriveProjectorBlock extends Block {
  reload = 60;
  range = 80;
  speedBoost = 1.5;
  speedBoostPhase = 0.75;
  useTime = 400;
  phaseRangeBoost = 20;
  hasBoost = true;
  baseColor = new Color().setHex('feb380');
  phaseColor = new Color().setHex('ffd59e');

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.update = true;
    this.group = BlockGroup.projectors;
    this.hasPower = true;
    this.hasItems = true;
    this.canOverdrive = false;
    this.emitLight = true;
    this.lightRadius = 50;
    this.envEnabled |= Env.space;
    this.ambientSound = 'loopCircuit';
    this.ambientSoundVolume = 0.13;
  }
}

/** ForceProjector. */
export class ForceProjectorBlock extends Block {
  phaseUseTime = 350;
  phaseRadiusBoost = 80;
  phaseShieldBoost = 400;
  radius = 101.7;
  sides = 6;
  shieldRotation = 0;
  shieldHealth = 700;
  cooldownNormal = 1.75;
  cooldownLiquid = 1.5;
  cooldownBrokenBase = 0.35;
  coolantConsumption = 0.1;
  consumeCoolant = true;
  crashDamageMultiplier = 2;
  /** Effect played when the shield shrinks on removal (Java: ForceProjector.java L51, v160.8). */
  forceShrinkEffect = 'forceShrink';

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.group = BlockGroup.projectors;
    this.hasPower = true;
    this.hasLiquids = true;
    this.hasItems = true;
    this.envEnabled |= Env.space;
    this.ambientSound = 'loopShield';
    this.ambientSoundVolume = 0.1;
    this.flags.add(BlockFlag.shield);
  }
}

/** RegenProjector — erekir block regenerator. */
export class RegenProjectorBlock extends Block {
  range = 14;
  healPercent = 12 / 60;
  optionalMultiplier = 2;

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.update = true;
    this.group = BlockGroup.projectors;
    this.hasPower = true;
    this.hasItems = true;
    this.emitLight = true;
    this.suppressable = true;
    this.envEnabled |= Env.space;
    this.rotateDraw = false;
    this.flags.add(BlockFlag.blockRepair);
    this.ambientSound = 'loopRegen';
    this.ambientSoundVolume = 0.45;
  }
}

/** ShockwaveTower — erekir. */
export class ShockwaveTowerBlock extends Block {
  range = 110;
  reload = 60 * 1.5;
  bulletDamage = 160;
  falloffCount = 20;
  shake = 2;
  checkInterval = 8;
  shootSound = 'shockwaveTower';
  cooldownMultiplier = 1;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
  }
}

/** BaseShield — campaign shield projector. */
export class BaseShieldBlock extends Block {
  radius = 200;
  sides = 24;

  constructor(name: string) {
    super(name);
    this.hasPower = true;
    this.update = true;
    this.solid = true;
    this.rebuildable = false;
    this.canPickup = true;
  }
}

/** Radar — erekir fog revealer. */
export class RadarBlock extends Block {
  discoveryTime = 60 * 10;
  rotateSpeed = 2;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.flags.add(BlockFlag.hasFogRadius);
    this.outlineIcon = true;
    this.fogRadius = 10;
  }
}

// ===========================================================================
// turrets (mindustry.world.blocks.defense.turrets)
// ===========================================================================

/** BaseTurret. */
export class BaseTurretBlock extends Block {
  range = 80;
  placeOverlapMargin = 8 * 7;
  rotateSpeed = 5;
  fogRadiusMultiplier = 1;
  disableOverlapCheck = false;
  activationTime = 0;
  coolEffect = 'fuelburn';
  coolantMultiplier = 5;
  /** coolant consumer (Java: ConsumeLiquidBase coolant). */
  coolant: ConsumeLiquidBase | null = null;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.outlineIcon = true;
    this.attacks = true;
    this.priority = TargetPriority.turret;
    this.group = BlockGroup.turrets;
    this.flags.add(BlockFlag.turret);
  }

  init(): void {
    // Java: BaseTurret.java L56-58 — every ground-capable turret keeps enemy
    // buildings out of range + placeOverlapMargin (8*7 = 56; disable for
    // air-only turrets, Turret.java L212-214). Runs BEFORE super.init()
    // together with the fogRadius line so Block.init sees final values.
    if (!this.disableOverlapCheck) {
      this.placeOverlapRange = Math.max(this.placeOverlapRange, this.range + this.placeOverlapMargin);
    }
    // Java: BaseTurret.java L59 — every turret reveals fog by its range
    // (÷ tilesize × fogRadiusMultiplier; scathe sets 0.4). Mathf.round(float)
    // = round-half-up for these small positives → Math.round.
    // (default -1 → e.g. duo 110/8 → 14).
    this.fogRadius = Math.max(Math.round(this.range / Vars.tilesize * this.fogRadiusMultiplier), this.fogRadius);
    super.init();
  }
}

/** ReloadTurret. */
export class ReloadTurretBlock extends BaseTurretBlock {
  reload = 10;
}

/** Turret — the big common turret base. */
export class TurretBlock extends ReloadTurretBlock {
  targetInterval = 20;
  newTargetInterval = -1;
  maxAmmo = 30;
  ammoPerShot = 1;
  consumeAmmoOnce = true;
  heatRequirement = -1;
  maxHeatEfficiency = 3;
  inaccuracy = 0;
  velocityRnd = 0;
  /** Extra velocity that is added as a fraction (Java: Turret.java L61, v160.8). */
  extraVelocity = 0;
  /** Fraction of lifetime that is random (Java: Turret.java L63, v160.8). */
  lifeRnd = 0;
  /** Extra lifetime that is added as a fraction (Java: Turret.java L65, v160.8). */
  extraLife = 0;
  /** Fraction of lifetime that is added to bullets with lifeScale. */
  scaleLifetimeOffset = 0;
  shootCone = 8;
  shootX = 0;
  shootY = Number.NEGATIVE_INFINITY;
  xRand = 0;
  trackingRange = 0;
  minRange = 0;
  minWarmup = 0;
  accurateDelay = true;
  moveWhileCharging = true;
  reloadWhileCharging = true;
  warmupMaintainTime = 0;
  targetAir = true;
  targetGround = true;
  targetBlocks = true;
  targetHealing = false;
  playerControllable = true;
  displayAmmoMultiplier = true;
  targetUnderBlocks = true;
  alwaysShooting = false;
  predictTarget = true;
  ammoUseEffect = 'none';
  shootSound = 'shootDuo';
  shootSoundVolume = 1;
  chargeSound = 'none';
  loopSound = 'none';
  loopSoundVolume = 0.5;
  soundPitchMin = 0.9;
  soundPitchMax = 1.1;
  ammoEjectBack = 1;
  shootWarmupSpeed = 0.1;
  linearWarmup = false;
  recoil = 1;
  recoils = -1;
  recoilTime = -1;
  recoilPow = 1.8;
  cooldownTime = 20;
  elevation = -1;
  shake = 0;
  /** turret coolant consume amount (Java: consumeCoolant(x)). */
  coolantUse: number | null = null;
  /** Java limitRange(margin) — reduced range vs player-team targets. */
  limitRangeMargin: number | null = null;
  /** shoot pattern data (entities.pattern.*). */
  shootPattern: ShootPatternData | null = null;
  /** bullet visual overrides (null = use the bullet's own effect). */
  shootEffect: string | null = null;
  smokeEffect: string | null = null;
  /** turret heat color (Java: Pal.turretHeat). */
  heatColor = new Color().setHex('ab3400');
  /** DrawTurret.basePrefix (DrawTurret.java L27) — "reinforced-" on all erekir
   *  turrets, so the base region falls back to reinforced-block-<size>
   *  (DrawTurret.java L168-169; set per-block in content/blocks.ts). */
  basePrefix = '';
  /** unit target sort (Java UnitSorts name). */
  unitSort = 'closest';

  constructor(name: string) {
    super(name);
    this.liquidCapacity = 20;
    this.outlinedIcon = 1;
    this.drawLiquidLight = false;
    this.sync = true;
    this.rotate = true;
    this.quickRotate = false;
    this.drawArrow = false;
    this.ignoreLineRotation = true;
    this.rotateDrawEditor = false;
    this.visualRotationOffset = -90;
    this.regionRotated1 = 1;
    this.regionRotated2 = 2;
  }

  init(): void {
    // Java: Turret.java L212-214 — air-only turrets can't hit ground
    // buildings, so their placement skips the enemy-overlap range check
    // (consumed by BaseTurret.init L56-58 + Build.java L268 gate).
    if (!this.targetGround) {
      this.disableOverlapCheck = true;
    }
    super.init();
  }
}

/** ItemTurret. */
export class ItemTurretBlock extends TurretBlock {
  ammoTypes = new Map<Item, AmmoData>();

  constructor(name: string) {
    super(name);
    this.hasItems = true;
  }

  /** Java ItemTurret.ammo(item, bulletType...) — data form. */
  ammo(item: Item, data: AmmoData): void {
    this.ammoTypes.set(item, data);
  }

  init(): void {
    // Java: ItemTurret.java L94-96 — ground turrets' overlap range widens to
    // the LONGEST ammo's range + rangeChange + margin (gated on targetGround
    // because Turret.init sets disableOverlapCheck only afterwards).
    if (this.targetGround) {
      for (const data of this.ammoTypes.values()) {
        this.placeOverlapRange = Math.max(this.placeOverlapRange, this.range + (data.rangeChange ?? 0) + this.placeOverlapMargin);
      }
    }
    super.init();
  }
}

/** PowerTurret. */
export class PowerTurretBlock extends TurretBlock {
  shootType: AmmoData | null = null;

  constructor(name: string) {
    super(name);
    this.hasPower = true;
  }
}

/** LaserTurret — continuous-firing laser (meltdown). */
export class LaserTurretBlock extends PowerTurretBlock {
  firingMoveFract = 0.25;
  shootDuration = 100;

  constructor(name: string) {
    super(name);
    this.coolantMultiplier = 1;
  }
}

/** LiquidTurret — wave/tsunami. */
export class LiquidTurretBlock extends TurretBlock {
  ammoTypes = new Map<Liquid, AmmoData>();
  extinguish = true;

  constructor(name: string) {
    super(name);
    this.hasLiquids = true;
    this.loopSound = 'loopSpray';
    this.shootSound = 'none';
    this.smokeEffect = 'none';
    this.shootEffect = 'none';
  }

  ammo(liquid: Liquid, data: AmmoData): void {
    this.ammoTypes.set(liquid, data);
  }

  init(): void {
    // Java: LiquidTurret.java L57-59 — same targetGround ammo loop as
    // ItemTurret (wave/tsunami rangeChange ammo widens the overlap range).
    if (this.targetGround) {
      for (const data of this.ammoTypes.values()) {
        this.placeOverlapRange = Math.max(this.placeOverlapRange, this.range + (data.rangeChange ?? 0) + this.placeOverlapMargin);
      }
    }
    super.init();
  }
}

/** ContinuousTurret — lustre. */
export class ContinuousTurretBlock extends TurretBlock {
  aimChangeSpeed = Number.POSITIVE_INFINITY;
  scaleDamageEfficiency = false;
  shootType: AmmoData | null = null;

  constructor(name: string) {
    super(name);
    this.coolantMultiplier = 1;
    this.envEnabled |= Env.space;
    this.displayAmmoMultiplier = false;
  }
}

/** ContinuousLiquidTurret — sublimate. */
export class ContinuousLiquidTurretBlock extends ContinuousTurretBlock {
  liquidConsumed = 0;
  ammoTypes = new Map<Liquid, AmmoData>();

  constructor(name: string) {
    super(name);
    this.hasLiquids = true;
    this.loopSound = 'loopMineBeam';
    this.shootSound = 'none';
  }

  ammo(liquid: Liquid, data: AmmoData): void {
    this.ammoTypes.set(liquid, data);
  }

  init(): void {
    // Java: ContinuousLiquidTurret.java L56-58 — same targetGround ammo loop
    // as ItemTurret (sublimate: ozone 0, cyanogen +8 → 188 overlap range).
    if (this.targetGround) {
      for (const data of this.ammoTypes.values()) {
        this.placeOverlapRange = Math.max(this.placeOverlapRange, this.range + (data.rangeChange ?? 0) + this.placeOverlapMargin);
      }
    }
    super.init();
  }
}

/** TractorBeamTurret — parallax. */
export class TractorBeamTurretBlock extends BaseTurretBlock {
  retargetTime = 5;
  /** Java retargets EVERY 5 ticks unconditionally (TractorBeamTurret.java
   * L87 `timer(timerTarget, retargetTime)`) — the port runs the tractor's
   * retarget through TurretBuild's target timer, so retargetTime maps onto
   * Turret.targetInterval for BOTH branches (newTargetInterval stays
   * undefined → falls through to this). */
  targetInterval = 5;
  shootCone = 6;
  shootLength = 5;
  laserWidth = 0.6;
  force = 0.3;
  scaledForce = 0;
  damage = 0;
  statusDuration = 300;
  /** Chance for the tractor status effect to apply (Java: TractorBeamTurret.java L33, v160.8). */
  statusChance = 1;
  targetAir = true;
  targetGround = false;
  shootSound = 'beamParallax';
  shootSoundVolume = 0.9;

  constructor(name: string) {
    super(name);
    this.rotateSpeed = 10;
    this.coolantMultiplier = 1;
    this.envEnabled |= Env.space;
  }
}

/** PointDefenseTurret — segment. */
export class PointDefenseTurretBlock extends ReloadTurretBlock {
  retargetTime = 5;
  beamEffect = 'pointBeam';
  hitEffect = 'pointHit';
  shootEffect = 'sparkShoot';
  shootSound = 'shootSegment';
  shootCone = 5;
  bulletDamage = 10;
  shootLength = 3;

  constructor(name: string) {
    super(name);
    this.rotateSpeed = 20;
    this.reload = 30;
    this.coolantMultiplier = 2;
  }
}

/** BuildTurret — erekir build tower (assists construction). */
export class BuildTurretBlock extends BaseTurretBlock {
  targetInterval = 15;
  buildSpeed = 1;
  buildBeamOffset = 5;
  /** generated in Java init() as a hidden 'turret-unit-<name>' UnitType (units wave). */
  unitType: string | null = null;
  elevation = -1;
  heatColor = new Color().setHex('ffd37f').aof(0.9); // Pal.accent.cpy().a(0.9)

  constructor(name: string) {
    super(name);
    this.group = BlockGroup.turrets;
    this.sync = false;
    this.rotateSpeed = 10;
    this.suppressable = true;
  }
}

// ===========================================================================
// units + payloads (mindustry.world.blocks.units / payloads)
// ===========================================================================

/** PayloadBlock base. */
export class PayloadBlockDef extends Block {
  payloadSpeed = 0.7;
  payloadRotateSpeed = 3; // Java v160.8: 5 -> 3 (PayloadBlock.java L18)
  regionSuffix = '';

  constructor(name: string) {
    super(name);
    this.update = true;
    this.sync = true;
    this.group = BlockGroup.payloads;
    this.acceptsUnitPayloads = true;
    this.envEnabled |= Env.space | Env.underwater;
  }
}

/** UnitBlock (base of UnitFactory/Reconstructor). */
export class UnitBlockDef extends PayloadBlockDef {}

/** UnitFactory — plans with item requirements. */
export class UnitFactoryBlock extends UnitBlockDef {
  plans: UnitPlan[] = [];
  regionSuffix = '';
  createSound = 'unitCreate';
  createSoundVolume = 1;

  // Java: UnitFactory.java L136-139 — factories never output items back onto
  // belts (payloads only); unloaders/junctions must not drain them.
  outputsItems(): boolean {
    return false;
  }

  constructor(name: string) {
    super(name);
    this.update = true;
    this.hasPower = true;
    this.hasItems = true;
    this.solid = true;
    this.configurable = true;
    this.clearOnDoubleTap = true;
    this.outputsPayload = true;
    this.rotate = true;
    this.regionRotated1 = 1;
    this.commandable = true;
    this.ambientSound = 'loopUnitBuilding';
    this.ambientSoundVolume = 0.09;
  }
}

/** Reconstructor — upgrades unit tiers. */
export class ReconstructorBlock extends UnitBlockDef {
  /** [from, to] unit names. */
  upgrades: [string, string][] = [];
  constructTime = 60 * 2;
  regionSuffix = '';
  createSound = 'unitCreate';
  createSoundVolume = 1;
  /** If false, only the output unit's own commands are selectable (Java:
   *  Reconstructor.java L42, v160.8 — false on the 4 Erekir refabricators). */
  showAllCommands = true;
  /** Java: Block.researchCostMultipliers (hoist to Block when block.ts allows). */
  researchCostMultipliers = new Map<Item, number>();

  constructor(name: string) {
    super(name);
    this.regionRotated1 = 1;
    this.regionRotated2 = 2;
    this.commandable = true;
    this.ambientSound = 'loopUnitBuilding';
    this.configurable = true;
  }
}

/** UnitAssembler — assembles tier-5 units from payloads. */
export class UnitAssemblerBlock extends PayloadBlockDef {
  plans: AssemblerUnitPlan[] = [];
  areaSize = 11;
  regionSuffix = '';

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.rotate = true;
    this.rotateDraw = false;
    this.acceptsPayload = true;
    this.hasItems = true;
    this.flags.add(BlockFlag.unitAssembler);
    this.regionRotated1 = 1;
    this.sync = true;
    this.group = BlockGroup.units;
    this.commandable = true;
    this.quickRotate = false;
  }
}

/** UnitAssemblerModule. */
export class UnitAssemblerModuleBlock extends PayloadBlockDef {
  /** Java tier = 1 (UnitAssemblerModule.java L22) — module tier feeds
   *  UnitAssemblerBuild.checkTier's contiguous-tier walk (L367-381). */
  tier = 1;

  constructor(name: string) {
    super(name);
    this.rotate = true;
    this.rotateDraw = false;
    this.acceptsPayload = true;
  }
}

/** RepairTower — erekir unit repair tower. */
export class RepairTowerBlock extends Block {
  range = 80;
  healAmount = 1;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.suppressable = true;
    this.flags.add(BlockFlag.repair);
  }
}

/** RepairTurret — repair point (serpulo). */
export class RepairTurretBlock extends BaseTurretBlock {
  repairRadius = 50;
  repairSpeed = 0.3;
  length = 5;
  beamWidth = 1;
  pulseRadius = 6;
  pulseStroke = 2;
  acceptCoolant = false;
  coolantUse = 0.5;
  coolEffect = 'fuelburn';
  coolantMultiplier = 1;
  powerUse = 0.4;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.flags.add(BlockFlag.repair);
    this.hasPower = true;
    this.outlineIcon = true;
    this.group = BlockGroup.projectors;
    this.envEnabled |= Env.space;
    this.ambientSound = 'beamHeal';
    this.ambientSoundVolume = 1;
  }

  init(): void {
    // Java: RepairTurret.java L85-92. The acceptCoolant ConsumeCoolant booster
    // (repair-turret only) is attached at def time in content/blocks.ts. The
    // CONDITIONAL power consumer draws power ONLY while a repair target is
    // held — `consumePowerCond(powerUse, (RepairPointBuild e) ->
    // e.target != null)`; the condition reads RepairPointBuild.target
    // structurally (no content→world/blocks import). efficiency stays
    // power.status (unpowered repair points no longer repair), and the DB
    // gains the powerUse row via the shared ConsumePower stat display.
    this.consumePowerCond(this.powerUse, (e) => (e as { target?: unknown }).target != null);
    this.updateClipRadius(this.repairRadius + Vars.tilesize);
    super.init();
  }
}

/** UnitCargoLoader. */
export class UnitCargoLoaderBlock extends Block {
  unitType = 'manifold';
  unitBuildTime = 60 * 8;
  polyStroke = 1.8;
  polyRadius = 8;
  polySides = 6;

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.update = true;
    this.hasItems = true;
    this.itemCapacity = 200;
    this.ambientSound = 'loopUnitBuilding';
  }
}

/** UnitCargoUnloadPoint. */
export class UnitCargoUnloadPointBlock extends Block {
  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.hasItems = true;
    this.configurable = true;
    this.saveConfig = true;
    this.clearOnDoubleTap = true;
    this.flags.add(BlockFlag.unitCargoUnloadPoint);
  }
}

/** PayloadConveyor. */
export class PayloadConveyorBlock extends PayloadBlockDef {
  moveTime = 45;
  moveForce = 201;
  payloadLimit = 3;
  pushUnits = true;

  constructor(name: string) {
    super(name);
    this.group = BlockGroup.payloads;
    this.size = 3;
    this.rotate = true;
    this.update = true;
    this.outputsPayload = true;
    this.acceptsUnitPayloads = true;
    this.priority = TargetPriority.transport;
    this.envEnabled |= Env.space | Env.underwater;
    this.sync = true;
    this.underBullets = true;
  }
}

/** PayloadRouter. */
export class PayloadRouterBlock extends PayloadConveyorBlock {
  invert = false;

  constructor(name: string) {
    super(name);
    this.outputsPayload = true;
    this.outputFacing = false;
    this.configurable = true;
    this.clearOnDoubleTap = true;
  }
}

/** PayloadMassDriver. */
export class PayloadMassDriverBlock extends PayloadBlockDef {
  range = 100;
  rotateSpeed = 5;
  length = 89 / 8;
  knockback = 5;
  reload = 30;
  chargeTime = 100;
  maxPayloadSize = 3;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.configurable = true;
    this.hasPower = true;
    this.outlineIcon = true;
    this.sync = true;
    this.rotate = true;
    this.outputsPayload = true;
    this.group = BlockGroup.units;
    this.regionRotated1 = 1;
  }
}

/** PayloadDeconstructor. */
export class PayloadDeconstructorBlock extends PayloadBlockDef {
  maxPayloadSize = 4;
  deconstructSpeed = 2.5;
  dumpRate = 4;
  /** Any payload with build requirements equalling or exceeding this value
   *  is accepted regardless (Java: PayloadDeconstructor.java L24, v160.8). */
  itemBuffer = 0;

  constructor(name: string) {
    super(name);
    this.outputsPayload = false;
    this.acceptsPayload = true;
    this.update = true;
    this.rotate = false;
    this.solid = true;
    this.size = 5;
    this.payloadSpeed = 1;
    this.clipSize = 120;
    this.hasItems = true;
  }
}

/** BlockProducer (base of Constructor). */
export class BlockProducerBlock extends PayloadBlockDef {
  buildSpeed = 0.4;
  minBlockSize = 1;
  maxBlockSize = 2;

  constructor(name: string) {
    super(name);
    this.size = 3;
    this.update = true;
    this.outputsPayload = true;
    this.hasItems = true;
    this.solid = true;
    this.hasPower = true;
    this.acceptsUnitPayloads = false;
    this.rotate = true;
    this.regionRotated1 = 1;
  }
}

/** Constructor — builds small blocks as payloads. */
export class ConstructorBlockDef extends BlockProducerBlock {
  filter: string[] = [];

  constructor(name: string) {
    super(name);
    this.size = 3;
    this.configurable = true;
    this.clearOnDoubleTap = true;
  }
}

/** PayloadLoader. */
export class PayloadLoaderBlock extends PayloadBlockDef {
  loadPowerDynamic = true;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.hasLiquids = true;
    this.hasPower = true;
    this.itemCapacity = 100;
    this.liquidCapacity = 100;
    this.update = true;
    this.outputsPayload = true;
    this.size = 3;
    this.rotate = true;
  }
}

/** PayloadUnloader. */
export class PayloadUnloaderBlock extends PayloadBlockDef {
  loadPowerDynamic = true;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.hasLiquids = true;
    this.hasPower = true;
    this.itemCapacity = 100;
    this.liquidCapacity = 100;
    this.update = true;
    this.outputsPayload = true;
    this.size = 3;
    this.rotate = true;
    this.outputsPower = true;
    this.consumesPower = true;
    this.outputsLiquid = true;
    this.loadPowerDynamic = false;
    this.canOverdrive = false;
  }

  /** Java PayloadUnloader.rotatedOutput (PayloadUnloader.java L27-30) —
   *  false despite rotate=true; conveyor blend bits key off this. */
  rotatedOutput(_x: number, _y: number): boolean {
    return false;
  }
}

/** PayloadSource (sandbox). */
export class PayloadSourceBlock extends PayloadBlockDef {
  constructor(name: string) {
    super(name);
    this.size = 3;
    this.update = true;
    this.outputsPayload = true;
    this.hasPower = false;
    this.rotate = true;
    this.configurable = true;
    this.selectionRows = 8;
    this.selectionColumns = 8;
    this.clipSize = 120;
    this.noUpdateDisabled = true;
    this.clearOnDoubleTap = true;
    this.regionRotated1 = 1;
    this.acceptsUnitPayloads = false;
    this.commandable = true;
  }
}

/** PayloadVoid (sandbox). */
export class PayloadVoidBlock extends PayloadBlockDef {
  constructor(name: string) {
    super(name);
    this.outputsPayload = false;
    this.acceptsPayload = true;
    this.update = true;
    this.rotate = false;
    this.size = 3;
    this.payloadSpeed = 1.2;
    this.clipSize = 120;
  }
}

// ===========================================================================
// storage (mindustry.world.blocks.storage)
// ===========================================================================

/** StorageBlock — container/vault. */
export class StorageBlock extends Block {
  coreMerge = true;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.solid = true;
    this.update = false;
    this.sync = true;
    this.destructible = true;
    this.separateItemCapacity = true;
    this.group = BlockGroup.transportation;
    this.flags.add(BlockFlag.storage);
    this.allowResupply = true;
    this.envEnabled = Env.any;
    this.drawCached = true;
    this.drawDynamic = false;
  }
}

/** CoreBlock. */
export class CoreBlockDef extends StorageBlock {
  thrusterLength = 14 / 4;
  thrusterOffset = 0;
  allowSpawn = true;
  incinerateNonBuildable = false;
  /** unit content name (units wave resolves). */
  unitType = 'alpha';
  landDuration = 160;
  isFirstTier = false;
  requiresCoreZone = false;
  researchCostMultipliers = new Map<Item, number>();

  constructor(name: string) {
    super(name);
    this.solid = true;
    this.update = true;
    this.hasItems = true;
    this.alwaysAllowDeposit = true;
    this.priority = TargetPriority.core;
    this.flags.add(BlockFlag.core);
    this.unitCapModifier = 10;
    this.sync = false; // core items are synced elsewhere
    this.drawDisabled = false;
    this.canOverdrive = false;
    this.commandable = true;
  }

  init(): void {
    // Java: CoreBlock.java L154-161 — "assign to update clipSize internally":
    // lightRadius is (re)assigned from size, the core fog reveal is
    // lightRadius/8*3 + 13 tiles (bastion size 3 → 90/8*3 truncated = 33 +13
    // = 46), and cores emit light. Runs BEFORE super.init() so Block.init's
    // hasFogRadius flag check (>0) and lightClipSize (lightRadius*2) see the
    // final values. (Constructor's fogRadius stays the Block default -1.)
    this.lightRadius = 30 + 20 * this.size;
    this.fogRadius = Math.max(this.fogRadius, Math.trunc(this.lightRadius / 8 * 3) + 13);
    this.emitLight = true;
    super.init();
  }
}

// ===========================================================================
// logic (mindustry.world.blocks.logic)
// ===========================================================================

/** LogicBlock. */
export class LogicBlockDef extends Block {
  maxInstructionScale = 5;
  instructionsPerTick = 1;
  maxInstructionsPerTick = 40;
  range = 8 * 10;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.configurable = true;
    this.group = BlockGroup.logic;
    this.schematicPriority = 5;
    this.ignoreResizeConfig = true;
    this.drawCached = true;
    this.drawDynamic = false;
    // universal, no real requirements
    this.envEnabled = Env.any;
  }
}

/** MemoryBlock. */
export class MemoryBlockDef extends Block {
  memoryCapacity = 32;

  constructor(name: string) {
    super(name);
    this.destructible = true;
    this.solid = true;
    this.group = BlockGroup.logic;
    this.drawDisabled = false;
    this.envEnabled = Env.any;
    this.canOverdrive = false;
  }
}

/** MessageBlock. */
export class MessageBlockDef extends Block {
  maxTextLength = 400;
  maxNewlines = 24;

  constructor(name: string) {
    super(name);
    this.configurable = true;
    this.solid = true;
    this.destructible = true;
    this.group = BlockGroup.logic;
    this.drawDisabled = false;
    this.envEnabled = Env.any;
  }
}

/** SwitchBlock. */
export class SwitchBlockDef extends Block {
  clickSound = 'click';

  constructor(name: string) {
    super(name);
    this.configurable = true;
    this.update = true;
    this.drawDisabled = false;
    this.autoResetEnabled = false;
    this.configureSound = 'none';
    this.group = BlockGroup.logic;
    this.envEnabled = Env.any;
  }
}

/** LogicDisplay. */
export class LogicDisplayBlock extends Block {
  maxSides = 25;
  displaySize = 64;
  scaleFactor = 1;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.canOverdrive = false;
    this.group = BlockGroup.logic;
    this.drawDisabled = false;
    this.envEnabled = Env.any;
  }
}

/** TileableLogicDisplay. */
export class TileableLogicDisplayBlock extends LogicDisplayBlock {
  constructor(name: string) {
    super(name);
    this.displaySize = 32;
    this.allowRectanglePlacement = true;
  }
}

/** CanvasBlock. */
export class CanvasBlockDef extends Block {
  padding = 0;
  canvasSize = 8;
  /** large-canvas palette hex strings (setPaletteFromString). */
  palette: string[] = [];

  constructor(name: string) {
    super(name);
    this.configurable = true;
    this.destructible = true;
    this.canOverdrive = false;
    this.solid = true;
  }
}

// ===========================================================================
// campaign (mindustry.world.blocks.campaign)
// ===========================================================================

/** LaunchPad. */
export class LaunchPadBlock extends Block {
  launchTime = 1;
  acceptMultipleItems = false;
  drawLiquid: Liquid | null = null;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.solid = true;
    this.update = true;
    this.configurable = true;
    this.flags.add(BlockFlag.launchPad);
  }
}

/** LandingPad. */
export class LandingPadBlock extends Block {
  arrivalDuration = 150;
  cooldownTime = 150;
  consumeLiquidAmount = 100;
  coolingEffect = 'none';
  coolingEffectChance = 0.2;
  /** Java field `consumeLiquid` — renamed: collides with Block.consumeLiquid(). */
  consumeLiquidType: Liquid | null = null;

  constructor(name: string) {
    super(name);
    this.hasItems = true;
    this.hasLiquids = true;
    this.solid = true;
    this.update = true;
    this.configurable = true;
    this.acceptsItems = false;
    this.canOverdrive = false;
    this.emitLight = true;
    this.lightRadius = 90;
  }
}

/** Accelerator — interplanetary accelerator. */
export class AcceleratorBlock extends Block {
  launchBlock = 'core-nucleus';
  launchDuration = 120;
  chargeDuration = 220;
  buildDuration = 120;
  chargeRings = 4;
  launchLightning = 20;
  lightningDamage = 40;
  powerBufferRequirement = 0;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.solid = true;
    this.hasItems = true;
    this.hasPower = true;
    this.itemCapacity = 8000;
    this.configurable = true;
    this.emitLight = true;
    this.lightRadius = 70;
  }
}

// ===========================================================================
// legacy (mindustry.world.blocks.legacy)
// ===========================================================================

/** LegacyBlock — removed v6 blocks kept for save compat. */
export class LegacyBlockDef extends Block {
  constructor(name: string) {
    super(name);
    this.inEditor = false;
  }
}

/** LegacyMechPad. */
export class LegacyMechPadBlock extends LegacyBlockDef {
  constructor(name: string) {
    super(name);
    this.update = true;
    this.hasPower = true;
  }
}

/** LegacyUnitFactory. */
export class LegacyUnitFactoryBlock extends LegacyBlockDef {
  replacement: Block | null = null;

  constructor(name: string) {
    super(name);
    this.update = true;
    this.hasPower = true;
    this.hasItems = true;
    this.solid = false;
  }
}

/** LegacyCommandCenter. */
export class LegacyCommandCenterBlock extends LegacyBlockDef {
  constructor(name: string) {
    super(name);
    this.update = true;
  }
}

// ===========================================================================
// re-exports for blocks.ts convenience (consume builder helpers are methods
// on Block itself; these are only the type imports used there)
// ===========================================================================

export {
  Block,
  BlockFlag,
  BlockGroup,
  BuildVisibility,
  CacheLayer,
  Category,
  Consume,
  ConsumeItems,
  ConsumeLiquid,
  ConsumeLiquidBase,
  ConsumePower,
  Env,
};
