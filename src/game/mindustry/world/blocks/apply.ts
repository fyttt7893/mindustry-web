/**
 * apply.ts — the behavior attachment layer (W3-N).
 *
 * `applyBlockBehaviors()` attaches the W3-N behavior classes (world/blocks/*.ts)
 * to the content entries registered by the content wave (content/blocks.ts, 446
 * blocks). Attachments are NAME-BASED (`content.getByName(ContentType.block, name)`)
 * so this module stays decoupled from the Blocks export object layout — the
 * stat carrier classes only need to expose the original Java field names
 * (see the *Stats interfaces in each behavior file).
 *
 * Call this ONCE after content loads (Items/StatusEffects/Liquids/Bullets/
 * UnitTypes/Blocks all registered) and BEFORE any world is loaded. The
 * function is idempotent (re-attaching the same factories is safe).
 *
 * After attaching, the content-init phase for blocks runs (`Block.init()` for
 * every registered block): consumers are applied, item/liquid filters built,
 * derived stats (health, liquid capacity...) finalized. This mirrors the Java
 * ContentLoader order (createBaseContent -> init) which no other module
 * performs for blocks yet.
 *
 * Any gameplay-relevant block that gets NO dedicated behavior here is reported
 * once via console.debug (see `reportGaps()`), with the reason.
 */
import { ContentType, content } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Color } from '@/game/arc/graphics/color';
import { Vars } from '@/game/mindustry/core/vars';
import type { Team } from '@/game/mindustry/core/teams';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { Mathf, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import type { Reads, Writes } from '@/game/arc/util/io';
import { Layer } from '../../graphics/layer';
import { Point2, Geometry } from '../tile';
import type { Tile } from '../tile';
import type { Block } from '../block';
import { ConsumeLiquidBase, ConsumeItems } from '../block';
import type { Building } from '../building';
import { ItemStack } from '../../type/types';
import type { Item } from '../../type/types';
import { world } from '../world';
import { PowerGraph } from '../power';
import { ConsumeLiquidAmmoDef, OverlayFloorBlock, RemoveOreBlock, RemoveWallBlock } from '../../content/blocks-def';
import { onBulletEffect } from '../../entities/bullets';
import { onWeaponEffect, onWeaponSound, onWeaponShake } from '../../content/units';
import { Effect, Fx } from '../../entities/effects';
import { Drawf } from '../../graphics/drawf'; // canonical Drawf.laser for the bore beams (W12-F1 R7 — replaced the deleted local drawfLaser copy)
import {
  Timers,
  approachDelta,
  canDraw,
  consumeBuilderOf,
  ensureTimers,
  findRegion,
  lerpDelta,
  playSound,
  registerUnitQuery,
  registerUnitUpgrader,
  st,
  BehaviorBuild,
} from './behavior-bridge';
import type { LiquidTurretStats } from './turrets';
import { Groups } from '../../entities/groups';
import type { Unit } from '../../entities/unit';
import type { UnitType } from '../../content/units';
import type { UnitRef } from './behavior-bridge';
import { registerPowerNodeNames, PowerNodeBuild, PowerNodeStats, BeamNodeBuild, BatteryBuild, GeneratorBuild, ConsumeGeneratorBuild, ThermalGeneratorBuild, SolarGeneratorBuild, PowerSourceBuild, NuclearReactorBuild } from './powerblocks';

import {
  ConveyorBuild,
  RouterBuild,
  JunctionBuild,
  SorterBuild,
  OverflowGateBuild,
  OverflowDuctBuild,
  ItemBridgeBuild,
  BufferedItemBridgeBuild,
  DirectionBridgeBuild,
  DuctBuild,
  DuctRouterBuild,
  DirectionalUnloaderBuild,
  ConduitBuild,
  LiquidRouterBuild,
  LiquidBridgeBuild,
  DirectionLiquidBridgeBuild,
  LiquidJunctionBuild,
  ItemSourceBuild,
  LiquidSourceBuild,
  ItemVoidBuild,
  bridgeConfigInt,
  bridgeConfigPoint,
  itemSourceConfig,
  itemSourceDrawPlanConfig,
  liquidSourceConfig,
  liquidSourceDrawPlanConfig,
  // W19-A2 P1-3: DirectionalUnloader config + ghost (DirectionalUnloader.java L48-55/L72-74).
  directionalUnloaderDrawPlanConfig,
  sorterConfig,
} from './distribution';
import {
  BurstDrillBuild,
  DrillBuild,
  GenericCrafterBuild,
  SeparatorBuild,
  PumpBuild,
  SolidPumpBuild,
  WallCrafterBuild,
  attributeCrafterCanPlaceOn,
  drillCanPlaceOn,
  pumpCanPlaceOn,
  solidPumpCanPlaceOn,
  thermalGeneratorCanPlaceOn,
  unitAssemblerCanPlaceOn,
  unitAssemblerModuleCanPlaceOn,
  unitCargoLoaderCanPlaceOn,
  wallCrafterCanPlaceOn,
} from './production';
import {
  ContinuousLiquidTurretBuild,
  ContinuousTurretBuild,
  ItemTurretBuild,
  LaserTurretBuild,
  LiquidTurretBuild,
  PowerTurretBuild,
  TractorBeamTurretBuild,
  normalizeLiquidAmmoTypes,
} from './turrets';
import { DoorBuild, MendProjectorBuild, OverdriveProjectorBuild, RegenProjectorBuild, RepairTowerBuild, RepairPointBuild, doorConfig } from './defense';
import { CoreBuild, StorageBuild, UnloaderBuild, coreCanBreak, coreCanPlaceOn, coreCanReplace } from './storage';
import { UnitFactoryBuild, ReconstructorBuild, ConsumeItemPlans, unitFactoryConfig } from './units';
import {
  LogicBuild,
  LogicDisplayBuild,
  MemoryBuild,
  MessageBuild,
  SwitchBuild,
  logicAccessibleCanBreak,
  logicCanBreak,
  logicConfig,
  logicIconConfig,
  logicLinkConfig,
  logicTagConfig,
  messageConfig,
  switchConfig,
} from './logicblocks';

// ===========================================================================
// attachment helpers
// ===========================================================================

/** Names that were requested but not registered by the content wave. */
export const missing: string[] = [];

/** Attached block names, by behavior family (for the report + tests). */
export const attachedByFamily = new Map<string, string[]>();

let attached = 0;

/** Look up a registered block by name; null (recorded in `missing`) when absent. */
function blk(name: string): Block | null {
  const b = content.getByName<Block>(ContentType.block, name);
  if (b === null) missing.push(name);
  return b;
}

/** Record a successful attachment under its family name. */
function record(family: string, name: string): void {
  let list = attachedByFamily.get(family);
  if (list === undefined) {
    list = [];
    attachedByFamily.set(family, list);
  }
  list.push(name);
}

/** Attach a building factory + ensure required flags/timers. */
function attach(
  family: string,
  name: string,
  factory: () => Building,
  opts: { update?: boolean; hasItems?: boolean; hasLiquids?: boolean; hasPower?: boolean } = {}
): Block | null {
  const block = blk(name);
  if (block === null) return null;

  block.buildType = factory;
  attached++;
  record(family, name);

  // the behaviors need these modules/flags; the content wave normally sets
  // the same values from the Java sources, but enforce them so behavior is
  // correct even when a stat carrier missed one.
  if (opts.update) block.update = true;
  if (opts.hasItems) {
    block.hasItems = true;
    if (block.itemCapacity <= 0) block.itemCapacity = 10;
  }
  if (opts.hasLiquids) {
    block.hasLiquids = true;
    if (block.liquidCapacity < 0) block.liquidCapacity = 10;
  }
  if (opts.hasPower) block.hasPower = true;
  ensureTimers(block);
  return block;
}

/**
 * Java BaseTurret.init(): the coolant consumer is an optional booster whose
 * per-tick update is disabled — TurretBuild.updateCooling() drives it manually.
 * The content wave registers the ConsumeCoolantDef without these flags.
 */
function optionalizeTurretCoolant(block: Block | null): void {
  if (block === null) return;
  for (const c of consumeBuilderOf(block)) {
    if (c instanceof ConsumeLiquidBase) {
      c.update = false;
      c.optional = true;
      c.booster = true;
    }
  }
}

/** Names known to need behavior but intentionally left on the default Building. */
const gaps: { name: string; reason: string }[] = [];

/**
 * Wire the behavior-bridge entity hooks to the real entity groups (W3-M).
 * The bridges default to inert so the game boots headless; this makes turret
 * targeting / repair towers / reconstructors work against real units.
 */
function registerEntityBridges(): void {
  registerUnitQuery((team, x, y, range, pred) => {
    const out: UnitRef[] = [];
    const r2 = range * range;
    for (const u of Groups.unit.all) {
      if (team !== null && u.team !== team) continue;
      const dx = u.x - x, dy = u.y - y;
      if (dx * dx + dy * dy > r2) continue;
      if (pred(u as unknown as UnitRef)) out.push(u as unknown as UnitRef);
    }
    return out;
  });

  registerUnitUpgrader((unit, newTypeName) => {
    const type = content.getByName(ContentType.unit, newTypeName) as UnitType | null;
    if (type == null || typeof type.create !== 'function') return null;
    (unit as unknown as Unit).setType(type);
    return unit;
  });
}

function gap(name: string, reason: string): void {
  const b = content.getByName<Block>(ContentType.block, name);
  if (b === null) return; // not registered at all — counted as missing only if requested
  gaps.push({ name, reason });
}

/** Whether the entity FX/sound hooks are wired (idempotency guard). */
let entityHooksRegistered = false;

/** Resolves an Fx name to the registered effect (null when unknown). */
function fxOf(name: string): Effect | null {
  const fx = (Fx as unknown as Record<string, unknown>)[name];
  return fx instanceof Effect ? fx : null;
}

/**
 * Wire the entity-wave name-string hooks to the real Fx / sound systems
 * (Java calls Fx.*.at / Sounds.*.at directly; the port routes the same names
 * through these registries):
 * - bullets.ts onBulletEffect — bullet hit/despawn/shoot effects
 * - content/units.ts onWeaponEffect/onWeaponSound/onWeaponShake — weapon
 *   muzzle flashes, shoot sounds and screen shake
 * Sounds play through the behavior-bridge positional player registered by
 * soundctl (pan + falloff relative to the camera); no-ops headless.
 */
function registerEntityFxSoundHooks(): void {
  if (entityHooksRegistered) return;
  entityHooksRegistered = true;

  onBulletEffect((name, x, y, rotation, color) => {
    fxOf(name)?.at(x, y, rotation, color ?? Color.white);
  });

  onWeaponEffect((name, x, y, rotation, color) => {
    fxOf(name)?.at(x, y, rotation, color ?? Color.white);
  });

  onWeaponSound((name, x, y, pitch, volume) => {
    playSound(name, x, y, volume, pitch);
  });

  onWeaponShake((strength, _x, _y) => {
    // Java Weapon.bullet: Effect.shake(shake, shake)
    Effect.shake(strength, strength);
  });
}

// ===========================================================================
// the attachment table
// ===========================================================================

export function applyBlockBehaviors(): void {
  missing.length = 0;
  attached = 0;
  attachedByFamily.clear();
  gaps.length = 0;

  registerEntityBridges();
  registerEntityFxSoundHooks();

  // ---------------------------------------------------------------------
  // distribution — conveyors, routers, junctions, sorters, gates, bridges
  // ---------------------------------------------------------------------
  for (const name of ['conveyor', 'titanium-conveyor', 'armored-conveyor']) {
    attach('conveyor', name, () => new ConveyorBuild(), { update: true, hasItems: true });
  }
  for (const name of ['duct', 'armored-duct']) {
    attach('duct', name, () => new DuctBuild(), { update: true, hasItems: true });
  }
  {
    const b = attach('router', 'duct-router', () => new DuctRouterBuild(), { update: true, hasItems: true });
    // Java DuctRouter ctor (DuctRouter.java L43-44): config(Item) + configClear.
    if (b !== null) {
      b.config('Item', sorterConfig);
      b.configClear((build) => sorterConfig(build, null));
    }
  }
  // NOTE: Java v159.7 has NO "duct-junction" block (the DuctJunction class
  // exists but is never registered — see Blocks.java; duct.junctionReplacement
  // is commented out), so no behavior is attached for it.
  for (const name of ['router', 'distributor']) {
    attach('router', name, () => new RouterBuild(), { update: true, hasItems: true });
  }
  attach('junction', 'junction', () => new JunctionBuild(), { update: true, hasItems: true });
  for (const name of ['sorter', 'inverted-sorter']) {
    const b = attach('sorter', name, () => new SorterBuild(), { hasItems: true });
    if (b !== null) {
      b.config('Item', sorterConfig);
      b.configClear((build) => sorterConfig(build, null));
      b.saveConfig = true;
      b.copyConfig = true;
    }
  }
  for (const name of ['overflow-gate', 'underflow-gate']) {
    attach('overflow-gate', name, () => new OverflowGateBuild(), { hasItems: true });
  }
  // Java: overflow/underflow-duct are OverflowDuct, not OverflowGate
  // (Blocks.java L2201/L2209 → OverflowDuct.java; underflow sets invert=true).
  for (const name of ['overflow-duct', 'underflow-duct']) {
    attach('overflow-duct', name, () => new OverflowDuctBuild(), { update: true, hasItems: true });
  }
  // bridge-conveyor is a BufferedItemBridge (ItemBridge + ItemBuffer);
  // phase-conveyor is a plain ItemBridge; duct-bridge is a DirectionBridge
  // (NO persistence beyond the base — Java DirectionBridgeBuild has no write/read).
  {
    const b = attach('item-bridge', 'bridge-conveyor', () => new BufferedItemBridgeBuild(), { update: true, hasItems: true });
    if (b !== null) {
      b.config('Point2', bridgeConfigPoint);
      b.config('Integer', bridgeConfigInt);
    }
  }
  {
    const b = attach('item-bridge', 'phase-conveyor', () => new ItemBridgeBuild(), { update: true, hasItems: true });
    if (b !== null) {
      b.config('Point2', bridgeConfigPoint);
      b.config('Integer', bridgeConfigInt);
    }
  }
  {
    const b = attach('item-bridge', 'duct-bridge', () => new DirectionBridgeBuild(), { update: true, hasItems: true });
    if (b !== null) {
      b.config('Point2', bridgeConfigPoint);
      b.config('Integer', bridgeConfigInt);
    }
  }

  // ---------------------------------------------------------------------
  // liquid transport
  // ---------------------------------------------------------------------
  for (const name of ['conduit', 'pulse-conduit', 'plated-conduit', 'reinforced-conduit']) {
    attach('conduit', name, () => new ConduitBuild(), { update: true, hasLiquids: true });
  }
  for (const name of ['liquid-router', 'liquid-container', 'liquid-tank', 'reinforced-liquid-router', 'reinforced-liquid-container', 'reinforced-liquid-tank']) {
    attach('liquid-router', name, () => new LiquidRouterBuild(), { update: true, hasLiquids: true });
  }
  // Java: bridge-conduit/phase-conduit are LiquidBridge (Blocks.java L2373/L2384)
  // and reinforced-bridge-conduit is DirectionLiquidBridge (L2431) — NOT
  // LiquidRouter. The port's LiquidBridgeBuild/DirectionLiquidBridgeBuild were
  // implemented in W11-A2 but never wired.
  for (const name of ['bridge-conduit', 'phase-conduit']) {
    const b = attach('liquid-bridge', name, () => new LiquidBridgeBuild(), { update: true, hasLiquids: true });
    if (b !== null) {
      b.config('Point2', bridgeConfigPoint);
      b.config('Integer', bridgeConfigInt);
    }
  }
  {
    attach('liquid-bridge', 'reinforced-bridge-conduit', () => new DirectionLiquidBridgeBuild(), { update: true, hasLiquids: true });
  }
  for (const name of ['liquid-junction', 'reinforced-liquid-junction']) {
    attach('liquid-junction', name, () => new LiquidJunctionBuild(), { hasLiquids: true });
  }
  for (const name of ['mechanical-pump', 'rotary-pump', 'impulse-pump', 'reinforced-pump']) {
    // Java Pump.canPlaceOn (Pump.java L83-96 — W13-R3 D4): pumps need a liquid
    // floor under the footprint (multiblocks: a single liquid type).
    const b = attach('pump', name, () => new PumpBuild(), { update: true, hasLiquids: true });
    if (b !== null) b.canPlaceOn = pumpCanPlaceOn;
  }
  {
    // Java SolidPump.canPlaceOn (SolidPump.java L68-72 — W13-R3 D4).
    const b = attach('pump', 'water-extractor', () => new SolidPumpBuild(), { update: true, hasLiquids: true, hasPower: true });
    if (b !== null) b.canPlaceOn = solidPumpCanPlaceOn;
  }
  {
    // Java Fracker (oil-extractor) inherits SolidPump.canPlaceOn.
    const b = attach('pump', 'oil-extractor', () => new SolidPumpBuild(), { update: true, hasLiquids: true, hasItems: true, hasPower: true });
    if (b !== null) b.canPlaceOn = solidPumpCanPlaceOn;
  }

  // ---------------------------------------------------------------------
  // production — drills
  // ---------------------------------------------------------------------
  for (const name of ['mechanical-drill', 'pneumatic-drill', 'laser-drill', 'blast-drill']) {
    // Java Drill.canPlaceOn (Drill.java L125-137 — W13-R3 D4): vanilla refuses
    // a drill on bare ground (needs minable ore under the footprint).
    const b = attach('drill', name, () => new DrillBuild(), { update: true, hasItems: true, hasLiquids: true });
    if (b !== null) b.canPlaceOn = drillCanPlaceOn;
  }
  // Java BurstDrill.BurstDrillBuild — charge-up arrows, no rotator (W12-F1 D4e).
  // impact-drill/eruption-drill are BurstDrill in Blocks.java L3071/L3094;
  // blast-drill (L2900) is a plain Drill and stays above.
  for (const name of ['impact-drill', 'eruption-drill']) {
    // BurstDrill inherits Drill.canPlaceOn.
    const b = attach('drill', name, () => new BurstDrillBuild(), { update: true, hasItems: true, hasLiquids: true });
    if (b !== null) b.canPlaceOn = drillCanPlaceOn;
  }
  // beam drills (plasma bores) — full BeamDrill port (W11-A4, see BeamDrillBuild below)
  for (const name of ['plasma-bore', 'large-plasma-bore']) {
    const b = attach('beam-drill', name, () => new BeamDrillBuild(), { update: true, hasItems: true });
    if (b !== null) {
      // Java BeamDrill.canPlaceOn (BeamDrill.java L198-214): a bore may only be
      // placed when at least one side scan finds a minable wall in range.
      b.canPlaceOn = beamDrillCanPlaceOn;
    }
  }
  for (const name of ['cliff-crusher', 'large-cliff-crusher']) {
    // Java WallCrafter.canPlaceOn (WallCrafter.java L136-139 — W13-R3 D4):
    // facing-wall efficiency must be positive.
    const b = attach('wall-crafter', name, () => new WallCrafterBuild(), { update: true, hasItems: true });
    if (b !== null) b.canPlaceOn = wallCrafterCanPlaceOn;
  }

  // ---------------------------------------------------------------------
  // production — crafters (GenericCrafter + AttributeCrafter + HeatCrafter)
  // ---------------------------------------------------------------------
  const crafters = [
    'graphite-press', 'multi-press', 'silicon-smelter', 'kiln', 'plastanium-compressor',
    'phase-weaver', 'surge-smelter', 'cryofluid-mixer', 'pyratite-mixer', 'blast-mixer',
    'melter', 'spore-press', 'pulverizer', 'coal-centrifuge', 'silicon-arc-furnace',
    'electrolyzer', 'slag-centrifuge',
    // AttributeCrafter
    'silicon-crucible', 'cultivator', 'vent-condenser',
    // HeatCrafter (heat input approximated as satisfied — see production.ts)
    'atmospheric-concentrator', 'carbide-crucible', 'surge-crucible', 'cyanogen-synthesizer', 'phase-synthesizer',
  ];
  for (const name of crafters) {
    attach('crafter', name, () => new GenericCrafterBuild(), { update: true, hasItems: true });
  }
  // Java AttributeCrafter.canPlaceOn (AttributeCrafter.java L48-52 — W13-R3
  // D4): the AttributeCrafter rows of `crafters` (HeatCrafter extends
  // GenericCrafter, NOT AttributeCrafter — no gate for those).
  for (const name of ['silicon-crucible', 'cultivator', 'vent-condenser']) {
    const b = blk(name);
    if (b !== null) b.canPlaceOn = attributeCrafterCanPlaceOn;
  }
  for (const name of ['separator', 'disassembler']) {
    attach('separator', name, () => new SeparatorBuild(), { update: true, hasItems: true, hasLiquids: true });
  }

  // ---------------------------------------------------------------------
  // power
  // ---------------------------------------------------------------------
  const nodeNames = ['power-node', 'power-node-large', 'surge-tower', 'beam-link'];
  registerPowerNodeNames(nodeNames);
  for (const name of nodeNames) {
    const b = attach('power-node', name, () => new PowerNodeBuild(), { hasPower: true });
    if (b !== null) {
      b.config('Integer', powerNodeLinkConfig);
      b.config('Point2[]', powerNodeLinksConfig);
    }
  }
  for (const name of ['beam-node', 'beam-tower']) {
    attach('beam-node', name, () => new BeamNodeBuild(), { update: true, hasPower: true });
  }
  for (const name of ['battery', 'battery-large']) {
    attach('battery', name, () => new BatteryBuild(), { hasPower: true });
  }
  for (const name of [
    'combustion-generator', 'steam-generator', 'rtg-generator', 'differential-generator',
    'chemical-combustion-chamber', 'pyrolysis-generator',
  ]) {
    attach('consume-generator', name, () => new ConsumeGeneratorBuild(), { update: true, hasPower: true, hasItems: true });
  }
  for (const name of ['thermal-generator', 'turbine-condenser']) {
    const b = attach('thermal-generator', name, () => new ThermalGeneratorBuild(), { update: true, hasPower: true });
    // Java ThermalGenerator.canPlaceOn (ThermalGenerator.java L69-72): raw
    // floor-attribute sum must exceed minEfficiency — the turbine condenser
    // (attribute=steam, minEfficiency=9-0.0001) requires steam vents beneath.
    if (b !== null) b.canPlaceOn = thermalGeneratorCanPlaceOn;
  }
  for (const name of ['solar-panel', 'solar-panel-large']) {
    attach('solar-generator', name, () => new SolarGeneratorBuild(), { update: true, hasPower: true });
  }
  attach('power-source', 'power-source', () => new PowerSourceBuild(), { update: true, hasPower: true });
  attach('power-void', 'power-void', () => new GeneratorBuild(), { hasPower: true });
  attach('nuclear-reactor', 'thorium-reactor', () => new NuclearReactorBuild(), { update: true, hasPower: true, hasItems: true, hasLiquids: true });

  // ---------------------------------------------------------------------
  // turrets
  // ---------------------------------------------------------------------
  const itemTurrets = [
    'duo', 'scatter', 'scorch', 'hail', 'salvo', 'swarmer', 'ripple', 'cyclone',
    'fuse', 'foreshadow', 'spectre', 'breach', 'diffuse', 'titan', 'disperse',
    'scathe', 'smite',
  ];
  for (const name of itemTurrets) {
    const b = attach('item-turret', name, () => new ItemTurretBuild(), { update: true, hasItems: true, hasLiquids: true });
    optionalizeTurretCoolant(b);
  }
  for (const name of ['lancer', 'arc', 'afflict', 'malign']) {
    const b = attach('power-turret', name, () => new PowerTurretBuild(), { update: true, hasPower: true, hasLiquids: true });
    optionalizeTurretCoolant(b);
  }
  {
    const b = attach('laser-turret', 'meltdown', () => new LaserTurretBuild(), { update: true, hasPower: true, hasLiquids: true });
    optionalizeTurretCoolant(b);
  }
  for (const name of ['wave', 'tsunami']) {
    const b = attach('liquid-turret', name, () => new LiquidTurretBuild(), { update: true, hasLiquids: true });
    optionalizeTurretCoolant(b);
    // Java LiquidTurret.init (LiquidTurret.java L44-56): consume any ammo
    // liquid — update() EMPTY (ammo is spent by useAmmo on shoot, NOT
    // per-tick) and display() EMPTY (Stat.ammo lists the liquids).
    // setUpdate(false) ≡ the empty update() override (Consume.update only
    // gates the updateConsumers walk); noStatDisplay covers display().
    if (b !== null) {
      const ammo = normalizeLiquidAmmoTypes(st<LiquidTurretStats>(b).ammoTypes);
      const keys = new Set(ammo.map(([l]) => l));
      b.consume(new ConsumeLiquidAmmoDef((l) => keys.has(l), 1)).setUpdate(false);
    }
  }
  {
    const b = attach('liquid-turret', 'sublimate', () => new ContinuousLiquidTurretBuild(), { update: true, hasLiquids: true });
    optionalizeTurretCoolant(b);
    // Java ContinuousLiquidTurret.init (ContinuousLiquidTurret.java L38-53):
    // ConsumeLiquidFilter(ammo liquids, liquidConsumed=18/60) with
    // multiplier 1/ammoMultiplier of the current liquid — a REAL per-tick
    // drain while consuming (unlike wave/tsunami), display() EMPTY. Was
    // unported: sublimate fired without draining ozone (W14-F4 Remaining 1).
    if (b !== null) {
      const ammo = normalizeLiquidAmmoTypes(st<LiquidTurretStats>(b).ammoTypes);
      const keys = new Set(ammo.map(([l]) => l));
      const consumed = st<{ liquidConsumed?: number }>(b).liquidConsumed ?? 1 / 60;
      b.consume(new ConsumeLiquidAmmoDef(
        (l) => keys.has(l),
        consumed,
        (l) => {
          const data = ammo.find(([liq]) => liq === l);
          return data != null && data[1].ammoMultiplier !== undefined ? data[1].ammoMultiplier : null;
        },
      ));
    }
  }
  {
    const b = attach('continuous-turret', 'lustre', () => new ContinuousTurretBuild(), { update: true });
    optionalizeTurretCoolant(b);
  }
  {
    const b = attach('tractor-beam-turret', 'parallax', () => new TractorBeamTurretBuild(), { update: true, hasPower: true });
    optionalizeTurretCoolant(b);
  }

  // ---------------------------------------------------------------------
  // defense — doors, projectors, repair
  // ---------------------------------------------------------------------
  for (const name of ['door', 'door-large', 'blast-door']) {
    const b = attach('door', name, () => new DoorBuild(), {});
    if (b !== null) {
      b.config('Boolean', doorConfig);
    }
  }
  for (const name of ['mender', 'mend-projector']) {
    attach('mend-projector', name, () => new MendProjectorBuild(), { update: true, hasItems: true, hasLiquids: true, hasPower: true });
  }
  // W27-A2R F2: regen-projector persists ONLY the base Building chunk — Java
  // RegenProjectorBuild (RegenProjector.java L108-215) has no write/read
  // override. MendProjectorBuild's extra heat/phaseHeat floats (8 bytes)
  // desynced the read stream of every vanilla save containing a
  // regen-projector ("Failed to read tile entity of block: regen-projector:
  // Out of bounds access" — origin/caldera-erekir/siege 3/3). Behavior stays
  // the MendProjector approximation; persistence is now Java-1:1.
  attach('mend-projector', 'regen-projector', () => new RegenProjectorBuild(), { update: true, hasItems: true, hasLiquids: true, hasPower: true });
  for (const name of ['overdrive-projector', 'overdrive-dome']) {
    attach('overdrive-projector', name, () => new OverdriveProjectorBuild(), { update: true, hasItems: true, hasLiquids: true, hasPower: true });
  }
  attach('repair-tower', 'unit-repair-tower', () => new RepairTowerBuild(), { update: true, hasPower: true });
  for (const name of ['repair-point', 'repair-turret']) {
    // Java RepairTurret.init L85-87: hasLiquids is set ONLY when acceptCoolant
    // (repair-turret) — driven by its ConsumeCoolant consumer's apply() at
    // Block.init, NOT forced here; forcing it gave repair-point a phantom
    // liquids module + DB liquid-capacity row and short-circuited Block.init's
    // liquidCapacity auto-compute (Java Block.java L1415-1424 → repair-turret
    // 0.16×60×10 = 96, repair-point 10 with hasLiquids=false).
    attach('repair-point', name, () => new RepairPointBuild(), { update: true, hasPower: true });
  }

  // ---------------------------------------------------------------------
  // storage
  // ---------------------------------------------------------------------
  for (const name of ['core-shard', 'core-foundation', 'core-nucleus', 'core-bastion', 'core-citadel', 'core-acropolis']) {
    const b = attach('core', name, () => new CoreBuild(), { update: true, hasItems: true });
    if (b === null) continue;
    // Java CoreBlock.canPlaceOn (CoreBlock.java L184-199): plain ground OK;
    // otherwise need a stocked core + a smaller core on the tile (upgrade),
    // requiresCoreZone cores need core-zone floor under the whole footprint.
    b.canPlaceOn = coreCanPlaceOn;
    // Java CoreBlock.canReplace (CoreBlock.java L178-181): cores can upgrade
    // smaller cores.
    b.canReplace = coreCanReplace;
    // Java CoreBlock.canBreak (CoreBlock.java L172-175): cores are only
    // breakable in the editor (R9-3, W16-A9).
    b.canBreak = coreCanBreak;
  }
  for (const name of ['container', 'vault', 'reinforced-container', 'reinforced-vault']) {
    attach('storage', name, () => new StorageBuild(), { hasItems: true });
  }
  {
    const b = attach('unloader', 'unloader', () => new UnloaderBuild(), { update: true, hasItems: true });
    if (b !== null) {
      b.config('Item', unloaderConfig);
      b.configClear((build) => unloaderConfig(build, null));
    }
  }
  {
    const b = attach('unloader', 'duct-unloader', () => new DirectionalUnloaderBuild(), { update: true, hasItems: true });
    if (b !== null) {
      // W19-A2 P1-3 (apply-level wiring, declared in W19-A2-PROGRESS): Java
      // DirectionalUnloader ctor L48-55 — config(Item) sets unloadItem,
      // configClear nulls it; without these the ItemSelection grid's
      // configure() dispatched to nothing. L72-74 drawPlanConfig = the
      // ghost's center tint (inputhandler.ts L4715 saveConfig duck-typed
      // hook, same wiring as item-source/liquid-source).
      b.config('Item', directionalUnloaderConfig);
      b.configClear((build) => directionalUnloaderConfig(build, null));
      (b as Block & { drawPlanConfig?: unknown }).drawPlanConfig = directionalUnloaderDrawPlanConfig;
    }
  }

  // ---------------------------------------------------------------------
  // units — factories, reconstructors
  // ---------------------------------------------------------------------
  const factories = ['ground-factory', 'air-factory', 'naval-factory', 'tank-fabricator', 'ship-fabricator', 'mech-fabricator'];
  for (const name of factories) {
    const b = attach('unit-factory', name, () => new UnitFactoryBuild(), { update: true, hasItems: true, hasPower: true });
    if (b === null) continue;
    b.config('Integer', unitFactoryConfig);
    // plan-based item requirements (Java ConsumeItemDynamic) + unitCost multiplier
    const builder = consumeBuilderOf(b);
    if (!builder.some((c) => c instanceof ConsumeItems || c instanceof ConsumeItemPlans)) {
      b.consume(new ConsumeItemPlans((build) => planItems(build)));
    }
    for (const c of consumeBuilderOf(b)) {
      if ('multiplier' in c) c.multiplier = (build) => state.rules.unitCost(build.team);
    }
  }

  const reconstructors = [
    'additive-reconstructor', 'multiplicative-reconstructor', 'exponential-reconstructor', 'tetrative-reconstructor',
    'tank-refabricator', 'ship-refabricator', 'mech-refabricator', 'prime-refabricator',
  ];
  for (const name of reconstructors) {
    const b = attach('reconstructor', name, () => new ReconstructorBuild(), { update: true, hasItems: true, hasPower: true });
    if (b === null) continue;
    const builder = consumeBuilderOf(b);
    if (!builder.some((c) => c instanceof ConsumeItems || c instanceof ConsumeItemPlans)) {
      b.consume(new ConsumeItemPlans((build) => reconItems(build)));
    }
    for (const c of consumeBuilderOf(b)) {
      if ('multiplier' in c) c.multiplier = (build) => state.rules.unitCost(build.team);
    }
  }

  // ---------------------------------------------------------------------
  // logic
  // ---------------------------------------------------------------------
  for (const name of ['micro-processor', 'logic-processor', 'hyper-processor', 'world-processor']) {
    const b = attach('processor', name, () => new LogicBuild(), { update: true });
    if (b !== null) {
      // Java LogicBlock.init (LogicBlock.java L65-106): byte[] →
      // readCompressed(data, true); String → tag (privileged); Character →
      // iconTag (privileged); Integer → link toggle.
      b.config('Uint8Array', logicConfig);
      b.config('String', logicTagConfig);
      b.config('Character', logicIconConfig);
      b.config('Integer', logicLinkConfig);
      // Java LogicBlock.canBreak (LogicBlock.java L118-121): privileged
      // processors only breakable editor/playtest/allowEditWorldProcessors
      // (R9-3, W16-A9).
      b.canBreak = logicCanBreak;
    }
  }
  for (const name of ['memory-cell', 'memory-bank', 'world-cell']) {
    const b = attach('memory', name, () => new MemoryBuild(), {});
    // Java MemoryBlock.canBreak (MemoryBlock.java L35-38).
    if (b !== null) b.canBreak = logicAccessibleCanBreak;
  }
  for (const name of ['message', 'reinforced-message', 'world-message']) {
    const b = attach('message', name, () => new MessageBuild(), {});
    if (b !== null) {
      b.config('String', messageConfig);
      b.configClear((build) => messageConfig(build, ''));
      // Java MessageBlock.canBreak (MessageBlock.java L68-71).
      b.canBreak = logicAccessibleCanBreak;
    }
  }
  for (const name of ['switch', 'world-switch']) {
    const b = attach('switch', name, () => new SwitchBuild(), {});
    if (b !== null) {
      b.config('Boolean', switchConfig);
      b.saveConfig = true;
      // Java SwitchBlock.canBreak (SwitchBlock.java L35-38).
      b.canBreak = logicAccessibleCanBreak;
    }
  }
  for (const name of ['logic-display', 'large-logic-display', 'tile-logic-display']) {
    attach('logic-display', name, () => new LogicDisplayBuild(), {});
  }

  // ---------------------------------------------------------------------
  // sandbox sources / voids
  // ---------------------------------------------------------------------
  {
    const b = attach('item-source', 'item-source', () => new ItemSourceBuild(), { update: true, hasItems: true });
    if (b !== null) {
      b.config('Item', itemSourceConfig);
      // Java ItemSource.drawPlanConfig (ItemSource.java L57-59) — the ghost's
      // last-config tint (inputhandler's saveConfig dispatch, DesktopInput.java L213-220).
      (b as Block & { drawPlanConfig?: unknown }).drawPlanConfig = itemSourceDrawPlanConfig;
    }
  }
  {
    const b = attach('liquid-source', 'liquid-source', () => new LiquidSourceBuild(), { update: true, hasLiquids: true });
    if (b !== null) {
      b.config('Liquid', liquidSourceConfig);
      // Java LiquidSource.drawPlanConfig (LiquidSource.java L49-51).
      (b as Block & { drawPlanConfig?: unknown }).drawPlanConfig = liquidSourceDrawPlanConfig;
    }
  }
  attach('item-void', 'item-void', () => new ItemVoidBuild(), { hasItems: true });
  // liquid-void: accepts and deletes any liquid (distribution.ts LiquidBlockBuild variant)
  attach('liquid-void', 'liquid-void', () => new LiquidVoidBehavior(), { update: true, hasLiquids: true });

  // ---------------------------------------------------------------------
  // known gaps — honest reporting (default Building stays attached)
  // ---------------------------------------------------------------------
  // (W20-B1 gap-registry cleanup: 24 rows removed — StackConveyor/
  // StackRouter/MassDriver (transport2.ts), ImpactReactor (power2.ts),
  // VariableReactor/HeaterGenerator/HeatConductor/HeatProducer (heat.ts),
  // PowerDiode (power2.ts), ForceProjector/BaseShield/ShockwaveTower/Radar/
  // PointDefenseTurret/BuildTurret (defense.ts) all have full Build classes
  // wired via blocks.ts buildType/pinHeatBuild — verified per block against
  // the W19-C2 §4 stale list before deletion.)
  gap('shielded-wall', 'ShieldWall not ported');
  gap('shock-mine', 'ShockMine not ported');
  // W27-D1: the Erekir payload-economy family rows (tank/ship/mech-assembler,
  // basic-assembler-module, payload-loader/unloader, constructor/large-
  // constructor, unit-cargo-loader, unit-cargo-unload-point) are NOT gaps —
  // their Build classes are wired by units.ts applyPayloadEconomy on the
  // first WorldLoadBeginEvent (W20-A6; placement gates here, canPlaceOn
  // below). Verified end-to-end headless by W27-D1 (assembler matrix
  // validation / tier upgrade / payload consumption → unit production) —
  // see agent-ctx/W27-D1-FINAL.md.
  // Placement gates are vanilla regardless:
  // Java UnitAssembler.canPlaceOn (UnitAssembler.java L101-107) — no
  // overlapping construction areas (incl. sites under construction).
  for (const name of ['tank-assembler', 'ship-assembler', 'mech-assembler']) {
    const b = blk(name);
    if (b !== null) b.canPlaceOn = unitAssemblerCanPlaceOn;
  }
  // Java UnitAssemblerModule.canPlaceOn (UnitAssemblerModule.java L49-51) —
  // must link to a team assembler's construction area (getLink L66-69).
  {
    const b = blk('basic-assembler-module');
    if (b !== null) b.canPlaceOn = unitAssemblerModuleCanPlaceOn;
  }
  // payload-conveyor/-router (+reinforced variants), small-deconstructor/
  // deconstructor, payload-source and payload-void ARE ported (blocks.ts
  // W10-B2 buildType wiring) — their former gap() rows removed (W15-P1,
  // F5 Remaining #4; gap() only recorded, no behavior impact).
  for (const name of ['payload-mass-driver', 'large-payload-mass-driver']) {
    gap(name, 'PayloadMassDriver family not ported');
  }
  // Java UnitCargoLoader.canPlaceOn (UnitCargoLoader.java L65-67): the team
  // must be able to create the cargo drone (Units.canCreate).
  {
    const b = blk('unit-cargo-loader');
    if (b !== null) b.canPlaceOn = unitCargoLoaderCanPlaceOn;
  }
  gap('canvas', 'CanvasBlock not ported');
  gap('large-canvas', 'CanvasBlock not ported');
  gap('launch-pad', 'LaunchPad (campaign) not ported');
  gap('advanced-launch-pad', 'LaunchPad (campaign) not ported');
  gap('landing-pad', 'LandingPad (campaign) not ported');
  gap('interplanetary-accelerator', 'Accelerator (campaign) not ported');
  gap('incinerator', 'Incinerator item/liquid burning not ported');
  gap('slag-incinerator', 'ItemIncinerator not ported');
  gap('illuminator', 'LightBlock visual only — default Building is sufficient');
  gap('blast-door', 'AutoDoor auto-open requires the units wave proximity check (manual DoorBuild attached as approximation)');
  gap('sublimate', 'ContinuousLiquidTurret continuous beam bookkeeping simplified (LiquidTurret spray behavior)');
  gap('lustre', 'ContinuousTurret continuous beam bookkeeping simplified (burst behavior)');
  gap('parallax', 'TractorBeamTurret pull force simplified');
  // W19-A2 P1-3: duct-unloader gap row removed — DirectionalUnloaderBuild now
  // carries the full Java behavior (updateTile L93-120 / draw L123-136 /
  // drawSelect L139-142 / config L48-55) in distribution.ts.
  gap('regen-projector', 'RegenProjector continuous heal approximated by MendProjectorBuild behavior');

  // ---------------------------------------------------------------------
  // environment — floor/overlay placement rules (W15-F8b)
  // ---------------------------------------------------------------------
  // Java OverlayFloor.canPlaceOn (OverlayFloor.java L17-19) is inherited by
  // every OverlayFloor subclass (ores, pebbles, tendrils, spawn markers...):
  // a wall-ore overlay may only be placed on a solid (wall) block. Java
  // RemoveOre.canPlaceOn (RemoveOre.java L37-39) overrides it for the
  // remove-ore brush (an overlay must already exist), and RemoveWall extends
  // Block — NOT OverlayFloor — requiring an existing block (RemoveWall.java
  // L36-38). Plain floors keep the Block base (true) — Java Floor has no
  // override (SteamVent too — Floor, not OverlayFloor).
  for (const b of content.byType(ContentType.block) as Block[]) {
    if (b instanceof RemoveWallBlock) {
      b.canPlaceOn = removeWallCanPlaceOn;
    } else if (b instanceof RemoveOreBlock) {
      b.canPlaceOn = removeOreCanPlaceOn;
    } else if (b instanceof OverlayFloorBlock) {
      b.canPlaceOn = overlayFloorCanPlaceOn;
    }
  }

  // ---------------------------------------------------------------------
  // content-init phase for blocks (Java ContentLoader init): consumers,
  // filters, derived stats. No other module runs this for blocks yet.
  // ---------------------------------------------------------------------
  for (const b of content.byType(ContentType.block) as Block[]) {
    b.init();
  }

  reportGaps();
}

/** Report unattached-but-registered blocks (once, console.debug). */
function reportGaps(): void {
  if (missing.length > 0) {
    console.warn(`[applyBlockBehaviors] ${attached} behaviors attached; ${missing.length} requested blocks not found: ${[...new Set(missing)].join(', ')}`);
  } else {
    console.log(`[applyBlockBehaviors] ${attached} behaviors attached.`);
  }

  // every non-environment block that kept the default Building and is not a
  // plain wall/door/prop is a gameplay gap — list it once.
  const unattached: string[] = [];
  for (const b of content.byType(ContentType.block) as Block[]) {
    if (b.update !== true && b.hasPower !== true) continue; // static / non-updating blocks don't need behavior
    let covered = false;
    for (const list of attachedByFamily.values()) {
      if (list.includes(b.name)) {
        covered = true;
        break;
      }
    }
    if (covered) continue;
    if (gaps.some((g) => g.name === b.name)) continue;
    if (b.hasBuilding() || b.hasConsumers) unattached.push(b.name);
  }

  if (gaps.length > 0 || unattached.length > 0) {
    console.debug(
      `[applyBlockBehaviors] known gaps (${gaps.length}):\n` +
      gaps.map((g) => `  - ${g.name}: ${g.reason}`).join('\n') +
      (unattached.length > 0 ? `\n[applyBlockBehaviors] additional default-Building blocks (${unattached.length}): ${unattached.join(', ')}` : '')
    );
  }
}

// ===========================================================================
// config handler adapters
// ===========================================================================

/** item-void style liquid deletion (LiquidVoidBuild). */
class LiquidVoidBehavior extends LiquidRouterBuild {
  acceptLiquid(_source: Building, _liquid: unknown): boolean {
    return true;
  }

  handleLiquid(_source: Building, _liquid: unknown, _amount: number): void {
    // deleted
  }

  updateTile(): void {
    // delete everything each tick
    if (this.liquids !== null) this.liquids.clear();
  }
}

function unloaderConfig(build: Building, value: unknown): void {
  (build as UnloaderBuild).sortItem = (value as Item) ?? null;
}

/** Java DirectionalUnloader config(Item)/configClear (DirectionalUnloader.java L48-55). */
function directionalUnloaderConfig(build: Building, value: unknown): void {
  (build as DirectionalUnloaderBuild).unloadItem = (value as Item) ?? null;
}

/** Java PowerNode config(Integer) — link/unlink with graph reflow. */
function powerNodeLinkConfig(build: Building, value: unknown): void {
  const b = build as PowerNodeBuild;
  const pos = value as number;
  const other = world.build(pos);
  const contains = b.power!.links.includes(pos);
  const valid = other !== null && other.power !== null;

  if (contains) {
    // unlink
    b.power!.links = b.power!.links.filter((p) => p !== pos);
    if (valid && other!.power !== null) {
      other!.power.links = other!.power.links.filter((p) => p !== b.pos());
    }

    // reflow from this point, covering all tiles on this side
    const newgraph = new PowerGraph();
    newgraph.reflow(b);
    newgraph.update();

    if (valid && other!.power!.graph !== newgraph) {
      // create new graph for other end
      const og = new PowerGraph();
      og.reflow(other!);
    }
  } else if (b.linkValid(other) && valid && b.power!.links.length < (st<PowerNodeStats>(b.block).maxNodes ?? 3)) {
    b.power!.links.push(pos);
    if (other!.power !== null) other!.power.links.push(b.pos());
    b.power!.graph.addGraph(other!.power!.graph);
  }
}

/** Java PowerNode config(Point2[]) — set all links at once. */
function powerNodeLinksConfig(build: Building, value: unknown): void {
  const b = build as PowerNodeBuild;
  const points = (value as { x: number; y: number }[]) ?? [];
  const maxNodes = st<PowerNodeStats>(b.block).maxNodes ?? 3;

  b.power!.links.length = 0;

  for (const p of points.slice(0, maxNodes)) {
    const pos = packPos(p.x + b.tileX, p.y + b.tileY);
    const other = world.build(pos);
    if (other !== null && other.power !== null && b.linkValid(other, false)) {
      b.power!.links.push(pos);
      if (!other.power.links.includes(b.pos())) other.power.links.push(b.pos());
    }
  }

  // reflow from this point
  const graph = new PowerGraph();
  graph.reflow(b);
}

function packPos(x: number, y: number): number {
  return (((x & 0xffff) << 16) | (y & 0xffff)) | 0;
}

/** Unit factory plan requirements (resolved from the stats). */
function planItems(build: Building): ItemStack[] {
  const b = build as UnitFactoryBuild;
  if (b.currentPlan === -1) return ItemStack.empty;
  const plans = (b.block as unknown as { plans?: { requirements: ItemStack[] }[] }).plans ?? [];
  const plan = plans[Math.min(b.currentPlan, plans.length - 1)];
  return plan != null ? plan.requirements : ItemStack.empty;
}

/** Reconstructor upgrade requirements (per-upgrade requirements on the stats). */
function reconItems(build: Building): ItemStack[] {
  const b = build as ReconstructorBuild;
  const stats = b.block as unknown as { upgrades?: { requirements?: ItemStack[] }[] };
  if (stats.upgrades != null) {
    for (const u of stats.upgrades) {
      if (u.requirements != null) return u.requirements;
    }
  }
  return ItemStack.empty;
}

// ===========================================================================
// BeamDrill — plasma bore / large plasma bore (W11-A4)
//
// Java: mindustry/world/blocks/production/BeamDrill.java (full class).
// Blocks.java L3039 (plasma-bore) + L3053 (large-plasma-bore) — the rows in
// content/blocks.ts already carry the exact Java params.
// ===========================================================================

/** Vars.tilesize (8). */
const tilesize = Vars.tilesize;

/** BeamDrill.java fields carried on BeamDrillBlock (content/blocks-def.ts L991). */
interface BeamDrillStats {
  drillTime?: number;
  range?: number;
  tier?: number;
  laserWidth?: number;
  optionalBoostIntensity?: number;
  /** Not on the TS class — read structurally; no vanilla bore sets either. */
  drillMultipliers?: Map<Item, number>;
  blockedItems?: Item[] | Set<Item>;
}

// BeamDrill.java L53-61 — block-level visual knobs with their vanilla defaults.
// No vanilla BeamDrill instance overrides any of them, so file-local constants
// are exact for plasma-bore / large-plasma-bore (only laserWidth differs, read
// from the stats).
const BEAM_SPARK_COLOR = new Color().setHex('fd9e81'); // L53 sparkColor
const BEAM_GLOW_COLOR = Color.white; // L53 glowColor
const BEAM_GLOW_INTENSITY = 0.2; // L54
const BEAM_PULSE_INTENSITY = 0.07; // L54
const BEAM_GLOW_SCL = 3; // L55
const BEAM_SPARKS = 7; // L56
const BEAM_SPARK_RANGE = 10; // L57
const BEAM_SPARK_LIFE = 27; // L57
const BEAM_SPARK_RECURRENCE = 4; // L57
const BEAM_SPARK_SPREAD = 45; // L57
const BEAM_SPARK_SIZE = 3.5; // L57
// L59 boostHeatColor = Color.sky.cpy().mul(0.87): sky = 0x87ceeb (arc Color.java
// L32), mul(float) scales rgb only + clamps (arc Color.java L403-408).
const BEAM_BOOST_HEAT_COLOR = new Color((0x87 / 255) * 0.87, (0xce / 255) * 0.87, (0xeb / 255) * 0.87, 1);
const BEAM_HEAT_COLOR = new Color(1, 0.35, 0.35, 0.9); // L60
const BEAM_HEAT_PULSE = 0.3; // L61
const BEAM_HEAT_PULSE_SCL = 7; // L61

/**
 * arc.math.Rand — exact xorshift128+ port (Rand.java L71-80 nextLong,
 * L190-192 range, L194-196 random, L221-224 setState). Needed for the seeded
 * beam sparks (`rand.setState(i, id)`, BeamDrill.java L330). The shared
 * arc/util/math.ts Rand is the save-IO LCG and layer.ts's exact ArcRand is
 * private, so this stays file-local per the ground rules.
 */
class BeamRand {
  private seed0 = 0n;
  private seed1 = 0n;

  setState(seed0: number, seed1: number): void {
    this.seed0 = BigInt(Math.trunc(seed0) | 0);
    this.seed1 = BigInt(Math.trunc(seed1) | 0);
  }

  nextLong(): bigint {
    let s1 = this.seed0;
    const s0 = this.seed1;
    this.seed0 = s0;
    s1 = BigInt.asIntN(64, s1 ^ BigInt.asIntN(64, s1 << 23n)); // s1 ^= s1 << 23
    const next = BigInt.asIntN(64, s1 ^ s0 ^ (BigInt.asUintN(64, s1) >> 17n) ^ (BigInt.asUintN(64, s0) >> 26n));
    this.seed1 = next;
    return BigInt.asIntN(64, next + s0);
  }

  nextFloat(): number {
    return Number(BigInt.asUintN(64, this.nextLong()) >> 40n) * (1 / (1 << 24));
  }

  /** Rand.range(amount) (Rand.java L190-192). */
  range(amount: number): number { return this.nextFloat() * amount * 2 - amount; }

  /** Rand.random(max) (Rand.java L194-196). */
  random(max: number): number { return this.nextFloat() * max; }
}

/** BeamDrill's shared Rand instance (BeamDrill.java L26). */
const beamRand = new BeamRand();

/** Java @Load fallback: "<name>-beam" etc. falling back to the drill-laser* sprites (BeamDrill.java L28-34). */
function boreRegion(name: string, fallback: string): TextureRegion | null {
  return findRegion(name) ?? findRegion(fallback);
}

/** blockedItems membership (BeamDrill.java L391: null → mineable). */
function beamBlockedHas(block: Block, item: Item): boolean {
  const b = st<BeamDrillStats>(block).blockedItems;
  if (b == null) return false;
  if (b instanceof Set) return b.has(item);
  return b.includes(item);
}

/** Java BeamDrill.canPlaceOn (BeamDrill.java L198-214). */
function beamDrillCanPlaceOn(this: Block, tile: Tile, _team: Team, rotation: number): boolean {
  const s = st<BeamDrillStats>(this);
  const range = s.range ?? 5;
  const tier = s.tier ?? 1;
  const out = { x: 0, y: 0 };

  for (let i = 0; i < this.size; i++) {
    this.nearbySide(tile.x, tile.y, rotation, i, out);
    for (let j = 0; j < range; j++) {
      const other = world.tile(out.x + Geometry.d4x[rotation] * j, out.y + Geometry.d4y[rotation] * j);
      if (other !== null && other.solid()) {
        const drop = other.wallDrop();
        if (drop !== null && drop.hardness <= tier && !beamBlockedHas(this, drop)) {
          return true;
        }
        break;
      }
    }
  }

  return false;
}

/**
 * Java OverlayFloor.canPlaceOn (OverlayFloor.java L17-19):
 * `return !wallOre || tile.block().solid;` — a wall-ore overlay (OreBlock with
 * wallOre=true) may only be placed when the tile holds a solid (wall) block.
 */
function overlayFloorCanPlaceOn(this: Block, tile: Tile): boolean {
  return !(this as OverlayFloorBlock).wallOre || tile.block.solid;
}

/**
 * Java RemoveWall.canPlaceOn (RemoveWall.java L36-38):
 * `return tile.block() != Blocks.air;` — the remove-wall brush only applies
 * where a block already exists (air is the id-0 block).
 */
function removeWallCanPlaceOn(this: Block, tile: Tile): boolean {
  return !tile.block.isAir();
}

/**
 * Java RemoveOre.canPlaceOn (RemoveOre.java L37-39):
 * `return tile.overlay() != Blocks.air;` — the remove-ore brush only applies
 * where an overlay already exists.
 */
function removeOreCanPlaceOn(this: Block, tile: Tile): boolean {
  return !tile.overlay.isAir();
}

// reused scratch (Java Tmp.c1/c3, Tmp.v1)
const beamTmpC1 = new Color();
const beamTmpC3 = new Color();
const beamTmpV1 = new Vec2();

/**
 * BeamDrillBuild — Java BeamDrill.java L220-433 (BeamDrill.BeamDrillBuild).
 * Java field `warmup` renamed `warmupv` (Building.warmup() is a method in the
 * port — WallCrafterBuild convention).
 */
export class BeamDrillBuild extends BehaviorBuild {
  /** L221: facing wall tile per side (null = nothing minable that side). */
  facing: (Tile | null)[] = [];
  /** L222: side laser origin point per side index. */
  lasers: Point2[] = [];
  /** L223. */
  lastItem: Item | null = null;

  /** L225. */
  time = 0;
  /** L226 (warmup). */
  warmupv = 0;
  /** L226. */
  boostWarmup = 0;
  /** L227. */
  lastDrillSpeed = 0;
  /** L228. */
  facingAmount = 0;

  /** Java getDrillTime (L216-218).
   *  Defensive (W26-B): the multiplier must stay positive finite — updateTile
   *  divides lastDrillSpeed by this value (0/NaN → "NaN"/"Infinity" in the
   *  drillspeed bar, `this.time %= drillTime` locks up on 0). */
  getDrillTime(item: Item | null): number {
    const s = st<BeamDrillStats>(this.block);
    const m = item !== null && s.drillMultipliers != null ? (s.drillMultipliers.get(item) ?? 1) : 1;
    const raw = s.drillTime ?? 200;
    const result = raw / (m !== 0 && Number.isFinite(m) ? m : 1);
    return result > 0 && Number.isFinite(result) ? result : raw;
  }

  /** Java drawSelect (L230-234) → BuildingComp.drawItemSelection (BuildingComp.java L1255-1263). */
  drawSelect(): void {
    if (this.lastItem === null) return;
    const dx = this.x - (this.block.size * tilesize) / 2;
    const dy = this.y + (this.block.size * tilesize) / 2;
    const h = 24 / 4; // iconSmall / 4 — Vars.java L139: iconSmall = 8*3
    const region = findRegion(this.lastItem.icon());
    if (region === null) return;
    const s = h * (region.width / region.height); // fullIcon.ratio()
    Draw.mixcol(Color.darkGray, 1);
    Draw.rect(region, dx, dy - 1, s, h);
    Draw.reset();
    Draw.rect(region, dx, dy, s, h);
  }

  /** Java updateTile (L237-267). */
  updateTile(): void {
    if (this.lasers[0] === undefined) this.updateLasers();

    // warmup approach: 1/60 per tick toward efficiency>0 (L242)
    this.warmupv = approachDelta(this.warmupv, this.efficiency > 0 ? 1 : 0, 1 / 60);

    this.updateFacing();

    const s = st<BeamDrillStats>(this.block);
    const multiplier = Mathf.lerp(1, s.optionalBoostIntensity ?? 2.5, this.optionalEfficiency); // L246
    const drillTime = this.getDrillTime(this.lastItem); // L247
    this.boostWarmup = lerpDelta(this.boostWarmup, this.optionalEfficiency, 0.1); // L248
    this.lastDrillSpeed = (this.facingAmount * multiplier * this.timeScaleValue()) / drillTime * this.efficiency; // L249

    this.time += this.edelta() * multiplier; // L251

    if (this.time >= drillTime) {
      // L253-262: one item per facing tile per cycle
      for (const tile of this.facing) {
        const drop = tile === null ? null : tile.wallDrop();
        if (this.items !== null && this.items.total < this.block.itemCapacity && drop !== null) {
          this.items.add(drop, 1);
          this.produced(drop);
        }
      }
      this.time %= drillTime;
    }

    // L264-266
    if (this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      this.dump();
    }
  }

  /** Java shouldConsume (L270-272). */
  shouldConsume(): boolean {
    return this.items !== null && this.items.total < this.block.itemCapacity && this.facingAmount > 0 && this.enabled;
  }

  /** Java draw (L275-359). */
  draw(): void {
    if (!canDraw()) return;
    const s = st<BeamDrillStats>(this.block);

    const baseRegion = findRegion(this.block.name);
    if (baseRegion !== null) Draw.rect(baseRegion, this.x, this.y); // L276 (block.region)
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y, this.rotdeg()); // L277

    if (this.isPayload()) return; // L279

    const name = this.block.name;
    // @Load sprite resolution (L28-34): "<name>-beam*" with drill-laser* fallbacks
    const laser = boreRegion(`${name}-beam`, 'drill-laser');
    const laserEnd = boreRegion(`${name}-beam-end`, 'drill-laser-end');
    const laserCenter = boreRegion(`${name}-beam-center`, 'drill-laser-center');
    const laserBoost = boreRegion(`${name}-beam-boost`, 'drill-laser-boost');
    const laserEndBoost = boreRegion(`${name}-beam-boost-end`, 'drill-laser-boost-end');
    const laserCenterBoost = boreRegion(`${name}-beam-boost-center`, 'drill-laser-boost-center');

    const dir = Geometry.d4[this.rotation]; // L281
    const ddx = Geometry.d4xi(this.rotation + 1); // L282
    const ddy = Geometry.d4yi(this.rotation + 1);

    for (let i = 0; i < this.block.size; i++) {
      const face = this.facing[i] ?? null;
      if (face !== null) {
        const drop = face.wallDrop();

        if (drop === null) continue; // L289
        const p = this.lasers[i]!;
        const lx = face.worldx() - (dir.x / 2) * tilesize; // L291
        const ly = face.worldy() - (dir.y / 2) * tilesize;

        const laserWidth = s.laserWidth ?? 0.65;
        const width = (laserWidth + Mathf.absin(Time.time + i * 5 + (this.id % 9) * 9, BEAM_GLOW_SCL, BEAM_PULSE_INTENSITY)) * this.warmupv; // L293

        Draw.z(Layer.power - 1); // L295
        Draw.mixcol(BEAM_GLOW_COLOR, Mathf.absin(Time.time + i * 5 + this.id * 9, BEAM_GLOW_SCL, BEAM_GLOW_INTENSITY)); // L296
        if (Math.abs(p.x - face.x) + Math.abs(p.y - face.y) === 0) {
          // adjacent wall: single center sprite scaled by the beam width (L297-310)
          Draw.xscl = width; // arc Draw.scl(width) (arc Draw.java L107-109)
          Draw.yscl = width;

          if (this.boostWarmup < 0.99) {
            Draw.alpha(1 - this.boostWarmup);
            if (laserCenter !== null) Draw.rect(laserCenter, lx, ly);
          }

          if (this.boostWarmup > 0.01) {
            Draw.alpha(this.boostWarmup);
            if (laserCenterBoost !== null) Draw.rect(laserCenterBoost, lx, ly);
          }

          Draw.xscl = 1; // arc Draw.scl() reset (arc Draw.java L116-119)
          Draw.yscl = 1;
        } else {
          // distant wall: full laser beam from the block edge to the wall face (L311-323)
          const lsx = (p.x - dir.x / 2) * tilesize; // L312
          const lsy = (p.y - dir.y / 2) * tilesize;

          if (this.boostWarmup < 0.99) {
            Draw.alpha(1 - this.boostWarmup);
            if (laser !== null && laserEnd !== null) Drawf.laser(laser, laserEnd, laserEnd, lsx, lsy, lx, ly, width);
          }

          if (this.boostWarmup > 0.001) {
            Draw.alpha(this.boostWarmup);
            if (laserBoost !== null && laserEndBoost !== null) {
              Drawf.laser(laserBoost, laserEndBoost, laserEndBoost, lsx, lsy, lx, ly, width);
            }
          }
        }
        Draw.color();
        Draw.mixcol(null);

        // sparks at the impact point (L327-344) — Lod.l2 is true at full detail
        Draw.z(Layer.effect); // L328
        Lines.stroke(this.warmupv); // L329
        beamRand.setState(i, this.id); // L330
        const col = drop.color;
        const spark = beamTmpC3.setc(BEAM_SPARK_COLOR).lerp(BEAM_BOOST_HEAT_COLOR, this.boostWarmup); // L332
        for (let j = 0; j < BEAM_SPARKS; j++) {
          const fin = (Time.time / BEAM_SPARK_LIFE + beamRand.random(BEAM_SPARK_RECURRENCE + 1)) % BEAM_SPARK_RECURRENCE; // L334
          const or = beamRand.range(2); // L335
          beamTmpV1.set(BEAM_SPARK_RANGE * fin, 0).rotate(this.rotdeg() + beamRand.range(BEAM_SPARK_SPREAD)); // L336

          const result = beamTmpC1.setc(spark).lerp(col, fin); // L338
          Draw.color(result.r, result.g, result.b, result.a); // L339 (Lod.alpha2 = 1)
          const px = beamTmpV1.x, py = beamTmpV1.y;
          if (fin <= 1) {
            Lines.lineAngle(lx + px + or * ddx, ly + py + or * ddy, Mathf.angleDeg(px, py), Mathf.slope(fin) * BEAM_SPARK_SIZE); // L341
          }
        }
        Draw.reset();
      }
    }

    // additive glow overlay (L348-355)
    const glow = findRegion(`${this.block.name}-glow`);
    if (glow !== null) {
      Draw.z(Layer.blockAdditive); // L349
      // Java: Draw.blend(Blending.additive) = (srcAlpha, one, one,
      // oneMinusSrcAlpha) — the 4-arg form, matching the port's additive
      // convention (arc Blending.additive; W13-R3 D10 — the 2-arg form left
      // destination-alpha accumulating on opaque canvases).
      Draw.batch?.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303);
      const c = beamTmpC1.setc(BEAM_HEAT_COLOR).lerp(BEAM_BOOST_HEAT_COLOR, this.boostWarmup);
      Draw.color(c, this.warmupv * (BEAM_HEAT_COLOR.a * (1 - BEAM_HEAT_PULSE + Mathf.absin(BEAM_HEAT_PULSE_SCL, BEAM_HEAT_PULSE))));
      Draw.rect(glow, this.x, this.y, this.rotdeg()); // L352
      Draw.batch?.blend(); // Draw.blend()
      Draw.color();
    }

    Draw.batch?.blend(); // L357
    Draw.reset(); // L358
  }

  /** Java onProximityUpdate (L361-366) — no super call, exactly like Java. */
  onProximityUpdate(): void {
    // when rotated.
    this.updateLasers();
    this.updateFacing();
  }

  /** Java updateLasers (L368-373). */
  protected updateLasers(): void {
    const n = this.block.size;
    while (this.lasers.length < n) this.lasers.push(new Point2());
    for (let i = 0; i < n; i++) {
      this.block.nearbySide(this.tileX, this.tileY, this.rotation, i, this.lasers[i]!);
    }
  }

  /** Java updateFacing (L375-411). */
  protected updateFacing(): void {
    const s = st<BeamDrillStats>(this.block);
    const range = s.range ?? 5;
    const tier = s.tier ?? 1;

    this.lastItem = null;
    let multiple = false;
    const dx = Geometry.d4x[this.rotation];
    const dy = Geometry.d4y[this.rotation];
    this.facingAmount = 0;
    const n = this.block.size;
    while (this.facing.length < n) this.facing.push(null);

    // update facing tiles (L382-405)
    for (let p = 0; p < n; p++) {
      const l = this.lasers[p]!;
      let dest: Tile | null = null;
      for (let i = 0; i < range; i++) {
        const rx = l.x + dx * i;
        const ry = l.y + dy * i;
        const other = world.tile(rx, ry);
        if (other !== null) {
          if (other.solid()) {
            const drop = other.wallDrop();
            if (drop !== null && drop.hardness <= tier && !beamBlockedHas(this.block, drop)) {
              this.facingAmount++;
              if (this.lastItem !== drop && this.lastItem !== null) {
                multiple = true;
              }
              this.lastItem = drop;
              dest = other;
            }
            break;
          }
        }
      }

      this.facing[p] = dest;
    }

    // when multiple items are present, count that as no item (L407-410)
    if (multiple) {
      this.lastItem = null;
    }
  }

  /** Java version (L413-416). */
  version(): number {
    return 1;
  }

  /** Java write (L418-423). */
  write(write: Writes): void {
    super.write(write);
    write.f(this.time);
    write.f(this.warmupv);
  }

  /** Java read (L425-432). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    if (revision >= 1) {
      this.time = read.f();
      this.warmupv = read.f();
    }
  }
}
