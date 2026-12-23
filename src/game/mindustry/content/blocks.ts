/**
 * Block content registry — port of mindustry.content.Blocks (v159.7).
 *
 * REGISTRATION ORDER IS SAVE-CRITICAL: content ids are positional and saved
 * in maps/saves. Every entry from Blocks.java load() is registered here in
 * EXACT Java order: 425 named blocks + 16 ConstructBlocks (build1..build16)
 * + 5 legacy blocks = 446 total. The declared-but-never-assigned Java field
 * `shieldBreaker` is kept as null (matches Java, where it stays null).
 *
 * Field stats are applied via def() closures mirroring the Java
 * anonymous-class bodies. Generic family stat carriers live in blocks-def.ts;
 * behavior (Buildings) is attached by the world/blocks wave (W3-N) via
 * `block.buildType` assignment (see world/block.ts: newBuilding()).
 *
 * Java-only visual metadata (DrawBlock drawer trees, RegionParts, bullet
 * colors, ambient sound loops are kept as names) is not ported here.
 */
import { BuildVisibility, CacheLayer, BlockFlag, BlockGroup, createAirBlock, Env } from '../world/block';
import { ContentType, content } from '../core/content';
import { ItemStack } from '../type/types';
import { Color } from '../../arc/graphics/color';
import { Items } from './items';
import { Liquids } from './liquids';
import { StatusEffects } from './statuses';
import {
  AcceleratorBlock,
  AmmoData,
  ArmoredConduitBlock,
  ArmoredConveyorBlock,
  AttributeCrafter,
  AssemblerUnitPlan,
  AutoDoorBlock,
  BaseShieldBlock,
  BaseTurretBlock,
  BatteryBlock,
  BeamDrillBlock,
  BeamNodeBlock,
  Block,
  BufferedItemBridgeBlock,
  BurstDrillBlock,
  CanvasBlockDef,
  Category,
  CharacterOverlayBlock,
  CliffBlock,
  ColoredFloorBlock,
  ColoredWallBlock,
  ConsumeCoolantDef,
  ConsumeGeneratorBlock,
  ConsumeItemExplodeDef,
  ConsumeItemFilterDef,
  ConsumeItemFlammable,
  ConsumeItemRadioactive,
  ConsumeLiquid,
  ConsumeLiquidFilterDef,
  ConsumeLiquidsDef,
  ConstructorBlockDef,
  ConstructBlockDef,
  ContinuousLiquidTurretBlock,
  ContinuousTurretBlock,
  ConveyorBlock,
  CoreBlockDef,
  DirectionLiquidBridgeBlock,
  DirectionalUnloaderBlock,
  DoorBlock,
  DuctBlock,
  DuctBridgeBlock,
  DuctRouterBlock,
  EmptyFloorBlock,
  FloorBlock,
  FrackerBlock,
  ForceProjectorBlock,
  GenericCrafter,
  GenericDrill,
  HeaterGeneratorBlock,
  HeatConductorBlock,
  HeatCrafter,
  HeatProducerBlock,
  ImpactReactorBlock,
  IncineratorBlock,
  ItemBridgeBlock,
  ItemIncineratorBlock,
  ItemSourceBlock,
  ItemTurretBlock,
  ItemVoidBlock,
  JunctionBlock,
  LaserTurretBlock,
  LaunchPadBlock,
  LandingPadBlock,
  LegacyCommandCenterBlock,
  LegacyMechPadBlock,
  LegacyUnitFactoryBlock,
  LightBlockDef,
  LiquidBridgeBlock,
  LiquidJunctionBlock,
  LiquidRouterBlock,
  LiquidSourceBlock,
  LiquidStack,
  LiquidTurretBlock,
  LiquidVoidBlock,
  LogicBlockDef,
  LogicDisplayBlock,
  LongPowerNodeBlock,
  MassDriverBlock,
  MendProjectorBlock,
  MemoryBlockDef,
  MessageBlockDef,
  NuclearReactorBlock,
  OreBlock,
  OverflowDuctBlock,
  OverflowGateBlock,
  OverdriveProjectorBlock,
  OverlayFloorBlock,
  PayloadConveyorBlock,
  PayloadDeconstructorBlock,
  PayloadLoaderBlock,
  PayloadMassDriverBlock,
  PayloadRouterBlock,
  PayloadSourceBlock,
  PayloadUnloaderBlock,
  PayloadVoidBlock,
  PointDefenseTurretBlock,
  PowerDiodeBlock,
  PowerNodeBlock,
  PowerSourceBlock,
  PowerTurretBlock,
  PowerVoidBlock,
  PropBlock,
  PumpBlock,
  RadarBlock,
  RegenProjectorBlock,
  ReconstructorBlock,
  RepairTowerBlock,
  RepairTurretBlock,
  RouterBlock,
  SeaBushBlock,
  RuneOverlayBlock,
  SeparatorBlock,
  SeaweedBlock,
  ShallowLiquidBlock,
  ShootPatternData,
  ShieldWallBlock,
  ShockMineBlock,
  ShockwaveTowerBlock,
  SolidPumpBlock,
  SorterBlock,
  SolarGeneratorBlock,
  SpawnBlockDef,
  StackConveyorBlock,
  StackRouterBlock,
  StaticPropBlock,
  StaticTreeBlock,
  StaticWallBlock,
  SteamVentBlock,
  StorageBlock,
  SwitchBlockDef,
  TallBlockDef,
  TargetDummyBlock,
  ThermalGeneratorBlock,
  ThrusterBlock,
  TileableLogicDisplayBlock,
  TractorBeamTurretBlock,
  TreeBlockDef,
  TurretBlock,
  UnitAssemblerBlock,
  UnitAssemblerModuleBlock,
  UnitCargoLoaderBlock,
  UnitCargoUnloadPointBlock,
  UnitFactoryBlock,
  UnitPlan,
  UnloaderBlock,
  VariableReactorBlock,
  WallBlock,
  WallCrafterBlock,
  ConduitBlock,
  PayloadStack,
  RemoveWallBlock,
  RemoveOreBlock,
  BuildTurretBlock,
  def,
} from './blocks-def';
// W10-C1: defense block behaviors (buildType wiring in the defense rows below)
import {
  BaseShieldBuild,
  BuildTurretBuild,
  ForceProjectorBuild,
  PointDefenseTurretBuild,
  RadarBuild,
  ShockwaveTowerBuild,
} from '../world/blocks/defense';
// W10-B1: heat block behaviors (buildType wiring in the heat rows below;
// pinHeatBuild() keeps the factory alive through apply.ts's later attach() calls)
import {
  HeatConductorBuild,
  HeatCrafterBuild,
  HeatProducerBuild,
  HeatTurretBuild,
  HeaterGeneratorBuild,
  VariableReactorBuild,
  pinHeatBuild,
} from '../world/blocks/heat';
// W10-D3: DrawBlock drawer chains (Java world/draw/* — attachDrawer() pins the
// buildType the same way pinHeatBuild does, and the drawer chain replaces the
// behavior draw exactly like Java GenericCrafterBuild.draw(){ drawer.draw(this); })
import {
  DrawArcSmelt,
  DrawBubbles,
  DrawCells,
  DrawCircles,
  DrawCrucibleFlame,
  DrawCultivator,
  DrawFade,
  DrawGlowRegion,
  DrawHeatRegion,
  DrawLiquidRegion,
  DrawLiquidTile,
  DrawMultiWeave,
  DrawParticles,
  DrawPistons,
  DrawPulseShape,
  DrawShape,
  DrawSoftParticles,
  DrawSpikes,
  DrawWarmupRegion,
  DrawWeave,
  Interp,
  attachDrawer,
  dr,
  fluxReactorFlash,
  tweak,
  type DrawBlockLike,
} from '../world/blocks/drawers';
import { Layer } from '../graphics/layer';
// W10-B3: erekir power/transport behaviors (buildType wiring in the power/
// distribution rows below)
import { ImpactReactorBuild, PowerDiodeBuild } from '../world/blocks/power2';
import { MassDriverBuild, StackConveyorBuild, StackRouterBuild } from '../world/blocks/transport2';
// W10-B2: payload block behaviors (buildType wiring in the payload rows below)
import {
  PayloadConveyorBuild,
  PayloadDeconstructorBuild,
  PayloadRouterBuild,
  PayloadSourceBuild,
  PayloadVoidBuild,
  payloadRouterConfig,
  payloadRouterConfigClear,
  payloadSourceConfigBlock,
  payloadSourceConfigClear,
  payloadSourceConfigUnit,
} from '../world/blocks/payloads';
import { Point2 } from '../world/tile';
// W11-A1: ConstructBlock build sites (build1..16 behavior wiring in load() below)
import { initConstructBlocks } from '../world/blocks/buildblock';
// W20-A7: campaign launch block behaviors (buildType + init wiring in the
// campaign rows below — LaunchPad/LandingPad/Accelerator.java ports)
import {
  AcceleratorBuild,
  LandingPadBuild,
  LaunchPadBuild,
  initAccelerator,
  initLandingPad,
} from '../world/blocks/launch';

export const Blocks = {
  // =========================================================================
  // Java field declarations (Blocks.java lines 44-186, same order).
  // =========================================================================
  //environment
  air: null as unknown as Block,
  spawn: null as unknown as SpawnBlockDef,
  removeWall: null as unknown as Block,
  removeOre: null as unknown as OreBlock,
  cliff: null as unknown as CliffBlock,
  deepwater: null as unknown as FloorBlock,
  water: null as unknown as FloorBlock,
  taintedWater: null as unknown as FloorBlock,
  deepTaintedWater: null as unknown as FloorBlock,
  tar: null as unknown as FloorBlock,
  slag: null as unknown as FloorBlock,
  cryofluid: null as unknown as FloorBlock,
  stone: null as unknown as FloorBlock,
  craters: null as unknown as FloorBlock,
  charr: null as unknown as FloorBlock,
  sand: null as unknown as FloorBlock,
  darksand: null as unknown as FloorBlock,
  dirt: null as unknown as FloorBlock,
  mud: null as unknown as FloorBlock,
  ice: null as unknown as FloorBlock,
  snow: null as unknown as FloorBlock,
  darksandTaintedWater: null as unknown as ShallowLiquidBlock,
  space: null as unknown as FloorBlock,
  empty: null as unknown as EmptyFloorBlock,
  dacite: null as unknown as FloorBlock,
  rhyolite: null as unknown as FloorBlock,
  rhyoliteCrater: null as unknown as FloorBlock,
  roughRhyolite: null as unknown as FloorBlock,
  regolith: null as unknown as FloorBlock,
  yellowStone: null as unknown as FloorBlock,
  redIce: null as unknown as FloorBlock,
  redStone: null as unknown as FloorBlock,
  denseRedStone: null as unknown as FloorBlock,
  arkyciteFloor: null as unknown as FloorBlock,
  arkyicStone: null as unknown as FloorBlock,
  redmat: null as unknown as FloorBlock,
  bluemat: null as unknown as FloorBlock,
  stoneWall: null as unknown as StaticWallBlock,
  dirtWall: null as unknown as StaticWallBlock,
  sporeWall: null as unknown as StaticWallBlock,
  iceWall: null as unknown as StaticWallBlock,
  daciteWall: null as unknown as StaticWallBlock,
  sporePine: null as unknown as StaticTreeBlock,
  snowPine: null as unknown as StaticTreeBlock,
  pine: null as unknown as StaticTreeBlock,
  shrubs: null as unknown as StaticWallBlock,
  whiteTree: null as unknown as TreeBlockDef,
  whiteTreeDead: null as unknown as TreeBlockDef,
  sporeCluster: null as unknown as PropBlock,
  redweed: null as unknown as SeaweedBlock,
  purbush: null as unknown as SeaBushBlock,
  yellowCoral: null as unknown as SeaBushBlock,
  rhyoliteVent: null as unknown as SteamVentBlock,
  carbonVent: null as unknown as SteamVentBlock,
  arkyicVent: null as unknown as SteamVentBlock,
  yellowStoneVent: null as unknown as SteamVentBlock,
  redStoneVent: null as unknown as SteamVentBlock,
  crystallineVent: null as unknown as SteamVentBlock,
  stoneVent: null as unknown as SteamVentBlock,
  basaltVent: null as unknown as SteamVentBlock,
  regolithWall: null as unknown as StaticWallBlock,
  yellowStoneWall: null as unknown as StaticWallBlock,
  rhyoliteWall: null as unknown as StaticWallBlock,
  carbonWall: null as unknown as StaticWallBlock,
  redIceWall: null as unknown as StaticWallBlock,
  ferricStoneWall: null as unknown as StaticWallBlock,
  beryllicStoneWall: null as unknown as StaticWallBlock,
  arkyicWall: null as unknown as StaticWallBlock,
  crystallineStoneWall: null as unknown as StaticWallBlock,
  redStoneWall: null as unknown as StaticWallBlock,
  redDiamondWall: null as unknown as StaticTreeBlock,
  ferricStone: null as unknown as FloorBlock,
  ferricCraters: null as unknown as FloorBlock,
  carbonStone: null as unknown as FloorBlock,
  beryllicStone: null as unknown as FloorBlock,
  crystallineStone: null as unknown as FloorBlock,
  crystalFloor: null as unknown as FloorBlock,
  yellowStonePlates: null as unknown as FloorBlock,
  iceSnow: null as unknown as FloorBlock,
  sandWater: null as unknown as ShallowLiquidBlock,
  darksandWater: null as unknown as ShallowLiquidBlock,
  duneWall: null as unknown as StaticWallBlock,
  sandWall: null as unknown as StaticWallBlock,
  moss: null as unknown as FloorBlock,
  sporeMoss: null as unknown as FloorBlock,
  shale: null as unknown as FloorBlock,
  shaleWall: null as unknown as StaticWallBlock,
  grass: null as unknown as FloorBlock,
  salt: null as unknown as FloorBlock,
  coreZone: null as unknown as FloorBlock,
  //boulders
  shaleBoulder: null as unknown as StaticPropBlock,
  sandBoulder: null as unknown as StaticPropBlock,
  daciteBoulder: null as unknown as StaticPropBlock,
  boulder: null as unknown as StaticPropBlock,
  snowBoulder: null as unknown as StaticPropBlock,
  basaltBoulder: null as unknown as StaticPropBlock,
  carbonBoulder: null as unknown as StaticPropBlock,
  ferricBoulder: null as unknown as StaticPropBlock,
  beryllicBoulder: null as unknown as StaticPropBlock,
  yellowStoneBoulder: null as unknown as StaticPropBlock,
  arkyicBoulder: null as unknown as PropBlock,
  crystalCluster: null as unknown as TallBlockDef,
  vibrantCrystalCluster: null as unknown as TallBlockDef,
  crystalBlocks: null as unknown as TallBlockDef,
  crystalOrbs: null as unknown as TallBlockDef,
  crystallineBoulder: null as unknown as StaticPropBlock,
  redIceBoulder: null as unknown as StaticPropBlock,
  rhyoliteBoulder: null as unknown as StaticPropBlock,
  redStoneBoulder: null as unknown as StaticPropBlock,
  metalFloor: null as unknown as FloorBlock,
  metalFloorDamaged: null as unknown as FloorBlock,
  metalFloor2: null as unknown as FloorBlock,
  metalFloor3: null as unknown as FloorBlock,
  metalFloor4: null as unknown as FloorBlock,
  metalFloor5: null as unknown as FloorBlock,
  basalt: null as unknown as FloorBlock,
  magmarock: null as unknown as FloorBlock,
  hotrock: null as unknown as FloorBlock,
  snowWall: null as unknown as StaticWallBlock,
  saltWall: null as unknown as StaticWallBlock,
  //old metal floors
  darkPanel1: null as unknown as FloorBlock,
  darkPanel2: null as unknown as FloorBlock,
  darkPanel3: null as unknown as FloorBlock,
  darkPanel4: null as unknown as FloorBlock,
  darkPanel5: null as unknown as FloorBlock,
  darkPanel6: null as unknown as FloorBlock,
  darkMetal: null as unknown as StaticWallBlock,
  //new metal floors
  metalTiles1: null as unknown as FloorBlock,
  metalTiles2: null as unknown as FloorBlock,
  metalTiles3: null as unknown as FloorBlock,
  metalTiles4: null as unknown as FloorBlock,
  metalTiles5: null as unknown as FloorBlock,
  metalTiles6: null as unknown as FloorBlock,
  metalTiles7: null as unknown as FloorBlock,
  metalTiles8: null as unknown as FloorBlock,
  metalTiles9: null as unknown as FloorBlock,
  metalTiles10: null as unknown as FloorBlock,
  metalTiles11: null as unknown as FloorBlock,
  metalTiles12: null as unknown as FloorBlock,
  metalTiles13: null as unknown as FloorBlock,
  //new metal walls
  metalWall1: null as unknown as StaticWallBlock,
  metalWall2: null as unknown as StaticWallBlock,
  metalWall3: null as unknown as StaticWallBlock,
  //colored
  coloredFloor: null as unknown as ColoredFloorBlock,
  coloredWall: null as unknown as ColoredWallBlock,
  characterOverlayGray: null as unknown as CharacterOverlayBlock,
  characterOverlayWhite: null as unknown as CharacterOverlayBlock,
  runeOverlay: null as unknown as RuneOverlayBlock,
  cruxRuneOverlay: null as unknown as RuneOverlayBlock,
  pebbles: null as unknown as OverlayFloorBlock,
  tendrils: null as unknown as OverlayFloorBlock,
  //ores
  oreCopper: null as unknown as OreBlock,
  oreLead: null as unknown as OreBlock,
  oreScrap: null as unknown as OreBlock,
  oreCoal: null as unknown as OreBlock,
  oreTitanium: null as unknown as OreBlock,
  oreThorium: null as unknown as OreBlock,
  oreBeryllium: null as unknown as OreBlock,
  oreTungsten: null as unknown as OreBlock,
  oreCrystalThorium: null as unknown as OreBlock,
  wallOreThorium: null as unknown as OreBlock,
  //wall ores
  wallOreBeryllium: null as unknown as OreBlock,
  graphiticWall: null as unknown as StaticWallBlock,
  wallOreGraphite: null as unknown as OreBlock,
  wallOreTungsten: null as unknown as OreBlock,
  //crafting
  siliconSmelter: null as unknown as GenericCrafter,
  siliconCrucible: null as unknown as AttributeCrafter,
  kiln: null as unknown as GenericCrafter,
  graphitePress: null as unknown as GenericCrafter,
  plastaniumCompressor: null as unknown as GenericCrafter,
  multiPress: null as unknown as GenericCrafter,
  phaseWeaver: null as unknown as GenericCrafter,
  surgeSmelter: null as unknown as GenericCrafter,
  pyratiteMixer: null as unknown as GenericCrafter,
  blastMixer: null as unknown as GenericCrafter,
  cryofluidMixer: null as unknown as GenericCrafter,
  melter: null as unknown as GenericCrafter,
  separator: null as unknown as SeparatorBlock,
  disassembler: null as unknown as SeparatorBlock,
  sporePress: null as unknown as GenericCrafter,
  pulverizer: null as unknown as GenericCrafter,
  incinerator: null as unknown as IncineratorBlock,
  coalCentrifuge: null as unknown as GenericCrafter,
  //crafting - erekir
  siliconArcFurnace: null as unknown as GenericCrafter,
  electrolyzer: null as unknown as GenericCrafter,
  oxidationChamber: null as unknown as HeatProducerBlock,
  atmosphericConcentrator: null as unknown as HeatCrafter,
  electricHeater: null as unknown as HeatProducerBlock,
  slagHeater: null as unknown as HeatProducerBlock,
  phaseHeater: null as unknown as HeatProducerBlock,
  heatRedirector: null as unknown as HeatConductorBlock,
  smallHeatRedirector: null as unknown as HeatConductorBlock,
  heatRouter: null as unknown as HeatConductorBlock,
  slagIncinerator: null as unknown as ItemIncineratorBlock,
  carbideCrucible: null as unknown as HeatCrafter,
  slagCentrifuge: null as unknown as GenericCrafter,
  surgeCrucible: null as unknown as HeatCrafter,
  cyanogenSynthesizer: null as unknown as HeatCrafter,
  phaseSynthesizer: null as unknown as HeatCrafter,
  heatReactor: null as unknown as HeatProducerBlock,
  //sandbox
  powerSource: null as unknown as PowerSourceBlock,
  powerVoid: null as unknown as PowerVoidBlock,
  itemSource: null as unknown as ItemSourceBlock,
  itemVoid: null as unknown as ItemVoidBlock,
  liquidSource: null as unknown as LiquidSourceBlock,
  liquidVoid: null as unknown as LiquidVoidBlock,
  payloadSource: null as unknown as PayloadSourceBlock,
  payloadVoid: null as unknown as PayloadVoidBlock,
  illuminator: null as unknown as LightBlockDef,
  heatSource: null as unknown as HeatProducerBlock,
  //walls
  copperWall: null as unknown as WallBlock,
  copperWallLarge: null as unknown as WallBlock,
  titaniumWall: null as unknown as WallBlock,
  titaniumWallLarge: null as unknown as WallBlock,
  plastaniumWall: null as unknown as WallBlock,
  plastaniumWallLarge: null as unknown as WallBlock,
  thoriumWall: null as unknown as WallBlock,
  thoriumWallLarge: null as unknown as WallBlock,
  door: null as unknown as DoorBlock,
  doorLarge: null as unknown as DoorBlock,
  phaseWall: null as unknown as WallBlock,
  phaseWallLarge: null as unknown as WallBlock,
  surgeWall: null as unknown as WallBlock,
  surgeWallLarge: null as unknown as WallBlock,
  scrapWall: null as unknown as WallBlock,
  scrapWallLarge: null as unknown as WallBlock,
  scrapWallHuge: null as unknown as WallBlock,
  scrapWallGigantic: null as unknown as WallBlock,
  thruster: null as unknown as ThrusterBlock,
  //walls - erekir
  berylliumWall: null as unknown as WallBlock,
  berylliumWallLarge: null as unknown as WallBlock,
  tungstenWall: null as unknown as WallBlock,
  tungstenWallLarge: null as unknown as WallBlock,
  blastDoor: null as unknown as AutoDoorBlock,
  reinforcedSurgeWall: null as unknown as WallBlock,
  reinforcedSurgeWallLarge: null as unknown as WallBlock,
  carbideWall: null as unknown as WallBlock,
  carbideWallLarge: null as unknown as WallBlock,
  shieldedWall: null as unknown as ShieldWallBlock,
  //defense
  mender: null as unknown as MendProjectorBlock,
  mendProjector: null as unknown as MendProjectorBlock,
  overdriveProjector: null as unknown as OverdriveProjectorBlock,
  overdriveDome: null as unknown as OverdriveProjectorBlock,
  forceProjector: null as unknown as ForceProjectorBlock,
  shockMine: null as unknown as ShockMineBlock,
  // Java v160.8: new sandbox target-dummy block (Blocks.java L108 declaration,
  // instantiated at the END of load() — L6806 — so its content id comes after
  // the sandbox source blocks; see the targetDummy row below).
  targetDummy: null as unknown as TargetDummyBlock,
  //defense - erekir
  radar: null as unknown as RadarBlock,
  buildTower: null as unknown as BuildTurretBlock,
  regenProjector: null as unknown as RegenProjectorBlock,
  shockwaveTower: null as unknown as ShockwaveTowerBlock,
  //campaign only
  shieldProjector: null as unknown as BaseShieldBlock,
  largeShieldProjector: null as unknown as BaseShieldBlock,
  shieldBreaker: null as unknown as Block, // declared but never assigned in Java (stays null)
  //transport
  conveyor: null as unknown as ConveyorBlock,
  titaniumConveyor: null as unknown as ConveyorBlock,
  plastaniumConveyor: null as unknown as StackConveyorBlock,
  armoredConveyor: null as unknown as ArmoredConveyorBlock,
  distributor: null as unknown as RouterBlock,
  junction: null as unknown as JunctionBlock,
  itemBridge: null as unknown as BufferedItemBridgeBlock,
  phaseConveyor: null as unknown as ItemBridgeBlock,
  sorter: null as unknown as SorterBlock,
  invertedSorter: null as unknown as SorterBlock,
  router: null as unknown as RouterBlock,
  overflowGate: null as unknown as OverflowGateBlock,
  underflowGate: null as unknown as OverflowGateBlock,
  unloader: null as unknown as UnloaderBlock,
  massDriver: null as unknown as MassDriverBlock,
  //transport - alternate
  duct: null as unknown as DuctBlock,
  armoredDuct: null as unknown as DuctBlock,
  ductRouter: null as unknown as DuctRouterBlock,
  overflowDuct: null as unknown as OverflowDuctBlock,
  underflowDuct: null as unknown as OverflowDuctBlock,
  ductBridge: null as unknown as DuctBridgeBlock,
  ductUnloader: null as unknown as DirectionalUnloaderBlock,
  surgeConveyor: null as unknown as StackConveyorBlock,
  surgeRouter: null as unknown as StackRouterBlock,
  unitCargoLoader: null as unknown as UnitCargoLoaderBlock,
  unitCargoUnloadPoint: null as unknown as UnitCargoUnloadPointBlock,
  //liquid
  mechanicalPump: null as unknown as PumpBlock,
  rotaryPump: null as unknown as PumpBlock,
  impulsePump: null as unknown as PumpBlock,
  conduit: null as unknown as ConduitBlock,
  pulseConduit: null as unknown as ConduitBlock,
  platedConduit: null as unknown as ArmoredConduitBlock,
  liquidRouter: null as unknown as LiquidRouterBlock,
  liquidContainer: null as unknown as LiquidRouterBlock,
  liquidTank: null as unknown as LiquidRouterBlock,
  liquidJunction: null as unknown as LiquidJunctionBlock,
  bridgeConduit: null as unknown as LiquidBridgeBlock,
  phaseConduit: null as unknown as LiquidBridgeBlock,
  //liquid - reinforced
  reinforcedPump: null as unknown as PumpBlock,
  reinforcedConduit: null as unknown as ArmoredConduitBlock,
  reinforcedLiquidJunction: null as unknown as LiquidJunctionBlock,
  reinforcedBridgeConduit: null as unknown as DirectionLiquidBridgeBlock,
  reinforcedLiquidRouter: null as unknown as LiquidRouterBlock,
  reinforcedLiquidContainer: null as unknown as LiquidRouterBlock,
  reinforcedLiquidTank: null as unknown as LiquidRouterBlock,
  //power
  combustionGenerator: null as unknown as ConsumeGeneratorBlock,
  thermalGenerator: null as unknown as ThermalGeneratorBlock,
  steamGenerator: null as unknown as ConsumeGeneratorBlock,
  differentialGenerator: null as unknown as ConsumeGeneratorBlock,
  rtgGenerator: null as unknown as ConsumeGeneratorBlock,
  solarPanel: null as unknown as SolarGeneratorBlock,
  largeSolarPanel: null as unknown as SolarGeneratorBlock,
  thoriumReactor: null as unknown as NuclearReactorBlock,
  impactReactor: null as unknown as ImpactReactorBlock,
  battery: null as unknown as BatteryBlock,
  batteryLarge: null as unknown as BatteryBlock,
  powerNode: null as unknown as PowerNodeBlock,
  powerNodeLarge: null as unknown as PowerNodeBlock,
  surgeTower: null as unknown as PowerNodeBlock,
  diode: null as unknown as PowerDiodeBlock,
  //power - erekir
  turbineCondenser: null as unknown as ThermalGeneratorBlock,
  ventCondenser: null as unknown as AttributeCrafter,
  chemicalCombustionChamber: null as unknown as ConsumeGeneratorBlock,
  pyrolysisGenerator: null as unknown as ConsumeGeneratorBlock,
  fluxReactor: null as unknown as VariableReactorBlock,
  neoplasiaReactor: null as unknown as HeaterGeneratorBlock,
  beamNode: null as unknown as BeamNodeBlock,
  beamTower: null as unknown as BeamNodeBlock,
  beamLink: null as unknown as LongPowerNodeBlock,
  //production
  mechanicalDrill: null as unknown as GenericDrill,
  pneumaticDrill: null as unknown as GenericDrill,
  laserDrill: null as unknown as GenericDrill,
  blastDrill: null as unknown as GenericDrill,
  waterExtractor: null as unknown as SolidPumpBlock,
  oilExtractor: null as unknown as FrackerBlock,
  cultivator: null as unknown as AttributeCrafter,
  cliffCrusher: null as unknown as WallCrafterBlock,
  largeCliffCrusher: null as unknown as WallCrafterBlock,
  plasmaBore: null as unknown as BeamDrillBlock,
  largePlasmaBore: null as unknown as BeamDrillBlock,
  impactDrill: null as unknown as BurstDrillBlock,
  eruptionDrill: null as unknown as BurstDrillBlock,
  //storage
  coreShard: null as unknown as CoreBlockDef,
  coreFoundation: null as unknown as CoreBlockDef,
  coreNucleus: null as unknown as CoreBlockDef,
  vault: null as unknown as StorageBlock,
  container: null as unknown as StorageBlock,
  //storage - erekir
  coreBastion: null as unknown as CoreBlockDef,
  coreCitadel: null as unknown as CoreBlockDef,
  coreAcropolis: null as unknown as CoreBlockDef,
  reinforcedContainer: null as unknown as StorageBlock,
  reinforcedVault: null as unknown as StorageBlock,
  //turrets
  duo: null as unknown as ItemTurretBlock,
  scatter: null as unknown as ItemTurretBlock,
  scorch: null as unknown as ItemTurretBlock,
  hail: null as unknown as ItemTurretBlock,
  arc: null as unknown as PowerTurretBlock,
  wave: null as unknown as LiquidTurretBlock,
  lancer: null as unknown as PowerTurretBlock,
  swarmer: null as unknown as ItemTurretBlock,
  salvo: null as unknown as ItemTurretBlock,
  fuse: null as unknown as ItemTurretBlock,
  ripple: null as unknown as ItemTurretBlock,
  cyclone: null as unknown as ItemTurretBlock,
  foreshadow: null as unknown as ItemTurretBlock,
  spectre: null as unknown as ItemTurretBlock,
  meltdown: null as unknown as LaserTurretBlock,
  segment: null as unknown as PointDefenseTurretBlock,
  parallax: null as unknown as TractorBeamTurretBlock,
  tsunami: null as unknown as LiquidTurretBlock,
  //turrets - erekir
  breach: null as unknown as ItemTurretBlock,
  diffuse: null as unknown as ItemTurretBlock,
  sublimate: null as unknown as ContinuousLiquidTurretBlock,
  titan: null as unknown as ItemTurretBlock,
  disperse: null as unknown as ItemTurretBlock,
  afflict: null as unknown as PowerTurretBlock,
  lustre: null as unknown as ContinuousTurretBlock,
  scathe: null as unknown as ItemTurretBlock,
  smite: null as unknown as ItemTurretBlock,
  malign: null as unknown as PowerTurretBlock,
  //units
  groundFactory: null as unknown as UnitFactoryBlock,
  airFactory: null as unknown as UnitFactoryBlock,
  navalFactory: null as unknown as UnitFactoryBlock,
  additiveReconstructor: null as unknown as ReconstructorBlock,
  multiplicativeReconstructor: null as unknown as ReconstructorBlock,
  exponentialReconstructor: null as unknown as ReconstructorBlock,
  tetrativeReconstructor: null as unknown as ReconstructorBlock,
  repairPoint: null as unknown as RepairTurretBlock,
  repairTurret: null as unknown as RepairTurretBlock,
  //units - erekir
  tankFabricator: null as unknown as UnitFactoryBlock,
  shipFabricator: null as unknown as UnitFactoryBlock,
  mechFabricator: null as unknown as UnitFactoryBlock,
  tankRefabricator: null as unknown as ReconstructorBlock,
  shipRefabricator: null as unknown as ReconstructorBlock,
  mechRefabricator: null as unknown as ReconstructorBlock,
  primeRefabricator: null as unknown as ReconstructorBlock,
  tankAssembler: null as unknown as UnitAssemblerBlock,
  shipAssembler: null as unknown as UnitAssemblerBlock,
  mechAssembler: null as unknown as UnitAssemblerBlock,
  basicAssemblerModule: null as unknown as UnitAssemblerModuleBlock,
  unitRepairTower: null as unknown as RepairTowerBlock,
  //payloads
  payloadConveyor: null as unknown as PayloadConveyorBlock,
  payloadRouter: null as unknown as PayloadRouterBlock,
  reinforcedPayloadConveyor: null as unknown as PayloadConveyorBlock,
  reinforcedPayloadRouter: null as unknown as PayloadRouterBlock,
  payloadMassDriver: null as unknown as PayloadMassDriverBlock,
  largePayloadMassDriver: null as unknown as PayloadMassDriverBlock,
  smallDeconstructor: null as unknown as PayloadDeconstructorBlock,
  deconstructor: null as unknown as PayloadDeconstructorBlock,
  constructor: null as unknown as ConstructorBlockDef,
  largeConstructor: null as unknown as ConstructorBlockDef,
  payloadLoader: null as unknown as PayloadLoaderBlock,
  payloadUnloader: null as unknown as PayloadUnloaderBlock,
  //logic
  message: null as unknown as MessageBlockDef,
  switchBlock: null as unknown as SwitchBlockDef,
  microProcessor: null as unknown as LogicBlockDef,
  logicProcessor: null as unknown as LogicBlockDef,
  hyperProcessor: null as unknown as LogicBlockDef,
  largeLogicDisplay: null as unknown as LogicDisplayBlock,
  logicDisplay: null as unknown as LogicDisplayBlock,
  tileLogicDisplay: null as unknown as TileableLogicDisplayBlock,
  memoryCell: null as unknown as MemoryBlockDef,
  memoryBank: null as unknown as MemoryBlockDef,
  canvas: null as unknown as CanvasBlockDef,
  largeCanvas: null as unknown as CanvasBlockDef,
  reinforcedMessage: null as unknown as MessageBlockDef,
  worldProcessor: null as unknown as LogicBlockDef,
  worldCell: null as unknown as MemoryBlockDef,
  worldMessage: null as unknown as MessageBlockDef,
  worldSwitch: null as unknown as SwitchBlockDef,
  //campaign
  launchPad: null as unknown as LaunchPadBlock,
  advancedLaunchPad: null as unknown as LaunchPadBlock,
  landingPad: null as unknown as LandingPadBlock,
  interplanetaryAccelerator: null as unknown as AcceleratorBlock,

  load(): void {
    // content.handle is generic; a generic H preserves each block's subclass
    // type through registration so def() closures stay strongly typed.
    const H = <T extends Block>(b: T): T => content.handle(b);
    const withStacks = ItemStack.with;

    // region environment =====================================================

    this.air = def(H(createAirBlock()), (b) => {
      b.alwaysReplace = true;
      b.hasShadow = false;
      b.useColor = false;
      b.drawDynamic = false;
      b.placeableLiquid = true;
      b.allowRectanglePlacement = true;
      b.instantBuild = true;
      b.ignoreBuildDarkness = true;
      b.obstructsLight = false;
      b.placeEffect = 'rotateBlock';
    });

    this.spawn = H(new SpawnBlockDef('spawn'));

    this.removeWall = H(new RemoveWallBlock('remove-wall'));

    this.removeOre = H(new RemoveOreBlock('remove-ore'));

    this.cliff = def(H(new CliffBlock('cliff')), (b) => {
      b.inEditor = false;
      b.saveData = true;
    });

    // build blocks (construction ghosts), looked up by name
    for (let i = 1; i <= 16; i++) {
      // Vars.maxBlockSize
      H(new ConstructBlockDef(i));
    }
    // W11-A1b: attach ConstructBuild behavior to build1..16 (Java
    // ConstructBlock ctor registers consBlocks[size-1] = this; the deconstruct
    // finish threshold reads the TARGET block's deconstructThreshold, Block
    // default 0 — see world/blocks/buildblock.ts).
    initConstructBlocks();

    this.deepwater = def(H(new FloorBlock('deep-water')), (b) => {
      b.speedMultiplier = 0.2;
      b.variants = 0;
      b.liquidDrop = Liquids.water;
      b.liquidMultiplier = 1.5;
      b.isLiquid = true;
      b.status = StatusEffects.wet;
      b.statusDuration = 120;
      b.drownTime = 200;
      b.cacheLayer = CacheLayer.water;
      b.albedo = 0.9;
      b.supportsOverlay = true;
    });

    this.water = def(H(new FloorBlock('shallow-water')), (b) => {
      b.speedMultiplier = 0.5;
      b.variants = 0;
      b.status = StatusEffects.wet;
      b.statusDuration = 90;
      b.liquidDrop = Liquids.water;
      b.isLiquid = true;
      b.cacheLayer = CacheLayer.water;
      b.albedo = 0.9;
      b.supportsOverlay = true;
    });

    this.taintedWater = def(H(new FloorBlock('tainted-water')), (b) => {
      b.speedMultiplier = 0.5;
      b.variants = 0;
      b.status = StatusEffects.wet;
      b.statusDuration = 90;
      b.liquidDrop = Liquids.water;
      b.isLiquid = true;
      b.cacheLayer = CacheLayer.water;
      b.albedo = 0.9;
      b.attributes.set('spores', 0.15);
      b.supportsOverlay = true;
    });

    this.deepTaintedWater = def(H(new FloorBlock('deep-tainted-water')), (b) => {
      b.speedMultiplier = 0.18;
      b.variants = 0;
      b.status = StatusEffects.wet;
      b.statusDuration = 140;
      b.drownTime = 200;
      b.liquidDrop = Liquids.water;
      b.liquidMultiplier = 1.5;
      b.isLiquid = true;
      b.cacheLayer = CacheLayer.water;
      b.albedo = 0.9;
      b.attributes.set('spores', 0.15);
      b.supportsOverlay = true;
    });

    this.darksandTaintedWater = def(H(new ShallowLiquidBlock('darksand-tainted-water')), (b) => {
      b.speedMultiplier = 0.75;
      b.statusDuration = 60;
      b.albedo = 0.9;
      b.attributes.set('spores', 0.1);
      b.supportsOverlay = true;
    });

    this.sandWater = def(H(new ShallowLiquidBlock('sand-water')), (b) => {
      b.speedMultiplier = 0.8;
      b.statusDuration = 50;
      b.albedo = 0.9;
      b.supportsOverlay = true;
    });

    this.darksandWater = def(H(new ShallowLiquidBlock('darksand-water')), (b) => {
      b.speedMultiplier = 0.8;
      b.statusDuration = 50;
      b.albedo = 0.9;
      b.supportsOverlay = true;
    });

    this.tar = def(H(new FloorBlock('tar')), (b) => {
      b.drownTime = 230;
      b.status = StatusEffects.tarred;
      b.statusDuration = 240;
      b.speedMultiplier = 0.19;
      b.variants = 0;
      b.liquidDrop = Liquids.oil;
      b.isLiquid = true;
      b.cacheLayer = CacheLayer.tar;
      b.obstructsLight = true;
    });

    this.cryofluid = def(H(new FloorBlock('pooled-cryofluid')), (b) => {
      b.supportsOverlay = true;
      b.overlayAlpha = 0.35;
      b.drownTime = 150;
      b.status = StatusEffects.freezing;
      b.statusDuration = 240;
      b.speedMultiplier = 0.5;
      b.variants = 0;
      b.liquidDrop = Liquids.cryofluid;
      b.liquidMultiplier = 0.5;
      b.isLiquid = true;
      b.cacheLayer = CacheLayer.cryofluid;
      b.emitLight = true;
      b.lightRadius = 25;
      b.lightColor = new Color(0, 1, 1, 1).aof(0.19);
      b.obstructsLight = true;
      b.forceDrawLight = true;
    });

    this.slag = def(H(new FloorBlock('molten-slag')), (b) => {
      b.drownTime = 230;
      b.status = StatusEffects.melting;
      b.statusDuration = 240;
      b.speedMultiplier = 0.19;
      b.variants = 0;
      b.liquidDrop = Liquids.slag;
      b.isLiquid = true;
      b.cacheLayer = CacheLayer.slag;
      b.attributes.set('heat', 0.85);
      b.emitLight = true;
      b.lightRadius = 40;
      b.lightColor = new Color(1, 0.5, 0, 1).aof(0.38);
      b.obstructsLight = true;
      b.forceDrawLight = true;
    });

    this.space = def(H(new FloorBlock('space')), (b) => {
      b.cacheLayer = CacheLayer.space;
      b.placeableOn = false;
      b.solid = true;
      b.variants = 0;
      b.canShadow = false;
      b.drawEdgeOut = false;
      // Java v160.8: space can no longer be overlaid by floors (Blocks.java L343).
      b.supportsBeingOverlaid = false;
    });

    this.empty = H(new EmptyFloorBlock('empty'));

    this.stone = H(new FloorBlock('stone'));

    this.craters = def(H(new FloorBlock('crater-stone')), (b) => {
      b.variants = 3;
      b.blendGroup = this.stone;
    });

    this.charr = def(H(new FloorBlock('char')), (b) => {
      b.blendGroup = this.stone;
      b.attributes.set('water', -0.25);
    });

    this.basalt = def(H(new FloorBlock('basalt')), (b) => {
      b.attributes.set('water', -0.25);
    });

    this.hotrock = def(H(new FloorBlock('hotrock')), (b) => {
      b.attributes.set('heat', 0.5);
      b.attributes.set('water', -0.5);
      b.blendGroup = this.basalt;
      b.emitLight = true;
      b.lightRadius = 30;
      b.lightColor = new Color(1, 0.5, 0, 1).aof(0.15);
    });

    this.magmarock = def(H(new FloorBlock('magmarock')), (b) => {
      b.attributes.set('heat', 0.75);
      b.attributes.set('water', -0.75);
      b.blendGroup = this.basalt;
      b.emitLight = true;
      b.lightRadius = 50;
      b.lightColor = new Color(1, 0.5, 0, 1).aof(0.3);
    });

    this.sand = def(H(new FloorBlock('sand-floor')), (b) => {
      b.itemDrop = Items.sand;
      b.playerUnmineable = true;
      b.attributes.set('oil', 0.7);
    });

    this.darksand = def(H(new FloorBlock('darksand')), (b) => {
      b.itemDrop = Items.sand;
      b.playerUnmineable = true;
      b.attributes.set('oil', 1.5);
    });

    this.dirt = H(new FloorBlock('dirt'));

    this.mud = def(H(new FloorBlock('mud')), (b) => {
      b.speedMultiplier = 0.6;
      b.variants = 3;
      b.status = StatusEffects.muddy;
      b.statusDuration = 30;
      b.attributes.set('water', 1);
      b.cacheLayer = CacheLayer.mud;
      b.walkSound = 'stepMud';
      b.walkSoundVolume = 0.08;
      b.walkSoundPitchMin = 0.4;
      b.walkSoundPitchMax = 0.5;
    });

    this.darksandTaintedWater.set(this.taintedWater, this.darksand);
    this.sandWater.set(this.water, this.sand);
    this.darksandWater.set(this.water, this.darksand);

    this.dacite = H(new FloorBlock('dacite'));

    this.rhyolite = def(H(new FloorBlock('rhyolite')), (b) => {
      b.attributes.set('water', -1);
    });

    this.rhyoliteCrater = def(H(new FloorBlock('rhyolite-crater')), (b) => {
      b.attributes.set('water', -1);
      b.blendGroup = this.rhyolite;
    });

    this.roughRhyolite = def(H(new FloorBlock('rough-rhyolite')), (b) => {
      b.attributes.set('water', -1);
      b.variants = 3;
    });

    this.regolith = def(H(new FloorBlock('regolith')), (b) => {
      b.attributes.set('water', -1);
    });

    this.yellowStone = def(H(new FloorBlock('yellow-stone')), (b) => {
      b.attributes.set('water', -1);
    });

    this.carbonStone = def(H(new FloorBlock('carbon-stone')), (b) => {
      b.attributes.set('water', -1);
      b.variants = 4;
    });

    this.ferricStone = def(H(new FloorBlock('ferric-stone')), (b) => {
      b.attributes.set('water', -1);
    });

    this.ferricCraters = def(H(new FloorBlock('ferric-craters')), (b) => {
      b.variants = 3;
      b.attributes.set('water', -1);
      b.blendGroup = this.ferricStone;
    });

    this.beryllicStone = def(H(new FloorBlock('beryllic-stone')), (b) => {
      b.variants = 4;
    });

    this.crystallineStone = def(H(new FloorBlock('crystalline-stone')), (b) => {
      b.variants = 5;
    });

    this.crystalFloor = def(H(new FloorBlock('crystal-floor')), (b) => {
      b.variants = 4;
    });

    this.yellowStonePlates = def(H(new FloorBlock('yellow-stone-plates')), (b) => {
      b.variants = 3;
    });

    this.redStone = def(H(new FloorBlock('red-stone')), (b) => {
      b.attributes.set('water', -1);
      b.variants = 4;
    });

    this.denseRedStone = def(H(new FloorBlock('dense-red-stone')), (b) => {
      b.attributes.set('water', -1);
      b.variants = 4;
    });

    this.redIce = def(H(new FloorBlock('red-ice')), (b) => {
      b.dragMultiplier = 0.4;
      b.speedMultiplier = 0.9;
      b.attributes.set('water', 0.4);
    });

    this.arkyciteFloor = def(H(new FloorBlock('arkycite-floor')), (b) => {
      b.speedMultiplier = 0.3;
      b.variants = 0;
      b.liquidDrop = Liquids.arkycite;
      b.isLiquid = true;
      b.drownTime = 200;
      b.cacheLayer = CacheLayer.arkycite;
      b.albedo = 0.9;
      b.obstructsLight = true;
    });

    this.arkyicStone = def(H(new FloorBlock('arkyic-stone')), (b) => {
      b.variants = 3;
    });

    this.rhyoliteVent = def(H(new SteamVentBlock('rhyolite-vent')), (b) => {
      b.parent = b.blendGroup = this.rhyolite;
      b.attributes.set('steam', 1);
    });

    this.carbonVent = def(H(new SteamVentBlock('carbon-vent')), (b) => {
      b.parent = b.blendGroup = this.carbonStone;
      b.attributes.set('steam', 1);
    });

    this.arkyicVent = def(H(new SteamVentBlock('arkyic-vent')), (b) => {
      b.parent = b.blendGroup = this.arkyicStone;
      b.attributes.set('steam', 1);
    });

    this.yellowStoneVent = def(H(new SteamVentBlock('yellow-stone-vent')), (b) => {
      b.parent = b.blendGroup = this.yellowStone;
      b.attributes.set('steam', 1);
    });

    this.redStoneVent = def(H(new SteamVentBlock('red-stone-vent')), (b) => {
      b.parent = b.blendGroup = this.denseRedStone;
      b.attributes.set('steam', 1);
    });

    this.crystallineVent = def(H(new SteamVentBlock('crystalline-vent')), (b) => {
      b.parent = b.blendGroup = this.crystallineStone;
      b.attributes.set('steam', 1);
    });

    this.stoneVent = def(H(new SteamVentBlock('stone-vent')), (b) => {
      b.parent = b.blendGroup = this.stone;
      b.attributes.set('steam', 1);
    });

    this.basaltVent = def(H(new SteamVentBlock('basalt-vent')), (b) => {
      b.parent = b.blendGroup = this.basalt;
      b.attributes.set('steam', 1);
    });

    this.redmat = H(new FloorBlock('redmat'));
    this.bluemat = H(new FloorBlock('bluemat'));

    this.grass = def(H(new FloorBlock('grass')), (b) => {
      b.attributes.set('water', 0.1);
    });

    this.salt = def(H(new FloorBlock('salt')), (b) => {
      b.variants = 0;
      b.attributes.set('water', -0.3);
      b.attributes.set('oil', 0.3);
    });

    this.snow = def(H(new FloorBlock('snow')), (b) => {
      b.attributes.set('water', 0.2);
      b.albedo = 0.7;
    });

    this.ice = def(H(new FloorBlock('ice')), (b) => {
      b.dragMultiplier = 0.35;
      b.speedMultiplier = 0.9;
      b.attributes.set('water', 0.4);
      b.albedo = 0.65;
    });

    this.iceSnow = def(H(new FloorBlock('ice-snow')), (b) => {
      b.dragMultiplier = 0.6;
      b.variants = 3;
      b.attributes.set('water', 0.3);
      b.albedo = 0.6;
    });

    this.shale = def(H(new FloorBlock('shale')), (b) => {
      b.variants = 3;
      b.attributes.set('oil', 2);
    });

    this.moss = def(H(new FloorBlock('moss')), (b) => {
      b.variants = 3;
      b.attributes.set('spores', 0.15);
    });

    this.coreZone = def(H(new FloorBlock('core-zone')), (b) => {
      b.variants = 0;
      b.allowCorePlacement = true;
    });

    this.sporeMoss = def(H(new FloorBlock('spore-moss')), (b) => {
      b.variants = 3;
      b.attributes.set('spores', 0.3);
    });

    this.stoneWall = def(H(new StaticWallBlock('stone-wall')), (b) => {
      b.attributes.set('sand', 1);
    });

    this.sporeWall = def(H(new StaticWallBlock('spore-wall')), (b) => {
      this.taintedWater.wall = b;
      this.deepTaintedWater.wall = b;
      this.sporeMoss.wall = b;
    });

    this.dirtWall = H(new StaticWallBlock('dirt-wall'));

    this.daciteWall = H(new StaticWallBlock('dacite-wall'));

    this.iceWall = def(H(new StaticWallBlock('ice-wall')), (b) => {
      this.iceSnow.wall = b;
      b.albedo = 0.6;
    });

    this.snowWall = H(new StaticWallBlock('snow-wall'));

    this.duneWall = def(H(new StaticWallBlock('dune-wall')), (b) => {
      this.hotrock.wall = b;
      this.magmarock.wall = b;
      this.basalt.wall = b;
      this.darksandWater.wall = b;
      this.darksandTaintedWater.wall = b;
      b.attributes.set('sand', 2);
    });

    this.regolithWall = def(H(new StaticWallBlock('regolith-wall')), (b) => {
      this.regolith.wall = b;
      b.attributes.set('sand', 1);
    });

    this.yellowStoneWall = def(H(new StaticWallBlock('yellow-stone-wall')), (b) => {
      this.yellowStone.wall = b;
      this.slag.wall = b;
      this.yellowStonePlates.wall = b;
      b.attributes.set('sand', 1.5);
    });

    this.rhyoliteWall = def(H(new StaticWallBlock('rhyolite-wall')), (b) => {
      this.rhyolite.wall = b;
      this.rhyoliteCrater.wall = b;
      this.roughRhyolite.wall = b;
      b.attributes.set('sand', 1);
    });

    this.carbonWall = def(H(new StaticWallBlock('carbon-wall')), (b) => {
      this.carbonStone.wall = b;
      b.attributes.set('sand', 0.7);
    });

    this.ferricStoneWall = def(H(new StaticWallBlock('ferric-stone-wall')), (b) => {
      this.ferricStone.wall = b;
      b.attributes.set('sand', 0.5);
    });

    this.beryllicStoneWall = def(H(new StaticWallBlock('beryllic-stone-wall')), (b) => {
      this.beryllicStone.wall = b;
      b.attributes.set('sand', 1.2);
    });

    this.arkyicWall = def(H(new StaticWallBlock('arkyic-wall')), (b) => {
      b.variants = 3;
      this.arkyciteFloor.wall = b;
      this.arkyicStone.wall = b;
    });

    this.crystallineStoneWall = def(H(new StaticWallBlock('crystalline-stone-wall')), (b) => {
      b.variants = 4;
      this.crystallineStone.wall = b;
      this.crystalFloor.wall = b;
    });

    this.redIceWall = def(H(new StaticWallBlock('red-ice-wall')), (b) => {
      this.redIce.wall = b;
    });

    this.redStoneWall = def(H(new StaticWallBlock('red-stone-wall')), (b) => {
      this.redStone.wall = b;
      this.denseRedStone.wall = b;
      b.attributes.set('sand', 1.5);
    });

    this.redDiamondWall = def(H(new StaticTreeBlock('red-diamond-wall')), (b) => {
      b.variants = 3;
    });

    this.sandWall = def(H(new StaticWallBlock('sand-wall')), (b) => {
      this.sandWater.wall = b;
      this.water.wall = b;
      this.deepwater.wall = b;
      this.sand.wall = b;
      b.attributes.set('sand', 2);
    });

    this.saltWall = H(new StaticWallBlock('salt-wall'));

    this.shrubs = H(new StaticWallBlock('shrubs'));

    this.shaleWall = H(new StaticWallBlock('shale-wall'));

    this.sporePine = def(H(new StaticTreeBlock('spore-pine')), (b) => {
      this.moss.wall = b;
    });

    this.snowPine = H(new StaticTreeBlock('snow-pine'));

    this.pine = H(new StaticTreeBlock('pine'));

    this.whiteTreeDead = H(new TreeBlockDef('white-tree-dead'));

    this.whiteTree = H(new TreeBlockDef('white-tree'));

    this.sporeCluster = def(H(new PropBlock('spore-cluster')), (b) => {
      b.variants = 3;
      b.breakSound = 'plantBreak';
      b.obstructsLight = false;
    });

    this.redweed = def(H(new SeaweedBlock('redweed')), (b) => {
      b.variants = 3;
      this.redmat.decoration = b;
    });

    this.purbush = def(H(new SeaBushBlock('pur-bush')), (b) => {
      this.bluemat.decoration = b;
    });

    this.yellowCoral = def(H(new SeaBushBlock('yellowcoral')), (b) => {
      b.lobesMin = 2;
      b.lobesMax = 3;
      b.magMax = 8;
      b.magMin = 2;
      b.origin = 0.3;
      b.spread = 40;
      b.sclMin = 60;
      b.sclMax = 100;
    });

    this.boulder = def(H(new StaticPropBlock('boulder')), (b) => {
      b.variants = 2;
      this.stone.decoration = b;
      this.craters.decoration = b;
      this.charr.decoration = b;
    });

    this.snowBoulder = def(H(new StaticPropBlock('snow-boulder')), (b) => {
      b.variants = 2;
      this.snow.decoration = b;
      this.ice.decoration = b;
      this.iceSnow.decoration = b;
      this.salt.decoration = b;
    });

    this.shaleBoulder = def(H(new StaticPropBlock('shale-boulder')), (b) => {
      b.variants = 2;
      this.shale.decoration = b;
    });

    this.sandBoulder = def(H(new StaticPropBlock('sand-boulder')), (b) => {
      b.variants = 2;
      this.sand.decoration = b;
    });

    this.daciteBoulder = def(H(new StaticPropBlock('dacite-boulder')), (b) => {
      b.variants = 2;
      this.dacite.decoration = b;
    });

    this.basaltBoulder = def(H(new StaticPropBlock('basalt-boulder')), (b) => {
      b.variants = 2;
      this.basalt.decoration = b;
      this.hotrock.decoration = b;
      this.darksand.decoration = b;
      this.magmarock.decoration = b;
    });

    this.carbonBoulder = def(H(new StaticPropBlock('carbon-boulder')), (b) => {
      b.variants = 2;
      this.carbonStone.decoration = b;
    });

    this.ferricBoulder = def(H(new StaticPropBlock('ferric-boulder')), (b) => {
      b.variants = 2;
      this.ferricStone.decoration = b;
      this.ferricCraters.decoration = b;
    });

    this.beryllicBoulder = def(H(new StaticPropBlock('beryllic-boulder')), (b) => {
      b.variants = 2;
      this.beryllicStone.decoration = b;
    });

    this.yellowStoneBoulder = def(H(new StaticPropBlock('yellow-stone-boulder')), (b) => {
      b.variants = 2;
      this.yellowStone.decoration = b;
      this.regolith.decoration = b;
      this.yellowStonePlates.decoration = b;
    });

    // 1px outline + 4.50 gaussian shadow in gimp
    this.arkyicBoulder = def(H(new PropBlock('arkyic-boulder')), (b) => {
      b.variants = 3;
      b.customShadow = true;
      this.arkyicStone.decoration = b;
      b.obstructsLight = false;
    });

    this.crystalCluster = def(H(new TallBlockDef('crystal-cluster')), (b) => {
      b.variants = 3;
      b.clipSize = 128;
    });

    this.vibrantCrystalCluster = def(H(new TallBlockDef('vibrant-crystal-cluster')), (b) => {
      b.variants = 3;
      b.clipSize = 128;
    });

    this.crystalBlocks = def(H(new TallBlockDef('crystal-blocks')), (b) => {
      b.variants = 3;
      b.clipSize = 128;
      b.shadowAlpha = 0.5;
      b.shadowOffset = -2.5;
    });

    this.crystalOrbs = def(H(new TallBlockDef('crystal-orbs')), (b) => {
      b.variants = 3;
      b.clipSize = 128;
      b.shadowAlpha = 0.5;
      b.shadowOffset = -2.5;
    });

    this.crystallineBoulder = def(H(new StaticPropBlock('crystalline-boulder')), (b) => {
      b.variants = 2;
      this.crystallineStone.decoration = b;
    });

    this.redIceBoulder = def(H(new StaticPropBlock('red-ice-boulder')), (b) => {
      b.variants = 3;
      this.redIce.decoration = b;
    });

    this.rhyoliteBoulder = def(H(new StaticPropBlock('rhyolite-boulder')), (b) => {
      b.variants = 3;
      this.rhyolite.decoration = b;
      this.roughRhyolite.decoration = b;
    });

    this.redStoneBoulder = def(H(new StaticPropBlock('red-stone-boulder')), (b) => {
      b.variants = 4;
      this.denseRedStone.decoration = b;
      this.redStone.decoration = b;
    });

    this.metalFloor = H(new FloorBlock('metal-floor', 0));
    this.metalFloorDamaged = H(new FloorBlock('metal-floor-damaged', 3));

    this.metalFloor2 = H(new FloorBlock('metal-floor-2', 0));
    this.metalFloor3 = H(new FloorBlock('metal-floor-3', 0));
    this.metalFloor4 = H(new FloorBlock('metal-floor-4', 0));
    this.metalFloor5 = H(new FloorBlock('metal-floor-5', 0));

    this.darkPanel1 = H(new FloorBlock('dark-panel-1', 0));
    this.darkPanel2 = H(new FloorBlock('dark-panel-2', 0));
    this.darkPanel3 = H(new FloorBlock('dark-panel-3', 0));
    this.darkPanel4 = H(new FloorBlock('dark-panel-4', 0));
    this.darkPanel5 = H(new FloorBlock('dark-panel-5', 0));
    this.darkPanel6 = H(new FloorBlock('dark-panel-6', 0));

    this.darkMetal = H(new StaticWallBlock('dark-metal'));

    const darkPanels = [
      this.metalFloor, this.metalFloorDamaged, this.metalFloor2, this.metalFloor3, this.metalFloor4,
      this.metalFloor5, this.darkPanel1, this.darkPanel2, this.darkPanel3, this.darkPanel4, this.darkPanel5, this.darkPanel6,
    ];
    for (const f of darkPanels) f.wall = this.darkMetal;

    const tileDef = (b: FloorBlock) => {
      b.autotile = true;
      b.drawEdgeOut = false;
      b.drawEdgeIn = false;
    };

    this.metalTiles1 = def(H(new FloorBlock('metal-tiles-1')), tileDef);
    this.metalTiles2 = def(H(new FloorBlock('metal-tiles-2')), tileDef);
    this.metalTiles3 = def(H(new FloorBlock('metal-tiles-3')), tileDef);
    this.metalTiles4 = def(H(new FloorBlock('metal-tiles-4')), tileDef);
    this.metalTiles5 = def(H(new FloorBlock('metal-tiles-5')), tileDef);
    this.metalTiles6 = def(H(new FloorBlock('metal-tiles-6')), (b) => {
      tileDef(b);
      b.emitLight = true;
      b.lightRadius = 30;
      b.lightColor = new Color().setHex('f25555').aof(0.3); // Team.crux
    });
    this.metalTiles7 = def(H(new FloorBlock('metal-tiles-7')), (b) => {
      tileDef(b);
      b.autotileMidVariants = 9;
    });
    this.metalTiles8 = def(H(new FloorBlock('metal-tiles-8')), (b) => {
      tileDef(b);
      b.autotileMidVariants = 2;
    });
    this.metalTiles9 = def(H(new FloorBlock('metal-tiles-9')), tileDef);
    this.metalTiles10 = def(H(new FloorBlock('metal-tiles-10')), tileDef);
    this.metalTiles11 = def(H(new FloorBlock('metal-tiles-11')), (b) => {
      tileDef(b);
      b.autotileVariants = 3;
    });
    this.metalTiles12 = def(H(new FloorBlock('metal-tiles-12')), (b) => {
      tileDef(b);
      b.autotileVariants = 4;
      b.emitLight = true;
      b.lightRadius = 30;
      b.lightColor = new Color().setHex('f25555').aof(0.3); // Team.crux
    });
    this.metalTiles13 = def(H(new FloorBlock('metal-tiles-13')), (b) => {
      tileDef(b);
      b.autotileMidVariants = 6;
    });

    this.metalWall1 = def(H(new StaticWallBlock('metal-wall-1')), (b) => {
      b.autotile = true;
    });

    this.metalWall2 = def(H(new StaticWallBlock('metal-wall-2')), (b) => {
      b.autotile = true;
      b.autotileMidVariants = 2;
    });

    this.metalWall3 = def(H(new StaticWallBlock('metal-wall-3')), (b) => {
      b.autotile = true;
    });

    this.coloredFloor = def(H(new ColoredFloorBlock('colored-floor')), (b) => {
      b.autotile = true;
      b.drawEdgeOut = false;
      b.drawEdgeIn = false;
    });

    this.coloredWall = def(H(new ColoredWallBlock('colored-wall')), (b) => {
      b.autotile = true;
    });

    this.characterOverlayGray = def(H(new CharacterOverlayBlock('character-overlay')), (b) => {
      b.color = new Color().setHex('6e7080'); // Pal.metalGrayDark
    });

    this.characterOverlayWhite = def(H(new CharacterOverlayBlock('character-overlay-white')), (b) => {
      b.color = Color.white.cpy();
    });

    this.runeOverlay = def(H(new RuneOverlayBlock('rune-overlay')), (b) => {
      b.color = new Color().setHex('3f4049');
    });

    this.cruxRuneOverlay = H(new RuneOverlayBlock('rune-overlay-crux'));

    this.pebbles = H(new OverlayFloorBlock('pebbles'));

    this.tendrils = H(new OverlayFloorBlock('tendrils'));

    // endregion
    // region ore =============================================================

    this.oreCopper = def(H(new OreBlock('ore-copper', Items.copper)), (b) => {
      b.oreDefault = true;
      b.oreThreshold = 0.81;
      b.oreScale = 23.47619;
    });

    this.oreLead = def(H(new OreBlock('ore-lead', Items.lead)), (b) => {
      b.oreDefault = true;
      b.oreThreshold = 0.828;
      b.oreScale = 23.952381;
    });

    this.oreScrap = H(new OreBlock('ore-scrap', Items.scrap));

    this.oreCoal = def(H(new OreBlock('ore-coal', Items.coal)), (b) => {
      b.oreDefault = true;
      b.oreThreshold = 0.846;
      b.oreScale = 24.428572;
    });

    this.oreTitanium = def(H(new OreBlock('ore-titanium', Items.titanium)), (b) => {
      b.oreDefault = true;
      b.oreThreshold = 0.864;
      b.oreScale = 24.904762;
    });

    this.oreThorium = def(H(new OreBlock('ore-thorium', Items.thorium)), (b) => {
      b.oreDefault = true;
      b.oreThreshold = 0.882;
      b.oreScale = 25.380953;
    });

    this.oreBeryllium = H(new OreBlock('ore-beryllium', Items.beryllium));

    this.oreTungsten = H(new OreBlock('ore-tungsten', Items.tungsten));

    this.oreCrystalThorium = H(new OreBlock('ore-crystal-thorium', Items.thorium));

    this.wallOreThorium = def(H(new OreBlock('ore-wall-thorium', Items.thorium)), (b) => {
      b.wallOre = true;
    });

    this.wallOreBeryllium = def(H(new OreBlock('ore-wall-beryllium', Items.beryllium)), (b) => {
      b.wallOre = true;
    });

    this.graphiticWall = def(H(new StaticWallBlock('graphitic-wall')), (b) => {
      b.itemDrop = Items.graphite;
      b.variants = 3;
    });

    this.wallOreGraphite = def(H(new OreBlock('ore-wall-graphite', Items.graphite)), (b) => {
      b.wallOre = true;
    });

    this.wallOreTungsten = def(H(new OreBlock('ore-wall-tungsten', Items.tungsten)), (b) => {
      b.wallOre = true;
    });

    // endregion
    // region crafting ========================================================

    this.graphitePress = def(H(new GenericCrafter('graphite-press')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.copper, 75, Items.lead, 30));
      b.craftEffect = 'pulverizeMedium';
      b.outputItem = new ItemStack(Items.graphite, 1);
      b.craftTime = 90;
      b.size = 2;
      b.hasItems = true;
      b.consumeItem(Items.coal, 2);
    });

    this.multiPress = def(H(new GenericCrafter('multi-press')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.titanium, 100, Items.silicon, 25, Items.lead, 100, Items.graphite, 50));
      b.craftEffect = 'pulverizeMedium';
      b.outputItem = new ItemStack(Items.graphite, 2);
      b.craftTime = 30;
      b.itemCapacity = 20;
      b.size = 3;
      b.hasItems = true;
      b.hasLiquids = true;
      b.hasPower = true;
      b.consumePower(1.8);
      b.consumeItem(Items.coal, 3);
      b.consumeLiquid(Liquids.water, 0.1);
    });

    this.siliconSmelter = def(H(new GenericCrafter('silicon-smelter')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.copper, 30, Items.lead, 25));
      b.craftEffect = 'smeltsmoke';
      b.outputItem = new ItemStack(Items.silicon, 1);
      b.craftTime = 40;
      b.size = 2;
      b.hasPower = true;
      b.hasLiquids = false;
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.07;
      b.consumeItems(withStacks(Items.coal, 1, Items.sand, 2));
      b.consumePower(0.5);
      // W10-D3 drawer wiring (Java Blocks.java L1077): DrawDefault + DrawFlame(ffef99)
      attachDrawer(b, [dr.default(), dr.flame('ffef99')]);
    });

    this.siliconCrucible = def(H(new AttributeCrafter('silicon-crucible')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.titanium, 120, Items.metaglass, 80, Items.plastanium, 35, Items.silicon, 60));
      b.craftEffect = 'smeltsmoke';
      b.outputItem = new ItemStack(Items.silicon, 8);
      b.craftTime = 90;
      b.size = 3;
      b.hasPower = true;
      b.hasLiquids = false;
      b.itemCapacity = 30;
      b.boostScale = 0.15;
      // Java v160.8: silicon crucible now scales OUTPUT with sand attribute
      // instead of (only) speed (Blocks.java L1096, outputScale 0.15).
      b.outputScale = 0.15;
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.07;
      b.consumeItems(withStacks(Items.coal, 4, Items.sand, 6, Items.pyratite, 1));
      b.consumePower(4);
      // W10-D3 drawer wiring (Java Blocks.java L1095): DrawDefault + DrawFlame(ffef99)
      attachDrawer(b, [dr.default(), dr.flame('ffef99')]);
    });

    this.kiln = def(H(new GenericCrafter('kiln')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.copper, 60, Items.graphite, 30, Items.lead, 30));
      b.craftEffect = 'smeltsmoke';
      b.outputItem = new ItemStack(Items.metaglass, 1);
      b.craftTime = 30;
      b.size = 2;
      b.hasPower = b.hasItems = true;
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.07;
      b.consumeItems(withStacks(Items.lead, 1, Items.sand, 1));
      b.consumePower(0.6);
      // W10-D3 drawer wiring (Java Blocks.java L1110): DrawDefault + DrawFlame(ffc099)
      attachDrawer(b, [dr.default(), dr.flame('ffc099')]);
    });

    this.plastaniumCompressor = def(H(new GenericCrafter('plastanium-compressor')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.silicon, 80, Items.lead, 115, Items.graphite, 60, Items.titanium, 80));
      b.hasItems = true;
      b.liquidCapacity = 60;
      b.craftTime = 60;
      b.outputItem = new ItemStack(Items.plastanium, 1);
      b.size = 2;
      b.health = 320;
      b.hasPower = b.hasLiquids = true;
      b.craftEffect = 'formsmoke';
      b.updateEffect = 'plasticburn';
      b.consumeLiquid(Liquids.oil, 0.25);
      b.consumePower(3);
      b.consumeItem(Items.titanium, 2);
      // W10-D3 drawer wiring (Java Blocks.java L1129): DrawDefault + DrawFade
      attachDrawer(b, [dr.default(), new DrawFade()]);
    });

    this.phaseWeaver = def(H(new GenericCrafter('phase-weaver')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.silicon, 130, Items.lead, 120, Items.thorium, 75));
      b.craftEffect = 'smeltsmoke';
      b.outputItem = new ItemStack(Items.phaseFabric, 1);
      b.craftTime = 120;
      b.size = 2;
      b.hasPower = true;
      b.envEnabled |= Env.space;
      b.ambientSound = 'loopTech';
      b.ambientSoundVolume = 0.02;
      b.consumeItems(withStacks(Items.thorium, 4, Items.sand, 10));
      b.consumePower(5);
      b.itemCapacity = 30;
      // W10-D3 drawer wiring (Java Blocks.java L1143): -bottom + DrawWeave + default
      attachDrawer(b, [dr.region('-bottom'), new DrawWeave(), dr.default()]);
    });

    this.surgeSmelter = def(H(new GenericCrafter('surge-smelter')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.silicon, 80, Items.lead, 80, Items.thorium, 70));
      b.craftEffect = 'smeltsmoke';
      b.outputItem = new ItemStack(Items.surgeAlloy, 1);
      b.craftTime = 75;
      b.size = 3;
      b.hasPower = true;
      b.itemCapacity = 20;
      b.consumePower(4);
      b.consumeItems(withStacks(Items.copper, 3, Items.lead, 4, Items.titanium, 2, Items.silicon, 3));
      // W10-D3 drawer wiring (Java Blocks.java L1162): DrawDefault + DrawFlame
      attachDrawer(b, [dr.default(), dr.flame()]);
    });

    this.cryofluidMixer = def(H(new GenericCrafter('cryofluid-mixer')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.lead, 65, Items.silicon, 40, Items.titanium, 60));
      b.outputLiquid = new LiquidStack(Liquids.cryofluid, 12 / 60);
      b.size = 2;
      b.hasPower = true;
      b.hasItems = true;
      b.hasLiquids = true;
      b.rotate = false;
      b.solid = true;
      b.outputsLiquid = true;
      b.envEnabled = Env.any;
      b.liquidCapacity = 36;
      b.craftTime = 120;
      b.lightLiquid = Liquids.cryofluid;
      b.consumePower(1);
      b.consumeItem(Items.titanium);
      b.consumeLiquid(Liquids.water, 12 / 60);
      // W10-D3 drawer wiring (Java Blocks.java L1179; the {{drawLiquidLight=true}}
      // initializer only re-sets the enclosing block's default-true flag)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidTile(Liquids.water), dr.liquidTile(Liquids.cryofluid), dr.default()]);
    });

    this.pyratiteMixer = def(H(new GenericCrafter('pyratite-mixer')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.copper, 50, Items.lead, 25));
      b.hasItems = true;
      b.hasPower = true;
      b.outputItem = new ItemStack(Items.pyratite, 1);
      b.envEnabled |= Env.space;
      b.size = 2;
      b.ambientSound = 'loopMachineSpin';
      b.ambientSoundVolume = 0.1;
      b.consumePower(0.2);
      b.consumeItems(withStacks(Items.coal, 1, Items.lead, 2, Items.sand, 2));
    });

    this.blastMixer = def(H(new GenericCrafter('blast-mixer')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.lead, 30, Items.titanium, 20));
      b.hasItems = true;
      b.hasPower = true;
      b.outputItem = new ItemStack(Items.blastCompound, 1);
      b.size = 2;
      b.envEnabled |= Env.space;
      b.ambientSound = 'loopMachineSpin';
      b.ambientSoundVolume = 0.12;
      b.consumeItems(withStacks(Items.pyratite, 1, Items.sporePod, 1));
      b.consumePower(0.4);
    });

    this.melter = def(H(new GenericCrafter('melter')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.copper, 30, Items.lead, 35, Items.graphite, 45));
      b.health = 200;
      b.outputLiquid = new LiquidStack(Liquids.slag, 12 / 60);
      b.craftTime = 10;
      b.hasLiquids = b.hasPower = true;
      b.consumePower(1);
      b.consumeItem(Items.scrap, 1);
      // W10-D3 drawer wiring (Java Blocks.java L1225)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidTile(), dr.default()]);
    });

    this.separator = def(H(new SeparatorBlock('separator')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.copper, 30, Items.titanium, 25));
      b.results = withStacks(
        Items.copper, 5,
        Items.lead, 3,
        Items.graphite, 2,
        Items.titanium, 2
      );
      b.hasPower = true;
      b.craftTime = 35;
      b.size = 2;
      b.consumePower(1.1);
      b.consumeLiquid(Liquids.slag, 4 / 60);
      // W10-D3 drawer wiring (Java Blocks.java L1246)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidTile(), dr.region('-spinner', 3, true), dr.default()]);
    });

    this.disassembler = def(H(new SeparatorBlock('disassembler')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.plastanium, 40, Items.titanium, 100, Items.silicon, 150, Items.thorium, 80));
      b.results = withStacks(
        Items.sand, 2,
        Items.graphite, 1,
        Items.titanium, 1,
        Items.thorium, 1
      );
      b.hasPower = true;
      b.craftTime = 15;
      b.size = 3;
      b.itemCapacity = 20;
      b.consumePower(4);
      b.consumeItem(Items.scrap);
      b.consumeLiquid(Liquids.slag, 0.12);
      // W10-D3 drawer wiring (Java Blocks.java L1266)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidTile(), dr.region('-spinner', 3, true), dr.default()]);
    });

    this.sporePress = def(H(new GenericCrafter('spore-press')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.lead, 35, Items.silicon, 30));
      b.liquidCapacity = 60;
      b.craftTime = 20;
      b.outputLiquid = new LiquidStack(Liquids.oil, 18 / 60);
      b.size = 2;
      b.health = 320;
      b.hasLiquids = true;
      b.hasPower = true;
      b.craftEffect = 'none';
      b.consumeItem(Items.sporePod, 1);
      b.consumePower(0.7);
      // W10-D3 drawer wiring (Java Blocks.java L1279-1287)
      attachDrawer(b, [dr.region('-bottom'), tweak(new DrawPistons(), { sinMag: 1 }), dr.default(), dr.liquidRegion(), dr.region('-top')]);
    });

    this.pulverizer = def(H(new GenericCrafter('pulverizer')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.copper, 30, Items.lead, 25));
      b.outputItem = new ItemStack(Items.sand, 1);
      b.craftEffect = 'pulverize';
      b.craftTime = 40;
      b.updateEffect = 'pulverizeSmall';
      b.hasItems = b.hasPower = true;
      b.ambientSound = 'loopGrind';
      b.ambientSoundVolume = 0.025;
      b.consumeItem(Items.scrap, 1);
      b.consumePower(0.5);
      // W10-D3 drawer wiring (Java Blocks.java L1300-1303)
      attachDrawer(b, [dr.default(), tweak(dr.region('-rotator'), { spinSprite: true, rotateSpeed: 2 }), dr.region('-top')]);
    });

    this.coalCentrifuge = def(H(new GenericCrafter('coal-centrifuge')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.titanium, 20, Items.graphite, 40, Items.lead, 30));
      b.craftEffect = 'coalSmeltsmoke';
      b.outputItem = new ItemStack(Items.coal, 1);
      b.craftTime = 30;
      b.size = 2;
      b.hasPower = b.hasItems = b.hasLiquids = true;
      b.rotateDraw = false;
      b.consumeLiquid(Liquids.oil, 0.1);
      b.consumePower(0.7);
    });

    this.incinerator = def(H(new IncineratorBlock('incinerator')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.graphite, 5, Items.lead, 15));
      b.health = 90;
      b.envEnabled |= Env.space;
      b.consumePower(0.5);
    });

    // erekir

    this.siliconArcFurnace = def(H(new GenericCrafter('silicon-arc-furnace')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.beryllium, 70, Items.graphite, 80));
      b.craftEffect = 'none';
      b.outputItem = new ItemStack(Items.silicon, 4);
      b.craftTime = 50;
      b.size = 3;
      b.hasPower = true;
      b.hasLiquids = false;
      b.envEnabled |= Env.space | Env.underwater;
      b.envDisabled = 0;
      b.itemCapacity = 30;
      b.fogRadius = 3;
      b.researchCost = withStacks(Items.beryllium, 150, Items.graphite, 50);
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.12;
      b.consumeItems(withStacks(Items.graphite, 1, Items.sand, 4));
      b.consumePower(5);
      // W10-D3 drawer wiring (Java Blocks.java L1344): -bottom + DrawArcSmelt + default
      attachDrawer(b, [dr.region('-bottom'), new DrawArcSmelt(), dr.default()]);
    });

    this.electrolyzer = def(H(new GenericCrafter('electrolyzer')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.silicon, 50, Items.graphite, 40, Items.beryllium, 130, Items.tungsten, 80));
      b.size = 3;
      b.researchCostMultiplier = 1.2;
      b.craftTime = 10;
      b.rotate = true;
      b.invertFlip = true;
      b.group = BlockGroup.liquids;
      b.itemCapacity = 0;
      b.liquidCapacity = 50;
      b.consumeLiquid(Liquids.water, 10 / 60);
      b.consumePower(1);
      b.ambientSound = 'loopElectricHum';
      b.ambientSoundVolume = 0.08;
      b.regionRotated1 = 3;
      b.outputLiquids = LiquidStack.with(Liquids.ozone, 4 / 60, Liquids.hydrogen, 6 / 60);
      b.liquidOutputDirections = [1, 3];
      // W10-D3 drawer wiring (Java Blocks.java L1370-1388)
      attachDrawer(b, [
        dr.region('-bottom'),
        dr.liquidTile(Liquids.water, 2),
        tweak(new DrawBubbles('7693e3'), { sides: 10, recurrence: 3, spread: 6, radius: 1.5, amount: 20 }),
        dr.region(''),
        dr.liquidOutputs(),
        tweak(dr.glow(), { alpha: 0.7, color: new Color().setHex('c4bdf3'), glowIntensity: 0.3, glowScale: 6 }),
      ]);
    });

    this.atmosphericConcentrator = def(H(new HeatCrafter('atmospheric-concentrator')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.oxide, 60, Items.beryllium, 180, Items.silicon, 150));
      b.size = 3;
      b.hasLiquids = true;
      b.researchCostMultiplier = 1.1;
      b.itemCapacity = 0;
      b.liquidCapacity = 60;
      b.consumePower(2);
      b.ambientSound = 'loopExtract';
      b.ambientSoundVolume = 0.06;
      b.maxEfficiency = 1;
      b.heatRequirement = 24;
      b.outputLiquid = new LiquidStack(Liquids.nitrogen, 16 / 60);
      b.researchCost = withStacks(Items.silicon, 2000, Items.oxide, 900, Items.beryllium, 2400);
      // W10-B1 runtime wiring (Java HeatCrafterBuild — calculateHeat input; pinned: survives apply.ts crafter attach)
      pinHeatBuild(b, () => new HeatCrafterBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1403-1411)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidTile(Liquids.nitrogen, 4.1), dr.default(), dr.heatInput(), tweak(new DrawParticles(), { color: new Color().setHex('d4f0ff'), alpha: 0.6, particleSize: 4, particles: 10, particleRad: 12, particleLife: 140 })]);
    });

    this.oxidationChamber = def(H(new HeatProducerBlock('oxidation-chamber')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.tungsten, 120, Items.graphite, 80, Items.silicon, 100, Items.beryllium, 120));
      b.size = 3;
      b.outputItem = new ItemStack(Items.oxide, 1);
      b.researchCostMultiplier = 1.1;
      b.consumeLiquid(Liquids.ozone, 2 / 60);
      b.consumeItem(Items.beryllium);
      b.consumePower(0.5);
      b.rotateDraw = false;
      b.ambientSound = 'loopExtract';
      b.ambientSoundVolume = 0.08;
      b.regionRotated1 = 2;
      b.craftTime = 60 * 2;
      b.liquidCapacity = 30;
      b.heatOutput = 5;
      // W10-B1 runtime wiring (Java HeatProducerBuild)
      pinHeatBuild(b, () => new HeatProducerBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1440)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidRegion(), dr.default(), dr.heatOutput()]);
    });

    this.electricHeater = def(H(new HeatProducerBlock('electric-heater')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.tungsten, 30, Items.oxide, 30, Items.beryllium, 30));
      b.researchCostMultiplier = 4;
      b.rotateDraw = false;
      b.size = 2;
      b.heatOutput = 3;
      b.regionRotated1 = 1;
      b.ambientSound = 'loopHum';
      b.itemCapacity = 0;
      b.consumePower(100 / 60);
      // W10-B1 runtime wiring (Java HeatProducerBuild)
      pinHeatBuild(b, () => new HeatProducerBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1455)
      attachDrawer(b, [dr.default(), dr.heatOutput()]);
    });

    this.slagHeater = def(H(new HeatProducerBlock('slag-heater')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.tungsten, 50, Items.oxide, 20, Items.beryllium, 20));
      b.researchCostMultiplier = 4;
      b.size = 3;
      b.itemCapacity = 0;
      b.liquidCapacity = 120;
      b.rotateDraw = false;
      b.regionRotated1 = 1;
      b.ambientSound = 'loopHum';
      b.consumeLiquid(Liquids.slag, 40 / 60);
      b.heatOutput = 8;
      b.researchCost = withStacks(Items.tungsten, 1200, Items.oxide, 900, Items.beryllium, 2400);
      // W10-B1 runtime wiring (Java HeatProducerBuild)
      pinHeatBuild(b, () => new HeatProducerBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1470)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidTile(Liquids.slag), dr.default(), dr.heatOutput()]);
    });

    this.phaseHeater = def(H(new HeatProducerBlock('phase-heater')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.oxide, 30, Items.carbide, 30, Items.beryllium, 30));
      b.size = 2;
      b.heatOutput = 15;
      b.craftTime = 60 * 8;
      b.ambientSound = 'loopHum';
      b.consumeItem(Items.phaseFabric);
      // W10-B1 runtime wiring (Java HeatProducerBuild)
      pinHeatBuild(b, () => new HeatProducerBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1486)
      attachDrawer(b, [dr.default(), dr.heatOutput()]);
    });

    this.heatRedirector = def(H(new HeatConductorBlock('heat-redirector')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.tungsten, 10, Items.graphite, 10));
      b.researchCostMultiplier = 10;
      b.group = BlockGroup.heat;
      b.size = 3;
      b.regionRotated1 = 1;
      // W10-B1 runtime wiring (Java HeatConductorBuild)
      pinHeatBuild(b, () => new HeatConductorBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1501)
      attachDrawer(b, [dr.default(), dr.heatOutput(-1, false), dr.heatOutput(), dr.heatOutput(1, false), dr.heatInput('-heat')]);
    });

    this.smallHeatRedirector = def(H(new HeatConductorBlock('small-heat-redirector')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.surgeAlloy, 3, Items.graphite, 8));
      b.researchCostMultiplier = 2;
      b.researchCostMultipliers.set(Items.graphite, 7);
      b.group = BlockGroup.heat;
      b.size = 2;
      b.regionRotated1 = 1;
      // W10-B1 runtime wiring (Java HeatConductorBuild)
      pinHeatBuild(b, () => new HeatConductorBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1513)
      attachDrawer(b, [dr.default(), dr.heatOutput(-1, false), dr.heatOutput(), dr.heatOutput(1, false), dr.heatInput('-heat')]);
    });

    this.heatRouter = def(H(new HeatConductorBlock('heat-router')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.tungsten, 15, Items.graphite, 10));
      b.researchCostMultiplier = 10;
      b.group = BlockGroup.heat;
      b.size = 3;
      b.regionRotated1 = 1;
      b.splitHeat = true;
      // W10-B1 runtime wiring (Java HeatConductorBuild, splitHeat /3)
      pinHeatBuild(b, () => new HeatConductorBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1524)
      attachDrawer(b, [dr.default(), dr.heatOutput(-1, false), dr.heatOutput(), dr.heatOutput(1, false), dr.heatInput('-heat')]);
    });

    this.slagIncinerator = def(H(new ItemIncineratorBlock('slag-incinerator')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.tungsten, 15));
      b.size = 1;
      b.consumeLiquid(Liquids.slag, 0);
    });

    this.carbideCrucible = def(H(new HeatCrafter('carbide-crucible')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.tungsten, 110, Items.thorium, 150, Items.oxide, 60));
      b.craftEffect = 'none';
      b.outputItem = new ItemStack(Items.carbide, 1);
      b.craftTime = (60 * 2.25) / 4;
      b.size = 3;
      b.itemCapacity = 20;
      b.hasPower = b.hasItems = true;
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.09;
      b.heatRequirement = 40;
      b.maxEfficiency = 1;
      b.consumeItems(withStacks(Items.tungsten, 2, Items.graphite, 3));
      b.consumePower(2);
      // W10-B1 runtime wiring (Java HeatCrafterBuild; pinned: survives apply.ts crafter attach)
      pinHeatBuild(b, () => new HeatCrafterBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1543): -bottom + DrawCrucibleFlame + default + heat input
      attachDrawer(b, [dr.region('-bottom'), new DrawCrucibleFlame(), dr.default(), dr.heatInput()]);
    });

    this.slagCentrifuge = def(H(new GenericCrafter('slag-centrifuge')), (b) => {
      b.setupRequirements(Category.crafting, BuildVisibility.debugOnly, withStacks(Items.carbide, 70, Items.graphite, 60, Items.silicon, 40, Items.oxide, 40));
      b.consumePower(2 / 60);
      b.size = 3;
      b.consumeItem(Items.sand, 1);
      b.consumeLiquid(Liquids.slag, 40 / 60);
      b.liquidCapacity = 80;
      b.craftTime = 60 * 2;
      b.outputLiquid = new LiquidStack(Liquids.gallium, 1 / 60);
      // W10-D3 drawer wiring (Java Blocks.java L1564-1576): bottom + slag liquid +
      // 5 additive glow regions at staggered spin speeds + default
      const centrifugeDrawers: DrawBlockLike[] = [dr.region('-bottom'), tweak(new DrawLiquidRegion(Liquids.slag), { alpha: 0.7 })];
      for (let i = 0; i < 5; i++) {
        centrifugeDrawers.push(tweak(new DrawGlowRegion(-1), { glowIntensity: 0.3, rotateSpeed: 3 / (1 + i / 1.4), alpha: 0.4, color: new Color(1, 0.5, 0.5, 1) }));
      }
      attachDrawer(b, [...centrifugeDrawers, dr.default()]);
    });

    this.surgeCrucible = def(H(new HeatCrafter('surge-crucible')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.silicon, 100, Items.graphite, 80, Items.tungsten, 80, Items.oxide, 80));
      b.size = 3;
      b.itemCapacity = 20;
      b.heatRequirement = 40;
      b.maxEfficiency = 1;
      b.craftTime = (60 * 3) / 4;
      b.liquidCapacity = 80 * 5;
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.9;
      b.outputItem = new ItemStack(Items.surgeAlloy, 1);
      b.craftEffect = 'surgeCruciSmoke';
      b.consumeItem(Items.silicon, 3);
      b.consumeLiquid(Liquids.slag, 160 / 60);
      b.consumePower(1.5);
      // W10-B1 runtime wiring (Java HeatCrafterBuild + DrawHeatRegion glow; pinned)
      pinHeatBuild(b, () => new HeatCrafterBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1603-1614)
      attachDrawer(b, [
        dr.region('-bottom'),
        tweak(new DrawCircles(), { color: new Color().setHex('ffc073').aof(0.24), strokeMax: 2.5, radius: 10, amount: 3 }),
        dr.liquidRegion(Liquids.slag),
        dr.default(),
        dr.heatInput(),
        tweak(new DrawHeatRegion(), { color: new Color().setHex('ff6060ff') }),
        tweak(dr.heatRegion('-vents'), { color: new Color(1, 0.22, 0.22, 1) }),
      ]);
    });

    this.cyanogenSynthesizer = def(H(new HeatCrafter('cyanogen-synthesizer')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.carbide, 80, Items.silicon, 120, Items.beryllium, 140, Items.oxide, 40));
      b.heatRequirement = 20;
      b.maxEfficiency = 1;
      b.size = 3;
      b.ambientSound = 'loopExtract';
      b.ambientSoundVolume = 0.08;
      b.liquidCapacity = 80;
      b.outputLiquid = new LiquidStack(Liquids.cyanogen, 12 / 60);
      b.craftTime = 80 / 4;
      b.consumeLiquid(Liquids.arkycite, 160 / 60);
      b.consumeItem(Items.graphite);
      b.consumePower(2);
      // W10-B1 runtime wiring (Java HeatCrafterBuild; pinned)
      pinHeatBuild(b, () => new HeatCrafterBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1627-1637)
      attachDrawer(b, [
        dr.region('-bottom'),
        dr.liquidTile(Liquids.cyanogen),
        tweak(new DrawParticles(), { color: new Color().setHex('89e8b6'), alpha: 0.5, particleSize: 3, particles: 10, particleRad: 9, particleLife: 200, reverse: true, particleSizeInterp: Interp.one }),
        dr.default(),
        dr.heatInput(),
        dr.heatRegion('-heat-top'),
      ]);
    });

    this.phaseSynthesizer = def(H(new HeatCrafter('phase-synthesizer')), (b) => {
      b.setupRequirements(Category.crafting, withStacks(Items.carbide, 90, Items.silicon, 100, Items.thorium, 100, Items.tungsten, 200));
      b.size = 3;
      b.itemCapacity = 40;
      b.heatRequirement = 32;
      b.maxEfficiency = 1;
      b.craftTime = (60 * 2) / 4;
      b.liquidCapacity = 10 * 4;
      b.ambientSound = 'loopTech';
      b.ambientSoundVolume = 0.04;
      b.outputItem = new ItemStack(Items.phaseFabric, 1);
      b.consumeItems(withStacks(Items.thorium, 2, Items.sand, 6));
      b.consumeLiquid(Liquids.ozone, 8 / 60);
      b.consumePower(8);
      // W10-B1 runtime wiring (Java HeatCrafterBuild; pinned)
      pinHeatBuild(b, () => new HeatCrafterBuild());
      // W10-D3 drawer wiring (Java Blocks.java L1669-1680)
      attachDrawer(b, [
        dr.region('-bottom'),
        tweak(new DrawSpikes(), { color: new Color().setHex('ffd59e'), stroke: 1.5, layers: 2, amount: 12, rotateSpeed: 0.5, layerSpeed: -0.9 }),
        tweak(new DrawMultiWeave(), { glowColor: new Color(1, 0.4, 0.4, 0.8) }),
        dr.default(),
        dr.heatInput(),
        tweak(dr.heatRegion('-vents'), { color: new Color(1, 0.4, 0.3, 1) }),
      ]);
    });

    this.heatReactor = def(H(new HeatProducerBlock('heat-reactor')), (b) => {
      b.setupRequirements(Category.crafting, BuildVisibility.debugOnly, withStacks(Items.oxide, 70, Items.graphite, 20, Items.carbide, 10, Items.thorium, 80));
      b.size = 3;
      b.craftTime = 60 * 10;
      b.craftEffect = 'heatReactorSmoke';
      b.itemCapacity = 20;
      b.outputItem = new ItemStack(Items.fissileMatter, 1);
      b.consumeItem(Items.thorium, 3);
      b.consumeLiquid(Liquids.nitrogen, 1 / 60);
      // W10-B1 runtime wiring (Java HeatProducerBuild, debug-only block)
      pinHeatBuild(b, () => new HeatProducerBuild());
    });

    // endregion crafting
    // region defense =========================================================
    const wallHealthMultiplier = 4;

    this.copperWall = def(H(new WallBlock('copper-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.copper, 6));
      b.health = 80 * wallHealthMultiplier;
      b.researchCostMultiplier = 0.1;
    });

    this.copperWallLarge = def(H(new WallBlock('copper-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.copperWall.requirements, 4));
      b.health = 80 * 4 * wallHealthMultiplier;
      b.size = 2;
    });

    this.titaniumWall = def(H(new WallBlock('titanium-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.titanium, 6));
      b.health = 110 * wallHealthMultiplier;
    });

    this.titaniumWallLarge = def(H(new WallBlock('titanium-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.titaniumWall.requirements, 4));
      b.health = 110 * wallHealthMultiplier * 4;
      b.size = 2;
    });

    this.plastaniumWall = def(H(new WallBlock('plastanium-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.plastanium, 5, Items.metaglass, 2));
      b.health = 125 * wallHealthMultiplier;
      b.insulated = true;
      b.absorbLasers = true;
      b.schematicPriority = 10;
    });

    this.plastaniumWallLarge = def(H(new WallBlock('plastanium-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.plastaniumWall.requirements, 4));
      b.health = 125 * wallHealthMultiplier * 4;
      b.size = 2;
      b.insulated = true;
      b.absorbLasers = true;
      b.schematicPriority = 10;
    });

    this.thoriumWall = def(H(new WallBlock('thorium-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.thorium, 6));
      b.health = 200 * wallHealthMultiplier;
    });

    this.thoriumWallLarge = def(H(new WallBlock('thorium-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.thoriumWall.requirements, 4));
      b.health = 200 * wallHealthMultiplier * 4;
      b.size = 2;
    });

    this.phaseWall = def(H(new WallBlock('phase-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.phaseFabric, 6));
      b.health = 150 * wallHealthMultiplier;
      b.chanceDeflect = 10;
      b.flashHit = true;
    });

    this.phaseWallLarge = def(H(new WallBlock('phase-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.phaseWall.requirements, 4));
      b.health = 150 * 4 * wallHealthMultiplier;
      b.size = 2;
      b.chanceDeflect = 10;
      b.flashHit = true;
    });

    this.surgeWall = def(H(new WallBlock('surge-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.surgeAlloy, 6));
      b.health = 230 * wallHealthMultiplier;
      b.lightningChance = 0.05;
    });

    this.surgeWallLarge = def(H(new WallBlock('surge-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.surgeWall.requirements, 4));
      b.health = 230 * 4 * wallHealthMultiplier;
      b.size = 2;
      b.lightningChance = 0.05;
    });

    this.door = def(H(new DoorBlock('door')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.titanium, 6, Items.silicon, 4));
      b.health = 100 * wallHealthMultiplier;
    });

    this.doorLarge = def(H(new DoorBlock('door-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.door.requirements, 4));
      b.openfx = 'dooropenlarge';
      b.closefx = 'doorcloselarge';
      b.health = 100 * 4 * wallHealthMultiplier;
      b.size = 2;
    });

    this.scrapWall = def(H(new WallBlock('scrap-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.scrap, 6));
      b.health = 60 * wallHealthMultiplier;
      b.variants = 5;
      b.buildCostMultiplier = 4;
    });

    this.scrapWallLarge = def(H(new WallBlock('scrap-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.scrapWall.requirements, 4));
      b.health = 60 * 4 * wallHealthMultiplier;
      b.size = 2;
      b.variants = 4;
      b.buildCostMultiplier = 4;
    });

    this.scrapWallHuge = def(H(new WallBlock('scrap-wall-huge')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.scrapWall.requirements, 9));
      b.health = 60 * 9 * wallHealthMultiplier;
      b.size = 3;
      b.variants = 3;
      b.buildCostMultiplier = 4;
    });

    this.scrapWallGigantic = def(H(new WallBlock('scrap-wall-gigantic')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.scrapWall.requirements, 16));
      b.health = 60 * 16 * wallHealthMultiplier;
      b.size = 4;
      b.buildCostMultiplier = 4;
    });

    this.thruster = def(H(new ThrusterBlock('thruster')), (b) => {
      b.setupRequirements(Category.defense, BuildVisibility.sandboxOnly, withStacks(Items.scrap, 96));
      b.health = 55 * 16 * wallHealthMultiplier;
      b.size = 4;
    });

    this.berylliumWall = def(H(new WallBlock('beryllium-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.beryllium, 6));
      b.health = 130 * wallHealthMultiplier;
      b.armor = 2;
      b.buildCostMultiplier = 8;
    });

    this.berylliumWallLarge = def(H(new WallBlock('beryllium-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.berylliumWall.requirements, 4));
      b.health = 130 * wallHealthMultiplier * 4;
      b.armor = 2;
      b.buildCostMultiplier = 5;
      b.size = 2;
    });

    this.tungstenWall = def(H(new WallBlock('tungsten-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.tungsten, 6));
      b.health = 180 * wallHealthMultiplier;
      b.armor = 14;
      b.buildCostMultiplier = 8;
    });

    this.tungstenWallLarge = def(H(new WallBlock('tungsten-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.tungstenWall.requirements, 4));
      b.health = 180 * wallHealthMultiplier * 4;
      b.armor = 14;
      b.buildCostMultiplier = 5;
      b.size = 2;
    });

    this.blastDoor = def(H(new AutoDoorBlock('blast-door')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.tungsten, 24, Items.silicon, 24));
      b.health = 175 * wallHealthMultiplier * 4;
      b.armor = 14;
      b.size = 2;
    });

    this.reinforcedSurgeWall = def(H(new WallBlock('reinforced-surge-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.surgeAlloy, 6, Items.tungsten, 2));
      b.health = 250 * wallHealthMultiplier;
      b.lightningChance = 0.05;
      b.lightningDamage = 30;
      b.armor = 20;
      b.researchCost = withStacks(Items.surgeAlloy, 20, Items.tungsten, 100);
    });

    this.reinforcedSurgeWallLarge = def(H(new WallBlock('reinforced-surge-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.reinforcedSurgeWall.requirements, 4));
      b.health = 250 * wallHealthMultiplier * 4;
      b.lightningChance = 0.05;
      b.lightningDamage = 30;
      b.armor = 20;
      b.size = 2;
      b.researchCost = withStacks(Items.surgeAlloy, 40, Items.tungsten, 200);
    });

    this.carbideWall = def(H(new WallBlock('carbide-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.thorium, 6, Items.carbide, 6));
      b.health = 270 * wallHealthMultiplier;
      b.armor = 16;
    });

    this.carbideWallLarge = def(H(new WallBlock('carbide-wall-large')), (b) => {
      b.setupRequirements(Category.defense, ItemStack.mult(this.carbideWall.requirements, 4));
      b.health = 270 * wallHealthMultiplier * 4;
      b.armor = 16;
      b.size = 2;
    });

    this.shieldedWall = def(H(new ShieldWallBlock('shielded-wall')), (b) => {
      b.setupRequirements(Category.defense, withStacks(Items.phaseFabric, 20, Items.surgeAlloy, 12, Items.beryllium, 12));
      b.consumePower(3 / 60);
      b.outputsPower = false;
      b.hasPower = true;
      b.consumesPower = true;
      b.conductivePower = true;
      b.chanceDeflect = 8;
      b.health = 260 * wallHealthMultiplier * 4;
      b.armor = 15;
      b.size = 2;
    });

    this.mender = def(H(new MendProjectorBlock('mender')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.lead, 30, Items.copper, 25));
      b.consumePower(0.3);
      b.size = 1;
      b.reload = 200;
      b.range = 40;
      b.healPercent = 4;
      b.phaseBoost = 4;
      b.phaseRangeBoost = 20;
      b.health = 80;
      b.consumeItem(Items.silicon).boost();
    });

    this.mendProjector = def(H(new MendProjectorBlock('mend-projector')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.lead, 100, Items.titanium, 25, Items.silicon, 40, Items.copper, 50));
      b.consumePower(1.5);
      b.size = 2;
      b.reload = 250;
      b.range = 85;
      b.healPercent = 11;
      b.phaseBoost = 15;
      b.scaledHealth = 80;
      b.consumeItem(Items.phaseFabric).boost();
    });

    this.overdriveProjector = def(H(new OverdriveProjectorBlock('overdrive-projector')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.lead, 100, Items.titanium, 75, Items.silicon, 75, Items.plastanium, 30));
      b.consumePower(3.5);
      b.size = 2;
      b.consumeItem(Items.phaseFabric).boost();
      b.ambientSoundVolume = 0.08;
    });

    this.overdriveDome = def(H(new OverdriveProjectorBlock('overdrive-dome')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.lead, 200, Items.titanium, 130, Items.silicon, 130, Items.plastanium, 80, Items.surgeAlloy, 120));
      b.consumePower(10);
      b.size = 3;
      b.range = 200;
      b.speedBoost = 2.5;
      b.useTime = 300;
      b.ambientSoundVolume = 0.12;
      b.hasBoost = false;
      b.consumeItems(withStacks(Items.phaseFabric, 1, Items.silicon, 1));
    });

    this.forceProjector = def(H(new ForceProjectorBlock('force-projector')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.lead, 100, Items.titanium, 75, Items.silicon, 125));
      b.size = 3;
      b.phaseRadiusBoost = 80;
      b.radius = 101.7;
      b.shieldHealth = 750;
      b.cooldownNormal = 1.5;
      b.cooldownLiquid = 1.2;
      b.cooldownBrokenBase = 0.35;
      b.consumeItem(Items.phaseFabric).boost();
      b.consumePower(4);
      // W10-C1 runtime wiring (Java ForceProjector ctor L84-86: ConsumeCoolant
      // booster, manual update) + init() L91 updateClipRadius
      b.consume(new ConsumeCoolantDef(b.coolantConsumption)).boost().setUpdate(false);
      b.timers = 7;
      b.updateClipRadius(b.radius + b.phaseRadiusBoost + 3);
      b.buildType = () => new ForceProjectorBuild();
    });

    this.shockMine = def(H(new ShockMineBlock('shock-mine')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.lead, 25, Items.silicon, 12));
      b.hasShadow = false;
      b.health = 50;
      b.damage = 25;
      b.tileDamage = 7;
      b.length = 10;
      b.tendrils = 4;
    });

    this.radar = def(H(new RadarBlock('radar')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.fogOnly, withStacks(Items.silicon, 60, Items.graphite, 50, Items.beryllium, 10));
      b.outlineColor = new Color().setHex('4a4b53');
      b.fogRadius = 34;
      b.researchCost = withStacks(Items.silicon, 70, Items.graphite, 70);
      b.consumePower(0.6);
      // W10-C1 runtime wiring (RadarBuild — fog reveal stubbed until G10)
      b.timers = 7;
      b.buildType = () => new RadarBuild();
    });

    this.buildTower = def(H(new BuildTurretBlock('build-tower')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.silicon, 150, Items.oxide, 40, Items.thorium, 60));
      b.outlineColor = new Color().setHex('2d2f39'); // Pal.darkOutline
      b.range = 200;
      b.size = 3;
      b.buildSpeed = 1.5;
      b.consumePower(3);
      b.consumeLiquid(Liquids.nitrogen, 3 / 60);
      // W10-C1 runtime wiring (BuildTurretBuild — auto-rebuilds from team plans;
      // Java init() L53: elevation defaults to size/2)
      b.elevation = b.size / 2;
      b.timers = 7;
      b.buildType = () => new BuildTurretBuild();
    });

    this.regenProjector = def(H(new RegenProjectorBlock('regen-projector')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.silicon, 80, Items.tungsten, 60, Items.oxide, 40, Items.beryllium, 80));
      b.size = 3;
      b.range = 28;
      b.consumePower(1);
      b.consumeLiquid(Liquids.hydrogen, 1 / 60);
      b.consumeItem(Items.phaseFabric).boost();
      b.healPercent = 4 / 60;
      // W10-D3 drawer wiring (Java Blocks.java L2021-2034; Color.sky = 0.5,0.7,1,1)
      const regenCol = new Color().setHex('8ca9e8');
      attachDrawer(b, [
        dr.region('-bottom'),
        dr.liquidTile(Liquids.hydrogen, 9 / 4),
        dr.default(),
        tweak(dr.glow(), { color: new Color(0.5, 0.7, 1, 1) }),
        tweak(new DrawPulseShape(false), { layer: Layer.effect, color: regenCol }),
        tweak(new DrawShape(), { layer: Layer.effect, radius: 3.5, useWarmupRadius: true, timeScl: 2, color: regenCol }),
      ]);
    });

    this.shockwaveTower = def(H(new ShockwaveTowerBlock('shockwave-tower')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.surgeAlloy, 50, Items.silicon, 150, Items.oxide, 30, Items.tungsten, 100));
      b.size = 3;
      b.consume(new ConsumeLiquidsDef(LiquidStack.with(Liquids.cyanogen, 1.5 / 60)));
      b.consumePower(100 / 60);
      b.range = 170;
      b.reload = 80;
      // W10-C1 runtime wiring (ShockwaveTowerBuild — periodic bullet-destroying wave)
      b.timers = 7;
      b.buildType = () => new ShockwaveTowerBuild();
    });

    // TODO 5x5??
    this.shieldProjector = def(H(new BaseShieldBlock('shield-projector')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.editorOnly, withStacks());
      b.size = 3;
      b.consumePower(5);
      // W10-C1 runtime wiring (BaseShieldBuild; Java BaseShield.init() L72 clip radius)
      b.timers = 7;
      b.updateClipRadius(b.radius);
      b.buildType = () => new BaseShieldBuild();
    });

    this.largeShieldProjector = def(H(new BaseShieldBlock('large-shield-projector')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.editorOnly, withStacks());
      b.size = 4;
      b.radius = 400;
      b.consumePower(5);
      // W10-C1 runtime wiring (BaseShieldBuild; Java BaseShield.init() L72 clip radius)
      b.timers = 7;
      b.updateClipRadius(b.radius);
      b.buildType = () => new BaseShieldBuild();
    });

    // endregion
    // region distribution ====================================================

    this.conveyor = def(H(new ConveyorBlock('conveyor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.copper, 1));
      b.health = 45;
      // Java v160.8: conveyor speed nerf (Blocks.java L2073-2074,
      // 0.046 -> 0.035; displayedSpeed 6.5 -> 5).
      b.speed = 0.035;
      b.displayedSpeed = 5;
      b.researchCost = withStacks(Items.copper, 5);
    });

    this.titaniumConveyor = def(H(new ConveyorBlock('titanium-conveyor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.copper, 1, Items.lead, 1, Items.titanium, 1));
      b.health = 65;
      b.speed = 0.0801;
      b.displayedSpeed = 10;
    });

    this.plastaniumConveyor = def(H(new StackConveyorBlock('plastanium-conveyor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.plastanium, 1, Items.silicon, 1, Items.graphite, 1));
      b.health = 90;
      b.speed = 4 / 60;
      b.itemCapacity = 10;
      // W10-B3 runtime wiring (StackConveyorBuild — Java StackConveyor.java)
      b.buildType = () => new StackConveyorBuild();
    });

    this.armoredConveyor = def(H(new ArmoredConveyorBlock('armored-conveyor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.plastanium, 1, Items.thorium, 1, Items.metaglass, 1));
      b.health = 280;
      b.speed = 0.08;
      b.displayedSpeed = 10;
    });

    this.junction = def(H(new JunctionBlock('junction')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.copper, 3));
      b.speed = 26;
      b.capacity = 6;
      b.health = 30;
      b.buildCostMultiplier = 3;
    });

    this.itemBridge = def(H(new BufferedItemBridgeBlock('bridge-conveyor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.lead, 6, Items.copper, 6));
      b.fadeIn = b.moveArrows = false;
      b.range = 4;
      b.speed = 74;
      b.arrowSpacing = 6;
      b.bufferCapacity = 14;
      b.crushFragile = true;
    });

    this.phaseConveyor = def(H(new ItemBridgeBlock('phase-conveyor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.phaseFabric, 5, Items.silicon, 7, Items.lead, 10, Items.graphite, 10));
      b.range = 12;
      b.transportTime = 2;
      b.arrowPeriod = 0.9;
      b.arrowTimeScl = 2.75;
      b.hasPower = true;
      b.pulse = true;
      b.envEnabled |= Env.space;
      b.consumePower(0.3);
    });

    this.sorter = def(H(new SorterBlock('sorter')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.lead, 2, Items.copper, 2));
      b.buildCostMultiplier = 3;
    });

    this.invertedSorter = def(H(new SorterBlock('inverted-sorter')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.lead, 2, Items.copper, 2));
      b.buildCostMultiplier = 3;
      b.invert = true;
    });

    this.router = def(H(new RouterBlock('router')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.copper, 3));
      b.buildCostMultiplier = 4;
    });

    this.distributor = def(H(new RouterBlock('distributor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.lead, 4, Items.copper, 4));
      b.buildCostMultiplier = 3;
      b.size = 2;
    });

    this.overflowGate = def(H(new OverflowGateBlock('overflow-gate')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.lead, 2, Items.copper, 4));
      b.buildCostMultiplier = 3;
    });

    this.underflowGate = def(H(new OverflowGateBlock('underflow-gate')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.lead, 2, Items.copper, 4));
      b.buildCostMultiplier = 3;
      b.invert = true;
    });

    this.unloader = def(H(new UnloaderBlock('unloader')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.titanium, 25, Items.silicon, 30));
      b.speed = 60 / 11;
      b.group = BlockGroup.transportation;
    });

    this.massDriver = def(H(new MassDriverBlock('mass-driver')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.titanium, 125, Items.silicon, 75, Items.lead, 125, Items.thorium, 50));
      b.size = 3;
      b.itemCapacity = 120;
      b.reload = 200;
      b.range = 440;
      b.consumePower(1.75);
      // W10-B3 runtime wiring (MassDriverBuild — Java MassDriver.java)
      b.buildType = () => new MassDriverBuild();
      // Java ctor L58-59: config(Point2 relative) + config(Integer absolute)
      b.config('Point2', (build, value) => {
        const p = value as Point2;
        (build as MassDriverBuild).link = Point2.pack(p.x + build.tileX, p.y + build.tileY);
      });
      b.config('Integer', (build, value) => {
        (build as MassDriverBuild).link = value as number;
      });
    });

    // erekir transport blocks

    this.duct = def(H(new DuctBlock('duct')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.beryllium, 1));
      b.health = 90;
      b.speed = 4;
      b.researchCost = withStacks(Items.beryllium, 5);
    });

    this.armoredDuct = def(H(new DuctBlock('armored-duct')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.beryllium, 2, Items.tungsten, 1));
      b.health = 140;
      b.speed = 4;
      b.armored = true;
      b.researchCost = withStacks(Items.beryllium, 300, Items.tungsten, 100);
    });

    this.ductRouter = def(H(new DuctRouterBlock('duct-router')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.beryllium, 10));
      b.health = 90;
      b.speed = 4;
      b.regionRotated1 = 1;
      b.solid = false;
      b.researchCost = withStacks(Items.beryllium, 30);
    });

    this.overflowDuct = def(H(new OverflowDuctBlock('overflow-duct')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.graphite, 8, Items.beryllium, 8));
      b.health = 90;
      b.speed = 4;
      b.solid = false;
      b.researchCostMultiplier = 1.5;
    });

    this.underflowDuct = def(H(new OverflowDuctBlock('underflow-duct')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.graphite, 8, Items.beryllium, 8));
      b.health = 90;
      b.speed = 4;
      b.solid = false;
      b.researchCostMultiplier = 1.5;
      b.invert = true;
    });

    this.ductBridge = def(H(new DuctBridgeBlock('duct-bridge')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.beryllium, 15));
      // Java: DirectionBridge.java L31 `public int range = 4;` (DuctBridge
      // inherits it). Without this, findLink() scans i <= 0 and never links.
      b.range = 4;
      b.health = 90;
      b.speed = 4;
      b.buildCostMultiplier = 2;
      b.researchCostMultiplier = 0.3;
      b.crushFragile = true;
    });

    this.ductUnloader = def(H(new DirectionalUnloaderBlock('duct-unloader')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.graphite, 20, Items.silicon, 20, Items.tungsten, 10));
      b.health = 120;
      b.speed = 4;
      b.solid = false;
      b.underBullets = true;
      b.regionRotated1 = 1;
    });

    this.surgeConveyor = def(H(new StackConveyorBlock('surge-conveyor')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.surgeAlloy, 1, Items.tungsten, 1));
      b.health = 130;
      b.speed = 5 / 60;
      b.itemCapacity = 10;
      b.outputRouter = false;
      b.hasPower = true;
      b.consumesPower = true;
      b.conductivePower = true;
      b.underBullets = true;
      b.baseEfficiency = 1;
      b.consumePower(1 / 60);
      b.researchCost = withStacks(Items.surgeAlloy, 30, Items.tungsten, 80);
      // W10-B3 runtime wiring (StackConveyorBuild — Java StackConveyor.java)
      b.buildType = () => new StackConveyorBuild();
    });

    this.surgeRouter = def(H(new StackRouterBlock('surge-router')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.surgeAlloy, 5, Items.tungsten, 1));
      b.health = 130;
      b.speed = 6;
      b.hasPower = true;
      b.consumesPower = true;
      b.conductivePower = true;
      b.baseEfficiency = 1;
      b.underBullets = true;
      b.solid = false;
      b.consumePower(3 / 60);
      // W10-B3 runtime wiring (StackRouterBuild — Java StackRouter.java)
      b.buildType = () => new StackRouterBuild();
    });

    this.unitCargoLoader = def(H(new UnitCargoLoaderBlock('unit-cargo-loader')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.silicon, 80, Items.surgeAlloy, 50, Items.oxide, 20));
      b.size = 3;
      b.unitBuildTime = 60 * 8;
      b.consumePower(8 / 60);
      // intentionally set absurdly high to make this block not overpowered
      b.consumeLiquid(Liquids.nitrogen, 10 / 60);
      b.itemCapacity = 200;
      b.researchCost = withStacks(Items.silicon, 2500, Items.surgeAlloy, 20, Items.oxide, 30);
    });

    this.unitCargoUnloadPoint = def(H(new UnitCargoUnloadPointBlock('unit-cargo-unload-point')), (b) => {
      b.setupRequirements(Category.distribution, withStacks(Items.silicon, 60, Items.tungsten, 60));
      b.size = 2;
      b.itemCapacity = 100;
      b.researchCost = withStacks(Items.silicon, 3000, Items.oxide, 20);
    });

    // endregion
    // region liquid ==========================================================

    this.mechanicalPump = def(H(new PumpBlock('mechanical-pump')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.copper, 15, Items.metaglass, 10));
      b.pumpAmount = 7 / 60;
      b.liquidCapacity = 20;
    });

    this.rotaryPump = def(H(new PumpBlock('rotary-pump')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.copper, 70, Items.metaglass, 50, Items.silicon, 20, Items.titanium, 35));
      b.pumpAmount = 0.2;
      b.consumePower(0.3);
      b.liquidCapacity = 80;
      b.hasPower = true;
      b.size = 2;
    });

    this.impulsePump = def(H(new PumpBlock('impulse-pump')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.copper, 80, Items.metaglass, 90, Items.silicon, 30, Items.titanium, 40, Items.thorium, 35));
      b.pumpAmount = 0.22;
      b.consumePower(1.3);
      b.liquidCapacity = 200;
      b.hasPower = true;
      b.size = 3;
    });

    this.conduit = def(H(new ConduitBlock('conduit')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.metaglass, 1));
      b.liquidCapacity = 20;
      b.health = 45;
      b.explosivenessScale = b.flammabilityScale = 10 / 20;
    });

    this.pulseConduit = def(H(new ConduitBlock('pulse-conduit')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.titanium, 2, Items.metaglass, 1));
      b.liquidCapacity = 40;
      b.liquidPressure = 1.025;
      b.health = 90;
      b.explosivenessScale = b.flammabilityScale = 16 / 40;
    });

    this.platedConduit = def(H(new ArmoredConduitBlock('plated-conduit')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.thorium, 2, Items.metaglass, 1, Items.plastanium, 1));
      b.liquidCapacity = 50;
      b.liquidPressure = 1.025;
      b.health = 220;
      b.explosivenessScale = b.flammabilityScale = 16 / 50;
    });

    this.liquidRouter = def(H(new LiquidRouterBlock('liquid-router')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.graphite, 4, Items.metaglass, 2));
      b.liquidCapacity = 120;
      b.underBullets = true;
      b.solid = false;
      b.explosivenessScale = b.flammabilityScale = 20 / 120;
    });

    this.liquidContainer = def(H(new LiquidRouterBlock('liquid-container')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.titanium, 10, Items.metaglass, 15));
      b.liquidCapacity = 700;
      b.size = 2;
      b.solid = true;
    });

    this.liquidTank = def(H(new LiquidRouterBlock('liquid-tank')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.titanium, 30, Items.metaglass, 40));
      b.size = 3;
      b.solid = true;
      b.liquidCapacity = 1800;
      b.health = 500;
    });

    this.liquidJunction = def(H(new LiquidJunctionBlock('liquid-junction')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.graphite, 4, Items.metaglass, 8));
      b.solid = false;
    });

    this.bridgeConduit = def(H(new LiquidBridgeBlock('bridge-conduit')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.graphite, 4, Items.metaglass, 8));
      b.floating = true;
      b.fadeIn = b.moveArrows = false;
      b.arrowSpacing = 6;
      b.range = 4;
      b.hasPower = false;
      b.liquidCapacity = 100;
      b.explosivenessScale = b.flammabilityScale = 20 / 100;
      // Java v160.8: conduits accept input even when disabled (Blocks.java L2384).
      b.noAcceptDisabled = true;
    });

    this.phaseConduit = def(H(new LiquidBridgeBlock('phase-conduit')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.phaseFabric, 5, Items.silicon, 7, Items.metaglass, 20, Items.titanium, 10));
      b.floating = true;
      b.range = 12;
      b.arrowPeriod = 0.9;
      b.arrowTimeScl = 2.75;
      b.hasPower = true;
      b.canOverdrive = false;
      b.pulse = true;
      b.explosivenessScale = b.flammabilityScale = 20 / 100;
      b.liquidCapacity = 100;
      // Java v160.8: conduits accept input even when disabled (Blocks.java L2398).
      b.noAcceptDisabled = true;
      b.consumePower(0.3);
    });

    // reinforced stuff

    this.reinforcedPump = def(H(new PumpBlock('reinforced-pump')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.beryllium, 40, Items.tungsten, 30, Items.silicon, 20));
      b.consumeLiquid(Liquids.hydrogen, 1.5 / 60);
      b.pumpAmount = 80 / 60 / 4;
      b.liquidCapacity = 160;
      b.size = 2;
    });

    this.reinforcedConduit = def(H(new ArmoredConduitBlock('reinforced-conduit')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.beryllium, 2));
      b.botColor = new Color().setHex('2d2f39'); // Pal.darkestMetal
      b.leaks = true;
      b.liquidCapacity = 50;
      b.liquidPressure = 1.03;
      b.health = 250;
      b.researchCostMultiplier = 3;
      b.underBullets = true;
      b.explosivenessScale = b.flammabilityScale = 20 / 50;
    });

    this.reinforcedLiquidJunction = def(H(new LiquidJunctionBlock('reinforced-liquid-junction')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.graphite, 4, Items.beryllium, 8));
      b.buildCostMultiplier = 3;
      b.health = 250;
      this.reinforcedConduit.junctionReplacement = b;
      b.researchCostMultiplier = 1;
      b.solid = false;
      b.underBullets = true;
    });

    this.reinforcedBridgeConduit = def(H(new DirectionLiquidBridgeBlock('reinforced-bridge-conduit')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.graphite, 8, Items.beryllium, 20));
      b.range = 4;
      b.hasPower = false;
      b.liquidCapacity = 120;
      b.researchCostMultiplier = 1;
      b.underBullets = true;
      b.health = 250;
      b.explosivenessScale = b.flammabilityScale = 20 / 120;
      b.floating = true;
      this.reinforcedConduit.rotBridgeReplacement = b;
    });

    this.reinforcedLiquidRouter = def(H(new LiquidRouterBlock('reinforced-liquid-router')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.graphite, 8, Items.beryllium, 4));
      b.liquidCapacity = 150;
      b.liquidPadding = 3 / 4;
      b.researchCostMultiplier = 3;
      b.underBullets = true;
      b.solid = false;
      b.health = 250;
      b.explosivenessScale = b.flammabilityScale = 40 / 150;
    });

    this.reinforcedLiquidContainer = def(H(new LiquidRouterBlock('reinforced-liquid-container')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.tungsten, 10, Items.beryllium, 16));
      b.liquidCapacity = 1000;
      b.size = 2;
      b.liquidPadding = 6 / 4;
      b.researchCostMultiplier = 4;
      b.solid = true;
      b.health = 400;
    });

    this.reinforcedLiquidTank = def(H(new LiquidRouterBlock('reinforced-liquid-tank')), (b) => {
      b.setupRequirements(Category.liquid, withStacks(Items.tungsten, 40, Items.beryllium, 50));
      b.size = 3;
      b.solid = true;
      b.liquidCapacity = 2700;
      b.liquidPadding = 2;
      b.health = 900;
    });

    // endregion
    // region power ===========================================================

    this.powerNode = def(H(new PowerNodeBlock('power-node')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.copper, 2, Items.lead, 6));
      b.maxNodes = 10;
      b.laserRange = 6;
      b.underBullets = true;
      b.crushFragile = true;
    });

    this.powerNodeLarge = def(H(new PowerNodeBlock('power-node-large')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.titanium, 5, Items.lead, 10, Items.silicon, 3));
      b.size = 2;
      b.maxNodes = 15;
      b.laserRange = 15;
    });

    this.surgeTower = def(H(new PowerNodeBlock('surge-tower')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.titanium, 7, Items.lead, 10, Items.silicon, 15, Items.surgeAlloy, 15));
      b.size = 2;
      b.maxNodes = 2;
      b.laserRange = 40;
      b.schematicPriority = -15;
    });

    this.diode = def(H(new PowerDiodeBlock('diode')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.silicon, 10, Items.plastanium, 5, Items.metaglass, 10));
      // W10-B3 runtime wiring (PowerDiodeBuild — Java PowerDiode.java)
      b.buildType = () => new PowerDiodeBuild();
    });

    this.battery = def(H(new BatteryBlock('battery')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.copper, 5, Items.lead, 20));
      b.consumePowerBuffered(4000);
      b.baseExplosiveness = 1;
      // W10-D3 drawer wiring (Java Battery.java L40-46): default + DrawPower + -top
      attachDrawer(b, [dr.default(), dr.power(), dr.region('-top')]);
    });

    this.batteryLarge = def(H(new BatteryBlock('battery-large')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.titanium, 20, Items.lead, 50, Items.silicon, 30));
      b.size = 3;
      b.consumePowerBuffered(50000);
      b.baseExplosiveness = 5;
      // W10-D3 drawer wiring (Java Battery.java L40-46): default + DrawPower + -top
      attachDrawer(b, [dr.default(), dr.power(), dr.region('-top')]);
    });

    this.combustionGenerator = def(H(new ConsumeGeneratorBlock('combustion-generator')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.copper, 25, Items.lead, 15));
      b.powerProduction = 1;
      b.itemDuration = 120;
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.03;
      b.generateEffect = 'generatespark';

      // Java v160.8: generator explosions now scorch/ignite (Blocks.java
      // L2532-2534 — shake 1f, scorch 1, fireballs 3).
      b.explosionShake = 1;
      b.explosionScorchSize = 1;
      b.explosionFireballs = 3;

      b.consume(ConsumeItemFlammable());
      b.consume(new ConsumeItemExplodeDef());
      b.itemDurationMultipliers.set(Items.pyratite, 3);
      // W10-D3 drawer wiring (Java Blocks.java L2532): DrawDefault + DrawWarmupRegion
      attachDrawer(b, [dr.default(), dr.warmupRegion()]);
    });

    this.thermalGenerator = def(H(new ThermalGeneratorBlock('thermal-generator')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.copper, 40, Items.graphite, 35, Items.lead, 50, Items.silicon, 35, Items.metaglass, 40));
      b.powerProduction = 1.8;
      b.generateEffect = 'redgeneratespark';
      b.effectChance = 0.011;
      b.size = 2;
      b.floating = true;
      b.ambientSound = 'loopHum';
      b.ambientSoundVolume = 0.06;
    });

    this.steamGenerator = def(H(new ConsumeGeneratorBlock('steam-generator')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.copper, 35, Items.graphite, 25, Items.lead, 40, Items.silicon, 30));
      b.powerProduction = 5.5;
      b.itemDuration = 90;
      b.consumeLiquid(Liquids.water, 0.1);
      b.hasLiquids = true;
      b.size = 2;
      b.generateEffect = 'generatespark';
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.06;

      // Java v160.8: generator explosions now scorch/ignite (Blocks.java
      // L2566-2568 — shake 1f, scorch 2, fireballs 6).
      b.explosionShake = 1;
      b.explosionScorchSize = 2;
      b.explosionFireballs = 6;

      b.consume(ConsumeItemFlammable());
      b.consume(new ConsumeItemExplodeDef());
      b.itemDurationMultipliers.set(Items.pyratite, 3);
      // W10-D3 drawer wiring (Java Blocks.java L2562-2574)
      attachDrawer(b, [
        dr.default(),
        dr.warmupRegion(),
        tweak(dr.region('-turbine'), { rotateSpeed: 2 }),
        tweak(dr.region('-turbine'), { rotateSpeed: -2, rotation: 45 }),
        dr.region('-cap'),
        dr.liquidRegion(),
      ]);
    });

    this.differentialGenerator = def(H(new ConsumeGeneratorBlock('differential-generator')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.copper, 70, Items.titanium, 50, Items.lead, 100, Items.silicon, 65, Items.metaglass, 50));
      b.powerProduction = 18;
      b.itemDuration = 220;
      b.hasLiquids = true;
      b.hasItems = true;
      b.size = 3;
      b.ambientSound = 'loopDifferential';
      b.generateEffect = 'generatespark';
      b.ambientSoundVolume = 0.12;
      b.consumeItem(Items.pyratite);
      b.consumeLiquid(Liquids.cryofluid, 0.1);
      // W10-D3 drawer wiring (Java Blocks.java L2588): default + warmup + liquid region
      attachDrawer(b, [dr.default(), dr.warmupRegion(), dr.liquidRegion()]);
    });

    this.rtgGenerator = def(H(new ConsumeGeneratorBlock('rtg-generator')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.lead, 100, Items.silicon, 75, Items.phaseFabric, 25, Items.plastanium, 75, Items.thorium, 50));
      b.size = 2;
      b.powerProduction = 4.5;
      b.itemDuration = 60 * 14;
      b.envEnabled = Env.any;
      b.generateEffect = 'generatespark';
      b.itemDurationMultipliers.set(Items.phaseFabric, 210 / 14);
      b.consume(ConsumeItemRadioactive());
      // W10-D3 drawer wiring (Java Blocks.java L2603): DrawDefault + DrawWarmupRegion
      attachDrawer(b, [dr.default(), dr.warmupRegion()]);
    });

    this.solarPanel = def(H(new SolarGeneratorBlock('solar-panel')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.lead, 10, Items.silicon, 8));
      b.powerProduction = 0.12;
    });

    this.largeSolarPanel = def(H(new SolarGeneratorBlock('solar-panel-large')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.lead, 60, Items.silicon, 70, Items.phaseFabric, 15));
      b.size = 3;
      b.powerProduction = 1.6;
    });

    this.thoriumReactor = def(H(new NuclearReactorBlock('thorium-reactor')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.lead, 300, Items.silicon, 200, Items.graphite, 150, Items.thorium, 150, Items.metaglass, 50));
      b.ambientSound = 'loopThoriumReactor';
      b.ambientSoundVolume = 0.11;
      b.size = 3;
      // Java v160.8: thorium reactor rebalance (Blocks.java L2635-2644) —
      // health 700 -> 1400, heating 0.02 -> 0.005, coolantPower 0.125 (new,
      // was class-default 0.5), explosion rework (shake 4f / scorch 8 /
      // ignitionChance 0.5f / fireballs 11).
      b.health = 1400;
      b.itemDuration = 360;
      b.powerProduction = 15;
      b.heating = 0.005;
      b.coolantPower = 0.125;

      b.explosionShake = 4;
      b.explosionScorchSize = 8;
      b.explosionIgnitionChance = 0.5;
      b.explosionFireballs = 11;

      b.consumeItem(Items.thorium);
      // Java: consumeLiquid(cryofluid, heating / coolantPower) — 0.005/0.125
      // = 0.04 (same numeric value as the old 0.02/0.5).
      b.consumeLiquid(Liquids.cryofluid, 0.005 / 0.125).setUpdate(false);
    });

    this.impactReactor = def(H(new ImpactReactorBlock('impact-reactor')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.lead, 500, Items.silicon, 300, Items.graphite, 400, Items.thorium, 100, Items.surgeAlloy, 250, Items.metaglass, 250));
      b.size = 4;
      b.health = 900;
      b.powerProduction = 130;
      b.itemDuration = 140;
      b.ambientSound = 'loopPulse';
      b.ambientSoundVolume = 0.08;
      b.liquidCapacity = 80;
      b.consumePower(25);
      b.consumeItem(Items.blastCompound);
      b.consumeLiquid(Liquids.cryofluid, 0.25);
      // W10-B3 runtime wiring (ImpactReactorBuild — Java ImpactReactor.java +
      // PowerGenerator.java L29-40; the blocks-def defaults 40/900 do not match
      // the Java ctor, corrected here on my row)
      b.explosionRadius = 12; // Java PowerGenerator L29 default
      b.explosionDamage = 1900 * 4; // Java ImpactReactor ctor L38
      b.explosionMinWarmup = 0.3; // ctor L39
      b.explodeEffect = 'impactReactorExplosion'; // ctor L40
      b.explodeSound = 'explosionReactor2'; // ctor L41
      b.emitLight = true; // ctor L31 (DrawPlasma.load L21 also sets it)
      b.lightRadius = 115; // ctor L30
      b.timers = 7; // timerUse (Timers.use) needs >= 4 slots
      b.buildType = () => new ImpactReactorBuild();
      // W10-D3 drawer wiring (Java ImpactReactor.java L34): -bottom + DrawPlasma + default
      attachDrawer(b, [dr.region('-bottom'), dr.plasma(), dr.default()]);
    });

    // erekir

    this.beamNode = def(H(new BeamNodeBlock('beam-node')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.beryllium, 8));
      b.consumesPower = b.outputsPower = true;
      b.health = 90;
      b.range = 10;
      b.fogRadius = 1;
      b.researchCost = withStacks(Items.beryllium, 5);
      b.crushFragile = true;
      b.consumePowerBuffered(1000);
    });

    this.beamTower = def(H(new BeamNodeBlock('beam-tower')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.beryllium, 30, Items.oxide, 10, Items.silicon, 10));
      b.size = 3;
      b.consumesPower = b.outputsPower = true;
      b.range = 23;
      b.scaledHealth = 90;
      b.fogRadius = 2;
      b.consumePowerBuffered(40000);
    });

    this.beamLink = def(H(new LongPowerNodeBlock('beam-link')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.beryllium, 250, Items.silicon, 250, Items.oxide, 150, Items.carbide, 75, Items.surgeAlloy, 75, Items.phaseFabric, 75));
      b.size = 3;
      b.maxNodes = 1;
      b.laserRange = 500;
      b.autolink = false;
      b.sameBlockConnection = true;
      b.laserColor2 = new Color().setHex('ffd9c2');
      b.laserScale = 0.8;
      b.scaledHealth = 130;
      b.useLod = false;
    });

    this.turbineCondenser = def(H(new ThermalGeneratorBlock('turbine-condenser')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.beryllium, 60));
      b.attribute = 'steam';
      b.group = BlockGroup.liquids;
      b.displayEfficiencyScale = 1 / 9;
      b.minEfficiency = 9 - 0.0001;
      b.powerProduction = 3 / 9;
      b.displayEfficiency = false;
      b.generateEffect = 'turbinegenerate';
      b.effectChance = 0.04;
      b.size = 3;
      b.ambientSound = 'loopHum';
      b.ambientSoundVolume = 0.06;
      b.hasLiquids = true;
      b.outputLiquid = new LiquidStack(Liquids.water, 5 / 60 / 9);
      b.liquidCapacity = 20;
      b.fogRadius = 3;
      b.researchCost = withStacks(Items.beryllium, 15);
      // W10-D3 drawer wiring (Java Blocks.java L2700-2702): default + blur rotator
      attachDrawer(b, [dr.default(), tweak(dr.blurSpin('-rotator', 0.6 * 9), { blurThresh: 0.01 })]);
    });

    this.chemicalCombustionChamber = def(H(new ConsumeGeneratorBlock('chemical-combustion-chamber')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.graphite, 40, Items.tungsten, 20, Items.oxide, 40, Items.silicon, 30));
      b.powerProduction = 550 / 60;
      b.researchCost = withStacks(Items.graphite, 2000, Items.tungsten, 1000, Items.oxide, 10, Items.silicon, 1500);
      b.consume(new ConsumeLiquidsDef(LiquidStack.with(Liquids.ozone, 2 / 60, Liquids.arkycite, 40 / 60)));
      b.size = 3;
      b.generateEffect = 'none';
      b.liquidCapacity = 20 * 5;
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.06;
      // W10-D3 drawer wiring (Java Blocks.java L2717-2724)
      attachDrawer(b, [
        dr.region('-bottom'),
        tweak(new DrawPistons(), { sinMag: 3, sinScl: 5 }),
        dr.region('-mid'),
        dr.liquidTile(Liquids.arkycite, 37 / 4),
        dr.default(),
        tweak(dr.glow(), { alpha: 1, glowScale: 5, color: new Color().setHex('c967b099') }),
      ]);
    });

    this.pyrolysisGenerator = def(H(new ConsumeGeneratorBlock('pyrolysis-generator')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.graphite, 100, Items.carbide, 60, Items.oxide, 60, Items.silicon, 100));
      b.powerProduction = 1400 / 60;
      b.consume(new ConsumeLiquidsDef(LiquidStack.with(Liquids.slag, 20 / 60, Liquids.arkycite, 40 / 60)));
      b.size = 3;
      b.liquidCapacity = 30 * 5;
      b.outputLiquid = new LiquidStack(Liquids.water, 20 / 60);
      b.generateEffect = 'none';
      b.ambientSound = 'loopSmelter';
      b.ambientSoundVolume = 0.06;
      b.researchCostMultiplier = 0.4;
      // W10-D3 drawer wiring (Java Blocks.java L2737-2746; glow color Pal.slagOrange)
      attachDrawer(b, [
        dr.region('-bottom'),
        tweak(new DrawPistons(), { sinMag: 2.75, sinScl: 5, sides: 8, sideOffset: Math.PI / 2 }),
        dr.region('-mid'),
        dr.liquidTile(Liquids.arkycite, 38 / 4),
        dr.default(),
        tweak(dr.glow(), { alpha: 1, glowScale: 5, color: new Color().setHex('ffa166') }),
      ]);
    });

    this.fluxReactor = def(H(new VariableReactorBlock('flux-reactor')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.graphite, 240, Items.carbide, 60, Items.oxide, 80, Items.silicon, 480, Items.surgeAlloy, 120));
      b.powerProduction = 18000 / 60;
      b.maxHeat = 150;
      b.consumeLiquid(Liquids.cyanogen, 9 / 60);
      b.liquidCapacity = 30;
      b.explosionMinWarmup = 0.5;
      b.explosionRadius = 17;
      b.explosionDamage = 2500;
      b.ambientSound = 'loopFlux';
      b.ambientSoundVolume = 0.15;
      b.size = 5;
      // W10-B1 runtime wiring (Java VariableReactorBuild — heat→power + instability)
      pinHeatBuild(b, () => new VariableReactorBuild());
      // W10-D3 drawer wiring (Java Blocks.java L2780-2796; the flash after the
      // chain is VariableReactor.java L102-114 — see drawers.fluxReactorFlash)
      attachDrawer(b, [
        dr.region('-bottom'),
        dr.liquidTile(Liquids.cyanogen),
        dr.region('-mid'),
        tweak(new DrawSoftParticles(), { alpha: 0.35, particleRad: 12, particleSize: 9, particleLife: 120, particles: 27 }),
        dr.default(),
        dr.heatInput(),
        tweak(dr.glow('-ventglow'), { color: new Color().setHex('32603a') }),
      ], fluxReactorFlash);
    });

    this.neoplasiaReactor = def(H(new HeaterGeneratorBlock('neoplasia-reactor')), (b) => {
      b.setupRequirements(Category.power, withStacks(Items.tungsten, 750, Items.carbide, 300, Items.oxide, 150, Items.silicon, 500, Items.phaseFabric, 150, Items.surgeAlloy, 200));
      b.size = 5;
      b.liquidCapacity = 80;
      b.outputLiquid = new LiquidStack(Liquids.neoplasm, 20 / 60);
      b.explodeOnFull = true;
      b.heatOutput = 60;
      b.consumeLiquid(Liquids.arkycite, 80 / 60);
      b.consumeLiquid(Liquids.water, 10 / 60);
      b.consumeItem(Items.phaseFabric);
      b.itemDuration = 60 * 3;
      b.itemCapacity = 10;
      b.explosionRadius = 9;
      b.explosionDamage = 2000;
      b.explodeEffect = 'bigShockwave';
      b.explodeSound = 'explosionReactorNeoplasm';
      b.powerProduction = 140;
      b.ambientSound = 'loopBio';
      b.ambientSoundVolume = 0.2;
      b.explosionPuddles = 80;
      b.explosionPuddleRange = 8 * 7; // tilesize * 7
      b.explosionPuddleLiquid = Liquids.neoplasm;
      b.explosionPuddleAmount = 200;
      b.explosionMinWarmup = 0.5;
      b.consumeEffect = 'neoplasiaSmoke';
      // W10-B1 runtime wiring (Java HeaterGeneratorBuild — power + 60 heat output)
      pinHeatBuild(b, () => new HeaterGeneratorBuild());
      // W10-D3 drawer wiring (Java Blocks.java L2834-2860)
      attachDrawer(b, [
        dr.region('-bottom'),
        dr.liquidTile(Liquids.arkycite, 3),
        tweak(new DrawCircles(), { color: new Color().setHex('feb380').aof(0.8), strokeMax: 3.25, radius: 65 / 4, amount: 5, timeScl: 200 }),
        dr.region('-center'),
        tweak(new DrawCells(), { color: new Color().setHex('c33e2b'), particleColorFrom: new Color().setHex('e8803f'), particleColorTo: new Color().setHex('8c1225'), particles: 50, range: 4 }),
        dr.default(),
        dr.heatOutput(),
        tweak(dr.glow('-glow'), { color: new Color().setHex('70170b'), alpha: 0.7 }),
      ]);
    });

    // endregion power

    // region production ======================================================

    this.mechanicalDrill = def(H(new GenericDrill('mechanical-drill')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.copper, 12));
      b.tier = 2;
      b.drillTime = 600;
      b.size = 2;
      // mechanical drill doesn't work in space
      b.envEnabled ^= Env.space;
      b.researchCost = withStacks(Items.copper, 10);
      b.consumeLiquid(Liquids.water, 0.05).boost();
    });

    this.pneumaticDrill = def(H(new GenericDrill('pneumatic-drill')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.copper, 18, Items.graphite, 10));
      b.tier = 3;
      b.drillTime = 400;
      b.size = 2;
      b.consumeLiquid(Liquids.water, 3.5 / 60).boost();
    });

    this.laserDrill = def(H(new GenericDrill('laser-drill')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.copper, 35, Items.graphite, 30, Items.silicon, 30, Items.titanium, 20));
      b.drillTime = 280;
      b.size = 3;
      b.hasPower = true;
      b.tier = 4;
      b.updateEffect = 'pulverizeMedium';
      b.drillEffect = 'mineBig';
      b.consumePower(1.1);
      b.consumeLiquid(Liquids.water, 0.08).boost();
    });

    this.blastDrill = def(H(new GenericDrill('blast-drill')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.copper, 65, Items.silicon, 60, Items.titanium, 50, Items.thorium, 75));
      b.drillTime = 280;
      b.size = 4;
      b.drawRim = true;
      b.hasPower = true;
      b.tier = 5;
      b.updateEffect = 'pulverizeRed';
      b.updateEffectChance = 0.03;
      b.drillEffect = 'mineHuge';
      b.rotateSpeed = 6;
      b.warmupSpeed = 0.01;
      b.itemCapacity = 20;
      // more than the laser drill
      b.liquidBoostIntensity = 1.8;
      b.consumePower(3);
      b.consumeLiquid(Liquids.water, 0.1).boost();
    });

    this.waterExtractor = def(H(new SolidPumpBlock('water-extractor')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.metaglass, 30, Items.graphite, 30, Items.lead, 30, Items.copper, 30));
      b.result = Liquids.water;
      b.pumpAmount = 0.11;
      b.size = 2;
      b.liquidCapacity = 40;
      b.rotateSpeed = 1.4;
      b.attribute = 'water';
      b.envRequired |= Env.groundWater;
      b.consumePower(1.5);
    });

    this.cultivator = def(H(new AttributeCrafter('cultivator')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.copper, 25, Items.lead, 25, Items.silicon, 10));
      b.outputItem = new ItemStack(Items.sporePod, 1);
      b.craftTime = 100;
      b.size = 2;
      b.hasLiquids = true;
      b.hasPower = true;
      b.hasItems = true;
      b.liquidCapacity = 80;
      b.craftEffect = 'none';
      b.envRequired |= Env.spores;
      b.attribute = 'spores';
      b.ambientSound = 'loopCultivator';
      b.ambientSoundVolume = 0.075;
      b.legacyReadWarmup = true;
      // W10-D3 drawer wiring (Java Blocks.java L2952-2958)
      attachDrawer(b, [dr.region('-bottom'), dr.liquidTile(Liquids.water), dr.default(), new DrawCultivator(), dr.region('-top')]);
      b.maxBoost = 2;
      b.consumePower(80 / 60);
      b.consumeLiquid(Liquids.water, 18 / 60);
    });

    this.oilExtractor = def(H(new FrackerBlock('oil-extractor')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.copper, 150, Items.graphite, 175, Items.lead, 115, Items.thorium, 115, Items.silicon, 75));
      b.result = Liquids.oil;
      b.updateEffect = 'pulverize';
      b.updateEffectChance = 0.05;
      b.pumpAmount = 0.25;
      b.size = 3;
      b.liquidCapacity = 40;
      b.attribute = 'oil';
      b.baseEfficiency = 0;
      b.itemUseTime = 60;
      b.consumeItem(Items.sand);
      b.consumePower(3);
      b.consumeLiquid(Liquids.water, 0.15);
    });

    this.ventCondenser = def(H(new AttributeCrafter('vent-condenser')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.graphite, 20, Items.beryllium, 60));
      b.attribute = 'steam';
      b.group = BlockGroup.liquids;
      b.minEfficiency = 9 - 0.0001;
      b.baseEfficiency = 0;
      b.displayEfficiency = false;
      b.craftEffect = 'turbinegenerate';
      // W10-D3 drawer wiring (Java Blocks.java L2990)
      attachDrawer(b, [dr.region('-bottom'), dr.blurSpin('-rotator', 6), dr.region('-mid'), dr.liquidTile(Liquids.water, 38 / 4), dr.default()]);
      b.craftTime = 120;
      b.size = 3;
      b.ambientSound = 'loopHum';
      b.ambientSoundVolume = 0.06;
      b.hasLiquids = true;
      b.boostScale = 1 / 9;
      b.itemCapacity = 0;
      b.outputLiquid = new LiquidStack(Liquids.water, 30 / 60);
      b.consumePower(0.5);
      b.liquidCapacity = 60;
    });

    this.cliffCrusher = def(H(new WallCrafterBlock('cliff-crusher')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.graphite, 25, Items.beryllium, 20));
      b.consumePower(11 / 60);
      b.drillTime = 110;
      b.size = 2;
      b.attribute = 'sand';
      b.output = Items.sand;
      b.fogRadius = 2;
      b.researchCost = withStacks(Items.beryllium, 100, Items.graphite, 40);
      b.ambientSound = 'loopDrill';
      b.ambientSoundVolume = 0.04;
    });

    this.largeCliffCrusher = def(H(new WallCrafterBlock('large-cliff-crusher')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.silicon, 80, Items.surgeAlloy, 15, Items.beryllium, 100, Items.tungsten, 50));
      b.consumePower(1);
      b.drillTime = 48;
      b.size = 3;
      b.attribute = 'sand';
      b.output = Items.sand;
      b.fogRadius = 3;
      b.ambientSound = 'loopDrill';
      b.ambientSoundVolume = 0.08;
      b.consumeLiquid(Liquids.hydrogen, 1 / 60);
      b.itemConsumer = b.consumeItem(Items.graphite).boost();
      b.itemCapacity = 20;
      b.boostItemUseTime = 60 / 0.75;
      // alternatively, boost using nitrogen:
      // b.consumeLiquid(Liquids.nitrogen, 3 / 60).boost();
    });

    this.plasmaBore = def(H(new BeamDrillBlock('plasma-bore')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.beryllium, 40));
      b.consumePower(0.15);
      b.drillTime = 160;
      b.tier = 3;
      b.size = 2;
      b.range = 5;
      b.fogRadius = 3;
      b.researchCost = withStacks(Items.beryllium, 10);
      b.consumeLiquid(Liquids.hydrogen, 0.25 / 60).boost();
    });

    this.largePlasmaBore = def(H(new BeamDrillBlock('large-plasma-bore')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.silicon, 100, Items.oxide, 25, Items.beryllium, 100, Items.tungsten, 70));
      b.consumePower(0.8);
      b.drillTime = 100;
      b.tier = 5;
      b.size = 3;
      b.range = 6;
      b.fogRadius = 4;
      b.laserWidth = 0.7;
      b.itemCapacity = 20;
      b.consumeLiquid(Liquids.hydrogen, 0.5 / 60);
      b.consumeLiquid(Liquids.nitrogen, 3 / 60).boost();
      b.researchCost = withStacks(Items.silicon, 1500, Items.oxide, 200, Items.beryllium, 3000, Items.tungsten, 1200);
    });

    this.impactDrill = def(H(new BurstDrillBlock('impact-drill')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.silicon, 70, Items.beryllium, 90, Items.graphite, 60));
      b.drillTime = 60 * 12;
      b.size = 4;
      b.hasPower = true;
      b.tier = 6;
      // drillEffect: MultiEffect(mineImpact, drillSteam, mineImpactWave[redLight, 40]) — kept as base name
      b.drillEffect = 'mineImpact';
      b.shake = 4;
      b.itemCapacity = 40;
      // can't mine thorium for balance reasons, needs better drill
      b.blockedItem = Items.thorium;
      b.researchCostMultiplier = 0.5;
      b.drillMultipliers.set(Items.beryllium, 2);
      b.liquidBoostIntensity = 1.75;
      b.fogRadius = 4;
      b.consumePower(160 / 60);
      b.consumeLiquid(Liquids.water, 10 / 60);
      b.consumeLiquid(Liquids.ozone, 3 / 60).boost();
    });

    this.eruptionDrill = def(H(new BurstDrillBlock('eruption-drill')), (b) => {
      b.setupRequirements(Category.production, withStacks(Items.silicon, 300, Items.oxide, 20, Items.tungsten, 250, Items.thorium, 150));
      b.drillTime = 281.25;
      b.size = 5;
      b.hasPower = true;
      b.tier = 7;
      // drillEffect: MultiEffect(mineImpact, drillSteam, dynamicSpikes[hydrogen], mineImpactWave[hydrogen, 45]) — kept as base name
      b.drillEffect = 'mineImpact';
      b.shake = 4;
      b.itemCapacity = 60;
      b.arrowOffset = 2;
      b.arrowSpacing = 5;
      b.arrows = 2;
      b.glowColor.a = 0.6;
      b.fogRadius = 5;
      b.drillMultipliers.set(Items.beryllium, 2);
      b.liquidBoostIntensity = 2;
      b.consumePower(6);
      b.consumeLiquid(Liquids.hydrogen, 4 / 60);
      b.consumeLiquid(Liquids.cyanogen, 0.75 / 60).boost();
    });

    // endregion
    // region storage =========================================================

    this.coreShard = def(H(new CoreBlockDef('core-shard')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.coreZoneOnly, withStacks(Items.copper, 1000, Items.lead, 800));
      b.alwaysUnlocked = true;
      b.isFirstTier = true;
      b.unitType = 'alpha';
      b.health = 1100;
      b.itemCapacity = 4000;
      b.size = 3;
      b.buildCostMultiplier = 2;
      b.unitCapModifier = 8;
    });

    this.coreFoundation = def(H(new CoreBlockDef('core-foundation')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.copper, 3000, Items.lead, 3000, Items.silicon, 2000));
      b.unitType = 'beta';
      b.health = 3500;
      b.itemCapacity = 9000;
      b.size = 4;
      b.thrusterLength = 34 / 4;
      b.unitCapModifier = 16;
      b.researchCostMultiplier = 0.07;
    });

    this.coreNucleus = def(H(new CoreBlockDef('core-nucleus')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.copper, 8000, Items.lead, 8000, Items.silicon, 5000, Items.thorium, 4000));
      b.unitType = 'gamma';
      b.health = 6000;
      b.itemCapacity = 13000;
      b.size = 5;
      b.thrusterLength = 40 / 4;
      b.unitCapModifier = 24;
      b.researchCostMultiplier = 0.11;
    });

    this.coreBastion = def(H(new CoreBlockDef('core-bastion')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.graphite, 1000, Items.silicon, 1000, Items.beryllium, 800));
      b.isFirstTier = true;
      b.unitType = 'evoke';
      b.health = 4500;
      b.itemCapacity = 2000;
      b.size = 4;
      b.thrusterLength = 34 / 4;
      b.armor = 5;
      b.alwaysUnlocked = true;
      b.incinerateNonBuildable = true;
      b.requiresCoreZone = true;
      b.buildCostMultiplier = 0.7;
      b.unitCapModifier = 15;
      b.researchCostMultiplier = 0.07;
    });

    this.coreCitadel = def(H(new CoreBlockDef('core-citadel')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.silicon, 4000, Items.beryllium, 4000, Items.tungsten, 3000, Items.oxide, 1000));
      b.unitType = 'incite';
      b.health = 16000;
      b.itemCapacity = 3000;
      b.size = 5;
      b.thrusterLength = 40 / 4;
      b.armor = 10;
      b.incinerateNonBuildable = true;
      b.buildCostMultiplier = 0.7;
      b.requiresCoreZone = true;
      b.unitCapModifier = 15;
      b.researchCostMultipliers.set(Items.silicon, 0.5);
      b.researchCostMultiplier = 0.17;
    });

    this.coreAcropolis = def(H(new CoreBlockDef('core-acropolis')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.beryllium, 6000, Items.silicon, 5000, Items.tungsten, 5000, Items.carbide, 3000, Items.oxide, 3000));
      b.unitType = 'emanate';
      b.health = 30000;
      b.itemCapacity = 4000;
      b.size = 6;
      b.thrusterLength = 48 / 4;
      b.armor = 15;
      b.incinerateNonBuildable = true;
      b.buildCostMultiplier = 0.7;
      b.requiresCoreZone = true;
      b.unitCapModifier = 15;
      b.researchCostMultipliers.set(Items.silicon, 0.4);
      b.researchCostMultiplier = 0.1;
    });

    this.container = def(H(new StorageBlock('container')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.titanium, 100));
      b.size = 2;
      b.itemCapacity = 300;
      b.scaledHealth = 55;
    });

    this.vault = def(H(new StorageBlock('vault')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.titanium, 250, Items.thorium, 125));
      b.size = 3;
      b.itemCapacity = 1000;
      b.scaledHealth = 55;
    });

    this.reinforcedContainer = def(H(new StorageBlock('reinforced-container')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.tungsten, 30, Items.graphite, 40));
      b.size = 2;
      b.itemCapacity = 160;
      b.scaledHealth = 120;
      b.coreMerge = false;
    });

    this.reinforcedVault = def(H(new StorageBlock('reinforced-vault')), (b) => {
      b.setupRequirements(Category.effect, withStacks(Items.tungsten, 125, Items.thorium, 70, Items.beryllium, 100));
      b.size = 3;
      b.itemCapacity = 900;
      b.scaledHealth = 120;
      b.coreMerge = false;
    });

    // endregion

    // region turrets =========================================================
    // Bullet colors/trails and DrawTurret drawer parts are Java-only visual
    // metadata (see file header); ammo entries keep gameplay stats as AmmoData.

    this.duo = def(H(new ItemTurretBlock('duo')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 35));
      b.ammo(Items.copper, {
        type: 'BasicBulletType', speed: 2.5, damage: 9, width: 7, height: 9, lifetime: 60, ammoMultiplier: 2,
        hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.graphite, {
        type: 'BasicBulletType', speed: 3.5, damage: 18, width: 9, height: 12, ammoMultiplier: 4, lifetime: 60,
        reloadMultiplier: 0.8, rangeChange: 16, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.silicon, {
        type: 'BasicBulletType', speed: 3, damage: 12, width: 7, height: 9, homingPower: 0.2,
        reloadMultiplier: 1.5, ammoMultiplier: 5, lifetime: 60, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.shootPattern = { type: 'ShootAlternate', spread: 3.5 };
      b.recoils = 2;
      b.shootSound = 'shootDuo';
      b.recoil = 0.5;
      b.shootY = 3;
      b.reload = 20;
      b.range = 160;
      b.shootCone = 15;
      b.ammoUseEffect = 'casing1';
      b.health = 250;
      b.inaccuracy = 2;
      b.rotateSpeed = 10;
      b.coolant = b.consume(new ConsumeCoolantDef(0.1));
      b.coolantMultiplier = 10;
      b.researchCostMultiplier = 0.05;
      b.depositCooldown = 2.0;
      b.limitRangeMargin = 5;
    });

    this.scatter = def(H(new ItemTurretBlock('scatter')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 85, Items.lead, 45));
      b.ammo(Items.scrap, {
        type: 'FlakBulletType', speed: 4, damage: 3, lifetime: 60, ammoMultiplier: 5, shootEffect: 'shootSmall',
        reloadMultiplier: 0.5, width: 6, height: 8, hitEffect: 'flakExplosion', splashDamage: 22 * 1.5, splashDamageRadius: 24,
      });
      b.ammo(Items.lead, {
        type: 'FlakBulletType', speed: 4.2, damage: 3, lifetime: 60, ammoMultiplier: 4, shootEffect: 'shootSmall',
        width: 6, height: 8, hitEffect: 'flakExplosion', splashDamage: 27 * 1.5, splashDamageRadius: 15,
      });
      b.ammo(Items.metaglass, {
        type: 'FlakBulletType', speed: 4, damage: 3, lifetime: 60, ammoMultiplier: 5, shootEffect: 'shootSmall',
        reloadMultiplier: 0.8, width: 6, height: 8, hitEffect: 'flakExplosion', splashDamage: 30 * 1.5,
        splashDamageRadius: 20, fragBullets: 6, fragDamage: 5,
      });
      b.reload = 18;
      b.range = 220;
      b.size = 2;
      b.targetGround = false;
      b.shootPattern = { type: 'ShootPattern', shots: 2, shotDelay: 5 };
      b.recoil = 1;
      b.rotateSpeed = 15;
      b.inaccuracy = 17;
      b.shootCone = 35;
      b.scaledHealth = 200;
      b.shootSound = 'shootScatter';
      b.coolant = b.consume(new ConsumeCoolantDef(0.2));
      b.researchCostMultiplier = 0.05;
      b.depositCooldown = 0.5;
      b.limitRangeMargin = 2;
    });

    this.scorch = def(H(new ItemTurretBlock('scorch')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 25, Items.graphite, 22));
      b.ammo(Items.coal, {
        type: 'BulletType', speed: 3.35, damage: 17, ammoMultiplier: 3, lifetime: 18, pierce: true,
        collidesAir: false, status: StatusEffects.burning, statusDuration: 60 * 4,
        hitSize: 7, hittable: false,
        shootEffect: 'shootSmallFlame', hitEffect: 'hitFlameSmall', despawnEffect: 'none',
      });
      b.ammo(Items.pyratite, {
        type: 'BulletType', speed: 4, damage: 30, ammoMultiplier: 10, lifetime: 18, pierce: true,
        collidesAir: false, status: StatusEffects.burning, statusDuration: 60 * 10,
        hitSize: 7, hittable: false,
        shootEffect: 'shootPyraFlame', hitEffect: 'hitFlameSmall', despawnEffect: 'none',
      });
      b.recoil = 0;
      b.reload = 6;
      b.coolantMultiplier = 1.5;
      b.range = 60;
      b.shootY = 3;
      b.shootCone = 50;
      b.targetAir = false;
      b.ammoUseEffect = 'none';
      b.health = 400;
      b.shootSound = 'shootFlame';
      b.coolant = b.consume(new ConsumeCoolantDef(0.1));
      b.depositCooldown = 1.0;
    });

    this.hail = def(H(new ItemTurretBlock('hail')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 40, Items.graphite, 17));
      b.ammo(Items.graphite, {
        type: 'ArtilleryBulletType', speed: 3, damage: 20, knockback: 0.8, lifetime: 80, width: 11, height: 11,
        collidesTiles: false, splashDamageRadius: 25 * 0.75, splashDamage: 33,
        hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.silicon, {
        type: 'ArtilleryBulletType', speed: 3, damage: 20, knockback: 0.8, lifetime: 80, width: 11, height: 11,
        collidesTiles: false, splashDamageRadius: 25 * 0.75, splashDamage: 33, reloadMultiplier: 1.2,
        ammoMultiplier: 3, homingPower: 0.08, homingRange: 50, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.pyratite, {
        type: 'ArtilleryBulletType', speed: 3, damage: 25, hitEffect: 'blastExplosion', knockback: 0.8, lifetime: 80,
        width: 13, height: 13, collidesTiles: false, splashDamageRadius: 25 * 0.75, splashDamage: 45,
        status: StatusEffects.burning, statusDuration: 60 * 12, ammoMultiplier: 4, makeFire: true,
        despawnEffect: 'hitBulletColor',
      });
      b.targetAir = false;
      b.reload = 60;
      b.recoil = 2;
      b.range = 235;
      b.inaccuracy = 1;
      b.shootCone = 10;
      b.health = 260;
      b.shootSound = 'shootArtillerySmall';
      b.coolant = b.consume(new ConsumeCoolantDef(0.1));
      b.coolantMultiplier = 10;
      b.depositCooldown = 2.0;
      b.limitRangeMargin = 0;
    });

    this.wave = def(H(new LiquidTurretBlock('wave')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.metaglass, 45, Items.lead, 75, Items.copper, 25));
      // LiquidBulletType ctor: super(3.5f, 0) + drag 0.01/knockback 0.55/
      // lifetime 34/statusDuration 60*2 defaults (per-ammo overrides below).
      b.ammo(Liquids.water, {
        type: 'LiquidBulletType', speed: 3.5, damage: 0, lifetime: 34, knockback: 0.7, drag: 0.01,
        statusDuration: 60 * 2, ammoMultiplier: 1,
      });
      b.ammo(Liquids.slag, {
        type: 'LiquidBulletType', speed: 3.5, damage: 4, lifetime: 34, knockback: 0.55, drag: 0.01,
        statusDuration: 60 * 2, ammoMultiplier: 1,
      });
      b.ammo(Liquids.cryofluid, {
        type: 'LiquidBulletType', speed: 3.5, damage: 0, lifetime: 34, knockback: 0.55, drag: 0.01,
        statusDuration: 60 * 2, ammoMultiplier: 1,
      });
      b.ammo(Liquids.oil, {
        type: 'LiquidBulletType', speed: 3.5, damage: 0, lifetime: 34, knockback: 0.55, drag: 0.01,
        statusDuration: 60 * 2, ammoMultiplier: 1,
      });
      b.size = 2;
      b.recoil = 0;
      b.reload = 3;
      b.inaccuracy = 5;
      b.shootCone = 50;
      b.liquidCapacity = 10;
      b.shootEffect = 'shootLiquid';
      b.range = 110;
      b.scaledHealth = 250;
      b.flags.add(BlockFlag.extinguisher);
    });

    this.lancer = def(H(new PowerTurretBlock('lancer')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 60, Items.lead, 70, Items.silicon, 60, Items.titanium, 30));
      b.range = 165;
      b.shootPattern = { type: 'ShootPattern', firstShotDelay: 40 };
      b.recoil = 2;
      b.reload = 80;
      b.shake = 2;
      b.shootEffect = 'lancerLaserShoot';
      b.smokeEffect = 'none';
      b.heatColor = Color.red.cpy();
      b.size = 2;
      b.scaledHealth = 280;
      b.targetAir = false;
      b.moveWhileCharging = false;
      b.accurateDelay = false;
      b.shootSound = 'shootLancer';
      b.coolant = b.consume(new ConsumeCoolantDef(0.2));
      b.chargeSound = 'chargeLancer';
      b.consumePower(6);
      b.shootType = {
        type: 'LaserBulletType', speed: 0, damage: 140, length: 173, lifetime: 16, pierceCap: 4,
        collidesAir: false, ammoMultiplier: 1, buildingDamageMultiplier: 0.25, armorMultiplier: 4, hitEffect: 'hitLancer',
        // Java: chargeEffect = new MultiEffect(Fx.lancerLaserCharge, Fx.lancerLaserChargeBegin)
        // (Blocks.java L3587)
        chargeEffect: ['lancerLaserCharge', 'lancerLaserChargeBegin'],
      };
    });

    this.arc = def(H(new PowerTurretBlock('arc')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 50, Items.lead, 50));
      b.shootType = {
        // Java v160.8: arc damage 20 -> 12, buildingDamageMultiplier 0.25 ->
        // 0.4, +pierceCap 5 (Blocks.java L3623-3630; the nested lightningType
        // mirrors 0.25 -> 0.4 but is not modeled here — behavior layer).
        type: 'LightningBulletType', speed: 0, damage: 12, lightningLength: 25, collidesAir: false,
        ammoMultiplier: 1, buildingDamageMultiplier: 0.4, pierceCap: 5,
      };
      b.researchCostMultiplier = 1 / 3;
      b.reload = 35;
      b.shootCone = 40;
      b.rotateSpeed = 8;
      b.targetAir = false;
      b.range = 90;
      b.shootEffect = 'lightningShoot';
      b.heatColor = Color.red.cpy();
      b.recoil = 1;
      b.size = 1;
      b.health = 260;
      b.shootSound = 'shootArc';
      b.consumePower(3.3);
      b.coolant = b.consume(new ConsumeCoolantDef(0.1));
      // Java v160.8: arc coolant multiplier (Blocks.java L3659, 30f).
      b.coolantMultiplier = 30;
    });

    this.parallax = def(H(new TractorBeamTurretBlock('parallax')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.silicon, 160, Items.titanium, 110, Items.graphite, 50));
      b.hasPower = true;
      b.size = 2;
      b.force = 16;
      b.scaledForce = 9;
      b.range = 300;
      b.damage = 0.5;
      b.scaledHealth = 160;
      b.rotateSpeed = 12;
      b.consumePower(3.3);
    });

    this.swarmer = def(H(new ItemTurretBlock('swarmer')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.graphite, 35, Items.titanium, 35, Items.plastanium, 45, Items.silicon, 30));
      b.ammo(Items.blastCompound, {
        type: 'MissileBulletType', speed: 3.7, damage: 10, width: 8, height: 8, splashDamageRadius: 30,
        splashDamage: 30 * 1.5, ammoMultiplier: 5, hitEffect: 'blastExplosion', despawnEffect: 'blastExplosion',
        status: StatusEffects.blasted,
      });
      b.ammo(Items.pyratite, {
        type: 'MissileBulletType', speed: 3.7, damage: 12, width: 7, height: 8, homingPower: 0.08,
        splashDamageRadius: 20, splashDamage: 30 * 1.5, ammoMultiplier: 5, hitEffect: 'blastExplosion',
        status: StatusEffects.burning, makeFire: true,
      });
      b.ammo(Items.surgeAlloy, {
        type: 'MissileBulletType', speed: 3.7, damage: 18, width: 8, height: 8, splashDamageRadius: 25,
        splashDamage: 25 * 1.4, hitEffect: 'blastExplosion', despawnEffect: 'blastExplosion', ammoMultiplier: 4,
        lightning: 2, lightningDamage: 10, lightningLength: 10,
      });
      b.shootPattern = {
        type: 'ShootBarrel',
        barrelX: [-4, 0, 4], barrelY: [-1.25, 0, -1.25], barrelRot: [0, 0, 0],
        shots: 4, shotDelay: 5,
      };
      b.shootY = 4.5;
      b.reload = (60 * 4) / 7;
      b.inaccuracy = 10;
      b.range = 240;
      b.consumeAmmoOnce = false;
      b.size = 2;
      b.scaledHealth = 300;
      b.shootSound = 'shootMissile';
      b.envEnabled |= Env.space;
      // Java v160.8: swarmer can now rotate to track targets (Blocks.java L3746).
      b.rotateSpeed = 4;
      b.limitRangeMargin = 5;
      b.coolant = b.consume(new ConsumeCoolantDef(0.3));
      b.depositCooldown = 2.0;
    });

    this.salvo = def(H(new ItemTurretBlock('salvo')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 100, Items.graphite, 80, Items.titanium, 50));
      b.ammo(Items.copper, {
        type: 'BasicBulletType', speed: 2.5, damage: 15, width: 7, height: 9, lifetime: 60, ammoMultiplier: 5,
        armorMultiplier: 1.5, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.graphite, {
        type: 'BasicBulletType', speed: 3.5, damage: 31, width: 9, height: 12, ammoMultiplier: 4, lifetime: 60,
        reloadMultiplier: 0.8, rangeChange: 4 * 8, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.pyratite, {
        type: 'BasicBulletType', speed: 3.2, damage: 25, width: 10, height: 12, status: StatusEffects.burning,
        hitEffect: 'hitBulletColor', ammoMultiplier: 5, splashDamage: 15, splashDamageRadius: 22, lifetime: 60,
        makeFire: true,
      });
      b.ammo(Items.silicon, {
        type: 'BasicBulletType', speed: 3, damage: 23, width: 8, height: 10, homingPower: 0.2,
        reloadMultiplier: 1.5, ammoMultiplier: 5, lifetime: 60, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.thorium, {
        type: 'BasicBulletType', speed: 4, damage: 28, width: 8, height: 13, shootEffect: 'shootBig',
        smokeEffect: 'shootBigSmoke', ammoMultiplier: 4, lifetime: 60, armorMultiplier: 0.8,
        hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.size = 2;
      b.range = 190;
      b.reload = 29;
      b.consumeAmmoOnce = false;
      b.ammoEjectBack = 3;
      b.recoil = 0;
      b.shake = 1;
      b.shootPattern = { type: 'ShootPattern', shots: 4, shotDelay: 3 };
      b.ammoUseEffect = 'casing2';
      b.scaledHealth = 240;
      b.shootSound = 'shootSalvo';
      b.limitRangeMargin = 9; // limitRange()
      b.coolant = b.consume(new ConsumeCoolantDef(0.2));
      b.depositCooldown = 2.0;
    });

    this.segment = def(H(new PointDefenseTurretBlock('segment')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.silicon, 130, Items.thorium, 80, Items.phaseFabric, 40, Items.titanium, 40));
      b.scaledHealth = 250;
      b.range = 180;
      b.hasPower = true;
      b.consumePower(8);
      b.size = 2;
      b.shootLength = 5;
      b.bulletDamage = 30;
      b.reload = 8;
      b.envEnabled |= Env.space;
      // W10-C1 runtime wiring (PointDefenseTurretBuild — shoots down bullets)
      b.timers = 7;
      b.buildType = () => new PointDefenseTurretBuild();
    });

    this.tsunami = def(H(new LiquidTurretBlock('tsunami')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.metaglass, 100, Items.lead, 400, Items.titanium, 250, Items.thorium, 100));
      b.ammo(Liquids.water, {
        type: 'LiquidBulletType', speed: 4, damage: 0.2, lifetime: 49, knockback: 1.7, ammoMultiplier: 0.4, statusDuration: 60 * 4,
      });
      b.ammo(Liquids.slag, {
        type: 'LiquidBulletType', speed: 4, damage: 4.75, lifetime: 49, knockback: 1.3, ammoMultiplier: 0.4, statusDuration: 60 * 4,
      });
      b.ammo(Liquids.cryofluid, {
        type: 'LiquidBulletType', speed: 4, damage: 0.2, lifetime: 49, knockback: 1.3, ammoMultiplier: 0.4, statusDuration: 60 * 4,
      });
      b.ammo(Liquids.oil, {
        type: 'LiquidBulletType', speed: 4, damage: 0.2, lifetime: 49, knockback: 1.3, ammoMultiplier: 0.4, statusDuration: 60 * 4,
      });
      b.size = 3;
      b.reload = 3;
      b.shootPattern = { type: 'ShootAlternate', spread: 4, shots: 2 };
      b.velocityRnd = 0.1;
      b.inaccuracy = 3;
      b.recoil = 1;
      b.shootCone = 45;
      b.liquidCapacity = 40;
      b.shootEffect = 'shootLiquid';
      b.range = 190;
      b.scaledHealth = 250;
      b.flags.add(BlockFlag.extinguisher);
    });

    this.fuse = def(H(new ItemTurretBlock('fuse')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 225, Items.graphite, 225, Items.thorium, 100));
      b.reload = 35;
      b.shake = 4;
      b.range = 90;
      b.recoil = 5;
      b.shootPattern = { type: 'ShootSpread', shots: 3, spread: 20 };
      b.shootCone = 30;
      b.size = 3;
      b.envEnabled |= Env.space;
      b.scaledHealth = 220;
      b.shootSound = 'shootFuse';
      b.shootSoundVolume = 0.9;
      b.coolant = b.consume(new ConsumeCoolantDef(0.3));
      // brange = range + 10
      b.ammo(Items.titanium, {
        type: 'ShrapnelBulletType', speed: 0, damage: 66, length: 100, ammoMultiplier: 4, width: 17, reloadMultiplier: 1.3,
      });
      b.ammo(Items.thorium, {
        type: 'ShrapnelBulletType', speed: 0, damage: 105, length: 100, ammoMultiplier: 5,
        shootEffect: 'thoriumShoot', smokeEffect: 'thoriumShoot',
      });
      b.depositCooldown = 1.0;
    });

    this.ripple = def(H(new ItemTurretBlock('ripple')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 150, Items.graphite, 135, Items.titanium, 60));
      b.ammo(Items.graphite, {
        type: 'ArtilleryBulletType', speed: 3, damage: 40, hitEffect: 'flakExplosion', knockback: 0.8, lifetime: 80,
        width: 12, height: 14, collidesTiles: false, splashDamageRadius: 30 * 0.75, splashDamage: 70,
        lifeScaleRandMin: 0.95, lifeScaleRandMax: 1.08, despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.silicon, {
        type: 'ArtilleryBulletType', speed: 3, damage: 40, hitEffect: 'flakExplosion', knockback: 0.8, lifetime: 80,
        width: 12, height: 14, collidesTiles: false, splashDamageRadius: 30 * 0.75, splashDamage: 70,
        reloadMultiplier: 1.2, ammoMultiplier: 3, homingPower: 0.08, homingRange: 50, despawnEffect: 'hitBulletColor',
        lifeScaleRandMin: 0.95, lifeScaleRandMax: 1.08,
        // Java v160.8: ripple silicon ammo targets the closest unit
        // (Blocks.java L4019, unitSort = UnitSorts.closest).
        unitSort: 'closest',
      });
      b.ammo(Items.pyratite, {
        type: 'ArtilleryBulletType', speed: 3, damage: 48, hitEffect: 'blastExplosion', knockback: 0.8, lifetime: 80,
        width: 13, height: 15, collidesTiles: false, splashDamageRadius: 30 * 0.75, splashDamage: 90,
        status: StatusEffects.burning, statusDuration: 60 * 12, ammoMultiplier: 4, makeFire: true,
        lifeScaleRandMin: 0.95, lifeScaleRandMax: 1.08, despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.blastCompound, {
        type: 'ArtilleryBulletType', speed: 2, damage: 40, hitEffect: 'blastExplosion', knockback: 0.8, lifetime: 80,
        width: 14, height: 16, collidesTiles: false, ammoMultiplier: 4, splashDamageRadius: 50 * 0.75, splashDamage: 90,
        status: StatusEffects.blasted, lifeScaleRandMin: 0.95, lifeScaleRandMax: 1.08,
        despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.plastanium, {
        type: 'ArtilleryBulletType', speed: 3.4, damage: 40, hitEffect: 'plasticExplosion', knockback: 1, lifetime: 80,
        width: 13, height: 15, collidesTiles: false, splashDamageRadius: 40 * 0.75, splashDamage: 90,
        fragBullets: 15, fragDamage: 14, lifeScaleRandMin: 0.95, lifeScaleRandMax: 1.08,
        fragBullet: {
          type: 'BasicBulletType', speed: 2.5, damage: 14, width: 10, height: 12, lifetime: 15,
          collidesAir: false, despawnEffect: 'none',
        },
        despawnEffect: 'hitBulletColor',
      });
      b.targetAir = false;
      b.size = 3;
      b.shootPattern = { type: 'ShootPattern', shots: 4 };
      b.inaccuracy = 11;
      b.reload = 120;
      b.ammoEjectBack = 5;
      b.ammoUseEffect = 'casing3Double';
      b.ammoPerShot = 2;
      b.velocityRnd = 0.2;
      b.recoil = 6;
      b.shake = 2;
      b.range = 290;
      b.minRange = 50;
      b.coolant = b.consume(new ConsumeCoolantDef(0.3));
      b.scaledHealth = 130;
      b.depositCooldown = 2.0;
      b.shootSound = 'shootRipple';
      // Java v160.8: scaleLifetimeOffset 1/9 -> 1/10 and block-level target
      // sort now prefers clustered groups (Blocks.java L4106-4107).
      b.scaleLifetimeOffset = 1 / 10;
      b.unitSort = 'grouped';
    });

    this.cyclone = def(H(new ItemTurretBlock('cyclone')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 200, Items.titanium, 125, Items.plastanium, 80));
      b.ammo(Items.metaglass, {
        type: 'FlakBulletType', speed: 4, damage: 6, ammoMultiplier: 2, shootEffect: 'shootSmall', reloadMultiplier: 0.8,
        width: 6, height: 11, hitEffect: 'flakExplosion', splashDamage: 45, splashDamageRadius: 25,
        fragBullets: 4, fragDamage: 12, collidesGround: true, explodeRange: 20, despawnEffect: 'hitBulletColor',
        fragBullet: {
          type: 'BasicBulletType', speed: 3, damage: 12, width: 5, height: 12, lifetime: 20,
          despawnEffect: 'none',
        },
      });
      b.ammo(Items.blastCompound, {
        type: 'FlakBulletType', speed: 4, damage: 8, shootEffect: 'shootBig', ammoMultiplier: 5, splashDamage: 45,
        splashDamageRadius: 60, collidesGround: true, status: StatusEffects.blasted, despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.plastanium, {
        type: 'FlakBulletType', speed: 4, damage: 8, ammoMultiplier: 4, splashDamageRadius: 40, splashDamage: 37.5,
        fragBullets: 6, fragDamage: 12, hitEffect: 'plasticExplosion', shootEffect: 'shootBig', collidesGround: true,
        explodeRange: 20, despawnEffect: 'hitBulletColor',
        fragBullet: {
          type: 'BasicBulletType', speed: 2.5, damage: 12, width: 10, height: 12, lifetime: 15,
          despawnEffect: 'none',
        },
      });
      b.ammo(Items.surgeAlloy, {
        type: 'FlakBulletType', speed: 4.5, damage: 13, ammoMultiplier: 5, splashDamage: 50 * 1.5, splashDamageRadius: 38,
        lightning: 2, lightningLength: 7, shootEffect: 'shootBig', collidesGround: true, explodeRange: 20,
        despawnEffect: 'hitBulletColor',
      });
      b.shootY = 10;
      b.shootPattern = { type: 'ShootBarrel', barrelX: [0, 3, -3], barrelY: [1, 0, 0], barrelRot: [0, 0, 0] };
      b.recoils = 3;
      b.reload = 10;
      b.range = 200;
      b.size = 3;
      b.recoil = 1.5;
      b.recoilTime = 10;
      // Java v160.8: cyclone rotateSpeed 10 -> 7 (Blocks.java L4217).
      b.rotateSpeed = 7;
      b.inaccuracy = 10;
      b.shootCone = 30;
      b.shootSound = 'shootCyclone';
      b.coolant = b.consume(new ConsumeCoolantDef(0.3));
      b.scaledHealth = 145;
      b.depositCooldown = 2.0;
      b.limitRangeMargin = 9; // limitRange()
    });

    this.foreshadow = def(H(new ItemTurretBlock('foreshadow')), (b) => {
      // float brange = range = 500f
      b.range = 500;
      b.setupRequirements(Category.turret, withStacks(Items.copper, 1000, Items.metaglass, 600, Items.surgeAlloy, 300, Items.plastanium, 200, Items.silicon, 600));
      b.ammo(Items.surgeAlloy, {
        type: 'RailBulletType', speed: 0, damage: 1350, length: 500, ammoMultiplier: 1,
        buildingDamageMultiplier: 0.2, shootEffect: 'instShoot', hitEffect: 'instHit', despawnEffect: 'instBomb',
      });
      b.maxAmmo = 40;
      b.ammoPerShot = 5;
      // Java v160.8: foreshadow rotateSpeed 2 -> 1.5 (Blocks.java L4252).
      b.rotateSpeed = 1.5;
      b.reload = 200;
      b.ammoUseEffect = 'casing3Double';
      b.recoil = 5;
      b.cooldownTime = 200; // reload
      b.shake = 4;
      b.size = 4;
      b.shootCone = 2;
      b.shootSound = 'shootForeshadow';
      b.unitSort = 'strongest';
      b.envEnabled |= Env.space;
      b.coolantMultiplier = 0.4;
      b.liquidCapacity = 60;
      b.scaledHealth = 150;
      b.coolant = b.consume(new ConsumeCoolantDef(1));
      b.depositCooldown = 2.0;
      b.consumePower(10);
    });

    this.spectre = def(H(new ItemTurretBlock('spectre')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 900, Items.graphite, 300, Items.surgeAlloy, 250, Items.plastanium, 175, Items.thorium, 250));
      b.ammo(Items.graphite, {
        type: 'BasicBulletType', speed: 7.5, damage: 50, width: 15, height: 21, shootEffect: 'shootBig',
        ammoMultiplier: 4, reloadMultiplier: 1.7, knockback: 0.3, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.thorium, {
        type: 'BasicBulletType', speed: 8, damage: 80, width: 16, height: 23, shootEffect: 'shootBig',
        pierceCap: 2, pierceBuilding: true, knockback: 0.7, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.pyratite, {
        type: 'BasicBulletType', speed: 7, damage: 70, width: 16, height: 21, status: StatusEffects.burning,
        hitEffect: 'hitBulletSmall', shootEffect: 'shootBig', pierceCap: 2, pierceBuilding: true, knockback: 0.6,
        ammoMultiplier: 3, splashDamage: 20, splashDamageRadius: 25,
      });
      b.reload = 7;
      b.recoilTime = 7 * 2; // reload * 2
      b.coolantMultiplier = 0.5;
      b.liquidCapacity = 120;
      b.ammoUseEffect = 'casing3';
      b.range = 260;
      b.inaccuracy = 3;
      b.recoil = 3;
      b.shootPattern = { type: 'ShootAlternate', spread: 8 };
      b.shake = 2;
      b.size = 4;
      b.shootCone = 24;
      b.shootSound = 'shootSpectre';
      b.scaledHealth = 160;
      b.coolant = b.consume(new ConsumeCoolantDef(1));
      // Java v160.8: spectre can now rotate to track targets (Blocks.java L4335).
      b.rotateSpeed = 4;
      b.depositCooldown = 2.0;
      b.limitRangeMargin = 9; // limitRange()
    });

    this.meltdown = def(H(new LaserTurretBlock('meltdown')), (b) => {
      b.setupRequirements(Category.turret, withStacks(Items.copper, 1200, Items.lead, 350, Items.graphite, 300, Items.surgeAlloy, 325, Items.silicon, 325));
      b.shootEffect = 'shootBigSmoke2';
      b.shootCone = 40;
      b.recoil = 4;
      b.size = 4;
      b.shake = 2;
      b.range = 195;
      b.reload = 90;
      b.firingMoveFract = 0.5;
      b.shootDuration = 230;
      b.shootSound = 'shootMeltdown';
      b.loopSound = 'beamMeltdown';
      b.loopSoundVolume = 2;
      b.envEnabled |= Env.space;
      // Java v160.8: meltdown can now rotate to track targets (Blocks.java L4356).
      b.rotateSpeed = 1.5;
      b.shootType = {
        type: 'ContinuousLaserBulletType', speed: 0, damage: 78, length: 200, hitEffect: 'hitMeltdown',
        status: StatusEffects.melting, ammoMultiplier: 1,
        // Java: hitColor = Pal.meltdownHit (ffb98b, Blocks.java L4334) +
        // timescaleDamage = true (Blocks.java L4337)
        hitColor: 'ffb98b', timescaleDamage: true,
      };
      b.scaledHealth = 200;
      b.liquidCapacity = 60;
      b.coolant = b.consume(new ConsumeCoolantDef(0.5));
      b.consumePower(17);
    });

    this.breach = def(H(new ItemTurretBlock('breach')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L4445) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.beryllium, 150, Items.silicon, 150, Items.graphite, 125));
      b.ammo(Items.beryllium, {
        type: 'BasicBulletType', speed: 7.5, damage: 85, width: 12, height: 20, ammoMultiplier: 1, pierceCap: 2,
        pierce: true, pierceBuilding: true, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
        buildingDamageMultiplier: 0.3,
      });
      b.ammo(Items.tungsten, {
        type: 'BasicBulletType', speed: 8, damage: 95, width: 13, height: 19, ammoMultiplier: 2, reloadMultiplier: 1,
        pierceCap: 4, pierce: true, pierceBuilding: true, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
        rangeChange: 40, buildingDamageMultiplier: 0.3,
      });
      b.ammo(Items.carbide, {
        type: 'BasicBulletType', speed: 12, damage: 325 / 0.75, width: 15, height: 21, ammoMultiplier: 2,
        reloadMultiplier: 0.2, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor', rangeChange: 7 * 8,
        buildingDamageMultiplier: 0.3, shootSound: 'shootBreachCarbide', // Java: Blocks.java L4411 (type-level sound)
        // Java L4413-4435 (W21-A6 nested-frag wiring): the carbide shell
        // splits into 3 piercing frag shells — fragRandomSpread 0 / fragSpread
        // 25 / fragVelocityMin 1, fragBullet = BasicBulletType(8.1, 227)
        // (lifetime 8, pierceCap 2, buildingDamageMultiplier 0.2).
        fragBullets: 3, fragRandomSpread: 0, fragSpread: 25, fragVelocityMin: 1,
        fragBullet: {
          type: 'BasicBulletType', speed: 8.1, damage: 227, lifetime: 8, width: 11, height: 14,
          hitSize: 7, ammoMultiplier: 1, reloadMultiplier: 1, pierceCap: 2, pierce: true,
          pierceBuilding: true, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
          buildingDamageMultiplier: 0.2,
        },
      });
      b.coolantMultiplier = 15;
      b.shootSound = 'shootBreach';
      b.targetUnderBlocks = false;
      b.shake = 1;
      b.ammoPerShot = 2;
      b.shootY = -2;
      b.size = 3;
      b.envEnabled |= Env.space;
      b.reload = 40;
      b.recoil = 2;
      b.range = 190;
      b.shootCone = 3;
      b.scaledHealth = 180;
      b.rotateSpeed = 1.5;
      b.researchCostMultiplier = 0.05;
      b.buildTime = 60 * 9;
      b.coolant = b.consume(new ConsumeLiquid(Liquids.water, 15 / 60));
      b.limitRangeMargin = 12;
    });

    this.diffuse = def(H(new ItemTurretBlock('diffuse')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L4529) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.beryllium, 150, Items.silicon, 200, Items.graphite, 200, Items.tungsten, 50));
      b.ammo(Items.graphite, {
        type: 'BasicBulletType', speed: 8, damage: 41, knockback: 4, width: 25, height: 20, ammoMultiplier: 1,
        shootEffect: 'shootBigColor', smokeEffect: 'shootSmokeSquareSparse', hitEffect: 'hitSquaresColor',
        despawnEffect: 'hitSquaresColor', buildingDamageMultiplier: 0.2,
      });
      b.ammo(Items.oxide, {
        type: 'BasicBulletType', speed: 8, damage: 90, knockback: 3, width: 25, height: 20, ammoMultiplier: 2,
        shootEffect: 'shootBigColor', smokeEffect: 'shootSmokeSquareSparse', hitEffect: 'hitSquaresColor',
        despawnEffect: 'hitSquaresColor', buildingDamageMultiplier: 0.2,
      });
      b.ammo(Items.silicon, {
        type: 'BasicBulletType', speed: 8, damage: 35, knockback: 3, width: 25, height: 20, homingPower: 0.045,
        ammoMultiplier: 1, shootEffect: 'shootBigColor', smokeEffect: 'shootSmokeSquareSparse',
        hitEffect: 'hitSquaresColor', despawnEffect: 'hitSquaresColor', buildingDamageMultiplier: 0.2,
      });
      b.shootPattern = { type: 'ShootSpread', shots: 15, spread: 4 };
      b.coolantMultiplier = 15;
      b.inaccuracy = 0.2;
      b.velocityRnd = 0.17;
      b.shake = 1;
      b.ammoPerShot = 3;
      b.maxAmmo = 30;
      b.consumeAmmoOnce = true;
      b.targetUnderBlocks = false;
      b.shootSound = 'shootDiffuse';
      b.shootY = 5;
      b.size = 3;
      b.envEnabled |= Env.space;
      b.reload = 30;
      b.recoil = 2;
      b.range = 125;
      b.shootCone = 40;
      b.scaledHealth = 210;
      b.rotateSpeed = 3;
      b.coolant = b.consume(new ConsumeLiquid(Liquids.water, 15 / 60));
      b.limitRangeMargin = 25;
    });

    this.sublimate = def(H(new ContinuousLiquidTurretBlock('sublimate')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L4556) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.tungsten, 150, Items.silicon, 200, Items.oxide, 40, Items.beryllium, 400));
      b.liquidCapacity = 50;
      b.liquidConsumed = 18 / 60;
      b.targetInterval = 5;
      b.newTargetInterval = 30;
      b.targetUnderBlocks = false;
      b.shootY = 8;
      // float r = range = 130f
      b.range = 130;
      b.loopSound = 'shootSublimate';
      b.shootSound = 'none';
      b.loopSoundVolume = 1;
      b.ammo(Liquids.ozone, {
        type: 'ContinuousFlameBulletType', speed: 0, damage: 60, length: 130, ammoMultiplier: 1.2, knockback: 1,
        pierceCap: 2, buildingDamageMultiplier: 0.3,
        // Java: timescaleDamage = true (Blocks.java L4613)
        timescaleDamage: true,
      });
      b.ammo(Liquids.cyanogen, {
        type: 'ContinuousFlameBulletType', speed: 0, damage: 130, rangeChange: 70, length: 130 + 70, knockback: 2,
        pierceCap: 3, buildingDamageMultiplier: 0.3,
        // Java: timescaleDamage = true (L4624); lightColor = hitColor = flareColor =
        // Color.valueOf("89e8b6") (L4626-4627)
        timescaleDamage: true, hitColor: '89e8b6',
      });
      b.scaledHealth = 210;
      b.size = 3;
      b.researchCost = withStacks(Items.tungsten, 400, Items.silicon, 400, Items.oxide, 80, Items.beryllium, 800);
    });

    this.titan = def(H(new ItemTurretBlock('titan')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L4809) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.tungsten, 250, Items.silicon, 300, Items.thorium, 400));
      b.ammo(Items.thorium, {
        type: 'ArtilleryBulletType', speed: 2.5, damage: 350, hitEffect: 'titanExplosion', knockback: 2, lifetime: 140,
        height: 19, width: 17, splashDamageRadius: 65, splashDamage: 350, ammoMultiplier: 1,
        status: StatusEffects.blasted, shootEffect: 'shootTitan', smokeEffect: 'shootSmokeTitan',
        buildingDamageMultiplier: 0.3,
        // Java v160.8: titan thorium ammo targets clustered groups (Blocks.java L4702).
        unitSort: 'grouped',
      });
      b.ammo(Items.carbide, {
        type: 'ArtilleryBulletType', speed: 3.25, damage: 700, hitEffect: 'titanExplosionSmall', knockback: 3,
        lifetime: 140, height: 28, width: 15, splashDamageRadius: 36, splashDamage: 750, rangeChange: 10 * 8,
        reloadMultiplier: 0.8, ammoMultiplier: 1, status: StatusEffects.blasted, shootEffect: 'shootTitan',
        smokeEffect: 'shootSmokeTitan', buildingDamageMultiplier: 0.2,
        // Java L4710-4733 (W21-A6 nested-frag wiring): fragLifeMin 1.5,
        // fragBullets 12, fragBullet = ArtilleryBulletType(0.5, 50) — splash
        // 50/r22 scaled, pierceArmor, buildingDamageMultiplier 0.25
        // (shrinkY 0.3 needs an AmmoData field — handover, W21-A6 report).
        fragLifeMin: 1.5, fragBullets: 12,
        fragBullet: {
          type: 'ArtilleryBulletType', speed: 0.5, damage: 50, width: 8, height: 12, lifetime: 50,
          knockback: 0.5, splashDamageRadius: 22, splashDamage: 50, scaledSplashDamage: true,
          pierceArmor: true, buildingDamageMultiplier: 0.25,
          hitEffect: 'titanExplosionFrag', despawnEffect: 'hitBulletColor',
        },
        // Java v160.8: titan carbide ammo targets the strongest unit (Blocks.java L4741).
        unitSort: 'strongest',
      });
      b.ammo(Items.oxide, {
        type: 'ArtilleryBulletType', speed: 2.5, damage: 300, hitEffect: 'titanExplosionLarge', knockback: 2,
        lifetime: 190, height: 19, width: 17, reloadMultiplier: 0.7, splashDamageRadius: 110, rangeChange: 8,
        splashDamage: 180, ammoMultiplier: 1, shootEffect: 'shootTitan', smokeEffect: 'shootSmokeTitan',
        buildingDamageMultiplier: 0.25, status: StatusEffects.corroded, statusDuration: 60 * 8,
        // Java L4770-4787 (W21-A6 — the EmptyBulletType wiring, bullets-extra.ts):
        // fragBullets 1, fragBullet = EmptyBulletType carrier (damage 0,
        // lifetime 60*2.5, bulletInterval 20) whose intervalBullet is a nested
        // EmptyBulletType corrosion pulse — splashDamage 15 / radius 90,
        // collidesGround-only, pierce, instantDisappear, buildingDamageMultiplier
        // 0 (init() flips despawnHit on via splashDamageRadius > 0, so each
        // pulse deals its splash on instant expiry — BulletType.java L825-835).
        fragBullets: 1,
        fragBullet: {
          type: 'EmptyBulletType', speed: 0, damage: 0, lifetime: 60 * 2.5, bulletInterval: 20,
          hitEffect: 'none', despawnEffect: 'none',
          intervalBullet: {
            type: 'EmptyBulletType', speed: 0, damage: 1, splashDamage: 15, collidesGround: true,
            collidesAir: false, collides: false, hitEffect: 'none', despawnEffect: 'none', pierce: true,
            instantDisappear: true, splashDamageRadius: 90, buildingDamageMultiplier: 0,
          },
        },
        // Java v160.8: titan oxide ammo targets clustered groups (Blocks.java L4820).
        unitSort: 'grouped',
      });
      b.shootSound = 'shootTank';
      b.ammoPerShot = 4;
      b.maxAmmo = 4 * 3; // ammoPerShot * 3
      b.targetAir = false;
      b.shake = 4;
      b.recoil = 1;
      b.reload = 60 * 2.3;
      b.shootY = 7;
      b.rotateSpeed = 1.4;
      b.minWarmup = 0.85;
      b.newTargetInterval = 40;
      b.shootWarmupSpeed = 0.07;
      b.warmupMaintainTime = 120;
      b.coolant = b.consume(new ConsumeLiquid(Liquids.water, 30 / 60));
      b.coolantMultiplier = 3.75;
      // second shootWarmupSpeed assignment overrides the earlier one
      b.shootWarmupSpeed = 0.08;
      b.consumeLiquid(Liquids.hydrogen, 5 / 60);
      b.scaledHealth = 250;
      b.range = 390;
      b.size = 4;
    });

    this.disperse = def(H(new ItemTurretBlock('disperse')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L4976) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.thorium, 50, Items.oxide, 50, Items.silicon, 200, Items.beryllium, 350));
      b.ammo(Items.tungsten, {
        type: 'BasicBulletType', speed: 8.5, damage: 65, width: 16, height: 16, collidesGround: false,
        collidesTiles: false, shootEffect: 'shootBig2', smokeEffect: 'shootSmokeDisperse', ammoMultiplier: 3,
        lifetime: 34, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.thorium, {
        type: 'BasicBulletType', speed: 9.5, damage: 90, reloadMultiplier: 0.85, rangeChange: -120, width: 16,
        height: 16, pierceCap: 2, collidesGround: false, collidesTiles: false, shootEffect: 'shootBig2',
        smokeEffect: 'shootSmokeDisperse', ammoMultiplier: 1, lifetime: 34, hitEffect: 'hitBulletColor',
        despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.silicon, {
        type: 'BasicBulletType', speed: 9, damage: 37, homingPower: 0.045, width: 16, height: 16,
        collidesGround: false, collidesTiles: false, shootEffect: 'shootBig2', smokeEffect: 'shootSmokeDisperse',
        ammoMultiplier: 4, lifetime: 34, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
      });
      b.ammo(Items.surgeAlloy, {
        type: 'BasicBulletType', speed: 6, damage: 65, reloadMultiplier: 0.75, rangeChange: 8 * 3, lightning: 3,
        lightningLength: 4, lightningDamage: 18, width: 16, height: 16, collidesGround: false, collidesTiles: false,
        shootEffect: 'shootBig2', smokeEffect: 'shootSmokeDisperse', ammoMultiplier: 3, lifetime: 34,
        hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
        // Java L4952-4965 (W21-A6 nested-interval wiring): every 4 ticks the
        // surge shell emits a lightning-only interval bullet (1 bolt, cone 30°,
        // length 2+4, damage 20, no collisions, instantDisappear).
        bulletInterval: 4,
        intervalBullet: {
          type: 'BulletType', speed: 1, damage: 1, collidesGround: false, collidesTiles: false,
          lightningLengthRand: 4, lightningLength: 2, lightningCone: 30, lightningDamage: 20,
          lightning: 1, hittable: false, collides: false, instantDisappear: true,
          hitEffect: 'none', despawnEffect: 'none',
        },
      });
      // Java quirk (Blocks.java L4851/L4878/L4904/L4935): each disperse ammo
      // body assigns `velocityRnd` — but the double-brace bullet initializer
      // resolves that name to the ENCLOSING ItemTurret field (velocityRnd is a
      // Turret field, Turret.java L60, not a BulletType field), so the four
      // assignments write the TURRET's value in ammo order (0.11 → 0.5 →
      // 0.11 → 0.11) — final block value 0.11 (W21-A6).
      b.velocityRnd = 0.11;
      b.reload = 9;
      b.shootY = 15;
      b.rotateSpeed = 5;
      b.shootCone = 30;
      b.consumeAmmoOnce = true;
      b.shootSound = 'shootDisperse';
      b.shootPattern = { type: 'ShootAlternate', spread: 4.7, shots: 4, barrels: 4 };
      b.targetGround = false;
      b.inaccuracy = 8;
      b.shootWarmupSpeed = 0.08;
      b.scaledHealth = 280;
      b.range = 310;
      b.size = 4;
      b.coolant = b.consume(new ConsumeLiquid(Liquids.water, 20 / 60));
      b.coolantMultiplier = 6.25;
      b.limitRangeMargin = 16;
    });

    this.afflict = def(H(new PowerTurretBlock('afflict')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L5099) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.surgeAlloy, 100, Items.silicon, 200, Items.graphite, 250, Items.oxide, 40));
      // Java L5066: `fragBullet = intervalBullet = new BasicBulletType(3f, 35){...}`
      // — ONE shared sub-bullet instance for both roles; the same object
      // reference here materializes ONE BulletType (turrets.ts WeakMap cache,
      // W21-A6 nested wiring).
      const afflictSub: AmmoData = {
        type: 'BasicBulletType', speed: 3, damage: 35, width: 9, hitSize: 5, height: 15,
        pierceCap: 3, lifetime: 28, pierceBuilding: true, homingPower: 0.1,
        buildingDamageMultiplier: 0.3,
      };
      b.shootType = {
        type: 'BasicBulletType', speed: 5, damage: 180, lifetime: 80, width: 16, height: 16, pierceCap: 2,
        buildingDamageMultiplier: 0.5, shootEffect: 'shootTitan', smokeEffect: 'shootSmokeTitan',
        // Java L5044/L5087-5096 (W21-A6): fragOnHit=false — the 20 frags spawn
        // on DESPAWN (fragVelocityMin 0.5 / fragVelocityMax 1.2 / fragLifeMin
        // 0.5); the same shared sub-bullet also fires as 2 interval bullets
        // backwards (intervalAngle 180 / intervalSpread 300) every 3 ticks with
        // ±20° random spread. NOTE: despawn-frag requires the bullets.ts
        // removedBullet patch (Java BulletType.java L651-658) — W21-A6 handover.
        fragOnHit: false, fragBullets: 20, fragVelocityMin: 0.5, fragVelocityMax: 1.2, fragLifeMin: 0.5,
        fragBullet: afflictSub,
        bulletInterval: 3, intervalRandomSpread: 20, intervalBullets: 2, intervalAngle: 180, intervalSpread: 300,
        intervalBullet: afflictSub,
      };
      b.consumePower(5);
      b.heatRequirement = 20;
      b.maxHeatEfficiency = 1;
      b.newTargetInterval = 40;
      b.inaccuracy = 1;
      b.shake = 2;
      b.shootY = 4;
      b.size = 4;
      b.envEnabled |= Env.space;
      b.reload = 50;
      b.cooldownTime = 100;
      b.recoil = 3;
      b.range = 368;
      b.shootCone = 20;
      b.scaledHealth = 220;
      b.rotateSpeed = 1.5;
      b.researchCostMultiplier = 0.04;
      // Java assigns 1 first, then 1.5 — final value kept
      b.buildCostMultiplier = 1.5;
      b.limitRangeMargin = -55;
      // W10-B1 runtime wiring (Java TurretBuild heat: heatReq=calculateHeat, L538-540/619-625/669-674;
      // pinned: survives apply.ts power-turret attach)
      pinHeatBuild(b, () => new HeatTurretBuild());
    });

    this.lustre = def(H(new ContinuousTurretBlock('lustre')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L5156) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.silicon, 250, Items.graphite, 200, Items.oxide, 50, Items.carbide, 90));
      b.shootType = {
        type: 'PointLaserBulletType', speed: 0, damage: 210, buildingDamageMultiplier: 0.3,
      };
      b.scaleDamageEfficiency = true;
      b.shootSound = 'none';
      b.loopSoundVolume = 1;
      b.loopSound = 'beamLustre';
      b.shootWarmupSpeed = 0.08;
      b.shootCone = 360;
      b.aimChangeSpeed = 0.9;
      b.rotateSpeed = 0.9;
      b.shootY = 0.5;
      b.size = 4;
      b.envEnabled |= Env.space;
      b.range = 250;
      b.scaledHealth = 210;
      b.unitSort = 'strongest';
      b.consumeLiquid(Liquids.nitrogen, 6 / 60);
      b.consumePower(200 / 60);
    });

    this.scathe = def(H(new ItemTurretBlock('scathe')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L5542) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.silicon, 450, Items.graphite, 400, Items.tungsten, 500, Items.oxide, 100, Items.carbide, 200));
      b.predictTarget = false;
      // ammo entries spawn anonymous MissileUnitTypes (carbide/phase/surge
      // missiles) — kept as unit name strings for the units wave.
      b.ammo(Items.carbide, {
        type: 'BulletType', speed: 0, damage: 0, shootEffect: 'shootBig', smokeEffect: 'shootSmokeMissileColor',
        ammoMultiplier: 1, spawnUnit: 'scathe-missile',
      });
      b.ammo(Items.phaseFabric, {
        type: 'BulletType', speed: 0, damage: 0, shootEffect: 'shootBig', smokeEffect: 'shootSmokeMissileColor',
        ammoMultiplier: 5, reloadMultiplier: 0.8, spawnUnit: 'scathe-missile-phase',
      });
      b.ammo(Items.surgeAlloy, {
        type: 'BulletType', speed: 0, damage: 0, shootEffect: 'shootBig', smokeEffect: 'shootSmokeMissileColor',
        ammoMultiplier: 1, reloadMultiplier: 0.9, spawnUnit: 'scathe-missile-surge',
      });
      b.recoil = 0.5;
      b.fogRadiusMultiplier = 0.4;
      b.coolantMultiplier = 15;
      b.shootSound = 'shootScathe';
      b.minWarmup = 0.94;
      b.newTargetInterval = 40;
      b.unitSort = 'strongest';
      b.shootWarmupSpeed = 0.03;
      b.targetAir = false;
      b.targetUnderBlocks = false;
      b.shake = 6;
      b.ammoPerShot = 15;
      b.maxAmmo = 45;
      b.shootY = -1;
      b.size = 4;
      b.envEnabled |= Env.space;
      b.reload = 600;
      b.range = 1350;
      b.shootCone = 1;
      b.scaledHealth = 220;
      b.rotateSpeed = 0.9;
      b.coolant = b.consume(new ConsumeLiquid(Liquids.water, 15 / 60));
      b.limitRangeMargin = 9; // limitRange()
    });

    this.smite = def(H(new ItemTurretBlock('smite')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L5738) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.oxide, 200, Items.surgeAlloy, 400, Items.silicon, 800, Items.carbide, 500, Items.phaseFabric, 300));
      b.ammo(Items.surgeAlloy, {
        type: 'BasicBulletType', speed: 7, damage: 250, width: 17, height: 21, ammoMultiplier: 1, pierceCap: 4,
        pierce: true, pierceBuilding: true, hitEffect: 'hitBulletColor', despawnEffect: 'hitBulletColor',
        buildingDamageMultiplier: 0.3, shootEffect: 'shootTitan', smokeEffect: 'shootSmokeSmite',
      });
      b.shootPattern = {
        type: 'ShootMulti',
        children: [
          { type: 'ShootAlternate', spread: 3.3 * 1.9, shots: 5, barrels: 5 },
          { type: 'ShootHelix', scl: 4, mag: 3 },
        ],
      };
      b.shootSound = 'shootSmite';
      b.minWarmup = 0.99;
      b.coolantMultiplier = 15;
      b.shake = 2;
      b.ammoPerShot = 2;
      b.shootWarmupSpeed = 0.04;
      b.shootY = 15;
      b.size = 5;
      b.envEnabled |= Env.space;
      b.warmupMaintainTime = 120;
      b.reload = 100;
      b.recoil = 2;
      b.range = 300;
      b.trackingRange = 300 * 1.4;
      b.shootCone = 30;
      b.scaledHealth = 350;
      b.rotateSpeed = 1.5;
      b.coolant = b.consume(new ConsumeLiquid(Liquids.water, 15 / 60));
      b.limitRangeMargin = 9; // limitRange()
      b.loopSound = 'loopGlow';
      b.loopSoundVolume = 0.8;
    });

    this.malign = def(H(new PowerTurretBlock('malign')), (b) => {
      // Java: drawer = new DrawTurret("reinforced-") (Blocks.java L6006) — base
      // falls back to reinforced-block-<size> (DrawTurret.java L168-169).
      b.basePrefix = 'reinforced-';
      b.setupRequirements(Category.turret, withStacks(Items.carbide, 200, Items.beryllium, 1000, Items.silicon, 500, Items.graphite, 500, Items.phaseFabric, 200));
      b.shootSound = 'shootMalign';
      b.loopSound = 'loopMalign';
      b.loopSoundVolume = 1.3;
      b.shootType = {
        type: 'FlakBulletType', speed: 8, damage: 70, lifetime: 40, width: 12, height: 22, ammoMultiplier: 1,
        hitEffect: 'hitSquaresColor', buildingDamageMultiplier: 0.3, homingPower: 0.17, homingRange: 160,
        splashDamage: 0, collidesGround: true, fragDamage: 65, shootEffect: 'shootSmokeSquareBig',
        smokeEffect: 'shootSmokeDisperse',
      };
      b.velocityRnd = 0.15;
      b.heatRequirement = 144;
      b.maxHeatEfficiency = 1;
      b.warmupMaintainTime = 120;
      b.consumePower(40);
      b.unitSort = 'strongest';
      // new ShootSummon(0f, 0f, circleRad = 11f, 20f) — the 4th ctor arg is
      // SPREAD (±20° missile fan, ShootSummon.java L8-13: rotation offset =
      // Mathf.range(spread)), not a delay; shootY = circleY(25) - 5.
      b.shootPattern = { type: 'ShootSummon', xScl: 0, yScl: 0, radius: 11, spread: 20 };
      b.minWarmup = 0.96;
      b.shootWarmupSpeed = 0.08;
      b.shootY = 25 - 5;
      b.envEnabled |= Env.space;
      b.reload = 3.5;
      b.range = 410;
      b.trackingRange = 410 * 1.4;
      b.shootCone = 100;
      b.size = 5; // Java: Blocks.java malign size = 5 (L6005)
      b.scaledHealth = 370;
      b.rotateSpeed = 2.6;
      b.recoil = 0.5;
      b.recoilTime = 30;
      b.shake = 3;
      // W10-B1 runtime wiring (Java TurretBuild heat sections; pinned)
      pinHeatBuild(b, () => new HeatTurretBuild());
    });

    // endregion

    // region units ===========================================================
    // UnitPlan/upgrade unit references are content-name strings; content/units
    // (parallel wave) resolves them — resolveUnits() is a no-op here.

    this.groundFactory = def(H(new UnitFactoryBlock('ground-factory')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.copper, 50, Items.lead, 120, Items.silicon, 80));
      b.plans.push(
        { unit: 'dagger', time: 60 * 15, requirements: withStacks(Items.silicon, 10, Items.lead, 10) },
        { unit: 'crawler', time: 60 * 10, requirements: withStacks(Items.silicon, 8, Items.coal, 10) },
        { unit: 'nova', time: 60 * 40, requirements: withStacks(Items.silicon, 30, Items.lead, 20, Items.titanium, 20) },
      );
      b.size = 3;
      b.consumePower(1.2);
      b.researchCostMultiplier = 0.5;
    });

    this.airFactory = def(H(new UnitFactoryBlock('air-factory')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.copper, 60, Items.lead, 70, Items.silicon, 60));
      b.plans.push(
        { unit: 'flare', time: 60 * 15, requirements: withStacks(Items.silicon, 15) },
        { unit: 'mono', time: 60 * 35, requirements: withStacks(Items.silicon, 30, Items.lead, 15) },
      );
      b.size = 3;
      b.consumePower(1.2);
      b.researchCostMultiplier = 0.5;
    });

    this.navalFactory = def(H(new UnitFactoryBlock('naval-factory')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.copper, 150, Items.lead, 130, Items.metaglass, 120));
      b.plans.push(
        { unit: 'risso', time: 60 * 45, requirements: withStacks(Items.silicon, 20, Items.metaglass, 35) },
        { unit: 'retusa', time: 60 * 35, requirements: withStacks(Items.silicon, 15, Items.titanium, 20) },
      );
      b.size = 3;
      b.consumePower(1.2);
      b.floating = true;
    });

    this.additiveReconstructor = def(H(new ReconstructorBlock('additive-reconstructor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.copper, 200, Items.lead, 120, Items.silicon, 90));
      b.size = 3;
      b.consumePower(3);
      b.consumeItems(withStacks(Items.silicon, 40, Items.graphite, 40));
      b.constructTime = 60 * 10;
      b.upgrades.push(
        ['nova', 'pulsar'],
        ['dagger', 'mace'],
        ['crawler', 'atrax'],
        ['flare', 'horizon'],
        ['mono', 'poly'],
        ['risso', 'minke'],
        ['retusa', 'oxynoe'],
      );
    });

    this.multiplicativeReconstructor = def(H(new ReconstructorBlock('multiplicative-reconstructor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.lead, 650, Items.silicon, 450, Items.titanium, 350, Items.thorium, 650));
      b.size = 5;
      b.consumePower(6);
      b.consumeItems(withStacks(Items.silicon, 130, Items.titanium, 80, Items.metaglass, 40));
      b.constructTime = 60 * 30;
      b.upgrades.push(
        ['horizon', 'zenith'],
        ['mace', 'fortress'],
        ['poly', 'mega'],
        ['minke', 'bryde'],
        ['pulsar', 'quasar'],
        ['atrax', 'spiroct'],
        ['oxynoe', 'cyerce'],
      );
    });

    this.exponentialReconstructor = def(H(new ReconstructorBlock('exponential-reconstructor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.lead, 2000, Items.silicon, 1000, Items.titanium, 2000, Items.thorium, 750, Items.plastanium, 450, Items.phaseFabric, 600));
      b.size = 7;
      b.consumePower(13);
      b.consumeItems(withStacks(Items.silicon, 850, Items.titanium, 750, Items.plastanium, 650));
      b.consumeLiquid(Liquids.cryofluid, 1);
      b.createSound = 'unitCreateBig';
      b.constructTime = 60 * 60 * 1.5;
      b.upgrades.push(
        ['zenith', 'antumbra'],
        ['spiroct', 'arkyid'],
        ['fortress', 'scepter'],
        ['bryde', 'sei'],
        ['mega', 'quad'],
        ['quasar', 'vela'],
        ['cyerce', 'aegires'],
      );
    });

    this.tetrativeReconstructor = def(H(new ReconstructorBlock('tetrative-reconstructor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.lead, 4000, Items.silicon, 3000, Items.thorium, 1000, Items.plastanium, 600, Items.phaseFabric, 600, Items.surgeAlloy, 800));
      b.size = 9;
      b.consumePower(25);
      b.consumeItems(withStacks(Items.silicon, 1000, Items.plastanium, 600, Items.surgeAlloy, 500, Items.phaseFabric, 350));
      b.consumeLiquid(Liquids.cryofluid, 3);
      b.constructTime = 60 * 60 * 4;
      b.createSound = 'unitCreateBig';
      b.upgrades.push(
        ['antumbra', 'eclipse'],
        ['arkyid', 'toxopid'],
        ['scepter', 'reign'],
        ['sei', 'omura'],
        ['quad', 'oct'],
        ['vela', 'corvus'],
        ['aegires', 'navanax'],
      );
    });

    this.repairPoint = def(H(new RepairTurretBlock('repair-point')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.lead, 30, Items.copper, 30, Items.silicon, 20));
      b.repairSpeed = 0.45;
      b.repairRadius = 60;
      b.beamWidth = 0.73;
      b.powerUse = 1;
      b.pulseRadius = 5;
      b.ambientSoundVolume = 0.9;
    });

    this.repairTurret = def(H(new RepairTurretBlock('repair-turret')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.silicon, 90, Items.thorium, 80, Items.plastanium, 60));
      b.size = 2;
      b.length = 6;
      b.repairSpeed = 3;
      b.repairRadius = 145;
      b.powerUse = 5;
      b.beamWidth = 1.1;
      b.pulseRadius = 6.1;
      b.coolantUse = 0.16;
      b.coolantMultiplier = 1.6;
      b.acceptCoolant = true;
      // Java RepairTurret.init (RepairTurret.java L84-87): the optional coolant
      // booster consumer — drives optionalEfficiency in RepairPointBuild and the
      // Stat.booster "bar.strength" panels.
      b.coolant = b.consume(new ConsumeCoolantDef(0.16)).boost();
      b.ambientSoundVolume = 1.25;
    });

    // endregion
    // region units - erekir ==================================================

    this.tankFabricator = def(H(new UnitFactoryBlock('tank-fabricator')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.silicon, 200, Items.beryllium, 150));
      b.size = 3;
      b.configurable = false;
      b.plans.push({ unit: 'stell', time: 60 * 35, requirements: withStacks(Items.beryllium, 40, Items.silicon, 50) });
      b.researchCost = withStacks(Items.beryllium, 200, Items.graphite, 80, Items.silicon, 80);
      b.regionSuffix = '-dark';
      b.fogRadius = 3;
      b.consumePower(1.5);
    });

    this.shipFabricator = def(H(new UnitFactoryBlock('ship-fabricator')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.silicon, 250, Items.beryllium, 200));
      b.size = 3;
      b.configurable = false;
      b.plans.push({ unit: 'elude', time: 60 * 40, requirements: withStacks(Items.graphite, 50, Items.silicon, 70) });
      b.regionSuffix = '-dark';
      b.fogRadius = 3;
      b.researchCostMultiplier = 0.5;
      b.consumePower(1.5);
    });

    this.mechFabricator = def(H(new UnitFactoryBlock('mech-fabricator')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.silicon, 200, Items.beryllium, 250, Items.tungsten, 10));
      b.size = 3;
      b.configurable = false;
      b.plans.push({ unit: 'merui', time: 60 * 40, requirements: withStacks(Items.beryllium, 50, Items.silicon, 70) });
      b.regionSuffix = '-dark';
      b.fogRadius = 3;
      b.researchCostMultiplier = 0.65;
      b.consumePower(1.5);
    });

    this.tankRefabricator = def(H(new ReconstructorBlock('tank-refabricator')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.beryllium, 200, Items.tungsten, 80, Items.silicon, 100));
      b.regionSuffix = '-dark';

      b.size = 3;
      // Java v160.8: refabricators only offer their own command set, not all
      // commands (Blocks.java L6487).
      b.showAllCommands = false;
      b.consumePower(3);
      b.consumeLiquid(Liquids.hydrogen, 3 / 60);
      b.consumeItems(withStacks(Items.silicon, 40, Items.tungsten, 30));
      b.constructTime = 60 * 30;
      b.researchCostMultiplier = 0.75;
      b.upgrades.push(['stell', 'locus']);
    });

    this.shipRefabricator = def(H(new ReconstructorBlock('ship-refabricator')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.beryllium, 250, Items.tungsten, 120, Items.silicon, 150, Items.oxide, 15));
      b.regionSuffix = '-dark';
      b.size = 3;
      // Java v160.8 (Blocks.java L6505).
      b.showAllCommands = false;
      b.consumePower(2.5);
      b.consumeLiquid(Liquids.hydrogen, 3 / 60);
      b.consumeItems(withStacks(Items.silicon, 60, Items.tungsten, 40));
      b.constructTime = 60 * 50;
      b.upgrades.push(['elude', 'avert']);
      b.researchCost = withStacks(Items.beryllium, 500, Items.tungsten, 200, Items.silicon, 300, Items.oxide, 80);
    });

    this.mechRefabricator = def(H(new ReconstructorBlock('mech-refabricator')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.beryllium, 250, Items.tungsten, 175, Items.silicon, 150));
      b.regionSuffix = '-dark';
      b.size = 3;
      // Java v160.8 (Blocks.java L6524).
      b.showAllCommands = false;
      b.consumePower(2.5);
      b.consumeLiquid(Liquids.hydrogen, 3 / 60);
      b.consumeItems(withStacks(Items.silicon, 50, Items.tungsten, 40));
      b.constructTime = 60 * 45;
      b.researchCostMultiplier = 0.75;
      b.upgrades.push(['merui', 'cleroi']);
    });

    // Java v160.8: "yes very silly name" comment removed upstream
    // (Blocks.java diff); refabricators only offer their own command set (L6544).
    this.primeRefabricator = def(H(new ReconstructorBlock('prime-refabricator')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.thorium, 250, Items.oxide, 200, Items.tungsten, 200, Items.silicon, 400));
      b.regionSuffix = '-dark';
      b.researchCostMultipliers.set(Items.thorium, 0.2);

      b.size = 5;
      // Java v160.8 (Blocks.java L6544).
      b.showAllCommands = false;
      b.consumePower(4.5);
      b.consumeLiquid(Liquids.nitrogen, 10 / 60);
      b.consumeItems(withStacks(Items.thorium, 80, Items.silicon, 100));
      b.constructTime = 60 * 60;
      b.upgrades.push(
        ['locus', 'precept'],
        ['cleroi', 'anthicus'],
        ['avert', 'obviate'],
      );
    });

    this.tankAssembler = def(H(new UnitAssemblerBlock('tank-assembler')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.thorium, 500, Items.oxide, 150, Items.carbide, 80, Items.silicon, 650));
      b.regionSuffix = '-dark';
      b.size = 5;
      b.plans.push(
        {
          unit: 'vanquish', time: 60 * 50,
          requirements: [
            { unit: 'stell', amount: 4 },
            { block: 'tungsten-wall-large', amount: 10 },
          ],
        },
        {
          unit: 'conquer', time: 60 * 60 * 3,
          requirements: [
            { unit: 'locus', amount: 6 },
            { block: 'carbide-wall-large', amount: 20 },
          ],
        },
      );
      b.areaSize = 13;
      b.researchCostMultiplier = 0.4;
      b.consumePower(2.5);
      b.consumeLiquid(Liquids.cyanogen, 9 / 60);
    });

    this.shipAssembler = def(H(new UnitAssemblerBlock('ship-assembler')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.carbide, 100, Items.oxide, 200, Items.tungsten, 550, Items.silicon, 900, Items.thorium, 400));
      b.regionSuffix = '-dark';
      b.size = 5;
      b.plans.push(
        {
          unit: 'quell', time: 60 * 60,
          requirements: [
            { unit: 'elude', amount: 4 },
            { block: 'beryllium-wall-large', amount: 12 },
          ],
        },
        {
          unit: 'disrupt', time: 60 * 60 * 3,
          requirements: [
            { unit: 'avert', amount: 6 },
            { block: 'carbide-wall-large', amount: 20 },
          ],
        },
      );
      b.areaSize = 13;
      b.consumePower(2.5);
      b.consumeLiquid(Liquids.cyanogen, 12 / 60);
    });

    this.mechAssembler = def(H(new UnitAssemblerBlock('mech-assembler')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.carbide, 200, Items.thorium, 600, Items.oxide, 200, Items.tungsten, 550, Items.silicon, 1000));
      b.regionSuffix = '-dark';
      b.size = 5;
      // TODO(Java): different reqs
      b.plans.push(
        {
          unit: 'tecta', time: 60 * 70,
          requirements: [
            { unit: 'merui', amount: 5 },
            { block: 'tungsten-wall-large', amount: 12 },
          ],
        },
        {
          unit: 'collaris', time: 60 * 60 * 3,
          requirements: [
            { unit: 'cleroi', amount: 6 },
            { block: 'carbide-wall-large', amount: 20 },
          ],
        },
      );
      b.areaSize = 13;
      b.consumePower(3);
      b.consumeLiquid(Liquids.cyanogen, 12 / 60);
    });

    // TODO(Java): requirements / only accept inputs
    this.basicAssemblerModule = def(H(new UnitAssemblerModuleBlock('basic-assembler-module')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.carbide, 300, Items.thorium, 500, Items.oxide, 250, Items.phaseFabric, 400));
      b.consumePower(3.5);
      b.regionSuffix = '-dark';
      b.researchCostMultiplier = 0.75;
      b.size = 5;
    });

    this.unitRepairTower = def(H(new RepairTowerBlock('unit-repair-tower')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.graphite, 90, Items.silicon, 90, Items.tungsten, 80));
      b.size = 2;
      b.range = 100;
      b.healAmount = 1.5;
      b.consumePower(1);
      b.consumeLiquid(Liquids.ozone, 3 / 60);
    });

    // endregion
    // region payloads ========================================================

    this.payloadConveyor = def(H(new PayloadConveyorBlock('payload-conveyor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.graphite, 10, Items.copper, 10));
      b.canOverdrive = false;
      // W10-B2 runtime wiring (PayloadConveyorBuild — Java PayloadConveyor.java
      // ctor L28-40; timers for the dump timer id)
      b.timers = 7;
      b.buildType = () => new PayloadConveyorBuild();
    });

    this.payloadRouter = def(H(new PayloadRouterBlock('payload-router')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.graphite, 15, Items.copper, 10));
      b.canOverdrive = false;
      // W10-B2 runtime wiring (PayloadRouterBuild — Java PayloadRouter.java
      // ctor L28-39: config(Block/UnitType) → sorted, configClear → null)
      b.timers = 7;
      b.buildType = () => new PayloadRouterBuild();
      b.config('Block', payloadRouterConfig);
      b.config('UnitType', payloadRouterConfig);
      b.configClear(payloadRouterConfigClear);
    });

    this.reinforcedPayloadConveyor = def(H(new PayloadConveyorBlock('reinforced-payload-conveyor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.tungsten, 10));
      b.moveTime = 35;
      b.canOverdrive = false;
      b.health = 800;
      b.researchCostMultiplier = 4;
      b.underBullets = true;
      // W10-B2 runtime wiring (PayloadConveyorBuild)
      b.timers = 7;
      b.buildType = () => new PayloadConveyorBuild();
    });

    this.reinforcedPayloadRouter = def(H(new PayloadRouterBlock('reinforced-payload-router')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.tungsten, 15));
      b.moveTime = 35;
      b.health = 800;
      b.canOverdrive = false;
      b.researchCostMultiplier = 4;
      b.underBullets = true;
      // W10-B2 runtime wiring (PayloadRouterBuild + sort config)
      b.timers = 7;
      b.buildType = () => new PayloadRouterBuild();
      b.config('Block', payloadRouterConfig);
      b.config('UnitType', payloadRouterConfig);
      b.configClear(payloadRouterConfigClear);
    });

    this.payloadMassDriver = def(H(new PayloadMassDriverBlock('payload-mass-driver')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.tungsten, 40, Items.silicon, 50, Items.graphite, 20));
      b.regionSuffix = '-dark';
      b.size = 3;
      // Java v160.8: payload mass driver cycle buff (Blocks.java L6658-6659,
      // reload 130 -> 45, chargeTime 90 -> 70).
      b.reload = 45;
      b.chargeTime = 70;
      b.range = 700;
      b.maxPayloadSize = 2.5;
      b.fogRadius = 5;
      b.consumePower(0.5);
    });

    this.largePayloadMassDriver = def(H(new PayloadMassDriverBlock('large-payload-mass-driver')), (b) => {
      // Java v160.8: cost reduction (Blocks.java L6678 — phase 20 -> 10,
      // tungsten 200 -> 120, silicon 200 -> 150, graphite 100 -> 60).
      b.setupRequirements(Category.units, withStacks(Items.phaseFabric, 10, Items.tungsten, 120, Items.silicon, 150, Items.graphite, 60, Items.oxide, 30));
      b.regionSuffix = '-dark';
      b.size = 5;
      b.reload = 130;
      b.chargeTime = 100;
      b.range = 2100;
      b.maxPayloadSize = 4;
      b.consumePower(3);
    });

    this.smallDeconstructor = def(H(new PayloadDeconstructorBlock('small-deconstructor')), (b) => {
      // Java v160.8: cheaper + buffered deconstruction (Blocks.java
      // L6678-6690 — cost 100/100/40/80 -> 70/70/25/50, itemBuffer 80
      // (= itemCapacity - 20), separateItemCapacity, maxPayloadSize 3).
      b.setupRequirements(Category.units, withStacks(Items.beryllium, 70, Items.silicon, 70, Items.oxide, 25, Items.graphite, 50));
      b.regionSuffix = '-dark';
      b.itemCapacity = 100;
      b.itemBuffer = b.itemCapacity - 20;
      b.consumePower(1);
      b.size = 3;
      b.deconstructSpeed = 3;
      b.separateItemCapacity = true;
      // Java: "it just looks weird for anything larger".
      b.maxPayloadSize = 3;
      // W10-B2 runtime wiring (PayloadDeconstructorBuild — Java
      // PayloadDeconstructor.java ctor L22-37; hasItems enforced by carrier)
      b.timers = 7;
      b.buildType = () => new PayloadDeconstructorBuild();
    });

    this.deconstructor = def(H(new PayloadDeconstructorBlock('deconstructor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.beryllium, 250, Items.oxide, 100, Items.silicon, 250, Items.carbide, 50));
      b.regionSuffix = '-dark';
      // Java v160.8: itemCapacity 250 -> 320 + buffered deconstruction
      // (Blocks.java L6694-6699 — itemBuffer 300, separateItemCapacity).
      b.itemCapacity = 320;
      b.itemBuffer = b.itemCapacity - 20;
      b.consumePower(3);
      b.size = 5;
      b.deconstructSpeed = 6;
      b.separateItemCapacity = true;
      // W10-B2 runtime wiring (PayloadDeconstructorBuild)
      b.timers = 7;
      b.buildType = () => new PayloadDeconstructorBuild();
    });

    this.constructor = def(H(new ConstructorBlockDef('constructor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.silicon, 50, Items.beryllium, 75, Items.tungsten, 40));
      b.regionSuffix = '-dark';
      b.hasPower = true;
      b.buildSpeed = 0.6;
      b.consumePower(2.5);
      b.size = 3;
      // TODO(Java): expand this list
      b.filter = [
        'tungsten-wall-large',
        'beryllium-wall-large',
        'carbide-wall-large',
        'reinforced-surge-wall-large',
        'reinforced-liquid-container',
        'reinforced-container',
        'beam-node',
      ];
    });

    // yes this block is pretty much useless
    this.largeConstructor = def(H(new ConstructorBlockDef('large-constructor')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.silicon, 150, Items.oxide, 100, Items.tungsten, 200, Items.thorium, 80));
      b.regionSuffix = '-dark';
      b.hasPower = true;
      // Java v160.8: large constructor build speed buff (Blocks.java
      // L6718-6722 — buildSpeed 0.75 -> 5, consumePower 3 -> 5).
      b.buildSpeed = 5;
      b.maxBlockSize = 4;
      b.minBlockSize = 3;
      b.size = 5;
      b.consumePower(5);
    });

    this.payloadLoader = def(H(new PayloadLoaderBlock('payload-loader')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.graphite, 80, Items.silicon, 160, Items.tungsten, 90));
      b.regionSuffix = '-dark';
      b.hasPower = true;
      b.consumePower(2);
      b.size = 3;
      b.fogRadius = 5;
    });

    this.payloadUnloader = def(H(new PayloadUnloaderBlock('payload-unloader')), (b) => {
      b.setupRequirements(Category.units, withStacks(Items.graphite, 140, Items.silicon, 220, Items.tungsten, 180));
      b.regionSuffix = '-dark';
      b.hasPower = true;
      b.consumePower(2);
      b.size = 3;
      b.fogRadius = 5;
    });

    // endregion
    // region sandbox =========================================================

    this.powerSource = def(H(new PowerSourceBlock('power-source')), (b) => {
      b.setupRequirements(Category.power, BuildVisibility.sandboxOnly, withStacks());
      b.powerProduction = 1000000 / 60;
      b.alwaysUnlocked = true;
    });

    this.powerVoid = def(H(new PowerVoidBlock('power-void')), (b) => {
      b.setupRequirements(Category.power, BuildVisibility.sandboxOnly, withStacks());
      b.alwaysUnlocked = true;
    });

    this.itemSource = def(H(new ItemSourceBlock('item-source')), (b) => {
      b.setupRequirements(Category.distribution, BuildVisibility.sandboxOnly, withStacks());
      b.alwaysUnlocked = true;
    });

    this.itemVoid = def(H(new ItemVoidBlock('item-void')), (b) => {
      b.setupRequirements(Category.distribution, BuildVisibility.sandboxOnly, withStacks());
      b.alwaysUnlocked = true;
    });

    this.liquidSource = def(H(new LiquidSourceBlock('liquid-source')), (b) => {
      b.setupRequirements(Category.liquid, BuildVisibility.sandboxOnly, withStacks());
      b.alwaysUnlocked = true;
      b.floating = true;
    });

    this.liquidVoid = def(H(new LiquidVoidBlock('liquid-void')), (b) => {
      b.setupRequirements(Category.liquid, BuildVisibility.sandboxOnly, withStacks());
      b.alwaysUnlocked = true;
      b.floating = true;
    });

    this.payloadSource = def(H(new PayloadSourceBlock('payload-source')), (b) => {
      b.setupRequirements(Category.units, BuildVisibility.sandboxOnly, withStacks());
      b.size = 5;
      b.alwaysUnlocked = true;
      // W10-B2 runtime wiring (PayloadSourceBuild — Java PayloadSource.java
      // ctor L45-68: config(Block/UnitType) + configClear reset the output)
      b.timers = 7;
      b.buildType = () => new PayloadSourceBuild();
      b.config('Block', payloadSourceConfigBlock);
      b.config('UnitType', payloadSourceConfigUnit);
      b.configClear(payloadSourceConfigClear);
    });

    this.payloadVoid = def(H(new PayloadVoidBlock('payload-void')), (b) => {
      b.setupRequirements(Category.units, BuildVisibility.sandboxOnly, withStacks());
      b.size = 5;
      b.alwaysUnlocked = true;
      // W10-B2 runtime wiring (PayloadVoidBuild — Java PayloadVoid.java
      // ctor L14-25: payloadSpeed 1.2 from the carrier)
      b.timers = 7;
      b.buildType = () => new PayloadVoidBuild();
    });

    this.heatSource = def(H(new HeatProducerBlock('heat-source')), (b) => {
      b.setupRequirements(Category.crafting, BuildVisibility.sandboxOnly, withStacks());
      // drawer: DrawMulti(DrawDefault, DrawHeatOutput) — visual, skipped
      b.rotateDraw = false;
      b.size = 1;
      b.heatOutput = 1000;
      b.warmupRate = 1000;
      b.regionRotated1 = 1;
      b.itemCapacity = 0;
      b.alwaysUnlocked = true;
      b.ambientSound = 'none';
      // TODO(lead): Java-only field Block.allDatabaseTabs (not on Block yet)
      // W10-B1 runtime wiring (Java HeatProducerBuild, sandbox 1000 heat)
      pinHeatBuild(b, () => new HeatProducerBuild());
      // W10-D3 drawer wiring (Java Blocks.java L6751): DrawDefault + DrawHeatOutput
      attachDrawer(b, [dr.default(), dr.heatOutput()]);
    });

    // Java v160.8: NEW sandbox target-dummy block (Blocks.java L6806-6810,
    // world/blocks/defense/TargetDummy.java). Data plane only — the
    // TargetDummyBuild behavior (tethered 'dummy' unit spawn/pull, DPS meter,
    // 5-value config UI, save/read) is a behavior-layer handover; see
    // W20R-R6.md. Placed HERE (after sandbox sources, before illuminator) so
    // its content id matches official v160.8 load order.
    this.targetDummy = def(H(new TargetDummyBlock('target-dummy')), (b) => {
      b.setupRequirements(Category.defense, BuildVisibility.sandboxOnly, withStacks());
      b.size = 2;
      b.alwaysUnlocked = true;
    });

    // TODO(Java): move
    this.illuminator = def(H(new LightBlockDef('illuminator')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.lightingOnly, withStacks(Items.graphite, 12, Items.silicon, 8, Items.lead, 8));
      b.brightness = 0.75;
      b.radius = 140;
      b.consumePower(0.05);
    });

    // endregion
    // region legacy ==========================================================
    // looked up by name, no ref needed

    H(new LegacyMechPadBlock('legacy-mech-pad'));

    H(new LegacyUnitFactoryBlock('legacy-unit-factory'));

    def(H(new LegacyUnitFactoryBlock('legacy-unit-factory-air')), (b) => {
      b.replacement = this.airFactory;
    });

    def(H(new LegacyUnitFactoryBlock('legacy-unit-factory-ground')), (b) => {
      b.replacement = this.groundFactory;
    });

    def(H(new LegacyCommandCenterBlock('command-center')), (b) => {
      b.size = 2;
    });

    // endregion
    // region campaign ========================================================

    this.launchPad = def(H(new LaunchPadBlock('launch-pad')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.legacyLaunchPadOnly, withStacks(Items.copper, 350, Items.silicon, 140, Items.lead, 200, Items.titanium, 150));
      b.size = 3;
      b.itemCapacity = 100;
      b.launchTime = 60 * 20;
      b.hasPower = true;
      b.acceptMultipleItems = true;
      b.consumePower(4);
      // W20-A7 — Java LaunchPad buildType (LaunchPad.java L83-223)
      b.buildType = () => new LaunchPadBuild();
    });

    this.advancedLaunchPad = def(H(new LaunchPadBlock('advanced-launch-pad')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.notLegacyLaunchPadOnly, withStacks(Items.copper, 350, Items.silicon, 250, Items.lead, 300, Items.titanium, 200));
      b.size = 4;
      b.itemCapacity = 100;
      b.launchTime = 60 * 30;
      b.liquidCapacity = 40;
      b.hasPower = true;
      b.drawLiquid = Liquids.oil;
      b.consumeLiquid(Liquids.oil, 9 / 60);
      b.consumePower(8);
      // W20-A7 — Java LaunchPad buildType (LaunchPad.java L83-223)
      b.buildType = () => new LaunchPadBuild();
    });

    this.landingPad = def(H(new LandingPadBlock('landing-pad')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.notLegacyLaunchPadOnly, withStacks(Items.copper, 200, Items.graphite, 100, Items.titanium, 100));
      b.size = 4;
      b.itemCapacity = 100;
      // coolingEffect: RadialEffect(steamCoolSmoke, 4, 90, 9.5, 180) — kept as base name
      b.coolingEffect = 'steamCoolSmoke';
      b.liquidCapacity = 3000;
      b.consumeLiquidAmount = 1500;
      // W20-A7 — Java LandingPad field default consumeLiquid = Liquids.water
      // (LandingPad.java L47; the port's stat carrier defaults to null)
      b.consumeLiquidType = Liquids.water;
      // W20-A7 — Java LandingPad.init (L88-104): the ConsumeLiquid(consumeLiquid,
      // consumeLiquidAmount) consumer with update(false) + binary efficiency
      initLandingPad(b);
      // W20-A7 — Java LandingPad buildType (LandingPad.java L136-482)
      b.buildType = () => new LandingPadBuild();
    });

    this.interplanetaryAccelerator = def(H(new AcceleratorBlock('interplanetary-accelerator')), (b) => {
      b.setupRequirements(Category.effect, BuildVisibility.campaignOnly, withStacks(Items.copper, 16000, Items.silicon, 11000, Items.thorium, 13000, Items.titanium, 12000, Items.surgeAlloy, 6000, Items.phaseFabric, 5000));
      b.researchCostMultiplier = 0.1;
      b.powerBufferRequirement = 1000000;
      b.size = 7;
      b.hasPower = true;
      b.consumePower(10);
      b.buildCostMultiplier = 0.5;
      b.scaledHealth = 80;
      // W20-A7 — Java Accelerator.init (L84-93): itemCapacity = Σ core-nucleus
      // requirements; capacities per item; consumeItems(launchBlock.requirements)
      initAccelerator(b);
      // W20-A7 — Java Accelerator buildType (Accelerator.java L119-645)
      b.buildType = () => new AcceleratorBuild();
    });

    // endregion campaign
    // region logic ===========================================================

    this.message = def(H(new MessageBlockDef('message')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.graphite, 5, Items.copper, 5));
    });

    this.switchBlock = def(H(new SwitchBlockDef('switch')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.graphite, 5, Items.copper, 5));
    });

    this.microProcessor = def(H(new LogicBlockDef('micro-processor')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.copper, 90, Items.lead, 50, Items.silicon, 50));
      b.instructionsPerTick = 2;
      b.size = 1;
    });

    this.logicProcessor = def(H(new LogicBlockDef('logic-processor')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.lead, 320, Items.silicon, 80, Items.graphite, 60, Items.thorium, 50));
      b.instructionsPerTick = 8;
      b.range = 8 * 22;
      b.size = 2;
    });

    this.hyperProcessor = def(H(new LogicBlockDef('hyper-processor')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.lead, 450, Items.silicon, 150, Items.thorium, 75, Items.surgeAlloy, 50));
      b.consumeLiquid(Liquids.cryofluid, 0.08);
      b.hasLiquids = true;
      b.instructionsPerTick = 25;
      b.range = 8 * 42;
      b.size = 3;
    });

    this.memoryCell = def(H(new MemoryBlockDef('memory-cell')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.graphite, 30, Items.silicon, 30, Items.copper, 30));
      b.memoryCapacity = 64;
    });

    this.memoryBank = def(H(new MemoryBlockDef('memory-bank')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.graphite, 80, Items.silicon, 80, Items.phaseFabric, 30, Items.copper, 30));
      b.memoryCapacity = 512;
      b.size = 2;
    });

    this.logicDisplay = def(H(new LogicDisplayBlock('logic-display')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.lead, 100, Items.silicon, 50, Items.metaglass, 50));
      b.displaySize = 80;
      b.size = 3;
    });

    this.largeLogicDisplay = def(H(new LogicDisplayBlock('large-logic-display')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.lead, 200, Items.silicon, 150, Items.metaglass, 100, Items.phaseFabric, 75));
      b.displaySize = 176;
      b.size = 6;
    });

    this.tileLogicDisplay = def(H(new TileableLogicDisplayBlock('tile-logic-display')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.lead, 8, Items.silicon, 8, Items.metaglass, 8, Items.phaseFabric, 3));
    });

    this.canvas = def(H(new CanvasBlockDef('canvas')), (b) => {
      b.setupRequirements(Category.logic, BuildVisibility.shown, withStacks(Items.silicon, 10, Items.beryllium, 10));
      b.canvasSize = 12;
      b.padding = (7 / 4) * 2;
      b.size = 2;
    });

    this.largeCanvas = def(H(new CanvasBlockDef('large-canvas')), (b) => {
      b.setupRequirements(Category.logic, BuildVisibility.shown, withStacks(Items.silicon, 15, Items.beryllium, 15, Items.surgeAlloy, 5));
      b.canvasSize = 24;
      b.padding = (7 / 4) * 2;
      b.size = 3;
      // Palette: https://lospec.com/palette-list/woodspark (setPaletteFromString)
      b.palette = [
        '452b3f', '8a5865', 'e08d51', 'fabf61',
        'f5eeb0', '2c5e3b', '609c4f', 'c6cc54',
        '78c2d6', '5479b0', '56546e', '839fa6',
        'e0d3c8', 'f05b5b', '8f325f', 'eb6c98',
      ];
    });

    this.reinforcedMessage = def(H(new MessageBlockDef('reinforced-message')), (b) => {
      b.setupRequirements(Category.logic, withStacks(Items.graphite, 10, Items.beryllium, 5));
      b.health = 100;
      b.crushFragile = true;
    });

    this.worldProcessor = def(H(new LogicBlockDef('world-processor')), (b) => {
      b.setupRequirements(Category.logic, BuildVisibility.worldProcessorOnly, withStacks());
      b.canOverdrive = false;
      b.targetable = false;
      b.instructionsPerTick = 8;
      b.forceDark = true;
      b.privileged = true;
      b.size = 1;
      b.maxInstructionsPerTick = 1000;
      b.range = Number.MAX_VALUE; // Float.MAX_VALUE
    });

    this.worldCell = def(H(new MemoryBlockDef('world-cell')), (b) => {
      b.setupRequirements(Category.logic, BuildVisibility.worldProcessorOnly, withStacks());
      b.targetable = false;
      b.privileged = true;
      b.memoryCapacity = 512;
      b.forceDark = true;
    });

    this.worldMessage = def(H(new MessageBlockDef('world-message')), (b) => {
      b.setupRequirements(Category.logic, BuildVisibility.worldProcessorOnly, withStacks());
      b.targetable = false;
      b.privileged = true;
    });

    this.worldSwitch = def(H(new SwitchBlockDef('world-switch')), (b) => {
      b.setupRequirements(Category.logic, BuildVisibility.worldProcessorOnly, withStacks());
      b.targetable = false;
      b.privileged = true;
    });

    // endregion

    console.log(`[Blocks] registered ${content.count(ContentType.block)} blocks`);
  },
};
