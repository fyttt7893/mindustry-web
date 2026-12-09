# W12-R10 PROGRESS — GZ tutorial flow review (REPORT ONLY, no edits, no browser)

Task: 1:1 review of Ground Zero TUTORIAL runtime flow vs vanilla v159.7.
Scope (from brief):
1. 5 world-processor programs: every LExecutor instruction used (setrule waveTimer/
   waveSending/mapArea, spawnwave, cutscene pan/stop, getflag/setflag, sensor @ammo,
   fetch, @counter) — port status in lexecutor.ts + logicblocks.ts.
2. MapObjectives engine: 17 objectives' isComplete logic vs Java MapObjective subclasses
   + HUD label rendering (position/format) vs Java HudFragment mission label.
3. Gating chain: waveTimer=false → messages → objectives → setrule waveTimer=true → HUD reacts.
4. Message UI (dialogs-messages.ts) vs Java MessageBlock/MessageFragment.
5. Camera during cutscene (input lock).
6. Starting inventory (core empty, loadout=[], addStartingItems preset).
7. Snowfall weather + first-frame visuals.

Ground truth read: W12-SHARED-BRIEF.md (batch 4), W12-D2.md, W12-D2-rules-raw.txt
(17 objectives raw arc-JSON above), W12-D2-groundZero-full.txt.

## Milestones
- [t0] Brief + D2 artifacts read; scope confirmed; this file created.
- [t1] All 15 mlog instructions used by the 5 GZ programs verified 1:1 vs
  LExecutor.java (getflag/setflag L2102-2150, jump/wait/stop L1183-1245,
  op/sensor/fetch L1345-1409, setrule L1753-1832 + checkMapArea L1835-1883,
  spawnwave L2152-2192, cutscene L1309-1343). LVar/ConditionOp null-obj
  semantics exact (watcher loops with 0 turrets behave identically).
  privileged=true for world-processors confirmed (logicblocks.ts L237).
- [t2] MapObjectives: all 17 GZ objectives' types + update()/text() verified
  1:1 vs MapObjectives.java; JSON parser (parents/editorPos/class guard)
  matches JsonIO.java L289-347. Timer duration unit = TICKS (@Second is
  editor-only) — zone1 300t=5s, defend 3600t=60s, finish 416.52t≈7s.
  Stats counters wired: placedBlockCount (buildblock.ts L820, plans L567),
  coreItemCount (storage.ts L157 = CoreBlock.java L837-842), enemyUnitsDestroyed
  (unit.ts L1102). HUD mission label = HudFragment L1065-1154 1:1 (hud.ts
  L1390-1501); marker draw pass = Renderer.java L385-400 1:1.
- [t3] Gating chain verified end-to-end: campaign launch rulesBase (no
  Gamemode.apply; survival mode arg inert), beginRun no waveTimer forcing,
  liveRules proxy → setrule flips state.rules, state.update 1:1 (waveTimer
  gate), canSkipWave 1:1 (waveSending gate → skip button disabled during
  tutorial), wavetime 14400 grace = Logic.play L272.
- [t4] Message UI (FlushMessageI → announce/notify/toast/mission) 1:1 vs
  LExecutor L1890-1945 + UI.java L626-653 + HudFragment L728-778; marker
  driver + cutscene driver reviewed. DEFECTS FOUND: D1 no inputLocks/locked()
  (player-follow camera fights the P4 pan), D2 cutscene zoom override missing
  (vanilla pans at zoom 1.5), D3 logicCutscene never reset on menu,
  D4 notify icon (Icon.ok 40px vs Icon.info 32px), D5 toast slide animation.
- [t5] Starting inventory: Java Logic.play L277 gate + FileMapGenerator
  L131-140 both no-ops for GZ (loadout=[], addStartingItems=true, no
  schematic) → core EMPTY; port play() unconditional clear+add-loadout —
  same result for GZ (D7 note: gate not ported, matters for erekir later).
  Spawn-ore clearing: vanilla's is a no-op bug (`tile.` vs `(wx,wy)`) — port
  doesn't clear either ✓.
- [t6] Weather: addWeatherFromTerrain = PlanetGenerator.addWeather 1:1
  (snow 57% dominant → Weathers.snow) applied at PlayEvent for campaign;
  PlayEvent cooldown shuffle + weatherAlpha fade 1:1. noLighting=true honored
  (lighting stays false; no Universe lighting tick — D8 info).
- [t7] WaveSpawner integration: spawnwave natural → skipWave → runWave →
  spawnEnemies (spawn overlay (135,230), ring scatter, flyer edge spawns,
  campaign multipliers D7a/b) verified. Wrote final report W12-R10.md.

## Remaining work
- None for this review (REPORT ONLY). D1-D5 patches specified in W12-R10.md
  for the orchestrator (inputhandler.ts + renderer.ts + dialogs-messages.ts
  ownership: F2/A5 input sections, A2b label section, renderer unowned →
  orchestrator).
