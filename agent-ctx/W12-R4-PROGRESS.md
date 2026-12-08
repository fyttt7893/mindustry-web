# W12-R4 PROGRESS — REVIEW of inputhandler.ts (cursor + placement + mining + camera) vs Java DesktopInput/InputHandler

Task: REPORT ONLY. No source edits, no browser.
Scope:
1. Cursor state machine (A5) — DesktopInput L125-126, L504-525, L840-900; widgets.ts HandCursorListener/IbeamCursorListener vs Java.
2. Placement/build flow (A8) — pickBlock/pickColor, line placement, rotation/scroll, ghost draw L203-211, gridUpdate, updatePick, drawBlockPlace wiring (A4), ESC/right-click, plan bracket, schematics.
3. drawSelected/drawOverlapCheck/mining hover/shooting/command mode.
4. Camera pan/zoom, schematic selection rect.
5. W11-R2b B1-B4 patches still intact.

## Milestones
- [t0] Read W12-SHARED-BRIEF.md, W12-A5.md, W12-A8.md, W12-A4.md. Starting deep read of inputhandler.ts + Java refs.
- [t1] Read inputhandler.ts (3598L) in full; DesktopInput.java (1041L) in full; InputHandler.java sections: update L938-1017, selectUnitsRect/commandTap/drawCommand L1092-1234, drawBuildPlans/drawOverlapCheck/drawSelection L1430-1862, removeSelection L1880-1941, updateLine L1943-1962, tileTapped/tryTapPlayer/canMine L1968-2119, panCamera/selectedEnemyUnit/canShoot/tryDropItems L2120-2314, drawArrow/iterateLine L2399-2505; Placement.java (full — normalizeArea/normalizeDrawArea L411-464); Binding.java (full); Drawf.selected L338-348 + poly L452-458; Renderer.scaleCamera L508-515; Block.flipRotation L1646-50; Conduit.next L261-267; HandCursorListener.java (full); arc Graphics.java L280-390; widgets.ts/cursor.ts/ui.ts/launcher.ts cursor wiring; hud.ts gridUpdate/updatePick L1790-1934; renderer.ts zoom paths; W11-R2b.md B1-B4.
- [t2] Findings compiled: 1 HIGH (removeSelection rect not normalized — Java normalizeArea swaps), 8 MEDIUM (break-selection visual system wrong; zoom-out 0.8 vs 0.75; ghost drawn during line drag; validPlace missing own-plan overlap check; pollInputPlayer paused/overUI gates; cursorTile missing even-size offset snap; splan drag-move still missing; commandTap building target), ~12 LOW + notes. W11-R2b B1/B2/B3 intact, B4 present-but-buggy (the HIGH). Cursor state machine (A5) verified 1:1 incl. widgets/cursor.ts/ui wiring.
- [t3] FINAL: agent-ctx/W12-R4.md written (defects D1-D17 with severity/file:line/Java cite/patch + VERIFIED-CORRECT list + orchestrator priority order). No source edits made (REPORT ONLY). Task complete.
