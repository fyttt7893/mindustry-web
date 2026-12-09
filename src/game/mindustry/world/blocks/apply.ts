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
import type { Block } from '../block';
import { ConsumeLiquidBase, ConsumeItems } from '../block';
import type { Building } from '../building';
import { ItemStack } from '../../type/types';
import type { Item } from '../../type/types';
import { world } from '../world';
import { PowerGraph } from '../power';
import { ConsumeLiquidFilterDef } from '../../content/blocks-def';
import { onBulletEffect } from '../../entities/bullets';
import { onWeaponEffect, onWeaponSound, onWeaponShake } from '../../content/units';
import { Effect, Fx } from '../../entities/effects';
import { playSound } from './behavior-bridge';
import type { LiquidTurretStats } from './turrets';
import { Groups } from '../../entities/groups';
import type { Unit } from '../../entities/unit';
import type { UnitType } from '../../content/units';
import {
  consumeBuilderOf,
  ensureTimers,
  registerUnitQuery,
  registerUnitUpgrader,
  st,
} from './behavior-bridge';
import type { UnitRef } from './behavior-bridge';
import { registerPowerNodeNames, PowerNodeBuild, PowerNodeStats, BeamNodeBuild, BatteryBuild, GeneratorBuild, ConsumeGeneratorBuild, ThermalGeneratorBuild, SolarGeneratorBuild, PowerSourceBuild, NuclearReactorBuild } from './powerblocks';

import {
  ConveyorBuild,
  RouterBuild,
  JunctionBuild,
  SorterBuild,
  OverflowGateBuild,
  ItemBridgeBuild,
  BufferedItemBridgeBuild,
  DirectionBridgeBuild,
  DuctBuild,
  DuctRouterBuild,
  DirectionalUnloaderBuild,
  ConduitBuild,
  LiquidRouterBuild,
  LiquidJunctionBuild,
  ItemSourceBuild,
  LiquidSourceBuild,
  ItemVoidBuild,
  bridgeConfigInt,
  bridgeConfigPoint,
  itemSourceConfig,
  liquidSourceConfig,
  sorterConfig,
} from './distribution';
import {
  DrillBuild,
  GenericCrafterBuild,
  SeparatorBuild,
  PumpBuild,
  SolidPumpBuild,
  WallCrafterBuild,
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
import { DoorBuild, MendProjectorBuild, OverdriveProjectorBuild, RepairTowerBuild, RepairPointBuild, doorConfig } from './defense';
import { CoreBuild, StorageBuild, UnloaderBuild } from './storage';
import { UnitFactoryBuild, ReconstructorBuild, ConsumeItemPlans, unitFactoryConfig } from './units';
import {
  LogicBuild,
  LogicDisplayBuild,
  MemoryBuild,
  MessageBuild,
  SwitchBuild,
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
  attach('router', 'duct-router', () => new DuctRouterBuild(), { update: true, hasItems: true });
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
  for (const name of ['overflow-gate', 'underflow-gate', 'overflow-duct', 'underflow-duct']) {
    attach('overflow-gate', name, () => new OverflowGateBuild(), { hasItems: true });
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
  for (const name of ['liquid-router', 'liquid-container', 'liquid-tank', 'reinforced-liquid-router', 'reinforced-liquid-container', 'reinforced-liquid-tank', 'bridge-conduit', 'phase-conduit', 'reinforced-bridge-conduit']) {
    attach('liquid-router', name, () => new LiquidRouterBuild(), { update: true, hasLiquids: true });
  }
  for (const name of ['liquid-junction', 'reinforced-liquid-junction']) {
    attach('liquid-junction', name, () => new LiquidJunctionBuild(), { hasLiquids: true });
  }
  for (const name of ['mechanical-pump', 'rotary-pump', 'impulse-pump', 'reinforced-pump']) {
    attach('pump', name, () => new PumpBuild(), { update: true, hasLiquids: true });
  }
  attach('pump', 'water-extractor', () => new SolidPumpBuild(), { update: true, hasLiquids: true, hasPower: true });
  attach('pump', 'oil-extractor', () => new SolidPumpBuild(), { update: true, hasLiquids: true, hasItems: true, hasPower: true });

  // ---------------------------------------------------------------------
  // production — drills
  // ---------------------------------------------------------------------
  for (const name of ['mechanical-drill', 'pneumatic-drill', 'laser-drill', 'blast-drill', 'impact-drill', 'eruption-drill']) {
    attach('drill', name, () => new DrillBuild(), { update: true, hasItems: true, hasLiquids: true });
  }
  // beam drills (plasma bores) mine facing walls — approximated by the wall crafter
  for (const name of ['plasma-bore', 'large-plasma-bore']) {
    attach('drill', name, () => new WallCrafterBuild(), { update: true, hasItems: true });
  }
  for (const name of ['cliff-crusher', 'large-cliff-crusher']) {
    attach('wall-crafter', name, () => new WallCrafterBuild(), { update: true, hasItems: true });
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
    attach('thermal-generator', name, () => new ThermalGeneratorBuild(), { update: true, hasPower: true });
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
    // Java LiquidTurret.init(): consume any ammo liquid (update disabled)
    if (b !== null) {
      const ammo = normalizeLiquidAmmoTypes(st<LiquidTurretStats>(b).ammoTypes);
      const keys = new Set(ammo.map(([l]) => l));
      b.consume(new ConsumeLiquidFilterDef((l) => keys.has(l), 1));
    }
  }
  {
    const b = attach('liquid-turret', 'sublimate', () => new ContinuousLiquidTurretBuild(), { update: true, hasLiquids: true });
    optionalizeTurretCoolant(b);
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
  for (const name of ['mender', 'mend-projector', 'regen-projector']) {
    attach('mend-projector', name, () => new MendProjectorBuild(), { update: true, hasItems: true, hasLiquids: true, hasPower: true });
  }
  for (const name of ['overdrive-projector', 'overdrive-dome']) {
    attach('overdrive-projector', name, () => new OverdriveProjectorBuild(), { update: true, hasItems: true, hasLiquids: true, hasPower: true });
  }
  attach('repair-tower', 'unit-repair-tower', () => new RepairTowerBuild(), { update: true, hasPower: true });
  for (const name of ['repair-point', 'repair-turret']) {
    attach('repair-point', name, () => new RepairPointBuild(), { update: true, hasPower: true, hasLiquids: true });
  }

  // ---------------------------------------------------------------------
  // storage
  // ---------------------------------------------------------------------
  for (const name of ['core-shard', 'core-foundation', 'core-nucleus', 'core-bastion', 'core-citadel', 'core-acropolis']) {
    attach('core', name, () => new CoreBuild(), { update: true, hasItems: true });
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
  attach('unloader', 'duct-unloader', () => new DirectionalUnloaderBuild(), { update: true, hasItems: true });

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
    }
  }
  for (const name of ['memory-cell', 'memory-bank', 'world-cell']) {
    attach('memory', name, () => new MemoryBuild(), {});
  }
  for (const name of ['message', 'reinforced-message', 'world-message']) {
    const b = attach('message', name, () => new MessageBuild(), {});
    if (b !== null) {
      b.config('String', messageConfig);
      b.configClear((build) => messageConfig(build, ''));
    }
  }
  for (const name of ['switch', 'world-switch']) {
    const b = attach('switch', name, () => new SwitchBuild(), {});
    if (b !== null) {
      b.config('Boolean', switchConfig);
      b.saveConfig = true;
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
    if (b !== null) b.config('Item', itemSourceConfig);
  }
  {
    const b = attach('liquid-source', 'liquid-source', () => new LiquidSourceBuild(), { update: true, hasLiquids: true });
    if (b !== null) b.config('Liquid', liquidSourceConfig);
  }
  attach('item-void', 'item-void', () => new ItemVoidBuild(), { hasItems: true });
  // liquid-void: accepts and deletes any liquid (distribution.ts LiquidBlockBuild variant)
  attach('liquid-void', 'liquid-void', () => new LiquidVoidBehavior(), { update: true, hasLiquids: true });

  // ---------------------------------------------------------------------
  // known gaps — honest reporting (default Building stays attached)
  // ---------------------------------------------------------------------
  gap('plastanium-conveyor', 'StackConveyor (multi-item stack transport) not ported');
  gap('surge-conveyor', 'StackConveyor not ported');
  gap('surge-router', 'StackRouter not ported');
  gap('mass-driver', 'MassDriver (item ballistics) not ported');
  gap('impact-reactor', 'ImpactReactor warmup model not ported');
  gap('flux-reactor', 'VariableReactor heat model not ported');
  gap('neoplasia-reactor', 'HeaterGenerator heat output not ported');
  gap('diode', 'PowerDiode one-way conduction not ported');
  for (const name of ['heat-redirector', 'small-heat-redirector', 'heat-router']) {
    gap(name, 'HeatConductor (erekir heat) not ported');
  }
  for (const name of ['oxidation-chamber', 'electric-heater', 'slag-heater', 'phase-heater', 'heat-reactor', 'heat-source']) {
    gap(name, 'HeatProducer (erekir heat) not ported');
  }
  gap('force-projector', 'ForceProjector shields not ported');
  gap('shield-projector', 'BaseShield (campaign shields) not ported');
  gap('large-shield-projector', 'BaseShield (campaign shields) not ported');
  gap('shielded-wall', 'ShieldWall not ported');
  gap('shock-mine', 'ShockMine not ported');
  gap('shockwave-tower', 'ShockwaveTower (bullet defense) not ported');
  gap('radar', 'Radar (fog reveal) not ported — fog wave');
  gap('segment', 'PointDefenseTurret (anti-bullet) not ported');
  gap('build-tower', 'BuildTurret (assisted construction) not ported');
  for (const name of ['tank-assembler', 'ship-assembler', 'mech-assembler', 'basic-assembler-module']) {
    gap(name, 'UnitAssembler (payload system) not ported');
  }
  for (const name of ['payload-conveyor', 'reinforced-payload-conveyor', 'payload-router', 'reinforced-payload-router', 'small-deconstructor', 'deconstructor', 'payload-loader', 'payload-unloader', 'payload-mass-driver', 'large-payload-mass-driver']) {
    gap(name, 'PayloadBlock family not ported');
  }
  gap('payload-source', 'PayloadSource not ported (payload system)');
  gap('payload-void', 'PayloadVoid not ported (payload system)');
  gap('constructor', 'Constructor (block payloads) not ported');
  gap('large-constructor', 'Constructor (block payloads) not ported');
  gap('unit-cargo-loader', 'UnitCargoLoader not ported');
  gap('unit-cargo-unload-point', 'UnitCargoUnloadPoint not ported');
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
  gap('duct-bridge', 'DirectionBridge link draw/heat visuals simplified (save IO exact: no persistence beyond base)');
  gap('plasma-bore', 'BeamDrill range scan not ported (WallCrafterBuild approximation attached)');
  gap('large-plasma-bore', 'BeamDrill range scan not ported (WallCrafterBuild approximation attached)');
  gap('sublimate', 'ContinuousLiquidTurret continuous beam bookkeeping simplified (LiquidTurret spray behavior)');
  gap('lustre', 'ContinuousTurret continuous beam bookkeeping simplified (burst behavior)');
  gap('parallax', 'TractorBeamTurret pull force simplified');
  gap('duct-unloader', 'DirectionalUnloader forward-only unload behavior simplified (save IO exact: s(item), s(offset))');
  gap('regen-projector', 'RegenProjector continuous heal approximated by MendProjectorBuild behavior');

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
