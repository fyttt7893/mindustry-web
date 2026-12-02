# W10-R4 PROGRESS — Generators review (REPORT ONLY)

Task: REVIEW the W9-R3/A8 generators rewrite in `src/game/mindustry/gen/generators.ts`
against Java `mindustry/maps/generators/` + `mindustry/maps/planetgenerators/`.
No source edits. Output: `agent-ctx/W10-R4.md`.

Ownership: REPORT ONLY (no edits anywhere).

## Milestones

- [milestone 1] Read W10-SHARED-BRIEF (incl. batch-2 addendum). Created this progress file.
- [milestone 2] Read TS `src/game/mindustry/gen/generators.ts` fully (2352 lines): Generator class
  (BasicGenerator helpers, SectorPatch, serp/erek genTile+getBlock), generateWorld entry,
  rules tail, map filters (Ore/Scatter/Noise/RiverNoise/Clear/CoreSpawn/EnemySpawn/Mirror),
  genfilters lenient-JSON parsing + mapFilters/applyMapFilters. Note: planet generators live in
  `mindustry/maps/planet/` (not planetgenerators/). Next: Java refs.
- [milestone 3] Read Java refs fully: PlanetGenerator.java (noise() base = Simplex seed 0!),
  BasicGenerator.java (all helpers, Mathf.within strict-<), SerpuloPlanetGenerator.java (756 L),
  ErekirPlanetGenerator.java (435 L), FileMapGenerator.java, Planets.java (defaultEnv/sectorSize),
  Floor.java init (wall/decoration), SteamVent.java offsets, arc Rand.java (xorshift128+),
  arc Simplex/Ridged/Mathf (within strict <), Geometry.circle, GenerateFilter.java + 8 filter
  classes, Maps.java (defaultMapNames 18, readFilters, addDefaultOres), MapIO.generatePreview,
  MapListDialog.rebuildMaps, Sector.makeRect/SectorRect.project.
- [milestone 4] Cross-checked port support files: arc/util/noise.ts (claims bit-exact simplex,
  fround caveat), arc/util/math.ts Rand (= java.util.Random LCG, NOT arc xorshift — header
  comment in generators.ts says "arc Rand"), world/tile.ts Geometry.circle (uses `<=` vs arc
  strict `<`), world/world.ts loadGenerator/getDarkness/filterContext, io/mapio.ts (createMap/
  loadMap FilterContext/generatePreview(FromTiles)), maps/maps.ts (114 msav load; builtInMaps
  includes canyon; custom-game dialog filters 18 correctly), dialogs-campaign.ts launchSector
  (loads maps/<planet>/<preset>.msav ✓), dialogs.ts MapListDialog cards + DEFAULT_MAP_NAMES(18),
  dialogs-editor.ts generate (250 default, serpulo) + sector generate (200×200, planet-aware).
- [milestone 5] Extracted genfilters tags from all 68 vanilla msav maps via python+zlib: only
  Scatter/Ore/Mirror/CoreSpawn/EnemySpawn classes used (all ported); 13 maps have `{}`/`[]`
  (verified arc Json: `{}` throws → Java falls back to default filters = port behavior ✓);
  NO vanilla map carries a filter `seed` field.
- [milestone 6] Wrote final report agent-ctx/W10-R4.md: verdict = structurally faithful with
  5 real fidelity bugs (Geometry.circle `<=` in median; near/removeWall `<=`; erekir noise()
  seed 0 vs this.seed; Rand LCG vs xorshift + draw-order drift; chanceAt Point2.pack vs
  Pack.longInt), 8 unported filter classes (vanilla-safe), several LOW rule-tail nits.
- [DONE] Task complete. Report: agent-ctx/W10-R4.md (verified all cited TS/Java line numbers;
  no source edits; no lint needed). Follow-up owners needed for F1-F3 (tile.ts + generators.ts).
