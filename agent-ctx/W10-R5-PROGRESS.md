# W10-R5 Progress — REVIEW track (editor + schematics dialogs, G17 schematic placement)

Task: REVIEW ONLY, no source edits. Review `src/game/mindustry/ui/dialogs-editor.ts` (3,319 LOC) and
`src/game/mindustry/ui/dialogs-schematics.ts` (1,617 LOC) vs Java (MapEditorDialog.java, mindustry/editor/**,
SchematicsDialog.java, Schematics.java). Verify gap G17 (useSchematic → info dialog instead of placement),
read-only.

Deliverable: `agent-ctx/W10-R5.md` with Verdict / Findings / Feature coverage matrix / N-A deviations.

## Milestones

- [x] Read W10-SHARED-BRIEF.md; created this progress file. Ownership: report-only.
- [x] Read TS targets end-to-end: dialogs-editor.ts L1-3320, dialogs-schematics.ts L1-1618.
- [x] Read Java refs: MapEditorDialog.java (886 L), MapEditor.java (445), EditorTool.java (357), MapView.java (364),
      DrawOperation.java, OperationStack.java, MapInfoDialog.java, MapResizeDialog.java, MapLoadDialog.java,
      SectorGenerateDialog.java, WaveInfoDialog.java (rows L44-48, L60-199, L286), MapProcessorsDialog.java,
      SchematicsDialog.java (843), Schematics.java getBuffer/toPlans (L185-302), CustomRulesDialog rows,
      InputHandler.useSchematic + DesktopInput.useSchematic/selectPlans (L529-537, L596-702, L841-842).
- [x] Cross-checked port engine facts: scene is y-down (scene.ts L7), Fill.rect is CENTER-based (batch.ts L1126-1129),
      batch.draw x,y is CORNER (batch.ts L495-500), BaseDialog has NO shouldPause (dialog.ts L439-476),
      Block.isOverlay() is a `return false` stub (block.ts L1235-1238), Tile.remove() = setBlock(air) (matches Java),
      Team.baseTeams(6), MapIO.writeImage/generatePreviewFromTiles/createMap exist, platform.shareFile exists,
      campaignPlanets[0] = serpulo, editor reachable from mainmenu.ts L243, schematics reachable in-game from
      hud.ts L1781 (paste button).
- [x] G17 verification: grep over src/game — zero hits for useSchematic/toPlans/selectPlans; inputhandler.ts L43
      documents "Schematic selection/flips are not ported"; dialogs-schematics.ts L1095-1104 card click → showInfo.
      Gap OPEN, unchanged.
- [x] Findings compiled: 1 HIGH editor (WaveInfoDialog hidden() drops cleared groups), 1 HIGH schematics
      (SchematicImage block layer mirrored + half-cell offset vs its shadow), MEDs (no resume-after-playtest,
      no wave Add button, processors dialog no delete, MapView defaults zoom/grid, sector-gen default planet,
      menu icons, ore sort stub, ctrl+number alt modes, fill rotation, shouldPause, in-game requirements counts),
      LOWs catalogued. Report written to agent-ctx/W10-R5.md.
- [x] No source files edited; no lint run (nothing changed).

## Remaining work

None for this task (report delivered). Follow-ups suggested for W10 dispatchers: see W10-R5.md
"Next actions" (G17 placement task, WaveInfoDialog hidden() fix, SchematicImage mirror fix, playtest resume path).
