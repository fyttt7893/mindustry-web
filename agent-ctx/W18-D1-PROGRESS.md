# W18-D1 Progress (porter: coverage audit + port biggest gaps)

## Task
Items 27+28: continue porting remaining uncovered Java source; strict quality/coverage checks.
Role D1: NEW files only + coverage report. Cannot edit files owned by A1-A14.

## Plan
1. Coverage audit: diff Java tree vs src/game/mindustry tree per package.
2. Verify W17 files (legs.ts, commandmode.ts, legacy-saves.ts, packet-io.ts, network-io.ts) exist + are wired (grep imports).
3. Pick 2-4 highest-value unported systems, port 1:1 into NEW files with Java citations.
4. Wire imports only in files I own/create; otherwise cross-task request.
5. Compile check (dev.log), boot smoke test + screenshot.
6. lint + tsc report.

## Log
- [t0] Read W18-SHARED-BRIEF.md. Starting coverage audit.

## Coverage audit (DONE — details in report)
- W17 files ALL WIRED: legs.ts (unitrenderer.ts:50, renderer.ts:80, unit.ts:74),
  commandmode.ts (hud.ts:139), legacy-saves.ts (saveio.ts:87), packet-io.ts
  (net-client.ts:66, dialogs.ts:78), network-io.ts (net-client.ts:67). NOT dead code.
- Name-level class coverage per package (Java class names found in TS tree):
  world/blocks 163/169 (6 missing = modding-API only: PayloadAmmoTurret, TiledWall,
  WobbleProp, SingleBlockProducer, UnitTetherBlock, TileBitmask), distribution 20/20,
  defense 25/26, power 17/17, production 13/14, liquid 6/6, storage 3/3, payloads 14/14,
  units 9/9, logic 7/7, sandbox 6/6, environment 24/26, heat 4/4, legacy 4/4, campaign 3/3.
  ai 27/29 (Asm+PathfindQueue missing→NOW PORTED), ai/types 15/16 (AssemblerAI→PORTED).
  entities/bullet 22/26 (4 missing→PORTED), comp merged into unit.ts (OK), effect OK.
  graphics 33/40 (LightRenderer/ParticleRenderer/Voronoi/Debug = known no-ops/API).
  io 27/28 + versions 18/18. logic 33/34 (LogicScript = modding API; LogicOp 45/45 ops,
  LExecutor 53/53 instructions — COMPLETE, verified vs Java enum/class lists).
  maps 22/34: filters 10/18 (8 missing→PORTED), generators 4/6 (WorldGenerator =
  desktop schematic gen, BlankPlanetGenerator trivial), planet 4/4 COMPLETE.
  net 11/15 (BeControl/CrashHandler/SteamAdmin server-desktop only). type 27/34
  (missing = API-only: MagneticStorm/SolarFlare never registered in Weathers.java,
  MineWeapon/PointDefenseBulletWeapon unused by vanilla content). ui/fragments 10/14
  (Console/Hints/Performance/PlayerList missing). content 14/15 (TeamEntries = MP teams).
  async 3/4 (AsyncProcess base class only). game 21/21, core 12/13 (PerfCounter).
- Content sampling: items 22/22, liquids 10/10, statuses 23/23, units 65≈64 (Java),
  blocks 425/425 named + construct16 + legacy5, bullets 6/6 internal (matches v159.7
  Bullets.java), weathers 6/6. Planet generators (Serpulo/Erekir/Tantros/Asteroid)
  fully ported in gen/generators.ts (~1700 LOC w/ citations).
- Bundled .msav maps (68) use ONLY already-ported filters (Scatter/Ore/EnemySpawn/
  Mirror/CoreSpawn) — scanned via zlib inflate + regex. Custom maps may use any of 18.

## Port targets (NEW files, D1 scope)
1. ai/astar.ts — Astar + PathfindQueue (Java ai/Astar.java 104L + PathfindQueue.java 145L)
2. ai/types/assembler-ai.ts — AssemblerAI (25L; assemblyDrone controller, Erekir assemblers)
3. ai/types/prebuild-ai.ts — PrebuildAI (250L; BuilderAI fallback under rules.prebuildAi)
4. gen/filters-extra.ts — 8 missing map filters (Blend/Distort/Logic/Median/OreMedian/
   RandomItem/SpawnPath/Terrain, ~380L) + buffered-apply support
5. entities/bullets-extra.ts — EmptyBulletType/MultiBulletType/PointBulletType/
   InterceptorBulletType (~196L)

## Log (continued)
- [t1] Audit complete (see above). All W17 files wired. LogicOp + LExecutor verified
       complete. Starting ports.
- [t2] NEW FILES CREATED (all pass `bunx tsc --noEmit -p tsconfig.check.json`;
       1 pre-existing error remains elsewhere: ui/dialogs-editor.ts L1282
       `Mathf.radDeg` missing — reported, not mine to fix):
  1. src/game/mindustry/ai/astar.ts (~330 LOC) — Astar.java + PathfindQueue.java
     1:1. Runtime-verified: PathfindQueue heap order 1..5 ✓, swept-AABB collide
     formula hand-traced + smoke (entry t=0.5 @ (55,55) ✓ matches Java math).
  2. src/game/mindustry/ai/types/assembler-ai.ts (~52 LOC) — AssemblerAI.java
     1:1 (assemblyDrone controller; wiring → ai/index.ts cross-task).
  3. src/game/mindustry/ai/types/prebuild-ai.ts (~393 LOC) — PrebuildAI.java
     1:1 incl. static sortPlans (BlockIndexer.java L124 consumer).
  4. src/game/mindustry/gen/filters-extra.ts (~490 LOC) — the 8 missing map
     filters + GenerateFilter buffered-apply branch (Java L22-48) ported.
  5. src/game/mindustry/entities/bullets-extra.ts (~350 LOC) —
     EmptyBulletType/MultiBulletType/PointBulletType/InterceptorBulletType +
     arc Geometry.iterateLine + EntityCollisions.collide verbatim.
  All 5 bundle via `bun build` (158-module graph, import-time OK). Full-world
  runtime test of Astar blocked by test-harness module-order artifacts
  (behavior-bridge circular init under ad-hoc import order; the real app
  graph via boot/launcher.ts is unaffected — Next compiles it fine).
