# W12-R9 PROGRESS — fresh-eyes patch review (REPORT ONLY)

## Task
Fresh-eyes review of EVERY orchestrator-applied patch + landed agent edit from Batch 3/4 addenda.
Verify 1:1 vs Java under /home/z/mindustry-ref/, hunt regressions. NO edits.

## Review checklist (from brief)
1. dialogs-techtree.ts elbow (L687-695) + formatAmount + wasPaused + ICON_MED
2. camera3d.ts rotate() idt() + planet3d.ts mulRgb/MAP_COLORS/randomDirection
3. icons.ts registerContentIcons metrics (Scaling.fit + y-down yoffset + v/v2)
4. game.ts system-stage early rules + deleted WorldLoadEvent + logic.ts applyCampaignOverrides idempotence (flag vs rules serialization)
5. saveio.ts lastViewPos + inputhandler begin() viewpos camera + respawnAt(x,y) defaults
6. powerblocks autolink cap removal + A3c P1-P6 wiring
7. world.ts BlockIndexer rebuild
8. unit.ts limitMapArea bounds (Java UnitComp L658-689 semantics)
9. waves.ts campaign multiplier + ring spawn + state.ts fields + dialogs-campaign applyCampaignRules
10. A2c settings/KeybindDialog/menu + A7c StaticTree crop/spawn overlay/tick reset/readRules sector-restore
11. F1/F2/F3/F4 in-flight edits (progress files)

## Milestones
- [2025-06-14] Brief read; progress file created. Starting item-by-item review.

- [milestone 1] Items 1-2 reviewed:
  - techtree elbow VERIFIED 1:1 (2-pass z emulation documented; Java L786-811).
  - wasPaused OK (net.active() moot; uiBack sound missing LOW).
  - ICON_MED=32 OK (Vars.java L139).
  - formatAmount: techtree local strips trailing ".0" (arc Strings.fixed keeps → vanilla "1.0K"); ui.ts canonical copy MISSING the ≥1000 tier (shows "2500" vs "2.5k"); dialogs-info.ts also missing; 3 divergent copies.
  - camera3d rotate() idt() fix VERIFIED correct; mulRgb 3 call sites VERIFIED vs SunMesh.java L23 + SerpuloPlanetGenerator L171-178.
  - MAP_COLORS: ALL 33 entries independently verified by decoding sprites.aatls+PNG center pixels (script agent-ctx/W12-R9-mapcolors-check.ts + /tmp/r9chain.ts) — 33/33 OK incl. the 9 fixed hexes.
  - FINDING: randomDirection RNG order fixed BUT component mapping y/z-swapped vs arc setFromSpherical (Vec3.java L154-162). LOW-MED.

- [milestone 2] Item 3 (icons.ts registerContentIcons) VERIFIED 1:1:
  size=(int)(lineHeight/scaleY) ✓; Scaling.fit min(size/w,size/h) + int trunc ✓;
  xoffset int-div ✓; yoffset conversion (size-h)-trunc((size-h)/2)-ascent cross-checked
  vs R1 algebra (arc quad top = drawY+ascent+yoff_j+h) ✓; v/v2 unswapped correct for port
  region convention (v=bottom,v2=top → drawLayout top-left gets v2=top → upright) ✓;
  xadvance/fixedWidth/page filter/logo-page/Iconc maps ✓. No regressions found.

- [milestone 3] Items 4-5, 7 reviewed:
  - game.ts system-stage early rules: CORRECT (Java World.setSectorRules #1 analog + SaveVersion readRules context-sector contract; state.reset() then assign; no duplicate WorldLoadEvent — verified only ONE fire per load: readMap context.end(), mirroring Java read() region order incl. readRules inside readDataPatches L525 = Java SaveVersion L582).
  - logic.applyCampaignOverrides: body 1:1 with Java Logic.java L96-125. Idempotence flag does NOT leak: GameRules.toJson is field-by-field (state.ts L1237+) — `__campaignOverridesApplied` never serialized; fromJson fresh object → re-applies on resume EXACTLY like Java (incl. vanilla's compounding ×0.4 quirk on erekir resume). VERIFIED CORRECT.
  - saveio lastViewPos + inputhandler.begin() + respawnAt(x,y): CORRECT (death-respawn respawnAt(core) defaults to core.x/y ✓; Java SaveVersion L168-171 + Control.java L101-108 semantics; port spawns fresh unit at viewpos — documented approximation).
  - world.ts BlockIndexer rebuild (A7c-D8): port-specific necessity (readMap setBlock default-team + direct team assign without re-index) — rebuild correct + idempotent (includes-guards), Team.all hole-guard consistent, registerCore signature OK, state.reset() replaces Teams so no stale active. Java BlockIndexer ALSO rebuilds ore quadrants/floor flags (not ported — INFO scope gap, not regression).

- [milestone 4] Items 8-10 reviewed:
  - unit.ts updateBounds limitMapArea: VERIFIED 1:1 vs Java UnitComp.java L661-689 (bot/left/top/right, warpDst repel, margin, grounded clamp, kill ±250=finalWorldBounds); team.isAI() exists and matches Java Team.java L112-113 exactly. CONFIRMED CORRECT.
  - waves.ts spawnEnemies: campaign multiplier 1:1 (Java WaveSpawner.java L76-82 incl. boss floor/int, Mathf.round ≡ JS Math.round for positives); ground spawn ring (Vec2.rnd L408-411 = setToRandomDirection().scl — CONSTANT radius) ✓; flyer Mathf.range ✓.
  - applyCampaignRules (dialogs-campaign L719-743): 1:1 vs Java CampaignRules.apply L24-49 (fog/staticFog/hideSpawns/randomWaveAI/pauseDisabled/objectiveTimerMultiplier/rtsAI/4 wave-team multipliers) + DIFFICULTIES table exact (Difficulty.java enum).
  - FINDING: percentStat() L671-675 tag ternary INVERTED vs Java Difficulty.percentStat/percentStatNeg (L40-45) — difficulty tooltip colors red/green swapped.
  - FINDING (LOW): state.campaignWaveTimeMultiplier/campaignEnemySpawnMultiplier cached at launch; save-resume does not refresh them (Java reads live from planet campaignRules). CampaignRulesDialog hidden() re-applies so mid-session changes propagate.
  - logic.play(): wavetime grace 1:1 (Logic.java L269-275); tick reset ≡ Java PlayEvent listener L91-102; runWave order 1:1 (L318-326). FINDING (LOW-MED): play() loadout block missing Java's campaign skip guard (Logic.java L277: !isCampaign() || !planet.allowLaunchLoadout || preset.addStartingItems).
  - launchSector rules chain ≈ Java playNewSector model (map.rulesBase + ruleSetter + campaignRules + sector + captureWave); sector-restore (readRules) does NOT fight beginRun rules-assign (map-tag rules object is discarded; final = opts.rules with overrides applied exactly once — verified object identity through the pipeline).
