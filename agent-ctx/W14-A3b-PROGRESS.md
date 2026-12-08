# W14-A3b Core Launch + Landing Animations — PROGRESS (RESUME of W14-A3)

## Task
Finish round-7 item 1: sector win → core LAUNCH cutscene (Java Control.java win/launch,
Fx.launch, announce); sector enter (Erekir campaign) → core LANDING (core drops + thrust FX).
1:1 with Mindustry v159.7. A3 landed launchanim.ts (wired: logic.ts L57 import,
renderer/inputhandler/effects/dialogs-campaign have W14-A3 refs) — tsc CLEAN at handoff.
A3's own progress file never got past the pending milestones, so remaining work is derived
from code state + Java diff below.

## Ownership
- launchanim.ts (finish/correct)
- game/logic.ts win/landing sections
- renderer cutscene wiring
- effects.ts Fx launch/landing params
- inputhandler/dialogs-campaign launch-path sections (dialogs-campaign in A3b scope per dispatch)
- inputhandler: REPORT PATCHES ONLY (outside launch-path wiring already landed)

## Milestones
- [x] Survey landed code (launchanim.ts 900 LOC + renderer/logic/dialogs-campaign wiring)
- [x] Java-diff audit (Control.java L198-287/414/586/726-741, CoreBlock.java L283-620,
      PlanetDialog.java L1368-1452, Renderer.java L180-195/407-414/538-572,
      World.setSectorRules L299-334, UI.announce L636-653, HudFragment L261-267)
- [x] F1–F8 applied + tsc clean (my files: 0 errors; transient errors in
      dialogs-info/dialogs-techtree are concurrent batch-2 agents A6b/A5-adjacent)
- [x] Static trace (see below)
- [x] tsc clean

## Static trace (final)
- WIN: checkGameState → sectorCapture → SectorCaptureEvent → announce
  "sector.capture.current" (dialogs-messages, pre-existing) — NO GameOverEvent on
  campaign win (Java Logic L327-354) → GameOverDialog chain (W13-R2b D3) untouched.
- LAUNCH: planet dialog Launch → launchSector → hide() → beginLaunchSequence:
  core≠null → Time.runTask(5t) → showLaunch (beginLaunch(true): coreLaunchConstruct +
  coreLaunch snd + WHITE fade-in 130/60→30/60 pow2In→6/60 hold) → zoom 4→0.02,
  core rises/rotates (Layer.space) → Time.runTask(152t) → go(): Time.clear() (Java:
  WorldReloader.begin→logic.reset→Time.clear, same moment) → startGame.
  Pause handling: planet dialog pauses on show (shouldPause); if launched from pause
  menu, logic.update L85-87 auto-resumes when cutscene starts (Control L726-729);
  afterGameOver keeps it frozen — vanilla quirk, replicated.
- LANDING: beginRun → Trigger.newGame → bestCore → camera pin, deathTimer=60-160=-100
  (respawn exactly at landing end), unit removed, land music (other tracks stopped),
  showLanding (beginLaunch(false): coreLand snd + WHITE fade-out 35/60 + Time.run(160):
  Fx.launch + shake(5,5) + thrusterTime=1 + announce(sector+resources sorted by
  contentType,id)) → zoom 0.02→4 pow3, core descends, coreLandDust, clouds
  (erekir ed6542 / serpulo 7457ce@0.5) → prebuildBase fly-in (DEFAULT TEAM ONLY):
  dst(core)/2+coreDelay delay, coreBuildBlock+placeBlock FX, coreBuildShockwave.
- END: landTime 0 → endLaunch → playGameMusic (state.isGame-guarded); Ready stage had
  skipped it (isCutscene); player respawns at core (deathTimer hits +60 at t=160);
  90-tick thruster retract via renderer.landedThrusterDraw (Layer.block+0.05).
- CAMPAIGN START (The Onset): menu → free launch (core==null → go(), matches Java's
  no-core path) → landing on the Onset with prebuildBase fly-in of the prebuilt base.
- Module cycle: launchanim → dialogs-messages (announce) verified cycle-safe (only
  dialogs-editor statically imports game/logic; renderer's launchanim import is
  type-only; announce is a hoisted function).

## Remaining work
- NONE in A3b scope. Report patches for orchestrator (W14-A3b.md F9 list): hud.ts
  pause-key isCutscene gate; inputhandler respawnAt coreLand sound (port addition);
  optional origin-sector replay on menu launches (needs sector saves — future wave).
