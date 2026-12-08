# W12-R7 PROGRESS — REVIEW track: Ground Zero map/campaign load path vs Java

Task: deep review of what happens AFTER msav parse (complaint #9: GZ renders "almost
completely different"). REPORT ONLY — no source edits, no browser.

## Milestones
- [t0] Briefs read (W12-SHARED-BRIEF incl. Batch 2, W12-D2.md, W12-D2-rules-raw.txt).
  A7b progress file appeared at 15:47 (A7b in flight) — re-read before finalizing: A7b
  still at harness stage; my findings are new information for it.
- [t1] launchSector (dialogs-campaign L1176-1248) reviewed vs PlanetDialog/Control/
  World/Logic Java. RED FLAG (a) CLEARED: startGame NEVER applies opts.mode when
  opts.rules is set (core/game.ts L230-232 uses opts.rules directly; mode only used
  for null-map fallback + applyRules when rules==null). No survival stomp. The
  `mode: Gamemode.survival` arg at L1242 is inert-but-misleading.
- [t2] Java campaign chain established: Control.playNewSector L571-589 →
  world.loadSector L265-297 (setSectorRules BEFORE+after generate; addWeather;
  planet.applyRules = ruleSetter THEN CampaignRules.apply — hideSpawns ends FALSE
  for serpulo) → FileMapGenerator.generate (SaveIO.load w/ FilterContext{end=
  applyFilters-only, isMap=true}; core pass; preset.rules winWave) → logic.play
  (wavetime=waveSpacing*2*diffMult=14400; loadout semantics). GZ preset:
  addStartingItems, captureWave=10, noLighting, overrideLaunchDefaults(+allowLaunch
  Loadout=false default) → no launch schematic, core EMPTY. startWaveTimeMultiplier
  = 3f is DEAD CODE in v159.7 (no consumer — verified by grep).
- [t3] genfilters: GZ carries 5 scatter filters (stone/shale-boulder/snow-boulder/
  sand-boulder/basalt-boulder, chance 0.015) — Java FilterContext applies them EVERY
  load (randomized seed) → vanilla GZ gains ~80-100 snow/basalt boulders on open
  tiles at runtime. Port MapIO.loadMap L363-373 wires world.filterContext(mapFilters
  (tags)) for the plain-context path → campaign GZ DOES get boulders ✓. D2's raw-tile
  ground truth has none (expected). FileMapGenerator L104-111 spawn-ore-clear is a
  no-op in vanilla itself (lambda captures outer tile) — do not "fix".
- [t4] io/saveio.ts audit: region order v13/v11 ✓ (L345-358, L1152-1165), patches
  v13 asset fmt + readRules-after-patches ✓ (L446-465 vs SaveVersion L544-583),
  readMeta wave/wavetime/tick/stats ✓ but VIEWPOS SKIPPED (L420-421) — defect D1.
  readMap 1:1 (L597-701 vs SaveVersion L291-391). readRules lacks Java's
  sector-restore+applyRules (L199-204) — part of defect D2.
- [t5] WorldLoadEvent ordering defect D2 confirmed: startGame fires it at game.ts
  L238 BEFORE logic.beginRun assigns state.rules (L253-254 → logic.ts L331), and a
  first fire happens inside readMap→endMapLoad — BOTH with sector-less map-tag
  rules → logic.ts L391-414 campaign handler (coreIncinerates/allowEdit*/
  worldProcessorPlayerLink/planet enemy modifiers, Java Logic L102-125) NEVER runs.
  Also double-fire (Java fires once).
- [t6] Camera defect D1 confirmed: port inputhandler.begin() L475-486 centers camera
  on core + respawns there; Java readMeta sets camera+player=viewpos (SaveVersion
  L168-171) + Control WorldLoadEvent L97-107. GZ starts at tile (103.2,45.9) not the
  core (129,55).
- [t7] Render-path audit: atlas COMPLETE for GZ (5182 regions/4 pages — snow1-3,
  basalt1-3, ice1-3, snow/dune/ice-wall 1/2/large, snow-pine 48x48, ores, hotrock/
  magmarock, metal-floor-damaged — earlier "missing sprites" scare was my own
  single-page parser bug). floorDrawMain/edges/StaticWall -large split+variants 1:1.
  DEFECT D3: StaticTree crop (StaticTree.java L18-46, crop=8px/side vs walls) only
  exists in menubg.ts, NOT in blockrenderer staticWallDrawBase → 2195 snow-pines
  render uncropped. DEFECT D5: spawn overlay (135,230) drawn in-game (Java
  SpawnBlock editor-only).
- [t8] mapArea: initial darkness ✓ (blockrenderer L1381-1392 = BlockRenderer L309-
  342), runtime setrule mapArea expansion ✓ (env-binding L596-613 → blocks.reload +
  minimap.updateAll = Renderer L251-254). DEFECT D4: unit bounds limitMapArea branch
  missing (unit.ts L2048-2073 vs UnitComp L658-689) — player can walk into the
  pitch-black out-of-area region.
- [t9] Waves/weather/objectives/processors verified correct (see report). Micro:
  wave ground spawn uses random radius disc vs Java constant-radius ring (Vec2.rnd);
  campaign enemySpawnMultiplier/boss rounding unapplied (no-op at normal); tick not
  reset on play (Java L99); campaignWaveTimeMultiplier never synced from planet
  campaign rules.
- [t10] W12-R7.md written (deliverable). Coordinated findings: D1/D2 partially in
  A7b-owned files (saveio.ts/logic.ts) + orchestrator (game.ts/inputhandler/unit/
  blockrenderer/dialogs-campaign).
