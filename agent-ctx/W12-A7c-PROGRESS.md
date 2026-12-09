# W12-A7c Progress — Ground Zero finish (successor of W12-A7b/A7)

Task: round-6 complaint #9 — apply R7's REMAINING defects (D3 StaticTree crop,
D4 limitMapArea unit bounds [report-only], D5 spawn overlay gate, D6/D7 LOWs),
verify GZ load end-to-end statically vs D2 ground truth, audit floor/wall render.

Ownership: maps/maps.ts, game/logic.ts, io/saveio.ts, graphics/blockrenderer.ts.
unit.ts / dialogs-campaign.ts / waves.ts / state.ts patches → report only.
NO browser. tsc after each unit; lint max 2×.

Orchestrator ALREADY APPLIED: R7-D1 (viewpos camera via saveio lastViewPos +
inputhandler begin), R7-D2 (game.ts early rules assign + applyCampaignOverrides
from beginRun + duplicate WorldLoadEvent deleted).

## Plan
1. D3 StaticTree crop in blockrenderer.ts (Java StaticTree.java L18-46;
   existing impl reference ui/menubg.ts L580-606).
2. D5 spawn overlay gate in blockrenderer.ts floorDrawMain (SpawnBlock.java L14-19).
3. D6/D7: campaignWaveTimeMultiplier (logic.ts mine?), ground-spawn ring/disc,
   state.tick reset on play, double state.reset() (saveio.ts mine).
4. D4: write exact unit.ts patch for orchestrator (UnitComp.java L658-689).
5. Static end-to-end GZ load trace vs D2 (launchSector→startGame→MapIO→beginRun).
6. Floor blend + wall shadow audit in blockrenderer.ts.

## Milestones
- [2026-06-14] Brief, D2, R7 read. Starting D3.
- [2026-06-14] **D3+D5 DONE (blockrenderer.ts)**: new `staticTreeDrawBase` (Java
  StaticTree.java L18-46 verbatim: crop=(w-tilesize*4)/2 px per StaticWall-adjacent
  side via UV-subrect + ±crop/2*Draw.scl center offset; dispatch StaticTreeBlock
  BEFORE StaticWallBlock; no -large/variants/ore-tail — Java override is complete).
  New `overlayDrawBase` (OverlayFloor.java L19-21: variant region ONLY, no edges —
  fixes latent edge-bleed-over-ores deviation; SpawnBlock.java L14-19 gate:
  SpawnBlockDef + !state.isEditor → nothing drawn). Routed floorDrawOverlay +
  StaticWall wall-ore tail through overlayDrawBase. d4x/d4y added (Tile.nearby(rot)
  = +x,+y,-x,-y). tsc CLEAN (only pre-existing agent-ctx errors).
  NOTE: StaticTree extends StaticWall in Java → adjacent trees crop each other;
  our instanceof StaticWallBlock includes StaticTreeBlock — matches.
- [2026-06-14] **D7c+D2-tail DONE (logic.ts + saveio.ts)**:
  logic.ts play(): `state.tick = 0` after PlayEvent (Java Logic.java L91-102
  listener — "//tick resets on new save play"); GZ's tag tick 338.16 no longer
  carries in. saveio.ts: SaveReadState.sector stash — loadBytes stashes
  state.rules.sector across state.reset() (Java: SaveIO.load's logic.reset
  wipes GameState; the sector comes back via context.getSector()) and readRules
  restores it + applySectorPlanetRules (Planet.applyRules L295-306: ruleSetter
  + defaultAttributes + env + planet; CampaignRules.apply tail already ran on
  the launch rules — ui not importable from io) + serpulo→erekir env swap
  (SaveVersion.java L206-209). This REPAIRS the orchestrator's R7-D2 'system'
  early-rules-assign (loadBytes' reset was wiping it — sector now survives the
  load). Fallback sector source: the save's own rules JSON (port writes sector;
  Java SaveSlot.load's makeSectorContext analog). tsc CLEAN.
- [2026-06-14] **D8 FOUND (report patch, world.ts)**: headless probe shows ALL
  loaded buildings indexed under Team.derelict (sharded.buildings EMPTY; the
  core-shard also sits in derelict.cores — "phantom core"). Root: SaveVersion
  readMap creates buildings via tile.setBlock(block) (default team derelict) →
  Building.add → world.addBuild registers team lists + core at ADD time;
  readBase then assigns the real team directly (Java BuildingComp.readBase L220
  does the SAME direct write — Java avoids the stale index because
  BlockIndexer.java L69-100 REBUILDS the whole index on WorldLoadEvent).
  Effects: enemy closestTarget (aicontroller.ts L578 scans
  teams.get(team).buildings) finds NO sharded buildings on loaded campaign
  maps → GZ wave units ignore the core; fetch build/buildCount team queries
  wrong; derelict lists polluted. Exact patch in W12-A7c.md.
- [2026-06-14] **END-TO-END VERIFIED (agent-ctx/W12-A7c-verify.ts, all PASS
  except D8)**: 'system'-stage-replicated launch → MapIO.createMap →
  filterContext(genfilters) → SaveIO.load: 256×256; floors/walls EXACT D2
  counts (snow 37445, basalt 16204, ice 11037; snow-wall 29963, dune-wall
  14849, ice-wall 9010, snow-pine 2195 + boulders 92/27); spawn overlay
  @(135,230) not drawn in-game; readRules restores sector serpulo-0 +
  ruleSetter (crux/derelictRepair); waveTimer/waveSending=false, waves=true,
  limitMapArea (90,20,70,60), 5 wave groups, loadout=[]; logic.play: wavetime
  14400 + tick 0 + state playing; tree-crop geometry exact for 9 neighbor-mask
  classes (position/size/UV vs Java math); 61 buildings (5 world-processors
  sharded, core-shard @(129,55) sharded+EMPTY, 55 derelicts); 1795 dark trees
  correctly skipped (Java FloorRenderer L320 isDarkened&&data>=5), 400 drawn.
  Floor blend audit: snow/ice/basalt/darksand/metal-floor/deep-water -edge
  sprites 96×96 present; floorDrawEdges/drawBlended re-read vs Floor.java
  L352-390 — 1:1. Wall shadows: shadowTex 0.71-alpha encoding ≡ Java
  white-FBO+blendShadowColor (lerp black 0.71) via darkness shader; W8-D2
  half-tile phase fix intact. NOTE: harness needed real page-size stub
  textures + Draw.scl=0.25 (Texture has NO (w,h) ctor — old A7 render harness
  `new Texture(1,1)` produced 0×0 + Infinity UVs).
- [2026-06-14] tsc CLEAN (src/game), eslint CLEAN (1×). Report → W12-A7c.md.

## Remaining work
- Orchestrator patches in W12-A7c.md §Remaining: D8 world.ts team-index
  rebuild [HIGH], D4 unit.ts limitMapArea bounds [MED], D6 dialogs-campaign
  campaignWaveTimeMultiplier [LOW], D7a/b waves.ts ring+multiplier [LOW],
  D7d game.ts campaign reset gating [LOW].
