# W9-R3 Progress Log — map generators (src/game/mindustry/gen/**)

## M1 (turn ~20): Investigation complete — KEY FINDINGS
- gen/** = single file `generators.ts` (1293 L): (a) procedural `Generator` class (Serpulo
  planet gen only; Erekir path is a rough sketch), (b) map genfilters engine (Map.filters /
  Maps.readFilters port) applied when loading .msav maps.
- **Erekir vents (user complaint)**: preset Erekir maps (onset.msav etc.) have vents BAKED as
  floor data (`rhyolite-vent`/`arkyic-vent`/`yellow-stone-vent`/`red-stone-vent`/`carbon-vent`).
  All 5 exist in port content/blocks.ts L968-1006 with correct steam attr + parent (matches
  Java Blocks.java L503-531). So placement on preset maps = MapIO (fine); **rendering of vent
  floors = A8 (cross-task note: SteamVent.drawMain draws parent floor + vent sprite at the
  3x3 center tile, Java world/blocks/environment/SteamVent.java L44-49)**.
- Procedural Erekir gen places **NO vents at all** and wrong palette/ores → rewriting.
- Scanned ALL 69 shipped .msav genfilters tags (zlib-inflate + header parse): only `scatter`
  and `coreSpawn` classes used (all in our registry — no parse failures). `domain.msav` has
  `{}` (object not array → Java JsonIO.read would also fail → default filters; port same).
- Java-only filter classes (blend/distort/median/oreMedian/randomItem/terrain/spawnPath/logic)
  NOT used by shipped maps → low priority (custom imported maps only).
- Port bug: applyGeneratedRules erekir env = terrestrial|scorching|oxygen|groundOil; Java
  Erekir defaultEnv = scorching|terrestrial only (Planets.java L56). Fixing.
- Port bug: waveSpacing fixed 2*toMinutes; Java lerp(60*65*2, 60*60*1, max(threat-0.4,0))
  (SerpuloPlanetGenerator L735). Fixing.
- Serpulo procedural gen gaps vs Java SerpuloPlanetGenerator.generate() (L243-742):
  floor table is a 6x8 invented table vs Java 13x13 `arr` (L34-49); no cells(4)/cells(1);
  no rivers pass (L429-450); no shoreline/naval passes (L453-500); ores: missing
  scrap→metalFloorDamaged flip (L544-546) + invented thorium-clearing near spawn; no
  median(2)/inverseFloodFill/tech(); no sporeMoss→moss / darksand→tar / hotrock→basalt/
  magmarock / white-tree passes (L557-631).
- All utility APIs verified present in port: Simplex.noise2d/3d ([0,1] like arc), Ridged,
  Rand (range/random/nextIntBound), Geometry.circle/d4/d8, Time.toMinutes=3600, Liquids.water.

## M2 (turn ~25): Writing the rewrite
- Replacing Generator class with faithful 2D port of SerpuloPlanetGenerator +
  ErekirPlanetGenerator step order (Java citations inline). Kept documented deviations:
  straight brushed lines instead of A* pathfind; no BaseGenerator ruins; dec map skips the
  two Floor-as-Block entries (taintedWater→water renders wrong in port); dry() helper kept
  for passability (no joinLiquid).
- Next: splice into generators.ts, fix applyGeneratedRules, lint, E2E browser check.

## M3 (R3c, 23:35): R3's splice NEVER HAPPENED — rewriting from scratch
- Verified: `git diff a2ea648 -- gen/generators.ts` = EMPTY; file mtime 18:35, last
  commit 00:04 → generators.ts still the OLD pragmatic version (invented 6x8 floor table,
  no rivers/shoreline/median/cells/inverseFloodFill/tech, no vents on erekir,
  applyGeneratedRules env bug + fixed waveSpacing). R3's prepared fixes are lost (not in
  tool-results, not on disk) — only its progress notes survive.
- Re-derived full Java reference set (all read this session):
  - PlanetGenerator.java L182-202: initial fill = genTile(project(x/w, y/h)) per tile,
    then generate(). noise() L167-170 = Simplex.noise3d(seed, oct, falloff, 1/scl, v) on
    project(x,y) [v NOT rescaled for this call; SerpuloPlanetGenerator overrides with .scl(5)].
  - SectorRect.project L297-302: center + right*(x-0.5)*2 + top*(y-0.5)*2, |top|=|right|=rect radius.
    Serpulo planet radius=1 (Planets.java L123); sector rect radius ≈ sectorSize/3200
    (PlanetGenerator.getSectorSize L177-180).
  - SerpuloPlanetGenerator: arr 13x13 L34-49, dec L51-56, tars L58-61, rawHeight L67-69
    (pow(noise3d(7,0.5,1/3)*1.01, 2.3)+0.04)/1.04, getBlock L194-234 (temp=lerp(|py*2|/rad,
    tnoise, .5), height*1.2 clamp, tar>0.5→tars), genTile L181-190 (wall; Ridged(seed+1,2,22)>0.31→air),
    generate() L243-742: rooms L328-343, spawn scan L345-383 (waterTiles<=4, enemySpawns=
    rand(1,max(threat*4,1)), espawn=rotate(180+range(60))), erase L385-388, connections L390-398,
    cells(1) L402, naval L404-424 (waters/total>=0.19 → connectLiquid), distort(10,6) L426,
    rivers L429-450 (Ridged.noise3d(2,v,1,1/55)+noise2d(sector.id,2,.6,1/7,x,y)*0.1>0.17),
    shoreline L453-474 (shallow→deep variant if 3-rad clear), naval deep L476-500,
    ores L502-528 (poles=|sector.v.y|; coal/tit/thor by noise3d(seed,2,.5,1)+poles>thr*1.3;
    scrap 25%; freq rand(-0.1,0.01)-i*.01+poles*.04), ore pass L530-547 (0.22+i*.01;
    scrap&&chance(.33)→floor=metalFloorDamaged), trimDark/median(2)/inverseFloodFill/tech L549-555,
    tweaks L557-631 (sporeMoss→moss, darksand→tar, hotrock→basalt/magmarock, white trees,
    dec), ruins L633-710 SKIP, invalid ores L712-717, loadout L719, spawn overlays L721-723,
    rules L733-741 (winWave=10+5*max(threat*10,1), waveSpacing=lerp(60*65*2,60*60,max(t-.4,0)),
    env=defaultEnv, enemyCoreBuildRadius=600, Waves.generate(...,naval)).
  - ErekirPlanetGenerator: consts L19-27, terrain[8] L29, rawHeight L56-58 (noise3d(seed,8,.7,
    1/.9, +10)), rawTemp L60-62 (dst(0,0,1)*2.2-noise3d(8,.54,1.4)*2.9), getBlock L64-101
    (crystalline ice<0.3+ridge*.3; carbon ice<0.6 for rhyo/yellow/reg; beryllic ridge>0.28;
    red ice>3.1, reg ice>2.7), genTile L103-121 (crater 1%, air Ridged(seed+1,2,14)>0.13,
    carbon Ridged(seed+2,y+4,3,6)>0.6), generate L124-433: slag pass L125-147 (sector temp>0.7),
    cells(4) L149, regolith walls L152-156 (noise(3,.4,13)>.59), spawn/end L161-170 (trns(rand360,
    w/2.6), erase 15, brush pathfind stroke 9, erase 15), arkycite L173-188 (beryllic→arkyic band
    |n-0.5|<0.09; !nearWall n(4,.8,87)>0.64→arkyciteFloor), median/blend L190-204, distort x2 L197-198,
    rough rhyo/darkness/plates/dense pass L206-237, inverseFloodFill L239, blend(redStoneWall,
    denseRed,4) L242, erase(end,6)+spawn overlay L245-249, ores L252-297 (graphitic wall, wall-ore-
    beryllium, ore-tungsten, crystal thorium, crystalFloor, clusters 0.09/orbs 0.23/blocks 0.3),
    remove TallProps near ores L300-304, trimDark L306, VENTS L308-413 (pass1: rhyolite chance
    .002 + 5x5 rhyo check → rhyoliteVent 3x3; pass2: min rand(6,9) vents, chance .00018*(1+it),
    skip near spawn/crystal, 3x3 no-solid/steam/slag/arkycite, vent type by floor [beryllic/arkyic→
    arkyicVent, yellow/reg→yellowStoneVent, red/dense→redStoneVent, carbon→carbonVent, else rhyolite],
    blend circle rand(6,14) skewed-Y), invalid ores L415-419, decoration(.017) L421, rules L424-432
    (env=defaultEnv, placeRangeCheck, waves=false).
  - BasicGenerator: median L44-78, distort L244-261 (noise(x-155,y-200,scl,mag)-mag/2),
    cells L282-319 (birth/death 16/16 r3), pass L331-341 (floor/block/ore writeback),
    blend L407-429, brush/erase L431-445 (within strict <), trimDark L451-462 (getDarkness
    d4), inverseFloodFill L464-490, tech L218-242 (secSize 20), decoration L392-405, nearWall/
    nearAir/near/removeWall L343-390.
  - SteamVent.java L28-44: offsets = 3x3 ring around center minus (1,1) → placement is the
    3x3 neighborhood via tiles.get(pos+tile+1).
  - Floor.java: isDeep()=drownTime>0 (L327), hasSurface L324-326, init wall L181-187 (name+
    "-wall", darksand→dune fallback, else AIR — old port's stoneWall fallback was WRONG).
  - arc: Rand.change=nextDouble<chance, random(int,int)=min+nextInt(max-min+1), Seq.random=
    items[rand.random(0,size-1)], Mathf.within=dst2<dst²(STRICT), Vec2.setToRandomDirection(rand).
- Port API verification (all present): Simplex.noise2d/3d [0,1] statics; Ridged.noise2d/3d
  (seed,x,y,z,oct,scl); Rand(nextIntBound/random/range/nextFloat/nextDouble — NO chance →
  local helper); Geometry.circle clipped (x-major, dst2<=r²) + d4/d8/d4x/d4y; world.getDarkness
  (borderDarkness=true default, matches Java minus sector polygon); content.get(type,id);
  Tiles.each/set/getn/geti/in; Tile(floor,overlay,wall) ctor; FloorBlock.wall populated
  (blocks.ts L1060-1142 — but stone/darksand/mud etc. NOT set → keep name-lookup helper
  wallOf with darksand→dune-wall, fallback AIR not stoneWall); drownTime set on exactly the
  6 Java-deep floors; SteamVentBlock instanceof = steam attr; all erekir blocks/ores/walls/
  vents exist (blocks.ts L884-1006, 1090-1290, 1459-1476); rules.winWave/placeRangeCheck/
  hideSpawns exist; Env/defaultEnv correct for serpulo.
- Environment facts: generated worlds reached ONLY via Random Map button (dialogs.ts L983,
  startGame(null) → planet not passed → always serpulo) + editor generate; erekir procedural
  path currently unreachable from UI (still porting it faithfully per task).
- NEXT (in progress): write new head (lines 1-614 replacement) to /tmp/gen-head.ts, cat with
  /tmp/gen-tail.ts (filter engine L616-1294, untouched, verified by R3 M1), lint, dev.log,
  E2E.

## M4 (R3c2, final continuation): SPLICE LANDED — file verified structurally
- generators.ts (2300 L) contains the FULL rewrite: wallOf (L120, darksand→dune,
  AIR fallback), isDeep=drownTime (L99), SectorPatch projection, BasicGenerator
  passes (median/cells/distort/tech/blend/inverseFloodFill/trimDark L286-591),
  SerpuloPlanetGenerator (13x13 arr L681, generate L872-1205: rooms/spawn/rivers/
  shoreline/naval/ores/tweaks), ErekirPlanetGenerator (generate L1208-1509: slag/
  arkycite/crystals/2-pass vents L1390-1483), placeVent 3x3 (L1517),
  applyGeneratedRules FIXED (env erekir=scorching|terrestrial L1588; waveSpacing
  lerp L1592). Tail L1623-2300 = 678 lines byte-identical to /tmp/gen-tail.ts
  (verified via diff; only the 12-line tileHash helper sits between head+tail).
- R3c wrote the head directly into generators.ts (mtime 23:38) — /tmp/gen-head.ts
  never existed separately.
- NEXT: spot-check fidelity vs Java (getBlock temp/rad, arr table, vents), lint,
  dev.log, E2E Random Map.
