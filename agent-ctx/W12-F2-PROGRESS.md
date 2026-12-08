# W12-F2 — input/HUD defect patches (fix track, batch 4)

Task: apply remaining input/HUD defects from R3/R4 in MY files:
- `src/game/mindustry/input/inputhandler.ts` (R4-D2/D4/D5/D6/D7/D9 + cheap LOWs)
- `src/game/mindustry/ui/hud.ts` (R3 MED uiIcon in hovered headers)
- `src/game/arc/scene/scene.ts` (R3-D12 tooltip style — A2c's exact patch)

D1/D3 already applied by orchestrator (do NOT redo).

## Milestones

- [setup] Read W12-SHARED-BRIEF.md (batch 4 addendum), W12-R4.md, W12-R3.md, W12-A2c.md (tooltip patch section). Ownership confirmed.

- [D6] update() poll gate: `!playerAlive ? pollInputNoPlayer : pollInputPlayer` — Java DesktopInput L503-510 (NOT gated on paused/overUI). pollInputPlayer gained the L583 hasField early-return; pollInputNoPlayer ported 1:1 from L565-580 (incl. !hasMouse gate + commandMode branch). overUI kept for the cursor-apply section.
- [D5] validPlace: appended Java InputHandler L2365-2385 own-queued-plans overlap check (vpPredicate L2360-2363, player.isBuilder() = unit!=null && unit.canBuild(), PlayerComp L107-109). Added `ignoreUnits` param (Java L1798/L1814/L1825 flush* pass true) — placeAt + flushPlans now ignoreUnits=true. New private `buildValidPlace` (= static Build.validPlace, no own-plans check) used for the queued-plan ghost tint (Java drawBuildPlans L1453 uses the static one).
- tsc: ZERO src/ errors after unit.
- [D7] cursorTileX/Y: block.offset snap while selectedBlock() (isPlacing && mode != breaking, DesktopInput L935-937; InputHandler.tileX/tileY L2105-2118, rawTile L2097-2103). Added rawCursorX/rawCursorY locals in pollInputPlayer (Java L588) for the schematic follow/F-tap/F-release/break-F-capture branches (Java L596-599/L617/L626/L779-783 use raw).
- [D4a] ghost guard: `&& this.selectX === -1` (Java DesktopInput L203 = ELSE branch of the line gate L194).
- [D4b] line-preview loop + drawOverPlan pass wrapped in `if (mode === placing && block !== null)` (Java L194-202); last-plan drawArrow now uses `this.block` like Java L197-198 (R4-D17 one-liner).
- [D2] drawBreaking(BuildPlan) → Java L1491-1498 (breaking → drawBreakingTile(x,y) = drawSelected(current block, Pal.remove) L1520-1526; non-breaking → drawSelected(plan.block, Pal.remove)). drawBreakSelection → Java L1674-1722 verbatim: world.tileBuilding dedupe loop + validBreak, pass 1 own plans (!player.dead), pass 2 selectPlans (gated — DesktopInput L137 passes useSelectPlans=false), pass 3 team BlockPlans via blockCenterBounds, 2px removeBack/remove double border, rect = normalizeDrawArea(Blocks.air) min-corner − ts/2 (Δ+1)·ts. Call site passes `false`.
- tsc: ZERO src/ errors after unit.
- [D9] commandTap: attack = world.buildWorld(x,y) first, fallback selectedEnemyUnit (Java InputHandler L1171-1175); the old inline `max(hitSize,12)` unit loop replaced (it was also a different search than selectedEnemyUnit). commandTargetTo now receives Unit | Building (Teamc) — CommandAI already supports building targets (command-ai.ts L731 edge-tile pathing). Fx.attackCommand at the target.
- tsc: ZERO src/ errors after unit.
- [R3 MED] hud.ts: displayBuilding header icon → this.blockUiRegion(block) (= block.uiIcon, BuildingComp.display L1567 → getDisplayIcon L1553-1555); tileDisplayIcon non-liquid branch → contentUiIconRegion('block', name) (Block.getDisplayIcon L583-584 base case; Floor L204-205 liquid branch unchanged).
- [R3-D12] scene.ts ensureTooltip → A2c's exact patch (black8 0x000000cc bg, margin 4, lightGray text; UI.java L388-395 + Styles.java L108).
- [D11] tileTapped: guard split (null → hide+false; non-interactable proceeds — shown config still consumes, never shows); configurable branch + tapped() gated on interactable (Java L1975-2011).
- [D12] updateState menu: + lastSchematic=null, droppingItem=false (DesktopInput L950-951); update(): per-frame `!commandMode → commandRect=false` (InputHandler L954-956) + dead-player droppingItem=false (L982-984).
- [D14] iterateLine: isChained() type test (ConveyorBuild|ConduitBuild) replaces chainNext()!==null in the gate + endRotation pass (Java L2443-2445/L2455-2460 — chain TIP drags now upgrade); upgradeLine loop rewritten to Placement.java L77-89 (next-null check INSIDE the loop → pathfind fallback); chainNext Conduit branch team check REMOVED (Conduit.java L261-267 has none).
- [D13 partial] drawCommand → Drawf.poly hexagon (L1200-1202 + Drawf L452-458: 3px gray underlay + 1px color, radius hitSize+absin(4,1)); drawCommandedTargets ported (L1222-1233 + Drawf.target L275-289) wired in drawOverlays; selectUnitsRect margins x-2…x+w+6 (selectedCommandUnits L2209-2215); commandMode/boost same-key conflict gate (DesktopInput L300-302). NOT ported: allowCommand/isCommandable filters (incompatible with the port's lazy CommandAI — box-selected units have no CommandAI until the first order; would empty the selection), tapCommandUnit/selectTypedUnits (needs click-count/tap system).
- [D15] prefRotation: rotateToBuilding branch (UnitComp L194-196) — activeSite/queue-head angleTo.
- [D17 partial] mouseBack (Binding.mouseMove) steering in updateMovement (DesktopInput L990-992, arc Vec2.limit inline); right-release tryDropItems (either-release, DesktopInput L773/789); queued-plan ghost skip = Java L1449 within-buildRange condition; line-plan arrow uses `block` (done in D4b). NOT a defect (R4 misread): canShoot IS `block === null` in Java L2268 — port already 1:1.
- tsc: ZERO src/ errors after every unit (production.ts transient errors mid-unit were W12-F1's parallel edits, now gone).
- [D10 partial] ghost saveConfig plan-config pass wired (DesktopInput L213-220) with a duck-typed drawPlanConfig hook (no block implements it yet — call-site ready). drawOverlapCheck skipped (rules.placeRangeCheck default false, no field in the port).
- [D6 refinement] poll chain ALSO skips while a dialog is open (Java DesktopInput L469-475 early-returns before L503-510; the port keeps the rest of update() running per its established structure — mode-reset block is the early-return body).
- [cross-file] defense.ts BuildTurret borrow: my D5 added the own-plans check to validPlace, so defense.ts L1681/L1732 (Java BuildTurret.java L163/L209 = STATIC Build.validPlace) must switch to the new public buildValidPlace — exact patch in the report.
- FINAL: tsc ZERO src/ errors; lint 2/2 clean (exit 0).
