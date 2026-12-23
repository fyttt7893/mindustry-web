/**
 * Planet + SectorPreset content registries — port of mindustry.content.Planets
 * and mindustry.content.SectorPresets (v159.7).
 *
 * REGISTRATION ORDER IS SAVE-CRITICAL:
 * - planets: sun, erekir, gier, notva, tantros, serpulo, verilus
 * - sector presets: groundZero, saltFlats, testingGrounds, frozenForest,
 *   biomassFacility, taintedWoods, crateredBattleground, ruinousShores,
 *   perilousHarbor, facility32m, windsweptIslands, stainedMountains,
 *   extractionOutpost, coastline, weatheredChannels, navalFortress, frontier,
 *   fungalPass, infestedCanyons, atolls, sunkenPier, mycelialBastion,
 *   overgrowth, tarFields, impact0078, desolateRift, nuclearComplex,
 *   littoralShipyard, planetaryTerminal (serpulo), then onset, aegis, lake,
 *   intersect, atlas, split, basin, marsh, peaks, ravine, caldera-erekir,
 *   stronghold, crevice, siege, crossroads, karst, origin (erekir).
 *
 * Meshes/grids are NOT built here (renderer/campaign tasks); generator ids and
 * the AsteroidGenerator data are stored as plain data instead.
 */
import { Color } from '../../arc/graphics/color';
import { content, ContentType } from '../core/content';
import { Team } from '../core/teams';
import type { GameRules } from '../core/state';
import { AsteroidGenConfig, Env, Planet, SectorPreset } from '../type/types';

function hex(h: string): Color { return new Color().setHex(h); }

/** SunMesh palette for the menu/renderer (Planets.java sun meshLoader). */
export const SunMeshColors = {
  color1: 'ff7a38', color2: 'ff9638', color3: 'ffc64c',
  color4: 'ffc64c', color5: 'ffe371', color6: 'f4ee8e',
};

export const Planets = {
  sun: null as unknown as Planet,
  erekir: null as unknown as Planet,
  tantros: null as unknown as Planet,
  serpulo: null as unknown as Planet,
  gier: null as unknown as Planet,
  notva: null as unknown as Planet,
  verilus: null as unknown as Planet,

  load(): void {
    this.sun = content.handle(new Planet('sun', null, 4));
    this.sun.bloom = true;
    this.sun.accessible = false;

    this.erekir = content.handle(new Planet('erekir', this.sun, 1, 2));
    this.erekir.generator = 'erekir'; // ErekirPlanetGenerator
    this.erekir.alwaysUnlocked = true;
    this.erekir.landCloudColor = hex('ed6542');
    this.erekir.atmosphereColor = hex('f07218');
    this.erekir.defaultEnv = Env.scorching | Env.terrestrial;
    this.erekir.startSector = 10;
    this.erekir.atmosphereRadIn = 0.02;
    this.erekir.atmosphereRadOut = 0.3;
    this.erekir.tidalLock = true;
    this.erekir.orbitSpacing = 2;
    this.erekir.totalRadius += 2.6;
    this.erekir.lightSrcTo = 0.5;
    this.erekir.lightDstFrom = 0.2;
    this.erekir.clearSectorOnLose = true;
    this.erekir.defaultCore = 'core-bastion';
    this.erekir.iconColor = hex('ff9266');
    this.erekir.enemyBuildSpeedMultiplier = 0.4;
    this.erekir.allowLaunchToNumbered = false;
    this.erekir.updateLighting = false;
    this.erekir.defaultAttributes.set('heat', 0.8);
    this.erekir.ruleSetter = (r: GameRules) => {
      r.waveTeam = Team.malis;
      r.placeRangeCheck = false;
      r.hideSpawns = false;
      r.fog = true;
      r.staticFog = true;
      r.lighting = false;
      r.coreDestroyClear = true;
      r.onlyDepositCore = true;
    };
    this.erekir.campaignRuleDefaults = { fog: true, hideSpawns: false, rtsAI: true };
    this.erekir.unlockedOnLand.push('core-bastion');

    this.gier = content.handle(makeAsteroid('gier', this.erekir, 'ferric-stone-wall', 'carbon-wall', -5, 0.4, 7, 1, (gen) => {
      gen.min = 25;
      gen.max = 35;
      gen.carbonChance = 0.6;
      gen.iceChance = 0;
      gen.berylChance = 0.1;
    }));

    this.notva = content.handle(makeAsteroid('notva', this.sun, 'ferric-stone-wall', 'beryllic-stone-wall', -4, 0.55, 9, 1.3, (gen) => {
      gen.berylChance = 0.8;
      gen.iceChance = 0;
      gen.carbonChance = 0.01;
      gen.max += 2;
    }));

    this.tantros = content.handle(new Planet('tantros', this.sun, 1, 2));
    this.tantros.generator = 'tantros'; // TantrosPlanetGenerator
    this.tantros.accessible = false;
    this.tantros.visible = false;
    this.tantros.atmosphereColor = hex('3db899');
    this.tantros.iconColor = hex('597be3');
    this.tantros.startSector = 10;
    this.tantros.atmosphereRadIn = -0.01;
    this.tantros.atmosphereRadOut = 0.3;
    this.tantros.defaultEnv = Env.underwater | Env.terrestrial;
    this.tantros.ruleSetter = () => {};

    this.serpulo = content.handle(new Planet('serpulo', this.sun, 1, 3));
    this.serpulo.loadPlanetData = true;
    this.serpulo.generator = 'serpulo'; // SerpuloPlanetGenerator
    this.serpulo.enemyFactoryActivationDelay = 60 * 60 * 2;
    this.serpulo.launchCapacityMultiplier = 0.5;
    this.serpulo.sectorSeed = 2;
    this.serpulo.allowWaves = true;
    this.serpulo.allowLegacyLaunchPads = true;
    this.serpulo.allowSectorInvasion = true;
    this.serpulo.allowLaunchSchematics = true;
    this.serpulo.enemyCoreSpawnReplace = true;
    this.serpulo.allowLaunchLoadout = true;
    this.serpulo.ruleSetter = (r: GameRules) => {
      r.waveTeam = Team.crux;
      r.placeRangeCheck = false;
      r.hideSpawns = true;
      r.derelictRepair = true;
      r.coreDestroyClear = true;
    };
    this.serpulo.showRtsAIRule = true;
    this.serpulo.iconColor = hex('7d4dff');
    this.serpulo.atmosphereColor = hex('3c1b8f');
    this.serpulo.atmosphereRadIn = 0.02;
    this.serpulo.atmosphereRadOut = 0.3;
    this.serpulo.startSector = 170;
    this.serpulo.alwaysUnlocked = true;
    this.serpulo.allowSelfSectorLaunch = true;
    this.serpulo.landCloudColor = hex('7457ce').aof(0.5); // Pal.spore.cpy().a(0.5f)
    this.serpulo.sectorCaptureReplacements = {
      'metal-tiles-12': 'metal-tiles-11',
      'metal-tiles-6': 'metal-tiles-10',
    };

    this.verilus = content.handle(makeAsteroid('verilus', this.sun, 'stone-wall', 'ice-wall', -1, 0.5, 12, 2, (gen) => {
      gen.berylChance = 0;
      gen.iceChance = 0.6;
      gen.carbonChance = 0.1;
      gen.ferricChance = 0;
    }));

    // orbitOffset depends on the registered content id (Java assigns it inside
    // the Content constructor); ids are final once handled.
    for (const p of content.byType(ContentType.planet)) (p as Planet).updateOrbitOffset();
  },
};

/** Java Planets.makeAsteroid — asteroid generator + display data (mesh loading skipped). */
function makeAsteroid(
  name: string, parent: Planet, base: string, tint: string,
  seed: number, tintThresh: number, pieces: number, scale: number,
  cgen: (gen: AsteroidGenConfig) => void
): Planet {
  const p = new Planet(name, parent, 0.12);
  p.hasAtmosphere = false;
  p.updateLighting = false;
  // Java adds a single empty tile sector (Ptile.empty); the campaign module recreates it.
  p.camRadius = 0.68 * scale;
  p.minZoom = 0.6;
  p.drawOrbit = false;
  p.accessible = false;
  p.clipRadius = 2;
  p.defaultEnv = Env.space;
  p.iconName = 'commandRally';
  p.generator = 'asteroid';
  p.asteroidGen = {
    base, tint, seed, tintThresh, pieces, scale,
    min: 20, max: 30, stoneChance: 0, iceChance: 0, carbonChance: 0, berylChance: 0, ferricChance: 1,
  };
  cgen(p.asteroidGen);
  return p;
}

export const SectorPresets = {
  // serpulo
  groundZero: null as unknown as SectorPreset,
  crateredBattleground: null as unknown as SectorPreset,
  biomassFacility: null as unknown as SectorPreset,
  taintedWoods: null as unknown as SectorPreset,
  frozenForest: null as unknown as SectorPreset,
  ruinousShores: null as unknown as SectorPreset,
  facility32m: null as unknown as SectorPreset,
  windsweptIslands: null as unknown as SectorPreset,
  stainedMountains: null as unknown as SectorPreset,
  tarFields: null as unknown as SectorPreset,
  frontier: null as unknown as SectorPreset,
  fungalPass: null as unknown as SectorPreset,
  infestedCanyons: null as unknown as SectorPreset,
  atolls: null as unknown as SectorPreset,
  sunkenPier: null as unknown as SectorPreset,
  mycelialBastion: null as unknown as SectorPreset,
  extractionOutpost: null as unknown as SectorPreset,
  saltFlats: null as unknown as SectorPreset,
  testingGrounds: null as unknown as SectorPreset,
  overgrowth: null as unknown as SectorPreset,
  impact0078: null as unknown as SectorPreset,
  desolateRift: null as unknown as SectorPreset,
  nuclearComplex: null as unknown as SectorPreset,
  planetaryTerminal: null as unknown as SectorPreset,
  coastline: null as unknown as SectorPreset,
  navalFortress: null as unknown as SectorPreset,
  weatheredChannels: null as unknown as SectorPreset,
  perilousHarbor: null as unknown as SectorPreset,
  littoralShipyard: null as unknown as SectorPreset,
  // erekir
  onset: null as unknown as SectorPreset,
  aegis: null as unknown as SectorPreset,
  lake: null as unknown as SectorPreset,
  intersect: null as unknown as SectorPreset,
  basin: null as unknown as SectorPreset,
  atlas: null as unknown as SectorPreset,
  split: null as unknown as SectorPreset,
  marsh: null as unknown as SectorPreset,
  peaks: null as unknown as SectorPreset,
  ravine: null as unknown as SectorPreset,
  caldera: null as unknown as SectorPreset,
  stronghold: null as unknown as SectorPreset,
  crevice: null as unknown as SectorPreset,
  siege: null as unknown as SectorPreset,
  crossroads: null as unknown as SectorPreset,
  karst: null as unknown as SectorPreset,
  origin: null as unknown as SectorPreset,

  load(): void {
    const serpulo = Planets.serpulo;
    const erekir = Planets.erekir;

    // region serpulo

    this.groundZero = content.handle(new SectorPreset('groundZero', serpulo, 15));
    this.groundZero.alwaysUnlocked = true;
    this.groundZero.addStartingItems = true;
    this.groundZero.captureWave = 10;
    this.groundZero.difficulty = 1;
    this.groundZero.overrideLaunchDefaults = true;
    this.groundZero.noLighting = true;
    this.groundZero.startWaveTimeMultiplier = 3;

    this.saltFlats = content.handle(new SectorPreset('saltFlats', serpulo, 101));
    this.saltFlats.difficulty = 5;

    this.testingGrounds = content.handle(new SectorPreset('testingGrounds', serpulo, 3));
    this.testingGrounds.difficulty = 7;
    this.testingGrounds.captureWave = 33;

    this.frozenForest = content.handle(new SectorPreset('frozenForest', serpulo, 86));
    this.frozenForest.captureWave = 15;
    this.frozenForest.difficulty = 2;

    this.biomassFacility = content.handle(new SectorPreset('biomassFacility', serpulo, 81));
    this.biomassFacility.captureWave = 20;
    this.biomassFacility.difficulty = 3;

    this.taintedWoods = content.handle(new SectorPreset('taintedWoods', serpulo, 221));
    this.taintedWoods.captureWave = 33;
    this.taintedWoods.difficulty = 5;

    this.crateredBattleground = content.handle(new SectorPreset('crateredBattleground', serpulo, 18));
    this.crateredBattleground.captureWave = 20;
    this.crateredBattleground.difficulty = 2;

    this.ruinousShores = content.handle(new SectorPreset('ruinousShores', serpulo, 213));
    this.ruinousShores.captureWave = 30;
    this.ruinousShores.difficulty = 3;

    this.perilousHarbor = content.handle(new SectorPreset('perilousHarbor', serpulo, 47));
    this.perilousHarbor.difficulty = 4;

    this.facility32m = content.handle(new SectorPreset('facility32m', serpulo, 64));
    this.facility32m.captureWave = 25;
    this.facility32m.difficulty = 4;

    this.windsweptIslands = content.handle(new SectorPreset('windsweptIslands', serpulo, 246));
    this.windsweptIslands.captureWave = 30;
    this.windsweptIslands.difficulty = 4;

    this.stainedMountains = content.handle(new SectorPreset('stainedMountains', serpulo, 20));
    this.stainedMountains.captureWave = 30;
    this.stainedMountains.difficulty = 3;

    this.extractionOutpost = content.handle(new SectorPreset('extractionOutpost', serpulo, 165));
    this.extractionOutpost.difficulty = 5;

    this.coastline = content.handle(new SectorPreset('coastline', serpulo, 108));
    this.coastline.captureWave = 30;
    this.coastline.difficulty = 5;

    this.weatheredChannels = content.handle(new SectorPreset('weatheredChannels', serpulo, 39));
    this.weatheredChannels.captureWave = 40;
    this.weatheredChannels.difficulty = 9;

    this.navalFortress = content.handle(new SectorPreset('navalFortress', serpulo, 216));
    this.navalFortress.difficulty = 8;

    this.frontier = content.handle(new SectorPreset('frontier', serpulo, 50));
    this.frontier.difficulty = 4;

    this.fungalPass = content.handle(new SectorPreset('fungalPass', serpulo, 21));
    this.fungalPass.difficulty = 2;

    this.infestedCanyons = content.handle(new SectorPreset('infestedCanyons', serpulo, 210));
    this.infestedCanyons.difficulty = 4;

    this.atolls = content.handle(new SectorPreset('atolls', serpulo, 1));
    this.atolls.difficulty = 7;

    this.sunkenPier = content.handle(new SectorPreset('sunkenPier', serpulo, -1));
    this.sunkenPier.captureWave = 50;
    this.sunkenPier.difficulty = 8;

    this.mycelialBastion = content.handle(new SectorPreset('mycelialBastion', serpulo, 260));
    this.mycelialBastion.difficulty = 8;

    this.overgrowth = content.handle(new SectorPreset('overgrowth', serpulo, 134));
    this.overgrowth.difficulty = 5;

    this.tarFields = content.handle(new SectorPreset('tarFields', serpulo, 23));
    this.tarFields.captureWave = 40;
    this.tarFields.difficulty = 5;

    this.impact0078 = content.handle(new SectorPreset('impact0078', serpulo, 227));
    this.impact0078.captureWave = 45;
    this.impact0078.difficulty = 7;

    this.desolateRift = content.handle(new SectorPreset('desolateRift', serpulo, 123));
    this.desolateRift.captureWave = 18;
    this.desolateRift.difficulty = 8;

    this.nuclearComplex = content.handle(new SectorPreset('nuclearComplex', serpulo, 130));
    this.nuclearComplex.captureWave = 50;
    this.nuclearComplex.difficulty = 7;

    this.littoralShipyard = content.handle(new SectorPreset('littoralShipyard', serpulo, 204));
    this.littoralShipyard.difficulty = 9;

    this.planetaryTerminal = content.handle(new SectorPreset('planetaryTerminal', serpulo, 93));
    this.planetaryTerminal.difficulty = 10;
    this.planetaryTerminal.isLastSector = true;

    // SectorSubmissions.registerSectors() only registers map-submission links
    // for procedural sectors — no SectorPreset content entries; omitted here.

    // Java SectorPreset.initialize (type/SectorPreset.java L88-95): the ctor
    // index is only the ORIGINAL position — planets/serpulo.json's "presets"
    // map (Planet.getData().presets) remaps preset names to their actual
    // sector ids. Erekir has no remap (identities). Applied so preset.sector
    // is the real planet-grid tile id (matches the campaign dialog grid,
    // e.g. groundZero 15 -> 170) — required by OnSector/SectorComplete
    // objectives (game/research.ts). Table = core/assets/planets/serpulo.json.
    const SERPULO_PRESET_REMAP: Record<string, number> = {
      groundZero: 170, saltFlats: 98, testingGrounds: 169, frozenForest: 64,
      biomassFacility: 23, taintedWoods: 145, crateredBattleground: 219,
      ruinousShores: 41, perilousHarbor: 214, facility32m: 65,
      windsweptIslands: 97, stainedMountains: 223, extractionOutpost: 213,
      coastline: 164, weatheredChannels: 166, navalFortress: 165, frontier: 86,
      fungalPass: 221, infestedCanyons: 85, atolls: 75, sunkenPier: 173,
      mycelialBastion: 143, overgrowth: 142, tarFields: 99, impact0078: 266,
      desolateRift: 271, nuclearComplex: 228, littoralShipyard: 204,
      planetaryTerminal: 217,
    };
    for (const [name, id] of Object.entries(SERPULO_PRESET_REMAP)) {
      const p = content.getByName<SectorPreset>(ContentType.sector, name);
      if (p !== null && p.sector !== id) {
        p.originalPosition = p.sector;
        p.sector = id;
      }
    }

    // endregion
    // region erekir

    this.onset = content.handle(new SectorPreset('onset', erekir, 10));
    this.onset.alwaysUnlocked = true;
    this.onset.difficulty = 1;

    this.aegis = content.handle(new SectorPreset('aegis', erekir, 88));
    this.aegis.difficulty = 3;

    this.lake = content.handle(new SectorPreset('lake', erekir, 41));
    this.lake.difficulty = 4;

    this.intersect = content.handle(new SectorPreset('intersect', erekir, 36));
    this.intersect.difficulty = 5;
    this.intersect.captureWave = 9;
    this.intersect.attackAfterWaves = true;

    this.atlas = content.handle(new SectorPreset('atlas', erekir, 14));
    this.atlas.difficulty = 5;

    this.split = content.handle(new SectorPreset('split', erekir, 19));
    this.split.difficulty = 2;

    this.basin = content.handle(new SectorPreset('basin', erekir, 29));
    this.basin.difficulty = 6;

    this.marsh = content.handle(new SectorPreset('marsh', erekir, 25));
    this.marsh.difficulty = 4;

    this.peaks = content.handle(new SectorPreset('peaks', erekir, 30));
    this.peaks.difficulty = 3;

    this.ravine = content.handle(new SectorPreset('ravine', erekir, 39));
    this.ravine.difficulty = 4;
    this.ravine.captureWave = 24;

    this.caldera = content.handle(new SectorPreset('caldera-erekir', erekir, 43));
    this.caldera.difficulty = 4;

    this.stronghold = content.handle(new SectorPreset('stronghold', erekir, 18));
    this.stronghold.difficulty = 7;

    this.crevice = content.handle(new SectorPreset('crevice', erekir, 3));
    this.crevice.difficulty = 6;
    this.crevice.captureWave = 46;

    this.siege = content.handle(new SectorPreset('siege', erekir, 58));
    this.siege.difficulty = 8;

    this.crossroads = content.handle(new SectorPreset('crossroads', erekir, 37));
    this.crossroads.difficulty = 7;

    this.karst = content.handle(new SectorPreset('karst', erekir, 5));
    this.karst.difficulty = 9;
    this.karst.captureWave = 10;

    this.origin = content.handle(new SectorPreset('origin', erekir, 12));
    this.origin.difficulty = 10;
    this.origin.isLastSector = true;

    // endregion
  },
};
