# W12-D6 Progress — GZ tutorial first-run E2E (browser)

Task: END-TO-END browser verification of the Ground Zero tutorial first-run
(cutscene pan + objectives label + markers + mining + wave gating + console).
NO source edits. Deliverable: agent-ctx/W12-D6.md.

## Coordination
- 17:45 start. dev.log clean (no OOM; server restarted 17:26 by orchestrator,
  boot re-verified 17:38 per W12-orch-b5-boot.png). No browser process alive
  (D1d finished 17:36; D1e not started yet — no progress file). Proceeding
  solo; session kept to one scripted run.

## Ground truth loaded (from D2/R10 + fresh reads)
- Objectives chain (raw rules JSON, W12-D2-rules-raw.txt):
  0 Item copper x15 [gz.mine (1096,424)] → 1 BuildCount mech-drill x1 [gz.research]
  → 2 CoreItem copper 5 [gz.conveyors] → 3 CoreItem copper 100 [gz.drills]
  → 9 CoreItem lead 25 +flag mineOver [gz.lead] → 6 BuildCount duo x2 [gz.turrets]
  → 15 Flag duoAmmo [gz.duoammo] → 7 BuildCount copper-wall x6 +flag spawnOver [gz.walls]
  → 4 Timer 300t [gz.zone1 @spawn] → 5 Timer 180t [gz.zone2] → 8 Timer 180t +flag spawnWave [gz.zone3]
  → 10 DestroyUnits x1 → 11 BuildCount scatter x1 [gz.aa] → 16 Flag scatterAmmo
  → 12 Timer 3600t +flag spawnWave [gz.defend/@objective.enemiesapproaching]
  → 13 DestroyUnits x2 → 14 Timer 416.52t +flag allowWaves [gz.finish]
- P4 processor @ (94,43): wait-loop getflag mineOver → setflag mineOver false +
  setrule mapArea 10 0 0 256 256; then wait-loop getflag spawnOver →
  cutscene pan 135 230 0.03 0 / wait 11 / cutscene stop 100 100 0.06 0 / stop.
  → cutscene fires ONLY after copper-walls objective completes (deep in tutorial).
  P1: getflag spawnWave → spawnwave natural (skipWave → immediate wave).
  P2: getflag allowWaves → setrule waveSending true + waveTimer true.
- Item objective counts CORE items only (Java state.rules.defaultTeam.items());
  player mining deposits each mined item straight into core when within
  mineTransferRange 220 (MinerComp offloadImmediately) — ore cluster is ~82
  units from core ⇒ counter ticks while mining. Port unit.ts L1206-1264 has it.
- R10-D1/D2/D3 patches confirmed present in source (inputhandler locked() +
  camLocked gate L648-666; renderer maintainCamera cutsceneProvider L419-430 +
  minScale/maxScale L258-266; dialogs-messages driver L216-230 + ResetEvent
  L239-250). minZoom 1.5/maxZoom 6; default targetscale 4 (Scl.scl(4)).
- Default camera: viewpos (825.8,367.0)=tile(103.2,45.9), zoom 4 ⇒ view
  665-985 x ⇒ core (1032,440) and gz.mine marker (1096,424) are OFF-SCREEN
  right at first frame (vanilla-faithful — camera starts at processors).
- state.update: wavetime (starts 14400) only decrements while waveTimer=true;
  runWave fires when wavetime<=0 (skipWave path bypasses timer). GZ waveTimer
  =false at load ⇒ NO waves until P1 natural spawn (zone3) / P2 allowWaves.

## E2E plan (single scripted session, artifacts W12-D6-NN-*.png + -log.txt)
1. Fresh first-run (localStorage.clear + reload) → Play → Campaign → first-run
   dialog → Serpulo → GZ sector → Launch. Screenshots: loading, loading-late.
2. First frame + 6s: camera/rules/player dump, HUD label ("Obtain: 0/15
   Copper" expected — task brief said 0/60 but D2 ground truth says 15),
   markers, waveTimer/wavetime/wave snapshot. Top-left crop 3x.
3. NATURAL mining: click ground near ore → walk → click ore → mine 15 copper;
   sample core count + label; screenshot label advancing to "Build: 1x
   Mechanical Drill".
4. Wave-gate check: state.wave==0, enemies==0, wavetime unchanged 14400,
   waveTimer=false after several minutes in-game.
5. BONUS: J research dialog (mechanical-drill node), then close.
6. Fast-forward (public state only: stats.placedBlockCount/coreItemCount
   records + objectiveFlags set, in chain order so P4 sees mineOver before
   spawnOver) → VERIFY CUTSCENE: 0.7s camera samples (x,y,scale,locked()),
   screenshots mid-glide/at-spawn/end; input-fight test (drag mid-pan);
   zone1/2/3 timer labels; wave 1 spawn via P1 (wave==1, enemies>0).
7. Optional (if session healthy): ff obj11/16 → wait 62s → ff obj13 → obj14
   (7s) → allowWaves → P2 waveTimer=true → countdown label visible.
8. Console dump; QUIT browser.

## Milestones
- 17:45 prep/source verification done; writing script.
- 17:55 script + JS helpers ready (W12-D6-run.sh STAGE=main|tail|quit,
  W12-D6-js/{dump,cam,ore,ff,ff2,ff3}.js). Launching main run.
- NOTE: natural mining = approach-click (walk, follow-cam), then re-scan ore
  screen pos, then ore-click (tryBeginMine at <70 units). ff = public state
  only (stats records + objectiveFlags), chain order preserved so P4 sees
  mineOver before spawnOver.
