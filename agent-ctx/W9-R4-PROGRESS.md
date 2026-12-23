# W9-R4 Progress Log (entities AI/bullets/weapons + unitrenderer spot-check)

## Milestone 0 — Setup (started)
- Read W9-SHARED-BRIEF.md + W8-SUMMARY.md.
- Task: deep 1:1 review of src/game/mindustry/entities/** vs Java; verify A1's playerShooting fix holds; hunt remaining firing-chain divergences.
- Next: list entities files, read core unit/weapon/bullet files.

## Milestone 1 — Audit complete (divergence table)
Files fully read: entities/{unit,bullets,groups}.ts; content/units.ts Weapon/WeaponMount/Shoot* (L440-1120, L1600-1720);
graphics/unitrenderer.ts (spot-check OK — W8 NaN guards intact, no regression); Java: Weapon.java, AIController.java,
GroundAI.java, FlyingAI.java, WeaponsComp.java, BulletComp.java, Units.java, Teams.closestEnemyCore, UnitComp (speed/
prefRotation/remove/update), UnitType.init (weapons mirror + recoilTime default), WaveSpawner (spawnEnemies/eachSpawn).

VERIFIED OK (no fix needed): Weapon.update full chain (reload/recoil/warmup/autoTarget/rotate/continuous/alternate/
shoot-cone gate — exact Java parity incl. targetInterval/targetSwitchInterval + hitSize/2 in shoot range check);
WeaponsComp.aim/controlWeapons/setupWeapons; A1 playerShooting model (tap->state, release clears in update(),
updateMovement pushes controlWeapons(true, state) — matches DesktopInput L695-730/L512/L821/L1007); Bullet.update/
collidesUnit/collisionUnit/pierce bookkeeping; createFull; wave spawnEnemies (per-spawn-point full count, spread,
spawnEffect invincibility+attack AI); UnitType.init weapon mirroring (recoilTime default=reload, *2 on mirror);
unitrenderer (faithful, guarded).

BUGS FOUND (to fix in unit.ts/bullets.ts — both owned):
1. Unit.speed(): flat 0.5 strafePenalty for flying PLAYER units (alpha IS flying) → player always half speed.
   Java: lerp(1, type.strafePenalty, angleDist(vel.angle, rotation)/180) — UnitComp.java L187-191.
2. Unit.closestEnemyCore(): returns FIRST enemy team's FIRST core, not closest — Java Teams.java L39-49 scans all
   enemy teams' cores for min dst2.
3. updateAttack flying movement: binary stop at 0.8*range, no keepDistance back-off — Java FlyingAI.moveTo(target,
   range*0.8, smooth=100, keepDistance=isFlying()) AIController.java L379-432 (slowdown near circleLength,
   reverse+retreat when length<-0.5). Also flying should face target unconditionally (FlyingAI L24 lookAt(target)).
4. updateAttack ground: missing GroundAI core-attack rule (GroundAI.java L26-36: when within range()/1.3 +
   core.block.size*ts/2 of enemy core → target=core); ground faceTarget misses "else face movement" (AIController
   L121-129).
5. Unit.remove(): does not expire continuous mount bullets — Java WeaponsComp.remove L78-89 (mount.bullet.time =
   lifetime-10, null) → dead unit's laser keeps damaging for full lifetime.
6. bullets.ts tileRaycast building-hit snap: port centers on tile (x*ts+ts/2), Java snaps to corner x*ts
   (BulletComp.java L277-279) — affects splash center.
7. bullets.ts collideFloor semantics wrong: port treats it as "any block" (dup of collideTerrain); Java v159.7:
   collideFloor && (tile==null || floor.hasSurface() || block!=air) || collideTerrain && block instanceof
   StaticWall (BulletComp.java L238-248). Only 1 content bullet uses collideFloor (heal bomb) — low impact but exact.
8. [CROSS-FILE, minimal] content/units.ts Weapon.checkTarget (L734-742): missing hitSize/2 range slack in the range
   check — Java Units.invalidateTarget L151-157 adds target hitSize/2. 1-3 line additive edit, will note in report.

NOTED (not fixed, cross-task/report): Predict.intercept absent (aims at current position); UnitGroup.closestEnemy
misses Team.derelict early-out (Units.java L297); AI targets units+core only, no BlockFlag targetFlags (turrets/
generators) or per-mount targeting; no unit-vs-unit physics push; GroundAI stuck detection absent; 1200-unit fixed
target-drop radius (Java re-validates per-mount within weapon range + retarget timer).

Next: implement fixes 1-8, lint, then E2E session (W9-R4): idle 60s no player bullets; wave fights core; hold-click fires.

## Milestone 2 — Fixes implemented (lint clean, dev.log compiles)
1. unit.ts speed(): strafePenalty now lerp(1, type.strafePenalty, angleDist(vel,rotation)/180) — UnitComp.java L187-191.
2. unit.ts closestEnemyCore(): closest core across ALL enemy teams (Teams.java L39-49).
3. unit.ts updateAttack(): rewritten movement — moveToTarget() port of AIController.moveTo L379-432
   (smooth 100, keepDistance=isFlying; arc setLength sign-squared semantics documented),
   faceTargetOrMovement() port of AIController.faceTarget L121-129, GroundAI core-attack rule L26-36,
   GroundAI pathfind-unless-near-core L38-55, FlyingAI lookAt(target) L23-24. Old 1200-radius target
   validation + aim/fire block kept (verified Java-parity earlier).
4. unit.ts remove(): continuous mount bullets expire (WeaponsComp.java L78-89).
5. bullets.ts tileRaycast: building-hit snap to tile CORNER x*ts (BulletComp.java L277-279, was center);
   collideFloor = hasSurface()||block!=air (Floor.java L324), collideTerrain = block.isStatic() (StaticWall).
6. [MINIMAL EDIT, NOT OWNED — content/units.ts] Weapon.checkTarget: + hitSize/2 range slack
   (Units.java L151-157). Noted for report.

bun run lint: CLEAN. dev.log: compiles OK.
Next: E2E session W9-R4 (enter game; idle 60s screenshots 0/30/60; wave arrives → enemies fight core;
hold left click on empty map → player fires; console error check).

## Milestone 3 — E2E VERIFIED + report written (DONE)
Session W9-R4 (closed): 
- Idle 60s: mounts.shoot=[false,false] at 0/30/60s; VLM "NO projectiles" (W9-R4-vlm-idle.json) — A1's
  playerShooting fix NOT regressed.
- Wave 2 (state.wavetime=5 via game's own runWave): 2 daggers target=core-shard, shoot=[true,true],
  core HP 1100→200→0 (game over). VLM confirms "Core is under attack!" banner. Player mounts
  [false,false] throughout the fight.
- Player hold-click on empty ground: shoot=[true,true], totalShots 10,10→15,14 in 3s; release →
  [false,false] immediately + stays false. Idle speed 2.7 = 3*0.9 angle-lerped strafe factor (Java
  parity, was flat 1.5 before fix).
- Console: 0 errors. lint: clean. dev.log: clean.
Report: agent-ctx/W9-R4.md (fix table w/ Java citations, evidence, remaining gaps, cross-task notes).
Cross-file minimal edit flagged: content/units.ts Weapon.checkTarget hitSize/2 (Units.java L151-157).
TASK COMPLETE.
