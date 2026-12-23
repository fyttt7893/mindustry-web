/**
 * content-parser.ts — JSON content-pack parser (items / liquids / blocks /
 * bullets) for the web mod loader.
 *
 * Java reference: mindustry.mod.ContentParser (v159.7) + Mods#loadContent
 * (Mods.java L865-928):
 * - Folders: content/<type.name>s/ (lower-case, pluralized — Mods.java
 *   L875-877 `lower + (lower.endsWith("s") ? "" : "s")`), every .json/.hjson
 *   file, sorted per-mod by file name (LoadRun.compareTo L856-862).
 * - Two-phase parse (ContentParser.parse L1024-1054 + read()/finishParsing()
 *   L964-1014): ALL content instances are created + registered first, then
 *   their fields are read — cross references (block → bullet/item) resolve
 *   regardless of file order. Mirrored by `createPass` + `readPass` below.
 * - Content names are prefixed `<modname>-<name>` (block L592, item helper
 *   L931, liquid L710); a JSON entry whose name matches VANILLA content of
 *   the same type PATCHES it instead (locate L1100-1103).
 * - readBundle (L939-961): JSON "name"/"description" fields become bundle
 *   keys `<type>.<contentName>.name/.description` and are removed.
 * - readFields (L1265-1330): unknown fields produce a warning, never a
 *   crash; "requirements"-style string forms ("copper/25", L467-470) are
 *   accepted.
 * - Block specifics (L578-616): "type" resolves the Block subclass
 *   (default "Block", L592); `requirements` + hidden buildVisibility ⇒
 *   shown (L610-612); size cap maxBlockSize=12 (L605-606).
 * - Bullet (L186-190): "type" resolves the BulletType subclass, default
 *   BasicBulletType.
 *
 * Port deviations (documented, see W21-A9.md):
 * - Java resolves block/bullet subclasses from ClassMap (any of ~200 game
 *   classes). The port maps the common content-pack types explicitly
 *   (BLOCK_TYPES / BULLET_TYPES below); unknown types fall back to the base
 *   class with a warning instead of failing the mod.
 * - Behaviors: the vanilla content wave attaches Buildings in
 *   world/blocks/apply.ts; the loader attaches the matching Build class for
 *   the mapped families (crafter/conveyor/turret/generator/pump/storage…),
 *   mirroring apply.ts's `attach()` flags.
 * - Not parsed (out of P0 scope): units, weathers, planets, statuses,
 *   effects, scheme-meshes, mod dependencies. Files are counted + skipped.
 */

import { ContentType, content } from '@/game/mindustry/core/content';
import { Color } from '@/game/arc/graphics/color';
import { Core } from '@/game/core';
import { bundle } from '@/game/mindustry/core/bundles';
import { Item, Liquid, CellLiquid, ItemStack, StatusEffect } from '@/game/mindustry/type/types';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import {
  Block,
  Category,
  BuildVisibility,
  BlockGroup,
} from '@/game/mindustry/world/block';
import {
  GenericCrafter,
  AttributeCrafter,
  HeatCrafter,
  WallBlock,
  DoorBlock,
  ConveyorBlock,
  JunctionBlock,
  RouterBlock,
  SorterBlock,
  OverflowGateBlock,
  ItemBridgeBlock,
  DirectionBridgeBlock,
  DirectionLiquidBridgeBlock,
  ItemTurretBlock,
  PowerTurretBlock,
  LaserTurretBlock,
  LiquidTurretBlock,
  ContinuousTurretBlock,
  ContinuousLiquidTurretBlock,
  TractorBeamTurretBlock,
  PointDefenseTurretBlock,
  BuildTurretBlock,
  BatteryBlock,
  ConsumeGeneratorBlock,
  ThermalGeneratorBlock,
  SolarGeneratorBlock,
  HeaterGeneratorBlock,
  PowerNodeBlock,
  PowerDiodeBlock,
  BeamNodeBlock,
  LightBlockDef,
  NuclearReactorBlock,
  ImpactReactorBlock,
  VariableReactorBlock,
  PumpBlock,
  SolidPumpBlock,
  FrackerBlock,
  ConduitBlock,
  LiquidBlockDef,
  LiquidRouterBlock,
  LiquidJunctionBlock,
  LiquidBridgeBlock,
  StorageBlock,
  CoreBlockDef,
  UnloaderBlock,
  GenericDrill,
  BeamDrillBlock,
  BurstDrillBlock,
  SeparatorBlock,
  WallCrafterBlock,
  HeatProducerBlock,
  HeatConductorBlock,
  IncineratorBlock,
  ItemIncineratorBlock,
  FloorBlock,
  OverlayFloorBlock,
  ShallowLiquidBlock,
  OreBlock,
  SteamVentBlock,
  StaticWallBlock,
  TallBlockDef,
  TreeBlockDef,
  SeaBushBlock,
  SeaweedBlock,
  PropBlock,
  CliffBlock,
  ColoredWallBlock,
  StaticPropBlock,
  StaticTreeBlock,
  RemoveWallBlock,
  RemoveOreBlock,
  ColoredFloorBlock,
  EmptyFloorBlock,
  RuneOverlayBlock,
  MendProjectorBlock,
  OverdriveProjectorBlock,
  ForceProjectorBlock,
  RegenProjectorBlock,
  ShockwaveTowerBlock,
  ShieldWallBlock,
  BaseShieldBlock,
  ShockMineBlock,
  RadarBlock,
  AutoDoorBlock,
  StackConveyorBlock,
  DuctBlock,
  DuctRouterBlock,
  DuctBridgeBlock,
  OverflowDuctBlock,
  DirectionalUnloaderBlock,
  MassDriverBlock,
  ItemSourceBlock,
  LiquidSourceBlock,
  ItemVoidBlock,
  LiquidVoidBlock,
  PowerSourceBlock,
  PowerVoidBlock,
  UnitFactoryBlock,
  ReconstructorBlock,
  UnitAssemblerBlock,
  UnitAssemblerModuleBlock,
  RepairTowerBlock,
  RepairTurretBlock,
  UnitCargoLoaderBlock,
  UnitCargoUnloadPointBlock,
  PayloadConveyorBlock,
  PayloadRouterBlock,
  PayloadDeconstructorBlock,
  PayloadMassDriverBlock,
  LogicBlockDef,
  MemoryBlockDef,
  MessageBlockDef,
  SwitchBlockDef,
  LogicDisplayBlock,
  TileableLogicDisplayBlock,
  CanvasBlockDef,
  LaunchPadBlock,
  LandingPadBlock,
  AcceleratorBlock,
  ThrusterBlock,
  TargetDummyBlock,
  LiquidStack,
  ConsumeItemFlammableDef,
  ConsumeItemRadioactiveDef,
  ConsumeItemExplodeDef,
  ConsumeCoolantDef,
  ConsumeLiquidsDef,
  type AmmoData,
} from '@/game/mindustry/content/blocks-def';
import {
  BasicBulletType,
  ArtilleryBulletType,
  MissileBulletType,
  FlakBulletType,
} from '@/game/mindustry/entities/bullets';
import { parseModJson } from './manifest';
import type { ZipArchive } from './zip-reader';

// ---------------------------------------------------------------------------
// result types
// ---------------------------------------------------------------------------

export interface ContentFileError {
  file: string;
  error: string;
}

/** Per-mod content registration report (surfaced in the ModsDialog + smoke). */
export interface ContentParseResult {
  items: number;
  liquids: number;
  blocks: number;
  bullets: number;
  /** vanilla content entries patched by this mod (name list). */
  patched: string[];
  /** content types present in the zip but skipped by this loader. */
  skipped: Record<string, number>;
  sprites: number;
  /** sounds/*.ogg|mp3|wav decoded + registered (W23-G). */
  sounds: number;
  bundleKeys: number;
  scripts: string[];
  errors: ContentFileError[];
  warnings: string[];
}

export function emptyParseResult(): ContentParseResult {
  return {
    items: 0, liquids: 0, blocks: 0, bullets: 0,
    patched: [], skipped: {}, sprites: 0, sounds: 0, bundleKeys: 0, scripts: [],
    errors: [], warnings: [],
  };
}

/** Java Mods.metaFiles L34 (content mods): metadata file names, priority order. */
export const META_FILES = ['mod.json', 'mod.hjson', 'mod.hmeta'] as const;

/** Finds + parses the manifest of an archive (Mods.findMeta + loadMod L1085). */
export function findManifestEntry(archive: ZipArchive): { name: string; text: string } | null {
  for (const name of META_FILES) {
    const entry = archive.getRooted(name) ?? archive.get(name);
    if (entry != null) return { name, text: new TextDecoder().decode(entry.data) };
  }
  return null;
}

// ---------------------------------------------------------------------------
// shared field-reading helpers
// ---------------------------------------------------------------------------

/** Java Strings.stripColors-equivalent colors for logs only; field copy. */
function warnOnce(result: ContentParseResult, message: string): void {
  if (result.warnings.length < 64) result.warnings.push(message);
}

/** Java ContentParser.readFields L1281 — unknown fields warn, never throw. */
function unknownField(result: ContentParseResult, file: string, field: string, kind: string): void {
  warnOnce(result, `[${file}] Unknown field '${field}' for ${kind} (ignored)`);
}

function num(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && value.trim().length > 0) return parsed;
  }
  return fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

/** Java Color.valueOf — hex strings with optional '#', 6 or 8 digits. */
function color(value: unknown, fallback: Color): Color {
  if (typeof value === 'string') {
    try {
      return new Color().setHex(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function itemByName(name: string): Item | null {
  return content.getByName<Item>(ContentType.item, name);
}

function liquidByName(name: string): Liquid | null {
  return content.getByName<Liquid>(ContentType.liquid, name);
}

function statusByName(name: string): StatusEffect | null {
  const direct = content.getByName<StatusEffect>(ContentType.status, name);
  if (direct != null) return direct;
  const field = (StatusEffects as unknown as Record<string, unknown>)[name];
  return field instanceof StatusEffect ? field : null;
}

/** ContentParser.readBundle (L939-961): "name"/"description" → bundle keys. */
function readBundleFields(
  type: string, contentName: string, value: Record<string, unknown>, result: ContentParseResult,
): void {
  const key = `${type}.${contentName}`;
  if (typeof value['name'] === 'string' && !bundle.has(`${key}.name`)) {
    bundle.properties.set(`${key}.name`, value['name']);
    result.bundleKeys++;
  }
  delete value['name'];
  if (typeof value['description'] === 'string' && !bundle.has(`${key}.description`)) {
    bundle.properties.set(`${key}.description`, value['description']);
    result.bundleKeys++;
  }
  delete value['description'];
  if (typeof value['details'] === 'string' && !bundle.has(`${key}.details`)) {
    bundle.properties.set(`${key}.details`, value['details']);
    result.bundleKeys++;
  }
  delete value['details'];
}

/** Content reference resolution (Java ContentParser.locate L1100-1103):
 *  exact name (vanilla or already-registered) → <mod>-prefixed name. */
function resolveItem(name: string, mod: string): Item | null {
  return itemByName(name) ?? itemByName(`${mod}-${name}`);
}

function resolveLiquid(name: string, mod: string): Liquid | null {
  return liquidByName(name) ?? liquidByName(`${mod}-${name}`);
}

function resolveStatus(name: string, mod: string): StatusEffect | null {
  return statusByName(name) ?? statusByName(`${mod}-${name}`);
}

/** Java "copper/25" string ItemStack form (ContentParser L467-470) + object/array forms. */
function parseItemStack(
  value: unknown, mod: string, file: string, result: ContentParseResult,
): ItemStack | null {
  if (typeof value === 'string') {
    const slash = value.indexOf('/');
    if (slash !== -1) {
      const item = resolveItem(value.slice(0, slash).trim(), mod);
      const amount = Number.parseInt(value.slice(slash + 1).trim(), 10);
      if (item != null && Number.isFinite(amount)) return new ItemStack(item, amount);
    }
    warnOnce(result, `[${file}] Invalid item stack '${value}'`);
    return null;
  }
  if (value !== null && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const item = typeof rec['item'] === 'string' ? resolveItem(rec['item'], mod) : null;
    const amount = num(rec['amount'], 0);
    if (item != null) return new ItemStack(item, amount);
    warnOnce(result, `[${file}] Invalid item stack (unknown item '${String(rec['item'])}')`);
  }
  return null;
}

function parseItemStackArray(value: unknown, mod: string, file: string, result: ContentParseResult): ItemStack[] {
  if (!Array.isArray(value)) return [];
  const out: ItemStack[] = [];
  for (const entry of value) {
    const stack = parseItemStack(entry, mod, file, result);
    if (stack != null) out.push(stack);
  }
  return out;
}

// ---------------------------------------------------------------------------
// block "type" → port class map (Java ClassMap resolution subset)
// ---------------------------------------------------------------------------

type BlockCtor = new (name: string) => Block;

/** JSON "type" value → port Block subclass.
 *
 *  Java reference: ContentParser.resolve (L1433-1458) looks the name up in
 *  ClassMap.classes (~200 block classes); the port maps the classes it has
 *  1:1 in blocks-def.ts. resolveBlockType() below applies Java's
 *  capitalize-first-letter fallback (L1438: `Character.isLowerCase(...)
 *  ? Strings.capitalize(base) : base`) so mods writing `itemTurret` / `floor`
 *  resolve like Java. Unknown types fall back to base Block with a warning
 *  (Java: resolve() defaults to the passed base class with a warn, L1453-1455). */
const BLOCK_TYPES: Record<string, BlockCtor> = {
  Block,
  GenericCrafter,
  AttributeCrafter,
  HeatCrafter,
  SolidCrafter: GenericCrafter, // pre-v7 alias, no separate port class
  Wall: WallBlock,
  ArmorWall: WallBlock,
  StaticWall: StaticWallBlock,
  ColoredWall: ColoredWallBlock,
  ShieldWall: ShieldWallBlock,
  BaseShield: BaseShieldBlock,
  RemoveWall: RemoveWallBlock,
  ShockMine: ShockMineBlock,
  Door: DoorBlock,
  AutoDoor: AutoDoorBlock,
  TallBlock: TallBlockDef,
  TreeBlock: TreeBlockDef,
  StaticTree: StaticTreeBlock,
  StaticProp: StaticPropBlock,
  Prop: PropBlock,
  Cliff: CliffBlock,
  SeaBush: SeaBushBlock,
  Seaweed: SeaweedBlock,
  Conveyor: ConveyorBlock,
  ArmoredConveyor: ConveyorBlock,
  StackConveyor: StackConveyorBlock,
  Duct: DuctBlock,
  DuctRouter: DuctRouterBlock,
  DuctBridge: DuctBridgeBlock,
  DuctJunction: JunctionBlock,
  OverflowDuct: OverflowDuctBlock,
  Junction: JunctionBlock,
  Router: RouterBlock,
  Sorter: SorterBlock,
  OverflowGate: OverflowGateBlock,
  ItemBridge: ItemBridgeBlock,
  BufferedItemBridge: ItemBridgeBlock,
  DirectionBridge: DirectionBridgeBlock,
  DirectionLiquidBridge: DirectionLiquidBridgeBlock,
  MassDriver: MassDriverBlock,
  DirectionalUnloader: DirectionalUnloaderBlock,
  Unloader: UnloaderBlock,
  ItemSource: ItemSourceBlock,
  LiquidSource: LiquidSourceBlock,
  ItemVoid: ItemVoidBlock,
  LiquidVoid: LiquidVoidBlock,
  ItemTurret: ItemTurretBlock,
  PowerTurret: PowerTurretBlock,
  LaserTurret: LaserTurretBlock,
  LiquidTurret: LiquidTurretBlock,
  ContinuousTurret: ContinuousTurretBlock,
  ContinuousLiquidTurret: ContinuousLiquidTurretBlock,
  TractorBeamTurret: TractorBeamTurretBlock,
  PointDefenseTurret: PointDefenseTurretBlock,
  BuildTurret: BuildTurretBlock,
  Battery: BatteryBlock,
  ConsumeGenerator: ConsumeGeneratorBlock,
  ThermalGenerator: ThermalGeneratorBlock,
  SolarGenerator: SolarGeneratorBlock,
  HeaterGenerator: HeaterGeneratorBlock,
  PowerNode: PowerNodeBlock,
  LongPowerNode: PowerNodeBlock,
  PowerDiode: PowerDiodeBlock,
  BeamNode: BeamNodeBlock,
  LightBlock: LightBlockDef,
  NuclearReactor: NuclearReactorBlock,
  ImpactReactor: ImpactReactorBlock,
  VariableReactor: VariableReactorBlock,
  PowerSource: PowerSourceBlock,
  PowerVoid: PowerVoidBlock,
  Pump: PumpBlock,
  SolidPump: SolidPumpBlock,
  Fracker: FrackerBlock,
  Conduit: ConduitBlock,
  ArmoredConduit: ConduitBlock,
  LiquidBlock: LiquidBlockDef,
  LiquidRouter: LiquidRouterBlock,
  LiquidJunction: LiquidJunctionBlock,
  LiquidBridge: LiquidBridgeBlock,
  StorageBlock: StorageBlock,
  CoreBlock: CoreBlockDef,
  Drill: GenericDrill,
  BeamDrill: BeamDrillBlock,
  BurstDrill: BurstDrillBlock,
  Separator: SeparatorBlock,
  WallCrafter: WallCrafterBlock,
  HeatProducer: HeatProducerBlock,
  HeatConductor: HeatConductorBlock,
  Incinerator: IncineratorBlock,
  ItemIncinerator: ItemIncineratorBlock,
  Floor: FloorBlock,
  OverlayFloor: OverlayFloorBlock,
  ShallowLiquid: ShallowLiquidBlock,
  OreBlock: OreBlock,
  SteamVent: SteamVentBlock,
  ColoredFloor: ColoredFloorBlock,
  EmptyFloor: EmptyFloorBlock,
  RuneOverlay: RuneOverlayBlock,
  MendProjector: MendProjectorBlock,
  OverdriveProjector: OverdriveProjectorBlock,
  ForceProjector: ForceProjectorBlock,
  RegenProjector: RegenProjectorBlock,
  ShockwaveTower: ShockwaveTowerBlock,
  Radar: RadarBlock,
  UnitFactory: UnitFactoryBlock,
  Reconstructor: ReconstructorBlock,
  UnitAssembler: UnitAssemblerBlock,
  UnitAssemblerModule: UnitAssemblerModuleBlock,
  RepairTower: RepairTowerBlock,
  RepairTurret: RepairTurretBlock,
  UnitCargoLoader: UnitCargoLoaderBlock,
  UnitCargoUnloadPoint: UnitCargoUnloadPointBlock,
  PayloadConveyor: PayloadConveyorBlock,
  PayloadRouter: PayloadRouterBlock,
  PayloadDeconstructor: PayloadDeconstructorBlock,
  PayloadMassDriver: PayloadMassDriverBlock,
  LogicBlock: LogicBlockDef,
  MemoryBlock: MemoryBlockDef,
  MessageBlock: MessageBlockDef,
  SwitchBlock: SwitchBlockDef,
  LogicDisplay: LogicDisplayBlock,
  TileableLogicDisplay: TileableLogicDisplayBlock,
  CanvasBlock: CanvasBlockDef,
  LaunchPad: LaunchPadBlock,
  LandingPad: LandingPadBlock,
  Accelerator: AcceleratorBlock,
  Thruster: ThrusterBlock,
  TargetDummy: TargetDummyBlock,
};

/** Java ContentParser.resolve (L1433-1458): capitalize a lower-case first
 *  letter before the ClassMap lookup (L1438), warn + default when unknown
 *  (L1453-1455 — Java defaults to the passed base class, here Block). */
function resolveBlockType(typeName: string, file: string, result: ContentParseResult): string {
  let key = typeName;
  if (key.length > 0 && key[0] === key[0]!.toLowerCase() && key[0] !== key[0]!.toUpperCase()) {
    key = key[0]!.toUpperCase() + key.slice(1);
  }
  if (key in BLOCK_TYPES) return key;
  warnOnce(result, `[${file}] Unknown block type '${typeName}' — using base Block (Java: class resolution)`);
  return 'Block';
}

/** Bullet "type" → port BulletType subclass (default BasicBulletType, Java L186).
 *  Laser bullet classes extend BulletType (not BasicBulletType) and fall
 *  back to BasicBulletType with a warning — documented limitation. */
const BULLET_TYPES: Record<string, new (speed?: number, damage?: number, sprite?: string) => BasicBulletType> = {
  BasicBulletType,
  ArtilleryBulletType,
  MissileBulletType,
  FlakBulletType,
};
/** Behavior families: attach the port's Build class (apply.ts attach pattern). */
type BehaviorFamily =
  | 'crafter' | 'conveyor' | 'junction' | 'router' | 'sorter' | 'bridge'
  | 'item-turret' | 'power-turret' | 'laser-turret' | 'liquid-turret'
  | 'battery' | 'consume-generator' | 'thermal-generator' | 'solar-generator'
  | 'power-node' | 'pump' | 'solid-pump' | 'conduit' | 'liquid-router' | 'liquid-junction'
  | 'liquid-bridge' | 'storage' | 'core' | 'unloader'
  | 'drill' | 'beam-drill' | 'burst-drill' | 'separator' | 'wall-crafter'
  | 'heat-crafter' | 'heat-producer' | 'heat-conductor' | 'heater-generator'
  | 'variable-reactor' | 'nuclear-reactor' | 'power-diode'
  | 'mend-projector' | 'overdrive-projector' | 'force-projector'
  | 'shockwave-tower' | 'radar' | 'repair-tower'
  | 'duct' | 'duct-router' | 'duct-junction' | 'overflow-duct'
  | 'stack-conveyor' | 'mass-driver'
  | 'logic' | 'memory' | 'message' | 'switch'
  | 'launch-pad' | 'accelerator' | 'unit-factory' | 'reconstructor'
  | 'item-source' | 'liquid-source' | 'item-void' | 'power-source';

const TYPE_BEHAVIOR: Record<string, BehaviorFamily> = {
  GenericCrafter: 'crafter', AttributeCrafter: 'crafter', HeatCrafter: 'heat-crafter', SolidCrafter: 'crafter',
  Conveyor: 'conveyor', ArmoredConveyor: 'conveyor',
  Junction: 'junction', Router: 'router', Sorter: 'sorter', OverflowGate: 'router',
  ItemBridge: 'bridge', BufferedItemBridge: 'bridge', DuctBridge: 'bridge',
  DuctJunction: 'junction',
  ItemTurret: 'item-turret', PowerTurret: 'power-turret', LaserTurret: 'laser-turret', LiquidTurret: 'liquid-turret',
  Battery: 'battery',
  ConsumeGenerator: 'consume-generator', ThermalGenerator: 'thermal-generator', SolarGenerator: 'solar-generator',
  HeaterGenerator: 'heater-generator', VariableReactor: 'variable-reactor', NuclearReactor: 'nuclear-reactor',
  PowerNode: 'power-node', LongPowerNode: 'power-node', PowerDiode: 'power-diode',
  Pump: 'pump', SolidPump: 'solid-pump', Fracker: 'solid-pump',
  Conduit: 'conduit', ArmoredConduit: 'conduit', LiquidRouter: 'liquid-router', LiquidJunction: 'liquid-junction',
  LiquidBridge: 'liquid-bridge',
  StorageBlock: 'storage', CoreBlock: 'core', Unloader: 'unloader', DirectionalUnloader: 'unloader',
  Drill: 'drill', BeamDrill: 'beam-drill', BurstDrill: 'burst-drill',
  Separator: 'separator', WallCrafter: 'wall-crafter',
  HeatProducer: 'heat-producer', HeatConductor: 'heat-conductor',
  MendProjector: 'mend-projector', OverdriveProjector: 'overdrive-projector', ForceProjector: 'force-projector',
  ShockwaveTower: 'shockwave-tower', Radar: 'radar', RepairTower: 'repair-tower',
  Duct: 'duct', DuctRouter: 'duct-router', OverflowDuct: 'overflow-duct',
  StackConveyor: 'stack-conveyor', MassDriver: 'mass-driver',
  LogicBlock: 'logic', MemoryBlock: 'memory', MessageBlock: 'message', SwitchBlock: 'switch',
  LaunchPad: 'launch-pad', Accelerator: 'accelerator',
  UnitFactory: 'unit-factory', Reconstructor: 'reconstructor',
  ItemSource: 'item-source', LiquidSource: 'liquid-source', ItemVoid: 'item-void', PowerSource: 'power-source',
};

// Behavior Build classes — the same modules apply.ts attaches vanilla content
// with. The loader runs after applyBlockBehaviors() in the boot order (and
// the bun smoke harness imports the content graph first), so these are
// module-cache hits, never fresh cycle entries.
import {
  GenericCrafterBuild, PumpBuild, SolidPumpBuild, DrillBuild,
  BurstDrillBuild, SeparatorBuild, WallCrafterBuild,
} from '@/game/mindustry/world/blocks/production';
import {
  ConveyorBuild,
  JunctionBuild,
  RouterBuild,
  SorterBuild,
  ItemBridgeBuild,
  ConduitBuild,
  LiquidRouterBuild,
  LiquidJunctionBuild,
  LiquidBridgeBuild,
  DuctBuild,
  DuctRouterBuild,
  DuctJunctionBuild,
  OverflowDuctBuild,
  ItemSourceBuild,
  LiquidSourceBuild,
  ItemVoidBuild,
} from '@/game/mindustry/world/blocks/distribution';
import {
  ItemTurretBuild,
  PowerTurretBuild,
  LaserTurretBuild,
  LiquidTurretBuild,
} from '@/game/mindustry/world/blocks/turrets';
import {
  BatteryBuild,
  ConsumeGeneratorBuild,
  ThermalGeneratorBuild,
  SolarGeneratorBuild,
  PowerNodeBuild,
  PowerSourceBuild,
  NuclearReactorBuild,
} from '@/game/mindustry/world/blocks/powerblocks';
import { StorageBuild, CoreBuild, UnloaderBuild } from '@/game/mindustry/world/blocks/storage';
import {
  MendProjectorBuild,
  OverdriveProjectorBuild,
  ForceProjectorBuild,
  ShockwaveTowerBuild,
  RadarBuild,
  RepairTowerBuild,
} from '@/game/mindustry/world/blocks/defense';
import {
  HeatCrafterBuild,
  HeatProducerBuild,
  HeatConductorBuild,
  HeaterGeneratorBuild,
  VariableReactorBuild,
} from '@/game/mindustry/world/blocks/heat';
import { PowerDiodeBuild } from '@/game/mindustry/world/blocks/power2';
import { StackConveyorBuild, MassDriverBuild } from '@/game/mindustry/world/blocks/transport2';
import {
  LogicBuild,
  MemoryBuild,
  MessageBuild,
  SwitchBuild,
} from '@/game/mindustry/world/blocks/logicblocks';
import { LaunchPadBuild, AcceleratorBuild } from '@/game/mindustry/world/blocks/launch';
import { UnitFactoryBuild, ReconstructorBuild } from '@/game/mindustry/world/blocks/units';
import type { Building } from '@/game/mindustry/world/building';

type BuildFactory = () => Building;

const BEHAVIOR_FACTORIES: Record<BehaviorFamily, BuildFactory> = {
  crafter: () => new GenericCrafterBuild(),
  conveyor: () => new ConveyorBuild(),
  junction: () => new JunctionBuild(),
  router: () => new RouterBuild(),
  sorter: () => new SorterBuild(),
  bridge: () => new ItemBridgeBuild(),
  'item-turret': () => new ItemTurretBuild(),
  'power-turret': () => new PowerTurretBuild(),
  'laser-turret': () => new LaserTurretBuild(),
  'liquid-turret': () => new LiquidTurretBuild(),
  battery: () => new BatteryBuild(),
  'consume-generator': () => new ConsumeGeneratorBuild(),
  'thermal-generator': () => new ThermalGeneratorBuild(),
  'solar-generator': () => new SolarGeneratorBuild(),
  'power-node': () => new PowerNodeBuild(),
  pump: () => new PumpBuild(),
  'solid-pump': () => new SolidPumpBuild(),
  conduit: () => new ConduitBuild(),
  'liquid-router': () => new LiquidRouterBuild(),
  'liquid-junction': () => new LiquidJunctionBuild(),
  'liquid-bridge': () => new LiquidBridgeBuild(),
  storage: () => new StorageBuild(),
  core: () => new CoreBuild(),
  unloader: () => new UnloaderBuild(),
  drill: () => new DrillBuild(),
  'beam-drill': () => new DrillBuild(),
  'burst-drill': () => new BurstDrillBuild(),
  separator: () => new SeparatorBuild(),
  'wall-crafter': () => new WallCrafterBuild(),
  'heat-crafter': () => new HeatCrafterBuild(),
  'heat-producer': () => new HeatProducerBuild(),
  'heat-conductor': () => new HeatConductorBuild(),
  'heater-generator': () => new HeaterGeneratorBuild(),
  'variable-reactor': () => new VariableReactorBuild(),
  'nuclear-reactor': () => new NuclearReactorBuild(),
  'power-diode': () => new PowerDiodeBuild(),
  'mend-projector': () => new MendProjectorBuild(),
  'overdrive-projector': () => new OverdriveProjectorBuild(),
  'force-projector': () => new ForceProjectorBuild(),
  'shockwave-tower': () => new ShockwaveTowerBuild(),
  radar: () => new RadarBuild(),
  'repair-tower': () => new RepairTowerBuild(),
  duct: () => new DuctBuild(),
  'duct-router': () => new DuctRouterBuild(),
  'duct-junction': () => new DuctJunctionBuild(),
  'overflow-duct': () => new OverflowDuctBuild(),
  'stack-conveyor': () => new StackConveyorBuild(),
  'mass-driver': () => new MassDriverBuild(),
  logic: () => new LogicBuild(),
  memory: () => new MemoryBuild(),
  message: () => new MessageBuild(),
  switch: () => new SwitchBuild(),
  'launch-pad': () => new LaunchPadBuild(),
  accelerator: () => new AcceleratorBuild(),
  'unit-factory': () => new UnitFactoryBuild(),
  reconstructor: () => new ReconstructorBuild(),
  'item-source': () => new ItemSourceBuild(),
  'liquid-source': () => new LiquidSourceBuild(),
  'item-void': () => new ItemVoidBuild(),
  'power-source': () => new PowerSourceBuild(),
};

/** Attach the family Build to a parsed block (apply.ts attach() semantics). */
function attachBehavior(type: string, block: Block): void {
  const family = TYPE_BEHAVIOR[type];
  if (family === undefined) return; // walls/floors/props/payload families: no Build needed
  block.buildType = BEHAVIOR_FACTORIES[family];
  // apply.ts attach() flags: keep the behavior classes' expectations true.
  switch (family) {
    case 'crafter': block.update = true; block.hasItems = true; if (block.itemCapacity <= 0) block.itemCapacity = 10; break;
    case 'conveyor': block.update = true; block.hasItems = true; if (block.itemCapacity <= 0) block.itemCapacity = 3; break;
    case 'junction': case 'router': case 'sorter': case 'bridge': block.update = true; block.hasItems = true; break;
    case 'item-turret': block.update = true; block.hasItems = true; block.hasLiquids = true; if (block.itemCapacity <= 0) block.itemCapacity = 10; break;
    case 'power-turret': case 'laser-turret': block.update = true; block.hasPower = true; block.hasLiquids = true; break;
    case 'liquid-turret': block.update = true; block.hasLiquids = true; if (block.liquidCapacity < 0) block.liquidCapacity = 10; break;
    case 'battery': block.hasPower = true; break;
    case 'consume-generator': block.update = true; block.hasPower = true; block.hasItems = true; break;
    case 'thermal-generator': case 'solar-generator': block.update = true; block.hasPower = true; break;
    case 'heater-generator': case 'variable-reactor': block.update = true; block.hasPower = true; block.hasLiquids = true; break;
    case 'nuclear-reactor': block.update = true; block.hasPower = true; block.hasItems = true; block.hasLiquids = true; break;
    case 'power-node': block.hasPower = true; break;
    case 'power-diode': block.hasPower = true; break;
    case 'pump': case 'solid-pump': block.update = true; block.hasLiquids = true; if (block.liquidCapacity < 0) block.liquidCapacity = 10; break;
    case 'conduit': case 'liquid-router': case 'liquid-junction': block.hasLiquids = true; break;
    case 'liquid-bridge': block.update = true; block.hasLiquids = true; break;
    case 'storage': case 'core': block.hasItems = true; if (block.itemCapacity <= 0) block.itemCapacity = 10; break;
    case 'unloader': block.update = true; block.hasItems = true; break;
    case 'drill': case 'beam-drill': case 'burst-drill': block.update = true; block.hasItems = true; break;
    case 'separator': case 'wall-crafter': block.update = true; block.hasItems = true; break;
    case 'heat-crafter': block.update = true; block.hasItems = true; break;
    case 'heat-producer': case 'heat-conductor': block.update = true; break;
    case 'mend-projector': block.update = true; block.hasItems = true; block.hasPower = true; break;
    case 'overdrive-projector': block.update = true; block.hasItems = true; block.hasPower = true; block.hasLiquids = true; break;
    case 'force-projector': case 'shockwave-tower': block.update = true; block.hasPower = true; block.hasLiquids = true; break;
    case 'radar': block.update = true; block.hasPower = true; break;
    case 'repair-tower': block.update = true; block.hasPower = true; block.hasLiquids = true; break;
    case 'duct': case 'duct-router': case 'overflow-duct': block.update = true; block.hasItems = true; break;
    case 'duct-junction': block.update = true; block.hasItems = true; break;
    case 'stack-conveyor': block.update = true; block.hasItems = true; break;
    case 'mass-driver': block.update = true; block.hasItems = true; block.hasPower = true; break;
    case 'logic': case 'memory': case 'message': case 'switch': block.update = true; break;
    case 'launch-pad': block.update = true; block.hasItems = true; block.hasPower = true; break;
    case 'accelerator': block.update = true; block.hasPower = true; break;
    case 'unit-factory': case 'reconstructor': block.update = true; block.hasItems = true; block.hasPower = true; block.hasLiquids = true; break;
    case 'item-source': case 'item-void': block.update = true; block.hasItems = true; break;
    case 'liquid-source': block.update = true; block.hasLiquids = true; break;
    case 'power-source': block.hasPower = true; break;
  }
}

// ---------------------------------------------------------------------------
// per-type field readers
// ---------------------------------------------------------------------------

function readItemFields(item: Item, value: Record<string, unknown>, file: string, result: ContentParseResult): void {
  for (const [field, raw] of Object.entries(value)) {
    switch (field) {
      case 'color': item.color = color(raw, item.color); break;
      case 'hardness': item.hardness = num(raw, item.hardness); break;
      case 'cost': item.cost = num(raw, item.cost); break;
      case 'explosiveness': item.explosiveness = num(raw, item.explosiveness); break;
      case 'flammability': item.flammability = num(raw, item.flammability); break;
      case 'radioactivity': item.radioactivity = num(raw, item.radioactivity); break;
      case 'charge': item.charge = num(raw, item.charge); break;
      case 'healthScaling': item.healthScaling = num(raw, item.healthScaling); break;
      case 'lowPriority': item.lowPriority = bool(raw, item.lowPriority); break;
      case 'buildable': item.buildable = bool(raw, item.buildable); break;
      case 'hidden': item.hidden = bool(raw, item.hidden); break;
      case 'alwaysUnlocked': item.alwaysUnlocked = bool(raw, item.alwaysUnlocked); break;
      case 'frames': item.frames = num(raw, item.frames); break;
      case 'transitionFrames': item.transitionFrames = num(raw, item.transitionFrames); break;
      case 'frameTime': item.frameTime = num(raw, item.frameTime); break;
      case 'research': break; // tech-tree attach — not ported
      default: unknownField(result, file, field, `item '${item.name}'`); break;
    }
  }
}

function readLiquidFields(liquid: Liquid, mod: string, value: Record<string, unknown>, file: string, result: ContentParseResult): void {
  for (const [field, raw] of Object.entries(value)) {
    switch (field) {
      case 'color': liquid.color = color(raw, liquid.color); break;
      case 'barColor': liquid.barColor = color(raw, liquid.barColor ?? Color.white.cpy()); break;
      case 'lightColor': liquid.lightColor = color(raw, liquid.lightColor); break;
      case 'gasColor': liquid.gasColor = color(raw, liquid.gasColor); break;
      case 'flammability': liquid.flammability = num(raw, liquid.flammability); break;
      case 'temperature': liquid.temperature = num(raw, liquid.temperature); break;
      case 'heatCapacity': liquid.heatCapacity = num(raw, liquid.heatCapacity); break;
      case 'viscosity': liquid.viscosity = num(raw, liquid.viscosity); break;
      case 'explosiveness': liquid.explosiveness = num(raw, liquid.explosiveness); break;
      case 'boilPoint': liquid.boilPoint = num(raw, liquid.boilPoint); break;
      case 'gas': liquid.gas = bool(raw, liquid.gas); break;
      case 'hidden': liquid.hidden = bool(raw, liquid.hidden); break;
      case 'alwaysUnlocked': liquid.alwaysUnlocked = bool(raw, liquid.alwaysUnlocked); break;
      case 'coolant': liquid.coolant = bool(raw, liquid.coolant); break;
      case 'incinerable': liquid.incinerable = bool(raw, liquid.incinerable); break;
      case 'moveThroughBlocks': liquid.moveThroughBlocks = bool(raw, liquid.moveThroughBlocks); break;
      case 'blockReactive': liquid.blockReactive = bool(raw, liquid.blockReactive); break;
      case 'capPuddles': liquid.capPuddles = bool(raw, liquid.capPuddles); break;
      case 'particleEffect': if (typeof raw === 'string') liquid.particleEffect = raw; break;
      case 'particleSpacing': liquid.particleSpacing = num(raw, liquid.particleSpacing); break;
      case 'vaporEffect': if (typeof raw === 'string') liquid.vaporEffect = raw; break;
      case 'effect': {
        if (typeof raw === 'string') {
          const effect = statusByName(raw) ?? statusByName(`${mod}-${raw}`);
          if (effect != null) liquid.effect = effect;
          else warnOnce(result, `[${file}] Unknown status effect '${raw}' for liquid '${liquid.name}'`);
        }
        break;
      }
      case 'canStayOn': {
        if (Array.isArray(raw)) {
          for (const entry of raw) {
            if (typeof entry === 'string') {
              const other = liquidByName(entry) ?? liquidByName(`${mod}-${entry}`);
              if (other != null && other !== liquid) liquid.canStayOn.add(other);
            }
          }
        }
        break;
      }
      case 'type': break; // consumed by the creator
      case 'research': break; // tech-tree attach — not ported
      default: unknownField(result, file, field, `liquid '${liquid.name}'`); break;
    }
  }
}

/** Java ContentParser.readBlockConsumers (L523-575) — the "consumes" object.
 *  W23-H: liquids/coolant/powerBuffered/remove + item-filter consumers
 *  added (Java L542-570); each maps to the port's blocks-def Consume class
 *  (consume(Consume) is the port's generic Block.consume). */
function readBlockConsumers(block: Block, mod: string, consumes: Record<string, unknown>, file: string, result: ContentParseResult): void {
  for (const [kind, raw] of Object.entries(consumes)) {
    switch (kind) {
      case 'item': {
        const stack = parseItemStack(raw, mod, file, result);
        if (stack != null) block.consumeItems([stack]);
        break;
      }
      case 'items': {
        if (Array.isArray(raw)) {
          const stacks = parseItemStackArray(raw, mod, file, result);
          if (stacks.length > 0) block.consumeItems(stacks);
        } else if (typeof raw === 'string') {
          const stack = parseItemStack(raw, mod, file, result);
          if (stack != null) block.consumeItems([stack]);
        }
        break;
      }
      case 'itemsBoost': { // Java L552-553: ConsumeItems + boost
        const stacks = Array.isArray(raw) ? parseItemStackArray(raw, mod, file, result) : [];
        if (stacks.length > 0) {
          const cons = block.consumeItems(stacks);
          cons.booster = true;
        }
        break;
      }
      case 'itemFlammable': { // Java L543 → ConsumeItemFlammable
        block.consume(new ConsumeItemFlammableDef(num((raw as Record<string, unknown>)?.['minFlammability'] ?? raw, 0.2)));
        break;
      }
      case 'itemRadioactive': { // Java L544 → ConsumeItemRadioactive
        block.consume(new ConsumeItemRadioactiveDef(num((raw as Record<string, unknown>)?.['minRadioactivity'] ?? raw, 0.2)));
        break;
      }
      case 'itemExplode': { // Java L547 → ConsumeItemExplode
        block.consume(new ConsumeItemExplodeDef(num((raw as Record<string, unknown>)?.['threshold'] ?? raw, 0.5)));
        break;
      }
      case 'liquid': {
        // Java L482-489: the "water/0.1" string shorthand is accepted too
        if (typeof raw === 'string') {
          const slash = raw.indexOf('/');
          if (slash !== -1) {
            const liquid = resolveLiquid(raw.slice(0, slash).trim(), mod);
            const amount = Number.parseFloat(raw.slice(slash + 1).trim());
            if (liquid != null && Number.isFinite(amount)) block.consumeLiquid(liquid, amount);
            else warnOnce(result, `[${file}] Unknown liquid in consumes.liquid '${raw}'`);
            break;
          }
        }
        if (raw !== null && typeof raw === 'object') {
          const rec = raw as Record<string, unknown>;
          const liquid = typeof rec['liquid'] === 'string' ? resolveLiquid(rec['liquid'], mod) : null;
          if (liquid != null) block.consumeLiquid(liquid, num(rec['amount'], 0.1));
          else warnOnce(result, `[${file}] Unknown liquid in consumes.liquid`);
        }
        break;
      }
      case 'liquids': { // Java L557-559 → ConsumeLiquids(LiquidStack[])
        const stacks: LiquidStack[] = [];
        const entries = Array.isArray(raw) ? raw
          : raw !== null && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>)['perLiquid'])
            ? (raw as Record<string, unknown>)['perLiquid'] as unknown[] : null;
        if (entries != null) {
          for (const entry of entries) {
            if (entry !== null && typeof entry === 'object') {
              const rec = entry as Record<string, unknown>;
              const liquid = typeof rec['liquid'] === 'string' ? resolveLiquid(rec['liquid'], mod) : null;
              if (liquid != null) stacks.push(new LiquidStack(liquid, num(rec['amount'], 0.1)));
              else warnOnce(result, `[${file}] Unknown liquid in consumes.liquids`);
            } else if (typeof entry === 'string') {
              const slash = entry.indexOf('/');
              const liquid = slash !== -1 ? resolveLiquid(entry.slice(0, slash).trim(), mod) : null;
              const amount = slash !== -1 ? Number.parseFloat(entry.slice(slash + 1).trim()) : NaN;
              if (liquid != null && Number.isFinite(amount)) stacks.push(new LiquidStack(liquid, amount));
            }
          }
        }
        if (stacks.length > 0) block.consume(new ConsumeLiquidsDef(stacks));
        else if (entries == null) warnOnce(result, `[${file}] Unsupported consumes.liquids form (expected array)`);
        break;
      }
      case 'coolant': { // Java L560 → ConsumeCoolant (default amount 1)
        const rec = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {};
        const cons = new ConsumeCoolantDef(num(rec['amount'], 1));
        if ('maxTemp' in rec) (cons as unknown as { maxTemp: number }).maxTemp = num(rec['maxTemp'], 0.5);
        if ('maxFlammability' in rec) (cons as unknown as { maxFlammability: number }).maxFlammability = num(rec['maxFlammability'], 0.1);
        block.consume(cons);
        break;
      }
      case 'power': {
        if (typeof raw === 'number') block.consumePower(raw);
        else if (raw !== null && typeof raw === 'object') {
          const rec = raw as Record<string, unknown>;
          block.consumePower(num(rec['usage'] ?? rec['power'], 0.1));
        }
        break;
      }
      case 'powerBuffered': { // Java L570: consumePowerBuffered(float)
        block.consumePowerBuffered(num(raw, 0));
        break;
      }
      case 'remove': { // Java L526-539: remove all / specific consumer types
        const names = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw.filter((r): r is string => typeof r === 'string') : [];
        if (names.includes('all')) {
          block.removeConsumers(() => true);
        } else {
          warnOnce(result, `[${file}] consumes.remove '${names.join(',')}' — only 'all' is supported on the web port`);
        }
        break;
      }
      default:
        warnOnce(result, `[${file}] Unknown consumption type '${kind}' for block '${block.name}' (Java throws)`);
        break;
    }
  }
}

/** AmmoData from a registered BulletType (mod turret ammo by name). */
function bulletToAmmoData(bullet: BasicBulletType): AmmoData {
  return {
    type: bullet.constructor.name,
    speed: bullet.speed,
    damage: bullet.damage,
    lifetime: bullet.lifetime,
    width: bullet.width,
    height: bullet.height,
    hitSize: bullet.hitSize,
    splashDamage: bullet.splashDamage,
    splashDamageRadius: bullet.splashDamageRadius,
    status: bullet.status ?? null,
    statusDuration: bullet.statusDuration,
    pierce: bullet.pierce,
    pierceCap: bullet.pierceCap,
    collidesAir: bullet.collidesAir,
    collidesGround: bullet.collidesGround,
    collidesTiles: bullet.collidesTiles,
    drag: bullet.drag,
    knockback: bullet.knockback,
    ammoMultiplier: bullet.ammoMultiplier,
    reloadMultiplier: bullet.reloadMultiplier,
  };
}

function readBlockFields(
  block: Block, typeName: string, modInternalName: string,
  value: Record<string, unknown>, file: string, result: ContentParseResult,
): void {
  const hasRequirements = 'requirements' in value;
  let requirements: ItemStack[] | null = null;
  let category: Category | null = null;

  for (const [field, raw] of Object.entries(value)) {
    switch (field) {
      // ---- placement / identity ----
      case 'requirements': requirements = parseItemStackArray(raw, modInternalName, file, result); break;
      case 'category': {
        if (typeof raw === 'string') {
          const cat = (Category as unknown as Record<string, unknown>)[raw];
          if (typeof cat === 'number') category = cat as Category;
          else warnOnce(result, `[${file}] Unknown category '${raw}'`);
        }
        break;
      }
      case 'buildVisibility': {
        if (typeof raw === 'string') {
          const visibility = (BuildVisibility as unknown as Record<string, BuildVisibility>)[raw];
          if (visibility != null) block.buildVisibility = visibility;
          else warnOnce(result, `[${file}] Unknown buildVisibility '${raw}'`);
        }
        break;
      }
      case 'type': break; // consumed by the creator
      case 'size': block.size = Math.min(Math.max(1, num(raw, 1)), 12); break; // Java maxBlockSize L605-606
      case 'health': block.health = num(raw, block.health); break;
      case 'scaledHealth': block.scaledHealth = num(raw, block.scaledHealth); break;
      case 'armor': block.armor = num(raw, block.armor); break;
      case 'insulated': block.insulated = bool(raw, block.insulated); break;
      case 'solid': block.solid = bool(raw, block.solid); break;
      case 'destructible': block.destructible = bool(raw, block.destructible); break;
      case 'breakable': block.breakable = bool(raw, block.breakable); break;
      case 'update': block.update = bool(raw, block.update); break;
      case 'rotate': block.rotate = bool(raw, block.rotate); break;
      case 'squareSprite': block.squareSprite = bool(raw, block.squareSprite); break;
      case 'variants': block.variants = num(raw, block.variants); break;
      case 'inEditor': block.inEditor = bool(raw, block.inEditor); break;
      case 'placeableLiquid': block.placeableLiquid = bool(raw, block.placeableLiquid); break;
      case 'group': {
        if (typeof raw === 'string') {
          const group = (BlockGroup as unknown as Record<string, unknown>)[raw];
          if (typeof group === 'number') block.group = group as BlockGroup;
        }
        break;
      }
      // ---- modules ----
      case 'hasItems': block.hasItems = bool(raw, block.hasItems); break;
      case 'itemCapacity': block.itemCapacity = num(raw, block.itemCapacity); break;
      case 'hasLiquids': block.hasLiquids = bool(raw, block.hasLiquids); break;
      case 'liquidCapacity': block.liquidCapacity = num(raw, block.liquidCapacity); break;
      case 'hasPower': block.hasPower = bool(raw, block.hasPower); break;
      case 'consumesPower': block.consumesPower = bool(raw, block.consumesPower); break;
      case 'outputsPower': block.outputsPower = bool(raw, block.outputsPower); break;
      case 'consumes': {
        if (raw !== null && typeof raw === 'object') readBlockConsumers(block, modInternalName, raw as Record<string, unknown>, file, result);
        break;
      }
      case 'consumePower': block.consumePower(num(raw, 0.1)); break; // common mod shorthand
      // ---- crafter (GenericCrafter) ----
      case 'craftTime': if (block instanceof GenericCrafter) block.craftTime = num(raw, block.craftTime); break;
      case 'outputItem': {
        if (block instanceof GenericCrafter) {
          const stack = parseItemStack(raw, modInternalName, file, result);
          if (stack != null) block.outputItem = stack;
        }
        break;
      }
      case 'outputItems': {
        if (block instanceof GenericCrafter) {
          const stacks = parseItemStackArray(raw, modInternalName, file, result);
          if (stacks.length > 0) block.outputItems = stacks;
        }
        break;
      }
      case 'outputLiquid': {
        if (block instanceof GenericCrafter) {
          // Java accepts both {liquid, amount} and the "liquid/amount" string
          // shorthand (ContentParser L486 — LiquidStack string form).
          if (typeof raw === 'string') {
            const slash = raw.indexOf('/');
            if (slash !== -1) {
              const liquid = resolveLiquid(raw.slice(0, slash).trim(), modInternalName);
              const amount = Number.parseFloat(raw.slice(slash + 1).trim());
              if (liquid != null && Number.isFinite(amount)) {
                block.hasLiquids = true;
                block.outputLiquid = { liquid, amount };
              } else {
                warnOnce(result, `[${file}] Unknown liquid in outputLiquid '${raw}'`);
              }
            }
          } else if (raw !== null && typeof raw === 'object') {
            const rec = raw as Record<string, unknown>;
            const liquid = typeof rec['liquid'] === 'string' ? resolveLiquid(rec['liquid'], modInternalName) : null;
            const amount = num(rec['amount'], 1);
            if (liquid != null) {
              block.hasLiquids = true;
              block.outputLiquid = { liquid, amount };
            } else {
              warnOnce(result, `[${file}] Unknown liquid in outputLiquid`);
            }
          }
        }
        break;
      }
      case 'craftEffect': if (block instanceof GenericCrafter && typeof raw === 'string') block.craftEffect = raw; break;
      case 'updateEffect': if (block instanceof GenericCrafter && typeof raw === 'string') block.updateEffect = raw; break;
      case 'updateEffectChance': if (block instanceof GenericCrafter) block.updateEffectChance = num(raw, block.updateEffectChance); break;
      // ---- generator ----
      case 'powerProduction': if ('powerProduction' in block) (block as unknown as { powerProduction: number }).powerProduction = num(raw, 1); break;
      case 'itemDuration': if ('itemDuration' in block) (block as { itemDuration: number }).itemDuration = num(raw, 100); break;
      // ---- turret ----
      case 'range': if ('range' in block) (block as unknown as { range: number }).range = num(raw, 50) * 8; break; // Java tiles→units
      case 'reload': if ('reload' in block) (block as unknown as { reload: number }).reload = num(raw, 10); break;
      case 'inaccuracy': if ('inaccuracy' in block) (block as unknown as { inaccuracy: number }).inaccuracy = num(raw, 0); break;
      case 'shootCone': if ('shootCone' in block) (block as unknown as { shootCone: number }).shootCone = num(raw, 8); break;
      case 'rotateSpeed': if ('rotateSpeed' in block) (block as unknown as { rotateSpeed: number }).rotateSpeed = num(raw, 2); break;
      case 'targetAir': if ('targetAir' in block) (block as unknown as { targetAir: boolean }).targetAir = bool(raw, true); break;
      case 'targetGround': if ('targetGround' in block) (block as unknown as { targetGround: boolean }).targetGround = bool(raw, true); break;
      case 'ammo': {
        if (block instanceof ItemTurretBlock && raw !== null && typeof raw === 'object') {
          for (const [itemName, ammoValue] of Object.entries(raw as Record<string, unknown>)) {
            const item = resolveItem(itemName, modInternalName);
            if (item == null) {
              warnOnce(result, `[${file}] Unknown ammo item '${itemName}' for turret '${block.name}'`);
              continue;
            }
            if (typeof ammoValue === 'string') {
              const bullet = bulletByName(ammoValue) ?? bulletByName(`${modInternalName}-${ammoValue}`);
              if (bullet != null) block.ammoTypes.set(item, bulletToAmmoData(bullet));
              else warnOnce(result, `[${file}] Unknown bullet '${ammoValue}' in ammo for turret '${block.name}'`);
            } else if (ammoValue !== null && typeof ammoValue === 'object') {
              const rec = ammoValue as Record<string, unknown>;
              const data: AmmoData = {
                type: typeof rec['type'] === 'string' ? rec['type'] : 'BasicBulletType',
                speed: num(rec['speed'], 1),
                damage: num(rec['damage'], 1),
                lifetime: num(rec['lifetime'], 40),
                width: num(rec['width'], 5),
                height: num(rec['height'], 7),
                splashDamage: num(rec['splashDamage'], 0),
                splashDamageRadius: num(rec['splashDamageRadius'], 0),
                ammoMultiplier: num(rec['ammoMultiplier'], 2),
                reloadMultiplier: num(rec['reloadMultiplier'], 1),
              };
              if (typeof rec['bullet'] === 'string') data.bullet = rec['bullet'];
              if (typeof rec['status'] === 'string') data.status = resolveStatus(rec['status'], modInternalName);
              block.ammoTypes.set(item, data);
            }
          }
        }
        break;
      }
      // ---- recognized but not ported (visual/tree-only in Java) ----
      case 'research': break; // tech-tree attach (research.ts wave)
      case 'drawer': break; // DrawBlock drawer tree (renderer wave)
      case 'shownPlanets': break;
      case 'buildVisibility2': break;
      // ---- storage ----
      case 'itemCapacity2': break; // no such field; silently ignore near-miss
      case 'coreMerge': break;
      default: unknownField(result, file, field, `block '${block.name}'`); break;
    }
  }

  // Java L610-612: requirements + hidden buildVisibility ⇒ shown.
  if (hasRequirements) {
    if (requirements != null) block.requirements = requirements;
    if (category != null) block.category = category;
    if (block.buildVisibility === BuildVisibility.hidden) block.buildVisibility = BuildVisibility.shown;
  } else if (category != null) {
    block.category = category;
  }
}

/** This session's mod-registered bullets by content name — turret "ammo"
 *  references resolve against it (Java resolves via ContentParser's field
 *  lookup; the port's BulletType carries no name, so the loader keeps the
 *  map itself). Vanilla bullets are NOT name-addressable in the port. */
const modBullets = new Map<string, BasicBulletType>();

function bulletByName(name: string): BasicBulletType | null {
  return modBullets.get(name) ?? null;
}

function readBulletFields(
  bullet: BasicBulletType, label: string, mod: string, value: Record<string, unknown>, file: string, result: ContentParseResult,
): void {
  for (const [field, raw] of Object.entries(value)) {
    switch (field) {
      case 'speed': bullet.speed = num(raw, bullet.speed); break;
      case 'damage': bullet.damage = num(raw, bullet.damage); break;
      case 'lifetime': bullet.lifetime = num(raw, bullet.lifetime); break;
      case 'width': bullet.width = num(raw, bullet.width); break;
      case 'height': bullet.height = num(raw, bullet.height); break;
      case 'hitSize': bullet.hitSize = num(raw, bullet.hitSize); break;
      case 'splashDamage': bullet.splashDamage = num(raw, bullet.splashDamage); break;
      case 'splashDamageRadius': bullet.splashDamageRadius = num(raw, bullet.splashDamageRadius); break;
      case 'inaccuracy': bullet.inaccuracy = num(raw, bullet.inaccuracy); break;
      case 'drag': bullet.drag = num(raw, bullet.drag); break;
      case 'knockback': bullet.knockback = num(raw, bullet.knockback); break;
      case 'pierce': bullet.pierce = bool(raw, bullet.pierce); break;
      case 'pierceCap': bullet.pierceCap = num(raw, bullet.pierceCap); break;
      case 'hitShake': bullet.hitShake = num(raw, bullet.hitShake); break;
      case 'ammoMultiplier': bullet.ammoMultiplier = num(raw, bullet.ammoMultiplier); break;
      case 'reloadMultiplier': bullet.reloadMultiplier = num(raw, bullet.reloadMultiplier); break;
      case 'collidesAir': bullet.collidesAir = bool(raw, bullet.collidesAir); break;
      case 'collidesGround': bullet.collidesGround = bool(raw, bullet.collidesGround); break;
      case 'collidesTiles': bullet.collidesTiles = bool(raw, bullet.collidesTiles); break;
      case 'absorbable': bullet.absorbable = bool(raw, bullet.absorbable); break;
      case 'hittable': bullet.hittable = bool(raw, bullet.hittable); break;
      case 'reflectable': bullet.reflectable = bool(raw, bullet.reflectable); break;
      case 'scaleLife': bullet.scaleLife = bool(raw, bullet.scaleLife); break;
      case 'frontColor': if (typeof raw === 'string') bullet.frontColor = color(raw, bullet.frontColor); break;
      case 'backColor': if (typeof raw === 'string') bullet.backColor = color(raw, bullet.backColor); break;
      case 'sprite': if (typeof raw === 'string') bullet.sprite = raw; break;
      case 'hitEffect': if (typeof raw === 'string') bullet.hitEffect = raw; break;
      case 'despawnEffect': if (typeof raw === 'string') bullet.despawnEffect = raw; break;
      case 'shootEffect': if (typeof raw === 'string') bullet.shootEffect = raw; break;
      case 'status': {
        if (typeof raw === 'string') {
          const status = resolveStatus(raw, mod);
          if (status != null) bullet.status = status;
          else warnOnce(result, `[${file}] Unknown status '${raw}' for bullet`);
        }
        break;
      }
      case 'statusDuration': bullet.statusDuration = num(raw, bullet.statusDuration); break;
      case 'lightning': bullet.lightning = num(raw, bullet.lightning); break;
      case 'lightningDamage': bullet.lightningDamage = num(raw, bullet.lightningDamage); break;
      case 'lightningLength': bullet.lightningLength = num(raw, bullet.lightningLength); break;
      case 'type': break; // consumed by the creator
      default: unknownField(result, file, field, `bullet '${label}'`); break;
    }
  }
}

// ---------------------------------------------------------------------------
// sprite + bundle loading (browser only; headless counts and skips)
// ---------------------------------------------------------------------------

/** Java Mods.packSprites region naming (L385-411): file base name, prefixed
 *  with the mod name UNLESS the part after the first hyphen already starts
 *  with "<modname>-" (category-prefixed sprites, e.g. block-<mod>-x-full). */
export function modSpriteRegionName(modInternalName: string, fileName: string): string {
  const baseName = fileName.replace(/\.[^./]*$/, '');
  if (baseName.length === 0) return baseName;
  const hyphen = baseName.indexOf('-');
  const alreadyPrefixed = hyphen !== -1 && baseName.slice(hyphen + 1).startsWith(`${modInternalName}-`);
  return alreadyPrefixed ? baseName : `${modInternalName}-${baseName}`;
}

/**
 * Registers sprites/*.png as atlas regions (browser only — needs GL +
 * createImageBitmap; Java packs them into the main atlas in Mods.java
 * L381-423, the port keeps them as standalone textures in the same region
 * namespace). Returns the number of regions added.
 *
 * W23-G: `sprites-override/` is also processed (Java packSprites L170-175,
 * prefix=false): the region name is the FILE name unprefixed and REPLACES
 * the vanilla atlas region (regionmap.set overwrite); overriding a
 * non-existent sprite logs Java's warning (L392) instead of failing.
 */
export async function registerModSprites(modInternalName: string, archive: ZipArchive, result: ContentParseResult): Promise<number> {
  const added = await registerSpriteFolder(modInternalName, archive, 'sprites', true, result);
  result.sprites += added;
  const overrides = await registerSpriteFolder(modInternalName, archive, 'sprites-override', false, result);
  result.sprites += overrides;
  return added + overrides;
}

/** One sprite folder pass (Java packSprites(packer, sprites, mod, prefix)). */
async function registerSpriteFolder(
  modInternalName: string, archive: ZipArchive, folder: 'sprites' | 'sprites-override',
  prefix: boolean, result: ContentParseResult,
): Promise<number> {
  const sprites = archive.entriesUnder(folder);
  if (sprites.length === 0) return 0;
  // headless (bun / no GL): count only
  if (typeof createImageBitmap === 'undefined' || typeof document === 'undefined') return sprites.length;
  const atlas = Core.atlas;
  const gl = (await import('@/game/arc/graphics/batch')).Draw.batch?.gl ?? null;
  const regionmap = atlas == null ? null : (atlas as unknown as { regionmap: Map<string, unknown> }).regionmap;
  if (atlas == null || gl == null || regionmap == null) return sprites.length;
  const { Texture } = await import('@/game/arc/graphics/texture');
  const { AtlasRegion } = await import('@/game/arc/graphics/region');
  let added = 0;
  for (const sprite of sprites) {
    if (!sprite.name.toLowerCase().endsWith('.png')) continue;
    const path = sprite.name.slice(folder.length + 1);
    const baseName = path.split('/').pop()!;
    if (baseName.length === 0) continue; // Java L397-398 empty-name fix
    // Java L398: override-existence check uses the first dot segment
    // ("block-mod-x-full" → "block-mod-x-full"; "a.b" → "a")
    const dot = baseName.indexOf('.');
    const checkName = dot === -1 ? baseName : baseName.slice(0, dot);
    // Java L421-422: fullName = prefix? "<mod>-<baseName>" : baseName
    const regionName = prefix ? modSpriteRegionName(modInternalName, baseName) : baseName;
    if (!prefix && !regionmap.has(checkName)) {
      warnOnce(result, `Sprite '${checkName}' attempts to override a non-existent sprite (Java: log warn, sprite still loaded)`);
    }
    try {
      const blob = new Blob([sprite.data.slice().buffer as ArrayBuffer], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const texture = Texture.fromImage(gl.raw, bitmap, { minFilter: 'nearest', magFilter: 'nearest' });
      bitmap.close();
      const region = new AtlasRegion();
      region.name = regionName;
      region.texture = texture;
      region.packedWidth = texture.width;
      region.packedHeight = texture.height;
      region.originalWidth = texture.width;
      region.originalHeight = texture.height;
      region.width = texture.width;
      region.height = texture.height;
      if (prefix) atlas.regions.push(region);
      // overrides REPLACE the regionmap entry (sprites-override semantics);
      // prefixed sprites append (new content names)
      regionmap.set(regionName, region);
      added++;
    } catch (e) {
      warnOnce(result, `Failed to load sprite '${sprite.name}': ${e instanceof Error ? e.message : e}`);
    }
  }
  return added;
}

/**
 * Registers sounds/*.ogg|mp3|wav as playable Sound objects in the Sounds
 * registry, keyed by file base name (W23-G). Java reference: mod audio is
 * served by the mod classloader / DataAudioLoader (sounds registered by
 * file name, large files streamed — v160.8 DataAudioLoader L21-46); the
 * port decodes the whole clip with WebAudio (decodeAudioData) and mounts
 * it under Sounds[<basename>] so content JSON + scripts can resolve it by
 * name. Returns the number of sounds registered.
 */
export async function registerModSounds(archive: ZipArchive, result: ContentParseResult): Promise<number> {
  const sounds = archive.entriesUnder('sounds')
    .filter((e) => /\.(ogg|mp3|wav)$/i.test(e.name));
  if (sounds.length === 0) return 0;
  // headless (bun / no WebAudio): count only
  if (typeof OfflineAudioContext === 'undefined' && typeof AudioContext === 'undefined') {
    result.sounds += sounds.length;
    return 0;
  }
  const { Sound, Sounds } = await import('@/game/arc/audio/audio');
  let added = 0;
  for (const sound of sounds) {
    const base = sound.name.split('/').pop() ?? sound.name;
    const name = base.replace(/\.[^.]*$/, '');
    try {
      const instance = Sound.fromBytes(sound.data.slice().buffer as ArrayBuffer, name);
      Sounds[name] = instance;
      void instance.load();
      added++;
    } catch (e) {
      warnOnce(result, `Failed to register sound '${sound.name}': ${e instanceof Error ? e.message : e}`);
    }
  }
  result.sounds += added;
  return added;
}

/** Parses a .properties text into a Map (java.util.Properties subset). */
export function parsePropertiesText(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let key = '';
  let value = '';
  let mode = 0; // 0 = key, 1 = value
  let escaped = false;
  let skipLine = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (escaped) {
      if (mode === 0) key += c; else value += c;
      escaped = false;
      continue;
    }
    if (c === '\\') {
      escaped = true;
      continue;
    }
    if (c === '\n' || c === '\r') {
      if (!skipLine && (key.length > 0 || value.length > 0)) out.set(key.trim(), value.trim());
      key = ''; value = ''; mode = 0; skipLine = false;
      continue;
    }
    if (mode === 0 && (c === '#' || c === '!')) { skipLine = true; continue; }
    if (skipLine) continue;
    if (mode === 0 && (c === '=' || c === ':')) { mode = 1; continue; }
    if (mode === 0) key += c; else value += c;
  }
  if (!skipLine && (key.length > 0 || value.length > 0)) out.set(key.trim(), value.trim());
  return out;
}

/**
 * Applies mod bundle overrides (Mods.java L635-660): bundles/bundle.properties
 * + the active locale variant add/override bundle keys. Vanilla keys CAN be
 * overridden (Java putAll over the parent bundle chain).
 */
export function applyModBundles(archive: ZipArchive, result: ContentParseResult): number {
  let applied = 0;
  const locale = bundle.getLocale();
  const candidates = locale !== 'en' && locale.length > 0
    ? [`bundles/bundle_${locale}.properties`, 'bundles/bundle.properties']
    : ['bundles/bundle.properties'];
  for (const name of candidates) {
    const text = archive.text(name);
    if (text == null) continue;
    for (const [key, value] of parsePropertiesText(text)) {
      if (!bundle.has(key) || bundle.get(key) !== value) {
        bundle.properties.set(key, value);
        applied++;
      }
    }
  }
  result.bundleKeys += applied;
  return applied;
}

// ---------------------------------------------------------------------------
// main entry: parseModContent
// ---------------------------------------------------------------------------

interface DeferredRead {
  run: () => void;
}

/** content/ folders this loader registers (Java ContentType order subset). */
const CONTENT_FOLDERS: ReadonlyArray<{ type: ContentType; folder: string; kind: 'item' | 'block' | 'bullet' | 'liquid' }> = [
  { type: ContentType.item, folder: 'items', kind: 'item' },
  { type: ContentType.block, folder: 'blocks', kind: 'block' },
  { type: ContentType.bullet, folder: 'bullets', kind: 'bullet' },
  { type: ContentType.liquid, folder: 'liquids', kind: 'liquid' },
];

/** content folders recognized but skipped (counted for the report). */
const SKIPPED_FOLDERS = ['units', 'weathers', 'planets', 'planets?', 'statuses', 'effects', 'sectors', 'teams', 'loadouts'];

/**
 * Parses + registers every content/ entry of one mod (Java Mods#loadContent
 * L865-928 + ContentParser.parse L1024-1054). Errors are per-file (Java
 * markError L1062-1072) — a bad entry never aborts the mod.
 */
export function parseModContent(modInternalName: string, archive: ZipArchive): ContentParseResult {
  const result = emptyParseResult();

  // scripts inventory (executed by the P1 script runner, index.ts)
  for (const entry of archive.entriesUnder('scripts')) {
    if (entry.name.toLowerCase().endsWith('.js')) result.scripts.push(entry.name);
  }

  // skipped content folders (out of scope — counted only)
  for (const folder of SKIPPED_FOLDERS) {
    const entries = archive.entriesUnder(`content/${folder}`);
    if (entries.length > 0) result.skipped[folder] = entries.length;
  }

  // ---- create pass (Java parse(): create + register everything) ----
  const deferred: DeferredRead[] = [];
  const initBlocks: Block[] = [];
  const initLiquids: Liquid[] = [];

  for (const { type, folder, kind } of CONTENT_FOLDERS) {
    const entries = archive.entriesUnder(`content/${folder}`)
      .filter((e) => /\.(json|hjson)$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name)); // Java LoadRun sort L856-862

    for (const entry of entries) {
      const fileName = entry.name.split('/').pop()!;
      const contentName = fileName.replace(/\.(json|hjson)$/i, '');
      const file = `${folder}/${fileName}`;
      let value: Record<string, unknown>;
      try {
        value = parseModJson(new TextDecoder().decode(entry.data));
      } catch (e) {
        result.errors.push({ file, error: e instanceof Error ? e.message : String(e) });
        continue;
      }

      try {
        switch (kind) {
          case 'item': {
            // Java parser() helper L923-937: vanilla patch or prefixed create.
            const existing = content.getByName<Item>(ContentType.item, contentName);
            const patching = existing != null;
            const item = existing ?? content.handle(new Item(`${modInternalName}-${contentName}`));
            if (patching) result.patched.push(`item:${contentName}`);
            else result.items++;
            readBundleFields('item', item.name, value, result);
            deferred.push({ run: () => readItemFields(item, value, file, result) });
            break;
          }
          case 'liquid': {
            const existing = content.getByName<Liquid>(ContentType.liquid, contentName);
            const patching = existing != null;
            let liquid: Liquid;
            if (patching) {
              liquid = existing;
            } else {
              const typeName = typeof value['type'] === 'string' ? value['type'] : null;
              liquid = typeName === 'CellLiquid' ? new CellLiquid(`${modInternalName}-${contentName}`) : new Liquid(`${modInternalName}-${contentName}`);
              liquid = content.handle(liquid);
            }
            if (patching) result.patched.push(`liquid:${contentName}`);
            else result.liquids++;
            delete value['type']; // Java L711
            readBundleFields('liquid', liquid.name, value, result);
            deferred.push({ run: () => { readLiquidFields(liquid, modInternalName, value, file, result); } });
            initLiquids.push(liquid);
            break;
          }
          case 'block': {
            const existing = content.getByName<Block>(ContentType.block, contentName);
            const patching = existing != null && !('type' in value);
            // Java L584-593: a patch that re-declares "type" is a NEW block.
            let block: Block;
            let typeName = 'Block';
            if (patching) {
              block = existing!;
              result.patched.push(`block:${contentName}`);
            } else {
              typeName = typeof value['type'] === 'string' ? value['type'] : 'Block';
              const ctor = BLOCK_TYPES[typeName];
              if (ctor === undefined) {
                warnOnce(result, `[${file}] Unknown block type '${typeName}' — using base Block (Java: class resolution)`);
                typeName = 'Block';
              } else {
                typeName = ctor === Block ? 'Block' : typeName;
              }
              block = content.handle(new (BLOCK_TYPES[typeName] ?? Block)(`${modInternalName}-${contentName}`));
              result.blocks++;
              initBlocks.push(block);
            }
            readBundleFields('block', block.name, value, result);
            const blockType = typeName;
            const isPatch = patching;
            deferred.push({
              run: () => {
                readBlockFields(block, blockType, modInternalName, value, file, result);
                if (!isPatch) attachBehavior(blockType, block);
              },
            });
            // Java: ContentLoader.init() runs for ALL content after mods —
            // patched vanilla blocks re-derive stats with the modded fields.
            initBlocks.push(block);
            break;
          }
          case 'bullet': {
            const typeName = typeof value['type'] === 'string' ? value['type'] : 'BasicBulletType';
            const ctor = BULLET_TYPES[typeName] ?? BasicBulletType;
            if (!(typeName in BULLET_TYPES)) {
              warnOnce(result, `[${file}] Unknown bullet type '${typeName}' — using BasicBulletType`);
            }
            // BulletType ctor self-registers (bullets.ts L664)
            const bullet = new ctor();
            delete value['type'];
            result.bullets++;
            const bulletName = `${modInternalName}-${contentName}`;
            modBullets.set(bulletName, bullet);
            deferred.push({ run: () => readBulletFields(bullet, bulletName, modInternalName, value, file, result) });
            break;
          }
        }
      } catch (e) {
        result.errors.push({ file, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  // ---- read pass (Java finishParsing L1006-1014) ----
  for (const read of deferred) {
    try {
      read.run();
    } catch (e) {
      result.errors.push({ file: '(fields)', error: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---- init pass (Java ContentLoader init; apply.ts L845-847 for blocks) ----
  for (const liquid of initLiquids) liquid.init();
  for (const block of initBlocks) {
    try {
      block.init();
    } catch (e) {
      result.errors.push({ file: `block:${block.name}`, error: `init failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  return result;
}
