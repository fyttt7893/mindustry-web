/**
 * generators-extra.ts — port of the two remaining mindustry/maps/generators
 * classes (v159.7): the WorldGenerator interface + BlankPlanetGenerator
 * (W18-D1, items 27+28; completes the maps/generators package 6/6).
 *
 * Java sources (mindustry/maps/generators/, v159.7 c9686eb5):
 *   WorldGenerator.java        (10 L)  — the package's base interface:
 *     `void generate(Tiles tiles, WorldParams params);` + a default no-op
 *     `postGenerate(Tiles tiles){}` ("only for specialized configuration").
 *     Implemented in Java by FileMapGenerator (L18) and BasicGenerator (L18).
 *   BlankPlanetGenerator.java   (27 L) — "A planet generator that provides
 *     no weather, height, color or bases. Override generate().": overrides
 *     PlanetGenerator.addWeather to a no-op and replaces the 3-arg
 *     PlanetGenerator.generate(Tiles, Sector, WorldParams) (PlanetGenerator
 *     .java L182-202) with: `rand.setSeed(sec.id + params.seedOffset +
 *     baseSeed);` → `tiles.fill();` → `generate(tiles, params);` (the
 *     BasicGenerator abstract WorldGenerator.generate).
 *
 * PORT MAPPING (structural): this port's PlanetGenerator role is INLINED in
 * gen/generators.ts (its private `Generator` class + generateWorld entry,
 * ~2500 LOC with per-planet branches; AsteroidGenerator — the only vanilla
 * subclass of BlankPlanetGenerator — is likewise already inlined there per
 * its file header). This file completes the Java class surface 1:1 for
 * source coverage; it does NOT re-route any runtime path (zero behavioral
 * risk). The sector identity type mirrors gen/generators.ts `GenOptions.
 * sector` (W18-A10: Java PlanetGenerator.generate L183-206 seeds the rand
 * with sec.id + params.seedOffset + baseSeed).
 *
 * WorldParams (mindustry/world/WorldParams.java, 11 L) is ported here as
 * well because WorldGenerator.generate's signature references it — the
 * port previously only mentioned it in a generators.ts comment (L1685).
 *
 * TS-DISAMBIGUATION note: Java carries TWO generate overloads here —
 * BasicGenerator's abstract `generate(Tiles, WorldParams)` (the
 * WorldGenerator method) and PlanetGenerator's `generate(Tiles, Sector,
 * WorldParams)` (PlanetGenerator.java L182-202). TS classes cannot keep
 * both under one name; the 3-arg PlanetGenerator overload is renamed
 * `generateSector` (same convention as the port's other Java-overload
 * splits, e.g. distribution.ts drawPlanRegion).
 */
import type { Tiles } from '@/game/mindustry/world/tile';

// ---------------------------------------------------------------------------
// WorldParams (mindustry/world/WorldParams.java L4-11)
// ---------------------------------------------------------------------------

/** Java WorldParams — parameters for loading or generating a world. */
export class WorldParams {
  /** For sectors: World generator seed offset. (Java L6; int) */
  seedOffset = 0;
  /**
   * For sectors: Whether to save the info once the map is generated. A value
   * of 'false' is used for editor generation. (Java L8; default true)
   */
  saveInfo = true;
  /**
   * Position in packed x/y format - not array format. Overrides the core
   * position when generating with a FileMapGenerator. 0 to disable.
   * (Java L10)
   */
  corePositionOverride = 0;
}

// ---------------------------------------------------------------------------
// WorldGenerator (mindustry/maps/generators/WorldGenerator.java L5-10)
// ---------------------------------------------------------------------------

/**
 * Java WorldGenerator interface (L5-10):
 * `void generate(Tiles tiles, WorldParams params);`
 * `default void postGenerate(Tiles tiles){}` — "Do not modify tiles here.
 * This is only for specialized configuration."
 */
export interface WorldGenerator {
  generate(tiles: Tiles, params: WorldParams): void;
  /** Do not modify tiles here. This is only for specialized configuration. */
  postGenerate?(tiles: Tiles): void;
}

// ---------------------------------------------------------------------------
// BlankPlanetGenerator (mindustry/maps/generators/BlankPlanetGenerator.java)
// ---------------------------------------------------------------------------

/**
 * Structural sector identity for the generateSector override — the same
 * shape as gen/generators.ts `GenOptions.sector` (W18-A10; only sec.id is
 * read by BlankPlanetGenerator.generate, Java L19).
 */
export interface BlankSectorId {
  id: number;
}

/**
 * Java BlankPlanetGenerator (L8-24): "A planet generator that provides no
 * weather, height, color or bases. Override generate()."
 *
 * In Java it extends PlanetGenerator (→ BasicGenerator implements
 * WorldGenerator); the port inlines PlanetGenerator into gen/generators.ts,
 * so this class declares the exact subset of PlanetGenerator fields the
 * BlankPlanetGenerator override touches (PlanetGenerator.java L25-28:
 * baseSeed, sector; + tiles/rand from BasicGenerator) and implements
 * WorldGenerator directly.
 */
export abstract class BlankPlanetGenerator implements WorldGenerator {
  /** PlanetGenerator.baseSeed (Java L25; default 0). */
  protected baseSeed = 0;
  /** PlanetGenerator.sector (Java L28; @Nullable). */
  protected sector: BlankSectorId | null = null;
  /** BasicGenerator.tiles (Java; @Nullable until generate). */
  protected tiles: Tiles | null = null;
  /**
   * BasicGenerator.rand — the port's bit-exact arc/math/Rand port lives in
   * gen/generators.ts (GenRand); this field keeps the setSeed contract
   * (PlanetGenerator.generate L188 `rand.setSeed(sec.id + params.seedOffset
   * + baseSeed)`).
   */
  protected rand: { setSeed(seed: bigint): void } | null = null;

  /**
   * Java BlankPlanetGenerator.addWeather (L10-13): an intentional EMPTY
   * override — "provides no weather" (PlanetGenerator.addWeather L102-160
   * would otherwise add terrain-derived weather entries).
   */
  addWeather(_sector: BlankSectorId | null, _rules: unknown): void {
    // Java L11-13: `@Override public void addWeather(Sector sector, Rules
    // rules){ }` — blank generators add no weather.
  }

  /**
   * Java BlankPlanetGenerator.generate (L16-24), replacing PlanetGenerator
   * .generate(Tiles, Sector, WorldParams) (PlanetGenerator.java L182-202):
   * sets tiles/sector, seeds the rand with `sec.id + params.seedOffset +
   * baseSeed`, fills the tile set with empty air tiles, then delegates to
   * the abstract WorldGenerator.generate(tiles, params).
   * (tiles.fill(): world/tile.ts Tiles#fill L1040 — "fills this tile set
   * with empty air tiles", the port of Tiles.java fill. NOTE: unlike the
   * PlanetGenerator base it does NOT set width/height/this.seed and does
   * NOT run the genTile pass — that is the point of "blank".)
   */
  generateSector(tiles: Tiles, sector: BlankSectorId | null, params: WorldParams): void {
    this.tiles = tiles;
    this.sector = sector;
    this.rand?.setSeed(BigInt((sector?.id ?? 0) + params.seedOffset + this.baseSeed));

    tiles.fill();

    this.generate(tiles, params);
  }

  /**
   * BasicGenerator's abstract WorldGenerator.generate (WorldGenerator.java
   * L6) — "Override generate()" per BlankPlanetGenerator's doc comment.
   * Implemented by concrete generators (Java: e.g. AsteroidGenerator).
   */
  abstract generate(tiles: Tiles, params: WorldParams): void;
}
