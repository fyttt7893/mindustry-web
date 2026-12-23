/**
 * dialogs-info.ts — DatabaseDialog + ContentInfoDialog ports (v159.7).
 *
 * Java reference:
 *   mindustry/ui/dialogs/DatabaseDialog.java    — "@database": search field +
 *                                                content sections + icon grid
 *   mindustry/ui/dialogs/ContentInfoDialog.java — "@info.title": per-content
 *                                                detail view (uiIcon + name +
 *                                                description + stat rows)
 *   mindustry/world/meta/{Stats,Stat,StatCat,StatUnit,StatValues}.java — the
 *                                                stat framework rendered here
 *   per-type setStats(): world/Block.java (+ block subclasses),
 *                        type/{UnitType,Item,Liquid,StatusEffect}.java,
 *                        entities/abilities/*.java (Ability.display/addStats)
 *
 * Layout (W14-A6, 1:1 with DatabaseDialog.java v159.7): ONE full-screen
 * dialog — search field on top, then a single vertical scroll pane whose
 * first row is the PLANET tab strip (Icon.eyeSmall "all" + every planet
 * referenced by some content's databaseTabs — sun/erekir/serpulo — as 50px
 * icon buttons tinted with the planet's iconColor), followed by every
 * content category section ("@database-category.<type>" accent headers in
 * ContentType order: item, block, liquid, status, unit, sector) with
 * "@database-tag.<name>" gray sub-headers and the 32px icon grid. Clicking
 * an icon opens the ContentInfoDialog popup (ui.content.show) — there is no
 * right-hand detail pane in vanilla.
 *
 * Documented deviations from Java:
 * - Java gates the grid on unlocked(content) = (!isCampaign && !isMenu) ||
 *   content.unlocked() — implemented 1:1 now that the port persists research
 *   unlocks (W13); a fresh profile sees lock icons in the menu exactly like
 *   a fresh vanilla install.
 * - databaseTabs is computed per open (computeDatabaseTabs) from the tech
 *   trees + Block.shownPlanets instead of living on the content classes
 *   (Java Planet.init → techTree.addDatabaseTab + UnlockableContent.postInit
 *   → databaseTabs.addAll(shownPlanets)) — identical result for vanilla.
 * - drill Stat.drillTier (in-game block info) lists every matching ore —
 *   Java additionally filters on indexer.isBlockPresent(f) in-game; the port
 *   has no block indexer (menu state is 1:1: state.isMenu() short-circuits).
 * - ContentInfoDialog's mod-patch notice / credit / console-only view-fields
 *   button / keyDown(Binding.blockInfo) close binding have no equivalents
 *   (no mods/console/keybind framework) and are omitted; content.displayExtra
 *   has no vanilla override for port content (TeamEntry only) and is omitted.
 * - StatValues.ammo interval/frag/spawn-bullet sub-tables (Java Collapser
 *   toggles) are omitted — only the base ammo stat lines are rendered.
 * - Weapon preview sprites use Scaling.fit instead of Java's Scaling.bounded
 *   (identical for ≤60px sprites; the port has no bounded scaler).
 */
import { Core } from '@/game/core';
import { Table, Stack } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { Label, Image, TextField, ScrollPane, ImageButton } from '@/game/arc/scene/widgets';
import type { ImageButtonStyle } from '@/game/arc/scene/widgets';
import { ClickListener, InputListener } from '@/game/arc/scene/element';
import type { InputEvent } from '@/game/arc/scene/element';
import { SystemCursor, cursor as setCursor, restoreCursor } from '@/game/arc/graphics/cursor';
import { KeyCode } from '@/game/arc/input/input';
import { Time } from '@/game/arc/util/time';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { content, ContentType, ContentTypeAll, UnlockableContent } from '@/game/mindustry/core/content';
import { Item, Liquid, StatusEffect, SectorPreset, Planet, Weather, ItemStack } from '@/game/mindustry/type/types';
import type { LiquidStack } from '@/game/mindustry/content/blocks-def';
import type { Element as SceneElement } from '@/game/arc/scene/element';
import { formatAmount } from '@/game/mindustry/ui/format'; // W12-R9 C2: canonical UI.formatAmount
import {
  Block, Category, BuildVisibility, Consume, ConsumeItems, ConsumePower,
  ConsumeLiquid, ConsumeLiquidBase,
} from '@/game/mindustry/world/block';
import {
  GenericCrafter, AttributeCrafter, GenericDrill, BurstDrillBlock, BeamDrillBlock,
  PumpBlock, SolidPumpBlock, FrackerBlock, WallBlock, ConveyorBlock, JunctionBlock,
  ItemBridgeBlock, CoreBlockDef, UnloaderBlock, MendProjectorBlock, OverdriveProjectorBlock,
  RegenProjectorBlock, ForceProjectorBlock, ShockMineBlock, PowerGeneratorBlock,
  ConsumeGeneratorBlock, ThermalGeneratorBlock, PowerNodeBlock, LogicBlockDef,
  MemoryBlockDef, BaseTurretBlock, ReloadTurretBlock, TurretBlock, ItemTurretBlock,
  LiquidTurretBlock, PowerTurretBlock, LaserTurretBlock, ContinuousTurretBlock,
  ContinuousLiquidTurretBlock, UnitFactoryBlock,
  ReconstructorBlock, UnitAssemblerBlock, RepairTowerBlock, LaunchPadBlock,
  FloorBlock, StaticWallBlock, SeparatorBlock, ConsumeItemFilterDef, ConsumeItemFlammableDef, ConsumeItemRadioactiveDef,
  ConsumeItemExplodeDef, ConsumeLiquidFilterDef, ConsumeCoolantDef, ConsumeLiquidsDef,
  HeatProducerBlock, HeatCrafter, WallCrafterBlock, BeamNodeBlock, MassDriverBlock,
  StackConveyorBlock, DuctBlock, DuctRouterBlock, OverflowDuctBlock, DuctBridgeBlock,
  RepairTurretBlock, ShockwaveTowerBlock, ShieldWallBlock, VariableReactorBlock,
  ImpactReactorBlock, LandingPadBlock, ConstructorBlockDef, PayloadConveyorBlock,
} from '@/game/mindustry/content/blocks-def';
import type { AmmoData } from '@/game/mindustry/content/blocks-def';
import { normalizeAmmoTypes, normalizeLiquidAmmoTypes, bulletFromAmmoData } from '@/game/mindustry/world/blocks/turrets';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { UnitType, ForceFieldAbility, ShieldRegenFieldAbility, RepairFieldAbility, StatusFieldAbility,
  EnergyFieldAbility, SuppressionFieldAbility, MoveEffectAbility, SpawnDeathAbility, ShieldArcAbility,
  RegenAbility, LiquidExplodeAbility, LiquidRegenAbility } from '@/game/mindustry/content/units';
import type { Weapon, Ability } from '@/game/mindustry/content/units';
import type { BulletType, LaserBulletType, EmpBulletType } from '@/game/mindustry/entities/bullets';
import { state, State } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { Planets } from '@/game/mindustry/content/planets';
import { TechTree } from '@/game/mindustry/game/research';
import { Styles, Pal } from './styles';
import { UI } from './ui';
import { Icon, Iconc, getUnicodeStr, hasUnicodeStr, formatIcons } from './icons';
import { bundleGet } from './dialogs';

const tilesize = Vars.tilesize;

// Java icon size constants (Vars.java): 8*6 / 8*5 / 8*4 / 8*3.
const iconXLarge = 8 * 6;
const iconMed = 8 * 4;
const iconSmall = 8 * 3;

// ---------------------------------------------------------------------------
// localized text helpers (Java UnlockableContent bundle keys)
// ---------------------------------------------------------------------------

/** ContentType → bundle prefix for localized names/descriptions. */
const TYPE_KEYS: Partial<Record<ContentType, string>> = {
  [ContentType.item]: 'item',
  [ContentType.block]: 'block',
  [ContentType.unit]: 'unit',
  [ContentType.liquid]: 'liquid',
  [ContentType.status]: 'status',
  [ContentType.sector]: 'sector',
};

/**
 * UnlockableContent.localizedName — '<type>.<name>.name' (Java ctor).
 * Delegates to the content model's `localizedName` getter so class-specific
 * overrides apply: Java OreBlock (world/blocks/environment/OreBlock.java
 * L22-24 + setup() L36-39) REPLACES its localized name with the dropped
 * ITEM's name (+ " wallore" for wall ores) — ore blocks have no
 * `block.<name>.name` bundle keys, so a plain bundle lookup would show the
 * raw internal name ("ore-copper"). This is the drill Stat.drillTier name
 * source (StatValues.drillables → block.localizedName, W14-A6 item 12).
 */
export function contentName(c: UnlockableContent): string {
  return c.localizedName;
}

/** UnlockableContent.description — '<type>.<name>.description' (getOrNull). */
function contentDescription(c: UnlockableContent): string | null {
  const t = TYPE_KEYS[c.contentType];
  if (t == null) return null;
  const key = `${t}.${c.name}.description`;
  if (Core.bundle != null && Core.bundle.has(key)) return Core.bundle.get(key);
  return null;
}

/** UnlockableContent.details — '<type>.<name>.details' (getOrNull). */
function contentDetails(c: UnlockableContent): string | null {
  const t = TYPE_KEYS[c.contentType];
  if (t == null) return null;
  const key = `${t}.${c.name}.details`;
  if (Core.bundle != null && Core.bundle.has(key)) return Core.bundle.get(key);
  return null;
}

/** UnlockableContent.credit — '<type>.<name>.credit' (getOrNull; none in vanilla). */
function contentCredit(c: UnlockableContent): string | null {
  const t = TYPE_KEYS[c.contentType];
  if (t == null) return null;
  const key = `${t}.${c.name}.credit`;
  if (Core.bundle != null && Core.bundle.has(key)) return Core.bundle.get(key);
  return null;
}

/** UnlockableContent.emoji() — Fonts.getUnicodeStr(name). */
function emoji(c: UnlockableContent): string {
  return getUnicodeStr(c.name);
}

/** UnlockableContent.hasEmoji(). */
function hasEmoji(c: UnlockableContent): boolean {
  return hasUnicodeStr(c.name);
}

/**
 * UnlockableContent.uiIcon as a Drawable.
 * Java loadIcon(): uiIcon = atlas('<type>-<name>-ui', fallback fullIcon);
 * SectorPreset.loadIcon() overrides it to plain 'sector-<name>'.
 */
export function contentIcon(c: UnlockableContent): Drawable | null {
  const atlas = Core.atlas;
  if (atlas == null) return null;
  if (c instanceof SectorPreset) {
    const region = atlas.opt(c.icon());
    return region != null ? new TextureRegionDrawable(region) : null;
  }
  const t = TYPE_KEYS[c.contentType];
  const names = t != null ? [`${t}-${c.name}-ui`, c.icon()] : [c.icon()];
  for (const name of names) {
    const region = atlas.opt(name);
    if (region != null) return new TextureRegionDrawable(region);
  }
  const err = atlas.opt('error');
  return err != null ? new TextureRegionDrawable(err) : null;
}

/** UnlockableContent.alwaysUnlocked (declared per-subclass in the port). */
function alwaysUnlocked(c: UnlockableContent): boolean {
  return (c as unknown as { alwaysUnlocked?: boolean }).alwaysUnlocked === true;
}

/** UnlockableContent.hideDatabase (not modeled in TS; no vanilla content sets it). */
function hideDatabase(c: UnlockableContent): boolean {
  return (c as unknown as { hideDatabase?: boolean }).hideDatabase === true;
}

/** UnlockableContent.unlocked() — menu DB: like a non-campaign game (see header). */
function contentUnlocked(c: UnlockableContent): boolean {
  return c.unlocked || alwaysUnlocked(c) || !state.isCampaign;
}

/**
 * DatabaseDialog.unlocked(content) — Java L241-243:
 * `(!state.isCampaign() && !state.isMenu()) || content.unlocked()`.
 * In a custom (non-campaign) game everything is browsable; in the MENU and
 * in campaign only researched/always-unlocked content is clickable (the
 * rest shows Icon.lock) — the port has had unlock persistence since W13
 * (research.ts "<name>-unlocked" settings), so this is now 1:1.
 */
function unlockedForDatabase(c: UnlockableContent): boolean {
  return (!state.isCampaign && !state.isMenu) || c.unlocked || alwaysUnlocked(c);
}

// ---------------------------------------------------------------------------
// number formatting (arc Strings + StatValues)
// ---------------------------------------------------------------------------

/** arc Strings.autoFixed — minimal decimals, at most `max` places. */
function autoFixed(value: number, max: number): string {
  const p = Math.pow(10, max);
  const v = Math.floor(value * p + 0.001) / p;
  const precision =
    Math.abs(Math.floor(v) - v) < 0.0001 ? 0 :
      Math.abs(Math.floor(v * 10) - v * 10) < 0.0001 ? 1 :
        Math.abs(Math.floor(v * 100) - v * 100) < 0.0001 ? 2 :
          Math.abs(Math.floor(v * 1000) - v * 1000) < 0.0001 ? 3 : 4;
  return fixedStr(v, Math.min(max, precision));
}

/** arc Strings.fixed — fixed decimal places (truncating, no rounding). */
function fixedStr(d: number, decimalPlaces: number): string {
  const negative = d < 0;
  const abs = Math.abs(d);
  const dec = String(Math.trunc(abs * Math.pow(10, decimalPlaces) + 0.0001));
  if (decimalPlaces === 0) return (negative ? '-' : '') + dec;
  const decimalPosition = dec.length - decimalPlaces;
  let result = negative ? '-' : '';
  if (decimalPosition > 0) {
    result += `${dec.substring(0, decimalPosition)}.${dec.substring(decimalPosition)}`;
  } else {
    result += '0.';
    for (let i = decimalPosition; i < 0; i++) result += '0';
    result += dec;
  }
  return result;
}

/** StatValues.fixValue — the number format of Stats.add(stat, value). */
function num(v: number): string {
  return autoFixed(v, 3);
}

// (UI.formatAmount lives in ui/format.ts since W12-R9 C2 — the old local copy
//  missed Java's ≥1000 tier, UI.java L804-805.)

/** arc bundleFormat — {0} placeholders (Core.bundle.format). */
function bundleFormatStr(pattern: string, args: (string | number)[]): string {
  let out = pattern;
  for (let i = 0; i < args.length; i++) {
    out = out.split(`{${i}}`).join(String(args[i]));
  }
  return out;
}

/** Core.bundle.format("key", args...) with the bundle's markup intact. */
function bundleF(key: string, args: (string | number)[]): string {
  return bundleFormatStr(bundleGet(key, key), args);
}

/** StatValues.bool — "@on"/"@off". */
function boolText(v: boolean): string {
  return bundleGet(v ? 'yes' : 'no', v ? 'Yes' : 'No');
}

/** Stat.localized() — Core.bundle.get("stat." + name.toLowerCase()). */
function statLabel(name: string): string {
  return bundleGet(`stat.${name.toLowerCase()}`, name);
}

/** StatUnit icon prefixes + no-space flags (StatUnit.java). */
const UNIT_META: Record<string, { space?: boolean; icon?: string }> = {
  powerSecond: { icon: `[accent]${Iconc.power}[]` },
  liquidSecond: { icon: `[sky]${Iconc.liquid}[]` },
  liquidUnits: { icon: `[sky]${Iconc.liquid}[]` },
  powerUnits: { icon: `[accent]${Iconc.power}[]` },
  heatUnits: { icon: `[red]${Iconc.waves}[]` },
  perSecond: { space: false },
  perMinute: { space: false },
  perShot: { space: false },
  timesSpeed: { space: false },
  multiplier: { space: false },
  percent: { space: false },
};

/** StatUnit suffix: (space ? " " : "") + icon + localized text. */
function unitSuffix(name: string): string {
  // Java StatUnit.localized(): "unit." + name.toLowerCase() ("none" → "")
  if (name === 'none') return '';
  const localized = bundleGet(`unit.${name.toLowerCase()}`, '');
  if (localized.length === 0) return '';
  const meta = UNIT_META[name] ?? {};
  return `${meta.space ?? true ? ' ' : ''}${meta.icon ?? ''}${localized}`;
}

/** StatUnit icon prefix + value ("[icon] value"), for number() l1. */
function unitValueText(value: number, unit: string, decimals = 3): string {
  const meta = UNIT_META[unit] ?? {};
  return meta.icon != null ? `${meta.icon} ${autoFixed(value, decimals)}` : autoFixed(value, decimals);
}

// ===========================================================================
// Stats framework — mindustry/world/meta/{Stats,Stat,StatCat}.java
// ===========================================================================

/** StatCat names in Java id order (general, power, liquids, items, crafting, function, optional). */
const STAT_CATS = ['general', 'power', 'liquids', 'items', 'crafting', 'function', 'optional'] as const;
type StatCatName = typeof STAT_CATS[number];

/** StatCat.localized() — Core.bundle.get("category." + name). */
function statCatLabel(cat: StatCatName): string {
  return bundleGet(`category.${cat}`, cat);
}

/** mindustry.world.meta.Stat — name + category; ids follow Java declaration order. */
class StatDef {
  readonly id: number;
  constructor(readonly name: string, readonly cat: StatCatName) {
    this.id = StatDef.nextId++;
  }
  private static nextId = 0;
  /** Stat.localized(). */
  localized(): string { return statLabel(this.name); }
}

/**
 * The Java Stat list, in EXACT declaration order (Stat.java) — ids drive the
 * per-category sort of Stats.toMap().
 */
export const Stat = {
  health: new StatDef('health', 'general'),
  armor: new StatDef('armor', 'general'),
  size: new StatDef('size', 'general'),
  displaySize: new StatDef('displaySize', 'general'),
  buildTime: new StatDef('buildTime', 'general'),
  buildCost: new StatDef('buildCost', 'general'),
  memoryCapacity: new StatDef('memoryCapacity', 'general'),
  explosiveness: new StatDef('explosiveness', 'general'),
  flammability: new StatDef('flammability', 'general'),
  radioactivity: new StatDef('radioactivity', 'general'),
  charge: new StatDef('charge', 'general'),
  heatCapacity: new StatDef('heatCapacity', 'general'),
  viscosity: new StatDef('viscosity', 'general'),
  temperature: new StatDef('temperature', 'general'),
  flying: new StatDef('flying', 'general'),
  speed: new StatDef('speed', 'general'),
  buildSpeed: new StatDef('buildSpeed', 'general'),
  mineSpeed: new StatDef('mineSpeed', 'general'),
  mineTier: new StatDef('mineTier', 'general'),
  payloadCapacity: new StatDef('payloadCapacity', 'general'),
  baseDeflectChance: new StatDef('baseDeflectChance', 'general'),
  lightningChance: new StatDef('lightningChance', 'general'),
  lightningDamage: new StatDef('lightningDamage', 'general'),
  abilities: new StatDef('abilities', 'general'),
  canBoost: new StatDef('canBoost', 'general'),
  boostingSpeed: new StatDef('boostingspeed', 'general'),
  maxUnits: new StatDef('maxUnits', 'general'),

  damageMultiplier: new StatDef('damageMultiplier', 'general'),
  healthMultiplier: new StatDef('healthMultiplier', 'general'),
  speedMultiplier: new StatDef('speedMultiplier', 'general'),
  reloadMultiplier: new StatDef('reloadMultiplier', 'general'),
  buildSpeedMultiplier: new StatDef('buildSpeedMultiplier', 'general'),
  reactive: new StatDef('reactive', 'general'),
  healing: new StatDef('healing', 'general'),
  immunities: new StatDef('immunities', 'general'),

  itemCapacity: new StatDef('itemCapacity', 'items'),
  itemsMoved: new StatDef('itemsMoved', 'items'),
  launchTime: new StatDef('launchTime', 'items'),
  maxConsecutive: new StatDef('maxConsecutive', 'items'),

  liquidCapacity: new StatDef('liquidCapacity', 'liquids'),

  powerCapacity: new StatDef('powerCapacity', 'power'),
  powerUse: new StatDef('powerUse', 'power'),
  powerDamage: new StatDef('powerDamage', 'power'),
  powerRange: new StatDef('powerRange', 'power'),
  powerConnections: new StatDef('powerConnections', 'power'),
  basePowerGeneration: new StatDef('basePowerGeneration', 'power'),
  warmupTime: new StatDef('warmupTime', 'power'),

  tiles: new StatDef('tiles', 'crafting'),
  input: new StatDef('input', 'crafting'),
  output: new StatDef('output', 'crafting'),
  productionTime: new StatDef('productionTime', 'crafting'),
  maxEfficiency: new StatDef('maxEfficiency', 'crafting'),
  drillTier: new StatDef('drillTier', 'crafting'),
  drillSpeed: new StatDef('drillSpeed', 'crafting'),
  linkRange: new StatDef('linkRange', 'crafting'),
  instructions: new StatDef('instructions', 'crafting'),

  weapons: new StatDef('weapons', 'function'),
  bullet: new StatDef('bullet', 'function'),

  speedIncrease: new StatDef('speedIncrease', 'function'),
  repairTime: new StatDef('repairTime', 'function'),
  repairSpeed: new StatDef('repairSpeed', 'function'),
  range: new StatDef('range', 'function'),
  shootRange: new StatDef('shootRange', 'function'),
  inaccuracy: new StatDef('inaccuracy', 'function'),
  shots: new StatDef('shots', 'function'),
  reload: new StatDef('reload', 'function'),
  crushDamage: new StatDef('crushDamage', 'function'),
  legSplashDamage: new StatDef('legSplashDamage', 'function'),
  targetsAir: new StatDef('targetsAir', 'function'),
  targetsGround: new StatDef('targetsGround', 'function'),
  damage: new StatDef('damage', 'function'),
  frequency: new StatDef('frequency', 'function'),
  ammo: new StatDef('ammo', 'function'),
  ammoCapacity: new StatDef('ammoCapacity', 'function'),
  ammoUse: new StatDef('ammoUse', 'function'),
  shieldHealth: new StatDef('shieldHealth', 'function'),
  cooldownTime: new StatDef('cooldownTime', 'function'),
  regenerationRate: new StatDef('regenerationRate', 'function'),
  activationTime: new StatDef('activationTime', 'function'),
  moduleTier: new StatDef('moduletier', 'function'),
  unitType: new StatDef('unittype', 'function'),
  receiveRate: new StatDef('receiveRate', 'function'),

  booster: new StatDef('booster', 'optional'),
  boostEffect: new StatDef('boostEffect', 'optional'),
  affinities: new StatDef('affinities', 'optional'),
  opposites: new StatDef('opposites', 'optional'),
} as const;
type StatKey = keyof typeof Stat;

/**
 * A stat value: renders into the stat row's inset table (Java StatValue).
 * `text` is the flat-string form used by the contentStats() compat export.
 */
export interface StatValue {
  display(table: Table): void;
  text?: string;
}

/** mindustry.world.meta.Stats — ordered per-category map + toMap() sorting. */
class Stats {
  /** Whether to display stats with categories (Block.init sets this). */
  useCategories = false;
  /** Production time period in ticks. Used for crafters. */
  timePeriod = -1;

  private cats = new Map<StatCatName, Map<StatDef, StatValue[]>>();

  /** Stats.add(stat, value). */
  add(stat: StatDef, value: StatValue): void {
    let map = this.cats.get(stat.cat);
    if (map == null) {
      map = new Map();
      this.cats.set(stat.cat, map);
    }
    const arr = map.get(stat);
    if (arr != null) arr.push(value);
    else map.set(stat, [value]);
  }

  /** Stats.add(stat, value, unit) → StatValues.number. */
  addNumber(stat: StatDef, value: number, unit = 'none'): void {
    this.add(stat, svNumber(value, unit));
  }

  /** Stats.add(stat, boolean) → StatValues.bool. */
  addBool(stat: StatDef, value: boolean): void {
    this.add(stat, svBool(value));
  }

  /** Stats.add(stat, String) → StatValues.string. */
  addString(stat: StatDef, text: string): void {
    this.add(stat, svString(text));
  }

  /** Stats.addPercent — integer percent of a 0..1 value. */
  addPercent(stat: StatDef, value: number): void {
    this.add(stat, svNumber(Math.trunc(value * 100), 'percent'));
  }

  /** Stats.addMultModifier — colored multiplier with the "x" unit. */
  addMultModifier(stat: StatDef, value: number): void {
    this.add(stat, svMultModifier(value));
  }

  /** Stats.replace — remove then add. */
  replace(stat: StatDef, value: StatValue): void {
    this.remove(stat);
    this.add(stat, value);
  }

  /** Stats.remove(stat). */
  remove(stat: StatDef): void {
    this.cats.get(stat.cat)?.delete(stat);
  }

  /** Whether any stats were added ("content.stats.toMap().size > 0"). */
  get any(): boolean {
    for (const map of this.cats.values()) {
      if (map.size > 0) return true;
    }
    return false;
  }

  /**
   * Stats.toMap(): categories in StatCat id order, stats per category sorted
   * by Stat id (registration order above).
   */
  toMap(): Map<StatCatName, Map<StatDef, StatValue[]>> {
    const out = new Map<StatCatName, Map<StatDef, StatValue[]>>();
    for (const cat of STAT_CATS) {
      const map = this.cats.get(cat);
      if (map == null || map.size === 0) continue;
      const sorted = [...map.entries()].sort((a, b) => a[0].id - b[0].id);
      out.set(cat, new Map(sorted));
    }
    return out;
  }
}

// ===========================================================================
// StatValues — mindustry/world/meta/StatValues.java
// ===========================================================================

/** StatValues.string. */
function svString(value: string): StatValue {
  return { display: (t) => { t.add(value); }, text: value };
}

/** StatValues.bool — "@yes"/"@no". */
function svBool(value: boolean): StatValue {
  return svString(bundleGet(value ? 'yes' : 'no', value ? 'Yes' : 'No'));
}

/**
 * StatValues.number(value, unit, merge=false): two left-aligned labels —
 * "[unit icon] value" and " unit-suffix" (Java adds them as separate cells).
 */
function svNumber(value: number, unit = 'none', merge = false): StatValue {
  const l1 = unitValueText(value, unit);
  // Java StatValues.number L61: l2 = (unit.space ? " " : "") + unit.localized()
  // — the icon belongs to l1 ONLY (unitSuffix would duplicate it) and `none`
  // is a SINGLE-SPACE cell (StatUnit.none: space=true, localized() == ""),
  // not "" (R3-24).
  let l2: string;
  if (unit === 'none') {
    l2 = ' ';
  } else {
    const localized = bundleGet(`unit.${unit.toLowerCase()}`, '');
    l2 = localized.length === 0 ? '' : `${UNIT_META[unit]?.space ?? true ? ' ' : ''}${localized}`;
  }
  return {
    display: (t) => {
      if (merge) {
        t.add(l1 + l2).left();
      } else {
        t.add(l1).left();
        t.add(l2).left();
      }
    },
    text: l1 + l2,
  };
}

/** StatValues.squared — "WxW" + unit suffix. */
function svSquared(value: number, unit: string): StatValue {
  const fixed = num(value);
  const suffix = unitSuffix(unit);
  const text = `${fixed}x${fixed}${suffix}`;
  return {
    display: (t) => {
      t.add(`${fixed}x${fixed}`);
      t.add(suffix);
    },
    text,
  };
}

/** StatValues.multStat — colored multiplier. */
function multStatText(val: number): string {
  return `${val >= 1 ? '[stat]' : '[negstat]'}${autoFixed(val, 2)}`;
}

/** StatValues.multiplierModifier(value) — multStat + "x" unit (merged). */
function svMultModifier(value: number): StatValue {
  const l1 = multStatText(value);
  const l2 = unitSuffix('multiplier');
  return {
    display: (t) => { t.add(l1 + l2).left(); },
    text: l1 + l2,
  };
}

/** StatValues.ammoStat — colored "+x"/"x" modifier. */
function ammoStat(val: number): string {
  return `${val > 0 ? '[stat]+' : '[negstat]'}${autoFixed(val, 1)}`;
}

/**
 * StatValues.withTooltip — a content image that opens ContentInfoDialog on
 * click (Java: Vars.ui.content.show(content)) with a name tooltip.
 * Java StatValues.java L206-216: tooltip + hand cursor listeners are added
 * ONLY on desktop (`if(!mobile)`); mobile keeps the plain click-to-info.
 */
function contentImageCell(c: UnlockableContent, tooltip = true): Image {
  const img = new Image(contentIcon(c), 'fit');
  img.setColor(Color.lightGray.cpy());
  if (tooltip && !Vars.mobile) img.tooltipText = contentName(c);
  if (!isHiddenContent(c)) {
    img.clicked(() => showContentInfo(c));
  }
  return img;
}

/** StatValues.stack(region, amount, content, tooltip) — icon + amount overlay. */
function itemStackElement(stack: ItemStack, tooltip = true): Stack {
  const stackEl = new Stack();
  const iconTable = new Table();
  iconTable.left();
  iconTable.add(new Image(contentIcon(stack.item), 'fit')).size(32);
  stackEl.add(iconTable);
  if (stack.amount !== 0) {
    const overlay = new Table();
    overlay.left().bottom();
    overlay.add(stack.amount >= 1000 ? formatAmount(stack.amount) : `${stack.amount}`)
      .name('stack amount');
    (overlay.getCells()[0]!.element as Label).setStyle(Styles.outlineLabel);
    overlay.pack();
    stackEl.add(overlay);
  }
  if (tooltip && !Vars.mobile) stackEl.tooltipText = contentName(stack.item);
  if (!isHiddenContent(stack.item)) stackEl.clicked(() => showContentInfo(stack.item));
  return stackEl;
}

/** StatValues.stack(UnlockableContent, amount) — payload stack icon + amount
 *  overlay (StatValues.java L260-262 → private stack L230-250; same layout as
 *  itemStackElement — used by UnitAssembler payload requirements). */
function payloadStackElement(c: UnlockableContent, amount: number, tooltip = true): Stack {
  const stackEl = new Stack();
  const iconTable = new Table();
  iconTable.left();
  iconTable.add(new Image(contentIcon(c), 'fit')).size(32);
  stackEl.add(iconTable);
  if (amount !== 0) {
    const overlay = new Table();
    overlay.left().bottom();
    overlay.add(amount >= 1000 ? formatAmount(amount) : `${amount}`)
      .name('stack amount');
    (overlay.getCells()[0]!.element as Label).setStyle(Styles.outlineLabel);
    overlay.pack();
    stackEl.add(overlay);
  }
  if (tooltip && !Vars.mobile) stackEl.tooltipText = contentName(c);
  if (!isHiddenContent(c)) stackEl.clicked(() => showContentInfo(c));
  return stackEl;
}

/** StatValues.displayItem(item, amount, showName) — stack + name. */
function displayItemElement(item: Item, amount: number, showName: boolean): Table {
  const t = new Table();
  t.add(itemStackElement(new ItemStack(item, amount), !showName));
  if (showName) {
    // Java quirk: padLeft(4 + amount > 99 ? 4 : 0) parses as (4+amount>99)?4:0
    t.add(contentName(item)).padLeft(4 + amount > 99 ? 4 : 0);
  }
  return t;
}

/** StatValues.displayItem(item, amount, timePeriod, showName) — stack + "/sec" rate. */
function displayItemPeriodElement(item: Item, amount: number, timePeriod: number, showName: boolean): Table {
  const t = new Table();
  t.add(itemStackElement(new ItemStack(item, amount), !showName));
  t.add(`${showName ? `${contentName(item)}\n` : ''}[lightgray]${autoFixed(amount / (timePeriod / 60), 3)}${unitSuffix('perSecond')}`)
    .padLeft(2).padRight(5);
  (t.getCells()[1]!.element as Label).setStyle(Styles.outlineLabel);
  return t;
}

/** StatValues.displayItemPercent — stack + "N%". */
function displayItemPercentElement(item: Item, percentValue: number, showName: boolean): Table {
  const t = new Table();
  t.add(itemStackElement(new ItemStack(item, 0), !showName));
  t.add(`${showName ? `${contentName(item)}\n` : ''}[lightgray]${percentValue}%`).padLeft(2).padRight(5);
  (t.getCells()[1]!.element as Label).setStyle(Styles.outlineLabel);
  return t;
}

/** StatValues.displayLiquid — icon stack + amount overlay + "/sec" + name. */
function displayLiquidElement(liquid: Liquid, amount: number, perSecond: boolean): Table {
  const t = new Table();
  const stackEl = new Stack();
  stackEl.add(new Image(contentIcon(liquid), 'fit'));
  if (amount !== 0) {
    const overlay = new Table();
    overlay.left().bottom();
    overlay.add(autoFixed(amount, 3));
    (overlay.getCells()[0]!.element as Label).setStyle(Styles.outlineLabel);
    stackEl.add(overlay);
  }
  stackEl.tooltipText = contentName(liquid);
  if (!isHiddenContent(liquid)) stackEl.clicked(() => showContentInfo(liquid));
  t.add(stackEl).size(iconMed)
    .padRight(3 + (amount !== 0 ? (autoFixed(amount, 3).length - 1) * 10 : 0));
  if (perSecond && amount !== 0) {
    t.add(unitSuffix('perSecond')).padLeft(2).padRight(5).color(Color.lightGray.cpy());
    (t.getCells()[t.getCells().length - 1]!.element as Label).setStyle(Styles.outlineLabel);
  }
  t.add(contentName(liquid));
  return t;
}

/** StatValues.items(stacks, displayName) — one displayItem per stack. */
function svItems(stacks: ItemStack[], displayName = true): StatValue {
  return {
    display: (t) => {
      for (const stack of stacks) {
        t.add(displayItemElement(stack.item, stack.amount, displayName)).padRight(5);
      }
    },
    text: stacks.map((s) => `${emoji(s.item)}${contentName(s.item)} [lightgray]${s.amount}[]`).join('  '),
  };
}

/** StatValues.items(timePeriod, stacks) — per-second rates. */
function svItemsPeriod(timePeriod: number, stacks: ItemStack[]): StatValue {
  return {
    display: (t) => {
      for (const stack of stacks) {
        t.add(displayItemPeriodElement(stack.item, stack.amount, timePeriod, true)).padRight(5);
      }
    },
    text: stacks.map((s) => `${emoji(s.item)}${contentName(s.item)} [lightgray]${autoFixed(s.amount / (timePeriod / 60), 3)}/sec[]`).join('  '),
  };
}

/** Unlocked + visible items passing `filter`, in content id order. */
function filterItems(filter: (item: Item) => boolean): Item[] {
  return (content.byType(ContentType.item) as Item[]).filter(
    (i) => filter(i) && contentUnlocked(i) && !isHiddenContent(i));
}

/** Unlocked + visible liquids passing `filter`, in content id order. */
function filterLiquids(filter: (liquid: Liquid) => boolean): Liquid[] {
  return (content.byType(ContentType.liquid) as Liquid[]).filter(
    (l) => filter(l) && contentUnlocked(l) && !isHiddenContent(l));
}

/** ALL liquids passing `filter` (NO unlock/hidden gate) — Java StatValues
 *  boosters/speedBoosters iterate content.liquids() with the filter only
 *  (StatValues.java L443-445 / L510-512); hidden coolant liquids must still
 *  show their reload-boost panel. */
function allLiquids(filter: (liquid: Liquid) => boolean): Liquid[] {
  return (content.byType(ContentType.liquid) as Liquid[]).filter(filter);
}

/** StatValues.items(timePeriod, filter) — icon list joined by "/". */
function svItemsFilter(timePeriod: number, filter: (item: Item) => boolean): StatValue {
  const list = filterItems(filter);
  return {
    display: (t) => {
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        t.add(timePeriod <= 0
          ? displayItemElement(item, 0, true)
          : displayItemPeriodElement(item, 1, timePeriod, true)).padRight(5);
        if (i !== list.length - 1) t.add('/');
      }
    },
    text: list.map((i) => `${emoji(i)}${contentName(i)}`).join('/'),
  };
}

/** StatValues.liquids(timePeriod, perSecond, stacks). */
function svLiquids(timePeriod: number, perSecond: boolean, stacks: LiquidStack[]): StatValue {
  return {
    display: (t) => {
      for (const stack of stacks) {
        t.add(displayLiquidElement(stack.liquid, stack.amount * (timePeriod > 0 ? 60 / timePeriod : 1), perSecond)).padRight(5);
      }
    },
    text: stacks.map((s) => `${emoji(s.liquid)}${contentName(s.liquid)}`).join('  '),
  };
}

/** StatValues.liquids(filter, amount, perSecond) — matching liquids joined by "/". */
function svLiquidsFilter(filter: (liquid: Liquid) => boolean, amount: number, perSecond: boolean): StatValue {
  const list = filterLiquids(filter);
  return {
    display: (t) => {
      for (let i = 0; i < list.length; i++) {
        t.add(displayLiquidElement(list[i], amount, perSecond)).padRight(5);
        if (i !== list.length - 1) t.add('/');
      }
    },
    text: list.map((l) => `${emoji(l)}${contentName(l)}`).join('/'),
  };
}

/** StatValues.liquid(liquid, amount, perSecond). */
function svLiquid(liquid: Liquid, amount: number, perSecond: boolean): StatValue {
  return {
    display: (t) => { t.add(displayLiquidElement(liquid, amount, perSecond)).left(); },
    text: `${emoji(liquid)}${contentName(liquid)}${perSecond ? ' /sec' : ''}`,
  };
}

/** StatValues.content(Seq) — icon + name list, 5 per row (immunities etc.). */
function svContentList(list: UnlockableContent[], noneText = '@none.inmap'): StatValue {
  const sorted = [...list].sort((a, b) => a.id - b.id);
  return {
    display: (t) => {
      t.table((l) => {
        l.left();
        let any = false;
        for (let i = 0; i < sorted.length; i++) {
          const item = sorted[i];
          any = true;
          const icon = contentIcon(item);
          if (icon != null) {
            l.add(contentImageCell(item, false)).size(iconSmall).padRight(2).padLeft(2).padTop(3).padBottom(3);
            l.add(contentName(item)).left().padLeft(1).padRight(4);
          } else {
            l.add(contentName(item)).left().padLeft(1).padRight(4).colspan(2);
          }
          if (i % 5 === 4) l.row();
        }
        if (!any) l.add(noneText);
      });
    },
    text: sorted.map((c) => `${emoji(c)}${contentName(c)}`).join(', '),
  };
}

/** StatValues.statusEffects(list) — content() with "@none". */
function svStatusEffects(list: StatusEffect[]): StatValue {
  return svContentList(list, '@none');
}

/** StatValues.boosters — per-liquid reload boost panels (turret coolant). */
function svBoosters(
  reload: number,
  maxUsed: number,
  multiplier: number,
  baseReload: boolean,
  filter: (liquid: Liquid) => boolean,
): StatValue {
  return {
    display: (table) => {
      table.row();
      table.table((c) => {
        // Java: content.liquids() with the filter only — no unlocked/hidden
        // gate (StatValues.java L443-445).
        for (const liquid of allLiquids(filter)) {
          c.table(Styles.grayPanel, (b) => {
            b.add(contentImageCell(liquid, false)).size(40).pad(10).left();
            b.table((info) => {
              info.add(contentName(liquid)).left().row();
              info.add(`${autoFixed(maxUsed * 60, 2)}${unitSuffix('perSecond')}`).left().color(Color.lightGray.cpy());
            });
            b.table((bt) => {
              bt.right().defaults().padRight(3).left();
              const reloadRate = (baseReload ? 1 : 0) + maxUsed * multiplier * liquid.heatCapacity;
              const standardReload = baseReload ? reload : reload / (maxUsed * multiplier * 0.4);
              const result = standardReload / (reload / reloadRate);
              bt.add(bundleF('bullet.reload', [autoFixed(result * 100, 2)])).pad(5);
            }).right().grow().pad(10).padRight(15);
          }).growX().pad(5).row();
        }
      }).growX().colspan(table.getColumns());
      table.row();
    },
  };
}

/**
 * StatValues.itemEffMultiplier — per-item gray panels with efficiency and
 * consumption rate (item burners / cyclotrons).
 */
function svItemEffMultiplier(
  efficiency: (item: Item) => number,
  timePeriod: number,
  filter: (item: Item) => boolean,
  itemDurationMultipliers?: Map<Item, number>,
): StatValue {
  return {
    display: (table) => {
      const cells = table.getCells();
      if (cells.length > 0) cells[cells.length - 1]!.growX(); // push list to the left
      table.row();
      table.table((c) => {
        for (const item of filterItems(filter)) {
          const timeMultiplier = itemDurationMultipliers?.get(item) ?? 1;
          const time = 1 / (timePeriod * timeMultiplier / 60);
          c.table(Styles.grayPanel, (b) => {
            b.add(new Image(contentIcon(item), 'fit')).size(40).pad(10).left();
            b.add(`${contentName(item)}${timePeriod > 0 ? `\n[lightgray]${autoFixed(time, time < 0.01 ? 4 : 2)}${unitSuffix('perSecond')}` : ''}`).left().grow();
            b.add(bundleF('stat.efficiency', [num(efficiency(item) * 100)])).right().pad(10).padRight(15);
          }).growX().pad(5).row();
        }
      }).growX().colspan(table.getColumns()).row();
    },
  };
}

/** StatValues.drillables — per-block gray panels with drill speed. */
function svDrillables(
  drillTime: number,
  drillMultiplier: number,
  size: number,
  multipliers: Map<Item, number> | null,
  filter: (block: Block) => boolean,
): StatValue {
  const blocks = (content.byType(ContentType.block) as Block[]).filter((b) => filter(b));
  return {
    display: (table) => {
      table.row();
      table.table((c) => {
        let i = 0;
        for (const block of blocks) {
          c.table(Styles.grayPanel, (b) => {
            b.add(new Image(contentIcon(block), 'fit')).size(40).pad(10).left();
            b.table((info) => {
              info.left();
              info.add(contentName(block)).left().row();
              if (block.itemDrop != null) {
                const lbl = info.add(emoji(block.itemDrop)).left();
                lbl.element!.tooltipText = contentName(block.itemDrop);
              }
            }).grow();
            if (multipliers != null && block.itemDrop != null) {
              const speed = 60 / (Math.max(drillTime + drillMultiplier * block.itemDrop.hardness, drillTime)
                / (multipliers.get(block.itemDrop) ?? 1)) * size;
              b.add(`${autoFixed(speed, 2)}${unitSuffix('perSecond')}`).right().pad(10).padRight(15).color(Color.lightGray.cpy());
            }
          }).growX().pad(5);
          if (++i % 2 === 0) c.row();
        }
      }).growX().colspan(table.getColumns());
    },
  };
}

/** StatValues.speedBoosters — liquid booster gray panels (drills / repair points). */
function svSpeedBoosters(
  unitText: string,
  amount: number,
  speed: number,
  strength: boolean,
  filter: (liquid: Liquid) => boolean,
): StatValue {
  return {
    display: (table) => {
      table.row();
      table.table((c) => {
        // Java: content.liquids() with the filter only — no unlocked/hidden
        // gate (StatValues.java L510-512).
        for (const liquid of allLiquids(filter)) {
          c.table(Styles.grayPanel, (b) => {
            b.add(contentImageCell(liquid, false)).size(40).pad(10).left();
            b.table((info) => {
              info.add(contentName(liquid)).left().row();
              info.add(`${autoFixed(amount * 60, 2)}${unitSuffix('perSecond')}`).left().color(Color.lightGray.cpy());
            });
            b.table((bt) => {
              bt.right().defaults().padRight(3).left();
              if (speed !== Number.POSITIVE_INFINITY) {
                const value = speed * (strength ? liquid.heatCapacity : 1) + (strength ? 1 : 0);
                bt.add(unitText.split('{0}').join(`[stat]${autoFixed(value, 2)}[lightgray]`)).pad(5);
              }
            }).right().grow().pad(10).padRight(15);
          }).growX().pad(5).row();
        }
      }).growX().colspan(table.getColumns());
      table.row();
    },
  };
}

/** StatValues.itemBoosters — item booster gray panels (projectors / force fields). */
function svItemBoosters(
  unitText: string,
  timePeriod: number,
  speedBoost: number,
  rangeBoost: number,
  items: ItemStack[],
): StatValue {
  return {
    display: (table) => {
      table.row();
      table.table((c) => {
        c.table(Styles.grayPanel, (b) => {
          b.table((it) => {
            for (const stack of items) {
              if (timePeriod < 0) {
                it.add(displayItemElement(stack.item, stack.amount, true)).pad(10).padLeft(15).left();
              } else {
                it.add(displayItemPeriodElement(stack.item, stack.amount, timePeriod, true)).pad(10).padLeft(15).left();
              }
              it.row();
            }
          }).left();
          b.table((bt) => {
            bt.right().defaults().padRight(3).left();
            if (rangeBoost !== 0) {
              bt.add(`[lightgray]+[stat]${autoFixed(rangeBoost / tilesize, 2)}[lightgray] ${bundleGet('unit.blocks', 'blocks')}`).row();
            }
            if (speedBoost !== 0) {
              // Java StatValues.java L550 — "[lightgray]" + unit.replace(...)
              bt.add(`[lightgray]${unitText.split('{0}').join(`[stat]${autoFixed(speedBoost, 2)}[lightgray]`)}`);
            }
          }).right().top().grow().pad(10).padRight(15);
        }).growX().pad(5).padBottom(-5).row();
      }).growX().colspan(table.getColumns());
      table.row();
    },
  };
}

/** StatValues.blockEfficiency (StatValues.java L313-317) — block icon with a
 *  percentage overlay (top-right, outlineLabel, sign by startZero). */
function svBlockEfficiency(block: Block, multiplier: number, startZero: boolean): StatValue {
  return {
    display: (t) => {
      t.stack(
        new Image(contentIcon(block), 'fit'),
        new Table((ot) => {
          ot.top().right();
          const cell = ot.add(`${multiplier < 0 ? '[scarlet]' : startZero ? '[accent]' : '[accent]+'}${Math.trunc(multiplier * 100)}%`);
          (cell.element as Label).setStyle(Styles.outlineLabel);
        }),
      ).maxSize(64);
    },
  };
}

/** StatValues.blocks(attr, floating, scale, startZero, checkFloors=true)
 *  (StatValues.java L321-368): in-game renders the present attribute tiles
 *  (blockEfficiency stacks sorted by attribute, 5 per row; "@none.inmap" when
 *  none present); in menus shows "@stat.showinmap". Rebuilds on map change. */
function svTiles(
  attr: string,
  floating: boolean,
  scale: number,
  startZero: boolean,
  checkFloors = true,
): StatValue {
  return {
    display: (table) => {
      table.table((c) => {
        let lastMap: unknown = null;
        const rebuild = () => {
          c.clearChildren();
          c.left();

          if (state.isGame) {
            // Java indexer.isBlockPresent (BlockIndexer.java L276-278) marks
            // floorID + overlayID + blockID for every tile (L637-643) — no port
            // indexer, so scan the tile array directly (same result set).
            const present = new Set<number>();
            for (const tile of world.tiles.array) {
              if (tile === null) continue;
              present.add(tile.floorID);
              present.add(tile.overlayID);
              present.add(tile.blockID);
            }

            // Java L337-339: (!checkFloors || Floor) && present && attr != 0 &&
            // !(deep && !floating) — deep = drownTime > 0 (Floor.java L328-330).
            const blocks = (content.byType(ContentType.block) as Block[])
              .filter((block) => (!checkFloors || block instanceof FloorBlock)
                && present.has(block.id)
                && block.attributes.get(attr) !== 0
                && !((block instanceof FloorBlock && block.drownTime > 0) && !floating))
              .sort((f, g) => f.attributes.get(attr) - g.attributes.get(attr));

            if (blocks.length > 0) {
              let i = 0;
              for (const block of blocks) {
                svBlockEfficiency(block, block.attributes.get(attr) * scale, startZero).display(c);
                if (++i % 5 === 0) {
                  c.row();
                }
              }
            } else {
              c.add('@none.inmap');
            }
          } else {
            c.add(bundleGet('stat.showinmap', '<load map to show>'));
          }
        };

        rebuild();

        // Java L361-367: rebuild when the map changes.
        c.update(() => {
          const current = state.isGame ? state.map : null;
          if (current !== lastMap) {
            rebuild();
            lastMap = current;
          }
        });
      });
    },
    text: bundleGet('stat.showinmap', '<load map to show>'),
  };
}

// ---------------------------------------------------------------------------
// ammo stats (StatValues.ammo) — shared by turret ammo + unit weapons
// ---------------------------------------------------------------------------

/**
 * The per-bullet stat lines of StatValues.ammo() (compact = unit weapons:
 * no icon title row / multiplier / range change / reload).
 * `turretMultiplierShown` is the Java L692 guard tail for turret-keyed
 * panels: `(!(t instanceof Turret turret) || turret.displayAmmoMultiplier)`.
 */
function ammoStatLines(bt: Table, type: BulletType, compact: boolean, turretMultiplierShown = true): void {
  // sep() = row() + add(text)
  const sep = (text: string): Cell<SceneElement> => {
    bt.row();
    return bt.add(text);
  };

  if (type.damage > 0 && (type.collides || type.splashDamage <= 0)) {
    const cont = type.continuousDamage();
    sep(bundleF('bullet.damage', [type.damage]) + (cont > 0
      ? `[lightgray] ~ [stat]${bundleF('bullet.damage', [cont])}${unitSuffix('perSecond')}` : ''));
  }

  if (type.buildingDamageMultiplier !== 1) {
    sep(bundleF('bullet.buildingdamage', [ammoStat(Math.trunc(type.buildingDamageMultiplier * 100 - 100))]));
  }

  if (type.rangeChange !== 0 && !compact) {
    sep(bundleF('bullet.range', [ammoStat(type.rangeChange / tilesize)]));
  }

  if (type.shieldDamageMultiplier !== 1) {
    sep(bundleF('bullet.shielddamage', [ammoStat(Math.trunc(type.shieldDamageMultiplier * 100 - 100))]));
  }

  if (type.splashDamage > 0) {
    sep(bundleF('bullet.splashdamage', [Math.trunc(type.splashDamage), fixedStr(type.splashDamageRadius / tilesize, 1)]));
  }

  // Java StatValues.java L692 — statLiquidConsumed <= 0 && !compact &&
  // ammoMultiplier != 1 && type.displayAmmoMultiplier && turret guard
  if (type.statLiquidConsumed <= 0 && !compact && !nearlyEqual(type.ammoMultiplier, 1) && type.displayAmmoMultiplier && turretMultiplierShown) {
    sep(bundleF('bullet.multiplier', [Math.trunc(type.ammoMultiplier)]));
  }

  if (!compact && !nearlyEqual(type.reloadMultiplier, 1)) {
    sep(bundleF('bullet.reload', [ammoStat(Math.trunc(type.reloadMultiplier * 100 - 100))]));
  }

  if (type.knockback > 0) {
    sep(bundleF('bullet.knockback', [autoFixed(type.knockback, 2)]));
  }

  if (type.healPercent > 0) {
    sep(bundleF('bullet.healpercent', [autoFixed(type.healPercent, 2)]));
  }

  if (type.healAmount > 0) {
    sep(bundleF('bullet.healamount', [autoFixed(type.healAmount, 2)]));
  }

  if (type.pierce || type.pierceCap !== -1) {
    sep(type.pierceCap === -1 ? bundleGet('bullet.infinitepierce', 'pierce') : bundleF('bullet.pierce', [type.pierceCap]));
  }

  if (type.incendAmount > 0) {
    sep(bundleGet('bullet.incendiary', 'incendiary'));
  }

  if (type.homingPower > 0.01) {
    sep(bundleGet('bullet.homing', 'homing'));
  }

  if (type.lightning > 0) {
    sep(bundleF('bullet.lightning', [type.lightning, type.lightningDamage < 0 ? type.damage : type.lightningDamage]));
  }

  const laser = type as LaserBulletType;
  if (laser.lightningSpacing != null && laser.lightningSpacing > 0) {
    const count = Math.trunc(laser.length / laser.lightningSpacing) * 2 + 2;
    const dmg = laser.lightningDamage < 0 ? laser.damage : laser.lightningDamage;
    sep(bundleF('bullet.lightning', [count, dmg]));
    bt.row();
    bt.table((nt) => {
      nt.add(new Image(Icon.arrowNoteSmall ?? Icon.info ?? null, 'fit')).size(15).color(Pal.stat.cpy()).padRight(6).padLeft(12);
      nt.add(bundleF('bullet.lightninginterval', [autoFixed(laser.lightningSpacing / tilesize, 2), autoFixed(laser.lightningLength, 2)]));
    }).left();
  }

  const emp = type as EmpBulletType;
  if (emp.radius != null && emp.radius > 0) {
    sep(bundleF('bullet.empradius', [fixedStr(emp.radius / tilesize, 1)]));
    if (emp.timeDuration > 0 && emp.timeIncrease > 1) {
      sep(`${bundleF('bullet.empboost', [autoFixed(emp.timeIncrease * 100, 2), autoFixed(emp.timeDuration / 60, 1)])} ${bundleGet('unit.seconds', 'seconds')}`);
    }
    if (emp.timeDuration > 0 && emp.powerSclDecrease < 1) {
      sep(`${bundleF('bullet.empslowdown', [`${emp.powerSclDecrease < 1 ? '[negstat]' : ''}${autoFixed((emp.powerSclDecrease - 1) * 100, 2)}`, autoFixed(emp.timeDuration / 60, 1)])} ${bundleGet('unit.seconds', 'seconds')}`);
    }
    if (!nearlyEqual(emp.powerDamageScl, 1)) {
      sep(bundleF('bullet.empdamage', [autoFixed(emp.powerDamageScl * 100, 2)]));
    }
    if (emp.hitUnits) {
      sep(bundleF('bullet.empunitdamage', [`${emp.unitDamageScl < 1 ? '[negstat]' : ''}${autoFixed(emp.unitDamageScl * 100, 2)}`]));
    }
  }

  if (type.pierceArmor) {
    sep(bundleGet('bullet.armorpierce', 'armor piercing'));
  } else {
    if (type.armorMultiplier !== 1) {
      if (type.armorMultiplier > 1) {
        sep(bundleF('bullet.armorweakness', [type.armorMultiplier]));
      } else if (Math.sign(type.armorMultiplier) === 1) {
        sep(bundleF('bullet.partialarmorpierce', [Math.trunc((1 - type.armorMultiplier) * 100)]));
      } else {
        sep(bundleF('bullet.antiarmor', [-type.armorMultiplier]));
      }
    }
    if (type.blockArmorMultiplier !== 1) {
      if (type.blockArmorMultiplier > 1) {
        sep(bundleF('bullet.blockarmorweakness', [type.blockArmorMultiplier]));
      } else if (Math.sign(type.blockArmorMultiplier) === 1) {
        sep(bundleF('bullet.blockpartialarmorpierce', [Math.trunc((1 - type.blockArmorMultiplier) * 100)]));
      } else {
        sep(bundleF('bullet.blockantiarmor', [-type.blockArmorMultiplier]));
      }
    }
  }

  if (type.maxDamageFraction > 0) {
    sep(bundleF('bullet.maxdamagefraction', [Math.trunc(type.maxDamageFraction * 100)]));
  }

  if (type.suppressionRange > 0) {
    sep(bundleF('bullet.suppression', [autoFixed(type.suppressionDuration / 60, 2), fixedStr(type.suppressionRange / tilesize, 1)]));
  }

  if (type.status != null && type.status.name !== 'none') {
    const duration = type.status.reactive
      ? ''
      : `[lightgray] ~ [stat]${autoFixed(type.statusDuration / 60, 1)}[lightgray] ${bundleGet('unit.seconds', 'seconds')}`;
    const cell = sep(`${type.status.reactive || !hasEmoji(type.status) ? '' : emoji(type.status)}[stat]${contentName(type.status)}${duration}`);
    cell.element!.tooltipText = contentName(type.status);
  }

  if (!type.targetMissiles) {
    sep(bundleGet('bullet.notargetsmissiles', 'ignores missiles'));
  }
  if (!type.targetBlocks) {
    sep(bundleGet('bullet.notargetsbuildings', 'ignores buildings'));
  }
  // interval/frag/spawn-bullet collapsers: omitted (see header deviation note)
}

function nearlyEqual(a: number, b: number, margin = 0.001): boolean {
  return Math.abs(a - b) <= margin * Math.max(Math.abs(a), Math.abs(b));
}

/** StatValues.ammo(map, blockName) — per-key gray panels (items/liquids/units). */
function svAmmo(entries: [UnlockableContent, AmmoData][], blockName?: string): StatValue {
  const sorted = [...entries].sort((a, b) => a[0].id - b[0].id);
  return {
    display: (table) => {
      table.row();
      for (const [item, data] of sorted) {
        const type = bulletFromAmmoData(data);
        if (type == null) continue;
        if (type.spawnUnit != null && type.spawnUnit.weapons.length > 0) {
          // Java: re-dispatch with the spawned unit's first weapon bullet (compact)
          const spawnType = type.spawnUnit.weapons[0].bullet;
          if (spawnType != null) {
            table.table(Styles.grayPanel, (bt) => {
              ammoStatLines(bt, spawnType, true);
            }).padLeft(5).padTop(5).padBottom(0).growX().margin(0);
            table.row();
          }
          continue;
        }
        table.table(Styles.grayPanel, (bt) => {
          bt.left().top().defaults().padRight(3).left();
          bt.table((title) => {
            title.add(contentImageCell(item, false)).size(iconSmall).padRight(4).right().top();
            title.add(contentName(item)).padRight(10).left().top();
            // Java StatValues.java L648-651 — liquid-consumed "/sec" title
            // suffix (fixValue = Strings.autoFixed(v, 3))
            if (type.displayAmmoMultiplier && type.statLiquidConsumed > 0) {
              title.add(`[stat]${autoFixed(type.statLiquidConsumed / type.ammoMultiplier * 60, 3)} [lightgray]${unitSuffix('perSecond')}`);
            }
          });
          bt.row();
          if (blockName != null) {
            const key = `block.${blockName}.${item.name}.info`;
            if (Core.bundle != null && Core.bundle.has(key)) {
              bt.table((desc) => {
                desc.add(new Image(Icon.info ?? null, 'fit')).size(20).color(Color.lightGray.cpy()).padRight(8).padLeft(12);
                desc.add(`[lightgray]${Core.bundle!.get(key)}`);
              });
              bt.row();
              bt.add().height(10);
              bt.row();
            }
          }
          ammoStatLines(bt, type, false);
        }).padLeft(5).padTop(5).padBottom(5).growX().margin(10);
        table.row();
      }
    },
  };
}

/**
 * StatValues.ammo for a single bullet with a TURRET key (Java
 * ammo(ObjectMap.of(turret, shootType))) — non-compact panel, no title row
 * (the key is a Turret).
 */
function svAmmoTurret(data: AmmoData | null | undefined, turretMultiplierShown = true): StatValue {
  return {
    display: (table) => {
      const type = bulletFromAmmoData((data ?? null) as AmmoData);
      if (type == null) return;
      table.row();
      table.table(Styles.grayPanel, (bt) => {
        bt.left().top().defaults().padRight(3).left();
        ammoStatLines(bt, type, false, turretMultiplierShown);
      }).padLeft(5).padTop(5).padBottom(5).growX().margin(10);
      table.row();
    },
  };
}

/** StatValues.weapons — per-weapon gray panels (preview + inaccuracy/reload + ammo). */
function svWeapons(unit: UnitType, weapons: Weapon[]): StatValue {
  void unit;
  return {
    display: (table) => {
      table.row();
      for (const weapon of weapons) {
        if (weapon.flipSprite || !weapon.display) continue; // flipped weapons get no stats
        let region: TextureRegion | null = null;
        if (weapon.name.length > 0 && Core.atlas != null) {
          region = Core.atlas.opt(`${weapon.name}-preview`) ?? Core.atlas.opt(weapon.name) ?? null;
        }
        table.table(Styles.grayPanel, (w) => {
          w.left().top().defaults().padRight(3).left();
          if (region != null && weapon.showStatSprite) {
            w.add(new Image(new TextureRegionDrawable(region), 'fit')).size(60).left().top();
          }
          w.row();
          weaponAddStats(w, weapon);
        }).growX().pad(5).margin(10);
        table.row();
      }
    },
  };
}

/**
 * Weapon.addStats(u, t) — inaccuracy + reload lines, then the bullet's ammo
 * panel (compact: the ammo map key is the unit).
 */
function weaponAddStats(t: Table, weapon: Weapon): void {
  if (weapon.inaccuracy > 0) {
    t.row();
    t.add(`[lightgray]${statLabel('inaccuracy')}: [white]${Math.trunc(weapon.inaccuracy)} ${bundleGet('unit.degrees', 'degrees')}`);
  }
  if (!weapon.alwaysContinuous && weapon.reload > 0 && !weapon.bullet.killShooter) {
    t.row();
    // Java Weapon.java L186 — "... autoFixed(...) + " " + perSecond"
    t.add(`[lightgray]${statLabel('reload')}: ${weapon.mirror ? '2x ' : ''}[white]${autoFixed((60 / weapon.reload) * weapon.shoot.shots, 2)} ${unitSuffix('perSecond')}`);
  }

  // StatValues.ammo(ObjectMap.of(unit, bullet)) — compact nested panel
  t.row();
  t.table(Styles.grayPanel, (bt) => {
    bt.left().top().defaults().padRight(3).left();
    ammoStatLines(bt, weapon.bullet, true);
  }).padLeft(5).padTop(5).padBottom(0).growX().margin(0);
  t.row();
}

/** StatValues.abilities — per-ability gray panels (Ability.display). */
function svAbilities(abilities: Ability[]): StatValue {
  return {
    display: (table) => {
      table.row();
      table.table((t) => {
        let count = 0;
        for (const ability of abilities) {
          if (ability.display) {
            abilityDisplay(ability, t);
            if (++count === 2) {
              count = 0;
              t.row();
            }
          }
        }
      });
    },
  };
}

// ===========================================================================
// setStats() ports — per content type (Java sources in each comment)
// ===========================================================================

/** Java Block: health defaults to scaledHealth*size*size when unset (-1). */
function blockHealth(b: Block): number {
  if (b.health > 0) return b.health;
  return (b.scaledHealth > 0 ? b.scaledHealth : 40) * b.size * b.size;
}

/** Build the Java Stats object of a content (checkStats → setStats). */
export function buildStats(c: UnlockableContent): Stats {
  const stats = new Stats();
  if (c instanceof Block) {
    blockSetStats(stats, c);
  } else if (c instanceof UnitType) {
    unitSetStats(stats, c);
  } else if (c instanceof Item) {
    itemSetStats(stats, c);
  } else if (c instanceof Liquid) {
    liquidSetStats(stats, c);
  } else if (c instanceof StatusEffect) {
    statusSetStats(stats, c);
  }
  return stats;
}

/** Java Item.setStats(). */
function itemSetStats(stats: Stats, i: Item): void {
  stats.addPercent(Stat.explosiveness, i.explosiveness);
  stats.addPercent(Stat.flammability, i.flammability);
  stats.addPercent(Stat.radioactivity, i.radioactivity);
  stats.addPercent(Stat.charge, i.charge);
}

/** Java Liquid.setStats(). */
function liquidSetStats(stats: Stats, l: Liquid): void {
  stats.addPercent(Stat.explosiveness, l.explosiveness);
  stats.addPercent(Stat.flammability, l.flammability);
  stats.addPercent(Stat.temperature, l.temperature);
  stats.addPercent(Stat.heatCapacity, l.heatCapacity);
  stats.addPercent(Stat.viscosity, l.viscosity);
}

/** Java StatusEffect.setStats(). */
function statusSetStats(stats: Stats, s: StatusEffect): void {
  if (s.damageMultiplier !== 1) stats.addMultModifier(Stat.damageMultiplier, s.damageMultiplier);
  if (s.healthMultiplier !== 1) stats.addMultModifier(Stat.healthMultiplier, s.healthMultiplier);
  if (s.speedMultiplier !== 1) stats.addMultModifier(Stat.speedMultiplier, s.speedMultiplier);
  if (s.reloadMultiplier !== 1) stats.addMultModifier(Stat.reloadMultiplier, s.reloadMultiplier);
  if (s.buildSpeedMultiplier !== 1) stats.addMultModifier(Stat.buildSpeedMultiplier, s.buildSpeedMultiplier);
  if (s.damage > 0) stats.addNumber(Stat.damage, s.damage * 60, 'perSecond');
  if (s.damage < 0) stats.addNumber(Stat.healing, -s.damage * 60, 'perSecond');

  const sAny = s as unknown as {
    intervalDamageTime?: number; intervalDamage?: number;
    transitionDamage?: number; reactive?: boolean;
  };
  if ((sAny.intervalDamageTime ?? 0) > 0 && (sAny.intervalDamage ?? 0) > 0) {
    stats.addNumber(Stat.damage, sAny.intervalDamage!);
    stats.addNumber(Stat.frequency, 60 / sAny.intervalDamageTime!, 'perSecond');
  }

  for (const e of [...s.opposites].sort((a, b) => a.id - b.id)) {
    stats.add(Stat.opposites, svString(`${emoji(e)}${contentName(e)}`));
  }

  let reacts = false;
  if (sAny.reactive === true) {
    // Java: find the effect whose affinities contain this one
    const other = (content.byType(ContentType.status) as StatusEffect[])
      .find((f) => f.affinities.has(s) && ((f as unknown as { transitionDamage?: number }).transitionDamage ?? 0) > 0);
    if (other != null) {
      const dmg = (other as unknown as { transitionDamage: number }).transitionDamage;
      stats.add(Stat.reactive, svString(`${emoji(other)}${contentName(other)} / [accent]${Math.trunc(dmg)}[lightgray] ${statLabel('damage')}`));
      reacts = true;
    }
  }

  // don't list affinities *and* reactions, as that would be redundant
  if (!reacts) {
    for (const e of [...s.affinities].sort((a, b) => a.id - b.id)) {
      stats.add(Stat.affinities, svString(`${emoji(e)}${contentName(e)}`));
    }
    if (s.affinities.size > 0 && (sAny.transitionDamage ?? 0) !== 0) {
      stats.add(Stat.affinities, svString(`/ [accent]${Math.trunc(sAny.transitionDamage!)} ${statLabel('damage')}`));
    }
  }
}

/** Java UnitType.getFirstRequirements (reconstructor → factory → assembler). */
function unitFirstRequirements(u: UnitType): ItemStack[] | null {
  const blocks = content.byType(ContentType.block) as Block[];
  // reconstructor that upgrades into this unit
  for (const b of blocks) {
    if (b instanceof ReconstructorBlock && b.upgrades.some(([, to]) => to === u.name)) {
      const cons = b.consumers.find((cn) => cn instanceof ConsumeItems) as ConsumeItems | undefined;
      if (cons != null) return cons.items;
    }
  }
  // factory plan
  for (const b of blocks) {
    if (b instanceof UnitFactoryBlock) {
      const plan = b.plans.find((p) => p.unit === u.name);
      if (plan != null) return plan.requirements;
    }
  }
  // assembler plan (PayloadStack[] — Java returns them as item requirements
  // of the payload blocks/units; the port keeps units only)
  for (const b of blocks) {
    if (b instanceof UnitAssemblerBlock) {
      const plan = b.plans.find((p) => p.unit === u.name);
      if (plan != null && plan.requirements.length > 0) {
        const out: ItemStack[] = [];
        for (const stack of plan.requirements) {
          if (stack.unit != null) {
            const unit = content.getByName(ContentType.unit, stack.unit) as UnitType | null;
            if (unit != null) {
              const reqs = unitFirstRequirements(unit);
              if (reqs != null) {
                for (const r of reqs) out.push(new ItemStack(r.item, r.amount * stack.amount));
              }
            }
          }
        }
        return out.length > 0 ? out : null;
      }
    }
  }
  return null;
}

/** Java UnitType.setStats(). */
function unitSetStats(stats: Stats, u: UnitType): void {
  stats.addNumber(Stat.health, u.health);
  stats.addNumber(Stat.armor, u.armor);
  stats.addNumber(Stat.speed, (u.speed * 60) / tilesize, 'tilesSecond');
  stats.add(Stat.size, svSquared(u.hitSize / tilesize, 'blocks'));
  stats.addNumber(Stat.itemCapacity, u.itemCapacity);
  // Java UnitType.java L792 — add(Stat.range, autoFixed(...), StatUnit.blocks)
  // → StatValues.string → arc Strings.format ('@'-only substitution) DROPS the
  // unit arg: vanilla shows the bare number, no "blocks" suffix.
  stats.addString(Stat.range, autoFixed(u.maxRange / tilesize, 1));

  if (u.crushDamage > 0) {
    stats.addNumber(Stat.crushDamage, u.crushDamage * 60 * 5, 'perSecond');
  }

  if (u.legSplashDamage > 0 && u.legSplashRange > 0) {
    stats.add(Stat.legSplashDamage, {
      display: (t) => {
        // Java: bundle.format("bullet.splashdamage", ...).replace("[stat]", "[white]")
        const line = bundleF('bullet.splashdamage', [autoFixed(u.legSplashDamage, 2), autoFixed(u.legSplashRange / tilesize, 2)]);
        t.add(line.split('[stat]').join('[white]') + ` ${bundleGet('unit.perleg', 'per leg')}`);
      },
      text: `${autoFixed(u.legSplashDamage, 2)} area dmg ~ ${autoFixed(u.legSplashRange / tilesize, 2)} tiles per leg`,
    });
  }

  stats.addBool(Stat.targetsAir, u.targetAir);
  stats.addBool(Stat.targetsGround, u.targetGround);

  if (u.abilities.length > 0) {
    stats.add(Stat.abilities, svAbilities(u.abilities));
  }

  stats.addBool(Stat.flying, u.flying);

  if (!u.flying) {
    stats.addBool(Stat.canBoost, u.canBoost);
    if (u.canBoost) {
      stats.addNumber(Stat.boostingSpeed, (u.boostMultiplier * u.speed * 60) / tilesize, 'tilesSecond');
    }
  }

  if (u.mineTier >= 1) {
    stats.addPercent(Stat.mineSpeed, u.mineSpeed);
    stats.add(Stat.mineTier, svDrillables(u.mineSpeed, 1, 1, null, (b) =>
      b.itemDrop != null
      && ((b instanceof FloorBlock && (((b as FloorBlock).wallOre && u.mineWalls) || (!(b as FloorBlock).wallOre && u.mineFloor)))
        || (!(b instanceof FloorBlock) && u.mineWalls))
      && b.itemDrop.hardness <= u.mineTier
      && (!b.playerUnmineable || false)));
  }
  if (u.buildSpeed > 0) {
    stats.addPercent(Stat.buildSpeed, u.buildSpeed);
  }

  if ((u as unknown as { entityComponents?: string[] }).entityComponents?.includes('Payloadc') === true) {
    stats.add(Stat.payloadCapacity, svSquared(Math.sqrt(u.payloadCapacity / (tilesize * tilesize)), 'blocks'));
  }

  const reqs = unitFirstRequirements(u);
  if (reqs != null) {
    stats.add(Stat.buildCost, svItems(reqs));
  }

  if (u.weapons.length > 0) {
    stats.add(Stat.weapons, svWeapons(u, u.weapons));
  }

  if (u.immunities.size > 0) {
    stats.add(Stat.immunities, svStatusEffects([...u.immunities]));
  }
}

/** Java Block.setStats() + consumer displays + per-subclass setStats. */
function blockSetStats(stats: Stats, b: Block): void {
  // Java Block.init(): stats.useCategories = true
  stats.useCategories = true;

  // -- per-class prelude (timePeriod must be set before super.setStats()) ----
  if (b instanceof GenericCrafter) stats.timePeriod = b.craftTime;
  else if (b instanceof MendProjectorBlock) stats.timePeriod = b.useTime;
  else if (b instanceof OverdriveProjectorBlock) stats.timePeriod = b.useTime;
  else if (b instanceof RegenProjectorBlock) stats.timePeriod = (b as unknown as { optionalUseTime?: number }).optionalUseTime ?? 480; // Java default 60f*8f
  else if (b instanceof ForceProjectorBlock) stats.timePeriod = b.phaseUseTime;
  else if (b instanceof ConsumeGeneratorBlock) stats.timePeriod = b.itemDuration;
  else if (b instanceof FrackerBlock) stats.timePeriod = b.itemUseTime;
  else if (b instanceof ReconstructorBlock) stats.timePeriod = b.constructTime;
  else if (b instanceof SeparatorBlock) stats.timePeriod = b.craftTime;

  // -- Block.setStats() ------------------------------------------------------
  stats.addString(Stat.size, `${b.size}x${b.size}`);

  if (b.synthetic()) {
    stats.addNumber(Stat.health, blockHealth(b));
    if (b.armor > 0) stats.addNumber(Stat.armor, b.armor);
  }

  // canBeBuilt(): buildVisibility != hidden && != debugOnly
  const buildable = b.buildVisibility !== BuildVisibility.hidden
    && b.buildVisibility !== BuildVisibility.debugOnly;
  if (buildable && b.requirements.length > 0) {
    stats.addNumber(Stat.buildTime, b.buildTime / 60, 'seconds');
    stats.add(Stat.buildCost, svItems(b.requirements, false));
  }

  if (b.instantTransfer) {
    stats.addNumber(Stat.maxConsecutive, 2);
  }

  for (const cons of b.consumers) {
    consumerDisplay(stats, cons);
  }

  if (b.hasLiquids) stats.addNumber(Stat.liquidCapacity, b.liquidCapacity, 'liquidUnits');
  if (b.hasItems && b.itemCapacity > 0) stats.addNumber(Stat.itemCapacity, b.itemCapacity, 'items');

  // -- per-class extras ------------------------------------------------------
  blockClassStats(stats, b);
}

/** Java Consume.display(stats) for every consumer type the port models. */
function consumerDisplay(stats: Stats, cons: Consume): void {
  // Java LiquidTurret.java L53-55 / ContinuousLiquidTurret.java L50-52: the
  // liquid-ammo consumers override display() with an EMPTY body — no input
  // row in the database (Consume.noStatDisplay flag, set by
  // ConsumeLiquidAmmoDef — W14-F6).
  if (cons.noStatDisplay) return;
  if (cons instanceof ConsumePower) {
    if (cons.buffered) {
      stats.addNumber(Stat.powerCapacity, cons.capacity);
    } else if (cons.usage > 0) {
      stats.addNumber(Stat.powerUse, cons.usage * 60, 'powerSecond');
    }
  } else if (cons instanceof ConsumeItems) {
    stats.add(cons.booster ? Stat.booster : Stat.input,
      stats.timePeriod < 0 ? svItems(cons.items) : svItemsPeriod(stats.timePeriod, cons.items));
  } else if (cons instanceof ConsumeLiquid) {
    stats.add(cons.booster ? Stat.booster : Stat.input, svLiquid(cons.liquid, cons.amount * 60, true));
  } else if (cons instanceof ConsumeLiquidFilterDef) {
    stats.add(cons.booster ? Stat.booster : Stat.input, svLiquidsFilter(cons.liquidFilter, cons.amount * 60, true));
  } else if (cons instanceof ConsumeLiquidsDef) {
    stats.add(cons.booster ? Stat.booster : Stat.input, svLiquids(1, true, cons.liquids));
  } else if (cons instanceof ConsumeItemFilterDef) {
    stats.add(cons.booster ? Stat.booster : Stat.input, svItemsFilter(stats.timePeriod, (i) => cons.filter(i)));
    if (cons instanceof ConsumeItemFlammableDef || cons instanceof ConsumeItemRadioactiveDef) {
      // Java ConsumeItemEfficiency: replace the icon list with eff panels
      stats.remove(cons.booster ? Stat.booster : Stat.input);
      stats.add(cons.booster ? Stat.booster : Stat.input,
        svItemEffMultiplier((i) => cons.itemEfficiencyMultiplier(i), stats.timePeriod, (i) => cons.filter(i)));
    }
  }
  // ConsumeItemPlans/ConsumeItemExplodeDef: no stat display in Java
}

/** Java Block.consumesLiquid(liquid) — any liquid consumer accepts it. */
function blockConsumesLiquid(b: Block, liquid: Liquid): boolean {
  return b.consumers.some((c) => c instanceof ConsumeLiquidBase && c.consumes(liquid));
}

/**
 * Java Drill.init L93-95 merges the single `blockedItem` into `blockedItems`
 * (`Seq.with(blockedItem)`); the setStats filters then check
 * `blockedItems == null || !blockedItems.contains(item)`. The port keeps both
 * fields unmerged (blocks-def GenericDrill), so both are checked here.
 */
function blockedItemsHas(drill: Block, item: Item): boolean {
  const d = drill as unknown as { blockedItem?: Item | null; blockedItems?: readonly Item[] | null };
  if (d.blockedItem === item) return true;
  return Array.isArray(d.blockedItems) && d.blockedItems.includes(item);
}

/** Per-block-subclass setStats() additions (Java world/blocks/**). */
function blockClassStats(stats: Stats, b: Block): void {
  if (b instanceof GenericCrafter) {
    if ((b.hasItems && b.itemCapacity > 0) || b.outputItems != null) {
      stats.addNumber(Stat.productionTime, b.craftTime / 60, 'seconds');
    }
    if (b.outputItems != null) {
      stats.add(Stat.output, svItemsPeriod(b.craftTime, b.outputItems));
    }
    if (b.outputLiquids != null) {
      stats.add(Stat.output, svLiquids(1, true, b.outputLiquids));
    }
    if (b instanceof AttributeCrafter) {
      const attr = (b as unknown as { attribute?: string }).attribute ?? 'heat';
      stats.add(((b as unknown as { baseEfficiency?: number }).baseEfficiency ?? 0) <= 0.0001 ? Stat.tiles : Stat.affinities,
        svTiles(attr, (b as unknown as { floating?: boolean }).floating === true,
          ((b as unknown as { boostScale?: number }).boostScale ?? 1) * b.size * b.size,
          (b as unknown as { displayEfficiency?: boolean }).displayEfficiency !== true));
    }
    if (b instanceof HeatProducerBlock) {
      // Java HeatProducer.setStats (HeatProducer.java L30-34): output heat.
      stats.addNumber(Stat.output, b.heatOutput, 'heatUnits');
    } else if (b instanceof HeatCrafter) {
      // Java HeatCrafter.setStats (HeatCrafter.java L36-41): heat input +
      // max efficiency as an int-cast percent.
      stats.addNumber(Stat.input, b.heatRequirement, 'heatUnits');
      stats.addPercent(Stat.maxEfficiency, b.maxEfficiency);
    }
    return; // crafter subclasses (HeatCrafter etc.) add nothing more here
  }

  if (b instanceof GenericDrill) {
    // Java Drill.setStats L178-181 — drillTier lists the mineable floor ores
    // (filter: Floor && !wallOre && itemDrop && hardness <= tier && !blocked;
    // Java also gates on indexer.isBlockPresent(f) in-game — no block indexer
    // in the port, so in-game lists every matching ore; the menu state matches
    // vanilla exactly, state.isMenu() short-circuits the indexer check).
    stats.add(Stat.drillTier, svDrillables(b.drillTime, (b as unknown as { hardnessDrillMultiplier?: number }).hardnessDrillMultiplier ?? 1,
      b.size * b.size, (b as unknown as { drillMultipliers?: Map<Item, number> }).drillMultipliers ?? null,
      (blk) => blk instanceof FloorBlock && !(blk as FloorBlock).wallOre && blk.itemDrop != null
        && blk.itemDrop.hardness <= b.tier
        && !blockedItemsHas(b, blk.itemDrop)));
    stats.addNumber(Stat.drillSpeed, (60 / b.drillTime) * b.size * b.size, 'itemsSecond');

    // Java BurstDrill.setStats L58-67: super.setStats() runs FIRST (drillTier +
    // drillSpeed above), then the booster stat is replaced with the UNSQUARED
    // intensity (Drill.setStats squares it for the standard drills).
    if (b instanceof BurstDrillBlock) {
      const consBase = b.consumers.find((f) => f instanceof ConsumeLiquidBase && f.booster) as ConsumeLiquidBase | undefined;
      if (consBase != null && b.liquidBoostIntensity !== 1) {
        stats.remove(Stat.booster);
        stats.add(Stat.booster, svSpeedBoosters(
          `{0}${unitSuffix('timesSpeed')}`, consBase.amount, b.liquidBoostIntensity, false,
          (l) => consBase.consumes(l)));
      }
      return;
    }

    if (b.liquidBoostIntensity !== 1) {
      const consBase = b.consumers.find((f) => f instanceof ConsumeLiquidBase && f.booster) as ConsumeLiquidBase | undefined;
      if (consBase != null) {
        stats.remove(Stat.booster);
        stats.add(Stat.booster, svSpeedBoosters(
          `{0}${unitSuffix('timesSpeed')}`, consBase.amount, b.liquidBoostIntensity * b.liquidBoostIntensity, false,
          (l) => consBase.consumes(l)));
      }
    }
    return;
  }

  if (b instanceof BeamDrillBlock) {
    // Java BeamDrill.setStats L122-125 — wall ores + StaticWall drops (e.g.
    // graphitic-wall), with the blockedItems check on both branches.
    stats.add(Stat.drillTier, svDrillables(b.drillTime, 0, b.size,
      (b as unknown as { drillMultipliers?: Map<Item, number> }).drillMultipliers ?? null,
      (blk) => (blk instanceof FloorBlock && (blk as FloorBlock).wallOre && blk.itemDrop != null
        && blk.itemDrop.hardness <= b.tier && !blockedItemsHas(b, blk.itemDrop))
        || (blk instanceof StaticWallBlock && blk.itemDrop != null
          && blk.itemDrop.hardness <= b.tier && !blockedItemsHas(b, blk.itemDrop))));
    stats.addNumber(Stat.drillSpeed, (60 / b.drillTime) * b.size, 'itemsSecond');

    // Java BeamDrill.setStats L133-138: the generic booster row is REPLACED
    // with per-liquid speed panels at the UNSQUARED optionalBoostIntensity
    // (default 2.5 — BeamDrill.java L44).
    if (b.optionalBoostIntensity !== 1) {
      const consBase = b.consumers.find((f) => f instanceof ConsumeLiquidBase && f.booster) as ConsumeLiquidBase | undefined;
      if (consBase != null) {
        stats.replace(Stat.booster, svSpeedBoosters(
          `{0}${unitSuffix('timesSpeed')}`, consBase.amount, b.optionalBoostIntensity, false,
          (l) => consBase.consumes(l)));
      }
    }
    return;
  }

  if (b instanceof FrackerBlock) {
    // Java Fracker extends SolidPump: pump output + attribute tiles first
    stats.remove(Stat.output);
    const result = (b as unknown as { result?: Liquid | null }).result;
    if (result != null) stats.add(Stat.output, svLiquid(result, 60 * b.pumpAmount, true));
    const attr = (b as unknown as { attribute?: string }).attribute;
    if (attr != null) {
      stats.add(((b as unknown as { baseEfficiency?: number }).baseEfficiency ?? 0) > 0.0001 ? Stat.affinities : Stat.tiles,
        svTiles(attr, (b as unknown as { floating?: boolean }).floating === true, 1,
          ((b as unknown as { baseEfficiency?: number }).baseEfficiency ?? 0) <= 0.001));
    }
    stats.addNumber(Stat.productionTime, b.itemUseTime / 60, 'seconds');
    return;  }

  if (b instanceof PumpBlock) {
    stats.addNumber(Stat.output, 60 * b.pumpAmount * b.size * b.size, 'liquidSecond');
    if (b instanceof SolidPumpBlock) {
      stats.remove(Stat.output);
      const result = (b as unknown as { result?: Liquid | null }).result;
      if (result != null) stats.add(Stat.output, svLiquid(result, 60 * b.pumpAmount, true));
      const attr = (b as unknown as { attribute?: string }).attribute;
      if (attr != null) {
        stats.add(((b as unknown as { baseEfficiency?: number }).baseEfficiency ?? 0) > 0.0001 ? Stat.affinities : Stat.tiles,
          svTiles(attr, (b as unknown as { floating?: boolean }).floating === true, 1,
            ((b as unknown as { baseEfficiency?: number }).baseEfficiency ?? 0) <= 0.001));      }
    }
    return;
  }

  if (b instanceof SeparatorBlock) {
    // Java Separator extends GenericCrafter: productionTime + percent outputs
    if (b.hasItems || (b.results ?? []).length > 0) {
      stats.addNumber(Stat.productionTime, b.craftTime / 60, 'seconds');
    }
    const results = b.results ?? [];
    const sum = results.reduce((acc, r) => acc + r.amount, 0);
    if (results.length > 0) {
      stats.add(Stat.output, {
        display: (t) => {
          for (const stack of results) {
            t.add(displayItemPercentElement(stack.item, Math.trunc((stack.amount / sum) * 100), true)).padRight(5);
          }
        },
        text: results.map((s) => `${emoji(s.item)}${contentName(s.item)} [lightgray]${Math.trunc((s.amount / sum) * 100)}%[]`).join('  '),
      });
    }
    return;
  }

  if (b instanceof WallCrafterBlock) {
    // Java WallCrafter.setStats (WallCrafter.java L76-98).
    if (b.output != null) {
      stats.add(Stat.output, svItems([new ItemStack(b.output, 1)])); // L79 (Stats.add(Item) → items(stack))
    }
    stats.add(Stat.tiles, svTiles(b.attribute, b.floating === true, 1, true, false)); // L80 — blocks(attr, floating, 1f, true, false) — checkFloors=false (wall attributes)
    stats.addNumber(Stat.drillSpeed, (60 / b.drillTime) * b.size, 'itemsSecond'); // L81
    const consItems = b.itemConsumer != null; // L83
    if (consItems) stats.timePeriod = b.boostItemUseTime; // L85
    if (consItems && b.itemConsumer instanceof ConsumeItems) {
      stats.remove(Stat.booster); // L88
      stats.add(Stat.booster, svItemBoosters(`{0}${unitSuffix('timesSpeed')}`, stats.timePeriod, b.itemBoostIntensity, 0, b.itemConsumer.items)); // L89
    }
    if (b.liquidBoostIntensity !== 1) {
      const consBase = b.consumers.find((f) => f instanceof ConsumeLiquidBase && f.booster) as ConsumeLiquidBase | undefined;
      if (consBase != null) {
        stats.remove(Stat.booster); // L93
        stats.add(Stat.booster, svSpeedBoosters(
          `{0}${unitSuffix('timesSpeed')}`, consBase.amount, b.liquidBoostIntensity, false,
          (l) => consBase.consumes(l))); // L94-97
      }
    }
    return;
  }

  if (b instanceof WallBlock) {
    if (b.chanceDeflect > 0) stats.addNumber(Stat.baseDeflectChance, b.chanceDeflect);
    if (b.lightningChance > 0) {
      stats.addNumber(Stat.lightningChance, b.lightningChance * 100, 'percent');
      stats.addNumber(Stat.lightningDamage, b.lightningDamage);
    }
    if (b instanceof ShieldWallBlock) {
      // Java ShieldWall.setStats (ShieldWall.java L31-35): super (Wall rows above)
      // + shieldHealth.
      stats.addNumber(Stat.shieldHealth, b.shieldHealth);
    }
    return;
  }

  if (b instanceof ShockwaveTowerBlock) {
    // Java ShockwaveTower.setStats (ShockwaveTower.java L51-57).
    stats.addNumber(Stat.damage, b.bulletDamage); // L54 (StatUnit.none)
    stats.addNumber(Stat.range, b.range / tilesize, 'blocks'); // L55
    stats.addNumber(Stat.reload, 60 / b.reload, 'perSecond'); // L56
    return;
  }

  if (b instanceof ConveyorBlock) {
    stats.addNumber(Stat.itemsMoved, (b as unknown as { displayedSpeed?: number }).displayedSpeed ?? 0, 'itemsSecond');
    return;
  }

  if (b instanceof JunctionBlock) {
    stats.addNumber(Stat.itemsMoved, (b as unknown as { displayedSpeed?: number }).displayedSpeed ?? 0, 'itemsSecond');
    stats.add(Stat.itemCapacity, {
      display: (t) => {
        const capacity = (b as unknown as { capacity?: number }).capacity ?? 0;
        t.add(`${autoFixed(capacity, 2)} ${bundleGet('unit.items', 'items')} ${bundleGet('unit.perside', 'per side')}`);
      },
      text: `${autoFixed((b as unknown as { capacity?: number }).capacity ?? 0, 2)} items per side`,
    });
    return;
  }

  if (b instanceof DuctBridgeBlock) {
    // Java DuctBridge.setStats (DuctBridge.java L21-24): 60/speed — ItemBridge's
    // transportTime row never fires (transportTime stays 0).
    stats.addNumber(Stat.itemsMoved, 60 / b.speed, 'itemsSecond');
    return;
  }

  if (b instanceof ItemBridgeBlock) {
    const transportTime = (b as unknown as { transportTime?: number }).transportTime ?? 0;
    if (transportTime !== 0) stats.addNumber(Stat.itemsMoved, 60 / transportTime, 'itemsSecond');
    return;
  }

  if (b instanceof DuctBlock) {
    // Java Duct.setStats (Duct.java L58-62): 60/speed.
    stats.addNumber(Stat.itemsMoved, 60 / b.speed, 'itemsSecond');
    return;
  }

  if (b instanceof DuctRouterBlock) {
    // Java DuctRouter.setStats (DuctRouter.java L48-52) — 60/speed * itemCapacity;
    // StackRouter (surge-router) inherits this branch.
    stats.addNumber(Stat.itemsMoved, (60 / b.speed) * b.itemCapacity, 'itemsSecond');
    return;
  }

  if (b instanceof OverflowDuctBlock) {
    // Java OverflowDuct.setStats (OverflowDuct.java L41-45) — underflow inherits.
    stats.addNumber(Stat.itemsMoved, 60 / b.speed, 'itemsSecond');
    return;
  }

  if (b instanceof StackConveyorBlock) {
    // Java StackConveyor.setStats (StackConveyor.java L64-68): round(capacity * speed * 60).
    stats.addNumber(Stat.itemsMoved, Math.round(b.itemCapacity * b.speed * 60), 'itemsSecond');
    return;
  }

  if (b instanceof MassDriverBlock) {
    // Java MassDriver.setStats (MassDriver.java L63-72).
    stats.addNumber(Stat.shootRange, b.range / tilesize, 'blocks'); // L66
    stats.add(Stat.reload, { // L67-70 — two-rate reload string
      display: (t) => {
        t.add(`${autoFixed(60 / b.reload, 2)}${unitSuffix('perSecond')} ~ ${autoFixed(b.itemCapacity * (60 / b.reload), 2)}${unitSuffix('itemsSecond')}`);
      },
      text: `${autoFixed(60 / b.reload, 2)}${unitSuffix('perSecond')} ~ ${autoFixed(b.itemCapacity * (60 / b.reload), 2)}${unitSuffix('itemsSecond')}`,
    });
    stats.addNumber(Stat.receiveRate, 60, 'itemsSecond'); // L71
    return;
  }

  if (b instanceof CoreBlockDef) {
    const unitType = content.getByName(ContentType.unit, b.unitType ?? '') as UnitType | null;
    if (unitType != null) {
      stats.add(Stat.unitType, {
        display: (table) => {
          table.row();
          table.table(Styles.grayPanel, (bt) => {
            bt.add(new Image(contentIcon(unitType), 'fit')).size(40).pad(10).left();
            bt.table((info) => {
              info.add(contentName(unitType)).left();
            });
            // Java CoreBlock.setStats L138 — '?' opens the core unit's info;
            // visible only when the unit is unlockedNow().
            bt.button('?', Styles.flatBordert, () => showContentInfo(unitType)).size(40).pad(10).right().grow()
              .visible(() => contentUnlocked(unitType));
          }).growX().pad(5).row();
        },
        text: contentName(unitType),
      });
    }
    return;
  }

  if (b instanceof UnloaderBlock) {
    stats.addNumber(Stat.speed, 60 / (b as unknown as { speed?: number }).speed!, 'itemsSecond');
    return;
  }

  if (b instanceof MendProjectorBlock) {
    stats.addNumber(Stat.repairTime, Math.trunc((100 / b.healPercent) * (b.reload / 60)), 'seconds');
    stats.addNumber(Stat.range, b.range / tilesize, 'blocks');
    const cons = b.consumers.find((c) => c instanceof ConsumeItems) as ConsumeItems | undefined;
    if (cons != null) {
      stats.remove(Stat.booster);
      stats.add(Stat.booster, svItemBoosters(`{0}${unitSuffix('timesSpeed')}`,
        stats.timePeriod, (b.phaseBoost + b.healPercent) / b.healPercent, b.phaseRangeBoost, cons.items));
    }
    return;
  }

  if (b instanceof OverdriveProjectorBlock) {
    stats.addString(Stat.speedIncrease, `+${Math.trunc(b.speedBoost * 100 - 100)}%`);
    stats.addNumber(Stat.range, b.range / tilesize, 'blocks');
    stats.addNumber(Stat.productionTime, b.useTime / 60, 'seconds');
    if (b.hasBoost) {
      const items = b.consumers.find((f) => f instanceof ConsumeItems) as ConsumeItems | undefined;
      if (items != null) {
        stats.remove(Stat.booster);
        stats.add(Stat.booster, svItemBoosters('+{0}%', stats.timePeriod, b.speedBoostPhase * 100, b.phaseRangeBoost, items.items));
      }
    }
    return;
  }

  if (b instanceof RegenProjectorBlock) {
    const healPercent = (b as unknown as { healPercent?: number }).healPercent ?? 10;
    stats.addNumber(Stat.repairTime, Math.trunc(1 / (healPercent / 100) / 60), 'seconds');
    stats.addNumber(Stat.range, b.range, 'blocks');
    const cons = b.consumers.find((c) => c instanceof ConsumeItems) as ConsumeItems | undefined;
    if (cons != null) {
      stats.remove(Stat.booster);
      stats.add(Stat.booster, svItemBoosters(`{0}${unitSuffix('timesSpeed')}`,
        stats.timePeriod, (b as unknown as { optionalMultiplier?: number }).optionalMultiplier ?? 1, 0, cons.items));
    }
    return;
  }

  if (b instanceof ForceProjectorBlock) {
    stats.addNumber(Stat.shieldHealth, b.shieldHealth);
    stats.addNumber(Stat.range, b.radius / tilesize, 'blocks');
    stats.addNumber(Stat.regenerationRate, b.cooldownNormal * 60, 'perSecond');
    stats.addNumber(Stat.cooldownTime, Math.trunc(b.shieldHealth / b.cooldownBrokenBase / 60), 'seconds');
    const coni = b.consumers.find((c) => c instanceof ConsumeItems) as ConsumeItems | undefined;
    if (coni != null) {
      stats.remove(Stat.booster);
      stats.add(Stat.booster, svItemBoosters(`+{0} ${bundleGet('unit.shieldhealth', 'shield health')}`,
        stats.timePeriod, b.phaseShieldBoost, b.phaseRadiusBoost, coni.items));
      // coolant liquid booster panels
      stats.add(Stat.booster, {
        display: (table) => {
          table.row();
          table.table((c) => {
            for (const liquid of filterLiquids((l) => blockConsumesLiquid(b, l))) {
              c.table(Styles.grayPanel, (bt) => {
                bt.add(contentImageCell(liquid, false)).size(40).pad(10).left();
                bt.table((info) => {
                  info.add(contentName(liquid)).left().row();
                  info.add(`${autoFixed((b as unknown as { coolantConsumption?: number }).coolantConsumption! * 60, 2)}${unitSuffix('perSecond')}`).left().color(Color.lightGray.cpy());
                });
                const liquidHeat = 1 + (liquid.heatCapacity - 0.4) * 0.9;
                const regenBoost = (b.cooldownNormal * (b.cooldownLiquid * liquidHeat) - b.cooldownNormal) * 60;
                const cooldownBoost = (b.shieldHealth / (b.cooldownBrokenBase * (b.cooldownLiquid * liquidHeat)) - b.shieldHealth / b.cooldownBrokenBase) / 60;
                bt.table((btt) => {
                  btt.right().defaults().padRight(3).left();
                  btt.add(`[lightgray]+${bundleF('bar.regenerationrate', [autoFixed(regenBoost, 2)])}`).pad(5).row();
                  btt.add(bundleF('ability.stat.cooldown', [autoFixed(cooldownBoost, 2)])).pad(5);
                }).right().grow().pad(10).padRight(15);
              }).growX().pad(5).row();
            }
          }).growX().colspan(table.getColumns());
          table.row();
        },
      });
    }
    return;
  }

  if (b instanceof ShockMineBlock) {
    stats.add(Stat.damage, {
      display: (t) => {
        t.add(bundleF('bullet.lightning', [b.tendrils, autoFixed(b.damage, 2)]).split('[stat]').join('[white]'));
      },
      text: `${b.tendrils}x lightning ~ ${autoFixed(b.damage, 2)} damage`,
    });
    return;
  }

  if (b instanceof PowerGeneratorBlock) {
    stats.addNumber(Stat.basePowerGeneration, b.powerProduction * 60, 'powerSecond');
    if (b instanceof ThermalGeneratorBlock) {
      // Java ThermalGenerator.java L49 — tiles row BEFORE the generation replace
      stats.add(Stat.tiles, svTiles(b.attribute, b.floating === true,
        b.size * b.size * b.displayEfficiencyScale, !b.displayEfficiency));
      stats.remove(Stat.basePowerGeneration);
      stats.addNumber(Stat.basePowerGeneration, b.powerProduction * 60 / (b as unknown as { displayEfficiencyScale?: number }).displayEfficiencyScale!, 'powerSecond');
      const outputLiquid = (b as unknown as { outputLiquid?: LiquidStack | null }).outputLiquid;
      if (outputLiquid != null) {
        stats.add(Stat.output, svLiquid(outputLiquid.liquid, outputLiquid.amount * b.size * b.size * 60, true));
      }
    } else if (b instanceof ConsumeGeneratorBlock) {
      if (b.hasItems) {
        stats.addNumber(Stat.productionTime, b.itemDuration / 60, 'seconds');
      }
      const outputLiquid = (b as unknown as { outputLiquid?: LiquidStack | null }).outputLiquid;
      if (outputLiquid != null) {
        stats.add(Stat.output, svLiquid(outputLiquid.liquid, outputLiquid.amount * 60, true));
      }
    } else if (b instanceof ImpactReactorBlock) {
      // Java ImpactReactor.setStats (ImpactReactor.java L56-73).
      if (b.hasItems) {
        stats.addNumber(Stat.productionTime, b.itemDuration / 60, 'seconds'); // L59-61
      }
      const consPower = b.consumers.find((c) => c instanceof ConsumePower) as ConsumePower | undefined;
      if (consPower != null) {
        // Java L65-66: exponential decay formula.
        const max = -Math.log(0.001) / b.warmupSpeed / 60;
        const equal = -Math.log(1 - Math.pow(consPower.usage / b.powerProduction, 1 / 5)) / b.warmupSpeed / 60;
        stats.add(Stat.warmupTime, { // L67-70
          display: (t) => {
            t.add(`${autoFixed(max, 2)}${unitSuffix('seconds')} ~ ${autoFixed(equal, 2)}${unitSuffix('seconds')} ${bundleGet('unit.powerequilibrium', 'power equilibrium')}`);
          },
          text: `${autoFixed(max, 2)}${unitSuffix('seconds')} ~ ${autoFixed(equal, 2)}${unitSuffix('seconds')} ${bundleGet('unit.powerequilibrium', 'power equilibrium')}`,
        });
      }
    } else if (b instanceof VariableReactorBlock) {
      // Java VariableReactor.setStats (VariableReactor.java L67-71): input heat.
      stats.addNumber(Stat.input, b.maxHeat, 'heatUnits');
    }
    return;
  }

  if (b instanceof BeamNodeBlock) {
    // Java BeamNode.setStats (BeamNode.java L58-62): extends PowerBlock (NOT
    // PowerNode) — only powerRange, no connections row.
    stats.addNumber(Stat.powerRange, b.range, 'blocks');
    return;
  }

  if (b instanceof PowerNodeBlock) {
    stats.addNumber(Stat.powerRange, b.laserRange, 'blocks');
    stats.addNumber(Stat.powerConnections, b.maxNodes);
    return;
  }

  if (b instanceof LogicBlockDef) {
    if (!(b as unknown as { privileged?: boolean }).privileged) {
      stats.addNumber(Stat.linkRange, (b as unknown as { range?: number }).range! / 8, 'blocks');
      stats.addNumber(Stat.instructions, (b as unknown as { instructionsPerTick?: number }).instructionsPerTick! * 60, 'perSecond');
    }
    return;
  }

  if (b instanceof MemoryBlockDef) {
    stats.addNumber(Stat.memoryCapacity, (b as unknown as { memoryCapacity?: number }).memoryCapacity ?? 0);
    return;
  }

  if (b instanceof LaunchPadBlock) {
    stats.addNumber(Stat.launchTime, (b as unknown as { launchTime?: number }).launchTime! / 60, 'seconds');
    return;
  }

  if (b instanceof LandingPadBlock) {
    // Java LandingPad.setStats (LandingPad.java L119-123).
    stats.addNumber(Stat.cooldownTime, ((b as unknown as { cooldownTime?: number }).cooldownTime!
      + (b as unknown as { arrivalDuration?: number }).arrivalDuration!) / 60, 'seconds');
    return;
  }

  if (b instanceof RepairTowerBlock) {
    stats.addNumber(Stat.range, b.range / tilesize, 'blocks');
    stats.addNumber(Stat.repairSpeed, b.healAmount * 60, 'perSecond');
    return;
  }

  if (b instanceof BaseTurretBlock) {
    // Java BaseTurret.setStats: shootRange + activationTime
    stats.addNumber(Stat.shootRange, (b as unknown as { range?: number }).range! / tilesize, 'blocks');
    const activationTime = (b as unknown as { activationTime?: number }).activationTime ?? 0;
    if (activationTime > 0) stats.addNumber(Stat.activationTime, activationTime / 60, 'seconds');

    if (b instanceof RepairTurretBlock) {
      // Java RepairTurret.setStats (RepairTurret.java L71-80): super (shootRange/
      // activationTime above) + repair rows + coolant strength panels.
      stats.addNumber(Stat.range, b.repairRadius / tilesize, 'blocks'); // L73
      stats.addNumber(Stat.repairSpeed, b.repairSpeed * 60, 'perSecond'); // L74
      if (b.acceptCoolant) {
        stats.remove(Stat.booster); // L77
        stats.add(Stat.booster, svSpeedBoosters(bundleGet('bar.strength'), b.coolantUse, b.coolantMultiplier, true, (l) => blockConsumesLiquid(b, l))); // L78
      }
      return;
    }

    if (b instanceof TurretBlock) {
      // Java Turret.setStats
      const turretAny = b as unknown as {
        inaccuracy?: number; reload?: number; reloadWhileCharging?: boolean;
        shootPattern?: { shots?: number; firstShotDelay?: number } | null;
      };
      stats.addNumber(Stat.inaccuracy, Math.trunc(turretAny.inaccuracy ?? 0), 'degrees');
      const firstShotDelay = turretAny.shootPattern?.firstShotDelay ?? 0;
      const reloadWhileCharging = turretAny.reloadWhileCharging !== false;
      stats.addNumber(Stat.reload, (60 / ((turretAny.reload ?? 1) + (reloadWhileCharging ? firstShotDelay : 0)))
        * (turretAny.shootPattern?.shots ?? 1), 'perSecond');
      stats.addBool(Stat.targetsAir, (b as unknown as { targetAir?: boolean }).targetAir !== false);
      stats.addBool(Stat.targetsGround, (b as unknown as { targetGround?: boolean }).targetGround !== false);
      if (b.ammoPerShot !== 1) stats.addNumber(Stat.ammoUse, b.ammoPerShot, 'perShot');
      const heatRequirement = (b as unknown as { heatRequirement?: number }).heatRequirement ?? -1;
      if (heatRequirement > 0) stats.addNumber(Stat.input, heatRequirement, 'heatUnits');
      const maxHeatEfficiency = (b as unknown as { maxHeatEfficiency?: number }).maxHeatEfficiency ?? 0;
      if (heatRequirement > 0 && maxHeatEfficiency > 0) stats.addPercent(Stat.maxEfficiency, maxHeatEfficiency);

      // Java ReloadTurret.setStats: replace the plain booster stat with
      // per-liquid reload boost panels
      const coolant = b.consumers.find((c) => c instanceof ConsumeCoolantDef) as ConsumeCoolantDef | undefined;
      if (coolant != null) {
        stats.replace(Stat.booster, svBoosters(
          (b as unknown as { reload?: number }).reload ?? 1,
          coolant.amount,
          (b as unknown as { coolantMultiplier?: number }).coolantMultiplier ?? 5,
          true,
          (l) => coolant.consumes(l)));
      }

      if (b instanceof ItemTurretBlock) {
        // Java ItemTurret.setStats
        stats.remove(Stat.itemCapacity);
        stats.add(Stat.ammo, svAmmo(normalizeAmmoTypes(b.ammoTypes), b.name));
        stats.addNumber(Stat.ammoCapacity, b.maxAmmo / Math.max(b.ammoPerShot, 1), 'shots');
      } else if (b instanceof LiquidTurretBlock) {
        stats.add(Stat.ammo, svAmmo(normalizeLiquidAmmoTypes(b.ammoTypes), b.name));
      } else if (b instanceof LaserTurretBlock) {
        // Java LaserTurret.setStats L26-34 (meltdown): the PowerTurret ammo
        // panel (added here — the port branches don't chain supers), booster
        // removed, and the coolant re-added under "input" with baseReload
        // FALSE (ReloadTurret used true) and this::consumesLiquid filtering.
        stats.add(Stat.ammo, svAmmoTurret(b.shootType, b.displayAmmoMultiplier !== false));
        stats.remove(Stat.booster);
        const lc = b.coolant
          ?? b.consumers.find((c) => c instanceof ConsumeLiquidBase) as ConsumeLiquidBase | undefined; // Java LaserTurret.init: coolant = findConsumer(ConsumeLiquidBase)
        if (lc != null) {
          stats.add(Stat.input, svBoosters(b.reload, lc.amount, b.coolantMultiplier, false, (l) => blockConsumesLiquid(b, l)));
        }
      } else if (b instanceof PowerTurretBlock) {
        stats.add(Stat.ammo, svAmmoTurret(b.shootType, b.displayAmmoMultiplier !== false));
      } else if (b instanceof ContinuousLiquidTurretBlock) {
        // Java ContinuousLiquidTurret.setStats L32-38 (sublimate): the super
        // chain (ContinuousTurret) adds the shootType panel and removes
        // reload/inaccuracy, then the ammo stat is REPLACED with per-liquid
        // panels. statLiquidConsumed is mirrored onto every bullet purely
        // visually (Java L35) — it drives the title "/sec" suffix
        // (StatValues.java L648-651) and hides the ammo-multiplier line (L692).
        const liquidAmmo = normalizeLiquidAmmoTypes(b.ammoTypes);
        for (const [, data] of liquidAmmo) {
          const bullet = bulletFromAmmoData(data);
          if (bullet != null) bullet.statLiquidConsumed = b.liquidConsumed;
        }
        stats.replace(Stat.ammo, svAmmo(liquidAmmo));
        stats.remove(Stat.reload);
        stats.remove(Stat.inaccuracy);
      } else if (b instanceof ContinuousTurretBlock) {
        // Java ContinuousTurret.setStats L29-36 (lustre): turret-keyed ammo
        // panel; reload AND inaccuracy removed; displayAmmoMultiplier=false
        // (ctor) suppresses the bullet.multiplier line.
        stats.add(Stat.ammo, svAmmoTurret(b.shootType, b.displayAmmoMultiplier !== false));
        stats.remove(Stat.reload);
        stats.remove(Stat.inaccuracy);
      }
    }
    return;
  }

  if (b instanceof UnitFactoryBlock) {
    // Java UnitFactory.setStats
    stats.remove(Stat.itemCapacity);
    stats.add(Stat.output, {
      display: (table) => {
        table.row();
        for (const plan of b.plans) {
          const unit = content.getByName(ContentType.unit, plan.unit) as UnitType | null;
          table.table(Styles.grayPanel, (t) => {
            if (unit == null) return;
            t.add(new Image(contentIcon(unit), 'fit')).size(40).pad(10).left();
            t.table((info) => {
              info.add(contentName(unit)).left().row();
              info.add(`${autoFixed(plan.time / 60, 1)} ${bundleGet('unit.seconds', 'seconds')}`).color(Color.lightGray.cpy());
            }).left();
            t.table((req) => {
              req.right();
              for (let i = 0; i < plan.requirements.length; i++) {
                if (i % 6 === 0) req.row();
                const stack = plan.requirements[i];
                req.add(displayItemPeriodElement(stack.item, stack.amount, plan.time, true)).pad(5);
              }
            }).right().grow().pad(10);
          }).growX().pad(5);
          table.row();
        }
      },
      text: b.plans.map((p) => contentName(content.getByName(ContentType.unit, p.unit) ?? ({ name: p.unit } as unknown as UnlockableContent))).join(', '),
    });
    return;
  }

  if (b instanceof UnitAssemblerBlock) {
    // Java UnitAssembler.setStats (UnitAssembler.java L202-273): per-plan gray
    // panels — unit icon + name + build seconds + moduleTier line (plan index
    // > 0) + payload stacks 6-per-row. Vanilla assemblers carry no itemReq/
    // liquidReq (both null — Java L236/L255 skip them) and the port has no ban
    // system (isBanned L213 always false).
    stats.add(Stat.output, {
      display: (table) => {
        table.row();
        let tier = 0;
        for (const plan of b.plans) {
          const ttier = tier;
          const unit = content.getByName(ContentType.unit, plan.unit) as UnitType | null;
          table.table(Styles.grayPanel, (t) => {
            if (unit == null || !contentUnlocked(unit)) {
              // Java L267: Icon.lock Pal.darkerGray when !unlockedNow.
              t.add(new Image(Icon.lock ?? null, 'fit')).color(Pal.darkerGray.cpy()).size(40).pad(10);
              return;
            }
            t.add(new Image(contentIcon(unit), 'fit')).size(40).pad(10).left(); // L219
            t.table((info) => {
              info.defaults().left();
              info.add(contentName(unit)); // L222
              info.row();
              info.add(`${autoFixed(plan.time / 60, 1)} ${bundleGet('unit.seconds', 'seconds')}`).color(Color.lightGray.cpy()); // L224
              if (ttier > 0) {
                info.row();
                info.add(`${statLabel('moduleTier')}: ${ttier}`).color(Color.lightGray.cpy()); // L227
              }
            }).left();
            t.table((req) => {
              req.add().grow(); // Java L232: "it refuses to go to the right unless I do this. please help."
              req.table((solid) => {
                let length = 0;
                for (const stack of plan.requirements) {
                  const c = (stack.unit != null
                    ? content.getByName(ContentType.unit, stack.unit)
                    : content.getByName(ContentType.block, stack.block ?? '')) as UnlockableContent | null;
                  if (c == null) continue;
                  if (length % 6 === 0) solid.row(); // L238-240
                  solid.add(payloadStackElement(c, stack.amount)).pad(5); // L250 — StatValues.stack(PayloadStack)
                  length++;
                }
              }).right();
            }).grow().pad(10);
          }).growX().pad(5);
          table.row();
          tier++; // L271
        }
      },
      text: b.plans.map((p) => contentName(content.getByName(ContentType.unit, p.unit) ?? ({ name: p.unit } as unknown as UnlockableContent))).join(', '),
    });
    return;
  }

  if (b instanceof ConstructorBlockDef) {
    // Java Constructor.setStats (Constructor.java L42-47).
    stats.addString(Stat.output, `${b.minBlockSize}x${b.minBlockSize} ~ ${b.maxBlockSize}x${b.maxBlockSize}`); // L45 — "@x@ ~ @x@" @-substitution
    stats.addPercent(Stat.buildSpeed, b.buildSpeed); // L46
    return;
  }

  if (b instanceof PayloadConveyorBlock) {
    // Java PayloadConveyor.setStats (PayloadConveyor.java L62-66): payload
    // capacity shown squared ("3x3 blocks²").
    stats.add(Stat.payloadCapacity, svSquared(b.payloadLimit, 'blocksSquared'));
    return;
  }

  if (b instanceof ReconstructorBlock) {
    stats.addNumber(Stat.productionTime, b.constructTime / 60, 'seconds');
    stats.add(Stat.output, {
      display: (table) => {
        table.row();
        for (const [from, to] of b.upgrades) {
          const fromUnit = content.getByName(ContentType.unit, from) as UnitType | null;
          const toUnit = content.getByName(ContentType.unit, to) as UnitType | null;
          if (fromUnit == null || toUnit == null) continue;
          table.table(Styles.grayPanel, (t) => {
            t.left();
            t.add(new Image(contentIcon(fromUnit), 'fit')).size(40).pad(10).left();
            t.table((info) => {
              info.add(contentName(fromUnit)).left().row();
            }).pad(10).left();
          }).fill().padTop(5).padBottom(5);
          table.table(Styles.grayPanel, (t) => {
            t.add(new Image(Icon.right ?? null, 'fit')).color(Pal.darkishGray.cpy()).size(40).pad(10);
          }).fill().padTop(5).padBottom(5);
          table.table(Styles.grayPanel, (t) => {
            t.left();
            t.add(new Image(contentIcon(toUnit), 'fit')).size(40).pad(10).right();
            t.table((info) => {
              info.add(contentName(toUnit)).right().row();
            }).pad(10).right();
          }).fill().padTop(5).padBottom(5);
          table.row();
        }
      },
    });
    return;
  }
}

// ---------------------------------------------------------------------------
// Ability display (Java Ability.display + per-class addStats)
// ---------------------------------------------------------------------------

/**
 * Explicit ability class→kind registry (D2b-P2). Java Ability.java L62-64:
 * `"ability." + simpleName.replace("Ability", "").toLowerCase()` — we must NOT use
 * `constructor.name` (production minifiers mangle class names → raw `ability.<mangled>`
 * keys + dropped stat rows in minified builds).
 */
function abilityKind(a: Ability): string {
  if (a instanceof ForceFieldAbility) return 'forcefield';
  if (a instanceof ShieldRegenFieldAbility) return 'shieldregenfield';
  if (a instanceof RepairFieldAbility) return 'repairfield';
  if (a instanceof StatusFieldAbility) return 'statusfield';
  if (a instanceof EnergyFieldAbility) return 'energyfield';
  if (a instanceof SuppressionFieldAbility) return 'suppressionfield';
  if (a instanceof RegenAbility) return 'regen';
  if (a instanceof LiquidRegenAbility) return 'liquidregen';
  if (a instanceof LiquidExplodeAbility) return 'liquidexplode';
  if (a instanceof SpawnDeathAbility) return 'spawndeath';
  if (a instanceof ShieldArcAbility) return 'shieldarc';
  if (a instanceof MoveEffectAbility) return 'moveeffect';
  return 'ability'; // unknown subclass (Java would use its own class name)
}

/** Ability.getBundle() — "ability." + className minus "Ability", lowercased. */
function abilityBundle(a: Ability): string {
  return `ability.${abilityKind(a)}`;
}

/** Ability.localized(). */
function abilityName(a: Ability): string {
  const key = abilityBundle(a);
  return bundleGet(key, key);
}

/** Ability.abilityStat(stat, values) — Core.bundle.format("ability.stat." + stat). */
function abilityStat(stat: string, ...values: (string | number)[]): string {
  return bundleF(`ability.stat.${stat}`, values);
}

/** Java Ability.addStats — the shared ".description" line (350f wrap). */
function abilityDescription(a: Ability, t: Table): void {
  const key = `${abilityBundle(a)}.description`;
  if (Core.bundle != null && Core.bundle.has(key)) {
    const cell = t.add(Core.bundle.get(key)).wrap().width(350);
    (cell.element as Label).setWrap(true);
    t.row();
  }
}

/** Java Ability.display — grayPanel with the localized name + addStats rows. */
function abilityDisplay(a: Ability, t: Table): void {
  t.table(Styles.grayPanel, (p) => {
    p.add(`[accent]${abilityName(a)}`).padBottom(4).center().top().expandX();
    p.row();
    p.left().top().defaults().left();
    abilityAddStats(a, p);
  }).pad(5).margin(10).growX().top().uniformX();
}

/** Per-ability addStats (Java entities/abilities/*.java). */
function abilityAddStats(a: Ability, t: Table): void {
  // Java: every ported ability's addStats calls super (the shared
  // ".description" line) EXCEPT EnergyFieldAbility — it overrides addStats
  // entirely and emits its own heal/normal description (L55-60). Skip the
  // shared preamble there or the description renders twice.
  if (abilityKind(a) !== 'energyfield') abilityDescription(a, t);
  const any = a as unknown as Record<string, unknown>;

  switch (abilityKind(a)) {
    case 'forcefield': {
      const radius = any.radius as number;
      const max = any.max as number;
      const regen = any.regen as number;
      const cooldown = any.cooldown as number;
      t.add(bundleF('bullet.range', [autoFixed(radius / tilesize, 2)]));
      t.row();
      t.add(abilityStat('shield', autoFixed(max, 2)));
      t.row();
      t.add(abilityStat('repairspeed', autoFixed(regen * 60, 2)));
      t.row();
      t.add(abilityStat('cooldown', autoFixed(cooldown / 60, 2)));
      break;
    }
    case 'shieldregenfield': {
      const range = any.range as number;
      const reload = any.reload as number;
      const amount = any.amount as number;
      const max = any.max as number;
      t.add(bundleF('bullet.range', [autoFixed(range / tilesize, 2)]));
      t.row();
      t.add(abilityStat('firingrate', autoFixed(60 / reload, 2)));
      t.row();
      t.add(`${abilityStat('pulseregen', autoFixed(amount, 2))}[lightgray] ~ []${abilityStat('regen', autoFixed((amount * 60) / reload, 2))}`);
      t.row();
      t.add(abilityStat('shield', autoFixed(max, 2)));
      break;
    }
    case 'repairfield': {
      const range = any.range as number;
      const reload = any.reload as number;
      const amount = any.amount as number;
      const healPercent = any.healPercent as number;
      t.add(bundleF('bullet.range', [autoFixed(range / tilesize, 2)]));
      t.row();
      t.add(abilityStat('firingrate', autoFixed(60 / reload, 2)));
      t.row();
      if (amount > 0) {
        t.add(`${bundleF('bullet.healamount', [autoFixed(amount, 2)])}[lightgray] ~ []${abilityStat('repairspeed', autoFixed((amount * 60) / reload, 2))}`);
        t.row();
      }
      if (healPercent > 0) {
        t.row();
        t.add(`${bundleF('bullet.healpercent', [autoFixed(healPercent, 2)])}[lightgray] ~ []${abilityStat('repairspeed', `${autoFixed((healPercent * 60) / reload, 2)}%`)}`);
        t.row();
      }
      break;
    }
    case 'statusfield': {
      const range = any.range as number;
      const reload = any.reload as number;
      const effect = any.effect as StatusEffect | undefined;
      t.add(bundleF('bullet.range', [autoFixed(range / tilesize, 2)]));
      t.row();
      t.add(abilityStat('firingrate', autoFixed(60 / reload, 2)));
      t.row();
      if (effect != null) {
        t.add(`${hasEmoji(effect) ? emoji(effect) : ''}[stat]${contentName(effect)}`);
      }
      break;
    }
    case 'energyfield': {
      const range = any.range as number;
      const reload = any.reload as number;
      const maxTargets = any.maxTargets as number;
      const damage = any.damage as number;
      const status = any.status as StatusEffect | null | undefined;
      const healPercent = any.healPercent as number;
      const sameTypeHealMult = any.sameTypeHealMult as number;
      // Java EnergyFieldAbility.java L29: `displayHeal = true` by default — the
      // port class omits the field, so undefined must read as true (only an
      // explicit false disables the heal rows).
      const displayHeal = any.displayHeal !== false;
      const key = displayHeal ? `${abilityBundle(a)}.healdescription` : `${abilityBundle(a)}.description`;
      if (Core.bundle != null && Core.bundle.has(key)) {
        const cell = t.add(Core.bundle.get(key)).wrap().width(350);
        (cell.element as Label).setWrap(true);
      } else {
        abilityDescription(a, t);
      }
      t.row();
      t.add(bundleF('bullet.range', [autoFixed(range / tilesize, 2)]));
      t.row();
      t.add(abilityStat('firingrate', autoFixed(60 / reload, 2)));
      t.row();
      t.add(abilityStat('maxtargets', maxTargets));
      t.row();
      t.add(bundleF('bullet.damage', [damage])); // Java L68
      // Java L69-71: status line — click opens the status info dialog
      // (StatValues.withTooltip → ui.content.show).
      if (status != null && status.name !== 'none') {
        t.row();
        const cell = t.add(`${hasEmoji(status) ? emoji(status) : ''}[stat]${contentName(status)}`);
        if (!isHiddenContent(status)) (cell.element as Label).clicked(() => showContentInfo(status));
      }
      // Java L72-77: displayHeal tail — healpercent + sametypehealmultiplier
      // ([negstat] tint when the multiplier is below 1).
      if (displayHeal) {
        t.row();
        t.add(bundleF('bullet.healpercent', [autoFixed(healPercent, 2)]));
        t.row();
        t.add(abilityStat('sametypehealmultiplier', `${sameTypeHealMult < 1 ? '[negstat]' : ''}${autoFixed(sameTypeHealMult * 100, 2)}`));
      }
      break;
    }
    case 'suppressionfield': {
      const range = any.range as number;
      const reload = any.reload as number;
      t.add(bundleF('bullet.range', [autoFixed(range / tilesize, 2)]));
      t.row();
      t.add(abilityStat('duration', autoFixed(reload / 60, 2)));
      break;
    }
    case 'regen': {
      const amount = any.amount as number;
      const percentAmount = any.percentAmount as number;
      const flat = amount >= 0.001;
      const percent = percentAmount >= 0.001;
      if (flat || percent) {
        t.add(abilityStat('regen',
          (flat ? `${autoFixed(amount * 60, 2)}${percent ? ' [lightgray]+[stat] ' : ''}` : '')
          + (percent ? `${autoFixed(percentAmount * 60, 2)}%` : '')));
      }
      break;
    }
    case 'liquidregen': {
      const liquid = any.liquid as Liquid | undefined;
      const regenPerSlurp = any.regenPerSlurp as number;
      if (liquid != null) {
        t.add(`${hasEmoji(liquid) ? emoji(liquid) : ''}[stat]${contentName(liquid)}`);
        t.row();
        t.add(abilityStat('slurpheal', autoFixed(regenPerSlurp, 2)));
      }
      break;
    }
    case 'liquidexplode': {
      const liquid = any.liquid as Liquid | undefined;
      if (liquid != null) t.add(`${hasEmoji(liquid) ? emoji(liquid) : ''}[stat]${contentName(liquid)}`);
      break;
    }
    case 'spawndeath': {
      const amount = any.amount as number;
      const randAmount = any.randAmount as number;
      const unit = any.unit as UnitType | undefined;
      if (unit != null) {
        t.add(`[stat]${randAmount > 0 ? `${amount}x-${amount + randAmount}` : `${amount}x`}[] ${hasEmoji(unit) ? emoji(unit) : ''}[stat]${contentName(unit)}`);
      }
      break;
    }
    case 'shieldarc': {
      const max = any.max as number;
      const regen = any.regen as number;
      const cooldown = any.cooldown as number;
      const chanceDeflect = any.chanceDeflect as number;
      t.add(abilityStat('shield', autoFixed(max, 2)));
      t.row();
      t.add(abilityStat('repairspeed', autoFixed(regen * 60, 2)));
      t.row();
      t.add(abilityStat('cooldown', autoFixed(cooldown / 60, 2)));
      if (chanceDeflect > 0) {
        t.row();
        t.add(abilityStat('deflectchance', autoFixed(chanceDeflect * 100, 2)));
      }
      break;
    }
    default:
      break; // MoveEffectAbility etc. have display=false or no extra stats
  }
}

// ===========================================================================
// contentStats — compat export (flat [label, value] rows from the Stats model)
// ===========================================================================

/** Flatten a StatValue's table content into label text (contentStats fallback). */
function extractText(table: Table): string {
  const parts: string[] = [];
  const walk = (el: { getChildren?: () => unknown[]; getText?: () => string; constructor: { name: string } }): void => {
    if (typeof el.getText === 'function') {
      parts.push(el.getText());
      return;
    }
    for (const c of (el.getChildren?.() ?? []) as never[]) walk(c as never);
  };
  for (const child of table.getChildren()) walk(child as never);
  return parts.filter((s) => s.length > 0).join(' ');
}

/**
 * The stat rows of a content as plain [label, value] pairs (compat export —
 * the ContentInfoDialog renders the full StatValue tables instead).
 */
export function contentStats(c: UnlockableContent): [string, string][] {
  const stats = buildStats(c);
  const rows: [string, string][] = [];
  for (const map of stats.toMap().values()) {
    for (const [stat, values] of map) {
      const texts: string[] = [];
      for (const v of values) {
        if (v.text != null && v.text.length > 0) texts.push(v.text);
        else {
          const t = new Table();
          v.display(t);
          const extracted = extractText(t);
          if (extracted.length > 0) texts.push(extracted);
        }
      }
      if (texts.length > 0) rows.push([stat.localized(), texts.join('  ')]);
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// visibility
// ---------------------------------------------------------------------------

/**
 * UnlockableContent.isHidden() per type (Java overrides):
 * - Item/Liquid/Weather → `hidden` field
 * - UnitType → `hidden` field
 * - StatusEffect → localizedName missing || !show
 * - Block → !buildVisibility.visibleNow() (build1..16, air, legacy,
 *   debug/sandbox-only blocks are hidden on the menu)
 * - SectorPreset → description == null (no bundle entry)
 * - Planet → always true (planets are not viewable content)
 */
export function isHiddenContent(c: UnlockableContent): boolean {
  if (c instanceof Block) return c.isHidden();
  if (c instanceof UnitType) return c.hidden;
  if (c instanceof StatusEffect) return contentName(c) === c.name || !c.show;
  if (c instanceof SectorPreset) return contentDescription(c) == null;
  if (c instanceof Planet) return true;
  if (c instanceof Item || c instanceof Liquid || c instanceof Weather) {
    return (c as unknown as { hidden?: boolean }).hidden === true;
  }
  return false;
}

// The per-content database grid filter lives in DatabaseDialogImpl.rebuild
// (Java DatabaseDialog.rebuild L134-137): !isHidden && !hideDatabase && planet
// tab && search — a single select() over the sorted contents.

// ===========================================================================
// ContentInfoDialog — "@info.title" (mindustry/ui/dialogs/ContentInfoDialog)
// ===========================================================================

/**
 * ContentInfoDialog.show(content) body — fills `table` (already cleared).
 *
 * `width` is the wrap width for the description/details labels — Java uses
 * fixed 500f/400f in the dialog; the database detail pane passes its own.
 */
function fillContentInfo(table: Table, content: UnlockableContent, width: number): void {
  table.margin(10);
  table.top().left();

  // initialize stats if they haven't been yet (content.checkStats())
  const stats = buildStats(content);
  const statMap = stats.toMap();

  // title: uiIcon (iconXLarge, Scaling.fit) + [accent] localizedName
  table.table((title1) => {
    title1.add(new Image(contentIcon(content), 'fit')).size(iconXLarge);
    title1.add(`[accent]${contentName(content)}`).padLeft(5);
  });
  table.row();

  const description = contentDescription(content);
  if (description != null) {
    const any = statMap.size > 0;

    if (any) {
      table.add(bundleGet('category.purpose', 'Purpose')).color(Pal.accent.cpy()).fillX().padTop(10);
      table.row();
    }

    const descCell = table.add(`[lightgray]${formatIcons(description)}`).fillX()
      .padLeft(any ? 10 : 0).width(width).padTop(any ? 0 : 10).left();
    (descCell.element as Label).setWrap(true);
    table.row();

    if (!stats.useCategories && any) {
      table.add(bundleGet('category.general', 'General')).fillX().color(Pal.accent.cpy());
      table.row();
    }
  }

  // stat sections (categories in StatCat order, stats sorted by id)
  for (const [cat, map] of statMap) {
    if (map.size === 0) continue;

    if (stats.useCategories) {
      table.add(statCatLabel(cat)).color(Pal.accent.cpy()).fillX();
      table.row();
    }

    for (const [stat, values] of map) {
      table.table((inset) => {
        inset.left();
        const labelCell = inset.add(`[lightgray]${stat.localized()}:[] `).left().top();
        // Stats.statInfo — tooltip when a "stat.<name>.info" bundle key exists
        const infoKey = `stat.${stat.name.toLowerCase()}.info`;
        if (Core.bundle != null && Core.bundle.has(infoKey)) {
          labelCell.tooltip(`@${infoKey}`);
        }
        for (const value of values) {
          value.display(inset);
          inset.add().size(10);
        }
      }).fillX().padLeft(10);
      table.row();
    }
  }

  const details = contentDetails(content);
  if (details != null) {
    // Java ContentInfoDialog.java L104 — content.unlocked() (NOT the DB's
    // (!isCampaign && !isMenu) short-circuit): unresearched content hides its
    // details even inside a custom game.
    const unlocked = content.unlocked || alwaysUnlocked(content);
    const hideDetails = (content as unknown as { hideDetails?: boolean }).hideDetails !== false;
    const text = unlocked || !hideDetails
      ? `[gray]${formatIcons(details)}[]`
      : `[gray]${Iconc.lock} ${bundleGet('unlock.incampaign', '< Unlock in campaign for details >')}[]`;
    const cell = table.add(text).pad(6).padTop(20).width(Math.min(width, 400)).fillX();
    (cell.element as Label).setWrap(true);
    table.row();
  }

  const credit = contentCredit(content);
  if (credit != null) {
    table.row();
    const cell = table.add(bundleF('content.createdby', [credit])).color(Color.gray.cpy()).padTop(40);
    table.row();
    void cell;
  }
}

/** ContentInfoDialog — the "@info.title" popup (ui.content). */
class ContentInfoDialogImpl extends BaseDialog {
  constructor() {
    super(bundleGet('info.title', 'Info'), Styles.defaultDialog); // W8-R4: scene style registry empty at build time — pass explicitly
    this.addCloseButton();
  }

  /**
   * ContentInfoDialog.show(UnlockableContent) — rebuilds the content view
   * and re-shows the dialog. Java: `if(isShown()) show(scene,
   * Actions.fadeIn(0f)) else show()` — an ALREADY-OPEN dialog re-shows
   * instantly (0-duration fade), a closed one fades in normally; the
   * previous content is never stale because cont is cleared first.
   */
  showContent(content: UnlockableContent): void {
    this.cont.clearChildren();
    const table = new Table();
    fillContentInfo(table, content, 500);
    const pane = new ScrollPane(table);
    table.marginRight(30);
    this.cont.add(pane);
    const wasShown = this.isShown();
    this.show();
    // Java Actions.fadeIn(0f): skip the fade when the dialog was already open
    // (e.g. clicking '?' for a second block while the dialog is up).
    if (wasShown) {
      this.color.a = 1;
      this.fadeTarget = 1;
    }
  }
}

let contentInfoInstance: ContentInfoDialogImpl | null = null;

/** The singleton ContentInfoDialog (Java ui.content). */
export function contentInfoDialog(): ContentInfoDialogImpl {
  if (contentInfoInstance == null) contentInfoInstance = new ContentInfoDialogImpl();
  return contentInfoInstance;
}

/** Java Vars.ui.content.show(content). */
export function showContentInfo(content: UnlockableContent): ContentInfoDialogImpl {
  const dialog = contentInfoDialog();
  dialog.showContent(content);
  return dialog;
}

// ===========================================================================
// DatabaseDialog
// ===========================================================================

/**
 * The database tag of a content item (Java UnlockableContent.databaseTag,
 * set by Block.postInit → Category name and UnitType.postInit → air/naval/
 * ground). Everything else is "default" (no sub-header shown).
 */
function databaseTag(c: UnlockableContent): string {
  if (c instanceof Block) return Category[c.category];
  if (c instanceof UnitType) return c.flying ? 'unit-air' : c.naval ? 'unit-naval' : 'unit-ground';
  return 'default';
}

/** Java UnlockableContent.allDatabaseTabs (vanilla sets it on StatusEffect + heatSource). */
function allDatabaseTabs(c: UnlockableContent): boolean {
  return (c as unknown as { allDatabaseTabs?: boolean }).allDatabaseTabs === true;
}

/** Java UnlockableContent.isBanned() — base false; Block checks the game rules. */
function isBannedContent(c: UnlockableContent): boolean {
  return c instanceof Block && c.isBanned();
}

/**
 * arc HandCursorListener (arc/scene/event/HandCursorListener.java L22-39):
 * mouse-only (pointer −1) hand cursor on enter, restore on exit. The port's
 * Button builds this listener inline (widgets.ts); database icons need it
 * too (Java DatabaseDialog L200 adds one per unlocked icon).
 */
class HandCursor extends InputListener {
  enter(_e: InputEvent, _x: number, _y: number, pointer: number, _from: SceneElement | null): void {
    if (pointer !== -1) return;
    setCursor(SystemCursor.hand);
  }

  exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: SceneElement | null): void {
    if (pointer === -1) restoreCursor();
  }
}

/**
 * Java UnlockableContent.databaseTabs, computed on demand (the port keeps no
 * field on the content classes):
 * - every content in a planet's tech tree gets that planet's tab — Java
 *   Planet.init L456-459 → techTree.addDatabaseTab(this) (content/TechTree.java
 *   L150-152); items/liquids/units only ever get tabs this way;
 * - blocks also take their shownPlanets — Java UnlockableContent.postInit
 *   L104 `databaseTabs.addAll(shownPlanets)` (the port fills Block.shownPlanets
 *   from the trees, game/research.ts buildTree — same source as vanilla).
 */
function computeDatabaseTabs(): Map<UnlockableContent, Set<Planet>> {
  const map = new Map<UnlockableContent, Set<Planet>>();
  const add = (c: UnlockableContent, p: Planet): void => {
    let set = map.get(c);
    if (set === undefined) {
      set = new Set();
      map.set(c, set);
    }
    set.add(p);
  };
  for (const node of TechTree.all) {
    if (node.planet != null) add(node.content, node.planet);
  }
  const planetByName = new Map<string, Planet>();
  for (const p of content.byType(ContentType.planet) as Planet[]) planetByName.set(p.name, p);
  for (const b of content.byType(ContentType.block) as Block[]) {
    for (const name of b.shownPlanets) {
      const p = planetByName.get(name);
      if (p != null) add(b, p);
    }
  }
  return map;
}

class DatabaseDialogImpl extends BaseDialog {
  /**
   * Java: `private UnlockableContent tab = Planets.sun` (the "all content"
   * tab). null ≡ sun — the dialog singleton may be constructed before planet
   * content loads (Java builds its UI after content init).
   */
  private tab: UnlockableContent | null = null;
  /** Java: `Table all` — the single scroll stack (tab row + every category). */
  private readonly all = new Table();
  private search = '';
  /** Java: `@Nullable Seq<UnlockableContent> allTabs` (null until checkTabList). */
  private allTabs: UnlockableContent[] | null = null;
  /** Java OrderedMap<category, OrderedMap<tag, Seq<content>>> sortedContents. */
  private sortedContents: Array<[string, Map<string, UnlockableContent[]>]> = [];
  /** content → planets whose tab lists it (Java databaseTabs). */
  private tabPlanets = new Map<UnlockableContent, Set<Planet>>();
  /** Java BaseDialog.wasPaused (BaseDialog.java L19) — see the pause wiring below. */
  private wasPaused = false;

  constructor() {
    super(bundleGet('database', 'Database'), Styles.defaultDialog); // W8-R4: scene style registry empty at build time — pass explicitly
    this.addCloseButton();

    // Java DatabaseDialog.java L39 `shouldPause = true` + BaseDialog.java
    // L27-39 — the in-game database PAUSES the game while open (an
    // already-paused game is not resumed on close). Pattern:
    // dialogs-techtree.ts (W12-R5 D2).
    this.shown(() => {
      if (state.isGame) {
        this.wasPaused = state.isPaused;
        state.set(State.paused);
      }
    });
    this.hidden(() => {
      if (state.isGame && !this.wasPaused) state.set(State.playing);
    });

    // Java L57-61 — search row: Icon.zoom + field("@players.search")
    const search = new Table();
    search.add(new Image(Icon.zoom ?? null)).padRight(8);
    const field = new TextField('');
    field.changed(() => {
      this.search = field.getText().toLowerCase(); // Java rebuild(): no trim
      this.rebuild();
    });
    field.setMessageText(bundleGet('players.search', 'search'));
    search.add(field).growX();
    field.name = 'search';

    // Java L54 — all.margin(20).marginTop(0).marginRight(30)
    this.all.margin(20).marginTop(0).marginRight(30);

    this.cont.top();
    this.cont.add(search).fillX().padBottom(4);
    this.cont.row();

    // Java L63 — cont.pane(all).scrollX(false): ONE vertical scroll pane
    const pane = new ScrollPane(this.all);
    pane.setFadeScrollBars(false);
    pane.setScrollingDisabledX(true);
    pane.name = 'db-pane';
    this.cont.add(pane).grow();

    // Java L41-51 — shown(): refresh tabs/contents, follow the campaign
    // planet (state.getPlanet()), rebuild. onResize → rebuild.
    this.shown(() => {
      this.checkTabList();
      this.sortContents();
      if (state.isCampaign || state.isGame) {
        const planet = content.getByName<Planet>(ContentType.planet, state.getPlanet());
        if (planet !== null && this.allTabs!.includes(planet)) this.tab = planet;
      }
      this.rebuild();
    });
    this.resized(() => this.rebuild());
  }

  /** Java DatabaseDialog.checkTabList L66-80 — cached tab list (sun + planets). */
  private checkTabList(): void {
    if (this.allTabs != null) return;
    this.tabPlanets = computeDatabaseTabs();
    const set = new Set<UnlockableContent>();
    for (const planets of this.tabPlanets.values()) {
      for (const p of planets) set.add(p);
    }
    // Java: all.toSeq().sort() (content id order), then insert(0, Planets.sun)
    const tabs = [...set].sort((a, b) => a.id - b.id);
    tabs.unshift(Planets.sun as UnlockableContent);
    this.allTabs = tabs;
  }

  /**
   * Java DatabaseDialog.sortContents L82-100 — category → tag → contents, in
   * content-map order (ContentType enum order: item, block, liquid, status,
   * unit, weather†, sector†, planet† — † hidden, filtered at rebuild).
   */
  private sortContents(): void {
    const byCategory = new Map<string, Map<string, UnlockableContent[]>>();
    for (const type of ContentTypeAll) {
      for (const c of content.byType(type)) {
        if (!(c instanceof UnlockableContent)) continue;
        // Java: u.databaseCategory ?? contentType.name() (no vanilla overrides)
        const cat = ContentType[type];
        const tag = databaseTag(c);
        let byTag = byCategory.get(cat);
        if (byTag === undefined) {
          byTag = new Map();
          byCategory.set(cat, byTag);
        }
        let arr = byTag.get(tag);
        if (arr === undefined) {
          arr = [];
          byTag.set(tag, arr);
        }
        arr.push(c);
      }
    }
    this.sortedContents = [...byCategory.entries()];
  }

  /** Java DatabaseDialog.rebuild L102-238 — tab row + every visible section. */
  private rebuild(): void {
    this.checkTabList();
    this.all.clearChildren();
    const text = this.search;
    const sun = Planets.sun as UnlockableContent;
    const tab = this.tab ?? sun;
    const allTabs = this.allTabs!;

    // Java L108-120 — tab row (INSIDE the scroll pane): sun → Icon.eyeSmall,
    // planets → Icon.icons.get(p.icon) tinted iconColor; 50px clearNoneTogglei
    // buttons with iconMed images, row break every 10.
    this.all.table((t) => {
      let i = 0;
      for (const c of allTabs) {
        const drawable: Drawable | null = c === sun
          ? Icon.eyeSmall ?? null
          : c instanceof Planet
            ? Icon.icons.get(c.iconName) ?? Icon.commandRally ?? null
            : contentIcon(c);
        const btn = new ImageButton(drawable, Styles.clearNoneTogglei);
        btn.resizeImage(iconMed);
        btn.clicked(() => {
          this.tab = c;
          this.rebuild();
        });
        btn.update(() => btn.setChecked(tab === c));
        btn.tooltipText = c === sun ? bundleGet('all', 'All') : contentName(c);
        // Java: but.getStyle().imageUpColor = planet ? p.iconColor : white
        const style = btn.getStyle();
        if (style != null) style.imageUpColor = c instanceof Planet ? c.iconColor.cpy() : Color.white.cpy();
        t.add(btn).size(50);
        if (++i % 10 === 0) t.row();
      }
    });
    this.all.row();

    let hasResult = false;

    for (const [categoryName, categoryContents] of this.sortedContents) {
      const tmpCategory: Array<[string, UnlockableContent[]]> = [];
      let categoryHasResult = false;

      for (const [tagName, contents] of categoryContents) {
        // Java L134-137 — !isHidden && !hideDatabase && planet tab && search
        const array = contents.filter((u) =>
          !isHiddenContent(u) && !hideDatabase(u)
          && (tab === sun || allDatabaseTabs(u) || this.tabPlanets.get(u)?.has(tab as Planet) === true)
          && (text.length === 0 || contentName(u).toLowerCase().includes(text)));
        if (array.length === 0) continue;

        hasResult = true;
        categoryHasResult = true;

        // Java L144-146 — in-game only: banned last, then content id
        if (state.isGame) {
          array.sort((a, b) => Number(isBannedContent(a)) - Number(isBannedContent(b)) || a.id - b.id);
        }

        tmpCategory.push([tagName, array]);
      }

      if (tmpCategory.length === 0 || !categoryHasResult) continue;

      // Java L153-156 — accent category header + 3px divider
      this.all.add(bundleGet(`database-category.${categoryName}`, categoryName)).growX().left().color(Pal.accent.cpy());
      this.all.row();
      this.all.image(Styles.whiteui).pad(5).padLeft(0).padRight(0).height(3).color(Pal.accent.cpy()).growX();
      this.all.row();

      this.all.table((sub) => {
        for (const [tagName, array] of tmpCategory) {
          // Java L164-170 — tag sub-header (gray), skipped for "default"
          if (tagName !== 'default') {
            sub.table((tag) => {
              tag.add(bundleGet(`database-tag.${tagName}`, tagName)).left().color(Pal.gray.cpy());
              tag.image(Styles.whiteui).growX().pad(5).height(3).color(Pal.gray.cpy());
              tag.name = `db-tag-${tagName}`;
            }).pad(4, 8, 4, 8).growX();
            sub.row();
          }

          // Java L172-226 — the icon grid
          sub.table((list) => {
            list.left();
            this.addIconGrid(list, array);
          });
          sub.row();
        }
      }).growX().left().padBottom(10);
      this.all.row();
    }

    if (!hasResult) {
      this.all.add(bundleGet('none.found', '<none found>'));
    }
  }

  /** Java DatabaseDialog.rebuild inner list table L172-226 — the icon grid. */
  private addIconGrid(list: Table, array: UnlockableContent[]): void {
    // Java L175: cols = clamp((graphics.width - scl(30)) / scl(32 + 12), 1, 22)
    const graphics = Core.graphics;
    const cols = graphics != null
      ? Math.max(1, Math.min(22, Math.floor((graphics.width - 30) / 44)))
      : 8;
    let count = 0;

    for (const unlock of array) {
      const unlocked = unlockedForDatabase(unlock);
      // Java L179: unlocked ? Image(uiIcon, lightGray, Scaling.fit)
      //                : Image(Icon.lock, Pal.gray)
      const image = unlocked ? new Image(contentIcon(unlock), 'fit') : new Image(Icon.lock ?? null);
      image.setColor(unlocked ? Color.lightGray.cpy() : Pal.gray.cpy());
      image.name = `db-cell-${unlock.name}`;

      // Java L182-195 — banned blocks (in-game only) get a scarlet cancel
      // overlay in a stack; patched-mod notice has no port equivalent (no mods)
      if (state.isGame && isBannedContent(unlock)) {
        const cancel = new Image(Icon.cancel ?? null);
        cancel.setColor(Color.scarlet.cpy());
        cancel.touchable = 'disabled';
        list.stack(image, cancel).size(8 * 4).pad(3);
      } else {
        list.add(image).size(8 * 4).pad(3);
      }

      const listener = new ClickListener();
      image.addListener(listener);

      if (unlocked) {
        // Java L199-201 — hand cursor + hover color lerp (desktop, unlocked)
        image.addListener(new HandCursor());
        image.update(() => image.color.lerp(
          listener.isOver() ? Color.white : Color.lightGray,
          Math.min(Math.max(0.4 * Time.delta, 0), 1))); // Java: Mathf.clamp(0.4f * Time.delta)

        // Java L204-214 — click opens ui.content.show(unlock); shift-click
        // copies the icon glyph to the clipboard + "@copied" fade
        image.clicked(() => {
          const glyph = getUnicodeStr(unlock.name);
          if (Core.input != null && Core.input.keyDown(KeyCode.shiftLeft) && glyph !== '') {
            void navigator.clipboard?.writeText(glyph);
            UI.showInfoFade(bundleGet('copied', 'Copied.'));
          } else {
            showContentInfo(unlock);
          }
        });
        image.tooltipText = contentName(unlock);
      }

      if (++count % cols === 0) list.row();
    }

    // Java L221-225 — clear filler images completing the partial row
    // (quirk: `cols - count`, NOT `cols - count % cols` — only a partial
    // FIRST row can ever get fillers)
    for (let k = 0; k < cols - count; k++) {
      const filler = new Image();
      filler.setColor(Color.clear);
      list.add(filler).size(8 * 4).pad(3);
    }
  }
}

let databaseInstance: DatabaseDialogImpl | null = null;

/** The singleton DatabaseDialog (ui.database). */
export function databaseDialog(): DatabaseDialogImpl {
  if (databaseInstance == null) databaseInstance = new DatabaseDialogImpl();
  return databaseInstance;
}

/**
 * Opens the Core Database (Java ui.database.show()).
 *
 * Wiring note: the main menu's Database submenu button (mainmenu.ts,
 * `new MenuButton(UI.get('database'), Icon.book, ...)`) must call this —
 * one line: `() => showDatabase()`.
 */
export function showDatabase(): DatabaseDialogImpl {
  const dialog = databaseDialog();
  dialog.show();
  return dialog;
}
