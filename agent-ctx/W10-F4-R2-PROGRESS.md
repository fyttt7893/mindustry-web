# W10-F4-R2 PROGRESS — unit entity fixes (batch 3, fix track; RESUME of W10-F4)

Mission: resume W10-F4. predict.ts already written (175 LOC). Verify/finish the 9 work items.
Ownership: `entities/unit.ts`, `entities/damage.ts`, `world/blocks/turrets.ts`, `content/statuses.ts`, `entities/predict.ts`.
NOT mine: bullets.ts, ai/**, logic.ts, unitrenderer.ts, content/units.ts → diffs go in report.

## State found on resume (F4 did more than its progress file recorded)
unit.ts (1816 LOC now) ALREADY contains:
- damageContinuousPierce (L776-778) + per-frame status damage/heal + interval-damage flat+remainder (L723-739) [item 2 ✓]
- floor statuses every tick (L677-682) [item 3 ✓]
- closestCore nearest-by-dist2 (L1044-1055) [item 4 ✓]
- Fx.unitShieldBreak in rawDamage (L799-801) + abilities update loop (L1507-1509) + abilities death in destroy (L908-910) + setType ability copies (L323) [item 5 ✓]
- dead-unit fall simulation in updateUnitCompTail (L1515-1550), !dead controller gate (L1438), deadUpdateTicks counter, killed() 90-tick fallback guard [item 6 unit.ts-side ✓; logic.ts state TBD]
- Predict.interceptBullet wired at both unit.ts AI sites: faceTargetOrMovement (L1141), updateAttack per-mount aim (L1213) [AIController L124/L232 ✓]
- updateBoosting ported (L440-445); GroundAI descend (L1189-1191); MinerAI boost-when-mining (L1366-1374) [item 9 partial]
- updateDrowning (L1477-1494), floor damageTaken (L1554-1560), kill-on-solid + boost-escape (L1565-1571) [item 9 ✓]
- MinerAI ore priority: fewest-in-core selection + core-anchored search (L1322-1345) [item 9 ✓]

## Remaining work
1. turrets.ts targetPos → Predict.intercept (Turret L465) [mine]
2. content/units.ts Weapon.update autoTarget → Predict (Weapon L334) [NOT mine — report diff]
3. ai/aicontroller.ts updateWeapons (if exists) → report diff [NOT mine]
4. logic.ts dead-unit update state → report diff if still skipping [NOT mine]
5. C3 hooks: markUnitWalked + unitSlowdown in unit.ts [mine, item 7]
6. Controller-object API for ucontrol (item 8) [mine]
7. Player boost input wiring (inputhandler NOT mine — report)
8. tsc + lint

## Milestones
- [setup] Read W10-SHARED-BRIEF (all addendums), W10-F4-PROGRESS, W10-R6, W10-C3, W10-A4a-R2 follow-up #2; read unit.ts fully (1816 LOC). Created this progress file.
- [reading] Verified F4's unrecorded work is correct vs Java: status damage chain (StatusEffect.java L145-162 exact incl. flat interval + remainder), floor statuses, closestCore, shield-break fx, fall sim (UnitComp L783-810 exact), drowning L630-649, kill-on-solid, MinerAI priority, Predict wiring at unit.ts faceTarget (matches Java AIController faceTarget L121-129: weapons.first().bullet) + updateAttack, turrets.ts targetPosition (Turret.java L453-473 1:1). logic.ts L129 STILL skips dead units (report diff). content/units.ts Weapon autoTarget L828-830 still aims at raw pos (report diff). ai/aicontroller.ts L311/L447 same (report diff, C4b's).
- [plan] Item 8 design: `controller` becomes get/set accessor — getter returns a stable callable `controllerFn` (`unit.controller()` → adapter via getController(), `unit.controller(ai)` installs); setter keeps string states (inputhandler/waves writes keep working). StateController adapter (isLogicControllable = player==null, Java AIController L82 vs PlayerComp L174). updateLogicAI ports LogicAI.java L49-123 (weapons w/ aimControl mapping + movement switch + timeout) driven by lexecutor's LogicAI fields (structural type, no runtime import). Plus UnitLike surface: isAI/canBuild/canMine() overload/maxAccepted/unapply/plans/updateBuilding/addBuild/clearBuilding/resetController/prefRotation. Player boost: PlayerComp.java L228-234 block reading player.boosting (inputhandler keybind diff → report). C3 hooks: markUnitWalked in moveAt/approach, unitSlowdown in floorSpeedMultiplier, drownFloor in updateDrowning (Tankc/Crawlc via type.entityComponents). physics.ts import is acyclic (no runtime unit.ts import). All Unit refs elsewhere are type-only ✓. predict.ts quad bug: Java L93 `vec.set(...)` WITHOUT assigning sol (linear case returns null → intercept falls back to target pos) — port assigned sol; fixing for 1:1.
- [edits] unit.ts (1816 → 2232 LOC): imports (+physics hooks, +unitAiFactories, +type BuildPlanLike from logic/logic); controller-object layer (UnitController interface, UnitControllerFn, LogicAIFields structural type, StateController class, controller get/set accessor + controllerFn + backing controllerState/controllerObject/logicNoTargetTime/stateController); C3 hooks (moveAt/approach walked, floorSpeedMultiplier × unitSlowdown, updateDrowning drownFloor for Tankc/Crawlc); canMine() no-arg overload; maxAccepted; BuilderComp surface (plans/updateBuilding/isBuilding/clearBuilding/addBuild/canBuild); isAI; unapply; updateController restructure (object-controller path + player-boost hook + runControllerState); getController/setControllerObject/resetController/updatePlayerBoosting/prefRotation; updateLogicAI (full LogicAI.java L49-123 port); read() afterRead resetController; header deviations updated. predict.ts: quad linear-case upstream quirk fixed (sol stays null, Java L93).
- [verify] `bunx tsc -p tsconfig.json --noEmit`: 0 errors in ALL five owned files (unit/predict/damage/turrets/statuses); remaining src/ errors are other agents' known list (bullets/puddles/weather → C2-R2, generators → F5, inputhandler → G17) — untouched. `bun run lint` (run 1/2): 0 errors, 1 warning (weather.ts:83 unused eslint-disable — C2-R2's file). inputhandler/waves/lexecutor/logic.ts type-check clean against the new controller accessor.
- [report] Writing W10-F4-R2.md with orchestrator diffs: content/units.ts Weapon autoTarget Predict (Weapon.java L333-340), ai/aicontroller.ts 2 Predict sites (C4b), logic.ts L129 dead-unit update (activates fall sim), unitrenderer.ts L134/165/185 dead-wreck rendering, inputhandler+Player.boosting keybind, logic.ts radar-sort shield()/armor()/maxHealth() field-vs-method mismatch note.
- [verify-2] Runtime smoke test of predict.ts via bun (Time.setDeltaProvider(1)): case1 moving-target intercept (100, 57.735) = analytic 100/√3 ✓; case2 linear-degenerate quirk → no lead (Java L93 sol-unassigned) ✓; case3 static → target pos ✓; case4 src-velocity subtraction (63.397, 36.603) = hand-computed ✓. dev.log: compiles clean after edits (no module errors). @controller/@controlled LAccess sensors are not wired to units anywhere yet (grep: no sense provider) — accessor change cannot affect them; future wiring should use unit.controller() (Java: `controller() instanceof LogicAI l && l.controller != null ? 1 : 0`). All work items complete; report written.
