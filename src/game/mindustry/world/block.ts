/**
 * Block — port of mindustry.world.Block (v159.7) plus the world/meta enums
 * it references: Category (mindustry.type.Category), BuildVisibility,
 * BlockFlag, BlockGroup, Env, BlockStatus, CacheLayer, BuildingCacheLayer,
 * TargetPriority, Stat/StatCat, Attribute, and the consumers
 * (world/consumers/{Consume, ConsumeItems, ConsumePower, ConsumeLiquid(Base)}).
 *
 * Java field defaults are reproduced 1:1 (read from Block.java). Systems not
 * yet ported are represented by no-op hooks / null defaults and marked TODO:
 * - Sounds/Effects are string names (audio/entities waves),
 * - TextureRegions are region-name strings; `region()` returns `this.name`
 *   and `icon()` returns `block-${name}-full` (the composed full icon; see
 *   Block.createIcons), renderer wave fills in variants/team regions,
 * - setStats()/setBars()/config UI tables are omitted (UI wave),
 * - `environmentBuildable()` = isOnPlanet(state.getPlanet()) (W10-A3); the
 *   Block.postInit requirement-item fallback for shownPlanets is not ported
 *   (tree registration via research.ts covers all vanilla tree content).
 */
import { Rect } from '@/game/arc/util/math';
import { Color } from '@/game/arc/graphics/color';
import { Core } from '@/game/core';
import { ContentType, UnlockableContent, content } from '@/game/mindustry/core/content';
import { state, Attributes, Env } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
// W27-C5: MindustryX allUnlocked read-gate (mdtx-domain helper).
import { allUnlockedActive } from '@/game/mods/mdtx/gamerules';
import { Edges } from './tile';
import { world } from './world';
import { Building } from './building';
import type { Tile } from './tile';
import type { Item, Liquid } from '../type/types';
import { ItemStack } from '../type/types';

const tilesize = Vars.tilesize;

// ===========================================================================
// mindustry.type.Category — order matters (place menu + save data)
// ===========================================================================

export enum Category {
  /** Offensive turrets. */
  turret,
  /** Blocks that produce raw resources, such as drills. */
  production,
  /** Blocks that move items around. */
  distribution,
  /** Blocks that move liquids around. */
  liquid,
  /** Blocks that generate or transport power. */
  power,
  /** Walls and other defensive structures. */
  defense,
  /** Blocks that craft things. */
  crafting,
  /** Blocks that create units. */
  units,
  /** Things for storage or passive effects. */
  effect,
  /** Blocks related to logic. */
  logic,
}

export const CategoryAll: Category[] = Object.values(Category).filter((v): v is Category => typeof v === 'number');

// ===========================================================================
// mindustry.world.meta.BuildVisibility (class with static instances)
// ===========================================================================

export class BuildVisibility {
  public static readonly hidden = new BuildVisibility(() => false);
  public static readonly shown = new BuildVisibility(() => true);
  public static readonly debugOnly = new BuildVisibility(() => false);
  public static readonly editorOnly = new BuildVisibility(() => state.rules.editor);
  public static readonly coreZoneOnly = new BuildVisibility(() => content.getByName(ContentType.block, 'core-zone') != null || !state.isGame);
  public static readonly worldProcessorOnly = new BuildVisibility(() => state.rules.editor || state.rules.allowEditWorldProcessors);
  public static readonly sandboxOnly = new BuildVisibility(() => state.rules.infiniteResources);
  public static readonly campaignOnly = new BuildVisibility(() => state.isCampaign || !state.isGame);
  public static readonly legacyLaunchPadOnly = new BuildVisibility(() => {
    // Java: (state == null || state.isCampaign() && planet.campaignRules.legacyLaunchPads) && Blocks.advancedLaunchPad != null && unlocked
    const pad = content.getByName(ContentType.block, 'advanced-launch-pad');
    return state.isCampaign && pad !== null && (pad as UnlockableContent).unlocked;
  });
  public static readonly notLegacyLaunchPadOnly = new BuildVisibility(
    () => !state.isGame || state.rules.infiniteResources || (state.isCampaign)
  );
  public static readonly lightingOnly = new BuildVisibility(
    () => state.rules.lighting || state.isCampaign || !state.isGame || state.rules.infiniteResources
  );
  public static readonly fogOnly = new BuildVisibility(
    () => state.rules.fog || state.rules.editor || !state.isGame
  );

  public static readonly all: BuildVisibility[] = [
    BuildVisibility.hidden, BuildVisibility.shown, BuildVisibility.debugOnly, BuildVisibility.editorOnly,
    BuildVisibility.coreZoneOnly, BuildVisibility.worldProcessorOnly, BuildVisibility.sandboxOnly,
    BuildVisibility.campaignOnly, BuildVisibility.legacyLaunchPadOnly, BuildVisibility.notLegacyLaunchPadOnly,
    BuildVisibility.lightingOnly, BuildVisibility.fogOnly,
  ];

  constructor(private readonly visible: () => boolean) {}

  visibleNow(): boolean {
    return this.visible();
  }
}

// ===========================================================================
// mindustry.world.meta.BlockFlag
// ===========================================================================

/** Stores special flags of blocks for easy querying. */
export enum BlockFlag {
  /** Enemy core; primary target for all units. */
  core,
  /** Vault/container/etc */
  storage,
  /** Something that generates power. */
  generator,
  /** Any turret. */
  turret,
  /** A block that transforms resources. */
  factory,
  /** Repair point. */
  repair,
  /** Block that stores power for resupply. */
  battery,
  /** Any reactor block. */
  reactor,
  /** Blocks that extinguish fires. */
  extinguisher,
  /** Is a drill. */
  drill,
  /** Force projector block. */
  shield,

  // special, internal identifiers
  launchPad,
  unitCargoUnloadPoint,
  unitAssembler,
  hasFogRadius,
  steamVent,
  blockRepair,
  synced,
}

export const BlockFlagAll: BlockFlag[] = Object.values(BlockFlag).filter((v): v is BlockFlag => typeof v === 'number');

/** Values for logic only. Filters out some internal flags. */
export const BlockFlagAllLogic: BlockFlag[] = [
  BlockFlag.core, BlockFlag.storage, BlockFlag.generator, BlockFlag.turret, BlockFlag.factory,
  BlockFlag.repair, BlockFlag.battery, BlockFlag.reactor, BlockFlag.drill, BlockFlag.shield,
];

// ===========================================================================
// mindustry.world.meta.BlockGroup
// ===========================================================================

export enum BlockGroup {
  none,
  walls,
  projectors,
  turrets,
  transportation,
  power,
  liquids,
  drills,
  units,
  logic,
  payloads,
  heat,
}

/** if true, any block in this group replaces any other block in the group. */
export const BlockGroupAnyReplace: Set<BlockGroup> = new Set([
  BlockGroup.walls, BlockGroup.projectors, BlockGroup.turrets, BlockGroup.transportation,
  BlockGroup.liquids, BlockGroup.logic, BlockGroup.payloads, BlockGroup.heat,
]);

// ===========================================================================
// mindustry.world.meta.Env — owned by core/state.ts (bit flags); re-exported
// here for block-code convenience.
// ===========================================================================

export { Env };

// ===========================================================================
// mindustry.world.meta.BlockStatus
// ===========================================================================

export enum BlockStatus {
  active,
  noOutput,
  noInput,
  logicDisable,
  inactiveUnitFactory,
  inactive,
}

/** BlockStatus colors (Java constructor args: active 5ce677, noOutput orange,
 * noInput Pal.remove e55454, logicDisable 8a73c6, lightGray x2). */
export const BlockStatusColors: Record<BlockStatus, Color> = {
  [BlockStatus.active]: new Color().setHex('5ce677'),
  [BlockStatus.noOutput]: Color.orange.cpy(),
  [BlockStatus.noInput]: new Color().setHex('e55454'), // Pal.remove (Pal.java L86)
  [BlockStatus.logicDisable]: new Color().setHex('8a73c6'),
  [BlockStatus.inactiveUnitFactory]: Color.lightGray.cpy(),
  [BlockStatus.inactive]: Color.lightGray.cpy(),
};

// ===========================================================================
// mindustry.graphics.CacheLayer / BuildingCacheLayer (enums)
// ===========================================================================

export enum CacheLayer {
  water, mud, cryofluid, tar, slag, arkycite,
  space, normal, walls,
}

export enum BuildingCacheLayer {
  under,
  normal,
}

// ===========================================================================
// mindustry.entities.TargetPriority
// ===========================================================================

/** Higher priority blocks will always get targeted over those of lower priority, regardless of distance. */
export const TargetPriority = {
  /** nobody cares about walls */
  wall: -3,
  /** anything that has underBullets gets this priority */
  under: -2,
  /** transport infrastructure isn't as important as factories */
  transport: -1,
  /** most blocks */
  base: 0,
  /** turrets deal damage so they are more important */
  turret: 1,
  /** core is always the most important thing to destroy */
  core: 2,
} as const;

// ===========================================================================
// mindustry.world.meta.Stat / StatCat (names used in block stat display)
// ===========================================================================

/** A specific category for a stat. */
export class StatCat {
  public static readonly all: StatCat[] = [];

  public static readonly general = new StatCat('general');
  public static readonly power = new StatCat('power');
  public static readonly liquids = new StatCat('liquids');
  public static readonly items = new StatCat('items');
  public static readonly crafting = new StatCat('crafting');
  public static readonly function = new StatCat('function');
  public static readonly optional = new StatCat('optional');

  public readonly id: number;

  constructor(public readonly name: string) {
    this.id = StatCat.all.length;
    StatCat.all.push(this);
  }

  compareTo(o: StatCat): number {
    return this.id - o.id;
  }

  toString(): string {
    return this.name;
  }
}

/** Describes one type of stat for content. */
export class Stat {
  public static readonly all: Stat[] = [];

  public static readonly health = new Stat('health');
  public static readonly armor = new Stat('armor');
  public static readonly size = new Stat('size');
  public static readonly displaySize = new Stat('displaySize');
  public static readonly buildTime = new Stat('buildTime');
  public static readonly buildCost = new Stat('buildCost');
  public static readonly memoryCapacity = new Stat('memoryCapacity');
  public static readonly explosiveness = new Stat('explosiveness');
  public static readonly flammability = new Stat('flammability');
  public static readonly radioactivity = new Stat('radioactivity');
  public static readonly charge = new Stat('charge');
  public static readonly heatCapacity = new Stat('heatCapacity');
  public static readonly viscosity = new Stat('viscosity');
  public static readonly temperature = new Stat('temperature');
  public static readonly flying = new Stat('flying');
  public static readonly speed = new Stat('speed');
  public static readonly buildSpeed = new Stat('buildSpeed');
  public static readonly mineSpeed = new Stat('mineSpeed');
  public static readonly mineTier = new Stat('mineTier');
  public static readonly payloadCapacity = new Stat('payloadCapacity');
  public static readonly baseDeflectChance = new Stat('baseDeflectChance');
  public static readonly lightningChance = new Stat('lightningChance');
  public static readonly lightningDamage = new Stat('lightningDamage');
  public static readonly abilities = new Stat('abilities');
  public static readonly canBoost = new Stat('canBoost');
  public static readonly boostingSpeed = new Stat('boostingspeed');
  public static readonly maxUnits = new Stat('maxUnits');

  public static readonly damageMultiplier = new Stat('damageMultiplier');
  public static readonly healthMultiplier = new Stat('healthMultiplier');
  public static readonly speedMultiplier = new Stat('speedMultiplier');
  public static readonly reloadMultiplier = new Stat('reloadMultiplier');
  public static readonly buildSpeedMultiplier = new Stat('buildSpeedMultiplier');
  public static readonly reactive = new Stat('reactive');
  public static readonly healing = new Stat('healing');
  public static readonly immunities = new Stat('immunities');

  public static readonly itemCapacity = new Stat('itemCapacity', StatCat.items);
  public static readonly itemsMoved = new Stat('itemsMoved', StatCat.items);
  public static readonly launchTime = new Stat('launchTime', StatCat.items);
  public static readonly maxConsecutive = new Stat('maxConsecutive', StatCat.items);

  public static readonly liquidCapacity = new Stat('liquidCapacity', StatCat.liquids);

  public static readonly powerCapacity = new Stat('powerCapacity', StatCat.power);
  public static readonly powerUse = new Stat('powerUse', StatCat.power);
  public static readonly powerDamage = new Stat('powerDamage', StatCat.power);
  public static readonly powerRange = new Stat('powerRange', StatCat.power);
  public static readonly powerConnections = new Stat('powerConnections', StatCat.power);
  public static readonly basePowerGeneration = new Stat('basePowerGeneration', StatCat.power);
  public static readonly warmupTime = new Stat('warmupTime', StatCat.power);

  public static readonly tiles = new Stat('tiles', StatCat.crafting);
  public static readonly input = new Stat('input', StatCat.crafting);
  public static readonly output = new Stat('output', StatCat.crafting);
  public static readonly productionTime = new Stat('productionTime', StatCat.crafting);
  public static readonly maxEfficiency = new Stat('maxEfficiency', StatCat.crafting);
  public static readonly drillTier = new Stat('drillTier', StatCat.crafting);
  public static readonly drillSpeed = new Stat('drillSpeed', StatCat.crafting);
  public static readonly linkRange = new Stat('linkRange', StatCat.crafting);
  public static readonly instructions = new Stat('instructions', StatCat.crafting);

  public static readonly weapons = new Stat('weapons', StatCat.function);
  public static readonly bullet = new Stat('bullet', StatCat.function);

  public static readonly speedIncrease = new Stat('speedIncrease', StatCat.function);
  public static readonly repairTime = new Stat('repairTime', StatCat.function);
  public static readonly repairSpeed = new Stat('repairSpeed', StatCat.function);
  public static readonly range = new Stat('range', StatCat.function);
  public static readonly shootRange = new Stat('shootRange', StatCat.function);
  public static readonly inaccuracy = new Stat('inaccuracy', StatCat.function);
  public static readonly shots = new Stat('shots', StatCat.function);
  public static readonly reload = new Stat('reload', StatCat.function);
  public static readonly crushDamage = new Stat('crushDamage', StatCat.function);
  public static readonly legSplashDamage = new Stat('legSplashDamage', StatCat.function);
  public static readonly targetsAir = new Stat('targetsAir', StatCat.function);
  public static readonly targetsGround = new Stat('targetsGround', StatCat.function);
  public static readonly damage = new Stat('damage', StatCat.function);
  public static readonly frequency = new Stat('frequency', StatCat.function);
  public static readonly ammo = new Stat('ammo', StatCat.function);
  public static readonly ammoCapacity = new Stat('ammoCapacity', StatCat.function);
  public static readonly ammoUse = new Stat('ammoUse', StatCat.function);
  public static readonly shieldHealth = new Stat('shieldHealth', StatCat.function);
  public static readonly cooldownTime = new Stat('cooldownTime', StatCat.function);
  public static readonly regenerationRate = new Stat('regenerationRate', StatCat.function);
  public static readonly activationTime = new Stat('activationTime', StatCat.function);
  public static readonly moduleTier = new Stat('moduletier', StatCat.function);
  public static readonly unitType = new Stat('unittype', StatCat.function);
  public static readonly receiveRate = new Stat('receiveRate', StatCat.function);

  public static readonly booster = new Stat('booster', StatCat.optional);
  public static readonly boostEffect = new Stat('boostEffect', StatCat.optional);
  public static readonly affinities = new Stat('affinities', StatCat.optional);
  public static readonly opposites = new Stat('opposites', StatCat.optional);

  public readonly id: number;

  constructor(public readonly name: string, public readonly category: StatCat = StatCat.general) {
    this.id = Stat.all.length;
    Stat.all.push(this);
  }

  compareTo(o: Stat): number {
    return this.category.compareTo(o.category) * 100 + (this.id - o.id);
  }

  toString(): string {
    return this.name;
  }
}

// ===========================================================================
// mindustry.world.meta.Attribute — attribute KEYS are plain strings in this
// port ('heat', 'light', ...; see core/state.ts AttributeNames), matching the
// JSON-serializable Attributes container used by Rules. Vanilla keys:
// ===========================================================================

export const Attribute = {
  heat: 'heat',
  spores: 'spores',
  water: 'water',
  oil: 'oil',
  light: 'light',
  sand: 'sand',
  steam: 'steam',
} as const;

export type AttributeKey = string;

// ===========================================================================
// world/consumers — Consume system
// ===========================================================================

/** An abstract class that defines a type of resource that a block can consume. */
export abstract class Consume {
  /** If true, this consumer will not influence consumer validity. */
  public optional = false;
  /** If true, this consumer will be displayed as a boost input. */
  public booster = false;
  /** If false, this consumer will still be checked, but it will need to be updated manually. */
  public update = true;
  /**
   * Java anonymous Consume subclasses sometimes override display(Stats) EMPTY
   * — the turret ammo filters (LiquidTurret.java L53-55,
   * ContinuousLiquidTurret.java L50-52) list their liquids via Stat.ammo
   * instead, so no input row is shown. Consulted by the DB consumer stat
   * walk (dialogs-info consumerDisplay).
   */
  public noStatDisplay = false;
  /** Multiplier for costs. Does not work for power consumers. */
  public multiplier: (b: Building) => number = () => 1;

  /** Apply extra filters to a block. */
  apply(block: Block): void {}

  optional2(optional: boolean, boost: boolean): this {
    this.optional = optional;
    this.booster = boost;
    return this;
  }

  /** Java: optional(true, true). (Renamed because `optional` is a field.) */
  boost(): this {
    return this.optional2(true, true);
  }

  setUpdate(update: boolean): this {
    this.update = update;
    return this;
  }

  /** @return if true, this consumer will be ignored in the consumer list. */
  ignore(): boolean {
    return false;
  }

  /** Called when a consumption is triggered manually. */
  trigger(build: Building): void {}

  /**
   * Per-frame consumer update (Java: `update(Building)` — renamed: `update` is
   * the boolean field).
   */
  updateConsumer(build: Building): void {}

  /** [0, 1] efficiency multiplier based on input. 0 if invalid; fraction if partially met. */
  efficiency(build: Building): number {
    return 1;
  }

  /** multiplier for efficiency - can be above 1. Does not influence base efficiency. */
  efficiencyMultiplier(build: Building): number {
    return 1;
  }
}

export class ConsumeItems extends Consume {
  constructor(public items: ItemStack[]) {
    super();
  }

  apply(block: Block): void {
    block.hasItems = true;
    block.acceptsItems = true;
    for (const stack of this.items) {
      block.itemFilter[stack.item.id] = true;
    }
  }

  trigger(build: Building): void {
    for (const stack of this.items) {
      build.items!.remove(stack.item, Math.round(stack.amount * this.multiplier(build)));
    }
  }

  efficiency(build: Building): number {
    return build.consumeTriggerValid() || build.items!.hasStacksScaled(this.items, this.multiplier(build)) ? 1 : 0;
  }
}

/** Consumer class for blocks which consume power while connected to a power graph. */
export class ConsumePower extends Consume {
  /** The maximum amount of power which can be processed per tick. */
  public usage: number;
  /** The maximum power capacity in power units. */
  public capacity: number;
  /** True if the module can store power. */
  public buffered: boolean;

  constructor(usage: number, capacity: number, buffered: boolean) {
    super();
    this.usage = usage;
    this.capacity = capacity;
    this.buffered = buffered;
  }

  apply(block: Block): void {
    block.hasPower = true;
    block.consPower = this;
  }

  ignore(): boolean {
    return this.buffered;
  }

  efficiency(build: Building): number {
    return build.power!.status;
  }

  /**
   * Retrieves the amount of power which is requested for the given block.
   * @return The amount of power which is requested per tick.
   */
  requestedPower(entity: Building): number {
    return this.buffered
      ? (1 - entity.power!.status) * this.capacity
      : this.usage * (entity.shouldConsume() ? 1 : 0);
  }
}

/**
 * Java: world/consumers/ConsumePowerCondition.java — "A power consumer that
 * only activates sometimes." Inherits ConsumePower(usage, 0, false): its
 * efficiency is still `build.power.status` and its stat display is still the
 * powerUse row; only requestedPower is condition-gated (0 while inactive, so
 * the power graph draws nothing). Sole vanilla user: RepairTurret
 * (consumePowerCond(powerUse, e -> e.target != null)).
 */
export class ConsumePowerCondition extends ConsumePower {
  constructor(usage: number, private readonly consumeCond: (build: Building) => boolean) {
    super(usage, 0, false);
  }

  requestedPower(entity: Building): number {
    return this.consumeCond(entity) ? this.usage : 0;
  }
}

export abstract class ConsumeLiquidBase extends Consume {
  /** amount used per frame */
  public amount: number;

  constructor(amount: number) {
    super();
    this.amount = amount;
  }

  apply(block: Block): void {
    block.hasLiquids = true;
  }

  abstract consumes(liquid: Liquid): boolean;
}

export class ConsumeLiquid extends ConsumeLiquidBase {
  constructor(public liquid: Liquid, amount: number) {
    super(amount);
  }

  apply(block: Block): void {
    super.apply(block);
    block.liquidFilter[this.liquid.id] = true;
  }

  updateConsumer(build: Building): void {
    build.liquids!.remove(this.liquid, this.amount * build.edelta() * this.multiplier(build));
  }

  efficiency(build: Building): number {
    const ed = build.edelta() * build.efficiencyScale();
    if (ed <= 0.00000001) return 0;
    // there can be more liquid than necessary, so cap at 1
    return Math.min(build.liquids!.get(this.liquid) / (this.amount * ed * this.multiplier(build)), 1);
  }

  consumes(liquid: Liquid): boolean {
    return liquid === this.liquid;
  }
}

// ===========================================================================
// Block
// ===========================================================================

export class Block extends UnlockableContent {
  // ------------- modules -------------
  /** If true, buildings have an ItemModule. */
  hasItems = false;
  /** If true, buildings have a LiquidModule. */
  hasLiquids = false;
  /** If true, buildings have a PowerModule. */
  hasPower = false;
  /** Flag for determining whether this block outputs liquid somewhere; used for connections. */
  outputsLiquid = false;
  /** Used by certain power blocks (nodes) to flag as non-consuming of power. True by default, even if this block has no power. */
  consumesPower = true;
  /** If true, this block is a generator that can produce power. */
  outputsPower = false;
  /** If false, power nodes cannot connect to this block. */
  connectedPower = true;
  /** If true, this block can conduct power like a cable. */
  conductivePower = false;
  /** If true, this block can output payloads; affects blending. */
  outputsPayload = false;
  /** If true, this block can input payloads; affects unit payload enter behavior. */
  acceptsUnitPayloads = false;
  /** If true, payloads will attempt to move into this block. */
  acceptsPayload = false;
  /** Visual flag used for blending of certain transportation blocks. */
  acceptsItems = false;
  /** If true, this block won't be affected by the onlyDepositCore rule. */
  alwaysAllowDeposit = false;
  /** Cooldown, in seconds, applied to player item depositing. -1 = none. */
  depositCooldown = -1;
  /** If true, all item capacities of this block are separate instead of pooled as one number. */
  separateItemCapacity = false;
  /** maximum items this block can carry (usually per-type of item). */
  itemCapacity = 10;
  /** maximum total liquids this block can carry if hasLiquids = true. -1 = auto. */
  liquidCapacity = -1;
  /** higher numbers increase liquid output speed. */
  liquidPressure = 1;
  /** If true, this block outputs to its facing direction, when applicable. */
  outputFacing = true;
  /** if true, this block does not accept input from the sides (armored conveyors). */
  noSideBlend = false;
  /** whether to display flow rate. */
  displayFlow = true;
  /** whether this block is visible in the editor. */
  inEditor = true;
  /** if true, buildEditorConfig is called for configuring this block in the editor. */
  editorConfigurable = false;
  /** the last configuration value applied to this block. */
  lastConfig: unknown = null;
  /** whether to save the last config and apply it to newly placed blocks. */
  saveConfig = false;
  /** whether to allow copying the config through middle click. */
  copyConfig = true;
  /** if true, double-tapping this configurable block clears configuration. */
  clearOnDoubleTap = false;

  // ------------- state flags -------------
  /** whether this block has a tile entity that updates. */
  update = false;
  /** whether this block has health and can be destroyed. note that setting this to false does nothing if update = true! */
  destructible = false;
  /** whether unloaders work on this block. */
  unloadable = true;
  /** if true, this block acts a duct and will connect to armored ducts from the side. */
  isDuct = false;
  /** whether units can resupply by taking items from this block. */
  allowResupply = false;
  /** whether this is solid. */
  solid = false;
  /** whether this block CAN be solid. */
  solidifes = false;
  /** if true, this counts as a non-solid block to this team. */
  teamPassable = false;
  /** if true, this block cannot be hit by bullets unless explicitly targeted. */
  underBullets = false;

  // ------------- rotation -------------
  /** whether this is rotatable. */
  rotate = false;
  /** if rotate is true and this is false, the region won't rotate when drawing. */
  rotateDraw = true;
  /** if rotate is true and this is false, the region won't rotate when drawing in the editor. */
  rotateDrawEditor = true;
  /** visual rotation offset used in broken plan rendering. */
  visualRotationOffset = 0;
  /** if rotate = false and this is true, rotation will be locked at 0 when placing (default). */
  lockRotation = true;
  /** if true, this block won't face the line drag direction. */
  ignoreLineRotation = false;
  /** if true, schematic flips with this block are inverted. */
  invertFlip = false;
  /** number of different variant regions to use. */
  variants = 0;
  /** whether to draw a rotation arrow. */
  drawArrow = true;
  /** whether to draw the team corner by default. */
  drawTeamOverlay = true;
  /** for static blocks only: if true, tile data() is saved in world data. */
  saveData = false;
  /** whether you can break this with rightclick. */
  breakable = false;
  /** if true, this block will be broken by certain units stepping/moving over it. */
  unitMoveBreakable = false;
  /** whether to add this block to broken blocks. */
  rebuildable = true;
  /** if true, this logic-related block can only be used with privileged processors. */
  privileged = false;
  /** whether this block can only be placed on water. */
  requiresWater = false;
  /** whether this block can be placed on any liquids, anywhere. */
  placeableLiquid = false;
  /** whether this block can be placed directly by the player via PlacementFragment. */
  placeablePlayer = true;
  /** whether this floor can be placed on. (floors) */
  placeableOn = true;
  /**
   * Planets this block is shown/buildable on (Java UnlockableContent.shownPlanets,
   * ctype/UnlockableContent.java L57). Populated from the tech trees at init
   * (Java Planet.init → techTree.addPlanet(this), type/Planet.java L456-459);
   * empty = buildable on every planet (sandbox/hidden content not in any tree).
   */
  readonly shownPlanets = new Set<string>();
  /** whether this block has insulating properties. */
  insulated = false;
  /** whether the sprite is a full square. */
  squareSprite = true;
  /** whether this block absorbs laser attacks. */
  absorbLasers = false;
  /** if false, the status is never drawn. */
  enableDrawStatus = true;
  /** whether to draw disabled status. */
  drawDisabled = true;
  /** whether to automatically reset enabled status after a logic block has not interacted for a while. */
  autoResetEnabled = true;
  /** if true, the block stops updating when disabled. */
  noUpdateDisabled = false;
  /** if true, this block updates when it's a payload in a unit. */
  updateInUnits = true;
  /** if true, this block updates in payloads in units regardless of the experimental game rule. */
  alwaysUpdateInUnits = false;
  /** if true, this block can be picked up in payloads.
   *  @deprecated (v160.8 Block.java L177-179) — superseded by allowedInPayloads
   *  (same default/semantics; kept because the payloads wave still reads it). */
  canPickup = true;
  /** If false, this block cannot be placed in payloads (v160.8 Block.java L71,
   *  default true — W20R-R7 handover: deprecates canPickup). */
  allowedInPayloads = true;
  /** if false, only incinerable liquids are dropped when deconstructing. */
  deconstructDropAllLiquid = false;
  /** Whether to use this block's color in the minimap. Only used for overlays. */
  useColor = true;

  // ------------- drops / attributes -------------
  /** item that drops from this block, used for drills. */
  itemDrop: Item | null = null;
  /** if true, this block cannot be mined by players. */
  playerUnmineable = false;
  /** Array of affinities to certain things (name-keyed, like Rules attributes). */
  attributes = new Attributes();

  // ------------- combat -------------
  /** Health per square tile that this block occupies; multiplied by size * size. Overridden if health is > 0. If <0, the default is 40. */
  scaledHealth = -1;
  /** building health; -1 to use scaledHealth. */
  health = -1;
  /** damage absorption, similar to unit armor. */
  armor = 0;
  /** base block explosiveness. */
  baseExplosiveness = 0;
  /** scaling of explosiveness based on items/liquids. */
  explosivenessScale = 1;
  /** scaling of explosion flammability based on items/liquids. */
  flammabilityScale = 1;
  /** base value for screen shake upon destruction. */
  baseShake = 3;
  /** bullet that this block spawns when destroyed. (bullets wave) */
  destroyBullet: unknown = null;
  /** if true, destroyBullet is spawned on the block's team instead of Derelict. */
  destroyBulletSameTeam = false;
  /** liquid used for lighting. */
  lightLiquid: Liquid | null = null;
  /** whether cracks are drawn when this block is damaged. */
  drawCracks = true;
  /** whether rubble is created when this block is destroyed. */
  createRubble = true;

  // ------------- geometry -------------
  /** whether this block can be placed on edges of liquids. */
  floating = false;
  /** multiblock size. */
  size = 1;
  /** multiblock offset. */
  offset = 0;
  /** offset for iteration (internal use only). */
  sizeOffset = 0;
  /** Clipping size of this block. Should be as large as the block will draw. */
  clipSize = -1;
  /** Clipping size for lights only. */
  lightClipSize = 0;
  /** When placeRangeCheck is enabled, this is the range checked for enemy blocks. */
  placeOverlapRange = 50;
  /** Multiplier of damage dealt to this block by tanks. */
  crushDamageMultiplier = 1;
  /** If true, this block is instantly destroyed by tanks with crushFragile set to true. */
  crushFragile = false;
  /** Max number of timers used. */
  timers = 0;
  /** Cache layer. Only used for 'cached' rendering of blocks (not buildings). */
  cacheLayer: CacheLayer = CacheLayer.normal;
  /** If true, draw() will be called on the building. */
  drawDynamic = true;
  /** If enabled, drawCached() will be called on the building. */
  drawCached = false;
  buildingCacheLayer: BuildingCacheLayer = BuildingCacheLayer.normal;
  /** Special flag; if false, floor will be drawn under this block even if it is cached. */
  fillsTile = true;
  /** If true, this block can be covered by darkness / fog even if synthetic. */
  forceDark = false;
  /** whether this block can be replaced in all cases. */
  alwaysReplace = false;
  /** if false, this block can never be replaced. */
  replaceable = true;
  /** The block group. Unless canReplace is overridden, blocks in the same group can replace each other. */
  group: BlockGroup = BlockGroup.none;
  /** List of block flags. Used for AI indexing. */
  flags: Set<BlockFlag> = new Set();
  /** Targeting priority of this block, as seen by enemies. */
  priority: number = TargetPriority.base;
  /** How much this block affects the unit cap by (needs unitModifier flag). */
  unitCapModifier = 0;

  // ------------- configuration -------------
  /** Whether the block can be tapped and selected to configure. */
  configurable = false;
  /** Sound name played when this block is configured. */
  configureSound: string | null = 'click';
  /** If true, this block does not have pointConfig with a transform called on map resize. */
  ignoreResizeConfig = false;
  /** If true, this building can be selected like a unit when commanding. */
  commandable = false;
  /** If true, the building inventory can be shown with the config. */
  allowConfigInventory = true;
  /** If true, the building inventory will be placed diagonally on the top
   *  right (v160.8 Block.java L271, default false — W20R-R7 handover; consumed
   *  by the ItemBridge family config UI once blocks-def sets it). */
  diagonalConfigInventory = false;
  /** Defines how large selection menus, such as that of sorters, should be. */
  selectionRows = 5;
  selectionColumns = 4;
  /** If true, this block can be configured by logic. */
  logicConfigurable = false;
  /** If true, configuration is delayed when playing the landing block buildup animation. */
  delayLandingConfig = false;
  /** Whether this block consumes touchDown events when tapped. */
  consumesTap = false;
  /** Whether to draw the glow of the liquid for this block, if it has one. */
  drawLiquidLight = true;

  // ------------- environment -------------
  /** Environmental flags that are *all* required for this block to function. 0 = any environment. */
  envRequired = 0;
  /** The environment flags that this block can function in. */
  envEnabled: number = Env.terrestrial;
  /** The environment flags that this block *cannot* function in. */
  envDisabled = 0;
  /** Whether to periodically sync this block across the network. */
  sync = false;
  /** Whether this block uses conveyor-type placement mode. */
  conveyorPlacement = false;
  /** If false, diagonal placement (ctrl) for this block is not allowed. */
  allowDiagonal = true;
  /** Whether to swap the diagonal placement modes. */
  swapDiagonalPlacement = false;
  /** Whether to allow rectangular placement, as opposed to a line. */
  allowRectanglePlacement = false;
  /** Build queue priority in schematics. */
  schematicPriority = 0;

  // ------------- visuals -------------
  /** The color of this block when displayed on the minimap or map preview. Set automatically for most blocks. */
  mapColor = new Color(0, 0, 0, 1);
  /** Whether this block has a minimap color. */
  hasColor = false;
  /** Whether units target this block. */
  targetable = true;
  /** If true, this block attacks and is considered a turret in the indexer. */
  attacks = false;
  /** If true, this block is mending-related and can be suppressed. */
  suppressable = false;
  /** Whether the overdrive core has any effect on this block. */
  canOverdrive = true;
  /** Outlined icon color. */
  outlineColor = new Color().setHex('404049');
  /** Whether any icon region has an outline added. */
  outlineIcon = false;
  /** Outline icon radius. */
  outlineRadius = 4;
  /** Which of the icon regions gets the outline added. Uses last icon if <= 0. */
  outlinedIcon = -1;
  /** Whether this block has a shadow under it. */
  hasShadow = true;
  /** If true, a custom shadow (name-shadow) is drawn under this block. */
  customShadow = false;
  /** Should the sound made when this block is built change in pitch. */
  placePitchChange = true;
  /** Should the sound made when this block is deconstructed change in pitch. */
  breakPitchChange = true;
  /** Sound name made when this block is built (null = Sounds.unset; init assigns by size). */
  placeSound: string | null = null;
  /** Sound name made when this block is deconstructed. */
  breakSound: string | null = null;
  /** Sound name made when this block is destroyed. */
  destroySound: string | null = null;
  /** Volume of destruction sound. */
  destroySoundVolume = 1;
  /** Range of destroy sound pitch. */
  destroyPitchMin = 1;
  destroyPitchMax = 1;
  /** How reflective this block is. */
  albedo = 0;
  /** Environmental passive light color. */
  lightColor = Color.white.cpy();
  /** If true, drawLight() will be called for this block. */
  emitLight = false;
  /** If true, this block obstructs light emitted by other blocks. */
  obstructsLight = true;
  /** Radius of the light emitted by this block. */
  lightRadius = 60;
  /** How much fog this block uncovers, in tiles. <= 0 to disable. */
  fogRadius = -1;
  /** The sound that this block makes while idle. */
  ambientSound: string | null = null;
  /** Idle sound base volume. */
  ambientSoundVolume = 0.05;

  // ------------- build requirements -------------
  /** Cost of constructing this block. */
  requirements: ItemStack[] = [];
  /** Category in place menu. */
  category: Category = Category.distribution;
  /** Time to build this block in ticks. If this value is <0, it is calculated dynamically. */
  buildTime = -1;
  /** Whether this block is visible and can currently be built. */
  buildVisibility: BuildVisibility = BuildVisibility.hidden;
  /** Multiplier for speed of building this block. */
  buildCostMultiplier = 1;
  /** Build completion at which deconstruction finishes. */
  deconstructThreshold = 0;
  /** If true, this block deconstructs immediately (no refund). */
  instantDeconstruct = false;
  /** If true, this block constructs immediately (no requirements, no configs). */
  instantBuild = false;
  /** If true, this block can be placed even in "dark" areas. Only used for editor static walls. */
  ignoreBuildDarkness = false;
  /** Effect name for placing the block. (effects wave) */
  placeEffect: string | null = 'placeBlock';
  /** Effect name for breaking the block. */
  breakEffect: string | null = 'breakBlock';
  /** Effect name for destroying the block. */
  destroyEffect: string | null = 'dynamicExplosion';
  /** Multiplier for cost of research in tech tree. */
  researchCostMultiplier = 1;
  /** Override for research cost. */
  researchCost: ItemStack[] | null = null;
  /** If set, all blocks will be forced to be this team. */
  forceTeam: Team | null = null;
  /** Whether this block has instant transfer. */
  instantTransfer = false;
  /** Maximum number of instantTransfer consecutive blocks (v160.8 Block.java
   *  L395, default 2 — W20R-R7 handover; instant-transfer chains longer than
   *  this fall back to normal transfer). */
  maxConsecutive = 2;
  /** Whether you can rotate this block after it is placed. */
  quickRotate = true;
  /** If true, this derelict block can be repaired by clicking it. */
  allowDerelictRepair = true;
  /** Scroll position for certain blocks. */
  selectScroll = 0;

  // ------------- java-only reflection metadata -------------
  /** Main subclass constructor (Java: Class subclass, set by initBuilding). */
  subclass: (new (...args: never[]) => unknown) | null = null;
  /** Building factory. Initialized in initBuilding(); set manually if modded. */
  buildType: (() => Building) | null = null;
  /** Configuration handlers by type tag ('Item' | 'Liquid' | 'Block' | 'UnitType' | 'void' | ...). */
  configurations = new Map<string, (build: Building, value: any) => void>();
  /** Consumption filters. Populated after init(). */
  itemFilter: boolean[] = [];
  liquidFilter: boolean[] = [];
  /** Array of consumers used by this block. Only populated after init(). */
  consumers: Consume[] = [];
  optionalConsumers: Consume[] = [];
  nonOptionalConsumers: Consume[] = [];
  updateConsumers: Consume[] = [];
  /** Set to true if this block has any consumers in its array. */
  hasConsumers = false;
  /** The single power consumer, if applicable. */
  consPower: ConsumePower | null = null;

  /** List for building up consumption before init(). */
  protected consumeBuilder: Consume[] = [];

  /** Region indexes from icons() that are rotated. */
  regionRotated1 = -1;
  regionRotated2 = -1;

  /** Dump timer ID (Java: protected final int timerDump = timers++). */
  public readonly timerDump = this.timers++;
  /** How often to try dumping items in ticks, e.g. 5 = 12 times/sec. */
  dumpTime = 5;

  /** UnlockableContent.alwaysUnlocked (content.ts does not declare it yet). */
  alwaysUnlocked = false;

  constructor(name: string) {
    super(ContentType.block, name);
    this.initBuilding();
  }

  // =========================================================================
  // rendering hooks (renderer wave — minimal here)
  // =========================================================================

  /** atlas region name of this block's base sprite. */
  get region(): string {
    return this.variants === 0 ? this.name : `${this.name}1`;
  }

  /** Memoized fullIcon region name (Java field fullIcon); null = not yet resolved. */
  private fullIconName: string | null = null;
  /** Memoized uiIcon region name (Java field uiIcon); null = not yet resolved. */
  private uiIconName: string | null = null;

  /**
   * The block's full (plan-ghost / construction / database) icon region name.
   *
   * Java: UnlockableContent.loadIcon (UnlockableContent.java L108-118) resolves
   * fullIcon ONCE at content load via the chain
   *   fullOverride → "block-<name>-full" → "<name>-full" → "<name>" →
   *   "block-<name>" → "<name>1"
   * (vanilla fullOverride is "" and never resolves — omitted). The extracted
   * sprites.aatls ships "-full" regions only for the 256 multi-drawer blocks
   * whose composed look differs from the base sprite; every other block
   * (beam-node/beam-tower/beam-link, the power-node family, buildable walls,
   * junction/router, combustion-generator, silicon-smelter, graphite-press,
   * mender, phase-wall/phase-conveyor…) must fall back to a bare region name
   * or the placement ghost (InputHandler.drawPlan), ConstructBlock's build
   * animation and the editor/database icons silently vanish (W14-A7: "beam
   * node shows no preview while placing"). Resolution is memoized so consumers
   * never re-run the chain per frame (Java: resolved once at load).
   */
  icon(): string {
    let name = this.fullIconName;
    if (name === null) {
      const atlas = Core.atlas;
      if (atlas === null) {
        // Atlas not mounted yet (blocks are constructed before boot loads
        // sprites) — uncached step-2 name; Java has no such phase (loadIcon
        // runs after atlas load) so nothing may cache here.
        return `block-${this.name}-full`;
      }
      // Java nested-find semantics: the FIRST hit wins (a block can have
      // both "block-<name>-full" and a bare/variant region — e.g.
      // mechanical-drill, sorter, duo, scrap-wall — and must keep the
      // composed -full sprite).
      const chain = [`block-${this.name}-full`, `${this.name}-full`, this.name, `block-${this.name}`, `${this.name}1`];
      name = chain.find(key => atlas.opt(key) !== null) ?? `block-${this.name}-full`;
      // Java caches the (possibly error) region forever; a full miss keeps the
      // step-2 name so consumers see the same null as before the chain (a few
      // blocks ship no region at all — atlas-extraction gap, not fixable here).
      this.fullIconName = name;
    }
    return name;
  }

  /**
   * UI icon region name — Java loadIcon L119:
   * `uiIcon = atlas.find("block-<name>-ui", fullIcon)`. The v159.7 atlas ships
   * pre-generated 32px "-ui" regions for all 410 buildable menu blocks;
   * internal blocks (air, build1-16, legacy-*) fall back to the fullIcon chain.
   */
  get uiIcon(): string {
    let name = this.uiIconName;
    if (name === null) {
      const atlas = Core.atlas;
      if (atlas === null) return `block-${this.name}-ui`;
      name = atlas.opt(`block-${this.name}-ui`) !== null
        ? `block-${this.name}-ui`
        : this.icon();
      this.uiIconName = name;
    }
    return name;
  }

  /** team overlay region name. */
  get teamRegion(): string {
    return `${this.name}-team`;
  }

  /** variant region names (populated by load()). */
  variantRegions(): string[] {
    if (this.variants === 0) return [this.name];
    const out: string[] = [];
    for (let i = 0; i < this.variants; i++) out.push(`${this.name}${i + 1}`);
    return out;
  }

  /** Draws the base block. Delegates to the building when present. */
  drawBase(tile: Tile): void {
    if (tile.build !== null) {
      tile.build.draw();
    }
    // else: static region draw — renderer wave
  }

  displayShadow(_tile: Tile): boolean {
    return this.hasShadow;
  }

  /** @return a custom minimap color for this or 0 to use default colors. */
  minimapColor(_tile: Tile): number {
    return 0;
  }

  getColor(tile: Tile): Color {
    const mc = this.minimapColor(tile);
    return mc === 0 ? this.mapColor : new Color().setInt(mc);
  }

  // =========================================================================
  // queries
  // =========================================================================

  percentSolid(x: number, y: number): number {
    const tile = world.tile(x, y);
    if (tile === null) return 0;
    let count = 0;
    const tiles: Tile[] = [];
    tile.getLinkedTilesAs(this, tiles);
    for (const other of tiles) {
      if (!((other as unknown as { floor: Block & { isLiquid?: boolean } }).floor.isLiquid === true)) count++;
    }
    return count / this.size / this.size;
  }

  outputsItems(): boolean {
    return this.hasItems;
  }

  /** @return whether this block can be placed on the specified tile. */
  canPlaceOn(_tile: Tile, _team: Team, _rotation = 0): boolean {
    return true;
  }

  /** @return whether this block can be broken on the specified tile. */
  canBreak(_tile: Tile): boolean {
    return true;
  }

  rotatedOutput(_x: number, _y: number): boolean {
    return this.rotate;
  }

  synthetic(): boolean {
    return this.update || this.destructible;
  }

  checkForceDark(_tile: Tile): boolean {
    return this.forceDark;
  }

  /** If true, the 'map edge' darkness will be applied to this block. */
  isDarkened(tile: Tile): boolean {
    return this.solid && ((!this.synthetic() && this.fillsTile) || this.checkForceDark(tile));
  }

  /** @return the fraction of this block's tiles that are not liquid floors. */
  sumAttribute(attr: string | null, x: number, y: number): number {
    if (attr === null) return 0;
    const tile = world.tile(x, y);
    if (tile === null) return 0;
    let sum = 0;
    const tiles: Tile[] = [];
    tile.getLinkedTilesAs(this, tiles);
    for (const other of tiles) {
      if (!this.floating && !this.placeableLiquid && (other as unknown as { floor: Block & { isDeep?: () => boolean } }).floor.isDeep?.() === true) continue;
      sum += other.floor.attributes.get(attr);
    }
    return sum;
  }

  /** (Java Block.isAccessible — item-transfer connectivity.) */
  isAccessible(): boolean {
    return this.hasItems && this.itemCapacity > 0;
  }

  canReplace(other: Block): boolean {
    if (other.alwaysReplace) return true;
    if (other.privileged) return false;
    return (
      other.replaceable &&
      (other !== this || (this.rotate && this.quickRotate)) &&
      ((this.group !== BlockGroup.none && other.group === this.group) || other === this) &&
      (this.size === other.size || (this.size >= other.size && ((this.subclass !== null && this.subclass === other.subclass) || BlockGroupAnyReplace.has(this.group))))
    );
  }

  configSenseable(): boolean {
    return (
      this.configurations.has('Item') || this.configurations.has('Liquid') || this.configurations.has('UnlockableContent') ||
      this.configurations.has('Block') || this.configurations.has('UnitType')
    );
  }

  nextConfig(): unknown {
    if (this.saveConfig && this.lastConfig !== null) {
      return this.lastConfig;
    }
    return null;
  }

  // =========================================================================
  // configuration handlers
  // =========================================================================

  /** Configure when a null value is passed. */
  configClear(cons: (build: Building) => void): void {
    this.configurations.set('void', (build) => cons(build));
  }

  /** Listen for a config by type tag ('Item', 'Liquid', 'Block', 'UnitType', ...). */
  config(type: string, handler: (build: Building, value: any) => void): void {
    this.configurations.set(type, handler);
  }

  /** sets `out` to the index-th side outside of this block, using the given rotation. */
  nearbySide(x: number, y: number, rotation: number, index: number, out: { x: number; y: number }): void {
    const cornerX = x - Math.trunc((this.size - 1) / 2), cornerY = y - Math.trunc((this.size - 1) / 2), s = this.size;
    switch (rotation) {
      case 0: out.x = cornerX + s; out.y = cornerY + index; break;
      case 1: out.x = cornerX + index; out.y = cornerY + s; break;
      case 2: out.x = cornerX - 1; out.y = cornerY + index; break;
      case 3: out.x = cornerX + index; out.y = cornerY - 1; break;
    }
  }

  getEdges(): { x: number; y: number }[] {
    return Edges.getEdges(this.size);
  }

  getInsideEdges(): { x: number; y: number }[] {
    return Edges.getInsideEdges(this.size);
  }

  /** Iterate through every grid position taken up by this block. */
  iterateTaken(x: number, y: number, placer: (x: number, y: number) => void): void {
    if (this.isMultiblock()) {
      const offsetx = -Math.trunc((this.size - 1) / 2);
      const offsety = -Math.trunc((this.size - 1) / 2);

      for (let dx = 0; dx < this.size; dx++) {
        for (let dy = 0; dy < this.size; dy++) {
          placer(dx + offsetx + x, dy + offsety + y);
        }
      }
    } else {
      placer(x, y);
    }
  }

  hasBuilding(): boolean {
    return this.destructible || this.update;
  }

  newBuilding(): Building {
    return this.buildType!();
  }

  updateClipRadius(radiusInWorldUnits: number): void {
    this.clipSize = Math.max(this.clipSize, this.size * tilesize + radiusInWorldUnits * 2);
  }

  bounds(x: number, y: number, rect: Rect): Rect {
    return rect
      .setSize(this.size * tilesize, this.size * tilesize)
      .setPosition(x * tilesize + this.offset, y * tilesize + this.offset);
  }

  isMultiblock(): boolean {
    return this.size > 1;
  }

  isVisible(): boolean {
    // W27-C5 (MindustryX patch 0040, Block.java L1040-1043): `isVisible()` gains
    // the leading `allUnlocked.get() ||` clause — hidden blocks (e.g. other
    // planet's tech) become visible in the build menu / database when the
    // VarsX.kt L80 `allUnlocked` pref (显示所有内容(含隐藏)) is on.
    return allUnlockedActive() || !this.isHidden() && (state.rules.editor || (!state.rules.hideBannedBlocks || !this.isBanned()));
  }

  isPlaceable(): boolean {
    return this.isVisible() && (!this.isBanned() || state.rules.editor) && this.supportsEnv(state.rules.env);
  }

  isBanned(): boolean {
    return state.rules.isBannedBlock(this.name);
  }

  isOverPlacementLimit(team: Team): boolean {
    if (!state.rules.editor && !team.isAI()) {
      const limit = state.rules.blockLimits[this.name] ?? 0;
      return limit > 0 && team.data().getBuildings(this).length >= limit;
    }
    return false;
  }

  /** @return whether this block supports a specific environment. */
  supportsEnv(env: number): boolean {
    return (this.envEnabled & env) !== 0 && (this.envDisabled & env) === 0 && (this.envRequired === 0 || (this.envRequired & env) === this.envRequired);
  }

  /**
   * Java Block.isOnPlanet → UnlockableContent.isOnPlanet (UnlockableContent.java
   * L132-134): null/sun planet or empty shownPlanets = on-planet everywhere.
   * The port identifies planets by name string ('serpulo'/'erekir'/'sun').
   */
  isOnPlanet(planet: string | null): boolean {
    return planet == null || planet === 'sun' || this.shownPlanets.size === 0 || this.shownPlanets.has(planet);
  }

  /** Java Block.environmentBuildable (Block.java L1104-1106): isOnPlanet(state.getPlanet()). */
  environmentBuildable(): boolean {
    return this.isOnPlanet(state.getPlanet());
  }

  /** Called when this block is set on the specified tile. */
  blockChanged(_tile: Tile): void {}

  placeBegan(_tile: Tile, _previous: Block): void {}

  placeEnded(_tile: Tile, _rotation: number, _config: unknown): void {}

  beforePlaceBegan(_tile: Tile, _previous: Block): void {}

  isFloor(): boolean {
    // TODO(environment wave): instanceof Floor
    return false;
  }

  isOverlay(): boolean {
    // TODO(environment wave): instanceof OverlayFloor
    return false;
  }

  asFloor(): Block {
    return this;
  }

  isAir(): boolean {
    return this.id === 0;
  }

  canBeBuilt(): boolean {
    return this.buildVisibility !== BuildVisibility.hidden && this.buildVisibility !== BuildVisibility.debugOnly;
  }

  isStatic(): boolean {
    return this.cacheLayer === CacheLayer.walls;
  }

  findConsumer(filter: (c: Consume) => boolean): Consume | undefined {
    return this.consumers.length === 0 ? this.consumeBuilder.find(filter) : this.consumers.find(filter);
  }

  hasConsumer(cons: Consume): boolean {
    return this.consumeBuilder.includes(cons);
  }

  removeConsumer(cons: Consume): void {
    if (this.consumers.length > 0) {
      throw new Error('You can only remove consumers before init(). After init(), all consumers have already been initialized.');
    }
    const idx = this.consumeBuilder.indexOf(cons);
    if (idx !== -1) this.consumeBuilder.splice(idx, 1);
  }

  removeConsumers(pred: (c: Consume) => boolean): void {
    this.consumeBuilder = this.consumeBuilder.filter((c) => !pred(c));
    // the power was removed, unassign it
    if (!this.consumeBuilder.some((c) => c instanceof ConsumePower)) {
      this.consPower = null;
    }
  }

  // =========================================================================
  // consume builders
  // =========================================================================

  consumeLiquid(liquid: Liquid, amount: number): ConsumeLiquid {
    return this.consume(new ConsumeLiquid(liquid, amount));
  }

  /**
   * Creates a consumer which directly uses power without buffering it.
   * @param powerPerTick The amount of power which is required each tick for 100% efficiency.
   */
  consumePower(powerPerTick: number): ConsumePower {
    return this.consume(new ConsumePower(powerPerTick, 0.0, false));
  }

  /** Creates a consumer which stores power. @param powerCapacity maximum capacity in power units. */
  consumePowerBuffered(powerCapacity: number): ConsumePower {
    return this.consume(new ConsumePower(0, powerCapacity, true));
  }

  /**
   * Java: Block.java L1151-1155 — "Creates a consumer which only consumes
   * power when the condition is met."
   */
  consumePowerCond(powerPerTick: number, cons: (build: Building) => boolean): ConsumePowerCondition {
    return this.consume(new ConsumePowerCondition(powerPerTick, cons));
  }

  consumeItem(item: Item): ConsumeItems;
  consumeItem(item: Item, amount: number): ConsumeItems;
  consumeItem(item: Item, amount?: number): ConsumeItems {
    return this.consumeItems([new ItemStack(item, amount ?? 1)]);
  }

  consumeItems(items: ItemStack[]): ConsumeItems {
    return this.consume(new ConsumeItems(items));
  }

  consume<T extends Consume>(consume: T): T {
    if (consume instanceof ConsumePower) {
      // there can only be one power consumer
      this.consumeBuilder = this.consumeBuilder.filter((b) => !(b instanceof ConsumePower));
      this.consPower = consume;
    }
    this.consumeBuilder.push(consume);
    return consume;
  }

  // =========================================================================
  // requirements
  // =========================================================================

  /**
   * Sets up requirements (Java `requirements(...)` / `setupRequirements(...)`;
   * the TS port keeps only the `setupRequirements` name since `requirements`
   * is the ItemStack[] field).
   */
  setupRequirements(cat: Category, stacks: ItemStack[], unlocked?: boolean): void;
  setupRequirements(cat: Category, visible: BuildVisibility, stacks: ItemStack[]): void;
  setupRequirements(cat: Category, b: ItemStack[] | BuildVisibility, c?: ItemStack[] | boolean): void {
    if (Array.isArray(b)) {
      // setupRequirements(cat, stacks[, unlocked]) — Java requirements(cat, stacks[, unlocked])
      this.category = cat;
      this.requirements = b;
      this.buildVisibility = BuildVisibility.shown;
      this.alwaysUnlocked = (c as boolean | undefined) ?? false;
    } else {
      // setupRequirements(cat, visible, stacks)
      this.category = cat;
      this.buildVisibility = b;
      this.requirements = c as ItemStack[];
    }

    this.requirements.sort((a, b2) => a.item.id - b2.item.id);
  }

  // =========================================================================
  // init
  // =========================================================================

  protected initBuilding(): void {
    // Java reflects over inner classes to find the Building subclass; the TS
    // port instead uses explicit `buildType` assignment in block subclasses
    // (content/blocks wave). Blocks without one get a plain Building.
    this.subclass = null;

    if (this.buildType === null) {
      // assign default value (Java: Building::create)
      this.buildType = () => new Building();
    }
  }

  get contentType(): ContentType {
    return ContentType.block;
  }

  logicVisible(): boolean {
    return this.buildVisibility !== BuildVisibility.hidden;
  }

  /** Called after all blocks are created. */
  init(): void {
    // sound defaults (audio wave: names only)
    if (this.destroySound === null) {
      this.destroySound = this.size >= 3 ? 'blockExplode3' : this.size >= 2 ? 'blockExplode2' : 'blockExplode1';
    }
    if (this.placeSound === null) {
      this.placeSound = this.size >= 3 ? 'blockPlace3' : this.size >= 2 ? 'blockPlace2' : 'blockPlace1';
    }
    if (this.breakSound === null) {
      this.breakSound = this.size >= 3 ? 'blockBreak3' : this.size >= 2 ? 'blockBreak2' : 'blockBreak1';
    }

    // disable standard shadow
    if (this.customShadow) {
      this.hasShadow = false;
    }

    if (this.underBullets) {
      this.priority = TargetPriority.under;
    }

    if (this.fogRadius > 0) {
      this.flags.add(BlockFlag.hasFogRadius);
    }

    if (this.sync) {
      this.flags.add(BlockFlag.synced);
    }

    // initialize default health based on size
    if (this.health === -1) {
      let round = false;
      if (this.scaledHealth < 0) {
        this.scaledHealth = 40;

        let scaling = 1;
        for (const stack of this.requirements) {
          scaling += stack.item.healthScaling;
        }

        this.scaledHealth *= scaling;
        round = true;
      }

      this.health = round
        ? roundStep(this.size * this.size * this.scaledHealth, 5)
        : Math.trunc(this.size * this.size * this.scaledHealth);
    }

    this.clipSize = Math.max(this.clipSize, this.size * tilesize);

    this.lightClipSize = Math.max(this.lightClipSize, this.clipSize);

    if (this.hasLiquids && this.drawLiquidLight) {
      this.emitLight = true;
      this.lightClipSize = Math.max(this.lightClipSize, this.size * 30 * 2);
    }

    // some blocks don't have hasLiquids, but have liquid consumers/liquid capacity
    if (this.liquidCapacity < 0) {
      let consumeAmount = 1;
      for (const cons of this.consumeBuilder) {
        if (cons instanceof ConsumeLiquidBase) {
          consumeAmount = Math.max(consumeAmount, cons.amount * 60);
        }
      }
      this.liquidCapacity = Math.round(10 * consumeAmount);
    }

    if (this.emitLight) {
      this.lightClipSize = Math.max(this.lightClipSize, this.lightRadius * 2);
    }

    if (this.group === BlockGroup.transportation || this.category === Category.distribution) {
      this.acceptsItems = true;
    }

    this.offset = ((this.size + 1) % 2) * (tilesize / 2);
    this.sizeOffset = -Math.trunc((this.size - 1) / 2);

    if (this.requirements.length > 0 && this.buildTime < 0) {
      this.buildTime = 0;
      for (const stack of this.requirements) {
        this.buildTime += stack.amount * stack.item.cost;
      }
    }

    if (this.buildTime < 0) {
      this.buildTime = 20;
    }

    this.buildTime *= this.buildCostMultiplier;

    this.consumers = this.consumeBuilder.slice();
    this.optionalConsumers = this.consumeBuilder.filter((c) => c.optional && !c.ignore());
    this.nonOptionalConsumers = this.consumeBuilder.filter((c) => !c.optional && !c.ignore());
    this.updateConsumers = this.consumeBuilder.filter((c) => c.update && !c.ignore());
    this.hasConsumers = this.consumers.length > 0;
    this.itemFilter = new Array<boolean>(content.count(ContentType.item)).fill(false);
    this.liquidFilter = new Array<boolean>(content.count(ContentType.liquid)).fill(false);

    for (const cons of this.consumers) {
      cons.apply(this);
    }

    // setBars() / setStats() — UI wave

    if (!this.logicConfigurable) {
      if (this.configurations.has('UnlockableContent')) {
        this.logicConfigurable = true;
      }
    }

    if (!this.outputsPower && this.consPower !== null && this.consPower.buffered) {
      console.warn(`[power] Consumer using buffered power: ${this.name}. Disabling buffered power.`);
      this.consPower.buffered = false;
    }
  }

  reinitializeConsumers(): void {
    this.consumers = this.consumeBuilder.slice();
    this.consPower = (this.consumers.find((c) => c instanceof ConsumePower) as ConsumePower) ?? null;
    this.optionalConsumers = this.consumeBuilder.filter((c) => c.optional && !c.ignore());
    this.nonOptionalConsumers = this.consumeBuilder.filter((c) => !c.optional && !c.ignore());
    this.updateConsumers = this.consumeBuilder.filter((c) => c.update && !c.ignore());
    this.hasConsumers = this.consumers.length > 0;
    this.itemFilter = new Array<boolean>(content.count(ContentType.item)).fill(false);
    this.liquidFilter = new Array<boolean>(content.count(ContentType.liquid)).fill(false);
    if (this.outputsPower) this.hasPower = true;

    for (const cons of this.consumers) {
      cons.apply(this);
    }
  }

  checkContentArrayCapacity(items: number, liquids: number): void {
    if (this.liquidFilter.length !== liquids) this.liquidFilter = new Array<boolean>(liquids).fill(false);
    if (this.itemFilter.length !== items) this.itemFilter = new Array<boolean>(items).fill(false);
  }

  /** Called when the block's regions load. */
  load(): void {
    // region/teamRegions/variantRegions are computed from `name` on demand.
  }

  isHidden(): boolean {
    return !this.buildVisibility.visibleNow() && !state.rules.revealedBlocks.has(this.name);
  }

  consumesItem(item: Item): boolean {
    return this.itemFilter[item.id] === true;
  }

  consumesLiquid(liquid: Liquid): boolean {
    return this.liquidFilter[liquid.id] === true;
  }

  planRotation(rot: number): number {
    return !this.rotate && this.lockRotation ? 0 : rot;
  }

  researchRequirements(): ItemStack[] {
    if (this.researchCost !== null) return this.researchCost;
    if (this.researchCostMultiplier <= 0) return ItemStack.empty;
    // Java Block L1276: per-item multipliers (ObjectFloatMap<Item>, default 1)
    // — set on a few blocks (Blocks.java L1509/3203/3221/6506: e.g. graphite ×7
    // on small-heat-redirector). Declared on ReconstructorBlock in blocks-def.
    const perItem = (this as unknown as { researchCostMultipliers?: Map<Item, number> }).researchCostMultipliers;
    const out: ItemStack[] = [];
    for (const req of this.requirements) {
      const quantity = roundStep(
        60 * this.researchCostMultiplier +
          Math.pow(req.amount, 1.11) * 20 * this.researchCostMultiplier * (perItem?.get(req.item) ?? 1),
        10
      );
      out.push(new ItemStack(req.item, roundQuantity(quantity)));
    }
    return out;
  }

  getDependencies(cons: (c: unknown) => void): void {
    // just requires items
    for (const stack of this.requirements) {
      cons(stack.item);
    }

    // also requires inputs
    for (const c of this.consumeBuilder) {
      if (c.optional) continue;

      if (c instanceof ConsumeItems) {
        for (const stack of c.items) {
          cons(stack.item);
        }
      }
    }
  }

  toString(): string {
    return this.name;
  }
}

// ===========================================================================
// helpers
// ===========================================================================

/** Mathf.round(value, step) = (int)(value / step) * step — truncation (W9-T1). */
function roundStep(x: number, step: number): number {
  return Math.trunc(x / step) * step;
}

/** UI.roundAmount (core/UI.java L811-826) — exact (W9-T1: was approximate).
 *  Only used by researchRequirements. */
function roundQuantity(quantity: number): number {
  if (quantity >= 1_000_000_000) return Math.trunc(quantity / 100_000_000) * 100_000_000;
  if (quantity >= 1_000_000) return Math.trunc(quantity / 100_000) * 100_000;
  if (quantity >= 10_000) return Math.trunc(quantity / 1000) * 1000;
  if (quantity >= 1000) return Math.trunc(quantity / 100) * 100;
  if (quantity >= 100) return Math.trunc(quantity / 100) * 100;
  if (quantity >= 10) return Math.trunc(quantity / 10) * 10;
  return quantity;
}

/**
 * Creates the special `air` block (Blocks.air). id is assigned at
 * registration (content.handle) — blocks.ts registers it first.
 */
export function createAirBlock(): Block {
  return new (class AirBlock extends Block {
    constructor() {
      super('air');
      this.solid = false;
      this.inEditor = false;
    }
  })();
}
